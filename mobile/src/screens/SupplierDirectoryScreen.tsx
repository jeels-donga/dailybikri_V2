import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Purchase, Supplier } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { formatIndianCurrency, paginate } from '../utils/formatters';
import { SUPPLIER_PAYMENT_TERMS } from '../utils/supplierAutomation';
import { matchesMultiFilter } from '../utils/filterUtils';
import {
  Badge,
  Card,
  ConfirmDialog,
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
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';

export interface SupplierDirectoryScreenProps {
  suppliers: Supplier[];
  purchases: Purchase[];
  onRefresh: () => Promise<void>;
  onOpenLedger: (supplier: Supplier) => void;
  onOpenOutstanding: (supplier: Supplier) => void;
  onOpenPayments: (supplier: Supplier) => void;
  onOpenPurchases: (supplier: Supplier) => void;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const EMPTY_FORM = {
  name: '',
  companyName: '',
  contactPerson: '',
  phone: '',
  altPhone: '',
  email: '',
  gstin: '',
  pan: '',
  address: '',
  city: '',
  state: '',
  pincode: '',
  paymentTerms: 'Due on Receipt',
  creditLimit: '',
  openingBalance: '',
  bankName: '',
  accountNumber: '',
  ifscCode: '',
  upiId: '',
  status: 'ACTIVE' as 'ACTIVE' | 'INACTIVE',
  notes: '',
};

export default function SupplierDirectoryScreen({
  suppliers,
  purchases,
  onRefresh,
  onOpenLedger,
  onOpenOutstanding,
  onOpenPayments,
  onOpenPurchases,
  onShowToast,
}: SupplierDirectoryScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);
  const [search, setSearch] = useState('');
  const [filterModes, setFilterModes] = useState<string[]>([]);
  const [paymentTermsFilters, setPaymentTermsFilters] = useState<string[]>([]);
  const [locationFilters, setLocationFilters] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [saving, setSaving] = useState(false);

  const [deletingSup, setDeletingSup] = useState<Supplier | null>(null);
  const [deleting, setDeleting] = useState(false);

  const billStatsBySupplier = useMemo(() => {
    const map = new Map<string, { count: number; total: number }>();
    (purchases || []).forEach((p) => {
      if (p.status === 'DRAFT') return;
      const sid = String(p.supplier?.id || '');
      if (!sid) return;
      const prev = map.get(sid) || { count: 0, total: 0 };
      prev.count += 1;
      prev.total += Number(p.grandTotal) || 0;
      map.set(sid, prev);
    });
    return map;
  }, [purchases]);

  const metrics = useMemo(() => {
    const totalCount = (suppliers || []).length;
    const activeCount = (suppliers || []).filter((s) => (s.status || 'ACTIVE') === 'ACTIVE').length;
    const totalPayable = (suppliers || []).reduce((sum, s) => sum + Math.max(0, Number(s.balance) || 0), 0);
    const overLimitCount = (suppliers || []).filter(
      (s) => Number(s.creditLimit) > 0 && Number(s.balance) > Number(s.creditLimit)
    ).length;
    return { totalCount, activeCount, totalPayable, overLimitCount };
  }, [suppliers]);

  const paymentTermsOptions = useMemo(() => {
    const terms = new Set<string>(SUPPLIER_PAYMENT_TERMS);
    (suppliers || []).forEach((s) => {
      if (s.paymentTerms) terms.add(s.paymentTerms);
    });
    return Array.from(terms).map((tm) => ({ id: tm, label: t(tm) }));
  }, [suppliers, t]);

  const locationOptions = useMemo(() => {
    const locs = new Set<string>();
    (suppliers || []).forEach((s) => {
      const loc = (s.city || s.state || '').trim();
      if (loc) locs.add(loc);
    });
    return Array.from(locs).sort().map((loc) => ({ id: loc, label: loc }));
  }, [suppliers]);

  const filteredSuppliers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (suppliers || []).filter((s) => {
      const bal = Number(s.balance) || 0;
      const st = String(s.status || 'ACTIVE').toUpperCase();
      if (filterModes.length > 0) {
        const matchesMode = filterModes.some((fm) => {
          if (fm === 'due') return bal > 0.01;
          if (fm === 'settled') return bal <= 0.01;
          if (fm === 'active') return st === 'ACTIVE';
          if (fm === 'inactive') return st === 'INACTIVE';
          if (fm === 'gst') return String(s.gstin || '').trim().length >= 15;
          if (fm === 'over_limit') return Number(s.creditLimit) > 0 && bal > Number(s.creditLimit);
          return false;
        });
        if (!matchesMode) return false;
      }
      if (paymentTermsFilters.length > 0 && !matchesMultiFilter(paymentTermsFilters, s.paymentTerms || 'Due on Receipt')) {
        return false;
      }
      if (locationFilters.length > 0 && !matchesMultiFilter(locationFilters, (s.city || s.state || '').trim())) {
        return false;
      }

      if (!q) return true;
      return (
        (s.name || '').toLowerCase().includes(q) ||
        (s.companyName || '').toLowerCase().includes(q) ||
        (s.phone || '').toLowerCase().includes(q) ||
        (s.gstin || '').toLowerCase().includes(q) ||
        (s.city || '').toLowerCase().includes(q) ||
        (s.contactPerson || '').toLowerCase().includes(q)
      );
    });
  }, [suppliers, search, filterModes, paymentTermsFilters, locationFilters]);

  const { slice: pagedSuppliers, totalItems, safePage } = useMemo(
    () => paginate(filteredSuppliers, page, 10),
    [filteredSuppliers, page]
  );

  const openAddModal = () => {
    setEditingSupplier(null);
    setForm({ ...EMPTY_FORM });
    setFormOpen(true);
  };

  const openEditModal = (sup: Supplier) => {
    setEditingSupplier(sup);
    setForm({
      name: sup.name || '',
      companyName: sup.companyName || '',
      contactPerson: sup.contactPerson || '',
      phone: sup.phone || '',
      altPhone: sup.altPhone || '',
      email: sup.email || '',
      gstin: sup.gstin || '',
      pan: sup.pan || '',
      address: sup.address || '',
      city: sup.city || '',
      state: sup.state || '',
      pincode: sup.pincode || '',
      paymentTerms: sup.paymentTerms || 'Due on Receipt',
      creditLimit: sup.creditLimit ? String(sup.creditLimit) : '',
      openingBalance: sup.openingBalance !== undefined ? String(sup.openingBalance) : '',
      bankName: sup.bankName || '',
      accountNumber: sup.accountNumber || '',
      ifscCode: sup.ifscCode || '',
      upiId: sup.upiId || '',
      status: String(sup.status || 'ACTIVE').toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      notes: sup.notes || '',
    });
    setFormOpen(true);
  };

  const handleSave = async () => {
    if (!form.name.trim()) {
      onShowToast('error', t('Supplier name is required.'));
      return;
    }
    const isEdit = Boolean(editingSupplier);
    if (isEdit && editingSupplier && isOptimisticRecord(editingSupplier)) {
      onShowToast('error', t('Could not save supplier.'));
      return;
    }

    const payload = {
      ...form,
      name: form.name.trim(),
      gstin: form.gstin.trim().toUpperCase(),
      pan: form.pan.trim().toUpperCase(),
      ifscCode: form.ifscCode.trim().toUpperCase(),
      creditLimit: Number(form.creditLimit) || 0,
      openingBalance: Number(form.openingBalance) || 0,
    };
    const id = editingSupplier ? getEntityId(editingSupplier) : '';
    const tempSupplier: Supplier = isEdit && editingSupplier
      ? {
          ...editingSupplier,
          ...payload,
          id,
          _id: editingSupplier._id || id,
          updatedAt: new Date().toISOString(),
        }
      : {
          ...payload,
          id: createOptimisticId('sup'),
          balance: payload.openingBalance,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

    setFormOpen(false);
    setSaving(false);
    onShowToast('success', isEdit ? t('Supplier updated.') : t('Supplier added.'));

    void runOptimisticDomain({
      actions: [
        isEdit
          ? {
              type: 'update',
              domain: 'suppliers',
              targetId: id,
              patch: tempSupplier as unknown as Record<string, unknown>,
              resolveServerItem: (d: unknown) => (d as { supplier?: Supplier } | undefined)?.supplier,
            }
          : {
              type: 'create',
              domain: 'suppliers',
              tempItem: tempSupplier as unknown as Record<string, unknown>,
              resolveServerItem: (d: unknown) => (d as { supplier?: Supplier } | undefined)?.supplier,
            },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; supplier?: Supplier; error?: string; message?: string }>(
          id ? `/api/suppliers/${id}` : '/api/suppliers',
          {
            method: isEdit ? 'PUT' : 'POST',
            silent: true,
            body: JSON.stringify(payload),
          }
        ),
      scope: 'suppliers',
      errorMessage: t('Could not save supplier.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Could not save supplier.'));
      },
    });
  };

  const handleDelete = async () => {
    if (!deletingSup) return;
    const id = deletingSup.id || deletingSup._id;
    setDeleting(true);
    try {
      const { res, data } = await apiFetch<{ success?: boolean; error?: string; message?: string }>(`/api/suppliers/${id}`, {
        method: 'DELETE',
      });
      if (res.ok && data.success) {
        onShowToast('success', t('Supplier removed.'));
        setDeletingSup(null);
        await onRefresh();
      } else {
        onShowToast('error', data.message || data.error || t('Failed to delete supplier.'));
      }
    } catch {
      onShowToast('error', t('Network error while deleting supplier.'));
    } finally {
      setDeleting(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <View style={styles.root}>
      <FlatList
        key={`sd-${cardCols}`}
        numColumns={cardCols}
        data={pagedSuppliers}
        keyExtractor={(item, idx) => String(item.id || item._id || idx)}
        columnWrapperStyle={cardCols > 1 ? { gap: 10 } : undefined}
        contentContainerStyle={[
          styles.listContent,
          centeredContentStyle(r),
          { paddingHorizontal: r.paddingX },
        ]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
        ListHeaderComponent={
          <View style={styles.headerSection}>
            <Card style={styles.headerCard}>
              <View style={[styles.headerRow, { flexWrap: 'wrap' }]}>
                <View style={{ flex: 1, minWidth: 180 }}>
                  <Text style={[styles.title, { color: tokens.text }]}>{t('Add / Edit Supplier')}</Text>
                  <Text style={[styles.subtitle, { color: tokens.textMuted }]}>
                    {t('Master directory, GSTIN, credit terms & bank details')}
                  </Text>
                </View>
                <ThemedButton title={t('Add Supplier')} icon="add-circle-outline" compact onPress={openAddModal} />
              </View>

              <View style={[styles.kpiGrid, { flexWrap: 'wrap' }]}>
                <View style={[styles.kpiBox, r.isMobile ? { minWidth: '46%' } : undefined, { backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}>
                  <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Suppliers')}</Text>
                  <Text style={[styles.kpiVal, { color: tokens.text }]}>{metrics.totalCount}</Text>
                </View>
                <View style={[styles.kpiBox, r.isMobile ? { minWidth: '46%' } : undefined, { backgroundColor: tokens.roseBg, borderColor: tokens.roseBorder }]}>
                  <Text style={[styles.kpiLabel, { color: tokens.roseText }]}>{t('Total Payable')}</Text>
                  <Text style={[styles.kpiVal, { color: tokens.roseText }]}>
                    ₹{formatIndianCurrency(metrics.totalPayable, 0)}
                  </Text>
                </View>
                <View style={[styles.kpiBox, r.isMobile ? { minWidth: '46%' } : undefined, { backgroundColor: tokens.emeraldBg, borderColor: tokens.emeraldBorder }]}>
                  <Text style={[styles.kpiLabel, { color: tokens.emeraldText }]}>{t('Active')}</Text>
                  <Text style={[styles.kpiVal, { color: tokens.emeraldText }]}>{metrics.activeCount}</Text>
                </View>
                <View style={[styles.kpiBox, r.isMobile ? { minWidth: '46%' } : undefined, { backgroundColor: tokens.amberBg, borderColor: tokens.amberBorder }]}>
                  <Text style={[styles.kpiLabel, { color: tokens.amberText }]}>{t('Over Limit')}</Text>
                  <Text style={[styles.kpiVal, { color: tokens.amberText }]}>{metrics.overLimitCount}</Text>
                </View>
              </View>

              <LabeledInput
                placeholder={t('Search name, company, phone, GSTIN, city...')}
                value={search}
                onChangeText={(v) => {
                  setSearch(v);
                  setPage(1);
                }}
                leftIcon="search-outline"
              />

              <HorizontalChips
                multiple
                allId="all"
                options={[
                  { id: 'all', label: t('All') },
                  { id: 'due', label: t('Payable > 0') },
                  { id: 'settled', label: t('Settled / Adv') },
                  { id: 'active', label: t('Active') },
                  { id: 'gst', label: t('GSTIN') },
                  { id: 'over_limit', label: t('Over Limit') },
                  { id: 'inactive', label: t('Inactive') },
                ]}
                selectedValues={filterModes}
                onSelectValues={(next) => {
                  setFilterModes(next);
                  setPage(1);
                }}
              />
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                <View style={{ flex: 1, minWidth: 145 }}>
                  <MultiSelectFilterField
                    label={t('Payment Terms')}
                    allLabel={t('All Terms')}
                    selected={paymentTermsFilters}
                    onChange={(next) => {
                      setPaymentTermsFilters(next);
                      setPage(1);
                    }}
                    options={paymentTermsOptions}
                  />
                </View>
                {locationOptions.length > 0 && (
                  <View style={{ flex: 1, minWidth: 145 }}>
                    <MultiSelectFilterField
                      label={t('City / State')}
                      allLabel={t('All Locations')}
                      searchable
                      selected={locationFilters}
                      onChange={(next) => {
                        setLocationFilters(next);
                        setPage(1);
                      }}
                      options={locationOptions}
                    />
                  </View>
                )}
              </View>
            </Card>
          </View>
        }
        renderItem={({ item }) => {
          const sid = String(item.id || item._id || '');
          const bal = Number(item.balance) || 0;
          const limit = Number(item.creditLimit) || 0;
          const overLimit = limit > 0 && bal > limit;
          const stats = billStatsBySupplier.get(sid) || { count: 0, total: 0 };

          return (
            <View style={{ flex: 1, maxWidth: cardCols > 1 ? `${100 / cardCols}%` : '100%', minWidth: 0 }}>
              <Card style={[styles.itemCard, cardCols > 1 ? { height: '100%' } : undefined]}>
                <View style={styles.itemTop}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <View style={styles.nameRow}>
                      <Text style={[styles.itemName, { color: tokens.text }]} numberOfLines={1}>
                        {item.name}
                      </Text>
                      <Badge
                        label={String(item.status || 'ACTIVE').toUpperCase() === 'INACTIVE' ? t('INACTIVE') : t('ACTIVE')}
                        tone={String(item.status || 'ACTIVE').toUpperCase() === 'INACTIVE' ? 'neutral' : 'emerald'}
                      />
                    </View>
                    {item.companyName ? (
                      <Text style={[styles.itemMeta, { color: tokens.textSecondary }]}>{item.companyName}</Text>
                    ) : null}
                    <Text style={[styles.itemMeta, { color: tokens.textMuted }]}>
                      {item.phone || t('No phone')}
                      {item.gstin ? `  •  ${t('GSTIN: {{gstin}}', { gstin: item.gstin })}` : ''}
                      {item.city ? `  •  ${item.city}` : ''}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Badge
                      label={
                        bal > 0.01
                          ? t('Due ₹{{amount}}', { amount: formatIndianCurrency(bal, 0) })
                          : bal < -0.01
                          ? t('Adv ₹{{amount}}', { amount: formatIndianCurrency(Math.abs(bal), 0) })
                          : t('Settled')
                      }
                      tone={bal > 0.01 ? 'rose' : bal < -0.01 ? 'blue' : 'emerald'}
                    />
                    {overLimit ? (
                      <Text style={{ fontSize: 10, fontWeight: '700', color: tokens.amberText, marginTop: 4 }}>
                        {t('Over Credit Limit!')}
                      </Text>
                    ) : null}
                  </View>
                </View>

                <View style={[styles.metaStrip, { backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}>
                  <Text style={[styles.metaStripText, { color: tokens.textSecondary }]}>
                    {t('Terms: {{terms}}', { terms: t(item.paymentTerms || 'Due on Receipt') })}
                  </Text>
                  <Text style={[styles.metaStripText, { color: tokens.textSecondary }]}>
                    {t('Bills: {{count}} (₹{{total}})', {
                      count: stats.count,
                      total: formatIndianCurrency(stats.total, 0),
                    })}
                  </Text>
                  {limit > 0 ? (
                    <Text style={[styles.metaStripText, { color: tokens.textSecondary }]}>
                      {t('Limit: ₹{{amount}}', { amount: formatIndianCurrency(limit, 0) })}
                    </Text>
                  ) : null}
                </View>

                <View style={styles.actionRow}>
                  <TouchableOpacity
                    onPress={() => openEditModal(item)}
                    style={[styles.actionBtn, { borderColor: tokens.borderStrong, backgroundColor: tokens.cardSecondary }]}
                  >
                    <Text style={[styles.actionBtnText, { color: tokens.text }]}>{t('Edit')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => onOpenLedger(item)}
                    style={[styles.actionBtn, { borderColor: tokens.blueBorder, backgroundColor: tokens.blueBg }]}
                  >
                    <Text style={[styles.actionBtnText, { color: tokens.blueText }]}>{t('Ledger')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => onOpenOutstanding(item)}
                    style={[styles.actionBtn, { borderColor: tokens.amberBorder, backgroundColor: tokens.amberBg }]}
                  >
                    <Text style={[styles.actionBtnText, { color: tokens.amberText }]}>{t('Due')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => onOpenPayments(item)}
                    style={[styles.actionBtn, { borderColor: tokens.emeraldBorder, backgroundColor: tokens.emeraldBg }]}
                  >
                    <Text style={[styles.actionBtnText, { color: tokens.emeraldText }]}>{t('Payments')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => onOpenPurchases(item)}
                    style={[styles.actionBtn, { borderColor: tokens.purpleBorder, backgroundColor: tokens.purpleBg }]}
                  >
                    <Text style={[styles.actionBtnText, { color: tokens.purpleText }]}>{t('History')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setDeletingSup(item)}
                    style={[styles.actionBtn, { borderColor: tokens.roseBorder, backgroundColor: tokens.roseBg }]}
                  >
                    <Text style={[styles.actionBtnText, { color: tokens.roseText }]}>{t('Del')}</Text>
                  </TouchableOpacity>
                </View>
              </Card>
            </View>
          );
        }}
        ListEmptyComponent={
          <EmptyState
            icon="people-outline"
            title={t('No suppliers found')}
            subtitle={t('Tap Add Supplier to create your first vendor account')}
          />
        }
        ListFooterComponent={
          totalItems > 0 ? (
            <PaginationBar
              currentPage={safePage}
              totalItems={totalItems}
              pageSize={10}
              onPageChange={setPage}
              label={t('suppliers')}
            />
          ) : undefined
        }
        showsVerticalScrollIndicator={false}
      />

      <Modal visible={formOpen} transparent animationType="slide" onRequestClose={() => setFormOpen(false)}>
        <KeyboardModalOverlay
          style={[
            styles.modalBackdrop,
            r.isTabletOrDesktop ? { justifyContent: 'center', alignItems: 'center', padding: 16 } : undefined,
          ]}
        >
          <View
            style={[
              styles.modalCard,
              r.isTabletOrDesktop ? [r.modalCardStyle(true), { borderRadius: 16 }] : undefined,
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <ModalHeader
              title={editingSupplier ? t('Edit Supplier') : t('Add Supplier')}
              subtitle={t('Vendor contact, GSTIN, credit terms & payout bank details')}
              onClose={() => setFormOpen(false)}
            />
            <KeyboardAwareScrollView contentContainerStyle={styles.modalBody}>
              <LabeledInput
                label={t('Supplier Name')}
                required
                placeholder={t('e.g. Shree Balaji Traders')}
                value={form.name}
                onChangeText={(v) => setForm((f) => ({ ...f, name: v }))}
              />
              <View style={styles.twoCol}>
                <LabeledInput
                  label={t('Company / Trade Name')}
                  placeholder={t('Optional')}
                  value={form.companyName}
                  onChangeText={(v) => setForm((f) => ({ ...f, companyName: v }))}
                  containerStyle={{ flex: 1 }}
                />
                <LabeledInput
                  label={t('Contact Person')}
                  placeholder={t('Owner / Rep')}
                  value={form.contactPerson}
                  onChangeText={(v) => setForm((f) => ({ ...f, contactPerson: v }))}
                  containerStyle={{ flex: 1 }}
                />
              </View>

              <View style={styles.twoCol}>
                <LabeledInput
                  label={t('Phone Number')}
                  keyboardType="phone-pad"
                  placeholder={t('10-digit mobile')}
                  value={form.phone}
                  onChangeText={(v) => setForm((f) => ({ ...f, phone: v }))}
                  containerStyle={{ flex: 1 }}
                />
                <LabeledInput
                  label={t('Alternate Phone')}
                  keyboardType="phone-pad"
                  placeholder={t('Optional')}
                  value={form.altPhone}
                  onChangeText={(v) => setForm((f) => ({ ...f, altPhone: v }))}
                  containerStyle={{ flex: 1 }}
                />
              </View>

              <LabeledInput
                label={t('Email Address')}
                keyboardType="email-address"
                autoCapitalize="none"
                placeholder={t('vendor@example.com')}
                value={form.email}
                onChangeText={(v) => setForm((f) => ({ ...f, email: v }))}
              />

              <View style={styles.twoCol}>
                <LabeledInput
                  label={t('GSTIN')}
                  autoCapitalize="characters"
                  placeholder={t('24AABCS1429B1ZS')}
                  value={form.gstin}
                  onChangeText={(v) => setForm((f) => ({ ...f, gstin: v }))}
                  containerStyle={{ flex: 1 }}
                />
                <LabeledInput
                  label={t('PAN Number')}
                  autoCapitalize="characters"
                  placeholder={t('AABCS1429B')}
                  value={form.pan}
                  onChangeText={(v) => setForm((f) => ({ ...f, pan: v }))}
                  containerStyle={{ flex: 1 }}
                />
              </View>

              <View style={styles.twoCol}>
                <LabeledInput
                  label={t('Opening Payable (₹)')}
                  keyboardType="numeric"
                  placeholder="0"
                  value={form.openingBalance}
                  onChangeText={(v) => setForm((f) => ({ ...f, openingBalance: v }))}
                  containerStyle={{ flex: 1 }}
                />
                <LabeledInput
                  label={t('Credit Limit (₹)')}
                  keyboardType="numeric"
                  placeholder={t('0 = No Limit')}
                  value={form.creditLimit}
                  onChangeText={(v) => setForm((f) => ({ ...f, creditLimit: v }))}
                  containerStyle={{ flex: 1 }}
                />
              </View>

              <View>
                <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>{t('Payment Terms')}</Text>
                <HorizontalChips
                  options={SUPPLIER_PAYMENT_TERMS.map((term) => ({ id: term, label: t(term) }))}
                  selected={form.paymentTerms}
                  onSelect={(id) => setForm((f) => ({ ...f, paymentTerms: id }))}
                />
              </View>

              <View>
                <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>{t('Account Status')}</Text>
                <HorizontalChips
                  options={[
                    { id: 'ACTIVE', label: t('Active') },
                    { id: 'INACTIVE', label: t('Inactive') },
                  ]}
                  selected={form.status}
                  onSelect={(id) => setForm((f) => ({ ...f, status: id as 'ACTIVE' | 'INACTIVE' }))}
                />
              </View>

              <LabeledInput
                label={t('Street Address')}
                placeholder={t('Shop / Godown / Industrial Area')}
                value={form.address}
                onChangeText={(v) => setForm((f) => ({ ...f, address: v }))}
              />

              <View style={styles.twoCol}>
                <LabeledInput
                  label={t('City')}
                  placeholder={t('Surat')}
                  value={form.city}
                  onChangeText={(v) => setForm((f) => ({ ...f, city: v }))}
                  containerStyle={{ flex: 1 }}
                />
                <LabeledInput
                  label={t('State')}
                  placeholder={t('Gujarat')}
                  value={form.state}
                  onChangeText={(v) => setForm((f) => ({ ...f, state: v }))}
                  containerStyle={{ flex: 1 }}
                />
              </View>

              <View style={styles.twoCol}>
                <LabeledInput
                  label={t('Pincode')}
                  keyboardType="number-pad"
                  placeholder="395003"
                  value={form.pincode}
                  onChangeText={(v) => setForm((f) => ({ ...f, pincode: v }))}
                  containerStyle={{ flex: 1 }}
                />
                <LabeledInput
                  label={t('UPI ID')}
                  autoCapitalize="none"
                  placeholder={t('vendor@okicici')}
                  value={form.upiId}
                  onChangeText={(v) => setForm((f) => ({ ...f, upiId: v }))}
                  containerStyle={{ flex: 1 }}
                />
              </View>

              <LabeledInput
                label={t('Bank Name')}
                placeholder={t('HDFC Bank / SBI...')}
                value={form.bankName}
                onChangeText={(v) => setForm((f) => ({ ...f, bankName: v }))}
              />

              <View style={styles.twoCol}>
                <LabeledInput
                  label={t('Account Number')}
                  keyboardType="number-pad"
                  placeholder={t('Account No.')}
                  value={form.accountNumber}
                  onChangeText={(v) => setForm((f) => ({ ...f, accountNumber: v }))}
                  containerStyle={{ flex: 1 }}
                />
                <LabeledInput
                  label={t('IFSC Code')}
                  autoCapitalize="characters"
                  placeholder={t('HDFC0000123')}
                  value={form.ifscCode}
                  onChangeText={(v) => setForm((f) => ({ ...f, ifscCode: v }))}
                  containerStyle={{ flex: 1 }}
                />
              </View>

              <LabeledInput
                label={t('Internal Notes')}
                multiline
                placeholder={t('Supply schedule, terms, dispatch remarks...')}
                value={form.notes}
                onChangeText={(v) => setForm((f) => ({ ...f, notes: v }))}
              />

              <View style={styles.modalActions}>
                <ThemedButton
                  title={t('Cancel')}
                  variant="secondary"
                  onPress={() => setFormOpen(false)}
                  style={{ flex: 1 }}
                />
                <ThemedButton
                  title={editingSupplier ? t('Save Changes') : t('Create Supplier')}
                  icon="checkmark-circle-outline"
                  loading={saving}
                  onPress={handleSave}
                  style={{ flex: 1 }}
                />
              </View>
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      <ConfirmDialog
        visible={Boolean(deletingSup)}
        title={t('Delete Supplier')}
        message={t('Remove "{{name}}" from active supplier directory?', {
          name: deletingSup?.name || '',
        })}
        confirmLabel={t('Delete')}
        confirmVariant="danger"
        loading={deleting}
        onCancel={() => setDeletingSup(null)}
        onConfirm={handleDelete}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  listContent: { padding: 12, paddingBottom: 28, gap: 10 },
  headerSection: { marginBottom: 4 },
  headerCard: { gap: 10 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { fontSize: 17, fontWeight: '800' },
  subtitle: { fontSize: 11, marginTop: 2 },
  kpiGrid: { flexDirection: 'row', gap: 6 },
  kpiBox: { flex: 1, borderWidth: 1, borderRadius: 10, padding: 8 },
  kpiLabel: { fontSize: 10, fontWeight: '600' },
  kpiVal: { fontSize: 13, fontWeight: '800', marginTop: 2 },
  itemCard: { gap: 8 },
  itemTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  itemName: { fontSize: 14, fontWeight: '800', maxWidth: '75%' },
  itemMeta: { fontSize: 11, marginTop: 2 },
  metaStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  metaStripText: { fontSize: 11, fontWeight: '600' },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  actionBtn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 5 },
  actionBtnText: { fontSize: 11, fontWeight: '700' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    maxHeight: '92%',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
  },
  modalBody: { padding: 14, gap: 10, paddingBottom: 28 },
  twoCol: { flexDirection: 'row', gap: 8 },
  sectionLabel: { fontSize: 11, fontWeight: '700', marginBottom: 4 },
  modalActions: { flexDirection: 'row', gap: 8, marginTop: 6 },
});
