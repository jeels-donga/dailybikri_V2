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
import { ExpenseCategory, RecurringExpense } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { formatDisplayDate, formatIndianCurrency, getTodayStr, paginate } from '../utils/formatters';
import {
  EXPENSE_FREQUENCIES,
  EXPENSE_PAYMENT_MODES,
  computeExpenseBreakdown,
  estimateMonthlyRecurringExpense,
  formatExpenseIsoDate,
} from '../utils/expenseAutomation';
import { matchesMultiFilter } from '../utils/filterUtils';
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
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';

export interface RecurringExpensesScreenProps {
  recurringExpenses: RecurringExpense[];
  categories: ExpenseCategory[];
  onRefresh: () => Promise<void>;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const EMPTY_FORM = {
  templateName: '',
  title: '',
  categoryId: '',
  categoryName: 'Rent & Lease',
  vendorName: '',
  amount: '',
  gstRate: '0',
  paymentMode: 'Bank Transfer',
  frequency: 'monthly' as RecurringExpense['frequency'],
  intervalCount: '1',
  nextRunDate: getTodayStr(),
  notes: '',
};

export default function RecurringExpensesScreen({
  recurringExpenses,
  categories,
  onRefresh,
  onShowToast,
}: RecurringExpensesScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);
  const [search, setSearch] = useState('');
  const [statusFilters, setStatusFilters] = useState<string[]>([]);
  const [categoryFilters, setCategoryFilters] = useState<string[]>([]);
  const [frequencyFilters, setFrequencyFilters] = useState<string[]>([]);
  const [dueOnly, setDueOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingSch, setEditingSch] = useState<RecurringExpense | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [saving, setSaving] = useState(false);
  const [runningDue, setRunningDue] = useState(false);

  const [deletingSch, setDeletingSch] = useState<RecurringExpense | null>(null);
  const [deleting, setDeleting] = useState(false);

