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
import { formatIndianCurrency, getTodayStr } from '../utils/formatters';
import {
  buildAccountingLedger,
  computeBalanceSheet,
} from '../utils/accountingAutomation';
import { Badge, Card, DatePickerField } from '../components/UIPrimitives';
import { useTranslation } from '../context/LanguageContext';

export interface BalanceSheetScreenProps {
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

export default function BalanceSheetScreen({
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
}: BalanceSheetScreenProps) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const r = useResponsive();
  const [asOfDate, setAsOfDate] = useState(getTodayStr());
  const [refreshing, setRefreshing] = useState(false);

  const bs = useMemo(() => {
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
    return computeBalanceSheet({ accounts: built.accounts, vouchers: built.vouchers, asOfDate });
  }, [
    ledgerAccounts, journalEntries, accountNotes, financialAccounts,
    cashBankTxns, invoices, sellReturns, purchases, purchaseReturns,
    purchasePayments, expenses, khataEntries, asOfDate,
  ]);

  const s = bs.summary;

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
          <Text style={[styles.title, { color: tokens.text }]}>{t('Balance Sheet')}</Text>
          <Badge label={s.isBalanced ? t('Reconciled') : t('Variance')} tone={s.isBalanced ? 'emerald' : 'rose'} />
        </View>
        <DatePickerField label={t('As of Date')} value={asOfDate} onChange={setAsOfDate} />
        <View style={[styles.kpiRow, { flexWrap: 'wrap' }]}>
          <View style={{ flex: 1, minWidth: 120 }}>
            <Text style={{ fontSize: 11, color: tokens.textMuted }}>{t('Total Assets')}</Text>
            <Text style={{ fontSize: 15, fontWeight: '700', color: '#10b981' }}>
              {formatIndianCurrency(s.totalAssets)}
            </Text>
          </View>
          <View style={{ flex: 1, minWidth: 140 }}>
            <Text style={{ fontSize: 11, color: tokens.textMuted }}>{t('Liabilities + Equity + P&L')}</Text>
            <Text style={{ fontSize: 15, fontWeight: '700', color: tokens.palette.accent }}>
              {formatIndianCurrency(s.totalLiabilitiesAndEquity)}
            </Text>
          </View>
        </View>
      </Card>

      <View style={{ flexDirection: r.isDesktop ? 'row' : 'column', gap: 12, alignItems: 'flex-start' }}>
        <Card style={{ flex: r.isDesktop ? 1 : undefined, width: r.isDesktop ? undefined : '100%', minWidth: 0 }}>
          <Text style={[styles.secTitle, { color: '#10b981' }]}>
            {t('Assets ({{amount}})', { amount: formatIndianCurrency(s.totalAssets) })}
          </Text>
          {bs.assetRows.map((row) => (
            <TouchableOpacity
              key={row.code}
              style={[styles.rowBetween, styles.lineItem, { borderTopColor: tokens.border }]}
              onPress={() => onOpenGeneralLedger?.(row.code)}
            >
              <Text style={{ fontSize: 13, color: tokens.text, flex: 1 }}>{row.code} — {row.name}</Text>
              <Text style={{ fontSize: 13, fontWeight: '700', color: tokens.text }}>{formatIndianCurrency(row.balance)}</Text>
            </TouchableOpacity>
          ))}
        </Card>

        <View style={{ flex: r.isDesktop ? 1 : undefined, width: r.isDesktop ? undefined : '100%', gap: 12, minWidth: 0 }}>
          <Card>
            <Text style={[styles.secTitle, { color: '#ef4444' }]}>
              {t('Liabilities ({{amount}})', { amount: formatIndianCurrency(s.totalLiabilities) })}
            </Text>
            {bs.liabilityRows.length === 0 ? (
              <Text style={{ fontSize: 12, color: tokens.textMuted }}>{t('No liability balances.')}</Text>
            ) : (
              bs.liabilityRows.map((row) => (
                <TouchableOpacity
                  key={row.code}
                  style={[styles.rowBetween, styles.lineItem, { borderTopColor: tokens.border }]}
                  onPress={() => onOpenGeneralLedger?.(row.code)}
                >
                  <Text style={{ fontSize: 13, color: tokens.text, flex: 1 }}>{row.code} — {row.name}</Text>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: tokens.text }}>{formatIndianCurrency(row.balance)}</Text>
                </TouchableOpacity>
              ))
            )}
          </Card>

          <Card>
            <Text style={[styles.secTitle, { color: tokens.palette.accent }]}>
              {t('Capital & Retained Profit ({{amount}})', {
                amount: formatIndianCurrency(s.totalEquityCapital + s.retainedNetProfit),
              })}
            </Text>
            {bs.equityRows.map((row) => (
              <TouchableOpacity
                key={row.code}
                style={[styles.rowBetween, styles.lineItem, { borderTopColor: tokens.border }]}
                onPress={() => onOpenGeneralLedger?.(row.code)}
              >
                <Text style={{ fontSize: 13, color: tokens.text, flex: 1 }}>{row.code} — {row.name}</Text>
                <Text style={{ fontSize: 13, fontWeight: '700', color: tokens.text }}>{formatIndianCurrency(row.balance)}</Text>
              </TouchableOpacity>
            ))}
            <View style={[styles.rowBetween, styles.lineItem, { borderTopColor: tokens.border }]}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: tokens.palette.accent }}>{t('Retained Net Profit / (Loss)')}</Text>
              <Text style={{ fontSize: 13, fontWeight: '700', color: tokens.palette.accent }}>
                {formatIndianCurrency(s.retainedNetProfit)}
              </Text>
            </View>
          </Card>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 16, fontWeight: '700', marginBottom: 6 },
  kpiRow: { flexDirection: 'row', gap: 10, marginTop: 8 },
  secTitle: { fontSize: 13, fontWeight: '700', marginBottom: 8 },
  lineItem: { borderTopWidth: 1, paddingVertical: 10 },
});
