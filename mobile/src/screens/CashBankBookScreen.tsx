import React, { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  CashBankTransaction,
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
import { formatDisplayDate, formatIndianCurrency, paginate } from '../utils/formatters';
import {
  buildUnifiedCashBankLedger,
  computeCashBankAccountBalances,
} from '../utils/cashBankAutomation';
import { SHORT_DATE_RANGE_PRESETS } from '../utils/filterUtils';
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

export interface CashBankBookScreenProps {
  accounts: FinancialAccount[];
  cashBankTxns: CashBankTransaction[];
  invoices: Invoice[];
  sellReturns: SellReturn[];
  purchasePayments: PurchasePayment[];
  purchaseReturns: PurchaseReturn[];
  expenses: Expense[];
  khataEntries?: KhataEntry[];
  initialAccount?: FinancialAccount | null;
  initialBookType?: string;
  onClearInitialTarget?: () => void;
  onRefresh: () => Promise<void>;
}

export default function CashBankBookScreen({
  accounts,
  cashBankTxns,
  invoices,
  sellReturns,
  purchasePayments,
  purchaseReturns,
  expenses,
  khataEntries = [],
  initialAccount,
  initialBookType,
  onClearInitialTarget,
  onRefresh,
}: CashBankBookScreenProps) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);
  const [bookTypes, setBookTypes] = useState<string[]>([]);
  const [accountIds, setAccountIds] = useState<string[]>([]);
  const [sourceFilters, setSourceFilters] = useState<string[]>([]);
  const [directionFilter, setDirectionFilter] = useState<'ALL' | 'IN' | 'OUT'>('ALL');
  const [range, setRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (initialAccount) {
      setBookTypes(initialAccount.accountType ? [initialAccount.accountType] : []);
      const aid = String(initialAccount.id || initialAccount._id || '');
      setAccountIds(aid ? [aid] : []);
      onClearInitialTarget?.();
    } else if (initialBookType) {
      setBookTypes(initialBookType !== 'ALL' ? [initialBookType] : []);
      setAccountIds([]);
      onClearInitialTarget?.();
    }
  }, [initialAccount, initialBookType, onClearInitialTarget]);

  const { ledger, balances } = useMemo(() => {
    const l = buildUnifiedCashBankLedger({
      accounts,
      cashBankTxns,
      invoices,
      sellReturns,
      purchasePayments,
      purchaseReturns,
      expenses,
      khataEntries,
      bookType: bookTypes,
      accountId: accountIds,
      sourceFilter: sourceFilters,
      range,
      customStartDate,
      customEndDate,
      search,
    });
    const b = computeCashBankAccountBalances({ accounts, chronological: l.allChronological });
    return { ledger: l, balances: b };
  }, [
    accounts, cashBankTxns, invoices, sellReturns, purchasePayments, purchaseReturns, expenses, khataEntries,
    bookTypes, accountIds, sourceFilters, range, customStartDate, customEndDate, search,
  ]);

  const filteredRows = useMemo(() => {
    if (directionFilter === 'ALL') return ledger.rows;
    return ledger.rows.filter((rRow) => rRow.direction === directionFilter);
  }, [ledger.rows, directionFilter]);

  const { slice: pagedRows, totalItems, safePage } = useMemo(
    () => paginate(filteredRows, page, 14),
    [filteredRows, page]
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <View style={styles.root}>
      <FlatList
        key={`cbb-${cardCols}`}
        numColumns={cardCols}
        data={pagedRows}
        keyExtractor={(item) => item.id}
        columnWrapperStyle={cardCols > 1 ? { gap: 10 } : undefined}
        contentContainerStyle={[
          styles.listContent,
          centeredContentStyle(r),
          { paddingHorizontal: r.paddingX },
        ]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
        ListHeaderComponent={
          <Card style={{ gap: 10 }}>
            <View>
              <Text style={[styles.title, { color: tokens.text }]}>{t('Cash Book / Bank Book')}</Text>
              <Text style={[styles.subtitle, { color: tokens.textMuted }]}>
                {t('Unified passbook across Sales, Purchases, Expenses & Transfers')}
              </Text>
            </View>

            <HorizontalChips
              multiple
              allId="ALL"
              options={[
                { id: 'ALL', label: t('Combined') },
                { id: 'CASH', label: t('Cash Book') },
                { id: 'BANK', label: t('Bank Book') },
                { id: 'UPI', label: t('UPI Book') },
              ]}
              selectedValues={bookTypes}
              onSelectValues={(ids) => {
                setBookTypes(ids);
                setAccountIds([]);
                setPage(1);
              }}
            />

            <View style={[styles.kpiGrid, { flexWrap: 'wrap' }]}>
              <View style={[styles.kpiBox, { minWidth: 96, backgroundColor: tokens.emeraldBg, borderColor: tokens.emeraldBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.emeraldText }]}>{t('Inflow (+)')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.emeraldText }]}>
                  +₹{formatIndianCurrency(ledger.summary.totalIn, 0)}
                </Text>
              </View>
              <View style={[styles.kpiBox, { minWidth: 96, backgroundColor: tokens.roseBg, borderColor: tokens.roseBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.roseText }]}>{t('Outflow (-)')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.roseText }]}>
                  -₹{formatIndianCurrency(ledger.summary.totalOut, 0)}
                </Text>
              </View>
              <View style={[styles.kpiBox, { minWidth: 110, backgroundColor: tokens.blueBg, borderColor: tokens.blueBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.blueText }]}>{t('Closing Bal')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.blueText }]}>
                  ₹{formatIndianCurrency(ledger.summary.closingBalance, 0)}
                </Text>
              </View>
            </View>

            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <View style={{ flex: 1, minWidth: 135 }}>
                <MultiSelectFilterField
                  label={t('Account')}
                  allLabel={t('All Accounts')}
                  searchable
                  selected={accountIds}
                  onChange={(ids) => {
                    setAccountIds(ids);
                    setPage(1);
                  }}
                  options={balances.accounts
                    .filter((a) => bookTypes.length === 0 || bookTypes.includes(a.accountType))
                    .map((a) => ({ id: a.id, label: `${a.name} (${a.accountType})` }))}
                />
              </View>
              <View style={{ flex: 1, minWidth: 135 }}>
                <MultiSelectFilterField
                  label={t('Source')}
                  allLabel={t('All Sources')}
                  selected={sourceFilters}
                  onChange={(ids) => {
                    setSourceFilters(ids);
                    setPage(1);
                  }}
                  options={[
                    { id: 'SALE', label: t('Sales Receipts') },
                    { id: 'KHATA_PAYMENT', label: t('Khata Receipts') },
                    { id: 'SALE_RETURN', label: t('Sales Return Refunds') },
                    { id: 'PURCHASE_PAYMENT', label: t('Supplier Payments') },
                    { id: 'PURCHASE_RETURN', label: t('Purchase Return Refunds') },
                    { id: 'EXPENSE', label: t('Store Expenses') },
                    { id: 'CONTRA', label: t('Contra Transfers') },
                    { id: 'MANUAL', label: t('Manual Cash In/Out') },
                  ]}
                />
              </View>
            </View>

            <HorizontalChips
              options={[
                { id: 'ALL', label: t('In & Out') },
                { id: 'IN', label: t('Money In (+)') },
                { id: 'OUT', label: t('Money Out (-)') },
              ]}
              selected={directionFilter}
              onSelect={(id) => {
                setDirectionFilter(id as 'ALL' | 'IN' | 'OUT');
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

            <LabeledInput
              placeholder={t('Search particulars, party, ref...')}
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
          const isIn = item.direction === 'IN';
          return (
            <View style={{ flex: 1, maxWidth: cardCols > 1 ? `${100 / cardCols}%` : '100%', minWidth: 0 }}>
              <Card style={[styles.rowCard, cardCols > 1 ? { height: '100%' } : undefined]}>
                <View style={styles.rowTop}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <View style={styles.badgeRow}>
                      <Badge
                        label={item.channel}
                        tone={item.channel === 'CASH' ? 'amber' : item.channel === 'UPI' ? 'emerald' : 'blue'}
                      />
                      <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                        {item.source === 'OPENING' ? t('Opening') : formatDisplayDate(item.date)}
                      </Text>
                    </View>
                    <Text style={[styles.titleText, { color: tokens.text }]} numberOfLines={1}>
                      {item.title}
                    </Text>
                    <Text style={{ fontSize: 11, color: tokens.textMuted }} numberOfLines={1}>
                      {item.accountName} • {item.partyName}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={[styles.deltaText, { color: isIn ? tokens.emeraldText : tokens.roseText }]}>
                      {isIn ? '+' : '-'}₹{formatIndianCurrency(item.amount)}
                    </Text>
                    <Text style={{ fontSize: 11, fontWeight: '600', color: tokens.textSecondary }}>
                      {t('Bal ₹{{amount}}', { amount: formatIndianCurrency(item.runningBalance) })}
                    </Text>
                  </View>
                </View>
              </Card>
            </View>
          );
        }}
        ListEmptyComponent={
          <EmptyState icon="book-outline" title={t('No passbook entries')} subtitle={t('Adjust filters or post a transaction')} />
        }
        ListFooterComponent={
          totalItems > 0 ? (
            <PaginationBar
              currentPage={safePage}
              totalItems={totalItems}
              pageSize={14}
              onPageChange={setPage}
              label={t('entries')}
            />
          ) : undefined
        }
        showsVerticalScrollIndicator={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  listContent: { padding: 12, paddingBottom: 28, gap: 10 },
  title: { fontSize: 17, fontWeight: '800' },
  subtitle: { fontSize: 11, marginTop: 2 },
  kpiGrid: { flexDirection: 'row', gap: 6 },
  kpiBox: { flex: 1, borderWidth: 1, borderRadius: 10, padding: 8 },
  kpiLabel: { fontSize: 10, fontWeight: '600' },
  kpiVal: { fontSize: 12, fontWeight: '800', marginTop: 2 },
  rowCard: { gap: 4 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 3 },
  titleText: { fontSize: 13, fontWeight: '700' },
  deltaText: { fontSize: 14, fontWeight: '800' },
});
