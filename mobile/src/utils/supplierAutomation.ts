/**
 * Mobile Supplier Management Automation Engine (TypeScript strict + Node 26 ESM safe)
 * Mirrors shared/supplierAutomation.js identically for 100% web/server/mobile parity.
 */
import type {
  Purchase,
  PurchasePayment,
  PurchaseReturn,
  Supplier,
  SupplierLedgerEntryItem,
} from '../types';

function toFilterArray(val?: string | string[] | null): string[] {
  if (val == null) return [];
  const list = Array.isArray(val) ? val : [val];
  return list
    .map((x) => String(x ?? '').trim())
    .filter((x) => x !== '' && x.toLowerCase() !== 'all');
}

export const SUPPLIER_PAYMENT_TERMS = [
  'Due on Receipt',
  'Net 7',
  'Net 15',
  'Net 30',
  'Net 45',
  'Net 60',
] as const;

export interface SupplierLedgerStatementRow extends SupplierLedgerEntryItem {
  entryKind: 'OPENING' | 'PURCHASE' | 'PAYMENT' | 'RETURN' | 'ADJUSTMENT';
  amount: number;
  signedDelta: number;
  runningBalance: number;
}

export interface SupplierOpenBillRow {
  id: string;
  purchaseNumber: string;
  supplierInvoiceNumber: string;
  date: string;
  dueDateIso: string;
  grandTotal: number;
  paidAmount: number;
  dueAmount: number;
  daysOverdue: number;
  isOverdue: boolean;
  bucket: string;
}

export interface SupplierOutstandingRow {
  id: string;
  name: string;
  companyName: string;
  phone: string;
  gstin: string;
  paymentTerms: string;
  creditLimit: number;
  payableBalance: number;
  openBillsCount: number;
  openBillsDue: number;
  overdueBillsCount: number;
  overdueAmount: number;
  maxDaysOverdue: number;
  oldestDueDateIso: string;
  creditUtilizationPct: number;
  isOverCreditLimit: boolean;
  buckets: {
    current: number;
    d1_7: number;
    d8_15: number;
    d16_30: number;
    d30Plus: number;
  };
  openBills: SupplierOpenBillRow[];
}

function round2(n: number | string | undefined): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function cleanDigits(val?: string): string {
  return String(val || '').replace(/[^0-9]/g, '');
}

function normalizePhoneTail(phone?: string): string {
  const digits = cleanDigits(phone);
  return digits.length > 10 ? digits.slice(-10) : digits;
}

