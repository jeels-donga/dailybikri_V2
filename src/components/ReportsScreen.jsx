import React, { useState, useMemo, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import {
  LuPackage,
  LuBookOpen,
  LuCalendar,
  LuFilter,
  LuRotateCcw,
  LuDownload,
  LuSearch,
  LuTriangleAlert,
  LuTrendingUp,
  LuDollarSign,
  LuReceipt,
  LuUsers,
  LuArrowUpRight,
  LuArrowRight,
  LuChevronLeft,
  LuChevronRight,
  LuChevronDown,
  LuChevronUp,
  LuPackageCheck,
  LuLayers,
  LuPrinter,
  LuFileSpreadsheet
} from 'react-icons/lu';
import Pagination from './Pagination';
const Gstr1ReportPanel = lazy(() => import('./Gstr1ReportPanel'));
import {
  buildSelectedItemLedgerExport,
  computeItemLedgerReport,
  escapeCsvCell,
  formatCsvBarcodeCell
} from '../../shared/itemLedger';
import { buildTableXlsxBlob, triggerBlobDownload } from '../utils/spreadsheet';
import { matchesMultiFilter, toggleMultiFilterValue } from '../../shared/filterUtils';
import { formatVariantStockSummary, normalizeTrackingType } from '../../shared/unitTracking';
import { getProductTypeShortLabel, isStockTrackedProduct, normalizeProductType } from '../../shared/productTypes';
import { sanitizeCustomerName } from '../../shared/invoiceAutomation';
import MultiSelectFilter from './common/MultiSelectFilter';
import VariantStockChips from './common/VariantStockChips';
import { usePageHeader } from '../utils/pageHeader';
import { useTranslation } from '../context/LanguageContext';
import { Gstr1ReportSkeleton } from './common/ScreenSkeletons';

export default function ReportsScreen({ 
  products = [], 
  invoices = [], 
  sellReturns = [],
  purchases = [],
  purchaseReturns = [],
  customers = [], 
  settings = {}, 
  onNavigate,
  onSelectInvoice,
  onSelectPurchaseDoc
}) {
  const { t } = useTranslation();
  // Main Tab: 'stock' | 'item_ledger' | 'sell_returns' | 'customer_ledger' | 'gstr1'
  usePageHeader(
    'Reports & Analytics',
    'Item stock valuation, sales, purchase & return ledger & customer udhaar reports'
  );
  const [activeTab, setActiveTabState] = useState('stock');
  const tabsScrollRef = useRef(null);
  const [tabScrollState, setTabScrollState] = useState({
    hasOverflow: false,
    canLeft: false,
    canRight: false
  });

  const updateTabScrollState = useCallback(() => {
    const el = tabsScrollRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    setTabScrollState({
      hasOverflow: maxScroll > 4,
      canLeft: el.scrollLeft > 4,
      canRight: el.scrollLeft < maxScroll - 4
    });
  }, []);

  useEffect(() => {
    updateTabScrollState();
    const el = tabsScrollRef.current;
    if (!el) return;
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateTabScrollState) : null;
    if (ro) ro.observe(el);
    window.addEventListener('resize', updateTabScrollState);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', updateTabScrollState);
    };
  }, [updateTabScrollState, products.length, invoices.length, sellReturns.length, purchases.length, purchaseReturns.length, customers.length]);

  const scrollReportTabs = (direction) => {
    const el = tabsScrollRef.current;
    if (!el) return;
    const delta = Math.max(180, Math.round(el.clientWidth * 0.6)) * direction;
    el.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const handleSelectReportTab = (tabId, e) => {
    setActiveTab(tabId);
    e?.currentTarget?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
  };

  // Date Filter State
  const [dateFilter, setDateFilterState] = useState('all'); // 'all', 'today', 'yesterday', '7days', 'this_month', 'last_month', 'custom'
  const [customStartDate, setCustomStartDateState] = useState('');
  const [customEndDate, setCustomEndDateState] = useState('');

  // 10-Slot Pagination States
  const PAGE_SIZE = 10;
  const [stockPage, setStockPage] = useState(1);
  const [itemLedgerPage, setItemLedgerPage] = useState(1);
  const [customerLedgerPage, setCustomerLedgerPage] = useState(1);
  const [sellReturnPage, setSellReturnPage] = useState(1);

  // Search & Filter States
  const [stockSearch, setStockSearchState] = useState('');
  const [stockStatusFilters, setStockStatusFiltersState] = useState([]); // 'low' | 'out'
  const [stockCategoryFilters, setStockCategoryFiltersState] = useState([]);
  const [stockTrackingFilters, setStockTrackingFiltersState] = useState([]);
  const [stockGstFilters, setStockGstFiltersState] = useState([]);

  const [itemLedgerSearch, setItemLedgerSearchState] = useState('');
  const [itemLedgerTypeFilters, setItemLedgerTypeFiltersState] = useState([]); // 'OPENING' | 'SALE' | 'RETURN' | 'PURCHASE' | 'PURCHASE_RETURN'
  const [expandedItemId, setExpandedItemId] = useState(null);
  const [selectedItemLedgerIds, setSelectedItemLedgerIds] = useState([]);

  const [customerLedgerSearch, setCustomerLedgerSearchState] = useState('');
  const [customerLedgerFilters, setCustomerLedgerFiltersState] = useState([]); // 'due' | 'active'

  const [sellReturnSearch, setSellReturnSearchState] = useState('');
  const [sellReturnModeFilters, setSellReturnModeFiltersState] = useState([]);

  // Reset pagination in the same event that changes a filter instead of in
  // follow-up effects, which would render the report twice for every change.
  const resetAllReportPages = () => {
    setStockPage(1);
    setItemLedgerPage(1);
    setCustomerLedgerPage(1);
    setSellReturnPage(1);
  };
  const resetDateDependentPages = () => {
    setItemLedgerPage(1);
    setCustomerLedgerPage(1);
    setSellReturnPage(1);
  };
  const setActiveTab = (tabId) => {
    setActiveTabState(tabId);
    resetAllReportPages();
  };
  const setDateFilter = (value) => {
    setDateFilterState(value);
    resetDateDependentPages();
  };
  const setCustomStartDate = (value) => {
    setCustomStartDateState(value);
    resetDateDependentPages();
  };
  const setCustomEndDate = (value) => {
    setCustomEndDateState(value);
    resetDateDependentPages();
  };
  const setStockSearch = (value) => {
    setStockSearchState(value);
    setStockPage(1);
  };
  const setStockStatusFilters = (value) => {
    setStockStatusFiltersState(value);
    setStockPage(1);
  };
  const setStockCategoryFilters = (value) => {
    setStockCategoryFiltersState(value);
    setStockPage(1);
  };
  const setStockTrackingFilters = (value) => {
    setStockTrackingFiltersState(value);
    setStockPage(1);
  };
  const setStockGstFilters = (value) => {
    setStockGstFiltersState(value);
    setStockPage(1);
  };
  const setItemLedgerSearch = (value) => {
    setItemLedgerSearchState(value);
    setItemLedgerPage(1);
  };
  const setItemLedgerTypeFilters = (value) => {
    setItemLedgerTypeFiltersState(value);
    setItemLedgerPage(1);
  };
  const setCustomerLedgerSearch = (value) => {
    setCustomerLedgerSearchState(value);
    setCustomerLedgerPage(1);
  };
  const setCustomerLedgerFilters = (value) => {
    setCustomerLedgerFiltersState(value);
    setCustomerLedgerPage(1);
  };
  const setSellReturnSearch = (value) => {
    setSellReturnSearchState(value);
    setSellReturnPage(1);
  };
  const setSellReturnModeFilters = (value) => {
    setSellReturnModeFiltersState(value);
    setSellReturnPage(1);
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

  // 2. Shared date range filter for Invoices and Sell Returns
  const filterByDateRange = (list) => {
    if (!list || !Array.isArray(list)) return [];
    const sorted = [...list].sort((a, b) => new Date(b.date || b.createdAt) - new Date(a.date || a.createdAt));
    if (dateFilter === 'all' || (!rangeInfo.start && !rangeInfo.end)) {
      return sorted;
    }
    return sorted.filter(doc => {
      const dVal = doc.date || doc.createdAt;
      if (!dVal) return false;
      const docDate = new Date(dVal);
      if (isNaN(docDate.getTime())) return false;
      if (rangeInfo.start && docDate < rangeInfo.start) return false;
      if (rangeInfo.end && docDate > rangeInfo.end) return false;
      return true;
    });
  };

  const filteredInvoices = useMemo(() => filterByDateRange(invoices), [invoices, dateFilter, rangeInfo]);
  const filteredSellReturns = useMemo(() => filterByDateRange(sellReturns), [sellReturns, dateFilter, rangeInfo]);
  const filteredPurchases = useMemo(
    () => filterByDateRange(purchases).filter((p) => String(p?.status || '').toUpperCase() !== 'DRAFT'),
    [purchases, dateFilter, rangeInfo]
  );
  const filteredPurchaseReturns = useMemo(() => filterByDateRange(purchaseReturns), [purchaseReturns, dateFilter, rangeInfo]);

  // Unique categories list for filtering
  const categories = useMemo(() => {
    const set = new Set();
    (products || []).forEach(p => {
      if (p.category) set.add(p.category.trim());
    });
    return Array.from(set).sort();
  }, [products]);

  // ==========================================
  // TAB 1: ITEM STOCK REPORT
  // ==========================================
  const stockReportList = useMemo(() => {
    if (!products || !Array.isArray(products)) return [];

    let list = products.map(p => {
      const pType = normalizeProductType(p.productType);
      const isTracked = isStockTrackedProduct(p);
      const stock = Number(p.stock) || 0;
      const minAlert = Number(p.minStockAlert) || 10;
      const cost = Number(p.wholesalePrice) > 0 ? Number(p.wholesalePrice) : (Number(p.costPrice) || 0);
      const price = Number(p.sellingPrice) || 0;
      const valuation = stock * cost;
      const retailValuation = stock * price;

      let status = 'healthy';
      if (!isTracked) status = 'not_tracked';
      else if (stock <= 0) status = 'out_of_stock';
      else if (stock <= minAlert) status = 'low_stock';

      return {
        id: p.id || p._id,
        name: p.name || 'Unnamed Product',
        productType: pType,
        category: p.category || 'General',
        barcode: p.barcode || '',
        sku: p.sku || '',
        stock,
        unit: p.unit || 'pcs',
        minAlert,
        costPrice: cost,
        sellingPrice: price,
        valuation,
        retailValuation,
        status,
        trackingType: normalizeTrackingType(p.trackingType || 'none'),
        gstRate: String(Number(p.gstRate) || 0),
        trackQuantity: isTracked,
        hasVariants: Boolean(p.hasVariants),
        variants: p.variants || []
      };
    });

    // Apply Status Filter
    if (stockStatusFilters.length > 0) {
      list = list.filter((item) =>
        stockStatusFilters.some((sf) => {
          if (sf === 'low') return item.status === 'low_stock' || item.status === 'out_of_stock';
          if (sf === 'out') return item.status === 'out_of_stock';
          return false;
        })
      );
    }

    // Apply Category Filter
    if (stockCategoryFilters.length > 0) {
      list = list.filter((item) => matchesMultiFilter(stockCategoryFilters, item.category));
    }

    // Apply Tracking & GST Filters
    if (stockTrackingFilters.length > 0) {
      list = list.filter((item) => matchesMultiFilter(stockTrackingFilters, item.trackingType));
    }
    if (stockGstFilters.length > 0) {
      list = list.filter((item) => matchesMultiFilter(stockGstFilters, item.gstRate));
    }

    // Apply Search Term
    if (stockSearch.trim()) {
      const q = stockSearch.toLowerCase().trim();
      list = list.filter(item => 
        item.name.toLowerCase().includes(q) ||
        item.barcode.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.hasVariants && Array.isArray(item.variants) && item.variants.some((v) =>
          (v.title && v.title.toLowerCase().includes(q)) ||
          (v.barcode && v.barcode.toLowerCase().includes(q)) ||
          (v.sku && v.sku.toLowerCase().includes(q))
        ))
      );
    }

    // Sort: Out of stock first, then low stock, then alphabetical
    return list.sort((a, b) => {
      if (a.stock <= 0 && b.stock > 0) return -1;
      if (a.stock > 0 && b.stock <= 0) return 1;
      if (a.stock <= a.minAlert && b.stock > b.minAlert) return -1;
      if (a.stock > a.minAlert && b.stock <= b.minAlert) return 1;
      return a.name.localeCompare(b.name);
    });
  }, [products, stockStatusFilters, stockCategoryFilters, stockTrackingFilters, stockGstFilters, stockSearch]);

  const stockSummary = useMemo(() => {
    const totalItems = products.length;
    const totalStock = products.reduce((sum, p) => sum + (Number(p.stock) || 0), 0);
    const totalCostValuation = products.reduce((sum, p) => {
      const c = Number(p.wholesalePrice) > 0 ? Number(p.wholesalePrice) : (Number(p.costPrice) || 0);
      return sum + ((Number(p.stock) || 0) * c);
    }, 0);
    const totalRetailValuation = products.reduce((sum, p) => {
      return sum + ((Number(p.stock) || 0) * (Number(p.sellingPrice) || 0));
    }, 0);
    const lowStockCount = products.filter(
      (p) => isStockTrackedProduct(p) && Math.max(0, Number(p.stock) || 0) <= (p.minStockAlert ?? 10)
    ).length;
    const outOfStockCount = products.filter(
      (p) => isStockTrackedProduct(p) && Math.max(0, Number(p.stock) || 0) <= 0
    ).length;

    return {
      totalItems,
      totalStock,
      totalCostValuation,
      totalRetailValuation,
      lowStockCount,
      outOfStockCount
    };
  }, [products]);

  const totalStockPages = Math.ceil(stockReportList.length / PAGE_SIZE) || 1;
  const pagedStockList = useMemo(() => {
    const start = (stockPage - 1) * PAGE_SIZE;
    return stockReportList.slice(start, start + PAGE_SIZE);
  }, [stockReportList, stockPage]);

  const buildStockExportRows = () => {
    const headers = ["#", "Item Name", "Category", "Barcode", "SKU", "Current Stock", "Unit", "Min Alert", "Cost Price", "Selling Price", "Stock Value (Cost)", "Status", "Variant Stock"];
    const rows = stockReportList.map((item, idx) => [
      idx + 1,
      item.name,
      item.category,
      item.barcode,
      item.sku,
      item.stock,
      item.unit,
      item.minAlert,
      Number(item.costPrice.toFixed(2)),
      Number(item.sellingPrice.toFixed(2)),
      Number(item.valuation.toFixed(2)),
      item.status.replace(/_/g, ' ').toUpperCase(),
      formatVariantStockSummary(item, { separator: ' | ' })
    ]);
    return { headers, rows };
  };

  // Export Stock Report CSV (wrap numeric barcodes with ="..." so Excel shows full digits instead of scientific notation)
  const handleExportStockCsv = () => {
    const { headers, rows } = buildStockExportRows();
    const barcodeColIdx = 3;
    const csvRows = rows.map((row) =>
      row.map((cell, colIdx) => {
        if (colIdx === barcodeColIdx) return escapeCsvCell(formatCsvBarcodeCell(cell));
        if (colIdx >= 8 && colIdx <= 10) return Number(cell).toFixed(2);
        return typeof cell === 'number' && (colIdx === 0 || colIdx === 5 || colIdx === 7)
          ? cell
          : escapeCsvCell(cell);
      })
    );

    const csvContent = "\uFEFF" + [headers.join(','), ...csvRows.map(r => r.join(','))].join('\n');
    downloadBlob(csvContent, `Item_Stock_Report_${new Date().toISOString().slice(0, 10)}.csv`);
  };

  // Export Stock Report Excel (.xlsx) with Barcode explicitly formatted as Text (@) instead of General
  const handleExportStockXlsx = async () => {
    const { headers, rows } = buildStockExportRows();
    const blob = await buildTableXlsxBlob({
      headers,
      rows,
      sheetName: 'Stock Report',
      columnWidths: [6, 28, 16, 20, 14, 14, 10, 10, 13, 13, 16, 14, 28],
      textColumnIndexes: [3, 4],
      numberFormatMap: { 8: '0.00', 9: '0.00', 10: '0.00' }
    });
    triggerBlobDownload(blob, `Item_Stock_Report_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  // ==========================================
  // TAB 2: ITEM LEDGER REPORT (Sales, Sell Returns, Purchases & Purchase Returns)
  // ==========================================
  const ITEM_LEDGER_ENTRY_META = {
    OPENING: {
      badge: 'Opening',
      badgeClass: 'bg-indigo-100 text-indigo-800 border border-indigo-200',
      docClass: 'text-indigo-700',
      rowClass: 'bg-indigo-50/50 hover:bg-indigo-50 border border-indigo-100',
      mobileRowClass: 'border-indigo-200',
      qtyPrefix: '+',
      qtyClass: 'text-indigo-700',
      flowLabel: '+IN',
      flowClass: 'bg-indigo-100/80 text-indigo-800 border border-indigo-200',
      totalLabel: 'Value',
      totalPrefix: '₹',
      totalClass: 'text-indigo-800',
      isPurchaseDoc: false
    },
    SALE: {
      badge: 'Sale',
      badgeClass: 'bg-blue-100 text-blue-800 border border-blue-200',
      docClass: 'text-blue-700',
      rowClass: 'hover:bg-gray-50 border border-transparent hover:border-gray-200/80',
      mobileRowClass: 'border-gray-200/70',
      qtyPrefix: '',
      qtyClass: 'text-gray-900',
      flowLabel: 'OUT',
      flowClass: 'bg-blue-50 text-blue-700 border border-blue-200',
      totalLabel: 'Total',
      totalPrefix: '₹',
      totalClass: 'text-gray-900',
      isPurchaseDoc: false
    },
    RETURN: {
      badge: 'Sell Return',
      badgeClass: 'bg-rose-100 text-rose-800 border border-rose-200',
      docClass: 'text-rose-700',
      rowClass: 'bg-rose-50/60 hover:bg-rose-50 border border-rose-100',
      mobileRowClass: 'border-rose-200',
      qtyPrefix: '-',
      qtyClass: 'text-rose-700',
      flowLabel: '+IN',
      flowClass: 'bg-rose-100/70 text-rose-800 border border-rose-200',
      totalLabel: 'Refund',
      totalPrefix: '-₹',
      totalClass: 'text-rose-700',
      isPurchaseDoc: false
    },
    PURCHASE: {
      badge: 'Purchase',
      badgeClass: 'bg-emerald-100 text-emerald-800 border border-emerald-200',
      docClass: 'text-emerald-700',
      rowClass: 'bg-emerald-50/50 hover:bg-emerald-50 border border-emerald-100',
      mobileRowClass: 'border-emerald-200',
      qtyPrefix: '+',
      qtyClass: 'text-emerald-700',
      flowLabel: '+IN',
      flowClass: 'bg-emerald-100/80 text-emerald-800 border border-emerald-200',
      totalLabel: 'Cost',
      totalPrefix: '₹',
      totalClass: 'text-emerald-800',
      isPurchaseDoc: true
    },
    PURCHASE_RETURN: {
      badge: 'Pur. Return',
      badgeClass: 'bg-amber-100 text-amber-800 border border-amber-200',
      docClass: 'text-amber-800',
      rowClass: 'bg-amber-50/60 hover:bg-amber-50 border border-amber-200/80',
      mobileRowClass: 'border-amber-200',
      qtyPrefix: '-',
      qtyClass: 'text-amber-800',
      flowLabel: '-OUT',
      flowClass: 'bg-amber-100/80 text-amber-900 border border-amber-200',
      totalLabel: 'Debit',
      totalPrefix: '-₹',
      totalClass: 'text-amber-800',
      isPurchaseDoc: true
    }
  };

  const handleOpenLedgerEntry = (entry) => {
    if (!entry || entry.entryType === 'OPENING') return;
    if (entry.entryType === 'PURCHASE' || entry.entryType === 'PURCHASE_RETURN') {
      if (onSelectPurchaseDoc) onSelectPurchaseDoc(entry.docObj);
      return;
    }
    if (onSelectInvoice) onSelectInvoice(entry.docObj);
  };

  const { rows: itemLedgerReportList, summary: itemLedgerSummary } = useMemo(
    () =>
      computeItemLedgerReport({
        products,
        invoices: filteredInvoices,
        sellReturns: filteredSellReturns,
        purchases: filteredPurchases,
        purchaseReturns: filteredPurchaseReturns,
        allInvoices: invoices,
        allSellReturns: sellReturns,
        allPurchases: purchases,
        allPurchaseReturns: purchaseReturns,
        dateStart: rangeInfo.start,
        dateEnd: rangeInfo.end,
        search: itemLedgerSearch,
        entryTypeFilter: itemLedgerTypeFilters,
        includeInactive: true
      }),
    [
      products,
      filteredInvoices,
      filteredSellReturns,
      filteredPurchases,
      filteredPurchaseReturns,
      invoices,
      sellReturns,
      purchases,
      purchaseReturns,
      rangeInfo.start,
      rangeInfo.end,
      itemLedgerSearch,
      itemLedgerTypeFilters
    ]
  );

  const selectedItemLedgerIdSet = useMemo(
    () => new Set(selectedItemLedgerIds),
    [selectedItemLedgerIds]
  );
  const selectedItemLedgerItems = useMemo(
    () => itemLedgerReportList.filter((item) => selectedItemLedgerIdSet.has(item.id)),
    [itemLedgerReportList, selectedItemLedgerIdSet]
  );
  const expandedItemObj = useMemo(
    () => (expandedItemId ? itemLedgerReportList.find((item) => item.id === expandedItemId) || null : null),
    [itemLedgerReportList, expandedItemId]
  );
  const exportTargetItems = selectedItemLedgerItems.length > 0
    ? selectedItemLedgerItems
    : (expandedItemObj ? [expandedItemObj] : []);
  const allFilteredLedgerSelected =
    itemLedgerReportList.length > 0 &&
    itemLedgerReportList.every((item) => selectedItemLedgerIdSet.has(item.id));

  const toggleSelectItemLedger = (itemId) => {
    setSelectedItemLedgerIds((prev) =>
      prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId]
    );
  };

  const toggleSelectAllItemLedger = () => {
    if (allFilteredLedgerSelected) {
      const visibleSet = new Set(itemLedgerReportList.map((it) => it.id));
      setSelectedItemLedgerIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      setSelectedItemLedgerIds((prev) => {
        const next = new Set(prev);
        itemLedgerReportList.forEach((it) => next.add(it.id));
        return Array.from(next);
      });
    }
  };

  const totalItemLedgerPages = Math.ceil(itemLedgerReportList.length / PAGE_SIZE) || 1;
  const pagedItemLedgerList = useMemo(() => {
    const start = (itemLedgerPage - 1) * PAGE_SIZE;
    return itemLedgerReportList.slice(start, start + PAGE_SIZE);
  }, [itemLedgerReportList, itemLedgerPage]);

  const buildItemLedgerSummaryRows = () => {
    const headers = [
      "#", "Item Name", "Category", "Barcode", "Current Stock", "Opening Stock",
      "Qty Purchased", "Qty Pur. Returned", "Net Qty Purchased", "Purchases Count", "Pur. Returns Count", "Net Purchase Spend",
      "Qty Sold", "Qty Sell Returned", "Net Qty Sold", "Bills Count", "Sell Returns Count",
      "Gross Revenue", "Sell Returned Amount", "Net Revenue", "Net Cost", "Net Profit", "Margin (%)"
    ];
    const rows = itemLedgerReportList.map((item, idx) => [
      idx + 1,
      item.name,
      item.category,
      item.barcode,
      item.currentStock,
      item.openingQty || 0,
      item.qtyPurchased,
      item.qtyPurchaseReturned,
      item.netQtyPurchased,
      item.purchasesCount,
      item.purchaseReturnsCount,
      Number(item.netPurchaseSpend.toFixed(2)),
      item.qtySold,
      item.qtyReturned,
      item.netQtySold,
      item.billsCount,
      item.returnsCount,
      Number(item.grossRevenue.toFixed(2)),
      Number(item.returnedRevenue.toFixed(2)),
      Number(item.totalRevenue.toFixed(2)),
      Number(item.totalCost.toFixed(2)),
      Number(item.grossProfit.toFixed(2)),
      Number(item.profitMargin.toFixed(1))
    ]);
    return { headers, rows };
  };

  // Export Item Ledger Summary CSV (wrap numeric barcodes with ="..." so Excel shows full digits)
  const handleExportItemLedgerCsv = () => {
    const { headers, rows } = buildItemLedgerSummaryRows();
    const barcodeColIdx = 3;
    const csvRows = rows.map((row) =>
      row.map((cell, colIdx) => {
        if (colIdx === barcodeColIdx) return escapeCsvCell(formatCsvBarcodeCell(cell));
        if (colIdx === 11 || (colIdx >= 17 && colIdx <= 21)) return Number(cell).toFixed(2);
        if (colIdx === 22) return Number(cell).toFixed(1);
        return typeof cell === 'number' ? cell : escapeCsvCell(cell);
      })
    );

    const csvContent = "\uFEFF" + [headers.join(','), ...csvRows.map(r => r.join(','))].join('\n');
    downloadBlob(csvContent, `Item_Ledger_Report_${new Date().toISOString().slice(0, 10)}.csv`);
  };

  // Export Item Ledger Summary Excel (.xlsx) with Barcode explicitly formatted as Text (@)
  const handleExportItemLedgerXlsx = async () => {
    const { headers, rows } = buildItemLedgerSummaryRows();
    const blob = await buildTableXlsxBlob({
      headers,
      rows,
      sheetName: 'Item Ledger Summary',
      columnWidths: [6, 28, 16, 20, 14, 14, 14, 16, 16, 15, 16, 18, 10, 16, 12, 12, 16, 14, 18, 14, 12, 12, 12],
      textColumnIndexes: [3],
      numberFormatMap: {
        11: '0.00',
        17: '0.00',
        18: '0.00',
        19: '0.00',
        20: '0.00',
        21: '0.00',
        22: '0.0'
      }
    });
    triggerBlobDownload(blob, `Item_Ledger_Report_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  // Export Detailed Chronological Ledger CSV for Selected Item(s)
  const handleExportSelectedItemLedgerCsv = (itemsOverride = null) => {
    const targets = Array.isArray(itemsOverride) ? itemsOverride : exportTargetItems;
    if (!targets || targets.length === 0) return;
    const { csv, filename } = buildSelectedItemLedgerExport({
      items: targets,
      entryTypeFilter: itemLedgerTypeFilters,
      rangeLabel: rangeInfo.label
    });
    downloadBlob(csv, filename);
  };

  // Export Detailed Chronological Ledger Excel (.xlsx) for Selected Item(s)
  const handleExportSelectedItemLedgerXlsx = async (itemsOverride = null) => {
    const targets = Array.isArray(itemsOverride) ? itemsOverride : exportTargetItems;
    if (!targets || targets.length === 0) return;
    const { headers, rows, xlsxFilename, barcodeColumnIndex } = buildSelectedItemLedgerExport({
      items: targets,
      entryTypeFilter: itemLedgerTypeFilters,
      rangeLabel: rangeInfo.label
    });
    const blob = await buildTableXlsxBlob({
      headers,
      rows,
      sheetName: 'Item Ledger',
      columnWidths: [26, 16, 20, 10, 13, 15, 16, 18, 24, 16, 12, 12, 14, 12, 14, 12],
      textColumnIndexes: [barcodeColumnIndex, 6],
      numberFormatMap: { 13: '0.00', 14: '0.00' }
    });
    triggerBlobDownload(blob, xlsxFilename);
  };

  // ==========================================
  // TAB 2B: SALES RETURN REPORT
  // ==========================================
  const filteredReturnRows = useMemo(() => {
    let list = [...filteredSellReturns];

    if (sellReturnModeFilters.length > 0) {
      list = list.filter(ret => matchesMultiFilter(sellReturnModeFilters, ret.refundMode || 'Cash', (v) => String(v).trim().toLowerCase()));
    }

    if (sellReturnSearch.trim()) {
      const q = sellReturnSearch.toLowerCase().trim();
      list = list.filter(ret => {
        const retNo = (ret.returnNumber || ret.id || '').toLowerCase();
        const origNo = (ret.originalInvoiceNumber || '').toLowerCase();
        const custName = (ret.customer?.name || '').toLowerCase();
        const custPhone = (ret.customer?.phone || '').toLowerCase();
        const reason = (ret.reason || '').toLowerCase();
        const hasItem = (ret.items || []).some(it => (it.name || '').toLowerCase().includes(q));
        return (
          retNo.includes(q) ||
          origNo.includes(q) ||
          custName.includes(q) ||
          custPhone.includes(q) ||
          reason.includes(q) ||
          hasItem
        );
      });
    }

    return list.sort((a, b) => new Date(b.date || b.createdAt || 0) - new Date(a.date || a.createdAt || 0));
  }, [filteredSellReturns, sellReturnSearch, sellReturnModeFilters]);

  const sellReturnSummary = useMemo(() => {
    const totalReturnsCount = filteredReturnRows.length;
    const totalRefundAmount = filteredReturnRows.reduce((sum, r) => sum + (Number(r.grandTotal) || 0), 0);
    const totalReturnedUnits = filteredReturnRows.reduce(
      (sum, r) => sum + (r.items || []).reduce((s, it) => s + (Number(it.returnQty ?? it.quantity) || 0), 0),
      0
    );
    const creditNoteAdjusted = filteredReturnRows
      .filter(r => (r.refundMode || '').toLowerCase() === 'credit note')
      .reduce((sum, r) => sum + (Number(r.grandTotal) || 0), 0);

    return {
      totalReturnsCount,
      totalRefundAmount,
      totalReturnedUnits,
      creditNoteAdjusted
    };
  }, [filteredReturnRows]);

  const totalSellReturnPages = Math.ceil(filteredReturnRows.length / PAGE_SIZE) || 1;
  const pagedSellReturnsList = useMemo(() => {
    const start = (sellReturnPage - 1) * PAGE_SIZE;
    return filteredReturnRows.slice(start, start + PAGE_SIZE);
  }, [filteredReturnRows, sellReturnPage]);

  const handleExportReturnsCsv = () => {
    const headers = [
      "#", "Return No.", "Date", "Original Invoice", "Customer Name", "Phone",
      "Items Count", "Returned Qty", "Refund Mode", "Reason", "Refund Total"
    ];
    const rows = filteredReturnRows.map((ret, idx) => {
      const units = (ret.items || []).reduce((s, it) => s + (Number(it.returnQty ?? it.quantity) || 0), 0);
      return [
        idx + 1,
        `"${ret.returnNumber || ret.id || ''}"`,
        `"${new Date(ret.date || ret.createdAt || Date.now()).toLocaleDateString('en-IN')}"`,
        `"${ret.originalInvoiceNumber || 'Direct'}"`,
        `"${(sanitizeCustomerName(ret.customer?.name) || '-').replace(/"/g, '""')}"`,
        `"${ret.customer?.phone || ''}"`,
        (ret.items || []).length,
        units,
        `"${ret.refundMode || 'Cash'}"`,
        `"${(ret.reason || '').replace(/"/g, '""')}"`,
        (Number(ret.grandTotal) || 0).toFixed(2)
      ];
    });

    const csvContent = "\uFEFF" + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    downloadBlob(csvContent, `Sell_Returns_Report_${new Date().toISOString().slice(0, 10)}.csv`);
  };

  // ==========================================
  // TAB 3: CUSTOMER LEDGER REPORT
  // ==========================================
  const customerLedgerList = useMemo(() => {
    if (!customers || !Array.isArray(customers)) return [];

    let list = customers.map(customer => {
      const cId = String(customer.id || customer._id || '');
      const cPhone = (customer.phone || '').replace(/[^0-9]/g, '');

      // Invoices for this customer in selected period
      const customerInvoices = filteredInvoices.filter(inv => {
        const invCId = String(inv.customer?.id || '');
        const invPhone = (inv.customer?.phone || '').replace(/[^0-9]/g, '');
        return (cId && invCId === cId) || (cPhone && invPhone && cPhone === invPhone);
      });

      const customerReturns = filteredSellReturns.filter(ret => {
        const retCId = String(ret.customer?.id || '');
        const retPhone = (ret.customer?.phone || '').replace(/[^0-9]/g, '');
        return (cId && retCId === cId) || (cPhone && retPhone && cPhone === retPhone);
      });

      const periodSales = customerInvoices.reduce((sum, inv) => sum + (Number(inv.grandTotal) || 0), 0);
      const periodReturns = customerReturns.reduce((sum, ret) => sum + (Number(ret.grandTotal) || 0), 0);
      const periodUdhaar = customerInvoices
        .filter(inv => {
          const m = (inv.paymentMode || '').toLowerCase();
          return m.includes('udhaar') || m.includes('credit');
        })
        .reduce((sum, inv) => sum + (Number(inv.grandTotal) || 0), 0);

      const currentBalance = Number(customer.balance) || 0;

      return {
        id: cId,
        name: sanitizeCustomerName(customer.name) || '-',
        phone: customer.phone || '',
        address: customer.address || '',
        currentBalance,
        periodBillsCount: customerInvoices.length,
        periodReturnsCount: customerReturns.length,
        periodSales,
        periodReturns,
        periodUdhaar,
        hasActivity: customerInvoices.length > 0 || customerReturns.length > 0
      };
    });

    if (customerLedgerFilters.length > 0) {
      list = list.filter((c) =>
        customerLedgerFilters.some((f) => {
          if (f === 'due') return c.currentBalance > 0;
          if (f === 'active') return c.hasActivity;
          return true;
        })
      );
    }

    if (customerLedgerSearch.trim()) {
      const q = customerLedgerSearch.toLowerCase().trim();
      list = list.filter(c => 
        c.name.toLowerCase().includes(q) || 
        c.phone.includes(q) ||
        c.address.toLowerCase().includes(q)
      );
    }

    // Sort: Highest balance first, then period purchases
    return list.sort((a, b) => {
      if (b.currentBalance !== a.currentBalance) {
        return b.currentBalance - a.currentBalance;
      }
      return b.periodSales - a.periodSales;
    });
  }, [customers, filteredInvoices, filteredSellReturns, customerLedgerFilters, customerLedgerSearch]);

  const customerLedgerSummary = useMemo(() => {
    const totalCustomers = customers.length;
    const totalOutstandingBalance = customers.reduce((sum, c) => sum + Math.max(0, Number(c.balance) || 0), 0);
    const customersWithDue = customers.filter(c => (Number(c.balance) || 0) > 0).length;
    const periodActiveCustomers = customerLedgerList.filter(c => c.hasActivity).length;

    return {
      totalCustomers,
      totalOutstandingBalance,
      customersWithDue,
      periodActiveCustomers
    };
  }, [customers, customerLedgerList]);

  const totalCustomerLedgerPages = Math.ceil(customerLedgerList.length / PAGE_SIZE) || 1;
  const pagedCustomerLedgerList = useMemo(() => {
    const start = (customerLedgerPage - 1) * PAGE_SIZE;
    return customerLedgerList.slice(start, start + PAGE_SIZE);
  }, [customerLedgerList, customerLedgerPage]);

  // Export Customer Ledger CSV
  const handleExportCustomerLedgerCsv = () => {
    const headers = ["#", "Customer Name", "Phone", "Period Bills", "Period Purchases", "Period Udhaar", "Total Ledger Balance", "Status"];
    const rows = customerLedgerList.map((c, idx) => [
      idx + 1,
      `"${c.name.replace(/"/g, '""')}"`,
      `"${c.phone}"`,
      c.periodBillsCount,
      c.periodSales.toFixed(2),
      c.periodUdhaar.toFixed(2),
      c.currentBalance.toFixed(2),
      c.currentBalance > 0 ? "PENDING UDHAAR" : (c.currentBalance < 0 ? "ADVANCE" : "SETTLED")
    ]);

    const csvContent = "\uFEFF" + [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    downloadBlob(csvContent, `Customer_Ledger_Report_${new Date().toISOString().slice(0, 10)}.csv`);
  };

  // Utility to download CSV Blob
  const downloadBlob = (content, filename) => {
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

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
    <div className="flex flex-col gap-4 sm:gap-5 pb-10">

      {/* Report Navigation Bar */}
      <div className="bg-white p-3 sm:p-3.5 rounded-xl border border-gray-200/80 shadow-2xs flex items-center">
        {/* Report Switcher Buttons with Horizontal Scroll Controls */}
        <div className="flex items-center gap-1.5 min-w-0 w-full max-w-full">
          {tabScrollState.hasOverflow && (
            <button
              type="button"
              onClick={() => scrollReportTabs(-1)}
              disabled={!tabScrollState.canLeft}
              aria-label={t('Scroll report tabs left')}
              title={t('Scroll left')}
              className="w-8 h-8 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center text-gray-700 shrink-0 shadow-2xs cursor-pointer transition-colors"
            >
              <LuChevronLeft className="w-[18px] h-[18px]" />
            </button>
          )}

          <div
            ref={tabsScrollRef}
            onScroll={updateTabScrollState}
            className="flex items-center gap-1 bg-gray-100 p-1 rounded-xl text-xs font-medium min-w-0 flex-1 xl:flex-initial overflow-x-auto scrollbar-none scroll-smooth"
          >
            <button
              type="button"
              onClick={(e) => handleSelectReportTab('stock', e)}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${
                activeTab === 'stock'
                  ? 'bg-white text-gray-900 shadow-2xs font-semibold'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <LuPackage className="w-[18px] h-[18px]" />
              <span>{t('Item Stock Report')}</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-gray-100 font-mono">
                {products.length}
              </span>
            </button>

            <button
              type="button"
              onClick={(e) => handleSelectReportTab('item_ledger', e)}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${
                activeTab === 'item_ledger'
                  ? 'bg-white text-gray-900 shadow-2xs font-semibold'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <LuTrendingUp className="w-[18px] h-[18px] text-blue-600" />
              <span>{t('Item Ledger Report')}</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-blue-50 text-blue-700 font-mono">
                {t('{{count}} Txns', { count: filteredInvoices.length + filteredPurchases.length + filteredSellReturns.length + filteredPurchaseReturns.length })}
              </span>
            </button>

            <button
              type="button"
              onClick={(e) => handleSelectReportTab('sell_returns', e)}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${
                activeTab === 'sell_returns'
                  ? 'bg-white text-gray-900 shadow-2xs font-semibold'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <LuRotateCcw className="w-[18px] h-[18px] text-rose-600" />
              <span>{t('Sell Returns')}</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-rose-50 text-rose-700 font-mono">
                {filteredSellReturns.length}
              </span>
            </button>

            <button
              type="button"
              onClick={(e) => handleSelectReportTab('customer_ledger', e)}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${
                activeTab === 'customer_ledger'
                  ? 'bg-white text-gray-900 shadow-2xs font-semibold'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <LuBookOpen className="w-[18px] h-[18px] text-amber-600" />
              <span>{t('Customer Ledger')}</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-amber-50 text-amber-800 font-mono">
                {customers.length}
              </span>
            </button>

            <button
              type="button"
              onClick={(e) => handleSelectReportTab('gstr1', e)}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${
                activeTab === 'gstr1'
                  ? 'bg-white text-gray-900 shadow-2xs font-semibold'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <LuFileSpreadsheet className="w-[18px] h-[18px] text-emerald-600" />
              <span>{t('Invoice Register & GSTR-1')}</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-emerald-50 text-emerald-800 font-mono">
                {t('CA Ready')}
              </span>
            </button>
          </div>

          {tabScrollState.hasOverflow && (
            <button
              type="button"
              onClick={() => scrollReportTabs(1)}
              disabled={!tabScrollState.canRight}
              aria-label={t('Scroll report tabs right')}
              title={t('Scroll right')}
              className="w-8 h-8 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center text-gray-700 shrink-0 shadow-2xs cursor-pointer transition-colors"
            >
              <LuChevronRight className="w-[18px] h-[18px]" />
            </button>
          )}
        </div>
      </div>

      {/* Date Filter Bar (Active for Item Ledger, Sell Returns, Customer Ledger & GSTR-1) */}
      {(activeTab === 'item_ledger' || activeTab === 'customer_ledger' || activeTab === 'sell_returns' || activeTab === 'gstr1') && (
        <div className="bg-white p-3 sm:p-3.5 rounded-xl border border-gray-200/80 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <LuCalendar className="w-[18px] h-[18px] text-gray-500 shrink-0" />
            <span className="font-semibold text-gray-800">{t('Date Range:')}</span>
            <span className="text-gray-600 font-medium bg-gray-100 px-2 py-0.5 rounded-md font-mono text-[11px]">
              {rangeInfo.label}
            </span>
          </div>

          <div className="flex items-center gap-1 overflow-x-auto scrollbar-none pb-1 md:pb-0">
            {filterPresets.map(preset => (
              <button
                key={preset.id}
                type="button"
                onClick={() => setDateFilter(preset.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                  dateFilter === preset.id
                    ? 'bg-gray-900 text-white shadow-2xs'
                    : 'bg-gray-100/80 text-gray-600 hover:bg-gray-200/70 hover:text-gray-900'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Expandable Custom Date Range Selector */}
      {dateFilter === 'custom' && (activeTab === 'item_ledger' || activeTab === 'customer_ledger' || activeTab === 'sell_returns' || activeTab === 'gstr1') && (
        <div className="bg-gray-50 p-3 sm:p-3.5 rounded-xl border border-gray-200/80 flex flex-wrap items-center justify-between gap-3 text-xs animate-in fade-in duration-150">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <span className="font-medium text-gray-700 flex items-center gap-1.5">
              <LuFilter className="w-[18px] h-[18px] text-gray-500" /> {t('Select Custom Period:')}
            </span>
            <div className="flex items-center gap-1.5">
              <label className="text-gray-500 text-[11px]">{t('From:')}</label>
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="px-2.5 py-1 bg-white border border-gray-200 rounded-md font-mono text-xs text-gray-900 focus:outline-hidden focus:border-gray-900"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <label className="text-gray-500 text-[11px]">{t('To:')}</label>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="px-2.5 py-1 bg-white border border-gray-200 rounded-md font-mono text-xs text-gray-900 focus:outline-hidden focus:border-gray-900"
              />
            </div>
          </div>

          {(customStartDate || customEndDate) && (
            <button
              type="button"
              onClick={() => {
                setCustomStartDate('');
                setCustomEndDate('');
              }}
              className="text-gray-500 hover:text-rose-600 hover:bg-rose-50 px-2 py-1 rounded transition-colors flex items-center gap-1 cursor-pointer text-xs"
            >
              <LuRotateCcw className="w-[18px] h-[18px]" /> {t('Clear dates')}
            </button>
          )}
        </div>
      )}

      {/* ======================================================== */}
      {/* 1. ITEM STOCK REPORT VIEW */}
      {/* ======================================================== */}
      {activeTab === 'stock' && (
        <div className="space-y-4">
          
          {/* Stock KPI Metric Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3.5">
            <div className="bg-white p-3 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs">
              <span className="text-[11px] sm:text-xs font-medium text-gray-500 block">{t('Total Catalog Items')}</span>
              <span className="text-base sm:text-xl lg:text-2xl font-semibold font-mono tabular-nums text-gray-900 block mt-1">
                {stockSummary.totalItems}
              </span>
              <p className="text-[10px] text-gray-400 mt-0.5">
                Total units: <b className="font-mono text-gray-600">{stockSummary.totalStock}</b>
              </p>
            </div>

            <div className="bg-white p-3 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs">
              <span className="text-[11px] sm:text-xs font-medium text-gray-500 block">{t('Stock Valuation (Cost)')}</span>
              <span className="text-base sm:text-xl lg:text-2xl font-semibold font-mono tabular-nums text-gray-900 block mt-1 truncate">
                ₹{stockSummary.totalCostValuation.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
              <p className="text-[10px] text-gray-400 mt-0.5">{t('Asset value based on purchase cost')}</p>
            </div>

            <div className="bg-white p-3 sm:p-4 rounded-xl border border-emerald-200/80 shadow-2xs bg-gradient-to-b from-white to-emerald-50/20">
              <span className="text-[11px] sm:text-xs font-medium text-emerald-800 block">{t('Retail Value (Selling)')}</span>
              <span className="text-base sm:text-xl lg:text-2xl font-semibold font-mono tabular-nums text-emerald-700 block mt-1 truncate">
                ₹{stockSummary.totalRetailValuation.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
              <p className="text-[10px] text-emerald-600 mt-0.5">{t('Potential revenue at full sellout')}</p>
            </div>

            <div className="bg-white p-3 sm:p-4 rounded-xl border border-rose-200/80 shadow-2xs bg-gradient-to-b from-white to-rose-50/20">
              <span className="text-[11px] sm:text-xs font-medium text-rose-800 block">{t('Low & Out of Stock')}</span>
              <span className="text-base sm:text-xl lg:text-2xl font-semibold font-mono tabular-nums text-rose-700 block mt-1">
                {stockSummary.lowStockCount}
              </span>
              <p className="text-[10px] text-rose-600 mt-0.5">
                {t('{{count}} items completely out', { count: stockSummary.outOfStockCount })}
              </p>
            </div>
          </div>

          {/* Stock Table Container */}
          <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs flex flex-col min-h-[420px]">
            
            {/* Filter & Search Bar */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-3.5 pb-3 border-b border-gray-100">
              
              {/* Left Search & Dropdown */}
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[200px] sm:max-w-xs">
                  <LuSearch className="w-[18px] h-[18px] absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    value={stockSearch}
                    onChange={(e) => setStockSearch(e.target.value)}
                    placeholder={t('Search item, barcode, SKU...')}
                    className="w-full pl-8 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-900 focus:outline-hidden focus:bg-white focus:border-gray-900"
                  />
                </div>

                {/* Status Toggle Pills */}
                <div className="flex items-center gap-1 bg-gray-100 p-0.5 rounded-lg text-xs overflow-x-auto max-w-full scrollbar-none">
                  <button
                    type="button"
                    onClick={() => setStockStatusFilters([])}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      stockStatusFilters.length === 0 ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600'
                    }`}
                  >
                    {t('All ({{count}})', { count: products.length })}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStockStatusFilters(prev => toggleMultiFilterValue(prev, 'low'))}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      stockStatusFilters.includes('low') ? 'bg-white text-rose-700 shadow-2xs' : 'text-gray-600'
                    }`}
                  >
                    {t('Low Stock ({{count}})', { count: stockSummary.lowStockCount })}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStockStatusFilters(prev => toggleMultiFilterValue(prev, 'out'))}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      stockStatusFilters.includes('out') ? 'bg-white text-red-700 shadow-2xs' : 'text-gray-600'
                    }`}
                  >
                    {t('Out ({{count}})', { count: stockSummary.outOfStockCount })}
                  </button>
                </div>

                {/* Category, Tracking & GST Multi-Select */}
                {categories.length > 0 && (
                  <MultiSelectFilter
                    label={t('Category')}
                    allLabel={t('All Categories ({{count}})', { count: categories.length })}
                    searchable
                    selected={stockCategoryFilters}
                    onChange={setStockCategoryFilters}
                    options={categories.map(cat => ({ value: cat, label: t(cat) }))}
                  />
                )}
                <MultiSelectFilter
                  label={t('Tracking')}
                  allLabel={t('All Tracking')}
                  selected={stockTrackingFilters}
                  onChange={setStockTrackingFilters}
                  options={[
                    { value: 'none', label: t('Standard') },
                    { value: 'imei', label: t('Mobile IMEI') },
                    { value: 'dual_serial', label: t('AC Dual Serial') },
                    { value: 'serial', label: t('TV / Serial') }
                  ]}
                />
                <MultiSelectFilter
                  label={t('GST %')}
                  allLabel={t('All GST')}
                  selected={stockGstFilters}
                  onChange={setStockGstFilters}
                  options={['0', '5', '12', '18', '28'].map((g) => ({ value: g, label: `${g}%` }))}
                />
              </div>

              {/* Right: Export Excel / CSV & Jump to Inventory */}
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleExportStockXlsx}
                  className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-medium flex items-center gap-1.5 shadow-2xs transition-all cursor-pointer"
                  title={t('Export Stock Report to Excel (.xlsx) spreadsheet')}
                >
                  <LuFileSpreadsheet className="w-[18px] h-[18px]" />
                  <span>{t('Excel (.xlsx)')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportStockCsv}
                  className="px-3 py-1.5 bg-white hover:bg-gray-50 border border-gray-300 text-gray-700 rounded-lg text-xs font-medium flex items-center gap-1.5 shadow-2xs transition-all cursor-pointer"
                  title={t('Export Stock Report to CSV spreadsheet')}
                >
                  <LuDownload className="w-[18px] h-[18px] text-gray-600" />
                  <span>{t('Export CSV')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('inventory')}
                  className="px-3 py-1.5 bg-gray-900 hover:bg-gray-800 text-white rounded-lg text-xs font-medium flex items-center gap-1 shadow-2xs transition-all cursor-pointer"
                >
                  <span>{t('Inventory Tab')}</span>
                  <LuArrowRight className="w-[18px] h-[18px]" />
                </button>
              </div>
            </div>

            {/* Data Table & Mobile Cards */}
            <div className="flex-1">
              {stockReportList.length === 0 ? (
                <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-gray-400 py-10 text-center">
                  <LuPackage className="w-8 h-8 mb-2 text-gray-300" />
                  <p className="text-xs font-medium text-gray-700">{t('No stock items match your filter criteria')}</p>
                  <p className="text-[11px] text-gray-400 mt-0.5">{t('Try clearing the search or category filter.')}</p>
                </div>
              ) : (
                <>
                  {/* Mobile Cards (< md) */}
                  <div className="md:hidden divide-y divide-gray-100 border-t border-gray-100">
                    {pagedStockList.map((item, idx) => {
                      const globalIdx = (stockPage - 1) * PAGE_SIZE + idx + 1;
                      return (
                        <div key={item.id || idx} className="py-3 px-1 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono text-[10px] text-gray-400">#{globalIdx}</span>
                                <span className="font-semibold text-xs text-gray-900">{item.name}</span>
                                {item.productType && item.productType !== 'physical' && (
                                  <span className="text-[9px] px-1.5 py-0.2 rounded font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 uppercase">
                                    {t(getProductTypeShortLabel(item.productType))}
                                  </span>
                                )}
                                {item.hasVariants && (
                                  <span className="text-[9px] px-1.5 py-0.2 rounded font-bold bg-purple-100 text-purple-700 font-mono">
                                    {item.variants?.length || 0} Var
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-gray-500 font-mono mt-0.5">
                                <span className="px-1.5 py-0.2 bg-gray-100 rounded font-sans">{item.category}</span>
                                {(item.barcode || item.sku) && <span>{item.barcode || item.sku}</span>}
                              </div>
                              <VariantStockChips product={item} limit={4} className="mt-1" />
                            </div>
                            <div className="shrink-0">
                              {!item.trackQuantity ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600">
                                  {item.productType !== 'physical' ? t('No Stock Needed') : t('Not Tracked')}
                                </span>
                              ) : item.stock <= 0 ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800">
                                  {t('Out of Stock')}
                                </span>
                              ) : item.stock <= item.minAlert ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">
                                  {t('Low Stock')}
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200/80">
                                  {t('Healthy')}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="grid grid-cols-3 gap-2 bg-gray-50/80 p-2 rounded-lg text-[11px]">
                            <div>
                              <span className="text-gray-400 block text-[10px]">{t('Cost / Sell')}</span>
                              <span className="font-mono font-semibold text-gray-800">₹{item.costPrice.toFixed(0)} / ₹{item.sellingPrice.toFixed(0)}</span>
                            </div>
                            <div>
                              <span className="text-gray-400 block text-[10px]">{t('In Hand')}</span>
                              {item.trackQuantity ? (
                                <span className={`font-mono font-bold ${item.stock <= 0 ? 'text-rose-700' : (item.stock <= item.minAlert ? 'text-amber-700' : 'text-gray-900')}`}>
                                  {item.stock} {item.unit}
                                </span>
                              ) : (
                                <span className="font-medium text-slate-500">
                                  {item.productType !== 'physical' ? t('No Stock Needed') : t('Not Tracked')}
                                </span>
                              )}
                            </div>
                            <div className="text-right">
                              <span className="text-gray-400 block text-[10px]">{t('Valuation')}</span>
                              <span className="font-mono font-semibold text-gray-900">
                                ₹{item.valuation.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop & Tablet Table (>= md) */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full min-w-[780px] text-left border-collapse text-xs">
                  <thead className="bg-gray-50/80 text-gray-500 text-[11px] uppercase font-bold border-y border-gray-200/80">
                    <tr>
                      <th className="py-2.5 px-3">#</th>
                      <th className="py-2.5 px-3">{t('Item Details')}</th>
                      <th className="py-2.5 px-3">{t('Category')}</th>
                      <th className="py-2.5 px-3 font-mono">{t('Barcode / SKU')}</th>
                      <th className="py-2.5 px-3 text-right">{t('Cost Price')}</th>
                      <th className="py-2.5 px-3 text-right">{t('Selling Price')}</th>
                      <th className="py-2.5 px-3 text-right">{t('In Hand Stock')}</th>
                      <th className="py-2.5 px-3 text-right">{t('Total Valuation')}</th>
                      <th className="py-2.5 px-3 text-center">{t('Status')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {pagedStockList.map((item, idx) => {
                      const globalIdx = (stockPage - 1) * PAGE_SIZE + idx + 1;
                      return (
                        <tr key={item.id || idx} className="hover:bg-gray-50/70 transition-colors">
                          <td className="py-2.5 px-3 font-mono text-gray-400 text-[11px]">{globalIdx}</td>
                          <td className="py-2.5 px-3 max-w-[260px]">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold text-gray-900 truncate" title={item.name}>
                                {item.name}
                              </span>
                              {item.productType && item.productType !== 'physical' && (
                                <span className="text-[9px] px-1.5 py-0.2 rounded font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 uppercase">
                                  {t(getProductTypeShortLabel(item.productType))}
                                </span>
                              )}
                              {item.hasVariants && (
                                <span className="text-[9px] px-1.5 py-0.2 rounded font-bold bg-purple-100 text-purple-700 font-mono">
                                  {t('{{count}} Var', { count: item.variants?.length || 0 })}
                                </span>
                              )}
                            </div>
                            <VariantStockChips product={item} limit={4} className="mt-1" />
                          </td>
                          <td className="py-2.5 px-3 text-gray-500">
                            <span className="px-1.5 py-0.5 bg-gray-100 rounded text-[10px]">{t(item.category)}</span>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-gray-500 text-[11px]">
                            {item.barcode || item.sku || '-'}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-gray-500">
                            ₹{item.costPrice.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold text-gray-900">
                            ₹{item.sellingPrice.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold">
                            {item.trackQuantity ? (
                              <>
                                <span className={item.stock <= 0 ? 'text-rose-700' : (item.stock <= item.minAlert ? 'text-amber-700' : 'text-gray-800')}>
                                  {item.stock} {t(item.unit)}
                                </span>
                                <span className="text-[9px] block text-gray-400 font-normal">{t('Min {{min}}', { min: item.minAlert })}</span>
                              </>
                            ) : (
                              <span className="text-[11px] font-sans font-medium text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-medium text-gray-900">
                            ₹{item.valuation.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {!item.trackQuantity ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600">
                                {item.productType !== 'physical' ? t('No Stock Needed') : t('Not Tracked')}
                              </span>
                            ) : item.stock <= 0 ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800">
                                {t('Out of Stock')}
                              </span>
                            ) : item.stock <= item.minAlert ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">
                                {t('Low Stock')}
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200/80">
                                {t('Healthy')}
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

            {/* 10-Slot Pagination */}
            <Pagination
              currentPage={stockPage}
              totalItems={stockReportList.length}
              pageSize={PAGE_SIZE}
              onPageChange={setStockPage}
              label={t('stock items')}
            />
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 2. ITEM LEDGER REPORT VIEW (Sales, Purchases & Returns)  */}
      {/* ======================================================== */}
      {activeTab === 'item_ledger' && (
        <div className="space-y-4">
          
          {/* Item Ledger KPI Metric Cards */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3.5">
            <div className="bg-white p-3 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs">
              <span className="text-[11px] sm:text-xs font-medium text-gray-500 block">{t('Sold / Sell Returns')}</span>
              <div className="flex flex-wrap items-baseline gap-2 mt-1">
                <span className="text-base sm:text-xl lg:text-2xl font-semibold font-mono tabular-nums text-gray-900">
                  {t('{{count}} pcs', { count: itemLedgerSummary.totalSoldUnits })}
                </span>
                {itemLedgerSummary.totalReturnedUnits > 0 && (
                  <span className="text-xs font-mono font-semibold text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200">
                    -{itemLedgerSummary.totalReturnedUnits} {t('ret')}
                  </span>
                )}
              </div>
              <p className="text-[10px] text-gray-400 mt-0.5">
                {t('{{count}} bills', { count: filteredInvoices.length })}{filteredSellReturns.length > 0 ? ` • ${t('{{count}} sell ret', { count: filteredSellReturns.length })}` : ''}
              </p>
            </div>

            <div className="bg-white p-3 sm:p-4 rounded-xl border border-emerald-200/80 shadow-2xs bg-gradient-to-b from-white to-emerald-50/15">
              <span className="text-[11px] sm:text-xs font-medium text-emerald-800 block">{t('Purchased / Pur. Returns')}</span>
              <div className="flex flex-wrap items-baseline gap-2 mt-1">
                <span className="text-base sm:text-xl lg:text-2xl font-semibold font-mono tabular-nums text-emerald-800">
                  +{t('{{count}} pcs', { count: itemLedgerSummary.totalPurchasedUnits })}
                </span>
                {itemLedgerSummary.totalPurchaseReturnedUnits > 0 && (
                  <span className="text-xs font-mono font-semibold text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                    -{itemLedgerSummary.totalPurchaseReturnedUnits} {t('ret')}
                  </span>
                )}
              </div>
              <p className="text-[10px] text-emerald-700 mt-0.5 truncate">
                ₹{itemLedgerSummary.totalPurchaseSpend.toLocaleString('en-IN', { maximumFractionDigits: 2 })} • {t('{{count}} pur', { count: filteredPurchases.length })}{filteredPurchaseReturns.length > 0 ? ` • ${t('{{count}} ret', { count: filteredPurchaseReturns.length })}` : ''}
              </p>
            </div>

            <div className="bg-white p-3 sm:p-4 rounded-xl border border-blue-200/80 shadow-2xs bg-gradient-to-b from-white to-blue-50/20">
              <span className="text-[11px] sm:text-xs font-medium text-blue-800 block">{t('Net Item Revenue')}</span>
              <span className="text-base sm:text-xl lg:text-2xl font-semibold font-mono tabular-nums text-blue-900 block mt-1 truncate">
                ₹{itemLedgerSummary.totalItemRevenue.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
              <p className="text-[10px] text-blue-700 mt-0.5">
                {itemLedgerSummary.totalReturnedAmount > 0
                  ? t('After ₹{{amount}} returns', { amount: itemLedgerSummary.totalReturnedAmount.toFixed(2) })
                  : t('Total sales generated by items')}
              </p>
            </div>

            <div className="bg-white p-3 sm:p-4 rounded-xl border border-emerald-200/80 shadow-2xs bg-gradient-to-b from-white to-emerald-50/20">
              <span className="text-[11px] sm:text-xs font-medium text-emerald-800 block">{t('Net Item Gross Profit')}</span>
              <span className="text-base sm:text-xl lg:text-2xl font-semibold font-mono tabular-nums text-emerald-700 block mt-1 truncate">
                ₹{itemLedgerSummary.totalItemProfit.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
              <p className="text-[10px] text-emerald-600 mt-0.5">{t('Margin over net wholesale cost')}</p>
            </div>

            <div className="bg-white p-3 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs col-span-2 md:col-span-1">
              <span className="text-[11px] sm:text-xs font-medium text-gray-500 block">{t('Active Items in Period')}</span>
              <span className="text-base sm:text-xl lg:text-2xl font-semibold font-mono tabular-nums text-gray-900 block mt-1">
                {itemLedgerSummary.activeSoldItemsCount}
              </span>
              <p className="text-[10px] text-gray-400 mt-0.5">{t('Opening, sales, purchases or returns')}</p>
            </div>
          </div>

          {/* Item Ledger Table Container */}
          <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs flex flex-col min-h-[420px]">
            
            {/* Filter & Search Bar */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-3.5 pb-3 border-b border-gray-100">
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[190px] sm:max-w-xs">
                  <LuSearch className="w-[18px] h-[18px] absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    value={itemLedgerSearch}
                    onChange={(e) => setItemLedgerSearch(e.target.value)}
                    placeholder={t('Search item ledger...')}
                    className="w-full pl-8 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-900 focus:outline-hidden focus:bg-white focus:border-gray-900"
                  />
                </div>
                <div className="flex items-center gap-1 bg-gray-100 p-0.5 rounded-lg text-xs overflow-x-auto max-w-full scrollbar-none">
                  <button
                    type="button"
                    onClick={() => setItemLedgerTypeFilters([])}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      itemLedgerTypeFilters.length === 0 ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600'
                    }`}
                  >
                    {t('All Entries')}
                  </button>
                  {[
                    { id: 'OPENING', label: 'Opening' },
                    { id: 'SALE', label: 'Sales' },
                    { id: 'RETURN', label: 'Sell Returns' },
                    { id: 'PURCHASE', label: 'Purchases' },
                    { id: 'PURCHASE_RETURN', label: 'Pur. Returns' }
                  ].map((typeOpt) => {
                    const active = itemLedgerTypeFilters.includes(typeOpt.id);
                    return (
                      <button
                        key={typeOpt.id}
                        type="button"
                        onClick={() => setItemLedgerTypeFilters(prev => toggleMultiFilterValue(prev, typeOpt.id))}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          active ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600'
                        }`}
                      >
                        {t(typeOpt.label)}
                      </button>
                    );
                  })}
                </div>
                <span className="text-[11px] text-gray-500 hidden xl:inline">
                  {t('Period')}: <b>{rangeInfo.label}</b>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {selectedItemLedgerItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedItemLedgerIds([])}
                    className="px-2.5 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg text-xs font-medium cursor-pointer"
                  >
                    {t('Clear ({{count}})', { count: selectedItemLedgerItems.length })}
                  </button>
                )}
                <button
                  type="button"
                  disabled={exportTargetItems.length === 0}
                  onClick={() => handleExportSelectedItemLedgerCsv()}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 shadow-2xs transition-all ${
                    exportTargetItems.length > 0
                      ? 'bg-gray-900 hover:bg-gray-800 text-white cursor-pointer'
                      : 'bg-gray-100 text-gray-400 border border-gray-200 cursor-not-allowed'
                  }`}
                  title={
                    exportTargetItems.length > 0
                      ? t('Export detailed ledger for selected item(s)')
                      : t('Select item(s) or expand an item to export its detailed ledger')
                  }
                >
                  <LuDownload className="w-[18px] h-[18px]" />
                  <span>
                    {selectedItemLedgerItems.length > 0
                      ? t('Export Selected ({{count}})', { count: selectedItemLedgerItems.length })
                      : expandedItemObj
                        ? t('Export Selected Item')
                        : t('Export Selected Ledger')}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={exportTargetItems.length === 0}
                  onClick={() => handleExportSelectedItemLedgerXlsx()}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 shadow-2xs transition-all ${
                    exportTargetItems.length > 0
                      ? 'bg-emerald-700 hover:bg-emerald-800 text-white cursor-pointer'
                      : 'bg-gray-100 text-gray-400 border border-gray-200 cursor-not-allowed'
                  }`}
                  title={
                    exportTargetItems.length > 0
                      ? t('Export detailed ledger to Excel (.xlsx) for selected item(s)')
                      : t('Select item(s) or expand an item to export its detailed ledger')
                  }
                >
                  <LuFileSpreadsheet className="w-[18px] h-[18px]" />
                  <span>{t('Selected Excel')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportItemLedgerCsv}
                  className="px-3 py-1.5 bg-white hover:bg-gray-50 border border-gray-300 text-gray-700 rounded-lg text-xs font-medium flex items-center gap-1.5 shadow-2xs transition-all cursor-pointer"
                  title={t('Export Item Movement Ledger to CSV')}
                >
                  <LuDownload className="w-[18px] h-[18px] text-gray-600" />
                  <span>{t('Export Ledger CSV')}</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportItemLedgerXlsx}
                  className="px-3 py-1.5 bg-white hover:bg-emerald-50 border border-emerald-300 text-emerald-800 rounded-lg text-xs font-medium flex items-center gap-1.5 shadow-2xs transition-all cursor-pointer"
                  title={t('Export Item Movement Ledger to Excel (.xlsx)')}
                >
                  <LuFileSpreadsheet className="w-[18px] h-[18px] text-emerald-700" />
                  <span>{t('Ledger Excel')}</span>
                </button>
              </div>
            </div>

            {/* Table & Mobile Cards */}
            <div className="flex-1">
              {itemLedgerReportList.length === 0 ? (
                <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-gray-400 py-10 text-center">
                  <LuTrendingUp className="w-8 h-8 mb-2 text-gray-300" />
                  <p className="text-xs font-medium text-gray-700">{t('No item movement recorded for {{range}}', { range: rangeInfo.label })}</p>
                  <p className="text-[11px] text-gray-400 mt-0.5">{t('Record sales, purchases, or returns to view movement ledger.')}</p>
                </div>
              ) : (
                <>
                  {/* Mobile Cards (< md) */}
                  <div className="md:hidden space-y-2 border-t border-gray-100 pt-2">
                    <div className="flex items-center justify-between gap-2 px-1 py-1 bg-gray-50 rounded-lg text-[11px]">
                      <label className="flex items-center gap-2 font-medium text-gray-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={allFilteredLedgerSelected}
                          onChange={toggleSelectAllItemLedger}
                          className="w-4 h-4 rounded border-gray-300 cursor-pointer"
                        />
                        <span>{t('Select All ({{count}})', { count: itemLedgerReportList.length })}</span>
                      </label>
                      {selectedItemLedgerItems.length > 0 && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleExportSelectedItemLedgerXlsx()}
                            className="px-2 py-0.5 bg-emerald-700 text-white rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <LuFileSpreadsheet className="w-3.5 h-3.5" />
                            <span>{t('Excel')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleExportSelectedItemLedgerCsv()}
                            className="px-2 py-0.5 bg-gray-900 text-white rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <LuDownload className="w-3.5 h-3.5" />
                            <span>{t('Export ({{count}})', { count: selectedItemLedgerItems.length })}</span>
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="divide-y divide-gray-100">
                    {pagedItemLedgerList.map((item, idx) => {
                      const globalIdx = (itemLedgerPage - 1) * PAGE_SIZE + idx + 1;
                      const isExpanded = expandedItemId === item.id;
                      const isSelected = selectedItemLedgerIdSet.has(item.id);
                      const visibleEntries = itemLedgerTypeFilters.length === 0
                        ? item.matchedBills
                        : item.matchedBills.filter((b) => itemLedgerTypeFilters.includes(b.entryType));
                      return (
                        <div key={item.id || idx} className={`py-3 px-1 space-y-2 ${isSelected ? 'bg-indigo-50/30 rounded-lg px-2' : ''}`}>
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => toggleSelectItemLedger(item.id)}
                                aria-label={t('Select {{name}}', { name: item.name })}
                                className="w-4 h-4 mt-0.5 rounded border-gray-300 cursor-pointer shrink-0"
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono text-[10px] text-gray-400">#{globalIdx}</span>
                                  <span className="font-semibold text-xs text-gray-900">{item.name}</span>
                                </div>
                                <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono text-gray-500 mt-0.5">
                                  {item.barcode && <span>{t('Bar')}: {item.barcode}</span>}
                                  <span>{t('Stock')}: {item.currentStock} {t(item.unit)}</span>
                                  {(item.openingQty || 0) > 0 && (
                                    <span className="text-indigo-700 font-semibold">{t('Open')}: +{item.openingQty}</span>
                                  )}
                                </div>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <span className="font-mono font-bold text-xs text-gray-900 block">
                                {item.totalRevenue > 0 ? `₹${item.totalRevenue.toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : (item.returnedRevenue > 0 ? '₹0.00' : '-')}
                              </span>
                              <span className="font-mono text-[10px] font-semibold text-emerald-700">
                                {item.grossProfit > 0 ? `${t('Profit')}: ₹${item.grossProfit.toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : ''}
                              </span>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 bg-gray-50/80 px-2.5 py-1.5 rounded-lg text-[11px]">
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                              {(item.openingQty || 0) > 0 && (
                                <span className="font-mono text-indigo-700 font-semibold">
                                  {t('Open')}: +{item.openingQty} {t(item.unit)}
                                </span>
                              )}
                              {(item.qtyPurchased > 0 || item.qtyPurchaseReturned > 0) && (
                                <span className="font-mono">
                                  {t('Pur')}: <b className="text-emerald-700">+{item.qtyPurchased} {t(item.unit)}</b>
                                  {item.qtyPurchaseReturned > 0 && (
                                    <span className="text-amber-700 font-semibold ml-1">(-{item.qtyPurchaseReturned} {t('ret')})</span>
                                  )}
                                </span>
                              )}
                              <span className="font-mono">
                                {t('Sold')}: <b className="text-blue-700">{item.qtySold} {t(item.unit)}</b>
                              </span>
                              {item.qtyReturned > 0 && (
                                <span className="font-mono text-rose-700 font-semibold">
                                  {t('Ret')}: -{item.qtyReturned}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleExportSelectedItemLedgerXlsx([item])}
                                className="px-2 py-0.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                                title={t('Export Item Ledger (Excel)')}
                              >
                                <LuFileSpreadsheet className="w-3.5 h-3.5" />
                                <span>{t('Excel')}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleExportSelectedItemLedgerCsv([item])}
                                className="px-2 py-0.5 bg-white border border-gray-200 text-gray-700 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                                title={t('Export Item Ledger')}
                              >
                                <LuDownload className="w-3.5 h-3.5" />
                                <span>{t('Export')}</span>
                              </button>
                              {visibleEntries.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setExpandedItemId(isExpanded ? null : item.id)}
                                  className="px-2 py-0.5 bg-white border border-gray-200 text-gray-700 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <span>{isExpanded ? t('Hide') : t('Ledger ({{count}})', { count: visibleEntries.length })}</span>
                                  {isExpanded ? <LuChevronUp className="w-[18px] h-[18px]" /> : <LuChevronDown className="w-[18px] h-[18px]" />}
                                </button>
                              )}
                            </div>
                          </div>
                          {isExpanded && visibleEntries.length > 0 && (
                            <div className="border border-blue-100 rounded-lg p-2 bg-blue-50/30 space-y-1 max-h-52 overflow-y-auto font-mono text-[10px]">
                              {visibleEntries.map((b, bIdx) => {
                                const meta = ITEM_LEDGER_ENTRY_META[b.entryType] || ITEM_LEDGER_ENTRY_META.SALE;
                                const isOpeningEntry = b.entryType === 'OPENING';
                                return (
                                  <div
                                    key={bIdx}
                                    onClick={isOpeningEntry ? undefined : () => handleOpenLedgerEntry(b)}
                                    className={`p-1.5 rounded bg-white border flex flex-wrap items-center justify-between gap-1 ${isOpeningEntry ? 'cursor-default' : 'cursor-pointer'} ${meta.mobileRowClass}`}
                                  >
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className={`font-bold ${meta.docClass}`}>{b.docNumber}</span>
                                      <span className={`text-[9px] font-sans font-bold uppercase px-1 py-0.2 rounded ${meta.badgeClass}`}>
                                        {meta.badge}
                                      </span>
                                      <span className="text-gray-500 font-sans">{b.partyName || b.customerName}</span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <span className={meta.qtyClass}>
                                        {meta.qtyPrefix}{b.quantity} @ ₹{b.price.toFixed(0)}
                                      </span>
                                      <span className={`font-bold ${meta.totalClass}`}>
                                        {meta.totalPrefix}{b.total.toFixed(2)}
                                      </span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                    </div>
                  </div>

                  {/* Desktop & Tablet Table (>= md) */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full min-w-[960px] text-left border-collapse text-xs">
                  <thead className="bg-gray-50/80 text-gray-500 text-[11px] uppercase font-bold border-y border-gray-200/80">
                    <tr>
                      <th className="py-2.5 px-2.5 w-8">
                        <input
                          type="checkbox"
                          checked={allFilteredLedgerSelected}
                          onChange={toggleSelectAllItemLedger}
                          aria-label={t('Select all items in ledger')}
                          title={t('Select all items in ledger')}
                          className="w-4 h-4 rounded border-gray-300 cursor-pointer align-middle"
                        />
                      </th>
                      <th className="py-2.5 px-2.5">#</th>
                      <th className="py-2.5 px-2.5">{t('Product Name')}</th>
                      <th className="py-2.5 px-2.5 font-mono">{t('Barcode')}</th>
                      <th className="py-2.5 px-2.5 text-right">{t('In Hand Stock')}</th>
                      <th className="py-2.5 px-2.5 text-center">{t('Purchased (In)')}</th>
                      <th className="py-2.5 px-2.5 text-center">{t('Sold (Out)')}</th>
                      <th className="py-2.5 px-2.5 text-center">{t('Entries')}</th>
                      <th className="py-2.5 px-2.5 text-right">{t('Period Sales')}</th>
                      <th className="py-2.5 px-2.5 text-right">{t('Gross Profit')}</th>
                      <th className="py-2.5 px-2.5 text-center">{t('Actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {pagedItemLedgerList.map((item, idx) => {
                      const globalIdx = (itemLedgerPage - 1) * PAGE_SIZE + idx + 1;
                      const isExpanded = expandedItemId === item.id;
                      const isSelected = selectedItemLedgerIdSet.has(item.id);
                      const visibleEntries = itemLedgerTypeFilters.length === 0
                        ? item.matchedBills
                        : item.matchedBills.filter((b) => itemLedgerTypeFilters.includes(b.entryType));
                      const ledgerTitleCounts = [
                        (item.openingCount || 0) > 0 ? (item.openingCount === 1 ? t('1 Opening') : t('{{count}} Openings', { count: item.openingCount })) : null,
                        item.billsCount > 0 ? (item.billsCount === 1 ? t('1 Sale') : t('{{count}} Sales', { count: item.billsCount })) : null,
                        item.returnsCount > 0 ? (item.returnsCount === 1 ? t('1 Sell Return') : t('{{count}} Sell Returns', { count: item.returnsCount })) : null,
                        item.purchasesCount > 0 ? (item.purchasesCount === 1 ? t('1 Purchase') : t('{{count}} Purchases', { count: item.purchasesCount })) : null,
                        item.purchaseReturnsCount > 0 ? (item.purchaseReturnsCount === 1 ? t('1 Pur. Return') : t('{{count}} Pur. Returns', { count: item.purchaseReturnsCount })) : null
                      ].filter(Boolean);
                      return (
                        <React.Fragment key={item.id || idx}>
                          <tr className={`hover:bg-gray-50/70 transition-colors ${isSelected ? 'bg-indigo-50/35' : ''}`}>
                            <td className="py-2.5 px-2.5">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => toggleSelectItemLedger(item.id)}
                                aria-label={t('Select {{name}}', { name: item.name })}
                                className="w-4 h-4 rounded border-gray-300 cursor-pointer align-middle"
                              />
                            </td>
                            <td className="py-2.5 px-2.5 font-mono text-gray-400 text-[11px]">{globalIdx}</td>
                            <td className="py-2.5 px-2.5 font-semibold text-gray-900">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span>{item.name}</span>
                                {item.category === 'Custom' && (
                                  <span className="text-[9px] font-medium px-1.5 py-0.2 rounded bg-gray-100 text-gray-500 border border-gray-200">
                                    {t('Custom')}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-2.5 font-mono text-gray-500 text-[11px]">
                              {item.barcode || '-'}
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono font-bold text-gray-800">
                              <div>{item.currentStock} {t(item.unit)}</div>
                              {(item.openingQty || 0) > 0 && (
                                <span className="text-[10px] font-semibold text-indigo-700 block">
                                  {t('Open')}: +{item.openingQty} {t(item.unit)}
                                </span>
                              )}
                              {(item.priorOpeningStock || 0) !== 0 && (
                                <span className="text-[10px] font-normal text-gray-500 block">
                                  {t('B/F')}: {item.priorOpeningStock}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-2.5 text-center font-mono">
                              {item.qtyPurchased > 0 || item.qtyPurchaseReturned > 0 ? (
                                <div className="inline-flex flex-col items-center gap-0.5">
                                  <span className="px-2 py-0.5 rounded-full font-bold text-[11px] bg-emerald-100 text-emerald-800">
                                    +{item.qtyPurchased} {t(item.unit)}
                                  </span>
                                  {item.qtyPurchaseReturned > 0 && (
                                    <span className="px-1.5 py-0.2 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-semibold">
                                      {t('Pur.Ret')}: -{item.qtyPurchaseReturned} ({t('Net')} {item.netQtyPurchased})
                                    </span>
                                  )}
                                  <span className="text-[10px] text-gray-500">
                                    ₹{item.netPurchaseSpend.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                  </span>
                                </div>
                              ) : (
                                <span className="text-gray-400">-</span>
                              )}
                            </td>
                            <td className="py-2.5 px-2.5 text-center font-mono">
                              <div className="inline-flex flex-col items-center gap-0.5">
                                <span className={`px-2 py-0.5 rounded-full font-bold text-[11px] ${
                                  item.qtySold > 0 ? 'bg-blue-100 text-blue-800' : 'text-gray-400'
                                }`}>
                                  {item.qtySold} {t(item.unit)}
                                </span>
                                {item.qtyReturned > 0 && (
                                  <span className="px-1.5 py-0.2 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-semibold">
                                    {t('Ret')}: -{item.qtyReturned} ({t('Net')} {item.netQtySold})
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-2.5 text-center font-mono text-gray-600 text-[11px]">
                              {item.matchedBills.length === 0 ? (
                                <span className="text-gray-400">-</span>
                              ) : (
                                <div className="space-y-0.5">
                                  {(item.openingCount || 0) > 0 && (
                                    <span className="text-[10px] text-indigo-700 font-semibold block">
                                      {item.openingCount === 1 ? t('1 Opening') : t('{{count}} Openings', { count: item.openingCount })}
                                    </span>
                                  )}
                                  {item.billsCount > 0 && <div>{item.billsCount} {item.billsCount === 1 ? t('bill') : t('bills')}</div>}
                                  {item.returnsCount > 0 && (
                                    <span className="text-[10px] text-rose-600 font-semibold block">
                                      {item.returnsCount} {t('sell')} {item.returnsCount === 1 ? t('ret') : t('rets')}
                                    </span>
                                  )}
                                  {item.purchasesCount > 0 && (
                                    <span className="text-[10px] text-emerald-700 font-semibold block">
                                      {item.purchasesCount} {item.purchasesCount === 1 ? t('purchase') : t('purchases')}
                                    </span>
                                  )}
                                  {item.purchaseReturnsCount > 0 && (
                                    <span className="text-[10px] text-amber-700 font-semibold block">
                                      {item.purchaseReturnsCount} {t('pur')} {item.purchaseReturnsCount === 1 ? t('ret') : t('rets')}
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono font-semibold text-gray-900">
                              <div>{item.totalRevenue > 0 ? `₹${item.totalRevenue.toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : (item.returnedRevenue > 0 ? '₹0.00' : '-')}</div>
                              {item.returnedRevenue > 0 && (
                                <span className="text-[10px] text-rose-600 font-normal block">
                                  {t('Ret')}: -₹{item.returnedRevenue.toFixed(2)}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono font-bold text-emerald-700">
                              {item.grossProfit > 0 ? `₹${item.grossProfit.toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '-'}
                            </td>
                            <td className="py-2.5 px-2.5 text-center">
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleExportSelectedItemLedgerXlsx([item])}
                                  className="p-1.5 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 rounded transition-colors cursor-pointer"
                                  title={t('Export Item Ledger (Excel)')}
                                  aria-label={t('Export Item Ledger (Excel)')}
                                >
                                  <LuFileSpreadsheet className="w-[15px] h-[15px]" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleExportSelectedItemLedgerCsv([item])}
                                  className="p-1.5 bg-white hover:bg-gray-100 border border-gray-200 text-gray-700 rounded transition-colors cursor-pointer"
                                  title={t('Export Item Ledger')}
                                  aria-label={t('Export Item Ledger')}
                                >
                                  <LuDownload className="w-[15px] h-[15px]" />
                                </button>
                                {visibleEntries.length > 0 ? (
                                  <button
                                    type="button"
                                    onClick={() => setExpandedItemId(isExpanded ? null : item.id)}
                                    className="px-2 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded text-[11px] font-medium transition-colors cursor-pointer flex items-center justify-center gap-1"
                                  >
                                    <span>{isExpanded ? t('Hide') : t('Transactions')}</span>
                                    {isExpanded ? <LuChevronUp className="w-[18px] h-[18px]" /> : <LuChevronDown className="w-[18px] h-[18px]" />}
                                  </button>
                                ) : (
                                  <span className="text-gray-300 text-[11px] px-1">{t('No activity')}</span>
                                )}
                              </div>
                            </td>
                          </tr>

                          {/* Expanded Movement Detail Row (Opening, Sales, Sell Returns, Purchases & Purchase Returns) */}
                          {isExpanded && visibleEntries.length > 0 && (
                            <tr className="bg-blue-50/30">
                              <td colSpan={11} className="p-3 pl-8">
                                <div className="border border-blue-100 rounded-lg p-2.5 bg-white space-y-1.5 shadow-2xs">
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-blue-900 pb-1 border-b border-blue-100">
                                    <span>{t('Detailed Stock & Movement Ledger for: "{{name}}"', { name: item.name })}</span>
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span>
                                        {ledgerTitleCounts.join(' • ')}
                                        {itemLedgerTypeFilters.length > 0 ? ` (${t('Filtered: {{count}}', { count: visibleEntries.length })})` : ''}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => handleExportSelectedItemLedgerXlsx([item])}
                                        className="px-2 py-0.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
                                      >
                                        <LuFileSpreadsheet className="w-3 h-3" />
                                        <span>{t('Excel (.xlsx)')}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleExportSelectedItemLedgerCsv([item])}
                                        className="px-2 py-0.5 bg-gray-900 hover:bg-gray-800 text-white rounded text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
                                      >
                                        <LuDownload className="w-3 h-3" />
                                        <span>{t('Export Item Ledger')}</span>
                                      </button>
                                    </div>
                                  </div>
                                  <div className="max-h-56 overflow-y-auto space-y-1 font-mono text-[11px]">
                                    {visibleEntries.map((b, bIdx) => {
                                      const meta = ITEM_LEDGER_ENTRY_META[b.entryType] || ITEM_LEDGER_ENTRY_META.SALE;
                                      const isOpeningEntry = b.entryType === 'OPENING';
                                      const refLabel = b.parentInvoice
                                        ? `${t('vs')} ${b.parentInvoice}`
                                        : b.parentPurchase
                                          ? `${t('vs')} ${b.parentPurchase}`
                                          : b.supplierInvoiceNumber
                                            ? `${t('Bill')}: ${b.supplierInvoiceNumber}`
                                            : '';
                                      const formattedDate = b.date && !Number.isNaN(new Date(b.date).getTime())
                                        ? new Date(b.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
                                        : '-';
                                      return (
                                        <div 
                                          key={bIdx}
                                          onClick={isOpeningEntry ? undefined : () => handleOpenLedgerEntry(b)}
                                          className={`flex flex-wrap items-center justify-between gap-2 p-1.5 rounded transition-colors ${isOpeningEntry ? 'cursor-default' : 'cursor-pointer'} ${meta.rowClass}`}
                                        >
                                          <div className="flex items-center gap-2 flex-wrap">
                                            <span className={`font-semibold ${meta.docClass}`}>
                                              {b.docNumber}
                                            </span>
                                            <span className={`text-[9px] font-sans font-bold uppercase px-1.5 py-0.2 rounded ${meta.badgeClass}`}>
                                              {meta.badge}
                                            </span>
                                            <span className={`text-[9px] font-bold px-1 py-0.2 rounded border ${meta.flowClass}`}>
                                              {meta.flowLabel}
                                            </span>
                                            <span className="text-gray-400">
                                              {formattedDate}
                                            </span>
                                            <span className="text-gray-600 font-sans">
                                              {b.partyName || b.customerName}
                                              {b.variantTitle ? ` (${b.variantTitle})` : ''}
                                            </span>
                                            {refLabel && (
                                              <span className="text-[10px] text-gray-400">({refLabel})</span>
                                            )}
                                          </div>
                                          <div className="flex items-center gap-3">
                                            <span className={meta.qtyClass}>
                                              Qty: <b>{meta.qtyPrefix}{b.quantity}</b>
                                            </span>
                                            <span>@ ₹{b.price.toFixed(2)}</span>
                                            <span className={`font-bold ${meta.totalClass}`}>
                                              {meta.totalLabel}: {meta.totalPrefix}{b.total.toFixed(2)}
                                            </span>
                                            <span className="px-1.5 py-0.2 rounded text-[9px] bg-gray-100 text-gray-700">{b.mode}</span>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
                  </div>
                </>
              )}
            </div>

            {/* 10-Slot Pagination */}
            <Pagination
              currentPage={itemLedgerPage}
              totalItems={itemLedgerReportList.length}
              pageSize={PAGE_SIZE}
              onPageChange={setItemLedgerPage}
              label={t('ledger items')}
            />
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 2B. SALES RETURN REPORT VIEW                             */}
      {/* ======================================================== */}
      {activeTab === 'sell_returns' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3.5">
            <div className="bg-white p-3 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs">
              <span className="text-[11px] sm:text-xs font-medium text-gray-500 block">{t('Total Returns')}</span>
              <span className="text-base sm:text-xl lg:text-2xl font-semibold font-mono tabular-nums text-gray-900 block mt-1">
                {sellReturnSummary.totalReturnsCount}
              </span>
              <p className="text-[10px] text-gray-400 mt-0.5">{t('During {{range}}', { range: rangeInfo.label })}</p>
            </div>

            <div className="bg-white p-3 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs">
              <span className="text-[11px] sm:text-xs font-medium text-gray-500 block">{t('Units Returned')}</span>
              <span className="text-base sm:text-xl lg:text-2xl font-semibold font-mono tabular-nums text-gray-900 block mt-1">
                {t('{{count}} pcs', { count: sellReturnSummary.totalReturnedUnits })}
              </span>
              <p className="text-[10px] text-gray-400 mt-0.5">{t('Restored to inventory stock')}</p>
            </div>

            <div className="bg-white p-3 sm:p-4 rounded-xl border border-rose-200/80 shadow-2xs bg-gradient-to-b from-white to-rose-50/20">
              <span className="text-[11px] sm:text-xs font-medium text-rose-800 block">{t('Total Refund Value')}</span>
              <span className="text-base sm:text-xl lg:text-2xl font-semibold font-mono tabular-nums text-rose-700 block mt-1 truncate">
                ₹{sellReturnSummary.totalRefundAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
              <p className="text-[10px] text-rose-600 mt-0.5">{t('Cash, UPI, Card & Credit Notes')}</p>
            </div>

            <div className="bg-white p-3 sm:p-4 rounded-xl border border-emerald-200/80 shadow-2xs bg-gradient-to-b from-white to-emerald-50/20">
              <span className="text-[11px] sm:text-xs font-medium text-emerald-800 block">{t('Credit Note / Khata')}</span>
              <span className="text-base sm:text-xl lg:text-2xl font-semibold font-mono tabular-nums text-emerald-700 block mt-1 truncate">
                ₹{sellReturnSummary.creditNoteAdjusted.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
              <p className="text-[10px] text-emerald-600 mt-0.5">{t('Settled via customer credit')}</p>
            </div>
          </div>

          <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs flex flex-col min-h-[420px]">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-3.5 pb-3 border-b border-gray-100">
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[200px] sm:max-w-xs">
                  <LuSearch className="w-[18px] h-[18px] absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    value={sellReturnSearch}
                    onChange={(e) => setSellReturnSearch(e.target.value)}
                    placeholder={t('Search return no, invoice, customer...')}
                    className="w-full pl-8 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-900 focus:outline-hidden focus:bg-white focus:border-gray-900"
                  />
                </div>

                <div className="flex items-center gap-1 bg-gray-100 p-0.5 rounded-lg text-xs overflow-x-auto max-w-full scrollbar-none">
                  <button
                    type="button"
                    onClick={() => setSellReturnModeFilters([])}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      sellReturnModeFilters.length === 0 ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600'
                    }`}
                  >
                    {t('All Modes')}
                  </button>
                  {['Cash', 'UPI', 'Card', 'Credit Note'].map(m => {
                    const active = sellReturnModeFilters.includes(m);
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setSellReturnModeFilters(prev => toggleMultiFilterValue(prev, m))}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          active ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600'
                        }`}
                      >
                        {t(m)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleExportReturnsCsv}
                  className="px-3 py-1.5 bg-white hover:bg-gray-50 border border-gray-300 text-gray-700 rounded-lg text-xs font-medium flex items-center gap-1.5 shadow-2xs transition-all cursor-pointer"
                >
                  <LuDownload className="w-[18px] h-[18px] text-gray-600" />
                  <span>{t('Export CSV')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('sell-return')}
                  className="px-3 py-1.5 bg-gray-900 hover:bg-gray-800 text-white rounded-lg text-xs font-medium flex items-center gap-1 shadow-2xs transition-all cursor-pointer"
                >
                  <span>{t('Sell Return Screen')}</span>
                  <LuArrowRight className="w-[18px] h-[18px]" />
                </button>
              </div>
            </div>

            <div className="flex-1">
              {filteredReturnRows.length === 0 ? (
                <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-gray-400 py-10 text-center">
                  <LuRotateCcw className="w-8 h-8 mb-2 text-gray-300" />
                  <p className="text-xs font-medium text-gray-700">{t('No sell returns recorded for {{range}}', { range: rangeInfo.label })}</p>
                </div>
              ) : (
                <>
                  {/* Mobile Cards (< md) */}
                  <div className="md:hidden divide-y divide-gray-100 border-t border-gray-100">
                    {pagedSellReturnsList.map((ret, idx) => {
                      const globalIdx = (sellReturnPage - 1) * PAGE_SIZE + idx + 1;
                      return (
                        <div key={ret.id || ret._id || idx} className="py-3 px-1 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono text-[10px] text-gray-400">#{globalIdx}</span>
                                <span className="font-mono font-bold text-xs text-rose-700">{ret.returnNumber}</span>
                                {ret.originalInvoiceNumber && (
                                  <span className="text-[10px] font-mono bg-gray-100 text-gray-600 px-1.5 py-0.2 rounded">
                                    {t('vs')} {ret.originalInvoiceNumber}
                                  </span>
                                )}
                              </div>
                              <p className="font-semibold text-xs text-gray-900 mt-0.5 truncate">
                                {sanitizeCustomerName(ret.customer?.name) || '-'}
                              </p>
                              {ret.reason && <p className="text-[10px] text-gray-400 truncate">{t(ret.reason)}</p>}
                            </div>
                            <div className="text-right shrink-0">
                              <span className="font-mono font-bold text-sm text-rose-700 block">
                                ₹{(Number(ret.grandTotal) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                              </span>
                              <span className="text-[10px] font-mono text-gray-400">
                                {new Date(ret.date || ret.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center justify-between gap-2 bg-gray-50/80 px-2.5 py-1.5 rounded-lg text-[11px]">
                            <div className="min-w-0 flex-1">
                              <span className="text-gray-600 truncate block">
                                {(ret.items || []).map(it => `${it.name} ×${it.quantity}`).join(', ')}
                              </span>
                              <span className="text-[10px] text-gray-400">{t('Mode')}: {t(ret.refundMode)}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => onSelectInvoice && onSelectInvoice({
                                ...ret,
                                isReturn: true,
                                documentTitle: 'Sales Return / Credit Note',
                                invoiceNumber: ret.returnNumber,
                                paymentMode: ret.refundMode || 'Cash',
                                paidAmount: ret.grandTotal,
                                dueAmount: 0
                              })}
                              className="px-2 py-1 bg-white hover:bg-gray-100 border border-gray-200 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              <LuPrinter className="w-[18px] h-[18px] text-gray-500" />
                              <span>{t('Print')}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop & Tablet Table (>= md) */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full min-w-[780px] text-left border-collapse text-xs">
                  <thead className="bg-gray-50/80 text-gray-500 text-[11px] uppercase font-bold border-y border-gray-200/80">
                    <tr>
                      <th className="py-2.5 px-3">#</th>
                      <th className="py-2.5 px-3">{t('Return No')}</th>
                      <th className="py-2.5 px-3">{t('Date')}</th>
                      <th className="py-2.5 px-3">{t('Parent Invoice')}</th>
                      <th className="py-2.5 px-3">{t('Customer')}</th>
                      <th className="py-2.5 px-3">{t('Returned Items')}</th>
                      <th className="py-2.5 px-3 text-center">{t('Refund Mode')}</th>
                      <th className="py-2.5 px-3 text-right">{t('Refund Total')}</th>
                      <th className="py-2.5 px-3 text-center">{t('Print')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {pagedSellReturnsList.map((ret, idx) => {
                      const globalIdx = (sellReturnPage - 1) * PAGE_SIZE + idx + 1;
                      return (
                        <tr key={ret.id || ret._id || idx} className="hover:bg-gray-50/70 transition-colors">
                          <td className="py-2.5 px-3 font-mono text-gray-400 text-[11px]">{globalIdx}</td>
                          <td className="py-2.5 px-3 font-mono font-bold text-rose-700">{ret.returnNumber}</td>
                          <td className="py-2.5 px-3 font-mono text-gray-500 text-[11px]">
                            {new Date(ret.date || ret.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-gray-700">{ret.originalInvoiceNumber || '-'}</td>
                          <td className="py-2.5 px-3">
                            <span className="font-semibold text-gray-900 block">{sanitizeCustomerName(ret.customer?.name) || '-'}</span>
                            {ret.reason && <span className="text-[10px] text-gray-400">{ret.reason}</span>}
                          </td>
                          <td className="py-2.5 px-3 text-[11px] text-gray-700 max-w-[220px]">
                            {(ret.items || []).map((it, i) => (
                              <div key={i} className="truncate">
                                {it.name} <span className="font-mono text-gray-500">×{it.quantity}</span>
                              </div>
                            ))}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <span className="text-[10px] px-2 py-0.5 rounded border border-gray-200 bg-gray-50 text-gray-700 font-medium">
                              {ret.refundMode}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-700">
                            ₹{(Number(ret.grandTotal) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <button
                              type="button"
                              onClick={() => onSelectInvoice && onSelectInvoice({
                                ...ret,
                                isReturn: true,
                                documentTitle: 'Sales Return / Credit Note',
                                invoiceNumber: ret.returnNumber,
                                paymentMode: ret.refundMode || 'Cash',
                                paidAmount: ret.grandTotal,
                                dueAmount: 0
                              })}
                              className="px-2 py-1 bg-white hover:bg-gray-100 border border-gray-200 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <LuPrinter className="w-[18px] h-[18px] text-gray-500" />
                              <span>{t('Print')}</span>
                            </button>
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

            <Pagination
              currentPage={sellReturnPage}
              totalItems={filteredReturnRows.length}
              pageSize={PAGE_SIZE}
              onPageChange={setSellReturnPage}
              label={t('sell returns')}
            />
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 3. CUSTOMER LEDGER REPORT VIEW */}
      {/* ======================================================== */}
      {activeTab === 'customer_ledger' && (
        <div className="space-y-4">
          
          {/* Customer Ledger KPI Metric Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3.5">
            <div className="bg-white p-3 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs">
              <span className="text-[11px] sm:text-xs font-medium text-gray-500 block">{t('Total Customers')}</span>
              <span className="text-base sm:text-xl lg:text-2xl font-semibold font-mono tabular-nums text-gray-900 block mt-1">
                {customerLedgerSummary.totalCustomers}
              </span>
              <p className="text-[10px] text-gray-400 mt-0.5">{t('Registered Khata accounts')}</p>
            </div>

            <div className="bg-white p-3 sm:p-4 rounded-xl border border-amber-200/80 shadow-2xs bg-gradient-to-b from-white to-amber-50/20">
              <span className="text-[11px] sm:text-xs font-medium text-amber-800 block">{t('Total Outstanding Udhaar')}</span>
              <span className="text-base sm:text-xl lg:text-2xl font-semibold font-mono tabular-nums text-amber-700 block mt-1 truncate">
                ₹{customerLedgerSummary.totalOutstandingBalance.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
              <p className="text-[10px] text-amber-600 mt-0.5">{t('Total market credit to collect')}</p>
            </div>

            <div className="bg-white p-3 sm:p-4 rounded-xl border border-rose-200/80 shadow-2xs">
              <span className="text-[11px] sm:text-xs font-medium text-rose-800 block">{t('Accounts with Udhaar')}</span>
              <span className="text-base sm:text-xl lg:text-2xl font-semibold font-mono tabular-nums text-rose-700 block mt-1">
                {customerLedgerSummary.customersWithDue}
              </span>
              <p className="text-[10px] text-rose-600 mt-0.5">{t('Customers with pending dues')}</p>
            </div>

            <div className="bg-white p-3 sm:p-4 rounded-xl border border-blue-200/80 shadow-2xs">
              <span className="text-[11px] sm:text-xs font-medium text-blue-800 block">{t('Active in Period')}</span>
              <span className="text-base sm:text-xl lg:text-2xl font-semibold font-mono tabular-nums text-blue-900 block mt-1">
                {customerLedgerSummary.periodActiveCustomers}
              </span>
              <p className="text-[10px] text-blue-700 mt-0.5">{t('Bought items during {{range}}', { range: rangeInfo.label })}</p>
            </div>
          </div>

          {/* Customer Ledger Table Container */}
          <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs flex flex-col min-h-[420px]">
            
            {/* Filter & Search Bar */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-3.5 pb-3 border-b border-gray-100">
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                <div className="relative w-full sm:w-auto sm:flex-1 sm:max-w-xs">
                  <LuSearch className="w-[18px] h-[18px] absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    value={customerLedgerSearch}
                    onChange={(e) => setCustomerLedgerSearch(e.target.value)}
                    placeholder={t('Search customer name or phone...')}
                    className="w-full pl-8 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs text-gray-900 focus:outline-hidden focus:bg-white focus:border-gray-900"
                  />
                </div>

                {/* Filter Tabs */}
                <div className="flex items-center gap-1 bg-gray-100 p-0.5 rounded-lg text-xs overflow-x-auto max-w-full scrollbar-none">
                  <button
                    type="button"
                    onClick={() => setCustomerLedgerFilters([])}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      customerLedgerFilters.length === 0 ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600'
                    }`}
                  >
                    {t('All ({{count}})', { count: customers.length })}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomerLedgerFilters((prev) => toggleMultiFilterValue(prev, 'due'))}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      customerLedgerFilters.includes('due') ? 'bg-white text-amber-800 shadow-2xs' : 'text-gray-600'
                    }`}
                  >
                    {t('Due Udhaar ({{count}})', { count: customerLedgerSummary.customersWithDue })}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomerLedgerFilters((prev) => toggleMultiFilterValue(prev, 'active'))}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      customerLedgerFilters.includes('active') ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600'
                    }`}
                  >
                    {t('Active in Period')}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleExportCustomerLedgerCsv}
                  className="px-3 py-1.5 bg-white hover:bg-gray-50 border border-gray-300 text-gray-700 rounded-lg text-xs font-medium flex items-center gap-1.5 shadow-2xs transition-all cursor-pointer"
                  title={t('Export Customer Ledger Report to CSV')}
                >
                  <LuDownload className="w-[18px] h-[18px] text-gray-600" />
                  <span>{t('Export CSV')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('khata')}
                  className="px-3 py-1.5 bg-gray-900 hover:bg-gray-800 text-white rounded-lg text-xs font-medium flex items-center gap-1 shadow-2xs transition-all cursor-pointer"
                >
                  <span>{t('Khata Tab')}</span>
                  <LuArrowRight className="w-[18px] h-[18px]" />
                </button>
              </div>
            </div>

            {/* Table & Mobile Cards */}
            <div className="flex-1">
              {customerLedgerList.length === 0 ? (
                <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-gray-400 py-10 text-center">
                  <LuUsers className="w-8 h-8 mb-2 text-gray-300" />
                  <p className="text-xs font-medium text-gray-700">{t('No customer ledger records match your filter')}</p>
                  <p className="text-[11px] text-gray-400 mt-0.5">{t('Try changing search query or tab filter.')}</p>
                </div>
              ) : (
                <>
                  {/* Mobile Cards (< md) */}
                  <div className="md:hidden divide-y divide-gray-100 border-t border-gray-100">
                    {pagedCustomerLedgerList.map((cust, idx) => {
                      const globalIdx = (customerLedgerPage - 1) * PAGE_SIZE + idx + 1;
                      const bal = Number(cust.currentBalance) || 0;
                      return (
                        <div key={cust.id || idx} className="py-3 px-1 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-[10px] text-gray-400">#{globalIdx}</span>
                                <span className="font-semibold text-xs text-gray-900 truncate">{cust.name}</span>
                              </div>
                              <span className="text-[11px] font-mono text-gray-500 block mt-0.5">
                                {cust.phone ? `+91 ${cust.phone.slice(-10)}` : '-'}
                              </span>
                            </div>
                            <div className="text-right shrink-0">
                              <span className={`font-mono font-bold text-sm block ${
                                bal > 0 ? 'text-rose-700' : bal < 0 ? 'text-blue-700' : 'text-emerald-700'
                              }`}>
                                ₹{Math.abs(bal).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                              </span>
                              {bal > 0 ? (
                                <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                                  {t('Pending Udhaar')}
                                </span>
                              ) : bal < 0 ? (
                                <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-bold bg-blue-100 text-blue-800">
                                  {t('Advance')}
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                  {t('Settled')}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 bg-gray-50/80 px-2.5 py-1.5 rounded-lg text-[11px]">
                            <div className="flex flex-wrap items-center gap-3 text-gray-500">
                              <span>Bills: <b className="font-mono text-gray-800">{cust.periodBillsCount}</b></span>
                              <span>Sales: <b className="font-mono text-gray-800">{cust.periodSales > 0 ? `₹${cust.periodSales.toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '-'}</b></span>
                              {cust.periodUdhaar > 0 && (
                                <span>Udhaar: <b className="font-mono text-amber-700">₹{cust.periodUdhaar.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</b></span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => onNavigate('khata')}
                              className="px-2 py-0.5 bg-white border border-gray-200 text-gray-700 rounded text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <span>{t('Khata')}</span>
                              <LuArrowUpRight className="w-[18px] h-[18px] text-gray-400" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop & Tablet Table (>= md) */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full min-w-[780px] text-left border-collapse text-xs">
                  <thead className="bg-gray-50/80 text-gray-500 text-[11px] uppercase font-bold border-y border-gray-200/80">
                    <tr>
                      <th className="py-2.5 px-3">#</th>
                      <th className="py-2.5 px-3">{t('Customer Name')}</th>
                      <th className="py-2.5 px-3 font-mono">{t('Contact Phone')}</th>
                      <th className="py-2.5 px-3 text-center">{t('Period Bills')}</th>
                      <th className="py-2.5 px-3 text-right">{t('Period Purchases')}</th>
                      <th className="py-2.5 px-3 text-right">{t('Period Udhaar')}</th>
                      <th className="py-2.5 px-3 text-right">{t('Total Balance')}</th>
                      <th className="py-2.5 px-3 text-center">{t('Status')}</th>
                      <th className="py-2.5 px-3 text-center">{t('Quick Action')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {pagedCustomerLedgerList.map((cust, idx) => {
                      const globalIdx = (customerLedgerPage - 1) * PAGE_SIZE + idx + 1;
                      const bal = Number(cust.currentBalance) || 0;
                      return (
                        <tr key={cust.id || idx} className="hover:bg-gray-50/70 transition-colors">
                          <td className="py-2.5 px-3 font-mono text-gray-400 text-[11px]">{globalIdx}</td>
                          <td className="py-2.5 px-3 font-semibold text-gray-900">
                            {cust.name}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-gray-500 text-[11px]">
                            {cust.phone ? `+91 ${cust.phone.slice(-10)}` : '-'}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono">
                            <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                              cust.periodBillsCount > 0 ? 'bg-blue-100 text-blue-800' : 'text-gray-400'
                            }`}>
                              {cust.periodBillsCount}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-medium text-gray-900">
                            <div>{cust.periodSales > 0 ? `₹${cust.periodSales.toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '-'}</div>
                            {cust.periodReturns > 0 && (
                              <span className="text-[10px] text-rose-600 block">
                                {t('Ret')}: -₹{cust.periodReturns.toFixed(2)}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold">
                            {cust.periodUdhaar > 0 ? (
                              <span className="text-amber-700">₹{cust.periodUdhaar.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                            ) : (
                              <span className="text-gray-400">-</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold">
                            {bal > 0 ? (
                              <span className="text-rose-700">₹{bal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                            ) : bal < 0 ? (
                              <span className="text-blue-700">₹{Math.abs(bal).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                            ) : (
                              <span className="text-emerald-700">₹0.00</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {bal > 0 ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                                {t('Pending Udhaar')}
                              </span>
                            ) : bal < 0 ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800">
                                {t('Advance')}
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                {t('Settled')}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <button
                              type="button"
                              onClick={() => onNavigate('khata')}
                              className="px-2 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded text-[11px] font-medium transition-colors cursor-pointer flex items-center justify-center gap-1 mx-auto"
                            >
                              <span>{t('Khata')}</span>
                              <LuArrowUpRight className="w-[18px] h-[18px] text-gray-400" />
                            </button>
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

            {/* 10-Slot Pagination */}
            <Pagination
              currentPage={customerLedgerPage}
              totalItems={customerLedgerList.length}
              pageSize={PAGE_SIZE}
              onPageChange={setCustomerLedgerPage}
              label={t('customers')}
            />
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 5. INVOICE REGISTER & GSTR-1 / CA-READY EXPORT */}
      {/* ======================================================== */}
      {activeTab === 'gstr1' && (
        <Suspense fallback={<Gstr1ReportSkeleton />}>
          <Gstr1ReportPanel
            invoices={filteredInvoices}
            sellReturns={filteredSellReturns}
            customers={customers}
            settings={settings}
            rangeLabel={rangeInfo.label}
            onSelectInvoice={onSelectInvoice}
          />
        </Suspense>
      )}

    </div>
  );
}
