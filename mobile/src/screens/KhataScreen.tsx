import React, { useEffect, useMemo, useState } from 'react';
import { fetchAllPages } from '../utils/fetchAllPages';
import {
  FlatList,
  Modal,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { LuArrowLeft, LuPenLine, LuTrash2 } from 'react-icons/lu';
import { ReactIcon } from '../components/ReactIcon';
import { Customer, FinancialAccount, Invoice, KhataEntry, StoreSettings } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { formatDisplayDate, formatIndianCurrency, getTodayStr, paginate } from '../utils/formatters';
import { buildWhatsAppKhataStatementMessage, openWhatsAppChat } from '../utils/whatsapp';
import {
  buildKhataCsvFilename,
  buildKhataLedgerCsv,
  computeKhataLedgerStatement,
  formatKhataAccountOptionLabel,
  resolveKhataAccountSelection,
} from '../utils/khataAutomation';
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
import { SHORT_DATE_RANGE_PRESETS } from '../utils/filterUtils';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { SkeletonLedgerList } from '../components/Skeleton';

export interface KhataScreenProps {
  customers: Customer[];
  invoices?: Invoice[];
  financialAccounts?: FinancialAccount[];
  settings?: StoreSettings | null;
  onRefresh: () => Promise<void>;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export default function KhataScreen({
  customers,
  invoices = [],
  financialAccounts = [],
  settings,
  onRefresh,
  onShowToast,
}: KhataScreenProps) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const { tokens } = useTheme();
  const r = useResponsive();
  const isSplit = r.isTabletOrDesktop;
  const [searchQuery, setSearchQuery] = useState('');
  const [balanceFilters, setBalanceFilters] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  // Selected customer passbook
  const [selectedCust, setSelectedCust] = useState<Customer | null>(null);
  const [entries, setEntries] = useState<KhataEntry[]>([]);
  const [loadingEntries, setLoadingEntries] = useState(false);

  // Add / Edit Customer modal
  const [custModalOpen, setCustModalOpen] = useState(false);
  const [editingCust, setEditingCust] = useState<Customer | null>(null);
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cAddress, setCAddress] = useState('');
  const [cGstin, setCGstin] = useState('');
  const [cCreditLimit, setCCreditLimit] = useState('');
  const [cOpeningBal, setCOpeningBal] = useState('');
  const [cOpeningDate, setCOpeningDate] = useState(getTodayStr());
  const [savingCust, setSavingCust] = useState(false);

  // Transaction modal (Payment Credit or Debit)
  const [txType, setTxType] = useState<'CREDIT' | 'DEBIT' | null>(null);
  const [txAmt, setTxAmt] = useState('');
  const [txNote, setTxNote] = useState('');
  const [txMethod, setTxMethod] = useState('Cash');
  const [txAccountId, setTxAccountId] = useState('');
  const [txDate, setTxDate] = useState(getTodayStr());
  const [savingTx, setSavingTx] = useState(false);

  const txAccountSelection = useMemo(
    () => resolveKhataAccountSelection(financialAccounts, txMethod),
    [financialAccounts, txMethod]
  );

  useEffect(() => {
    if (!txType) return;
    if (txAccountSelection.accounts.length === 0) {
      if (txAccountId) setTxAccountId('');
      return;
    }
    const stillValid = txAccountSelection.accounts.some(
      (acc) => String(acc?.id || acc?._id || '') === String(txAccountId || '')
    );
    if (!stillValid && txAccountSelection.defaultAccountId) {
      setTxAccountId(txAccountSelection.defaultAccountId);
    }
  }, [txType, txAccountSelection, txAccountId]);

  const handleTxMethodChange = (nextMode: string) => {
    const nextSel = resolveKhataAccountSelection(financialAccounts, nextMode);
    setTxMethod(nextMode);
    setTxAccountId(nextSel.defaultAccountId || '');
  };

  // Passbook Filter & Pagination
  const [ledgerDateRange, setLedgerDateRange] = useState('all');
  const [ledgerCustomStart, setLedgerCustomStart] = useState('');
  const [ledgerCustomEnd, setLedgerCustomEnd] = useState('');
  const [ledgerTypeFilters, setLedgerTypeFilters] = useState<string[]>([]);
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [customerPage, setCustomerPage] = useState(1);
  const [passbookPage, setPassbookPage] = useState(1);

  const [deletingCustomer, setDeletingCustomer] = useState<Customer | null>(null);
  const [deletingEntry, setDeletingEntry] = useState<KhataEntry | null>(null);
  const [delBusy, setDelBusy] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return customers.filter((c) => {
      const bal = Number(c.balance) || 0;
      if (balanceFilters.length > 0) {
        const okBal = balanceFilters.some((st) => {
          if (st === 'due') return bal > 0.01;
          if (st === 'settled') return Math.abs(bal) <= 0.01;
          if (st === 'advance') return bal < -0.01;
          return false;
        });
        if (!okBal) return false;
      }
      if (!q) return true;
      return c.name?.toLowerCase().includes(q) || c.phone?.toLowerCase().includes(q);
    });
  }, [customers, searchQuery, balanceFilters]);

  const kpis = useMemo(() => {
    let receivable = 0;
    let advance = 0;
    customers.forEach((c) => {
      const b = Number(c.balance) || 0;
      if (b > 0) receivable += b;
      else if (b < 0) advance += Math.abs(b);
    });
    return { receivable, advance };
  }, [customers]);

  useEffect(() => {
    if (!selectedCust) return;
    const selectedId = selectedCust.id || selectedCust._id;
    const latest = customers.find((c) => (c.id || c._id) === selectedId);
    if (latest) {
      setSelectedCust(latest);
    }
  }, [customers]);

  const getCustomerPendingUdhaarInvoices = (cust?: Customer | null) => {
    if (!cust) return [];
    const cid = String(cust.id || cust._id || '');
    const cphone = String(cust.phone || '').replace(/[^0-9]/g, '').slice(-10);
    return (invoices || []).filter((inv) => {
      const due = Number(inv.dueAmount) || 0;
      if (due <= 0) return false;
      const icid = String(inv.customer?.id || '');
      const iphone = String(inv.customer?.phone || '').replace(/[^0-9]/g, '').slice(-10);
      return (cid && icid === cid) || (cphone && iphone && cphone === iphone);
    });
  };

  const statement = useMemo(
    () =>
      computeKhataLedgerStatement({
        entries,
        range: ledgerDateRange,
        customStartDate: ledgerCustomStart,
        customEndDate: ledgerCustomEnd,
        typeFilter: ledgerTypeFilters,
        search: ledgerSearch,
      }),
    [entries, ledgerDateRange, ledgerCustomStart, ledgerCustomEnd, ledgerTypeFilters, ledgerSearch]
  );

  const filteredEntries = statement.rows;

  const pagedCustomers = useMemo(
    () => paginate(filteredCustomers, customerPage, 10),
    [filteredCustomers, customerPage]
  );

  const pagedEntries = useMemo(
    () => paginate(filteredEntries, passbookPage, 10),
    [filteredEntries, passbookPage]
  );

  const openPassbook = async (cust: Customer) => {
    const custId = cust.id || cust._id;
    const prevId = selectedCust?.id || selectedCust?._id;
    if (prevId !== custId) {
      setEntries([]);
      setLedgerDateRange('all');
      setLedgerCustomStart('');
      setLedgerCustomEnd('');
      setLedgerTypeFilters([]);
      setLedgerSearch('');
      setPassbookPage(1);
    }
    setSelectedCust(cust);
    if (!custId) return;
    setLoadingEntries(true);
    try {
      const { res, data } = await fetchAllPages<{
        success?: boolean;
        customer?: Customer;
        history?: KhataEntry[];
        entries?: KhataEntry[];
        message?: string;
      }>(`/api/customers/${custId}/khata`, 'history');
      if (res.ok) {
        if (data.customer) setSelectedCust(data.customer);
        const list = Array.isArray(data.history)
          ? data.history
          : Array.isArray(data.entries)
          ? data.entries
          : [];
        setEntries(list);
      } else {
        onShowToast('error', data?.message || t('Failed to load Khata passbook.'));
      }
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('Failed to load Khata passbook.'));
    } finally {
      setLoadingEntries(false);
    }
  };

  const openAddCustomerModal = () => {
    setEditingCust(null);
    setCName('');
    setCPhone('');
    setCEmail('');
    setCAddress('');
    setCGstin('');
    setCCreditLimit('');
    setCOpeningBal('');
    setCOpeningDate(getTodayStr());
    setCustModalOpen(true);
  };

  const openEditCustomerModal = (cust: Customer) => {
    setEditingCust(cust);
    setCName(cust.name || '');
    setCPhone(cust.phone || '');
    setCEmail(cust.email || '');
    setCAddress(cust.address || '');
    setCGstin(cust.gstin || '');
    setCCreditLimit(Number(cust.creditLimit) > 0 ? String(cust.creditLimit) : '');
    setCOpeningBal('');
    setCOpeningDate(getTodayStr());
    setCustModalOpen(true);
  };

  const handleSaveCustomer = async () => {
    if (!cName.trim() || !cPhone.trim()) {
      onShowToast('error', t('Name and phone are required.'));
      return;
    }
    const isEditing = Boolean(editingCust);
    if (isEditing && editingCust && isOptimisticRecord(editingCust)) {
      onShowToast('error', t('Could not update customer.'));
      return;
    }

    const editingId = editingCust ? getEntityId(editingCust) : '';
    const endpoint = isEditing ? `/api/customers/${editingId}` : '/api/customers';
    const parsedLimit = Math.max(0, Number(cCreditLimit) || 0);
    const bodyPayload = isEditing
      ? {
          name: cName.trim(),
          phone: cPhone.trim(),
          email: cEmail.trim().toLowerCase(),
          address: cAddress.trim(),
          gstin: cGstin.trim().toUpperCase(),
          creditLimit: parsedLimit,
        }
      : {
          name: cName.trim(),
          phone: cPhone.trim(),
          email: cEmail.trim().toLowerCase(),
          address: cAddress.trim(),
          gstin: cGstin.trim().toUpperCase(),
          creditLimit: parsedLimit,
          openingBalance: Number(cOpeningBal) || 0,
          date: cOpeningDate || getTodayStr(),
        };

    const tempCustomer: Customer = isEditing && editingCust
      ? {
          ...editingCust,
          ...bodyPayload,
          id: editingId,
          _id: editingCust._id || editingId,
          updatedAt: new Date().toISOString(),
        }
      : {
          ...bodyPayload,
          id: createOptimisticId('cust'),
          balance: Number(cOpeningBal) || 0,
          lastTransactionDate: cOpeningDate || getTodayStr(),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
    const tempId = getEntityId(tempCustomer);

    setCustModalOpen(false);
    setEditingCust(null);
    setCName('');
    setCPhone('');
    setCEmail('');
    setCAddress('');
    setCGstin('');
    setCCreditLimit('');
    setCOpeningBal('');
    setCOpeningDate(getTodayStr());
    setSavingCust(false);

    if (isEditing && selectedCust && getEntityId(selectedCust) === tempId) {
      setSelectedCust(tempCustomer);
    }

    onShowToast(
      'success',
      isEditing
        ? t('Updated {{name}}', { name: tempCustomer.name })
        : t('Added {{name}}', { name: tempCustomer.name })
    );

    void runOptimisticDomain({
      actions: [
        isEditing
          ? {
              type: 'update',
              domain: 'customers',
              targetId: tempId,
              patch: tempCustomer as unknown as Record<string, unknown>,
              resolveServerItem: (d: unknown) => (d as { customer?: Customer } | undefined)?.customer,
            }
          : {
              type: 'create',
              domain: 'customers',
              tempItem: tempCustomer as unknown as Record<string, unknown>,
              resolveServerItem: (d: unknown) => (d as { customer?: Customer } | undefined)?.customer,
            },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; customer?: Customer; message?: string }>(endpoint, {
          method: isEditing ? 'PUT' : 'POST',
          silent: true,
          body: JSON.stringify(bodyPayload),
        }),
      scope: 'customers',
      errorMessage: isEditing ? t('Could not update customer.') : t('Could not add customer.'),
      silentGlobalError: true,
      onCommit: (data: unknown) => {
        const serverCust = (data as { customer?: Customer } | undefined)?.customer;
        if (
          isEditing &&
          serverCust &&
          selectedCust &&
          getEntityId(selectedCust) === getEntityId(serverCust)
        ) {
          setSelectedCust(serverCust);
        }
      },
      onRollback: (msg) => {
        onShowToast('error', msg || t('Failed to save customer.'));
      },
    });
  };

  const handleSubmitTx = async () => {
    if (!selectedCust || !txType) return;
    if (isOptimisticRecord(selectedCust)) {
      onShowToast('error', t('Transaction failed.'));
      return;
    }
    const custTarget = selectedCust;
    const custId = getEntityId(custTarget);
    const submittedType = txType;
    const amt = Number(txAmt) || 0;
    if (amt <= 0) {
      onShowToast('error', t('Enter a valid amount greater than 0.'));
      return;
    }

    const noteText =
      txNote.trim() ||
      (submittedType === 'CREDIT'
        ? t('Received via {{method}}', { method: t(txMethod) })
        : t('Manual Debit'));
    const entryDate = txDate || getTodayStr();
    const methodText = txMethod || 'Cash';
    const selectedChannel = txAccountSelection.channel;
    const selectedAcc =
      txAccountSelection.accounts.find(
        (acc) => String(acc?.id || acc?._id || '') === String(txAccountId || '')
      ) || txAccountSelection.defaultAccount;
    const submittedAccountId = selectedAcc
      ? String(selectedAcc.id || selectedAcc._id || '')
      : String(txAccountId || '');
    const submittedAccountName =
      selectedAcc?.name ||
      (selectedChannel === 'BANK'
        ? 'Primary Bank'
        : selectedChannel === 'UPI'
          ? 'Primary UPI'
          : 'Cash Drawer');
    const delta = submittedType === 'CREDIT' ? -amt : amt;
    const tempEntryId = createOptimisticId('khata');
    const tempEntry: KhataEntry = {
      id: tempEntryId,
      customerId: custId,
      type: submittedType,
      amount: amt,
      note: noteText,
      date: entryDate,
      paymentMode: methodText,
      accountId: submittedAccountId,
      accountName: submittedAccountName,
    };

    setTxType(null);
    setTxAmt('');
    setTxNote('');
    setTxMethod('Cash');
    setTxAccountId('');
    setTxDate(getTodayStr());
    setSavingTx(false);
    setEntries((prev) => [tempEntry, ...prev]);
    onShowToast('success', submittedType === 'CREDIT' ? t('Payment recorded!') : t('Debit added!'));

    const endpoint =
      submittedType === 'CREDIT'
        ? `/api/customers/${custId}/payment`
        : `/api/customers/${custId}/debit`;

    void runOptimisticDomain({
      actions: [
        {
          type: 'balanceDelta',
          domain: 'customers',
          targetId: custId,
          delta,
        },
      ],
      request: async () =>
        apiFetch<{ success?: boolean; customer?: Customer; message?: string }>(endpoint, {
          method: 'POST',
          silent: true,
          body: JSON.stringify({
            amount: amt,
            note: noteText,
            date: entryDate,
            paymentMode: methodText,
            paymentAccountId: submittedAccountId,
            paymentAccountName: submittedAccountName,
          }),
        }),
      scope: submittedType === 'CREDIT' ? 'khata' : 'customers',
      errorMessage: t('Transaction failed.'),
      silentGlobalError: true,
      onCommit: async (data: unknown) => {
        const serverCust = (data as { customer?: Customer } | undefined)?.customer;
        await openPassbook(serverCust || custTarget);
      },
      onRollback: (msg) => {
        setEntries((prev) => prev.filter((item) => getEntityId(item) !== tempEntryId));
        onShowToast('error', msg || t('Transaction failed.'));
      },
    });
  };

  const handleDeleteCustomer = async () => {
    if (!deletingCustomer) return;
    const target = deletingCustomer;
    const custId = target.id || target._id;
    setDelBusy(true);
    try {
      const { res, data } = await apiFetch<{ success?: boolean; message?: string }>(
        `/api/customers/${custId}`,
        { method: 'DELETE' }
      );
      if (!res.ok || !data.success) {
        setDeletingCustomer(null);
        onShowToast('error', data.message || t('Cannot delete customer.'));
        return;
      }
      setDeletingCustomer(null);
      setSelectedCust(null);
      setEntries([]);
      await onRefresh();
      onShowToast('success', t('Deleted {{name}}', { name: target.name }));
    } catch (err) {
      setDeletingCustomer(null);
      onShowToast('error', (err as Error)?.message || t('Cannot delete customer.'));
    } finally {
      setDelBusy(false);
    }
  };

  const handleDeleteEntry = async () => {
    if (!selectedCust || !deletingEntry) return;
    const custId = selectedCust.id || selectedCust._id;
    const entryId = deletingEntry.id || deletingEntry._id;
    setDelBusy(true);
    try {
      const { res, data } = await apiFetch<{
        success?: boolean;
        customer?: Customer;
        history?: KhataEntry[];
        entries?: KhataEntry[];
        message?: string;
      }>(`/api/customers/${custId}/khata/${entryId}`, {
        method: 'DELETE',
      });
      if (!res.ok || !data.success) {
        setDeletingEntry(null);
        onShowToast('error', data.message || t('Cannot delete entry.'));
        return;
      }
      setDeletingEntry(null);
      const updatedList = Array.isArray(data.history)
        ? data.history
        : Array.isArray(data.entries)
        ? data.entries
        : null;
      if (updatedList) {
        setEntries(updatedList);
      }
      await onRefresh();
      await openPassbook(data.customer || selectedCust);
      onShowToast('success', t('Entry deleted and balance recalculated.'));
    } catch (err) {
      setDeletingEntry(null);
      onShowToast('error', (err as Error)?.message || t('Cannot delete entry.'));
    } finally {
      setDelBusy(false);
    }
  };

  const sendPaymentReminder = () => {
    if (!selectedCust) return;
    const bal = Number(selectedCust.balance) || 0;
    const msg =
      bal > 0
        ? `Hi ${selectedCust.name}, your pending Khata balance is ₹${bal.toFixed(
            2
          )}. Kindly clear it at your earliest convenience. Thank you!`
        : `Hi ${selectedCust.name}, your current Khata ledger statement has been updated.`;
    openWhatsAppChat(selectedCust.phone, msg);
  };

  const handleWhatsAppStatement = () => {
    if (!selectedCust) return;
    const msg = buildWhatsAppKhataStatementMessage(selectedCust, statement.summary, settings);
    openWhatsAppChat(selectedCust.phone, msg);
  };

  const handleExportCsv = async () => {
    if (!selectedCust) return;
    setExportingCsv(true);
    try {
      const csv = buildKhataLedgerCsv(statement.rows);
      const filename = buildKhataCsvFilename(selectedCust.name);
      if (Platform.OS === 'web') {
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
        onShowToast('success', t('Downloaded {{name}}', { name: filename }));
        return;
      }

      const file = new File(Paths.cache, filename);
      await file.write(csv);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri, {
          mimeType: 'text/csv',
          dialogTitle: t('Export {{name}}', { name: filename }),
        });
      } else {
        onShowToast('info', t('Saved to {{uri}}', { uri: file.uri }));
      }
    } catch (err) {
      onShowToast('error', (err as Error)?.message || t('CSV export failed.'));
    } finally {
      setExportingCsv(false);
    }
  };

  const renderCustomerModal = () => (
    <Modal
      visible={custModalOpen}
      transparent
      animationType="fade"
      onRequestClose={() => {
        setCustModalOpen(false);
        setEditingCust(null);
      }}
    >
      <KeyboardModalOverlay style={styles.modalOverlay}>
        <View
          style={[
            styles.modalCard,
            r.modalCardStyle(false),
            { backgroundColor: tokens.card, borderColor: tokens.border },
          ]}
        >
          <ModalHeader
            title={editingCust ? t('Edit Customer Details') : t('New Khata Customer')}
            onClose={() => {
              setCustModalOpen(false);
              setEditingCust(null);
            }}
          />
          <KeyboardAwareScrollView bounces={false} contentContainerStyle={{ padding: 14, gap: 10 }}>
            <LabeledInput label={t('Name')} required value={cName} onChangeText={setCName} />
            <LabeledInput
              label={t('Phone')}
              required
              keyboardType="phone-pad"
              value={cPhone}
              onChangeText={setCPhone}
            />
            <LabeledInput
              label={t('Email (for Auto-Reminders)')}
              keyboardType="email-address"
              autoCapitalize="none"
              value={cEmail}
              onChangeText={setCEmail}
            />
            <LabeledInput label={t('Address')} value={cAddress} onChangeText={setCAddress} />
            <LabeledInput
              label={t('GSTIN (Optional)')}
              autoCapitalize="characters"
              value={cGstin}
              onChangeText={setCGstin}
            />
            <LabeledInput
              label={t('Credit Limit (₹)')}
              keyboardType="numeric"
              value={cCreditLimit}
              onChangeText={setCCreditLimit}
              placeholder={t('0 (No Limit)')}
            />
            {!editingCust && (
              <View style={{ flexDirection: r.isSmallPhone ? 'column' : 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <LabeledInput
                    label={t('Opening Balance (₹)')}
                    keyboardType="numeric"
                    value={cOpeningBal}
                    onChangeText={setCOpeningBal}
                    placeholder="0"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <DatePickerField
                    label={t('Opening Date')}
                    value={cOpeningDate}
                    onChange={setCOpeningDate}
                  />
                </View>
              </View>
            )}
            <ThemedButton
              title={editingCust ? t('Update Customer') : t('Save Customer')}
              variant="emerald"
              loading={savingCust}
              onPress={handleSaveCustomer}
            />
          </KeyboardAwareScrollView>
        </View>
      </KeyboardModalOverlay>
    </Modal>
  );

  const renderPassbookPane = (showBackButton: boolean) => {
    if (!selectedCust) {
      return (
        <View style={{ flex: 1, justifyContent: 'center', padding: 16 }}>
          <EmptyState
            icon="book-outline"
            title={t('Select a Customer')}
            subtitle={t('Choose any customer from the left list to inspect their passbook, reminders, and Udhaar entries')}
          />
        </View>
      );
    }
    const bal = Number(selectedCust.balance) || 0;
    return (
      <View style={{ flex: 1 }}>
        <View
          style={[
            styles.passbookTop,
            { backgroundColor: tokens.card, borderBottomColor: tokens.border },
          ]}
        >
          {showBackButton && (
            <TouchableOpacity
              onPress={() => {
                setSelectedCust(null);
                setEntries([]);
              }}
              style={styles.backRow}
            >
              <ReactIcon icon={LuArrowLeft} size={18} color={tokens.palette.accent} />
              <Text style={{ fontWeight: '700', color: tokens.palette.accent, fontSize: 13 }}>
                {t('All Contacts')}
              </Text>
            </TouchableOpacity>
          )}

          <View style={styles.rowBetween}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={[styles.custTitle, { color: tokens.text }]}>{selectedCust.name}</Text>
              <Text style={{ fontSize: 12, color: tokens.textMuted }}>
                {selectedCust.phone} {selectedCust.address ? `• ${selectedCust.address}` : ''}
              </Text>
              {selectedCust.gstin ? (
                <Text style={{ fontSize: 11, color: tokens.textMuted, marginTop: 2 }}>
                  {t('GSTIN: {{gstin}}', { gstin: selectedCust.gstin })}
                </Text>
              ) : null}
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={{ fontSize: 11, color: tokens.textMuted }}>{t('Net Balance')}</Text>
              <Text
                style={{
                  fontSize: 18,
                  fontWeight: '900',
                  color: bal > 0 ? tokens.roseText : tokens.emeraldText,
                }}
              >
                ₹{formatIndianCurrency(Math.abs(bal))} {bal > 0 ? t('Due') : bal < 0 ? t('Adv') : ''}
              </Text>
              {Number(selectedCust.creditLimit) > 0 ? (
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: '700',
                    color: bal > Number(selectedCust.creditLimit) ? tokens.roseText : tokens.amberText,
                    marginTop: 2,
                  }}
                >
                  {t('Limit: ₹{{limit}}', { limit: formatIndianCurrency(Number(selectedCust.creditLimit)) })}
                </Text>
              ) : null}
            </View>
          </View>

          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            <ThemedButton
              title={t('Got Payment')}
              variant="emerald"
              compact
              onPress={() => {
                const cashSel = resolveKhataAccountSelection(financialAccounts, 'Cash');
                setTxMethod('Cash');
                setTxAccountId(cashSel.defaultAccountId || '');
                setTxDate(getTodayStr());
                setTxType('CREDIT');
              }}
            />
            <ThemedButton
              title={t('Gave Udhaar')}
              variant="danger"
              compact
              onPress={() => {
                const cashSel = resolveKhataAccountSelection(financialAccounts, 'Cash');
                setTxMethod('Cash');
                setTxAccountId(cashSel.defaultAccountId || '');
                setTxDate(getTodayStr());
                setTxType('DEBIT');
              }}
            />
            <ThemedButton
              title={t('WA Reminder')}
              variant="secondary"
              icon="logo-whatsapp"
              compact
              onPress={sendPaymentReminder}
            />
            <ThemedButton
              title={t('WhatsApp Statement')}
              variant="emerald"
              icon="logo-whatsapp"
              compact
              disabled={loadingEntries}
              onPress={handleWhatsAppStatement}
            />
            <ThemedButton
              title={t('Export CSV')}
              variant="secondary"
              icon="download-outline"
              compact
              loading={exportingCsv}
              disabled={loadingEntries}
              onPress={handleExportCsv}
            />
            <ThemedButton
              title={t('Edit')}
              variant="secondary"
              icon="create-outline"
              compact
              onPress={() => openEditCustomerModal(selectedCust)}
            />
            <ThemedButton
              title={t('Delete')}
              variant="secondary"
              compact
              onPress={() => {
                const pending = getCustomerPendingUdhaarInvoices(selectedCust);
                if (pending.length > 0) {
                  onShowToast(
                    'error',
                    t('Cannot delete {{name}}: clear Udhaar invoices ({{invoices}}) first.', {
                      name: selectedCust.name,
                      invoices: pending.map((p) => p.invoiceNumber).join(', '),
                    })
                  );
                  return;
                }
                setDeletingCustomer(selectedCust);
              }}
            />
          </View>
        </View>

        <View style={{ paddingHorizontal: 12, paddingTop: 10, gap: 8 }}>
          <DateRangeFilterBar
            range={ledgerDateRange}
            onRangeChange={(v) => {
              setLedgerDateRange(v);
              setPassbookPage(1);
            }}
            customStartDate={ledgerCustomStart}
            onCustomStartChange={(v) => {
              setLedgerCustomStart(v);
              setPassbookPage(1);
            }}
            customEndDate={ledgerCustomEnd}
            onCustomEndChange={(v) => {
              setLedgerCustomEnd(v);
              setPassbookPage(1);
            }}
            presets={SHORT_DATE_RANGE_PRESETS}
          />
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <View style={{ flex: 1, minWidth: 135 }}>
              <MultiSelectFilterField
                label={t('Type')}
                allLabel={t('All Types')}
                selected={ledgerTypeFilters}
                onChange={(v) => {
                  setLedgerTypeFilters(v);
                  setPassbookPage(1);
                }}
                options={[
                  { id: 'DEBIT', label: t('Naame (Debit)') },
                  { id: 'CREDIT', label: t('Jama (Credit)') },
                ]}
              />
            </View>
            <View style={{ flex: 1, minWidth: 160 }}>
              <LabeledInput
                value={ledgerSearch}
                onChangeText={(txt) => {
                  setLedgerSearch(txt);
                  setPassbookPage(1);
                }}
                leftIcon="search-outline"
                placeholder={t('Search note or invoice ref...')}
              />
            </View>
          </View>
        </View>

        <FlatList
          data={loadingEntries ? [] : pagedEntries.slice}
          keyExtractor={(e, idx) => e.id || e._id || String(idx)}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ padding: 12, gap: 8 }}
          refreshControl={
            <RefreshControl
              refreshing={loadingEntries}
              onRefresh={() => openPassbook(selectedCust)}
            />
          }
          ListEmptyComponent={
            loadingEntries ? (
              <SkeletonLedgerList count={5} />
            ) : (
              <EmptyState
                icon="book-outline"
                title={t('No ledger entries yet')}
                subtitle={t('Use Got Payment or Gave Udhaar above to record entries')}
              />
            )
          }
          renderItem={({ item }) => {
            const isCredit = item.type === 'CREDIT';
            return (
              <Card style={{ gap: 6 }}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Badge
                      label={isCredit ? t('PAYMENT RECEIVED (CREDIT)') : t('UDHAAR GIVEN (DEBIT)')}
                      tone={isCredit ? 'emerald' : 'rose'}
                    />
                    <Text style={{ fontSize: 12.5, fontWeight: '600', color: tokens.text, marginTop: 4 }}>
                      {item.note || item.referenceInvoice || t('Ledger Transaction')}
                    </Text>
                    <Text style={{ fontSize: 11, color: tokens.textMuted }}>
                      {formatDisplayDate(item.date)}
                      {item.referenceInvoice ? ` • ${t('Ref: {{ref}}', { ref: item.referenceInvoice })}` : ''}
                    </Text>
                    {!item.referenceInvoice && (item.paymentMode || item.accountName) ? (
                      <Text
                        style={{
                          fontSize: 10.5,
                          fontWeight: '600',
                          color: isCredit ? tokens.emeraldText : tokens.roseText,
                          marginTop: 2,
                        }}
                      >
                        {item.paymentMode || 'Cash'}
                        {item.accountName ? ` • ${item.accountName}` : ''}
                      </Text>
                    ) : null}
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 6 }}>
                    <Text
                      style={{
                        fontSize: 15,
                        fontWeight: '800',
                        color: isCredit ? tokens.emeraldText : tokens.roseText,
                      }}
                    >
                      {isCredit ? '-' : '+'}₹{formatIndianCurrency(item.amount)}
                    </Text>
                    <Text style={{ fontSize: 11, fontWeight: '600', color: tokens.textSecondary }}>
                      {t('Bal')}: ₹{formatIndianCurrency(Math.abs(item.runningBalance || 0))}
                      {(item.runningBalance || 0) < -0.005 ? ` ${t('Cr')}` : ''}
                    </Text>
                    <TouchableOpacity onPress={() => setDeletingEntry(item)}>
                      <Text style={{ fontSize: 11, color: tokens.roseText, fontWeight: '600' }}>
                        {t('Delete')}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </Card>
            );
          }}
          ListFooterComponent={
            <PaginationBar
              currentPage={pagedEntries.safePage}
              totalItems={pagedEntries.totalItems}
              pageSize={10}
              onPageChange={setPassbookPage}
              label={t('entries')}
            />
          }
          showsVerticalScrollIndicator={false}
        />

        {/* Transaction Modal */}
        <Modal
          visible={Boolean(txType)}
          transparent
          animationType="fade"
          onRequestClose={() => setTxType(null)}
        >
          <KeyboardModalOverlay style={styles.modalOverlay}>
            <View
              style={[
                styles.modalCard,
                r.modalCardStyle(false),
                { backgroundColor: tokens.card, borderColor: tokens.border },
              ]}
            >
              <ModalHeader
                title={txType === 'CREDIT' ? t('Record Payment Received') : t('Add Debit / Udhaar')}
                subtitle={selectedCust.name}
                onClose={() => setTxType(null)}
              />
              <KeyboardAwareScrollView bounces={false} contentContainerStyle={{ padding: 14, gap: 10 }}>
                <LabeledInput
                  label={t('Amount (₹)')}
                  required
                  keyboardType="numeric"
                  value={txAmt}
                  onChangeText={setTxAmt}
                  placeholder="0.00"
                />
                <DatePickerField
                  label={t('Date')}
                  value={txDate}
                  onChange={setTxDate}
                />
                {txType && (
                  <>
                    <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.textSecondary }}>
                      {t('Payment Mode')}
                    </Text>
                    <HorizontalChips
                      options={[
                        { id: 'Cash', label: t('Cash') },
                        { id: 'Bank Transfer', label: t('Bank') },
                        { id: 'UPI', label: t('UPI') },
                        { id: 'Card', label: t('Card') },
                        { id: 'Cheque', label: t('Cheque') },
                      ]}
                      selected={txMethod}
                      onSelect={handleTxMethodChange}
                    />
                    {txAccountSelection.channel === 'CASH' ? (
                      <View
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 8,
                          borderRadius: 10,
                          borderWidth: 1,
                          borderColor: tokens.emeraldText + '40',
                          backgroundColor: tokens.emeraldText + '12',
                          flexDirection: 'row',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                        }}
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: tokens.emeraldText }}>
                          {t('Cash in Hand')} ({txType === 'DEBIT' ? '-' : '+'})
                        </Text>
                        <Text style={{ fontSize: 11.5, fontWeight: '600', color: tokens.text }}>
                          {txAccountSelection.defaultAccount?.name || t('Cash Drawer')}
                        </Text>
                      </View>
                    ) : (
                      <View style={{ gap: 6 }}>
                        <Text style={{ fontSize: 12, fontWeight: '600', color: tokens.textSecondary }}>
                          {txAccountSelection.channel === 'UPI' ? t('UPI Account') : t('Bank Account')}
                        </Text>
                        {txAccountSelection.accounts.length > 0 ? (
                          <HorizontalChips
                            options={txAccountSelection.accounts.map((acc) => {
                              const accId = String(acc.id || acc._id || '');
                              const fallbackLabel =
                                txAccountSelection.channel === 'UPI' ? t('Primary UPI') : t('Primary Bank');
                              const baseLabel = formatKhataAccountOptionLabel(
                                acc,
                                txAccountSelection.channel,
                                fallbackLabel
                              );
                              return {
                                id: accId,
                                label: acc.isDefault ? `${baseLabel} (${t('Default')})` : baseLabel,
                              };
                            })}
                            selected={txAccountId || txAccountSelection.defaultAccountId}
                            onSelect={setTxAccountId}
                          />
                        ) : (
                          <View
                            style={{
                              paddingHorizontal: 10,
                              paddingVertical: 8,
                              borderRadius: 10,
                              borderWidth: 1,
                              borderColor: tokens.border,
                              backgroundColor: tokens.cardSecondary,
                            }}
                          >
                            <Text style={{ fontSize: 11.5, fontWeight: '600', color: tokens.textSecondary }}>
                              {txAccountSelection.channel === 'UPI' ? t('Primary UPI') : t('Primary Bank')}
                            </Text>
                          </View>
                        )}
                      </View>
                    )}
                  </>
                )}
                <LabeledInput
                  label={t('Note / Reference')}
                  value={txNote}
                  onChangeText={setTxNote}
                  placeholder={t('Optional remark')}
                />
                <ThemedButton
                  title={txType === 'CREDIT' ? t('Save Payment') : t('Save Debit')}
                  variant={txType === 'CREDIT' ? 'emerald' : 'danger'}
                  loading={savingTx}
                  onPress={handleSubmitTx}
                />
              </KeyboardAwareScrollView>
            </View>
          </KeyboardModalOverlay>
        </Modal>

        <ConfirmDialog
          visible={Boolean(deletingEntry)}
          title={t('Delete Khata Entry?')}
          message={t('This removes the transaction and recalculates the customer balance.')}
          confirmLabel={t('Delete')}
          loading={delBusy}
          onCancel={() => setDeletingEntry(null)}
          onConfirm={handleDeleteEntry}
        />
      </View>
    );
  };

  const renderContactsPane = () => (
    <View style={{ flex: 1 }}>
      <View style={styles.top}>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <View style={[styles.kpiBox, { minWidth: 120, backgroundColor: tokens.card, borderColor: tokens.border }]}>
            <Text style={{ fontSize: 10.5, color: tokens.textMuted, fontWeight: '600' }}>
              {t('You Will Get (Udhaar)')}
            </Text>
            <Text style={{ fontSize: 15, fontWeight: '800', color: tokens.roseText }}>
              ₹{formatIndianCurrency(kpis.receivable, 0)}
            </Text>
          </View>
          <View style={[styles.kpiBox, { minWidth: 120, backgroundColor: tokens.card, borderColor: tokens.border }]}>
            <Text style={{ fontSize: 10.5, color: tokens.textMuted, fontWeight: '600' }}>
              {t('Advance / Credit')}
            </Text>
            <Text style={{ fontSize: 15, fontWeight: '800', color: tokens.emeraldText }}>
              ₹{formatIndianCurrency(kpis.advance, 0)}
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <View style={{ flex: 1, minWidth: 160 }}>
            <LabeledInput
              value={searchQuery}
              onChangeText={(q) => {
                setSearchQuery(q);
                setCustomerPage(1);
              }}
              leftIcon="search-outline"
              placeholder={t('Search contact or phone...')}
            />
          </View>
          <ThemedButton
            title={t('+ Customer')}
            compact
            onPress={openAddCustomerModal}
          />
        </View>
        <HorizontalChips
          multiple
          allId="all"
          options={[
            { id: 'all', label: t('All') },
            { id: 'due', label: t('Due') },
            { id: 'settled', label: t('Settled') },
            { id: 'advance', label: t('Advance') },
          ]}
          selectedValues={balanceFilters}
          onSelectValues={(next) => {
            setBalanceFilters(next);
            setCustomerPage(1);
          }}
        />
      </View>

      <FlatList
        data={pagedCustomers.slice}
        keyExtractor={(c, idx) => c.id || c._id || String(idx)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ padding: 12, paddingTop: 4, gap: 8 }}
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
        ListEmptyComponent={
          <EmptyState
            icon="people-outline"
            title={t('No Khata customers')}
            subtitle={t('Tap + Customer to start tracking Udhaar & payments')}
          />
        }
        renderItem={({ item }) => {
          const bal = Number(item.balance) || 0;
          const isSelected = Boolean(
            selectedCust && (selectedCust.id === item.id || selectedCust._id === item._id)
          );
          return (
            <TouchableOpacity activeOpacity={0.78} onPress={() => openPassbook(item)}>
              <Card
                style={[
                  { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
                  isSplit && isSelected
                    ? { borderColor: tokens.palette.accent, borderWidth: 1.5 }
                    : undefined,
                ]}
              >
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text style={{ fontSize: 14.5, fontWeight: '700', color: tokens.text }}>
                    {item.name}
                  </Text>
                  <Text style={{ fontSize: 12, color: tokens.textMuted, marginTop: 2 }}>
                    {item.phone}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text
                      style={{
                        fontSize: 15,
                        fontWeight: '800',
                        color:
                          bal > 0
                            ? tokens.roseText
                            : bal < 0
                            ? tokens.emeraldText
                            : tokens.textMuted,
                      }}
                    >
                      ₹{formatIndianCurrency(Math.abs(bal))}
                    </Text>
                    <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>
                      {bal > 0 ? t('Udhaar Due') : bal < 0 ? t('Advance') : t('Settled')}
                    </Text>
                    {Number(item.creditLimit) > 0 ? (
                      <Text
                        style={{
                          fontSize: 10,
                          fontWeight: '600',
                          color: bal > Number(item.creditLimit) ? tokens.roseText : tokens.amberText,
                        }}
                      >
                        {t('Limit')}: ₹{formatIndianCurrency(Number(item.creditLimit), 0)}
                      </Text>
                    ) : null}
                  </View>
                  <TouchableOpacity
                    hitSlop={8}
                    onPress={(e) => {
                      e.stopPropagation();
                      openEditCustomerModal(item);
                    }}
                    accessibilityLabel={t('Edit {{name}}', { name: item.name })}
                    style={[
                      styles.listEditBtn,
                      {
                        backgroundColor: tokens.cardSecondary,
                        borderColor: tokens.border,
                      },
                    ]}
                  >
                    <ReactIcon icon={LuPenLine} size={16} color={tokens.textMuted} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    hitSlop={8}
                    onPress={(e) => {
                      e.stopPropagation();
                      const pending = getCustomerPendingUdhaarInvoices(item);
                      if (pending.length > 0) {
                        onShowToast(
                          'error',
                          t('Cannot delete {{name}}: clear Udhaar invoices ({{invoices}}) first.', {
                            name: item.name,
                            invoices: pending.map((p) => p.invoiceNumber).join(', '),
                          })
                        );
                        return;
                      }
                      setDeletingCustomer(item);
                    }}
                    accessibilityLabel={t('Delete {{name}}', { name: item.name })}
                    style={[
                      styles.listEditBtn,
                      {
                        backgroundColor: tokens.cardSecondary,
                        borderColor: tokens.border,
                      },
                    ]}
                  >
                    <ReactIcon icon={LuTrash2} size={16} color={tokens.roseText} />
                  </TouchableOpacity>
                </View>
              </Card>
            </TouchableOpacity>
          );
        }}
        ListFooterComponent={
          <PaginationBar
            currentPage={pagedCustomers.safePage}
            totalItems={pagedCustomers.totalItems}
            pageSize={10}
            onPageChange={setCustomerPage}
            label={t('customers')}
          />
        }
        showsVerticalScrollIndicator={false}
      />
    </View>
  );

  if (isSplit) {
    return (
      <View style={[{ flex: 1, flexDirection: 'row', gap: 12 }, centeredContentStyle(r)]}>
        <View
          style={{
            flex: 4,
            minWidth: 280,
            maxWidth: 420,
            borderRightWidth: 1,
            borderRightColor: tokens.border,
          }}
        >
          {renderContactsPane()}
        </View>
        <View style={{ flex: 6, minWidth: 0 }}>
          {renderPassbookPane(false)}
        </View>
        {renderCustomerModal()}
        <ConfirmDialog
          visible={Boolean(deletingCustomer)}
          title={t('Delete Customer?')}
          message={t(
            'Delete {{name}}? Customers with active non-zero balances may be restricted by server.',
            { name: deletingCustomer?.name || '' }
          )}
          confirmLabel={t('Delete Customer')}
          loading={delBusy}
          onCancel={() => setDeletingCustomer(null)}
          onConfirm={handleDeleteCustomer}
        />
      </View>
    );
  }

  return (
    <View style={[{ flex: 1 }, centeredContentStyle(r)]}>
      {selectedCust ? renderPassbookPane(true) : renderContactsPane()}
      {renderCustomerModal()}
      <ConfirmDialog
        visible={Boolean(deletingCustomer)}
        title={t('Delete Customer?')}
        message={t(
          'Delete {{name}}? Customers with active non-zero balances may be restricted by server.',
          { name: deletingCustomer?.name || '' }
        )}
        confirmLabel={t('Delete Customer')}
        loading={delBusy}
        onCancel={() => setDeletingCustomer(null)}
        onConfirm={handleDeleteCustomer}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  top: { padding: 12, paddingBottom: 6, gap: 8 },
  kpiBox: { flex: 1, borderRadius: 10, borderWidth: 1, padding: 10, gap: 2 },
  passbookTop: { padding: 12, borderBottomWidth: 1, gap: 10 },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  custTitle: { fontSize: 17, fontWeight: '800' },
  listEditBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.58)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: { borderRadius: 16, borderWidth: 1, overflow: 'hidden', maxHeight: '100%', flexShrink: 1 },
});
