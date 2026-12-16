import React, { useMemo, useState } from 'react';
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
import { formatIndianCurrency, paginate } from '../utils/formatters';
import {
  EXPENSE_PAYMENT_MODES,
  computeDailyMonthlyExpenses,
  formatExpenseMonthKey,
} from '../utils/expenseAutomation';
import {
  Badge,
  Card,
  EmptyState,
  HorizontalChips,
  LabeledInput,
  MultiSelectFilterField,
  PaginationBar,
  ThemedButton,
} from '../components/UIPrimitives';
import ExpenseFormModal from '../components/ExpenseFormModal';
import { useTranslation } from '../context/LanguageContext';

export interface ExpenseDailyMonthlyScreenProps {
  expenses: Expense[];
  categories: ExpenseCategory[];
  suppliers?: Supplier[];
  financialAccounts?: FinancialAccount[];
  onRefresh: () => Promise<void>;
  onShowToast?: (type: 'success' | 'error' | 'info', message: string) => void;
}

export default function ExpenseDailyMonthlyScreen({
  expenses,
  categories,
  suppliers = [],
  financialAccounts = [],
  onRefresh,
  onShowToast,
}: ExpenseDailyMonthlyScreenProps) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);
  const now = new Date();
  const [addOpen, setAddOpen] = useState(false);
  const [mode, setMode] = useState<'daily' | 'monthly'>('daily');
  const [monthKey, setMonthKey] = useState(formatExpenseMonthKey(now));
  const [year, setYear] = useState(String(now.getFullYear()));
  const [categoryFilters, setCategoryFilters] = useState<string[]>([]);
  const [modeFilters, setModeFilters] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [expandedKey, setExpandedKey] = useState('');
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  const monthOptions = useMemo(() => {
    const keys = new Set<string>([formatExpenseMonthKey(now)]);
    (expenses || []).forEach((e) => {
      const k = formatExpenseMonthKey(e.date || e.createdAt || '');
      if (k) keys.add(k);
    });
    return [
      { id: 'all', label: t('All Months') },
      ...Array.from(keys)
        .sort((a, b) => b.localeCompare(a))
        .map((k) => ({ id: k, label: k })),
    ];
  }, [expenses]);

  const yearOptions = useMemo(() => {
    const yrs = new Set<number>([now.getFullYear(), now.getFullYear() - 1]);
    (expenses || []).forEach((e) => {
      const d = new Date(e.date || e.createdAt || '');
      if (!Number.isNaN(d.getTime())) yrs.add(d.getFullYear());
    });
    return [
      { id: 'all', label: t('All Years') },
      ...Array.from(yrs)
        .sort((a, b) => b - a)
        .map((y) => ({ id: String(y), label: String(y) })),
    ];
  }, [expenses, t]);

  const grouped = useMemo(
    () =>
      computeDailyMonthlyExpenses({
        expenses,
        mode,
        monthKey,
        year,
        categoryFilter: categoryFilters,
        paymentMode: modeFilters,
        search,
      }),
    [expenses, mode, monthKey, year, categoryFilters, modeFilters, search]
  );

  const { slice: pagedRows, totalItems, safePage } = useMemo(
    () => paginate(grouped.rows, page, 12),
    [grouped.rows, page]
  );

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
        key={`edm-${cardCols}`}
        numColumns={cardCols}
        data={pagedRows}
        keyExtractor={(item) => item.periodKey}
        columnWrapperStyle={cardCols > 1 ? { gap: 10 } : undefined}
        contentContainerStyle={[
          styles.listContent,
          centeredContentStyle(r),
          { paddingHorizontal: r.paddingX },
        ]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
        ListHeaderComponent={
          <Card style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <View style={{ flex: 1, minWidth: 180 }}>
                <Text style={[styles.title, { color: tokens.text }]}>{t('Daily / Monthly Expenses')}</Text>
                <Text style={[styles.subtitle, { color: tokens.textMuted }]}>
                  {t('Cash outflow grouped by day or month')}
                </Text>
              </View>
              <ThemedButton
                title={t('Add Expense')}
                icon="add-circle-outline"
                compact
                onPress={() => setAddOpen(true)}
              />
            </View>

            <HorizontalChips
              options={[
                { id: 'daily', label: t('Daily Breakdown') },
                { id: 'monthly', label: t('Monthly Breakdown') },
              ]}
              selected={mode}
              onSelect={(id) => {
                setMode(id as 'daily' | 'monthly');
                setExpandedKey('');
                setPage(1);
              }}
            />

            <View style={styles.kpiGrid}>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}>
                <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Total Spend')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.text }]}>
                  ₹{formatIndianCurrency(grouped.summary.totalSpend, 0)}
                </Text>
              </View>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.blueBg, borderColor: tokens.blueBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.blueText }]}>{t('Avg / Period')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.blueText }]}>
                  ₹{formatIndianCurrency(grouped.summary.averagePerPeriod, 0)}
                </Text>
              </View>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.amberBg, borderColor: tokens.amberBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.amberText }]}>{t('Peak Period')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.amberText }]}>
                  ₹{formatIndianCurrency(grouped.summary.highestPeriodAmount, 0)}
                </Text>
              </View>
              <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.roseBg, borderColor: tokens.roseBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.roseText }]}>{t('Pending Due')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.roseText }]}>
                  ₹{formatIndianCurrency(grouped.summary.pendingSpend, 0)}
                </Text>
              </View>
            </View>

            {mode === 'daily' ? (
              <HorizontalChips
                options={monthOptions}
                selected={monthKey}
                onSelect={(id) => {
                  setMonthKey(id);
                  setPage(1);
                }}
              />
            ) : (
              <HorizontalChips
                options={yearOptions}
                selected={year}
                onSelect={(id) => {
                  setYear(id);
                  setPage(1);
                }}
              />
            )}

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

            <LabeledInput
              placeholder={t('Filter items...')}
              value={search}
              onChangeText={(v) => {
                setSearch(v);
                setPage(1);
              }}
              leftIcon="search-outline"
            />
          </Card>
        }
        renderItem={({ item }) => {
          const isOpen = expandedKey === item.periodKey;
          return (
            <View style={{ flex: 1, maxWidth: cardCols > 1 ? `${100 / cardCols}%` : '100%', minWidth: 0 }}>
              <Card style={[styles.rowCard, cardCols > 1 ? { height: '100%' } : undefined]}>
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => setExpandedKey(isOpen ? '' : item.periodKey)}
                  style={styles.rowTop}
                >
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={[styles.periodLabel, { color: tokens.text }]}>{item.label}</Text>
                    <View style={styles.metaRow}>
                      <Badge label={t('{{count}} entries', { count: item.count })} tone="neutral" />
                      <Badge label={t('Top: {{category}}', { category: t(item.topCategory) })} tone="blue" />
                    </View>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={[styles.amtText, { color: tokens.text }]}>
                      ₹{formatIndianCurrency(item.totalAmount)}
                    </Text>
                    <Text style={{ fontSize: 10, color: tokens.textMuted }}>
                      {isOpen ? t('Hide items') : t('Tap to inspect')}
                    </Text>
                  </View>
                </TouchableOpacity>

                {isOpen ? (
                  <View style={[styles.itemsBox, { borderColor: tokens.border, backgroundColor: tokens.cardSecondary }]}>
                    {item.items.map((exp, idx) => (
                      <View key={String(exp.id || exp._id || idx)} style={[styles.itemLine, { borderBottomColor: tokens.border }]}>
                        <View style={{ flex: 1, paddingRight: 8 }}>
                          <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.text }} numberOfLines={1}>
                            {exp.title}
                          </Text>
                          <Text style={{ fontSize: 10, color: tokens.textMuted }}>
                            {exp.expenseNumber} • {exp.categoryName} • {exp.paymentMode}
                          </Text>
                        </View>
                        <Text style={{ fontSize: 12, fontWeight: '800', color: tokens.text }}>
                          ₹{formatIndianCurrency(exp.totalAmount ?? exp.amount)}
                        </Text>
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
            icon="calendar-outline"
            title={t('No grouped expenses')}
            subtitle={t('Try switching to All Months or Monthly Breakdown')}
          />
        }
        ListFooterComponent={
          totalItems > 0 ? (
            <PaginationBar
              currentPage={safePage}
              totalItems={totalItems}
              pageSize={12}
              onPageChange={setPage}
              label={mode === 'daily' ? t('days') : t('months')}
            />
          ) : undefined
        }
        showsVerticalScrollIndicator={false}
      />
      <ExpenseFormModal
        visible={addOpen}
        categories={categories}
        suppliers={suppliers}
        financialAccounts={financialAccounts}
        onClose={() => setAddOpen(false)}
        onShowToast={onShowToast}
      />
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
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  periodLabel: { fontSize: 14, fontWeight: '800' },
  metaRow: { flexDirection: 'row', gap: 6, marginTop: 4, flexWrap: 'wrap' },
  amtText: { fontSize: 15, fontWeight: '800' },
  itemsBox: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 9, paddingVertical: 4 },
  itemLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6, borderBottomWidth: 1 },
});
