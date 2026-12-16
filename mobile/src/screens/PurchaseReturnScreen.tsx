import React, { useEffect, useMemo, useState } from 'react';
import { fetchAllPages } from '../utils/fetchAllPages';
import {
  FlatList,
  Modal,
  RefreshControl,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { InventoryUnit, Product, Purchase, PurchaseDocPreview, PurchaseReturn, Supplier, UnitSnapshot } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { formatDisplayDate, formatIndianCurrency, getTodayStr, paginate } from '../utils/formatters';
import {
  PURCHASE_RETURN_MODES,
  PURCHASE_RETURN_REASONS,
  computePurchaseReturnBreakdown,
} from '../utils/purchaseAutomation';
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
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticId } from '../utils/liveSync';
import { SkeletonUnitChips } from '../components/Skeleton';

interface ReturnRow {
  rowKey: string;
  id?: string;
  variantId?: string;
  variantTitle?: string;
  name: string;
  hsnCode: string;
  purchasedQty: number;
  previousReturn: number;
  quantity: number;
  price: number;
  discount: number;
  gstRate: number;
  isTaxInclusive: boolean;
  trackingType?: 'none' | 'serial' | 'dual_serial' | 'imei';
  isTracked?: boolean;
  unitsLoading?: boolean;
  availableUnits?: InventoryUnit[];
  selectedUnitIds?: string[];
  unitSnapshots?: UnitSnapshot[];
  purchaseUnitRefs?: Array<{ unitId?: string; serialNumber?: string }>;
}

