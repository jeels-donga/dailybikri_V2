import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchAllPages } from '../utils/fetchAllPages';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Customer, Invoice, Product, RecurringInvoice } from '../types';
import { useTheme } from '../context/ThemeContext';
import { apiFetch } from '../services/api';
import {
  PAYMENT_TERM_OPTIONS,
  RECURRING_FREQUENCIES,
  estimateMonthlyRecurringRevenue,
  formatDisplayDateIN,
  isRegisteredCustomerId,
  sanitizeCustomerName,
} from '../utils/invoiceAutomation';
import {
  Badge,
  Card,
  EmptyState,
  HorizontalChips,
  KeyboardAwareScrollView,
  KeyboardModalOverlay,
  LabeledInput,
  ModalHeader,
  ResponsiveGrid,
  ThemedButton,
} from './UIPrimitives';
import { useResponsive } from '../utils/responsive';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { matchesMultiFilter } from '../utils/filterUtils';
import { SkeletonCardList } from './Skeleton';

export interface RecurringInvoicesPanelProps {
  products: Product[];
  customers: Customer[];
  onInvoiceGenerated: (invoice?: Invoice | null) => Promise<void>;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export default function RecurringInvoicesPanel({
  products,
  customers,
  onInvoiceGenerated,
  onShowToast,
}: RecurringInvoicesPanelProps) {
  const { t } = useTranslation();
  const { runOptimisticLocal } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const [schedules, setSchedules] = useState<RecurringInvoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [runningDue, setRunningDue] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [frequencyFilter, setFrequencyFilter] = useState<string[]>([]);
  const [dueOnly, setDueOnly] = useState(false);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingSched, setEditingSched] = useState<RecurringInvoice | null>(null);
  const [saving, setSaving] = useState(false);

  const [templateName, setTemplateName] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [frequency, setFrequency] = useState<RecurringInvoice['frequency']>('monthly');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [paymentTerm, setPaymentTerm] = useState('Net 15 Days');
  const [autoMarkPaid, setAutoMarkPaid] = useState(false);
  const [autoSendReminder, setAutoSendReminder] = useState(true);
  const [itemName, setItemName] = useState('');
  const [itemProductId, setItemProductId] = useState('');
  const [itemQty, setItemQty] = useState('1');
  const [itemPrice, setItemPrice] = useState('0');
  const [itemGst, setItemGst] = useState('18');
  const [notes, setNotes] = useState('');

  const filteredSchedules = useMemo(() => {
    const q = search.trim().toLowerCase();
    const nowMs = Date.now();
    return (schedules || []).filter((s) => {
      if (!matchesMultiFilter(statusFilter, s.status)) return false;
      if (!matchesMultiFilter(frequencyFilter, s.frequency)) return false;
      const isDueNow = s.status === 'ACTIVE' && new Date(s.nextRunDate).getTime() <= nowMs;
      if (dueOnly && !isDueNow) return false;
      if (!q) return true;
      return (
        (s.templateName || '').toLowerCase().includes(q) ||
        (s.customer?.name || '').toLowerCase().includes(q) ||
        (s.customer?.phone || '').toLowerCase().includes(q) ||
        (s.notes || '').toLowerCase().includes(q)
      );
    });
  }, [schedules, search, statusFilter, frequencyFilter, dueOnly]);

  const loadSchedules = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoading(true);
    try {
      const { res, data } = await fetchAllPages<{
        success?: boolean;
        schedules?: RecurringInvoice[];
      }>('/api/recurring-invoices', 'schedules', { silent: true });
      if (res.ok && data.success) {
        setSchedules(data.schedules || []);
      }
    } catch {
      onShowToast('error', t('Failed to load recurring schedules.'));
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, [onShowToast]);

  useEffect(() => {
    loadSchedules();
  }, [loadSchedules]);

  const mrr = useMemo(() => estimateMonthlyRecurringRevenue(schedules), [schedules]);

