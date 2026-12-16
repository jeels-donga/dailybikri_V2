import React, { useEffect, useMemo, useState } from 'react';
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
import { computeSupplierPaymentHistory } from '../utils/supplierAutomation';
import { PURCHASE_PAYMENT_MODES } from '../utils/purchaseAutomation';
import {
  Badge,
  Card,
  ConfirmDialog,
  DatePickerField,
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

export interface SupplierPaymentHistoryScreenProps {
  suppliers: Supplier[];
  purchases: Purchase[];
  purchasePayments: PurchasePayment[];
  financialAccounts?: FinancialAccount[];
  initialSupplier?: Supplier | null;
  onClearInitialSupplier?: () => void;
  onPreviewDoc: (doc: PurchaseDocPreview) => void;
  onRefresh: () => Promise<void>;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export default function SupplierPaymentHistoryScreen({
  suppliers,
  purchases,
  purchasePayments,
  financialAccounts = [],
  initialSupplier,
  onClearInitialSupplier,
  onPreviewDoc,
  onRefresh,
  onShowToast,
}: SupplierPaymentHistoryScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);
  const [supplierIds, setSupplierIds] = useState<string[]>([]);
  const [methodFilters, setMethodFilters] = useState<string[]>([]);
  const [range, setRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  const [payOpen, setPayOpen] = useState(false);
  const [editingPay, setEditingPay] = useState<PurchasePayment | null>(null);
  const [paySupId, setPaySupId] = useState('');
  const [payPurId, setPayPurId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Cash');
  const [payAccountId, setPayAccountId] = useState('');
  const [payDate, setPayDate] = useState(getTodayStr());
  const [payUtr, setPayUtr] = useState('');
  const [payNote, setPayNote] = useState('');
  const [savingPay, setSavingPay] = useState(false);

  const [reversingPay, setReversingPay] = useState<PurchasePayment | null>(null);
  const [reversing, setReversing] = useState(false);

  useEffect(() => {
    if (initialSupplier) {
      const sid = String(initialSupplier.id || initialSupplier._id || '');
      if (sid) setSupplierIds([sid]);
      onClearInitialSupplier?.();
    }
  }, [initialSupplier, onClearInitialSupplier]);

  const result = useMemo(
    () =>
      computeSupplierPaymentHistory({
        payments: purchasePayments,
        suppliers,
        supplierId: supplierIds,
        method: methodFilters,
        range,
        customStartDate,
        customEndDate,
        search,
      }),
    [purchasePayments, suppliers, supplierIds, methodFilters, range, customStartDate, customEndDate, search]
  );

  const { slice: pagedRows, totalItems, safePage } = useMemo(
    () => paginate(result.rows, page, 12),
    [result.rows, page]
  );

  const supplierPendingBills = useMemo(() => {
    const linkedIds = new Set(
      (editingPay?.allocations || []).map((a) => String(a.purchaseId || '')).filter(Boolean)
    );
    if (editingPay?.purchaseId) linkedIds.add(String(editingPay.purchaseId));
    return (purchases || []).filter((p) => {
      if (p.status === 'DRAFT') return false;
      const isDue = Number(p.dueAmount) > 0.01;
      const isLinked = linkedIds.has(String(p.id || p._id));
      if (!isDue && !isLinked) return false;
      if (!paySupId || paySupId === 'all') return true;
      return String(p.supplier?.id || '') === String(paySupId);
    });
  }, [purchases, paySupId, editingPay]);

  const openRecordPayment = () => {
    const firstSup =
      supplierIds.length === 1
        ? supplierIds[0]
        : String(suppliers[0]?.id || suppliers[0]?._id || '');
    setEditingPay(null);
    setPaySupId(firstSup);
    setPayPurId('');
    setPayAmount('');
    setPayMethod('Cash');
    setPayAccountId('');
    setPayDate(getTodayStr());
    setPayUtr('');
    setPayNote('');
    setPayOpen(true);
  };

  const openEditPayment = (pm: PurchasePayment) => {
    if (isOptimisticRecord(pm)) {
      onShowToast('error', t('Could not update payment.'));
      return;
    }
    const linkedPurId = pm.allocations?.length === 1
      ? (pm.allocations[0].purchaseId || '')
      : (pm.allocations && pm.allocations.length > 1 ? '' : (pm.purchaseId || ''));
    setEditingPay(pm);
    setPaySupId(pm.supplierId || 'walk-in');
    setPayPurId(linkedPurId);
    setPayAmount(String(pm.amount || ''));
    setPayMethod(pm.method || 'Cash');
    setPayAccountId(pm.accountId || '');
    setPayDate(toDateInputValue(pm.date || pm.createdAt));
    setPayUtr(pm.utr || '');
    setPayNote(pm.note || '');
    setPayOpen(true);
  };

  const handleSavePayment = async () => {
    const amt = Number(payAmount);
    if (!paySupId) {
      onShowToast('error', t('Select a supplier.'));
      return;
    }
    if (!amt || amt <= 0) {
      onShowToast('error', t('Enter a valid amount.'));
      return;
    }

    const supId = paySupId;
    const purId = payPurId || '';
    const methodVal = payMethod;
    const { paymentAccountId: resolvedAccId, paymentAccountName: resolvedAccName } =
      resolveSelectedAccountPayload(financialAccounts, methodVal, payAccountId);
    const dateVal = payDate;
    const utrVal = payUtr.trim();
    const noteVal = payNote.trim();

    if (editingPay) {
      const pid = editingPay.id || editingPay._id;
      setSavingPay(true);
      try {
        const { res, data } = await apiFetch<{ success?: boolean; message?: string; error?: string }>(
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
              date: dateVal,
              utr: utrVal,
              note: noteVal,
              allocationMode: purId ? 'specific' : 'fifo',
            }),
          }
        );
        if (res.ok && data.success) {
          setPayOpen(false);
          setEditingPay(null);
          onShowToast('success', t('Payment updated.'));
          await onRefresh();
        } else {
          onShowToast('error', data.message || data.error || t('Could not update payment.'));
        }
      } catch {
        onShowToast('error', t('Network error updating payment.'));
      } finally {
        setSavingPay(false);
      }
      return;
    }

    const supObj = suppliers.find((s) => getEntityId(s) === supId);
    const purObj = purId ? purchases.find((p) => getEntityId(p) === purId) : undefined;

    const actions: Array<Record<string, unknown>> = [
      {
        type: 'create',
        domain: 'purchasePayments',
        tempItem: {
          id: createOptimisticId('ppay'),
          paymentNumber: 'PENDING',
          supplierId: supId,
          supplierName: supObj?.name || '',
          purchaseId: purId,
          purchaseNumber: purObj?.purchaseNumber || '',
          amount: amt,
          method: methodVal,
          accountId: resolvedAccId,
          accountName: resolvedAccName,
          date: dateVal,
          utr: utrVal,
          note: noteVal,
          createdAt: new Date().toISOString(),
        },
        resolveServerItem: (d: unknown) => (d as { payment?: PurchasePayment } | undefined)?.payment,
      },
      {
        type: 'balanceDelta',
        domain: 'suppliers',
        targetId: supId,
        delta: -amt,
      },
    ];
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

    setPayOpen(false);
    setSavingPay(false);
    onShowToast('success', t('Supplier payment recorded.'));

    void runOptimisticDomain({
      actions: actions as never,
      request: async () =>
        apiFetch<{ success?: boolean; payment?: PurchasePayment; message?: string; error?: string }>(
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
              date: dateVal,
              utr: utrVal,
              note: noteVal,
            }),
          }
        ),
      scope: 'purchases',
      errorMessage: t('Could not record payment.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Could not record payment.'));
      },
    });
  };

  const handleReversePayment = async () => {
    if (!reversingPay) return;
    const pid = reversingPay.id || reversingPay._id;
    setReversing(true);
    try {
      const { res, data } = await apiFetch<{ success?: boolean; message?: string; error?: string }>(
        `/api/purchase-payments/${pid}`,
        { method: 'DELETE' }
      );
      if (res.ok && data.success) {
        onShowToast('success', t('Payment voucher reversed.'));
        setReversingPay(null);
        await onRefresh();
      } else {
        onShowToast('error', data.message || data.error || t('Could not reverse payment.'));
      }
    } catch {
      onShowToast('error', t('Network error reversing payment.'));
    } finally {
      setReversing(false);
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

  const digitalNonUpi =
    result.summary.bankAmount + result.summary.cardAmount + result.summary.chequeAmount;

  const kpiWrap = r.isTabletOrDesktop ? { flex: 1, minWidth: 135, width: undefined } : undefined;
  return (
    <View style={styles.root}>
      <FlatList
        key={`sph-${cardCols}`}
        numColumns={cardCols}
        data={pagedRows}
        keyExtractor={(item, idx) => String(item.id || item._id || idx)}
        columnWrapperStyle={cardCols > 1 ? { gap: 10 } : undefined}
        contentContainerStyle={[
          styles.listContent,
          centeredContentStyle(r),
          { paddingHorizontal: r.paddingX },
        ]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
        ListHeaderComponent={
          <Card style={{ gap: 10 }}>
            <View style={[styles.headerRow, { flexWrap: 'wrap' }]}>
              <View style={{ flex: 1, minWidth: 180 }}>
                <Text style={[styles.title, { color: tokens.text }]}>{t('Supplier Payment History')}</Text>
                <Text style={[styles.subtitle, { color: tokens.textMuted }]}>
                  {t('Payout vouchers, UTR audit & mode breakdown')}
                </Text>
              </View>
              <ThemedButton
                title={t('Pay')}
                variant="emerald"
                icon="add-circle-outline"
                compact
                onPress={openRecordPayment}
              />
            </View>

            <View style={styles.kpiGrid}>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.emeraldBg, borderColor: tokens.emeraldBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.emeraldText }]}>{t('Total Paid')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.emeraldText }]}>
                  ₹{formatIndianCurrency(result.summary.totalAmount, 0)}
                </Text>
              </View>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}>
                <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Vouchers')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.text }]}>{result.summary.totalCount}</Text>
              </View>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.blueBg, borderColor: tokens.blueBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.blueText }]}>{t('UPI / Bank')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.blueText }]}>
                  ₹{formatIndianCurrency(result.summary.upiAmount + digitalNonUpi, 0)}
                </Text>
              </View>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.amberBg, borderColor: tokens.amberBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.amberText }]}>{t('Cash')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.amberText }]}>
                  ₹{formatIndianCurrency(result.summary.cashAmount, 0)}
                </Text>
              </View>
            </View>

            <LabeledInput
              placeholder={t('Search voucher #, supplier, bill #, UTR...')}
              value={search}
              onChangeText={(v) => {
                setSearch(v);
                setPage(1);
              }}
              leftIcon="search-outline"
            />

            <MultiSelectFilterField
              label={t('Suppliers')}
              allLabel={t('All Suppliers')}
              searchable
              selected={supplierIds}
              onChange={(ids) => {
                setSupplierIds(ids);
                setPage(1);
              }}
              options={(suppliers || []).map((s) => ({
                id: String(s.id || s._id),
                label: s.name,
              }))}
            />

            <HorizontalChips
              multiple
              allId="all"
              options={[
                { id: 'all', label: t('All Modes') },
                { id: 'Cash', label: t('Cash') },
                { id: 'UPI', label: t('UPI') },
                { id: 'Bank Transfer', label: t('Bank Transfer') },
                { id: 'Card', label: t('Card') },
                { id: 'Cheque', label: t('Cheque') },
              ]}
              selectedValues={methodFilters}
              onSelectValues={(ids) => {
                setMethodFilters(ids);
                setPage(1);
              }}
            />

            <HorizontalChips
              options={[
                { id: 'all', label: t('All Time') },
                { id: 'today', label: t('Today') },
                { id: '7days', label: t('7 Days') },
                { id: 'this_month', label: t('This Month') },
                { id: 'last_month', label: t('Last Month') },
                { id: 'custom', label: t('Custom') },
              ]}
              selected={range}
              onSelect={(id) => {
                setRange(id);
                setPage(1);
              }}
            />

            {range === 'custom' ? (
              <View style={styles.twoCol}>
                <DatePickerField
                  label={t('From')}
                  compact
                  value={customStartDate}
                  onChange={setCustomStartDate}
                  allowClear
                  containerStyle={{ flex: 1 }}
                />
                <DatePickerField
                  label={t('To')}
                  compact
                  value={customEndDate}
                  onChange={setCustomEndDate}
                  allowClear
                  containerStyle={{ flex: 1 }}
                />
              </View>
            ) : null}
          </Card>
        }
        renderItem={({ item }) => (
          <View style={{ flex: 1, maxWidth: cardCols > 1 ? `${100 / cardCols}%` : '100%', minWidth: 0 }}>
            <Card style={[styles.rowCard, cardCols > 1 ? { height: '100%' } : undefined]}>
              <View style={styles.rowTop}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <View style={styles.badgeRow}>
                    <Text style={[styles.vchNum, { color: tokens.text }]}>{item.paymentNumber}</Text>
                    <Badge label={item.accountName ? `${t(item.method || 'Cash')} • ${item.accountName}` : t(item.method || 'Cash')} tone="blue" />
                  </View>
                  <Text style={[styles.supName, { color: tokens.textSecondary }]}>
                    {item.supplierName}
                    {item.purchaseNumber ? `  •  ${item.purchaseNumber}` : ''}
                  </Text>
                  <Text style={[styles.metaText, { color: tokens.textMuted }]}>
                    {formatDisplayDate(item.date || item.createdAt)}
                    {item.utr ? `  •  ${t('UTR: {{utr}}', { utr: item.utr })}` : ''}
                    {item.note ? `  •  ${item.note}` : ''}
                  </Text>
                </View>
                <Text style={[styles.amtText, { color: tokens.emeraldText }]}>
                  ₹{formatIndianCurrency(item.amount)}
                </Text>
              </View>

              <View style={styles.actionRow}>
                <TouchableOpacity
                  onPress={() => onPreviewDoc({ ...item, _docKind: 'payment' })}
                  style={[styles.btnPill, { borderColor: tokens.borderStrong, backgroundColor: tokens.cardSecondary }]}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.text }}>{t('View Voucher')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => openEditPayment(item)}
                  style={[styles.btnPill, { borderColor: tokens.borderStrong, backgroundColor: tokens.cardSecondary }]}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.text }}>{t('Edit')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setReversingPay(item)}
                  style={[styles.btnPill, { borderColor: tokens.roseBorder, backgroundColor: tokens.roseBg }]}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.roseText }}>{t('Reverse')}</Text>
                </TouchableOpacity>
              </View>
            </Card>
          </View>
        )}
        ListEmptyComponent={
          <EmptyState
            icon="wallet-outline"
            title={t('No supplier payments')}
            subtitle={t('Record a payout or clear filters to see payment vouchers')}
          />
        }
        ListFooterComponent={
          totalItems > 0 ? (
            <PaginationBar
              currentPage={safePage}
              totalItems={totalItems}
              pageSize={12}
              onPageChange={setPage}
              label={t('vouchers')}
            />
          ) : undefined
        }
        showsVerticalScrollIndicator={false}
      />

      <Modal
        visible={payOpen}
        transparent
        animationType="slide"
        onRequestClose={() => {
          setPayOpen(false);
          setEditingPay(null);
        }}
      >
        <KeyboardModalOverlay
          style={[
            styles.modalBackdrop,
            r.isTabletOrDesktop ? { justifyContent: 'center', alignItems: 'center', padding: 16 } : undefined,
          ]}
        >
          <View
            style={[
              styles.modalCard,
              r.isTabletOrDesktop ? [r.modalCardStyle(false), { borderRadius: 16 }] : undefined,
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <ModalHeader
              title={editingPay ? t('Edit Supplier Payment') : t('Record Supplier Payment')}
              subtitle={editingPay ? editingPay.paymentNumber : t('Create payment voucher and settle supplier balance')}
              onClose={() => {
                setPayOpen(false);
                setEditingPay(null);
              }}
            />
            <KeyboardAwareScrollView contentContainerStyle={styles.modalBody}>
              <View>
                <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>{t('Supplier *')}</Text>
                <HorizontalChips
                  options={(suppliers || []).map((s) => ({
                    id: String(s.id || s._id),
                    label: s.name,
                  }))}
                  selected={paySupId}
                  onSelect={(id) => {
                    setPaySupId(id);
                    setPayPurId('');
                  }}
                />
              </View>

              {supplierPendingBills.length > 0 ? (
                <View>
                  <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>
                    {t('Link Bill (optional, blank = FIFO)')}
                  </Text>
                  <HorizontalChips
                    options={[
                      { id: '', label: t('FIFO Auto') },
                      ...supplierPendingBills.map((b) => ({
                        id: String(b.id || b._id),
                        label: `${b.purchaseNumber} (₹${formatIndianCurrency(b.dueAmount, 0)})`,
                      })),
                    ]}
                    selected={payPurId}
                    onSelect={(id) => {
                      setPayPurId(id);
                      if (!editingPay) {
                        const bill = supplierPendingBills.find((b) => String(b.id || b._id) === id);
                        if (bill) setPayAmount(String(bill.dueAmount));
                      }
                    }}
                  />
                </View>
              ) : null}

              <LabeledInput
                label={t('Amount (₹)')}
                required
                keyboardType="numeric"
                placeholder="0.00"
                value={payAmount}
                onChangeText={setPayAmount}
              />
              <DatePickerField label={t('Payment Date')} value={payDate} onChange={setPayDate} />
              <View>
                <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>{t('Payment Method')}</Text>
                <HorizontalChips
                  options={PURCHASE_PAYMENT_MODES.filter((m) => m !== 'Credit').map((m) => ({
                    id: m,
                    label: t(m),
                  }))}
                  selected={payMethod}
                  onSelect={setPayMethod}
                />
              </View>
              <PaymentAccountSelector
                financialAccounts={financialAccounts}
                paymentMode={payMethod}
                accountId={payAccountId}
                onChangeAccountId={setPayAccountId}
              />
              <LabeledInput
                label={t('UTR / Reference')}
                placeholder={t('Optional UPI / NEFT reference')}
                value={payUtr}
                onChangeText={setPayUtr}
              />
              <LabeledInput label={t('Note')} placeholder={t('Optional note')} value={payNote} onChangeText={setPayNote} />
              <View style={styles.twoCol}>
                <ThemedButton
                  title={t('Cancel')}
                  variant="secondary"
                  onPress={() => {
                    setPayOpen(false);
                    setEditingPay(null);
                  }}
                  style={{ flex: 1 }}
                />
                <ThemedButton
                  title={editingPay ? t('Save Changes') : t('Save Payment')}
                  variant="emerald"
                  loading={savingPay}
                  onPress={handleSavePayment}
                  style={{ flex: 1 }}
                />
              </View>
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      <ConfirmDialog
        visible={Boolean(reversingPay)}
        title={t('Reverse Supplier Payment')}
        message={t('Reverse voucher {{number}} of ₹{{amount}}?', {
          number: reversingPay?.paymentNumber || '',
          amount: formatIndianCurrency(reversingPay?.amount),
        })}
        confirmLabel={t('Reverse')}
        confirmVariant="danger"
        loading={reversing}
        onCancel={() => setReversingPay(null)}
        onConfirm={handleReversePayment}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  listContent: { padding: 12, paddingBottom: 28, gap: 10 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { fontSize: 17, fontWeight: '800' },
  subtitle: { fontSize: 11, marginTop: 2 },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  kpiBox: { width: '48.5%', borderWidth: 1, borderRadius: 10, padding: 8 },
  kpiLabel: { fontSize: 10, fontWeight: '600' },
  kpiVal: { fontSize: 13, fontWeight: '800', marginTop: 2 },
  twoCol: { flexDirection: 'row', gap: 8 },
  rowCard: { gap: 8 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  vchNum: { fontSize: 13, fontWeight: '800' },
  supName: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  metaText: { fontSize: 11, marginTop: 2 },
  amtText: { fontSize: 15, fontWeight: '800' },
  actionRow: { flexDirection: 'row', gap: 6 },
  btnPill: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  modalCard: {
    maxHeight: '90%',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
  },
  modalBody: { padding: 14, gap: 10, paddingBottom: 28 },
  sectionLabel: { fontSize: 11, fontWeight: '700', marginBottom: 4 },
});
