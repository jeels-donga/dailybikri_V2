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
import { formatIndianCurrency, getTodayStr } from '../utils/formatters';
import {
  UPI_PROVIDERS,
  buildUnifiedCashBankLedger,
  computeCashBankAccountBalances,
} from '../utils/cashBankAutomation';
import {
  Badge,
  Card,
  ConfirmDialog,
  EmptyState,
  HorizontalChips,
  KeyboardAwareScrollView,
  KeyboardModalOverlay,
  LabeledInput,
  ModalHeader,
  ThemedButton,
} from '../components/UIPrimitives';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { matchesMultiFilter } from '../utils/filterUtils';

export interface UpiAccountsScreenProps {
  accounts: FinancialAccount[];
  cashBankTxns: CashBankTransaction[];
  invoices: Invoice[];
  sellReturns: SellReturn[];
  purchasePayments: PurchasePayment[];
  purchaseReturns: PurchaseReturn[];
  expenses: Expense[];
  khataEntries?: KhataEntry[];
  onRefresh: () => Promise<void>;
  onOpenUpiBook: (acc: FinancialAccount) => void;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export default function UpiAccountsScreen({
  accounts,
  cashBankTxns,
  invoices,
  sellReturns,
  purchasePayments,
  purchaseReturns,
  expenses,
  khataEntries = [],
  onRefresh,
  onOpenUpiBook,
  onShowToast,
}: UpiAccountsScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);
  const [refreshing, setRefreshing] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAcc, setEditingAcc] = useState<FinancialAccount | null>(null);
  const [name, setName] = useState('');
  const [upiId, setUpiId] = useState('');
  const [upiProvider, setUpiProvider] = useState('PhonePe');
  const [linkedBankAccountId, setLinkedBankAccountId] = useState('');
  const [openingBalance, setOpeningBalance] = useState('');
  const [saving, setSaving] = useState(false);

  const [settleTarget, setSettleTarget] = useState<FinancialAccount | null>(null);
  const [settleAmount, setSettleAmount] = useState('');
  const [settleBankId, setSettleBankId] = useState('');
  const [settleRef, setSettleRef] = useState('');
  const [settling, setSettling] = useState(false);

  const [deletingAcc, setDeletingAcc] = useState<FinancialAccount | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [search, setSearch] = useState('');
  const [providerFilter, setProviderFilter] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<string[]>([]);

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

  const filteredUpiAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (balances.upiAccounts || []).filter((acc) => {
      if (!matchesMultiFilter(providerFilter, acc.upiProvider || 'PhonePe')) return false;
      if (!matchesMultiFilter(statusFilter, acc.status || 'ACTIVE')) return false;
      if (!q) return true;
      return (
        (acc.name || '').toLowerCase().includes(q) ||
        (acc.upiId || '').toLowerCase().includes(q) ||
        (acc.upiProvider || '').toLowerCase().includes(q)
      );
    });
  }, [balances.upiAccounts, search, providerFilter, statusFilter]);

  const openAdd = () => {
    setEditingAcc(null);
    setName('');
    setUpiId('');
    setUpiProvider('PhonePe');
    setLinkedBankAccountId(balances.bankAccounts[0]?.id || '');
    setOpeningBalance('');
    setModalOpen(true);
  };

  const openEdit = (acc: FinancialAccount) => {
    setEditingAcc(acc);
    setName(acc.name || '');
    setUpiId(acc.upiId || '');
    setUpiProvider(acc.upiProvider || 'PhonePe');
    setLinkedBankAccountId(acc.linkedBankAccountId || '');
    setOpeningBalance(String(acc.openingBalance ?? ''));
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!name.trim() || !upiId.trim()) {
      onShowToast('error', t('Label and UPI ID are required.'));
      return;
    }
    if (editingAcc && isOptimisticRecord(editingAcc)) {
      onShowToast('error', t('Could not save UPI.'));
      return;
    }

    const editingTarget = editingAcc;
    const id = editingTarget ? getEntityId(editingTarget) : '';
    const isEdit = Boolean(id);
    const payload = {
      accountType: 'UPI' as const,
      name: name.trim(),
      upiId: upiId.trim(),
      upiProvider,
      linkedBankAccountId,
      openingBalance: Number(openingBalance) || 0,
      isDefault: editingTarget ? editingTarget.isDefault : balances.upiAccounts.length === 0,
    };
    const tempAcc: FinancialAccount = isEdit && editingTarget
      ? {
          ...editingTarget,
          ...payload,
          id,
          _id: editingTarget._id || id,
          updatedAt: new Date().toISOString(),
        }
      : {
          ...payload,
          id: createOptimisticId('facc'),
          status: 'ACTIVE',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

    setModalOpen(false);
    setSaving(false);
    onShowToast('success', isEdit ? t('UPI account updated.') : t('UPI account added.'));

    void runOptimisticDomain({
      actions: [
        isEdit
          ? {
              type: 'update',
              domain: 'financialAccounts',
              targetId: id,
              patch: tempAcc as unknown as Record<string, unknown>,
              resolveServerItem: (d: unknown) =>
                (d as { account?: FinancialAccount } | undefined)?.account,
            }
          : {
              type: 'create',
              domain: 'financialAccounts',
              tempItem: tempAcc as unknown as Record<string, unknown>,
              resolveServerItem: (d: unknown) =>
                (d as { account?: FinancialAccount } | undefined)?.account,
            },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; account?: FinancialAccount; message?: string }>(
          isEdit ? `/api/financial-accounts/${id}` : '/api/financial-accounts',
          {
            method: isEdit ? 'PUT' : 'POST',
            silent: true,
            body: JSON.stringify(payload),
          }
        ),
      scope: 'cashBank',
      errorMessage: t('Could not save UPI.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Network error.'));
      },
    });
  };

  const openSettle = (acc: FinancialAccount) => {
    setSettleTarget(acc);
    setSettleAmount(String(Math.max(0, acc.computedBalance || 0)));
    setSettleBankId(acc.linkedBankAccountId || balances.bankAccounts[0]?.id || '');
    setSettleRef('');
  };

  const handleSettle = async () => {
    if (!settleTarget) return;
    const amt = Number(settleAmount);
    if (!amt || amt <= 0) {
      onShowToast('error', t('Enter a valid amount.'));
      return;
    }

    const targetAcc = settleTarget;
    const payload = {
      txnType: 'UPI_SETTLEMENT',
      direction: 'TRANSFER',
      date: getTodayStr(),
      amount: amt,
      accountId: targetAcc.id,
      accountName: targetAcc.name,
      targetAccountId: settleBankId,
      paymentMode: 'UPI',
      referenceNumber: settleRef.trim(),
      category: 'UPI Sweep to Bank',
    };
    const tempTxn = {
      ...payload,
      id: createOptimisticId('cbt'),
      entryNumber: 'CB-PENDING',
      createdAt: new Date().toISOString(),
    };

    setSettleTarget(null);
    setSettling(false);
    onShowToast('success', t('UPI settled to bank account.'));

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
      errorMessage: t('Settlement failed.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Network error.'));
      },
    });
  };

  const handleDelete = async () => {
    if (!deletingAcc) return;
    setDeleting(true);
    try {
      const { res } = await apiFetch(`/api/financial-accounts/${deletingAcc.id || deletingAcc._id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        onShowToast('success', t('UPI account deleted.'));
        setDeletingAcc(null);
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
        key={`upi-${cardCols}`}
        numColumns={cardCols}
        data={filteredUpiAccounts}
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
            <View style={[styles.headerRow, { flexWrap: 'wrap' }]}>
              <View style={{ flex: 1, minWidth: 180 }}>
                <Text style={[styles.title, { color: tokens.text }]}>{t('UPI Accounts')}</Text>
                <Text style={[styles.subtitle, { color: tokens.textMuted }]}>
                  {t('QR VPA wallets & settlement to bank')}
                </Text>
              </View>
              <ThemedButton title={t('Add UPI')} icon="add-circle-outline" compact onPress={openAdd} />
            </View>

            <View style={[styles.kpiBox, { backgroundColor: tokens.emeraldBg, borderColor: tokens.emeraldBorder }]}>
              <Text style={[styles.kpiLabel, { color: tokens.emeraldText }]}>{t('Total UPI Balance')}</Text>
              <Text style={[styles.kpiVal, { color: tokens.emeraldText }]}>
                ₹{formatIndianCurrency(balances.summary.upiBalance)}
              </Text>
            </View>

            <LabeledInput
              value={search}
              onChangeText={setSearch}
              leftIcon="search-outline"
              placeholder={t('Search UPI handle, VPA ID, provider...')}
            />
            <HorizontalChips
              multiple
              allId="ALL"
              options={[
                { id: 'ALL', label: t('All Providers') },
                ...UPI_PROVIDERS.map((p) => ({ id: p, label: t(p) })),
              ]}
              selectedValues={providerFilter}
              onSelectValues={setProviderFilter}
            />
            <HorizontalChips
              multiple
              allId="ALL"
              options={[
                { id: 'ALL', label: t('All Status') },
                { id: 'ACTIVE', label: t('ACTIVE') },
                { id: 'INACTIVE', label: t('INACTIVE') },
              ]}
              selectedValues={statusFilter}
              onSelectValues={setStatusFilter}
            />
          </Card>
        }
        renderItem={({ item }) => (
          <View style={{ flex: 1, maxWidth: cardCols > 1 ? `${100 / cardCols}%` : '100%', minWidth: 0 }}>
            <Card style={[styles.rowCard, cardCols > 1 ? { height: '100%' } : undefined]}>
              <View style={styles.rowTop}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <View style={styles.badgeRow}>
                    <Text style={[styles.accName, { color: tokens.text }]}>{item.name}</Text>
                    <Badge label={t(item.upiProvider || 'UPI')} tone="purple" />
                  </View>
                  <Text style={[styles.metaText, { color: tokens.textSecondary }]}>{item.upiId || '-'}</Text>
                </View>
                <Text style={[styles.balText, { color: tokens.emeraldText }]}>
                  ₹{formatIndianCurrency(item.computedBalance)}
                </Text>
              </View>

              <View style={styles.actionRow}>
                <TouchableOpacity
                  onPress={() => openSettle(item)}
                  style={[styles.pillBtn, { backgroundColor: tokens.emeraldBg, borderColor: tokens.emeraldBorder }]}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.emeraldText }}>{t('Settle to Bank')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => onOpenUpiBook(item)}
                  style={[styles.pillBtn, { backgroundColor: tokens.blueBg, borderColor: tokens.blueBorder }]}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.blueText }}>{t('Ledger')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => openEdit(item)}
                  style={[styles.pillBtn, { backgroundColor: tokens.cardSecondary, borderColor: tokens.borderStrong }]}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.text }}>{t('Edit')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setDeletingAcc(item)}
                  style={[styles.pillBtn, { backgroundColor: tokens.roseBg, borderColor: tokens.roseBorder }]}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.roseText }}>{t('Del')}</Text>
                </TouchableOpacity>
              </View>
            </Card>
          </View>
        )}
        ListEmptyComponent={
          <EmptyState icon="qr-code-outline" title={t('No UPI accounts')} subtitle={t('Tap Add UPI to track QR handles')} />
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
            <ModalHeader title={editingAcc ? t('Edit UPI Account') : t('Add UPI Account')} onClose={() => setModalOpen(false)} />
            <KeyboardAwareScrollView contentContainerStyle={styles.modalBody}>
              <LabeledInput label={t('Display Label')} required placeholder={t('Counter PhonePe QR')} value={name} onChangeText={setName} />
              <LabeledInput label={t('UPI ID / VPA')} required autoCapitalize="none" placeholder={t('store@okicici')} value={upiId} onChangeText={setUpiId} />
              <View>
                <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>{t('Provider')}</Text>
                <HorizontalChips
                  options={UPI_PROVIDERS.map((p) => ({ id: p, label: p }))}
                  selected={upiProvider}
                  onSelect={setUpiProvider}
                />
              </View>
              <LabeledInput label={t('Opening Balance (₹)')} keyboardType="numeric" value={openingBalance} onChangeText={setOpeningBalance} />
              {balances.bankAccounts.length > 0 ? (
                <View>
                  <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>{t('Linked Bank')}</Text>
                  <HorizontalChips
                    options={[{ id: '', label: t('None') }, ...balances.bankAccounts.map((b) => ({ id: b.id, label: b.name }))]}
                    selected={linkedBankAccountId}
                    onSelect={setLinkedBankAccountId}
                  />
                </View>
              ) : null}
              <View style={styles.twoCol}>
                <ThemedButton title={t('Cancel')} variant="secondary" onPress={() => setModalOpen(false)} style={{ flex: 1 }} />
                <ThemedButton title={t('Save')} loading={saving} onPress={handleSave} style={{ flex: 1 }} />
              </View>
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      <Modal visible={Boolean(settleTarget)} transparent animationType="slide" onRequestClose={() => setSettleTarget(null)}>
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
            <ModalHeader title={t('Settle UPI to Bank')} subtitle={settleTarget?.upiId || ''} onClose={() => setSettleTarget(null)} />
            <KeyboardAwareScrollView contentContainerStyle={styles.modalBody}>
              <LabeledInput label={t('Settlement Amount (₹)')} required keyboardType="numeric" value={settleAmount} onChangeText={setSettleAmount} />
              <View>
                <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>{t('Destination Bank')}</Text>
                <HorizontalChips
                  options={balances.bankAccounts.length > 0 ? balances.bankAccounts.map((b) => ({ id: b.id, label: b.name })) : [{ id: '', label: t('Primary Bank') }]}
                  selected={settleBankId}
                  onSelect={setSettleBankId}
                />
              </View>
              <LabeledInput label={t('UTR / Reference')} value={settleRef} onChangeText={setSettleRef} />
              <View style={styles.twoCol}>
                <ThemedButton title={t('Cancel')} variant="secondary" onPress={() => setSettleTarget(null)} style={{ flex: 1 }} />
                <ThemedButton title={t('Settle')} variant="emerald" loading={settling} onPress={handleSettle} style={{ flex: 1 }} />
              </View>
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      <ConfirmDialog
        visible={Boolean(deletingAcc)}
        title={t('Delete UPI Account')}
        message={t('Delete "{{name}}"?', { name: deletingAcc?.name || '' })}
        confirmLabel={t('Delete')}
        confirmVariant="danger"
        loading={deleting}
        onCancel={() => setDeletingAcc(null)}
        onConfirm={handleDelete}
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
  kpiBox: { borderWidth: 1, borderRadius: 10, padding: 10 },
  kpiLabel: { fontSize: 10, fontWeight: '600' },
  kpiVal: { fontSize: 16, fontWeight: '800', marginTop: 2 },
  rowCard: { gap: 8 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  accName: { fontSize: 14, fontWeight: '800' },
  metaText: { fontSize: 11, marginTop: 2 },
  balText: { fontSize: 14, fontWeight: '800' },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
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
  twoCol: { flexDirection: 'row', gap: 8 },
});
