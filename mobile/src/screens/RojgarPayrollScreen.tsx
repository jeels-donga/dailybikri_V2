import React, { useMemo, useState } from 'react';
import {
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { FinancialAccount, RojgarEntry, RojgarWorker } from '../types';
import { useTheme } from '../context/ThemeContext';
import { centeredContentStyle, useResponsive } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { formatIndianCurrency, getTodayStr, paginate } from '../utils/formatters';
import {
  ROJGAR_PAYMENT_MODES,
  computeRojgarPayrollSummary,
  formatRojgarMonthKey,
} from '../utils/rojgarAutomation';
import { matchesMultiFilter } from '../utils/filterUtils';
import {
  Badge,
  Card,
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
import { createOptimisticId, isOptimisticId } from '../utils/liveSync';
import { resolveSelectedAccountPayload } from '../utils/cashBankAutomation';
import PaymentAccountSelector from '../components/PaymentAccountSelector';

export interface RojgarPayrollScreenProps {
  workers: RojgarWorker[];
  entries: RojgarEntry[];
  financialAccounts?: FinancialAccount[];
  onRefresh: () => Promise<void>;
  onOpenLedger: (worker: RojgarWorker) => void;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export default function RojgarPayrollScreen({
  workers,
  entries,
  financialAccounts = [],
  onRefresh,
  onOpenLedger,
  onShowToast,
}: RojgarPayrollScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);

  const [rangeMode, setRangeMode] = useState('this_month');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilters, setStatusFilters] = useState<string[]>(['ACTIVE']);
  const [wageTypeFilters, setWageTypeFilters] = useState<string[]>([]);
  const [balanceFilters, setBalanceFilters] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  const [payRow, setPayRow] = useState<{ workerId: string; name: string; currentBalance: number } | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(getTodayStr());
  const [payMode, setPayMode] = useState('Cash');
  const [payAccountId, setPayAccountId] = useState('');
  const [payNote, setPayNote] = useState('');
  const [syncToBooks, setSyncToBooks] = useState(true);
  const [saving, setSaving] = useState(false);

  const payroll = useMemo(
    () =>
      computeRojgarPayrollSummary({
        workers,
        entries,
        monthKey: formatRojgarMonthKey(new Date()),
        range: rangeMode,
        customStartDate,
        customEndDate,
        search,
        statusFilter: statusFilters,
      }),
    [workers, entries, rangeMode, customStartDate, customEndDate, search, statusFilters]
  );

  const filteredRows = useMemo(() => {
    return payroll.rows.filter((row) => {
      if (wageTypeFilters.length > 0 && !matchesMultiFilter(wageTypeFilters, row.wageType || 'DAILY')) {
        return false;
      }
      if (balanceFilters.length > 0) {
        const bal = Number(row.currentBalance || 0);
        const okBal = balanceFilters.some((bf) => {
          if (bf === 'DUE') return bal > 0.01;
          if (bf === 'ADVANCE') return bal < -0.01;
          if (bf === 'SETTLED') return Math.abs(bal) <= 0.01;
          return false;
        });
        if (!okBal) return false;
      }
      return true;
    });
  }, [payroll.rows, wageTypeFilters, balanceFilters]);

  const { slice: pagedRows, totalItems, safePage } = useMemo(
    () => paginate(filteredRows, page, 12),
    [filteredRows, page]
  );

  const openSettle = (row: { workerId: string; name: string; currentBalance: number }) => {
    const worker = (workers || []).find(
      (w) => String(w.id || w._id) === String(row.workerId)
    );
    setPayRow(row);
    setPayAmount(row.currentBalance > 0 ? String(row.currentBalance) : '');
    setPayDate(getTodayStr());
    setPayMode(
      ROJGAR_PAYMENT_MODES.includes(worker?.salaryPaymentMode || '')
        ? worker!.salaryPaymentMode!
        : 'Cash'
    );
    setPayAccountId(worker?.salaryAccountId || '');
    setPayNote(`${t('Salary settlement')} (${payroll.rangeLabel})`);
    setSyncToBooks(true);
  };

  const handleSettle = async () => {
    if (!payRow) return;
    const amt = Number(payAmount) || 0;
    if (amt <= 0) {
      onShowToast('error', t('Amount must be greater than 0.'));
      return;
    }
    if (isOptimisticId(payRow.workerId)) {
      onShowToast('error', t('Could not record payout.'));
      return;
    }

    const rowTarget = payRow;
    const paymentAccount = resolveSelectedAccountPayload(financialAccounts, payMode, payAccountId);
    const payload = {
      workerId: rowTarget.workerId,
      entryKind: 'PAYOUT' as const,
      amount: amt,
      date: payDate,
      paymentMode: payMode,
      accountId: paymentAccount.paymentAccountId,
      accountName: paymentAccount.paymentAccountName,
      note: payNote.trim(),
      syncToBooks,
    };
    const tempEntry: RojgarEntry = {
      ...payload,
      id: createOptimisticId('rentry'),
      workerName: rowTarget.name,
      entryNumber: 'RJ-PENDING',
      dateKey: payDate,
      type: 'DEBIT',
      createdAt: new Date().toISOString(),
    };

    setPayRow(null);
    setSaving(false);
    onShowToast('success', t('Payout recorded for {{name}}.', { name: rowTarget.name }));

    void runOptimisticDomain({
      actions: [
        {
          type: 'create',
          domain: 'rojgarEntries',
          tempItem: tempEntry as unknown as Record<string, unknown>,
          resolveServerItem: (d: unknown) => (d as { entry?: RojgarEntry } | undefined)?.entry,
        },
        {
          type: 'balanceDelta',
          domain: 'rojgarWorkers',
          targetId: rowTarget.workerId,
          delta: -amt,
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; entry?: RojgarEntry; message?: string }>(
          '/api/rojgar/entries',
          {
            method: 'POST',
            silent: true,
            body: JSON.stringify(payload),
          }
        ),
      scope: 'rojgar',
      errorMessage: t('Could not record payout.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Could not record payout.'));
      },
    });
  };

  return (
    <ScrollView
      contentContainerStyle={[
        styles.scroll,
        centeredContentStyle(r),
        { paddingHorizontal: r.paddingX },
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
      showsVerticalScrollIndicator={false}
    >
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {[
          { label: 'Team Attendance', val: `${payroll.summary.totalPresentDays}P / ${payroll.summary.totalHalfDays}H`, color: tokens.text },
          { label: 'Period Earned', val: `₹${formatIndianCurrency(payroll.summary.totalEarned)}`, color: tokens.emeraldText },
          { label: 'Upad / Advance', val: `₹${formatIndianCurrency(payroll.summary.totalAdvance)}`, color: tokens.roseText },
          { label: 'Payouts Done', val: `₹${formatIndianCurrency(payroll.summary.totalPayout)}`, color: tokens.text },
          { label: 'Pending Payable', val: `₹${formatIndianCurrency(payroll.summary.totalPendingBalance)}`, color: tokens.amberText },
        ].map((kpi) => (
          <View key={kpi.label} style={[styles.kpiBox, { backgroundColor: tokens.card, borderColor: tokens.border }]}>
            <Text style={{ fontSize: 10.5, fontWeight: '600', color: tokens.textMuted }}>{t(kpi.label)}</Text>
            <Text style={{ fontSize: 16, fontWeight: '900', color: kpi.color, marginTop: 2 }}>{kpi.val}</Text>
          </View>
        ))}
      </ScrollView>

      <Card style={{ gap: 10 }}>
        <DateRangeFilterBar
          range={rangeMode}
          onRangeChange={(id) => {
            setRangeMode(id);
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
          presets={[
            { id: 'this_month', label: 'This Month' },
            { id: 'last_month', label: 'Last Month' },
            { id: '7days', label: '7 Days' },
            { id: 'all', label: 'All Time' },
            { id: 'custom', label: 'Custom' },
          ]}
        />
        <LabeledInput
          value={search}
          onChangeText={(val) => {
            setSearch(val);
            setPage(1);
          }}
          leftIcon="search-outline"
          placeholder={t('Search worker, role or phone...')}
        />
        <HorizontalChips
          multiple
          allId="ALL"
          options={[
            { id: 'ALL', label: t('All') },
            { id: 'ACTIVE', label: t('Active') },
            { id: 'INACTIVE', label: t('Inactive') },
          ]}
          selectedValues={statusFilters}
          onSelectValues={(ids) => {
            setStatusFilters(ids);
            setPage(1);
          }}
        />
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <View style={{ flex: 1, minWidth: 140 }}>
            <MultiSelectFilterField
              label={t('Wage Type')}
              allLabel={t('All Wages')}
              selected={wageTypeFilters}
              onChange={(ids) => {
                setWageTypeFilters(ids);
                setPage(1);
              }}
              options={[
                { id: 'DAILY', label: t('Daily Wage') },
                { id: 'MONTHLY', label: t('Monthly') },
                { id: 'HOURLY', label: t('Hourly Wage') },
              ]}
            />
          </View>
          <View style={{ flex: 1, minWidth: 140 }}>
            <MultiSelectFilterField
              label={t('Balance')}
              allLabel={t('All Balances')}
              selected={balanceFilters}
              onChange={(ids) => {
                setBalanceFilters(ids);
                setPage(1);
              }}
              options={[
                { id: 'DUE', label: t('Payable Due') },
                { id: 'SETTLED', label: t('Settled') },
                { id: 'ADVANCE', label: t('Advance (Upad)') },
              ]}
            />
          </View>
        </View>
      </Card>

      <Card style={{ padding: 0, overflow: 'hidden' }}>
        {pagedRows.length === 0 ? (
          <EmptyState icon="wallet-outline" title="No payroll records match the selected filters." />
        ) : (
          <View style={{ padding: 12, flexDirection: cardCols > 1 ? 'row' : 'column', flexWrap: 'wrap', gap: 10 }}>
            {pagedRows.map((row) => (
              <View
                key={row.workerId}
                style={[
                  styles.rowCard,
                  {
                    width: cardCols > 1 ? '49%' : '100%',
                    backgroundColor: tokens.cardSecondary,
                    borderColor: tokens.border,
                  },
                ]}
              >
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={{ fontWeight: '800', fontSize: 14, color: tokens.text }}>{row.name}</Text>
                    <Text style={{ fontSize: 11.5, color: tokens.textMuted }}>
                      {row.roleTitle} • {row.presentDays}P / {row.halfDays}H / {row.absentDays}A
                    </Text>
                  </View>
                  <Badge
                    label={
                      row.currentBalance > 0.01
                        ? `₹${formatIndianCurrency(row.currentBalance)}`
                        : row.currentBalance < -0.01
                          ? `-₹${formatIndianCurrency(Math.abs(row.currentBalance))}`
                          : '₹0.00'
                    }
                    tone={row.currentBalance > 0.01 ? 'emerald' : row.currentBalance < -0.01 ? 'rose' : 'neutral'}
                  />
                </View>

                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 }}>
                  <Text style={{ fontSize: 11.5, color: tokens.emeraldText, fontWeight: '700' }}>
                    {t('Earned')}: ₹{formatIndianCurrency(row.periodEarned)}
                  </Text>
                  <Text style={{ fontSize: 11.5, color: tokens.roseText, fontWeight: '700' }}>
                    {t('Upad')}: ₹{formatIndianCurrency(row.advanceTaken)} • {t('Paid')}: ₹{formatIndianCurrency(row.payoutDone)}
                  </Text>
                </View>

                <View style={{ flexDirection: 'row', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                  {row.currentBalance > 0.01 && (
                    <ThemedButton
                      title="Pay Balance"
                      compact
                      onPress={() => openSettle(row)}
                    />
                  )}
                  <ThemedButton
                    title="Ledger"
                    variant="secondary"
                    icon="book-outline"
                    compact
                    onPress={() => {
                      const found = workers.find((w) => String(w.id || w._id) === row.workerId);
                      if (found) onOpenLedger(found);
                    }}
                  />
                </View>
              </View>
            ))}
          </View>
        )}

        <PaginationBar
          currentPage={safePage}
          totalItems={totalItems}
          pageSize={12}
          onPageChange={setPage}
          label="workers"
        />
      </Card>

      <Modal
        visible={Boolean(payRow)}
        transparent
        animationType="slide"
        onRequestClose={() => setPayRow(null)}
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
              title={payRow ? `${t('Pay Balance')} — ${payRow.name}` : 'Pay Balance'}
              onClose={() => setPayRow(null)}
            />
            <KeyboardAwareScrollView contentContainerStyle={{ padding: 14, gap: 10 }}>
              <LabeledInput
                label="Amount (₹)"
                required
                keyboardType="numeric"
                value={payAmount}
                onChangeText={setPayAmount}
              />
              <DatePickerField
                label="Date"
                value={payDate}
                onChange={(d) => setPayDate(d || getTodayStr())}
              />
              <HorizontalChips
                options={ROJGAR_PAYMENT_MODES.map((m) => ({ id: m, label: m }))}
                selected={payMode}
                onSelect={setPayMode}
              />
              <PaymentAccountSelector
                financialAccounts={financialAccounts}
                paymentMode={payMode}
                accountId={payAccountId}
                onChangeAccountId={setPayAccountId}
              />
              <LabeledInput label="Note" value={payNote} onChangeText={setPayNote} />
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: tokens.text }}>
                    {t('Sync to Expenses & Cash/Bank Book')}
                  </Text>
                  <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                    {t('Automatically records under Staff Salaries & Wages and updates Cash/Bank Book.')}
                  </Text>
                </View>
                <Switch value={syncToBooks} onValueChange={setSyncToBooks} />
              </View>
              <ThemedButton
                title="Confirm Payout"
                variant="emerald"
                loading={saving}
                onPress={handleSettle}
              />
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingVertical: 14, gap: 12 },
  kpiBox: { minWidth: 132, borderRadius: 12, borderWidth: 1, padding: 11 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rowCard: { borderRadius: 12, borderWidth: 1, padding: 12 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.48)', justifyContent: 'center', padding: 14 },
  modalCard: { borderRadius: 16, borderWidth: 1, overflow: 'hidden', maxHeight: '92%' },
});
