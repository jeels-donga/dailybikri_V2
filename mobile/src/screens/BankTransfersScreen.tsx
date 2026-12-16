import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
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
import { apiFetch } from '../services/api';
import { formatDisplayDate, formatIndianCurrency, getTodayStr, paginate } from '../utils/formatters';
import {
  buildUnifiedCashBankLedger,
  computeCashBankAccountBalances,
} from '../utils/cashBankAutomation';
import {
  SHORT_DATE_RANGE_PRESETS,
  isDateInFilterRange,
  matchesMultiFilter,
} from '../utils/filterUtils';
import {
  Badge,
  Card,
  ConfirmDialog,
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
import { createOptimisticId } from '../utils/liveSync';

export interface BankTransfersScreenProps {
  accounts: FinancialAccount[];
  cashBankTxns: CashBankTransaction[];
  invoices: Invoice[];
  sellReturns: SellReturn[];
  purchasePayments: PurchasePayment[];
  purchaseReturns: PurchaseReturn[];
  expenses: Expense[];
  khataEntries?: KhataEntry[];
  onRefresh: () => Promise<void>;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const TRANSFER_TYPES = [
  { id: 'BANK_DEPOSIT', label: 'Cash → Bank' },
  { id: 'BANK_WITHDRAWAL', label: 'Bank → Cash' },
  { id: 'TRANSFER', label: 'Transfer' },
  { id: 'UPI_SETTLEMENT', label: 'UPI → Bank' },
] as const;

export default function BankTransfersScreen({
  accounts,
  cashBankTxns,
  invoices,
  sellReturns,
  purchasePayments,
  purchaseReturns,
  expenses,
  khataEntries = [],
  onRefresh,
  onShowToast,
}: BankTransfersScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);
  const [search, setSearch] = useState('');
  const [typeFilters, setTypeFilters] = useState<string[]>([]);
  const [accountFilters, setAccountFilters] = useState<string[]>([]);
  const [dateRange, setDateRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [txnType, setTxnType] = useState<string>('BANK_DEPOSIT');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(getTodayStr());
  const [accountId, setAccountId] = useState('');
  const [targetAccountId, setTargetAccountId] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [deletingTx, setDeletingTx] = useState<CashBankTransaction | null>(null);
  const [deleting, setDeleting] = useState(false);

  const balances = useMemo(() => {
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
    return computeCashBankAccountBalances({ accounts, chronological: ledger.allChronological });
  }, [accounts, cashBankTxns, invoices, sellReturns, purchasePayments, purchaseReturns, expenses, khataEntries]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (cashBankTxns || []).filter((tx) => {
      if (!['BANK_DEPOSIT', 'BANK_WITHDRAWAL', 'TRANSFER', 'UPI_SETTLEMENT'].includes(tx.txnType)) {
        return false;
      }
      if (!matchesMultiFilter(typeFilters, tx.txnType)) return false;
      if (accountFilters.length > 0) {
        const hitAcc =
          matchesMultiFilter(accountFilters, String(tx.accountId || '')) ||
          matchesMultiFilter(accountFilters, String(tx.targetAccountId || ''));
        if (!hitAcc) return false;
      }
      if (!isDateInFilterRange(tx.date || tx.createdAt, dateRange, customStartDate, customEndDate)) {
        return false;
      }
      if (!q) return true;
      return (
        (tx.entryNumber || '').toLowerCase().includes(q) ||
        (tx.accountName || '').toLowerCase().includes(q) ||
        (tx.targetAccountName || '').toLowerCase().includes(q) ||
        (tx.referenceNumber || '').toLowerCase().includes(q) ||
        (tx.notes || '').toLowerCase().includes(q)
      );
    });
  }, [cashBankTxns, typeFilters, accountFilters, dateRange, customStartDate, customEndDate, search]);

  const { slice: pagedRows, totalItems, safePage } = useMemo(
    () => paginate(rows, page, 12),
    [rows, page]
  );

  const applyDefaults = (nextType: string) => {
    const cash = balances.cashAccounts[0]?.id || '';
    const bank = balances.bankAccounts[0]?.id || '';
    const upi = balances.upiAccounts[0]?.id || '';
    setTxnType(nextType);
    if (nextType === 'BANK_DEPOSIT') {
      setAccountId(cash);
      setTargetAccountId(bank);
    } else if (nextType === 'BANK_WITHDRAWAL') {
      setAccountId(bank);
      setTargetAccountId(cash);
    } else if (nextType === 'UPI_SETTLEMENT') {
      setAccountId(upi);
      setTargetAccountId(bank);
    } else {
      setAccountId(bank);
      setTargetAccountId(balances.bankAccounts[1]?.id || bank);
    }
  };

  const openModal = (initialType: string) => {
    applyDefaults(initialType);
    setAmount('');
    setDate(getTodayStr());
    setReferenceNumber('');
    setNotes('');
    setModalOpen(true);
  };

  const handleSave = async () => {
    const amt = Number(amount);
    if (!amt || amt <= 0) {
      onShowToast('error', t('Enter a positive amount.'));
      return;
    }

    const payload = {
      txnType,
      direction: 'TRANSFER',
      date,
      amount: amt,
      accountId,
      targetAccountId,
      paymentMode: txnType === 'BANK_DEPOSIT' ? 'Cash' : txnType === 'UPI_SETTLEMENT' ? 'UPI' : 'Bank Transfer',
      referenceNumber: referenceNumber.trim(),
      category: txnType.replace('_', ' '),
      notes: notes.trim(),
    };
    const tempTxn = {
      ...payload,
      id: createOptimisticId('cbt'),
      entryNumber: 'CB-PENDING',
      createdAt: new Date().toISOString(),
    };

    setModalOpen(false);
    setSaving(false);
    onShowToast('success', t('Transfer entry posted.'));

    void runOptimisticDomain({
      actions: [
        {
          type: 'create',
          domain: 'cashBankTxns',
          tempItem: tempTxn as unknown as Record<string, unknown>,
          resolveServerItem: (d: unknown) =>
            (d as { transaction?: CashBankTransaction } | undefined)?.transaction,
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; transaction?: CashBankTransaction; message?: string }>(
          '/api/cash-bank-transactions',
          {
            method: 'POST',
            silent: true,
            body: JSON.stringify(payload),
          }
        ),
      scope: 'cashBank',
      errorMessage: t('Could not post transfer.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Network error.'));
      },
    });
  };

  const handleDelete = async () => {
    if (!deletingTx) return;
    setDeleting(true);
    try {
      const { res } = await apiFetch(`/api/cash-bank-transactions/${deletingTx.id || deletingTx._id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        onShowToast('success', t('Transfer deleted.'));
        setDeletingTx(null);
        await onRefresh();
      }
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

  return (
    <View style={styles.root}>
      <FlatList
        key={`bt-${cardCols}`}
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
            <View>
              <Text style={[styles.title, { color: tokens.text }]}>{t('Bank Deposit / Withdrawal')}</Text>
              <Text style={[styles.subtitle, { color: tokens.textMuted }]}>
                {t('Contra deposits, cash withdrawals & UPI bank sweeps')}
              </Text>
            </View>

            <View style={[styles.btnRow, { flexWrap: 'wrap' }]}>
              <ThemedButton
                title={t('Deposit Cash')}
                variant="primary"
                icon="arrow-up-circle-outline"
                compact
                onPress={() => openModal('BANK_DEPOSIT')}
                style={{ flex: 1, minWidth: 120 }}
              />
              <ThemedButton
                title={t('Withdraw Cash')}
                variant="secondary"
                icon="arrow-down-circle-outline"
                compact
                onPress={() => openModal('BANK_WITHDRAWAL')}
                style={{ flex: 1, minWidth: 120 }}
              />
            </View>

            <View style={[styles.kpiRow, { flexWrap: 'wrap' }]}>
              <View style={[styles.kpiBox, { minWidth: 120, backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}>
                <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Cash in Hand')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.text }]}>
                  ₹{formatIndianCurrency(balances.summary.cashInHand, 0)}
                </Text>
              </View>
              <View style={[styles.kpiBox, { minWidth: 120, backgroundColor: tokens.blueBg, borderColor: tokens.blueBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.blueText }]}>{t('Bank Balance')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.blueText }]}>
                  ₹{formatIndianCurrency(balances.summary.bankBalance, 0)}
                </Text>
              </View>
            </View>

            <LabeledInput
              value={search}
              onChangeText={(v) => {
                setSearch(v);
                setPage(1);
              }}
              placeholder={t('Search voucher #, account, UTR, note...')}
              leftIcon="search-outline"
            />

            <HorizontalChips
              multiple
              allId="ALL"
              options={[{ id: 'ALL', label: t('All') }, ...TRANSFER_TYPES.map((tp) => ({ id: tp.id, label: t(tp.label) }))]}
              selectedValues={typeFilters}
              onSelectValues={(ids) => {
                setTypeFilters(ids);
                setPage(1);
              }}
            />

            <DateRangeFilterBar
              range={dateRange}
              onRangeChange={(v) => {
                setDateRange(v);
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

            <MultiSelectFilterField
              label={t('Account')}
              allLabel={t('All Accounts')}
              selected={accountFilters}
              onChange={(ids) => {
                setAccountFilters(ids);
                setPage(1);
              }}
              options={(accounts || []).map((a) => ({
                id: String(a.id || a._id),
                label: a.name || a.bankName || a.accountNumber || String(a.id || a._id),
                raw: true,
              }))}
            />
          </Card>
        }
        renderItem={({ item }) => (
          <View style={{ flex: 1, maxWidth: cardCols > 1 ? `${100 / cardCols}%` : '100%', minWidth: 0 }}>
            <Card style={[styles.rowCard, cardCols > 1 ? { height: '100%' } : undefined]}>
              <View style={styles.rowTop}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <View style={styles.badgeRow}>
                    <Text style={[styles.numText, { color: tokens.text }]}>{item.entryNumber}</Text>
                    <Badge label={t(item.txnType.replace('_', ' '))} tone="blue" />
                  </View>
                  <Text style={[styles.pathText, { color: tokens.text }]}>
                    {item.accountName || '-'} → {item.targetAccountName || '-'}
                  </Text>
                  <Text style={[styles.metaText, { color: tokens.textMuted }]}>
                    {formatDisplayDate(item.date || item.createdAt)}
                    {item.referenceNumber ? ` • ${t('Ref: {{ref}}', { ref: item.referenceNumber })}` : ''}
                  </Text>
                </View>
                <Text style={[styles.amtText, { color: tokens.text }]}>₹{formatIndianCurrency(item.amount)}</Text>
              </View>
              <View style={styles.actionRow}>
                <TouchableOpacity
                  onPress={() => setDeletingTx(item)}
                  style={[styles.pillBtn, { backgroundColor: tokens.roseBg, borderColor: tokens.roseBorder }]}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.roseText }}>{t('Reverse / Delete')}</Text>
                </TouchableOpacity>
              </View>
            </Card>
          </View>
        )}
        ListEmptyComponent={
          <EmptyState
            icon="swap-horizontal-outline"
            title={t('No contra transfers')}
            subtitle={t('Post a Bank Deposit or Cash Withdrawal above')}
          />
        }
        ListFooterComponent={
          totalItems > 0 ? (
            <PaginationBar
              currentPage={safePage}
              totalItems={totalItems}
              pageSize={12}
              onPageChange={setPage}
              label={t('transfers')}
            />
          ) : undefined
        }
        showsVerticalScrollIndicator={false}
      />

      <Modal visible={modalOpen} transparent animationType="slide" onRequestClose={() => setModalOpen(false)}>
        <KeyboardModalOverlay
          style={[
            styles.modalBackdrop,
            r.isTabletOrDesktop ? { justifyContent: 'center', alignItems: 'center', padding: 16 } : undefined,
          ]}
        >
          <View
            style={[
              styles.modalCard,
              r.isTabletOrDesktop ? [r.modalCardStyle(false), { borderRadius: 16 }] : undefined,
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <ModalHeader title={t('New Contra / Bank Transfer')} onClose={() => setModalOpen(false)} />
            <KeyboardAwareScrollView contentContainerStyle={styles.modalBody}>
              <View>
                <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>{t('Transfer Type')}</Text>
                <HorizontalChips
                  options={TRANSFER_TYPES.map((tp) => ({ id: tp.id, label: t(tp.label) }))}
                  selected={txnType}
                  onSelect={applyDefaults}
                />
              </View>
              <LabeledInput label={t('Amount (₹)')} required keyboardType="numeric" value={amount} onChangeText={setAmount} />
              <DatePickerField label={t('Date')} value={date} onChange={setDate} />
              <View>
                <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>{t('From Account')}</Text>
                <HorizontalChips
                  options={balances.accounts.map((a) => ({ id: a.id, label: `${a.name} (${a.accountType})` }))}
                  selected={accountId}
                  onSelect={setAccountId}
                />
              </View>
              <View>
                <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>{t('To Account')}</Text>
                <HorizontalChips
                  options={balances.accounts.map((a) => ({ id: a.id, label: `${a.name} (${a.accountType})` }))}
                  selected={targetAccountId}
                  onSelect={setTargetAccountId}
                />
              </View>
              <LabeledInput label={t('Reference / Slip #')} value={referenceNumber} onChangeText={setReferenceNumber} />
              <LabeledInput label={t('Notes')} multiline value={notes} onChangeText={setNotes} />
              <View style={styles.btnRow}>
                <ThemedButton title={t('Cancel')} variant="secondary" onPress={() => setModalOpen(false)} style={{ flex: 1 }} />
                <ThemedButton title={t('Post Transfer')} loading={saving} onPress={handleSave} style={{ flex: 1 }} />
              </View>
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      <ConfirmDialog
        visible={Boolean(deletingTx)}
        title={t('Reverse Transfer')}
        message={t('Delete {{number}}?', { number: deletingTx?.entryNumber || '' })}
        confirmLabel={t('Delete')}
        confirmVariant="danger"
        loading={deleting}
        onCancel={() => setDeletingTx(null)}
        onConfirm={handleDelete}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  listContent: { padding: 12, paddingBottom: 28, gap: 10 },
  title: { fontSize: 17, fontWeight: '800' },
  subtitle: { fontSize: 11, marginTop: 2 },
  btnRow: { flexDirection: 'row', gap: 8 },
  kpiRow: { flexDirection: 'row', gap: 8 },
  kpiBox: { flex: 1, borderWidth: 1, borderRadius: 10, padding: 8 },
  kpiLabel: { fontSize: 10, fontWeight: '600' },
  kpiVal: { fontSize: 14, fontWeight: '800', marginTop: 2 },
  rowCard: { gap: 8 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  numText: { fontSize: 12, fontWeight: '800' },
  pathText: { fontSize: 13, fontWeight: '700', marginTop: 2 },
  metaText: { fontSize: 11, marginTop: 2 },
  amtText: { fontSize: 14, fontWeight: '800' },
  actionRow: { flexDirection: 'row', gap: 6 },
  pillBtn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  modalCard: {
    maxHeight: '90%',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
  },
  modalBody: { padding: 14, gap: 10, paddingBottom: 28 },
  sectionLabel: { fontSize: 11, fontWeight: '700', marginBottom: 4 },
});
