import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  RefreshControl,
  StyleSheet,
  Switch,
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
import { formatIndianCurrency } from '../utils/formatters';
import {
  BANK_ACCOUNT_TYPES,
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

export interface BankAccountsScreenProps {
  accounts: FinancialAccount[];
  cashBankTxns: CashBankTransaction[];
  invoices: Invoice[];
  sellReturns: SellReturn[];
  purchasePayments: PurchasePayment[];
  purchaseReturns: PurchaseReturn[];
  expenses: Expense[];
  khataEntries?: KhataEntry[];
  onRefresh: () => Promise<void>;
  onOpenBankBook: (acc: FinancialAccount) => void;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const EMPTY_FORM = {
  name: '',
  bankName: '',
  accountNumber: '',
  ifscCode: '',
  branchName: '',
  bankAccountType: 'CURRENT' as 'CURRENT' | 'SAVINGS' | 'OD' | 'CC',
  openingBalance: '',
  isDefault: false,
  status: 'ACTIVE' as 'ACTIVE' | 'INACTIVE',
};

export default function BankAccountsScreen({
  accounts,
  cashBankTxns,
  invoices,
  sellReturns,
  purchasePayments,
  purchaseReturns,
  expenses,
  khataEntries = [],
  onRefresh,
  onOpenBankBook,
  onShowToast,
}: BankAccountsScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);
  const [refreshing, setRefreshing] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAcc, setEditingAcc] = useState<FinancialAccount | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [saving, setSaving] = useState(false);

  const [deletingAcc, setDeletingAcc] = useState<FinancialAccount | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string[]>([]);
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

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (balances.bankAccounts || []).filter((acc) => {
      if (!matchesMultiFilter(typeFilter, acc.bankAccountType || 'CURRENT')) return false;
      if (!matchesMultiFilter(statusFilter, acc.status || 'ACTIVE')) return false;
      if (!q) return true;
      return (
        (acc.name || '').toLowerCase().includes(q) ||
        (acc.bankName || '').toLowerCase().includes(q) ||
        (acc.accountNumber || '').toLowerCase().includes(q) ||
        (acc.ifscCode || '').toLowerCase().includes(q)
      );
    });
  }, [balances.bankAccounts, search, typeFilter, statusFilter]);

  const openAdd = () => {
    setEditingAcc(null);
    setForm({ ...EMPTY_FORM, isDefault: balances.bankAccounts.length === 0 });
    setModalOpen(true);
  };

  const openEdit = (acc: FinancialAccount) => {
    setEditingAcc(acc);
    setForm({
      name: acc.name || '',
      bankName: acc.bankName || '',
      accountNumber: acc.accountNumber || '',
      ifscCode: acc.ifscCode || '',
      branchName: acc.branchName || '',
      bankAccountType: (acc.bankAccountType || 'CURRENT') as 'CURRENT' | 'SAVINGS' | 'OD' | 'CC',
      openingBalance: String(acc.openingBalance ?? ''),
      isDefault: Boolean(acc.isDefault),
      status: (acc.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE') as 'ACTIVE' | 'INACTIVE',
    });
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!form.name.trim()) {
      onShowToast('error', t('Account display name is required.'));
      return;
    }
    if (editingAcc && isOptimisticRecord(editingAcc)) {
      onShowToast('error', t('Could not save account.'));
      return;
    }

    const editingTarget = editingAcc;
    const id = editingTarget ? getEntityId(editingTarget) : '';
    const isEdit = Boolean(id);
    const payload = {
      ...form,
      accountType: 'BANK' as const,
      openingBalance: Number(form.openingBalance) || 0,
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
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

    const otherDefaultResetActions = payload.isDefault
      ? (accounts || [])
          .filter(
            (acc) =>
              String(acc?.accountType || '').toUpperCase() === 'BANK' &&
              acc.isDefault &&
              getEntityId(acc) !== id
          )
          .map((acc) => ({
            type: 'update' as const,
            domain: 'financialAccounts' as const,
            targetId: getEntityId(acc),
            patch: { isDefault: false },
          }))
      : [];

    setModalOpen(false);
    setSaving(false);
    onShowToast('success', isEdit ? t('Bank account updated.') : t('Bank account added.'));

    void runOptimisticDomain({
      actions: [
        ...otherDefaultResetActions,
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
      errorMessage: t('Could not save account.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Network error.'));
      },
    });
  };

  const handleSetDefault = (acc: FinancialAccount) => {
    const id = getEntityId(acc);
    if (!id || isOptimisticRecord(acc) || acc.isDefault || acc.status === 'INACTIVE') return;
    const otherDefaultResetActions = (accounts || [])
      .filter(
        (item) =>
          String(item?.accountType || '').toUpperCase() === 'BANK' &&
          item.isDefault &&
          getEntityId(item) !== id
      )
      .map((item) => ({
        type: 'update' as const,
        domain: 'financialAccounts' as const,
        targetId: getEntityId(item),
        patch: { isDefault: false },
      }));

    onShowToast('success', t('Default bank account updated.'));

    void runOptimisticDomain({
      actions: [
        ...otherDefaultResetActions,
        {
          type: 'update',
          domain: 'financialAccounts',
          targetId: id,
          patch: { isDefault: true },
          resolveServerItem: (d: unknown) =>
            (d as { account?: FinancialAccount } | undefined)?.account,
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; account?: FinancialAccount; message?: string }>(
          `/api/financial-accounts/${id}`,
          {
            method: 'PUT',
            silent: true,
            body: JSON.stringify({ isDefault: true }),
          }
        ),
      scope: 'cashBank',
      errorMessage: t('Could not save account.'),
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
        onShowToast('success', t('Bank account removed.'));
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
        key={`bankacc-${cardCols}`}
        numColumns={cardCols}
        data={filteredAccounts}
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
                <Text style={[styles.title, { color: tokens.text }]}>{t('Bank Accounts')}</Text>
                <Text style={[styles.subtitle, { color: tokens.textMuted }]}>
                  {t('Store bank balances, IFSC & NEFT/Card passbook')}
                </Text>
              </View>
              <ThemedButton title="Add" icon="add-circle-outline" compact onPress={openAdd} />
            </View>

            <View style={[styles.kpiRow, { flexWrap: 'wrap' }]}>
              <View style={[styles.kpiBox, { minWidth: 120, backgroundColor: tokens.blueBg, borderColor: tokens.blueBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.blueText }]}>{t('Bank Balance')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.blueText }]}>
                  ₹{formatIndianCurrency(balances.summary.bankBalance, 0)}
                </Text>
              </View>
              <View style={[styles.kpiBox, { minWidth: 120, backgroundColor: tokens.emeraldBg, borderColor: tokens.emeraldBorder }]}>
                <Text style={[styles.kpiLabel, { color: tokens.emeraldText }]}>{t('Total Liquidity')}</Text>
                <Text style={[styles.kpiVal, { color: tokens.emeraldText }]}>
                  ₹{formatIndianCurrency(balances.summary.totalLiquidity, 0)}
                </Text>
              </View>
            </View>

            <LabeledInput
              value={search}
              onChangeText={setSearch}
              leftIcon="search-outline"
              placeholder={t('Search bank name, account #, IFSC...')}
            />
            <HorizontalChips
              multiple
              allId="ALL"
              options={[
                { id: 'ALL', label: t('All Types') },
                ...BANK_ACCOUNT_TYPES.map((tp) => ({ id: tp, label: t(tp) })),
              ]}
              selectedValues={typeFilter}
              onSelectValues={setTypeFilter}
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
                    {item.isDefault ? <Badge label={t('DEFAULT')} tone="blue" /> : null}
                  </View>
                  <Text style={[styles.metaText, { color: tokens.textSecondary }]}>
                    {item.bankName || t('Bank')} • {t(item.bankAccountType || 'CURRENT')}
                  </Text>
                  <Text style={[styles.metaText, { color: tokens.textMuted }]}>
                    {t('A/c: {{account}}', { account: item.accountNumber || '-' })}
                    {item.ifscCode ? ` • ${t('IFSC: {{code}}', { code: item.ifscCode })}` : ''}
                  </Text>
                </View>
                <Text style={[styles.balText, { color: tokens.text }]}>
                  ₹{formatIndianCurrency(item.computedBalance)}
                </Text>
              </View>

              <View style={[styles.actionRow, { flexWrap: 'wrap' }]}>
                <TouchableOpacity
                  onPress={() => onOpenBankBook(item)}
                  style={[styles.pillBtn, { backgroundColor: tokens.blueBg, borderColor: tokens.blueBorder }]}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.blueText }}>{t('Bank Book')}</Text>
                </TouchableOpacity>
                {!item.isDefault && item.status !== 'INACTIVE' ? (
                  <TouchableOpacity
                    onPress={() => handleSetDefault(item)}
                    style={[styles.pillBtn, { backgroundColor: tokens.emeraldBg, borderColor: tokens.emeraldBorder }]}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.emeraldText }}>{t('Set Default')}</Text>
                  </TouchableOpacity>
                ) : null}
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
                  <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.roseText }}>{t('Delete')}</Text>
                </TouchableOpacity>
              </View>
            </Card>
          </View>
        )}
        ListEmptyComponent={
          <EmptyState
            icon="business-outline"
            title={t('No bank accounts')}
            subtitle={t('Tap Add to add a current or savings bank account')}
          />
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
            <ModalHeader title={editingAcc ? t('Edit Bank Account') : t('Add Bank Account')} onClose={() => setModalOpen(false)} />
            <KeyboardAwareScrollView contentContainerStyle={styles.modalBody}>
              <LabeledInput
                label={t('Display Name')}
                required
                placeholder={t('e.g. HDFC Main Current')}
                value={form.name}
                onChangeText={(v) => setForm((f) => ({ ...f, name: v }))}
              />
              <View style={styles.twoCol}>
                <LabeledInput
                  label={t('Bank Name')}
                  value={form.bankName}
                  onChangeText={(v) => setForm((f) => ({ ...f, bankName: v }))}
                  containerStyle={{ flex: 1 }}
                />
                <LabeledInput
                  label={t('Opening Balance (₹)')}
                  keyboardType="numeric"
                  value={form.openingBalance}
                  onChangeText={(v) => setForm((f) => ({ ...f, openingBalance: v }))}
                  containerStyle={{ flex: 1 }}
                />
              </View>
              <View>
                <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>{t('Account Type')}</Text>
                <HorizontalChips
                  options={BANK_ACCOUNT_TYPES.map((accType) => ({ id: accType, label: t(accType) }))}
                  selected={form.bankAccountType}
                  onSelect={(id) => setForm((f) => ({ ...f, bankAccountType: id as 'CURRENT' | 'SAVINGS' | 'OD' | 'CC' }))}
                />
              </View>
              <LabeledInput label={t('Account Number')} value={form.accountNumber} onChangeText={(v) => setForm((f) => ({ ...f, accountNumber: v }))} />
              <LabeledInput label={t('IFSC Code')} autoCapitalize="characters" value={form.ifscCode} onChangeText={(v) => setForm((f) => ({ ...f, ifscCode: v }))} />
              <LabeledInput label={t('Branch')} value={form.branchName} onChangeText={(v) => setForm((f) => ({ ...f, branchName: v }))} />
              <View>
                <Text style={[styles.sectionLabel, { color: tokens.textSecondary }]}>{t('Status')}</Text>
                <HorizontalChips
                  options={[
                    { id: 'ACTIVE', label: t('Active') },
                    { id: 'INACTIVE', label: t('Inactive') },
                  ]}
                  selected={form.status}
                  onSelect={(id) => setForm((f) => ({ ...f, status: id as 'ACTIVE' | 'INACTIVE' }))}
                />
              </View>
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => setForm((f) => ({ ...f, isDefault: !f.isDefault }))}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4, gap: 10 }}
              >
                <Text style={{ flex: 1, fontSize: 12, fontWeight: '600', color: tokens.text }}>
                  {t('Set as Default Bank Account (A4 Invoice & Card/NEFT)')}
                </Text>
                <Switch
                  value={form.isDefault}
                  onValueChange={(v) => setForm((f) => ({ ...f, isDefault: v }))}
                  trackColor={{ false: tokens.borderStrong, true: tokens.palette.accent }}
                />
              </TouchableOpacity>
              <View style={styles.twoCol}>
                <ThemedButton title={t('Cancel')} variant="secondary" onPress={() => setModalOpen(false)} style={{ flex: 1 }} />
                <ThemedButton title={t('Save')} loading={saving} onPress={handleSave} style={{ flex: 1 }} />
              </View>
            </KeyboardAwareScrollView>
          </View>
        </KeyboardModalOverlay>
      </Modal>

      <ConfirmDialog
        visible={Boolean(deletingAcc)}
        title={t('Delete Bank Account')}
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
  kpiRow: { flexDirection: 'row', gap: 8 },
  kpiBox: { flex: 1, borderWidth: 1, borderRadius: 10, padding: 8 },
  kpiLabel: { fontSize: 10, fontWeight: '600' },
  kpiVal: { fontSize: 14, fontWeight: '800', marginTop: 2 },
  rowCard: { gap: 8 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  accName: { fontSize: 14, fontWeight: '800' },
  metaText: { fontSize: 11, marginTop: 2 },
  balText: { fontSize: 14, fontWeight: '800' },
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
  twoCol: { flexDirection: 'row', gap: 8 },
});
