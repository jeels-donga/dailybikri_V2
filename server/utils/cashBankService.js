import FinancialAccount from '../models/FinancialAccount.js';
import CashBankTransaction from '../models/CashBankTransaction.js';
import DailyClosing from '../models/DailyClosing.js';
import Invoice from '../models/Invoice.js';
import SellReturn from '../models/SellReturn.js';
import PurchasePayment from '../models/PurchasePayment.js';
import PurchaseReturn from '../models/PurchaseReturn.js';
import Expense from '../models/Expense.js';
import KhataEntry from '../models/KhataEntry.js';
import Settings from '../models/Settings.js';
import { parseDateOrNow } from './purchaseService.js';
import {
  buildUnifiedCashBankLedger,
  computeCashBankAccountBalances,
  computeDailyClosingSummary,
  computeDenominationTotal,
  formatCashBankIsoDate,
  mapModeToBookChannel
} from '../../shared/cashBankAutomation.js';

export async function ensureDefaultAccountsForUser(userId) {
  if (!userId) return [];
  const [existing, settings] = await Promise.all([
    FinancialAccount.find({ userId }).sort({ isDefault: -1, createdAt: 1 }),
    Settings.findOne({ userId }).lean()
  ]);
  const hasCash = existing.some((a) => a.accountType === 'CASH');
  const hasUpi = existing.some((a) => a.accountType === 'UPI');
  const createTasks = [];

  if (!hasCash) {
    createTasks.push(FinancialAccount.create({
      userId,
      accountType: 'CASH',
      name: 'Main Cash Counter',
      openingBalance: 0,
      currentBalance: 0,
      isDefault: true,
      status: 'ACTIVE',
      notes: 'Default shop cash drawer'
    }));
  }

  if (!hasUpi) {
    const storeVpa = String(settings?.upiVpa || '').trim();
    if (storeVpa) {
      createTasks.push(FinancialAccount.create({
        userId,
        accountType: 'UPI',
        name: 'Primary Store UPI',
        upiId: storeVpa,
        upiProvider: 'BHIM UPI',
        openingBalance: 0,
        currentBalance: 0,
        isDefault: true,
        status: 'ACTIVE',
        notes: 'Auto-linked from Store Settings UPI ID'
      }));
    }
  }

  if (createTasks.length > 0) await Promise.all(createTasks);

  return FinancialAccount.find({ userId }).sort({ accountType: 1, isDefault: -1, createdAt: 1 });
}

