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
  JournalEntry,
  KhataEntry,
  AccountNote,
  LedgerAccount,
  Purchase,
  PurchasePayment,
  PurchaseReturn,
  SellReturn,
  AccountType,
} from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { formatIndianCurrency } from '../utils/formatters';
import {
  ACCOUNT_TYPES,
  buildAccountingLedger,
  computeTrialBalance,
} from '../utils/accountingAutomation';
import {
  Badge,
  Card,
  EmptyState,
  HorizontalChips,
  KeyboardAwareScrollView,
  KeyboardModalOverlay,
  LabeledInput,
  ModalHeader,
  ThemedButton,
} from '../components/UIPrimitives';
import { toggleMultiFilterValue } from '../utils/filterUtils';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';

export interface ChartOfAccountsScreenProps {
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
  onRefresh: () => Promise<void>;
  onOpenGeneralLedger?: (accountCode: string) => void;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const TYPE_TONE: Record<AccountType, 'emerald' | 'rose' | 'purple' | 'blue' | 'amber'> = {
  ASSET: 'emerald',
  LIABILITY: 'rose',
  EQUITY: 'purple',
  INCOME: 'blue',
  EXPENSE: 'amber',
};

export default function ChartOfAccountsScreen({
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
  onRefresh,
  onOpenGeneralLedger,
  onShowToast,
}: ChartOfAccountsScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const cardCols = r.colsFor(1, 2, 2);
  const [typeFilters, setTypeFilters] = useState<string[]>([]);
  const [nonZeroOnly, setNonZeroOnly] = useState(false);
  const [originFilter, setOriginFilter] = useState<'all' | 'system' | 'custom'>('all');
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<LedgerAccount | null>(null);
  const [saving, setSaving] = useState(false);

  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [accountType, setAccountType] = useState<AccountType>('EXPENSE');
  const [subGroup, setSubGroup] = useState('Indirect Expenses');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [description, setDescription] = useState('');

  const enriched = useMemo(() => {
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
    const tb = computeTrialBalance({ accounts: built.accounts, vouchers: built.vouchers, range: 'all' });
    const map = new Map<string, any>();
    tb.rows.forEach((r) => map.set(String(r.code), r));

    return built.accounts
      .map((acc) => {
        const row = map.get(String(acc.code));
        const totalDebit = row?.totalDebit || 0;
        const totalCredit = row?.totalCredit || 0;
        const isDr = acc.normalBalance === 'DEBIT' || ['ASSET', 'EXPENSE'].includes(acc.accountType);
        const bal = isDr ? totalDebit - totalCredit : totalCredit - totalDebit;
        const side: 'Dr' | 'Cr' = bal >= 0 ? (isDr ? 'Dr' : 'Cr') : (isDr ? 'Cr' : 'Dr');
        return {
          ...acc,
          totalDebit,
          totalCredit,
          currentBalance: Math.round(bal * 100) / 100,
          balanceSide: side,
        };
      })
      .sort((a, b) => a.code.localeCompare(b.code));
  }, [
    ledgerAccounts, journalEntries, accountNotes, financialAccounts,
    cashBankTxns, invoices, sellReturns, purchases, purchaseReturns,
    purchasePayments, expenses, khataEntries,
  ]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enriched.filter((a) => {
      if (typeFilters.length > 0 && !typeFilters.includes(a.accountType)) return false;
      if (nonZeroOnly && Math.abs(Number(a.currentBalance) || 0) <= 0.01) return false;
      if (originFilter === 'system' && !a.isSystem) return false;
      if (originFilter === 'custom' && a.isSystem) return false;
      if (!q) return true;
      return (
        a.code.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        (a.subGroup || '').toLowerCase().includes(q)
      );
    });
  }, [enriched, typeFilters, nonZeroOnly, originFilter, search]);

  const openCreate = () => {
    setEditing(null);
    setCode('');
    setName('');
    setAccountType(typeFilters.length === 1 ? (typeFilters[0] as AccountType) : 'EXPENSE');
    setSubGroup('General');
    setOpeningBalance('0');
    setDescription('');
    setModalOpen(true);
  };

  const openEdit = (acc: LedgerAccount) => {
    setEditing(acc);
    setCode(acc.code);
    setName(acc.name);
    setAccountType(acc.accountType);
    setSubGroup(acc.subGroup || 'General');
    setOpeningBalance(String(acc.openingBalance ?? 0));
    setDescription(acc.description || '');
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!code.trim() || !name.trim()) {
      onShowToast('error', t('Account code and name are required.'));
      return;
    }
    if (editing && isOptimisticRecord(editing)) {
      onShowToast('error', t('Could not save account.'));
      return;
    }

