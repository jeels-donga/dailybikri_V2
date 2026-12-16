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
import { FinancialAccount, Purchase, Supplier } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { formatDisplayDate, formatIndianCurrency, getTodayStr, paginate } from '../utils/formatters';
import {
  computeSupplierOutstandingSummary,
  SupplierOpenBillRow,
  SupplierOutstandingRow,
} from '../utils/supplierAutomation';
import { PURCHASE_PAYMENT_MODES } from '../utils/purchaseAutomation';
import { toggleMultiFilterValue } from '../utils/filterUtils';
import {
  Badge,
  Card,
  DatePickerField,
  EmptyState,
  HorizontalChips,
  KeyboardAwareScrollView,
  KeyboardModalOverlay,
  LabeledInput,
  ModalHeader,
  PaginationBar,
  ThemedButton,
} from '../components/UIPrimitives';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import PaymentAccountSelector from '../components/PaymentAccountSelector';
import { resolveSelectedAccountPayload } from '../utils/cashBankAutomation';
import { createOptimisticId, getEntityId } from '../utils/liveSync';

export interface SupplierOutstandingScreenProps {
  suppliers: Supplier[];
  purchases: Purchase[];
  financialAccounts?: FinancialAccount[];
  initialSupplier?: Supplier | null;
  onClearInitialSupplier?: () => void;
  onOpenLedger: (supplier: Supplier) => void;
  onRefresh: () => Promise<void>;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export default function SupplierOutstandingScreen({
  suppliers,
  purchases,
  financialAccounts = [],
  initialSupplier,
  onClearInitialSupplier,
  onOpenLedger,
  onRefresh,
  onShowToast,
}: SupplierOutstandingScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);
  const [search, setSearch] = useState('');
  const [bucketFilters, setBucketFilters] = useState<string[]>(['due']);
  const [expandedId, setExpandedId] = useState<string>('');
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  const [payTarget, setPayTarget] = useState<{
    supplier: SupplierOutstandingRow;
    bill?: SupplierOpenBillRow;
  } | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Cash');
  const [payAccountId, setPayAccountId] = useState('');
  const [payDate, setPayDate] = useState(getTodayStr());
  const [payUtr, setPayUtr] = useState('');
  const [payNote, setPayNote] = useState('');
  const [savingPay, setSavingPay] = useState(false);

  useEffect(() => {
    if (initialSupplier) {
      setSearch(initialSupplier.name || '');
      setExpandedId(String(initialSupplier.id || initialSupplier._id || ''));
      setBucketFilters([]);
      onClearInitialSupplier?.();
    }
  }, [initialSupplier, onClearInitialSupplier]);

