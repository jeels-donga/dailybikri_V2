import React, { memo, useCallback, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Modal,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Customer, Invoice, Product } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { formatDisplayDate, formatIndianCurrency, paginate } from '../utils/formatters';
import {
  computeAgingSummary,
  computeInvoiceAging,
  formatDisplayDateIN,
  isRegisteredCustomerId,
  sanitizeCustomerName,
} from '../utils/invoiceAutomation';
import {
  SHORT_DATE_RANGE_PRESETS,
  isDateInFilterRange,
  matchesMultiFilter,
} from '../utils/filterUtils';
import BankReconciliationPanel from '../components/BankReconciliationPanel';
import RecurringInvoicesPanel from '../components/RecurringInvoicesPanel';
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
import { getEntityId } from '../utils/liveSync';

export interface InvoicesScreenProps {
  invoices: Invoice[];
  products?: Product[];
  customers?: Customer[];
  onViewInvoice: (inv: Invoice) => void;
  onEditInPOS: (inv: Invoice) => void;
  onEditSale: (inv: Invoice) => void;
  onReturnInvoice: (inv: Invoice) => void;
  onAddSale?: () => void;
  onInvoiceUpdated: (inv: Invoice) => void;
  onInvoiceDeleted: (invoiceId: string) => void;
  onRefresh: () => Promise<void>;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
  userRole?: string;
}

interface InvoiceListCardProps {
  item: Invoice;
  cardCols: number;
  tokens: ReturnType<typeof useTheme>['tokens'];
  isReminding: boolean;
  onViewInvoice: (inv: Invoice) => void;
  onPay: (inv: Invoice) => void;
  onRemind: (inv: Invoice) => void;
  onEditInPOS: (inv: Invoice) => void;
  onEditSale: (inv: Invoice) => void;
  onReturnInvoice: (inv: Invoice) => void;
  onDelete?: (inv: Invoice) => void;
}