export interface PurchaseReturnScreenProps {
  purchases: Purchase[];
  purchaseReturns: PurchaseReturn[];
  products: Product[];
  suppliers: Supplier[];
  initialPurchase?: Purchase | null;
  onClearInitialPurchase?: () => void;
  onRefreshData: () => Promise<void>;
  onPreviewDoc: React.Dispatch<React.SetStateAction<PurchaseDocPreview | null>>;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export default function PurchaseReturnScreen({
  purchases,
  purchaseReturns,
  products,
  suppliers,
  initialPurchase,
  onClearInitialPurchase,
  onRefreshData,
  onPreviewDoc,
  onShowToast,
}: PurchaseReturnScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);
  const [search, setSearch] = useState('');
  const [dateRange, setDateRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [supplierFilters, setSupplierFilters] = useState<string[]>([]);
  const [refundModeFilters, setRefundModeFilters] = useState<string[]>([]);
  const [reasonFilters, setReasonFilters] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');

  const [originalPurchaseId, setOriginalPurchaseId] = useState('');
  const [originalPurchaseNumber, setOriginalPurchaseNumber] = useState('');
  const [returnDate, setReturnDate] = useState(getTodayStr());
  const [supplierId, setSupplierId] = useState('walk-in');
  const [supplierName, setSupplierName] = useState('Walk-in Supplier');
  const [supplierPhone, setSupplierPhone] = useState('');
  const [isInterState, setIsInterState] = useState(false);
  const [rows, setRows] = useState<ReturnRow[]>([]);
  const [refundMode, setRefundMode] = useState('Adjust Payable');
  const [adjustLedger, setAdjustLedger] = useState(true);
  const [reason, setReason] = useState<string>(PURCHASE_RETURN_REASONS[0]);
  const [remarks, setRemarks] = useState('');
  const [saving, setSaving] = useState(false);

  const [deletingReturn, setDeletingReturn] = useState<PurchaseReturn | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchInStockUnitsForRow = async (
    rowKey: string,
    productId: string,
    variantId: string = '',
    purchaseId: string = '',
    purchaseUnitRefs: Array<{ unitId?: string; serialNumber?: string }> = []
  ) => {
    if (!productId) return;
    setRows((prev) => prev.map((r) => (r.rowKey === rowKey ? { ...r, unitsLoading: true } : r)));
    try {
      const params = new URLSearchParams({
        productId: String(productId),
        status: 'in_stock',
      });
      if (variantId) params.set('variantId', String(variantId));
      const { res, data } = await fetchAllPages<{ success?: boolean; units?: InventoryUnit[] }>(
        `/api/inventory-units?${params.toString()}`,
        'units'
      );
      let list = res.ok && data.success && Array.isArray(data.units) ? data.units : [];
      if (purchaseId) {
        const refIds = new Set((purchaseUnitRefs || []).map((u) => String(u?.unitId || '')).filter(Boolean));
        const refSerials = new Set((purchaseUnitRefs || []).map((u) => String(u?.serialNumber || '')).filter(Boolean));
        const matched = list.filter(
          (u) =>
            String(u.purchaseId || '') === String(purchaseId) ||
            refIds.has(String(u.id || u._id || '')) ||
            refSerials.has(String(u.serialNumber || ''))
        );
        if (matched.length > 0) list = matched;
      }
      setRows((prev) => prev.map((r) => (r.rowKey === rowKey ? { ...r, availableUnits: list, unitsLoading: false } : r)));
    } catch {
      setRows((prev) => prev.map((r) => (r.rowKey === rowKey ? { ...r, unitsLoading: false } : r)));
    }
  };

  const toggleReturnUnit = (rowKey: string, unitObj: InventoryUnit) => {
    const uid = String(unitObj.id || unitObj._id || '');
    if (!uid) return;
    setRows((prev) =>
      prev.map((row) => {
        if (row.rowKey !== rowKey) return row;
        const maxRet = row.purchasedQty > 0 ? Math.max(0, row.purchasedQty - row.previousReturn) : Infinity;
        const current = Array.isArray(row.selectedUnitIds) ? row.selectedUnitIds : [];
        const exists = current.includes(uid);
        if (!exists && current.length >= maxRet) return row;
        const nextIds = exists ? current.filter((x) => x !== uid) : [...current, uid];
        const unitMap = new Map((row.availableUnits || []).map((u) => [String(u.id || u._id || ''), u]));
        const nextSnaps: UnitSnapshot[] = nextIds
          .map((id) => unitMap.get(id))
          .filter(Boolean)
          .map((u) => ({
            unitId: String(u!.id || u!._id),
            serialNumber: u!.serialNumber,
            imei2: u!.imei2 || '',
            srNo: u!.srNo || '',
            condition: u!.condition || 'new',
            grade: u!.grade || '',
            warrantyMonths: Number(u!.warrantyMonths) || 0,
          }));
        return {
          ...row,
          selectedUnitIds: nextIds,
          unitSnapshots: nextSnaps,
          quantity: nextIds.length,
        };
      })
    );
  };

  const loadFromPurchase = (pur: Purchase) => {
    const purId = String(pur.id || pur._id || '');
    setOriginalPurchaseId(purId);
    setOriginalPurchaseNumber(pur.purchaseNumber);
    setReturnDate(getTodayStr());
    setSupplierId(pur.supplier?.id || 'walk-in');
    setSupplierName(pur.supplier?.name || 'Walk-in Supplier');
    setSupplierPhone(pur.supplier?.phone || '');
    setIsInterState(Boolean(pur.isInterState || (pur.igst || 0) > 0));
    const loaded: ReturnRow[] = (pur.items || []).map((it, idx) => {
      const prodMatch = products.find((p) => String(p.id || p._id) === String(it.id || ''));
      const tType = normalizeTrackingType(it.trackingType || prodMatch?.trackingType || 'none');
      const isTracked = tType === 'imei' || tType === 'serial';
      return {
        rowKey: `${it.id || 'item'}_${idx}_${Date.now()}`,
        id: it.id || '',
        variantId: it.variantId || '',
        variantTitle: it.variantTitle || '',
        name: it.name,
        hsnCode: it.hsnCode || '',
        purchasedQty: Number(it.quantity) || 1,
        previousReturn: 0,
        quantity: isTracked ? 0 : Number(it.quantity) || 1,
        price: Number(it.price) || 0,
        discount: 0,
        gstRate: Number(it.gstRate) || 0,
        isTaxInclusive: Boolean(it.isTaxInclusive),
        trackingType: tType,
        isTracked,
        unitsLoading: isTracked,
        availableUnits: [],
        selectedUnitIds: [],
        unitSnapshots: [],
        purchaseUnitRefs: Array.isArray(it.units) ? it.units : [],
      };
    });
    setRows(loaded);
    setRefundMode(pur.supplier?.id && pur.supplier.id !== 'walk-in' ? 'Adjust Payable' : 'Debit Note');
    setAdjustLedger(Boolean(pur.supplier?.id && pur.supplier.id !== 'walk-in'));
    setPickerOpen(false);
    setCreateOpen(true);
    loaded.forEach((row) => {
      if (row.isTracked && row.id) {
        fetchInStockUnitsForRow(row.rowKey, row.id, row.variantId || '', purId, row.purchaseUnitRefs || []);
      }
    });
  };

  useEffect(() => {
    if (initialPurchase) {
      loadFromPurchase(initialPurchase);
      onClearInitialPurchase?.();
    }
  }, [initialPurchase]);

  const initManual = () => {
    setOriginalPurchaseId('');
    setOriginalPurchaseNumber('');
    setReturnDate(getTodayStr());
    setSupplierId('walk-in');
    setSupplierName('Walk-in Supplier');
    setSupplierPhone('');
    setIsInterState(false);
    const first = products[0];
    setRows(
      first
        ? [
            {
              rowKey: `m_${Date.now()}`,
              id: first.id || first._id || '',
              name: first.name,
              hsnCode: first.hsnCode || '',
              purchasedQty: 0,
              previousReturn: 0,
              quantity: 1,
              price: Number(first.costPrice) || Number(first.wholesalePrice) || 0,
              discount: 0,
              gstRate: Number(first.gstRate) || 0,
              isTaxInclusive: Boolean(first.isTaxInclusive),
            },
          ]
        : []
    );
    setRefundMode('Debit Note');
    setAdjustLedger(true);
    setCreateOpen(true);
  };

  const breakdown = useMemo(
    () =>
      computePurchaseReturnBreakdown({
        items: rows.filter((r) => Number(r.quantity) > 0),
        isInterState,
      }),
    [rows, isInterState]
  );

  const handleSaveReturn = async () => {
    const valid = rows.filter((r) => Number(r.quantity) > 0);
    if (valid.length === 0) {
      onShowToast('error', t('Enter quantity > 0 for at least one item.'));
      return;
    }
    const itemsPayload = valid.map((r) => ({
      id: r.id,
      variantId: r.variantId,
      variantTitle: r.variantTitle,
      name: r.name,
      hsnCode: r.hsnCode,
      trackingType: r.trackingType || 'none',
      unitIds: Array.isArray(r.selectedUnitIds) ? r.selectedUnitIds : [],
      unitSnapshots: Array.isArray(r.unitSnapshots) ? r.unitSnapshots : [],
      purchasedQty: r.purchasedQty,
      previousReturn: r.previousReturn,
      quantity: r.quantity,
      price: r.price,
      discount: r.discount,
      gstRate: r.gstRate,
      isTaxInclusive: r.isTaxInclusive,
    }));
    const payload = {
      originalPurchaseId,
      originalPurchaseNumber,
      date: returnDate,
      supplier: { id: supplierId, name: supplierName, phone: supplierPhone },
      items: itemsPayload,
      refundMode,
      adjustLedger,
      isInterState,
      reason,
      notes: remarks.trim(),
    };
    const tempId = createOptimisticId('pret');
    const tempReturn = {
      ...payload,
      id: tempId,
      returnNumber: 'PR-PENDING',
      subTotal: breakdown.subTotal,
      cgst: breakdown.cgst,
      sgst: breakdown.sgst,
      igst: breakdown.igst,
      taxTotal: breakdown.taxTotal,
      grandTotal: breakdown.grandTotal,
      createdAt: new Date().toISOString(),
    } as unknown as PurchaseReturn;

    const stockItems = itemsPayload
      .filter((it) => it.id && !isOptimisticId(it.id) && Number(it.quantity) > 0)
      .map((it) => ({
        id: it.id,
        variantId: it.variantId || '',
        quantity: Number(it.quantity) || 0,
      }));

    const actions: Array<Record<string, unknown>> = [
      {
        type: 'create',
        domain: 'purchaseReturns',
        tempItem: tempReturn as unknown as Record<string, unknown>,
        resolveServerItem: (d: unknown) =>
          (d as { purchaseReturn?: PurchaseReturn } | undefined)?.purchaseReturn,
      },
    ];
    if (stockItems.length > 0) {
      actions.push({
        type: 'stockDelta',
        domain: 'products',
        items: stockItems,
        direction: -1,
      });
    }
    if (adjustLedger && supplierId && supplierId !== 'walk-in' && !isOptimisticId(supplierId) && breakdown.grandTotal > 0) {
      actions.push({
        type: 'balanceDelta',
        domain: 'suppliers',
        targetId: supplierId,
        delta: -breakdown.grandTotal,
      });
    }

    setCreateOpen(false);
    setSaving(false);
    onShowToast('success', t('Return {{number}} saved!', { number: tempReturn.returnNumber }));
    onPreviewDoc({ ...tempReturn, _docKind: 'return' });

    void runOptimisticDomain({
      actions: actions as never,
      request: async () =>
        apiFetch<{ success?: boolean; purchaseReturn?: PurchaseReturn; message?: string }>(
          '/api/purchase-returns',
          {
            method: 'POST',
            silent: true,
            body: JSON.stringify(payload),
          }
        ),
      scope: 'purchases',
      errorMessage: t('Could not create return'),
      silentGlobalError: true,
      onCommit: (data: unknown) => {
        const serverRet = (data as { purchaseReturn?: PurchaseReturn } | undefined)?.purchaseReturn;
        if (serverRet) {
          onPreviewDoc((prev) =>
            prev && getEntityId(prev) === tempId ? { ...serverRet, _docKind: 'return' } : prev
          );
        }
      },
      onRollback: (msg) => {
        onPreviewDoc((prev) => (prev && getEntityId(prev) === tempId ? null : prev));
        onShowToast('error', msg || t('Error creating return'));
      },
    });
  };

  const handleDelete = async () => {
    if (!deletingReturn) return;
    setDeleting(true);
    try {
      const { res, data } = await apiFetch<{ success?: boolean; message?: string }>(
        `/api/purchase-returns/${deletingReturn.id || deletingReturn._id}`,
        { method: 'DELETE' }
      );
      if (res.ok && data.success) {
        onShowToast('success', t('Deleted {{number}}', { number: deletingReturn.returnNumber }));
        setDeletingReturn(null);
        await onRefreshData();
      } else {
        onShowToast('error', data.message || t('Failed to delete return'));
      }
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('Delete failed'));
    } finally {
      setDeleting(false);
    }
  };

