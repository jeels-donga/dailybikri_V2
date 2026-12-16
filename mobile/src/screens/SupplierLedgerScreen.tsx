import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchAllPages } from '../utils/fetchAllPages';
import {
  FlatList,
  Modal,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { FinancialAccount, PurchasePayment, Supplier, SupplierLedgerEntryItem } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { formatDisplayDate, formatIndianCurrency, getTodayStr, paginate } from '../utils/formatters';
import { computeSupplierLedgerStatement } from '../utils/supplierAutomation';
import { PURCHASE_PAYMENT_MODES } from '../utils/purchaseAutomation';
import { matchesMultiFilter } from '../utils/filterUtils';
import {
  Badge,
  Card,
  ConfirmDialog,
  DatePickerField,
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
import PaymentAccountSelector from '../components/PaymentAccountSelector';
import { resolveSelectedAccountPayload } from '../utils/cashBankAutomation';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { SkeletonLedgerList } from '../components/Skeleton';

function toDateInputValue(raw?: string): string {
  if (!raw) return getTodayStr();
  const str = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return getTodayStr();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export interface SupplierLedgerScreenProps {
  suppliers: Supplier[];
  financialAccounts?: FinancialAccount[];
  initialSupplier?: Supplier | null;
  onClearInitialSupplier?: () => void;
  onRefresh: () => Promise<void>;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export default function SupplierLedgerScreen({
  suppliers,
  financialAccounts = [],
  initialSupplier,
  onClearInitialSupplier,
  onRefresh,
  onShowToast,
}: SupplierLedgerScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const [selectedId, setSelectedId] = useState<string>('');
  const [entries, setEntries] = useState<SupplierLedgerEntryItem[]>([]);
  const [liveSupplier, setLiveSupplier] = useState<Supplier | null>(null);
  const [loadingLedger, setLoadingLedger] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [range, setRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [kindFilters, setKindFilters] = useState<string[]>([]);
  const [methodFilters, setMethodFilters] = useState<string[]>([]);
  const [entrySearch, setEntrySearch] = useState('');
  const [page, setPage] = useState(1);

  const [actionModal, setActionModal] = useState<null | 'payment' | 'credit' | 'debit'>(null);
  const [editingEntry, setEditingEntry] = useState<SupplierLedgerEntryItem | null>(null);
  const [deletingEntry, setDeletingEntry] = useState<SupplierLedgerEntryItem | null>(null);
  const [deletingEntryBusy, setDeletingEntryBusy] = useState(false);
  const [adjAmount, setAdjAmount] = useState('');
  const [adjMethod, setAdjMethod] = useState('Cash');
  const [adjAccountId, setAdjAccountId] = useState('');
  const [adjDate, setAdjDate] = useState(getTodayStr());
  const [adjUtr, setAdjUtr] = useState('');
  const [adjNote, setAdjNote] = useState('');
  const [savingAction, setSavingAction] = useState(false);

  useEffect(() => {
    if (initialSupplier) {
      const sid = String(initialSupplier.id || initialSupplier._id || '');
      if (sid) setSelectedId(sid);
      onClearInitialSupplier?.();
    } else if (!selectedId && suppliers.length > 0) {
      setSelectedId(String(suppliers[0].id || suppliers[0]._id || ''));
    }
  }, [initialSupplier, suppliers, selectedId, onClearInitialSupplier]);

  const activeSupplier = useMemo(
    () =>
      (suppliers || []).find((s) => String(s.id || s._id) === selectedId) ||
      liveSupplier ||
      null,
    [suppliers, selectedId, liveSupplier]
  );

  const fetchLedger = useCallback(async (sid: string, { silent = false } = {}) => {
    if (!sid) {
      setEntries([]);
      setLiveSupplier(null);
      return;
    }
    if (!silent) setLoadingLedger(true);
    try {
      const { res, data } = await fetchAllPages<{
        success?: boolean;
        supplier?: Supplier;
        entries?: SupplierLedgerEntryItem[];
      }>(`/api/suppliers/${sid}/ledger`, 'entries', { silent: true });
      if (res.ok && data.success) {
        setLiveSupplier(data.supplier || null);
        setEntries(Array.isArray(data.entries) ? data.entries : []);
      }
    } finally {
      if (!silent) setLoadingLedger(false);
    }
  }, []);

  useEffect(() => {
    fetchLedger(selectedId);
    setPage(1);
  }, [selectedId, fetchLedger]);

  const statement = useMemo(
    () =>
      computeSupplierLedgerStatement({
        entries,
        range,
        customStartDate,
        customEndDate,
        entryKindFilter: kindFilters,
      }),
    [entries, range, customStartDate, customEndDate, kindFilters]
  );

  const filteredRows = useMemo(() => {
    const q = entrySearch.trim().toLowerCase();
    return statement.rows.filter((row) => {
      if (methodFilters.length > 0 && !matchesMultiFilter(methodFilters, row.paymentMethod || '')) {
        return false;
      }
      if (!q) return true;
      return (
        (row.referenceNumber || '').toLowerCase().includes(q) ||
        (row.note || '').toLowerCase().includes(q) ||
        (row.utr || '').toLowerCase().includes(q) ||
        (row.paymentMethod || '').toLowerCase().includes(q)
      );
    });
  }, [statement.rows, methodFilters, entrySearch]);

  const { slice: pagedRows, totalItems, safePage } = useMemo(
    () => paginate(filteredRows, page, 12),
    [filteredRows, page]
  );

  const openActionModal = (mode: 'payment' | 'credit' | 'debit') => {
    if (!selectedId) {
      onShowToast('error', t('Select a supplier first.'));
      return;
    }
    setEditingEntry(null);
    setAdjAmount('');
    setAdjMethod('Cash');
    setAdjAccountId('');
    setAdjDate(getTodayStr());
    setAdjUtr('');
    setAdjNote('');
    setActionModal(mode);
  };

  const openEditEntryModal = (entry: SupplierLedgerEntryItem) => {
    if (!selectedId) return;
    if (isOptimisticRecord(entry) || (liveSupplier && isOptimisticRecord(liveSupplier))) {
      onShowToast('error', t('Could not update entry.'));
      return;
    }
    const mode: 'payment' | 'credit' | 'debit' =
      entry.entryKind === 'PAYMENT' ? 'payment' : entry.type === 'CREDIT' ? 'credit' : 'debit';
    setEditingEntry(entry);
    setAdjAmount(String(entry.amount || ''));
    setAdjMethod(entry.paymentMethod || 'Cash');
    setAdjAccountId(entry.accountId || '');
    setAdjDate(toDateInputValue(entry.date || entry.createdAt));
    setAdjUtr(entry.utr || '');
    setAdjNote(entry.note || '');
    setActionModal(mode);
  };

  const handleSubmitAction = async () => {
    const amt = Number(adjAmount);
    if (!amt || amt <= 0) {
      onShowToast('error', t('Enter a valid amount greater than 0.'));
      return;
    }
    if (!selectedId || (liveSupplier && isOptimisticRecord(liveSupplier))) {
      onShowToast('error', t('Could not post ledger entry.'));
      return;
    }

    const sid = selectedId;
    const mode = actionModal;
    if (!mode) return;
    const methodVal = adjMethod;
    const payAccPayload = mode === 'payment' || mode === 'credit'
      ? resolveSelectedAccountPayload(financialAccounts, methodVal, adjAccountId)
      : { paymentAccountId: '', paymentAccountName: '' };
    const dateVal = adjDate;
    const utrVal = adjUtr.trim();
    const noteVal = adjNote.trim();

    if (editingEntry) {
      const entryId = editingEntry.id || editingEntry._id;
      setSavingAction(true);
      try {
        const { res, data } = await apiFetch<{ success?: boolean; message?: string; error?: string }>(
          `/api/suppliers/${sid}/ledger/${entryId}`,
          {
            method: 'PUT',
            body: JSON.stringify({
              amount: amt,
              method: methodVal,
              paymentMethod: methodVal,
              paymentAccountId: payAccPayload.paymentAccountId,
              paymentAccountName: payAccPayload.paymentAccountName,
              date: dateVal,
              utr: utrVal,
              note: noteVal,
              type: mode === 'credit' ? 'CREDIT' : 'DEBIT',
            }),
          }
        );
        if (res.ok && data.success) {
          setActionModal(null);
          setEditingEntry(null);
          onShowToast('success', mode === 'payment' ? t('Payment updated.') : t('Entry updated.'));
          await Promise.all([fetchLedger(sid, { silent: true }), onRefresh()]);
        } else {
          onShowToast('error', data.message || data.error || t('Could not update entry.'));
        }
      } catch {
        onShowToast('error', t('Network error updating entry.'));
      } finally {
        setSavingAction(false);
      }
      return;
    }

    let path = `/api/suppliers/${sid}/credit`;
    let payload: Record<string, unknown> = {
      amount: amt,
      method: methodVal,
      date: dateVal,
      note: noteVal,
      paymentAccountId: payAccPayload.paymentAccountId,
      paymentAccountName: payAccPayload.paymentAccountName,
    };
    if (mode === 'debit') {
      path = `/api/suppliers/${sid}/debit`;
    } else if (mode === 'payment') {
      path = '/api/purchase-payments';
      payload = {
        supplierId: sid,
        amount: amt,
        method: methodVal,
        paymentAccountId: payAccPayload.paymentAccountId,
        paymentAccountName: payAccPayload.paymentAccountName,
        date: dateVal,
        utr: utrVal,
        note: noteVal || 'Ledger payment',
      };
    }

    const tempEntryId = createOptimisticId('sledger');
    const tempEntry: SupplierLedgerEntryItem = {
      id: tempEntryId,
      supplierId: sid,
      date: dateVal,
      type: mode === 'credit' ? 'CREDIT' : 'DEBIT',
      entryKind: mode === 'payment' ? 'PAYMENT' : 'ADJUSTMENT',
      amount: amt,
      paymentMethod: mode === 'payment' || mode === 'credit' ? methodVal : '',
      accountId: mode === 'payment' || mode === 'credit' ? payAccPayload.paymentAccountId : '',
      accountName: mode === 'payment' || mode === 'credit' ? payAccPayload.paymentAccountName : '',
      utr: utrVal,
      note: noteVal || (mode === 'payment' ? 'Ledger payment' : ''),
      createdAt: new Date().toISOString(),
    };

    const delta = mode === 'credit' ? amt : -amt;
    const prevLiveSup = liveSupplier;
    const matchedSup = suppliers.find((s) => String(s.id || s._id) === sid);
    if (prevLiveSup) {
      setLiveSupplier({ ...prevLiveSup, balance: (Number(prevLiveSup.balance) || 0) + delta });
    }

    const actions: Array<Record<string, unknown>> = [
      {
        type: 'balanceDelta',
        domain: 'suppliers',
        targetId: sid,
        delta,
      },
    ];
    if (mode === 'payment') {
      actions.push({
        type: 'create',
        domain: 'purchasePayments',
        tempItem: {
          id: createOptimisticId('ppay'),
          paymentNumber: 'PENDING',
          supplierId: sid,
          supplierName: matchedSup?.name || prevLiveSup?.name || '',
          amount: amt,
          method: methodVal,
          utr: utrVal,
          date: dateVal,
          note: noteVal || 'Ledger payment',
          createdAt: new Date().toISOString(),
        },
        resolveServerItem: (d: unknown) => (d as { payment?: PurchasePayment } | undefined)?.payment,
      });
    }

    setEntries((prev) => [...prev, tempEntry]);
    setActionModal(null);
    setSavingAction(false);
    onShowToast(
      'success',
      mode === 'payment'
        ? t('Payment recorded in supplier ledger.')
        : t('Ledger adjustment posted.')
    );

    void runOptimisticDomain({
      actions: actions as never,
      request: async () =>
        apiFetch<{ success?: boolean; payment?: PurchasePayment; supplier?: Supplier; error?: string; message?: string }>(path, {
          method: 'POST',
          silent: true,
          body: JSON.stringify(payload),
        }),
      scope: 'purchases',
      errorMessage: t('Could not post ledger entry.'),
      silentGlobalError: true,
      onCommit: async () => {
        await fetchLedger(sid, { silent: true });
      },
      onRollback: (msg) => {
        if (prevLiveSup) setLiveSupplier(prevLiveSup);
        setEntries((prev) => prev.filter((item) => getEntityId(item) !== tempEntryId));
        onShowToast('error', msg || t('Could not post ledger entry.'));
      },
    });
  };

  const handleDeleteEntry = async () => {
    if (!selectedId || !deletingEntry) return;
    const entryId = deletingEntry.id || deletingEntry._id;
    setDeletingEntryBusy(true);
    try {
      const { res, data } = await apiFetch<{ success?: boolean; message?: string; error?: string }>(
        `/api/suppliers/${selectedId}/ledger/${entryId}`,
        { method: 'DELETE' }
      );
      if (res.ok && data.success) {
        const wasPayment = deletingEntry.entryKind === 'PAYMENT';
        setDeletingEntry(null);
        onShowToast('success', wasPayment ? t('Payment voucher reversed.') : t('Ledger entry removed.'));
        await Promise.all([fetchLedger(selectedId, { silent: true }), onRefresh()]);
      } else {
        onShowToast('error', data.message || data.error || t('Could not delete entry.'));
      }
    } catch {
      onShowToast('error', t('Network error deleting entry.'));
    } finally {
      setDeletingEntryBusy(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([fetchLedger(selectedId), onRefresh()]);
    } finally {
      setRefreshing(false);
    }
  };

  const kpiWrap = r.isTabletOrDesktop ? { flex: 1, minWidth: 135, width: undefined } : undefined;
  return (
    <View style={styles.root}>
      <FlatList
        data={loadingLedger ? [] : pagedRows}
        keyExtractor={(item, idx) => String(item.id || item._id || idx)}
        contentContainerStyle={[
          styles.listContent,
          centeredContentStyle(r),
          { paddingHorizontal: r.paddingX },
        ]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
        ListHeaderComponent={
          <View style={{ gap: 10 }}>
            <Card style={{ gap: 10 }}>
              <View style={[styles.headerRow, { flexWrap: 'wrap' }]}>
                <View style={{ flex: 1, minWidth: 180 }}>
                  <Text style={[styles.title, { color: tokens.text }]}>{t('Supplier Ledger')}</Text>
                  <Text style={[styles.subtitle, { color: tokens.textMuted }]}>
                    {t('Chronological passbook with running payable balance')}
                  </Text>
                </View>
                {activeSupplier ? (
                  <Badge
                    label={t('Bal: ₹{{amount}}', {
                      amount: formatIndianCurrency(Math.abs(Number(activeSupplier.balance) || 0), 0),
                    })}
                    tone={Number(activeSupplier.balance) > 0.01 ? 'rose' : 'emerald'}
                  />
                ) : null}
              </View>

              <HorizontalChips
                options={(suppliers || []).map((s) => ({
                  id: String(s.id || s._id),
                  label: s.name,
                }))}
                selected={selectedId}
                onSelect={setSelectedId}
              />

              <View style={[styles.btnRow, { flexWrap: 'wrap' }]}>
                <ThemedButton
                  title={t('Pay Supplier')}
                  variant="emerald"
                  icon="wallet-outline"
                  compact
                  onPress={() => openActionModal('payment')}
                  style={{ flex: 1, minWidth: 110 }}
                />
                <ThemedButton
                  title={t('+ Payable')}
                  variant="amber"
                  compact
                  onPress={() => openActionModal('credit')}
                  style={{ flex: 1, minWidth: 100 }}
                />
                <ThemedButton
                  title={t('- Debit Adj')}
                  variant="secondary"
                  compact
                  onPress={() => openActionModal('debit')}
                  style={{ flex: 1, minWidth: 100 }}
                />
              </View>

              <View style={styles.kpiGrid}>
                <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}>
                  <Text style={[styles.kpiLabel, { color: tokens.textMuted }]}>{t('Prior Opening')}</Text>
                  <Text style={[styles.kpiVal, { color: tokens.text }]}>
                    ₹{formatIndianCurrency(statement.summary.openingBalanceBeforeRange, 0)}
                  </Text>
                </View>
                <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.roseBg, borderColor: tokens.roseBorder }]}>
                  <Text style={[styles.kpiLabel, { color: tokens.roseText }]}>{t('Bills / Credit (+)')}</Text>
                  <Text style={[styles.kpiVal, { color: tokens.roseText }]}>
                    ₹{formatIndianCurrency(statement.summary.totalCreditPayable, 0)}
                  </Text>
                </View>
                <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.emeraldBg, borderColor: tokens.emeraldBorder }]}>
                  <Text style={[styles.kpiLabel, { color: tokens.emeraldText }]}>{t('Paid / Ret (-)')}</Text>
                  <Text style={[styles.kpiVal, { color: tokens.emeraldText }]}>
                    ₹{formatIndianCurrency(statement.summary.totalDebitSettled, 0)}
                  </Text>
                </View>
                <View style={[styles.kpiBox, kpiWrap, { backgroundColor: tokens.blueBg, borderColor: tokens.blueBorder }]}>
                  <Text style={[styles.kpiLabel, { color: tokens.blueText }]}>{t('Closing Bal')}</Text>
                  <Text style={[styles.kpiVal, { color: tokens.blueText }]}>
                    ₹{formatIndianCurrency(statement.summary.closingBalance, 0)}
                  </Text>
                </View>
              </View>

              <HorizontalChips
                options={[
                  { id: 'all', label: t('All Time') },
                  { id: 'today', label: t('Today') },
                  { id: '7days', label: t('7 Days') },
                  { id: 'this_month', label: t('This Month') },
                  { id: 'last_month', label: t('Last Month') },
                  { id: 'custom', label: t('Custom') },
                ]}
                selected={range}
                onSelect={(id) => {
                  setRange(id);
                  setPage(1);
                }}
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

              <HorizontalChips
                multiple
                allId="ALL"
                options={[
                  { id: 'ALL', label: t('All Entries') },
                  { id: 'PURCHASE', label: t('Purchases') },
                  { id: 'PAYMENT', label: t('Payments') },
                  { id: 'RETURN', label: t('Returns') },
                  { id: 'OPENING', label: t('Opening') },
                  { id: 'ADJUSTMENT', label: t('Adjustments') },
                ]}
                selectedValues={kindFilters}
                onSelectValues={(ids) => {
                  setKindFilters(ids);
                  setPage(1);
                }}
              />
              <MultiSelectFilterField
                label={t('Payment Mode')}
                allLabel={t('All Modes')}
                selected={methodFilters}
                onChange={(next) => {
                  setMethodFilters(next);
                  setPage(1);
                }}
                options={[
                  { id: 'Cash', label: t('Cash') },
                  { id: 'UPI', label: t('UPI') },
                  { id: 'Bank Transfer', label: t('Bank Transfer') },
                  { id: 'Card', label: t('Card') },
                  { id: 'Cheque', label: t('Cheque') },
                ]}
              />
              <LabeledInput
                value={entrySearch}
                onChangeText={(v) => {
                  setEntrySearch(v);
                  setPage(1);
                }}
                placeholder={t('Search entry ref, UTR, note...')}
                leftIcon="search-outline"
              />
            </Card>

            {loadingLedger ? (
              <SkeletonLedgerList count={5} />
            ) : null}
          </View>
        }
        renderItem={({ item }) => {
          const isCredit = item.type === 'CREDIT';
          const canModify =
            item.entryKind === 'PAYMENT' ||
            item.entryKind === 'ADJUSTMENT' ||
            item.entryKind === 'OPENING';
          return (
            <Card style={styles.rowCard}>
              <View style={styles.rowTop}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <View style={styles.badgeRow}>
                    <Badge
                      label={t(item.entryKind)}
                      tone={isCredit ? 'rose' : 'emerald'}
                    />
                    <Text style={[styles.dateText, { color: tokens.textMuted }]}>
                      {formatDisplayDate(item.date || item.createdAt)}
                    </Text>
                    {(item.paymentMethod || item.method) ? (
                      <Text style={[styles.dateText, { color: tokens.textMuted }]}>
                        • {t(item.paymentMethod || item.method || '')}
                        {item.accountName ? ` • ${item.accountName}` : ''}
                      </Text>
                    ) : null}
                  </View>
                  <Text style={[styles.noteText, { color: tokens.text }]}>
                    {item.note || item.referenceNumber || (isCredit ? t('Payable entry') : t('Settlement'))}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text
                    style={[
                      styles.deltaText,
                      { color: isCredit ? tokens.roseText : tokens.emeraldText },
                    ]}
                  >
                    {isCredit ? '+' : '-'}₹{formatIndianCurrency(item.amount)}
                  </Text>
                  <Text style={[styles.balText, { color: tokens.textSecondary }]}>
                    {t('Bal ₹{{amount}}', { amount: formatIndianCurrency(item.runningBalance) })}
                  </Text>
                </View>
              </View>
              {canModify ? (
                <View style={styles.entryActions}>
                  <TouchableOpacity
                    onPress={() => openEditEntryModal(item)}
                    style={[styles.entryPill, { borderColor: tokens.borderStrong, backgroundColor: tokens.cardSecondary }]}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.text }}>{t('Edit')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => {
                      if (isOptimisticRecord(item)) {
                        onShowToast('error', t('Could not delete entry.'));
                        return;
                      }
                      setDeletingEntry(item);
                    }}
                    style={[styles.entryPill, { borderColor: tokens.roseBorder, backgroundColor: tokens.roseBg }]}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.roseText }}>
                      {item.entryKind === 'PAYMENT' ? t('Reverse') : t('Delete')}
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </Card>
          );
        }}
        ListEmptyComponent={
          !loadingLedger ? (
            <EmptyState
              icon="book-outline"
              title={t('No ledger entries in period')}
              subtitle={t('Select a supplier or adjust date / type filters')}
            />
          ) : undefined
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

      <Modal
        visible={Boolean(actionModal)}
        transparent
        animationType="slide"
        onRequestClose={() => {
          setActionModal(null);
          setEditingEntry(null);
        }}
      >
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
                editingEntry
                  ? actionModal === 'payment'
                    ? t('Edit Supplier Payment')
                    : t('Edit Entry')
                  : actionModal === 'payment'
                    ? t('Record Supplier Payment')
                    : actionModal === 'credit'
                      ? t('Add Payable Adjustment (+)')
                      : t('Add Debit / Waiver Adjustment (-)')
              }
              subtitle={
                editingEntry?.referenceNumber
                  ? `${activeSupplier?.name || ''} • ${editingEntry.referenceNumber}`
                  : activeSupplier?.name || ''
              }
              onClose={() => {
                setActionModal(null);
                setEditingEntry(null);
              }}
            />
            <KeyboardAwareScrollView contentContainerStyle={styles.modalBody}>
              <LabeledInput
                label={t('Amount (₹)')}
                required
                keyboardType="numeric"
                placeholder="0.00"
                value={adjAmount}
                onChangeText={setAdjAmount}
              />
              <DatePickerField label={t('Date')} value={adjDate} onChange={setAdjDate} />
              <View>
                <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>{t('Payment / Entry Mode')}</Text>
                <HorizontalChips
                  options={PURCHASE_PAYMENT_MODES.filter((m) => m !== 'Credit').map((m) => ({
                    id: m,
                    label: m,
                  }))}
                  selected={adjMethod}
                  onSelect={setAdjMethod}
                />
              </View>
              {actionModal === 'payment' ? (
                <>
                  <PaymentAccountSelector
                    financialAccounts={financialAccounts}
                    paymentMode={adjMethod}
                    accountId={adjAccountId}
                    onChangeAccountId={setAdjAccountId}
                  />
                  <LabeledInput
                    label={t('UTR / Reference No.')}
                    placeholder={t('Optional reference...')}
                    value={adjUtr}
                    onChangeText={setAdjUtr}
                  />
                </>
              ) : actionModal === 'credit' ? (
                <PaymentAccountSelector
                  financialAccounts={financialAccounts}
                  paymentMode={adjMethod}
                  accountId={adjAccountId}
                  onChangeAccountId={setAdjAccountId}
                  showCashSummary={false}
                />
              ) : null}
              <LabeledInput
                label={t('Note / Narration')}
                placeholder={t('Description...')}
                value={adjNote}
                onChangeText={setAdjNote}
              />
              <View style={styles.btnRow}>
                <ThemedButton
                  title={t('Cancel')}
                  variant="secondary"
                  onPress={() => {
                    setActionModal(null);
                    setEditingEntry(null);
                  }}
                  style={{ flex: 1 }}
                />
                <ThemedButton
                  title={editingEntry ? t('Save Changes') : t('Post Entry')}
                  loading={savingAction}
                  onPress={handleSubmitAction}
                  style={{ flex: 1 }}
                />
              </View>
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      <ConfirmDialog
        visible={Boolean(deletingEntry)}
        title={
          deletingEntry?.entryKind === 'PAYMENT'
            ? t('Reverse Supplier Payment')
            : t('Delete Ledger Entry?')
        }
        message={
          deletingEntry?.entryKind === 'PAYMENT'
            ? t('Reverse voucher {{number}} of ₹{{amount}}?', {
                number: deletingEntry?.referenceNumber || '',
                amount: formatIndianCurrency(deletingEntry?.amount),
              })
            : t('This removes the entry and recalculates supplier payable balance.')
        }
        confirmLabel={deletingEntry?.entryKind === 'PAYMENT' ? t('Reverse') : t('Delete')}
        confirmVariant="danger"
        loading={deletingEntryBusy}
        onCancel={() => setDeletingEntry(null)}
        onConfirm={handleDeleteEntry}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  listContent: { padding: 12, paddingBottom: 28, gap: 10 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { fontSize: 17, fontWeight: '800' },
  subtitle: { fontSize: 11, marginTop: 2 },
  btnRow: { flexDirection: 'row', gap: 6 },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  kpiBox: { width: '48.5%', borderWidth: 1, borderRadius: 10, padding: 8 },
  kpiLabel: { fontSize: 10, fontWeight: '600' },
  kpiVal: { fontSize: 13, fontWeight: '800', marginTop: 2 },
  twoCol: { flexDirection: 'row', gap: 8 },
  rowCard: { gap: 4 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 4 },
  dateText: { fontSize: 11 },
  noteText: { fontSize: 13, fontWeight: '600' },
  deltaText: { fontSize: 14, fontWeight: '800' },
  balText: { fontSize: 11, fontWeight: '600', marginTop: 2 },
  entryActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 6, marginTop: 6 },
  entryPill: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  modalCard: {
    maxHeight: '88%',
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
  },
  modalBody: { padding: 14, gap: 10, paddingBottom: 28 },
  sectionLabel: { fontSize: 11, fontWeight: '700', marginBottom: 4 },
});
