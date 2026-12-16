/**
 * Mobile Cash & Bank Management Automation Engine (TypeScript strict + Node 26 ESM safe)
 * Mirrors shared/cashBankAutomation.js identically for 100% web/server/mobile parity.
 */
import type {
  CashBankTransaction,
  DailyClosing,
  Expense,
  FinancialAccount,
  Invoice,
  KhataEntry,
  PurchasePayment,
  PurchaseReturn,
  SellReturn,
} from '../types';

function toFilterArray(val?: string | string[] | null): string[] {
  if (val == null) return [];
  const list = Array.isArray(val) ? val : [val];
  return list
    .map((x) => String(x ?? '').trim())
    .filter((x) => x !== '' && x.toLowerCase() !== 'all');
}

function cleanCustomerName(name?: string | null): string {
  const clean = String(name || '').trim();
  return !clean || /^walk[-\s]?in(\s+customer(\s*\(general\))?)?$/i.test(clean) ? '' : clean;
}

export const CASH_IN_OUT_CATEGORIES = [
  'Counter Float',
  'Owner Capital',
  'Owner Drawings',
  'Petty Cash Refill',
  'Misc Cash Receipt',
  'Misc Cash Payout',
  'Bank Charges',
  'Interest Received',
  'Loan / EMI',
  'Security Deposit',
] as const;

export const UPI_PROVIDERS = [
  'Google Pay',
  'PhonePe',
  'Paytm',
  'BHIM UPI',
  'BharatPe',
  'Razorpay QR',
  'Bank QR',
  'Other',
] as const;

export const BANK_ACCOUNT_TYPES = ['CURRENT', 'SAVINGS', 'OD', 'CC'] as const;

export const DENOMINATION_NOTES = [
  { key: 'n500', label: '₹500', value: 500 },
  { key: 'n200', label: '₹200', value: 200 },
  { key: 'n100', label: '₹100', value: 100 },
  { key: 'n50', label: '₹50', value: 50 },
  { key: 'n20', label: '₹20', value: 20 },
  { key: 'n10', label: '₹10', value: 10 },
  { key: 'coins', label: 'Coins ₹', value: 1 },
] as const;

export interface UnifiedLedgerRow {
  id: string;
  rawTxnId?: string;
  source: string;
  txnType: string;
  channel: 'CASH' | 'BANK' | 'UPI';
  direction: 'IN' | 'OUT';
  amount: number;
  accountId: string;
  accountName: string;
  referenceNumber: string;
  partyName: string;
  title: string;
  paymentMode: string;
  date: string;
  notes?: string;
  isManual: boolean;
  raw?: CashBankTransaction;
  signedDelta?: number;
  runningBalance?: number;
}