export async function getNextCashBankEntryNumber(userId) {
  const updated = await Settings.findOneAndUpdate(
    { userId },
    { $inc: { cashBankCounter: 1 }, $setOnInsert: { cashBankPrefix: 'CBT' } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
  const prefix = (updated?.cashBankPrefix || 'CBT').trim() || 'CBT';
  const counter = Number(updated?.cashBankCounter) || 1001;
  return `${prefix}-${counter}`;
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

export function selectPaymentAccountForMode(
  accounts = [],
  { paymentMode = 'Cash', paymentAccountId = '', paymentAccountName = '' } = {}
) {
  const cleanMode = String(paymentMode || 'Cash').trim() || 'Cash';
  const mapped = mapModeToBookChannel(cleanMode);
  const channel = mapped || 'CASH';
  const effectiveMode = mapped ? cleanMode : 'Cash';
  const cleanId = String(paymentAccountId || '').trim();
  const cleanName = String(paymentAccountName || '').trim();
  const list = Array.isArray(accounts) ? accounts : [];

  const matched = cleanId
    ? list.find((a) => String(a.id || a._id || '') === cleanId)
    : null;
  if (matched) {
    const matchedType = String(matched.accountType || '').toUpperCase();
    if (matchedType === channel || (channel === 'UPI' && matchedType === 'BANK')) {
      return {
        paymentMode: effectiveMode,
        channel: matchedType,
        accountId: String(matched.id || matched._id || ''),
        accountName: matched.name || cleanName
      };
    }
  }

  const activeOfChannel = list.filter(
    (a) =>
      String(a.accountType || '').toUpperCase() === channel &&
      String(a.status || 'ACTIVE').toUpperCase() !== 'INACTIVE'
  );
  const fallback =
    activeOfChannel.find((a) => a.isDefault) ||
    activeOfChannel[0] ||
    list.find((a) => String(a.accountType || '').toUpperCase() === channel) ||
    null;

  if (fallback) {
    return {
      paymentMode: effectiveMode,
      channel,
      accountId: String(fallback.id || fallback._id || ''),
      accountName: fallback.name || cleanName
    };
  }

  return {
    paymentMode: effectiveMode,
    channel,
    accountId: '',
    accountName:
      cleanName ||
      (channel === 'BANK' ? 'Primary Bank' : channel === 'UPI' ? 'Primary UPI' : 'Cash Drawer')
  };
}

export const selectKhataPaymentAccount = selectPaymentAccountForMode;

export async function resolvePaymentAccountForUser({
  userId,
  paymentMode = 'Cash',
  paymentAccountId = '',
  paymentAccountName = ''
} = {}) {
  const accounts = await ensureDefaultAccountsForUser(userId);
  return selectPaymentAccountForMode(accounts.map(toPlainDoc), {
    paymentMode,
    paymentAccountId,
    paymentAccountName
  });
}

export const resolveKhataPaymentAccountForUser = resolvePaymentAccountForUser;

export async function loadUserCashBankSnapshot(userId, bookOptions = {}) {
  const [accounts, [cashBankTxns, invoices, sellReturns, purchasePayments, purchaseReturns, expenses, khataEntries, dailyClosings]] =
    await Promise.all([
      ensureDefaultAccountsForUser(userId),
      Promise.all([
        execLeanList(
          CashBankTransaction.find(
            { userId },
            'entryNumber txnType direction date amount accountId accountName targetAccountId targetAccountName paymentMode partyName category referenceNumber notes createdAt'
          ).sort({ date: -1, createdAt: -1 })
        ),
        execLeanList(
          Invoice.find(
            { userId },
            'invoiceNumber date createdAt customer.name status grandTotal paidAmount paymentMode payments.method payments.amount payments.accountId payments.accountName payments.date payments.utr'
          )
        ),
        execLeanList(SellReturn.find({ userId }, 'returnNumber date createdAt customer.name grandTotal refundMode')),
        execLeanList(PurchasePayment.find({ userId }, 'paymentNumber date createdAt supplierName amount method accountId accountName utr')),
        execLeanList(PurchaseReturn.find({ userId }, 'returnNumber date createdAt supplier.name grandTotal refundMode')),
        execLeanList(
          Expense.find(
            { userId },
            'expenseNumber title date createdAt vendorName categoryName totalAmount amount paidAmount paymentStatus paymentMode accountId referenceNumber'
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
        ),
        execLeanList(DailyClosing.find({ userId }).sort({ dateKey: -1 }))
      ])
    ]);

  const plainAccounts = accounts.map(toPlainDoc);
  const ledger = buildUnifiedCashBankLedger({
    accounts: plainAccounts,
    cashBankTxns,
    invoices,
    sellReturns,
    purchasePayments,
    purchaseReturns,
    expenses,
    khataEntries,
    ...bookOptions
  });

  const balances = computeCashBankAccountBalances({
    accounts: plainAccounts,
    chronological: ledger.allChronological
  });

  return {
    accounts: balances.accounts,
    balances,
    ledger,
    cashBankTxns,
    dailyClosings
  };
}

export async function syncStoredAccountBalances(userId) {
  const snapshot = await loadUserCashBankSnapshot(userId);
  await Promise.all(
    snapshot.balances.accounts.map((acc) =>
      FinancialAccount.updateOne(
        { _id: acc.id, userId },
        { $set: { currentBalance: acc.computedBalance } }
      )
    )
  );
  return snapshot;
}

export async function createCashBankTransactionForUser({ targetUserId, data = {}, createdByName = '' }) {
  const amount = Math.round((Number(data.amount) || 0) * 100) / 100;
  if (!amount || amount <= 0) {
    throw new Error('Transaction amount must be greater than 0');
  }

  const txnType = data.txnType || 'CASH_IN';
  const accounts = await ensureDefaultAccountsForUser(targetUserId);
  const accMap = new Map(accounts.map((a) => [String(a._id), a]));

  const srcAcc = data.accountId ? accMap.get(String(data.accountId)) : null;
  const dstAcc = data.targetAccountId ? accMap.get(String(data.targetAccountId)) : null;

  if (['BANK_DEPOSIT', 'BANK_WITHDRAWAL', 'TRANSFER', 'UPI_SETTLEMENT'].includes(txnType)) {
    if (srcAcc && dstAcc && String(srcAcc._id) === String(dstAcc._id)) {
      throw new Error('Source and destination accounts cannot be identical');
    }
  }

  const direction =
    data.direction === 'OUT' || txnType === 'CASH_OUT'
      ? 'OUT'
      : ['BANK_DEPOSIT', 'BANK_WITHDRAWAL', 'TRANSFER', 'UPI_SETTLEMENT'].includes(txnType)
      ? 'TRANSFER'
      : 'IN';

  const entryNumber = String(data.entryNumber || '').trim() || await getNextCashBankEntryNumber(targetUserId);

  const tx = await CashBankTransaction.create({
    userId: targetUserId,
    entryNumber,
    txnType,
    direction,
    date: parseDateOrNow(data.date),
    amount,
    accountId: srcAcc ? String(srcAcc._id) : String(data.accountId || ''),
    accountName: srcAcc ? srcAcc.name : String(data.accountName || ''),
    targetAccountId: dstAcc ? String(dstAcc._id) : String(data.targetAccountId || ''),
    targetAccountName: dstAcc ? dstAcc.name : String(data.targetAccountName || ''),
    paymentMode: data.paymentMode || (txnType.startsWith('BANK') ? 'Bank Transfer' : txnType === 'UPI_SETTLEMENT' ? 'UPI' : 'Cash'),
    partyName: String(data.partyName || '').trim(),
    category: String(data.category || '').trim(),
    referenceNumber: String(data.referenceNumber || '').trim(),
    notes: String(data.notes || '').trim(),
    createdByName: String(createdByName || '').trim()
  });

  await syncStoredAccountBalances(targetUserId);
  return tx;
}

export async function closeDailyRegisterForUser({ userId, data = {}, closedByName = '' }) {
  const dateKey = String(data.dateKey || '').trim() || formatCashBankIsoDate(new Date());
  const snapshot = await loadUserCashBankSnapshot(userId);
  const daySummary = computeDailyClosingSummary({
    chronological: snapshot.ledger.allChronological,
    dailyClosings: snapshot.dailyClosings.map(toPlainDoc),
    targetDateKey: dateKey
  });

  const denom = data.denominations || {};
  const hasDenom = Object.values(denom).some((v) => Number(v) > 0);
  const countedCash =
    data.countedCash !== undefined && data.countedCash !== '' && !Number.isNaN(Number(data.countedCash))
      ? Math.round(Number(data.countedCash) * 100) / 100
      : hasDenom
      ? computeDenominationTotal(denom)
      : daySummary.expectedClosingCash;

  const cashVariance = Math.round((countedCash - daySummary.expectedClosingCash) * 100) / 100;

  const closing = await DailyClosing.findOneAndUpdate(
    { userId, dateKey },
    {
      userId,
      dateKey,
      openingCash: daySummary.openingCash,
      cashInTotal: daySummary.cashInTotal,
      cashOutTotal: daySummary.cashOutTotal,
      expectedClosingCash: daySummary.expectedClosingCash,
      countedCash,
      cashVariance,
      denominations: {
        n2000: Number(denom.n2000) || 0,
        n500: Number(denom.n500) || 0,
        n200: Number(denom.n200) || 0,
        n100: Number(denom.n100) || 0,
        n50: Number(denom.n50) || 0,
        n20: Number(denom.n20) || 0,
        n10: Number(denom.n10) || 0,
        coins: Number(denom.coins) || 0
      },
      openingBankTotal: daySummary.openingBankTotal,
      bankInTotal: daySummary.bankInTotal,
      bankOutTotal: daySummary.bankOutTotal,
      closingBankTotal: daySummary.closingBankTotal,
      openingUpiTotal: daySummary.openingUpiTotal,
      upiInTotal: daySummary.upiInTotal,
      upiOutTotal: daySummary.upiOutTotal,
      closingUpiTotal: daySummary.closingUpiTotal,
      totalClosingLiquidity: Math.round((countedCash + daySummary.closingBankTotal + daySummary.closingUpiTotal) * 100) / 100,
      status: ['OPEN', 'CLOSED', 'VERIFIED'].includes(data.status) ? data.status : 'CLOSED',
      notes: String(data.notes || '').trim(),
      closedByName: String(closedByName || '').trim(),
      closedAt: new Date()
    },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );

  return closing;
}
