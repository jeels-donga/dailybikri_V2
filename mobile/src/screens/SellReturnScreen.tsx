import React, { useEffect, useMemo, useState } from 'react';
import { fetchAllPages } from '../utils/fetchAllPages';
import {
  FlatList,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Customer, InventoryUnit, Invoice, Product, SellReturn, SellReturnItem, UnitSnapshot } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { getVariantUnitCost } from '../utils/analytics';
import { formatDisplayDate, formatIndianCurrency, getTodayStr, paginate } from '../utils/formatters';
import { normalizeTrackingType } from '../utils/unitTracking';
import {
  Badge,
  Card,
  ConfirmDialog,
  DatePickerField,
  DateRangeFilterBar,
  EmptyState,
  HorizontalChips,
  KeyboardAwareScrollView,
  KeyboardModalOverlay,
  LabeledInput,
  ModalHeader,
  MultiSelectFilterField,
  PaginationBar,
  ThemedButton,
} from '../components/UIPrimitives';
import {
  SHORT_DATE_RANGE_PRESETS,
  isDateInFilterRange,
  matchesMultiFilter,
} from '../utils/filterUtils';
import { isRegisteredCustomerId, sanitizeCustomerName } from '../utils/invoiceAutomation';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId } from '../utils/liveSync';
import { SkeletonUnitChips } from '../components/Skeleton';

interface SellReturnRow extends SellReturnItem {
  rowKey?: string;
  availableUnits?: UnitSnapshot[];
  unitsLoading?: boolean;
}

const RETURN_REASONS = [
  'Customer Return',
  'Damaged / Defective Item',
  'Wrong Item Delivered',
  'Expired / Near Expiry',
  'Other',
];

