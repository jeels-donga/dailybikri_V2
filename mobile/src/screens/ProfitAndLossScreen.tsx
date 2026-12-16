import React, { useMemo, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  AccountNote,
  CashBankTransaction,
  Expense,
  FinancialAccount,
  Invoice,
  JournalEntry,
  KhataEntry,
  LedgerAccount,
  Purchase,
  PurchasePayment,
  PurchaseReturn,
  SellReturn,
} from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { formatIndianCurrency } from '../utils/formatters';
import {
  buildAccountingLedger,
  computeProfitAndLoss,
} from '../utils/accountingAutomation';
import { Badge, Card, DateRangeFilterBar } from '../components/UIPrimitives';
import { useTranslation } from '../context/LanguageContext';

export interface ProfitAndLossScreenProps {
  ledgerAccounts: LedgerAccount[];
  journalEntries: JournalEntry[];
  accountNotes: AccountNote[];
  financialAccounts: FinancialAccount[];
  cashBankTxns: CashBankTransaction[];
  invoices: Invoice[];
  sellReturns: SellReturn[];
  purchases: Purchase[];
  purchaseReturns: PurchaseReturn[];
  purchasePayments: PurchasePayment[];
  expenses: Expense[];
  khataEntries?: KhataEntry[];
  onOpenGeneralLedger?: (accountCode: string) => void;
  onRefresh: () => Promise<void>;
}

