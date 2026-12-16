import React, { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Expense, ExpenseCategory, FinancialAccount, Supplier } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { formatDisplayDate, formatIndianCurrency, paginate } from '../utils/formatters';
import {
  EXPENSE_PAYMENT_MODES,
  computeExpenseReport,
} from '../utils/expenseAutomation';
import {
  Badge,
  Card,
  ConfirmDialog,
  DateRangeFilterBar,
  EmptyState,
  HorizontalChips,
  LabeledInput,
  MultiSelectFilterField,
  PaginationBar,
  ThemedButton,
} from '../components/UIPrimitives';
import { SHORT_DATE_RANGE_PRESETS } from '../utils/filterUtils';
import ExpenseFormModal from '../components/ExpenseFormModal';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { getEntityId, isOptimisticRecord } from '../utils/liveSync';

export interface ExpenseEntryScreenProps {
  expenses: Expense[];
  categories: ExpenseCategory[];
  suppliers: Supplier[];
  financialAccounts?: FinancialAccount[];
  initialCategory?: ExpenseCategory | null;
  onClearInitialCategory?: () => void;
  onRefresh: () => Promise<void>;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export default function ExpenseEntryScreen({
  expenses,
  categories,
  suppliers,
  financialAccounts = [],
  initialCategory,
  onClearInitialCategory,
  onRefresh,
  onShowToast,
}: ExpenseEntryScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);
  const [search, setSearch] = useState('');
  const [categoryFilters, setCategoryFilters] = useState<string[]>([]);
  const [modeFilters, setModeFilters] = useState<string[]>([]);
  const [statusFilters, setStatusFilters] = useState<string[]>([]);
  const [range, setRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [editingExp, setEditingExp] = useState<Expense | null>(null);

  const [deletingExp, setDeletingExp] = useState<Expense | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (initialCategory) {
      setCategoryFilters([String(initialCategory.id || initialCategory._id || initialCategory.name)]);
      onClearInitialCategory?.();
    }
  }, [initialCategory, onClearInitialCategory]);

  const report = useMemo(
    () =>
      computeExpenseReport({
        expenses,
        categories,
        range,
        customStartDate,
        customEndDate,
        categoryFilter: categoryFilters,
        paymentMode: modeFilters,
        paymentStatus: statusFilters,
        search,
      }),
    [expenses, categories, range, customStartDate, customEndDate, categoryFilters, modeFilters, statusFilters, search]
  );

  const { slice: pagedRows, totalItems, safePage } = useMemo(
    () => paginate(report.rows, page, 12),
    [report.rows, page]
  );

  const openAddModal = () => {
    setEditingExp(null);
    setFormOpen(true);
  };

  const openEditModal = (exp: Expense) => {
    setEditingExp(exp);
    setFormOpen(true);
  };

  const handleMarkPaid = async (exp: Expense) => {
    const id = getEntityId(exp);
    if (!id || isOptimisticRecord(exp)) {
      onShowToast('error', t('Could not update expense.'));
      return;
    }
    const total = Number(exp.totalAmount ?? exp.amount) || 0;
    onShowToast('success', t('{{number}} marked Paid.', { number: exp.expenseNumber }));

    void runOptimisticDomain({
      actions: [
        {
          type: 'update',
          domain: 'expenses',
          targetId: id,
          patch: {
            paymentStatus: 'PAID',
            paidAmount: total,
            dueAmount: 0,
          },
          resolveServerItem: (d: unknown) => (d as { expense?: Expense } | undefined)?.expense,
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; expense?: Expense; message?: string }>(
          `/api/expenses/${id}`,
          {
            method: 'PUT',
            silent: true,
            body: JSON.stringify({ paymentStatus: 'PAID' }),
          }
        ),
      scope: 'expenses',
      errorMessage: t('Could not update expense.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Network error.'));
      },
    });
  };

  const handleDelete = async () => {
    if (!deletingExp) return;
    setDeleting(true);
    try {
      const { res, data } = await apiFetch<{ success?: boolean; message?: string }>(
        `/api/expenses/${deletingExp.id || deletingExp._id}`,
        { method: 'DELETE' }
      );
      if (res.ok && data.success) {
        onShowToast('success', t('{{number}} deleted.', { number: deletingExp.expenseNumber }));
        setDeletingExp(null);
        await onRefresh();
      } else {
        onShowToast('error', data.message || t('Delete failed.'));
      }
    } catch {
      onShowToast('error', t('Network error.'));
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
        key={`exp-${cardCols}`}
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
                <Text style={[styles.title, { color: tokens.text }]}>{t('Add / Edit Expenses')}</Text>
                <Text style={[styles.subtitle, { color: tokens.textMuted }]}>
                  {t('Store overheads, GST bills & payouts')}
                </Text>
              </View>
              <ThemedButton title={t('Add Expense')} icon="add-circle-outline" compact onPress={openAddModal} />
            </View>

            <View style={styles.kpiGrid}>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}>
                <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Filtered Spend')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.text }]}>
                  ₹{formatIndianCurrency(report.summary.totalAmount, 0)}
                </Text>
              </View>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.emeraldBg, borderColor: tokens.emeraldBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.emeraldText }]}>
                  {t('Paid ({{count}})', { count: report.summary.totalCount })}
                </Text>
                <Text style={[styles.kpiVal, { color: tokens.emeraldText }]}>
                  ₹{formatIndianCurrency(report.summary.paidAmount, 0)}
                </Text>
              </View>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.roseBg, borderColor: tokens.roseBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.roseText }]}>{t('Pending Due')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.roseText }]}>
                  ₹{formatIndianCurrency(report.summary.pendingAmount, 0)}
                </Text>
              </View>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.blueBg, borderColor: tokens.blueBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.blueText }]}>{t('Input GST')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.blueText }]}>
                  ₹{formatIndianCurrency(report.summary.gstAmount, 0)}
                </Text>
              </View>
            </View>

            <LabeledInput
              placeholder={t('Search voucher #, title, payee, category...')}
              value={search}
              onChangeText={(v) => {
                setSearch(v);
                setPage(1);
              }}
              leftIcon="search-outline"
            />

            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <View style={{ flex: 1, minWidth: 140 }}>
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
              <View style={{ flex: 1, minWidth: 140 }}>
                <MultiSelectFilterField
                  label={t('Payment Mode')}
                  allLabel={t('All Modes')}
                  selected={modeFilters}
                  onChange={(ids) => {
                    setModeFilters(ids);
                    setPage(1);
                  }}
                  options={EXPENSE_PAYMENT_MODES.map((m) => ({ id: m, label: t(m) }))}
                />
              </View>
            </View>

            <HorizontalChips
              multiple
              allId="all"
              options={[
                { id: 'all', label: t('All Status') },
                { id: 'PAID', label: t('Paid') },
                { id: 'PENDING', label: t('Pending') },
                { id: 'PARTIAL', label: t('Partial') },
              ]}
              selectedValues={statusFilters}
              onSelectValues={(ids) => {
                setStatusFilters(ids);
                setPage(1);
              }}
            />

            <DateRangeFilterBar
              range={range}
              onRangeChange={(id) => {
                setRange(id);
                setPage(1);
              }}
              customStartDate={customStartDate}
              onCustomStartChange={(d) => {
                setCustomStartDate(d);
                setPage(1);
              }}
              customEndDate={customEndDate}
              onCustomEndChange={(d) => {
                setCustomEndDate(d);
                setPage(1);
              }}
              presets={SHORT_DATE_RANGE_PRESETS}
            />
          </Card>
        }
        renderItem={({ item }) => {
          const st = item.paymentStatus || 'PAID';
          const total = Number(item.totalAmount ?? item.amount) || 0;
          return (
            <View style={{ flex: 1, maxWidth: cardCols > 1 ? `${100 / cardCols}%` : '100%', minWidth: 0 }}>
              <Card style={[styles.rowCard, cardCols > 1 ? { height: '100%' } : undefined]}>
                <View style={styles.rowTop}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <View style={styles.badgeRow}>
                      <Text style={[styles.expNum, { color: tokens.text }]}>{item.expenseNumber}</Text>
                      <Badge label={t(item.categoryName || 'General')} tone="blue" />
                      <Badge
                        label={t(st)}
                        tone={st === 'PAID' ? 'emerald' : st === 'PARTIAL' ? 'amber' : 'rose'}
                      />
                    </View>
                    <Text style={[styles.expTitle, { color: tokens.text }]}>{item.title}</Text>
                    <Text style={[styles.metaText, { color: tokens.textMuted }]}>
                      {formatDisplayDate(item.date || item.createdAt)} • {t(item.paymentMode || 'Cash')}
                      {item.vendorName ? ` • ${item.vendorName}` : ''}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={[styles.amtText, { color: tokens.text }]}>
                      ₹{formatIndianCurrency(total)}
                    </Text>
                    {Number(item.dueAmount) > 0.01 ? (
                      <Text style={{ fontSize: 10, fontWeight: '700', color: tokens.roseText }}>
                        {t('Due ₹{{amount}}', { amount: formatIndianCurrency(item.dueAmount, 0) })}
                      </Text>
                    ) : null}
                  </View>
                </View>

                <View style={styles.actionRow}>
                  {st !== 'PAID' ? (
                    <TouchableOpacity
                      onPress={() => handleMarkPaid(item)}
                      style={[styles.pillBtn, { backgroundColor: tokens.emeraldBg, borderColor: tokens.emeraldBorder }]}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.emeraldText }}>{t('Mark Paid')}</Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity
                    onPress={() => openEditModal(item)}
                    style={[styles.pillBtn, { backgroundColor: tokens.cardSecondary, borderColor: tokens.borderStrong }]}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.text }}>{t('Edit')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setDeletingExp(item)}
                    style={[styles.pillBtn, { backgroundColor: tokens.roseBg, borderColor: tokens.roseBorder }]}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.roseText }}>{t('Delete')}</Text>
                  </TouchableOpacity>
                </View>
              </Card>
            </View>
          );
        }}
        ListEmptyComponent={
          <EmptyState
            icon="receipt-outline"
            title={t('No expenses found')}
            subtitle={t('Tap Add Expense to record store bills and vouchers')}
          />
        }
        ListFooterComponent={
          totalItems > 0 ? (
            <PaginationBar
              currentPage={safePage}
              totalItems={totalItems}
              pageSize={12}
              onPageChange={setPage}
              label={t('expenses')}
            />
          ) : undefined
        }
        showsVerticalScrollIndicator={false}
      />

      <ExpenseFormModal
        visible={formOpen}
        editingExpense={editingExp}
        categories={categories}
        suppliers={suppliers}
        financialAccounts={financialAccounts}
        onClose={() => setFormOpen(false)}
        onShowToast={onShowToast}
      />

      <ConfirmDialog
        visible={Boolean(deletingExp)}
        title={t('Delete Expense')}
        message={t('Delete {{number}} ({{title}})?', {
          number: deletingExp?.expenseNumber || '',
          title: deletingExp?.title || '',
        })}
        confirmLabel={t('Delete')}
        confirmVariant="danger"
        loading={deleting}
        onCancel={() => setDeletingExp(null)}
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
  rowCard: { gap: 8 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 3 },
  expNum: { fontSize: 12, fontWeight: '800' },
  expTitle: { fontSize: 13, fontWeight: '700' },
  metaText: { fontSize: 11, marginTop: 2 },
  amtText: { fontSize: 14, fontWeight: '800' },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pillBtn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
});
