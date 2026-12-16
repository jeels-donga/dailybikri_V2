import React, { useMemo, useState } from 'react';
import { FlatList, Modal, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { FinancialAccount, Purchase, PurchaseDocPreview } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { formatDisplayDate, formatIndianCurrency, paginate } from '../utils/formatters';
import { computePurchaseAging, computePurchaseAgingSummary, PURCHASE_PAYMENT_MODES } from '../utils/purchaseAutomation';
import {
  SHORT_DATE_RANGE_PRESETS,
  isDateInFilterRange,
  matchesMultiFilter,
} from '../utils/filterUtils';
import {
  Badge,
  Card,
  ConfirmDialog,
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
import { createOptimisticId, getEntityId, isOptimisticId, isOptimisticRecord } from '../utils/liveSync';

export interface PurchaseInvoicesScreenProps {
  purchases: Purchase[];
  financialAccounts?: FinancialAccount[];
  onRefresh: () => Promise<void>;
  onAddPurchase?: () => void;
  onEditPurchase?: (pur: Purchase) => void;
  onReturnPurchase?: (pur: Purchase) => void;
  onViewPurchaseDoc: (doc: PurchaseDocPreview) => void;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'due', label: 'Due' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'paid', label: 'Paid' },
  { id: 'partial', label: 'Partial' },
  { id: 'draft', label: 'Draft PO' },
];

export default function PurchaseInvoicesScreen({
  purchases,
  financialAccounts = [],
  onRefresh,
  onAddPurchase,
  onEditPurchase,
  onReturnPurchase,
  onViewPurchaseDoc,
  onShowToast,
}: PurchaseInvoicesScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);
  const [search, setSearch] = useState('');
  const [statusFilters, setStatusFilters] = useState<string[]>([]);
  const [paymentModeFilters, setPaymentModeFilters] = useState<string[]>([]);
  const [supplierFilters, setSupplierFilters] = useState<string[]>([]);
  const [dateRange, setDateRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  const [payingPur, setPayingPur] = useState<Purchase | null>(null);
  const [payAmt, setPayAmt] = useState('');
  const [payMethod, setPayMethod] = useState('Cash');
  const [payAccountId, setPayAccountId] = useState('');
  const [payNote, setPayNote] = useState('');
  const [savingPay, setSavingPay] = useState(false);

  const [deletingPur, setDeletingPur] = useState<Purchase | null>(null);
  const [deleting, setDeleting] = useState(false);

  const agingSummary = useMemo(() => computePurchaseAgingSummary(purchases), [purchases]);

  const supplierOptions = useMemo(() => {
    const set = new Set<string>();
    purchases.forEach((p) => {
      const n = (p.supplier?.name || 'Walk-in Supplier').trim();
      if (n) set.add(n);
    });
    return Array.from(set).sort().map((n) => ({ id: n, label: n }));
  }, [purchases]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return purchases.filter((p) => {
      if (!isDateInFilterRange(p.date || p.createdAt, dateRange, customStartDate, customEndDate)) {
        return false;
      }
      const due = Number(p.dueAmount) || 0;
      const paid = Number(p.paidAmount) || 0;
      const isDraft = p.status === 'DRAFT';
      const aging = computePurchaseAging(p);

      if (statusFilters.length > 0) {
        const matchesSt = statusFilters.some((sf) => {
          if (sf === 'paid') return !isDraft && due <= 0.01;
          if (sf === 'partial') return !isDraft && due > 0.01 && paid > 0.01;
          if (sf === 'due') return !isDraft && due > 0.01;
          if (sf === 'overdue') return !isDraft && aging.isOverdue;
          if (sf === 'draft') return isDraft;
          return false;
        });
        if (!matchesSt) return false;
      }

      if (paymentModeFilters.length > 0 && !matchesMultiFilter(paymentModeFilters, p.paymentMode || 'Cash', (v) => String(v).trim().toLowerCase())) {
        return false;
      }

      if (supplierFilters.length > 0 && !matchesMultiFilter(supplierFilters, (p.supplier?.name || 'Walk-in Supplier').trim())) {
        return false;
      }

      if (!q) return true;
      return (
        p.purchaseNumber.toLowerCase().includes(q) ||
        (p.supplierInvoiceNumber || '').toLowerCase().includes(q) ||
        (p.supplier?.name || '').toLowerCase().includes(q)
      );
    });
  }, [purchases, search, statusFilters, paymentModeFilters, supplierFilters, dateRange, customStartDate, customEndDate]);

  const paged = useMemo(() => paginate(filtered, page, 10), [filtered, page]);

  const handleConfirmPay = async () => {
    const amt = Number(payAmt);
    if (!payingPur || !amt || amt <= 0) return;
    if (isOptimisticRecord(payingPur)) {
      onShowToast('error', t('Could not record payment'));
      return;
    }

    const purTarget = payingPur;
    const pid = getEntityId(purTarget);
    const supId = String(purTarget.supplier?.id || '');
    const isRealSup = Boolean(supId && supId !== 'walk-in' && !isOptimisticId(supId));
    const methodVal = payMethod;
    const { paymentAccountId: resolvedAccId, paymentAccountName: resolvedAccName } =
      resolveSelectedAccountPayload(financialAccounts, methodVal, payAccountId);
    const noteVal = payNote.trim();
    const nextPaid = (Number(purTarget.paidAmount) || 0) + amt;
    const total = Number(purTarget.grandTotal) || 0;
    const nextDue = Math.max(0, total - nextPaid);
    const nextStatus = nextDue <= 0 ? 'PAID' : nextPaid > 0 ? 'PARTIAL' : 'UNPAID';

    const actions: Array<Record<string, unknown>> = [
      {
        type: 'update',
        domain: 'purchases',
        targetId: pid,
        patch: {
          paidAmount: nextPaid,
          dueAmount: nextDue,
          paymentStatus: nextStatus,
        },
        resolveServerItem: (d: unknown) => (d as { purchase?: Purchase } | undefined)?.purchase,
      },
      {
        type: 'create',
        domain: 'purchasePayments',
        tempItem: {
          id: createOptimisticId('ppay'),
          paymentNumber: 'PENDING',
          supplierId: supId || 'walk-in',
          supplierName: purTarget.supplier?.name || 'Walk-in Supplier',
          purchaseId: pid,
          purchaseNumber: purTarget.purchaseNumber || '',
          amount: amt,
          method: methodVal,
          accountId: resolvedAccId,
          accountName: resolvedAccName,
          date: new Date().toISOString().split('T')[0],
          note: noteVal,
          createdAt: new Date().toISOString(),
        },
        resolveServerItem: (d: unknown) => (d as { payment?: unknown } | undefined)?.payment,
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

    setPayingPur(null);
    setSavingPay(false);
    onShowToast('success', t('Payment recorded'));

    void runOptimisticDomain({
      actions: actions as never,
      request: async () =>
        apiFetch<{ success?: boolean; purchase?: Purchase; payment?: unknown; message?: string }>(
          `/api/purchases/${pid}/payment`,
          {
            method: 'POST',
            silent: true,
            body: JSON.stringify({
              amount: amt,
              method: methodVal,
              paymentAccountId: resolvedAccId,
              paymentAccountName: resolvedAccName,
              note: noteVal,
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

  const handleConvertDraft = async (pur: Purchase) => {
    const pid = getEntityId(pur);
    if (!pid || isOptimisticRecord(pur)) {
      onShowToast('error', t('Could not convert draft'));
      return;
    }

    const total = Number(pur.grandTotal) || 0;
    const paid = Number(pur.paidAmount) || 0;
    const due = Math.max(0, total - paid);
    const supId = String(pur.supplier?.id || '');
    const isRealSup = Boolean(supId && supId !== 'walk-in' && !isOptimisticId(supId));
    const stockItems = (Array.isArray(pur.items) ? pur.items : [])
      .filter((it) => it.id && Number(it.quantity) > 0)
      .map((it) => ({
        id: it.id,
        variantId: it.variantId || '',
        quantity: Number(it.quantity) || 0,
      }));

    const actions: Array<Record<string, unknown>> = [
      {
        type: 'update',
        domain: 'purchases',
        targetId: pid,
        patch: {
          status: 'COMPLETED',
          paidAmount: paid,
          dueAmount: due,
          paymentStatus: paid > 0 ? 'PARTIAL' : 'UNPAID',
        },
        resolveServerItem: (d: unknown) => (d as { purchase?: Purchase } | undefined)?.purchase,
      },
    ];
    if (stockItems.length > 0) {
      actions.push({
        type: 'stockDelta',
        domain: 'products',
        items: stockItems,
        direction: 1,
      });
    }
    if (isRealSup && due > 0) {
      actions.push({
        type: 'balanceDelta',
        domain: 'suppliers',
        targetId: supId,
        delta: due,
      });
    }

    onShowToast('success', t('Draft converted & stock added'));

    void runOptimisticDomain({
      actions: actions as never,
      request: async () =>
        apiFetch<{ success?: boolean; purchase?: Purchase; message?: string }>(
          `/api/purchases/${pid}/convert`,
          { method: 'POST', silent: true, body: JSON.stringify({}) }
        ),
      scope: 'purchases',
      errorMessage: t('Could not convert draft'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Error converting draft'));
      },
    });
  };

  const handleDelete = async () => {
    if (!deletingPur) return;
    setDeleting(true);
    try {
      const { res, data } = await apiFetch<{ success?: boolean; message?: string }>(
        `/api/purchases/${deletingPur.id || deletingPur._id}`,
        { method: 'DELETE' }
      );
      if (res.ok && data.success) {
        onShowToast('success', t('Deleted {{number}}', { number: deletingPur.purchaseNumber }));
        setDeletingPur(null);
        await onRefresh();
      } else {
        onShowToast('error', data.message || t('Failed to delete purchase'));
      }
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('Error deleting purchase'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        key={`pinv-${cardCols}`}
        numColumns={cardCols}
        data={paged.slice}
        keyExtractor={(item) => item.id || item._id || item.purchaseNumber}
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
          <View style={{ gap: 10, marginBottom: 4 }}>
            <Card style={{ gap: 8 }}>
              <View style={[styles.rowBetween, { flexWrap: 'wrap' }]}>
                <View>
                  <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Payable Due')}</Text>
                  <Text style={[styles.kpiVal, { color: tokens.roseText }]}>
                    ₹{formatIndianCurrency(agingSummary.totalDueAmount)}
                  </Text>
                </View>
                {onAddPurchase && (
                  <ThemedButton title={t('New Entry')} icon="add" compact onPress={onAddPurchase} />
                )}
              </View>
              <LabeledInput
                value={search}
                onChangeText={(v) => {
                  setSearch(v);
                  setPage(1);
                }}
                placeholder={t('Search Purchase #, Supplier...')}
                leftIcon="search"
              />
              <HorizontalChips
                multiple
                allId="all"
                options={FILTERS.map((f) => ({ id: f.id, label: t(f.label) }))}
                selectedValues={statusFilters}
                onSelectValues={(next) => {
                  setStatusFilters(next);
                  setPage(1);
                }}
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
                    label={t('Payment Mode')}
                    allLabel={t('All Modes')}
                    selected={paymentModeFilters}
                    onChange={(v) => {
                      setPaymentModeFilters(v);
                      setPage(1);
                    }}
                    options={PURCHASE_PAYMENT_MODES.slice(0, 4).map((m) => ({ id: m, label: t(m) }))}
                  />
                </View>
              </View>
            </Card>
          </View>
        }
        ListEmptyComponent={<EmptyState icon="document-text-outline" title={t('No purchase invoices')} />}
        renderItem={({ item }) => {
          const isDraft = item.status === 'DRAFT';
          const due = Number(item.dueAmount) || 0;
          const aging = computePurchaseAging(item);
          return (
            <View style={{ flex: 1, maxWidth: cardCols > 1 ? `${100 / cardCols}%` : '100%', minWidth: 0 }}>
              <Card style={{ gap: 8, height: cardCols > 1 ? '100%' : undefined }}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.title, { color: tokens.text }]}>{item.purchaseNumber}</Text>
                    <Text style={[styles.sub, { color: tokens.textMuted }]}>
                      {item.supplier?.name || t('Walk-in Supplier')} • {formatDisplayDate(item.date)}
                    </Text>
                  </View>
                  <Badge
                    label={isDraft ? t('DRAFT PO') : due <= 0.01 ? t('PAID') : aging.isOverdue ? t('OVERDUE') : t('DUE')}
                    tone={isDraft ? 'neutral' : due <= 0.01 ? 'emerald' : aging.isOverdue ? 'rose' : 'amber'}
                  />
                </View>
                <View style={styles.rowBetween}>
                  <Text style={[styles.amount, { color: tokens.text }]}>
                    ₹{formatIndianCurrency(item.grandTotal)}
                  </Text>
                  {due > 0 && !isDraft && (
                    <Text style={{ color: tokens.roseText, fontWeight: '700', fontSize: 12 }}>
                      {t('Due ₹{{amount}}', { amount: formatIndianCurrency(due) })}
                    </Text>
                  )}
                </View>
                <View style={styles.actionsRow}>
                  <ThemedButton
                    title={t('View')}
                    icon="eye-outline"
                    variant="secondary"
                    compact
                    onPress={() => onViewPurchaseDoc({ ...item, _docKind: 'purchase' })}
                  />
                  {isDraft && (
                    <ThemedButton title={t('Receive')} variant="emerald" compact onPress={() => handleConvertDraft(item)} />
                  )}
                  {!isDraft && due > 0.01 && (
                    <ThemedButton
                      title={t('Pay')}
                      variant="emerald"
                      compact
                      onPress={() => {
                        setPayingPur(item);
                        setPayAmt(String(due));
                        setPayMethod('Cash');
                        setPayAccountId('');
                        setPayNote('');
                      }}
                    />
                  )}
                  {!isDraft && onReturnPurchase && (
                    <ThemedButton title={t('Return')} variant="amber" compact onPress={() => onReturnPurchase(item)} />
                  )}
                  {onEditPurchase && (
                    <ThemedButton title={t('Edit')} variant="secondary" compact onPress={() => onEditPurchase(item)} />
                  )}
                  <ThemedButton title={t('Del')} variant="danger" compact onPress={() => setDeletingPur(item)} />
                </View>
              </Card>
            </View>
          );
        }}
        ListFooterComponent={
          <PaginationBar
            currentPage={paged.safePage}
            totalItems={filtered.length}
            pageSize={10}
            onPageChange={setPage}
            label={t('purchases')}
          />
        }
        showsVerticalScrollIndicator={false}
      />

      <Modal visible={Boolean(payingPur)} transparent animationType="slide" onRequestClose={() => setPayingPur(null)}>
        <KeyboardModalOverlay style={styles.overlay}>
          <View
            style={[
              styles.modalCard,
              r.modalCardStyle(false),
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <ModalHeader
              title={t('Record Purchase Payment')}
              subtitle={payingPur?.purchaseNumber}
              onClose={() => setPayingPur(null)}
            />
            <KeyboardAwareScrollView contentContainerStyle={{ padding: 14, gap: 10 }}>
              <LabeledInput label={t('Amount (₹)')} keyboardType="numeric" value={payAmt} onChangeText={setPayAmt} />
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
              <LabeledInput label={t('Note')} value={payNote} onChangeText={setPayNote} placeholder={t('Optional note')} />
              <ThemedButton title={t('Confirm Payment')} loading={savingPay} onPress={handleConfirmPay} />
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      <ConfirmDialog
        visible={Boolean(deletingPur)}
        title={t('Delete {{number}}?', { number: deletingPur?.purchaseNumber || '' })}
        message={t('This reverses purchased stock and adjusts supplier ledger balance.')}
        confirmLabel={t('Delete')}
        loading={deleting}
        onCancel={() => setDeletingPur(null)}
        onConfirm={handleDelete}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  listContent: { padding: 12, paddingBottom: 28 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  kpiLabel: { fontSize: 11, fontWeight: '600' },
  kpiVal: { fontSize: 20, fontWeight: '800' },
  title: { fontSize: 14.5, fontWeight: '800' },
  sub: { fontSize: 12, marginTop: 2 },
  amount: { fontSize: 15, fontWeight: '800' },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  overlay: { flex: 1, justifyContent: 'center', padding: 16, backgroundColor: 'rgba(0,0,0,0.48)' },
  modalCard: { borderRadius: 16, borderWidth: 1, overflow: 'hidden', maxHeight: '85%' },
});
