import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  LuTrendingUp,
  LuShoppingBag,
  LuUsers,
  LuTriangleAlert,
  LuReceipt,
  LuPackageCheck,
  LuPackage,
  LuFilter,
  LuRotateCcw,
  LuBanknote,
  LuQrCode,
  LuCreditCard,
  LuBookOpen,
  LuDollarSign,
  LuChevronLeft,
  LuChevronRight,
  LuArrowRight,
  LuClock,
  LuArrowUpRight,
  LuChartColumn,
  LuTruck,
  LuWallet,
  LuCalendarCheck,
  LuHandCoins,
  LuLandmark,
  LuSmartphone,
  LuVault
} from 'react-icons/lu';
import Pagination from './Pagination';
import { usePageHeader } from '../utils/pageHeader';
import { useTranslation } from '../context/LanguageContext';
import { toggleMultiFilterValue } from '../../shared/filterUtils';
import { sanitizeCustomerName } from '../../shared/invoiceAutomation';
import { buildUnifiedCashBankLedger, computeCashBankAccountBalances } from '../../shared/cashBankAutomation';
import { computeRojgarAttendanceReport, formatHoursAsClock } from '../../shared/rojgarAutomation';
import { computeSupplierOutstandingSummary } from '../../shared/supplierAutomation';
import { getProductTypeShortLabel, isStockTrackedProduct, normalizeProductType } from '../../shared/productTypes';
import MultiSelectFilter from './common/MultiSelectFilter';
import VariantStockChips from './common/VariantStockChips';

function parseDashboardDate(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const raw = String(value).trim();
  const dateOnly = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    const parsed = new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]));
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatDashboardDateKey(value) {
  const parsed = parseDashboardDate(value);
  if (!parsed) return '';
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  return `${parsed.getFullYear()}-${month}-${day}`;
}