const InvoiceListCard = memo(function InvoiceListCard({
  item,
  cardCols,
  tokens,
  isReminding,
  onViewInvoice,
  onPay,
  onRemind,
  onEditInPOS,
  onEditSale,
  onReturnInvoice,
  onDelete,
}: InvoiceListCardProps) {
  const { t } = useTranslation();
  const due = Number(item.dueAmount) || 0;
  const isDue = due > 0.01;
  const aging = computeInvoiceAging(item);

  return (
    <View style={{ flex: 1, maxWidth: cardCols > 1 ? `${100 / cardCols}%` : '100%', minWidth: 0 }}>
      <Card style={{ gap: 8, height: cardCols > 1 ? '100%' : undefined }}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.invNo, { color: tokens.text }]}>
              {item.invoiceNumber}
            </Text>
            <Text style={[styles.invMeta, { color: tokens.textMuted }]}>
              {formatDisplayDate(item.date)}{sanitizeCustomerName(item.customer?.name) ? ` • ${sanitizeCustomerName(item.customer?.name)}` : ''}
            </Text>
            {isDue ? (
              <Text style={{ fontSize: 11, color: aging.isOverdue ? tokens.roseText : tokens.textMuted, marginTop: 1 }}>
                {t('Due: {{date}}', { date: formatDisplayDateIN(aging.dueDateIso) })}
                {aging.isOverdue ? ` (${t('{{days}}d overdue', { days: aging.daysOverdue })})` : ''}
                {item.reminderCount ? ` • ${t('{{count}}x reminded', { count: item.reminderCount })}` : ''}
              </Text>
            ) : null}
          </View>
          <View style={{ alignItems: 'flex-end', gap: 4 }}>
            <Text style={[styles.invTotal, { color: tokens.text }]}>
              ₹{formatIndianCurrency(item.grandTotal)}
            </Text>
            <View style={{ flexDirection: 'row', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              {item.source === 'recurring' ? <Badge label={t('Recurring')} tone="blue" /> : null}
              {aging.isOverdue ? <Badge label={t('Overdue {{days}}d', { days: aging.daysOverdue })} tone="rose" /> : null}
              {item.returnStatus ? (
                <Badge
                  label={item.returnStatus === 'FULL_RETURN' ? t('Returned') : t('Partial Ret')}
                  tone="amber"
                />
              ) : null}
              <Badge
                label={isDue ? t('Due ₹{{amount}}', { amount: due.toFixed(0) }) : t('Paid')}
                tone={isDue ? 'amber' : 'emerald'}
              />
              <Badge label={t(item.paymentMode || 'Cash')} tone="neutral" />
            </View>
          </View>
        </View>

        <View style={[styles.actionRow, { borderTopColor: tokens.border }]}>
          <ThemedButton
            title={t('Receipt')}
            variant="secondary"
            icon="print-outline"
            compact
            onPress={() => onViewInvoice(item)}
          />
          {isDue && (
            <>
              <ThemedButton
                title={t('Pay Due')}
                variant="emerald"
                icon="cash-outline"
                compact
                onPress={() => onPay(item)}
              />
              <ThemedButton
                title={t('Remind')}
                variant="secondary"
                icon="notifications-outline"
                compact
                loading={isReminding}
                onPress={() => onRemind(item)}
              />
            </>
          )}
          <ThemedButton
            title={t('POS Edit')}
            variant="secondary"
            icon="create-outline"
            compact
            onPress={() => onEditInPOS(item)}
          />
          <ThemedButton
            title={t('Full Edit')}
            variant="secondary"
            compact
            onPress={() => onEditSale(item)}
          />
          <ThemedButton
            title={t('Return')}
            variant="amber"
            compact
            onPress={() => onReturnInvoice(item)}
          />
          {onDelete && (
            <TouchableOpacity
              onPress={() => onDelete(item)}
              style={[
                styles.iconDeleteBtn,
                { backgroundColor: tokens.roseBg, borderColor: tokens.roseBorder },
              ]}
            >
              <Text style={{ color: tokens.roseText, fontSize: 11.5, fontWeight: '700' }}>
                {t('Del')}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </Card>
    </View>
  );
});

const STATUS_FILTERS = [
  { id: 'all', label: 'All Status' },
  { id: 'paid', label: 'Paid' },
  { id: 'partial', label: 'Partial' },
  { id: 'due', label: 'Due' },
  { id: 'overdue', label: 'Overdue' },
];

const PAYMENT_MODE_FILTERS = [
  { id: 'all', label: 'All Modes' },
  { id: 'Cash', label: 'Cash' },
  { id: 'UPI', label: 'UPI' },
  { id: 'Card', label: 'Card' },
  { id: 'Udhaar', label: 'Udhaar' },
];

export default function InvoicesScreen({
  invoices,
  products = [],
  customers = [],
  onViewInvoice,
  onEditInPOS,
  onEditSale,
  onReturnInvoice,
  onAddSale,
  onInvoiceUpdated,
  onInvoiceDeleted,
  onRefresh,
  onShowToast,
  userRole = 'admin',
}: InvoicesScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const canReconcileAndRecur = ['superAdmin', 'admin', 'manager', 'accountant'].includes(userRole);
  const canDeleteInvoices = ['superAdmin', 'admin', 'manager'].includes(userRole);
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2, 3);
  const [subTab, setSubTab] = useState<'register' | 'reconcile' | 'recurring'>('register');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilters, setStatusFilters] = useState<string[]>([]);
  const [paymentModeFilters, setPaymentModeFilters] = useState<string[]>([]);
  const [agingBucket, setAgingBucket] = useState('all');
  const [dateRange, setDateRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [shippingFilters, setShippingFilters] = useState<string[]>([]);
  const [supplyFilters, setSupplyFilters] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);
  const [remindingId, setRemindingId] = useState('');
  const [runningAutoRemind, setRunningAutoRemind] = useState(false);

  // Payment modal
  const [payingInvoice, setPayingInvoice] = useState<Invoice | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Cash');
  const [payNote, setPayNote] = useState('');
  const [savingPay, setSavingPay] = useState(false);

  // Delete confirmation
  const [deletingInvoice, setDeletingInvoice] = useState<Invoice | null>(null);
  const [deleting, setDeleting] = useState(false);

  const agingSummary = useMemo(() => computeAgingSummary(invoices), [invoices]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (!isDateInFilterRange(inv.date || inv.createdAt, dateRange, customStartDate, customEndDate)) {
        return false;
      }
      const due = Number(inv.dueAmount) || 0;
      const paid = Number(inv.paidAmount) || 0;
      const modeLower = String(inv.paymentMode || 'Cash').toLowerCase();
      const aging = computeInvoiceAging(inv);

      if (paymentModeFilters.length > 0) {
        const matchesMode = paymentModeFilters.some((m) => {
          if (m === 'Cash') return modeLower.includes('cash');
          if (m === 'UPI') return modeLower.includes('upi') || modeLower.includes('qr') || modeLower.includes('online');
          if (m === 'Card') return modeLower.includes('card');
          if (m === 'Udhaar') return modeLower.includes('udhaar') || modeLower.includes('credit');
          return modeLower === m.toLowerCase();
        });
        if (!matchesMode) return false;
      }

      if (statusFilters.length > 0) {
        const matchesStatus = statusFilters.some((st) => {
          if (st === 'paid') return due <= 0.01 && inv.status !== 'UNPAID' && inv.status !== 'PAID_PARTIAL';
          if (st === 'partial') return due > 0.01 && paid > 0.01;
          if (st === 'due') return due > 0.01;
          if (st === 'overdue') return aging.isOverdue;
          return false;
        });
        if (!matchesStatus) return false;
      }

      if (agingBucket !== 'all' && aging.bucket !== agingBucket) return false;
      if (shippingFilters.length > 0 && !matchesMultiFilter(shippingFilters, inv.shippingStatus || 'None')) {
        return false;
      }
      if (supplyFilters.length > 0) {
        const hasGstin = Boolean(String(inv.customer?.gstin || '').trim());
        const isInter = Number(inv.igst) > 0;
        const okSupply = supplyFilters.some((sf) => {
          if (sf === 'B2B') return hasGstin;
          if (sf === 'B2C') return !hasGstin;
          if (sf === 'Inter-State') return isInter;
          if (sf === 'Intra-State') return !isInter;
          return false;
        });
        if (!okSupply) return false;
      }
      if (!q) return true;
      return (
        inv.invoiceNumber?.toLowerCase().includes(q) ||
        inv.customer?.name?.toLowerCase().includes(q) ||
        inv.customer?.phone?.toLowerCase().includes(q)
      );
    });
  }, [
    invoices,
    searchQuery,
    statusFilters,
    paymentModeFilters,
    agingBucket,
    dateRange,
    customStartDate,
    customEndDate,
    shippingFilters,
    supplyFilters,
  ]);

  const handleRemindInvoice = async (inv: Invoice) => {
    const invId = inv.id || inv._id || '';
    setRemindingId(invId);
    try {
      const { res, data } = await apiFetch<{
        success?: boolean;
        invoice?: Invoice;
        message?: string;
      }>(`/api/invoices/${invId}/remind`, {
        method: 'POST',
        body: JSON.stringify({ channel: 'auto' }),
      });
      if (res.ok && data.success) {
        if (data.invoice) onInvoiceUpdated(data.invoice);
        onShowToast('success', data.message || t('Reminder sent for {{invoice}}', { invoice: inv.invoiceNumber }));
      } else {
        onShowToast('error', data.message || t('Could not send reminder.'));
      }
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('Reminder failed.'));
    } finally {
      setRemindingId('');
    }
  };

  const handleRunAutoReminders = async () => {
    setRunningAutoRemind(true);
    try {
      const { res, data } = await apiFetch<{
        success?: boolean;
        processed?: number;
        emailsSent?: number;
        whatsappQueued?: number;
        reason?: string;
      }>('/api/reminders/run', {
        method: 'POST',
        body: JSON.stringify({ force: false }),
      });
      if (res.ok && data.success) {
        onShowToast(
          'success',
          (data.processed || 0) > 0
            ? t('Auto-Reminders: {{emails}} email(s), {{wa}} WhatsApp queued.', {
                emails: data.emailsSent || 0,
                wa: data.whatsappQueued || 0,
              })
            : data.reason || t('No overdue invoices eligible right now.')
        );
        if ((data.processed || 0) > 0) await onRefresh();
      }
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('Auto-reminder run failed.'));
    } finally {
      setRunningAutoRemind(false);
    }
  };

  const metrics = useMemo(() => {
    let total = 0;
    let due = 0;
    filtered.forEach((i) => {
      total += Number(i.grandTotal) || 0;
      due += Number(i.dueAmount) || 0;
    });
    return {
      count: filtered.length,
      total,
      paid: Math.max(0, total - due),
      due,
    };
  }, [filtered]);

  const paged = useMemo(() => paginate(filtered, page, 12), [filtered, page]);

  const handlePullRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const handleOpenPayModal = useCallback((inv: Invoice) => {
    setPayingInvoice(inv);
    setPayAmount(String(Number(inv.dueAmount || 0).toFixed(2)));
    setPayMethod('Cash');
    setPayNote('');
  }, []);

  const handleRemindInvoiceRef = useRef(handleRemindInvoice);
  handleRemindInvoiceRef.current = handleRemindInvoice;
  const onRemindCard = useCallback((inv: Invoice) => {
    handleRemindInvoiceRef.current(inv);
  }, []);
  const onDeleteCard = useCallback((inv: Invoice) => {
    setDeletingInvoice(inv);
  }, []);

  const handleRecordPayment = async () => {
    if (!payingInvoice) return;
    const amt = Number(payAmount) || 0;
    if (amt <= 0) {
      onShowToast('error', t('Enter a valid payment amount greater than 0.'));
      return;
    }

    const targetInvoice = payingInvoice;
    const invId = String(getEntityId(targetInvoice));
    const curPaid = Number(targetInvoice.paidAmount) || 0;
    const curDue = Number(targetInvoice.dueAmount) > 0
      ? Number(targetInvoice.dueAmount)
      : Math.max(0, (Number(targetInvoice.grandTotal) || 0) - curPaid);
    const applied = Math.min(curDue > 0 ? curDue : amt, amt);
    const nextPaid = Math.round((curPaid + applied) * 100) / 100;
    const nextDue = Math.max(0, Math.round(((Number(targetInvoice.grandTotal) || 0) - nextPaid) * 100) / 100);
    const methodVal = payMethod;
    const noteVal = payNote.trim();
    const custId = String(targetInvoice.customer?.id || '');

    setPayingInvoice(null);

    const actions: any[] = [
      {
        type: 'update',
        domain: 'invoices',
        targetId: invId,
        patch: {
          paidAmount: nextPaid,
          dueAmount: nextDue,
          payments: [
            ...(Array.isArray(targetInvoice.payments) ? targetInvoice.payments : []),
            { method: methodVal, amount: applied, date: new Date().toISOString(), note: noteVal },
          ],
        },
        resolveServerItem: (d: { invoice?: Invoice }) => d?.invoice,
      },
    ];
    if (isRegisteredCustomerId(custId)) {
      actions.push({
        type: 'balanceDelta',
        domain: 'customers',
        targetId: custId,
        delta: -applied,
      });
    }

    runOptimisticDomain({
      actions,
      scope: ['invoices', 'customers'],
      errorMessage: t('Payment update failed.'),
      request: () =>
        apiFetch<{ success?: boolean; invoice?: Invoice; message?: string }>(
          `/api/invoices/${invId}/payment`,
          {
            method: 'POST',
            silent: true,
            body: JSON.stringify({
              amount: amt,
              method: methodVal,
              note: noteVal,
            }),
          }
        ),
    });
  };

  const handleConfirmDelete = async () => {
    if (!deletingInvoice) return;
    setDeleting(true);
    try {
      const { res, data } = await apiFetch<{ success?: boolean; message?: string }>(
        `/api/invoices/${deletingInvoice.id}`,
        { method: 'DELETE' }
      );
      if (!res.ok || !data.success) {
        onShowToast('error', data.message || t('Could not delete invoice.'));
        return;
      }
      onInvoiceDeleted(deletingInvoice.id);
      setDeletingInvoice(null);
      onShowToast('success', t('Deleted {{invoice}}', { invoice: deletingInvoice.invoiceNumber }));
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('Delete failed.'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <View style={{ flex: 1 }}>
      {/* Sub-Module Switcher */}
      <View
        style={[
          { paddingTop: 10, paddingBottom: 4 },
          centeredContentStyle(r),
          { paddingHorizontal: r.paddingX },
        ]}
      >
        <HorizontalChips
          options={
            canReconcileAndRecur
              ? [
                  { id: 'register', label: t('Invoices & Aging') },
                  { id: 'reconcile', label: t('Bank / UPI Reconcile') },
                  { id: 'recurring', label: t('Recurring') },
                ]
              : [{ id: 'register', label: t('Invoices & Aging') }]
          }
          selected={canReconcileAndRecur ? subTab : 'register'}
          onSelect={(id) => setSubTab(id as typeof subTab)}
        />
      </View>

      {canReconcileAndRecur && subTab === 'reconcile' && (
        <BankReconciliationPanel
          invoices={invoices}
          onRefreshInvoices={onRefresh}
          onShowToast={onShowToast}
        />
      )}

      {canReconcileAndRecur && subTab === 'recurring' && (
        <RecurringInvoicesPanel
          products={products}
          customers={customers}
          onInvoiceGenerated={async (inv) => {
            if (inv) onInvoiceUpdated(inv);
            await onRefresh();
          }}
          onShowToast={onShowToast}
        />
      )}

      {(subTab === 'register' || !canReconcileAndRecur) && (
        <View style={{ flex: 1 }}>
          {/* Filters Header */}
          <View style={[styles.topControls, centeredContentStyle(r), { paddingHorizontal: r.paddingX }]}>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <View style={{ flex: 1, minWidth: 180 }}>
                <LabeledInput
                  value={searchQuery}
                  onChangeText={(v) => {
                    setSearchQuery(v);
                    setPage(1);
                  }}
                  leftIcon="search-outline"
                  placeholder={t('Search invoice #, customer or phone...')}
                />
              </View>
              {onAddSale && (
                <ThemedButton
                  title={t('+ Sale')}
                  compact
                  onPress={onAddSale}
                />
              )}
              <ThemedButton
                title={t('Remind All')}
                variant="amber"
                icon="notifications-outline"
                compact
                loading={runningAutoRemind}
                onPress={handleRunAutoReminders}
              />
            </View>
            <HorizontalChips
              multiple
              allId="all"
              options={PAYMENT_MODE_FILTERS.map((f) => ({ id: f.id, label: t(f.label) }))}
              selectedValues={paymentModeFilters}
              onSelectValues={(next) => {
                setPaymentModeFilters(next);
                setPage(1);
              }}
            />
            <HorizontalChips
              multiple
              allId="all"
              options={STATUS_FILTERS.map((f) => ({ id: f.id, label: t(f.label) }))}
              selectedValues={statusFilters}
              onSelectValues={(next) => {
                setStatusFilters(next);
                setPage(1);
              }}
            />
            <DateRangeFilterBar
              range={dateRange}
              onRangeChange={(next) => {
                setDateRange(next);
                setPage(1);
              }}
              customStartDate={customStartDate}
              onCustomStartChange={(next) => {
                setCustomStartDate(next);
                setPage(1);
              }}
              customEndDate={customEndDate}
              onCustomEndChange={(next) => {
                setCustomEndDate(next);
                setPage(1);
              }}
              presets={SHORT_DATE_RANGE_PRESETS}
            />
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <View style={{ flex: 1, minWidth: 145 }}>
                <MultiSelectFilterField
                  label={t('Shipping')}
                  allLabel={t('All Shipping')}
                  selected={shippingFilters}
                  onChange={(next) => {
                    setShippingFilters(next);
                    setPage(1);
                  }}
                  options={[
                    { id: 'None', label: t('None / Counter') },
                    { id: 'Ordered', label: t('Ordered') },
                    { id: 'Packed', label: t('Packed') },
                    { id: 'Shipped', label: t('Shipped') },
                    { id: 'Delivered', label: t('Delivered') },
                    { id: 'Cancelled', label: t('Cancelled') },
                  ]}
                />
              </View>
              <View style={{ flex: 1, minWidth: 145 }}>
                <MultiSelectFilterField
                  label={t('GST / Supply')}
                  allLabel={t('All Supply')}
                  selected={supplyFilters}
                  onChange={(next) => {
                    setSupplyFilters(next);
                    setPage(1);
                  }}
                  options={[
                    { id: 'B2B', label: t('B2B (GSTIN)') },
                    { id: 'B2C', label: t('B2C') },
                    { id: 'Intra-State', label: t('Intra-State') },
                    { id: 'Inter-State', label: t('Inter-State') },
                  ]}
                />
              </View>
            </View>
            {agingSummary.totalDueCount > 0 && (
              <HorizontalChips
                options={[
                  { id: 'all', label: t('All Aging ({{count}})', { count: agingSummary.totalDueCount }) },
                  { id: 'Current', label: t('Current ₹{{amount}}', { amount: agingSummary.buckets.current.amount.toFixed(0) }) },
                  { id: '1-7 Days', label: t('1-7d ₹{{amount}}', { amount: agingSummary.buckets.d1_7.amount.toFixed(0) }) },
                  { id: '8-15 Days', label: t('8-15d ₹{{amount}}', { amount: agingSummary.buckets.d8_15.amount.toFixed(0) }) },
                  { id: '16-30 Days', label: t('16-30d ₹{{amount}}', { amount: agingSummary.buckets.d16_30.amount.toFixed(0) }) },
                  { id: '30+ Days', label: t('30+d ₹{{amount}}', { amount: agingSummary.buckets.d30Plus.amount.toFixed(0) }) },
                ]}
                selected={agingBucket}
                onSelect={(id) => {
                  setAgingBucket(id);
                  setPage(1);
                }}
              />
            )}
            {/* Summary Strip */}
            <View style={[styles.summaryStrip, { flexWrap: 'wrap' }]}>
              <View style={[styles.kpiMini, { backgroundColor: tokens.card, borderColor: tokens.border }]}>
                <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Bills')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.text }]}>{metrics.count}</Text>
              </View>
              <View style={[styles.kpiMini, { backgroundColor: tokens.card, borderColor: tokens.border }]}>
                <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Overdue')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.roseText }]}>
                  ₹{formatIndianCurrency(agingSummary.overdueAmount, 0)}
                </Text>
              </View>
              <View style={[styles.kpiMini, { backgroundColor: tokens.card, borderColor: tokens.border }]}>
                <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Pending Due')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.amberText }]}>
                  ₹{formatIndianCurrency(metrics.due, 0)}
                </Text>
              </View>
            </View>
          </View>

          <FlatList
            key={`inv-${cardCols}`}
            numColumns={cardCols}
            data={paged.slice}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            removeClippedSubviews={Platform.OS !== 'web'}
            initialNumToRender={8}
            maxToRenderPerBatch={8}
            windowSize={5}
            columnWrapperStyle={cardCols > 1 ? { gap: 10 } : undefined}
            contentContainerStyle={[
              { padding: 12, paddingTop: 4, gap: 10, paddingBottom: 24 },
              centeredContentStyle(r),
              { paddingHorizontal: r.paddingX },
            ]}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={handlePullRefresh} />
            }
            ListEmptyComponent={
              <EmptyState
                icon="receipt-outline"
                title={t('No matching invoices')}
                subtitle={t('Sales created via POS or Add Sale appear here')}
              />
            }
            ListFooterComponent={
              <PaginationBar
                currentPage={paged.safePage}
                totalItems={paged.totalItems}
                pageSize={12}
                onPageChange={setPage}
                label={t('invoices')}
              />
            }
            renderItem={({ item }) => (
              <InvoiceListCard
                item={item}
                cardCols={cardCols}
                tokens={tokens}
                isReminding={remindingId === item.id}
                onViewInvoice={onViewInvoice}
                onPay={handleOpenPayModal}
                onRemind={onRemindCard}
                onEditInPOS={onEditInPOS}
                onEditSale={onEditSale}
                onReturnInvoice={onReturnInvoice}
                onDelete={canDeleteInvoices ? onDeleteCard : undefined}
              />
            )}
            showsVerticalScrollIndicator={false}
          />
        </View>
      )}

      {/* Record Payment Modal */}
      <Modal
        visible={Boolean(payingInvoice)}
        transparent
        animationType="fade"
        onRequestClose={() => setPayingInvoice(null)}
      >
        <KeyboardModalOverlay style={styles.modalOverlay}>
          <View
            style={[
              styles.modalCard,
              r.modalCardStyle(false),
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <ModalHeader
              title={t('Receive Payment • {{invoice}}', { invoice: payingInvoice?.invoiceNumber || '' })}
              subtitle={t('Balance Due: ₹{{amount}}', { amount: Number(payingInvoice?.dueAmount || 0).toFixed(2) })}
              onClose={() => setPayingInvoice(null)}
            />
            <KeyboardAwareScrollView bounces={false} contentContainerStyle={{ padding: 14, gap: 10 }}>
              <LabeledInput
                label={t('Amount Received (₹)')}
                required
                keyboardType="numeric"
                value={payAmount}
                onChangeText={setPayAmount}
              />
              <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.textSecondary }}>
                {t('Payment Mode')}
              </Text>
              <HorizontalChips
                options={['Cash', 'UPI', 'Card', 'Bank Transfer'].map((m) => ({
                  id: m,
                  label: t(m),
                }))}
                selected={payMethod}
                onSelect={setPayMethod}
              />
              <LabeledInput
                label={t('Note')}
                value={payNote}
                onChangeText={setPayNote}
                placeholder={t('UPI ref or remark')}
              />
              <ThemedButton
                title={t('Save Payment')}
                variant="emerald"
                icon="checkmark-circle-outline"
                loading={savingPay}
                onPress={handleRecordPayment}
              />
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      <ConfirmDialog
        visible={Boolean(deletingInvoice)}
        title={t('Delete Invoice?')}
        message={t(
          'Deleting {{invoice}} will restore sold product stock and reverse any Khata balance.',
          { invoice: deletingInvoice?.invoiceNumber || '' }
        )}
        confirmLabel={t('Delete Invoice')}
        loading={deleting}
        onCancel={() => setDeletingInvoice(null)}
        onConfirm={handleConfirmDelete}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  topControls: { padding: 12, paddingBottom: 6, gap: 8 },
  summaryStrip: { flexDirection: 'row', gap: 8 },
  kpiMini: {
    flex: 1,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  kpiLabel: { fontSize: 10.5, fontWeight: '600' },
  kpiVal: { fontSize: 13.5, fontWeight: '800', marginTop: 2 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  invNo: { fontSize: 14.5, fontWeight: '800' },
  invMeta: { fontSize: 11.5, marginTop: 2 },
  invTotal: { fontSize: 15, fontWeight: '800' },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingTop: 8,
    borderTopWidth: 1,
    alignItems: 'center',
  },
  iconDeleteBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.58)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: { borderRadius: 16, borderWidth: 1, overflow: 'hidden', maxHeight: '100%', flexShrink: 1 },
});
