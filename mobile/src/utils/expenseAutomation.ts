/**
 * Mobile Expense Management Automation Engine (TypeScript strict + Node 26 ESM safe)
 * Mirrors shared/expenseAutomation.js identically for 100% web/server/mobile parity.
 */
import type { Expense, ExpenseCategory, RecurringExpense } from '../types';

function toFilterArray(val?: string | string[] | null): string[] {
  if (val == null) return [];
  const list = Array.isArray(val) ? val : [val];
  return list
    .map((x) => String(x ?? '').trim())
    .filter((x) => x !== '' && x.toLowerCase() !== 'all');
}

export const EXPENSE_PAYMENT_MODES = [
  'Cash',
  'UPI',
  'Bank Transfer',
  'Card',
  'Cheque',
  'Petty Cash',
] as const;

export const EXPENSE_FREQUENCIES = [
  { id: 'daily', label: 'Daily' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'biweekly', label: 'Bi-Weekly' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'quarterly', label: 'Quarterly' },
  { id: 'yearly', label: 'Yearly' },
] as const;

export const EXPENSE_CATEGORY_COLORS = [
  '#4f46e5',
  '#0ea5e9',
  '#10b981',
  '#f59e0b',
  '#ef4444',
  '#8b5cf6',
  '#ec4899',
  '#14b8a6',
  '#f97316',
  '#64748b',
] as const;