  const openCreate = () => {
    setEditingSched(null);
    setTemplateName('');
    setCustomerId(customers[0]?.id || '');
    setFrequency('monthly');
    setStartDate(new Date().toISOString().slice(0, 10));
    setPaymentTerm('Net 15 Days');
    setAutoMarkPaid(false);
    setAutoSendReminder(true);
    setItemProductId('');
    setItemName('');
    setItemQty('1');
    setItemPrice('0');
    setItemGst('18');
    setNotes('');
    setModalOpen(true);
  };

  const openEdit = (sched: RecurringInvoice) => {
    setEditingSched(sched);
    setTemplateName(sched.templateName);
    setCustomerId(isRegisteredCustomerId(sched.customer?.id) ? sched.customer.id : '');
    setFrequency(sched.frequency || 'monthly');
    setStartDate(
      sched.nextRunDate ? new Date(sched.nextRunDate).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10)
    );
    setPaymentTerm(sched.paymentTerm || 'Net 15 Days');
    setAutoMarkPaid(Boolean(sched.autoMarkPaid));
    setAutoSendReminder(sched.autoSendReminder !== false);
    const first = sched.items?.[0];
    setItemProductId(first?.id || '');
    setItemName(first?.name || '');
    setItemQty(String(first?.quantity || 1));
    setItemPrice(String(first?.price || 0));
    setItemGst(String(first?.gstRate || 0));
    setNotes(sched.notes || '');
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!templateName.trim() || !itemName.trim()) {
      onShowToast('error', t('Schedule name and item name are required.'));
      return;
    }
    const cust = customers.find((c) => (c.id || c._id) === customerId);
    const customerPayload = cust
      ? {
          id: cust.id || cust._id || '',
          name: cust.name,
          phone: cust.phone || '',
          email: cust.email || '',
          gstin: cust.gstin || '',
          address: cust.address || '',
        }
      : { id: '', name: '' };

    if (editingSched && isOptimisticRecord(editingSched)) {
      onShowToast('error', t('Save failed.'));
      return;
    }

    const editingTarget = editingSched;
    const sid = editingTarget ? getEntityId(editingTarget) : '';
    const isEdit = Boolean(sid);
    const endpoint = isEdit ? `/api/recurring-invoices/${sid}` : '/api/recurring-invoices';
    const payload = {
      templateName: templateName.trim(),
      customer: customerPayload,
      items: [
        {
          id: itemProductId,
          name: itemName.trim(),
          quantity: Math.max(1, Number(itemQty) || 1),
          price: Math.max(0, Number(itemPrice) || 0),
          gstRate: Math.max(0, Number(itemGst) || 0),
          isTaxInclusive: false,
        },
      ],
      frequency,
      startDate,
      nextRunDate: startDate,
      paymentTerm,
      defaultPaymentMode: autoMarkPaid ? 'UPI' : 'Udhaar',
      autoMarkPaid,
      autoSendReminder,
      notes: notes.trim(),
    };
    const tempSched = (isEdit && editingTarget
      ? {
          ...editingTarget,
          ...payload,
          id: sid,
          _id: editingTarget._id || sid,
        }
      : {
          ...payload,
          id: createOptimisticId('recinv'),
          status: 'ACTIVE',
          generatedCount: 0,
        }) as unknown as RecurringInvoice;

    setModalOpen(false);
    setSaving(false);
    onShowToast('success', t('Recurring schedule saved!'));

    void runOptimisticLocal<RecurringInvoice>({
      currentList: schedules,
      setList: setSchedules,
      actions: [
        isEdit
          ? {
              type: 'update',
              targetId: sid,
              patch: tempSched,
              resolveServerItem: (d: unknown) =>
                (d as { schedule?: RecurringInvoice } | undefined)?.schedule,
            }
          : {
              type: 'create',
              tempItem: tempSched,
              resolveServerItem: (d: unknown) =>
                (d as { schedule?: RecurringInvoice } | undefined)?.schedule,
            },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; schedule?: RecurringInvoice; message?: string }>(endpoint, {
          method: isEdit ? 'PUT' : 'POST',
          silent: true,
          body: JSON.stringify(payload),
        }),
      errorMessage: t('Save failed.'),
      silentGlobalError: true,
      onCommit: async () => {
        await loadSchedules({ silent: true });
      },
      onRollback: (msg) => {
        onShowToast('error', msg || t('Save failed.'));
      },
    });
  };

  const handleGenerateNow = async (sched: RecurringInvoice) => {
    const sid = sched.id || sched._id || '';
    setBusyId(sid);
    try {
      const { res, data } = await apiFetch<{
        success?: boolean;
        invoice?: Invoice;
        message?: string;
      }>(`/api/recurring-invoices/${sid}/generate`, {
        method: 'POST',
        body: JSON.stringify({ advanceSchedule: true }),
      });
      if (res.ok && data.success) {
        onShowToast('success', data.message || t('Invoice generated!'));
        await loadSchedules();
        await onInvoiceGenerated(data.invoice || null);
      } else {
        onShowToast('error', data.message || t('Could not generate invoice.'));
      }
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('Generation failed.'));
    } finally {
      setBusyId('');
    }
  };

  const handleRunDue = async () => {
    setRunningDue(true);
    try {
      const { res, data } = await apiFetch<{ success?: boolean; processed?: number; queued?: boolean; message?: string }>(
        '/api/recurring-invoices/run-due',
        { method: 'POST', body: JSON.stringify({}) }
      );
      if (res.ok && data.success) {
        onShowToast(
          'success',
          data.queued
            ? (data.message || 'Recurring invoice run started in the background.')
            : (data.processed || 0) > 0
              ? t('Generated {{count}} recurring invoice(s)!', { count: data.processed })
              : t('No recurring schedules due right now.')
        );
        await loadSchedules();
        if ((data.processed || 0) > 0) await onInvoiceGenerated(null);
      }
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('Failed to run due schedules.'));
    } finally {
      setRunningDue(false);
    }
  };

  const handleTogglePause = async (sched: RecurringInvoice) => {
    const sid = getEntityId(sched);
    if (!sid || isOptimisticRecord(sched)) return;
    const nextStatus = sched.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';

    void runOptimisticLocal<RecurringInvoice>({
      currentList: schedules,
      setList: setSchedules,
      actions: [
        {
          type: 'update',
          targetId: sid,
          patch: { status: nextStatus },
          resolveServerItem: (d: unknown) =>
            (d as { schedule?: RecurringInvoice } | undefined)?.schedule,
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; schedule?: RecurringInvoice; message?: string }>(
          `/api/recurring-invoices/${sid}`,
          {
            method: 'PUT',
            silent: true,
            body: JSON.stringify({ status: nextStatus }),
          }
        ),
      errorMessage: t('Status update failed.'),
      silentGlobalError: true,
      onCommit: async () => {
        await loadSchedules({ silent: true });
      },
      onRollback: (msg) => {
        onShowToast('error', msg || t('Status update failed.'));
      },
    });
  };

  return (
    <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
      <Card style={{ gap: 10 }}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.heading, { color: tokens.text }]}>{t('Recurring B2B Billing')}</Text>
            <Text style={{ fontSize: 11.5, color: tokens.textMuted }}>
              {t('Auto-generate monthly retainers, subscriptions & repeat supply bills')}
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <ThemedButton title={t('+ New Schedule')} compact onPress={openCreate} />
          <ThemedButton
            title={t('Run Due ({{count}})', { count: mrr.dueNowCount })}
            variant="secondary"
            icon="flash-outline"
            compact
            loading={runningDue}
            onPress={handleRunDue}
          />
        </View>
      </Card>

      <View style={styles.kpiRow}>
        <Card style={styles.kpiCard}>
          <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Estimated MRR')}</Text>
          <Text style={[styles.kpiVal, { color: tokens.emeraldText }]}>
            ₹{mrr.mrr.toLocaleString('en-IN')}
          </Text>
          <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>
            {t('{{count}} active schedules', { count: mrr.activeCount })}
          </Text>
        </Card>
        <Card style={styles.kpiCard}>
          <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Due Now')}</Text>
          <Text style={[styles.kpiVal, { color: tokens.amberText }]}>{mrr.dueNowCount}</Text>
          <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>
            {t('Total templates: {{count}}', { count: schedules.length })}
          </Text>
        </Card>
      </View>

      <Card style={{ gap: 8 }}>
        <LabeledInput
          value={search}
          onChangeText={setSearch}
          leftIcon="search-outline"
          placeholder={t('Search schedule, customer, notes...')}
        />
        <HorizontalChips
          multiple
          allId="ALL"
          options={[
            { id: 'ALL', label: t('All Status') },
            { id: 'ACTIVE', label: t('ACTIVE') },
            { id: 'PAUSED', label: t('PAUSED') },
            { id: 'COMPLETED', label: t('COMPLETED') },
          ]}
          selectedValues={statusFilter}
          onSelectValues={setStatusFilter}
        />
        <HorizontalChips
          multiple
          allId="all"
          options={[
            { id: 'all', label: t('All Frequencies') },
            ...RECURRING_FREQUENCIES.map((f) => ({ id: f.id, label: t(f.label) })),
          ]}
          selectedValues={frequencyFilter}
          onSelectValues={setFrequencyFilter}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.textSecondary }}>{t('Due Now')}</Text>
          <Switch value={dueOnly} onValueChange={setDueOnly} />
        </View>
      </Card>

      {loading && filteredSchedules.length === 0 ? (
        <SkeletonCardList count={4} columns={r.colsFor(1, 2, 2, 3)} />
      ) : !loading && filteredSchedules.length === 0 ? (
        <EmptyState
          icon="repeat-outline"
          title={t('No recurring schedules')}
          subtitle={t('Tap \'+ New Schedule\' to automate repeat customer billing')}
        />
      ) : (
        <ResponsiveGrid columns={r.colsFor(1, 2, 2, 3)} gap={10}>
        {filteredSchedules.map((s) => {
          const sid = s.id || s._id || '';
          return (
            <Card key={sid} style={{ gap: 8 }}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 14.5, fontWeight: '800', color: tokens.text }}>
                    {s.templateName}
                  </Text>
                  <Text style={{ fontSize: 11.5, color: tokens.textMuted }}>
                    {t('{{customer}} • Every {{frequency}} • Next: {{nextDate}}', {
                      customer: sanitizeCustomerName(s.customer?.name) || '-',
                      frequency: t(s.frequency),
                      nextDate: formatDisplayDateIN(s.nextRunDate),
                    })}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: tokens.text }}>
                    ₹{Number(s.grandTotal || 0).toLocaleString('en-IN')}
                  </Text>
                  <Badge
                    label={t(s.status)}
                    tone={s.status === 'ACTIVE' ? 'emerald' : s.status === 'PAUSED' ? 'amber' : 'neutral'}
                  />
                </View>
              </View>

              <Text style={{ fontSize: 11, color: tokens.textSecondary }}>
                {t('Term: {{term}} • Generated: {{count}}', {
                  term: t(s.paymentTerm),
                  count: s.generatedCount || 0,
                })}
                {s.lastInvoiceNumber ? ` (${t('Last: {{invoice}}', { invoice: s.lastInvoiceNumber })})` : ''}
              </Text>

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                <ThemedButton
                  title={t('Generate Now')}
                  compact
                  loading={busyId === sid}
                  onPress={() => handleGenerateNow(s)}
                />
                {s.status !== 'COMPLETED' ? (
                  <ThemedButton
                    title={s.status === 'ACTIVE' ? t('Pause') : t('Resume')}
                    variant="secondary"
                    compact
                    onPress={() => handleTogglePause(s)}
                  />
                ) : null}
                <ThemedButton title={t('Edit')} variant="secondary" compact onPress={() => openEdit(s)} />
              </View>
            </Card>
          );
        })
        }
        </ResponsiveGrid>
      )}

      <Modal visible={modalOpen} transparent animationType="fade" onRequestClose={() => setModalOpen(false)}>
        <KeyboardModalOverlay style={styles.modalOverlay}>
          <View style={[styles.modalCard, r.modalCardStyle(), { backgroundColor: tokens.card, borderColor: tokens.border }]}>
            <ModalHeader
              title={editingSched ? t('Edit Recurring Schedule') : t('New Recurring Schedule')}
              onClose={() => setModalOpen(false)}
            />
            <KeyboardAwareScrollView contentContainerStyle={{ padding: 14, gap: 10 }}>
              <LabeledInput
                label={t('Schedule Name')}
                required
                value={templateName}
                onChangeText={setTemplateName}
                placeholder={t('Monthly Retainer - Party Name')}
              />
              <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.textSecondary }}>{t('Customer')}</Text>
              <HorizontalChips
                options={customers.slice(0, 15).map((c) => ({ id: c.id || c._id || '', label: c.name }))}
                selected={customerId}
                onSelect={setCustomerId}
              />
              <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.textSecondary }}>{t('Frequency')}</Text>
              <HorizontalChips
                options={RECURRING_FREQUENCIES}
                selected={frequency}
                onSelect={(id) => setFrequency(id as RecurringInvoice['frequency'])}
              />
              <LabeledInput label={t('Start / Next Date (YYYY-MM-DD)')} value={startDate} onChangeText={setStartDate} />
              <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.textSecondary }}>{t('Payment Term')}</Text>
              <HorizontalChips
                options={PAYMENT_TERM_OPTIONS.map((term) => ({ id: term, label: t(term) }))}
                selected={paymentTerm}
                onSelect={setPaymentTerm}
              />
              {products.length > 0 ? (
                <>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.textSecondary }}>
                    {t('Quick Pick Catalog Item')}
                  </Text>
                  <HorizontalChips
                    options={products.slice(0, 12).map((p) => ({ id: p.id, label: p.name }))}
                    selected={itemProductId}
                    onSelect={(pid) => {
                      const p = products.find((x) => x.id === pid);
                      if (p) {
                        setItemProductId(p.id);
                        setItemName(p.name);
                        setItemPrice(String(p.sellingPrice || 0));
                        setItemGst(String(p.gstRate || 0));
                      }
                    }}
                  />
                </>
              ) : null}
              <LabeledInput label={t('Item / Service Name')} required value={itemName} onChangeText={setItemName} />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <LabeledInput label={t('Qty')} keyboardType="numeric" value={itemQty} onChangeText={setItemQty} />
                </View>
                <View style={{ flex: 1 }}>
                  <LabeledInput label={t('Rate ₹')} keyboardType="numeric" value={itemPrice} onChangeText={setItemPrice} />
                </View>
                <View style={{ flex: 1 }}>
                  <LabeledInput label={t('GST %')} keyboardType="numeric" value={itemGst} onChangeText={setItemGst} />
                </View>
              </View>
              <View style={styles.rowBetween}>
                <Text style={{ fontSize: 12.5, color: tokens.text }}>{t('Auto-mark bills Paid')}</Text>
                <Switch value={autoMarkPaid} onValueChange={setAutoMarkPaid} />
              </View>
              <View style={styles.rowBetween}>
                <Text style={{ fontSize: 12.5, color: tokens.text }}>{t('Auto-email on generate')}</Text>
                <Switch value={autoSendReminder} onValueChange={setAutoSendReminder} />
              </View>
              <LabeledInput label={t('Notes')} value={notes} onChangeText={setNotes} />
              <ThemedButton title={t('Save Schedule')} loading={saving} onPress={handleSave} />
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 12, gap: 10, paddingBottom: 28 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  heading: { fontSize: 15, fontWeight: '800' },
  kpiRow: { flexDirection: 'row', gap: 8 },
  kpiCard: { flex: 1, gap: 2 },
  kpiLabel: { fontSize: 11, fontWeight: '600' },
  kpiVal: { fontSize: 16, fontWeight: '800' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.58)', justifyContent: 'center', padding: 16 },
  modalCard: { borderRadius: 16, borderWidth: 1, overflow: 'hidden', maxHeight: '92%' },
});
