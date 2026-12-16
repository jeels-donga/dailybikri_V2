import { withTransaction } from '../config/db.js';
import { isValidId } from '../lib/ids.js';
import { isDuplicateKeyError } from '../lib/errors.js';
import * as accountingRepo from '../repositories/accountingRepo.js';
import * as cashBankRepo from '../repositories/cashBankRepo.js';
import * as salesRepo from '../repositories/salesRepo.js';
import * as purchasesRepo from '../repositories/purchasesRepo.js';
import * as expensesRepo from '../repositories/expensesRepo.js';
import * as settingsRepo from '../repositories/settingsRepo.js';
import { parseDateOrNow, round2 } from './dateHelper.js';
import {
  DEFAULT_CHART_OF_ACCOUNTS,
  computeAccountNoteTotals,
  buildAccountingLedger,
  computeTrialBalance
} from '../../shared/accountingAutomation.js';

export async function recalculateSupplierBalance(supplierId, userId, conn = null) {
  if (!supplierId || supplierId === 'walk-in' || !isValidId(supplierId)) return null;
  const entries = await purchasesRepo.listSupplierLedgerEntries(userId, supplierId, conn);
  const balance = round2(
    entries.reduce((acc, e) => acc + (e.type === 'CREDIT' ? Number(e.amount) || 0 : -(Number(e.amount) || 0)), 0)
  );
  const lastTx = entries[0]?.date || new Date();
  return purchasesRepo.updateSupplier(supplierId, userId, { balance, lastTransactionDate: lastTx }, conn);
}

export async function ensureDefaultChartOfAccountsForUser(userId) {
  if (!userId) return [];
  const existing = await accountingRepo.listLedgerAccountsByUser(userId);
  if (existing.length > 0) return existing;

  for (const acc of DEFAULT_CHART_OF_ACCOUNTS) {
    try {
      await accountingRepo.createLedgerAccount({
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
      });
    } catch (err) {
      if (!isDuplicateKeyError(err)) throw err;
    }
  }
  return accountingRepo.listLedgerAccountsByUser(userId);
}

export async function getNextJournalNumber(userId) {
  const { prefix, counter } = await settingsRepo.nextCounter(userId, 'journalCounter');
  return `${prefix}-${counter}`;
}

export async function getNextAccountNoteNumber(userId, noteType = 'CREDIT_NOTE') {
  const { prefix: savedPrefix, counter } = await settingsRepo.nextCounter(userId, 'noteCounter');
  const defaultTypePrefix = noteType === 'DEBIT_NOTE' ? 'DN' : 'CN';
  const prefix = !savedPrefix || savedPrefix === 'ACN' ? defaultTypePrefix : `${savedPrefix}-${defaultTypePrefix}`;
  return `${prefix}-${counter}`;
}