function round2(n: number | string | undefined): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatExpenseIsoDate(d: string | number | Date): string {
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

export function formatExpenseMonthKey(d: string | number | Date): string {
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}`;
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

function isWithinDateBounds(dateVal: string | undefined, start: Date | null, end: Date | null): boolean {
  if (!start && !end) return true;
  if (!dateVal) return false;
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return false;
  if (start && d < start) return false;
  if (end && d > end) return false;
  return true;
}

export function computeExpenseBreakdown({
  amount = 0,
  gstRate = 0,
  isTaxInclusive = false,
  paidAmount,
  paymentStatus = 'PAID',
}: {
  amount?: number | string;
  gstRate?: number | string;
  isTaxInclusive?: boolean;
  paidAmount?: number | string;
  paymentStatus?: string;
} = {}) {
  const rawAmt = Math.max(0, round2(amount));
  const rate = Math.max(0, Math.min(100, Number(gstRate) || 0));

  let baseAmount = rawAmt;
  let gstAmount = 0;
  let totalAmount = rawAmt;

  if (rate > 0 && rawAmt > 0) {
    if (isTaxInclusive) {
      gstAmount = round2((rawAmt * rate) / (100 + rate));
      baseAmount = round2(rawAmt - gstAmount);
      totalAmount = rawAmt;
    } else {
      gstAmount = round2((rawAmt * rate) / 100);
      baseAmount = rawAmt;
      totalAmount = round2(rawAmt + gstAmount);
    }
  }

  let resolvedStatus: 'PAID' | 'PENDING' | 'PARTIAL' =
    paymentStatus === 'PENDING' || paymentStatus === 'PARTIAL' ? paymentStatus : 'PAID';

  let resolvedPaid =
    paidAmount !== undefined && paidAmount !== ''
      ? Math.max(0, Math.min(totalAmount, round2(paidAmount)))
      : resolvedStatus === 'PENDING'
      ? 0
      : totalAmount;

  if (resolvedStatus === 'PENDING') {
    resolvedPaid = 0;
  } else if (resolvedPaid >= totalAmount - 0.01 && totalAmount > 0) {
    resolvedStatus = 'PAID';
    resolvedPaid = totalAmount;
  } else if (resolvedPaid > 0.01 && resolvedPaid < totalAmount - 0.01) {
    resolvedStatus = 'PARTIAL';
  } else if (totalAmount > 0 && resolvedPaid <= 0.01) {
    resolvedStatus = 'PENDING';
    resolvedPaid = 0;
  }

  const dueAmount = round2(Math.max(0, totalAmount - resolvedPaid));

  return {
    baseAmount,
    gstRate: rate,
    gstAmount,
    totalAmount,
    paidAmount: resolvedPaid,
    dueAmount,
    paymentStatus: resolvedStatus,
    isTaxInclusive: Boolean(isTaxInclusive),
  };
}

export function advanceExpenseRecurringDate(
  dateInput?: string | Date,
  frequency = 'monthly',
  intervalCount = 1
): Date {
  const base = dateInput ? new Date(dateInput) : new Date();
  const valid = Number.isNaN(base.getTime()) ? new Date() : new Date(base);
  const count = Math.max(1, Number(intervalCount) || 1);
  const freq = String(frequency || 'monthly').toLowerCase();

  if (freq === 'daily') {
    valid.setDate(valid.getDate() + count);
    return valid;
  }
  if (freq === 'weekly') {
    valid.setDate(valid.getDate() + 7 * count);
    return valid;
  }
  if (freq === 'biweekly') {
    valid.setDate(valid.getDate() + 14 * count);
    return valid;
  }
  if (freq === 'quarterly' || freq === 'monthly' || freq === 'yearly') {
    const monthsToAdd = freq === 'yearly' ? 12 * count : freq === 'quarterly' ? 3 * count : count;
    const origDay = valid.getDate();
    valid.setDate(1);
    valid.setMonth(valid.getMonth() + monthsToAdd);
    const maxDay = new Date(valid.getFullYear(), valid.getMonth() + 1, 0).getDate();
    valid.setDate(Math.min(origDay, maxDay));
    return valid;
  }
  valid.setMonth(valid.getMonth() + count);
  return valid;
}

export function estimateMonthlyRecurringExpense(schedules: RecurringExpense[] = [], now = new Date()) {
  let monthlyCommitment = 0;
  let activeCount = 0;
  let pausedCount = 0;
  let dueNowCount = 0;
  const nowTs = now.getTime();

  (schedules || []).forEach((s) => {
    if (s?.status === 'PAUSED') {
      pausedCount += 1;
      return;
    }
    if (s?.status !== 'ACTIVE') return;
    activeCount += 1;
    const nextTs = new Date(s?.nextRunDate || 0).getTime();
    if (!Number.isNaN(nextTs) && nextTs <= nowTs) {
      dueNowCount += 1;
    }
    const amt = Number(s?.totalAmount ?? s?.amount) || 0;
    const interval = Math.max(1, Number(s?.intervalCount) || 1);
    const freq = String(s?.frequency || 'monthly').toLowerCase();

    if (freq === 'daily') monthlyCommitment += (amt * 30) / interval;
    else if (freq === 'weekly') monthlyCommitment += (amt * 4.333) / interval;
    else if (freq === 'biweekly') monthlyCommitment += (amt * 2.167) / interval;
    else if (freq === 'quarterly') monthlyCommitment += amt / (3 * interval);
    else if (freq === 'yearly') monthlyCommitment += amt / (12 * interval);
    else monthlyCommitment += amt / interval;
  });

  return {
    activeCount,
    pausedCount,
    dueNowCount,
    monthlyCommitment: round2(monthlyCommitment),
    yearlyProjection: round2(monthlyCommitment * 12),
  };
}

export function computeExpenseCategorySummary({
  expenses = [],
  categories = [],
  monthKey = '',
  range = 'all',
  customStartDate = '',
  customEndDate = '',
  now = new Date(),
}: {
  expenses?: Expense[];
  categories?: ExpenseCategory[];
  monthKey?: string;
  range?: string;
  customStartDate?: string;
  customEndDate?: string;
  now?: Date;
} = {}) {
  const effectiveMonthKey = monthKey || formatExpenseMonthKey(now);
  const useExplicitBounds = range !== 'all' || Boolean(customStartDate || customEndDate);
  const { start, end } = useExplicitBounds
    ? getPurchaseDateRangeBounds(range, now, customStartDate, customEndDate)
    : { start: null, end: null };

  const catMap = new Map<
    string,
    {
      id: string;
      name: string;
      color: string;
      description: string;
      monthlyBudget: number;
      isTaxDeductible: boolean;
      status: string;
      periodAmount: number;
      periodBaseAmount: number;
      periodGstAmount: number;
      periodCount: number;
      currentMonthAmount: number;
      currentMonthCount: number;
      budgetUtilizationPct: number;
      isOverBudget: boolean;
      sharePct: number;
    }
  >();

  const ensureCat = (key: string, template: Partial<ExpenseCategory> | null = null) => {
    const k = String(key || 'general').toLowerCase();
    if (!catMap.has(k)) {
      catMap.set(k, {
        id: template ? String(template.id || template._id || key) : key,
        name: template?.name || key || 'Uncategorized',
        color: template?.color || '#64748b',
        description: template?.description || '',
        monthlyBudget: round2(template?.monthlyBudget || 0),
        isTaxDeductible: template?.isTaxDeductible !== false,
        status: template?.status || 'ACTIVE',
        periodAmount: 0,
        periodBaseAmount: 0,
        periodGstAmount: 0,
        periodCount: 0,
        currentMonthAmount: 0,
        currentMonthCount: 0,
        budgetUtilizationPct: 0,
        isOverBudget: false,
        sharePct: 0,
      });
    }
    return catMap.get(k)!;
  };

  (categories || []).forEach((c) => {
    const cid = String(c.id || c._id || c.name);
    ensureCat(c.name || cid, c);
  });

  const findCatBucket = (exp: Expense) => {
    const cname = String(exp.categoryName || '').trim();
    const cid = String(exp.categoryId || '').trim();
    if (cid) {
      for (const row of catMap.values()) {
        if (String(row.id) === cid) return row;
      }
    }
    if (cname && catMap.has(cname.toLowerCase())) {
      return catMap.get(cname.toLowerCase())!;
    }
    return ensureCat(cname || 'General', {
      id: cid || cname || 'general',
      name: cname || 'General',
      color: '#64748b',
      monthlyBudget: 0,
      isTaxDeductible: true,
      status: 'ACTIVE',
    });
  };

  let grandTotal = 0;

  (expenses || []).forEach((exp) => {
    const totalAmt = round2(exp.totalAmount ?? exp.amount);
    const gstAmt = round2(exp.gstAmount || 0);
    const baseAmt = round2(exp.baseAmount ?? Math.max(0, totalAmt - gstAmt));
    const bucket = findCatBucket(exp);

    const mKey = formatExpenseMonthKey(exp.date || exp.createdAt || '');
    if (mKey && mKey === effectiveMonthKey) {
      bucket.currentMonthAmount = round2(bucket.currentMonthAmount + totalAmt);
      bucket.currentMonthCount += 1;
    }

    if (useExplicitBounds && !isWithinDateBounds(exp.date || exp.createdAt, start, end)) {
      return;
    }

    bucket.periodAmount = round2(bucket.periodAmount + totalAmt);
    bucket.periodBaseAmount = round2(bucket.periodBaseAmount + baseAmt);
    bucket.periodGstAmount = round2(bucket.periodGstAmount + gstAmt);
    bucket.periodCount += 1;
    grandTotal = round2(grandTotal + totalAmt);
  });

  const rows = Array.from(catMap.values())
    .map((r) => {
      const budget = r.monthlyBudget;
      const util = budget > 0 ? Math.min(999, Math.round((r.currentMonthAmount / budget) * 100)) : 0;
      const share = grandTotal > 0 ? round2((r.periodAmount / grandTotal) * 100) : 0;
      return {
        ...r,
        budgetUtilizationPct: util,
        isOverBudget: budget > 0 && r.currentMonthAmount > budget,
        sharePct: share,
      };
    })
    .sort((a, b) => b.periodAmount - a.periodAmount || b.currentMonthAmount - a.currentMonthAmount);

  const totalBudget = round2(rows.reduce((s, r) => s + r.monthlyBudget, 0));
  const currentMonthSpend = round2(rows.reduce((s, r) => s + r.currentMonthAmount, 0));

  return {
    rows,
    summary: {
      totalCategories: rows.length,
      activeCategories: rows.filter((r) => r.status !== 'INACTIVE').length,
      totalBudget,
      currentMonthSpend,
      overBudgetCount: rows.filter((r) => r.isOverBudget).length,
      periodSpend: grandTotal,
    },
  };
}

export function computeDailyMonthlyExpenses({
  expenses = [],
  mode = 'daily',
  monthKey = '',
  year = '',
  categoryFilter = 'all',
  paymentMode = 'all',
  search = '',
  now = new Date(),
}: {
  expenses?: Expense[];
  mode?: 'daily' | 'monthly';
  monthKey?: string;
  year?: string;
  categoryFilter?: string | string[];
  paymentMode?: string | string[];
  search?: string;
  now?: Date;
} = {}) {
  const effectiveMonthKey = monthKey || formatExpenseMonthKey(now);
  const effectiveYear = String(year || now.getFullYear());
  const q = String(search || '').trim().toLowerCase();

  const filtered = (expenses || []).filter((exp) => {
    const expDate = exp.date || exp.createdAt;
    if (!expDate) return false;
    if (mode === 'daily') {
      if (effectiveMonthKey && effectiveMonthKey !== 'all' && formatExpenseMonthKey(expDate) !== effectiveMonthKey) {
        return false;
      }
    } else if (effectiveYear && effectiveYear !== 'all') {
      const d = new Date(expDate);
      if (Number.isNaN(d.getTime()) || String(d.getFullYear()) !== effectiveYear) {
        return false;
      }
    }

    const activeCats = toFilterArray(categoryFilter);
    if (activeCats.length > 0) {
      const catId = String(exp.categoryId || '');
      const catName = String(exp.categoryName || '').trim().toLowerCase();
      const matchedCat = activeCats.some(
        (c) => catId === String(c) || catName === String(c).trim().toLowerCase()
      );
      if (!matchedCat) return false;
    }

    const activeModes = toFilterArray(paymentMode).map((m) => m.toLowerCase());
    if (activeModes.length > 0 && !activeModes.includes(String(exp.paymentMode || '').toLowerCase())) {
      return false;
    }

    if (q) {
      const hit =
        (exp.title || '').toLowerCase().includes(q) ||
        (exp.expenseNumber || '').toLowerCase().includes(q) ||
        (exp.categoryName || '').toLowerCase().includes(q) ||
        (exp.vendorName || '').toLowerCase().includes(q) ||
        (exp.notes || '').toLowerCase().includes(q);
      if (!hit) return false;
    }
    return true;
  });

  const groupMap = new Map<
    string,
    {
      periodKey: string;
      label: string;
      count: number;
      totalAmount: number;
      paidAmount: number;
      dueAmount: number;
      gstAmount: number;
      categoryTotals: Record<string, number>;
      topCategory: string;
      items: Expense[];
    }
  >();

  let totalSpend = 0;
  let paidSpend = 0;
  let pendingSpend = 0;
  let totalGst = 0;
  let recurringSpend = 0;

  filtered.forEach((exp) => {
    const iso = formatExpenseIsoDate(exp.date || exp.createdAt || '');
    const mKey = formatExpenseMonthKey(exp.date || exp.createdAt || '');
    const periodKey = mode === 'daily' ? iso : mKey;
    if (!periodKey) return;

    if (!groupMap.has(periodKey)) {
      let label = periodKey;
      if (mode === 'daily') {
        const dt = new Date(`${periodKey}T00:00:00`);
        label = Number.isNaN(dt.getTime())
          ? periodKey
          : dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', weekday: 'short' });
      } else {
        const [y, m] = periodKey.split('-').map(Number);
        const dt = new Date(y, (m || 1) - 1, 1);
        label = Number.isNaN(dt.getTime())
          ? periodKey
          : dt.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
      }
      groupMap.set(periodKey, {
        periodKey,
        label,
        count: 0,
        totalAmount: 0,
        paidAmount: 0,
        dueAmount: 0,
        gstAmount: 0,
        categoryTotals: {},
        topCategory: '-',
        items: [],
      });
    }

    const totalAmt = round2(exp.totalAmount ?? exp.amount);
    const paidAmt = exp.paymentStatus === 'PENDING' ? 0 : round2(exp.paidAmount ?? totalAmt);
    const dueAmt = round2(exp.dueAmount ?? Math.max(0, totalAmt - paidAmt));
    const gstAmt = round2(exp.gstAmount || 0);

    const g = groupMap.get(periodKey)!;
    g.count += 1;
    g.totalAmount = round2(g.totalAmount + totalAmt);
    g.paidAmount = round2(g.paidAmount + paidAmt);
    g.dueAmount = round2(g.dueAmount + dueAmt);
    g.gstAmount = round2(g.gstAmount + gstAmt);
    const cName = exp.categoryName || 'General';
    g.categoryTotals[cName] = round2((g.categoryTotals[cName] || 0) + totalAmt);
    g.items.push(exp);

    totalSpend = round2(totalSpend + totalAmt);
    paidSpend = round2(paidSpend + paidAmt);
    pendingSpend = round2(pendingSpend + dueAmt);
    totalGst = round2(totalGst + gstAmt);
    if (exp.isRecurringGenerated || exp.recurringExpenseId) {
      recurringSpend = round2(recurringSpend + totalAmt);
    }
  });

  const rows = Array.from(groupMap.values())
    .map((g) => {
      const sortedCats = Object.entries(g.categoryTotals).sort((a, b) => b[1] - a[1]);
      return {
        ...g,
        topCategory: sortedCats[0]?.[0] || '-',
        items: g.items.sort(
          (a, b) => new Date(b.date || b.createdAt || 0).getTime() - new Date(a.date || a.createdAt || 0).getTime()
        ),
      };
    })
    .sort((a, b) => b.periodKey.localeCompare(a.periodKey));

  const maxPeriodSpend = rows.reduce((m, r) => Math.max(m, r.totalAmount), 0);
  const highestRow = rows.reduce<{ label: string; totalAmount: number } | null>(
    (best, r) => (!best || r.totalAmount > best.totalAmount ? r : best),
    null
  );

  return {
    rows,
    maxPeriodSpend,
    summary: {
      periodCount: rows.length,
      expenseCount: filtered.length,
      totalSpend,
      paidSpend,
      pendingSpend,
      totalGst,
      recurringSpend,
      averagePerPeriod: rows.length > 0 ? round2(totalSpend / rows.length) : 0,
      highestPeriodLabel: highestRow?.label || '-',
      highestPeriodAmount: highestRow?.totalAmount || 0,
    },
  };
}

export function computeExpenseReport({
  expenses = [],
  categories = [],
  recurringExpenses = [],
  range = 'this_month',
  customStartDate = '',
  customEndDate = '',
  categoryFilter = 'all',
  paymentMode = 'all',
  paymentStatus = 'all',
  search = '',
  now = new Date(),
}: {
  expenses?: Expense[];
  categories?: ExpenseCategory[];
  recurringExpenses?: RecurringExpense[];
  range?: string;
  customStartDate?: string;
  customEndDate?: string;
  categoryFilter?: string | string[];
  paymentMode?: string | string[];
  paymentStatus?: string | string[];
  search?: string;
  now?: Date;
} = {}) {
  const { start, end, label: rangeLabel } = getPurchaseDateRangeBounds(range, now, customStartDate, customEndDate);
  const q = String(search || '').trim().toLowerCase();

  const categoryLookup = new Map<string, ExpenseCategory>();
  (categories || []).forEach((c) => {
    const cid = String(c.id || c._id || '');
    if (cid) categoryLookup.set(cid, c);
    if (c.name) categoryLookup.set(c.name.trim().toLowerCase(), c);
  });

  const filtered = (expenses || [])
    .filter((exp) => {
      if (!isWithinDateBounds(exp.date || exp.createdAt, start, end)) return false;

      const activeCats = toFilterArray(categoryFilter);
      if (activeCats.length > 0) {
        const expCatId = String(exp.categoryId || '');
        const expCatName = String(exp.categoryName || '').trim().toLowerCase();
        const matchedCat = activeCats.some(
          (c) => expCatId === String(c) || expCatName === String(c).trim().toLowerCase()
        );
        if (!matchedCat) return false;
      }

      const activeModes = toFilterArray(paymentMode).map((m) => m.toLowerCase());
      if (activeModes.length > 0 && !activeModes.includes(String(exp.paymentMode || '').toLowerCase())) {
        return false;
      }

      const activeStatuses = toFilterArray(paymentStatus);
      if (activeStatuses.length > 0 && !activeStatuses.includes(String(exp.paymentStatus || 'PAID'))) {
        return false;
      }

      if (q) {
        const hit =
          (exp.title || '').toLowerCase().includes(q) ||
          (exp.expenseNumber || '').toLowerCase().includes(q) ||
          (exp.categoryName || '').toLowerCase().includes(q) ||
          (exp.vendorName || '').toLowerCase().includes(q) ||
          (exp.referenceNumber || '').toLowerCase().includes(q) ||
          (exp.notes || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    })
    .sort((a, b) => new Date(b.date || b.createdAt || 0).getTime() - new Date(a.date || a.createdAt || 0).getTime());

  let totalAmount = 0;
  let baseAmount = 0;
  let gstAmount = 0;
  let paidAmount = 0;
  let pendingAmount = 0;
  let taxDeductibleAmount = 0;
  let recurringGeneratedAmount = 0;

  const catTotalsMap = new Map<
    string,
    { name: string; color: string; monthlyBudget: number; count: number; amount: number; gstAmount: number }
  >();
  const modeTotalsMap = new Map<string, { mode: string; count: number; amount: number }>();
  const vendorTotalsMap = new Map<
    string,
    { vendorName: string; count: number; amount: number; pendingAmount: number }
  >();
  const monthTrendMap = new Map<
    string,
    { monthKey: string; label: string; count: number; amount: number; gstAmount: number }
  >();

  filtered.forEach((exp) => {
    const total = round2(exp.totalAmount ?? exp.amount);
    const gst = round2(exp.gstAmount || 0);
    const base = round2(exp.baseAmount ?? Math.max(0, total - gst));
    const paid = exp.paymentStatus === 'PENDING' ? 0 : round2(exp.paidAmount ?? total);
    const due = round2(exp.dueAmount ?? Math.max(0, total - paid));

    totalAmount = round2(totalAmount + total);
    baseAmount = round2(baseAmount + base);
    gstAmount = round2(gstAmount + gst);
    paidAmount = round2(paidAmount + paid);
    pendingAmount = round2(pendingAmount + due);
    if (exp.isRecurringGenerated || exp.recurringExpenseId) {
      recurringGeneratedAmount = round2(recurringGeneratedAmount + total);
    }

    const catObj =
      categoryLookup.get(String(exp.categoryId || '')) ||
      categoryLookup.get(String(exp.categoryName || '').trim().toLowerCase());
    if (!catObj || catObj.isTaxDeductible !== false) {
      taxDeductibleAmount = round2(taxDeductibleAmount + total);
    }

    const cName = catObj?.name || exp.categoryName || 'General';
    if (!catTotalsMap.has(cName)) {
      catTotalsMap.set(cName, {
        name: cName,
        color: catObj?.color || '#64748b',
        monthlyBudget: round2(catObj?.monthlyBudget || 0),
        count: 0,
        amount: 0,
        gstAmount: 0,
      });
    }
    const cBucket = catTotalsMap.get(cName)!;
    cBucket.count += 1;
    cBucket.amount = round2(cBucket.amount + total);
    cBucket.gstAmount = round2(cBucket.gstAmount + gst);

    const modeName = exp.paymentMode || 'Cash';
    if (!modeTotalsMap.has(modeName)) {
      modeTotalsMap.set(modeName, { mode: modeName, count: 0, amount: 0 });
    }
    const mBucket = modeTotalsMap.get(modeName)!;
    mBucket.count += 1;
    mBucket.amount = round2(mBucket.amount + total);

    const vName = String(exp.vendorName || '').trim() || 'Direct / Unassigned';
    if (!vendorTotalsMap.has(vName)) {
      vendorTotalsMap.set(vName, { vendorName: vName, count: 0, amount: 0, pendingAmount: 0 });
    }
    const vBucket = vendorTotalsMap.get(vName)!;
    vBucket.count += 1;
    vBucket.amount = round2(vBucket.amount + total);
    vBucket.pendingAmount = round2(vBucket.pendingAmount + due);

    const mKey = formatExpenseMonthKey(exp.date || exp.createdAt || '');
    if (mKey) {
      if (!monthTrendMap.has(mKey)) {
        const [y, m] = mKey.split('-').map(Number);
        const dt = new Date(y, (m || 1) - 1, 1);
        monthTrendMap.set(mKey, {
          monthKey: mKey,
          label: Number.isNaN(dt.getTime())
            ? mKey
            : dt.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }),
          count: 0,
          amount: 0,
          gstAmount: 0,
        });
      }
      const tBucket = monthTrendMap.get(mKey)!;
      tBucket.count += 1;
      tBucket.amount = round2(tBucket.amount + total);
      tBucket.gstAmount = round2(tBucket.gstAmount + gst);
    }
  });

  const categoryBreakdown = Array.from(catTotalsMap.values())
    .map((c) => ({
      ...c,
      sharePct: totalAmount > 0 ? round2((c.amount / totalAmount) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const modeBreakdown = Array.from(modeTotalsMap.values())
    .map((m) => ({
      ...m,
      sharePct: totalAmount > 0 ? round2((m.amount / totalAmount) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const vendorBreakdown = Array.from(vendorTotalsMap.values())
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 15);

  const monthlyTrend = Array.from(monthTrendMap.values()).sort((a, b) =>
    a.monthKey.localeCompare(b.monthKey)
  );

  const recurringEstimate = estimateMonthlyRecurringExpense(recurringExpenses, now);

  return {
    rangeLabel,
    rows: filtered,
    categoryBreakdown,
    modeBreakdown,
    vendorBreakdown,
    monthlyTrend,
    summary: {
      totalCount: filtered.length,
      totalAmount,
      baseAmount,
      gstAmount,
      paidAmount,
      pendingAmount,
      taxDeductibleAmount,
      recurringGeneratedAmount,
      averageExpense: filtered.length > 0 ? round2(totalAmount / filtered.length) : 0,
      topCategoryName: categoryBreakdown[0]?.name || '-',
      topCategoryAmount: categoryBreakdown[0]?.amount || 0,
      activeRecurringCount: recurringEstimate.activeCount,
      monthlyRecurringCommitment: recurringEstimate.monthlyCommitment,
    },
  };
}
