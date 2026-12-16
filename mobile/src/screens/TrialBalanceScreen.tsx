import React, { useMemo, useState } from 'react';
import {
  FlatList,
  RefreshControl,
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
  ACCOUNT_TYPES,
  buildAccountingLedger,
  computeTrialBalance,
} from '../utils/accountingAutomation';
import {
  Badge,
  Card,
  DateRangeFilterBar,
  EmptyState,
  HorizontalChips,
  LabeledInput,
} from '../components/UIPrimitives';
import { useTranslation } from '../context/LanguageContext';

export interface TrialBalanceScreenProps {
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

export default function TrialBalanceScreen({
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
}: TrialBalanceScreenProps) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);
  const [range, setRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [typeFilters, setTypeFilters] = useState<string[]>([]);
  const [nonZeroOnly, setNonZeroOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const tb = useMemo(() => {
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
    return computeTrialBalance({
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

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (tb.rows || []).filter((item) => {
      if (typeFilters.length > 0 && !typeFilters.includes(item.accountType)) return false;
      if (nonZeroOnly && Math.abs(Number(item.netDebit) || 0) <= 0.01 && Math.abs(Number(item.netCredit) || 0) <= 0.01) {
        return false;
      }
      if (!q) return true;
      return item.code.toLowerCase().includes(q) || item.name.toLowerCase().includes(q);
    });
  }, [tb.rows, typeFilters, nonZeroOnly, search]);

  return (
    <View style={[styles.container, { backgroundColor: tokens.bg }]}>
      <FlatList
        key={`tb-${cardCols}`}
        numColumns={cardCols}
        data={filteredRows}
        keyExtractor={(item) => item.code}
        columnWrapperStyle={cardCols > 1 ? { gap: 10 } : undefined}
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
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            <Card>
              <View style={[styles.rowBetween, { flexWrap: 'wrap', gap: 8 }]}>
                <Text style={[styles.title, { color: tokens.text }]}>{t('Trial Balance')}</Text>
                <Badge
                  label={tb.summary.isBalanced ? t('Balanced (Dr = Cr)') : t('Out of Balance')}
                  tone={tb.summary.isBalanced ? 'emerald' : 'rose'}
                />
              </View>
              <Text style={[styles.sub, { color: tokens.textMuted }]}>
                {t('{{count}} active accounts • {{range}}', {
                  count: tb.summary.accountCount,
                  range: t(tb.rangeLabel),
                })}
              </Text>
              <View style={[styles.kpiRow, { flexWrap: 'wrap' }]}>
                <View style={{ flex: 1, minWidth: 110 }}>
                  <Text style={{ fontSize: 11, color: tokens.textMuted }}>{t('Total Debit')}</Text>
                  <Text style={{ fontSize: 15, fontWeight: '700', color: '#10b981' }}>
                    {formatIndianCurrency(tb.summary.grandTotalDebit)}
                  </Text>
                </View>
                <View style={{ flex: 1, minWidth: 110 }}>
                  <Text style={{ fontSize: 11, color: tokens.textMuted }}>{t('Total Credit')}</Text>
                  <Text style={{ fontSize: 15, fontWeight: '700', color: '#0ea5e9' }}>
                    {formatIndianCurrency(tb.summary.grandTotalCredit)}
                  </Text>
                </View>
              </View>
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

            <HorizontalChips
              multiple
              allId="ALL"
              options={[
                { id: 'ALL', label: t('All') },
                ...ACCOUNT_TYPES.map((accType) => ({ id: accType, label: t(accType) })),
              ]}
              selectedValues={typeFilters}
              onSelectValues={setTypeFilters}
            />

            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              <View style={{ flex: 1 }}>
                <LabeledInput
                  value={search}
                  onChangeText={setSearch}
                  placeholder={t('Search account code or name...')}
                  leftIcon="search-outline"
                />
              </View>
              <TouchableOpacity
                onPress={() => setNonZeroOnly((v) => !v)}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  borderRadius: 9,
                  borderWidth: 1,
                  backgroundColor: nonZeroOnly ? tokens.emeraldBg : tokens.card,
                  borderColor: nonZeroOnly ? tokens.emeraldBorder : tokens.border,
                }}
              >
                <Text style={{ fontSize: 11.5, fontWeight: '600', color: nonZeroOnly ? tokens.emeraldText : tokens.textSecondary }}>
                  {t('Non-Zero Only')}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        }
        renderItem={({ item }) => (
          <View style={{ flex: 1, maxWidth: cardCols > 1 ? `${100 / cardCols}%` : '100%', minWidth: 0 }}>
            <Card style={[styles.rowCard, cardCols > 1 ? { height: '100%' } : undefined]}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.palette.accent }}>{item.code}</Text>
                  <Text style={{ fontSize: 14, fontWeight: '600', color: tokens.text }}>{item.name}</Text>
                  <Text style={{ fontSize: 11, color: tokens.textMuted }}>{t(item.accountType)}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  {item.netDebit > 0 ? (
                    <Text style={{ fontSize: 13, fontWeight: '700', color: '#10b981' }}>
                      {t('Dr {{amount}}', { amount: formatIndianCurrency(item.netDebit) })}
                    </Text>
                  ) : null}
                  {item.netCredit > 0 ? (
                    <Text style={{ fontSize: 13, fontWeight: '700', color: '#0ea5e9' }}>
                      {t('Cr {{amount}}', { amount: formatIndianCurrency(item.netCredit) })}
                    </Text>
                  ) : null}
                  {onOpenGeneralLedger ? (
                    <TouchableOpacity onPress={() => onOpenGeneralLedger(item.code)} style={{ marginTop: 4 }}>
                      <Text style={{ fontSize: 11, color: tokens.palette.accent, fontWeight: '600' }}>{t('Open GL')}</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>
            </Card>
          </View>
        )}
        ListEmptyComponent={
          tb.rows.length === 0 ? <EmptyState icon="scale-outline" title={t('No active balances')} /> : undefined
        }
        contentContainerStyle={[
          { padding: 14, paddingBottom: 32, gap: 10 },
          centeredContentStyle(r),
          { paddingHorizontal: r.paddingX },
        ]}
        showsVerticalScrollIndicator={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerBlock: { gap: 10, marginBottom: 12 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 16, fontWeight: '700' },
  sub: { fontSize: 12, marginTop: 2 },
  kpiRow: { flexDirection: 'row', gap: 12, marginTop: 10 },
  rowCard: { marginBottom: 10 },
});
