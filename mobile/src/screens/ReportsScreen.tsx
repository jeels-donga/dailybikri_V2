import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchAllPages } from '../utils/fetchAllPages';
import {
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import * as XLSX from 'xlsx';
import { LuCheck, LuChevronDown, LuChevronUp, LuDownload, LuFileSpreadsheet } from 'react-icons/lu';
import { ReactIcon } from '../components/ReactIcon';
import {
  Customer,
  Invoice,
  Product,
  Purchase,
  PurchaseDocPreview,
  PurchaseReturn,
  SellReturn,
  StoreSettings,
  TabId,
} from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { apiFetch } from '../services/api';
import {
  applyExcelColumnFormats,
  buildSelectedItemLedgerExport,
  computeReportData,
  DateRangePreset,
  escapeCsvCell,
  formatCsvBarcodeCell,
  getDateRangeBounds,
  getDateRangeLabel,
  ItemLedgerEntryType,
} from '../utils/analytics';
import { formatDisplayDate, formatIndianCurrency, paginate } from '../utils/formatters';
import { sanitizeCustomerName } from '../utils/invoiceAutomation';
import { matchesMultiFilter } from '../utils/filterUtils';
import { formatVariantStockSummary, normalizeTrackingType } from '../utils/unitTracking';
import { getProductTypeShortLabel, normalizeProductType } from '../utils/productTypes';
import Gstr1ReportPanel from '../components/Gstr1ReportPanel';
import {
  Badge,
  Card,
  DatePickerField,
  EmptyState,
  HorizontalChips,
  LabeledInput,
  MultiSelectFilterField,
  PaginationBar,
  ResponsiveGrid,
  ThemedButton,
  VariantStockChips,
} from '../components/UIPrimitives';
import { useTranslation } from '../context/LanguageContext';

export interface ReportsScreenProps {
  products: Product[];
  invoices: Invoice[];
  sellReturns?: SellReturn[];
  purchases?: Purchase[];
  purchaseReturns?: PurchaseReturn[];
  customers: Customer[];
  settings?: StoreSettings | null;
  onRefresh?: () => Promise<void>;
  onViewInvoice?: (inv: Invoice) => void;
  onViewPurchaseDoc?: (doc: PurchaseDocPreview) => void;
  onNavigateTab?: (tab: TabId) => void;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

type ReportTab = 'stock' | 'item_ledger' | 'sell_returns' | 'customer_ledger' | 'gstr1';

interface KpiItem {
  label: string;
  value: string;
  subtitle: string;
  valueColor: string;
  borderColor?: string;
}

export default function ReportsScreen({
  products,
  invoices,
  sellReturns: sellReturnsProp,
  purchases: purchasesProp,
  purchaseReturns: purchaseReturnsProp,
  customers,
  settings,
  onRefresh,
  onViewInvoice,
  onViewPurchaseDoc,
  onNavigateTab,
  onShowToast,
}: ReportsScreenProps) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const r = useResponsive();
  const isTablet = r.isTabletOrDesktop;
  const gridCols = r.colsFor(1, 2, 2, 3);

  const [reportTab, setReportTab] = useState<ReportTab>('stock');
  const [range, setRange] = useState<DateRangePreset>('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [stockStatusFilters, setStockStatusFilters] = useState<string[]>([]); // 'low' | 'out' | 'in_stock'
  const [stockCategoryFilters, setStockCategoryFilters] = useState<string[]>([]);
  const [stockTrackingFilters, setStockTrackingFilters] = useState<string[]>([]);
  const [stockGstFilters, setStockGstFilters] = useState<string[]>([]);
  const [itemLedgerTypeFilters, setItemLedgerTypeFilters] = useState<ItemLedgerEntryType[]>([]);
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [returnModeFilters, setReturnModeFilters] = useState<string[]>([]);
  const [customerStatusFilters, setCustomerStatusFilters] = useState<string[]>([]); // 'due' | 'active'
  const [page, setPage] = useState(1);
  const [localSellReturns, setLocalSellReturns] = useState<SellReturn[]>([]);
  const [localPurchases, setLocalPurchases] = useState<Purchase[]>([]);
  const [localPurchaseReturns, setLocalPurchaseReturns] = useState<PurchaseReturn[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState(false);

  const sellReturns = sellReturnsProp ?? localSellReturns;
  const purchases = purchasesProp ?? localPurchases;
  const purchaseReturns = purchaseReturnsProp ?? localPurchaseReturns;

  useEffect(() => {
    setPage(1);
  }, [
    reportTab,
    range,
    customStartDate,
    customEndDate,
    searchQuery,
    stockStatusFilters,
    stockCategoryFilters,
    stockTrackingFilters,
    stockGstFilters,
    itemLedgerTypeFilters,
    returnModeFilters,
    customerStatusFilters,
  ]);

  const loadFallbackReportDocs = useCallback(async () => {
    try {
      const tasks: Array<Promise<void>> = [];
      if (sellReturnsProp === undefined) {
        tasks.push(
          fetchAllPages<{ success?: boolean; returns?: SellReturn[] }>('/api/sell-returns', 'returns', {
            silent: true,
          }).then(({ res, data }) => {
            if (res.ok && Array.isArray(data.returns)) setLocalSellReturns(data.returns);
          })
        );
      }
      if (purchasesProp === undefined) {
        tasks.push(
          fetchAllPages<{ success?: boolean; purchases?: Purchase[] }>('/api/purchases', 'purchases', {
            silent: true,
          }).then(({ res, data }) => {
            if (res.ok && Array.isArray(data.purchases)) setLocalPurchases(data.purchases);
          })
        );
      }
      if (purchaseReturnsProp === undefined) {
        tasks.push(
          fetchAllPages<{ success?: boolean; returns?: PurchaseReturn[] }>('/api/purchase-returns', 'returns', {
            silent: true,
          }).then(({ res, data }) => {
            if (res.ok && Array.isArray(data.returns)) setLocalPurchaseReturns(data.returns);
          })
        );
      }
      await Promise.all(tasks);
    } catch {
      // Ignore background fetch error
    }
  }, [sellReturnsProp, purchasesProp, purchaseReturnsProp]);

  useEffect(() => {
    loadFallbackReportDocs();
  }, [loadFallbackReportDocs, invoices.length]);

  const filteredPeriodInvoices = useMemo(() => {
    const { start, end } = getDateRangeBounds(range, new Date(), customStartDate, customEndDate);
    if (!start && !end) return invoices;
    return invoices.filter((inv) => {
      const dt = new Date(inv.date || inv.createdAt || 0);
      if (Number.isNaN(dt.getTime())) return false;
      if (start && dt < start) return false;
      if (end && dt > end) return false;
      return true;
    });
  }, [invoices, range, customStartDate, customEndDate]);

  const {
    stockRows,
    itemLedgerRows,
    filteredReturns,
    customerRows,
    stockSummary,
    itemLedgerSummary,
    sellReturnSummary,
    customerLedgerSummary,
  } = useMemo(
    () =>
      computeReportData({
        products,
        invoices,
        sellReturns,
        purchases,
        purchaseReturns,
        customers,
        range,
        customStartDate,
        customEndDate,
        query: searchQuery,
        entryTypeFilter: itemLedgerTypeFilters,
      }),
    [
      products,
      invoices,
      sellReturns,
      purchases,
      purchaseReturns,
      customers,
      range,
      customStartDate,
      customEndDate,
      searchQuery,
      itemLedgerTypeFilters,
    ]
  );

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    (products || []).forEach((p) => {
      map.set(p.id, p);
    });
    return map;
  }, [products]);

  const stockCategories = useMemo(() => {
    const set = new Set<string>();
    stockRows.forEach((row) => {
      set.add(row.category || 'General');
    });
    return Array.from(set).sort();
  }, [stockRows]);

  const stockGstRates = useMemo(() => {
    const set = new Set<number>([0, 5, 12, 18, 28]);
    products.forEach((p) => {
      set.add(Number(p.gstRate) || 0);
    });
    return Array.from(set).sort((a, b) => a - b);
  }, [products]);

  const displayedStockRows = useMemo(() => {
    return stockRows.filter((row) => {
      if (stockStatusFilters.length > 0) {
        const matchedStatus = stockStatusFilters.some((st) => {
          if (st === 'low') return row.lowStock;
          if (st === 'out') return row.isOutOfStock;
          if (st === 'in_stock') return !row.isOutOfStock;
          return true;
        });
        if (!matchedStatus) return false;
      }
      if (!matchesMultiFilter(stockCategoryFilters, row.category || 'General')) {
        return false;
      }
      const prod = productById.get(row.id);
      if (
        stockTrackingFilters.length > 0 &&
        !matchesMultiFilter(stockTrackingFilters, normalizeTrackingType(prod?.trackingType || 'none'))
      ) {
        return false;
      }
      if (
        stockGstFilters.length > 0 &&
        !matchesMultiFilter(stockGstFilters, String(Number(prod?.gstRate) || 0))
      ) {
        return false;
      }
      return true;
    });
  }, [
    stockRows,
    stockStatusFilters,
    stockCategoryFilters,
    stockTrackingFilters,
    stockGstFilters,
    productById,
  ]);

  const displayedReturns = useMemo(() => {
    if (returnModeFilters.length === 0) return filteredReturns;
    return filteredReturns.filter((ret) =>
      matchesMultiFilter(returnModeFilters, ret.refundMode || 'Cash')
    );
  }, [filteredReturns, returnModeFilters]);

  const displayedCustomers = useMemo(() => {
    if (customerStatusFilters.length === 0) return customerRows;
    return customerRows.filter((cust) =>
      customerStatusFilters.some((st) => {
        if (st === 'due') return cust.balance > 0;
        if (st === 'active') return cust.hasActivity;
        return true;
      })
    );
  }, [customerRows, customerStatusFilters]);

  const pagedStock = useMemo(() => paginate(displayedStockRows, page, 10), [displayedStockRows, page]);
  const pagedItemLedger = useMemo(() => paginate(itemLedgerRows, page, 10), [itemLedgerRows, page]);
  const pagedReturns = useMemo(() => paginate(displayedReturns, page, 10), [displayedReturns, page]);
  const pagedCustomers = useMemo(() => paginate(displayedCustomers, page, 10), [displayedCustomers, page]);

  const selectedItemIdSet = useMemo(() => new Set(selectedItemIds), [selectedItemIds]);
  const selectedItemLedgerItems = useMemo(
    () => itemLedgerRows.filter((item) => selectedItemIdSet.has(item.id)),
    [itemLedgerRows, selectedItemIdSet]
  );
  const expandedItemObj = useMemo(
    () => (expandedItemId ? itemLedgerRows.find((item) => item.id === expandedItemId) || null : null),
    [itemLedgerRows, expandedItemId]
  );
  const exportTargetItems =
    selectedItemLedgerItems.length > 0
      ? selectedItemLedgerItems
      : expandedItemObj
        ? [expandedItemObj]
        : [];
  const allItemLedgerSelected =
    itemLedgerRows.length > 0 && itemLedgerRows.every((item) => selectedItemIdSet.has(item.id));

  const toggleSelectItemLedger = (itemId: string) => {
    setSelectedItemIds((prev) =>
      prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId]
    );
  };

  const toggleSelectAllItemLedger = () => {
    if (allItemLedgerSelected) {
      const visibleSet = new Set(itemLedgerRows.map((it) => it.id));
      setSelectedItemIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      setSelectedItemIds((prev) => {
        const next = new Set(prev);
        itemLedgerRows.forEach((it) => next.add(it.id));
        return Array.from(next);
      });
    }
  };

  const rangeLabel = useMemo(
    () => getDateRangeLabel(range, customStartDate, customEndDate),
    [range, customStartDate, customEndDate]
  );

  const renderSummaryGrid = (cards: KpiItem[]) => {
    const renderKpiCard = (c: KpiItem, key: number) => (
      <Card
        key={key}
        style={[
          styles.kpiCard,
          c.borderColor ? { borderColor: c.borderColor } : {},
        ]}
      >
        <Text style={[styles.kpiLabel, { color: tokens.textMuted }]} numberOfLines={1}>
          {c.label}
        </Text>
        <Text
          style={[styles.kpiValue, { color: c.valueColor }]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.75}
        >
          {c.value}
        </Text>
        <Text style={[styles.kpiSub, { color: tokens.textMuted }]} numberOfLines={1}>
          {c.subtitle}
        </Text>
      </Card>
    );

    if (isTablet) {
      return <View style={styles.kpiRow}>{cards.map((c, idx) => renderKpiCard(c, idx))}</View>;
    }

    const rowStarts = Array.from({ length: Math.ceil(cards.length / 2) }, (_, i) => i * 2);
    return (
      <View style={styles.kpiGrid}>
        {rowStarts.map((startIdx) => (
          <View key={startIdx} style={styles.kpiRow}>
            {cards.slice(startIdx, startIdx + 2).map((c, offset) => renderKpiCard(c, startIdx + offset))}
          </View>
        ))}
      </View>
    );
  };

  const deliverCsvFile = async (csv: string, filename: string) => {
    if (Platform.OS === 'web') {
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      onShowToast('success', t('Downloaded {{name}}', { name: filename }));
      return;
    }

    const file = new File(Paths.cache, filename);
    await file.write(csv);
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(file.uri, {
        mimeType: 'text/csv',
        dialogTitle: t('Export {{name}}', { name: filename }),
      });
    } else {
      onShowToast('info', t('Saved to {{uri}}', { uri: file.uri }));
    }
  };

  const deliverXlsxFile = async (
    {
      headers,
      rows,
      sheetName,
      columnWidths = [],
      textColumnIndexes = [],
      numberFormatMap = {},
    }: {
      headers: string[];
      rows: Array<Array<string | number>>;
      sheetName: string;
      columnWidths?: number[];
      textColumnIndexes?: number[];
      numberFormatMap?: Record<number, string>;
    },
    filename: string
  ) => {
    const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    applyExcelColumnFormats(ws as Record<string, unknown>, {
      rowCount: rows.length,
      columnWidths,
      textColumnIndexes,
      numberFormatMap,
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));

    if (Platform.OS === 'web') {
      XLSX.writeFile(wb, filename);
      onShowToast('success', t('Downloaded {{name}}', { name: filename }));
      return;
    }

    const base64Out = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
    const file = new File(Paths.cache, filename);
    await file.write(base64Out, { encoding: 'base64' });
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(file.uri, {
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        dialogTitle: t('Export {{name}}', { name: filename }),
      });
    } else {
      onShowToast('info', t('Saved to {{uri}}', { uri: file.uri }));
    }
  };

  const handleExportSelectedItemLedger = async (itemsOverride?: typeof itemLedgerRows) => {
    const targets = itemsOverride && itemsOverride.length > 0 ? itemsOverride : exportTargetItems;
    if (targets.length === 0) {
      onShowToast('info', t('Select item(s) or expand an item to export its detailed ledger'));
      return;
    }
    setExporting(true);
    try {
      const { csv, filename } = buildSelectedItemLedgerExport({
        items: targets,
        entryTypeFilter: itemLedgerTypeFilters,
        rangeLabel,
      });
      await deliverCsvFile(csv, filename);
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('CSV export failed.'));
    } finally {
      setExporting(false);
    }
  };

  const handleExportSelectedItemLedgerXlsx = async (itemsOverride?: typeof itemLedgerRows) => {
    const targets = itemsOverride && itemsOverride.length > 0 ? itemsOverride : exportTargetItems;
    if (targets.length === 0) {
      onShowToast('info', t('Select item(s) or expand an item to export its detailed ledger'));
      return;
    }
    setExporting(true);
    try {
      const { headers, rows, xlsxFilename, barcodeColumnIndex } = buildSelectedItemLedgerExport({
        items: targets,
        entryTypeFilter: itemLedgerTypeFilters,
        rangeLabel,
      });
      await deliverXlsxFile(
        {
          headers,
          rows,
          sheetName: 'Item Ledger',
          columnWidths: [26, 16, 20, 10, 13, 15, 16, 18, 24, 16, 12, 12, 14, 12, 14, 12],
          textColumnIndexes: [barcodeColumnIndex, 6],
          numberFormatMap: { 13: '0.00', 14: '0.00' },
        },
        xlsxFilename
      );
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('Excel export failed.'));
    } finally {
      setExporting(false);
    }
  };

  const buildActiveTabExportSpec = () => {
    let headers: string[] = [];
    let rows: Array<Array<string | number>> = [];
    let sheetName = 'Report';
    let columnWidths: number[] = [];
    let textColumnIndexes: number[] = [];
    let numberFormatMap: Record<number, string> = {};

    if (reportTab === 'stock') {
      headers = ['Product', 'Category', 'Barcode', 'Stock', 'Cost Price', 'Selling Price', 'Cost Value', 'Variant Stock'];
      rows = displayedStockRows.map((r) => [
        r.name,
        r.category,
        r.barcode || '',
        r.stock,
        Number(r.costPrice.toFixed(2)),
        Number(r.sellPrice.toFixed(2)),
        Number(r.stockValueCost.toFixed(2)),
        formatVariantStockSummary(r, { separator: ' | ' }),
      ]);
      sheetName = 'Stock Report';
      columnWidths = [26, 16, 20, 10, 13, 13, 14, 28];
      textColumnIndexes = [2];
      numberFormatMap = { 4: '0.00', 5: '0.00', 6: '0.00' };
    } else if (reportTab === 'item_ledger') {
      headers = [
        'Item',
        'Category',
        'Barcode',
        'Opening Qty',
        'Qty Purchased',
        'Pur. Returned Qty',
        'Net Purchased',
        'Net Purchase Spend',
        'Qty Sold',
        'Sell Returned Qty',
        'Net Qty Sold',
        'Bills',
        'Sell Returns',
        'Purchases',
        'Pur. Returns',
        'Revenue',
        'Profit',
      ];
      rows = itemLedgerRows.map((r) => [
        r.name,
        r.category,
        r.barcode || '',
        r.openingQty || 0,
        r.qtyPurchased,
        r.qtyPurchaseReturned,
        r.netQtyPurchased,
        Number(r.netPurchaseSpend.toFixed(2)),
        r.grossQtySold,
        r.qtyReturned,
        r.qtySold,
        r.bills,
        r.returns,
        r.purchasesCount,
        r.purchaseReturnsCount,
        Number(r.revenue.toFixed(2)),
        Number(r.profit.toFixed(2)),
      ]);
      sheetName = 'Item Ledger Summary';
      columnWidths = [26, 16, 20, 12, 13, 16, 13, 17, 10, 15, 12, 9, 12, 11, 12, 13, 13];
      textColumnIndexes = [2];
      numberFormatMap = { 7: '0.00', 15: '0.00', 16: '0.00' };
    } else if (reportTab === 'sell_returns') {
      headers = ['Return No', 'Date', 'Original Invoice', 'Customer', 'Refund Mode', 'Reason', 'Total'];
      rows = displayedReturns.map((r) => [
        r.returnNumber,
        formatDisplayDate(r.date || r.createdAt),
        r.originalInvoiceNumber || 'Direct',
        sanitizeCustomerName(r.customer?.name) || '-',
        r.refundMode,
        r.reason || '',
        Number(Number(r.grandTotal).toFixed(2)),
      ]);
      sheetName = 'Sell Returns';
      columnWidths = [16, 14, 18, 22, 14, 24, 13];
      numberFormatMap = { 6: '0.00' };
    } else {
      headers = ['Customer', 'Phone', 'Invoices', 'Due Bills', 'Total Billed', 'Net Billed', 'Current Balance'];
      rows = displayedCustomers.map((r) => [
        r.name,
        r.phone || '',
        r.invoicesCount,
        r.dueInvoicesCount,
        Number(r.totalBilled.toFixed(2)),
        Number(r.netBilled.toFixed(2)),
        Number(r.balance.toFixed(2)),
      ]);
      sheetName = 'Customer Ledger';
      columnWidths = [24, 15, 10, 10, 14, 14, 15];
      textColumnIndexes = [1];
      numberFormatMap = { 4: '0.00', 5: '0.00', 6: '0.00' };
    }

    return { headers, rows, sheetName, columnWidths, textColumnIndexes, numberFormatMap };
  };

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const { headers, rows, textColumnIndexes, numberFormatMap } = buildActiveTabExportSpec();
      const barcodeColSet = new Set(reportTab === 'stock' || reportTab === 'item_ledger' ? textColumnIndexes : []);
      const csvRows = rows.map((row) =>
        row.map((cell, colIdx) => {
          if (barcodeColSet.has(colIdx)) return escapeCsvCell(formatCsvBarcodeCell(cell));
          if (numberFormatMap[colIdx] === '0.00') return escapeCsvCell(Number(cell).toFixed(2));
          return escapeCsvCell(cell);
        })
      );

      const csv = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...csvRows.map((r) => r.join(','))].join('\n');
      const filename = `dailybikri-${reportTab}-report.csv`;
      await deliverCsvFile(csv, filename);
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('CSV export failed.'));
    } finally {
      setExporting(false);
    }
  };

  const handleExportXlsx = async () => {
    setExporting(true);
    try {
      const spec = buildActiveTabExportSpec();
      const filename = `dailybikri-${reportTab}-report.xlsx`;
      await deliverXlsxFile(spec, filename);
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('Excel export failed.'));
    } finally {
      setExporting(false);
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <View style={[styles.top, centeredContentStyle(r), { paddingHorizontal: r.paddingX }]}>
        <HorizontalChips
          options={[
            { id: 'stock', label: t('Stock Summary') },
            { id: 'item_ledger', label: t('Item Ledger') },
            { id: 'sell_returns', label: t('Sell Returns') },
            { id: 'customer_ledger', label: t('Customer Ledger') },
            { id: 'gstr1', label: t('GSTR-1 & CA') },
          ]}
          selected={reportTab}
          onSelect={(id) => setReportTab(id as ReportTab)}
        />
        {reportTab !== 'stock' && (
          <>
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
                    label={t('From')}
                    value={customStartDate}
                    onChange={setCustomStartDate}
                    allowClear
                    compact
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <DatePickerField
                    label={t('To')}
                    value={customEndDate}
                    onChange={setCustomEndDate}
                    allowClear
                    compact
                  />
                </View>
              </View>
            )}
            <Text style={{ fontSize: 11, color: tokens.textMuted }}>
              {t('Showing data for: {{range}}', { range: t(rangeLabel) })}
            </Text>
          </>
        )}
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <View style={{ flex: 1, minWidth: 180 }}>
            <LabeledInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              leftIcon="search-outline"
              placeholder={t('Filter report rows...')}
            />
          </View>
          <ThemedButton
            title={t('Excel')}
            variant="secondary"
            icon={LuFileSpreadsheet}
            compact
            loading={exporting}
            onPress={handleExportXlsx}
            style={reportTab === 'gstr1' ? { display: 'none' } : undefined}
          />
          <ThemedButton
            title={t('CSV')}
            variant="secondary"
            icon="download-outline"
            compact
            loading={exporting}
            onPress={handleExportCsv}
            style={reportTab === 'gstr1' ? { display: 'none' } : undefined}
          />
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[styles.scroll, centeredContentStyle(r), { paddingHorizontal: r.paddingX }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              try {
                await Promise.all([onRefresh ? onRefresh() : Promise.resolve(), loadFallbackReportDocs()]);
              } finally {
                setRefreshing(false);
              }
            }}
          />
        }
      >
        {reportTab === 'stock' && (
          <>
            {renderSummaryGrid([
              {
                label: t('Total Catalog Items'),
                value: String(stockSummary.totalItems),
                subtitle: t('Total units: {{count}}', { count: stockSummary.totalStock }),
                valueColor: tokens.text,
              },
              {
                label: t('Stock Valuation (Cost)'),
                value: `₹${formatIndianCurrency(stockSummary.totalCostValuation, 2)}`,
                subtitle: t('Asset value based on purchase cost'),
                valueColor: tokens.text,
              },
              {
                label: t('Retail Value (Selling)'),
                value: `₹${formatIndianCurrency(stockSummary.totalRetailValuation, 2)}`,
                subtitle: t('Potential revenue at full sellout'),
                valueColor: tokens.emeraldText,
                borderColor: tokens.emeraldBorder,
              },
              {
                label: t('Low & Out of Stock'),
                value: String(stockSummary.lowStockCount),
                subtitle: t('{{count}} items completely out', { count: stockSummary.outOfStockCount }),
                valueColor: tokens.roseText,
                borderColor: tokens.roseBorder,
              },
            ])}

            <HorizontalChips
              multiple
              allId="all"
              options={[
                { id: 'all', label: t('All ({{count}})', { count: stockSummary.totalItems }) },
                { id: 'in_stock', label: t('In Stock') },
                { id: 'low', label: t('Low Stock ({{count}})', { count: stockSummary.lowStockCount }) },
                { id: 'out', label: t('Out ({{count}})', { count: stockSummary.outOfStockCount }) },
              ]}
              selectedValues={stockStatusFilters}
              onSelectValues={setStockStatusFilters}
            />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {stockCategories.length > 1 && (
                <View style={{ flex: 1, minWidth: 140 }}>
                  <MultiSelectFilterField
                    label={t('Category')}
                    allLabel={t('All Categories')}
                    options={stockCategories.map((c) => ({ id: c, label: t(c) }))}
                    selected={stockCategoryFilters}
                    onChange={setStockCategoryFilters}
                  />
                </View>
              )}
              <View style={{ flex: 1, minWidth: 130 }}>
                <MultiSelectFilterField
                  label={t('Tracking')}
                  allLabel={t('All Tracking')}
                  options={[
                    { id: 'none', label: t('Standard') },
                    { id: 'imei', label: t('Mobile IMEI') },
                    { id: 'dual_serial', label: t('AC Dual Serial') },
                    { id: 'serial', label: t('TV / Serial') },
                  ]}
                  selected={stockTrackingFilters}
                  onChange={setStockTrackingFilters}
                />
              </View>
              <View style={{ flex: 1, minWidth: 120 }}>
                <MultiSelectFilterField
                  label={t('GST %')}
                  allLabel={t('All GST')}
                  options={stockGstRates.map((rate) => ({
                    id: String(rate),
                    label: `${rate}% GST`,
                    raw: true,
                  }))}
                  selected={stockGstFilters}
                  onChange={setStockGstFilters}
                />
              </View>
            </View>

            {pagedStock.slice.length === 0 ? (
              <EmptyState title={t('No stock records')} />
            ) : (
              <>
                <ResponsiveGrid columns={gridCols}>
                  {pagedStock.slice.map((r, i) => {
                    const pType = normalizeProductType(r.productType);
                    return (
                    <Card key={r.id || i} style={{ gap: 4 }}>
                      <View style={styles.rowBetween}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, flexWrap: 'wrap', paddingRight: 6 }}>
                          <Text style={{ fontWeight: '700', color: tokens.text }}>{r.name}</Text>
                          {pType !== 'physical' ? (
                            <Badge label={t(getProductTypeShortLabel(pType))} tone="blue" />
                          ) : null}
                          {r.hasVariants && (r.variants?.length || 0) > 0 ? (
                            <Badge
                              label={t('{{count}} Variants', { count: r.variants?.length || 0 })}
                              tone="purple"
                            />
                          ) : null}
                        </View>
                        {r.trackQuantity !== false ? (
                          <Badge
                            label={t('Qty: {{qty}} {{unit}}', { qty: r.stock, unit: t(r.unit) })}
                            tone={r.isOutOfStock || r.lowStock ? 'rose' : 'emerald'}
                          />
                        ) : (
                          <Badge label={t('No Stock Needed')} tone="blue" />
                        )}
                      </View>
                      <Text style={{ fontSize: 12, color: tokens.textMuted }}>
                        {t(r.category)}
                        {r.barcode ? ` • ${r.barcode}` : ''} •{' '}
                        {t('Cost: ₹{{cost}} • Sell: ₹{{sell}} • Val: ₹{{val}}', {
                          cost: r.costPrice,
                          sell: r.sellPrice,
                          val: formatIndianCurrency(r.stockValueCost, 0),
                        })}
                      </Text>
                      <VariantStockChips product={r} limit={4} style={{ marginTop: 4 }} />
                    </Card>
                    );
                  })}
                </ResponsiveGrid>
                <PaginationBar
                  currentPage={pagedStock.safePage}
                  totalItems={pagedStock.totalItems}
                  pageSize={10}
                  onPageChange={setPage}
                  label={t('items')}
                />
              </>
            )}
          </>
        )}

        {reportTab === 'item_ledger' && (
          <>
            {renderSummaryGrid([
              {
                label: t('Sold / Sell Returns'),
                value:
                  itemLedgerSummary.totalReturnedUnits > 0
                    ? t('{{sold}} pcs (-{{ret}})', {
                        sold: itemLedgerSummary.totalSoldUnits,
                        ret: itemLedgerSummary.totalReturnedUnits,
                      })
                    : t('{{sold}} pcs', { sold: itemLedgerSummary.totalSoldUnits }),
                subtitle: `${t('{{count}} bills', { count: itemLedgerSummary.billsCount })}${
                  itemLedgerSummary.returnsCount > 0
                    ? ` • ${t('{{count}} sell ret', { count: itemLedgerSummary.returnsCount })}`
                    : ''
                }`,
                valueColor: tokens.text,
              },
              {
                label: t('Purchased / Pur. Ret'),
                value:
                  itemLedgerSummary.totalPurchaseReturnedUnits > 0
                    ? t('+{{pur}} pcs (-{{ret}})', {
                        pur: itemLedgerSummary.totalPurchasedUnits,
                        ret: itemLedgerSummary.totalPurchaseReturnedUnits,
                      })
                    : t('+{{pur}} pcs', { pur: itemLedgerSummary.totalPurchasedUnits }),
                subtitle: t('₹{{spend}} • {{count}} pur', {
                  spend: formatIndianCurrency(itemLedgerSummary.totalPurchaseSpend, 0),
                  count: itemLedgerSummary.purchasesCount,
                }),
                valueColor: tokens.emeraldText,
                borderColor: tokens.emeraldBorder,
              },
              {
                label: t('Net Item Revenue'),
                value: `₹${formatIndianCurrency(itemLedgerSummary.totalItemRevenue, 2)}`,
                subtitle:
                  itemLedgerSummary.totalReturnedAmount > 0
                    ? t('After ₹{{amount}} returns', {
                        amount: itemLedgerSummary.totalReturnedAmount.toFixed(2),
                      })
                    : t('Total sales generated by items'),
                valueColor: tokens.palette.accent,
              },
              {
                label: t('Net Item Gross Profit'),
                value: `₹${formatIndianCurrency(itemLedgerSummary.totalItemProfit, 2)}`,
                subtitle: t('Margin over net wholesale cost'),
                valueColor: tokens.emeraldText,
                borderColor: tokens.emeraldBorder,
              },
              {
                label: t('Active Items in Period'),
                value: String(itemLedgerSummary.activeSoldItemsCount),
                subtitle: t('Opening, sales, purchases or returns'),
                valueColor: tokens.text,
              },
            ])}

            <HorizontalChips
              multiple
              allId="all"
              options={[
                { id: 'all', label: t('All Entries') },
                { id: 'OPENING', label: t('Opening') },
                { id: 'SALE', label: t('Sales') },
                { id: 'RETURN', label: t('Sell Returns') },
                { id: 'PURCHASE', label: t('Purchases') },
                { id: 'PURCHASE_RETURN', label: t('Pur. Returns') },
              ]}
              selectedValues={itemLedgerTypeFilters}
              onSelectValues={(ids) => setItemLedgerTypeFilters(ids as ItemLedgerEntryType[])}
            />

            {itemLedgerRows.length > 0 && (
              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: tokens.border,
                  backgroundColor: tokens.card,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <TouchableOpacity
                    onPress={toggleSelectAllItemLedger}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
                  >
                    <View
                      style={{
                        width: 18,
                        height: 18,
                        borderRadius: 4,
                        borderWidth: 1.5,
                        borderColor: allItemLedgerSelected ? tokens.palette.accent : tokens.borderStrong,
                        backgroundColor: allItemLedgerSelected ? tokens.palette.accent : 'transparent',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {allItemLedgerSelected ? <ReactIcon icon={LuCheck} size={12} color="#ffffff" /> : null}
                    </View>
                    <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.text }}>
                      {t('Select All ({{count}})', { count: itemLedgerRows.length })}
                    </Text>
                  </TouchableOpacity>
                  {selectedItemLedgerItems.length > 0 && (
                    <TouchableOpacity onPress={() => setSelectedItemIds([])}>
                      <Text style={{ fontSize: 11.5, fontWeight: '600', color: tokens.roseText }}>
                        {t('Clear ({{count}})', { count: selectedItemLedgerItems.length })}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <ThemedButton
                    title={
                      selectedItemLedgerItems.length > 0
                        ? t('Export Selected ({{count}})', { count: selectedItemLedgerItems.length })
                        : expandedItemObj
                          ? t('Export Selected Item')
                          : t('Export Selected Ledger')
                    }
                    variant={exportTargetItems.length > 0 ? 'primary' : 'secondary'}
                    icon="download-outline"
                    compact
                    disabled={exporting || exportTargetItems.length === 0}
                    onPress={() => handleExportSelectedItemLedger()}
                  />
                  <ThemedButton
                    title={t('Excel (.xlsx)')}
                    variant="secondary"
                    icon={LuFileSpreadsheet}
                    compact
                    disabled={exporting || exportTargetItems.length === 0}
                    onPress={() => handleExportSelectedItemLedgerXlsx()}
                  />
                </View>
              </View>
            )}

            {pagedItemLedger.slice.length === 0 ? (
              <EmptyState title={t('No item movements recorded')} />
            ) : (
              <>
                {pagedItemLedger.slice.map((r, i) => {
                  const isExpanded = expandedItemId === r.id;
                  const isSelected = selectedItemIdSet.has(r.id);
                  const visibleEntries =
                    itemLedgerTypeFilters.length === 0
                      ? r.matchedBills
                      : r.matchedBills.filter((b) => itemLedgerTypeFilters.includes(b.entryType));
                  return (
                    <Card
                      key={r.id || i}
                      style={[
                        { gap: 8 },
                        isSelected ? { borderColor: tokens.palette.accent } : {},
                      ]}
                    >
                      <View style={styles.rowBetween}>
                        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, flex: 1, paddingRight: 8 }}>
                          <TouchableOpacity
                            onPress={() => toggleSelectItemLedger(r.id)}
                            accessibilityLabel={t('Select {{name}}', { name: r.name })}
                            style={{
                              width: 20,
                              height: 20,
                              marginTop: 2,
                              borderRadius: 5,
                              borderWidth: 1.5,
                              borderColor: isSelected ? tokens.palette.accent : tokens.borderStrong,
                              backgroundColor: isSelected ? tokens.palette.accent : 'transparent',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            {isSelected ? <ReactIcon icon={LuCheck} size={13} color="#ffffff" /> : null}
                          </TouchableOpacity>
                          <View style={{ flex: 1 }}>
                            <Text style={{ fontWeight: '700', color: tokens.text }}>{r.name}</Text>
                            <Text style={{ fontSize: 12, color: tokens.textMuted }}>
                              {(r.openingQty || 0) > 0
                                ? `${t('Open: +{{qty}}', { qty: r.openingQty })} • `
                                : ''}
                              {t('Sold: {{qty}}', { qty: r.qtySold })}
                              {r.qtyReturned > 0 ? ` (${t('-{{qty}} ret', { qty: r.qtyReturned })})` : ''}
                              {r.qtyPurchased > 0 || r.qtyPurchaseReturned > 0
                                ? ` • ${t('Pur: +{{qty}}', { qty: r.qtyPurchased })}${
                                    r.qtyPurchaseReturned > 0 ? ` (-${r.qtyPurchaseReturned})` : ''
                                  }`
                                : ''}
                              {' • '}
                              {t('Profit ₹{{amount}}', { amount: formatIndianCurrency(r.profit, 0) })}
                            </Text>
                          </View>
                        </View>
                        <View style={{ alignItems: 'flex-end', gap: 4 }}>
                          <Text style={{ fontWeight: '800', color: tokens.palette.accent }}>
                            ₹{formatIndianCurrency(r.revenue, 0)}
                          </Text>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                            <TouchableOpacity
                              onPress={() => handleExportSelectedItemLedgerXlsx([r])}
                              style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}
                            >
                              <ReactIcon icon={LuFileSpreadsheet} size={13} color={tokens.emeraldText} />
                              <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.emeraldText }}>
                                {t('Excel')}
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() => handleExportSelectedItemLedger([r])}
                              style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}
                            >
                              <ReactIcon icon={LuDownload} size={13} color={tokens.textSecondary} />
                              <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.textSecondary }}>
                                {t('Export')}
                              </Text>
                            </TouchableOpacity>
                            {visibleEntries.length > 0 && (
                              <TouchableOpacity
                                onPress={() => setExpandedItemId(isExpanded ? null : r.id)}
                                style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                              >
                                <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.palette.accent }}>
                                  {isExpanded
                                    ? t('Hide Ledger')
                                    : t('Transactions ({{count}})', { count: visibleEntries.length })}
                                </Text>
                                <ReactIcon
                                  icon={isExpanded ? LuChevronUp : LuChevronDown}
                                  size={13}
                                  color={tokens.palette.accent}
                                />
                              </TouchableOpacity>
                            )}
                          </View>
                        </View>
                      </View>
                      {isExpanded && visibleEntries.length > 0 && (
                        <View
                          style={{
                            borderTopWidth: 1,
                            borderTopColor: tokens.border,
                            paddingTop: 8,
                            gap: 6,
                          }}
                        >
                          {visibleEntries.map((b, bIdx) => {
                            const isOpening = b.entryType === 'OPENING';
                            const isSellRet = b.entryType === 'RETURN';
                            const isPurchase = b.entryType === 'PURCHASE';
                            const isPurRet = b.entryType === 'PURCHASE_RETURN';
                            const typeLabel = isOpening
                              ? 'Opening'
                              : isPurchase
                                ? 'Purchase'
                                : isPurRet
                                  ? 'Pur. Return'
                                  : isSellRet
                                    ? 'Sell Return'
                                    : 'Sale';
                            const borderColor = isOpening
                              ? tokens.purpleBorder
                              : isPurchase
                                ? tokens.emeraldBorder
                                : isPurRet
                                  ? tokens.amberBorder
                                  : isSellRet
                                    ? tokens.roseBorder
                                    : tokens.border;
                            const docColor = isOpening
                              ? tokens.purpleText
                              : isPurchase
                                ? tokens.emeraldText
                                : isPurRet
                                  ? tokens.amberText
                                  : isSellRet
                                    ? tokens.roseText
                                    : tokens.blueText;
                            const qtyText =
                              isOpening || isPurchase
                                ? `+${b.quantity}`
                                : isSellRet || isPurRet
                                  ? `-${b.quantity}`
                                  : `×${b.quantity}`;
                            const totalText =
                              isSellRet || isPurRet
                                ? `-₹${b.total.toFixed(2)}`
                                : `₹${b.total.toFixed(2)}`;
                            return (
                              <TouchableOpacity
                                key={`${b.docId}_${bIdx}`}
                                disabled={isOpening}
                                onPress={() => {
                                  if (isOpening) return;
                                  if (isPurchase || isPurRet) {
                                    onViewPurchaseDoc?.(b.docObj as PurchaseDocPreview);
                                  } else if (b.docObj) {
                                    onViewInvoice?.(b.docObj as Invoice);
                                  }
                                }}
                                style={[
                                  styles.drillRow,
                                  {
                                    backgroundColor: tokens.cardSecondary,
                                    borderColor,
                                  },
                                ]}
                              >
                                <View style={{ flex: 1, paddingRight: 8 }}>
                                  <Text
                                    style={{
                                      fontSize: 12,
                                      fontWeight: '700',
                                      color: docColor,
                                    }}
                                  >
                                    {b.docNumber} [{typeLabel}] • {b.partyName || b.customerName}
                                  </Text>
                                  <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>
                                    {formatDisplayDate(b.date)} • {b.mode}
                                  </Text>
                                </View>
                                <View style={{ alignItems: 'flex-end' }}>
                                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: docColor }}>
                                    {qtyText} @ ₹{b.price.toFixed(0)}
                                  </Text>
                                  <Text
                                    style={{
                                      fontSize: 12,
                                      fontWeight: '800',
                                      color:
                                        isOpening || isPurchase || isPurRet || isSellRet
                                          ? docColor
                                          : tokens.text,
                                    }}
                                  >
                                    {totalText}
                                  </Text>
                                </View>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      )}
                    </Card>
                  );
                })}
                <PaginationBar
                  currentPage={pagedItemLedger.safePage}
                  totalItems={pagedItemLedger.totalItems}
                  pageSize={10}
                  onPageChange={setPage}
                  label={t('items')}
                />
              </>
            )}
          </>
        )}

        {reportTab === 'sell_returns' && (
          <>
            {renderSummaryGrid([
              {
                label: t('Total Returns'),
                value: String(sellReturnSummary.totalReturnsCount),
                subtitle: t('Returns in selected range'),
                valueColor: tokens.text,
              },
              {
                label: t('Units Returned'),
                value: t('{{count}} pcs', { count: sellReturnSummary.totalReturnedUnits }),
                subtitle: t('Restored to inventory stock'),
                valueColor: tokens.text,
              },
              {
                label: t('Total Refund Value'),
                value: `₹${formatIndianCurrency(sellReturnSummary.totalRefundAmount, 2)}`,
                subtitle: t('Cash, UPI, Card & Credit Notes'),
                valueColor: tokens.roseText,
                borderColor: tokens.roseBorder,
              },
              {
                label: t('Credit Note / Khata'),
                value: `₹${formatIndianCurrency(sellReturnSummary.creditNoteAdjusted, 2)}`,
                subtitle: t('Settled via customer credit'),
                valueColor: tokens.emeraldText,
                borderColor: tokens.emeraldBorder,
              },
            ])}

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <HorizontalChips
                  multiple
                  allId="all"
                  options={[
                    { id: 'all', label: t('All Modes') },
                    { id: 'Cash', label: t('Cash') },
                    { id: 'UPI', label: t('UPI') },
                    { id: 'Card', label: t('Card') },
                    { id: 'Credit Note', label: t('Credit Note') },
                  ]}
                  selectedValues={returnModeFilters}
                  onSelectValues={setReturnModeFilters}
                />
              </View>
              {onNavigateTab && (
                <ThemedButton
                  title={t('Returns →')}
                  variant="secondary"
                  compact
                  onPress={() => onNavigateTab('sell-return')}
                />
              )}
            </View>

            {pagedReturns.slice.length === 0 ? (
              <EmptyState title={t('No sell returns')} />
            ) : (
              <>
                <ResponsiveGrid columns={gridCols}>
                  {pagedReturns.slice.map((r) => (
                    <Card key={r.id} style={styles.rowBetween}>
                      <TouchableOpacity
                        style={{ flex: 1, paddingRight: 8 }}
                        onPress={() =>
                          onViewInvoice?.({
                            id: r.id,
                            invoiceNumber: r.returnNumber,
                            date: r.date || r.createdAt || new Date().toISOString(),
                            customer: r.customer || { id: '', name: '' },
                            items: (r.items || []).map((it) => ({
                              id: it.id,
                              variantId: it.variantId,
                              variantTitle: it.variantTitle,
                              name: it.name,
                              hsnCode: it.hsnCode,
                              quantity: Number((it as { returnQty?: number }).returnQty ?? it.quantity) || 1,
                              price: Number(it.price) || 0,
                              discount: it.discount,
                              gstRate: it.gstRate,
                              isTaxInclusive: it.isTaxInclusive,
                              taxAmount: it.taxAmount,
                              total: Number(it.total) || 0,
                            })),
                            subTotal: r.subTotal,
                            taxTotal: r.taxTotal,
                            cgst: r.cgst,
                            sgst: r.sgst,
                            igst: r.igst,
                            discount: r.discount || 0,
                            grandTotal: r.grandTotal,
                            paymentMode: r.refundMode,
                            refundMode: r.refundMode,
                            paidAmount: r.grandTotal,
                            dueAmount: 0,
                            documentTitle: 'Sales Return / Credit Note',
                            isReturn: true,
                          })
                        }
                      >
                        <Text style={{ fontWeight: '700', color: tokens.text }}>
                          {r.returnNumber}
                          {r.originalInvoiceNumber
                            ? ` (${t('vs {{invoice}}', { invoice: r.originalInvoiceNumber })})`
                            : ''}
                        </Text>
                        <Text style={{ fontSize: 12, color: tokens.textMuted }}>
                          {formatDisplayDate(r.date || r.createdAt)}{sanitizeCustomerName(r.customer?.name) ? ` • ${sanitizeCustomerName(r.customer?.name)}` : ''} •{' '}
                          {t(r.refundMode)}
                        </Text>
                        <Text style={{ fontSize: 11, color: tokens.palette.accent, marginTop: 2 }}>
                          {t('Tap to preview credit note →')}
                        </Text>
                      </TouchableOpacity>
                      <Text style={{ fontWeight: '800', color: tokens.roseText }}>
                        ₹{formatIndianCurrency(r.grandTotal)}
                      </Text>
                    </Card>
                  ))}
                </ResponsiveGrid>
                <PaginationBar
                  currentPage={pagedReturns.safePage}
                  totalItems={pagedReturns.totalItems}
                  pageSize={10}
                  onPageChange={setPage}
                  label={t('returns')}
                />
              </>
            )}
          </>
        )}

        {reportTab === 'customer_ledger' && (
          <>
            {renderSummaryGrid([
              {
                label: t('Total Customers'),
                value: String(customerLedgerSummary.totalCustomers),
                subtitle: t('Registered Khata accounts'),
                valueColor: tokens.text,
              },
              {
                label: t('Outstanding Udhaar'),
                value: `₹${formatIndianCurrency(customerLedgerSummary.totalOutstandingBalance, 2)}`,
                subtitle: t('Total market credit to collect'),
                valueColor: tokens.amberText,
                borderColor: tokens.amberBorder,
              },
              {
                label: t('Accounts with Udhaar'),
                value: String(customerLedgerSummary.customersWithDue),
                subtitle: t('Customers with pending dues'),
                valueColor: tokens.roseText,
                borderColor: tokens.roseBorder,
              },
              {
                label: t('Active in Period'),
                value: String(customerLedgerSummary.periodActiveCustomers),
                subtitle: t('Bought items in period'),
                valueColor: tokens.palette.accent,
              },
            ])}

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <HorizontalChips
                  multiple
                  allId="all"
                  options={[
                    { id: 'all', label: t('All ({{count}})', { count: customerRows.length }) },
                    { id: 'due', label: t('Due Udhaar ({{count}})', { count: customerLedgerSummary.customersWithDue }) },
                    { id: 'active', label: t('Active ({{count}})', { count: customerLedgerSummary.periodActiveCustomers }) },
                  ]}
                  selectedValues={customerStatusFilters}
                  onSelectValues={setCustomerStatusFilters}
                />
              </View>
              {onNavigateTab && (
                <ThemedButton
                  title={t('Khata →')}
                  variant="secondary"
                  compact
                  onPress={() => onNavigateTab('khata')}
                />
              )}
            </View>

            {pagedCustomers.slice.length === 0 ? (
              <EmptyState title={t('No customer ledger entries')} />
            ) : (
              <>
                <ResponsiveGrid columns={gridCols}>
                  {pagedCustomers.slice.map((c, i) => (
                    <Card key={c.id || i} style={styles.rowBetween}>
                      <View style={{ flex: 1, paddingRight: 8 }}>
                        <Text style={{ fontWeight: '700', color: tokens.text }}>{c.name}</Text>
                        <Text style={{ fontSize: 12, color: tokens.textMuted }}>
                          {c.phone || t('No phone')} • {t('{{count}} bills', { count: c.invoicesCount })}
                          {c.dueInvoicesCount > 0 ? ` (${t('{{count}} due', { count: c.dueInvoicesCount })})` : ''} •{' '}
                          {t('Net ₹{{amount}}', { amount: formatIndianCurrency(c.netBilled, 0) })}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text
                          style={{
                            fontWeight: '800',
                            color: c.balance > 0 ? tokens.roseText : tokens.emeraldText,
                          }}
                        >
                          ₹{formatIndianCurrency(Math.abs(c.balance), 0)}
                        </Text>
                        <Text style={{ fontSize: 10, color: tokens.textMuted }}>
                          {c.balance > 0 ? t('Udhaar Due') : c.balance < 0 ? t('Advance') : t('Settled')}
                        </Text>
                      </View>
                    </Card>
                  ))}
                </ResponsiveGrid>
                <PaginationBar
                  currentPage={pagedCustomers.safePage}
                  totalItems={pagedCustomers.totalItems}
                  pageSize={10}
                  onPageChange={setPage}
                  label={t('customers')}
                />
              </>
            )}
          </>
        )}
        {reportTab === 'gstr1' && (
          <Gstr1ReportPanel
            invoices={filteredPeriodInvoices}
            sellReturns={filteredReturns}
            customers={customers}
            settings={settings}
            searchQuery={searchQuery}
            rangeLabel={rangeLabel}
            onViewInvoice={onViewInvoice}
            onShowToast={onShowToast}
          />
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { padding: 12, paddingBottom: 6, gap: 8 },
  scroll: { padding: 12, paddingTop: 4, gap: 8, paddingBottom: 30 },
  kpiGrid: { gap: 8, marginBottom: 4 },
  kpiRow: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  kpiCard: { flex: 1, minWidth: 0, gap: 3 },
  kpiLabel: { fontSize: 11, fontWeight: '600' },
  kpiValue: { fontSize: 17, fontWeight: '900' },
  kpiSub: { fontSize: 10.5 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  drillRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 9,
    borderRadius: 9,
    borderWidth: 1,
  },
});