function normalizeAndValidateJournalLines(rawLines = [], userAccounts = []) {
  const byCode = new Map();
  const byId = new Map();
  for (const acc of userAccounts || []) {
    byCode.set(String(acc.code), acc);
    byId.set(String(acc.id), acc);
  }

  const cleanLines = (Array.isArray(rawLines) ? rawLines : [])
    .map((line) => {
      const key = String(line.accountCode || line.accountId || line.code || '').trim();
      const matched = byCode.get(key) || byId.get(key);
      const debit = Math.max(0, round2(line.debit || 0));
      const credit = Math.max(0, round2(line.credit || 0));
      return {
        accountId: matched ? String(matched.id) : String(line.accountId || ''),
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
    throw new Error(`Journal entry is out of balance: Debit ₹${totalDebit.toFixed(2)} vs Credit ₹${totalCredit.toFixed(2)}`);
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

  return accountingRepo.createJournalEntry({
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
  const existing = await accountingRepo.findJournalEntryById(entryId, targetUserId);
  if (!existing) throw new Error('Journal entry not found');

  const { narration, date, referenceNumber, lines: rawLines, status } = body || {};
  if (!String(narration ?? existing.narration).trim()) {
    throw new Error('Journal narration / description is required');
  }
  const userAccounts = await ensureDefaultChartOfAccountsForUser(targetUserId);
  const { lines, totalDebit, totalCredit } = normalizeAndValidateJournalLines(
    rawLines !== undefined ? rawLines : existing.lines,
    userAccounts
  );

  return accountingRepo.updateJournalEntry(entryId, targetUserId, {
    narration: String(narration ?? existing.narration).trim(),
    date: date !== undefined ? parseDateOrNow(date) : existing.date,
    referenceNumber: referenceNumber !== undefined ? String(referenceNumber || '').trim() : existing.referenceNumber,
    lines,
    totalDebit,
    totalCredit,
    ...(status === 'POSTED' || status === 'VOID' ? { status } : {})
  });
}

export async function createAccountNoteForUser({ targetUserId, body, createdByName = '' }) {
  const {
    noteType, partyType, partyId = '', partyName = '', date, referenceDocNumber = '',
    amount, subTotal: rawSubTotal, gstRate = 0, isTaxInclusive = false,
    reason = '', notes = '', adjustPartyLedger = true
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
  if (!(inputAmount > 0)) throw new Error('Note amount must be greater than zero');

  let resolvedPartyId = String(partyId || '').trim();
  let resolvedPartyName = String(partyName || '').trim();
  if (resolvedPartyId && isValidId(resolvedPartyId)) {
    if (normalizedPartyType === 'CUSTOMER') {
      const cust = await salesRepo.findCustomerById(resolvedPartyId, targetUserId);
      if (cust) resolvedPartyName = resolvedPartyName || cust.name;
      else resolvedPartyId = '';
    } else {
      const sup = await purchasesRepo.findSupplierById(resolvedPartyId, targetUserId);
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

  return withTransaction(async (conn) => {
    const created = await accountingRepo.createAccountNote({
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
    }, conn);

    if (shouldAdjust) {
      const labelType = normalizedNoteType === 'DEBIT_NOTE' ? 'Debit Note' : 'Credit Note';
      const ledgerNote = `${labelType} (${noteNumber}) — ${created.reason}${referenceDocNumber ? ` [Ref: ${referenceDocNumber}]` : ''}`;
      if (normalizedPartyType === 'CUSTOMER') {
        const delta = normalizedNoteType === 'DEBIT_NOTE' ? totals.totalAmount : -totals.totalAmount;
        const khataType = normalizedNoteType === 'DEBIT_NOTE' ? 'DEBIT' : 'CREDIT';
        await salesRepo.adjustCustomerBalance(resolvedPartyId, targetUserId, delta, noteDate, conn);
        await salesRepo.createKhataEntry({
          userId: targetUserId,
          customerId: resolvedPartyId,
          date: noteDate,
          type: khataType,
          amount: totals.totalAmount,
          referenceInvoice: noteNumber,
          note: ledgerNote
        }, conn);
      } else {
        const supEntryType = normalizedNoteType === 'DEBIT_NOTE' ? 'DEBIT' : 'CREDIT';
        await purchasesRepo.createSupplierLedgerEntry({
          userId: targetUserId,
          supplierId: resolvedPartyId,
          date: noteDate,
          type: supEntryType,
          entryKind: 'ADJUSTMENT',
          amount: totals.totalAmount,
          referenceNumber: noteNumber,
          note: ledgerNote
        }, conn);
        await recalculateSupplierBalance(resolvedPartyId, targetUserId, conn);
      }
    }
    return created;
  });
}

export async function deleteAccountNoteForUser({ targetUserId, noteId }) {
  return withTransaction(async (conn) => {
    const note = await accountingRepo.findAccountNoteById(noteId, targetUserId, conn);
    if (!note) throw new Error('Debit/Credit Note not found');

    if (note.adjustPartyLedger && note.partyId && isValidId(note.partyId)) {
      if (note.partyType === 'CUSTOMER') {
        const reversalDelta = note.noteType === 'DEBIT_NOTE' ? -note.totalAmount : note.totalAmount;
        await salesRepo.adjustCustomerBalance(note.partyId, targetUserId, reversalDelta, new Date(), conn);
        await salesRepo.deleteKhataEntriesByReference(targetUserId, note.noteNumber, note.partyId, conn);
      } else if (note.partyType === 'SUPPLIER') {
        await purchasesRepo.deleteSupplierLedgerByReference(targetUserId, note.noteNumber, null, conn);
        await recalculateSupplierBalance(note.partyId, targetUserId, conn);
      }
    }

    await accountingRepo.deleteAccountNoteById(note.id, targetUserId, conn);
    return note;
  });
}

export async function loadUserAccountingSnapshot(userId) {
  const [rawAccounts, [
    journalEntries, accountNotes, financialAccounts, cashBankTxns,
    invoices, sellReturns, purchases, purchaseReturns, purchasePayments, expenses, khataAll
  ]] = await Promise.all([
    ensureDefaultChartOfAccountsForUser(userId),
    Promise.all([
      accountingRepo.listJournalEntriesByUser(userId),
      accountingRepo.listAccountNotesByUser(userId),
      cashBankRepo.listFinancialAccountsByUser(userId),
      cashBankRepo.listCashBankTransactionsByUser(userId),
      salesRepo.listInvoicesByUser(userId),
      salesRepo.listSellReturnsByUser(userId),
      purchasesRepo.listPurchasesByUser(userId),
      purchasesRepo.listPurchaseReturnsByUser(userId),
      purchasesRepo.listPurchasePaymentsByUser(userId),
      expensesRepo.listExpensesByUser(userId),
      salesRepo.listKhataEntriesByUser(userId, { type: 'CREDIT' })
    ])
  ]);

  const khataEntries = khataAll.filter(
    (e) => (!e.referenceInvoice || e.referenceInvoice === '') && e.paymentMode
  );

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

  const fullTb = computeTrialBalance({ accounts: built.accounts, vouchers: built.vouchers, range: 'all' });
  const tbMap = new Map();
  (fullTb.rows || []).forEach((r) => tbMap.set(String(r.code), r));

  const enrichedAccounts = built.accounts.map((acc) => {
    const row = tbMap.get(String(acc.code));
    const totalDebit = round2(row?.totalDebit || 0);
    const totalCredit = round2(row?.totalCredit || 0);
    const isDebitNormal = acc.normalBalance === 'DEBIT' || ['ASSET', 'EXPENSE'].includes(acc.accountType);
    const currentBalance = isDebitNormal ? round2(totalDebit - totalCredit) : round2(totalCredit - totalDebit);
    const balanceSide = currentBalance >= 0 ? (isDebitNormal ? 'Dr' : 'Cr') : (isDebitNormal ? 'Cr' : 'Dr');
    return { ...acc, totalDebit, totalCredit, currentBalance, balanceSide };
  });

  return { accounts: enrichedAccounts, vouchers: built.vouchers, journalEntries, accountNotes };
}
