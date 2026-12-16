import mongoose from 'mongoose';
import LedgerAccount from '../models/LedgerAccount.js';
import JournalEntry from '../models/JournalEntry.js';
import AccountNote from '../models/AccountNote.js';
import FinancialAccount from '../models/FinancialAccount.js';
import CashBankTransaction from '../models/CashBankTransaction.js';
import Invoice from '../models/Invoice.js';
import SellReturn from '../models/SellReturn.js';
import Purchase from '../models/Purchase.js';
import PurchaseReturn from '../models/PurchaseReturn.js';
import PurchasePayment from '../models/PurchasePayment.js';
import Expense from '../models/Expense.js';
import Customer from '../models/Customer.js';
import KhataEntry from '../models/KhataEntry.js';
import Supplier from '../models/Supplier.js';
import SupplierLedgerEntry from '../models/SupplierLedgerEntry.js';
import Settings from '../models/Settings.js';
import { parseDateOrNow, recalculateSupplierBalance } from './purchaseService.js';
import {
  DEFAULT_CHART_OF_ACCOUNTS,
  computeAccountNoteTotals,
  buildAccountingLedger,
  computeTrialBalance
} from '../../shared/accountingAutomation.js';

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export async function ensureDefaultChartOfAccountsForUser(userId) {
  if (!userId) return [];
  const existing = await LedgerAccount.find({ userId }).sort({ code: 1 });
  if (existing.length === 0) {
    try {
      await LedgerAccount.insertMany(
        DEFAULT_CHART_OF_ACCOUNTS.map((acc) => ({
          userId,
          code: acc.code,
          name: acc.name,
          accountType: acc.accountType,
          subGroup: acc.subGroup,
          normalBalance: acc.normalBalance,
          openingBalance: 0,
          description: '',
          isSystem: Boolean(acc.isSystem),
          status: 'ACTIVE'
        })),
        { ordered: false }
      );
    } catch (err) {
      // Ignore concurrent seeding duplicate key errors
      if (err?.code !== 11000) throw err;
    }
    return LedgerAccount.find({ userId }).sort({ code: 1 });
  }
  return existing;
}