  const estimate = useMemo(
    () => estimateMonthlyRecurringExpense(recurringExpenses),
    [recurringExpenses]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const nowTs = Date.now();
    return (recurringExpenses || []).filter((r) => {
      if (!matchesMultiFilter(statusFilters, r.status || 'ACTIVE')) return false;
      if (categoryFilters.length > 0) {
        const catOk =
          matchesMultiFilter(categoryFilters, String(r.categoryId || '')) ||
          matchesMultiFilter(categoryFilters, String(r.categoryName || ''));
        if (!catOk) return false;
      }
      if (!matchesMultiFilter(frequencyFilters, r.frequency || 'monthly')) return false;
      if (dueOnly && !(r.status === 'ACTIVE' && new Date(r.nextRunDate || 0).getTime() <= nowTs)) {
        return false;
      }
      if (!q) return true;
      return (
        (r.templateName || '').toLowerCase().includes(q) ||
        (r.title || '').toLowerCase().includes(q) ||
        (r.vendorName || '').toLowerCase().includes(q) ||
        (r.categoryName || '').toLowerCase().includes(q)
      );
    });
  }, [recurringExpenses, search, statusFilters, categoryFilters, frequencyFilters, dueOnly]);

  const { slice: pagedRows, totalItems, safePage } = useMemo(
    () => paginate(filtered, page, 10),
    [filtered, page]
  );

  const previewTotal = useMemo(
    () => computeExpenseBreakdown({ amount: form.amount, gstRate: form.gstRate }).totalAmount,
    [form.amount, form.gstRate]
  );

  const openAdd = () => {
    const firstCat = (categories || [])[0];
    setEditingSch(null);
    setForm({
      ...EMPTY_FORM,
      categoryId: firstCat ? String(firstCat.id || firstCat._id || '') : '',
      categoryName: firstCat?.name || 'Rent & Lease',
      nextRunDate: getTodayStr(),
    });
    setModalOpen(true);
  };

  const openEdit = (sch: RecurringExpense) => {
    setEditingSch(sch);
    setForm({
      templateName: sch.templateName || '',
      title: sch.title || '',
      categoryId: sch.categoryId || '',
      categoryName: sch.categoryName || 'General',
      vendorName: sch.vendorName || '',
      amount: String(sch.amount || ''),
      gstRate: String(sch.gstRate || 0),
      paymentMode: sch.paymentMode || 'Bank Transfer',
      frequency: sch.frequency || 'monthly',
      intervalCount: String(sch.intervalCount || 1),
      nextRunDate: formatExpenseIsoDate(sch.nextRunDate || new Date()),
      notes: sch.notes || '',
    });
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!form.templateName.trim() || previewTotal <= 0) {
      onShowToast('error', t('Schedule name and amount > 0 are required.'));
      return;
    }
    if (editingSch && isOptimisticRecord(editingSch)) {
      onShowToast('error', t('Could not save schedule.'));
      return;
    }

    const editingTarget = editingSch;
    const id = editingTarget ? getEntityId(editingTarget) : '';
    const isEdit = Boolean(id);
    const payload = {
      templateName: form.templateName.trim(),
      title: (form.title || form.templateName).trim(),
      categoryId: form.categoryId,
      categoryName: form.categoryName,
      vendorName: form.vendorName.trim(),
      amount: Number(form.amount) || 0,
      gstRate: Number(form.gstRate) || 0,
      paymentMode: form.paymentMode,
      frequency: form.frequency,
      intervalCount: Math.max(1, Number(form.intervalCount) || 1),
      nextRunDate: form.nextRunDate,
      notes: form.notes.trim(),
    };
    const tempSch: RecurringExpense = isEdit && editingTarget
      ? {
          ...editingTarget,
          ...payload,
          id,
          _id: editingTarget._id || id,
          totalAmount: previewTotal,
          updatedAt: new Date().toISOString(),
        }
      : {
          ...payload,
          id: createOptimisticId('recexp'),
          status: 'ACTIVE',
          totalAmount: previewTotal,
          generatedCount: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

    setModalOpen(false);
    setSaving(false);
    onShowToast('success', isEdit ? t('Schedule updated.') : t('Recurring expense saved.'));

    void runOptimisticDomain({
      actions: [
        isEdit
          ? {
              type: 'update',
              domain: 'recurringExpenses',
              targetId: id,
              patch: tempSch as unknown as Record<string, unknown>,
              resolveServerItem: (d: unknown) =>
                (d as { schedule?: RecurringExpense } | undefined)?.schedule,
            }
          : {
              type: 'create',
              domain: 'recurringExpenses',
              tempItem: tempSch as unknown as Record<string, unknown>,
              resolveServerItem: (d: unknown) =>
                (d as { schedule?: RecurringExpense } | undefined)?.schedule,
            },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; schedule?: RecurringExpense; message?: string }>(
          isEdit ? `/api/recurring-expenses/${id}` : '/api/recurring-expenses',
          {
            method: isEdit ? 'PUT' : 'POST',
            silent: true,
            body: JSON.stringify(payload),
          }
        ),
      scope: 'expenses',
      errorMessage: t('Could not save schedule.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Network error.'));
      },
    });
  };

  const handlePostNow = async (sch: RecurringExpense) => {
    const id = getEntityId(sch);
    if (!id || isOptimisticRecord(sch)) {
      onShowToast('error', t('Failed to generate expense.'));
      return;
    }
    const genBreakdown = computeExpenseBreakdown({
      amount: sch.amount ?? (Number(sch.totalAmount) || 0),
      gstRate: sch.gstRate || 0,
      isTaxInclusive: Boolean(sch.isTaxInclusive),
      paymentStatus: sch.autoMarkPaid !== false ? 'PAID' : 'PENDING',
    });
    const genTotal = Number(sch.totalAmount) || genBreakdown.totalAmount;
    const tempExpense = {
      id: createOptimisticId('exp'),
      expenseNumber: 'EXP-PENDING',
      title: sch.title || sch.templateName || 'Recurring Expense',
      categoryId: sch.categoryId || '',
      categoryName: sch.categoryName || 'General',
      vendorName: sch.vendorName || '',
      date: getTodayStr(),
      amount: Number(sch.amount) || genTotal,
      gstRate: Number(sch.gstRate) || 0,
      baseAmount: genBreakdown.baseAmount,
      gstAmount: genBreakdown.gstAmount,
      totalAmount: genTotal,
      paymentMode: sch.paymentMode || 'Bank Transfer',
      paymentStatus: sch.autoMarkPaid !== false ? 'PAID' : 'UNPAID',
      paidAmount: sch.autoMarkPaid !== false ? genTotal : 0,
      dueAmount: sch.autoMarkPaid !== false ? 0 : genTotal,
      createdAt: new Date().toISOString(),
    };

    onShowToast('success', t('Expense generated.'));

    void runOptimisticDomain({
      actions: [
        {
          type: 'create',
          domain: 'expenses',
          tempItem: tempExpense as unknown as Record<string, unknown>,
          resolveServerItem: (d: unknown) => (d as { expense?: unknown } | undefined)?.expense,
        },
        {
          type: 'update',
          domain: 'recurringExpenses',
          targetId: id,
          patch: {
            generatedCount: (Number(sch.generatedCount) || 0) + 1,
            lastRunAt: new Date().toISOString(),
          },
          resolveServerItem: (d: unknown) =>
            (d as { schedule?: RecurringExpense } | undefined)?.schedule,
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; expense?: unknown; schedule?: RecurringExpense; message?: string }>(
          `/api/recurring-expenses/${id}/generate`,
          { method: 'POST', silent: true, body: JSON.stringify({ advanceSchedule: true }) }
        ),
      scope: 'expenses',
      errorMessage: t('Failed to generate expense.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Network error.'));
      },
    });
  };

  const handleRunDue = async () => {
    setRunningDue(true);
    try {
      const { res, data } = await apiFetch<{ success?: boolean; count?: number; message?: string }>(
        '/api/recurring-expenses/run-due',
        { method: 'POST' }
      );
      if (res.ok && data.success) {
        onShowToast('success', t('Posted {{count}} due recurring expense(s).', { count: data.count || 0 }));
        await onRefresh();
      } else {
        onShowToast('error', data.message || t('Could not post due schedules.'));
      }
    } catch {
      onShowToast('error', t('Network error.'));
    } finally {
      setRunningDue(false);
    }
  };

  const handleToggleStatus = async (sch: RecurringExpense) => {
    const id = getEntityId(sch);
    if (!id || isOptimisticRecord(sch)) return;
    const next = sch.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    onShowToast('success', next === 'ACTIVE' ? t('Schedule resumed.') : t('Schedule paused.'));

    void runOptimisticDomain({
      actions: [
        {
          type: 'update',
          domain: 'recurringExpenses',
          targetId: id,
          patch: { status: next },
          resolveServerItem: (d: unknown) =>
            (d as { schedule?: RecurringExpense } | undefined)?.schedule,
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; schedule?: RecurringExpense; message?: string }>(
          `/api/recurring-expenses/${id}`,
          {
            method: 'PUT',
            silent: true,
            body: JSON.stringify({ status: next }),
          }
        ),
      scope: 'expenses',
      errorMessage: t('Network error.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Network error.'));
      },
    });
  };

  const handleDelete = async () => {
    if (!deletingSch) return;
    setDeleting(true);
    try {
      const { res } = await apiFetch(`/api/recurring-expenses/${deletingSch.id || deletingSch._id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        onShowToast('success', t('Schedule deleted.'));
        setDeletingSch(null);
        await onRefresh();
      }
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

  const kpiWrap = r.isTabletOrDesktop ? { flex: 1, minWidth: 135, width: undefined } : undefined;
  return (
    <View style={styles.root}>
      <FlatList
        key={`recexp-${cardCols}`}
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
                <Text style={[styles.title, { color: tokens.text }]}>{t('Recurring Expenses')}</Text>
                <Text style={[styles.subtitle, { color: tokens.textMuted }]}>
                  {t('Auto-post rent, internet, EMIs & salaries')}
                </Text>
              </View>
              <ThemedButton title={t('New')} icon="add-circle-outline" compact onPress={openAdd} />
            </View>

            <View style={styles.kpiGrid}>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}>
                <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Active')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.text }]}>{estimate.activeCount}</Text>
              </View>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.blueBg, borderColor: tokens.blueBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.blueText }]}>{t('Monthly Commit')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.blueText }]}>
                  ₹{formatIndianCurrency(estimate.monthlyCommitment, 0)}
                </Text>
              </View>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.amberBg, borderColor: tokens.amberBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.amberText }]}>{t('Due Now')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.amberText }]}>{estimate.dueNowCount}</Text>
              </View>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.purpleBg, borderColor: tokens.purpleBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.purpleText }]}>{t('Yearly Est.')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.purpleText }]}>
                  ₹{formatIndianCurrency(estimate.yearlyProjection, 0)}
                </Text>
              </View>
            </View>

            <ThemedButton
              title={t('Run Due Schedules ({{count}})', { count: estimate.dueNowCount })}
              variant="amber"
              icon="flash-outline"
              compact
              loading={runningDue}
              onPress={handleRunDue}
            />

            <LabeledInput
              value={search}
              onChangeText={(v) => {
                setSearch(v);
                setPage(1);
              }}
              placeholder={t('Search schedule, payee, category...')}
              leftIcon="search-outline"
            />

            <HorizontalChips
              multiple
              allId="ALL"
              options={[
                { id: 'ALL', label: t('All') },
                { id: 'ACTIVE', label: t('Active') },
                { id: 'PAUSED', label: t('Paused') },
                { id: 'COMPLETED', label: t('Completed') },
              ]}
              selectedValues={statusFilters}
              onSelectValues={(ids) => {
                setStatusFilters(ids);
                setPage(1);
              }}
            />

            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <View style={{ flex: 1, minWidth: 135 }}>
                <MultiSelectFilterField
                  label={t('Category')}
                  allLabel={t('All Categories')}
                  searchable
                  selected={categoryFilters}
                  onChange={(ids) => {
                    setCategoryFilters(ids);
                    setPage(1);
                  }}
                  options={(categories || []).map((c) => ({
                    id: String(c.id || c._id || c.name),
                    label: t(c.name),
                  }))}
                />
              </View>
              <View style={{ flex: 1, minWidth: 135 }}>
                <MultiSelectFilterField
                  label={t('Frequency')}
                  allLabel={t('All Frequencies')}
                  selected={frequencyFilters}
                  onChange={(ids) => {
                    setFrequencyFilters(ids);
                    setPage(1);
                  }}
                  options={EXPENSE_FREQUENCIES.map((f) => ({
                    id: typeof f === 'string' ? f : f.id,
                    label: t(typeof f === 'string' ? f : f.label),
                  }))}
                />
              </View>
              <TouchableOpacity
                onPress={() => {
                  setDueOnly((v) => !v);
                  setPage(1);
                }}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 7,
                  borderRadius: 9,
                  borderWidth: 1,
                  backgroundColor: dueOnly ? tokens.amberBg : tokens.card,
                  borderColor: dueOnly ? tokens.amberBorder : tokens.border,
                }}
              >
                <Text style={{ fontSize: 11.5, fontWeight: '600', color: dueOnly ? tokens.amberText : tokens.textSecondary }}>
                  {t('Due Right Now')}
                </Text>
              </TouchableOpacity>
            </View>
          </Card>
        }
        renderItem={({ item }) => (
          <View style={{ flex: 1, maxWidth: cardCols > 1 ? `${100 / cardCols}%` : '100%', minWidth: 0 }}>
            <Card style={[styles.rowCard, cardCols > 1 ? { height: '100%' } : undefined]}>
              <View style={styles.rowTop}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <View style={styles.badgeRow}>
                    <Text style={[styles.schName, { color: tokens.text }]}>{item.templateName}</Text>
                    <Badge
                      label={t(item.status)}
                      tone={item.status === 'ACTIVE' ? 'emerald' : item.status === 'PAUSED' ? 'amber' : 'neutral'}
                    />
                  </View>
                  <Text style={[styles.metaText, { color: tokens.textSecondary }]}>
                    {t('{{category}} • Every {{interval}} {{frequency}}', {
                      category: t(item.categoryName),
                      interval: item.intervalCount || 1,
                      frequency: t(item.frequency),
                    })}
                  </Text>
                  <Text style={[styles.metaText, { color: tokens.textMuted }]}>
                    {t('Next: {{date}} • Posted {{count}}×', {
                      date: formatDisplayDate(item.nextRunDate),
                      count: item.generatedCount || 0,
                    })}
                  </Text>
                </View>
                <Text style={[styles.amtText, { color: tokens.text }]}>
                  ₹{formatIndianCurrency(item.totalAmount ?? item.amount)}
                </Text>
              </View>

              <View style={styles.actionRow}>
                <TouchableOpacity
                  onPress={() => handlePostNow(item)}
                  style={[styles.pillBtn, { backgroundColor: tokens.emeraldBg, borderColor: tokens.emeraldBorder }]}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.emeraldText }}>{t('Post Now')}</Text>
                </TouchableOpacity>
                {item.status !== 'COMPLETED' ? (
                  <TouchableOpacity
                    onPress={() => handleToggleStatus(item)}
                    style={[styles.pillBtn, { backgroundColor: tokens.amberBg, borderColor: tokens.amberBorder }]}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.amberText }}>
                      {item.status === 'ACTIVE' ? t('Pause') : t('Resume')}
                    </Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  onPress={() => openEdit(item)}
                  style={[styles.pillBtn, { backgroundColor: tokens.cardSecondary, borderColor: tokens.borderStrong }]}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.text }}>{t('Edit')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setDeletingSch(item)}
                  style={[styles.pillBtn, { backgroundColor: tokens.roseBg, borderColor: tokens.roseBorder }]}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.roseText }}>{t('Delete')}</Text>
                </TouchableOpacity>
              </View>
            </Card>
          </View>
        )}
        ListEmptyComponent={
          <EmptyState
            icon="repeat-outline"
            title={t('No recurring schedules')}
            subtitle={t('Tap New to automate recurring rent, fiber, or salary expenses')}
          />
        }
        ListFooterComponent={
          totalItems > 0 ? (
            <PaginationBar
              currentPage={safePage}
              totalItems={totalItems}
              pageSize={10}
              onPageChange={setPage}
              label={t('schedules')}
            />
          ) : undefined
        }
        showsVerticalScrollIndicator={false}
      />

      <Modal visible={modalOpen} transparent animationType="slide" onRequestClose={() => setModalOpen(false)}>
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
              title={editingSch ? t('Edit Schedule') : t('New Recurring Expense')}
              onClose={() => setModalOpen(false)}
            />
            <KeyboardAwareScrollView contentContainerStyle={styles.modalBody}>
              <LabeledInput
                label={t('Schedule Name')}
                required
                placeholder={t('e.g. Store Rent')}
                value={form.templateName}
                onChangeText={(v) => setForm((f) => ({ ...f, templateName: v, title: f.title || v }))}
              />
              <LabeledInput
                label={t('Generated Expense Title')}
                value={form.title}
                onChangeText={(v) => setForm((f) => ({ ...f, title: v }))}
              />
              <View>
                <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>{t('Category')}</Text>
                <HorizontalChips
                  options={(categories || []).map((c) => ({
                    id: String(c.id || c._id || c.name),
                    label: c.name,
                  }))}
                  selected={form.categoryId || form.categoryName}
                  onSelect={(id) => {
                    const cat = (categories || []).find(
                      (c) => String(c.id || c._id) === id || c.name === id
                    );
                    setForm((f) => ({
                      ...f,
                      categoryId: cat ? String(cat.id || cat._id) : '',
                      categoryName: cat ? cat.name : id,
                    }));
                  }}
                />
              </View>

              <View style={styles.twoCol}>
                <LabeledInput
                  label={t('Amount (₹)')}
                  required
                  keyboardType="numeric"
                  value={form.amount}
                  onChangeText={(v) => setForm((f) => ({ ...f, amount: v }))}
                  containerStyle={{ flex: 1 }}
                />
                <DatePickerField
                  label={t('Next Run Date')}
                  value={form.nextRunDate}
                  onChange={(v) => setForm((f) => ({ ...f, nextRunDate: v }))}
                  containerStyle={{ flex: 1 }}
                />
              </View>

              <View>
                <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>{t('Frequency')}</Text>
                <HorizontalChips
                  options={EXPENSE_FREQUENCIES.map((fr) => ({ id: fr.id, label: fr.label }))}
                  selected={form.frequency}
                  onSelect={(id) => setForm((f) => ({ ...f, frequency: id as RecurringExpense['frequency'] }))}
                />
              </View>

              <View>
                <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>{t('Payment Mode')}</Text>
                <HorizontalChips
                  options={EXPENSE_PAYMENT_MODES.map((m) => ({ id: m, label: m }))}
                  selected={form.paymentMode}
                  onSelect={(id) => setForm((f) => ({ ...f, paymentMode: id }))}
                />
              </View>

              <LabeledInput
                label={t('Vendor / Payee')}
                placeholder={t('Optional payee')}
                value={form.vendorName}
                onChangeText={(v) => setForm((f) => ({ ...f, vendorName: v }))}
              />

              <View style={styles.twoCol}>
                <ThemedButton title={t('Cancel')} variant="secondary" onPress={() => setModalOpen(false)} style={{ flex: 1 }} />
                <ThemedButton title={t('Save')} loading={saving} onPress={handleSave} style={{ flex: 1 }} />
              </View>
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      <ConfirmDialog
        visible={Boolean(deletingSch)}
        title={t('Delete Recurring Schedule')}
        message={t('Delete "{{name}}"?', { name: deletingSch?.templateName || '' })}
        confirmLabel={t('Delete')}
        confirmVariant="danger"
        loading={deleting}
        onCancel={() => setDeletingSch(null)}
        onConfirm={handleDelete}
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
  schName: { fontSize: 14, fontWeight: '800' },
  metaText: { fontSize: 11, marginTop: 2 },
  amtText: { fontSize: 15, fontWeight: '800' },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pillBtn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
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
