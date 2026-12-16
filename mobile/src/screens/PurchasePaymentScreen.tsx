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
import { FinancialAccount, Purchase, PurchaseDocPreview, PurchasePayment, Supplier } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { formatDisplayDate, formatIndianCurrency, getTodayStr, paginate } from '../utils/formatters';
import {
  SHORT_DATE_RANGE_PRESETS,
  isDateInFilterRange,
  matchesMultiFilter,
} from '../utils/filterUtils';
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
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import PaymentAccountSelector from '../components/PaymentAccountSelector';
import { resolveSelectedAccountPayload } from '../utils/cashBankAutomation';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';

function toDateInputValue(raw?: string): string {
  if (!raw) return getTodayStr();
  const str = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return getTodayStr();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export interface PurchasePaymentScreenProps {
  suppliers: Supplier[];
  purchases: Purchase[];
  purchasePayments: PurchasePayment[];
  financialAccounts?: FinancialAccount[];
  onRefresh: () => Promise<void>;
  onViewDoc: (doc: PurchaseDocPreview) => void;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export default function PurchasePaymentScreen({
  suppliers,
  purchases,
  purchasePayments,
  financialAccounts = [],
  onRefresh,
  onViewDoc,
  onShowToast,
}: PurchasePaymentScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);
  const [subTab, setSubTab] = useState<'suppliers' | 'payments'>('suppliers');
  const [search, setSearch] = useState('');
  const [supplierBalanceFilters, setSupplierBalanceFilters] = useState<string[]>([]);
  const [paymentDateRange, setPaymentDateRange] = useState('all');
  const [paymentCustomStart, setPaymentCustomStart] = useState('');
  const [paymentCustomEnd, setPaymentCustomEnd] = useState('');
  const [paymentSupplierFilters, setPaymentSupplierFilters] = useState<string[]>([]);
  const [paymentMethodFilters, setPaymentMethodFilters] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  const [addSupOpen, setAddSupOpen] = useState(false);
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supGstin, setSupGstin] = useState('');
  const [supOpening, setSupOpening] = useState('');
  const [savingSup, setSavingSup] = useState(false);

  const [payModalOpen, setPayModalOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState<PurchasePayment | null>(null);
  const [paySupId, setPaySupId] = useState('walk-in');
  const [payPurId, setPayPurId] = useState('');
  const [payAmt, setPayAmt] = useState('');
  const [payMethod, setPayMethod] = useState('Cash');
  const [payAccountId, setPayAccountId] = useState('');
  const [payUtr, setPayUtr] = useState('');
  const [payDate, setPayDate] = useState(getTodayStr());
  const [payNote, setPayNote] = useState('');
  const [savingPay, setSavingPay] = useState(false);

  const [deletingPayment, setDeletingPayment] = useState<PurchasePayment | null>(null);
  const [deleting, setDeleting] = useState(false);

  const totalPayable = useMemo(
    () => suppliers.reduce((s, sup) => s + Math.max(0, Number(sup.balance) || 0), 0),
    [suppliers]
  );

  const paymentSupplierOptions = useMemo(() => {
    const names = new Set<string>();
    purchasePayments.forEach((pm) => {
      if (pm.supplierName) names.add(pm.supplierName);
    });
    return Array.from(names).sort().map((n) => ({ id: n, label: n }));
  }, [purchasePayments]);

  const paymentMethodOptions = useMemo(() => {
    const set = new Set<string>(['Cash', 'UPI', 'Bank Transfer', 'Cheque']);
    purchasePayments.forEach((pm) => {
      if (pm.method) set.add(pm.method);
    });
    return Array.from(set).map((m) => ({ id: m, label: t(m) }));
  }, [purchasePayments, t]);

  const filteredSuppliers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return suppliers.filter((s) => {
      const bal = Number(s.balance) || 0;
      if (supplierBalanceFilters.length > 0) {
        const ok = supplierBalanceFilters.some((f) => {
          if (f === 'due') return bal > 0.01;
          if (f === 'settled') return Math.abs(bal) <= 0.01;
          if (f === 'advance') return bal < -0.01;
          return false;
        });
        if (!ok) return false;
      }
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        (s.phone || '').includes(q) ||
        (s.gstin || '').toLowerCase().includes(q)
      );
    });
  }, [suppliers, search, supplierBalanceFilters]);

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return purchasePayments.filter((pm) => {
      if (!isDateInFilterRange(pm.date || pm.createdAt, paymentDateRange, paymentCustomStart, paymentCustomEnd)) {
        return false;
      }
      if (!matchesMultiFilter(paymentSupplierFilters, pm.supplierName || '')) return false;
      if (!matchesMultiFilter(paymentMethodFilters, pm.method || 'Cash')) return false;
      if (!q) return true;
      return (
        pm.paymentNumber.toLowerCase().includes(q) ||
        pm.supplierName.toLowerCase().includes(q) ||
        (pm.purchaseNumber || '').toLowerCase().includes(q)
      );
    });
  }, [purchasePayments, search, paymentDateRange, paymentCustomStart, paymentCustomEnd, paymentSupplierFilters, paymentMethodFilters]);

  const activeList = subTab === 'suppliers' ? filteredSuppliers : filteredPayments;
  const paged = useMemo(() => paginate(activeList as never[], page, 10), [activeList, page]);

  const handleSaveSupplier = async () => {
    if (!supName.trim()) {
      onShowToast('error', t('Supplier name required'));
      return;
    }

    const payload = {
      name: supName.trim(),
      phone: supPhone.trim(),
      gstin: supGstin.trim().toUpperCase(),
      openingBalance: Number(supOpening) || 0,
    };
    const tempSupplier: Supplier = {
      ...payload,
      id: createOptimisticId('sup'),
      balance: payload.openingBalance,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setAddSupOpen(false);
    setSupName('');
    setSupPhone('');
    setSupGstin('');
    setSupOpening('');
    setSavingSup(false);
    onShowToast('success', t('Supplier saved'));

    void runOptimisticDomain({
      actions: [
        {
          type: 'create',
          domain: 'suppliers',
          tempItem: tempSupplier as unknown as Record<string, unknown>,
          resolveServerItem: (d: unknown) => (d as { supplier?: Supplier } | undefined)?.supplier,
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; supplier?: Supplier; message?: string }>('/api/suppliers', {
          method: 'POST',
          silent: true,
          body: JSON.stringify(payload),
        }),
      scope: 'purchases',
      errorMessage: t('Could not save supplier'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Error adding supplier'));
      },
    });
  };

  const openPayForSupplier = (sup?: Supplier) => {
    setEditingPayment(null);
    setPaySupId(sup ? sup.id || sup._id || 'walk-in' : 'walk-in');
    setPayPurId('');
    setPayAmt(sup && Number(sup.balance) > 0 ? String(sup.balance) : '');
    setPayMethod('Cash');
    setPayAccountId('');
    setPayUtr('');
    setPayDate(getTodayStr());
    setPayNote('');
    setPayModalOpen(true);
  };

  const openEditPayment = (pm: PurchasePayment) => {
    if (isOptimisticRecord(pm)) {
      onShowToast('error', t('Could not update payment.'));
      return;
    }
    const linkedPurId = pm.allocations?.length === 1
      ? (pm.allocations[0].purchaseId || '')
      : (pm.allocations && pm.allocations.length > 1 ? '' : (pm.purchaseId || ''));
    setEditingPayment(pm);
    setPaySupId(pm.supplierId || 'walk-in');
    setPayPurId(linkedPurId);
    setPayAmt(String(pm.amount || ''));
    setPayMethod(pm.method || 'Cash');
    setPayAccountId(pm.accountId || '');
    setPayUtr(pm.utr || '');
    setPayDate(toDateInputValue(pm.date || pm.createdAt));
    setPayNote(pm.note || '');
    setPayModalOpen(true);
  };

  const handleRecordPayment = async () => {
    const amt = Number(payAmt);
    if (!amt || amt <= 0) {
      onShowToast('error', t('Enter a valid amount'));
      return;
    }

    const supId = paySupId || 'walk-in';
    const isRealSup = Boolean(supId && supId !== 'walk-in');
    const purId = payPurId || '';
    const methodVal = payMethod;
    const { paymentAccountId: resolvedAccId, paymentAccountName: resolvedAccName } =
      resolveSelectedAccountPayload(financialAccounts, methodVal, payAccountId);
    const utrVal = payUtr.trim();
    const dateVal = payDate;
    const noteVal = payNote.trim();
    const allocVal = purId ? 'specific' : 'fifo';

    if (editingPayment) {
      const pid = editingPayment.id || editingPayment._id;
      setSavingPay(true);
      try {
        const { res, data } = await apiFetch<{ success?: boolean; message?: string }>(
          `/api/purchase-payments/${pid}`,
          {
            method: 'PUT',
            body: JSON.stringify({
              supplierId: supId,
              purchaseId: purId,
              amount: amt,
              method: methodVal,
              paymentAccountId: resolvedAccId,
              paymentAccountName: resolvedAccName,
              utr: utrVal,
              date: dateVal,
              note: noteVal,
              allocationMode: allocVal,
            }),
          }
        );
        if (res.ok && data.success) {
          setPayModalOpen(false);
          setEditingPayment(null);
          onShowToast('success', t('Payment updated.'));
          await onRefresh();
        } else {
          onShowToast('error', data.message || t('Could not update payment.'));
        }
      } catch (err) {
        onShowToast('error', (err as Error)?.message || t('Network error updating payment.'));
      } finally {
        setSavingPay(false);
      }
      return;
    }

    const supObj = isRealSup ? suppliers.find((s) => getEntityId(s) === supId) : undefined;
    const purObj = purId ? purchases.find((p) => getEntityId(p) === purId) : undefined;

    const actions: Array<Record<string, unknown>> = [
      {
        type: 'create',
        domain: 'purchasePayments',
        tempItem: {
          id: createOptimisticId('ppay'),
          paymentNumber: 'PENDING',
          supplierId: supId,
          supplierName: supObj?.name || 'Walk-in Supplier',
          purchaseId: purId,
          purchaseNumber: purObj?.purchaseNumber || '',
          amount: amt,
          method: methodVal,
          accountId: resolvedAccId,
          accountName: resolvedAccName,
          utr: utrVal,
          date: dateVal,
          note: noteVal,
          createdAt: new Date().toISOString(),
        },
        resolveServerItem: (d: unknown) => (d as { payment?: PurchasePayment } | undefined)?.payment,
      },
    ];
    if (isRealSup) {
      actions.push({
        type: 'balanceDelta',
        domain: 'suppliers',
        targetId: supId,
        delta: -amt,
      });
    }
    if (purObj) {
      const nextPaid = (Number(purObj.paidAmount) || 0) + amt;
      const total = Number(purObj.grandTotal) || 0;
      const nextDue = Math.max(0, total - nextPaid);
      actions.push({
        type: 'update',
        domain: 'purchases',
        targetId: purId,
        patch: {
          paidAmount: nextPaid,
          dueAmount: nextDue,
          paymentStatus: nextDue <= 0 ? 'PAID' : nextPaid > 0 ? 'PARTIAL' : 'UNPAID',
        },
      });
    }

    setPayModalOpen(false);
    setSavingPay(false);
    onShowToast('success', t('Payment recorded'));

    void runOptimisticDomain({
      actions: actions as never,
      request: async () =>
        apiFetch<{ success?: boolean; payment?: PurchasePayment; message?: string }>(
          '/api/purchase-payments',
          {
            method: 'POST',
            silent: true,
            body: JSON.stringify({
              supplierId: supId,
              purchaseId: purId,
              amount: amt,
              method: methodVal,
              paymentAccountId: resolvedAccId,
              paymentAccountName: resolvedAccName,
              utr: utrVal,
              date: dateVal,
              note: noteVal,
              allocationMode: allocVal,
            }),
          }
        ),
      scope: 'purchases',
      errorMessage: t('Could not record payment'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Payment error'));
      },
    });
  };

  const handleDeletePayment = async () => {
    if (!deletingPayment) return;
    setDeleting(true);
    try {
      const { res, data } = await apiFetch<{ success?: boolean; message?: string }>(
        `/api/purchase-payments/${deletingPayment.id || deletingPayment._id}`,
        { method: 'DELETE' }
      );
      if (res.ok && data.success) {
        onShowToast('success', t('Reversed {{number}}', { number: deletingPayment.paymentNumber }));
        setDeletingPayment(null);
        await onRefresh();
      } else {
        onShowToast('error', data.message || t('Could not delete payment'));
      }
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('Delete error'));
    } finally {
      setDeleting(false);
    }
  };

  const openBills = useMemo(() => {
    const linkedIds = new Set(
      (editingPayment?.allocations || []).map((a) => String(a.purchaseId || '')).filter(Boolean)
    );
    if (editingPayment?.purchaseId) linkedIds.add(String(editingPayment.purchaseId));
    return purchases.filter(
      (p) =>
        p.status !== 'DRAFT' &&
        p.supplier?.id === paySupId &&
        (Number(p.dueAmount) > 0.01 || linkedIds.has(String(p.id || p._id)))
    );
  }, [purchases, paySupId, editingPayment]);

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        key={`pp-${cardCols}`}
        numColumns={cardCols}
        data={paged.slice}
        keyExtractor={(item: Supplier | PurchasePayment) =>
          item.id ||
          item._id ||
          (item as PurchasePayment).paymentNumber ||
          (item as Supplier).name ||
          'row'
        }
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
              await onRefresh();
              setRefreshing(false);
            }}
          />
        }
        ListHeaderComponent={
          <Card style={{ gap: 10, marginBottom: 4 }}>
            <View style={[styles.rowBetween, { flexWrap: 'wrap' }]}>
              <View>
                <Text style={{ fontSize: 11, color: tokens.textMuted }}>{t('Total Supplier Payable')}</Text>
                <Text style={{ fontSize: 20, fontWeight: '800', color: tokens.roseText }}>
                  ₹{formatIndianCurrency(totalPayable)}
                </Text>
              </View>
              <View style={[styles.rowGap, { flexWrap: 'wrap' }]}>
                <ThemedButton title={t('+ Supplier')} variant="secondary" compact onPress={() => setAddSupOpen(true)} />
                <ThemedButton title={t('Pay')} icon="wallet-outline" compact onPress={() => openPayForSupplier()} />
              </View>
            </View>

            <HorizontalChips
              options={[
                { id: 'suppliers', label: t('Suppliers ({{count}})', { count: suppliers.length }) },
                { id: 'payments', label: t('Payments ({{count}})', { count: purchasePayments.length }) },
              ]}
              selected={subTab}
              onSelect={(tab) => {
                setSubTab(tab as 'suppliers' | 'payments');
                setPage(1);
              }}
            />

            <LabeledInput
              value={search}
              onChangeText={(v) => {
                setSearch(v);
                setPage(1);
              }}
              placeholder={subTab === 'suppliers' ? t('Search supplier...') : t('Search voucher #, supplier...')}
              leftIcon="search"
            />

            {subTab === 'suppliers' ? (
              <HorizontalChips
                multiple
                allId="all"
                options={[
                  { id: 'all', label: t('All') },
                  { id: 'due', label: t('Payable Due') },
                  { id: 'settled', label: t('Settled') },
                  { id: 'advance', label: t('Advance') },
                ]}
                selectedValues={supplierBalanceFilters}
                onSelectValues={(next) => {
                  setSupplierBalanceFilters(next);
                  setPage(1);
                }}
              />
            ) : (
              <View style={{ gap: 8 }}>
                <DateRangeFilterBar
                  range={paymentDateRange}
                  onRangeChange={(v) => {
                    setPaymentDateRange(v);
                    setPage(1);
                  }}
                  customStartDate={paymentCustomStart}
                  onCustomStartChange={(v) => {
                    setPaymentCustomStart(v);
                    setPage(1);
                  }}
                  customEndDate={paymentCustomEnd}
                  onCustomEndChange={(v) => {
                    setPaymentCustomEnd(v);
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
                      selected={paymentSupplierFilters}
                      onChange={(v) => {
                        setPaymentSupplierFilters(v);
                        setPage(1);
                      }}
                      options={paymentSupplierOptions}
                    />
                  </View>
                  <View style={{ flex: 1, minWidth: 145 }}>
                    <MultiSelectFilterField
                      label={t('Method')}
                      allLabel={t('All Modes')}
                      selected={paymentMethodFilters}
                      onChange={(v) => {
                        setPaymentMethodFilters(v);
                        setPage(1);
                      }}
                      options={paymentMethodOptions}
                    />
                  </View>
                </View>
              </View>
            )}
          </Card>
        }
        ListEmptyComponent={
          <EmptyState
            icon="wallet-outline"
            title={subTab === 'suppliers' ? t('No suppliers yet') : t('No purchase payments yet')}
          />
        }
        renderItem={({ item }) => {
          if (subTab === 'suppliers') {
            const sup = item as Supplier;
            const bal = Number(sup.balance) || 0;
            return (
              <View style={{ flex: 1, maxWidth: cardCols > 1 ? `${100 / cardCols}%` : '100%', minWidth: 0 }}>
                <Card style={{ gap: 6, height: cardCols > 1 ? '100%' : undefined }}>
                  <View style={styles.rowBetween}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.title, { color: tokens.text }]}>{sup.name}</Text>
                      <Text style={[styles.sub, { color: tokens.textMuted }]}>
                        {sup.phone || t('No Phone')}
                        {sup.gstin ? ` • ${sup.gstin}` : ''}
                      </Text>
                    </View>
                    <Badge
                      label={`₹${formatIndianCurrency(Math.abs(bal))}`}
                      tone={bal > 0 ? 'rose' : bal < 0 ? 'emerald' : 'neutral'}
                    />
                  </View>
                  <View style={styles.rowBetween}>
                    <Text style={{ fontSize: 11.5, color: tokens.textMuted }}>
                      {bal > 0 ? t('Payable Due') : bal < 0 ? t('Supplier Advance') : t('Settled')}
                    </Text>
                    <ThemedButton title={t('Pay Supplier')} compact onPress={() => openPayForSupplier(sup)} />
                  </View>
                </Card>
              </View>
            );
          }

          const pm = item as PurchasePayment;
          return (
            <View style={{ flex: 1, maxWidth: cardCols > 1 ? `${100 / cardCols}%` : '100%', minWidth: 0 }}>
              <Card style={{ gap: 6, height: cardCols > 1 ? '100%' : undefined }}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.title, { color: tokens.text }]}>{pm.paymentNumber}</Text>
                    <Text style={[styles.sub, { color: tokens.textMuted }]}>
                      {pm.supplierName} • {formatDisplayDate(pm.date)}
                    </Text>
                  </View>
                  <Badge label={pm.accountName ? `${pm.method} • ${pm.accountName}` : pm.method} tone="emerald" />
                </View>
                <View style={styles.rowBetween}>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: tokens.emeraldText }}>
                    ₹{formatIndianCurrency(pm.amount)}
                  </Text>
                  <View style={styles.rowGap}>
                    <ThemedButton
                      title={t('View')}
                      variant="secondary"
                      compact
                      onPress={() => onViewDoc({ ...pm, _docKind: 'payment' })}
                    />
                    <ThemedButton
                      title={t('Edit')}
                      variant="secondary"
                      compact
                      onPress={() => openEditPayment(pm)}
                    />
                    <ThemedButton title={t('Del')} variant="danger" compact onPress={() => setDeletingPayment(pm)} />
                  </View>
                </View>
              </Card>
            </View>
          );
        }}
        ListFooterComponent={
          <PaginationBar
            currentPage={paged.safePage}
            totalItems={activeList.length}
            pageSize={10}
            onPageChange={setPage}
            label={subTab}
          />
        }
        showsVerticalScrollIndicator={false}
      />

      {/* Add Supplier Modal */}
      <Modal visible={addSupOpen} transparent animationType="slide" onRequestClose={() => setAddSupOpen(false)}>
        <KeyboardModalOverlay style={styles.overlay}>
          <View
            style={[
              styles.modalCard,
              r.modalCardStyle(false),
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <ModalHeader title={t('Add Supplier')} onClose={() => setAddSupOpen(false)} />
            <KeyboardAwareScrollView contentContainerStyle={{ padding: 14, gap: 10 }}>
              <LabeledInput label={t('Name')} required value={supName} onChangeText={setSupName} />
              <LabeledInput label={t('Phone')} keyboardType="phone-pad" value={supPhone} onChangeText={setSupPhone} />
              <LabeledInput label={t('GSTIN')} autoCapitalize="characters" value={supGstin} onChangeText={setSupGstin} />
              <LabeledInput
                label={t('Opening Payable Balance (₹)')}
                keyboardType="numeric"
                value={supOpening}
                onChangeText={setSupOpening}
              />
              <ThemedButton title={t('Save Supplier')} loading={savingSup} onPress={handleSaveSupplier} />
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      {/* Record / Edit Payment Modal */}
      <Modal
        visible={payModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => {
          setPayModalOpen(false);
          setEditingPayment(null);
        }}
      >
        <KeyboardModalOverlay style={styles.overlay}>
          <View
            style={[
              styles.modalCard,
              r.modalCardStyle(false),
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <ModalHeader
              title={editingPayment ? t('Edit Supplier Payment') : t('Record Purchase Payment')}
              subtitle={editingPayment ? editingPayment.paymentNumber : undefined}
              onClose={() => {
                setPayModalOpen(false);
                setEditingPayment(null);
              }}
            />
            <KeyboardAwareScrollView contentContainerStyle={{ padding: 14, gap: 10 }}>
              <Text style={[styles.label, { color: tokens.textSecondary }]}>{t('Supplier')}</Text>
              <HorizontalChips
                options={[
                  { id: 'walk-in', label: t('Walk-in') },
                  ...suppliers.map((s) => ({ id: s.id || s._id || '', label: s.name })),
                ]}
                selected={paySupId}
                onSelect={(sid) => {
                  setPaySupId(sid);
                  setPayPurId('');
                }}
              />
              {openBills.length > 0 && (
                <>
                  <Text style={[styles.label, { color: tokens.textSecondary }]}>{t('Apply to Bill (or FIFO)')}</Text>
                  <HorizontalChips
                    options={[
                      { id: '', label: t('Auto FIFO') },
                      ...openBills.map((b) => ({
                        id: b.id || b._id || '',
                        label: `${b.purchaseNumber} (₹${b.dueAmount})`,
                      })),
                    ]}
                    selected={payPurId}
                    onSelect={(pid) => {
                      setPayPurId(pid);
                      if (!editingPayment) {
                        const found = openBills.find((b) => (b.id || b._id) === pid);
                        if (found) setPayAmt(String(found.dueAmount));
                      }
                    }}
                  />
                </>
              )}
              <LabeledInput label={t('Amount (₹)')} required keyboardType="numeric" value={payAmt} onChangeText={setPayAmt} />
              <DatePickerField label={t('Date')} value={payDate} onChange={setPayDate} />
              <HorizontalChips
                options={['Cash', 'UPI', 'Bank Transfer', 'Card', 'Cheque'].map((m) => ({ id: m, label: t(m) }))}
                selected={payMethod}
                onSelect={setPayMethod}
              />
              <PaymentAccountSelector
                financialAccounts={financialAccounts}
                paymentMode={payMethod}
                accountId={payAccountId}
                onChangeAccountId={setPayAccountId}
              />
              <LabeledInput label={t('UTR / Ref')} value={payUtr} onChangeText={setPayUtr} />
              <LabeledInput label={t('Note')} value={payNote} onChangeText={setPayNote} />
              <ThemedButton
                title={editingPayment ? t('Save Changes') : t('Confirm Payment')}
                loading={savingPay}
                onPress={handleRecordPayment}
              />
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      <ConfirmDialog
        visible={Boolean(deletingPayment)}
        title={t('Reverse {{number}}?', { number: deletingPayment?.paymentNumber || '' })}
        message={t('This restores due balance to linked bills and supplier payable.')}
        confirmLabel={t('Reverse')}
        loading={deleting}
        onCancel={() => setDeletingPayment(null)}
        onConfirm={handleDeletePayment}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  listContent: { padding: 12, paddingBottom: 28 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 14, fontWeight: '800' },
  sub: { fontSize: 12, marginTop: 2 },
  label: { fontSize: 11.5, fontWeight: '600' },
  overlay: { flex: 1, justifyContent: 'center', padding: 16, backgroundColor: 'rgba(0,0,0,0.48)' },
  modalCard: { borderRadius: 16, borderWidth: 1, overflow: 'hidden', maxHeight: '88%' },
});