export async function getNextJournalNumber(userId) {
  const updated = await Settings.findOneAndUpdate(
    { userId },
    { $inc: { journalCounter: 1 }, $setOnInsert: { journalPrefix: 'JV' } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
  const prefix = (updated?.journalPrefix || 'JV').trim() || 'JV';
  const counter = Number(updated?.journalCounter) || 1001;
  return `${prefix}-${counter}`;
}

export async function getNextAccountNoteNumber(userId, noteType = 'CREDIT_NOTE') {
  const updated = await Settings.findOneAndUpdate(
    { userId },
    { $inc: { noteCounter: 1 }, $setOnInsert: { notePrefix: 'ACN' } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
  const defaultTypePrefix = noteType === 'DEBIT_NOTE' ? 'DN' : 'CN';
  const savedPrefix = (updated?.notePrefix || 'ACN').trim();
  const prefix = !savedPrefix || savedPrefix === 'ACN' ? defaultTypePrefix : `${savedPrefix}-${defaultTypePrefix}`;
  const counter = Number(updated?.noteCounter) || 1001;
  return `${prefix}-${counter}`;
}

function normalizeAndValidateJournalLines(rawLines = [], userAccounts = []) {
  const byCode = new Map();
  const byId = new Map();
  (userAccounts || []).forEach((acc) => {
    const a = typeof acc.toJSON === 'function' ? acc.toJSON() : acc;
    byCode.set(String(a.code), a);
    byId.set(String(a.id || a._id), a);
  });

  const cleanLines = (Array.isArray(rawLines) ? rawLines : [])
    .map((line) => {
      const key = String(line.accountCode || line.accountId || line.code || '').trim();
      const matched = byCode.get(key) || byId.get(key);
      const debit = Math.max(0, round2(line.debit || 0));
      const credit = Math.max(0, round2(line.credit || 0));
      return {
        accountId: matched ? String(matched.id || matched._id) : String(line.accountId || ''),
        accountCode: matched ? String(matched.code) : String(line.accountCode || key),
        accountName: matched ? String(matched.name) : String(line.accountName || key),
        accountType: matched ? String(matched.accountType) : String(line.accountType || 'EXPENSE'),
        debit,
        credit,
        description: String(line.description || '').trim()
      };
    })
    .filter((l) => l.accountCode && (l.debit > 0 || l.credit > 0));

  if (cleanLines.length < 2) {
    throw new Error('Journal entry requires at least two account lines with non-zero amounts');
  }

  for (const l of cleanLines) {
    if (l.debit > 0 && l.credit > 0) {
      throw new Error(`Account ${l.accountCode} (${l.accountName}) cannot have both Debit and Credit on the same line`);
    }
  }

  const totalDebit = round2(cleanLines.reduce((s, l) => s + l.debit, 0));
  const totalCredit = round2(cleanLines.reduce((s, l) => s + l.credit, 0));

  if (totalDebit <= 0 || Math.abs(totalDebit - totalCredit) > 0.01) {
    throw new Error(
      `Journal entry is out of balance: Debit ₹${totalDebit.toFixed(2)} vs Credit ₹${totalCredit.toFixed(2)}`
    );
  }

  return { lines: cleanLines, totalDebit, totalCredit };
}

export async function createJournalEntryForUser({ targetUserId, body, createdByName = '' }) {
  const { narration, date, referenceNumber, lines: rawLines } = body || {};
  if (!String(narration || '').trim()) {
    throw new Error('Journal narration / description is required');
  }

  const userAccounts = await ensureDefaultChartOfAccountsForUser(targetUserId);
  const { lines, totalDebit, totalCredit } = normalizeAndValidateJournalLines(rawLines, userAccounts);
  const entryNumber = await getNextJournalNumber(targetUserId);

  return JournalEntry.create({
    userId: targetUserId,
    entryNumber,
    date: parseDateOrNow(date),
    narration: String(narration).trim(),
    referenceNumber: String(referenceNumber || '').trim(),
    lines,
    totalDebit,
    totalCredit,
    status: 'POSTED',
    createdByName: String(createdByName || '')
  });
}

export async function updateJournalEntryForUser({ targetUserId, entryId, body }) {
  const existing = await JournalEntry.findOne({ _id: entryId, userId: targetUserId });
  if (!existing) {
    throw new Error('Journal entry not found');
  }

  const { narration, date, referenceNumber, lines: rawLines, status } = body || {};
  if (!String(narration ?? existing.narration).trim()) {
    throw new Error('Journal narration / description is required');
  }

  const userAccounts = await ensureDefaultChartOfAccountsForUser(targetUserId);
  const { lines, totalDebit, totalCredit } = normalizeAndValidateJournalLines(
    rawLines !== undefined ? rawLines : existing.lines,
    userAccounts
  );

  existing.narration = String(narration ?? existing.narration).trim();
  existing.date = date !== undefined ? parseDateOrNow(date) : existing.date;
  existing.referenceNumber =
    referenceNumber !== undefined ? String(referenceNumber || '').trim() : existing.referenceNumber;
  existing.lines = lines;
  existing.totalDebit = totalDebit;
  existing.totalCredit = totalCredit;
  if (status === 'POSTED' || status === 'VOID') {
    existing.status = status;
  }

  await existing.save();
  return existing;
}

export async function createAccountNoteForUser({ targetUserId, body, createdByName = '' }) {
  const {
    noteType,
    partyType,
    partyId = '',
    partyName = '',
    date,
    referenceDocNumber = '',
    amount,
    subTotal: rawSubTotal,
    gstRate = 0,
    isTaxInclusive = false,
    reason = '',
    notes = '',
    adjustPartyLedger = true
  } = body || {};

  const normalizedNoteType = String(noteType || '').toUpperCase();
  if (!['DEBIT_NOTE', 'CREDIT_NOTE'].includes(normalizedNoteType)) {
    throw new Error('Note type must be DEBIT_NOTE or CREDIT_NOTE');
  }

  const normalizedPartyType = String(partyType || '').toUpperCase();
  if (!['CUSTOMER', 'SUPPLIER'].includes(normalizedPartyType)) {
    throw new Error('Party type must be CUSTOMER or SUPPLIER');
  }

  const inputAmount = Number(amount ?? rawSubTotal ?? 0);
  if (!(inputAmount > 0)) {
    throw new Error('Note amount must be greater than zero');
  }

  let resolvedPartyId = String(partyId || '').trim();
  let resolvedPartyName = String(partyName || '').trim();

  if (resolvedPartyId && mongoose.Types.ObjectId.isValid(resolvedPartyId)) {
    if (normalizedPartyType === 'CUSTOMER') {
      const cust = await Customer.findOne({ _id: resolvedPartyId, userId: targetUserId }).lean();
      if (cust) resolvedPartyName = resolvedPartyName || cust.name;
      else resolvedPartyId = '';
    } else {
      const sup = await Supplier.findOne({ _id: resolvedPartyId, userId: targetUserId }).lean();
      if (sup) resolvedPartyName = resolvedPartyName || sup.name;
      else resolvedPartyId = '';
    }
  } else {
    resolvedPartyId = '';
  }

  if (!resolvedPartyName) {
    throw new Error(`${normalizedPartyType === 'CUSTOMER' ? 'Customer' : 'Supplier'} name is required`);
  }

  const totals = computeAccountNoteTotals({
    amount: inputAmount,
    gstRate: Number(gstRate) || 0,
    isTaxInclusive: Boolean(isTaxInclusive)
  });

  const noteDate = parseDateOrNow(date);
  const noteNumber = await getNextAccountNoteNumber(targetUserId, normalizedNoteType);
  const shouldAdjust = Boolean(adjustPartyLedger) && Boolean(resolvedPartyId);

  const created = await AccountNote.create({
    userId: targetUserId,
    noteNumber,
    noteType: normalizedNoteType,
    partyType: normalizedPartyType,
    partyId: resolvedPartyId,
    partyName: resolvedPartyName,
    date: noteDate,
    referenceDocNumber: String(referenceDocNumber || '').trim(),
    subTotal: totals.subTotal,
    gstRate: totals.gstRate,
    taxAmount: totals.taxAmount,
    totalAmount: totals.totalAmount,
    isTaxInclusive: Boolean(isTaxInclusive),
    reason: String(reason || '').trim() || 'Post-Bill Adjustment',
    notes: String(notes || '').trim(),
    adjustPartyLedger: shouldAdjust,
    status: 'ACTIVE',
    createdByName: String(createdByName || '')
  });

  if (shouldAdjust) {
    const labelType = normalizedNoteType === 'DEBIT_NOTE' ? 'Debit Note' : 'Credit Note';
    const ledgerNote = `${labelType} (${noteNumber}) — ${created.reason}${referenceDocNumber ? ` [Ref: ${referenceDocNumber}]` : ''}`;

    if (normalizedPartyType === 'CUSTOMER') {
      // Customer Debit Note increases receivable (+), Credit Note reduces receivable (-)
      const delta = normalizedNoteType === 'DEBIT_NOTE' ? totals.totalAmount : -totals.totalAmount;
      const khataType = normalizedNoteType === 'DEBIT_NOTE' ? 'DEBIT' : 'CREDIT';
      await Customer.findOneAndUpdate(
        { _id: resolvedPartyId, userId: targetUserId },
        {
          $inc: { balance: delta },
          $set: { lastTransactionDate: noteDate }
        }
      );
      await KhataEntry.create({
        userId: targetUserId,
        customerId: resolvedPartyId,
        date: noteDate,
        type: khataType,
        amount: totals.totalAmount,
        referenceInvoice: noteNumber,
        note: ledgerNote
      });
    } else {
      // Supplier Debit Note reduces payable (DEBIT), Credit Note increases payable (CREDIT)
      const supEntryType = normalizedNoteType === 'DEBIT_NOTE' ? 'DEBIT' : 'CREDIT';
      await SupplierLedgerEntry.create({
        userId: targetUserId,
        supplierId: resolvedPartyId,
        date: noteDate,
        type: supEntryType,
        entryKind: 'ADJUSTMENT',
        amount: totals.totalAmount,
        referenceNumber: noteNumber,
        note: ledgerNote
      });
      await recalculateSupplierBalance(resolvedPartyId, targetUserId);
    }
  }

  return created;
}

export async function deleteAccountNoteForUser({ targetUserId, noteId }) {
  const note = await AccountNote.findOne({ _id: noteId, userId: targetUserId });
  if (!note) {
    throw new Error('Debit/Credit Note not found');
  }

  if (note.adjustPartyLedger && note.partyId && mongoose.Types.ObjectId.isValid(note.partyId)) {
    if (note.partyType === 'CUSTOMER') {
      const reversalDelta = note.noteType === 'DEBIT_NOTE' ? -note.totalAmount : note.totalAmount;
      await Customer.findOneAndUpdate(
        { _id: note.partyId, userId: targetUserId },
        { $inc: { balance: reversalDelta } }
      );
      await KhataEntry.deleteMany({
        customerId: note.partyId,
        referenceInvoice: note.noteNumber,
        $or: [
          { userId: targetUserId },
          { userId: { $exists: false } },
          { userId: null }
        ]
      });
    } else if (note.partyType === 'SUPPLIER') {
      await SupplierLedgerEntry.deleteMany({
        userId: targetUserId,
        supplierId: note.partyId,
        referenceNumber: note.noteNumber
      });
      await recalculateSupplierBalance(note.partyId, targetUserId);
    }
  }

  await AccountNote.deleteOne({ _id: note._id });
  return note;
}

function toPlainDoc(doc) {
  if (!doc || typeof doc !== 'object') return doc;
  if (typeof doc.toJSON === 'function') return doc.toJSON();
  const { _id, __v, ...rest } = doc;
  return _id !== undefined ? { ...rest, id: rest.id || String(_id) } : rest;
}

async function execLeanList(query) {
  const rows = query && typeof query.lean === 'function' ? await query.lean() : await query;
  return Array.isArray(rows) ? rows.map(toPlainDoc) : [];
}

export async function loadUserAccountingSnapshot(userId) {
  const [ledgerDocs, [
    journalEntries,
    accountNotes,
    financialAccounts,
    cashBankTxns,
    invoices,
    sellReturns,
    purchases,
    purchaseReturns,
    purchasePayments,
    expenses,
    khataEntries
  ]] = await Promise.all([
    ensureDefaultChartOfAccountsForUser(userId),
    Promise.all([
      execLeanList(
        JournalEntry.find(
          { userId },
          'entryNumber date createdAt narration referenceNumber status lines.accountId lines.accountCode lines.accountName lines.accountType lines.debit lines.credit lines.description'
        ).sort({ date: -1, createdAt: -1 })
      ),
      execLeanList(
        AccountNote.find(
          { userId },
          'noteNumber noteType partyType partyName date createdAt subTotal amount gstRate taxAmount totalAmount reason status offsetAccountCode'
        ).sort({ date: -1, createdAt: -1 })
      ),
      execLeanList(FinancialAccount.find({ userId }, 'accountType name openingBalance createdAt')),
      execLeanList(
        CashBankTransaction.find(
          { userId },
          'entryNumber txnType date createdAt amount accountId accountName targetAccountId targetAccountName paymentMode partyName category referenceNumber notes'
        )
      ),
      execLeanList(
        Invoice.find(
          { userId },
          'invoiceNumber date createdAt customer.name status grandTotal paidAmount paymentMode payments.method payments.amount taxTotal cgst sgst igst shippingCharges'
        )
      ),
      execLeanList(SellReturn.find({ userId }, 'returnNumber date createdAt customer.name grandTotal taxTotal cgst sgst igst refundMode')),
      execLeanList(Purchase.find({ userId }, 'purchaseNumber date createdAt supplier.name status grandTotal taxTotal cgst sgst igst shippingCharges')),
      execLeanList(PurchaseReturn.find({ userId }, 'returnNumber date createdAt supplier.name grandTotal taxTotal cgst sgst igst refundMode')),
      execLeanList(PurchasePayment.find({ userId }, 'paymentNumber date createdAt supplierName amount method accountId accountName utr')),
      execLeanList(
        Expense.find(
          { userId },
          'expenseNumber title categoryName vendorName date createdAt amount totalAmount gstAmount paymentStatus paidAmount paymentMode accountId accountName referenceNumber'
        )
      ),
      execLeanList(
        KhataEntry.find(
          {
            userId,
            type: 'CREDIT',
            referenceInvoice: { $in: ['', null] },
            paymentMode: { $exists: true, $ne: '' }
          },
          'customerId customerName partyName date createdAt type amount referenceInvoice paymentMode accountId accountName note'
        )
      )
    ])
  ]);

  const rawAccounts = ledgerDocs.map(toPlainDoc);
  const built = buildAccountingLedger({
    accounts: rawAccounts,
    journalEntries,
    accountNotes,
    financialAccounts,
    cashBankTxns,
    invoices,
    sellReturns,
    purchases,
    purchaseReturns,
    purchasePayments,
    expenses,
    khataEntries
  });

  const fullTb = computeTrialBalance({
    accounts: built.accounts,
    vouchers: built.vouchers,
    range: 'all'
  });

  const tbMap = new Map();
  (fullTb.rows || []).forEach((r) => tbMap.set(String(r.code), r));

  const enrichedAccounts = built.accounts.map((acc) => {
    const row = tbMap.get(String(acc.code));
    const totalDebit = round2(row?.totalDebit || 0);
    const totalCredit = round2(row?.totalCredit || 0);
    const isDebitNormal =
      acc.normalBalance === 'DEBIT' || ['ASSET', 'EXPENSE'].includes(acc.accountType);
    const currentBalance = isDebitNormal
      ? round2(totalDebit - totalCredit)
      : round2(totalCredit - totalDebit);
    const balanceSide =
      currentBalance >= 0 ? (isDebitNormal ? 'Dr' : 'Cr') : (isDebitNormal ? 'Cr' : 'Dr');

    return {
      ...acc,
      totalDebit,
      totalCredit,
      currentBalance,
      balanceSide
    };
  });

  return {
    accounts: enrichedAccounts,
    vouchers: built.vouchers,
    journalEntries,
    accountNotes
  };
}