function round2(n: number | string | undefined): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatCashBankIsoDate(d: string | number | Date): string {
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

export function mapModeToBookChannel(mode = 'Cash'): 'CASH' | 'BANK' | 'UPI' | null {
  const m = String(mode || 'Cash').trim().toLowerCase();
  if (!m || m === 'udhaar' || m === 'credit' || m === 'adjust khata' || m === 'credit note' || m === 'adjust payable' || m === 'debit note') {
    return null;
  }
  if (m === 'cash' || m === 'petty cash' || m === 'cod') return 'CASH';
  if (m.includes('upi')) return 'UPI';
  if (m.includes('bank') || m.includes('card') || m.includes('cheque') || m.includes('neft') || m.includes('rtgs') || m.includes('imps')) {
    return 'BANK';
  }
  return 'CASH';
}

function getPurchaseDateRangeBounds(
  range = 'all',
  now = new Date(),
  customStartDate = '',
  customEndDate = ''
) {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

  if (range === 'today') return { start: startOfDay(now), end: endOfDay(now), label: 'Today' };
  if (range === 'yesterday') {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    return { start: startOfDay(y), end: endOfDay(y), label: 'Yesterday' };
  }
  if (range === '7days') {
    const s = new Date(now);
    s.setDate(s.getDate() - 6);
    return { start: startOfDay(s), end: endOfDay(now), label: 'Last 7 Days' };
  }
  if (range === 'this_month') {
    const s = new Date(now.getFullYear(), now.getMonth(), 1);
    return { start: startOfDay(s), end: endOfDay(now), label: 'This Month' };
  }
  if (range === 'last_month') {
    const s = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const e = new Date(now.getFullYear(), now.getMonth(), 0);
    return { start: startOfDay(s), end: endOfDay(e), label: 'Last Month' };
  }
  if (range === 'custom') {
    const start = customStartDate ? startOfDay(new Date(customStartDate)) : null;
    const end = customEndDate ? endOfDay(new Date(customEndDate)) : null;
    return {
      start: start && !Number.isNaN(start.getTime()) ? start : null,
      end: end && !Number.isNaN(end.getTime()) ? end : null,
      label: 'Custom Range',
    };
  }
  return { start: null, end: null, label: 'All Time' };
}

export function computeDenominationTotal(denom: Record<string, number | string | undefined> = {}): number {
  const d = denom || {};
  return round2(
    (Number(d.n2000) || 0) * 2000 +
    (Number(d.n500) || 0) * 500 +
    (Number(d.n200) || 0) * 200 +
    (Number(d.n100) || 0) * 100 +
    (Number(d.n50) || 0) * 50 +
    (Number(d.n20) || 0) * 20 +
    (Number(d.n10) || 0) * 10 +
    (Number(d.coins) || 0)
  );
}

export function buildUnifiedCashBankLedger({
  accounts = [],
  cashBankTxns = [],
  invoices = [],
  sellReturns = [],
  purchasePayments = [],
  purchaseReturns = [],
  expenses = [],
  khataEntries = [],
  bookType = 'ALL',
  accountId = 'all',
  sourceFilter = 'ALL',
  range = 'all',
  customStartDate = '',
  customEndDate = '',
  search = '',
  now = new Date(),
}: {
  accounts?: FinancialAccount[];
  cashBankTxns?: CashBankTransaction[];
  invoices?: Invoice[];
  sellReturns?: SellReturn[];
  purchasePayments?: PurchasePayment[];
  purchaseReturns?: PurchaseReturn[];
  expenses?: Expense[];
  khataEntries?: Array<Partial<KhataEntry> & { partyName?: string }>;
  bookType?: string | string[];
  accountId?: string | string[];
  sourceFilter?: string | string[];
  range?: string;
  customStartDate?: string;
  customEndDate?: string;
  search?: string;
  now?: Date;
} = {}) {
  const rawEvents: UnifiedLedgerRow[] = [];

  const accById = new Map<string, FinancialAccount>();
  let defaultCashAcc: FinancialAccount | null = null;
  let defaultBankAcc: FinancialAccount | null = null;
  let defaultUpiAcc: FinancialAccount | null = null;

  (accounts || []).forEach((acc) => {
    const aid = String(acc.id || acc._id || '');
    if (!aid) return;
    accById.set(aid, acc);
    if (acc.accountType === 'CASH' && (!defaultCashAcc || acc.isDefault)) defaultCashAcc = acc;
    if (acc.accountType === 'BANK' && (!defaultBankAcc || acc.isDefault)) defaultBankAcc = acc;
    if (acc.accountType === 'UPI' && (!defaultUpiAcc || acc.isDefault)) defaultUpiAcc = acc;

    const ob = round2(acc.openingBalance || 0);
    if (Math.abs(ob) > 0.001) {
      rawEvents.push({
        id: `open_${aid}`,
        source: 'OPENING',
        txnType: 'OPENING',
        channel: acc.accountType || 'CASH',
        direction: ob >= 0 ? 'IN' : 'OUT',
        amount: Math.abs(ob),
        accountId: aid,
        accountName: acc.name,
        referenceNumber: 'OPENING',
        partyName: acc.bankName || acc.upiId || acc.name,
        title: `Opening Balance — ${acc.name}`,
        paymentMode: acc.accountType === 'BANK' ? 'Bank Transfer' : acc.accountType === 'UPI' ? 'UPI' : 'Cash',
        date: acc.createdAt || '1970-01-01T00:00:00.000Z',
        isManual: false,
      });
    }
  });

  const resolveAccountRef = (
    aid: string | undefined,
    channel: 'CASH' | 'BANK' | 'UPI'
  ): { id: string; name: string; channel: 'CASH' | 'BANK' | 'UPI' } => {
    if (aid && accById.has(String(aid))) {
      const a = accById.get(String(aid))!;
      return { id: String(a.id || a._id), name: a.name, channel: a.accountType || channel };
    }
    if (channel === 'BANK' && defaultBankAcc) {
      return { id: String(defaultBankAcc.id || defaultBankAcc._id), name: defaultBankAcc.name, channel: 'BANK' };
    }
    if (channel === 'UPI' && defaultUpiAcc) {
      return { id: String(defaultUpiAcc.id || defaultUpiAcc._id), name: defaultUpiAcc.name, channel: 'UPI' };
    }
    if (channel === 'CASH' && defaultCashAcc) {
      return { id: String(defaultCashAcc.id || defaultCashAcc._id), name: defaultCashAcc.name, channel: 'CASH' };
    }
    return {
      id: channel === 'BANK' ? '__default_bank__' : channel === 'UPI' ? '__default_upi__' : '__default_cash__',
      name: channel === 'BANK' ? 'Primary Bank' : channel === 'UPI' ? 'Primary UPI' : 'Cash Drawer',
      channel,
    };
  };

  (cashBankTxns || []).forEach((tx) => {
    const tid = String(tx.id || tx._id || '');
    const amt = round2(Math.abs(Number(tx.amount) || 0));
    if (amt <= 0) return;
    const dt = tx.date || tx.createdAt || new Date().toISOString();
    const type = tx.txnType || 'CASH_IN';

    if (type === 'BANK_DEPOSIT') {
      const src = resolveAccountRef(tx.accountId, 'CASH');
      const dst = resolveAccountRef(tx.targetAccountId, 'BANK');
      rawEvents.push({
        id: `${tid}_out`,
        rawTxnId: tid,
        source: 'CONTRA',
        txnType: 'BANK_DEPOSIT',
        channel: src.channel,
        direction: 'OUT',
        amount: amt,
        accountId: src.id,
        accountName: tx.accountName || src.name,
        referenceNumber: tx.referenceNumber || tx.entryNumber || '',
        partyName: `Deposited to ${tx.targetAccountName || dst.name}`,
        title: `Bank Deposit (${tx.entryNumber || 'Contra'}) → ${tx.targetAccountName || dst.name}`,
        paymentMode: 'Cash',
        date: dt,
        notes: tx.notes || '',
        isManual: true,
        raw: tx,
      });
      rawEvents.push({
        id: `${tid}_in`,
        rawTxnId: tid,
        source: 'CONTRA',
        txnType: 'BANK_DEPOSIT',
        channel: dst.channel,
        direction: 'IN',
        amount: amt,
        accountId: dst.id,
        accountName: tx.targetAccountName || dst.name,
        referenceNumber: tx.referenceNumber || tx.entryNumber || '',
        partyName: `From ${tx.accountName || src.name}`,
        title: `Cash Deposit (${tx.entryNumber || 'Contra'}) ← ${tx.accountName || src.name}`,
        paymentMode: 'Bank Transfer',
        date: dt,
        notes: tx.notes || '',
        isManual: true,
        raw: tx,
      });
    } else if (type === 'BANK_WITHDRAWAL') {
      const src = resolveAccountRef(tx.accountId, 'BANK');
      const dst = resolveAccountRef(tx.targetAccountId, 'CASH');
      rawEvents.push({
        id: `${tid}_out`,
        rawTxnId: tid,
        source: 'CONTRA',
        txnType: 'BANK_WITHDRAWAL',
        channel: src.channel,
        direction: 'OUT',
        amount: amt,
        accountId: src.id,
        accountName: tx.accountName || src.name,
        referenceNumber: tx.referenceNumber || tx.entryNumber || '',
        partyName: `Withdrawn to ${tx.targetAccountName || dst.name}`,
        title: `Bank Withdrawal (${tx.entryNumber || 'Contra'}) → ${tx.targetAccountName || dst.name}`,
        paymentMode: 'Bank Transfer',
        date: dt,
        notes: tx.notes || '',
        isManual: true,
        raw: tx,
      });
      rawEvents.push({
        id: `${tid}_in`,
        rawTxnId: tid,
        source: 'CONTRA',
        txnType: 'BANK_WITHDRAWAL',
        channel: dst.channel,
        direction: 'IN',
        amount: amt,
        accountId: dst.id,
        accountName: tx.targetAccountName || dst.name,
        referenceNumber: tx.referenceNumber || tx.entryNumber || '',
        partyName: `From ${tx.accountName || src.name}`,
        title: `Cash Withdrawn (${tx.entryNumber || 'Contra'}) ← ${tx.accountName || src.name}`,
        paymentMode: 'Cash',
        date: dt,
        notes: tx.notes || '',
        isManual: true,
        raw: tx,
      });
    } else if (type === 'TRANSFER' || type === 'UPI_SETTLEMENT') {
      const defaultSrcCh = type === 'UPI_SETTLEMENT' ? 'UPI' : 'BANK';
      const src = resolveAccountRef(tx.accountId, defaultSrcCh);
      const dst = resolveAccountRef(tx.targetAccountId, 'BANK');
      rawEvents.push({
        id: `${tid}_out`,
        rawTxnId: tid,
        source: 'CONTRA',
        txnType: type,
        channel: src.channel,
        direction: 'OUT',
        amount: amt,
        accountId: src.id,
        accountName: tx.accountName || src.name,
        referenceNumber: tx.referenceNumber || tx.entryNumber || '',
        partyName: `To ${tx.targetAccountName || dst.name}`,
        title: `${type === 'UPI_SETTLEMENT' ? 'UPI Settlement' : 'Transfer Out'} (${tx.entryNumber || 'TXN'}) → ${tx.targetAccountName || dst.name}`,
        paymentMode: src.channel === 'UPI' ? 'UPI' : 'Bank Transfer',
        date: dt,
        notes: tx.notes || '',
        isManual: true,
        raw: tx,
      });
      rawEvents.push({
        id: `${tid}_in`,
        rawTxnId: tid,
        source: 'CONTRA',
        txnType: type,
        channel: dst.channel,
        direction: 'IN',
        amount: amt,
        accountId: dst.id,
        accountName: tx.targetAccountName || dst.name,
        referenceNumber: tx.referenceNumber || tx.entryNumber || '',
        partyName: `From ${tx.accountName || src.name}`,
        title: `${type === 'UPI_SETTLEMENT' ? 'UPI Settlement' : 'Transfer In'} (${tx.entryNumber || 'TXN'}) ← ${tx.accountName || src.name}`,
        paymentMode: 'Bank Transfer',
        date: dt,
        notes: tx.notes || '',
        isManual: true,
        raw: tx,
      });
    } else {
      const ch = mapModeToBookChannel(tx.paymentMode || (type === 'CASH_IN' || type === 'CASH_OUT' ? 'Cash' : 'Bank Transfer')) || 'CASH';
      const acc = resolveAccountRef(tx.accountId, ch);
      const dir = tx.direction === 'OUT' || type === 'CASH_OUT' ? 'OUT' : 'IN';
      rawEvents.push({
        id: tid,
        rawTxnId: tid,
        source: 'MANUAL',
        txnType: type,
        channel: acc.channel,
        direction: dir,
        amount: amt,
        accountId: acc.id,
        accountName: tx.accountName || acc.name,
        referenceNumber: tx.referenceNumber || tx.entryNumber || '',
        partyName: tx.partyName || tx.category || '-',
        title: `${tx.category || (dir === 'IN' ? 'Cash In' : 'Cash Out')}${tx.partyName ? ` — ${tx.partyName}` : ''}`,
        paymentMode: tx.paymentMode || 'Cash',
        date: dt,
        notes: tx.notes || '',
        isManual: true,
        raw: tx,
      });
    }
  });

  (invoices || []).forEach((inv) => {
    if (!inv || inv.status === 'DRAFT' || inv.status === 'QUOTATION') return;
    const invId = String(inv.id || inv._id || inv.invoiceNumber);
    const payments = Array.isArray(inv.payments) && inv.payments.length > 0 ? inv.payments : null;

    if (payments) {
      payments.forEach((p, idx) => {
        const ch = mapModeToBookChannel(p.method);
        const amt = round2(p.amount);
        if (!ch || amt <= 0) return;
        const acc = resolveAccountRef(p.accountId || '', ch);
        rawEvents.push({
          id: `inv_${invId}_${idx}`,
          source: 'SALE',
          txnType: 'SALE_RECEIPT',
          channel: ch,
          direction: 'IN',
          amount: amt,
          accountId: acc.id,
          accountName: p.accountName || acc.name,
          referenceNumber: p.utr || inv.invoiceNumber || '',
          partyName: cleanCustomerName(inv.customer?.name) || '-',
          title: `Sale Receipt (${inv.invoiceNumber})`,
          paymentMode: p.method || 'Cash',
          date: p.date || inv.date || inv.createdAt || '',
          isManual: false,
        });
      });
    } else {
      const ch = mapModeToBookChannel(inv.paymentMode);
      const amt = round2(inv.paidAmount ?? (ch ? inv.grandTotal : 0));
      if (ch && amt > 0) {
        const acc = resolveAccountRef('', ch);
        rawEvents.push({
          id: `inv_${invId}`,
          source: 'SALE',
          txnType: 'SALE_RECEIPT',
          channel: ch,
          direction: 'IN',
          amount: amt,
          accountId: acc.id,
          accountName: acc.name,
          referenceNumber: inv.invoiceNumber || '',
          partyName: cleanCustomerName(inv.customer?.name) || '-',
          title: `Sale Receipt (${inv.invoiceNumber})`,
          paymentMode: inv.paymentMode || 'Cash',
          date: inv.date || inv.createdAt || '',
          isManual: false,
        });
      }
    }
  });

  (sellReturns || []).forEach((ret) => {
    const ch = mapModeToBookChannel(ret.refundMode);
    const amt = round2(ret.grandTotal);
    if (!ch || amt <= 0) return;
    const acc = resolveAccountRef('', ch);
    rawEvents.push({
      id: `sret_${ret.id || ret._id || ret.returnNumber}`,
      source: 'SALE_RETURN',
      txnType: 'SALE_REFUND',
      channel: ch,
      direction: 'OUT',
      amount: amt,
      accountId: acc.id,
      accountName: acc.name,
      referenceNumber: ret.returnNumber || '',
      partyName: ret.customer?.name || 'Customer',
      title: `Sales Return Refund (${ret.returnNumber})`,
      paymentMode: ret.refundMode,
      date: ret.date || ret.createdAt || '',
      isManual: false,
    });
  });

  (purchasePayments || []).forEach((pm) => {
    const ch = mapModeToBookChannel(pm.method);
    const amt = round2(pm.amount);
    if (!ch || amt <= 0) return;
    const acc = resolveAccountRef(pm.accountId, ch);
    rawEvents.push({
      id: `ppay_${pm.id || pm._id || pm.paymentNumber}`,
      source: 'PURCHASE_PAYMENT',
      txnType: 'SUPPLIER_PAYOUT',
      channel: acc.channel,
      direction: 'OUT',
      amount: amt,
      accountId: acc.id,
      accountName: acc.id && !String(acc.id).startsWith('__default_') ? acc.name : (pm.accountName || acc.name),
      referenceNumber: pm.utr || pm.paymentNumber || '',
      partyName: pm.supplierName || 'Supplier',
      title: `Supplier Payment (${pm.paymentNumber})`,
      paymentMode: pm.method || 'Cash',
      date: pm.date || pm.createdAt || '',
      isManual: false,
    });
  });

  (purchaseReturns || []).forEach((pret) => {
    const ch = mapModeToBookChannel(pret.refundMode);
    const amt = round2(pret.grandTotal);
    if (!ch || amt <= 0) return;
    const acc = resolveAccountRef('', ch);
    rawEvents.push({
      id: `pret_${pret.id || pret._id || pret.returnNumber}`,
      source: 'PURCHASE_RETURN',
      txnType: 'SUPPLIER_REFUND',
      channel: ch,
      direction: 'IN',
      amount: amt,
      accountId: acc.id,
      accountName: acc.name,
      referenceNumber: pret.returnNumber || '',
      partyName: pret.supplier?.name || 'Supplier',
      title: `Purchase Return Refund (${pret.returnNumber})`,
      paymentMode: pret.refundMode,
      date: pret.date || pret.createdAt || '',
      isManual: false,
    });
  });

  (expenses || []).forEach((exp) => {
    if (exp.paymentStatus === 'PENDING') return;
    const ch = mapModeToBookChannel(exp.paymentMode || 'Cash');
    const amt = round2(exp.paidAmount ?? exp.totalAmount ?? exp.amount);
    if (!ch || amt <= 0) return;
    const acc = resolveAccountRef(exp.accountId, ch);
    rawEvents.push({
      id: `exp_${exp.id || exp._id || exp.expenseNumber}`,
      source: 'EXPENSE',
      txnType: 'EXPENSE_OUT',
      channel: ch,
      direction: 'OUT',
      amount: amt,
      accountId: acc.id,
      accountName: acc.name,
      referenceNumber: exp.referenceNumber || exp.expenseNumber || '',
      partyName: exp.vendorName || exp.categoryName || 'Expense',
      title: `Expense: ${exp.title} (${exp.expenseNumber || ''})`,
      paymentMode: exp.paymentMode || 'Cash',
      date: exp.date || exp.createdAt || '',
      isManual: false,
    });
  });

  (khataEntries || []).forEach((entry, idx) => {
    if (!entry || String(entry.type || '').toUpperCase() !== 'CREDIT') return;
    if (entry.referenceInvoice) return;
    const rawMode = String(entry.paymentMode || '').trim();
    if (!rawMode) return;
    const ch = mapModeToBookChannel(rawMode);
    const amt = round2(entry.amount);
    if (!ch || amt <= 0) return;
    const acc = resolveAccountRef(entry.accountId, ch);
    const entryId = String(entry.id || entry._id || `${entry.customerId || 'khata'}_${idx}`);
    rawEvents.push({
      id: `khata_${entryId}`,
      source: 'KHATA_PAYMENT',
      txnType: 'KHATA_RECEIPT',
      channel: acc.channel,
      direction: 'IN',
      amount: amt,
      accountId: acc.id,
      accountName: acc.id && !String(acc.id).startsWith('__default_') ? acc.name : (entry.accountName || acc.name),
      referenceNumber: '',
      partyName: cleanCustomerName(entry.customerName || entry.partyName) || 'Customer',
      title: entry.note ? `Khata Payment — ${entry.note}` : `Khata Payment (${rawMode})`,
      paymentMode: rawMode,
      date: entry.date || entry.createdAt || '',
      isManual: false,
    });
  });

  const chronological = rawEvents.sort((a, b) => {
    const ta = new Date(a.date || 0).getTime();
    const tb = new Date(b.date || 0).getTime();
    if (ta !== tb) return ta - tb;
    if (a.source === 'OPENING' && b.source !== 'OPENING') return -1;
    if (b.source === 'OPENING' && a.source !== 'OPENING') return 1;
    return String(a.id).localeCompare(String(b.id));
  });

  const activeBookTypes = toFilterArray(bookType);
  const activeAccountIds = toFilterArray(accountId);
  const activeSources = toFilterArray(sourceFilter);

  const scopedChrono = chronological.filter((ev) => {
    if (activeBookTypes.length > 0 && !activeBookTypes.includes(ev.channel)) return false;
    if (activeAccountIds.length > 0 && !activeAccountIds.includes(String(ev.accountId))) return false;
    return true;
  });

  const { start, end, label: rangeLabel } = getPurchaseDateRangeBounds(range, now, customStartDate, customEndDate);
  const q = String(search || '').trim().toLowerCase();

  let runningBalance = 0;
  let openingBeforeRange = 0;
  let totalIn = 0;
  let totalOut = 0;
  const rowsAsc: UnifiedLedgerRow[] = [];

  for (const ev of scopedChrono) {
    const delta = ev.direction === 'IN' ? ev.amount : -ev.amount;
    const evDt = new Date(ev.date || 0);

    if (start && !Number.isNaN(evDt.getTime()) && evDt < start) {
      runningBalance = round2(runningBalance + delta);
      openingBeforeRange = runningBalance;
      continue;
    }
    if (end && !Number.isNaN(evDt.getTime()) && evDt > end) {
      continue;
    }

    runningBalance = round2(runningBalance + delta);
    if (ev.source !== 'OPENING') {
      if (delta >= 0) totalIn = round2(totalIn + ev.amount);
      else totalOut = round2(totalOut + ev.amount);
    }

    if (activeSources.length > 0 && !activeSources.includes(ev.source)) continue;

    if (q) {
      const hit =
        (ev.title || '').toLowerCase().includes(q) ||
        (ev.partyName || '').toLowerCase().includes(q) ||
        (ev.referenceNumber || '').toLowerCase().includes(q) ||
        (ev.accountName || '').toLowerCase().includes(q) ||
        (ev.paymentMode || '').toLowerCase().includes(q);
      if (!hit) continue;
    }

    rowsAsc.push({
      ...ev,
      signedDelta: round2(delta),
      runningBalance,
    });
  }

  return {
    rangeLabel,
    allChronological: chronological,
    rows: rowsAsc.reverse(),
    summary: {
      openingBeforeRange: round2(openingBeforeRange),
      totalIn,
      totalOut,
      netFlow: round2(totalIn - totalOut),
      closingBalance: round2(runningBalance),
      entryCount: rowsAsc.length,
    },
  };
}

export function computeCashBankAccountBalances({
  accounts = [],
  chronological = [],
}: {
  accounts?: FinancialAccount[];
  chronological?: UnifiedLedgerRow[];
} = {}) {
  const balanceByAccountId = new Map<string, number>();
  let cashInHand = 0;
  let bankBalance = 0;
  let upiBalance = 0;

  (accounts || []).forEach((a) => {
    const aid = String(a.id || a._id || '');
    if (aid) balanceByAccountId.set(aid, 0);
  });

  (chronological || []).forEach((ev) => {
    const delta = ev.direction === 'IN' ? ev.amount : -ev.amount;
    if (ev.accountId && balanceByAccountId.has(ev.accountId)) {
      balanceByAccountId.set(ev.accountId, round2((balanceByAccountId.get(ev.accountId) || 0) + delta));
    }
    if (ev.channel === 'CASH') cashInHand = round2(cashInHand + delta);
    else if (ev.channel === 'BANK') bankBalance = round2(bankBalance + delta);
    else if (ev.channel === 'UPI') upiBalance = round2(upiBalance + delta);
  });

  const accountRows = (accounts || []).map((a) => {
    const aid = String(a.id || a._id || '');
    return {
      ...a,
      id: aid,
      computedBalance: round2(balanceByAccountId.get(aid) ?? a.currentBalance ?? a.openingBalance ?? 0),
    };
  });

  return {
    accounts: accountRows,
    cashAccounts: accountRows.filter((a) => a.accountType === 'CASH'),
    bankAccounts: accountRows.filter((a) => a.accountType === 'BANK'),
    upiAccounts: accountRows.filter((a) => a.accountType === 'UPI'),
    summary: {
      cashInHand,
      bankBalance,
      upiBalance,
      totalLiquidity: round2(cashInHand + bankBalance + upiBalance),
      bankCount: accountRows.filter((a) => a.accountType === 'BANK' && a.status !== 'INACTIVE').length,
      upiCount: accountRows.filter((a) => a.accountType === 'UPI' && a.status !== 'INACTIVE').length,
    },
  };
}

export function computeDailyClosingSummary({
  chronological = [],
  dailyClosings = [],
  targetDateKey = '',
  now = new Date(),
}: {
  chronological?: UnifiedLedgerRow[];
  dailyClosings?: DailyClosing[];
  targetDateKey?: string;
  now?: Date;
} = {}) {
  const dateKey = targetDateKey || formatCashBankIsoDate(now);

  let openingCash = 0;
  let cashIn = 0;
  let cashOut = 0;
  let openingBank = 0;
  let bankIn = 0;
  let bankOut = 0;
  let openingUpi = 0;
  let upiIn = 0;
  let upiOut = 0;
  const dayTransactions: UnifiedLedgerRow[] = [];

  (chronological || []).forEach((ev) => {
    const evDateKey = ev.source === 'OPENING' ? '1970-01-01' : formatCashBankIsoDate(ev.date || '');
    const delta = ev.direction === 'IN' ? ev.amount : -ev.amount;

    if (!evDateKey || evDateKey < dateKey) {
      if (ev.channel === 'CASH') openingCash = round2(openingCash + delta);
      else if (ev.channel === 'BANK') openingBank = round2(openingBank + delta);
      else if (ev.channel === 'UPI') openingUpi = round2(openingUpi + delta);
    } else if (evDateKey === dateKey) {
      dayTransactions.push(ev);
      if (ev.channel === 'CASH') {
        if (ev.direction === 'IN') cashIn = round2(cashIn + ev.amount);
        else cashOut = round2(cashOut + ev.amount);
      } else if (ev.channel === 'BANK') {
        if (ev.direction === 'IN') bankIn = round2(bankIn + ev.amount);
        else bankOut = round2(bankOut + ev.amount);
      } else if (ev.channel === 'UPI') {
        if (ev.direction === 'IN') upiIn = round2(upiIn + ev.amount);
        else upiOut = round2(upiOut + ev.amount);
      }
    }
  });

  const expectedClosingCash = round2(openingCash + cashIn - cashOut);
  const closingBankTotal = round2(openingBank + bankIn - bankOut);
  const closingUpiTotal = round2(openingUpi + upiIn - upiOut);
  const existingClosing = (dailyClosings || []).find((c) => c.dateKey === dateKey) || null;
  const countedCash = existingClosing ? round2(existingClosing.countedCash) : expectedClosingCash;
  const cashVariance = existingClosing ? round2(countedCash - expectedClosingCash) : 0;

  return {
    dateKey,
    openingCash,
    cashInTotal: cashIn,
    cashOutTotal: cashOut,
    expectedClosingCash,
    countedCash,
    cashVariance,
    openingBankTotal: openingBank,
    bankInTotal: bankIn,
    bankOutTotal: bankOut,
    closingBankTotal,
    openingUpiTotal: openingUpi,
    upiInTotal: upiIn,
    upiOutTotal: upiOut,
    closingUpiTotal,
    totalClosingLiquidity: round2(expectedClosingCash + closingBankTotal + closingUpiTotal),
    existingClosing,
    dayTransactions: dayTransactions.slice().reverse(),
  };
}

export function resolveFinancialAccountSelection(
  financialAccounts: Partial<FinancialAccount>[] = [],
  mode = 'Cash'
): {
  channel: 'CASH' | 'BANK' | 'UPI';
  accounts: Partial<FinancialAccount>[];
  defaultAccount: Partial<FinancialAccount> | null;
  defaultAccountId: string;
} {
  const mapped = mapModeToBookChannel(mode);
  const channel = mapped || 'CASH';
  const activeSorted = (Array.isArray(financialAccounts) ? financialAccounts : [])
    .filter((acc) => String(acc?.status || 'ACTIVE').toUpperCase() !== 'INACTIVE')
    .sort((a, b) => Number(Boolean(b?.isDefault)) - Number(Boolean(a?.isDefault)));

  const accounts = activeSorted.filter(
    (acc) => String(acc?.accountType || '').toUpperCase() === channel
  );
  const defaultAccount = accounts.find((acc) => acc?.isDefault) || accounts[0] || null;
  const defaultAccountId = defaultAccount
    ? String(defaultAccount.id || defaultAccount._id || '')
    : '';

  return {
    channel,
    accounts,
    defaultAccount,
    defaultAccountId,
  };
}

export function formatFinancialAccountOptionLabel(
  acc: Partial<FinancialAccount> | null | undefined,
  channel: 'CASH' | 'BANK' | 'UPI' = 'BANK',
  primaryFallback = ''
): string {
  if (!acc) return primaryFallback || '';
  if (channel === 'UPI') {
    const base = acc.name || acc.upiId || primaryFallback;
    const details = [
      acc.upiId && acc.upiId !== base ? acc.upiId : '',
      acc.upiProvider || '',
    ].filter(Boolean);
    return details.length ? `${base} (${details.join(' · ')})` : String(base || '');
  }
  if (channel === 'CASH') {
    return String(acc.name || primaryFallback || 'Cash Drawer');
  }
  const base = acc.name || acc.bankName || primaryFallback;
  const digits = String(acc.accountNumber || '').replace(/\s+/g, '');
  const maskedAcc = digits.length >= 4 ? `••••${digits.slice(-4)}` : digits;
  const details = [
    acc.bankName && acc.bankName !== base ? acc.bankName : '',
    maskedAcc,
  ].filter(Boolean);
  return details.length ? `${base} (${details.join(' · ')})` : String(base || '');
}

export function resolveSelectedAccountPayload(
  financialAccounts: Partial<FinancialAccount>[] = [],
  mode = 'Cash',
  accountId = ''
): {
  channel: 'CASH' | 'BANK' | 'UPI';
  paymentAccountId: string;
  paymentAccountName: string;
} {
  const selection = resolveFinancialAccountSelection(financialAccounts, mode);
  const chosen =
    selection.accounts.find((acc) => String(acc?.id || acc?._id || '') === String(accountId || '')) ||
    selection.defaultAccount;
  const resolvedId = chosen ? String(chosen.id || chosen._id || '') : String(accountId || '');
  const resolvedName =
    chosen?.name ||
    (selection.channel === 'BANK'
      ? 'Primary Bank'
      : selection.channel === 'UPI'
        ? 'Primary UPI'
        : 'Cash Drawer');
  return {
    channel: selection.channel,
    paymentAccountId: resolvedId,
    paymentAccountName: resolvedName,
  };
}
