import * as cashBankRepo from '../repositories/cashBankRepo.js';
import * as settingsRepo from '../repositories/settingsRepo.js';
import * as salesRepo from '../repositories/salesRepo.js';
import * as purchasesRepo from '../repositories/purchasesRepo.js';
import * as expensesRepo from '../repositories/expensesRepo.js';
import { parseDateOrNow, round2 } from './dateHelper.js';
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
    cashBankRepo.listFinancialAccountsByUser(userId),
    settingsRepo.findSettingsByUserId(userId)
  ]);
  const hasCash = existing.some((a) => a.accountType === 'CASH');
  const hasUpi = existing.some((a) => a.accountType === 'UPI');
  const tasks = [];

  if (!hasCash) {
    tasks.push(cashBankRepo.createFinancialAccount({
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
      tasks.push(cashBankRepo.createFinancialAccount({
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

  if (tasks.length > 0) await Promise.all(tasks);
  return cashBankRepo.listFinancialAccountsByUser(userId);
}

export async function getNextCashBankEntryNumber(userId) {
  const { prefix, counter } = await settingsRepo.nextCounter(userId, 'cashBankCounter');
  return `${prefix}-${counter}`;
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

  const matched = cleanId ? list.find((a) => String(a.id || '') === cleanId) : null;
  if (matched) {
    const matchedType = String(matched.accountType || '').toUpperCase();
    if (matchedType === channel || (channel === 'UPI' && matchedType === 'BANK')) {
      return {
        paymentMode: effectiveMode,
        channel: matchedType,
        accountId: String(matched.id || ''),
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
      accountId: String(fallback.id || ''),
      accountName: fallback.name || cleanName
    };
  }

  return {
    paymentMode: effectiveMode,
    channel,
    accountId: '',
    accountName: cleanName || (channel === 'BANK' ? 'Primary Bank' : channel === 'UPI' ? 'Primary UPI' : 'Cash Drawer')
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
  return selectPaymentAccountForMode(accounts, { paymentMode, paymentAccountId, paymentAccountName });
}

export const resolveKhataPaymentAccountForUser = resolvePaymentAccountForUser;

export async function loadUserCashBankSnapshot(userId, bookOptions = {}) {
  const [accounts, [cashBankTxns, invoices, sellReturns, purchasePayments, purchaseReturns, expenses, khataAll, dailyClosings]] =
    await Promise.all([
      ensureDefaultAccountsForUser(userId),
      Promise.all([
        cashBankRepo.listCashBankTransactionsByUser(userId),
        salesRepo.listInvoicesByUser(userId),
        salesRepo.listSellReturnsByUser(userId),
        purchasesRepo.listPurchasePaymentsByUser(userId),
        purchasesRepo.listPurchaseReturnsByUser(userId),
        expensesRepo.listExpensesByUser(userId),
        salesRepo.listKhataEntriesByUser(userId, { type: 'CREDIT' }),
        cashBankRepo.listDailyClosingsByUser(userId)
      ])
    ]);

  const khataEntries = khataAll.filter(
    (e) => (!e.referenceInvoice || e.referenceInvoice === '') && e.paymentMode
  );

  const ledger = buildUnifiedCashBankLedger({
    accounts,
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
    accounts,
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
      cashBankRepo.updateFinancialAccount(acc.id, userId, { currentBalance: acc.computedBalance })
    )
  );
  return snapshot;
}

export async function createCashBankTransactionForUser({ targetUserId, data = {}, createdByName = '' }) {
  const amount = round2(data.amount);
  if (!amount || amount <= 0) {
    throw new Error('Transaction amount must be greater than 0');
  }
  const txnType = data.txnType || 'CASH_IN';
  const accounts = await ensureDefaultAccountsForUser(targetUserId);
  const accMap = new Map(accounts.map((a) => [String(a.id), a]));

  const srcAcc = data.accountId ? accMap.get(String(data.accountId)) : null;
  const dstAcc = data.targetAccountId ? accMap.get(String(data.targetAccountId)) : null;

  if (['BANK_DEPOSIT', 'BANK_WITHDRAWAL', 'TRANSFER', 'UPI_SETTLEMENT'].includes(txnType)) {
    if (srcAcc && dstAcc && String(srcAcc.id) === String(dstAcc.id)) {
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

  const tx = await cashBankRepo.createCashBankTransaction({
    userId: targetUserId,
    entryNumber,
    txnType,
    direction,
    date: parseDateOrNow(data.date),
    amount,
    accountId: srcAcc ? String(srcAcc.id) : String(data.accountId || ''),
    accountName: srcAcc ? srcAcc.name : String(data.accountName || ''),
    targetAccountId: dstAcc ? String(dstAcc.id) : String(data.targetAccountId || ''),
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
    dailyClosings: snapshot.dailyClosings,
    targetDateKey: dateKey
  });

  const denom = data.denominations || {};
  const hasDenom = Object.values(denom).some((v) => Number(v) > 0);
  const countedCash =
    data.countedCash !== undefined && data.countedCash !== '' && !Number.isNaN(Number(data.countedCash))
      ? round2(data.countedCash)
      : hasDenom
        ? computeDenominationTotal(denom)
        : daySummary.expectedClosingCash;

  const cashVariance = round2(countedCash - daySummary.expectedClosingCash);

  return cashBankRepo.upsertDailyClosing(userId, dateKey, {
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
    totalClosingLiquidity: round2(countedCash + daySummary.closingBankTotal + daySummary.closingUpiTotal),
    status: ['OPEN', 'CLOSED', 'VERIFIED'].includes(data.status) ? data.status : 'CLOSED',
    notes: String(data.notes || '').trim(),
    closedByName: String(closedByName || '').trim(),
    closedAt: new Date()
  });
}