const ATTENDANCE_STATUS_META = {
  PRESENT: { label: 'Present', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200/80', dot: 'bg-emerald-500' },
  HALF_DAY: { label: 'Half Day', badge: 'bg-amber-50 text-amber-700 border-amber-200/80', dot: 'bg-amber-500' },
  ABSENT: { label: 'Absent', badge: 'bg-rose-50 text-rose-700 border-rose-200/80', dot: 'bg-rose-500' },
  LEAVE: { label: 'Leave', badge: 'bg-blue-50 text-blue-700 border-blue-200/80', dot: 'bg-blue-500' }
};

function resolveDashboardPurchaseDue(purchase) {
  if (purchase?.dueAmount !== undefined && purchase?.dueAmount !== null) {
    return Math.max(0, Number(purchase.dueAmount) || 0);
  }
  return Math.max(
    0,
    (Number(purchase?.grandTotal) || 0) -
      (Number(purchase?.paidAmount) || 0) -
      (Number(purchase?.returnedCreditApplied) || 0)
  );
}

export default function DashboardScreen({ 
  stats = {}, 
  products = [], 
  invoices = [], 
  customers = [],
  suppliers = [],
  purchases = [],
  purchaseReturns = [],
  expenses = [],
  rojgarWorkers = [],
  rojgarEntries = [],
  financialAccounts = [],
  cashBankTxns = [],
  sellReturns = [],
  purchasePayments = [],
  khataEntries = [],
  onNavigate,
  onSelectInvoice,
  onOpenSupplierLedger
}) {
  const { t } = useTranslation();
  const [dateFilter, setDateFilter] = useState('all'); // 'all', 'today', 'yesterday', '7days', 'this_month', 'last_month', 'custom'
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');

  // 10-Slot Pagination States
  const PAGE_SIZE = 10;
  const [invoicePage, setInvoicePage] = useState(1);
  const [invoiceModeFilters, setInvoiceModeFilters] = useState([]);
  const [stockPage, setStockPage] = useState(1);
  const [stockTab, setStockTab] = useState('all'); // 'all' | 'low_stock'
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerTab, setLedgerTab] = useState('all'); // 'all' | 'due' | 'active'
  const [supplierLedgerPage, setSupplierLedgerPage] = useState(1);
  const [supplierLedgerTab, setSupplierLedgerTab] = useState('all'); // 'all' | 'due' | 'active'
  const [attendanceWorkerFilters, setAttendanceWorkerFilters] = useState([]); // [] = All Employees
  const [attendanceSummaryPage, setAttendanceSummaryPage] = useState(1);

  // Reset pagination in the event handlers together with the filter change.
  // This avoids a second render pass from post-render state-sync effects.
  const resetDateFilterPages = () => {
    setInvoicePage(1);
    setLedgerPage(1);
    setSupplierLedgerPage(1);
    setAttendanceSummaryPage(1);
  };
  const handleDateFilterChange = (nextFilter) => {
    setDateFilter(nextFilter);
    resetDateFilterPages();
  };
  const handleCustomStartDateChange = (value) => {
    setCustomStartDate(value);
    resetDateFilterPages();
  };
  const handleCustomEndDateChange = (value) => {
    setCustomEndDate(value);
    resetDateFilterPages();
  };
  const handleInvoiceModeFiltersChange = (updater) => {
    setInvoiceModeFilters(updater);
    setInvoicePage(1);
  };
  const handleStockTabChange = (tab) => {
    setStockTab(tab);
    setStockPage(1);
  };
  const handleLedgerTabChange = (tab) => {
    setLedgerTab(tab);
    setLedgerPage(1);
  };
  const handleSupplierLedgerTabChange = (tab) => {
    setSupplierLedgerTab(tab);
    setSupplierLedgerPage(1);
  };
  const handleAttendanceWorkerFiltersChange = (next) => {
    setAttendanceWorkerFilters(next);
    setAttendanceSummaryPage(1);
  };

  // 1. Calculate Date Range Bounds
  const rangeInfo = useMemo(() => {
    const now = new Date();
    const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
    const endOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

    if (dateFilter === 'today') {
      const todayStart = startOfDay(now);
      const todayEnd = endOfDay(now);
      return {
        start: todayStart,
        end: todayEnd,
        label: t('Today ({{date}})', { date: now.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) })
      };
    }

    if (dateFilter === 'yesterday') {
      const yesterday = new Date(now);
      yesterday.setDate(yesterday.getDate() - 1);
      return {
        start: startOfDay(yesterday),
        end: endOfDay(yesterday),
        label: t('Yesterday ({{date}})', { date: yesterday.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) })
      };
    }

    if (dateFilter === '7days') {
      const sevenDaysAgo = new Date(now);
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
      return {
        start: startOfDay(sevenDaysAgo),
        end: endOfDay(now),
        label: t('Last 7 Days ({{start}} - {{end}})', {
          start: sevenDaysAgo.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
          end: now.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
        })
      };
    }

    if (dateFilter === 'this_month') {
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      return {
        start: startOfMonth,
        end: endOfDay(now),
        label: t('This Month ({{month}})', { month: now.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) })
      };
    }

    if (dateFilter === 'last_month') {
      const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
      const endOfLastMonth = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
      const lastMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      return {
        start: startOfLastMonth,
        end: endOfLastMonth,
        label: t('Last Month ({{month}})', { month: lastMonthDate.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) })
      };
    }

    if (dateFilter === 'custom') {
      if (!customStartDate && !customEndDate) {
        return { start: null, end: null, label: t('Custom Range (Pick Dates)') };
      }
      const start = customStartDate ? startOfDay(new Date(customStartDate)) : null;
      const end = customEndDate ? endOfDay(new Date(customEndDate)) : null;
      const startStr = customStartDate ? new Date(customStartDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : t('Start');
      const endStr = customEndDate ? new Date(customEndDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : t('Now');
      return {
        start,
        end,
        label: t('Custom: {{start}} to {{end}}', { start: startStr, end: endStr })
      };
    }

    return {
      start: null,
      end: null,
      label: t('All Time')
    };
  }, [dateFilter, customStartDate, customEndDate, t]);

  const isWithinSelectedRange = useCallback((value) => {
    if (dateFilter === 'all') return true;
    const parsed = parseDashboardDate(value);
    if (!parsed) return false;
    if (rangeInfo.start && parsed < rangeInfo.start) return false;
    if (rangeInfo.end && parsed > rangeInfo.end) return false;
    return true;
  }, [dateFilter, rangeInfo]);

  // Product cost lookup mapping for accurate profit calculation
  const productCostMap = useMemo(() => {
    const map = new Map();
    (products || []).forEach(p => {
      const pId = p.id || p._id;
      if (pId) {
        const pCost = Number(p.wholesalePrice) > 0 ? Number(p.wholesalePrice) : (Number(p.costPrice) || 0);
        map.set(String(pId), pCost);
        if (p.variants && Array.isArray(p.variants)) {
          p.variants.forEach(v => {
            const vCost = Number(v.costPrice) > 0 ? Number(v.costPrice) : pCost;
            map.set(`${pId}_${v.id}`, vCost);
          });
        }
      }
    });
    return map;
  }, [products]);

  // 2. Filter Invoices based on Date Range
  const filteredInvoices = useMemo(() => {
    if (!invoices || !Array.isArray(invoices)) return [];
    if (dateFilter === 'all') {
      return [...invoices].sort((a, b) => new Date(b.date || b.createdAt) - new Date(a.date || a.createdAt));
    }

    if (!rangeInfo.start && !rangeInfo.end) {
      return [...invoices].sort((a, b) => new Date(b.date || b.createdAt) - new Date(a.date || a.createdAt));
    }

    return invoices.filter(inv => {
      const dVal = inv.date || inv.createdAt;
      if (!dVal) return false;
      const invDate = new Date(dVal);
      if (isNaN(invDate.getTime())) return false;
      if (rangeInfo.start && invDate < rangeInfo.start) return false;
      if (rangeInfo.end && invDate > rangeInfo.end) return false;
      return true;
    }).sort((a, b) => new Date(b.date || b.createdAt) - new Date(a.date || a.createdAt));
  }, [invoices, dateFilter, rangeInfo]);

  // 3. Dynamic KPIs for Filtered Period (Revenue, Profit, Invoices, Payment Modes)
  const periodStats = useMemo(() => {
    const totalSales = filteredInvoices.reduce((acc, inv) => acc + (Number(inv.grandTotal) || 0), 0);
    const invoiceCount = filteredInvoices.length;
    const avgOrderValue = invoiceCount > 0 ? (totalSales / invoiceCount) : 0;

    let totalCost = 0;
    let cashSales = 0;
    let upiSales = 0;
    let cardSales = 0;
    let udhaarSales = 0;
    let otherSales = 0;

    filteredInvoices.forEach(inv => {
      // Calculate COGS (Cost of goods sold)
      (inv.items || []).forEach(item => {
        let cp = Number(item.costPrice);
        if (!cp || cp === 0) {
          const vKey = item.variantId ? `${item.id}_${item.variantId}` : null;
          if (vKey && productCostMap.has(vKey)) {
            cp = productCostMap.get(vKey);
          } else if (item.id && productCostMap.has(String(item.id))) {
            cp = productCostMap.get(String(item.id));
          } else {
            cp = 0;
          }
        }
        totalCost += (Number(cp) || 0) * (Number(item.quantity) || 1);
      });

      // Calculate Payment mode distribution
      const mode = (inv.paymentMode || 'Cash').toLowerCase();
      const amount = Number(inv.grandTotal) || 0;
      const creditMode = mode.includes('partial') || mode.includes('udhaar') || mode.includes('credit');
      if (creditMode) {
        const paid = Math.min(amount, Math.max(0, Number(inv.paidAmount) || 0));
        const due = Math.max(0, amount - paid);
        let attributedPaid = 0;
        if (paid > 0 && Array.isArray(inv.payments) && inv.payments.length > 0) {
          inv.payments.forEach((p) => {
            const pm = String(p?.method || '').toLowerCase();
            const amt = Math.min(paid - attributedPaid, Math.max(0, Number(p?.amount) || 0));
            if (amt <= 0 || pm.includes('udhaar') || pm.includes('credit')) return;
            attributedPaid += amt;
            if (pm.includes('cash')) cashSales += amt;
            else if (pm.includes('upi') || pm.includes('qr') || pm.includes('online')) upiSales += amt;
            else if (pm.includes('card')) cardSales += amt;
            else otherSales += amt;
          });
        }
        if (paid > attributedPaid) {
          cashSales += (paid - attributedPaid);
        }
        udhaarSales += due;
      } else if (mode.includes('cash')) {
        cashSales += amount;
      } else if (mode.includes('upi') || mode.includes('qr') || mode.includes('online')) {
        upiSales += amount;
      } else if (mode.includes('card')) {
        cardSales += amount;
      } else {
        otherSales += amount;
      }
    });

    const calculatedProfit = Math.max(0, totalSales - totalCost);
    const totalProfit = (dateFilter === 'all' && stats.totalProfit !== undefined && totalCost === 0)
      ? stats.totalProfit
      : calculatedProfit;
    const profitMargin = totalSales > 0 ? ((totalProfit / totalSales) * 100) : 0;

    const customerReceivable = (customers || []).reduce(
      (sum, c) => sum + Math.max(0, Number(c.balance) || 0),
      0
    );
    const pendingUdhaar = dateFilter === 'all'
      ? (stats.pendingUdhaar !== undefined ? stats.pendingUdhaar : customerReceivable)
      : udhaarSales;

    return {
      totalSales: dateFilter === 'all' && stats.totalSales !== undefined ? stats.totalSales : totalSales,
      totalCost,
      totalProfit,
      profitMargin,
      invoiceCount: dateFilter === 'all' && stats.totalInvoices !== undefined ? stats.totalInvoices : invoiceCount,
      pendingUdhaar,
      avgOrderValue,
      cashSales,
      upiSales,
      cardSales,
      udhaarSales,
      otherSales
    };
  }, [filteredInvoices, dateFilter, stats, productCostMap, customers]);

  // 3b. Purchase summary for the selected period (bills, payables & recent purchases)
  const purchaseReport = useMemo(() => {
    const purchaseList = (Array.isArray(purchases) ? purchases : [])
      .filter((purchase) => String(purchase.status || '').toUpperCase() !== 'DRAFT')
      .filter((purchase) => isWithinSelectedRange(purchase.date || purchase.createdAt));

    const total = purchaseList.reduce((sum, purchase) => sum + (Number(purchase.grandTotal) || 0), 0);
    const paid = purchaseList.reduce((sum, purchase) => sum + (Number(purchase.paidAmount) || 0), 0);
    const due = purchaseList.reduce((sum, purchase) => sum + resolveDashboardPurchaseDue(purchase), 0);
    const returnsTotal = (Array.isArray(purchaseReturns) ? purchaseReturns : [])
      .filter((entry) => isWithinSelectedRange(entry.date || entry.createdAt))
      .reduce((sum, entry) => sum + (Number(entry.grandTotal) || 0), 0);

    const recent = [...purchaseList]
      .sort((a, b) => new Date(b.date || b.createdAt || 0) - new Date(a.date || a.createdAt || 0))
      .slice(0, 5)
      .map((purchase) => ({
        id: purchase.id || purchase._id || purchase.purchaseNumber,
        purchaseNumber: purchase.purchaseNumber || '-',
        supplierName: purchase.supplier?.name || 'Walk-in Supplier',
        date: purchase.date || purchase.createdAt,
        total: Number(purchase.grandTotal) || 0,
        due: resolveDashboardPurchaseDue(purchase)
      }));

    const totalPayableOutstanding = computeSupplierOutstandingSummary({
      suppliers: Array.isArray(suppliers) ? suppliers : [],
      purchases: Array.isArray(purchases) ? purchases : []
    }).summary.totalPayableOutstanding;

    return {
      count: purchaseList.length,
      total,
      paid,
      due,
      totalPayableOutstanding,
      pendingPayable: dateFilter === 'all' ? totalPayableOutstanding : due,
      returnsTotal,
      netTotal: Math.max(0, total - returnsTotal),
      recent
    };
  }, [suppliers, purchases, purchaseReturns, dateFilter, isWithinSelectedRange]);

  // 3c. Expense summary & category breakdown for the selected period
  const expenseReport = useMemo(() => {
    const resolveTotal = (expense) => Number(expense.totalAmount ?? expense.amount) || 0;
    const resolveDue = (expense) => {
      if (expense.dueAmount !== undefined && expense.dueAmount !== null) {
        return Math.max(0, Number(expense.dueAmount) || 0);
      }
      const paidAmount = Number(expense.paidAmount);
      if (Number.isFinite(paidAmount)) {
        return Math.max(0, resolveTotal(expense) - paidAmount);
      }
      return String(expense.paymentStatus || '').toUpperCase() === 'PAID' ? 0 : resolveTotal(expense);
    };

    const expenseList = (Array.isArray(expenses) ? expenses : [])
      .filter((expense) => isWithinSelectedRange(expense.date || expense.createdAt));

    const total = expenseList.reduce((sum, expense) => sum + resolveTotal(expense), 0);
    const due = expenseList.reduce((sum, expense) => sum + resolveDue(expense), 0);
    const paid = Math.max(0, total - due);

    const categoryMap = new Map();
    expenseList.forEach((expense) => {
      const name = expense.categoryName || 'General';
      categoryMap.set(name, (categoryMap.get(name) || 0) + resolveTotal(expense));
    });
    const categoryBreakdown = [...categoryMap.entries()]
      .map(([name, amount]) => ({ name, amount }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 5);

    const recent = [...expenseList]
      .sort((a, b) => new Date(b.date || b.createdAt || 0) - new Date(a.date || a.createdAt || 0))
      .slice(0, 5)
      .map((expense) => ({
        id: expense.id || expense._id || expense.expenseNumber,
        expenseNumber: expense.expenseNumber || '-',
        title: expense.title || expense.categoryName || '-',
        categoryName: expense.categoryName || 'General',
        amount: resolveTotal(expense),
        date: expense.date || expense.createdAt
      }));

    return {
      count: expenseList.length,
      total,
      paid,
      due,
      categoryBreakdown,
      topCategory: categoryBreakdown[0]?.name || '',
      recent
    };
  }, [expenses, isWithinSelectedRange]);

  const workerById = useMemo(() => {
    const map = new Map();
    (Array.isArray(rojgarWorkers) ? rojgarWorkers : []).forEach((worker) => {
      const workerId = String(worker.id || worker._id || '');
      if (workerId) map.set(workerId, worker);
    });
    return map;
  }, [rojgarWorkers]);

  const attendanceWorkerOptions = useMemo(() => {
    const options = [];
    workerById.forEach((worker, workerId) => {
      const label = worker.employeeCode
        ? `${worker.name || 'Worker'} (${worker.employeeCode})`
        : (worker.name || 'Worker');
      options.push({ value: workerId, label, raw: true });
    });
    return options.sort((a, b) => a.label.localeCompare(b.label));
  }, [workerById]);

  // 3d. Attendance snapshot for today and the selected period
  const attendanceReport = useMemo(() => {
    const workers = Array.isArray(rojgarWorkers) ? rojgarWorkers : [];
    const activeWorkers = workers.filter(
      (worker) => String(worker.status || 'ACTIVE').toUpperCase() === 'ACTIVE'
    );
    const attendanceWorkers = activeWorkers.filter((worker) => !worker.noAttendanceCheck);

    const attendanceEntries = (Array.isArray(rojgarEntries) ? rojgarEntries : []).filter(
      (entry) => String(entry.entryKind || '').toUpperCase() === 'ATTENDANCE'
    );
    const emptyCounts = () => ({ PRESENT: 0, HALF_DAY: 0, ABSENT: 0, LEAVE: 0 });
    const resolveStatus = (entry) => {
      const status = String(entry.attendanceStatus || '').toUpperCase();
      return Object.prototype.hasOwnProperty.call(ATTENDANCE_STATUS_META, status) ? status : 'PRESENT';
    };

    const todayKey = formatDashboardDateKey(new Date());
    const todayCounts = emptyCounts();
    attendanceEntries.forEach((entry) => {
      const entryKey = entry.dateKey || formatDashboardDateKey(entry.date || entry.createdAt);
      if (entryKey !== todayKey) return;
      todayCounts[resolveStatus(entry)] += 1;
    });

    const selectedWorkerIds = new Set((attendanceWorkerFilters || []).map((id) => String(id)));
    const rangeEntries = attendanceEntries.filter((entry) => {
      if (selectedWorkerIds.size > 0 && !selectedWorkerIds.has(String(entry.workerId || ''))) {
        return false;
      }
      return isWithinSelectedRange(entry.dateKey || entry.date || entry.createdAt);
    });
    const rangeCounts = emptyCounts();
    let totalWage = 0;
    rangeEntries.forEach((entry) => {
      rangeCounts[resolveStatus(entry)] += 1;
      totalWage += Number(entry.amount) || 0;
    });

    const recent = [...rangeEntries]
      .sort((a, b) => new Date(b.date || b.createdAt || 0) - new Date(a.date || a.createdAt || 0))
      .slice(0, 5)
      .map((entry) => ({
        id: entry.id || entry._id || `${entry.workerId}_${entry.dateKey}`,
        workerName: workerById.get(String(entry.workerId || ''))?.name || entry.workerName || 'Worker',
        status: resolveStatus(entry),
        date: entry.date || entry.createdAt,
        dateKey: entry.dateKey || formatDashboardDateKey(entry.date || entry.createdAt)
      }));

    return {
      activeWorkerCount: activeWorkers.length,
      attendanceWorkerCount: attendanceWorkers.length,
      todayCounts,
      rangeCounts,
      rangeCount: rangeEntries.length,
      totalWage,
      recent
    };
  }, [rojgarWorkers, rojgarEntries, workerById, attendanceWorkerFilters, isWithinSelectedRange]);

  const workerSummaryReport = useMemo(
    () =>
      computeRojgarAttendanceReport({
        workers: rojgarWorkers,
        entries: rojgarEntries,
        range: dateFilter,
        customStartDate,
        customEndDate,
        workerId: attendanceWorkerFilters
      }),
    [rojgarWorkers, rojgarEntries, dateFilter, customStartDate, customEndDate, attendanceWorkerFilters]
  );

  const pagedWorkerSummaries = useMemo(() => {
    const start = (attendanceSummaryPage - 1) * PAGE_SIZE;
    return workerSummaryReport.workerSummaries.slice(start, start + PAGE_SIZE);
  }, [workerSummaryReport.workerSummaries, attendanceSummaryPage]);

  // 3e. Live Cash & Bank balances as on today (all movements till now)
  const cashBankReport = useMemo(() => {
    const accounts = Array.isArray(financialAccounts) ? financialAccounts : [];
    const ledger = buildUnifiedCashBankLedger({
      accounts,
      cashBankTxns,
      invoices,
      sellReturns,
      purchasePayments,
      purchaseReturns,
      expenses,
      khataEntries
    });
    const asOn = new Date();
    const pastMovements = (ledger.allChronological || []).filter((event) => {
      const eventDate = parseDashboardDate(event.date);
      return !eventDate || eventDate <= asOn;
    });
    const balances = computeCashBankAccountBalances({
      accounts,
      chronological: pastMovements
    });
    return balances.summary;
  }, [financialAccounts, cashBankTxns, invoices, sellReturns, purchasePayments, purchaseReturns, expenses, khataEntries]);

  const formatMoney = useCallback((value, fractionDigits = 2) =>
    Number(value || 0).toLocaleString('en-IN', {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits
    }), []);

  usePageHeader(
    t('Dashboard & Business Analytics'),
    t('{{range}} • {{count}} {{unit}} • Net profit: ₹{{profit}}', {
      range: rangeInfo.label,
      count: filteredInvoices.length,
      unit: filteredInvoices.length === 1 ? t('bill') : t('bills'),
      profit: Number(periodStats.totalProfit || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    })
  );

  // 1. Low stock catalog items & Stock valuation (consistent with InventoryScreen)
  const { lowStockItems, stockValuation } = useMemo(() => {
    const low = [];
    let valuation = 0;
    (products || []).forEach(p => {
      const stk = Math.max(0, Number(p.stock) || 0);
      if (p.trackingType && p.trackingType !== 'none' && p.trackedValuationTotal !== undefined && p.trackedValuationTotal !== null) {
        valuation += Math.max(0, Number(p.trackedValuationTotal) || 0);
      } else {
        const unitCost = Number(p.wholesalePrice || p.costPrice || p.sellingPrice) || 0;
        valuation += stk * unitCost;
      }
      const isTracked = isStockTrackedProduct(p);
      if (isTracked && stk <= (p.minStockAlert ?? 10)) {
        low.push(p);
      }
    });
    return { lowStockItems: low, stockValuation: valuation };
  }, [products]);

  // 2. Filtered Item Stock List (All Items vs Low Stock)
  const filteredStockList = useMemo(() => {
    if (!products || !Array.isArray(products)) return [];
    const checkLow = (p) =>
      isStockTrackedProduct(p) && Math.max(0, Number(p.stock) || 0) <= (p.minStockAlert ?? 10);
    if (stockTab === 'low_stock') {
      return products.filter(checkLow);
    }
    // Sort low stock first for practical inventory attention, then alphabetically
    return [...products].sort((a, b) => {
      const aLow = checkLow(a);
      const bLow = checkLow(b);
      if (aLow && !bLow) return -1;
      if (!aLow && bLow) return 1;
      return (a.name || '').localeCompare(b.name || '');
    });
  }, [products, stockTab]);

  // 3. Customer Ledger Reports (Activity & Balances aligned with selected date range)
  const ledgerReportList = useMemo(() => {
    if (!customers || !Array.isArray(customers)) return [];

    return customers.map(customer => {
      const cId = String(customer.id || customer._id || '');
      const cPhone = (customer.phone || '').replace(/[^0-9]/g, '');

      // Invoices for this customer inside the selected date range
      const customerInvoices = filteredInvoices.filter(inv => {
        const invCId = String(inv.customer?.id || '');
        const invPhone = (inv.customer?.phone || '').replace(/[^0-9]/g, '');
        return (cId && invCId === cId) || (cPhone && invPhone && cPhone === invPhone);
      });

      const periodSales = customerInvoices.reduce((sum, inv) => sum + (Number(inv.grandTotal) || 0), 0);
      const periodUdhaar = customerInvoices
        .filter(inv => {
          const m = (inv.paymentMode || '').toLowerCase();
          return m.includes('udhaar') || m.includes('credit');
        })
        .reduce((sum, inv) => sum + (Number(inv.grandTotal) || 0), 0);

      const currentBalance = Number(customer.balance) || 0;
      const latestInvoiceDate = customerInvoices.length > 0 
        ? (customerInvoices[0].date || customerInvoices[0].createdAt) 
        : customer.lastTransactionDate;

      return {
        id: cId,
        name: sanitizeCustomerName(customer.name) || '-',
        phone: customer.phone || '',
        currentBalance,
        periodBillsCount: customerInvoices.length,
        periodSales,
        periodUdhaar,
        latestDate: latestInvoiceDate,
        hasActivity: customerInvoices.length > 0
      };
    });
  }, [customers, filteredInvoices]);

  // Filtered Ledger List based on ledgerTab
  const filteredLedgerList = useMemo(() => {
    let list = [...ledgerReportList];
    if (ledgerTab === 'due') {
      list = list.filter(c => c.currentBalance > 0);
    } else if (ledgerTab === 'active') {
      list = list.filter(c => c.hasActivity);
    }

    // Sort: highest balance first, then period purchases
    return list.sort((a, b) => {
      if (b.currentBalance !== a.currentBalance) {
        return b.currentBalance - a.currentBalance;
      }
      return b.periodSales - a.periodSales;
    });
  }, [ledgerReportList, ledgerTab]);

  // 3d. Supplier Ledger Reports (Activity & Balances aligned with selected date range)
  const supplierLedgerReportList = useMemo(() => {
    if (!suppliers || !Array.isArray(suppliers)) return [];

    const normPhoneTail = (value) => {
      const digits = String(value || '').replace(/[^0-9]/g, '');
      return digits.length > 10 ? digits.slice(-10) : digits;
    };

    const periodPurchasesList = (Array.isArray(purchases) ? purchases : [])
      .filter((purchase) => String(purchase?.status || '').toUpperCase() !== 'DRAFT')
      .filter((purchase) => isWithinSelectedRange(purchase.date || purchase.createdAt));

    const periodPaymentsList = (Array.isArray(purchasePayments) ? purchasePayments : [])
      .filter((pm) => isWithinSelectedRange(pm.date || pm.createdAt));

    return suppliers.map((supplier) => {
      const sId = String(supplier.id || supplier._id || '');
      const sPhone = normPhoneTail(supplier.phone);
      const sName = String(supplier.name || '').trim().toLowerCase();

      const matchesSupplier = (refId, refPhone, refName) => {
        const cleanId = String(refId || '');
        if (sId && cleanId && cleanId !== 'walk-in' && cleanId === sId) return true;
        const tail = normPhoneTail(refPhone);
        if (sPhone && tail && sPhone === tail) return true;
        const nameLower = String(refName || '').trim().toLowerCase();
        return Boolean(sName && nameLower && nameLower !== 'walk-in supplier' && nameLower === sName);
      };

      const supPurchases = periodPurchasesList.filter((pur) =>
        matchesSupplier(pur.supplier?.id, pur.supplier?.phone, pur.supplier?.name)
      );
      const supPayments = periodPaymentsList.filter((pm) =>
        matchesSupplier(pm.supplierId, pm.supplierPhone, pm.supplierName)
      );

      const periodPurchases = supPurchases.reduce(
        (sum, pur) => sum + (Number(pur.grandTotal) || 0),
        0
      );
      const periodPayable = supPurchases.reduce(
        (sum, pur) => sum + resolveDashboardPurchaseDue(pur),
        0
      );
      const currentBalance = Number(supplier.balance) || 0;

      return {
        id: sId,
        name: String(supplier.name || '').trim() || '-',
        phone: supplier.phone || '',
        currentBalance,
        periodBillsCount: supPurchases.length,
        periodPurchases,
        periodPayable,
        hasActivity: supPurchases.length > 0 || supPayments.length > 0,
        rawSupplier: supplier
      };
    });
  }, [suppliers, purchases, purchasePayments, isWithinSelectedRange]);

  const filteredSupplierLedgerList = useMemo(() => {
    let list = [...supplierLedgerReportList];
    if (supplierLedgerTab === 'due') {
      list = list.filter((s) => s.currentBalance > 0);
    } else if (supplierLedgerTab === 'active') {
      list = list.filter((s) => s.hasActivity);
    }

    return list.sort((a, b) => {
      if (b.currentBalance !== a.currentBalance) {
        return b.currentBalance - a.currentBalance;
      }
      return b.periodPurchases - a.periodPurchases;
    });
  }, [supplierLedgerReportList, supplierLedgerTab]);

  const displayedInvoices = useMemo(() => {
    if (!invoiceModeFilters.length) return filteredInvoices;
    return filteredInvoices.filter((inv) => {
      const mode = (inv.paymentMode || '').toLowerCase();
      const isUdhaar = mode.includes('udhaar') || mode.includes('credit');
      const hasDue = Number(inv.balanceDue) > 0 || isUdhaar;
      return invoiceModeFilters.some((f) => {
        if (f === 'due') return hasDue;
        if (f === 'udhaar') return isUdhaar;
        return mode === f;
      });
    });
  }, [filteredInvoices, invoiceModeFilters]);

  // 4. 10-Slot Pagination Slices
  const totalInvoicePages = Math.ceil(displayedInvoices.length / PAGE_SIZE) || 1;
  const pagedInvoices = useMemo(() => {
    const start = (invoicePage - 1) * PAGE_SIZE;
    return displayedInvoices.slice(start, start + PAGE_SIZE);
  }, [displayedInvoices, invoicePage]);

  const totalStockPages = Math.ceil(filteredStockList.length / PAGE_SIZE) || 1;
  const pagedStockItems = useMemo(() => {
    const start = (stockPage - 1) * PAGE_SIZE;
    return filteredStockList.slice(start, start + PAGE_SIZE);
  }, [filteredStockList, stockPage]);

  const totalLedgerPages = Math.ceil(filteredLedgerList.length / PAGE_SIZE) || 1;
  const pagedLedgerItems = useMemo(() => {
    const start = (ledgerPage - 1) * PAGE_SIZE;
    return filteredLedgerList.slice(start, start + PAGE_SIZE);
  }, [filteredLedgerList, ledgerPage]);

  const pagedSupplierLedgerItems = useMemo(() => {
    const start = (supplierLedgerPage - 1) * PAGE_SIZE;
    return filteredSupplierLedgerList.slice(start, start + PAGE_SIZE);
  }, [filteredSupplierLedgerList, supplierLedgerPage]);

  const filterPresets = [
    { id: 'all', label: 'All Time' },
    { id: 'today', label: 'Today' },
    { id: 'yesterday', label: 'Yesterday' },
    { id: '7days', label: 'Last 7 Days' },
    { id: 'this_month', label: 'This Month' },
    { id: 'last_month', label: 'Last Month' },
    { id: 'custom', label: 'Custom Range' },
  ];

  return (
    <div className="flex flex-col gap-4 sm:gap-5 pb-8">
      
      {/* Top Date Filter Control Bar */}
      <div className="bg-white p-3 sm:p-3.5 rounded-xl border border-gray-200/80 shadow-2xs flex items-center justify-end">
        {/* Date Filter Preset Pills & Reports Menu Link */}
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-1 md:pb-0 -mx-1 px-1">
          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold theme-soft-btn border transition-colors cursor-pointer shrink-0 flex items-center gap-1"
            title={t('Open comprehensive Reports & Analytics menu')}
          >
            <LuChartColumn className="w-[18px] h-[18px]" />
            <span>{t('Reports Menu')}</span>
          </button>
          <div className="w-px h-5 bg-gray-200 shrink-0 mx-0.5 hidden sm:block"></div>
          {filterPresets.map(preset => {
            const isActive = dateFilter === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleDateFilterChange(preset.id)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                  isActive
                    ? 'bg-gray-900 text-white shadow-2xs'
                    : 'bg-gray-100/80 text-gray-600 border border-transparent theme-hover-item'
                }`}
              >
                {t(preset.label)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Expandable Custom Date Range Selector */}
      {dateFilter === 'custom' && (
        <div className="bg-gray-50 p-3 sm:p-3.5 rounded-xl border border-gray-200/80 flex flex-wrap items-center justify-between gap-3 text-xs animate-in fade-in duration-150">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <span className="font-medium text-gray-700 flex items-center gap-1.5">
              <LuFilter className="w-[18px] h-[18px] text-gray-500" /> {t('Select Date Range:')}
            </span>
            <div className="flex items-center gap-1.5">
              <label className="text-gray-500 text-[11px]">{t('From:')}</label>
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => handleCustomStartDateChange(e.target.value)}
                className="px-2.5 py-1 bg-white border border-gray-200 rounded-md font-mono text-xs text-gray-900 focus:outline-hidden focus:border-gray-900"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <label className="text-gray-500 text-[11px]">{t('To:')}</label>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => handleCustomEndDateChange(e.target.value)}
                className="px-2.5 py-1 bg-white border border-gray-200 rounded-md font-mono text-xs text-gray-900 focus:outline-hidden focus:border-gray-900"
              />
            </div>
          </div>

          {(customStartDate || customEndDate) && (
            <button
              type="button"
              onClick={() => {
                handleCustomStartDateChange('');
                handleCustomEndDateChange('');
              }}
              className="text-gray-500 hover:text-rose-600 hover:bg-rose-50 px-2 py-1 rounded transition-colors flex items-center gap-1 cursor-pointer text-xs"
            >
              <LuRotateCcw className="w-[18px] h-[18px]" /> {t('Clear dates')}
            </button>
          )}
        </div>
      )}

      {/* KPI Cards Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-2.5 sm:gap-3.5">
        
        {/* Total Sales (Gross Revenue) */}
        <div className="bg-white p-3 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] sm:text-xs font-medium text-gray-500">
              {dateFilter === 'all' ? t('Total revenue') : t('Period revenue')}
            </span>
            <LuReceipt className="w-[18px] h-[18px] sm:w-4 sm:h-4 text-gray-400" />
          </div>
          <div className="mt-2 sm:mt-2.5">
            <span className="text-lg sm:text-2xl font-semibold font-mono tabular-nums text-gray-900 block truncate">
              ₹{Number(periodStats.totalSales || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <p className="text-[10px] sm:text-[11px] text-gray-400 mt-0.5 sm:mt-1 truncate">
              {t('Gross sales in period')}
            </p>
          </div>
        </div>

        {/* Total Net Profit */}
        <div className="bg-white p-3 sm:p-4 rounded-xl border border-emerald-200/80 shadow-2xs bg-gradient-to-b from-white to-emerald-50/20">
          <div className="flex items-center justify-between">
            <span className="text-[11px] sm:text-xs font-medium text-emerald-800">
              {dateFilter === 'all' ? t('Total net profit') : t('Period profit')}
            </span>
            <div className="p-1 rounded-md bg-emerald-100/60 text-emerald-700">
              <LuTrendingUp className="w-[18px] h-[18px]" />
            </div>
          </div>
          <div className="mt-2 sm:mt-2.5">
            <span className="text-lg sm:text-2xl font-semibold font-mono tabular-nums text-emerald-700 block truncate">
              ₹{Number(periodStats.totalProfit || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <div className="flex items-center gap-1.5 mt-0.5 sm:mt-1 truncate">
              <span className="inline-flex items-center px-1.5 py-0.2 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800 font-mono">
                {t('{{pct}}% margin', { pct: periodStats.profitMargin.toFixed(1) })}
              </span>
              <span className="text-[10px] text-emerald-600/80 truncate">
                {t('Net profit')}
              </span>
            </div>
          </div>
        </div>

        {/* Total Invoices Issued in Period */}
        <div className="bg-white p-3 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] sm:text-xs font-medium text-gray-500">
              {dateFilter === 'all' ? t('Invoices issued') : t('Period invoices')}
            </span>
            <LuShoppingBag className="w-[18px] h-[18px] sm:w-4 sm:h-4 text-gray-400" />
          </div>
          <div className="mt-2 sm:mt-2.5">
            <span className="text-lg sm:text-2xl font-semibold font-mono tabular-nums text-gray-900 block">
              {periodStats.invoiceCount || 0}
            </span>
            <p className="text-[10px] sm:text-[11px] text-gray-400 mt-0.5 sm:mt-1 truncate">
              {t('Avg bill')}: ₹{Number(periodStats.avgOrderValue || 0).toFixed(0)}
            </p>
          </div>
        </div>

        {/* Khata Udhaar Pending */}
        <div className="bg-white p-3 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] sm:text-xs font-medium text-gray-500 truncate">
              {dateFilter === 'all' ? t('Khata balance') : t('Udhaar in period')}
            </span>
            <LuUsers className="w-[18px] h-[18px] sm:w-4 sm:h-4 text-gray-400 shrink-0" />
          </div>
          <div className="mt-2 sm:mt-2.5">
            <span className="text-lg sm:text-2xl font-semibold font-mono tabular-nums text-amber-700 block truncate">
              ₹{Number(periodStats.pendingUdhaar || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <p className="text-[10px] sm:text-[11px] text-gray-400 mt-0.5 sm:mt-1 truncate">
              {dateFilter === 'all' ? t('Total receivable') : t('Unpaid in this range')}
            </p>
          </div>
        </div>

        {/* Supplier Payable Balance */}
        <button
          type="button"
          onClick={() => onNavigate?.('supplier-outstanding')}
          title={t('Supplier Outstanding')}
          className="text-left bg-white p-3 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs hover:border-rose-300 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] sm:text-xs font-medium text-gray-500 truncate">
              {dateFilter === 'all' ? t('Payable Balance') : t('Payable in period')}
            </span>
            <LuTruck className="w-[18px] h-[18px] sm:w-4 sm:h-4 text-rose-500 shrink-0" />
          </div>
          <div className="mt-2 sm:mt-2.5">
            <span className="text-lg sm:text-2xl font-semibold font-mono tabular-nums text-rose-700 block truncate">
              ₹{Number(purchaseReport.pendingPayable || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
            <p className="text-[10px] sm:text-[11px] text-gray-400 mt-0.5 sm:mt-1 truncate">
              {dateFilter === 'all' ? t('Total payable') : t('Unpaid in this range')}
            </p>
          </div>
        </button>

        {/* Low Stock Items (Catalog Health) */}
        <div className="bg-white p-3 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] sm:text-xs font-medium text-gray-500">{t('Low stock count')}</span>
            <LuTriangleAlert className="w-[18px] h-[18px] sm:w-4 sm:h-4 text-gray-400" />
          </div>
          <div className="mt-2 sm:mt-2.5">
            <span className={`text-lg sm:text-2xl font-semibold font-mono tabular-nums block ${lowStockItems.length > 0 ? 'text-rose-600' : 'text-gray-900'}`}>
              {lowStockItems.length}
            </span>
            <p className="text-[10px] sm:text-[11px] text-gray-400 mt-0.5 sm:mt-1 truncate">
              {lowStockItems.length > 0 ? t('Action required') : t('Catalog healthy')}
            </p>
          </div>
        </div>

        {/* Stock Valuation */}
        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="text-left bg-white p-3 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs hover:border-emerald-300 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] sm:text-xs font-medium text-gray-500">{t('Valuation')}</span>
            <LuPackage className="w-[18px] h-[18px] sm:w-4 sm:h-4 text-emerald-600" />
          </div>
          <div className="mt-2 sm:mt-2.5">
            <span className="text-lg sm:text-2xl font-semibold font-mono tabular-nums text-emerald-700 block truncate">
              ₹{Math.round(stockValuation).toLocaleString('en-IN')}
            </span>
            <p className="text-[10px] sm:text-[11px] text-gray-400 mt-0.5 sm:mt-1 truncate">
              {products.length} {products.length === 1 ? t('product') : t('products')} • {t('Cost basis')}
            </p>
          </div>
        </button>

      </div>

      {/* Cash & Bank Balance (As on Today) */}
      <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-gray-100">
          <div className="min-w-0">
            <h3 className="font-semibold text-gray-900 text-sm flex items-center gap-1.5">
              <span className="p-1 rounded-md bg-indigo-50 text-indigo-700">
                <LuLandmark className="w-[18px] h-[18px]" />
              </span>
              {t('Cash & Bank Balance')}
            </h3>
            <p className="text-[11px] text-gray-400 mt-1 truncate">
              {t('As on {{date}}', {
                date: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
              })}
              {' • '}
              {cashBankReport.bankCount} {t('Bank Accounts')}
              {' • '}
              {cashBankReport.upiCount} {t('UPI Accounts')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('cash-bank-book')}
            className="text-xs font-medium text-gray-600 hover:text-gray-900 transition-colors cursor-pointer flex items-center gap-1 shrink-0"
          >
            <span>{t('Cash Book / Bank Book')}</span>
            <LuArrowRight className="w-[18px] h-[18px]" />
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-2.5 mt-3">
          <div className="p-2.5 sm:p-3 rounded-lg bg-emerald-50/60 border border-emerald-100">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] sm:text-[11px] font-medium text-emerald-700 truncate">{t('Cash in Hand')}</span>
              <LuBanknote className="w-4 h-4 text-emerald-600 shrink-0" />
            </div>
            <span className="mt-1 font-mono text-base sm:text-lg font-semibold text-emerald-950 block truncate">
              ₹{formatMoney(cashBankReport.cashInHand)}
            </span>
          </div>

          <div className="p-2.5 sm:p-3 rounded-lg bg-indigo-50/60 border border-indigo-100">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] sm:text-[11px] font-medium text-indigo-700 truncate">{t('Bank Balance')}</span>
              <LuLandmark className="w-4 h-4 text-indigo-600 shrink-0" />
            </div>
            <span className="mt-1 font-mono text-base sm:text-lg font-semibold text-indigo-950 block truncate">
              ₹{formatMoney(cashBankReport.bankBalance)}
            </span>
          </div>

          <div className="p-2.5 sm:p-3 rounded-lg bg-violet-50/60 border border-violet-100">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] sm:text-[11px] font-medium text-violet-700 truncate">{t('UPI Balance')}</span>
              <LuSmartphone className="w-4 h-4 text-violet-600 shrink-0" />
            </div>
            <span className="mt-1 font-mono text-base sm:text-lg font-semibold text-violet-950 block truncate">
              ₹{formatMoney(cashBankReport.upiBalance)}
            </span>
          </div>

          <div className="p-2.5 sm:p-3 rounded-lg bg-gray-50 border border-gray-200">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] sm:text-[11px] font-medium text-gray-600 truncate">{t('Total Liquidity')}</span>
              <LuVault className="w-4 h-4 text-gray-500 shrink-0" />
            </div>
            <span className="mt-1 font-mono text-base sm:text-lg font-semibold text-gray-900 block truncate">
              ₹{formatMoney(cashBankReport.totalLiquidity)}
            </span>
          </div>
        </div>
      </div>

      {/* Business Modules Overview: Purchase, Sale, Inventory, Expenses & Attendance */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-2.5 sm:gap-3.5">

        {/* Purchases */}
        <button
          type="button"
          onClick={() => onNavigate('purchase-invoices')}
          className="text-left bg-white p-3 sm:p-3.5 rounded-xl border border-gray-200/80 shadow-2xs hover:border-blue-300 transition-colors cursor-pointer"
          title={t('Purchase Bills')}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] sm:text-xs font-medium text-gray-500 flex items-center gap-1.5">
              <span className="p-1 rounded-md bg-blue-50 text-blue-700">
                <LuTruck className="w-[18px] h-[18px]" />
              </span>
              {t('Purchases')}
            </span>
            <LuArrowUpRight className="w-[18px] h-[18px] text-gray-300" />
          </div>
          <div className="mt-2 sm:mt-2.5">
            <span className="text-lg sm:text-xl font-semibold font-mono tabular-nums text-gray-900 block truncate">
              ₹{formatMoney(purchaseReport.total)}
            </span>
            <p className="text-[10px] sm:text-[11px] text-gray-400 mt-0.5 sm:mt-1 truncate">
              {t('{{count}} bills', { count: purchaseReport.count })} • {t('Payable')} ₹{formatMoney(purchaseReport.due, 0)}
            </p>
          </div>
        </button>

        {/* Sales */}
        <button
          type="button"
          onClick={() => onNavigate('invoices')}
          className="text-left bg-white p-3 sm:p-3.5 rounded-xl border border-gray-200/80 shadow-2xs hover:border-emerald-300 transition-colors cursor-pointer"
          title={t('All Invoices')}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] sm:text-xs font-medium text-gray-500 flex items-center gap-1.5">
              <span className="p-1 rounded-md bg-emerald-50 text-emerald-700">
                <LuShoppingBag className="w-[18px] h-[18px]" />
              </span>
              {t('Sales')}
            </span>
            <LuArrowUpRight className="w-[18px] h-[18px] text-gray-300" />
          </div>
          <div className="mt-2 sm:mt-2.5">
            <span className="text-lg sm:text-xl font-semibold font-mono tabular-nums text-emerald-700 block truncate">
              ₹{formatMoney(periodStats.totalSales)}
            </span>
            <p className="text-[10px] sm:text-[11px] text-gray-400 mt-0.5 sm:mt-1 truncate">
              {t('{{count}} invoice(s)', { count: periodStats.invoiceCount })} • {t('Avg bill')} ₹{formatMoney(periodStats.avgOrderValue, 0)}
            </p>
          </div>
        </button>

        {/* Inventory */}
        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="text-left bg-white p-3 sm:p-3.5 rounded-xl border border-gray-200/80 shadow-2xs hover:border-amber-300 transition-colors cursor-pointer"
          title={t('Inventory')}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] sm:text-xs font-medium text-gray-500 flex items-center gap-1.5">
              <span className="p-1 rounded-md bg-amber-50 text-amber-700">
                <LuPackage className="w-[18px] h-[18px]" />
              </span>
              {t('Inventory')}
            </span>
            <LuArrowUpRight className="w-[18px] h-[18px] text-gray-300" />
          </div>
          <div className="mt-2 sm:mt-2.5">
            <span className="text-lg sm:text-xl font-semibold font-mono tabular-nums text-gray-900 block truncate">
              ₹{formatMoney(stockValuation, 0)}
            </span>
            <p className="text-[10px] sm:text-[11px] text-gray-400 mt-0.5 sm:mt-1 truncate">
              {t('{{count}} product(s)', { count: products.length })} • {t('Low Stock')} {lowStockItems.length}
            </p>
          </div>
        </button>

        {/* Expenses */}
        <button
          type="button"
          onClick={() => onNavigate('expenses')}
          className="text-left bg-white p-3 sm:p-3.5 rounded-xl border border-gray-200/80 shadow-2xs hover:border-rose-300 transition-colors cursor-pointer"
          title={t('Expense Reports')}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] sm:text-xs font-medium text-gray-500 flex items-center gap-1.5">
              <span className="p-1 rounded-md bg-rose-50 text-rose-700">
                <LuWallet className="w-[18px] h-[18px]" />
              </span>
              {t('Expenses')}
            </span>
            <LuArrowUpRight className="w-[18px] h-[18px] text-gray-300" />
          </div>
          <div className="mt-2 sm:mt-2.5">
            <span className="text-lg sm:text-xl font-semibold font-mono tabular-nums text-rose-700 block truncate">
              ₹{formatMoney(expenseReport.total)}
            </span>
            <p className="text-[10px] sm:text-[11px] text-gray-400 mt-0.5 sm:mt-1 truncate">
              {t('{{count}} entries', { count: expenseReport.count })} • {expenseReport.topCategory || t('Top Category')}
            </p>
          </div>
        </button>

        {/* Attendance */}
        <button
          type="button"
          onClick={() => onNavigate('rojgar')}
          className="text-left bg-white p-3 sm:p-3.5 rounded-xl border border-gray-200/80 shadow-2xs hover:border-indigo-300 transition-colors cursor-pointer"
          title={t('Workers & Attendance')}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] sm:text-xs font-medium text-gray-500 flex items-center gap-1.5">
              <span className="p-1 rounded-md bg-indigo-50 text-indigo-700">
                <LuCalendarCheck className="w-[18px] h-[18px]" />
              </span>
              {t('Attendance')}
              <span className="text-[9px] px-1 py-0.2 rounded bg-indigo-50 text-indigo-700 border border-indigo-100 font-semibold">
                {t('Today')}
              </span>
            </span>
            <LuArrowUpRight className="w-[18px] h-[18px] text-gray-300" />
          </div>
          <div className="mt-2 sm:mt-2.5">
            <span className="text-lg sm:text-xl font-semibold font-mono tabular-nums text-indigo-700 block truncate">
              {attendanceReport.todayCounts.PRESENT}
              <span className="text-xs font-medium text-gray-400 font-sans"> / {attendanceReport.attendanceWorkerCount || attendanceReport.activeWorkerCount} {t('Present')}</span>
            </span>
            <p className="text-[10px] sm:text-[11px] text-gray-400 mt-0.5 sm:mt-1 truncate">
              {t('Absent')} {attendanceReport.todayCounts.ABSENT} • {t('Half Day')} {attendanceReport.todayCounts.HALF_DAY} • {t('Leave')} {attendanceReport.todayCounts.LEAVE}
            </p>
          </div>
        </button>

      </div>

      {periodStats.totalSales > 0 && (
        <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs space-y-3">
          
          {/* Revenue vs Cost vs Net Profit Breakdown */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-gray-100">
            <span className="text-xs font-semibold text-gray-900 flex items-center gap-1.5">
              <LuTrendingUp className="w-[18px] h-[18px] text-emerald-600" /> {t('Financial summary ({{range}})', { range: rangeInfo.label })}
            </span>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="text-gray-600">
                {t('Gross sales')}: <span className="font-semibold text-gray-900 font-mono">₹{Number(periodStats.totalSales).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
              </span>
              <span className="text-gray-300 hidden sm:inline">•</span>
              <span className="text-gray-600">
                {t('Cost (COGS)')}: <span className="font-semibold text-gray-900 font-mono">₹{Number(periodStats.totalCost).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
              </span>
              <span className="text-gray-300 hidden sm:inline">•</span>
              <span className="text-emerald-700 font-medium">
                {t('Net profit')}: <span className="font-semibold font-mono">₹{Number(periodStats.totalProfit).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span> ({periodStats.profitMargin.toFixed(1)}%)
              </span>
            </div>
          </div>

          {/* Payment Method Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {/* Cash */}
            <div className="p-2.5 bg-emerald-50/50 border border-emerald-100 rounded-lg">
              <div className="flex items-center gap-1 text-[11px] font-medium text-emerald-800">
                <LuBanknote className="w-[18px] h-[18px] text-emerald-600" /> {t('Cash')}
              </div>
              <span className="font-mono text-xs sm:text-sm font-semibold text-emerald-950 block mt-1">
                ₹{Number(periodStats.cashSales).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
              <span className="text-[10px] text-emerald-700 font-mono">
                {t('{{pct}}% of sales', { pct: periodStats.totalSales > 0 ? ((periodStats.cashSales / periodStats.totalSales) * 100).toFixed(0) : 0 })}
              </span>
            </div>

            {/* UPI */}
            <div className="p-2.5 bg-blue-50/50 border border-blue-100 rounded-lg">
              <div className="flex items-center gap-1 text-[11px] font-medium text-blue-800">
                <LuQrCode className="w-[18px] h-[18px] text-blue-600" /> {t('UPI / QR')}
              </div>
              <span className="font-mono text-xs sm:text-sm font-semibold text-blue-950 block mt-1">
                ₹{Number(periodStats.upiSales).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
              <span className="text-[10px] text-blue-700 font-mono">
                {t('{{pct}}% of sales', { pct: periodStats.totalSales > 0 ? ((periodStats.upiSales / periodStats.totalSales) * 100).toFixed(0) : 0 })}
              </span>
            </div>

            {/* Card */}
            <div className="p-2.5 bg-purple-50/50 border border-purple-100 rounded-lg">
              <div className="flex items-center gap-1 text-[11px] font-medium text-purple-800">
                <LuCreditCard className="w-[18px] h-[18px] text-purple-600" /> {t('Card / POS')}
              </div>
              <span className="font-mono text-xs sm:text-sm font-semibold text-purple-950 block mt-1">
                ₹{Number(periodStats.cardSales).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
              <span className="text-[10px] text-purple-700 font-mono">
                {t('{{pct}}% of sales', { pct: periodStats.totalSales > 0 ? ((periodStats.cardSales / periodStats.totalSales) * 100).toFixed(0) : 0 })}
              </span>
            </div>

            {/* Udhaar */}
            <div className="p-2.5 bg-amber-50/50 border border-amber-100 rounded-lg">
              <div className="flex items-center gap-1 text-[11px] font-medium text-amber-800">
                <LuBookOpen className="w-[18px] h-[18px] text-amber-600" /> {t('Udhaar')}
              </div>
              <span className="font-mono text-xs sm:text-sm font-semibold text-amber-950 block mt-1">
                ₹{Number(periodStats.udhaarSales).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
              <span className="text-[10px] text-amber-700 font-mono">
                {t('{{pct}}% of sales', { pct: periodStats.totalSales > 0 ? ((periodStats.udhaarSales / periodStats.totalSales) * 100).toFixed(0) : 0 })}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Purchases, Expenses & Attendance Summary Panels */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 sm:gap-5 items-stretch">

        {/* Purchases & Payables */}
        <div className="bg-white p-4 rounded-xl border border-gray-200/80 shadow-2xs flex flex-col min-h-[340px]">
          <div className="flex items-center justify-between gap-2 mb-3 pb-2.5 border-b border-gray-100">
            <div className="min-w-0">
              <h3 className="font-semibold text-gray-900 text-sm flex items-center gap-1.5">
                <LuTruck className="w-[18px] h-[18px] text-blue-600" />
                <span>{t('Purchases & Payables')}</span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-700 font-mono font-medium">
                  {purchaseReport.count}
                </span>
              </h3>
              <p className="text-[11px] text-gray-400 mt-0.5 truncate">{rangeInfo.label}</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('purchase-invoices')}
              className="text-xs font-medium text-gray-600 hover:text-gray-900 transition-colors cursor-pointer flex items-center gap-1 shrink-0"
            >
              <span>{t('Purchase Bills')}</span>
              <LuArrowRight className="w-[18px] h-[18px]" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5 mb-3">
            <div className="p-2 rounded-lg bg-blue-50/60 border border-blue-100">
              <span className="text-[9px] sm:text-[10px] font-medium text-blue-700 block">{t('Period Purchases')}</span>
              <span className="font-mono text-[11px] sm:text-xs font-semibold text-blue-950 block truncate">₹{formatMoney(purchaseReport.total)}</span>
            </div>
            <div className="p-2 rounded-lg bg-emerald-50/60 border border-emerald-100">
              <span className="text-[9px] sm:text-[10px] font-medium text-emerald-700 block">{t('Paid')}</span>
              <span className="font-mono text-[11px] sm:text-xs font-semibold text-emerald-950 block truncate">₹{formatMoney(purchaseReport.paid)}</span>
            </div>
            <div className="p-2 rounded-lg bg-amber-50/60 border border-amber-100">
              <span className="text-[9px] sm:text-[10px] font-medium text-amber-700 block">{t('Payable')}</span>
              <span className="font-mono text-[11px] sm:text-xs font-semibold text-amber-950 block truncate">₹{formatMoney(purchaseReport.due)}</span>
            </div>
          </div>

          <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400 mb-1">{t('Recent purchases')}</p>
          <div className="flex-1">
            {purchaseReport.recent.length === 0 ? (
              <div className="h-full min-h-[130px] flex flex-col items-center justify-center text-center text-gray-400 py-4">
                <LuTruck className="w-7 h-7 mb-1.5 text-gray-300" />
                <p className="text-[11px] font-medium text-gray-600">{t('No purchases in this period')}</p>
                <p className="text-[10px] text-gray-400 mt-0.5">{t('No purchase activity in selected period.')}</p>
              </div>
            ) : (
              purchaseReport.recent.map((purchase) => {
                const purchaseDate = parseDashboardDate(purchase.date);
                return (
                  <div key={purchase.id} className="flex items-center justify-between gap-2 py-1.5 border-b border-gray-50 last:border-0">
                    <div className="min-w-0">
                      <span className="font-mono text-[11px] font-semibold text-gray-800 block truncate">{purchase.purchaseNumber}</span>
                      <span className="text-[10px] text-gray-400 block truncate">
                        {purchase.supplierName}
                        {purchaseDate ? ` • ${purchaseDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}
                      </span>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-mono text-[11px] font-semibold text-gray-900 block">₹{formatMoney(purchase.total)}</span>
                      {purchase.due > 0 && (
                        <span className="text-[9px] font-mono text-amber-700 block">{t('Due')} ₹{formatMoney(purchase.due, 0)}</span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <button
            type="button"
            onClick={() => onNavigate('purchase-invoices')}
            className="mt-auto pt-2.5 text-[11px] font-medium text-gray-600 hover:text-gray-900 transition-colors cursor-pointer flex items-center justify-end gap-1"
          >
            <span>{t('Purchase Bills')}</span>
            <LuArrowRight className="w-[18px] h-[18px]" />
          </button>
        </div>

        {/* Expenses & Category Breakdown */}
        <div className="bg-white p-4 rounded-xl border border-gray-200/80 shadow-2xs flex flex-col min-h-[340px]">
          <div className="flex items-center justify-between gap-2 mb-3 pb-2.5 border-b border-gray-100">
            <div className="min-w-0">
              <h3 className="font-semibold text-gray-900 text-sm flex items-center gap-1.5">
                <LuWallet className="w-[18px] h-[18px] text-rose-600" />
                <span>{t('Expenses')}</span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-700 font-mono font-medium">
                  {expenseReport.count}
                </span>
              </h3>
              <p className="text-[11px] text-gray-400 mt-0.5 truncate">{rangeInfo.label}</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('expenses')}
              className="text-xs font-medium text-gray-600 hover:text-gray-900 transition-colors cursor-pointer flex items-center gap-1 shrink-0"
            >
              <span>{t('Expense Reports')}</span>
              <LuArrowRight className="w-[18px] h-[18px]" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5 mb-3">
            <div className="p-2 rounded-lg bg-rose-50/60 border border-rose-100">
              <span className="text-[9px] sm:text-[10px] font-medium text-rose-700 block">{t('Total Expenses')}</span>
              <span className="font-mono text-[11px] sm:text-xs font-semibold text-rose-950 block truncate">₹{formatMoney(expenseReport.total)}</span>
            </div>
            <div className="p-2 rounded-lg bg-emerald-50/60 border border-emerald-100">
              <span className="text-[9px] sm:text-[10px] font-medium text-emerald-700 block">{t('Paid')}</span>
              <span className="font-mono text-[11px] sm:text-xs font-semibold text-emerald-950 block truncate">₹{formatMoney(expenseReport.paid)}</span>
            </div>
            <div className="p-2 rounded-lg bg-amber-50/60 border border-amber-100">
              <span className="text-[9px] sm:text-[10px] font-medium text-amber-700 block">{t('Due')}</span>
              <span className="font-mono text-[11px] sm:text-xs font-semibold text-amber-950 block truncate">₹{formatMoney(expenseReport.due)}</span>
            </div>
          </div>

          <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400 mb-1">{t('Expense breakdown')}</p>
          <div className="flex-1">
            {expenseReport.categoryBreakdown.length === 0 ? (
              <div className="h-full min-h-[130px] flex flex-col items-center justify-center text-center text-gray-400 py-4">
                <LuWallet className="w-7 h-7 mb-1.5 text-gray-300" />
                <p className="text-[11px] font-medium text-gray-600">{t('No expenses in this period')}</p>
                <p className="text-[10px] text-gray-400 mt-0.5">{t('No expenses found')}</p>
              </div>
            ) : (
              <div className="space-y-2">
                {expenseReport.categoryBreakdown.map((category) => {
                  const share = expenseReport.total > 0
                    ? Math.max(4, Math.round((category.amount / expenseReport.total) * 100))
                    : 0;
                  return (
                    <div key={category.name}>
                      <div className="flex items-center justify-between gap-2 text-[10px]">
                        <span className="text-gray-600 truncate">{category.name}</span>
                        <span className="font-mono font-semibold text-gray-800 shrink-0">₹{formatMoney(category.amount)}</span>
                      </div>
                      <div className="h-1.5 mt-1 rounded-full bg-gray-100 overflow-hidden">
                        <div className="h-full rounded-full bg-rose-400" style={{ width: `${share}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onNavigate('expenses')}
            className="mt-auto pt-2.5 text-[11px] font-medium text-gray-600 hover:text-gray-900 transition-colors cursor-pointer flex items-center justify-end gap-1"
          >
            <span>{t('Daily / Monthly Expenses')}</span>
            <LuArrowRight className="w-[18px] h-[18px]" />
          </button>
        </div>

        {/* Attendance (Today + Selected Period) */}
        <div className="bg-white p-4 rounded-xl border border-gray-200/80 shadow-2xs flex flex-col min-h-[340px]">
          <div className="flex items-center justify-between gap-2 mb-3 pb-2.5 border-b border-gray-100">
            <div className="min-w-0">
              <h3 className="font-semibold text-gray-900 text-sm flex items-center gap-1.5">
                <LuCalendarCheck className="w-[18px] h-[18px] text-indigo-600" />
                <span>{t('Team Attendance')}</span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-700 font-mono font-medium">
                  {attendanceReport.activeWorkerCount}
                </span>
              </h3>
              <p className="text-[11px] text-gray-400 mt-0.5 truncate">
                {t('Today Attendance')} • {new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('rojgar')}
              className="text-xs font-medium text-gray-600 hover:text-gray-900 transition-colors cursor-pointer flex items-center gap-1 shrink-0"
            >
              <span>{t('Workers & Attendance')}</span>
              <LuArrowRight className="w-[18px] h-[18px]" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5 mb-3">
            <div className="p-1.5 rounded-lg bg-emerald-50/70 border border-emerald-100">
              <span className="text-[9px] font-medium text-emerald-700 block">{t('Present')}</span>
              <span className="font-mono text-sm font-semibold text-emerald-900 block">{attendanceReport.todayCounts.PRESENT}</span>
            </div>
            <div className="p-1.5 rounded-lg bg-rose-50/70 border border-rose-100">
              <span className="text-[9px] font-medium text-rose-700 block">{t('Absent')}</span>
              <span className="font-mono text-sm font-semibold text-rose-900 block">{attendanceReport.todayCounts.ABSENT}</span>
            </div>
            <div className="p-1.5 rounded-lg bg-amber-50/70 border border-amber-100">
              <span className="text-[9px] font-medium text-amber-700 block">{t('Half Day')}</span>
              <span className="font-mono text-sm font-semibold text-amber-900 block">{attendanceReport.todayCounts.HALF_DAY}</span>
            </div>
            <div className="p-1.5 rounded-lg bg-blue-50/70 border border-blue-100">
              <span className="text-[9px] font-medium text-blue-700 block">{t('Leave')}</span>
              <span className="font-mono text-sm font-semibold text-blue-900 block">{attendanceReport.todayCounts.LEAVE}</span>
            </div>
          </div>

          <div className="rounded-lg bg-gray-50 border border-gray-100 p-2 space-y-1">
            <div className="flex items-center justify-between gap-2 text-[10px]">
              <span className="font-semibold text-gray-600">{t('Attendance in period')}</span>
              <span className="text-gray-400 truncate max-w-[120px]">{rangeInfo.label}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px]">
              <span className="text-emerald-700 font-medium">{t('Present')}: {attendanceReport.rangeCounts.PRESENT}</span>
              <span className="text-amber-700 font-medium">{t('Half Day')}: {attendanceReport.rangeCounts.HALF_DAY}</span>
              <span className="text-rose-700 font-medium">{t('Absent')}: {attendanceReport.rangeCounts.ABSENT}</span>
              <span className="text-blue-700 font-medium">{t('Leave')}: {attendanceReport.rangeCounts.LEAVE}</span>
            </div>
            <div className="flex items-center justify-between text-[10px] pt-1 border-t border-gray-200/70">
              <span className="text-gray-500 flex items-center gap-1">
                <LuHandCoins className="w-[18px] h-[18px] text-emerald-600" /> {t('Period wage')}
              </span>
              <span className="font-mono font-semibold text-gray-900">₹{formatMoney(attendanceReport.totalWage)}</span>
            </div>
          </div>

          <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400 mt-2 mb-1">{t('Recent attendance')}</p>
          <div className="flex-1">
            {attendanceReport.recent.length === 0 ? (
              <div className="h-full min-h-[80px] flex flex-col items-center justify-center text-center text-gray-400 py-2">
                <p className="text-[10px] font-medium text-gray-600">{t('No attendance in this period')}</p>
              </div>
            ) : (
              attendanceReport.recent.map((entry) => {
                const meta = ATTENDANCE_STATUS_META[entry.status];
                const entryDate = parseDashboardDate(entry.dateKey || entry.date);
                return (
                  <div key={entry.id} className="flex items-center justify-between gap-2 py-1 border-b border-gray-50 last:border-0">
                    <div className="min-w-0">
                      <span className="text-[11px] font-medium text-gray-800 truncate block">{entry.workerName}</span>
                      <span className="text-[9px] font-mono text-gray-400">
                        {entryDate ? entryDate.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '-'}
                      </span>
                    </div>
                    <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${meta.badge}`}>
                      {t(meta.label)}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>

      </div>

      {/* Attendance Summary (Worker Summary Report with Employee Selection Filter) */}
      <div className="bg-white p-4 rounded-xl border border-gray-200/80 shadow-2xs flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-2.5 border-b border-gray-100">
          <div className="min-w-0">
            <h3 className="font-semibold text-gray-900 text-sm flex items-center gap-1.5 flex-wrap">
              <LuCalendarCheck className="w-[18px] h-[18px] text-indigo-600 shrink-0" />
              <span>{t('Attendance Summary')}</span>
              <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-700 font-mono font-medium">
                {workerSummaryReport.workerSummaries.length}
              </span>
            </h3>
            <p className="text-[11px] text-gray-400 mt-0.5 truncate">
              {t('Worker Summary')} • {rangeInfo.label}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <MultiSelectFilter
              label={t('Employee')}
              allLabel={t('All Employees')}
              searchable
              searchPlaceholder={t('Search worker name, role or phone...')}
              options={attendanceWorkerOptions}
              selected={attendanceWorkerFilters}
              onChange={handleAttendanceWorkerFiltersChange}
              align="right"
            />
            <button
              type="button"
              onClick={() => onNavigate('rojgar')}
              className="text-xs font-medium text-gray-600 hover:text-gray-900 transition-colors cursor-pointer flex items-center gap-1 shrink-0"
            >
              <span>{t('Workers & Attendance')}</span>
              <LuArrowRight className="w-[18px] h-[18px]" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          {[
            { label: 'Present', value: workerSummaryReport.summary.presentCount, tone: 'text-emerald-700' },
            { label: 'Half Day', value: workerSummaryReport.summary.halfDayCount, tone: 'text-amber-700' },
            { label: 'Absent', value: workerSummaryReport.summary.absentCount, tone: 'text-rose-700' },
            { label: 'Leave', value: workerSummaryReport.summary.leaveCount, tone: 'text-blue-700' },
            {
              label: 'Total Hours',
              value: `${formatHoursAsClock(workerSummaryReport.summary.workedHours)} h`,
              tone: 'text-gray-900'
            },
            {
              label: 'Overtime Hours',
              value: `${workerSummaryReport.summary.overtimeHours}h • ₹${formatMoney(workerSummaryReport.summary.overtimeAmount)}`,
              tone: 'text-gray-900'
            },
            {
              label: 'Total Wage',
              value: `₹${formatMoney(workerSummaryReport.summary.totalWage)}`,
              tone: 'text-gray-900'
            }
          ].map((kpi) => (
            <div key={kpi.label} className="rounded-xl border border-gray-200/80 bg-gray-50/60 px-3 py-2">
              <div className="text-[10.5px] font-medium text-gray-500">{t(kpi.label)}</div>
              <div className={`text-sm font-bold font-mono mt-0.5 tabular-nums truncate ${kpi.tone}`}>
                {kpi.value}
              </div>
            </div>
          ))}
        </div>

        {workerSummaryReport.workerSummaries.length === 0 ? (
          <div className="py-8 text-center text-xs text-gray-500 border-t border-gray-100">
            {t('No attendance records found for this period.')}
          </div>
        ) : (
          <div className="rounded-xl border border-gray-200/80 overflow-hidden">
            <div className="px-3 py-2 bg-gray-50/80 border-b border-gray-200/70 text-xs font-bold text-gray-900">
              {t('Worker Summary')}
            </div>

            {/* Mobile Cards (< md) */}
            <div className="md:hidden divide-y divide-gray-100 text-xs">
              {pagedWorkerSummaries.map((summary) => {
                const workerMeta = workerById.get(String(summary.workerId || ''));
                return (
                  <div key={summary.workerId} className="p-3 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-gray-900">{summary.name}</span>
                          {workerMeta?.employeeCode ? (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                              {workerMeta.employeeCode}
                            </span>
                          ) : null}
                        </div>
                        <p className="text-[10.5px] text-gray-500">
                          {summary.roleTitle} • {summary.wageType === 'MONTHLY' ? t('Monthly') : summary.wageType === 'HOURLY' ? t('Hourly Wage') : t('Daily Wage')}
                        </p>
                      </div>
                      <span className="font-mono font-bold text-gray-900 shrink-0">
                        ₹{formatMoney(summary.totalWage)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10.5px] font-mono text-gray-600">
                      <span className="text-emerald-700 font-semibold">{t('Present')}: {summary.presentDays}</span>
                      <span className="text-amber-600">{t('Half Day')}: {summary.halfDays}</span>
                      <span className="text-rose-600">{t('Absent')}: {summary.absentDays}</span>
                      <span className="text-blue-600">{t('Leave')}: {summary.leaveDays}</span>
                      {summary.workedHours > 0 && (
                        <span>{t('Total Hours')}: {formatHoursAsClock(summary.workedHours)}h</span>
                      )}
                      {summary.overtimeHours > 0 && (
                        <span>{t('Overtime Hours')}: {summary.overtimeHours}h • ₹{formatMoney(summary.overtimeAmount)}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table (>= md) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-white border-b border-gray-100 text-[10px] uppercase tracking-wide text-gray-400">
                    <th className="py-2 px-3 font-semibold">{t('Worker')}</th>
                    <th className="py-2 px-3 font-semibold">{t('Role')}</th>
                    <th className="py-2 px-3 font-semibold text-right">{t('Present')}</th>
                    <th className="py-2 px-3 font-semibold text-right">{t('Half Day')}</th>
                    <th className="py-2 px-3 font-semibold text-right">{t('Absent')}</th>
                    <th className="py-2 px-3 font-semibold text-right">{t('Leave')}</th>
                    <th className="py-2 px-3 font-semibold text-right">{t('Total Hours')}</th>
                    <th className="py-2 px-3 font-semibold text-right">{t('Overtime Hours')}</th>
                    <th className="py-2 px-3 font-semibold text-right">{t('Total Wage')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {pagedWorkerSummaries.map((summary) => {
                    const workerMeta = workerById.get(String(summary.workerId || ''));
                    return (
                      <tr key={summary.workerId} className="hover:bg-gray-50/60">
                        <td className="py-2 px-3 font-semibold text-gray-900">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span>{summary.name}</span>
                            {workerMeta?.employeeCode ? (
                              <span className="px-1.5 py-0.5 rounded text-[9px] font-mono font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                                {workerMeta.employeeCode}
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="py-2 px-3 text-gray-600">
                          {summary.roleTitle}
                          <span className="text-[10px] text-gray-400 ml-1">
                            {summary.wageType === 'MONTHLY' ? t('Monthly') : summary.wageType === 'HOURLY' ? t('Hourly Wage') : t('Daily Wage')}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-emerald-700 font-semibold">{summary.presentDays}</td>
                        <td className="py-2 px-3 text-right font-mono text-amber-600">{summary.halfDays}</td>
                        <td className="py-2 px-3 text-right font-mono text-rose-600">{summary.absentDays}</td>
                        <td className="py-2 px-3 text-right font-mono text-blue-600">{summary.leaveDays}</td>
                        <td className="py-2 px-3 text-right font-mono text-gray-700">
                          {summary.workedHours > 0
                            ? `${formatHoursAsClock(summary.workedHours)}h`
                            : '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-gray-700">
                          {summary.overtimeHours > 0
                            ? `${summary.overtimeHours}h • ₹${formatMoney(summary.overtimeAmount)}`
                            : '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-gray-900">
                          ₹{formatMoney(summary.totalWage)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <Pagination
              currentPage={attendanceSummaryPage}
              totalItems={workerSummaryReport.workerSummaries.length}
              pageSize={PAGE_SIZE}
              onPageChange={setAttendanceSummaryPage}
              label="workers"
              className="mt-auto"
            />
          </div>
        )}
      </div>

      {/* Top 2 Columns: Invoice List & Item Stock Report */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
        
        {/* 1. Invoice List (7 Cols) */}
        <div className="lg:col-span-7 bg-white p-4 rounded-xl border border-gray-200/80 shadow-2xs flex flex-col min-h-[480px]">
          <div className="flex items-center justify-between mb-2.5 pb-2.5 border-b border-gray-100">
            <div>
              <h3 className="font-semibold text-gray-900 text-sm flex items-center gap-1.5">
                <LuReceipt className="w-[18px] h-[18px] text-gray-700" />
                <span>{t('Invoice List')}</span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-700 font-mono font-medium">
                  {displayedInvoices.length}
                </span>
              </h3>
              <p className="text-[11px] text-gray-400 mt-0.5">
                {t('{{range}} • 10 bills per page', { range: rangeInfo.label })}
              </p>
            </div>
            <button
              onClick={() => onNavigate('invoices')}
              className="text-xs font-medium text-gray-600 hover:text-gray-900 transition-colors cursor-pointer flex items-center gap-1"
            >
              <span>{t('All Invoices')}</span>
              <LuArrowRight className="w-[18px] h-[18px]" />
            </button>
          </div>

          <div className="flex items-center gap-1 bg-gray-100 p-0.5 rounded-lg text-[11px] mb-2.5 overflow-x-auto scrollbar-none self-start max-w-full">
            <button
              type="button"
              onClick={() => handleInvoiceModeFiltersChange([])}
              className={`px-2 py-1 rounded-md font-medium whitespace-nowrap transition-colors cursor-pointer ${
                invoiceModeFilters.length === 0 ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              {t('All')}
            </button>
            {[
              { id: 'due', label: t('Due') },
              { id: 'cash', label: t('Cash') },
              { id: 'upi', label: t('UPI') },
              { id: 'card', label: t('Card') },
              { id: 'udhaar', label: t('Udhaar') },
            ].map((opt) => {
              const active = invoiceModeFilters.includes(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleInvoiceModeFiltersChange((prev) => toggleMultiFilterValue(prev, opt.id))}
                  className={`px-2 py-1 rounded-md font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="space-y-2 flex-1">
            {displayedInvoices.length === 0 ? (
              <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-gray-400 py-8 text-center">
                <LuReceipt className="w-8 h-8 mb-2 text-gray-300" />
                <p className="text-xs font-medium text-gray-700">{t('No bills found in selected period')}</p>
                <p className="text-[11px] text-gray-400 mt-0.5 max-w-xs">
                  {filteredInvoices.length > 0 && invoiceModeFilters.length > 0
                    ? t('Try clearing your payment mode filter.')
                    : dateFilter === 'all'
                    ? t('Start billing in POS tab to create receipts.')
                    : t('No receipts recorded for {{range}}.', { range: rangeInfo.label })}
                </p>
                {filteredInvoices.length > 0 && invoiceModeFilters.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => handleInvoiceModeFiltersChange([])}
                    className="mt-2.5 px-3 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-md text-xs font-medium transition-colors cursor-pointer"
                  >
                    {t('Clear Filters')}
                  </button>
                ) : dateFilter !== 'all' ? (
                  <button
                    onClick={() => handleDateFilterChange('all')}
                    className="mt-2.5 px-3 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-md text-xs font-medium transition-colors cursor-pointer"
                  >
                    {t('Switch to All Time')}
                  </button>
                ) : null}
              </div>
            ) : (
              pagedInvoices.map((inv) => {
                const dateObj = new Date(inv.date || inv.createdAt);
                const timeStr = !isNaN(dateObj.getTime())
                  ? `${dateObj.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} ${dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                  : '';
                return (
                  <div 
                    key={inv.id || inv._id} 
                    onClick={() => onSelectInvoice && onSelectInvoice(inv)}
                    className="p-2.5 bg-gray-50/70 rounded-lg border border-gray-100 theme-card-interactive flex items-center justify-between transition-colors cursor-pointer group"
                    title={t('Click to view & print invoice')}
                  >
                    <div className="min-w-0 pr-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-gray-900 theme-group-text transition-colors">
                          {inv.invoiceNumber}
                        </span>
                        {timeStr && (
                          <span className="text-[10px] text-gray-400 font-mono">
                            {timeStr}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-gray-500 mt-0.5 truncate">
                        {sanitizeCustomerName(inv.customer?.name) ? `${sanitizeCustomerName(inv.customer?.name)} • ` : ''}{t('{{count}} items', { count: inv.items?.length || 0 })}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="font-mono text-xs font-semibold tabular-nums text-gray-900 block">
                        ₹{Number(inv.grandTotal).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-sm font-mono text-gray-600 border border-gray-200/80 bg-white inline-block mt-0.5">
                        {inv.paymentMode}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* 10-Slot Pagination for Invoices */}
          <Pagination
            currentPage={invoicePage}
            totalItems={displayedInvoices.length}
            pageSize={PAGE_SIZE}
            onPageChange={setInvoicePage}
            label={t('bills')}
            className="mt-auto"
          />
        </div>

        {/* 2. Item Stock Report (5 Cols) */}
        <div className="lg:col-span-5 bg-white p-4 rounded-xl border border-gray-200/80 shadow-2xs flex flex-col min-h-[480px]">
          <div className="flex flex-col xs:flex-row xs:items-center justify-between gap-2 mb-3 pb-2.5 border-b border-gray-100">
            <div>
              <h3 className="font-semibold text-gray-900 text-sm flex items-center gap-1.5">
                <LuPackage className="w-[18px] h-[18px] text-gray-700" />
                <span>{t('Item Stock Report')}</span>
                <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-700 font-mono font-medium">
                  {filteredStockList.length}
                </span>
              </h3>
              <p className="text-[11px] text-gray-400 mt-0.5">{t('Catalog stock & inventory levels')}</p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="text-xs font-semibold theme-soft-btn px-2 py-1 rounded-md transition-colors cursor-pointer flex items-center gap-1 border"
                title={t('Open detailed Item Stock Report in Reports menu')}
              >
                <LuChartColumn className="w-[18px] h-[18px]" />
                <span>{t('Reports Menu')}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="text-xs font-medium text-gray-600 hover:text-gray-900 transition-colors cursor-pointer flex items-center gap-1"
              >
                <span>{t('Inventory')}</span>
                <LuArrowRight className="w-[18px] h-[18px]" />
              </button>
            </div>
          </div>

          {/* Stock Filter Tab Pills */}
          <div className="flex items-center gap-1.5 mb-2.5">
            <button
              type="button"
              onClick={() => handleStockTabChange('all')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                stockTab === 'all'
                  ? 'bg-gray-900 text-white shadow-2xs'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {t('All Items ({{count}})', { count: products.length })}
            </button>
            <button
              type="button"
              onClick={() => handleStockTabChange('low_stock')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer flex items-center gap-1 ${
                stockTab === 'low_stock'
                  ? 'bg-rose-700 text-white shadow-2xs'
                  : 'bg-rose-50 text-rose-700 border border-rose-200/60 hover:bg-rose-100'
              }`}
            >
              <LuTriangleAlert className="w-[18px] h-[18px]" />
              <span>{t('Low Stock Alerts ({{count}})', { count: lowStockItems.length })}</span>
            </button>
          </div>

          <div className="space-y-2 flex-1">
            {products.length === 0 ? (
              <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-gray-400 py-8 text-center">
                <LuPackage className="w-8 h-8 mb-2 text-gray-300" />
                <p className="text-xs font-medium text-gray-600">{t('No items in catalog')}</p>
                <p className="text-[11px] text-gray-400 mt-0.5">{t('Add items from the Inventory tab.')}</p>
              </div>
            ) : filteredStockList.length === 0 ? (
              <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-gray-400 py-8 text-center">
                <LuPackageCheck className="w-8 h-8 mb-2 text-emerald-600" />
                <p className="text-xs font-medium text-gray-700">{t('Stock levels healthy')}</p>
                <p className="text-[11px] text-gray-400 mt-0.5">{t('All items are above minimum alert thresholds.')}</p>
              </div>
            ) : (
              pagedStockItems.map(item => {
                const isTracked = isStockTrackedProduct(item);
                const pType = normalizeProductType(item.productType);
                const isLow = isTracked && Number(item.stock) <= (Number(item.minStockAlert) || 10);
                return (
                  <div 
                    key={item.id || item._id} 
                    className={`p-2 rounded-lg border flex items-center justify-between transition-colors ${
                      isLow 
                        ? 'bg-rose-50/50 border-rose-100 text-rose-950' 
                        : 'bg-gray-50/70 border-gray-100 hover:bg-gray-100/70'
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h5 className="text-xs font-medium text-gray-900 truncate max-w-[160px] sm:max-w-[220px]" title={item.name}>
                          {item.name}
                        </h5>
                        {pType !== 'physical' && (
                          <span className="text-[9px] px-1.5 py-0.2 rounded font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 uppercase">
                            {t(getProductTypeShortLabel(pType))}
                          </span>
                        )}
                        {item.hasVariants && (
                          <span className="text-[9px] px-1 py-0.2 rounded font-bold bg-purple-100 text-purple-700 font-mono">
                            {t('{{count}} Var', { count: item.variants?.length || 0 })}
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-gray-400 font-mono block truncate">
                        {t(item.category || 'General')} • {item.barcode || item.sku || t('No code')}
                      </span>
                      <VariantStockChips product={item} limit={3} compact className="mt-1" />
                    </div>

                    <div className="text-right shrink-0">
                      {isTracked ? (
                        <>
                          <span className={`text-xs font-semibold font-mono tabular-nums block ${
                            isLow ? 'text-rose-700' : 'text-gray-800'
                          }`}>
                            {item.stock} {t(item.unit || 'pcs')}
                          </span>
                          <span className="block text-[10px] text-gray-400 font-mono">
                            {isLow ? (
                              <b className="text-rose-600">{t('Alert ≤ {{min}}', { min: item.minStockAlert || 10 })}</b>
                            ) : (
                              t('Min: {{min}}', { min: item.minStockAlert || 10 })
                            )}
                          </span>
                        </>
                      ) : (
                        <span className="text-[10px] font-medium text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
                          {pType !== 'physical' ? t('No Stock Needed') : t('Not Tracked')}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* 10-Slot Pagination for Stock Items */}
          <Pagination
            currentPage={stockPage}
            totalItems={filteredStockList.length}
            pageSize={PAGE_SIZE}
            onPageChange={setStockPage}
            label={t('items')}
            className="mt-auto"
          />
        </div>

      </div>

      {/* 3. Customer Ledger Reports & Khata Summary (Full Width Bottom Section) */}
      <div className="bg-white p-4 rounded-xl border border-gray-200/80 shadow-2xs flex flex-col min-h-[360px]">
        
        {/* Ledger Header Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3.5 pb-2.5 border-b border-gray-100">
          <div>
            <h3 className="font-semibold text-gray-900 text-sm flex items-center gap-1.5">
              <LuBookOpen className="w-[18px] h-[18px] text-gray-700" />
              <span>{t('Customer Ledger Reports')}</span>
              <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-700 font-mono font-medium">
                {t('{{count}} Accounts', { count: filteredLedgerList.length })}
              </span>
            </h3>
            <p className="text-[11px] text-gray-400 mt-0.5">
              {t('Ledger transactions & outstanding balances for {{range}} • 10 records per page', { range: rangeInfo.label })}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Filter Tabs */}
            <div className="flex items-center gap-1 bg-gray-100 p-0.5 rounded-lg text-xs overflow-x-auto max-w-full scrollbar-none">
              <button
                type="button"
                onClick={() => handleLedgerTabChange('all')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  ledgerTab === 'all'
                    ? 'bg-white text-gray-900 shadow-2xs'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                {t('All ({{count}})', { count: customers.length })}
              </button>
              <button
                type="button"
                onClick={() => handleLedgerTabChange('due')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  ledgerTab === 'due'
                    ? 'bg-white text-amber-800 shadow-2xs'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                {t('Due Udhaar ({{count}})', { count: customers.filter(c => Number(c.balance) > 0).length })}
              </button>
              <button
                type="button"
                onClick={() => handleLedgerTabChange('active')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  ledgerTab === 'active'
                    ? 'bg-white text-gray-900 shadow-2xs'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                {t('Active in Period ({{count}})', { count: ledgerReportList.filter(c => c.hasActivity).length })}
              </button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="text-xs font-semibold theme-soft-btn px-2 py-1 rounded-md transition-colors cursor-pointer flex items-center gap-1 border"
                title={t('Open comprehensive Customer Ledger in Reports menu')}
              >
                <LuChartColumn className="w-[18px] h-[18px]" />
                <span>{t('Reports Menu')}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('khata')}
                className="text-xs font-medium text-gray-600 hover:text-gray-900 transition-colors cursor-pointer flex items-center gap-1 shrink-0"
              >
                <span>{t('Customer Khata')}</span>
                <LuArrowRight className="w-[18px] h-[18px]" />
              </button>
            </div>
          </div>
        </div>

        {/* Ledger Table / List */}
        <div className="flex-1">
          {filteredLedgerList.length === 0 ? (
            <div className="h-full min-h-[180px] flex flex-col items-center justify-center text-gray-400 py-8 text-center">
              <LuUsers className="w-8 h-8 mb-2 text-gray-300" />
              <p className="text-xs font-medium text-gray-700">{t('No customer ledger records match selection')}</p>
              <p className="text-[11px] text-gray-400 mt-0.5">
                {ledgerTab === 'due' 
                  ? t('All customers have cleared their balances!') 
                  : t('No customer accounts recorded for {{range}}.', { range: rangeInfo.label })}
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Ledger Cards (< md) */}
              <div className="md:hidden divide-y divide-gray-100 border-t border-gray-100">
                {pagedLedgerItems.map((cust, idx) => {
                  const globalIdx = (ledgerPage - 1) * PAGE_SIZE + idx + 1;
                  const bal = Number(cust.currentBalance) || 0;
                  return (
                    <div
                      key={cust.id || idx}
                      onClick={() => onNavigate('khata')}
                      className="py-3 px-1 space-y-2 hover:bg-gray-50/70 transition-colors cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[10px] text-gray-400">#{globalIdx}</span>
                            <span className="text-xs font-semibold text-gray-900 truncate">{cust.name}</span>
                          </div>
                          <span className="text-[11px] font-mono text-gray-500 block mt-0.5">
                            {cust.phone ? `+91 ${cust.phone.slice(-10)}` : t('No phone')}
                          </span>
                        </div>
                        <div className="text-right shrink-0">
                          <span className={`font-mono font-bold text-sm block ${
                            bal > 0 ? 'text-rose-700' : bal < 0 ? 'text-blue-700' : 'text-emerald-700'
                          }`}>
                            ₹{Math.abs(bal).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </span>
                          {bal > 0 ? (
                            <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-50 text-amber-800 border border-amber-200/80">
                              {t('Pending Udhaar')}
                            </span>
                          ) : bal < 0 ? (
                            <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-bold bg-blue-50 text-blue-800 border border-blue-200/80">
                              {t('Advance')}
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200/80">
                              {t('Settled')}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500 bg-gray-50/80 px-2.5 py-1.5 rounded-lg">
                        <span>Bills: <b className="font-mono text-gray-800">{cust.periodBillsCount}</b></span>
                        <span>Purchases: <b className="font-mono text-gray-800">{cust.periodSales > 0 ? `₹${Number(cust.periodSales).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '-'}</b></span>
                        {cust.periodUdhaar > 0 && (
                          <span>Udhaar: <b className="font-mono text-amber-700">₹{Number(cust.periodUdhaar).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</b></span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop & Tablet Table (>= md) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full min-w-[700px] text-left border-collapse text-xs">
              <thead className="bg-gray-50/80 text-gray-500 text-[11px] uppercase font-bold border-y border-gray-200/80">
                <tr>
                  <th className="py-2.5 px-3">#</th>
                  <th className="py-2.5 px-3">{t('Customer Name')}</th>
                  <th className="py-2.5 px-3">{t('Contact Phone')}</th>
                  <th className="py-2.5 px-3 text-center">{t('Period Bills')}</th>
                  <th className="py-2.5 px-3 text-right">{t('Period Purchases')}</th>
                  <th className="py-2.5 px-3 text-right">{t('Period Udhaar')}</th>
                  <th className="py-2.5 px-3 text-right">{t('Total Balance')}</th>
                  <th className="py-2.5 px-3 text-center">{t('Status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {pagedLedgerItems.map((cust, idx) => {
                  const globalIdx = (ledgerPage - 1) * PAGE_SIZE + idx + 1;
                  const bal = Number(cust.currentBalance) || 0;
                  return (
                    <tr 
                      key={cust.id || idx} 
                      className="theme-hover-item transition-colors cursor-pointer group"
                      onClick={() => onNavigate('khata')}
                      title={t('Click to view Customer Khata ledger')}
                    >
                      <td className="py-2.5 px-3 font-mono text-gray-400 text-[11px]">{globalIdx}</td>
                      <td className="py-2.5 px-3 font-semibold text-gray-900 theme-group-text transition-colors">
                        <div className="flex items-center gap-1.5">
                          <span>{cust.name}</span>
                          <LuArrowUpRight className="w-[18px] h-[18px] theme-group-text opacity-0 group-hover:opacity-100 transition-opacity" />
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-gray-500 text-[11px]">
                        {cust.phone ? `+91 ${cust.phone.slice(-10)}` : '-'}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono">
                        <span className={`px-1.5 py-0.5 rounded text-[11px] ${
                          cust.periodBillsCount > 0 
                            ? 'bg-blue-50 text-blue-800 font-bold' 
                            : 'text-gray-400'
                        }`}>
                          {cust.periodBillsCount}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-medium text-gray-900">
                        {cust.periodSales > 0 ? `₹${Number(cust.periodSales).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '-'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        {cust.periodUdhaar > 0 ? (
                          <span className="text-amber-700 font-semibold">
                            ₹{Number(cust.periodUdhaar).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </span>
                        ) : (
                          <span className="text-gray-400">-</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold">
                        {bal > 0 ? (
                          <span className="text-rose-700">
                            ₹{bal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </span>
                        ) : bal < 0 ? (
                          <span className="text-blue-700">
                            ₹{Math.abs(bal).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </span>
                        ) : (
                          <span className="text-emerald-700">₹0.00</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        {bal > 0 ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200/80">
                            {t('Pending Udhaar')}
                          </span>
                        ) : bal < 0 ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-800 border border-blue-200/80">
                            {t('Advance')}
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200/80">
                            {t('Settled')}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
              </div>
            </>
          )}
        </div>

        {/* 10-Slot Pagination for Ledger */}
        <Pagination
          currentPage={ledgerPage}
          totalItems={filteredLedgerList.length}
          pageSize={PAGE_SIZE}
          onPageChange={setLedgerPage}
          label={t('customers')}
          className="mt-auto"
        />
      </div>

      {/* 4. Supplier Ledger Reports & Payable Summary */}
      <div className="bg-white p-4 rounded-xl border border-gray-200/80 shadow-2xs flex flex-col min-h-[360px]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3.5 pb-2.5 border-b border-gray-100">
          <div>
            <h3 className="font-semibold text-gray-900 text-sm flex items-center gap-1.5">
              <LuTruck className="w-[18px] h-[18px] text-gray-700" />
              <span>{t('Supplier Ledger Reports')}</span>
              <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-700 font-mono font-medium">
                {t('{{count}} Accounts', { count: filteredSupplierLedgerList.length })}
              </span>
            </h3>
            <p className="text-[11px] text-gray-400 mt-0.5">
              {t('Ledger transactions & outstanding balances for {{range}} • 10 records per page', { range: rangeInfo.label })}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 bg-gray-100 p-0.5 rounded-lg text-xs overflow-x-auto max-w-full scrollbar-none">
              <button
                type="button"
                onClick={() => handleSupplierLedgerTabChange('all')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  supplierLedgerTab === 'all'
                    ? 'bg-white text-gray-900 shadow-2xs'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                {t('All ({{count}})', { count: supplierLedgerReportList.length })}
              </button>
              <button
                type="button"
                onClick={() => handleSupplierLedgerTabChange('due')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  supplierLedgerTab === 'due'
                    ? 'bg-white text-rose-800 shadow-2xs'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                {t('Payable Due ({{count}})', { count: supplierLedgerReportList.filter((s) => s.currentBalance > 0).length })}
              </button>
              <button
                type="button"
                onClick={() => handleSupplierLedgerTabChange('active')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  supplierLedgerTab === 'active'
                    ? 'bg-white text-gray-900 shadow-2xs'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                {t('Active in Period ({{count}})', { count: supplierLedgerReportList.filter((s) => s.hasActivity).length })}
              </button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate?.('supplier-outstanding')}
                className="text-xs font-semibold theme-soft-btn px-2 py-1 rounded-md transition-colors cursor-pointer flex items-center gap-1 border"
                title={t('Supplier Outstanding & Aging')}
              >
                <LuClock className="w-[18px] h-[18px]" />
                <span>{t('Supplier Outstanding')}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate?.('supplier-ledger')}
                className="text-xs font-medium text-gray-600 hover:text-gray-900 transition-colors cursor-pointer flex items-center gap-1 shrink-0"
              >
                <span>{t('Supplier Ledger')}</span>
                <LuArrowRight className="w-[18px] h-[18px]" />
              </button>
            </div>
          </div>
        </div>

        <div className="flex-1">
          {filteredSupplierLedgerList.length === 0 ? (
            <div className="h-full min-h-[180px] flex flex-col items-center justify-center text-gray-400 py-8 text-center">
              <LuTruck className="w-8 h-8 mb-2 text-gray-300" />
              <p className="text-xs font-medium text-gray-700">{t('No supplier ledger records match selection')}</p>
              <p className="text-[11px] text-gray-400 mt-0.5">
                {supplierLedgerTab === 'due'
                  ? t('All suppliers have cleared their balances!')
                  : t('No supplier accounts recorded for {{range}}.', { range: rangeInfo.label })}
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Ledger Cards (< md) */}
              <div className="md:hidden divide-y divide-gray-100 border-t border-gray-100">
                {pagedSupplierLedgerItems.map((sup, idx) => {
                  const globalIdx = (supplierLedgerPage - 1) * PAGE_SIZE + idx + 1;
                  const bal = Number(sup.currentBalance) || 0;
                  return (
                    <div
                      key={sup.id || idx}
                      onClick={() => (onOpenSupplierLedger ? onOpenSupplierLedger(sup.rawSupplier) : onNavigate?.('supplier-ledger'))}
                      className="py-3 px-1 space-y-2 hover:bg-gray-50/70 transition-colors cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[10px] text-gray-400">#{globalIdx}</span>
                            <span className="text-xs font-semibold text-gray-900 truncate">{sup.name}</span>
                          </div>
                          <span className="text-[11px] font-mono text-gray-500 block mt-0.5">
                            {sup.phone ? `+91 ${sup.phone.slice(-10)}` : t('No phone')}
                          </span>
                        </div>
                        <div className="text-right shrink-0">
                          <span className={`font-mono font-bold text-sm block ${
                            bal > 0 ? 'text-rose-700' : bal < 0 ? 'text-blue-700' : 'text-emerald-700'
                          }`}>
                            ₹{Math.abs(bal).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </span>
                          {bal > 0 ? (
                            <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-bold bg-rose-50 text-rose-800 border border-rose-200/80">
                              {t('Payable Due')}
                            </span>
                          ) : bal < 0 ? (
                            <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-bold bg-blue-50 text-blue-800 border border-blue-200/80">
                              {t('Advance')}
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200/80">
                              {t('Settled')}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500 bg-gray-50/80 px-2.5 py-1.5 rounded-lg">
                        <span>{t('Bills')}: <b className="font-mono text-gray-800">{sup.periodBillsCount}</b></span>
                        <span>{t('Purchases')}: <b className="font-mono text-gray-800">{sup.periodPurchases > 0 ? `₹${Number(sup.periodPurchases).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '-'}</b></span>
                        {sup.periodPayable > 0 && (
                          <span>{t('Payable')}: <b className="font-mono text-rose-700">₹{Number(sup.periodPayable).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</b></span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop & Tablet Table (>= md) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full min-w-[700px] text-left border-collapse text-xs">
                  <thead className="bg-gray-50/80 text-gray-500 text-[11px] uppercase font-bold border-y border-gray-200/80">
                    <tr>
                      <th className="py-2.5 px-3">#</th>
                      <th className="py-2.5 px-3">{t('Supplier Name')}</th>
                      <th className="py-2.5 px-3">{t('Contact Phone')}</th>
                      <th className="py-2.5 px-3 text-center">{t('Period Bills')}</th>
                      <th className="py-2.5 px-3 text-right">{t('Period Purchases')}</th>
                      <th className="py-2.5 px-3 text-right">{t('Period Payable')}</th>
                      <th className="py-2.5 px-3 text-right">{t('Total Balance')}</th>
                      <th className="py-2.5 px-3 text-center">{t('Status')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {pagedSupplierLedgerItems.map((sup, idx) => {
                      const globalIdx = (supplierLedgerPage - 1) * PAGE_SIZE + idx + 1;
                      const bal = Number(sup.currentBalance) || 0;
                      return (
                        <tr
                          key={sup.id || idx}
                          className="theme-hover-item transition-colors cursor-pointer group"
                          onClick={() => (onOpenSupplierLedger ? onOpenSupplierLedger(sup.rawSupplier) : onNavigate?.('supplier-ledger'))}
                          title={t('Click to view Supplier Ledger')}
                        >
                          <td className="py-2.5 px-3 font-mono text-gray-400 text-[11px]">{globalIdx}</td>
                          <td className="py-2.5 px-3 font-semibold text-gray-900 theme-group-text transition-colors">
                            <div className="flex items-center gap-1.5">
                              <span>{sup.name}</span>
                              <LuArrowUpRight className="w-[18px] h-[18px] theme-group-text opacity-0 group-hover:opacity-100 transition-opacity" />
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-gray-500 text-[11px]">
                            {sup.phone ? `+91 ${sup.phone.slice(-10)}` : '-'}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono">
                            <span className={`px-1.5 py-0.5 rounded text-[11px] ${
                              sup.periodBillsCount > 0
                                ? 'bg-blue-50 text-blue-800 font-bold'
                                : 'text-gray-400'
                            }`}>
                              {sup.periodBillsCount}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-medium text-gray-900">
                            {sup.periodPurchases > 0 ? `₹${Number(sup.periodPurchases).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '-'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono">
                            {sup.periodPayable > 0 ? (
                              <span className="text-rose-700 font-semibold">
                                ₹{Number(sup.periodPayable).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                              </span>
                            ) : (
                              <span className="text-gray-400">-</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold">
                            {bal > 0 ? (
                              <span className="text-rose-700">
                                ₹{bal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                              </span>
                            ) : bal < 0 ? (
                              <span className="text-blue-700">
                                ₹{Math.abs(bal).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                              </span>
                            ) : (
                              <span className="text-emerald-700">₹0.00</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {bal > 0 ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-rose-50 text-rose-800 border border-rose-200/80">
                                {t('Payable Due')}
                              </span>
                            ) : bal < 0 ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-800 border border-blue-200/80">
                                {t('Advance')}
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200/80">
                                {t('Settled')}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        {/* 10-Slot Pagination for Supplier Ledger */}
        <Pagination
          currentPage={supplierLedgerPage}
          totalItems={filteredSupplierLedgerList.length}
          pageSize={PAGE_SIZE}
          onPageChange={setSupplierLedgerPage}
          label={t('suppliers')}
          className="mt-auto"
        />
      </div>

    </div>
  );
}
