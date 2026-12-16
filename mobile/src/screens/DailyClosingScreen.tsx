import React, { useEffect, useMemo, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  CashBankTransaction,
  DailyClosing,
  Expense,
  FinancialAccount,
  Invoice,
  KhataEntry,
  PurchasePayment,
  PurchaseReturn,
  SellReturn,
} from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { formatIndianCurrency, getTodayStr } from '../utils/formatters';
import {
  DENOMINATION_NOTES,
  buildUnifiedCashBankLedger,
  computeDailyClosingSummary,
  computeDenominationTotal,
} from '../utils/cashBankAutomation';
import {
  Badge,
  Card,
  DatePickerField,
  DateRangeFilterBar,
  HorizontalChips,
  LabeledInput,
  ThemedButton,
} from '../components/UIPrimitives';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { isDateInFilterRange, matchesMultiFilter } from '../utils/filterUtils';

export interface DailyClosingScreenProps {
  accounts: FinancialAccount[];
  cashBankTxns: CashBankTransaction[];
  dailyClosings: DailyClosing[];
  invoices: Invoice[];
  sellReturns: SellReturn[];
  purchasePayments: PurchasePayment[];
  purchaseReturns: PurchaseReturn[];
  expenses: Expense[];
  khataEntries?: KhataEntry[];
  onRefresh: () => Promise<void>;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const EMPTY_DENOMS: Record<string, string> = {
  n500: '',
  n200: '',
  n100: '',
  n50: '',
  n20: '',
  n10: '',
  coins: '',
};

export default function DailyClosingScreen({
  accounts,
  cashBankTxns,
  dailyClosings,
  invoices,
  sellReturns,
  purchasePayments,
  purchaseReturns,
  expenses,
  khataEntries = [],
  onRefresh,
  onShowToast,
}: DailyClosingScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const [selectedDate, setSelectedDate] = useState(getTodayStr());
  const [denoms, setDenoms] = useState<Record<string, string>>({ ...EMPTY_DENOMS });
  const [countedCash, setCountedCash] = useState('');
  const [status, setStatus] = useState<'OPEN' | 'CLOSED' | 'VERIFIED'>('CLOSED');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [histRange, setHistRange] = useState('all');
  const [histCustomStart, setHistCustomStart] = useState('');
  const [histCustomEnd, setHistCustomEnd] = useState('');
  const [histStatusFilter, setHistStatusFilter] = useState<string[]>([]);
  const [varianceOnly, setVarianceOnly] = useState(false);

  const filteredClosings = useMemo(() => {
    return (dailyClosings || []).filter((c) => {
      if (!isDateInFilterRange(c.dateKey || c.closedAt, histRange, histCustomStart, histCustomEnd)) {
        return false;
      }
      if (!matchesMultiFilter(histStatusFilter, c.status || 'CLOSED')) return false;
      if (varianceOnly && Math.abs(Number(c.cashVariance) || 0) <= 0.01) return false;
      return true;
    });
  }, [dailyClosings, histRange, histCustomStart, histCustomEnd, histStatusFilter, varianceOnly]);

  const daySummary = useMemo(() => {
    const ledger = buildUnifiedCashBankLedger({
      accounts,
      cashBankTxns,
      invoices,
      sellReturns,
      purchasePayments,
      purchaseReturns,
      expenses,
      khataEntries,
    });
    return computeDailyClosingSummary({
      chronological: ledger.allChronological,
      dailyClosings,
      targetDateKey: selectedDate,
    });
  }, [accounts, cashBankTxns, dailyClosings, invoices, sellReturns, purchasePayments, purchaseReturns, expenses, khataEntries, selectedDate]);

  useEffect(() => {
    const rec = daySummary.existingClosing;
    if (rec) {
      setDenoms({
        n500: rec.denominations?.n500 ? String(rec.denominations.n500) : '',
        n200: rec.denominations?.n200 ? String(rec.denominations.n200) : '',
        n100: rec.denominations?.n100 ? String(rec.denominations.n100) : '',
        n50: rec.denominations?.n50 ? String(rec.denominations.n50) : '',
        n20: rec.denominations?.n20 ? String(rec.denominations.n20) : '',
        n10: rec.denominations?.n10 ? String(rec.denominations.n10) : '',
        coins: rec.denominations?.coins ? String(rec.denominations.coins) : '',
      });
      setCountedCash(String(rec.countedCash ?? ''));
      setStatus(rec.status || 'CLOSED');
      setNotes(rec.notes || '');
    } else {
      setDenoms({ ...EMPTY_DENOMS });
      setCountedCash(String(daySummary.expectedClosingCash));
      setStatus('CLOSED');
      setNotes('');
    }
  }, [selectedDate, daySummary.existingClosing, daySummary.expectedClosingCash]);

  const effectiveCounted = useMemo(() => {
    if (countedCash !== '' && !Number.isNaN(Number(countedCash))) return Number(countedCash);
    return daySummary.expectedClosingCash;
  }, [countedCash, daySummary.expectedClosingCash]);

  const variance = Math.round((effectiveCounted - daySummary.expectedClosingCash) * 100) / 100;

  const handleSave = async () => {
    const existing = daySummary.existingClosing;
    if (existing && isOptimisticRecord(existing)) {
      onShowToast('error', t('Could not save closing.'));
      return;
    }

    const payload = {
      dateKey: selectedDate,
      denominations: denoms,
      countedCash: effectiveCounted,
      status,
      notes: notes.trim(),
    };
    const existingId = existing ? getEntityId(existing) : '';
    const tempClosing: DailyClosing = {
      ...(existing || {}),
      id: existingId || createOptimisticId('eod'),
      dateKey: selectedDate,
      openingCash: daySummary.openingCash,
      cashInTotal: daySummary.cashInTotal,
      cashOutTotal: daySummary.cashOutTotal,
      expectedClosingCash: daySummary.expectedClosingCash,
      countedCash: effectiveCounted,
      cashVariance: variance,
      closingBankTotal: daySummary.closingBankTotal,
      closingUpiTotal: daySummary.closingUpiTotal,
      totalClosingLiquidity: daySummary.totalClosingLiquidity,
      denominations: denoms as unknown as Record<string, number>,
      status,
      notes: payload.notes,
    };

    setSaving(false);
    onShowToast('success', t('Closed & saved register for {{date}}.', { date: selectedDate }));

    void runOptimisticDomain({
      actions: [
        existing
          ? {
              type: 'update',
              domain: 'dailyClosings',
              targetId: existingId,
              patch: tempClosing as unknown as Record<string, unknown>,
              resolveServerItem: (d: unknown) =>
                ((d as { closing?: DailyClosing; dailyClosing?: DailyClosing } | undefined)?.closing ||
                  (d as { dailyClosing?: DailyClosing } | undefined)?.dailyClosing),
            }
          : {
              type: 'create',
              domain: 'dailyClosings',
              tempItem: tempClosing as unknown as Record<string, unknown>,
              resolveServerItem: (d: unknown) =>
                ((d as { closing?: DailyClosing; dailyClosing?: DailyClosing } | undefined)?.closing ||
                  (d as { dailyClosing?: DailyClosing } | undefined)?.dailyClosing),
            },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; closing?: DailyClosing; dailyClosing?: DailyClosing; message?: string }>(
          '/api/daily-closings',
          {
            method: 'POST',
            silent: true,
            body: JSON.stringify(payload),
          }
        ),
      scope: 'cashBank',
      errorMessage: t('Could not save closing.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Network error.'));
      },
    });
  };

  const handleReopen = async (rec: DailyClosing) => {
    const id = getEntityId(rec);
    if (!id || isOptimisticRecord(rec)) return;
    onShowToast('success', t('Reopened {{date}}.', { date: rec.dateKey }));

    void runOptimisticDomain({
      actions: [
        {
          type: 'remove',
          domain: 'dailyClosings',
          targetId: id,
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; message?: string }>(`/api/daily-closings/${id}`, {
          method: 'DELETE',
          silent: true,
        }),
      scope: 'cashBank',
      errorMessage: t('Network error.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Network error.'));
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
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: tokens.text }]}>{t('Daily Closing Balance')}</Text>
            <Text style={[styles.subtitle, { color: tokens.textMuted }]}>
              {t('EOD cash drawer tally, note denominations & Bank/UPI close')}
            </Text>
          </View>
            {daySummary.existingClosing ? <Badge label={t(daySummary.existingClosing.status)} tone="emerald" /> : null}
          </View>
          <DatePickerField label={t('Closing Date')} value={selectedDate} onChange={(v) => setSelectedDate(v || getTodayStr())} />
        </Card>

        <View style={{ flexDirection: r.isDesktop ? 'row' : 'column', gap: 10, alignItems: 'stretch' }}>
          <Card style={{ gap: 6, flex: r.isDesktop ? 5 : undefined, minWidth: 0 }}>
            <Text style={[styles.secTitle, { color: tokens.text }]}>
              {t('Cash & Liquidity Position ({{date}})', { date: selectedDate })}
            </Text>
          <View style={styles.kvRow}>
            <Text style={{ fontSize: 12, color: tokens.textMuted }}>{t('Opening Cash')}</Text>
            <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.text }}>₹{formatIndianCurrency(daySummary.openingCash)}</Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={{ fontSize: 12, color: tokens.emeraldText }}>{t('+ Cash In')}</Text>
            <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.emeraldText }}>+₹{formatIndianCurrency(daySummary.cashInTotal)}</Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={{ fontSize: 12, color: tokens.roseText }}>{t('- Cash Out')}</Text>
            <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.roseText }}>-₹{formatIndianCurrency(daySummary.cashOutTotal)}</Text>
          </View>
          <View style={[styles.kvRow, { borderTopWidth: 1, borderTopColor: tokens.border, paddingTop: 6 }]}>
            <Text style={{ fontSize: 13, fontWeight: '800', color: tokens.text }}>{t('Expected Closing Cash')}</Text>
            <Text style={{ fontSize: 14, fontWeight: '800', color: tokens.text }}>₹{formatIndianCurrency(daySummary.expectedClosingCash)}</Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={{ fontSize: 12, color: tokens.blueText }}>{t('Closing Bank Total')}</Text>
            <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.blueText }}>₹{formatIndianCurrency(daySummary.closingBankTotal)}</Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={{ fontSize: 12, color: tokens.emeraldText }}>{t('Closing UPI Total')}</Text>
            <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.emeraldText }}>₹{formatIndianCurrency(daySummary.closingUpiTotal)}</Text>
          </View>
          <View style={styles.kvRow}>
            <Text style={{ fontSize: 13, fontWeight: '800', color: tokens.text }}>{t('Total Liquidity')}</Text>
            <Text style={{ fontSize: 14, fontWeight: '800', color: tokens.palette.accent }}>
              ₹{formatIndianCurrency(daySummary.totalClosingLiquidity)}
            </Text>
          </View>
        </Card>

        <Card style={{ gap: 10, flex: r.isDesktop ? 7 : undefined, minWidth: 0 }}>
          <Text style={[styles.secTitle, { color: tokens.text }]}>{t('Physical Denominations & Lock')}</Text>
          <View style={styles.denomGrid}>
            {DENOMINATION_NOTES.map((note) => (
              <View
                key={note.key}
                style={[
                  styles.denomBox,
                  { width: r.isTabletOrDesktop ? '31.5%' : r.isSmallPhone ? '100%' : '48%' },
                ]}
              >
              <LabeledInput
                label={note.label}
                keyboardType="numeric"
                placeholder="0"
                value={denoms[note.key]}
                onChangeText={(val) => {
                  const next = { ...denoms, [note.key]: val };
                  setDenoms(next);
                  setCountedCash(String(computeDenominationTotal(next)));
                }}
              />
            </View>
          ))}
        </View>

        <LabeledInput
          label={t('Counted Physical Cash (₹)')}
          keyboardType="numeric"
          value={countedCash}
          onChangeText={setCountedCash}
        />

        <View
          style={[
            styles.varianceBox,
            {
              backgroundColor: Math.abs(variance) <= 0.01 ? tokens.emeraldBg : tokens.roseBg,
              borderColor: Math.abs(variance) <= 0.01 ? tokens.emeraldBorder : tokens.roseBorder,
            },
          ]}
        >
          <Text style={{ fontSize: 12, fontWeight: '800', color: Math.abs(variance) <= 0.01 ? tokens.emeraldText : tokens.roseText }}>
            {t('Variance: {{amount}}', {
              amount: variance > 0 ? `+₹${formatIndianCurrency(variance)}` : `₹${formatIndianCurrency(variance)}`,
            })}
          </Text>
        </View>

        <HorizontalChips
          options={[
            { id: 'CLOSED', label: t('CLOSED') },
            { id: 'VERIFIED', label: t('VERIFIED') },
            { id: 'OPEN', label: t('OPEN') },
          ]}
          selected={status}
          onSelect={(id) => setStatus(id as 'OPEN' | 'CLOSED' | 'VERIFIED')}
        />

        <LabeledInput label={t('Closing Remarks')} placeholder={t('Optional shift handover note')} value={notes} onChangeText={setNotes} />

        <ThemedButton
          title={daySummary.existingClosing ? t('Update Daily Closing') : t('Close & Lock Day')}
          icon="lock-closed-outline"
          loading={saving}
          onPress={handleSave}
        />
      </Card>
      </View>

      <Card style={{ gap: 8 }}>
        <Text style={[styles.secTitle, { color: tokens.text }]}>{t('Closing Register History')}</Text>
        <DateRangeFilterBar
          range={histRange}
          onRangeChange={setHistRange}
          customStartDate={histCustomStart}
          customEndDate={histCustomEnd}
          onCustomStartChange={setHistCustomStart}
          onCustomEndChange={setHistCustomEnd}
        />
        <HorizontalChips
          multiple
          allId="ALL"
          options={[
            { id: 'ALL', label: t('All Status') },
            { id: 'CLOSED', label: t('CLOSED') },
            { id: 'VERIFIED', label: t('VERIFIED') },
            { id: 'OPEN', label: t('OPEN') },
          ]}
          selectedValues={histStatusFilter}
          onSelectValues={setHistStatusFilter}
        />
        <HorizontalChips
          options={[
            { id: 'all', label: t('All') },
            { id: 'var', label: t('Variance Only') },
          ]}
          selected={varianceOnly ? 'var' : 'all'}
          onSelect={(id) => setVarianceOnly(id === 'var')}
        />
        {filteredClosings.length === 0 ? (
          <Text style={{ fontSize: 12, color: tokens.textMuted }}>{t('No saved daily closings yet.')}</Text>
        ) : (
          filteredClosings.map((c) => (
            <View key={c.id || c._id} style={[styles.histRow, { borderBottomColor: tokens.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 13, fontWeight: '800', color: tokens.text }}>
                  {c.dateKey} • {t(c.status)}
                </Text>
                <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                  {t('Counted ₹{{counted}} (Var ₹{{variance}}) • Liq ₹{{liq}}', {
                    counted: formatIndianCurrency(c.countedCash, 0),
                    variance: formatIndianCurrency(c.cashVariance, 0),
                    liq: formatIndianCurrency(c.totalClosingLiquidity, 0),
                  })}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => handleReopen(c)}
                style={[styles.reopenBtn, { borderColor: tokens.borderStrong, backgroundColor: tokens.cardSecondary }]}
              >
                <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.text }}>{t('Reopen')}</Text>
              </TouchableOpacity>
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
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { fontSize: 17, fontWeight: '800' },
  subtitle: { fontSize: 11, marginTop: 2 },
  secTitle: { fontSize: 14, fontWeight: '800', marginBottom: 4 },
  kvRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 },
  denomGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  denomBox: { width: '48%' },
  varianceBox: { borderWidth: 1, borderRadius: 10, padding: 10 },
  histRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1 },
  reopenBtn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
});