    const editingTarget = editing;
    const rawId = editingTarget ? getEntityId(editingTarget) : '';
    const persisted = Boolean(editingTarget && /^[0-9a-fA-F]{24}$/.test(rawId));
    const path = persisted ? `/api/chart-of-accounts/${rawId}` : '/api/chart-of-accounts';
    const payload = {
      code: code.trim().toUpperCase(),
      name: name.trim(),
      accountType,
      subGroup: subGroup.trim() || 'General',
      openingBalance: Number(openingBalance) || 0,
      description: description.trim(),
    };
    const tempAcc: LedgerAccount = persisted && editingTarget
      ? {
          ...editingTarget,
          ...payload,
          id: rawId,
          _id: editingTarget._id || rawId,
        }
      : {
          ...payload,
          id: createOptimisticId('coa'),
          normalBalance: accountType === 'ASSET' || accountType === 'EXPENSE' ? 'DEBIT' : 'CREDIT',
          status: 'ACTIVE',
        };

    setModalOpen(false);
    setSaving(false);
    onShowToast('success', persisted ? t('Account updated.') : t('Account created.'));

    void runOptimisticDomain({
      actions: [
        persisted
          ? {
              type: 'update',
              domain: 'ledgerAccounts',
              targetId: rawId,
              patch: tempAcc as unknown as Record<string, unknown>,
              resolveServerItem: (d: unknown) =>
                ((d as { account?: LedgerAccount; ledgerAccount?: LedgerAccount } | undefined)?.account ||
                  (d as { ledgerAccount?: LedgerAccount } | undefined)?.ledgerAccount),
            }
          : {
              type: 'create',
              domain: 'ledgerAccounts',
              tempItem: tempAcc as unknown as Record<string, unknown>,
              resolveServerItem: (d: unknown) =>
                ((d as { account?: LedgerAccount; ledgerAccount?: LedgerAccount } | undefined)?.account ||
                  (d as { ledgerAccount?: LedgerAccount } | undefined)?.ledgerAccount),
            },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; account?: LedgerAccount; ledgerAccount?: LedgerAccount; message?: string }>(
          path,
          {
            method: persisted ? 'PUT' : 'POST',
            silent: true,
            body: JSON.stringify(payload),
          }
        ),
      scope: 'accounting',
      errorMessage: t('Could not save account.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        onShowToast('error', msg || t('Network error.'));
      },
    });
  };

  return (
    <View style={[styles.container, { backgroundColor: tokens.bg }]}>
      <FlatList
        key={`coa-${cardCols}`}
        numColumns={cardCols}
        data={filtered}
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
                <View style={{ flex: 1, minWidth: 180 }}>
                  <Text style={[styles.title, { color: tokens.text }]}>{t('Chart of Accounts')}</Text>
                  <Text style={[styles.sub, { color: tokens.textMuted }]}>
                    {t('{{count}} double-entry accounts', { count: enriched.length })}
                  </Text>
                </View>
                <ThemedButton title={t('Add Account')} icon="add-circle-outline" compact onPress={openCreate} />
              </View>
            </Card>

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

            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              {[
                { id: 'all', label: t('All Accounts') },
                { id: 'system', label: t('System') },
                { id: 'custom', label: t('Custom') },
              ].map((o) => {
                const active = originFilter === o.id;
                return (
                  <TouchableOpacity
                    key={o.id}
                    onPress={() => setOriginFilter(o.id as 'all' | 'system' | 'custom')}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 9,
                      borderWidth: 1,
                      backgroundColor: active ? tokens.palette.accent : tokens.card,
                      borderColor: active ? tokens.palette.accent : tokens.border,
                    }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '600', color: active ? tokens.palette.accentFg : tokens.textSecondary }}>
                      {o.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
              <TouchableOpacity
                onPress={() => setNonZeroOnly((v) => !v)}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 6,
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

            <LabeledInput
              placeholder={t('Search account code or name...')}
              value={search}
              onChangeText={setSearch}
              leftIcon="search-outline"
            />
          </View>
        }
        renderItem={({ item }) => (
          <View style={{ flex: 1, maxWidth: cardCols > 1 ? `${100 / cardCols}%` : '100%', minWidth: 0 }}>
            <Card style={[styles.rowCard, cardCols > 1 ? { height: '100%' } : undefined]}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4, flexWrap: 'wrap' }}>
                    <Text style={[styles.code, { color: tokens.palette.accent }]}>{item.code}</Text>
                    <Badge label={item.accountType} tone={TYPE_TONE[item.accountType]} />
                    {item.isSystem ? <Badge label={t('System')} tone="neutral" /> : null}
                  </View>
                  <Text style={[styles.name, { color: tokens.text }]}>{item.name}</Text>
                  <Text style={[styles.sub, { color: tokens.textMuted }]}>{item.subGroup}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={[styles.balance, { color: tokens.text }]}>
                    {formatIndianCurrency(Math.abs(item.currentBalance))} {item.balanceSide}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
                    {onOpenGeneralLedger ? (
                      <TouchableOpacity onPress={() => onOpenGeneralLedger(item.code)}>
                        <Text style={{ color: tokens.palette.accent, fontSize: 12, fontWeight: '600' }}>{t('GL')}</Text>
                      </TouchableOpacity>
                    ) : null}
                    <TouchableOpacity onPress={() => openEdit(item)}>
                      <Text style={{ color: tokens.textMuted, fontSize: 12, fontWeight: '600' }}>{t('Edit')}</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            </Card>
          </View>
        )}
        ListEmptyComponent={
          filtered.length === 0 ? <EmptyState icon="book-outline" title={t('No accounts matched')} /> : undefined
        }
        contentContainerStyle={[
          { padding: 14, paddingBottom: 32, gap: 10 },
          centeredContentStyle(r),
          { paddingHorizontal: r.paddingX },
        ]}
        showsVerticalScrollIndicator={false}
      />

      <Modal visible={modalOpen} transparent animationType="slide" onRequestClose={() => setModalOpen(false)}>
        <KeyboardModalOverlay
          style={[
            styles.modalBackdrop,
            r.isTabletOrDesktop ? { justifyContent: 'center', alignItems: 'center', padding: 16 } : undefined,
          ]}
        >
          <Card
            style={[
              styles.modalSheet,
              r.isTabletOrDesktop ? [r.modalCardStyle(false), { borderRadius: 16 }] : undefined,
            ]}
          >
            <ModalHeader
              title={editing ? t('Edit Account {{code}}', { code: editing.code }) : t('New Ledger Account')}
              onClose={() => setModalOpen(false)}
            />
            <KeyboardAwareScrollView>
              <LabeledInput
                label={t('Account Code')}
                required
                editable={!editing}
                value={code}
                onChangeText={setCode}
                placeholder={t('e.g. 5050')}
              />
              <LabeledInput
                label={t('Account Name')}
                required
                value={name}
                onChangeText={setName}
                placeholder={t('e.g. Store Electricity')}
              />
              <Text style={[styles.chipLabel, { color: tokens.textMuted }]}>{t('Account Type')}</Text>
              <HorizontalChips
                options={ACCOUNT_TYPES.map((accType) => ({ id: accType, label: t(accType) }))}
                selected={accountType}
                onSelect={(v) => {
                  if (!editing?.isSystem) setAccountType(v as AccountType);
                }}
              />
              <LabeledInput
                label={t('Sub-Group')}
                value={subGroup}
                onChangeText={setSubGroup}
                placeholder={t('General')}
              />
              <LabeledInput
                label={t('Opening Balance (₹)')}
                value={openingBalance}
                onChangeText={setOpeningBalance}
                keyboardType="numeric"
              />
              <LabeledInput
                label={t('Description')}
                value={description}
                onChangeText={setDescription}
                placeholder={t('Optional details...')}
              />
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                <ThemedButton
                  title={t('Cancel')}
                  variant="secondary"
                  style={{ flex: 1 }}
                  onPress={() => setModalOpen(false)}
                />
                <ThemedButton
                  title={t('Save')}
                  loading={saving}
                  style={{ flex: 1 }}
                  onPress={handleSave}
                />
              </View>
            </KeyboardAwareScrollView>
          </Card>
        </KeyboardModalOverlay>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerBlock: { gap: 10, marginBottom: 12 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 16, fontWeight: '700' },
  sub: { fontSize: 12, marginTop: 2 },
  rowCard: { marginBottom: 10 },
  code: { fontSize: 12, fontWeight: '700' },
  name: { fontSize: 14, fontWeight: '600' },
  balance: { fontSize: 14, fontWeight: '700' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  modalSheet: { maxHeight: '88%', borderBottomLeftRadius: 0, borderBottomRightRadius: 0, paddingBottom: 24 },
  chipLabel: { fontSize: 12, fontWeight: '600', marginBottom: 6, marginTop: 4 },
});