  const supplierOptions = useMemo(() => {
    const names = new Set<string>();
    purchaseReturns.forEach((r) => {
      const n = (r.supplier?.name || 'Walk-in Supplier').trim();
      if (n) names.add(n);
    });
    return Array.from(names).sort().map((n) => ({ id: n, label: n }));
  }, [purchaseReturns]);

  const reasonOptions = useMemo(() => {
    const set = new Set<string>(PURCHASE_RETURN_REASONS);
    purchaseReturns.forEach((r) => {
      if (r.reason) set.add(r.reason);
    });
    return Array.from(set).map((rs) => ({ id: rs, label: t(rs) }));
  }, [purchaseReturns, t]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return purchaseReturns.filter((r) => {
      if (!isDateInFilterRange(r.date || r.createdAt, dateRange, customStartDate, customEndDate)) {
        return false;
      }
      if (!matchesMultiFilter(supplierFilters, (r.supplier?.name || 'Walk-in Supplier').trim())) {
        return false;
      }
      if (!matchesMultiFilter(refundModeFilters, r.refundMode || 'Adjust Payable')) {
        return false;
      }
      if (!matchesMultiFilter(reasonFilters, r.reason || '')) {
        return false;
      }
      if (!q) return true;
      return (
        r.returnNumber.toLowerCase().includes(q) ||
        (r.originalPurchaseNumber || '').toLowerCase().includes(q) ||
        (r.supplier?.name || '').toLowerCase().includes(q)
      );
    });
  }, [purchaseReturns, search, dateRange, customStartDate, customEndDate, supplierFilters, refundModeFilters, reasonFilters]);

  const paged = useMemo(() => paginate(filtered, page, 10), [filtered, page]);
  const eligiblePurchases = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return purchases.filter(
      (p) =>
        p.status !== 'DRAFT' &&
        (!q ||
          p.purchaseNumber.toLowerCase().includes(q) ||
          (p.supplier?.name || '').toLowerCase().includes(q))
    );
  }, [purchases, pickerSearch]);

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        key={`pr-${cardCols}`}
        numColumns={cardCols}
        data={paged.slice}
        keyExtractor={(item) => item.id || item._id || item.returnNumber}
        columnWrapperStyle={cardCols > 1 ? { gap: 10 } : undefined}
        contentContainerStyle={[
          styles.listContent,
          centeredContentStyle(r),
          { paddingHorizontal: r.paddingX, gap: 10 },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await onRefreshData();
              setRefreshing(false);
            }}
          />
        }
        ListHeaderComponent={
          <Card style={{ gap: 10, marginBottom: 4 }}>
            <View style={[styles.rowBetween, { flexWrap: 'wrap' }]}>
              <Text style={[styles.heading, { color: tokens.text }]}>{t('Purchase Returns')}</Text>
              <View style={[styles.rowGap, { flexWrap: 'wrap' }]}>
                <ThemedButton title={t('From Bill')} variant="secondary" compact onPress={() => setPickerOpen(true)} />
                <ThemedButton title={t('Manual')} icon="add" compact onPress={initManual} />
              </View>
            </View>
            <LabeledInput
              value={search}
              onChangeText={(v) => {
                setSearch(v);
                setPage(1);
              }}
              placeholder={t('Search PR #, Bill #, Supplier...')}
              leftIcon="search"
            />
            <DateRangeFilterBar
              range={dateRange}
              onRangeChange={(v) => {
                setDateRange(v);
                setPage(1);
              }}
              customStartDate={customStartDate}
              onCustomStartChange={(v) => {
                setCustomStartDate(v);
                setPage(1);
              }}
              customEndDate={customEndDate}
              onCustomEndChange={(v) => {
                setCustomEndDate(v);
                setPage(1);
              }}
              presets={SHORT_DATE_RANGE_PRESETS}
            />
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <View style={{ flex: 1, minWidth: 145 }}>
                <MultiSelectFilterField
                  label={t('Supplier')}
                  allLabel={t('All Suppliers')}
                  searchable
                  selected={supplierFilters}
                  onChange={(v) => {
                    setSupplierFilters(v);
                    setPage(1);
                  }}
                  options={supplierOptions}
                />
              </View>
              <View style={{ flex: 1, minWidth: 145 }}>
                <MultiSelectFilterField
                  label={t('Refund Mode')}
                  allLabel={t('All Modes')}
                  selected={refundModeFilters}
                  onChange={(v) => {
                    setRefundModeFilters(v);
                    setPage(1);
                  }}
                  options={PURCHASE_RETURN_MODES.map((m) => ({ id: m, label: t(m) }))}
                />
              </View>
            </View>
            <MultiSelectFilterField
              label={t('Reason')}
              allLabel={t('All Reasons')}
              selected={reasonFilters}
              onChange={(v) => {
                setReasonFilters(v);
                setPage(1);
              }}
              options={reasonOptions}
            />
          </Card>
        }
        ListEmptyComponent={<EmptyState icon="return-down-back-outline" title={t('No purchase returns')} />}
        renderItem={({ item }) => (
          <View style={{ flex: 1, maxWidth: cardCols > 1 ? `${100 / cardCols}%` : '100%', minWidth: 0 }}>
            <Card style={{ gap: 6, height: cardCols > 1 ? '100%' : undefined }}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.title, { color: tokens.text }]}>{item.returnNumber}</Text>
                  <Text style={[styles.sub, { color: tokens.textMuted }]}>
                    {item.supplier?.name || t('Walk-in')} • {formatDisplayDate(item.date)}
                    {item.originalPurchaseNumber ? ` • ${item.originalPurchaseNumber}` : ''}
                  </Text>
                </View>
                <Badge label={t(item.refundMode || 'Debit Note')} tone="amber" />
              </View>
              <View style={styles.rowBetween}>
                <Text style={[styles.amount, { color: tokens.amberText }]}>
                  ₹{formatIndianCurrency(item.grandTotal)}
                </Text>
                <View style={styles.rowGap}>
                  <ThemedButton
                    title={t('View')}
                    variant="secondary"
                    compact
                    onPress={() => onPreviewDoc({ ...item, _docKind: 'return' })}
                  />
                  <ThemedButton title={t('Del')} variant="danger" compact onPress={() => setDeletingReturn(item)} />
                </View>
              </View>
            </Card>
          </View>
        )}
        ListFooterComponent={
          <PaginationBar
            currentPage={paged.safePage}
            totalItems={filtered.length}
            pageSize={10}
            onPageChange={setPage}
            label={t('returns')}
          />
        }
        showsVerticalScrollIndicator={false}
      />

      {/* Pick Purchase Modal */}
      <Modal visible={pickerOpen} animationType="slide" onRequestClose={() => setPickerOpen(false)}>
        <KeyboardModalOverlay style={{ flex: 1, backgroundColor: tokens.bg }}>
          <ModalHeader title={t('Select Purchase Bill')} onClose={() => setPickerOpen(false)} />
          <View
            style={[
              { padding: 14, gap: 10, flex: 1 },
              centeredContentStyle(r),
              { paddingHorizontal: r.paddingX },
            ]}
          >
            <LabeledInput value={pickerSearch} onChangeText={setPickerSearch} placeholder={t('Search bill...')} leftIcon="search" />
            <KeyboardAwareScrollView contentContainerStyle={{ gap: 8 }}>
              {eligiblePurchases.map((p) => (
                <TouchableOpacity
                  key={p.id || p._id}
                  onPress={() => loadFromPurchase(p)}
                  style={[styles.pickItem, { backgroundColor: tokens.card, borderColor: tokens.border }]}
                >
                  <View style={styles.rowBetween}>
                    <Text style={{ color: tokens.text, fontWeight: '700' }}>{p.purchaseNumber}</Text>
                    <Text style={{ color: tokens.text, fontWeight: '700' }}>₹{formatIndianCurrency(p.grandTotal)}</Text>
                  </View>
                  <Text style={{ color: tokens.textMuted, fontSize: 11.5 }}>
                    {p.supplier?.name || t('Walk-in')} • {formatDisplayDate(p.date)}
                  </Text>
                </TouchableOpacity>
              ))}
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      {/* Create Return Modal */}
      <Modal visible={createOpen} animationType="slide" onRequestClose={() => setCreateOpen(false)}>
        <KeyboardModalOverlay style={{ flex: 1, backgroundColor: tokens.bg }}>
          <ModalHeader
            title={t('New Purchase Return')}
            subtitle={
              originalPurchaseNumber
                ? t('Against {{number}}', { number: originalPurchaseNumber })
                : t('Manual Debit Note')
            }
            onClose={() => setCreateOpen(false)}
          />
          <KeyboardAwareScrollView
            contentContainerStyle={[
              { padding: 14, gap: 12 },
              centeredContentStyle(r),
              { paddingHorizontal: r.paddingX },
            ]}
          >
            <Card style={{ gap: 10 }}>
              <DatePickerField label={t('Return Date')} value={returnDate} onChange={setReturnDate} />
              {!originalPurchaseId && (
                <>
                  <Text style={[styles.label, { color: tokens.textSecondary }]}>{t('Supplier')}</Text>
                  <HorizontalChips
                    options={[
                      { id: 'walk-in', label: t('Walk-in') },
                      ...suppliers.map((s) => ({ id: s.id || s._id || '', label: s.name })),
                    ]}
                    selected={supplierId}
                    onSelect={(sid) => {
                      const sup = suppliers.find((s) => (s.id || s._id) === sid);
                      setSupplierId(sid);
                      setSupplierName(sup?.name || 'Walk-in Supplier');
                      setSupplierPhone(sup?.phone || '');
                    }}
                  />
                </>
              )}
              <View style={styles.rowBetween}>
                <Text style={{ color: tokens.text, fontWeight: '600' }}>{t('Inter-State (IGST)')}</Text>
                <Switch value={isInterState} onValueChange={setIsInterState} />
              </View>
            </Card>

            <Card style={{ gap: 8 }}>
              <Text style={[styles.heading, { color: tokens.text }]}>{t('Return Items')}</Text>
              {rows.map((row) => (
                <View key={row.rowKey} style={[styles.pickItem, { backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}>
                  <Text style={{ color: tokens.text, fontWeight: '700' }}>
                    {row.name}{row.variantTitle ? ` (${row.variantTitle})` : ''}
                  </Text>
                  <View style={styles.rowGap}>
                    <LabeledInput
                      label={t('Return Qty')}
                      keyboardType="numeric"
                      editable={!row.isTracked}
                      value={String(row.quantity)}
                      onChangeText={(v) =>
                        setRows((prev) =>
                          prev.map((x) => (x.rowKey === row.rowKey ? { ...x, quantity: Number(v) || 0 } : x))
                        )
                      }
                      containerStyle={{ flex: 1 }}
                    />
                    <LabeledInput
                      label={t('Rate (₹)')}
                      keyboardType="numeric"
                      value={String(row.price)}
                      onChangeText={(v) =>
                        setRows((prev) =>
                          prev.map((x) => (x.rowKey === row.rowKey ? { ...x, price: Number(v) || 0 } : x))
                        )
                      }
                      containerStyle={{ flex: 1 }}
                    />
                  </View>
                  {row.isTracked && (
                    <View style={{ gap: 6, marginTop: 4 }}>
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: tokens.textSecondary }}>
                        {row.trackingType === 'imei'
                          ? t('Select IMEIs to Return')
                          : (row.trackingType === 'dual_serial' ? t('Select AC Units to Return') : t('Select Serials to Return'))} ({(row.selectedUnitIds || []).length})
                      </Text>
                      {row.unitsLoading ? (
                        <SkeletonUnitChips count={4} />
                      ) : (row.availableUnits || []).length === 0 ? (
                        <Text style={{ fontSize: 11, color: tokens.roseText }}>{t('No in-stock units available to return.')}</Text>
                      ) : (
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                          {(row.availableUnits || []).map((u) => {
                            const uid = String(u.id || u._id || '');
                            const checked = (row.selectedUnitIds || []).includes(uid);
                            return (
                              <TouchableOpacity
                                key={uid}
                                onPress={() => toggleReturnUnit(row.rowKey, u)}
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
                                  {row.trackingType === 'dual_serial' && u.imei2 ? `In:${u.serialNumber} / Out:${u.imei2}` : `${u.serialNumber}${u.imei2 ? `/${u.imei2}` : ''}${u.srNo ? ` (${u.srNo})` : ''}`}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      )}
                    </View>
                  )}
                </View>
              ))}
            </Card>

            <Card style={{ gap: 10 }}>
              <Text style={[styles.label, { color: tokens.textSecondary }]}>{t('Settlement Mode')}</Text>
              <HorizontalChips
                options={PURCHASE_RETURN_MODES.map((m) => ({ id: m, label: m }))}
                selected={refundMode}
                onSelect={setRefundMode}
              />
              <Text style={[styles.label, { color: tokens.textSecondary }]}>{t('Reason')}</Text>
              <HorizontalChips
                options={PURCHASE_RETURN_REASONS.map((rs) => ({ id: rs, label: rs }))}
                selected={reason}
                onSelect={setReason}
              />
              <LabeledInput label={t('Remarks')} value={remarks} onChangeText={setRemarks} />
              <View style={styles.rowBetween}>
                <Text style={{ color: tokens.text, fontWeight: '800', fontSize: 15 }}>{t('Debit Note Total')}</Text>
                <Text style={{ color: tokens.amberText, fontWeight: '800', fontSize: 16 }}>
                  ₹{formatIndianCurrency(breakdown.grandTotal)}
                </Text>
              </View>
              <ThemedButton title={t('Save Purchase Return')} loading={saving} onPress={handleSaveReturn} />
            </Card>
          </KeyboardAwareScrollView>
        </KeyboardModalOverlay>
      </Modal>

      <ConfirmDialog
        visible={Boolean(deletingReturn)}
        title={t('Delete {{number}}?', { number: deletingReturn?.returnNumber || '' })}
        message={t('This restores returned quantities into stock and reverts supplier ledger.')}
        confirmLabel={t('Delete')}
        loading={deleting}
        onCancel={() => setDeletingReturn(null)}
        onConfirm={handleDelete}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  listContent: { padding: 12, paddingBottom: 28 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  heading: { fontSize: 15, fontWeight: '800' },
  title: { fontSize: 14, fontWeight: '800' },
  sub: { fontSize: 12, marginTop: 2 },
  amount: { fontSize: 15, fontWeight: '800' },
  label: { fontSize: 11.5, fontWeight: '600' },
  pickItem: { padding: 12, borderRadius: 10, borderWidth: 1, gap: 6 },
});
