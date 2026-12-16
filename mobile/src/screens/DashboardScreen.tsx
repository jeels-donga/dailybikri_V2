import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  CashBankTransaction,
  Customer,
  Expense,
  FinancialAccount,
  Invoice,
  KhataEntry,
  Product,
  Purchase,
  PurchasePayment,
  PurchaseReturn,
  RojgarEntry,
  RojgarWorker,
  SellReturn,
  Supplier,
  TabId,
} from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import {
  computeDashboardMetrics,
  DateRangePreset,
  getDateRangeBounds,
  getDateRangeLabel,
  isLowStockProduct,
} from '../utils/analytics';
import { buildUnifiedCashBankLedger, computeCashBankAccountBalances } from '../utils/cashBankAutomation';
import { formatDisplayDate, formatIndianCurrency, paginate } from '../utils/formatters';
import { sanitizeCustomerName } from '../utils/invoiceAutomation';
import { getProductTypeShortLabel, isStockTrackedProduct, normalizeProductType } from '../utils/productTypes';
import { computeRojgarAttendanceReport, formatHoursAsClock } from '../utils/rojgarAutomation';
import { computeSupplierOutstandingSummary } from '../utils/supplierAutomation';
import {
  Badge,
  Card,
  DatePickerField,
  HorizontalChips,
  MultiSelectFilterField,
  PaginationBar,
  ThemedButton,
  VariantStockChips,
} from '../components/UIPrimitives';
import { useTranslation } from '../context/LanguageContext';

export interface DashboardScreenProps {
  products: Product[];
  invoices: Invoice[];
  customers: Customer[];
  suppliers?: Supplier[];
  purchases?: Purchase[];
  purchaseReturns?: PurchaseReturn[];
  purchasePayments?: PurchasePayment[];
  expenses?: Expense[];
  rojgarWorkers?: RojgarWorker[];
  rojgarEntries?: RojgarEntry[];
  financialAccounts?: FinancialAccount[];
  cashBankTxns?: CashBankTransaction[];
  sellReturns?: SellReturn[];
  khataEntries?: KhataEntry[];
  onRefresh: () => Promise<void>;
  onNavigateTab: (tab: TabId) => void;
  onOpenSupplierLedger?: (supplier: Supplier) => void;
  onViewInvoice: (inv: Invoice) => void;
}