export default function ProfitAndLossScreen({
  ledgerAccounts,
  journalEntries,
  accountNotes,
  financialAccounts,
  cashBankTxns,
  invoices,
  sellReturns,
  purchases,
  purchaseReturns,
  purchasePayments,
  expenses,
  khataEntries = [],
  onOpenGeneralLedger,
  onRefresh,
}: ProfitAndLossScreenProps) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const r = useResponsive();
  const [range, setRange] = useState('this_month');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const pnl = useMemo(() => {
    const built = buildAccountingLedger({
      accounts: ledgerAccounts,
      journalEntries,
      accountNotes,
      financialAccounts,
      cashBankTxns,
      invoices,
      sellReturns,
      purchases,
      purchaseReturns,
      purchasePayments,
      expenses,
      khataEntries,
    });
    return computeProfitAndLoss({
      accounts: built.accounts,
      vouchers: built.vouchers,
      range,
      customStartDate,
      customEndDate,
    });
  }, [
    ledgerAccounts, journalEntries, accountNotes, financialAccounts,
    cashBankTxns, invoices, sellReturns, purchases, purchaseReturns,
    purchasePayments, expenses, khataEntries, range, customStartDate, customEndDate,
  ]);

  const s = pnl.summary;
  const isProfit = s.netProfit >= 0;

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: tokens.bg }]}
      contentContainerStyle={[
        { padding: 14, paddingBottom: 32, gap: 12 },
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
      <Card>
        <View style={[styles.rowBetween, { flexWrap: 'wrap', gap: 8 }]}>
          <Text style={[styles.title, { color: tokens.text }]}>{t('Profit & Loss')}</Text>
          <Badge label={t(pnl.rangeLabel)} tone={isProfit ? 'emerald' : 'rose'} />
        </View>
        <View style={[styles.kpiRow, { flexWrap: 'wrap' }]}>
          <View style={[styles.kpiBox, { minWidth: 100 }]}>
            <Text style={{ fontSize: 11, color: tokens.textMuted }}>{t('Income')}</Text>
            <Text style={{ fontSize: 15, fontWeight: '700', color: '#0ea5e9' }}>
              {formatIndianCurrency(s.totalIncome)}
            </Text>
          </View>
          <View style={[styles.kpiBox, { minWidth: 100 }]}>
            <Text style={{ fontSize: 11, color: tokens.textMuted }}>{t('Expenses')}</Text>
            <Text style={{ fontSize: 15, fontWeight: '700', color: '#f59e0b' }}>
              {formatIndianCurrency(s.totalExpenses)}
            </Text>
          </View>
          <View style={[styles.kpiBox, { minWidth: 100 }]}>
            <Text style={{ fontSize: 11, color: tokens.textMuted }}>{isProfit ? t('Net Profit') : t('Net Loss')}</Text>
            <Text style={{ fontSize: 15, fontWeight: '700', color: isProfit ? '#10b981' : '#ef4444' }}>
              {formatIndianCurrency(Math.abs(s.netProfit))}
            </Text>
          </View>
        </View>
        <Text style={{ fontSize: 12, color: tokens.textMuted, marginTop: 8 }}>
          {t('Gross Profit: {{profit}} • Net Margin: {{margin}}%', {
            profit: formatIndianCurrency(s.grossProfit),
            margin: s.netMarginPct,
          })}
        </Text>
      </Card>

      <DateRangeFilterBar
        range={range}
        onRangeChange={setRange}
        customStartDate={customStartDate}
        onCustomStartChange={setCustomStartDate}
        customEndDate={customEndDate}
        onCustomEndChange={setCustomEndDate}
        presets={[
          { id: 'all', label: t('All Time') },
          { id: 'today', label: t('Today') },
          { id: 'this_month', label: t('This Month') },
          { id: 'this_quarter', label: t('Quarter') },
          { id: 'this_year', label: t('FY Year') },
          { id: 'custom', label: t('Custom') },
        ]}
      />

      <View style={{ flexDirection: r.isDesktop ? 'row' : 'column', gap: 12, alignItems: 'stretch' }}>
        <Card style={{ flex: r.isDesktop ? 1 : undefined, minWidth: 0 }}>
          <Text style={[styles.secTitle, { color: '#0ea5e9' }]}>
            {t('Income / Revenue ({{amount}})', { amount: formatIndianCurrency(s.totalIncome) })}
          </Text>
          {pnl.incomeRows.length === 0 ? (
            <Text style={{ fontSize: 12, color: tokens.textMuted }}>{t('No income entries.')}</Text>
          ) : (
            pnl.incomeRows.map((row) => (
              <TouchableOpacity
                key={row.code}
                style={[styles.rowBetween, styles.lineItem, { borderTopColor: tokens.border }]}
                onPress={() => onOpenGeneralLedger?.(row.code)}
              >
                <Text style={{ fontSize: 13, color: tokens.text, flex: 1 }}>{row.code} — {row.name}</Text>
                <Text style={{ fontSize: 13, fontWeight: '700', color: tokens.text }}>{formatIndianCurrency(row.amount)}</Text>
              </TouchableOpacity>
            ))
          )}
        </Card>

        <Card style={{ flex: r.isDesktop ? 1 : undefined, minWidth: 0 }}>
          <Text style={[styles.secTitle, { color: '#f59e0b' }]}>
            {t('Expenses / COGS ({{amount}})', { amount: formatIndianCurrency(s.totalExpenses) })}
          </Text>
          {pnl.expenseRows.length === 0 ? (
            <Text style={{ fontSize: 12, color: tokens.textMuted }}>{t('No expense entries.')}</Text>
          ) : (
            pnl.expenseRows.map((row) => (
              <TouchableOpacity
                key={row.code}
                style={[styles.rowBetween, styles.lineItem, { borderTopColor: tokens.border }]}
                onPress={() => onOpenGeneralLedger?.(row.code)}
              >
                <Text style={{ fontSize: 13, color: tokens.text, flex: 1 }}>{row.code} — {row.name}</Text>
                <Text style={{ fontSize: 13, fontWeight: '700', color: tokens.text }}>{formatIndianCurrency(row.amount)}</Text>
              </TouchableOpacity>
            ))
          )}
        </Card>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 16, fontWeight: '700' },
  kpiRow: { flexDirection: 'row', gap: 10, marginTop: 10 },
  kpiBox: { flex: 1 },
  secTitle: { fontSize: 13, fontWeight: '700', marginBottom: 8 },
  lineItem: { borderTopWidth: 1, paddingVertical: 10 },
});