export interface SellReturnScreenProps {
  invoices: Invoice[];
  products?: Product[];
  customers?: Customer[];
  initialInvoice?: Invoice | null;
  onClearInitialInvoice?: () => void;
  onReturnCreated: React.Dispatch<React.SetStateAction<Invoice | null>>;
  onRefreshData: () => Promise<void>;
  onPreviewReturn: (retDoc: Invoice) => void;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export default function SellReturnScreen({
  invoices,
  products = [],
  customers = [],
  initialInvoice,
  onClearInitialInvoice,
  onReturnCreated,
  onRefreshData,
  onPreviewReturn,
  onShowToast,
}: SellReturnScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain, runOptimisticLocal } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);
  const [returnsList, setReturnsList] = useState<SellReturn[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [dateRange, setDateRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [refundModeFilters, setRefundModeFilters] = useState<string[]>([]);
  const [reasonFilters, setReasonFilters] = useState<string[]>([]);
  const [historyPage, setHistoryPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  // New return modal
  const [createOpen, setCreateOpen] = useState(false);
  const [manualMode, setManualMode] = useState(false);
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [returnDate, setReturnDate] = useState(getTodayStr());
  const [isInterState, setIsInterState] = useState(false);
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [custPickerOpen, setCustPickerOpen] = useState(false);
  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [returnItems, setReturnItems] = useState<SellReturnRow[]>([]);
  const [refundMode, setRefundMode] = useState('Cash');
  const [adjustKhata, setAdjustKhata] = useState(true);
  const [reason, setReason] = useState('Customer Return');
  const [customReason, setCustomReason] = useState('');
  const [remarks, setRemarks] = useState('');
  const [saving, setSaving] = useState(false);

  const [deletingReturn, setDeletingReturn] = useState<SellReturn | null>(null);
  const [delBusy, setDelBusy] = useState(false);

  const loadReturns = async () => {
    try {
      const { res, data } = await apiFetch<{ success?: boolean; returns?: SellReturn[] }>(
        '/api/sell-returns'
      );
      if (res.ok && Array.isArray(data.returns)) {
        setReturnsList(data.returns);
      }
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('Could not load sell returns.'));
    }
  };

  useEffect(() => {
    loadReturns();
  }, []);

  useEffect(() => {
    if (initialInvoice) {
      initReturnFromInvoice(initialInvoice);
      onClearInitialInvoice?.();
    }
  }, [initialInvoice]);

  const initReturnFromInvoice = (inv: Invoice) => {
    setManualMode(false);
    setSelectedInvoice(inv);
    setReturnDate(getTodayStr());
    setIsInterState(Number(inv.igst) > 0);
    setCustomerId(isRegisteredCustomerId(inv.customer?.id) ? inv.customer!.id : '');
    setCustomerName(sanitizeCustomerName(inv.customer?.name));
    setCustomerPhone(inv.customer?.phone || '');
    // Calculate previously returned quantity per line from existing returnsList
    const prevReturnsForInv = returnsList.filter(
      (r) => r.originalInvoiceId === inv.id || r.originalInvoiceNumber === inv.invoiceNumber
    );
    const returnedUnitIds = new Set<string>();
    prevReturnsForInv.forEach((r) => {
      (r.items || []).forEach((ri) => {
        (ri.unitIds || []).forEach((uid) => returnedUnitIds.add(String(uid)));
      });
    });

    const mapped: SellReturnRow[] = (inv.items || []).map((it, idx) => {
      const prevQty = prevReturnsForInv.reduce((sum, r) => {
        const match = (r.items || []).find(
          (ri) =>
            (it.id && ri.id === it.id && (ri.variantId || '') === (it.variantId || '')) ||
            ri.name === it.name
        );
        return sum + (match ? Number(match.quantity) || 0 : 0);
      }, 0);
      const soldQty = Number(it.quantity) || 1;
      const prodMatch = products.find((p) => String(p.id || p._id) === String(it.id || ''));
      const tType = normalizeTrackingType(it.trackingType || prodMatch?.trackingType || 'none');
      const availUnits = (Array.isArray(it.unitSnapshots) ? it.unitSnapshots : []).filter(
        (u) => u?.unitId && !returnedUnitIds.has(String(u.unitId))
      );
      return {
        rowKey: `${it.id || 'item'}_${it.variantId || ''}_${idx}_${Date.now()}`,
        id: it.id,
        variantId: it.variantId,
        variantTitle: it.variantTitle,
        name: it.name,
        hsnCode: it.hsnCode || '',
        trackingType: tType,
        unitIds: [],
        unitSnapshots: [],
        availableUnits: availUnits,
        soldQty,
        previousReturn: prevQty,
        quantity: 0,
        price: Number(it.price) || 0,
        discount: Number(it.discount) || 0,
        costPrice: Number(it.costPrice) || 0,
        gstRate: Number(it.gstRate) || 0,
        isTaxInclusive: it.isTaxInclusive !== false,
        taxAmount: 0,
        total: 0,
      };
    });
    setReturnItems(mapped);
    const hasDue = (Number(inv.dueAmount) > 0 || inv.paymentMode === 'Udhaar') && isRegisteredCustomerId(inv.customer?.id);
    setRefundMode(hasDue ? 'Credit Note' : 'Cash');
    setAdjustKhata(isRegisteredCustomerId(inv.customer?.id));
    setReason('Customer Return');
    setCustomReason('');
    setRemarks('');
    setCreateOpen(true);
  };

  const initManualReturn = () => {
    setSelectedInvoice(null);
    setManualMode(true);
    setReturnDate(getTodayStr());
    setIsInterState(false);
    setCustomerId('');
    setCustomerName('');
    setCustomerPhone('');
    setReturnItems([]);
    setRefundMode('Cash');
    setAdjustKhata(true);
    setReason('Customer Return');
    setCustomReason('');
    setRemarks('');
    setCreateOpen(true);
  };

  const addCatalogProductToReturn = async (prod: Product, variantIdx?: number) => {
    const v = variantIdx !== undefined ? prod.variants?.[variantIdx] : undefined;
    const isInc = prod.isTaxInclusive !== false && prod.taxType !== 'exclusive';
    const tType = normalizeTrackingType(prod.trackingType);
    const isTracked = tType === 'imei' || tType === 'serial';
    const rowKey = `${prod.id || 'm'}_${v?.id || ''}_${Date.now()}`;
    setReturnItems((prev) => [
      ...prev,
      {
        rowKey,
        id: prod.id,
        variantId: v?.id,
        variantTitle: v?.title,
        name: v ? `${prod.name} (${v.title})` : prod.name,
        hsnCode: prod.hsnCode || '',
        trackingType: tType,
        unitIds: [],
        unitSnapshots: [],
        availableUnits: [],
        unitsLoading: isTracked,
        soldQty: 9999,
        previousReturn: 0,
        quantity: isTracked ? 0 : 1,
        price: v ? Number(v.sellingPrice) : Number(prod.sellingPrice),
        discount: 0,
        costPrice: getVariantUnitCost(v, prod),
        gstRate: Number(prod.gstRate) || 0,
        isTaxInclusive: isInc,
        taxAmount: 0,
        total: 0,
      },
    ]);
    setProductPickerOpen(false);
    if (isTracked && prod.id) {
      try {
        const params = new URLSearchParams({
          productId: String(prod.id),
          status: 'sold',
        });
        if (v?.id) params.set('variantId', String(v.id));
        const { res, data } = await fetchAllPages<{ success?: boolean; units?: InventoryUnit[] }>(
          `/api/inventory-units?${params.toString()}`,
          'units'
        );
        const avail: UnitSnapshot[] =
          res.ok && data.success && Array.isArray(data.units)
            ? data.units.map((u) => ({
                unitId: String(u.id || u._id),
                serialNumber: u.serialNumber,
                imei2: u.imei2 || '',
                srNo: u.srNo || '',
                condition: u.condition || 'new',
                grade: u.grade || '',
                warrantyMonths: Number(u.warrantyMonths) || 0,
                costPrice: Number(u.totalCost || u.purchaseCost || 0),
              }))
            : [];
        setReturnItems((prev) =>
          prev.map((row) => (row.rowKey === rowKey ? { ...row, availableUnits: avail, unitsLoading: false } : row))
        );
      } catch {
        setReturnItems((prev) =>
          prev.map((row) => (row.rowKey === rowKey ? { ...row, unitsLoading: false } : row))
        );
      }
    }
  };

  const toggleReturnUnitOnRow = (rowIdx: number, unitSnap: UnitSnapshot, maxQtyLimit: number) => {
    const uid = String(unitSnap?.unitId || '');
    if (!uid) return;
    setReturnItems((prev) =>
      prev.map((row, idx) => {
        if (idx !== rowIdx) return row;
        const current = Array.isArray(row.unitIds) ? row.unitIds : [];
        const exists = current.includes(uid);
        if (!exists && current.length >= maxQtyLimit) return row;
        const nextIds = exists ? current.filter((id) => id !== uid) : [...current, uid];
        const map = new Map((row.availableUnits || []).map((u) => [String(u.unitId), u]));
        const nextSnaps = nextIds.map((id) => map.get(id)).filter(Boolean) as UnitSnapshot[];
        const avgCost =
          nextSnaps.length > 0
            ? Math.round((nextSnaps.reduce((s, u) => s + (Number(u.costPrice) || 0), 0) / nextSnaps.length) * 100) / 100
            : row.costPrice;
        return {
          ...row,
          unitIds: nextIds,
          unitSnapshots: nextSnaps,
          quantity: nextIds.length,
          costPrice: avgCost,
        };
      })
    );
  };

  const addCustomReturnRow = () => {
    setReturnItems((prev) => [
      ...prev,
      {
        name: 'Custom Returned Item',
        hsnCode: '',
        soldQty: 9999,
        previousReturn: 0,
        quantity: 1,
        price: 0,
        discount: 0,
        costPrice: 0,
        gstRate: 0,
        isTaxInclusive: true,
        taxAmount: 0,
        total: 0,
      },
    ]);
  };

  const reasonFilterOptions = useMemo(() => {
    const reasons = new Set(RETURN_REASONS);
    returnsList.forEach((r) => {
      if (r.reason) reasons.add(r.reason);
    });
    return Array.from(reasons).map((rs) => ({ id: rs, label: t(rs) }));
  }, [returnsList, t]);

  const filteredReturns = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return returnsList.filter((r) => {
      if (!isDateInFilterRange(r.date || r.createdAt, dateRange, customStartDate, customEndDate)) {
        return false;
      }
      if (!matchesMultiFilter(refundModeFilters, r.refundMode || 'Cash')) return false;
      if (!matchesMultiFilter(reasonFilters, r.reason || 'Other')) return false;
      if (!q) return true;
      return (
        r.returnNumber?.toLowerCase().includes(q) ||
        r.originalInvoiceNumber?.toLowerCase().includes(q) ||
        r.customer?.name?.toLowerCase().includes(q)
      );
    });
  }, [returnsList, searchQuery, dateRange, customStartDate, customEndDate, refundModeFilters, reasonFilters]);

  const pagedReturns = useMemo(
    () => paginate(filteredReturns, historyPage, 10),
    [filteredReturns, historyPage]
  );

  const returnSummary = useMemo(() => {
    let subTotal = 0;
    let taxTotal = 0;
    let grandTotal = 0;

    const activeItems = returnItems
      .filter((it) => (Number(it.quantity) || 0) > 0 && it.name?.trim())
      .map((it) => {
        const qty = Number(it.quantity) || 0;
        const gross = (Number(it.price) || 0) * qty;
        const gst = Number(it.gstRate) || 0;
        let taxable = gross;
        let tax = 0;
        let rowTotal = gross;
        if (gst > 0) {
          if (it.isTaxInclusive) {
            taxable = gross / (1 + gst / 100);
            tax = gross - taxable;
            rowTotal = gross;
          } else {
            taxable = gross;
            tax = (gross * gst) / 100;
            rowTotal = gross + tax;
          }
        }
        subTotal += taxable;
        taxTotal += tax;
        grandTotal += rowTotal;
        const { availableUnits: _a, unitsLoading: _l, rowKey: _k, ...cleanItem } = it;
        return {
          ...cleanItem,
          taxAmount: Math.round(tax * 100) / 100,
          total: Math.round(gross * 100) / 100,
        };
      });

    return {
      activeItems,
      subTotal: Math.round(subTotal * 100) / 100,
      taxTotal: Math.round(taxTotal * 100) / 100,
      cgst: isInterState ? 0 : Math.round((taxTotal / 2) * 100) / 100,
      sgst: isInterState ? 0 : Math.round((taxTotal / 2) * 100) / 100,
      igst: isInterState ? Math.round(taxTotal * 100) / 100 : 0,
      isInterState,
      grandTotal: Math.round(grandTotal * 100) / 100,
    };
  }, [returnItems, isInterState]);

  const toCreditNoteDoc = (sr: SellReturn): Invoice => ({
    id: sr.id,
    invoiceNumber: sr.returnNumber,
    date: sr.date,
    customer: sr.customer,
    items: sr.items,
    subTotal: sr.subTotal,
    taxTotal: sr.taxTotal,
    cgst: sr.cgst,
    sgst: sr.sgst,
    igst: sr.igst,
    discount: sr.discount || 0,
    grandTotal: sr.grandTotal,
    paymentMode: sr.refundMode,
    paidAmount: sr.grandTotal,
    dueAmount: 0,
    documentTitle: 'CREDIT NOTE / SELL RETURN',
    isReturn: true,
  });

  const handleSaveReturn = async () => {
    if ((!selectedInvoice && !manualMode) || returnSummary.activeItems.length === 0) {
      onShowToast('error', t('Add at least 1 item with return quantity > 0.'));
      return;
    }

    const finalReason = reason === 'Other' ? (customReason.trim() || 'Other') : reason;
    const tempId = createOptimisticId('sret');
    const bodyPayload = {
      date: returnDate || getTodayStr(),
      originalInvoiceId: selectedInvoice?.id || '',
      originalInvoiceNumber: selectedInvoice?.invoiceNumber || '',
      customer: {
        id: isRegisteredCustomerId(customerId) ? customerId : '',
        name: sanitizeCustomerName(customerName),
        phone: customerPhone.trim(),
      },
      items: returnSummary.activeItems,
      subTotal: returnSummary.subTotal,
      taxTotal: returnSummary.taxTotal,
      cgst: returnSummary.cgst,
      sgst: returnSummary.sgst,
      igst: returnSummary.igst,
      isInterState: returnSummary.isInterState,
      grandTotal: returnSummary.grandTotal,
      refundMode,
      adjustKhata: refundMode === 'Credit Note' && adjustKhata,
      reason: finalReason,
      notes: remarks.trim(),
    };
    const tempReturn: SellReturn & { _optimistic?: boolean } = {
      ...bodyPayload,
      id: tempId,
      _id: tempId,
      returnNumber: 'PENDING',
      _optimistic: true,
    };

    setCreateOpen(false);
    onReturnCreated(toCreditNoteDoc(tempReturn));

    const requestPromise = apiFetch<{
      success?: boolean;
      sellReturn?: SellReturn;
      message?: string;
    }>('/api/sell-returns', {
      method: 'POST',
      silent: true,
      body: JSON.stringify(bodyPayload),
    });

    runOptimisticLocal<SellReturn, { success?: boolean; sellReturn?: SellReturn }>({
      currentList: returnsList,
      setList: setReturnsList,
      actions: {
        type: 'create',
        tempItem: tempReturn,
        resolveServerItem: (d) => d?.sellReturn,
      },
      silentGlobalError: true,
      request: () => requestPromise,
    });

    const domainActions: Parameters<typeof runOptimisticDomain>[0]['actions'] = [
      {
        type: 'create',
        domain: 'sellReturns',
        tempItem: tempReturn,
        resolveServerItem: (d: { sellReturn?: SellReturn }) => d?.sellReturn,
      },
      {
        type: 'stockDelta',
        domain: 'products',
        items: returnSummary.activeItems,
        direction: 1,
      },
      ...(bodyPayload.adjustKhata &&
      isRegisteredCustomerId(bodyPayload.customer.id) &&
      returnSummary.grandTotal > 0
        ? [
            {
              type: 'balanceDelta' as const,
              domain: 'customers' as const,
              targetId: String(bodyPayload.customer.id),
              delta: -returnSummary.grandTotal,
            },
          ]
        : []),
    ];

    runOptimisticDomain({
      actions: domainActions,
      scope: ['sellReturns', 'products', 'customers', 'invoices'],
      errorMessage: t('Return save failed.'),
      request: () => requestPromise,
      onCommit: (data) => {
        if (data?.sellReturn) {
          onReturnCreated((prev) =>
            prev && getEntityId(prev) === tempId ? toCreditNoteDoc(data.sellReturn!) : prev
          );
        }
      },
      onRollback: () => {
        onReturnCreated((prev) => (prev && getEntityId(prev) === tempId ? null : prev));
      },
    });
  };

  const handleDeleteReturn = async () => {
    if (!deletingReturn) return;
    setDelBusy(true);
    try {
      const { res, data } = await apiFetch<{ success?: boolean; message?: string }>(
        `/api/sell-returns/${deletingReturn.id}`,
        { method: 'DELETE' }
      );
      if (!res.ok || !data.success) {
        onShowToast('error', data.message || t('Delete failed.'));
        return;
      }
      setReturnsList((prev) => prev.filter((r) => r.id !== deletingReturn.id));
      setDeletingReturn(null);
      await onRefreshData();
      onShowToast('success', t('Deleted {{number}}', { number: deletingReturn.returnNumber }));
    } finally {
      setDelBusy(false);
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <View style={[styles.top, centeredContentStyle(r), { paddingHorizontal: r.paddingX }]}>
        <ThemedButton
          title={t('+ Process Sell Return')}
          icon="return-down-back-outline"
          onPress={() => {
            setSelectedInvoice(null);
            setManualMode(false);
            setReturnItems([]);
            setInvoiceSearch('');
            setCreateOpen(true);
          }}
        />
        <LabeledInput
          value={searchQuery}
          onChangeText={(q) => {
            setSearchQuery(q);
            setHistoryPage(1);
          }}
          leftIcon="search-outline"
          placeholder={t('Search SR #, Invoice #, or Customer...')}
        />
        <DateRangeFilterBar
          range={dateRange}
          onRangeChange={(v) => {
            setDateRange(v);
            setHistoryPage(1);
          }}
          customStartDate={customStartDate}
          onCustomStartChange={(v) => {
            setCustomStartDate(v);
            setHistoryPage(1);
          }}
          customEndDate={customEndDate}
          onCustomEndChange={(v) => {
            setCustomEndDate(v);
            setHistoryPage(1);
          }}
          presets={SHORT_DATE_RANGE_PRESETS}
        />
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <View style={{ flex: 1, minWidth: 145 }}>
            <MultiSelectFilterField
              label={t('Refund Mode')}
              allLabel={t('All Modes')}
              selected={refundModeFilters}
              onChange={(v) => {
                setRefundModeFilters(v);
                setHistoryPage(1);
              }}
              options={[
                { id: 'Cash', label: t('Cash') },
                { id: 'UPI', label: t('UPI') },
                { id: 'Credit Note', label: t('Credit Note') },
                { id: 'Bank Transfer', label: t('Bank Transfer') },
              ]}
            />
          </View>
          <View style={{ flex: 1, minWidth: 145 }}>
            <MultiSelectFilterField
              label={t('Reason')}
              allLabel={t('All Reasons')}
              selected={reasonFilters}
              onChange={(v) => {
                setReasonFilters(v);
                setHistoryPage(1);
              }}
              options={reasonFilterOptions}
            />
          </View>
        </View>
      </View>

      <FlatList
        key={`sr-${cardCols}`}
        numColumns={cardCols}
        data={pagedReturns.slice}
        keyExtractor={(r) => r.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        columnWrapperStyle={cardCols > 1 ? { gap: 10 } : undefined}
        contentContainerStyle={[
          { padding: 12, paddingTop: 4, gap: 10, paddingBottom: 24 },
          centeredContentStyle(r),
          { paddingHorizontal: r.paddingX },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await loadReturns();
              setRefreshing(false);
            }}
          />
        }
        ListEmptyComponent={
          <EmptyState
            icon="return-down-back-outline"
            title={t('No sell returns recorded')}
            subtitle={t('Tap + Process Sell Return or select Return on any invoice')}
          />
        }
        renderItem={({ item }) => (
          <View style={{ flex: 1, maxWidth: cardCols > 1 ? `${100 / cardCols}%` : '100%', minWidth: 0 }}>
            <Card style={{ gap: 8, height: cardCols > 1 ? '100%' : undefined }}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text style={[styles.srNo, { color: tokens.text }]}>{item.returnNumber}</Text>
                  <Text style={[styles.meta, { color: tokens.textMuted }]}>
                    {formatDisplayDate(item.date)} •{' '}
                    {t('Against {{invoice}}', { invoice: item.originalInvoiceNumber || '-' })}
                    {sanitizeCustomerName(item.customer?.name) ? ` • ${sanitizeCustomerName(item.customer?.name)}` : ''}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Text style={[styles.amt, { color: tokens.roseText }]}>
                    ₹{formatIndianCurrency(item.grandTotal)}
                  </Text>
                  <Badge label={t(item.refundMode)} tone="amber" />
                </View>
              </View>
              <View style={[styles.actions, { borderTopColor: tokens.border, flexWrap: 'wrap' }]}>
                <ThemedButton
                  title={t('Credit Note')}
                  variant="secondary"
                  compact
                  onPress={() => onPreviewReturn(toCreditNoteDoc(item))}
                />
                <ThemedButton
                  title={t('Delete')}
                  variant="danger"
                  compact
                  onPress={() => setDeletingReturn(item)}
                />
              </View>
            </Card>
          </View>
        )}
        ListFooterComponent={
          <PaginationBar
            currentPage={pagedReturns.safePage}
            totalItems={pagedReturns.totalItems}
            pageSize={10}
            onPageChange={setHistoryPage}
            label={t('returns')}
          />
        }
        showsVerticalScrollIndicator={false}
      />

      {/* Process Sell Return Modal */}
      <Modal
        visible={createOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setCreateOpen(false)}
      >
        <KeyboardModalOverlay style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              r.modalCardStyle(true),
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <ModalHeader
              title={
                selectedInvoice
                  ? t('Return for {{invoice}}', { invoice: selectedInvoice.invoiceNumber })
                  : manualMode
                  ? t('Manual Sell Return (Direct)')
                  : t('Select Original Invoice or Direct')
              }
              subtitle={
                selectedInvoice
                  ? selectedInvoice.customer?.name
                  : manualMode
                  ? customerName
                  : t('Pick an invoice or start a manual product return')
              }
              onClose={() => setCreateOpen(false)}
            />
            {!selectedInvoice && !manualMode ? (
              <View style={{ padding: 12, gap: 8, flexShrink: 1 }}>
                <ThemedButton
                  title={t('+ Start Manual Return (Without Invoice)')}
                  variant="amber"
                  icon="add-circle-outline"
                  compact
                  onPress={initManualReturn}
                />
                <LabeledInput
                  value={invoiceSearch}
                  onChangeText={setInvoiceSearch}
                  placeholder={t('Search invoice # or customer...')}
                  leftIcon="search-outline"
                />
                <ScrollView
                  style={{ maxHeight: 330, flexShrink: 1 }}
                  contentContainerStyle={{ gap: 6 }}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                >
                  {invoices
                    .filter((i) => {
                      const q = invoiceSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        i.invoiceNumber?.toLowerCase().includes(q) ||
                        i.customer?.name?.toLowerCase().includes(q)
                      );
                    })
                    .slice(0, 30)
                    .map((inv) => (
                      <TouchableOpacity
                        key={inv.id}
                        onPress={() => initReturnFromInvoice(inv)}
                        style={[
                          styles.pickInv,
                          { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                        ]}
                      >
                        <Text style={{ fontWeight: '700', color: tokens.text }}>
                          {inv.invoiceNumber}{sanitizeCustomerName(inv.customer?.name) ? ` • ${sanitizeCustomerName(inv.customer?.name)}` : ''}
                        </Text>
                        <Text style={{ fontSize: 12, color: tokens.textMuted }}>
                          {t('₹{{amount}} • {{count}} items', {
                            amount: Number(inv.grandTotal).toFixed(2),
                            count: inv.items?.length || 0,
                          })}
                        </Text>
                      </TouchableOpacity>
                    ))}
                </ScrollView>
              </View>
            ) : (
              <KeyboardAwareScrollView
                style={{ maxHeight: 500, flexShrink: 1 }}
                contentContainerStyle={{ padding: 14, gap: 10 }}
              >
                {manualMode && (
                  <ThemedButton
                    title={customerName ? t('Customer: {{name}}', { name: customerName }) : t('Select Customer')}
                    variant="secondary"
                    icon="person-outline"
                    compact
                    onPress={() => setCustPickerOpen(true)}
                  />
                )}

                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <DatePickerField
                      label={t('Return Date')}
                      value={returnDate}
                      onChange={setReturnDate}
                      compact
                    />
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={{ fontSize: 11, fontWeight: '600', color: tokens.textSecondary }}>
                      {t('IGST (Inter-State)')}
                    </Text>
                    <Switch value={isInterState} onValueChange={setIsInterState} />
                  </View>
                </View>

                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <ThemedButton
                    title={t('+ Add Product')}
                    compact
                    onPress={() => setProductPickerOpen(true)}
                    style={{ flex: 1 }}
                  />
                  <ThemedButton
                    title={t('+ Custom Item')}
                    variant="secondary"
                    compact
                    onPress={addCustomReturnRow}
                    style={{ flex: 1 }}
                  />
                </View>

                {returnItems.map((it, idx) => {
                  const hasLimit = Boolean(selectedInvoice) && (it.soldQty || 0) < 9000;
                  const maxQty = hasLimit
                    ? Math.max(0, (it.soldQty || 0) - (it.previousReturn || 0))
                    : 9999;
                  return (
                    <View
                      key={`${idx}_${it.name}`}
                      style={[
                        styles.pickInv,
                        { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                      ]}
                    >
                      <View style={styles.rowBetween}>
                        <Text style={{ fontWeight: '700', color: tokens.text, flex: 1 }}>
                          {it.name}
                        </Text>
                        <TouchableOpacity
                          onPress={() =>
                            setReturnItems((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          <Text style={{ fontSize: 11.5, fontWeight: '700', color: tokens.roseText }}>
                            {t('Remove')}
                          </Text>
                        </TouchableOpacity>
                      </View>
                      {hasLimit ? (
                        <Text style={{ fontSize: 11.5, color: tokens.textMuted }}>
                          {t('Sold: {{sold}} • Prev Returned: {{prev}} • Max: {{max}}', {
                            sold: it.soldQty,
                            prev: it.previousReturn || 0,
                            max: maxQty,
                          })}
                        </Text>
                      ) : (
                        <LabeledInput
                          label={t('Item Name')}
                          value={it.name}
                          onChangeText={(v) =>
                            setReturnItems((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, name: v } : x))
                            )
                          }
                        />
                      )}
                      <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}>
                        <View style={{ flex: 1 }}>
                          <LabeledInput
                            label={t('Rate (₹)')}
                            keyboardType="numeric"
                            value={String(it.price)}
                            onChangeText={(v) =>
                              setReturnItems((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, price: Number(v) || 0 } : x
                                )
                              )
                            }
                          />
                        </View>
                        <View style={{ flex: 0.8 }}>
                          <LabeledInput
                            label={t('GST %')}
                            keyboardType="numeric"
                            value={String(it.gstRate || 0)}
                            onChangeText={(v) =>
                              setReturnItems((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, gstRate: Number(v) || 0 } : x
                                )
                              )
                            }
                          />
                        </View>
                        <View style={{ justifyContent: 'flex-end', paddingBottom: 4 }}>
                          <TouchableOpacity
                            onPress={() =>
                              setReturnItems((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, isTaxInclusive: !x.isTaxInclusive } : x
                                )
                              )
                            }
                          >
                            <Badge
                              label={it.isTaxInclusive ? t('Inc') : t('Exc')}
                              tone={it.isTaxInclusive ? 'purple' : 'blue'}
                            />
                          </TouchableOpacity>
                        </View>
                      </View>
                      <View style={styles.stepRow}>
                        <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.text }}>
                          {t('Return Qty:')}
                        </Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                          {normalizeTrackingType(it.trackingType) !== 'none' ? (
                            <Text style={{ fontSize: 15, fontWeight: '800', color: tokens.text }}>
                              {it.quantity}
                            </Text>
                          ) : (
                            <>
                              <ThemedButton
                                title="-"
                                variant="secondary"
                                compact
                                onPress={() =>
                                  setReturnItems((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, quantity: Math.max(0, x.quantity - 1) } : x
                                    )
                                  )
                                }
                              />
                              <Text style={{ fontSize: 15, fontWeight: '800', color: tokens.text }}>
                                {it.quantity}
                              </Text>
                              <ThemedButton
                                title="+"
                                variant="secondary"
                                compact
                                onPress={() =>
                                  setReturnItems((prev) =>
                                    prev.map((x, i) =>
                                      i === idx
                                        ? { ...x, quantity: Math.min(maxQty, x.quantity + 1) }
                                        : x
                                    )
                                  )
                                }
                              />
                            </>
                          )}
                        </View>
                      </View>
                      {normalizeTrackingType(it.trackingType) !== 'none' && (
                        <View style={{ gap: 6, marginTop: 6 }}>
                          <Text style={{ fontSize: 11.5, fontWeight: '700', color: tokens.textSecondary }}>
                            {it.trackingType === 'imei'
                              ? t('Select Sold IMEIs to Restock')
                              : (it.trackingType === 'dual_serial' ? t('Select Sold AC Units to Restock') : t('Select Sold Serials to Restock'))}{' '}
                            ({(it.unitIds || []).length})
                          </Text>
                          {it.unitsLoading ? (
                            <SkeletonUnitChips count={4} />
                          ) : (it.availableUnits || []).length === 0 ? (
                            <Text style={{ fontSize: 11, color: tokens.roseText }}>{t('No eligible sold units left to return.')}</Text>
                          ) : (
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                              {(it.availableUnits || []).map((u) => {
                                const checked = (it.unitIds || []).includes(String(u.unitId));
                                return (
                                  <TouchableOpacity
                                    key={u.unitId}
                                    onPress={() => toggleReturnUnitOnRow(idx, u, maxQty)}
                                    style={{
                                      paddingHorizontal: 8,
                                      paddingVertical: 5,
                                      borderRadius: 7,
                                      borderWidth: 1,
                                      borderColor: checked ? tokens.palette.accent : tokens.border,
                                      backgroundColor: checked ? tokens.palette.accent : tokens.card,
                                    }}
                                  >
                                    <Text style={{ fontSize: 11, fontWeight: '700', color: checked ? '#fff' : tokens.text }}>
                                      {it.trackingType === 'dual_serial' && u.imei2 ? `In:${u.serialNumber} / Out:${u.imei2}` : `${u.serialNumber}${u.imei2 ? `/${u.imei2}` : ''}${u.srNo ? ` (${u.srNo})` : ''}`}
                                    </Text>
                                  </TouchableOpacity>
                                );
                              })}
                            </View>
                          )}
                        </View>
                      )}
                    </View>
                  );
                })}

                <HorizontalChips
                  options={['Cash', 'UPI', 'Card', 'Credit Note'].map((m) => ({
                    id: m,
                    label: m,
                  }))}
                  selected={refundMode}
                  onSelect={setRefundMode}
                />

                {isRegisteredCustomerId(customerId) && refundMode === 'Credit Note' && (
                  <View style={styles.switchRow}>
                    <Text style={{ fontSize: 13, fontWeight: '600', color: tokens.text }}>
                      {t('Adjust Customer Khata Balance')}
                    </Text>
                    <Switch value={adjustKhata} onValueChange={setAdjustKhata} />
                  </View>
                )}

                <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.textSecondary }}>
                  {t('Return Reason')}
                </Text>
                <HorizontalChips
                  options={RETURN_REASONS.map((r) => ({ id: r, label: r }))}
                  selected={reason}
                  onSelect={setReason}
                />
                {reason === 'Other' && (
                  <LabeledInput
                    label={t('Specify Custom Reason')}
                    value={customReason}
                    onChangeText={setCustomReason}
                  />
                )}
                <LabeledInput label={t('Remarks (Optional)')} value={remarks} onChangeText={setRemarks} />

                <Text style={{ fontSize: 16, fontWeight: '800', color: tokens.roseText }}>
                  {t('Refund Total: ₹{{amount}}', {
                    amount: formatIndianCurrency(returnSummary.grandTotal),
                  })}
                </Text>

                <ThemedButton
                  title={t('Save Sell Return')}
                  variant="danger"
                  loading={saving}
                  onPress={handleSaveReturn}
                />
              </KeyboardAwareScrollView>
            )}
          </View>
        </KeyboardModalOverlay>
      </Modal>

      {/* Manual Return Product Catalog Picker */}
      <Modal
        visible={productPickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setProductPickerOpen(false)}
      >
        <KeyboardModalOverlay style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              r.modalCardStyle(true),
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <ModalHeader title={t('Pick Product to Return')} onClose={() => setProductPickerOpen(false)} />
            <View style={{ padding: 12, gap: 8, flexShrink: 1 }}>
              <LabeledInput
                value={productSearch}
                onChangeText={setProductSearch}
                placeholder={t('Search product...')}
                leftIcon="search-outline"
              />
              <ScrollView style={{ maxHeight: 330 }} contentContainerStyle={{ gap: 6 }} showsVerticalScrollIndicator={false}>
                {products
                  .filter(
                    (p) =>
                      !productSearch.trim() ||
                      p.name?.toLowerCase().includes(productSearch.trim().toLowerCase())
                  )
                  .slice(0, 40)
                  .map((p) =>
                    p.hasVariants && p.variants?.length ? (
                      p.variants
                        .filter((v) => v.isActive !== false)
                        .map((v) => {
                          const realIdx = (p.variants || []).findIndex((ov) => ov.id === v.id);
                          return (
                        <TouchableOpacity
                          key={`${p.id}_${v.id}`}
                          onPress={() => addCatalogProductToReturn(p, realIdx >= 0 ? realIdx : undefined)}
                          style={[
                            styles.pickInv,
                            { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                          ]}
                        >
                          <Text style={{ fontWeight: '700', color: tokens.text }}>
                            {p.name} ({v.title})
                          </Text>
                          <Text style={{ fontSize: 12, color: tokens.textMuted }}>
                            ₹{Number(v.sellingPrice).toFixed(2)}
                          </Text>
                        </TouchableOpacity>
                          );
                        })
                    ) : (
                      <TouchableOpacity
                        key={p.id}
                        onPress={() => addCatalogProductToReturn(p)}
                        style={[
                          styles.pickInv,
                          { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                        ]}
                      >
                        <Text style={{ fontWeight: '700', color: tokens.text }}>{p.name}</Text>
                        <Text style={{ fontSize: 12, color: tokens.textMuted }}>
                          ₹{Number(p.sellingPrice).toFixed(2)}
                        </Text>
                      </TouchableOpacity>
                    )
                  )}
              </ScrollView>
            </View>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      {/* Manual Return Customer Picker */}
      <Modal
        visible={custPickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setCustPickerOpen(false)}
      >
        <KeyboardModalOverlay style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              r.modalCardStyle(false),
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <ModalHeader title={t('Select Return Customer')} onClose={() => setCustPickerOpen(false)} />
            <ScrollView style={{ maxHeight: 340 }} contentContainerStyle={{ padding: 12, gap: 6 }} showsVerticalScrollIndicator={false}>
              <TouchableOpacity
                onPress={() => {
                  setCustomerId('');
                  setCustomerName('');
                  setCustomerPhone('');
                  setCustPickerOpen(false);
                }}
                style={[
                  styles.pickInv,
                  { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                ]}
              >
                <Text style={{ fontWeight: '700', color: tokens.text }}>{t('Clear')}</Text>
              </TouchableOpacity>
              {customers.map((c) => (
                <TouchableOpacity
                  key={c.id}
                  onPress={() => {
                    setCustomerId(c.id || c._id || '');
                    setCustomerName(c.name);
                    setCustomerPhone(c.phone || '');
                    setCustPickerOpen(false);
                  }}
                  style={[
                    styles.pickInv,
                    { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
                  ]}
                >
                  <Text style={{ fontWeight: '700', color: tokens.text }}>{c.name}</Text>
                  <Text style={{ fontSize: 11.5, color: tokens.textMuted }}>{c.phone}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      <ConfirmDialog
        visible={Boolean(deletingReturn)}
        title={t('Delete Sell Return?')}
        message={t('Deleting {{number}} reverses restored stock & Khata credits.', {
          number: deletingReturn?.returnNumber || '',
        })}
        confirmLabel={t('Delete Return')}
        loading={delBusy}
        onCancel={() => setDeletingReturn(null)}
        onConfirm={handleDeleteReturn}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  top: { padding: 12, paddingBottom: 6, gap: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  srNo: { fontSize: 14.5, fontWeight: '800' },
  meta: { fontSize: 11.5, marginTop: 2 },
  amt: { fontSize: 15, fontWeight: '800' },
  actions: { flexDirection: 'row', gap: 8, paddingTop: 8, borderTopWidth: 1 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.58)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: { borderRadius: 16, borderWidth: 1, overflow: 'hidden', maxHeight: '100%', flexShrink: 1 },
  pickInv: { padding: 12, borderRadius: 10, borderWidth: 1, gap: 4 },
  stepRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});