function parseDashboardDate(value?: string | Date | null): Date | null {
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

function formatDashboardDateKey(value?: string | Date | null): string {
  const parsed = parseDashboardDate(value);
  if (!parsed) return '';
  const month = String(parsed.getMonth() + 1).padStart(2, '0');
  const day = String(parsed.getDate()).padStart(2, '0');
  return `${parsed.getFullYear()}-${month}-${day}`;
}

function resolveDashboardPurchaseDue(purchase: Purchase): number {
  if (purchase.dueAmount !== undefined && purchase.dueAmount !== null) {
    return Math.max(0, Number(purchase.dueAmount) || 0);
  }
  return Math.max(
    0,
    (Number(purchase.grandTotal) || 0) -
      (Number(purchase.paidAmount) || 0) -
      (Number(purchase.returnedCreditApplied) || 0)
  );
}

const ATTENDANCE_STATUS_META: Record<
  'PRESENT' | 'HALF_DAY' | 'ABSENT' | 'LEAVE',
  { label: string; tone: 'emerald' | 'amber' | 'rose' | 'blue' }
> = {
  PRESENT: { label: 'Present', tone: 'emerald' },
  HALF_DAY: { label: 'Half Day', tone: 'amber' },
  ABSENT: { label: 'Absent', tone: 'rose' },
  LEAVE: { label: 'Leave', tone: 'blue' },
};

function formatMoney(val: number): string {
  const rounded = Math.round((Number(val) || 0) * 100) / 100;
  const hasPaise = Math.abs(rounded - Math.round(rounded)) >= 0.005;
  return formatIndianCurrency(rounded, hasPaise ? 2 : 0);
}

export default function DashboardScreen({
  products,
  invoices,
  customers,
  suppliers = [],
  purchases = [],
  purchaseReturns = [],
  purchasePayments = [],
  expenses = [],
  rojgarWorkers = [],
  rojgarEntries = [],
  financialAccounts = [],
  cashBankTxns = [],
  sellReturns = [],
  khataEntries = [],
  onRefresh,
  onNavigateTab,
  onOpenSupplierLedger,
  onViewInvoice,
}: DashboardScreenProps) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const r = useResponsive();
  const isTablet = r.isTabletOrDesktop;
  const [range, setRange] = useState<DateRangePreset>('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [invoiceModeFilters, setInvoiceModeFilters] = useState<string[]>([]);
  const [stockTab, setStockTab] = useState<'all' | 'low_stock'>('all');
  const [ledgerTab, setLedgerTab] = useState<'all' | 'due' | 'active'>('all');
  const [supplierLedgerTab, setSupplierLedgerTab] = useState<'all' | 'due' | 'active'>('all');
  const [attendanceWorkerFilters, setAttendanceWorkerFilters] = useState<string[]>([]);
  const [invoicePage, setInvoicePage] = useState(1);
  const [stockPage, setStockPage] = useState(1);
  const [ledgerPage, setLedgerPage] = useState(1);
  const [supplierLedgerPage, setSupplierLedgerPage] = useState(1);
  const [attendanceSummaryPage, setAttendanceSummaryPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    setInvoicePage(1);
    setLedgerPage(1);
    setSupplierLedgerPage(1);
    setAttendanceSummaryPage(1);
  }, [range, customStartDate, customEndDate]);

  useEffect(() => {
    setAttendanceSummaryPage(1);
  }, [attendanceWorkerFilters]);

  useEffect(() => {
    setInvoicePage(1);
  }, [invoiceModeFilters]);

  useEffect(() => {
    setStockPage(1);
  }, [stockTab]);

  useEffect(() => {
    setLedgerPage(1);
  }, [ledgerTab]);

  useEffect(() => {
    setSupplierLedgerPage(1);
  }, [supplierLedgerTab]);

  const supplierPayableTotal = useMemo(
    () =>
      computeSupplierOutstandingSummary({
        suppliers,
        purchases,
      }).summary.totalPayableOutstanding,
    [suppliers, purchases]
  );

  const stats = useMemo(
    () =>
      computeDashboardMetrics({
        products,
        invoices,
        customers,
        suppliers,
        purchases,
        purchasePayments,
        supplierPayable: supplierPayableTotal,
        range,
        customStartDate,
        customEndDate,
      }),
    [
      products,
      invoices,
      customers,
      suppliers,
      purchases,
      purchasePayments,
      supplierPayableTotal,
      range,
      customStartDate,
      customEndDate,
    ]
  );

  const rangeLabel = useMemo(
    () => getDateRangeLabel(range, customStartDate, customEndDate),
    [range, customStartDate, customEndDate]
  );

  const rangeBounds = useMemo(
    () => getDateRangeBounds(range, new Date(), customStartDate, customEndDate),
    [range, customStartDate, customEndDate]
  );

  const isWithinSelectedRange = useCallback(
    (value?: string | Date | null) => {
      if (range === 'all') return true;
      const parsed = parseDashboardDate(value);
      if (!parsed) return false;
      if (rangeBounds.start && parsed < rangeBounds.start) return false;
      if (rangeBounds.end && parsed > rangeBounds.end) return false;
      return true;
    },
    [range, rangeBounds]
  );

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
      .sort(
        (a, b) =>
          new Date(b.date || b.createdAt || 0).getTime() -
          new Date(a.date || a.createdAt || 0).getTime()
      )
      .slice(0, 5)
      .map((purchase) => ({
        id: purchase.id || purchase._id || purchase.purchaseNumber,
        purchaseNumber: purchase.purchaseNumber || '-',
        supplierName: purchase.supplier?.name || 'Walk-in Supplier',
        date: purchase.date || purchase.createdAt,
        total: Number(purchase.grandTotal) || 0,
        due: resolveDashboardPurchaseDue(purchase),
      }));

    return {
      count: purchaseList.length,
      total,
      paid,
      due,
      returnsTotal,
      recent,
    };
  }, [purchases, purchaseReturns, isWithinSelectedRange]);

  const expenseReport = useMemo(() => {
    const resolveTotal = (expense: Expense) => Number(expense.totalAmount ?? expense.amount) || 0;
    const resolveDue = (expense: Expense) => {
      if (expense.dueAmount !== undefined && expense.dueAmount !== null) {
        return Math.max(0, Number(expense.dueAmount) || 0);
      }
      const paidAmount = Number(expense.paidAmount);
      if (Number.isFinite(paidAmount)) {
        return Math.max(0, resolveTotal(expense) - paidAmount);
      }
      return String(expense.paymentStatus || '').toUpperCase() === 'PAID' ? 0 : resolveTotal(expense);
    };

    const expenseList = (Array.isArray(expenses) ? expenses : []).filter((expense) =>
      isWithinSelectedRange(expense.date || expense.createdAt)
    );
    const total = expenseList.reduce((sum, expense) => sum + resolveTotal(expense), 0);
    const due = expenseList.reduce((sum, expense) => sum + resolveDue(expense), 0);
    const paid = Math.max(0, total - due);

    const categoryMap = new Map<string, number>();
    expenseList.forEach((expense) => {
      const catName = expense.categoryName || 'General';
      categoryMap.set(catName, (categoryMap.get(catName) || 0) + resolveTotal(expense));
    });
    const categoryBreakdown = [...categoryMap.entries()]
      .map(([name, amount]) => ({ name, amount }))
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 5);

    return {
      count: expenseList.length,
      total,
      paid,
      due,
      categoryBreakdown,
      topCategory: categoryBreakdown[0]?.name || '',
    };
  }, [expenses, isWithinSelectedRange]);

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
      khataEntries,
    });
    const asOn = new Date();
    const pastMovements = (ledger.allChronological || []).filter((event) => {
      const eventDate = parseDashboardDate(event.date);
      return !eventDate || eventDate <= asOn;
    });
    return computeCashBankAccountBalances({
      accounts,
      chronological: pastMovements,
    }).summary;
  }, [
    financialAccounts,
    cashBankTxns,
    invoices,
    sellReturns,
    purchasePayments,
    purchaseReturns,
    expenses,
    khataEntries,
  ]);

  const filteredStockList = useMemo(() => {
    if (stockTab === 'low_stock') {
      return products.filter(isLowStockProduct);
    }
    return [...products].sort((a, b) => {
      const aLow = isLowStockProduct(a);
      const bLow = isLowStockProduct(b);
      if (aLow && !bLow) return -1;
      if (!aLow && bLow) return 1;
      return (a.name || '').localeCompare(b.name || '');
    });
  }, [products, stockTab]);

  const filteredLedgerList = useMemo(() => {
    let list = [...stats.ledgerReportList];
    if (ledgerTab === 'due') {
      list = list.filter((c) => c.currentBalance > 0);
    } else if (ledgerTab === 'active') {
      list = list.filter((c) => c.hasActivity);
    }
    return list;
  }, [stats.ledgerReportList, ledgerTab]);

  const filteredSupplierLedgerList = useMemo(() => {
    let list = [...stats.supplierLedgerReportList];
    if (supplierLedgerTab === 'due') {
      list = list.filter((s) => s.currentBalance > 0);
    } else if (supplierLedgerTab === 'active') {
      list = list.filter((s) => s.hasActivity);
    }
    return list;
  }, [stats.supplierLedgerReportList, supplierLedgerTab]);

  const displayedInvoices = useMemo(() => {
    if (invoiceModeFilters.length === 0) return stats.filteredInvoices;
    return stats.filteredInvoices.filter((inv) => {
      const mode = (inv.paymentMode || '').toLowerCase();
      const isUdhaar = mode.includes('udhaar') || mode.includes('credit');
      const hasDue = (Number(inv.dueAmount) || 0) > 0 || isUdhaar;
      return invoiceModeFilters.some((f) => {
        if (f === 'due') return hasDue;
        if (f === 'udhaar') return isUdhaar;
        return mode === f;
      });
    });
  }, [stats.filteredInvoices, invoiceModeFilters]);

  const pagedInvoices = useMemo(
    () => paginate(displayedInvoices, invoicePage, 10),
    [displayedInvoices, invoicePage]
  );

  const pagedStock = useMemo(
    () => paginate(filteredStockList, stockPage, 10),
    [filteredStockList, stockPage]
  );

  const pagedLedger = useMemo(
    () => paginate(filteredLedgerList, ledgerPage, 10),
    [filteredLedgerList, ledgerPage]
  );

  const pagedSupplierLedger = useMemo(
    () => paginate(filteredSupplierLedgerList, supplierLedgerPage, 10),
    [filteredSupplierLedgerList, supplierLedgerPage]
  );

  const workerById = useMemo(() => {
    const map = new Map<string, RojgarWorker>();
    (rojgarWorkers || []).forEach((worker) => {
      const workerId = String(worker.id || (worker as { _id?: string })._id || '');
      if (workerId) map.set(workerId, worker);
    });
    return map;
  }, [rojgarWorkers]);

  const attendanceWorkerOptions = useMemo(() => {
    const options: Array<{ id: string; label: string; raw?: boolean }> = [];
    workerById.forEach((worker, workerId) => {
      const label = worker.employeeCode
        ? `${worker.name || 'Worker'} (${worker.employeeCode})`
        : worker.name || 'Worker';
      options.push({ id: workerId, label, raw: true });
    });
    return options.sort((a, b) => a.label.localeCompare(b.label));
  }, [workerById]);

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
    const resolveStatus = (entry: RojgarEntry): 'PRESENT' | 'HALF_DAY' | 'ABSENT' | 'LEAVE' => {
      const st = String(entry.attendanceStatus || '').toUpperCase();
      return st === 'HALF_DAY' || st === 'ABSENT' || st === 'LEAVE' ? st : 'PRESENT';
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
      .sort(
        (a, b) =>
          new Date(b.date || b.createdAt || 0).getTime() -
          new Date(a.date || a.createdAt || 0).getTime()
      )
      .slice(0, 5)
      .map((entry) => ({
        id: entry.id || entry._id || `${entry.workerId}_${entry.dateKey}`,
        workerName:
          workerById.get(String(entry.workerId || ''))?.name || entry.workerName || 'Worker',
        status: resolveStatus(entry),
        date: entry.date || entry.createdAt,
        dateKey: entry.dateKey || formatDashboardDateKey(entry.date || entry.createdAt),
      }));

    return {
      activeWorkerCount: activeWorkers.length,
      attendanceWorkerCount: attendanceWorkers.length,
      todayCounts,
      rangeCounts,
      totalWage,
      recent,
    };
  }, [rojgarWorkers, rojgarEntries, workerById, attendanceWorkerFilters, isWithinSelectedRange]);

  const workerSummaryReport = useMemo(
    () =>
      computeRojgarAttendanceReport({
        workers: rojgarWorkers,
        entries: rojgarEntries,
        range,
        customStartDate,
        customEndDate,
        workerId: attendanceWorkerFilters,
      }),
    [rojgarWorkers, rojgarEntries, range, customStartDate, customEndDate, attendanceWorkerFilters]
  );

  const pagedWorkerSummaries = useMemo(
    () => paginate(workerSummaryReport.workerSummaries, attendanceSummaryPage, 10),
    [workerSummaryReport.workerSummaries, attendanceSummaryPage]
  );

  return (
    <ScrollView
      contentContainerStyle={[
        styles.scroll,
        centeredContentStyle(r),
        { paddingHorizontal: r.paddingX },
      ]}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await onRefresh();
            setRefreshing(false);
          }}
        />
      }
      showsVerticalScrollIndicator={false}
    >
      <View style={[styles.rowBetween, { flexWrap: 'wrap', gap: 8 }]}>
        <View style={{ flex: 1, minWidth: 180 }}>
          <Text style={[styles.sectionTitle, { color: tokens.text }]}>
            {t('Dashboard & Business Analytics')}
          </Text>
          <Text style={{ fontSize: 11.5, color: tokens.textMuted }}>
            {rangeLabel} • {stats.count} bills
          </Text>
        </View>
        <ThemedButton
          title={t('Reports Menu')}
          variant="secondary"
          icon="bar-chart-outline"
          compact
          onPress={() => onNavigateTab('reports')}
        />
      </View>

      <HorizontalChips
        options={[
          { id: 'all', label: t('All Time') },
          { id: 'today', label: t('Today') },
          { id: 'yesterday', label: t('Yesterday') },
          { id: '7days', label: t('Last 7 Days') },
          { id: 'this_month', label: t('This Month') },
          { id: 'last_month', label: t('Last Month') },
          { id: 'custom', label: t('Custom Range') },
        ]}
        selected={range}
        onSelect={(id) => setRange(id as DateRangePreset)}
      />

      {range === 'custom' && (
        <View style={{ flexDirection: r.isSmallPhone ? 'column' : 'row', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <DatePickerField
              label={t('From Date')}
              value={customStartDate}
              onChange={setCustomStartDate}
              allowClear
              compact
            />
          </View>
          <View style={{ flex: 1 }}>
            <DatePickerField
              label={t('To Date')}
              value={customEndDate}
              onChange={setCustomEndDate}
              allowClear
              compact
            />
          </View>
        </View>
      )}

      {/* KPI Grid */}
      {(() => {
        const revenueCard = (
          <Card style={styles.kpiCard}>
            <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>
              {range === 'all' ? t('Total Revenue') : t('Period Revenue')}
            </Text>
            <Text style={[styles.kpiValue, { color: tokens.text }]}>
              ₹{formatMoney(stats.sales)}
            </Text>
            <Text style={{ fontSize: 11, color: tokens.emeraldText }}>
              {stats.count} {stats.count === 1 ? t('Bill') : t('Bills')} •{' '}
              {t('Avg ₹{{amount}}', { amount: Math.round(stats.avgBill) })}
            </Text>
          </Card>
        );
        const marginCard = (
          <Card style={styles.kpiCard}>
            <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>
              {range === 'all' ? t('Net Profit') : t('Period Profit')}
            </Text>
            <Text style={[styles.kpiValue, { color: tokens.emeraldText }]}>
              ₹{formatMoney(stats.profit)}
            </Text>
            <Text style={{ fontSize: 11, color: tokens.textMuted }}>
              {t('{{margin}}% margin', { margin: stats.profitMargin.toFixed(1) })}
            </Text>
          </Card>
        );
        const khataCard = (
          <Card style={styles.kpiCard}>
            <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>
              {range === 'all' ? t('Khata Due') : t('Udhaar in Period')}
            </Text>
            <Text style={[styles.kpiValue, { color: tokens.roseText }]}>
              ₹{formatMoney(stats.pendingUdhaar)}
            </Text>
            <TouchableOpacity onPress={() => onNavigateTab('khata')}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.palette.accent }}>
                {t('Open Khata →')}
              </Text>
            </TouchableOpacity>
          </Card>
        );
        const payableCard = (
          <Card style={styles.kpiCard}>
            <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>
              {range === 'all' ? t('Payable Balance') : t('Payable in period')}
            </Text>
            <Text style={[styles.kpiValue, { color: tokens.amberText }]}>
              ₹{formatMoney(stats.pendingPayable)}
            </Text>
            <TouchableOpacity onPress={() => onNavigateTab('supplier-outstanding')}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.palette.accent }}>
                {t('Supplier Outstanding →')}
              </Text>
            </TouchableOpacity>
          </Card>
        );
        const lowStockCard = (
          <Card style={styles.kpiCard}>
            <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Low Stock Alerts')}</Text>
            <Text style={[styles.kpiValue, { color: tokens.amberText }]}>
              {stats.lowStock.length}
            </Text>
            <TouchableOpacity onPress={() => onNavigateTab('inventory')}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.palette.accent }}>
                {t('View Inventory →')}
              </Text>
            </TouchableOpacity>
          </Card>
        );

        const valuationCard = (
          <Card style={styles.kpiCard}>
            <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Stock Valuation')}</Text>
            <Text style={[styles.kpiValue, { color: tokens.emeraldText }]}>
              ₹{formatIndianCurrency(Math.round(stats.stockValuation), 0)}
            </Text>
            <TouchableOpacity onPress={() => onNavigateTab('inventory')}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.palette.accent }}>
                {products.length === 1
                  ? t('{{count}} Product • Cost basis →', { count: products.length })
                  : t('{{count}} Products • Cost basis →', { count: products.length })}
              </Text>
            </TouchableOpacity>
          </Card>
        );

        if (isTablet) {
          return (
            <View style={styles.grid}>
              <View style={styles.kpiRow}>
                {revenueCard}
                {marginCard}
                {valuationCard}
              </View>
              <View style={styles.kpiRow}>
                {khataCard}
                {payableCard}
                {lowStockCard}
              </View>
            </View>
          );
        }

        return (
          <View style={styles.grid}>
            <View style={[styles.kpiRow, r.isSmallPhone ? { flexWrap: 'wrap' } : undefined]}>
              {revenueCard}
              {marginCard}
            </View>
            <View style={[styles.kpiRow, r.isSmallPhone ? { flexWrap: 'wrap' } : undefined]}>
              {khataCard}
              {payableCard}
            </View>
            <View style={[styles.kpiRow, r.isSmallPhone ? { flexWrap: 'wrap' } : undefined]}>
              {lowStockCard}
              {valuationCard}
            </View>
          </View>
        );
      })()}

      {/* Cash & Bank Balance (As on Today) */}
      <Card style={{ gap: 10 }}>
        <View style={[styles.rowBetween, { flexWrap: 'wrap', gap: 8 }]}>
          <View style={{ flex: 1, minWidth: 160 }}>
            <Text style={[styles.sectionTitle, { color: tokens.text }]}>
              {t('Cash & Bank Balance')}
            </Text>
            <Text style={{ fontSize: 11, color: tokens.textMuted, marginTop: 2 }}>
              {t('As on {{date}}', {
                date: new Date().toLocaleDateString('en-IN', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                }),
              })}{' '}
              • {cashBankReport.bankCount} {t('Bank Accounts')} • {cashBankReport.upiCount}{' '}
              {t('UPI Accounts')}
            </Text>
          </View>
          <ThemedButton
            title={t('Cash Book / Bank Book')}
            variant="secondary"
            compact
            onPress={() => onNavigateTab('cash-bank-book')}
          />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {[
            {
              label: t('Cash in Hand'),
              value: `₹${formatMoney(cashBankReport.cashInHand)}`,
              bg: tokens.emeraldBg,
              border: tokens.emeraldBorder,
              color: tokens.emeraldText,
            },
            {
              label: t('Bank Balance'),
              value: `₹${formatMoney(cashBankReport.bankBalance)}`,
              bg: tokens.blueBg,
              border: tokens.blueBorder,
              color: tokens.blueText,
            },
            {
              label: t('UPI Balance'),
              value: `₹${formatMoney(cashBankReport.upiBalance)}`,
              bg: tokens.purpleBg,
              border: tokens.purpleBorder,
              color: tokens.purpleText,
            },
            {
              label: t('Total Liquidity'),
              value: `₹${formatMoney(cashBankReport.totalLiquidity)}`,
              bg: tokens.cardSecondary,
              border: tokens.border,
              color: tokens.text,
            },
          ].map((tile) => (
            <View
              key={tile.label}
              style={{
                flexGrow: 1,
                minWidth: isTablet ? 140 : '47%',
                padding: 10,
                borderRadius: 10,
                borderWidth: 1,
                backgroundColor: tile.bg,
                borderColor: tile.border,
              }}
            >
              <Text style={{ fontSize: 10.5, fontWeight: '600', color: tile.color }} numberOfLines={1}>
                {tile.label}
              </Text>
              <Text style={{ fontSize: 15, fontWeight: '900', color: tile.color, marginTop: 3 }} numberOfLines={1}>
                {tile.value}
              </Text>
            </View>
          ))}
        </View>
      </Card>

      {/* Business Modules Overview */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {[
          {
            key: 'purchases',
            title: t('Purchases'),
            value: `₹${formatMoney(purchaseReport.total)}`,
            sub: `${t('{{count}} bills', { count: purchaseReport.count })} • ${t('Payable')} ₹${formatIndianCurrency(purchaseReport.due, 0)}`,
            color: tokens.blueText,
            tab: 'purchase-invoices' as TabId,
          },
          {
            key: 'sales',
            title: t('Sales'),
            value: `₹${formatMoney(stats.sales)}`,
            sub: `${t('{{count}} invoice(s)', { count: stats.count })} • ${t('Avg bill')} ₹${formatIndianCurrency(stats.avgBill, 0)}`,
            color: tokens.emeraldText,
            tab: 'all-sales' as TabId,
          },
          {
            key: 'inventory',
            title: t('Inventory'),
            value: `₹${formatIndianCurrency(Math.round(stats.stockValuation), 0)}`,
            sub: `${t('{{count}} product(s)', { count: products.length })} • ${t('Low Stock')} ${stats.lowStock.length}`,
            color: tokens.text,
            tab: 'inventory' as TabId,
          },
          {
            key: 'expenses',
            title: t('Expenses'),
            value: `₹${formatMoney(expenseReport.total)}`,
            sub: `${t('{{count}} entries', { count: expenseReport.count })} • ${expenseReport.topCategory || t('Top Category')}`,
            color: tokens.roseText,
            tab: 'expenses' as TabId,
          },
          {
            key: 'attendance',
            title: `${t('Attendance')} (${t('Today')})`,
            value: `${attendanceReport.todayCounts.PRESENT} / ${attendanceReport.attendanceWorkerCount || attendanceReport.activeWorkerCount} ${t('Present')}`,
            sub: `${t('Absent')} ${attendanceReport.todayCounts.ABSENT} • ${t('Half Day')} ${attendanceReport.todayCounts.HALF_DAY} • ${t('Leave')} ${attendanceReport.todayCounts.LEAVE}`,
            color: tokens.blueText,
            tab: 'rojgar' as TabId,
          },
        ].map((mod) => (
          <TouchableOpacity
            key={mod.key}
            activeOpacity={0.8}
            onPress={() => onNavigateTab(mod.tab)}
            style={{
              flexGrow: 1,
              minWidth: r.isDesktop ? 180 : isTablet ? '31%' : '47%',
            }}
          >
            <Card style={{ gap: 4, height: '100%' }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.textMuted }} numberOfLines={1}>
                {mod.title}
              </Text>
              <Text style={{ fontSize: 16, fontWeight: '900', color: mod.color }} numberOfLines={1}>
                {mod.value}
              </Text>
              <Text style={{ fontSize: 10.5, color: tokens.textMuted }} numberOfLines={1}>
                {mod.sub}
              </Text>
            </Card>
          </TouchableOpacity>
        ))}
      </View>

      {/* Financial Summary Strip (COGS & Profit %) */}
      <Card style={{ gap: 8 }}>
        <Text style={[styles.sectionTitle, { color: tokens.text }]}>{t('Financial Summary')}</Text>
        <View style={[styles.summaryStrip, { flexWrap: 'wrap' }]}>
          <View style={{ flex: 1, minWidth: 110 }}>
            <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t('Gross Sales')}</Text>
            <Text style={{ fontSize: 13.5, fontWeight: '800', color: tokens.text }}>
              ₹{formatMoney(stats.sales)}
            </Text>
          </View>
          <View style={{ flex: 1, minWidth: 110 }}>
            <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t('Cost (COGS)')}</Text>
            <Text style={{ fontSize: 13.5, fontWeight: '800', color: tokens.amberText }}>
              ₹{formatMoney(stats.totalCost)}
            </Text>
          </View>
          <View style={{ flex: 1, minWidth: 130 }}>
            <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t('Net Profit')}</Text>
            <Text style={{ fontSize: 13.5, fontWeight: '800', color: tokens.emeraldText }}>
              ₹{formatMoney(stats.profit)} ({stats.profitMargin.toFixed(1)}%)
            </Text>
          </View>
        </View>
      </Card>

      {/* Payment Breakdown */}
      <Card style={{ gap: 10 }}>
        <Text style={[styles.sectionTitle, { color: tokens.text }]}>{t('Payment Split')}</Text>
        {Object.entries(stats.split).map(([mode, amt]) => {
          const pct = stats.sales > 0 ? Math.min(100, Math.round((amt / stats.sales) * 100)) : 0;
          return (
            <View key={mode} style={{ gap: 4 }}>
              <View style={styles.rowBetween}>
                <Text style={{ fontSize: 12.5, fontWeight: '600', color: tokens.textSecondary }}>
                  {mode}
                </Text>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: tokens.text }}>
                  ₹{formatMoney(amt)} ({pct}%)
                </Text>
              </View>
              <View style={[styles.barTrack, { backgroundColor: tokens.mutedBg }]}>
                <View
                  style={[
                    styles.barFill,
                    {
                      width: `${pct}%`,
                      backgroundColor: mode === 'Udhaar' ? '#e11d48' : tokens.palette.accent,
                    },
                  ]}
                />
              </View>
            </View>
          );
        })}
      </Card>

      {/* Purchases, Expenses & Team Attendance Summary Panels */}
      <View style={{ flexDirection: r.isDesktop ? 'row' : 'column', gap: 12, alignItems: 'stretch' }}>
        {/* Purchases & Payables */}
        <Card style={{ gap: 8, flex: r.isDesktop ? 1 : undefined, minWidth: 0 }}>
          <View style={[styles.rowBetween, { flexWrap: 'wrap', gap: 6 }]}>
            <View style={{ flex: 1, minWidth: 140 }}>
              <Text style={[styles.sectionTitle, { color: tokens.text }]}>
                {t('Purchases & Payables')} ({purchaseReport.count})
              </Text>
              <Text style={{ fontSize: 11, color: tokens.textMuted }}>{t(rangeLabel)}</Text>
            </View>
            <ThemedButton
              title={t('Purchase Bills')}
              variant="secondary"
              compact
              onPress={() => onNavigateTab('purchase-invoices')}
            />
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <View style={{ flex: 1, padding: 8, borderRadius: 8, borderWidth: 1, backgroundColor: tokens.blueBg, borderColor: tokens.blueBorder }}>
              <Text style={{ fontSize: 10, color: tokens.blueText }} numberOfLines={1}>{t('Period Purchases')}</Text>
              <Text style={{ fontSize: 12.5, fontWeight: '800', color: tokens.blueText }} numberOfLines={1}>₹{formatMoney(purchaseReport.total)}</Text>
            </View>
            <View style={{ flex: 1, padding: 8, borderRadius: 8, borderWidth: 1, backgroundColor: tokens.emeraldBg, borderColor: tokens.emeraldBorder }}>
              <Text style={{ fontSize: 10, color: tokens.emeraldText }} numberOfLines={1}>{t('Paid')}</Text>
              <Text style={{ fontSize: 12.5, fontWeight: '800', color: tokens.emeraldText }} numberOfLines={1}>₹{formatMoney(purchaseReport.paid)}</Text>
            </View>
            <View style={{ flex: 1, padding: 8, borderRadius: 8, borderWidth: 1, backgroundColor: tokens.amberBg, borderColor: tokens.amberBorder }}>
              <Text style={{ fontSize: 10, color: tokens.amberText }} numberOfLines={1}>{t('Payable')}</Text>
              <Text style={{ fontSize: 12.5, fontWeight: '800', color: tokens.amberText }} numberOfLines={1}>₹{formatMoney(purchaseReport.due)}</Text>
            </View>
          </View>
          <Text style={{ fontSize: 10.5, fontWeight: '700', color: tokens.textMuted, textTransform: 'uppercase' }}>
            {t('Recent purchases')}
          </Text>
          {purchaseReport.recent.length === 0 ? (
            <View style={{ paddingVertical: 12 }}>
              <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.textSecondary }}>
                {t('No purchases in this period')}
              </Text>
              <Text style={{ fontSize: 10.5, color: tokens.textMuted, marginTop: 2 }}>
                {t('No purchase activity in selected period.')}
              </Text>
            </View>
          ) : (
            purchaseReport.recent.map((p) => (
              <View key={String(p.id)} style={[styles.listRow, { borderTopColor: tokens.border }]}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text style={{ fontWeight: '700', fontSize: 12, color: tokens.text }} numberOfLines={1}>
                    {p.purchaseNumber}
                  </Text>
                  <Text style={{ fontSize: 10.5, color: tokens.textMuted }} numberOfLines={1}>
                    {p.supplierName} • {formatDisplayDate(p.date)}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={{ fontWeight: '800', fontSize: 12, color: tokens.text }}>
                    ₹{formatMoney(p.total)}
                  </Text>
                  {p.due > 0 ? (
                    <Text style={{ fontSize: 10, color: tokens.amberText }}>
                      {t('Due')} ₹{formatIndianCurrency(p.due, 0)}
                    </Text>
                  ) : null}
                </View>
              </View>
            ))
          )}
        </Card>

        {/* Expenses & Category Breakdown */}
        <Card style={{ gap: 8, flex: r.isDesktop ? 1 : undefined, minWidth: 0 }}>
          <View style={[styles.rowBetween, { flexWrap: 'wrap', gap: 6 }]}>
            <View style={{ flex: 1, minWidth: 140 }}>
              <Text style={[styles.sectionTitle, { color: tokens.text }]}>
                {t('Expenses')} ({expenseReport.count})
              </Text>
              <Text style={{ fontSize: 11, color: tokens.textMuted }}>{t(rangeLabel)}</Text>
            </View>
            <ThemedButton
              title={t('Expense Reports')}
              variant="secondary"
              compact
              onPress={() => onNavigateTab('expenses')}
            />
          </View>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <View style={{ flex: 1, padding: 8, borderRadius: 8, borderWidth: 1, backgroundColor: tokens.roseBg, borderColor: tokens.roseBorder }}>
              <Text style={{ fontSize: 10, color: tokens.roseText }} numberOfLines={1}>{t('Total Expenses')}</Text>
              <Text style={{ fontSize: 12.5, fontWeight: '800', color: tokens.roseText }} numberOfLines={1}>₹{formatMoney(expenseReport.total)}</Text>
            </View>
            <View style={{ flex: 1, padding: 8, borderRadius: 8, borderWidth: 1, backgroundColor: tokens.emeraldBg, borderColor: tokens.emeraldBorder }}>
              <Text style={{ fontSize: 10, color: tokens.emeraldText }} numberOfLines={1}>{t('Paid')}</Text>
              <Text style={{ fontSize: 12.5, fontWeight: '800', color: tokens.emeraldText }} numberOfLines={1}>₹{formatMoney(expenseReport.paid)}</Text>
            </View>
            <View style={{ flex: 1, padding: 8, borderRadius: 8, borderWidth: 1, backgroundColor: tokens.amberBg, borderColor: tokens.amberBorder }}>
              <Text style={{ fontSize: 10, color: tokens.amberText }} numberOfLines={1}>{t('Due')}</Text>
              <Text style={{ fontSize: 12.5, fontWeight: '800', color: tokens.amberText }} numberOfLines={1}>₹{formatMoney(expenseReport.due)}</Text>
            </View>
          </View>
          <Text style={{ fontSize: 10.5, fontWeight: '700', color: tokens.textMuted, textTransform: 'uppercase' }}>
            {t('Expense breakdown')}
          </Text>
          {expenseReport.categoryBreakdown.length === 0 ? (
            <View style={{ paddingVertical: 12 }}>
              <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.textSecondary }}>
                {t('No expenses in this period')}
              </Text>
              <Text style={{ fontSize: 10.5, color: tokens.textMuted, marginTop: 2 }}>
                {t('No expenses found')}
              </Text>
            </View>
          ) : (
            <View style={{ gap: 8 }}>
              {expenseReport.categoryBreakdown.map((category) => {
                const share =
                  expenseReport.total > 0
                    ? Math.max(4, Math.round((category.amount / expenseReport.total) * 100))
                    : 0;
                return (
                  <View key={category.name} style={{ gap: 3 }}>
                    <View style={styles.rowBetween}>
                      <Text style={{ fontSize: 11.5, color: tokens.textSecondary, flex: 1 }} numberOfLines={1}>
                        {t(category.name)}
                      </Text>
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: tokens.text }}>
                        ₹{formatMoney(category.amount)}
                      </Text>
                    </View>
                    <View style={[styles.barTrack, { backgroundColor: tokens.mutedBg }]}>
                      <View style={[styles.barFill, { width: `${share}%`, backgroundColor: '#fb7185' }]} />
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </Card>

        {/* Team Attendance (Today + Period) */}
        <Card style={{ gap: 8, flex: r.isDesktop ? 1 : undefined, minWidth: 0 }}>
          <View style={[styles.rowBetween, { flexWrap: 'wrap', gap: 6 }]}>
            <View style={{ flex: 1, minWidth: 140 }}>
              <Text style={[styles.sectionTitle, { color: tokens.text }]}>
                {t('Team Attendance')} ({attendanceReport.activeWorkerCount})
              </Text>
              <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                {t('Today Attendance')} •{' '}
                {new Date().toLocaleDateString('en-IN', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}
              </Text>
            </View>
            <ThemedButton
              title={t('Workers & Attendance')}
              variant="secondary"
              compact
              onPress={() => onNavigateTab('rojgar')}
            />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {[
              { label: 'Present', count: attendanceReport.todayCounts.PRESENT, bg: tokens.emeraldBg, border: tokens.emeraldBorder, color: tokens.emeraldText },
              { label: 'Absent', count: attendanceReport.todayCounts.ABSENT, bg: tokens.roseBg, border: tokens.roseBorder, color: tokens.roseText },
              { label: 'Half Day', count: attendanceReport.todayCounts.HALF_DAY, bg: tokens.amberBg, border: tokens.amberBorder, color: tokens.amberText },
              { label: 'Leave', count: attendanceReport.todayCounts.LEAVE, bg: tokens.blueBg, border: tokens.blueBorder, color: tokens.blueText },
            ].map((item) => (
              <View
                key={item.label}
                style={{
                  flexGrow: 1,
                  minWidth: '47%',
                  padding: 7,
                  borderRadius: 8,
                  borderWidth: 1,
                  backgroundColor: item.bg,
                  borderColor: item.border,
                }}
              >
                <Text style={{ fontSize: 10, color: item.color }}>{t(item.label)}</Text>
                <Text style={{ fontSize: 14, fontWeight: '800', color: item.color }}>{item.count}</Text>
              </View>
            ))}
          </View>
          <View style={{ padding: 8, borderRadius: 8, borderWidth: 1, backgroundColor: tokens.cardSecondary, borderColor: tokens.border, gap: 4 }}>
            <View style={styles.rowBetween}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.textSecondary }}>
                {t('Attendance in period')}
              </Text>
              <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t(rangeLabel)}</Text>
            </View>
            <Text style={{ fontSize: 11, color: tokens.textSecondary }}>
              {t('Present')}: {attendanceReport.rangeCounts.PRESENT} • {t('Half Day')}:{' '}
              {attendanceReport.rangeCounts.HALF_DAY} • {t('Absent')}:{' '}
              {attendanceReport.rangeCounts.ABSENT} • {t('Leave')}:{' '}
              {attendanceReport.rangeCounts.LEAVE}
            </Text>
            <View style={[styles.rowBetween, { borderTopWidth: 1, borderTopColor: tokens.border, paddingTop: 4 }]}>
              <Text style={{ fontSize: 11, color: tokens.textMuted }}>{t('Period wage')}</Text>
              <Text style={{ fontSize: 11.5, fontWeight: '800', color: tokens.text }}>
                ₹{formatMoney(attendanceReport.totalWage)}
              </Text>
            </View>
          </View>
          <Text style={{ fontSize: 10.5, fontWeight: '700', color: tokens.textMuted, textTransform: 'uppercase' }}>
            {t('Recent attendance')}
          </Text>
          {attendanceReport.recent.length === 0 ? (
            <Text style={{ fontSize: 11.5, color: tokens.textMuted, paddingVertical: 8 }}>
              {t('No attendance in this period')}
            </Text>
          ) : (
            attendanceReport.recent.map((entry) => {
              const meta = ATTENDANCE_STATUS_META[entry.status];
              return (
                <View key={String(entry.id)} style={[styles.listRow, { borderTopColor: tokens.border }]}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={{ fontWeight: '700', fontSize: 12, color: tokens.text }} numberOfLines={1}>
                      {entry.workerName}
                    </Text>
                    <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>
                      {formatDisplayDate(entry.dateKey || entry.date)}
                    </Text>
                  </View>
                  <Badge label={t(meta.label)} tone={meta.tone} />
                </View>
              );
            })
          )}
        </Card>
      </View>

      {/* Stock Report & Invoice List (2-column on desktop) */}
      <View style={{ flexDirection: r.isDesktop ? 'row' : 'column', gap: 12, alignItems: 'stretch' }}>
        <Card style={{ gap: 8, flex: r.isDesktop ? 1 : undefined, minWidth: 0 }}>
          <View style={[styles.rowBetween, { flexWrap: 'wrap', gap: 6 }]}>
            <Text style={[styles.sectionTitle, { color: tokens.text }]}>{t('Item Stock Report')}</Text>
            <ThemedButton
              title={t('Inventory')}
              variant="secondary"
              compact
              onPress={() => onNavigateTab('inventory')}
            />
          </View>
          <HorizontalChips
            options={[
              { id: 'all', label: t('All Items ({{count}})', { count: products.length }) },
              { id: 'low_stock', label: t('Low Stock Alerts ({{count}})', { count: stats.lowStock.length }) },
            ]}
            selected={stockTab}
            onSelect={(id) => setStockTab(id as 'all' | 'low_stock')}
          />
          {pagedStock.slice.length === 0 ? (
            <Text style={{ fontSize: 12, color: tokens.textMuted, paddingVertical: 8 }}>
              {t('No matching products in this view.')}
            </Text>
          ) : (
            pagedStock.slice.map((p) => {
              const isLow = isLowStockProduct(p);
              const isTracked = isStockTrackedProduct(p);
              const pType = normalizeProductType(p.productType);
              return (
                <View key={p.id} style={[styles.listRow, { borderTopColor: tokens.border }]}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Text style={{ fontWeight: '700', color: tokens.text }} numberOfLines={1}>
                        {p.name}
                      </Text>
                      {pType !== 'physical' ? (
                        <Badge label={t(getProductTypeShortLabel(pType))} tone="blue" />
                      ) : null}
                      {p.hasVariants && (p.variants?.length || 0) > 0 ? (
                        <Badge label={t('{{count}} Var', { count: p.variants?.length || 0 })} tone="purple" />
                      ) : null}
                    </View>
                    <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                      {t(p.category || 'General')} • ₹{formatMoney(Number(p.sellingPrice) || 0)}
                    </Text>
                    <VariantStockChips product={p} limit={3} compact style={{ marginTop: 4 }} />
                  </View>
                  {isTracked ? (
                    <Badge
                      label={`${p.stock || 0} ${t(p.unit || 'pcs')}${isLow ? ` • ${t('Low')}` : ''}`}
                      tone={isLow ? 'rose' : 'emerald'}
                    />
                  ) : (
                    <Badge label={t('No Stock Needed')} tone="blue" />
                  )}
                </View>
              );
            })
          )}
          <PaginationBar
            currentPage={pagedStock.safePage}
            totalItems={pagedStock.totalItems}
            pageSize={10}
            onPageChange={setStockPage}
            label={t('items')}
          />
        </Card>

        <Card style={{ gap: 8, flex: r.isDesktop ? 1 : undefined, minWidth: 0 }}>
          <View style={[styles.rowBetween, { flexWrap: 'wrap', gap: 6 }]}>
            <Text style={[styles.sectionTitle, { color: tokens.text }]}>
              {t('Invoice List ({{count}})', { count: displayedInvoices.length })}
            </Text>
            <ThemedButton
              title={t('All Sales')}
              variant="secondary"
              compact
              onPress={() => onNavigateTab('all-sales')}
            />
          </View>
          <HorizontalChips
            multiple
            allId="all"
            options={[
              { id: 'all', label: t('All') },
              { id: 'due', label: t('Due') },
              { id: 'cash', label: t('Cash') },
              { id: 'upi', label: t('UPI') },
              { id: 'card', label: t('Card') },
              { id: 'udhaar', label: t('Udhaar') },
            ]}
            selectedValues={invoiceModeFilters}
            onSelectValues={setInvoiceModeFilters}
          />
          {pagedInvoices.slice.length === 0 ? (
            <Text style={{ fontSize: 12, color: tokens.textMuted, paddingVertical: 8 }}>
              {t('No invoices recorded in {{range}}.', { range: t(rangeLabel) })}
            </Text>
          ) : (
            pagedInvoices.slice.map((inv) => (
              <TouchableOpacity
                key={inv.id}
                onPress={() => onViewInvoice(inv)}
                style={[styles.listRow, { borderTopColor: tokens.border }]}
              >
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <Text style={{ fontWeight: '700', color: tokens.text }}>{inv.invoiceNumber}</Text>
                    <Badge label={t(inv.paymentMode || 'Cash')} tone="neutral" />
                  </View>
                  <Text style={{ fontSize: 11.5, color: tokens.textMuted, marginTop: 2 }}>
                    {sanitizeCustomerName(inv.customer?.name) ? `${sanitizeCustomerName(inv.customer?.name)} • ` : ''}{formatDisplayDate(inv.date || inv.createdAt)}
                  </Text>
                </View>
                <Text style={{ fontWeight: '800', color: tokens.text }}>
                  ₹{formatMoney(Number(inv.grandTotal) || 0)}
                </Text>
              </TouchableOpacity>
            ))
          )}
          <PaginationBar
            currentPage={pagedInvoices.safePage}
            totalItems={pagedInvoices.totalItems}
            pageSize={10}
            onPageChange={setInvoicePage}
            label={t('invoices')}
          />
        </Card>
      </View>

      {/* Attendance Summary (Worker Summary Report with Employee Selection Filter) */}
      <Card style={{ gap: 10 }}>
        <View style={[styles.rowBetween, { flexWrap: 'wrap', gap: 8 }]}>
          <View style={{ flex: 1, minWidth: 160 }}>
            <Text style={[styles.sectionTitle, { color: tokens.text }]}>
              {t('Attendance Summary')} ({workerSummaryReport.workerSummaries.length})
            </Text>
            <Text style={{ fontSize: 11, color: tokens.textMuted }}>
              {t('Worker Summary')} • {rangeLabel}
            </Text>
          </View>
          <ThemedButton
            title={t('Workers & Attendance')}
            variant="secondary"
            compact
            onPress={() => onNavigateTab('rojgar')}
          />
        </View>

        <MultiSelectFilterField
          label={t('Employee')}
          allLabel={t('All Employees')}
          searchable
          searchPlaceholder={t('Search worker name, role or phone...')}
          options={attendanceWorkerOptions}
          selected={attendanceWorkerFilters}
          onChange={setAttendanceWorkerFilters}
        />

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {[
            { label: 'Present', value: String(workerSummaryReport.summary.presentCount), color: tokens.emeraldText },
            { label: 'Half Day', value: String(workerSummaryReport.summary.halfDayCount), color: tokens.amberText },
            { label: 'Absent', value: String(workerSummaryReport.summary.absentCount), color: tokens.roseText },
            { label: 'Leave', value: String(workerSummaryReport.summary.leaveCount), color: tokens.blueText },
            {
              label: 'Total Hours',
              value: `${formatHoursAsClock(workerSummaryReport.summary.workedHours)}h`,
              color: tokens.text,
            },
            {
              label: 'Total Wage',
              value: `₹${formatMoney(workerSummaryReport.summary.totalWage)}`,
              color: tokens.text,
            },
          ].map((kpi) => (
            <View
              key={kpi.label}
              style={{
                flexGrow: 1,
                minWidth: 96,
                padding: 8,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: tokens.border,
                backgroundColor: tokens.cardSecondary,
              }}
            >
              <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>{t(kpi.label)}</Text>
              <Text style={{ fontSize: 13.5, fontWeight: '800', color: kpi.color, marginTop: 2 }}>
                {kpi.value}
              </Text>
            </View>
          ))}
        </View>

        {pagedWorkerSummaries.slice.length === 0 ? (
          <Text style={{ fontSize: 12, color: tokens.textMuted, paddingVertical: 8 }}>
            {t('No attendance records found for this period.')}
          </Text>
        ) : (
          <View style={{ borderRadius: 12, borderWidth: 1, borderColor: tokens.border, overflow: 'hidden' }}>
            <View
              style={{
                padding: 10,
                backgroundColor: tokens.cardSecondary,
                borderBottomWidth: 1,
                borderBottomColor: tokens.border,
              }}
            >
              <Text style={{ fontWeight: '800', fontSize: 12.5, color: tokens.text }}>
                {t('Worker Summary')}
              </Text>
            </View>
            {pagedWorkerSummaries.slice.map((summary, idx) => {
              const workerMeta = workerById.get(String(summary.workerId || ''));
              return (
                <View
                  key={summary.workerId || idx}
                  style={{
                    padding: 10,
                    borderBottomWidth: idx === pagedWorkerSummaries.slice.length - 1 ? 0 : 1,
                    borderBottomColor: tokens.border,
                    gap: 3,
                  }}
                >
                  <View style={styles.rowBetween}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, paddingRight: 8, flexWrap: 'wrap' }}>
                      <Text style={{ fontWeight: '700', fontSize: 12.5, color: tokens.text }}>
                        {summary.name}
                      </Text>
                      {workerMeta?.employeeCode ? (
                        <Badge label={workerMeta.employeeCode} tone="blue" />
                      ) : null}
                    </View>
                    <Text style={{ fontWeight: '800', fontSize: 12.5, color: tokens.text }}>
                      ₹{formatMoney(summary.totalWage)}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                    {summary.roleTitle} • {summary.wageType === 'MONTHLY' ? t('Monthly') : summary.wageType === 'HOURLY' ? t('Hourly Wage') : t('Daily Wage')}
                  </Text>
                  <Text style={{ fontSize: 11, color: tokens.textSecondary }}>
                    {summary.presentDays}P • {summary.halfDays}H • {summary.absentDays}A • {summary.leaveDays}L
                    {summary.workedHours > 0 ? ` • ${t('Total Hours')}: ${formatHoursAsClock(summary.workedHours)}h` : ''}
                    {summary.overtimeHours > 0 ? ` • ${t('Overtime Hours')}: ${summary.overtimeHours}h ₹${formatMoney(summary.overtimeAmount)}` : ''}
                  </Text>
                </View>
              );
            })}
          </View>
        )}

        <PaginationBar
          currentPage={pagedWorkerSummaries.safePage}
          totalItems={pagedWorkerSummaries.totalItems}
          pageSize={10}
          onPageChange={setAttendanceSummaryPage}
          label="workers"
        />
      </Card>

      {/* Customer Ledger Reports */}
      <Card style={{ gap: 8 }}>
        <View style={styles.rowBetween}>
          <Text style={[styles.sectionTitle, { color: tokens.text }]}>
            {t('Customer Ledger Reports')}
          </Text>
          <ThemedButton
            title={t('Open Khata')}
            variant="secondary"
            compact
            onPress={() => onNavigateTab('khata')}
          />
        </View>
        <HorizontalChips
          options={[
            { id: 'all', label: t('All ({{count}})', { count: stats.ledgerReportList.length }) },
            {
              id: 'due',
              label: t('Due Udhaar ({{count}})', {
                count: stats.ledgerReportList.filter((c) => c.currentBalance > 0).length,
              }),
            },
            {
              id: 'active',
              label: t('Active in Period ({{count}})', {
                count: stats.ledgerReportList.filter((c) => c.hasActivity).length,
              }),
            },
          ]}
          selected={ledgerTab}
          onSelect={(id) => setLedgerTab(id as 'all' | 'due' | 'active')}
        />
        {pagedLedger.slice.length === 0 ? (
          <Text style={{ fontSize: 12, color: tokens.textMuted, paddingVertical: 8 }}>
            {t('No customer ledger records match this filter.')}
          </Text>
        ) : (
          pagedLedger.slice.map((c, idx) => (
            <TouchableOpacity
              key={c.id || idx}
              onPress={() => onNavigateTab('khata')}
              style={[styles.listRow, { borderTopColor: tokens.border }]}
            >
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={{ fontWeight: '700', color: tokens.text }}>{c.name}</Text>
                <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                  {c.phone || t('No phone')} •{' '}
                  {t('{{count}} bills • Sales ₹{{amount}}', {
                    count: c.periodBillsCount,
                    amount: formatMoney(c.periodSales),
                  })}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text
                  style={{
                    fontWeight: '800',
                    color: c.currentBalance > 0 ? tokens.roseText : tokens.emeraldText,
                  }}
                >
                  ₹{formatMoney(Math.abs(c.currentBalance))}
                </Text>
                <Text style={{ fontSize: 10, color: tokens.textMuted }}>
                  {c.currentBalance > 0 ? t('Udhaar Due') : c.currentBalance < 0 ? t('Advance') : t('Settled')}
                </Text>
              </View>
            </TouchableOpacity>
          ))
        )}
        <PaginationBar
          currentPage={pagedLedger.safePage}
          totalItems={pagedLedger.totalItems}
          pageSize={10}
          onPageChange={setLedgerPage}
          label={t('customers')}
        />
      </Card>

      {/* Supplier Ledger Reports */}
      <Card style={{ gap: 8 }}>
        <View style={styles.rowBetween}>
          <Text style={[styles.sectionTitle, { color: tokens.text }]}>
            {t('Supplier Ledger Reports')}
          </Text>
          <ThemedButton
            title={t('Supplier Ledger')}
            variant="secondary"
            compact
            onPress={() => onNavigateTab('supplier-ledger')}
          />
        </View>
        <HorizontalChips
          options={[
            {
              id: 'all',
              label: t('All ({{count}})', { count: stats.supplierLedgerReportList.length }),
            },
            {
              id: 'due',
              label: t('Payable Due ({{count}})', {
                count: stats.supplierLedgerReportList.filter((s) => s.currentBalance > 0).length,
              }),
            },
            {
              id: 'active',
              label: t('Active in Period ({{count}})', {
                count: stats.supplierLedgerReportList.filter((s) => s.hasActivity).length,
              }),
            },
          ]}
          selected={supplierLedgerTab}
          onSelect={(id) => setSupplierLedgerTab(id as 'all' | 'due' | 'active')}
        />
        {pagedSupplierLedger.slice.length === 0 ? (
          <Text style={{ fontSize: 12, color: tokens.textMuted, paddingVertical: 8 }}>
            {t('No supplier ledger records match this filter.')}
          </Text>
        ) : (
          pagedSupplierLedger.slice.map((s, idx) => (
            <TouchableOpacity
              key={s.id || idx}
              onPress={() =>
                onOpenSupplierLedger && s.rawSupplier
                  ? onOpenSupplierLedger(s.rawSupplier)
                  : onNavigateTab('supplier-ledger')
              }
              style={[styles.listRow, { borderTopColor: tokens.border }]}
            >
              <View style={{ flex: 1, paddingRight: 8 }}>
                <Text style={{ fontWeight: '700', color: tokens.text }}>{s.name}</Text>
                <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                  {s.phone || t('No phone')} •{' '}
                  {t('{{count}} bills • Purchases ₹{{amount}}', {
                    count: s.periodBillsCount,
                    amount: formatMoney(s.periodPurchases),
                  })}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text
                  style={{
                    fontWeight: '800',
                    color:
                      s.currentBalance > 0
                        ? tokens.roseText
                        : s.currentBalance < 0
                        ? tokens.palette.accent
                        : tokens.emeraldText,
                  }}
                >
                  ₹{formatMoney(Math.abs(s.currentBalance))}
                </Text>
                <Text style={{ fontSize: 10, color: tokens.textMuted }}>
                  {s.currentBalance > 0
                    ? t('Payable Due')
                    : s.currentBalance < 0
                    ? t('Advance')
                    : t('Settled')}
                </Text>
              </View>
            </TouchableOpacity>
          ))
        )}
        <PaginationBar
          currentPage={pagedSupplierLedger.safePage}
          totalItems={pagedSupplierLedger.totalItems}
          pageSize={10}
          onPageChange={setSupplierLedgerPage}
          label={t('suppliers')}
        />
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 12, gap: 12, paddingBottom: 32 },
  grid: { gap: 10 },
  kpiRow: { flexDirection: 'row', gap: 10 },
  kpiCard: { flex: 1, minWidth: 0, gap: 4 },
  kpiLabel: { fontSize: 11.5, fontWeight: '600' },
  kpiValue: { fontSize: 19, fontWeight: '900' },
  summaryStrip: { flexDirection: 'row', gap: 10 },
  sectionTitle: { fontSize: 14.5, fontWeight: '800' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  barTrack: { height: 7, borderRadius: 4, overflow: 'hidden' },
  barFill: { height: 7, borderRadius: 4 },
  listRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 1,
  },
});
