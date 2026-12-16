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
  CASH_IN_OUT_CATEGORIES,
  buildUnifiedCashBankLedger,
  computeCashBankAccountBalances,
  formatCashBankIsoDate,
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
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';

export interface CashInOutScreenProps {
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

export default function CashInOutScreen({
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
}: CashInOutScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);
  const [search, setSearch] = useState('');
  const [typeFilters, setTypeFilters] = useState<string[]>([]);
  const [categoryFilters, setCategoryFilters] = useState<string[]>([]);
  const [accountFilters, setAccountFilters] = useState<string[]>([]);
  const [dateRange, setDateRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<CashBankTransaction | null>(null);
  const [txnType, setTxnType] = useState<'CASH_IN' | 'CASH_OUT'>('CASH_IN');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(getTodayStr());
  const [accountId, setAccountId] = useState('');
  const [category, setCategory] = useState('Counter Float');
  const [partyName, setPartyName] = useState('');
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
      if (!['CASH_IN', 'CASH_OUT', 'ADJUSTMENT'].includes(tx.txnType)) return false;
      if (!matchesMultiFilter(typeFilters, tx.txnType)) return false;
      if (categoryFilters.length > 0 && !matchesMultiFilter(categoryFilters, tx.category || '')) return false;
      if (accountFilters.length > 0 && !matchesMultiFilter(accountFilters, String(tx.accountId || tx.accountName || ''))) {
        return false;
      }
      if (!isDateInFilterRange(tx.date || tx.createdAt, dateRange, customStartDate, customEndDate)) {
        return false;
      }
      if (!q) return true;
      return (
        (tx.entryNumber || '').toLowerCase().includes(q) ||
        (tx.category || '').toLowerCase().includes(q) ||
        (tx.partyName || '').toLowerCase().includes(q) ||
        (tx.accountName || '').toLowerCase().includes(q) ||
        (tx.notes || '').toLowerCase().includes(q)
      );
    });
  }, [cashBankTxns, typeFilters, categoryFilters, accountFilters, dateRange, customStartDate, customEndDate, search]);

  const metrics = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    (cashBankTxns || []).forEach((tx) => {
      if (tx.txnType === 'CASH_IN') totalIn += Number(tx.amount) || 0;
      else if (tx.txnType === 'CASH_OUT') totalOut += Number(tx.amount) || 0;
    });
    return {
      totalIn,
      totalOut,
      cashInHand: balances.summary.cashInHand,
    };
  }, [cashBankTxns, balances]);

  const { slice: pagedRows, totalItems, safePage } = useMemo(
    () => paginate(rows, page, 12),
    [rows, page]
  );

  const openModal = (defaultType: 'CASH_IN' | 'CASH_OUT', tx?: CashBankTransaction) => {
    const cashAcc = balances.accounts.find((a) => a.accountType === 'CASH') || balances.accounts[0];
    if (tx) {
      setEditingTx(tx);
      setTxnType(tx.txnType === 'CASH_OUT' ? 'CASH_OUT' : 'CASH_IN');
      setAmount(String(tx.amount || ''));
      setDate(formatCashBankIsoDate(tx.date || tx.createdAt || new Date()));
      setAccountId(tx.accountId || cashAcc?.id || '');
      setCategory(tx.category || 'Counter Float');
      setPartyName(tx.partyName || '');
      setReferenceNumber(tx.referenceNumber || '');
      setNotes(tx.notes || '');
    } else {
      setEditingTx(null);
      setTxnType(defaultType);
      setAmount('');
      setDate(getTodayStr());
      setAccountId(cashAcc?.id || '');
      setCategory(defaultType === 'CASH_IN' ? 'Counter Float' : 'Owner Drawings');
      setPartyName('');
      setReferenceNumber('');
      setNotes('');
    }
    setModalOpen(true);
  };

  const handleSave = async () => {
    const amt = Number(amount);
    if (!amt || amt <= 0) {
      onShowToast('error', t('Enter a valid amount > 0.'));
      return;
    }
    if (editingTx && isOptimisticRecord(editingTx)) {
      onShowToast('error', t('Could not save entry.'));
      return;
    }

    const editingTarget = editingTx;
    const id = editingTarget ? getEntityId(editingTarget) : '';
    const isEdit = Boolean(id);
    const payload = {
      txnType,
      direction: (txnType === 'CASH_OUT' ? 'OUT' : 'IN') as 'IN' | 'OUT',
      amount: amt,
      date,
      accountId,
      paymentMode: 'Cash',
      category,
      partyName: partyName.trim(),
      referenceNumber: referenceNumber.trim(),
      notes: notes.trim(),
    };
    const tempTx: CashBankTransaction = isEdit && editingTarget
      ? {
          ...editingTarget,
          ...payload,
          id,
          _id: editingTarget._id || id,
        }
      : {
          ...payload,
          id: createOptimisticId('cbt'),
          entryNumber: 'CB-PENDING',
          createdAt: new Date().toISOString(),
        };

    setModalOpen(false);
    setSaving(false);
    onShowToast('success', isEdit ? t('Entry updated.') : t('Cash entry saved.'));

    void runOptimisticDomain({
      actions: [
        isEdit
          ? {
              type: 'update',
              domain: 'cashBankTxns',
              targetId: id,
              patch: tempTx as unknown as Record<string, unknown>,
              resolveServerItem: (d: unknown) =>
                (d as { transaction?: CashBankTransaction } | undefined)?.transaction,
            }
          : {
              type: 'create',
              domain: 'cashBankTxns',
              tempItem: tempTx as unknown as Record<string, unknown>,
              resolveServerItem: (d: unknown) =>
                (d as { transaction?: CashBankTransaction } | undefined)?.transaction,
            },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; transaction?: CashBankTransaction; message?: string }>(
          isEdit ? `/api/cash-bank-transactions/${id}` : '/api/cash-bank-transactions',
          {
            method: isEdit ? 'PUT' : 'POST',
            silent: true,
            body: JSON.stringify(payload),
          }
        ),
      scope: 'cashBank',
      errorMessage: t('Could not save entry.'),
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
        onShowToast('success', t('Entry deleted.'));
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
        key={`cio-${cardCols}`}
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
              <Text style={[styles.title, { color: tokens.text }]}>{t('Cash In / Cash Out')}</Text>
              <Text style={[styles.subtitle, { color: tokens.textMuted }]}>
                {t('Drawer float, owner capital, drawings & manual receipts')}
              </Text>
            </View>

            <View style={[styles.btnRow, { flexWrap: 'wrap' }]}>
              <ThemedButton
                title={t('Cash In (+)')}
                variant="emerald"
                icon="add-circle-outline"
                compact
                onPress={() => openModal('CASH_IN')}
                style={{ flex: 1, minWidth: 120 }}
              />
              <ThemedButton
                title={t('Cash Out (-)')}
                variant="danger"
                icon="remove-circle-outline"
                compact
                onPress={() => openModal('CASH_OUT')}
                style={{ flex: 1, minWidth: 120 }}
              />
            </View>

            <View style={[styles.kpiGrid, { flexWrap: 'wrap' }]}>
              <View style={[styles.kpiBox, r.isSmallPhone ? { minWidth: '45%' } : undefined, { backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}>
                <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Cash In Hand')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.text }]}>
                  ₹{formatIndianCurrency(metrics.cashInHand, 0)}
                </Text>
              </View>
              <View style={[styles.kpiBox, r.isSmallPhone ? { minWidth: '45%' } : undefined, { backgroundColor: tokens.emeraldBg, borderColor: tokens.emeraldBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.emeraldText }]}>{t('Manual Cash In')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.emeraldText }]}>
                  +₹{formatIndianCurrency(metrics.totalIn, 0)}
                </Text>
              </View>
              <View style={[styles.kpiBox, r.isSmallPhone ? { minWidth: '100%' } : undefined, { backgroundColor: tokens.roseBg, borderColor: tokens.roseBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.roseText }]}>{t('Manual Cash Out')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.roseText }]}>
                  -₹{formatIndianCurrency(metrics.totalOut, 0)}
                </Text>
              </View>
            </View>

            <LabeledInput
              placeholder={t('Search voucher #, category, party...')}
              value={search}
              onChangeText={(v) => {
                setSearch(v);
                setPage(1);
              }}
              leftIcon="search-outline"
            />

            <HorizontalChips
              multiple
              allId="ALL"
              options={[
                { id: 'ALL', label: t('All') },
                { id: 'CASH_IN', label: t('Cash In (+)') },
                { id: 'CASH_OUT', label: t('Cash Out (-)') },
              ]}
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

            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <View style={{ flex: 1, minWidth: 135 }}>
                <MultiSelectFilterField
                  label={t('Category')}
                  allLabel={t('All Categories')}
                  searchable
                  selected={categoryFilters}
                  onChange={(ids) => {
                    setCategoryFilters(ids);
                    setPage(1);
                  }}
                  options={CASH_IN_OUT_CATEGORIES.map((c) => ({ id: c, label: t(c) }))}
                />
              </View>
              <View style={{ flex: 1, minWidth: 135 }}>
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
              </View>
            </View>
          </Card>
        }
        renderItem={({ item }) => {
          const isOut = item.txnType === 'CASH_OUT' || item.direction === 'OUT';
          return (
            <View style={{ flex: 1, maxWidth: cardCols > 1 ? `${100 / cardCols}%` : '100%', minWidth: 0 }}>
              <Card style={[styles.rowCard, cardCols > 1 ? { height: '100%' } : undefined]}>
                <View style={styles.rowTop}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <View style={styles.badgeRow}>
                      <Text style={[styles.numText, { color: tokens.text }]}>{item.entryNumber}</Text>
                      <Badge label={isOut ? t('CASH OUT') : t('CASH IN')} tone={isOut ? 'rose' : 'emerald'} />
                    </View>
                    <Text style={[styles.catText, { color: tokens.text }]}>{item.category || '-'}</Text>
                    <Text style={[styles.metaText, { color: tokens.textMuted }]}>
                      {formatDisplayDate(item.date || item.createdAt)} • {item.accountName || t('Cash')}
                      {item.partyName ? ` • ${item.partyName}` : ''}
                    </Text>
                  </View>
                  <Text style={[styles.amtText, { color: isOut ? tokens.roseText : tokens.emeraldText }]}>
                    {isOut ? '-' : '+'}₹{formatIndianCurrency(item.amount)}
                  </Text>
                </View>
                <View style={styles.actionRow}>
                  <TouchableOpacity
                    onPress={() => openModal(isOut ? 'CASH_OUT' : 'CASH_IN', item)}
                    style={[styles.pillBtn, { backgroundColor: tokens.cardSecondary, borderColor: tokens.borderStrong }]}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.text }}>{t('Edit')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setDeletingTx(item)}
                    style={[styles.pillBtn, { backgroundColor: tokens.roseBg, borderColor: tokens.roseBorder }]}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.roseText }}>{t('Delete')}</Text>
                  </TouchableOpacity>
                </View>
              </Card>
            </View>
          );
        }}
        ListEmptyComponent={
          <EmptyState
            icon="swap-vertical-outline"
            title={t('No cash entries')}
            subtitle={t('Record Cash In (+) or Cash Out (-) entries above')}
          />
        }
        ListFooterComponent={
          totalItems > 0 ? (
            <PaginationBar
              currentPage={safePage}
              totalItems={totalItems}
              pageSize={12}
              onPageChange={setPage}
              label={t('entries')}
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
            <ModalHeader
              title={
                editingTx
                  ? t('Edit {{number}}', { number: editingTx.entryNumber })
                  : txnType === 'CASH_OUT'
                  ? t('Cash Out (-)')
                  : t('Cash In (+)')
              }
              onClose={() => setModalOpen(false)}
            />
            <KeyboardAwareScrollView contentContainerStyle={styles.modalBody}>
              <LabeledInput
                label={t('Amount (₹)')}
                required
                keyboardType="numeric"
                value={amount}
                onChangeText={setAmount}
              />
              <DatePickerField label={t('Date')} value={date} onChange={setDate} />
              <View>
                <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>{t('Account')}</Text>
                <HorizontalChips
                  options={balances.accounts.map((a) => ({ id: a.id, label: `${a.name} (${a.accountType})` }))}
                  selected={accountId}
                  onSelect={setAccountId}
                />
              </View>
              <View>
                <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>{t('Category / Purpose')}</Text>
                <HorizontalChips
                  options={CASH_IN_OUT_CATEGORIES.map((c) => ({ id: c, label: t(c) }))}
                  selected={category}
                  onSelect={setCategory}
                />
              </View>
              <LabeledInput label={t('Party / Person')} placeholder={t('Optional')} value={partyName} onChangeText={setPartyName} />
              <LabeledInput label={t('Reference #')} placeholder={t('Slip / UTR')} value={referenceNumber} onChangeText={setReferenceNumber} />
              <LabeledInput label={t('Notes')} multiline value={notes} onChangeText={setNotes} />
              <View style={styles.btnRow}>
                <ThemedButton title={t('Cancel')} variant="secondary" onPress={() => setModalOpen(false)} style={{ flex: 1 }} />
                <ThemedButton title={t('Save')} loading={saving} onPress={handleSave} style={{ flex: 1 }} />
              </View>
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      <ConfirmDialog
        visible={Boolean(deletingTx)}
        title={t('Delete Entry')}
        message={t('Delete {{number}} (₹{{amount}})?', {
          number: deletingTx?.entryNumber || '',
          amount: formatIndianCurrency(deletingTx?.amount),
        })}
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
  kpiGrid: { flexDirection: 'row', gap: 6 },
  kpiBox: { flex: 1, borderWidth: 1, borderRadius: 10, padding: 8 },
  kpiLabel: { fontSize: 10, fontWeight: '600' },
  kpiVal: { fontSize: 12, fontWeight: '800', marginTop: 2 },
  rowCard: { gap: 8 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  numText: { fontSize: 12, fontWeight: '800' },
  catText: { fontSize: 13, fontWeight: '700', marginTop: 2 },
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