function formatIsoDate(d: string | Date): string {
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parsePaymentTermDays(paymentTerm = ''): number {
  const clean = String(paymentTerm || '').trim().toLowerCase();
  if (!clean || clean === 'due on receipt' || clean === 'immediate' || clean === 'cash on delivery' || clean === 'cod') {
    return 0;
  }
  const match = clean.match(/net\s*(\d+)/i) || clean.match(/(\d+)\s*day/i);
  if (match) return Math.max(0, Math.min(365, Number(match[1]) || 0));
  return 0;
}

function computeDueDate(baseDate: string | Date | undefined, paymentTerm = '', explicitDueDate?: string): Date {
  if (explicitDueDate) {
    const parsedExplicit = new Date(
      String(explicitDueDate).includes('T') ? explicitDueDate : `${explicitDueDate}T23:59:59`
    );
    if (!Number.isNaN(parsedExplicit.getTime())) return parsedExplicit;
  }
  const base = baseDate ? new Date(baseDate) : new Date();
  const validBase = Number.isNaN(base.getTime()) ? new Date() : base;
  const termDays = parsePaymentTermDays(paymentTerm);
  const out = new Date(validBase);
  out.setDate(out.getDate() + termDays);
  return out;
}

function toStartOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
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

function computePurchaseAging(purchase: Partial<Purchase>, now = new Date()) {
  if (purchase?.status === 'DRAFT') {
    return {
      isDue: false,
      isOverdue: false,
      daysOverdue: 0,
      dueAmount: 0,
      dueDate: purchase?.date ? new Date(purchase.date) : new Date(now),
      dueDateIso: formatIsoDate(purchase?.date || now),
      bucket: 'Draft',
    };
  }
  const dueAmount = round2(Math.max(0, Number(purchase?.dueAmount) || 0));
  const dueDate = computeDueDate(
    purchase?.date || purchase?.createdAt,
    purchase?.paymentTerm || '',
    purchase?.dueDate
  );

  if (dueAmount <= 0.01) {
    return {
      isDue: false,
      isOverdue: false,
      daysOverdue: 0,
      dueAmount: 0,
      dueDate,
      dueDateIso: formatIsoDate(dueDate),
      bucket: 'Paid',
    };
  }

  const todayStart = toStartOfDay(now).getTime();
  const dueStart = toStartOfDay(dueDate).getTime();
  const diffDays = Math.floor((todayStart - dueStart) / 86400000);
  const daysOverdue = Math.max(0, diffDays);
  const isOverdue = diffDays > 0;

  let bucket = 'Current';
  if (daysOverdue >= 1 && daysOverdue <= 7) bucket = '1-7 Days';
  else if (daysOverdue >= 8 && daysOverdue <= 15) bucket = '8-15 Days';
  else if (daysOverdue >= 16 && daysOverdue <= 30) bucket = '16-30 Days';
  else if (daysOverdue > 30) bucket = '30+ Days';

  return {
    isDue: true,
    isOverdue,
    daysOverdue,
    dueAmount,
    dueDate,
    dueDateIso: formatIsoDate(dueDate),
    bucket,
  };
}

function isWithinDateBounds(dateVal: string | undefined, start: Date | null, end: Date | null): boolean {
  if (!start && !end) return true;
  if (!dateVal) return false;
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return false;
  if (start && d < start) return false;
  if (end && d > end) return false;
  return true;
}

export function computeSupplierLedgerStatement({
  entries = [],
  range = 'all',
  customStartDate = '',
  customEndDate = '',
  entryKindFilter = 'ALL',
  now = new Date(),
}: {
  entries?: SupplierLedgerEntryItem[];
  range?: string;
  customStartDate?: string;
  customEndDate?: string;
  entryKindFilter?: string | string[];
  now?: Date;
} = {}) {
  const chronological = [...(entries || [])].sort((a, b) => {
    const da = new Date(a.date || a.createdAt || 0).getTime();
    const db = new Date(b.date || b.createdAt || 0).getTime();
    if (da !== db) return da - db;
    return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
  });

  const { start, end } = getPurchaseDateRangeBounds(range, now, customStartDate, customEndDate);
  let running = 0;
  let openingBalanceBeforeRange = 0;
  let periodCredit = 0;
  let periodDebit = 0;
  const rowsAsc: SupplierLedgerStatementRow[] = [];

  const activeKinds = toFilterArray(entryKindFilter);
  for (const entry of chronological) {
    const amt = round2(Math.abs(Number(entry.amount) || 0));
    const isCredit = entry.type === 'CREDIT';
    const delta = isCredit ? amt : -amt;
    const entryDate = new Date(entry.date || entry.createdAt || 0);

    if (start && !Number.isNaN(entryDate.getTime()) && entryDate < start) {
      running = round2(running + delta);
      openingBalanceBeforeRange = running;
      continue;
    }

    if (end && !Number.isNaN(entryDate.getTime()) && entryDate > end) {
      continue;
    }

    running = round2(running + delta);
    if (isCredit) periodCredit = round2(periodCredit + amt);
    else periodDebit = round2(periodDebit + amt);

    const kind = (entry.entryKind || (isCredit ? 'PURCHASE' : 'PAYMENT')) as SupplierLedgerStatementRow['entryKind'];
    if (activeKinds.length > 0 && !activeKinds.includes(kind)) {
      continue;
    }

    rowsAsc.push({
      ...entry,
      entryKind: kind,
      amount: amt,
      signedDelta: delta,
      runningBalance: running,
    });
  }

  return {
    rows: rowsAsc.reverse(),
    summary: {
      openingBalanceBeforeRange: round2(openingBalanceBeforeRange),
      totalCreditPayable: periodCredit,
      totalDebitSettled: periodDebit,
      closingBalance: round2(running),
      entryCount: rowsAsc.length,
    },
  };
}

export function computeSupplierOutstandingSummary({
  suppliers = [],
  purchases = [],
  now = new Date(),
}: {
  suppliers?: Supplier[];
  purchases?: Purchase[];
  now?: Date;
} = {}) {
  const supplierById = new Map<string, Supplier>();
  const supplierByPhone = new Map<string, Supplier>();
  const supplierByName = new Map<string, Supplier>();

  (suppliers || []).forEach((s) => {
    const sid = String(s.id || s._id || '');
    if (sid) supplierById.set(sid, s);
    const pTail = normalizePhoneTail(s.phone);
    if (pTail) supplierByPhone.set(pTail, s);
    const nm = String(s.name || '').trim().toLowerCase();
    if (nm) supplierByName.set(nm, s);
  });

  const matchSupplier = (supRef: Partial<Supplier> = {}) => {
    const sid = String(supRef.id || '');
    if (sid && sid !== 'walk-in' && supplierById.has(sid)) return supplierById.get(sid) || null;
    const pTail = normalizePhoneTail(supRef.phone);
    if (pTail && supplierByPhone.has(pTail)) return supplierByPhone.get(pTail) || null;
    const nm = String(supRef.name || '').trim().toLowerCase();
    if (nm && nm !== 'walk-in supplier' && supplierByName.has(nm)) return supplierByName.get(nm) || null;
    return null;
  };

  const rowsMap = new Map<string, SupplierOutstandingRow>();
  const initRow = (sup: Supplier | null, fallbackKey = '', fallbackName = 'Walk-in Supplier') => {
    const sid = sup ? String(sup.id || sup._id) : fallbackKey;
    if (!rowsMap.has(sid)) {
      const creditLimit = round2(sup?.creditLimit || 0);
      const payableBalance = round2(sup?.balance || 0);
      rowsMap.set(sid, {
        id: sid,
        name: sup?.name || fallbackName,
        companyName: sup?.companyName || '',
        phone: sup?.phone || '',
        gstin: sup?.gstin || '',
        paymentTerms: sup?.paymentTerms || 'Due on Receipt',
        creditLimit,
        payableBalance,
        openBillsCount: 0,
        openBillsDue: 0,
        overdueBillsCount: 0,
        overdueAmount: 0,
        maxDaysOverdue: 0,
        oldestDueDateIso: '',
        creditUtilizationPct: creditLimit > 0 ? Math.min(999, Math.round((Math.max(0, payableBalance) / creditLimit) * 100)) : 0,
        isOverCreditLimit: creditLimit > 0 && payableBalance > creditLimit,
        buckets: {
          current: 0,
          d1_7: 0,
          d8_15: 0,
          d16_30: 0,
          d30Plus: 0,
        },
        openBills: [],
      });
    }
    return rowsMap.get(sid)!;
  };

  (suppliers || []).forEach((s) => initRow(s));

  const globalBuckets = {
    current: { label: 'Current', count: 0, amount: 0 },
    d1_7: { label: '1-7 Days', count: 0, amount: 0 },
    d8_15: { label: '8-15 Days', count: 0, amount: 0 },
    d16_30: { label: '16-30 Days', count: 0, amount: 0 },
    d30Plus: { label: '30+ Days', count: 0, amount: 0 },
  };

  (purchases || []).forEach((pur) => {
    if (pur?.status === 'DRAFT') return;
    const aging = computePurchaseAging(pur, now);
    if (!aging.isDue) return;

    const matched = matchSupplier(pur.supplier);
    const row = matched
      ? initRow(matched)
      : initRow(
          null,
          `walkin_${String(pur.supplier?.name || 'Walk-in Supplier').toLowerCase()}`,
          pur.supplier?.name || 'Walk-in Supplier'
        );

    row.openBillsCount += 1;
    row.openBillsDue = round2(row.openBillsDue + aging.dueAmount);
    if (!matched) {
      row.payableBalance = round2(row.payableBalance + aging.dueAmount);
    }

    if (aging.isOverdue) {
      row.overdueBillsCount += 1;
      row.overdueAmount = round2(row.overdueAmount + aging.dueAmount);
      if (aging.daysOverdue > row.maxDaysOverdue) {
        row.maxDaysOverdue = aging.daysOverdue;
      }
    }

    if (aging.dueDateIso && (!row.oldestDueDateIso || aging.dueDateIso < row.oldestDueDateIso)) {
      row.oldestDueDateIso = aging.dueDateIso;
    }

    if (aging.bucket === 'Current') {
      row.buckets.current = round2(row.buckets.current + aging.dueAmount);
      globalBuckets.current.count += 1;
      globalBuckets.current.amount = round2(globalBuckets.current.amount + aging.dueAmount);
    } else if (aging.bucket === '1-7 Days') {
      row.buckets.d1_7 = round2(row.buckets.d1_7 + aging.dueAmount);
      globalBuckets.d1_7.count += 1;
      globalBuckets.d1_7.amount = round2(globalBuckets.d1_7.amount + aging.dueAmount);
    } else if (aging.bucket === '8-15 Days') {
      row.buckets.d8_15 = round2(row.buckets.d8_15 + aging.dueAmount);
      globalBuckets.d8_15.count += 1;
      globalBuckets.d8_15.amount = round2(globalBuckets.d8_15.amount + aging.dueAmount);
    } else if (aging.bucket === '16-30 Days') {
      row.buckets.d16_30 = round2(row.buckets.d16_30 + aging.dueAmount);
      globalBuckets.d16_30.count += 1;
      globalBuckets.d16_30.amount = round2(globalBuckets.d16_30.amount + aging.dueAmount);
    } else if (aging.bucket === '30+ Days') {
      row.buckets.d30Plus = round2(row.buckets.d30Plus + aging.dueAmount);
      globalBuckets.d30Plus.count += 1;
      globalBuckets.d30Plus.amount = round2(globalBuckets.d30Plus.amount + aging.dueAmount);
    }

    row.openBills.push({
      id: pur.id || pur._id || '',
      purchaseNumber: pur.purchaseNumber,
      supplierInvoiceNumber: pur.supplierInvoiceNumber || '',
      date: pur.date || pur.createdAt || '',
      dueDateIso: aging.dueDateIso || formatIsoDate(pur.date || now),
      grandTotal: round2(pur.grandTotal),
      paidAmount: round2(pur.paidAmount),
      dueAmount: aging.dueAmount,
      daysOverdue: aging.daysOverdue,
      isOverdue: aging.isOverdue,
      bucket: aging.bucket,
    });
  });

  const rows = Array.from(rowsMap.values())
    .map((r) => ({
      ...r,
      openBills: r.openBills.sort((a, b) => (a.dueDateIso || '').localeCompare(b.dueDateIso || '')),
    }))
    .sort((a, b) => (b.payableBalance - a.payableBalance) || (b.overdueAmount - a.overdueAmount));

  const dueRows = rows.filter((r) => r.payableBalance > 0.01 || r.openBillsDue > 0.01);

  return {
    rows,
    dueRows,
    summary: {
      totalSuppliers: rows.length,
      totalSuppliersWithDue: dueRows.length,
      totalPayableOutstanding: round2(rows.reduce((s, r) => s + Math.max(0, r.payableBalance), 0)),
      totalOpenBillsDue: round2(rows.reduce((s, r) => s + r.openBillsDue, 0)),
      totalOverdueAmount: round2(rows.reduce((s, r) => s + r.overdueAmount, 0)),
      overdueSuppliersCount: rows.filter((r) => r.overdueAmount > 0.01).length,
      overCreditLimitCount: rows.filter((r) => r.isOverCreditLimit).length,
      buckets: globalBuckets,
    },
  };
}

export function computeSupplierPaymentHistory({
  payments = [],
  suppliers = [],
  supplierId = 'all',
  method = 'all',
  range = 'all',
  customStartDate = '',
  customEndDate = '',
  search = '',
  now = new Date(),
}: {
  payments?: PurchasePayment[];
  suppliers?: Supplier[];
  supplierId?: string | string[];
  method?: string | string[];
  range?: string;
  customStartDate?: string;
  customEndDate?: string;
  search?: string;
  now?: Date;
} = {}) {
  const { start, end } = getPurchaseDateRangeBounds(range, now, customStartDate, customEndDate);
  const q = String(search || '').trim().toLowerCase();

  const activeSupplierIds = toFilterArray(supplierId);
  const activeMethods = toFilterArray(method).map((m) => m.toLowerCase());
  const targetSuppliers = activeSupplierIds
    .map((sid) => (suppliers || []).find((s) => String(s.id || s._id) === String(sid)))
    .filter(Boolean) as Supplier[];
  const targetPhoneTails = targetSuppliers.map((s) => normalizePhoneTail(s.phone)).filter(Boolean);
  const targetNames = targetSuppliers.map((s) => String(s.name || '').trim().toLowerCase()).filter(Boolean);

  const rows = (payments || [])
    .filter((pm) => {
      if (!isWithinDateBounds(pm.date || pm.createdAt, start, end)) return false;

      if (activeSupplierIds.length > 0) {
        const sameId = activeSupplierIds.includes(String(pm.supplierId || ''));
        const pmPhoneTail = normalizePhoneTail(pm.supplierPhone);
        const samePhone = Boolean(pmPhoneTail && targetPhoneTails.includes(pmPhoneTail));
        const sameName = targetNames.includes(String(pm.supplierName || '').trim().toLowerCase());
        if (!sameId && !samePhone && !sameName) return false;
      }

      if (activeMethods.length > 0 && !activeMethods.includes(String(pm.method || '').toLowerCase())) {
        return false;
      }

      if (q) {
        const hit =
          (pm.paymentNumber || '').toLowerCase().includes(q) ||
          (pm.supplierName || '').toLowerCase().includes(q) ||
          (pm.purchaseNumber || '').toLowerCase().includes(q) ||
          (pm.utr || '').toLowerCase().includes(q) ||
          (pm.note || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    })
    .sort((a, b) => new Date(b.date || b.createdAt || 0).getTime() - new Date(a.date || a.createdAt || 0).getTime());

  let totalAmount = 0;
  let cashAmount = 0;
  let upiAmount = 0;
  let bankAmount = 0;
  let cardAmount = 0;
  let chequeAmount = 0;

  rows.forEach((pm) => {
    const amt = round2(pm.amount);
    totalAmount = round2(totalAmount + amt);
    const m = String(pm.method || 'Cash').toLowerCase();
    if (m.includes('upi')) upiAmount = round2(upiAmount + amt);
    else if (m.includes('bank') || m.includes('neft') || m.includes('rtgs')) bankAmount = round2(bankAmount + amt);
    else if (m.includes('card')) cardAmount = round2(cardAmount + amt);
    else if (m.includes('cheque')) chequeAmount = round2(chequeAmount + amt);
    else cashAmount = round2(cashAmount + amt);
  });

  return {
    rows,
    summary: {
      totalCount: rows.length,
      totalAmount,
      cashAmount,
      upiAmount,
      bankAmount,
      cardAmount,
      chequeAmount,
      averageAmount: rows.length > 0 ? round2(totalAmount / rows.length) : 0,
    },
  };
}

export function computeSupplierPurchaseHistory({
  purchases = [],
  purchaseReturns = [],
  suppliers = [],
  supplierId = 'all',
  status = 'all',
  range = 'all',
  customStartDate = '',
  customEndDate = '',
  search = '',
  now = new Date(),
}: {
  purchases?: Purchase[];
  purchaseReturns?: PurchaseReturn[];
  suppliers?: Supplier[];
  supplierId?: string | string[];
  status?: string | string[];
  range?: string;
  customStartDate?: string;
  customEndDate?: string;
  search?: string;
  now?: Date;
} = {}) {
  const { start, end } = getPurchaseDateRangeBounds(range, now, customStartDate, customEndDate);
  const q = String(search || '').trim().toLowerCase();

  const activeSupplierIds = toFilterArray(supplierId);
  const activeStatuses = toFilterArray(status);
  const targetSuppliers = activeSupplierIds
    .map((sid) => (suppliers || []).find((s) => String(s.id || s._id) === String(sid)))
    .filter(Boolean) as Supplier[];
  const targetPhoneTails = targetSuppliers.map((s) => normalizePhoneTail(s.phone)).filter(Boolean);
  const targetNames = targetSuppliers.map((s) => String(s.name || '').trim().toLowerCase()).filter(Boolean);

  const matchesSupplier = (supObj: Partial<Supplier> = {}) => {
    if (activeSupplierIds.length === 0) return true;
    if (activeSupplierIds.includes(String(supObj.id || ''))) return true;
    const tail = normalizePhoneTail(supObj.phone);
    if (tail && targetPhoneTails.includes(tail)) return true;
    if (targetNames.includes(String(supObj.name || '').trim().toLowerCase())) return true;
    return false;
  };

  const filteredPurchases = (purchases || [])
    .filter((p) => {
      if (!isWithinDateBounds(p.date || p.createdAt, start, end)) return false;
      if (!matchesSupplier(p.supplier)) return false;

      if (activeStatuses.length > 0) {
        const billStatusMatches = activeStatuses.some((st) => {
          if (st === 'DRAFT') return p.status === 'DRAFT';
          if (st === 'COMPLETED') return p.status !== 'DRAFT' && Number(p.dueAmount) <= 0.01;
          if (st === 'DUE') return p.status !== 'DRAFT' && Number(p.dueAmount) > 0.01;
          if (st === 'PARTIAL') return p.status === 'PAID_PARTIAL';
          return false;
        });
        if (!billStatusMatches) return false;
      }

      if (q) {
        const hitHeader =
          (p.purchaseNumber || '').toLowerCase().includes(q) ||
          (p.supplierInvoiceNumber || '').toLowerCase().includes(q) ||
          (p.supplier?.name || '').toLowerCase().includes(q);
        const hitItems = (p.items || []).some((it) => (it.name || '').toLowerCase().includes(q));
        if (!hitHeader && !hitItems) return false;
      }
      return true;
    })
    .sort((a, b) => new Date(b.date || b.createdAt || 0).getTime() - new Date(a.date || a.createdAt || 0).getTime());

  const filteredReturns = (purchaseReturns || [])
    .filter((r) => {
      if (!isWithinDateBounds(r.date || r.createdAt, start, end)) return false;
      if (!matchesSupplier(r.supplier)) return false;
      if (q) {
        const hitHeader =
          (r.returnNumber || '').toLowerCase().includes(q) ||
          (r.originalPurchaseNumber || '').toLowerCase().includes(q) ||
          (r.supplier?.name || '').toLowerCase().includes(q);
        const hitItems = (r.items || []).some((it) => (it.name || '').toLowerCase().includes(q));
        if (!hitHeader && !hitItems) return false;
      }
      return true;
    })
    .sort((a, b) => new Date(b.date || b.createdAt || 0).getTime() - new Date(a.date || a.createdAt || 0).getTime());

  const finalBills = filteredPurchases.filter((p) => p.status !== 'DRAFT');
  const draftBills = filteredPurchases.filter((p) => p.status === 'DRAFT');

  const grossAmount = round2(finalBills.reduce((s, p) => s + (Number(p.grandTotal) || 0), 0));
  const paidAmount = round2(finalBills.reduce((s, p) => s + (Number(p.paidAmount) || 0), 0));
  const dueAmount = round2(finalBills.reduce((s, p) => s + (Number(p.dueAmount) || 0), 0));
  const inputTaxTotal = round2(finalBills.reduce((s, p) => s + (Number(p.taxTotal) || 0), 0));
  const returnsAmount = round2(filteredReturns.reduce((s, r) => s + (Number(r.grandTotal) || 0), 0));
  const totalUnits = round2(
    finalBills.reduce(
      (s, p) => s + (p.items || []).reduce((qs, it) => qs + (Number(it.quantity) || 0), 0),
      0
    )
  );

  return {
    purchases: filteredPurchases,
    returns: filteredReturns,
    summary: {
      billCount: finalBills.length,
      draftCount: draftBills.length,
      returnCount: filteredReturns.length,
      grossAmount,
      returnsAmount,
      netAmount: round2(Math.max(0, grossAmount - returnsAmount)),
      paidAmount,
      dueAmount,
      inputTaxTotal,
      totalUnits,
    },
  };
}
