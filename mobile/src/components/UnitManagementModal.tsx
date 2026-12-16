import React, { useEffect, useMemo, useState } from 'react';
import { fetchAllPages } from '../utils/fetchAllPages';
import {
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { apiFetch } from '../services/api';
import { useTheme } from '../context/ThemeContext';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { centeredContentStyle, useResponsive } from '../utils/responsive';
import { formatIndianCurrency } from '../utils/formatters';
import {
  ID_PROOF_TYPES,
  UNIT_COST_CATEGORIES,
  UNIT_GRADES,
  WARRANTY_PRESETS,
  formatWarrantyLabel,
  normalizeTrackingType,
  parseBulkIdentifierInput,
} from '../utils/unitTracking';
import type { InventoryUnit, InventoryUnitCost, Product, ProductVariant } from '../types';
import {
  SHORT_DATE_RANGE_PRESETS,
  isDateInFilterRange,
  matchesMultiFilter,
} from '../utils/filterUtils';
import {
  Badge,
  ConfirmDialog,
  DateRangeFilterBar,
  HorizontalChips,
  KeyboardAwareScrollView,
  KeyboardModalOverlay,
  LabeledInput,
  ModalHeader,
  MultiSelectFilterField,
  ThemedButton,
} from './UIPrimitives';
import { SkeletonCardList } from './Skeleton';

export interface UnitManagementModalProps {
  visible: boolean;
  product: Product | null;
  variant?: ProductVariant | null;
  onClose: () => void;
  onChanged?: () => Promise<void> | void;
  onShowToast?: (type: 'success' | 'error' | 'info', message: string) => void;
}

const STATUS_TONE: Record<string, 'emerald' | 'blue' | 'amber' | 'rose'> = {
  in_stock: 'emerald',
  sold: 'blue',
  returned_to_supplier: 'amber',
  in_repair: 'amber',
  damaged: 'rose',
};

const STATUS_LABEL: Record<string, string> = {
  in_stock: 'In Stock',
  sold: 'Sold',
  returned_to_supplier: 'Returned',
  in_repair: 'In Repair',
  damaged: 'Damaged',
};

export default function UnitManagementModal({
  visible,
  product,
  variant = null,
  onClose,
  onChanged,
  onShowToast,
}: UnitManagementModalProps) {
  const { t } = useTranslation();
  const { runOptimisticLocal } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();

  const productId = String(product?.id || product?._id || '');
  const variantId = variant ? String(variant.id || '') : '';
  const trackingType = normalizeTrackingType(product?.trackingType);
  const isImei = trackingType === 'imei';
  const isDualSerial = trackingType === 'dual_serial';
  const hasSecondary = isImei || isDualSerial;
  const defaultWarranty = Math.max(
    0,
    Number(variant?.warrantyMonths ?? product?.defaultWarrantyMonths) || 0
  );
  const defaultCost = Number(
    variant?.costPrice || product?.wholesalePrice || product?.costPrice || 0
  );

  const [units, setUnits] = useState<InventoryUnit[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilters, setStatusFilters] = useState<string[]>([]);
  const [conditionFilters, setConditionFilters] = useState<string[]>([]);
  const [gradeFilters, setGradeFilters] = useState<string[]>([]);
  const [warrantyFilter, setWarrantyFilter] = useState<'all' | 'with_warranty' | 'no_warranty'>('all');
  const [dateRange, setDateRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');

  // Add opening stock state
  const [showAddForm, setShowAddForm] = useState(false);
  const [addCondition, setAddCondition] = useState<'new' | 'used'>('new');
  const [bulkText, setBulkText] = useState('');
  const [singlePrimary, setSinglePrimary] = useState('');
  const [singleImei2, setSingleImei2] = useState('');
  const [singleSrNo, setSingleSrNo] = useState('');
  const [addCost, setAddCost] = useState('');
  const [addWarranty, setAddWarranty] = useState('0');
  const [addBattery, setAddBattery] = useState('');
  const [addGrade, setAddGrade] = useState<'A' | 'B' | 'C'>('A');
  const [addSellerName, setAddSellerName] = useState('');
  const [addSellerPhone, setAddSellerPhone] = useState('');
  const [addSellerIdType, setAddSellerIdType] = useState<string>(ID_PROOF_TYPES[0]);
  const [addSellerIdNum, setAddSellerIdNum] = useState('');
  const [savingAdd, setSavingAdd] = useState(false);

  // Repair/cost log
  const [costTargetUnitId, setCostTargetUnitId] = useState('');
  const [costCategory, setCostCategory] = useState('repair');
  const [costTitle, setCostTitle] = useState('');
  const [costAmount, setCostAmount] = useState('');
  const [costPaymentMode, setCostPaymentMode] = useState('Cash');
  const [costNote, setCostNote] = useState('');
  const [savingCost, setSavingCost] = useState(false);

  // Inline edit unit
  const [editingUnitId, setEditingUnitId] = useState('');
  const [editSerial, setEditSerial] = useState('');
  const [editImei2, setEditImei2] = useState('');
  const [editSrNo, setEditSrNo] = useState('');
  const [editBattery, setEditBattery] = useState('');
  const [editGrade, setEditGrade] = useState('');
  const [editWarranty, setEditWarranty] = useState('0');
  const [editNotes, setEditNotes] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Delete confirm
  const [deletingUnit, setDeletingUnit] = useState<InventoryUnit | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const loadUnits = async ({ silent = false } = {}) => {
    if (!productId) return;
    if (!silent) setLoading(true);
    setErrorMsg('');
    try {
      const params = new URLSearchParams({ productId });
      if (variantId) params.set('variantId', variantId);
      const { res, data } = await fetchAllPages<{ success?: boolean; units?: InventoryUnit[]; message?: string }>(
        `/api/inventory-units?${params.toString()}`,
        'units',
        { silent }
      );
      if (res.ok && data.success) {
        setUnits(Array.isArray(data.units) ? data.units : []);
      } else {
        setErrorMsg(data.message || t('Failed to load IMEI/Serial units.'));
      }
    } catch {
      setErrorMsg(t('Network error loading units.'));
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    if (!visible || !productId) return;
    setSearch('');
    setStatusFilters([]);
    setConditionFilters([]);
    setGradeFilters([]);
    setWarrantyFilter('all');
    setDateRange('all');
    setCustomStartDate('');
    setCustomEndDate('');
    setShowAddForm(false);
    setCostTargetUnitId('');
    setEditingUnitId('');
    setAddCost(defaultCost > 0 ? String(defaultCost) : '');
    setAddWarranty(String(defaultWarranty));
    loadUnits();
  }, [visible, productId, variantId]);

  const parsedBulk = useMemo(
    () => parseBulkIdentifierInput(bulkText, trackingType),
    [bulkText, trackingType]
  );

  const filteredUnits = useMemo(() => {
    const q = search.trim().toLowerCase();
    return units.filter((u) => {
      if (!matchesMultiFilter(statusFilters, u.status)) return false;
      if (!matchesMultiFilter(conditionFilters, u.condition || 'new')) return false;
      if (gradeFilters.length > 0 && !matchesMultiFilter(gradeFilters, u.grade || '')) return false;
      if (warrantyFilter === 'with_warranty' && (Number(u.warrantyMonths) || 0) <= 0) return false;
      if (warrantyFilter === 'no_warranty' && (Number(u.warrantyMonths) || 0) > 0) return false;
      if (!isDateInFilterRange(u.purchaseDate || u.soldDate, dateRange, customStartDate, customEndDate)) {
        return false;
      }
      if (!q) return true;
      return (
        String(u.serialNumber || '').toLowerCase().includes(q) ||
        String(u.imei2 || '').toLowerCase().includes(q) ||
        String(u.srNo || '').toLowerCase().includes(q) ||
        String(u.purchaseNumber || '').toLowerCase().includes(q) ||
        String(u.soldInvoiceNumber || '').toLowerCase().includes(q) ||
        String(u.seller?.name || '').toLowerCase().includes(q) ||
        String(u.customerName || '').toLowerCase().includes(q)
      );
    });
  }, [units, statusFilters, conditionFilters, gradeFilters, warrantyFilter, dateRange, customStartDate, customEndDate, search]);

  const stats = useMemo(() => {
    let inStock = 0;
    let sold = 0;
    let totalCostValue = 0;
    units.forEach((u) => {
      if (u.status === 'in_stock') {
        inStock += 1;
        totalCostValue += Number(u.totalCost || u.purchaseCost || 0);
      } else if (u.status === 'sold') {
        sold += 1;
      }
    });
    return { inStock, sold, total: units.length, totalCostValue };
  }, [units]);

  const handleAddUnits = async () => {
    setErrorMsg('');
    let entriesPayload: Array<Record<string, unknown>> = [];

    if (addCondition === 'new') {
      if (parsedBulk.validEntries.length === 0) {
        setErrorMsg(isImei ? t('Enter at least one valid 15-digit IMEI.') : t('Enter at least one serial number.'));
        return;
      }
      if (parsedBulk.invalidEntries.length > 0) {
        setErrorMsg(parsedBulk.invalidEntries[0].error || t('Fix invalid IMEI/Serial rows first.'));
        return;
      }
      entriesPayload = parsedBulk.validEntries.map((e) => ({
        serialNumber: e.serialNumber,
        imei2: e.imei2,
        srNo: e.srNo || '',
        purchaseCost: Number(addCost) || 0,
      }));
    } else {
      if (!singlePrimary.trim()) {
        setErrorMsg(isImei ? t('Primary IMEI 1 is required.') : (isDualSerial ? t('Srno-Indoor is required.') : t('Serial number is required.')));
        return;
      }
      if (isImei && !singleSrNo.trim()) {
        setErrorMsg(t('SR No. is required.'));
        return;
      }
      entriesPayload = [
        {
          serialNumber: singlePrimary.trim(),
          imei2: hasSecondary ? singleImei2.trim() : '',
          srNo: isImei ? singleSrNo.trim() : '',
          batteryHealth: addBattery !== '' ? Number(addBattery) : null,
          grade: addGrade,
          sellerName: addSellerName.trim(),
          sellerPhone: addSellerPhone.trim(),
          sellerIdProofType: addSellerIdType,
          sellerIdProofNumber: addSellerIdNum.trim(),
          purchaseCost: Number(addCost) || 0,
        },
      ];
    }

    const prevBulk = bulkText;
    const prevPrimary = singlePrimary;
    const prevImei2 = singleImei2;
    const prevSrNo = singleSrNo;
    const prevBattery = addBattery;
    const prevSellerName = addSellerName;
    const prevSellerPhone = addSellerPhone;
    const prevSellerIdNum = addSellerIdNum;
    const submittedCost = Number(addCost) || 0;
    const submittedWarranty = Number(addWarranty) || 0;
    const submittedCondition = addCondition;

    const tempUnits: InventoryUnit[] = entriesPayload.map((entry) => ({
      id: createOptimisticId('unit'),
      productId,
      variantId: variantId || undefined,
      trackingType: (isImei ? 'imei' : (isDualSerial ? 'dual_serial' : 'serial')) as InventoryUnit['trackingType'],
      serialNumber: String(entry.serialNumber || ''),
      imei2: String(entry.imei2 || ''),
      srNo: String(entry.srNo || ''),
      condition: submittedCondition,
      status: 'in_stock',
      purchaseCost: submittedCost,
      repairCostTotal: 0,
      totalCost: submittedCost,
      warrantyMonths: submittedWarranty,
      batteryHealth: typeof entry.batteryHealth === 'number' ? entry.batteryHealth : null,
      grade: typeof entry.grade === 'string' ? (entry.grade as InventoryUnit['grade']) : '',
      costs: [],
      purchasedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      _optimistic: true,
    }));

    setBulkText('');
    setSinglePrimary('');
    setSingleImei2('');
    setSingleSrNo('');
    setAddBattery('');
    setAddSellerName('');
    setAddSellerPhone('');
    setAddSellerIdNum('');
    setShowAddForm(false);
    setSavingAdd(false);
    onShowToast?.('success', t('Added {{count}} unit(s) to stock.', { count: entriesPayload.length }));

    void runOptimisticLocal<InventoryUnit>({
      currentList: units,
      setList: setUnits,
      actions: tempUnits.map((tempUnit, idx) => ({
        type: 'create',
        tempItem: tempUnit,
        resolveServerItem: (d: unknown) => {
          const rec = d as { units?: InventoryUnit[] } | undefined;
          return Array.isArray(rec?.units) ? rec.units[idx] : undefined;
        },
      })),
      request: async () =>
        apiFetch<{ success?: boolean; count?: number; units?: InventoryUnit[]; message?: string }>(
          '/api/inventory-units',
          {
            method: 'POST',
            silent: true,
            body: JSON.stringify({
              productId,
              variantId,
              condition: submittedCondition,
              purchaseCost: submittedCost,
              warrantyMonths: submittedWarranty,
              units: entriesPayload,
            }),
          }
        ),
      errorMessage: t('Failed to add units.'),
      onCommit: async () => {
        await loadUnits({ silent: true });
        await onChanged?.();
      },
      onRollback: (msg) => {
        setBulkText(prevBulk);
        setSinglePrimary(prevPrimary);
        setSingleImei2(prevImei2);
        setSingleSrNo(prevSrNo);
        setAddBattery(prevBattery);
        setAddSellerName(prevSellerName);
        setAddSellerPhone(prevSellerPhone);
        setAddSellerIdNum(prevSellerIdNum);
        setShowAddForm(true);
        setErrorMsg(msg || t('Failed to add units.'));
      },
    });
  };

  const handleAddCost = async (unitId: string) => {
    const amt = Number(costAmount);
    if (!amt || amt <= 0) {
      setErrorMsg(t('Enter a valid positive repair/part amount.'));
      return;
    }
    const targetUnit = units.find((u) => getEntityId(u) === unitId);
    if (!targetUnit || isOptimisticRecord(targetUnit)) {
      setErrorMsg(t('Failed to add repair cost.'));
      return;
    }

    const prevTitle = costTitle;
    const prevAmount = costAmount;
    const prevNote = costNote;
    const prevCat = costCategory;
    const prevMode = costPaymentMode;
    const cleanTitle = costTitle.trim() || costCategory;
    const cleanNote = costNote.trim();
    const nextCost: InventoryUnitCost = {
      id: createOptimisticId('ucost'),
      category: costCategory as InventoryUnitCost['category'],
      title: cleanTitle,
      amount: amt,
      paymentMode: costPaymentMode,
      note: cleanNote,
      date: new Date().toISOString(),
    };
    const nextCosts = [...(Array.isArray(targetUnit.costs) ? targetUnit.costs : []), nextCost];
    const nextRepairTotal = (Number(targetUnit.repairCostTotal) || 0) + amt;
    const nextTotalCost = (Number(targetUnit.purchaseCost) || 0) + nextRepairTotal;

    setErrorMsg('');
    setCostTitle('');
    setCostAmount('');
    setCostNote('');
    setCostTargetUnitId('');
    setSavingCost(false);
    onShowToast?.('success', t('Repair / unit cost added.'));

    void runOptimisticLocal<InventoryUnit>({
      currentList: units,
      setList: setUnits,
      actions: [
        {
          type: 'update',
          targetId: unitId,
          patch: {
            costs: nextCosts,
            repairCostTotal: nextRepairTotal,
            totalCost: nextTotalCost,
          },
          resolveServerItem: (d: unknown) => (d as { unit?: InventoryUnit } | undefined)?.unit,
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; unit?: InventoryUnit; message?: string }>(
          `/api/inventory-units/${unitId}/costs`,
          {
            method: 'POST',
            silent: true,
            body: JSON.stringify({
              category: prevCat,
              title: cleanTitle,
              amount: amt,
              paymentMode: prevMode,
              note: cleanNote,
            }),
          }
        ),
      errorMessage: t('Failed to add repair cost.'),
      onCommit: async () => {
        await loadUnits({ silent: true });
        await onChanged?.();
      },
      onRollback: (msg) => {
        setCostCategory(prevCat);
        setCostTitle(prevTitle);
        setCostAmount(prevAmount);
        setCostPaymentMode(prevMode);
        setCostNote(prevNote);
        setCostTargetUnitId(unitId);
        setErrorMsg(msg || t('Failed to add repair cost.'));
      },
    });
  };

  const handleSaveEdit = async (unitId: string) => {
    const targetUnit = units.find((u) => getEntityId(u) === unitId);
    if (!targetUnit || isOptimisticRecord(targetUnit)) {
      setErrorMsg(t('Failed to update unit.'));
      return;
    }

    const prevSerial = editSerial;
    const prevImei2 = editImei2;
    const prevSrNo = editSrNo;
    const prevBattery = editBattery;
    const prevGrade = editGrade;
    const prevWarranty = editWarranty;
    const prevNotes = editNotes;
    const patch: Partial<InventoryUnit> = {
      serialNumber: prevSerial.trim(),
      imei2: prevImei2.trim(),
      srNo: prevSrNo.trim(),
      batteryHealth: prevBattery !== '' ? Number(prevBattery) : null,
      grade: prevGrade as InventoryUnit['grade'],
      warrantyMonths: Number(prevWarranty) || 0,
      notes: prevNotes.trim(),
    };

    setErrorMsg('');
    setEditingUnitId('');
    setSavingEdit(false);
    onShowToast?.('success', t('Unit updated.'));

    void runOptimisticLocal<InventoryUnit>({
      currentList: units,
      setList: setUnits,
      actions: [
        {
          type: 'update',
          targetId: unitId,
          patch,
          resolveServerItem: (d: unknown) => (d as { unit?: InventoryUnit } | undefined)?.unit,
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; unit?: InventoryUnit; message?: string }>(
          `/api/inventory-units/${unitId}`,
          {
            method: 'PUT',
            silent: true,
            body: JSON.stringify(patch),
          }
        ),
      errorMessage: t('Failed to update unit.'),
      onRollback: (msg) => {
        setEditSerial(prevSerial);
        setEditImei2(prevImei2);
        setEditSrNo(prevSrNo);
        setEditBattery(prevBattery);
        setEditGrade(prevGrade);
        setEditWarranty(prevWarranty);
        setEditNotes(prevNotes);
        setEditingUnitId(unitId);
        setErrorMsg(msg || t('Failed to update unit.'));
      },
    });
  };

  const handleConfirmDeleteUnit = async () => {
    if (!deletingUnit) return;
    setDeletingBusy(true);
    try {
      const uid = String(deletingUnit.id || deletingUnit._id);
      const { res, data } = await apiFetch<{ success?: boolean; message?: string }>(
        `/api/inventory-units/${uid}`,
        { method: 'DELETE' }
      );
      if (!res.ok || !data.success) {
        setErrorMsg(data.message || t('Cannot delete unit.'));
        setDeletingUnit(null);
        return;
      }
      setDeletingUnit(null);
      onShowToast?.('success', t('Unit removed from stock.'));
      await loadUnits();
      await onChanged?.();
    } catch {
      setErrorMsg(t('Network error deleting unit.'));
    } finally {
      setDeletingBusy(false);
    }
  };

  if (!product) return null;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardModalOverlay style={[styles.overlay, centeredContentStyle(r)]}>
        <View style={[styles.card, { backgroundColor: tokens.card, borderColor: tokens.border }]}>
          <ModalHeader
            title={isImei ? t('Manage IMEI Units') : (isDualSerial ? t('Manage AC Units') : t('Manage Serial Numbers'))}
            subtitle={`${product.name}${variant ? ` • ${variant.title}` : ''}`}
            onClose={onClose}
          />

          <View style={[styles.kpiStrip, { borderBottomColor: tokens.border, backgroundColor: tokens.cardSecondary }]}>
            <View style={styles.kpiItem}>
              <Text style={{ fontSize: 10, color: tokens.textMuted }}>{t('In Stock')}</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: tokens.emeraldText }}>{stats.inStock}</Text>
            </View>
            <View style={styles.kpiItem}>
              <Text style={{ fontSize: 10, color: tokens.textMuted }}>{t('Sold')}</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: tokens.palette.accent }}>{stats.sold}</Text>
            </View>
            <View style={styles.kpiItem}>
              <Text style={{ fontSize: 10, color: tokens.textMuted }}>{t('Stock Value')}</Text>
              <Text style={{ fontSize: 13.5, fontWeight: '800', color: tokens.text }}>
                ₹{formatIndianCurrency(stats.totalCostValue)}
              </Text>
            </View>
          </View>

          <View style={[styles.toolbar, { borderBottomColor: tokens.border }]}>
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder={isImei ? t('Search IMEI / Invoice / Seller...') : t('Search Serial / Invoice...')}
              placeholderTextColor={tokens.textMuted}
              style={[
                styles.searchInput,
                { backgroundColor: tokens.inputBg, borderColor: tokens.border, color: tokens.text },
              ]}
            />
            <ThemedButton
              title={showAddForm ? t('Close Form') : t('+ Add Opening Stock')}
              variant={showAddForm ? 'secondary' : 'primary'}
              compact
              onPress={() => setShowAddForm((prev) => !prev)}
            />
          </View>

          <View style={{ paddingHorizontal: 12, paddingTop: 6, gap: 6 }}>
            <HorizontalChips
              multiple
              allId="all"
              options={[
                { id: 'all', label: t('All') },
                { id: 'in_stock', label: t('In Stock') },
                { id: 'sold', label: t('Sold') },
                { id: 'returned_to_supplier', label: t('Returned') },
                { id: 'in_repair', label: t('In Repair') },
                { id: 'damaged', label: t('Damaged') },
              ]}
              selectedValues={statusFilters}
              onSelectValues={setStatusFilters}
            />
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <View style={{ flex: 1, minWidth: 130 }}>
                <MultiSelectFilterField
                  label={t('Condition')}
                  allLabel={t('All Conditions')}
                  selected={conditionFilters}
                  onChange={setConditionFilters}
                  options={[
                    { id: 'new', label: t('New') },
                    { id: 'used', label: t('Used') },
                  ]}
                />
              </View>
              <View style={{ flex: 1, minWidth: 115 }}>
                <MultiSelectFilterField
                  label={t('Grade')}
                  allLabel={t('All Grades')}
                  selected={gradeFilters}
                  onChange={setGradeFilters}
                  options={UNIT_GRADES.map((g) => ({ id: g, label: g }))}
                />
              </View>
            </View>
            <HorizontalChips
              options={[
                { id: 'all', label: t('All Warranty') },
                { id: 'with_warranty', label: t('With Warranty') },
                { id: 'no_warranty', label: t('No Warranty') },
              ]}
              selected={warrantyFilter}
              onSelect={(v) => setWarrantyFilter(v as typeof warrantyFilter)}
            />
            <DateRangeFilterBar
              range={dateRange}
              onRangeChange={setDateRange}
              customStartDate={customStartDate}
              onCustomStartChange={setCustomStartDate}
              customEndDate={customEndDate}
              onCustomEndChange={setCustomEndDate}
              presets={SHORT_DATE_RANGE_PRESETS}
            />
          </View>

          <KeyboardAwareScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12, gap: 10 }}>
            {errorMsg ? (
              <View style={[styles.errBox, { backgroundColor: tokens.roseBg, borderColor: tokens.roseBorder }]}>
                <Text style={{ fontSize: 12, color: tokens.roseText, fontWeight: '600' }}>{errorMsg}</Text>
              </View>
            ) : null}

            {showAddForm && (
              <View style={[styles.addPanel, { backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {(['new', 'used'] as const).map((cond) => {
                    const active = addCondition === cond;
                    return (
                      <TouchableOpacity
                        key={cond}
                        onPress={() => setAddCondition(cond)}
                        style={[
                          styles.condBtn,
                          {
                            backgroundColor: active ? tokens.palette.accent : tokens.card,
                            borderColor: active ? tokens.palette.accent : tokens.border,
                          },
                        ]}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '700', color: active ? '#fff' : tokens.text }}>
                          {cond === 'new' ? t('New (Bulk Paste)') : t('Used / Second-Hand')}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label={t('Unit Cost (₹)')}
                      keyboardType="decimal-pad"
                      value={addCost}
                      onChangeText={setAddCost}
                      placeholder="0"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <LabeledInput
                      label={t('Warranty (Months)')}
                      keyboardType="numeric"
                      value={addWarranty}
                      onChangeText={setAddWarranty}
                      placeholder="12"
                    />
                  </View>
                </View>

                <HorizontalChips
                  options={WARRANTY_PRESETS.map((w) => ({ id: String(w.months), label: t(w.label) }))}
                  selected={addWarranty}
                  onSelect={setAddWarranty}
                />

                {addCondition === 'new' ? (
                  <View style={{ gap: 6 }}>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: tokens.text }}>
                      {isImei
                        ? t('IMEI List (SRNo | IMEI 1 | IMEI 2)')
                        : (isDualSerial
                            ? t('AC Serials (Srno-Indoor | Srno-Outdoor)')
                            : t('Serial Numbers (one per line)'))}
                    </Text>
                    <TextInput
                      multiline
                      numberOfLines={4}
                      value={bulkText}
                      onChangeText={setBulkText}
                      placeholder={
                        isImei
                          ? 'C02X9988 | 356938035643809 | 356938035643817\n352099001761481'
                          : (isDualSerial ? 'IND-001 | OUT-001\nIND-002 | OUT-002' : 'SN001\nSN002')
                      }
                      placeholderTextColor={tokens.textMuted}
                      style={[
                        styles.textArea,
                        { backgroundColor: tokens.inputBg, borderColor: tokens.border, color: tokens.text },
                      ]}
                    />
                    <Text style={{ fontSize: 11, color: parsedBulk.invalidEntries.length > 0 ? tokens.roseText : tokens.emeraldText }}>
                      {t('Valid')}: {parsedBulk.validEntries.length} • {t('Invalid')}: {parsedBulk.invalidEntries.length}
                    </Text>
                  </View>
                ) : (
                  <View style={{ gap: 8 }}>
                    {isImei && (
                      <LabeledInput
                        label={t('SR No. *')}
                        value={singleSrNo}
                        onChangeText={setSingleSrNo}
                      />
                    )}
                    <LabeledInput
                      label={isImei ? t('Primary IMEI 1 *') : (isDualSerial ? t('Srno-Indoor *') : t('Serial Number *'))}
                      value={singlePrimary}
                      onChangeText={setSinglePrimary}
                    />
                    {hasSecondary && (
                      <LabeledInput
                        label={isImei ? t('Secondary IMEI 2') : t('Srno-Outdoor (Optional)')}
                        value={singleImei2}
                        onChangeText={setSingleImei2}
                      />
                    )}
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <LabeledInput
                          label={t('Battery Health (%)')}
                          keyboardType="numeric"
                          value={addBattery}
                          onChangeText={setAddBattery}
                          placeholder="85"
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 11.5, fontWeight: '600', color: tokens.textSecondary, marginBottom: 4 }}>
                          {t('Grade')}
                        </Text>
                        <HorizontalChips
                          options={UNIT_GRADES.map((g) => ({ id: g, label: g }))}
                          selected={addGrade}
                          onSelect={(val) => setAddGrade(val as 'A' | 'B' | 'C')}
                        />
                      </View>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <LabeledInput label={t('Seller Name')} value={addSellerName} onChangeText={setAddSellerName} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <LabeledInput
                          label={t('Seller Phone')}
                          keyboardType="phone-pad"
                          value={addSellerPhone}
                          onChangeText={setAddSellerPhone}
                        />
                      </View>
                    </View>
                    <HorizontalChips
                      options={ID_PROOF_TYPES.map((tp) => ({ id: tp, label: t(tp) }))}
                      selected={addSellerIdType}
                      onSelect={setAddSellerIdType}
                    />
                    <LabeledInput label={t('ID Proof Number')} value={addSellerIdNum} onChangeText={setAddSellerIdNum} />
                  </View>
                )}

                <ThemedButton
                  title={t('Save Opening Stock')}
                  variant="emerald"
                  loading={savingAdd}
                  onPress={handleAddUnits}
                />
              </View>
            )}

            {loading ? (
              <SkeletonCardList count={4} columns={1} />
            ) : filteredUnits.length === 0 ? (
              <Text style={{ textAlign: 'center', color: tokens.textMuted, paddingVertical: 24, fontSize: 12.5 }}>
                {t('No IMEI/Serial units recorded yet.')}
              </Text>
            ) : (
              filteredUnits.map((u) => {
                const uid = String(u.id || u._id || '');
                const isCostOpen = costTargetUnitId === uid;
                const isEditingThis = editingUnitId === uid;
                const warLabel = formatWarrantyLabel(u.warrantyMonths);
                return (
                  <View key={uid} style={[styles.unitCard, { borderColor: tokens.border, backgroundColor: tokens.card }]}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={{ fontSize: 13.5, fontWeight: '800', color: tokens.text }}>
                          {isDualSerial
                            ? `In: ${u.serialNumber}${u.imei2 ? ` / Out: ${u.imei2}` : ''}`
                            : `${u.serialNumber}${u.imei2 ? ` / ${u.imei2}` : ''}${u.srNo ? ` (${u.srNo})` : ''}`}
                        </Text>
                        <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                          {u.condition === 'used'
                            ? `${t('Used')}${u.grade ? ` • ${t('Grade')} ${u.grade}` : ''}${u.batteryHealth ? ` • ${u.batteryHealth}%` : ''}`
                            : t('New')}
                          {warLabel ? ` • ${warLabel}` : ''}
                        </Text>
                      </View>
                      <Badge label={t(STATUS_LABEL[u.status] || u.status)} tone={STATUS_TONE[u.status] || 'accent'} />
                    </View>

                    <Text style={{ fontSize: 11.5, color: tokens.textSecondary }}>
                      {t('Purchase')}: ₹{formatIndianCurrency(u.purchaseCost || 0)}
                      {(u.repairCostTotal || 0) > 0 ? ` + ${t('Repair')}: ₹${formatIndianCurrency(u.repairCostTotal)}` : ''}
                      {` = `}
                      <Text style={{ fontWeight: '800', color: tokens.text }}>
                        ₹{formatIndianCurrency(u.totalCost || u.purchaseCost || 0)}
                      </Text>
                    </Text>

                    {u.soldInvoiceNumber ? (
                      <Text style={{ fontSize: 11, color: tokens.palette.accent }}>
                        {t('Sold on')}: {u.soldInvoiceNumber}{u.customerName ? ` (${u.customerName})` : ''}
                      </Text>
                    ) : u.purchaseNumber ? (
                      <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                        {t('Purchase')}: {u.purchaseNumber}
                      </Text>
                    ) : null}

                    {u.seller?.name ? (
                      <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                        {t('Seller')}: {u.seller.name}{u.seller.phone ? ` (${u.seller.phone})` : ''}
                      </Text>
                    ) : null}

                    <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', paddingTop: 4 }}>
                      <ThemedButton
                        title={isCostOpen ? t('Hide Repair') : t('+ Repair Cost')}
                        variant="secondary"
                        compact
                        onPress={() => setCostTargetUnitId(isCostOpen ? '' : uid)}
                      />
                      <ThemedButton
                        title={isEditingThis ? t('Close Edit') : t('Edit')}
                        variant="secondary"
                        compact
                        onPress={() => {
                          if (isEditingThis) {
                            setEditingUnitId('');
                          } else {
                            setEditingUnitId(uid);
                            setEditSerial(u.serialNumber || '');
                            setEditImei2(u.imei2 || '');
                            setEditSrNo(u.srNo || '');
                            setEditBattery(u.batteryHealth !== null && u.batteryHealth !== undefined ? String(u.batteryHealth) : '');
                            setEditGrade(u.grade || '');
                            setEditWarranty(String(u.warrantyMonths || 0));
                            setEditNotes(u.notes || '');
                          }
                        }}
                      />
                      {u.status === 'in_stock' && !u.purchaseId && (
                        <ThemedButton
                          title={t('Delete')}
                          variant="danger"
                          compact
                          onPress={() => setDeletingUnit(u)}
                        />
                      )}
                    </View>

                    {isEditingThis && (
                      <View style={[styles.subPanel, { backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}>
                        {isImei && <LabeledInput label={t('SR No. *')} value={editSrNo} onChangeText={setEditSrNo} />}
                        <LabeledInput
                          label={isImei ? t('IMEI 1') : (isDualSerial ? t('Srno-Indoor') : t('Serial'))}
                          value={editSerial}
                          onChangeText={setEditSerial}
                        />
                        {hasSecondary && (
                          <LabeledInput
                            label={isImei ? t('IMEI 2') : t('Srno-Outdoor')}
                            value={editImei2}
                            onChangeText={setEditImei2}
                          />
                        )}
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <View style={{ flex: 1 }}>
                            <LabeledInput label={t('Warranty (Months)')} keyboardType="numeric" value={editWarranty} onChangeText={setEditWarranty} />
                          </View>
                          {u.condition === 'used' && (
                            <View style={{ flex: 1 }}>
                              <LabeledInput label={t('Battery %')} keyboardType="numeric" value={editBattery} onChangeText={setEditBattery} />
                            </View>
                          )}
                        </View>
                        <LabeledInput label={t('Notes')} value={editNotes} onChangeText={setEditNotes} />
                        <ThemedButton
                          title={t('Save Unit Changes')}
                          variant="emerald"
                          compact
                          loading={savingEdit}
                          onPress={() => handleSaveEdit(uid)}
                        />
                      </View>
                    )}

                    {isCostOpen && (
                      <View style={[styles.subPanel, { backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}>
                        {Array.isArray(u.costs) && u.costs.length > 0 && (
                          <View style={{ gap: 4, marginBottom: 4 }}>
                            {u.costs.map((c) => (
                              <Text key={c.id} style={{ fontSize: 11, color: tokens.textSecondary }}>
                                • {c.title} ({c.category}): ₹{formatIndianCurrency(c.amount)}
                              </Text>
                            ))}
                          </View>
                        )}
                        <HorizontalChips
                          options={UNIT_COST_CATEGORIES.map((cat) => ({ id: cat, label: t(cat) }))}
                          selected={costCategory}
                          onSelect={setCostCategory}
                        />
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <View style={{ flex: 1.3 }}>
                            <LabeledInput
                              label={t('Description *')}
                              value={costTitle}
                              onChangeText={setCostTitle}
                              placeholder={t('Screen / Battery / Service')}
                            />
                          </View>
                          <View style={{ flex: 0.7 }}>
                            <LabeledInput
                              label={t('Amount (₹) *')}
                              keyboardType="decimal-pad"
                              value={costAmount}
                              onChangeText={setCostAmount}
                            />
                          </View>
                        </View>
                        <HorizontalChips
                          options={['Cash', 'UPI', 'Bank Transfer'].map((pm) => ({ id: pm, label: t(pm) }))}
                          selected={costPaymentMode}
                          onSelect={setCostPaymentMode}
                        />
                        <ThemedButton
                          title={t('Add Repair / Expense Cost')}
                          variant="primary"
                          compact
                          loading={savingCost}
                          onPress={() => handleAddCost(uid)}
                        />
                      </View>
                    )}
                  </View>
                );
              })
            )}
          </KeyboardAwareScrollView>
        </View>
      </KeyboardModalOverlay>

      <ConfirmDialog
        visible={Boolean(deletingUnit)}
        title={t('Delete Opening Unit?')}
        message={t('Remove "{{serial}}" from stock?', { serial: deletingUnit?.serialNumber || '' })}
        confirmLabel={t('Delete')}
        loading={deletingBusy}
        onCancel={() => setDeletingUnit(null)}
        onConfirm={handleConfirmDeleteUnit}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.58)', justifyContent: 'center', padding: 12 },
  card: { flex: 1, maxHeight: '92%', borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
  kpiStrip: { flexDirection: 'row', borderBottomWidth: 1, paddingHorizontal: 12, paddingVertical: 8, gap: 12 },
  kpiItem: { flex: 1 },
  toolbar: { flexDirection: 'row', gap: 8, padding: 12, borderBottomWidth: 1, alignItems: 'center' },
  searchInput: { flex: 1, height: 38, borderWidth: 1, borderRadius: 9, paddingHorizontal: 10, fontSize: 12.5 },
  errBox: { padding: 10, borderRadius: 10, borderWidth: 1 },
  addPanel: { padding: 10, borderRadius: 12, borderWidth: 1, gap: 8 },
  condBtn: { flex: 1, paddingVertical: 8, borderRadius: 9, borderWidth: 1, alignItems: 'center' },
  textArea: { borderWidth: 1, borderRadius: 9, padding: 10, fontSize: 12.5, minHeight: 84, textAlignVertical: 'top' },
  unitCard: { padding: 10, borderRadius: 12, borderWidth: 1, gap: 6 },
  subPanel: { padding: 8, borderRadius: 10, borderWidth: 1, gap: 6, marginTop: 4 },
});
