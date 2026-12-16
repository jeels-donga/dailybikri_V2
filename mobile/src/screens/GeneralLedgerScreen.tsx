import React, { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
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
import { formatDisplayDate, formatIndianCurrency, paginate } from '../utils/formatters';
import {
  buildAccountingLedger,
  computeGeneralLedger,
} from '../utils/accountingAutomation';
import { matchesMultiFilter } from '../utils/filterUtils';
import {
  Badge,
  Card,
  DateRangeFilterBar,
  EmptyState,
  HorizontalChips,
  LabeledInput,
  MultiSelectFilterField,
  PaginationBar,
} from '../components/UIPrimitives';
import { useTranslation } from '../context/LanguageContext';

export interface GeneralLedgerScreenProps {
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
  initialAccountCode?: string;
  onClearInitialAccountCode?: () => void;
  onRefresh: () => Promise<void>;
}

export default function GeneralLedgerScreen({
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
  initialAccountCode,
  onClearInitialAccountCode,
  onRefresh,
}: GeneralLedgerScreenProps) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);
  const [accountCode, setAccountCode] = useState('1010');
  const [accountSearch, setAccountSearch] = useState('');
  const [range, setRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [sourceFilters, setSourceFilters] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (initialAccountCode) {
      setAccountCode(String(initialAccountCode));
      setPage(1);
      onClearInitialAccountCode?.();
    }
  }, [initialAccountCode, onClearInitialAccountCode]);

  const { accounts, gl } = useMemo(() => {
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
    const report = computeGeneralLedger({
      accounts: built.accounts,
      vouchers: built.vouchers,
      accountCode,
      range,
      customStartDate,
      customEndDate,
      search,
    });
    return { accounts: built.accounts, gl: report };
  }, [
    ledgerAccounts, journalEntries, accountNotes, financialAccounts,
    cashBankTxns, invoices, sellReturns, purchases, purchaseReturns,
    purchasePayments, expenses, khataEntries, accountCode, range, customStartDate, customEndDate, search,
  ]);

  const filteredAccountOptions = useMemo(() => {
    const aq = accountSearch.trim().toLowerCase();
    return accounts
      .filter((a) => !aq || a.code.toLowerCase().includes(aq) || a.name.toLowerCase().includes(aq))
      .map((a) => ({ id: a.code, label: `${a.code} ${a.name}` }));
  }, [accounts, accountSearch]);

  const sourceOptions = useMemo(() => {
    const set = new Set<string>();
    gl.rows.forEach((r) => {
      if (r.source) set.add(r.source);
    });
    return Array.from(set).sort().map((s) => ({ id: s, label: t(s) }));
  }, [gl.rows, t]);

  const filteredGlRows = useMemo(() => {
    if (sourceFilters.length === 0) return gl.rows;
    return gl.rows.filter((rRow) => matchesMultiFilter(sourceFilters, rRow.source || ''));
  }, [gl.rows, sourceFilters]);

  const { slice: paged, totalItems } = useMemo(
    () => paginate(filteredGlRows, page, 15),
    [filteredGlRows, page]
  );

  return (
    <View style={[styles.container, { backgroundColor: tokens.bg }]}>
      <FlatList
        key={`gl-${cardCols}`}
        numColumns={cardCols}
        data={paged}
        keyExtractor={(item) => item.id}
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
              <Text style={[styles.title, { color: tokens.text }]}>{t('General Ledger Passbook')}</Text>
              <Text style={[styles.sub, { color: tokens.textMuted }]}>
                {gl.account.code} — {gl.account.name} ({gl.rangeLabel})
              </Text>
              <View style={[styles.kpiRow, { flexWrap: 'wrap' }]}>
                <View style={[styles.kpiBox, { minWidth: 96 }]}>
                  <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Debits')}</Text>
                  <Text style={[styles.kpiVal, { color: '#10b981' }]}>
                    {formatIndianCurrency(gl.summary.totalDebit)}
                  </Text>
                </View>
                <View style={[styles.kpiBox, { minWidth: 96 }]}>
                  <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Credits')}</Text>
                  <Text style={[styles.kpiVal, { color: '#0ea5e9' }]}>
                    {formatIndianCurrency(gl.summary.totalCredit)}
                  </Text>
                </View>
                <View style={[styles.kpiBox, { minWidth: 110 }]}>
                  <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Closing')}</Text>
                  <Text style={[styles.kpiVal, { color: tokens.palette.accent }]}>
                    {formatIndianCurrency(Math.abs(gl.summary.closingBalance))} {gl.summary.balanceSide}
                  </Text>
                </View>
              </View>
            </Card>

            <LabeledInput
              placeholder={t('Filter account list by code or name...')}
              value={accountSearch}
              onChangeText={setAccountSearch}
              leftIcon="search-outline"
            />
            <HorizontalChips
              options={filteredAccountOptions}
              selected={accountCode}
              onSelect={(v) => { setAccountCode(v); setPage(1); }}
            />

            <DateRangeFilterBar
              range={range}
              onRangeChange={(v) => { setRange(v); setPage(1); }}
              customStartDate={customStartDate}
              onCustomStartChange={(d) => { setCustomStartDate(d); setPage(1); }}
              customEndDate={customEndDate}
              onCustomEndChange={(d) => { setCustomEndDate(d); setPage(1); }}
              presets={[
                { id: 'all', label: t('All Time') },
                { id: 'today', label: t('Today') },
                { id: 'this_month', label: t('This Month') },
                { id: 'this_quarter', label: t('Quarter') },
                { id: 'this_year', label: t('FY Year') },
                { id: 'custom', label: t('Custom') },
              ]}
            />

            {sourceOptions.length > 0 && (
              <MultiSelectFilterField
                label={t('Source')}
                allLabel={t('All Sources')}
                selected={sourceFilters}
                onChange={(ids) => { setSourceFilters(ids); setPage(1); }}
                options={sourceOptions}
              />
            )}

            <LabeledInput
              placeholder={t('Search voucher # or narration...')}
              value={search}
              onChangeText={(txt) => { setSearch(txt); setPage(1); }}
              leftIcon="search-outline"
            />
          </View>
        }
        renderItem={({ item }) => (
          <View style={{ flex: 1, maxWidth: cardCols > 1 ? `${100 / cardCols}%` : '100%', minWidth: 0 }}>
            <Card style={[styles.rowCard, cardCols > 1 ? { height: '100%' } : undefined]}>
              <View style={styles.rowBetween}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.palette.accent }}>{item.voucherNumber}</Text>
                  <Badge label={item.source} tone="neutral" />
                </View>
                <Text style={{ fontSize: 11, color: tokens.textMuted }}>{formatDisplayDate(item.date)}</Text>
              </View>
              <Text style={{ fontSize: 13, fontWeight: '600', color: tokens.text, marginTop: 4 }}>{item.narration}</Text>
              <View style={[styles.rowBetween, { marginTop: 6 }]}>
                <Text style={{ fontSize: 12, color: item.debit > 0 ? '#10b981' : '#0ea5e9', fontWeight: '700' }}>
                  {item.debit > 0
                    ? t('Dr {{amount}}', { amount: formatIndianCurrency(item.debit) })
                    : t('Cr {{amount}}', { amount: formatIndianCurrency(item.credit) })}
                </Text>
                <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.text }}>
                  {t('Bal: {{amount}} {{side}}', {
                    amount: formatIndianCurrency(Math.abs(item.runningBalance)),
                    side: item.balanceSide,
                  })}
                </Text>
              </View>
            </Card>
          </View>
        )}
        ListEmptyComponent={
          paged.length === 0 ? <EmptyState icon="book-outline" title={t('No ledger movements')} /> : undefined
        }
        ListFooterComponent={
          totalItems > 15 ? (
            <PaginationBar currentPage={page} totalItems={totalItems} pageSize={15} onPageChange={setPage} />
          ) : undefined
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
  kpiRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  kpiBox: { flex: 1 },
  kpiLabel: { fontSize: 11 },
  kpiVal: { fontSize: 13, fontWeight: '700', marginTop: 2 },
  rowCard: { marginBottom: 10 },
});
