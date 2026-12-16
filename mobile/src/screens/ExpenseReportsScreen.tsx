import React, { useMemo, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Expense, ExpenseCategory, RecurringExpense } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { formatIndianCurrency } from '../utils/formatters';
import {
  EXPENSE_PAYMENT_MODES,
  computeExpenseReport,
} from '../utils/expenseAutomation';
import {
  Card,
  DatePickerField,
  HorizontalChips,
  MultiSelectFilterField,
} from '../components/UIPrimitives';
import { useTranslation } from '../context/LanguageContext';

export interface ExpenseReportsScreenProps {
  expenses: Expense[];
  categories: ExpenseCategory[];
  recurringExpenses: RecurringExpense[];
  onRefresh: () => Promise<void>;
}

export default function ExpenseReportsScreen({
  expenses,
  categories,
  recurringExpenses,
  onRefresh,
}: ExpenseReportsScreenProps) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const r = useResponsive();
  const [range, setRange] = useState('this_month');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [categoryFilters, setCategoryFilters] = useState<string[]>([]);
  const [paymentModes, setPaymentModes] = useState<string[]>([]);
  const [paymentStatuses, setPaymentStatuses] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const report = useMemo(
    () =>
      computeExpenseReport({
        expenses,
        categories,
        recurringExpenses,
        range,
        customStartDate,
        customEndDate,
        categoryFilter: categoryFilters,
        paymentMode: paymentModes,
        paymentStatus: paymentStatuses,
      }),
    [expenses, categories, recurringExpenses, range, customStartDate, customEndDate, categoryFilters, paymentModes, paymentStatuses]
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
    <ScrollView
      style={styles.root}
      contentContainerStyle={[
        styles.content,
        centeredContentStyle(r),
        { paddingHorizontal: r.paddingX },
      ]}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
      showsVerticalScrollIndicator={false}
    >
      <Card style={{ gap: 10 }}>
        <View>
          <Text style={[styles.title, { color: tokens.text }]}>{t('Expense Reports')}</Text>
          <Text style={[styles.subtitle, { color: tokens.textMuted }]}>
            {t('Category share, payment modes, GST input & monthly trend ({{range}})', {
              range: t(report.rangeLabel),
            })}
          </Text>
        </View>

        <HorizontalChips
          options={[
            { id: 'today', label: t('Today') },
            { id: '7days', label: t('7 Days') },
            { id: 'this_month', label: t('This Month') },
            { id: 'last_month', label: t('Last Month') },
            { id: 'all', label: t('All Time') },
            { id: 'custom', label: t('Custom') },
          ]}
          selected={range}
          onSelect={setRange}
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

        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <View style={{ flex: 1, minWidth: 140 }}>
            <MultiSelectFilterField
              label={t('Category')}
              allLabel={t('All Categories')}
              searchable
              selected={categoryFilters}
              onChange={setCategoryFilters}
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
              selected={paymentModes}
              onChange={setPaymentModes}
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
          selectedValues={paymentStatuses}
          onSelectValues={setPaymentStatuses}
        />
      </Card>

      <View style={styles.kpiGrid}>
        <Card style={[styles.kpiCard, kpiWrap, { borderColor: tokens.border }]}>
          <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>
            {t('Total ({{count}})', { count: report.summary.totalCount })}
          </Text>
          <Text style={[styles.kpiVal, { color: tokens.text }]}>
            ₹{formatIndianCurrency(report.summary.totalAmount, 0)}
          </Text>
        </Card>
        <Card style={[styles.kpiCard, kpiWrap, { backgroundColor: tokens.emeraldBg, borderColor: tokens.emeraldBorder }]}>
          <Text style={[styles.kpiLabel, { color: tokens.emeraldText }]}>{t('Tax-Deductible')}</Text>
          <Text style={[styles.kpiVal, { color: tokens.emeraldText }]}>
            ₹{formatIndianCurrency(report.summary.taxDeductibleAmount, 0)}
          </Text>
        </Card>
        <Card style={[styles.kpiCard, kpiWrap, { backgroundColor: tokens.blueBg, borderColor: tokens.blueBorder }]}>
          <Text style={[styles.kpiLabel, { color: tokens.blueText }]}>{t('Input GST')}</Text>
          <Text style={[styles.kpiVal, { color: tokens.blueText }]}>
            ₹{formatIndianCurrency(report.summary.gstAmount, 0)}
          </Text>
        </Card>
        <Card style={[styles.kpiCard, kpiWrap, { backgroundColor: tokens.amberBg, borderColor: tokens.amberBorder }]}>
          <Text style={[styles.kpiLabel, { color: tokens.amberText }]}>{t('Fixed Monthly')}</Text>
          <Text style={[styles.kpiVal, { color: tokens.amberText }]}>
            ₹{formatIndianCurrency(report.summary.monthlyRecurringCommitment, 0)}
          </Text>
        </Card>
      </View>

      <Card style={{ gap: 8 }}>
        <Text style={[styles.secTitle, { color: tokens.text }]}>{t('Spend by Category')}</Text>
        {report.categoryBreakdown.length === 0 ? (
          <Text style={{ fontSize: 12, color: tokens.textMuted }}>{t('No expense records in period.')}</Text>
        ) : (
          report.categoryBreakdown.map((c) => (
            <View key={c.name} style={styles.barRow}>
              <View style={styles.barHeader}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={[styles.dot, { backgroundColor: c.color }]} />
                  <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.text }}>{c.name}</Text>
                </View>
                <Text style={{ fontSize: 12, fontWeight: '800', color: tokens.text }}>
                  ₹{formatIndianCurrency(c.amount, 0)} ({c.sharePct}%)
                </Text>
              </View>
              <View style={[styles.track, { backgroundColor: tokens.mutedBg }]}>
                <View
                  style={[
                    styles.fill,
                    { width: `${Math.min(100, c.sharePct)}%`, backgroundColor: c.color || tokens.palette.accent },
                  ]}
                />
              </View>
            </View>
          ))
        )}
      </Card>

      <Card style={{ gap: 8 }}>
        <Text style={[styles.secTitle, { color: tokens.text }]}>{t('Payment Mode Outflow')}</Text>
        {report.modeBreakdown.length === 0 ? (
          <Text style={{ fontSize: 12, color: tokens.textMuted }}>{t('No payment mode breakdown yet.')}</Text>
        ) : (
          report.modeBreakdown.map((m) => (
            <View key={m.mode} style={[styles.lineItem, { borderBottomColor: tokens.border }]}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.text }}>
                {m.mode} ({m.count})
              </Text>
              <Text style={{ fontSize: 12, fontWeight: '800', color: tokens.text }}>
                ₹{formatIndianCurrency(m.amount, 0)} ({m.sharePct}%)
              </Text>
            </View>
          ))
        )}
      </Card>

      <Card style={{ gap: 8 }}>
        <Text style={[styles.secTitle, { color: tokens.text }]}>{t('Monthly Trend')}</Text>
        {report.monthlyTrend.length === 0 ? (
          <Text style={{ fontSize: 12, color: tokens.textMuted }}>{t('No monthly trend entries yet.')}</Text>
        ) : (
          report.monthlyTrend.map((trendItem) => (
            <View key={trendItem.monthKey} style={[styles.lineItem, { borderBottomColor: tokens.border }]}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.textSecondary }}>{trendItem.label}</Text>
              <Text style={{ fontSize: 12, fontWeight: '800', color: tokens.text }}>
                ₹{formatIndianCurrency(trendItem.amount, 0)} ({trendItem.count} {t('vouchers')})
              </Text>
            </View>
          ))
        )}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: 12, paddingBottom: 28, gap: 10 },
  title: { fontSize: 17, fontWeight: '800' },
  subtitle: { fontSize: 11, marginTop: 2 },
  twoCol: { flexDirection: 'row', gap: 8 },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kpiCard: { width: '48.5%', padding: 10 },
  kpiLabel: { fontSize: 10, fontWeight: '600' },
  kpiVal: { fontSize: 14, fontWeight: '800', marginTop: 2 },
  secTitle: { fontSize: 14, fontWeight: '800', marginBottom: 2 },
  barRow: { gap: 4 },
  barHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  dot: { width: 9, height: 9, borderRadius: 5 },
  track: { height: 6, borderRadius: 4, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4 },
  lineItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
  },
});