  const outstanding = useMemo(
    () => computeSupplierOutstandingSummary({ suppliers, purchases }),
    [suppliers, purchases]
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return outstanding.rows.filter((r) => {
      if (bucketFilters.length > 0) {
        const matchesBucket = bucketFilters.some((bf) => {
          if (bf === 'due') return r.payableBalance > 0.01 || r.openBillsDue > 0.01;
          if (bf === 'overdue') return r.overdueAmount > 0.01;
          if (bf === 'current') return r.buckets.current > 0.01;
          if (bf === '1_7') return r.buckets.d1_7 > 0.01;
          if (bf === '8_15') return r.buckets.d8_15 > 0.01;
          if (bf === '16_30') return r.buckets.d16_30 > 0.01;
          if (bf === '30plus') return r.buckets.d30Plus > 0.01;
          if (bf === 'overlimit') return r.isOverCreditLimit;
          return false;
        });
        if (!matchesBucket) return false;
      }

      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.companyName.toLowerCase().includes(q) ||
        r.phone.toLowerCase().includes(q) ||
        r.gstin.toLowerCase().includes(q)
      );
    });
  }, [outstanding.rows, bucketFilters, search]);

  const { slice: pagedRows, totalItems, safePage } = useMemo(
    () => paginate(filteredRows, page, 10),
    [filteredRows, page]
  );

  const openSettleModal = (row: SupplierOutstandingRow, bill?: SupplierOpenBillRow) => {
    setPayTarget({ supplier: row, bill });
    setPayAmount(String(bill ? bill.dueAmount : Math.max(0, row.payableBalance || row.openBillsDue)));
    setPayMethod('Cash');
    setPayAccountId('');
    setPayDate(getTodayStr());
    setPayUtr('');
    setPayNote(
      bill
        ? t('Settlement for {{bill}}', { bill: bill.purchaseNumber })
        : t('Outstanding settlement for {{name}}', { name: row.name })
    );
  };

  const handleSettle = async () => {
    if (!payTarget) return;
    const amt = Number(payAmount);
    if (!amt || amt <= 0) {
      onShowToast('error', t('Enter a valid settlement amount.'));
      return;
    }

    const supIdRaw = payTarget.supplier.id || '';
    const isRealSup = Boolean(supIdRaw && !supIdRaw.startsWith('walkin_') && supIdRaw !== 'walk-in');
    const purchaseId = payTarget.bill?.id || '';
    const { paymentAccountId: resolvedAccId, paymentAccountName: resolvedAccName } =
      resolveSelectedAccountPayload(financialAccounts, payMethod, payAccountId);
    const payload = {
      supplierId: isRealSup ? supIdRaw : 'walk-in',
      supplierName: payTarget.supplier.name,
      purchaseId,
      amount: amt,
      method: payMethod,
      paymentAccountId: resolvedAccId,
      paymentAccountName: resolvedAccName,
      date: payDate,
      utr: payUtr.trim(),
      note: payNote.trim(),
    };

    const actions: Array<Record<string, unknown>> = [
      {
        type: 'create',
        domain: 'purchasePayments',
        tempItem: {
          id: createOptimisticId('ppay'),
          paymentNumber: 'PENDING',
          supplierId: payload.supplierId,
          supplierName: payload.supplierName,
          purchaseId,
          amount: amt,
          method: payload.method,
          accountId: resolvedAccId,
          accountName: resolvedAccName,
          utr: payload.utr,
          date: payload.date,
          note: payload.note,
          createdAt: new Date().toISOString(),
        },
        resolveServerItem: (d: unknown) => (d as { payment?: unknown } | undefined)?.payment,
      },
    ];
    if (isRealSup) {
      actions.push({
        type: 'balanceDelta',
        domain: 'suppliers',
        targetId: supIdRaw,
        delta: -amt,
      });
    }
    const targetPurchase = purchaseId
      ? purchases.find((p) => getEntityId(p) === purchaseId)
      : undefined;
    if (targetPurchase) {
      const nextPaid = (Number(targetPurchase.paidAmount) || 0) + amt;
      const total = Number(targetPurchase.grandTotal) || 0;
      const nextDue = Math.max(0, total - nextPaid);
      actions.push({
        type: 'update',
        domain: 'purchases',
        targetId: purchaseId,
        patch: {
          paidAmount: nextPaid,
          dueAmount: nextDue,
          paymentStatus: nextDue <= 0 ? 'PAID' : nextPaid > 0 ? 'PARTIAL' : 'UNPAID',
        },
      });
    }

    setPayTarget(null);
    setSavingPay(false);
    onShowToast('success', t('Payment voucher recorded.'));

    void runOptimisticDomain({
      actions: actions as never,
      request: async () =>
        apiFetch<{ success?: boolean; payment?: unknown; error?: string; message?: string }>(
          '/api/purchase-payments',
          {
            method: 'POST',
            silent: true,
            body: JSON.stringify(payload),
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

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const kpiWrap = r.isTabletOrDesktop ? { flex: 1, minWidth: 135, width: undefined } : undefined;
  return (
    <View style={styles.root}>
      <FlatList
        key={`so-${cardCols}`}
        numColumns={cardCols}
        data={pagedRows}
        keyExtractor={(item) => item.id}
        columnWrapperStyle={cardCols > 1 ? { gap: 10 } : undefined}
        contentContainerStyle={[
          styles.listContent,
          centeredContentStyle(r),
          { paddingHorizontal: r.paddingX },
        ]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
        ListHeaderComponent={
          <Card style={{ gap: 10 }}>
            <View>
              <Text style={[styles.title, { color: tokens.text }]}>{t('Supplier Outstanding')}</Text>
              <Text style={[styles.subtitle, { color: tokens.textMuted }]}>
                {t('Accounts payable, bill-wise aging buckets & credit limits')}
              </Text>
            </View>

            <View style={styles.kpiGrid}>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.roseBg, borderColor: tokens.roseBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.roseText }]}>{t('Total Payable')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.roseText }]}>
                  ₹{formatIndianCurrency(outstanding.summary.totalPayableOutstanding, 0)}
                </Text>
              </View>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.amberBg, borderColor: tokens.amberBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.amberText }]}>{t('Overdue Bills')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.amberText }]}>
                  ₹{formatIndianCurrency(outstanding.summary.totalOverdueAmount, 0)}
                </Text>
              </View>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}>
                <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Suppliers Due')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.text }]}>
                  {outstanding.summary.totalSuppliersWithDue}
                </Text>
              </View>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.purpleBg, borderColor: tokens.purpleBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.purpleText }]}>{t('Over Credit Limit')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.purpleText }]}>
                  {outstanding.summary.overCreditLimitCount}
                </Text>
              </View>
            </View>

            <LabeledInput
              placeholder={t('Search supplier name, company, phone, GSTIN...')}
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
                { id: 'all', label: t('All Suppliers') },
                { id: 'due', label: t('All Due') },
                { id: 'overdue', label: t('Overdue') },
                { id: 'current', label: t('Current') },
                { id: '1_7', label: t('1-7 Days') },
                { id: '8_15', label: t('8-15 Days') },
                { id: '16_30', label: t('16-30 Days') },
                { id: '30plus', label: t('30+ Days') },
                { id: 'overlimit', label: t('Over Limit') },
              ]}
              selectedValues={bucketFilters}
              onSelectValues={(next) => {
                setBucketFilters(next);
                setPage(1);
              }}
            />
          </Card>
        }
        renderItem={({ item }) => {
          const isExpanded = expandedId === item.id;
          const matchingSup = (suppliers || []).find((s) => String(s.id || s._id) === item.id);
          return (
            <View style={{ flex: 1, maxWidth: cardCols > 1 ? `${100 / cardCols}%` : '100%', minWidth: 0 }}>
              <Card style={[styles.rowCard, cardCols > 1 ? { height: '100%' } : undefined]}>
                <View style={styles.rowTop}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={[styles.supName, { color: tokens.text }]}>{item.name}</Text>
                    <Text style={[styles.supMeta, { color: tokens.textMuted }]}>
                      {t(item.paymentTerms)}
                      {item.openBillsCount > 0
                        ? `  •  ${t('{{count}} open bills', { count: item.openBillsCount })}`
                        : ''}
                      {item.oldestDueDateIso
                        ? `  •  ${t('Oldest due {{date}}', { date: formatDisplayDate(item.oldestDueDateIso) })}`
                        : ''}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={[styles.balAmt, { color: item.payableBalance > 0.01 ? tokens.roseText : tokens.emeraldText }]}>
                      ₹{formatIndianCurrency(item.payableBalance, 0)}
                    </Text>
                    {item.overdueAmount > 0.01 ? (
                      <Badge
                        label={t('Overdue ₹{{amount}}', { amount: formatIndianCurrency(item.overdueAmount, 0) })}
                        tone="amber"
                      />
                    ) : null}
                  </View>
                </View>

                {item.creditLimit > 0 ? (
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '600',
                      color: item.isOverCreditLimit ? tokens.roseText : tokens.textSecondary,
                    }}
                  >
                    {t('Credit Limit: ₹{{amount}} ({{pct}}% used)', {
                      amount: formatIndianCurrency(item.creditLimit, 0),
                      pct: item.creditUtilizationPct,
                    })}
                  </Text>
                ) : null}

                <View style={styles.actionRow}>
                  {item.payableBalance > 0.01 || item.openBillsDue > 0.01 ? (
                    <ThemedButton
                      title={t('Pay / Settle')}
                      variant="emerald"
                      compact
                      onPress={() => openSettleModal(item)}
                    />
                  ) : null}
                  {matchingSup ? (
                    <ThemedButton
                      title={t('Ledger')}
                      variant="secondary"
                      compact
                      onPress={() => onOpenLedger(matchingSup)}
                    />
                  ) : null}
                  {item.openBills.length > 0 ? (
                    <TouchableOpacity
                      onPress={() => setExpandedId(isExpanded ? '' : item.id)}
                      style={[styles.expandBtn, { borderColor: tokens.borderStrong, backgroundColor: tokens.cardSecondary }]}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.text }}>
                        {isExpanded
                          ? t('Hide Bills')
                          : t('Open Bills ({{count}})', { count: item.openBills.length })}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>

                {isExpanded && item.openBills.length > 0 ? (
                  <View style={[styles.billsWrap, { borderColor: tokens.border, backgroundColor: tokens.cardSecondary }]}>
                    {item.openBills.map((bill) => (
                      <View key={bill.id} style={[styles.billItem, { borderBottomColor: tokens.border }]}>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.billNum, { color: tokens.text }]}>
                            {bill.purchaseNumber}
                            {bill.supplierInvoiceNumber ? ` (${bill.supplierInvoiceNumber})` : ''}
                          </Text>
                          <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                            {t('Due {{date}} • {{bucket}}', {
                              date: formatDisplayDate(bill.dueDateIso),
                              bucket: t(bill.bucket),
                            })}
                          </Text>
                        </View>
                        <View style={{ alignItems: 'flex-end', gap: 4 }}>
                          <Text style={{ fontSize: 12, fontWeight: '800', color: tokens.roseText }}>
                            ₹{formatIndianCurrency(bill.dueAmount)}
                          </Text>
                          <TouchableOpacity
                            onPress={() => openSettleModal(item, bill)}
                            style={[styles.billPayBtn, { backgroundColor: tokens.emeraldBg, borderColor: tokens.emeraldBorder }]}
                          >
                            <Text style={{ fontSize: 10, fontWeight: '700', color: tokens.emeraldText }}>{t('Settle')}</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    ))}
                  </View>
                ) : null}
              </Card>
            </View>
          );
        }}
        ListEmptyComponent={
          <EmptyState
            icon="checkmark-done-circle-outline"
            title={t('No outstanding balances')}
            subtitle={t('All matching supplier payables are settled')}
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

      <Modal visible={Boolean(payTarget)} transparent animationType="slide" onRequestClose={() => setPayTarget(null)}>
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
              title={t('Settle Supplier Payable')}
              subtitle={
                payTarget?.bill
                  ? `${payTarget.supplier.name} • ${payTarget.bill.purchaseNumber}`
                  : payTarget?.supplier.name || ''
              }
              onClose={() => setPayTarget(null)}
            />
            <KeyboardAwareScrollView contentContainerStyle={styles.modalBody}>
              <LabeledInput
                label={t('Payment Amount (₹)')}
                required
                keyboardType="numeric"
                value={payAmount}
                onChangeText={setPayAmount}
              />
              <DatePickerField label={t('Payment Date')} value={payDate} onChange={setPayDate} />
              <View>
                <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>{t('Payment Method')}</Text>
                <HorizontalChips
                  options={PURCHASE_PAYMENT_MODES.filter((m) => m !== 'Credit').map((m) => ({
                    id: m,
                    label: m,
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
                label={t('UTR / Reference No.')}
                placeholder={t('Optional UPI / NEFT ref')}
                value={payUtr}
                onChangeText={setPayUtr}
              />
              <LabeledInput label={t('Note')} value={payNote} onChangeText={setPayNote} />
              <View style={styles.btnRow}>
                <ThemedButton title={t('Cancel')} variant="secondary" onPress={() => setPayTarget(null)} style={{ flex: 1 }} />
                <ThemedButton
                  title={t('Record Payment')}
                  variant="emerald"
                  loading={savingPay}
                  onPress={handleSettle}
                  style={{ flex: 1 }}
                />
              </View>
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  listContent: { padding: 12, paddingBottom: 28, gap: 10 },
  title: { fontSize: 17, fontWeight: '800' },
  subtitle: { fontSize: 11, marginTop: 2 },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  kpiBox: { width: '48.5%', borderWidth: 1, borderRadius: 10, padding: 8 },
  kpiLabel: { fontSize: 10, fontWeight: '600' },
  kpiVal: { fontSize: 13, fontWeight: '800', marginTop: 2 },
  rowCard: { gap: 8 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  supName: { fontSize: 14, fontWeight: '800' },
  supMeta: { fontSize: 11, marginTop: 2 },
  balAmt: { fontSize: 15, fontWeight: '800', marginBottom: 3 },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  expandBtn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  billsWrap: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 },
  billItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1 },
  billNum: { fontSize: 12, fontWeight: '700' },
  billPayBtn: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  modalCard: {
    maxHeight: '88%',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
  },
  modalBody: { padding: 14, gap: 10, paddingBottom: 28 },
  sectionLabel: { fontSize: 11, fontWeight: '700', marginBottom: 4 },
  btnRow: { flexDirection: 'row', gap: 8, marginTop: 6 },
});
