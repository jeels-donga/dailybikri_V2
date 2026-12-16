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
import { centeredContentStyle, useResponsive } from '../utils/responsive';
import { formatIndianCurrency } from '../utils/formatters';
import {
  formatWarrantyLabel,
  normalizeIdentifier,
  normalizeTrackingType,
} from '../utils/unitTracking';
import type { InventoryUnit, UnitSnapshot } from '../types';
import {
  Badge,
  HorizontalChips,
  KeyboardAwareScrollView,
  KeyboardModalOverlay,
  ModalHeader,
  ThemedButton,
} from './UIPrimitives';
import { SkeletonLedgerList } from './Skeleton';

export interface SaleUnitPickerModalProps {
  visible: boolean;
  productId: string;
  productName: string;
  variantId?: string;
  variantTitle?: string;
  trackingType?: string;
  requiredQty?: number;
  initialSelectedIds?: string[];
  initialUnitSnapshots?: UnitSnapshot[];
  allowQtySync?: boolean;
  onConfirm: (result: {
    unitIds: string[];
    unitSnapshots: UnitSnapshot[];
    avgCostPrice: number;
    selectedCount: number;
  }) => void;
  onClose: () => void;
}

export default function SaleUnitPickerModal({
  visible,
  productId,
  productName,
  variantId = '',
  variantTitle = '',
  trackingType = 'serial',
  requiredQty = 1,
  initialSelectedIds = [],
  initialUnitSnapshots = [],
  allowQtySync = true,
  onConfirm,
  onClose,
}: SaleUnitPickerModalProps) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const r = useResponsive();

  const [units, setUnits] = useState<InventoryUnit[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [search, setSearch] = useState('');
  const [conditionFilter, setConditionFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const normType = normalizeTrackingType(trackingType);
  const isImei = normType === 'imei';
  const isDualSerial = normType === 'dual_serial';
  const targetQty = Math.max(1, Math.floor(Number(requiredQty) || 1));

  useEffect(() => {
    if (!visible) return;
    setSelectedIds(Array.isArray(initialSelectedIds) ? initialSelectedIds.map(String) : []);
    setSearch('');
    setConditionFilter('all');
    setErrorMsg('');
  }, [visible, productId, variantId]);

  useEffect(() => {
    if (!visible || !productId) return;
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setErrorMsg('');
      try {
        const params = new URLSearchParams({
          productId: String(productId),
          status: 'in_stock',
        });
        if (variantId) params.set('variantId', String(variantId));
        const { res, data } = await fetchAllPages<{
          success?: boolean;
          units?: InventoryUnit[];
          message?: string;
        }>(`/api/inventory-units?${params.toString()}`, 'units');

        if (!cancelled) {
          if (res.ok && data.success) {
            const fetched = Array.isArray(data.units) ? data.units : [];
            const seen = new Set(fetched.map((u) => String(u.id || u._id || '')));
            const extras: InventoryUnit[] = (Array.isArray(initialUnitSnapshots) ? initialUnitSnapshots : [])
              .filter((snap) => snap?.unitId && !seen.has(String(snap.unitId)))
              .map((snap) => ({
                id: String(snap.unitId),
                productId: String(productId),
                variantId: String(variantId || ''),
                trackingType: (normType !== 'none' ? normType : 'serial') as InventoryUnit['trackingType'],
                serialNumber: snap.serialNumber || '',
                imei2: snap.imei2 || '',
                srNo: snap.srNo || '',
                condition: snap.condition === 'used' ? 'used' : 'new',
                grade: (snap.grade as 'A' | 'B' | 'C' | '') || '',
                purchaseCost: Number(snap.costPrice) || 0,
                repairCostTotal: 0,
                totalCost: Number(snap.costPrice) || 0,
                warrantyMonths: Number(snap.warrantyMonths) || 0,
                status: 'in_stock',
              }));
            setUnits([...extras, ...fetched]);
          } else {
            setErrorMsg(data.message || t('Failed to load IMEI/Serial units.'));
          }
        }
      } catch {
        if (!cancelled) setErrorMsg(t('Network error loading units.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [visible, productId, variantId]);

  const filteredUnits = useMemo(() => {
    const q = search.trim().toLowerCase();
    return units.filter((u) => {
      if (conditionFilter !== 'all' && u.condition !== conditionFilter) return false;
      if (!q) return true;
      return (
        String(u.serialNumber || '').toLowerCase().includes(q) ||
        String(u.imei2 || '').toLowerCase().includes(q) ||
        String(u.srNo || '').toLowerCase().includes(q) ||
        String(u.grade || '').toLowerCase().includes(q) ||
        String(u.notes || '').toLowerCase().includes(q)
      );
    });
  }, [units, search, conditionFilter]);

  const toggleId = (rawId: string) => {
    const uid = String(rawId || '');
    if (!uid) return;
    setSelectedIds((prev) => (prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]));
  };

  const handleSearchSubmit = () => {
    const cleaned = normalizeIdentifier(search, normType).toLowerCase();
    if (!cleaned) return;
    const exact = units.find(
      (u) =>
        String(u.serialNumber || '').toLowerCase() === cleaned ||
        String(u.imei2 || '').toLowerCase() === cleaned ||
        String(u.srNo || '').toLowerCase() === cleaned
    );
    if (exact) {
      const uid = String(exact.id || exact._id || '');
      if (uid && !selectedIds.includes(uid)) {
        setSelectedIds((prev) => [...prev, uid]);
      }
      setSearch('');
      setErrorMsg('');
    } else {
      setErrorMsg(t('No in-stock unit matched "{{code}}".', { code: search.trim() }));
    }
  };

  const selectedUnits = useMemo(() => {
    const map = new Map(units.map((u) => [String(u.id || u._id || ''), u]));
    return selectedIds.map((id) => map.get(String(id))).filter(Boolean) as InventoryUnit[];
  }, [units, selectedIds]);

  const avgCostPrice = useMemo(() => {
    if (selectedUnits.length === 0) return 0;
    const total = selectedUnits.reduce(
      (sum, u) => sum + Math.max(0, Number(u.totalCost || u.purchaseCost || 0)),
      0
    );
    return Math.round((total / selectedUnits.length) * 100) / 100;
  }, [selectedUnits]);

  const handleConfirm = () => {
    if (selectedUnits.length === 0) {
      setErrorMsg(
        isImei ? t('Select at least one IMEI to continue.') : t('Select at least one Serial number to continue.')
      );
      return;
    }
    if (!allowQtySync && selectedUnits.length !== targetQty) {
      setErrorMsg(t('Please select exactly {{qty}} unit(s).', { qty: targetQty }));
      return;
    }
    const snapshots: UnitSnapshot[] = selectedUnits.map((u) => ({
      unitId: String(u.id || u._id),
      serialNumber: u.serialNumber,
      imei2: u.imei2 || '',
      srNo: u.srNo || '',
      condition: u.condition || 'new',
      grade: u.grade || '',
      warrantyMonths: Number(u.warrantyMonths) || 0,
      costPrice: Number(u.totalCost || u.purchaseCost || 0),
    }));
    onConfirm({
      unitIds: snapshots.map((s) => s.unitId),
      unitSnapshots: snapshots,
      avgCostPrice,
      selectedCount: snapshots.length,
    });
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardModalOverlay style={[styles.overlay, centeredContentStyle(r)]}>
        <View style={[styles.card, { backgroundColor: tokens.card, borderColor: tokens.border }]}>
          <ModalHeader
            title={
              isImei
                ? t('Select IMEI Units for Sale')
                : (isDualSerial ? t('Select AC Units for Sale') : t('Select Serial Units for Sale'))
            }
            subtitle={`${productName}${variantTitle ? ` • ${variantTitle}` : ''} (${t('Needed Qty')}: ${targetQty})`}
            onClose={onClose}
          />

          <View style={[styles.searchRow, { borderBottomColor: tokens.border }]}>
            <TextInput
              value={search}
              onChangeText={setSearch}
              onSubmitEditing={handleSearchSubmit}
              returnKeyType="search"
              placeholder={
                isImei
                  ? t('Scan or search IMEI 1 / IMEI 2 / SR No....')
                  : (isDualSerial ? t('Scan or search Srno-Indoor / Srno-Outdoor...') : t('Scan or search Serial number...'))
              }
              placeholderTextColor={tokens.textMuted}
              style={[
                styles.searchInput,
                { backgroundColor: tokens.inputBg, borderColor: tokens.border, color: tokens.text },
              ]}
            />
            {isImei && (
              <HorizontalChips
                options={[
                  { id: 'all', label: t('All') },
                  { id: 'new', label: t('New') },
                  { id: 'used', label: t('Used') },
                ]}
                selected={conditionFilter}
                onSelect={setConditionFilter}
              />
            )}
            <Text style={{ fontSize: 11.5, color: tokens.textSecondary }}>
              {t('Selected')}: {selectedUnits.length} / {targetQty}
              {avgCostPrice > 0 ? ` • ${t('Avg Cost')}: ₹${formatIndianCurrency(avgCostPrice)}` : ''}
            </Text>
            {errorMsg ? (
              <Text style={{ fontSize: 11.5, color: tokens.roseText, fontWeight: '600' }}>{errorMsg}</Text>
            ) : null}
          </View>

          <KeyboardAwareScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12, gap: 8 }}>
            {loading ? (
              <SkeletonLedgerList count={5} />
            ) : filteredUnits.length === 0 ? (
              <Text style={{ textAlign: 'center', color: tokens.textMuted, paddingVertical: 24, fontSize: 12.5 }}>
                {t('No in-stock units found for this item.')}
              </Text>
            ) : (
              filteredUnits.map((u) => {
                const uid = String(u.id || u._id || '');
                const checked = selectedIds.includes(uid);
                const warLabel = formatWarrantyLabel(u.warrantyMonths);
                return (
                  <TouchableOpacity
                    key={uid}
                    onPress={() => toggleId(uid)}
                    style={[
                      styles.unitBtn,
                      {
                        borderColor: checked ? tokens.palette.accent : tokens.border,
                        backgroundColor: checked ? tokens.palette.accentSoft : tokens.card,
                      },
                    ]}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={{ fontSize: 13, fontWeight: '800', color: tokens.text }}>
                        {isDualSerial
                          ? `In: ${u.serialNumber}${u.imei2 ? ` / Out: ${u.imei2}` : ''}`
                          : `${u.serialNumber}${u.imei2 ? ` / ${u.imei2}` : ''}${u.srNo ? ` (${u.srNo})` : ''}`}
                      </Text>
                      <Text style={{ fontSize: 11, color: tokens.textSecondary }}>
                        {t('Cost')}: ₹{formatIndianCurrency(u.totalCost || u.purchaseCost || 0)}
                        {u.batteryHealth ? ` • ${u.batteryHealth}% ${t('Battery')}` : ''}
                        {warLabel ? ` • ${warLabel}` : ''}
                      </Text>
                    </View>
                    <Badge
                      label={checked ? t('Selected') : (u.condition === 'used' ? `${t('Used')}${u.grade ? ` ${u.grade}` : ''}` : t('New'))}
                      tone={checked ? 'accent' : u.condition === 'used' ? 'amber' : 'emerald'}
                    />
                  </TouchableOpacity>
                );
              })
            )}
          </KeyboardAwareScrollView>

          <View style={[styles.footer, { borderTopColor: tokens.border, backgroundColor: tokens.cardSecondary }]}>
            <ThemedButton title={t('Cancel')} variant="secondary" compact onPress={onClose} style={{ flex: 1 }} />
            <ThemedButton
              title={t('Confirm ({{count}} Selected)', { count: selectedUnits.length })}
              variant="emerald"
              compact
              onPress={handleConfirm}
              style={{ flex: 1.5 }}
            />
          </View>
        </View>
      </KeyboardModalOverlay>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.58)', justifyContent: 'center', padding: 12 },
  card: { flex: 1, maxHeight: '88%', borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
  searchRow: { padding: 12, gap: 8, borderBottomWidth: 1 },
  searchInput: { height: 40, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 12.5 },
  unitBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 10, borderRadius: 11, borderWidth: 1.5, gap: 8 },
  footer: { flexDirection: 'row', gap: 8, padding: 12, borderTopWidth: 1 },
});
