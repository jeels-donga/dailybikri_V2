import React, { useState, useEffect, useMemo, useRef } from 'react';
import { fetchAllPages } from '../utils/fetchAllPages';
import {
  LuUsers,
  LuPlus,
  LuSearch,
  LuPhone,
  LuArrowUpRight,
  LuArrowDownLeft,
  LuMessageSquare,
  LuDownload,
  LuCreditCard,
  LuX,
  LuCircleCheckBig,
  LuFileText,
  LuTrash2,
  LuPenLine,
  LuCalendar,
  LuBookOpen,
  LuLoaderCircle,
  LuBanknote,
  LuQrCode,
  LuBuilding2,
  LuChevronDown
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
import {
  SHORT_DATE_RANGE_PRESETS,
  toggleMultiFilterValue
} from '../../shared/filterUtils';
import {
  buildKhataCsvFilename,
  buildKhataLedgerCsv,
  computeKhataLedgerStatement,
  formatKhataAccountOptionLabel,
  resolveKhataAccountSelection
} from '../../shared/khataAutomation';
import {
  buildWhatsAppKhataStatementMessage,
  buildWhatsAppUrl
} from '../utils/whatsapp';
import MultiSelectFilter from './common/MultiSelectFilter';
import DateRangeFilterBar from './common/DateRangeFilterBar';
import { usePageHeader } from '../utils/pageHeader';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { SkeletonLedgerEntries } from './common/Skeleton';
import { apiClient, getApiData } from '../utils/apiClient';

export default function KhataScreen({ customers, invoices = [], financialAccounts = [], settings, onRefresh, token }) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  usePageHeader(
    'Customer & Khata ledger',
    'Credit ledger, partial payments and WhatsApp reminders'
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [balanceStatusFilters, setBalanceStatusFilters] = useState([]); // 'due' | 'settled' | 'advance'
  const [customerPage, setCustomerPage] = useState(1);
  const [ledgerPage, setLedgerPage] = useState(1);
  const [selectedCustomer, setSelectedCustomer] = useState(customers[0] || null);
  const [khataHistory, setKhataHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [isSavingCustomer, setIsSavingCustomer] = useState(false);
  const [isSavingPayment, setIsSavingPayment] = useState(false);
  const [isSavingDebit, setIsSavingDebit] = useState(false);
  const [deletingEntryId, setDeletingEntryId] = useState(null);
  const [deletingCustomerId, setDeletingCustomerId] = useState(null);
  const lastCustomerSyncSigRef = useRef('');

  const getCustomerId = (c) => String(c?.id || c?._id || '');
  const getCustomerSyncSig = (c) =>
    `${getCustomerId(c)}|${Number(c?.balance) || 0}|${c?.lastTransactionDate || ''}|${c?.updatedAt || ''}`;

  const getAuthHeaders = () => {
    const authToken = token || localStorage.getItem('ezo_token');
    return {
      'Content-Type': 'application/json',
      ...(authToken ? { 'Authorization': `Bearer ${authToken}` } : {})
    };
  };

  const fetchHistoryQuietly = async (cust) => {
    const custId = getCustomerId(cust);
    if (!custId) return;
    try {
      const { ok, data } = await fetchAllPages(`/api/customers/${custId}/khata`, 'history', {
        headers: getAuthHeaders()
      });
      if (ok && data.success) {
        setKhataHistory(data.history || []);
      }
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    if (!selectedCustomer && customers.length > 0) {
      loadHistory(customers[0]);
      return;
    }
    if (selectedCustomer) {
      const selectedId = getCustomerId(selectedCustomer);
      const updated = customers.find(c => getCustomerId(c) === selectedId);
      if (updated) {
        const nextSig = getCustomerSyncSig(updated);
        setSelectedCustomer(updated);
        if (lastCustomerSyncSigRef.current && lastCustomerSyncSigRef.current !== nextSig) {
          lastCustomerSyncSigRef.current = nextSig;
          fetchHistoryQuietly(updated);
        } else {
          lastCustomerSyncSigRef.current = nextSig;
        }
      } else if (customers.length > 0 && !loadingHistory) {
        loadHistory(customers[0]);
      } else if (customers.length === 0) {
        lastCustomerSyncSigRef.current = '';
        setSelectedCustomer(null);
        setKhataHistory([]);
      }
    }
  }, [customers]);
  
  const getTodayStr = () => new Date().toISOString().split('T')[0];

  // Modals
  const [isAddCustomerOpen, setIsAddCustomerOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [isPaymentOpen, setIsPaymentOpen] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentNote, setPaymentNote] = useState('');
  const [paymentDate, setPaymentDate] = useState(getTodayStr());
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [paymentAccountId, setPaymentAccountId] = useState('');

  const khataAccountSelection = useMemo(
    () => resolveKhataAccountSelection(financialAccounts, paymentMode),
    [financialAccounts, paymentMode]
  );

  useEffect(() => {
    if (!isPaymentOpen) return;
    if (khataAccountSelection.accounts.length === 0) {
      if (paymentAccountId) setPaymentAccountId('');
      return;
    }
    const stillValid = khataAccountSelection.accounts.some(
      (acc) => String(acc?.id || acc?._id || '') === String(paymentAccountId || '')
    );
    if (!stillValid && khataAccountSelection.defaultAccountId) {
      setPaymentAccountId(khataAccountSelection.defaultAccountId);
    }
  }, [isPaymentOpen, khataAccountSelection, paymentAccountId]);

  const handlePaymentModeChange = (nextMode) => {
    const nextSel = resolveKhataAccountSelection(financialAccounts, nextMode);
    setPaymentMode(nextMode);
    setPaymentAccountId(nextSel.defaultAccountId || '');
  };

  const openPaymentModal = () => {
    const cashSel = resolveKhataAccountSelection(financialAccounts, 'Cash');
    setPaymentMode('Cash');
    setPaymentAccountId(cashSel.defaultAccountId || '');
    setPaymentDate(getTodayStr());
    setIsPaymentOpen(true);
  };

  // Give Udhaar (Debit) Modal
  const [isDebitOpen, setIsDebitOpen] = useState(false);
  const [debitAmount, setDebitAmount] = useState('');
  const [debitNote, setDebitNote] = useState('');
  const [debitDate, setDebitDate] = useState(getTodayStr());
  const [debitMode, setDebitMode] = useState('Cash');
  const [debitAccountId, setDebitAccountId] = useState('');

  const debitAccountSelection = useMemo(
    () => resolveKhataAccountSelection(financialAccounts, debitMode),
    [financialAccounts, debitMode]
  );

  useEffect(() => {
    if (!isDebitOpen) return;
    if (debitAccountSelection.accounts.length === 0) {
      if (debitAccountId) setDebitAccountId('');
      return;
    }
    const stillValid = debitAccountSelection.accounts.some(
      (acc) => String(acc?.id || acc?._id || '') === String(debitAccountId || '')
    );
    if (!stillValid && debitAccountSelection.defaultAccountId) {
      setDebitAccountId(debitAccountSelection.defaultAccountId);
    }
  }, [isDebitOpen, debitAccountSelection, debitAccountId]);

  const handleDebitModeChange = (nextMode) => {
    const nextSel = resolveKhataAccountSelection(financialAccounts, nextMode);
    setDebitMode(nextMode);
    setDebitAccountId(nextSel.defaultAccountId || '');
  };

  const openDebitModal = () => {
    const cashSel = resolveKhataAccountSelection(financialAccounts, 'Cash');
    setDebitMode('Cash');
    setDebitAccountId(cashSel.defaultAccountId || '');
    setDebitDate(getTodayStr());
    setIsDebitOpen(true);
  };

  // Passbook ledger filters
  const [ledgerDateRange, setLedgerDateRange] = useState('all');
  const [ledgerCustomStartDate, setLedgerCustomStartDate] = useState('');
  const [ledgerCustomEndDate, setLedgerCustomEndDate] = useState('');
  const [ledgerTypeFilters, setLedgerTypeFilters] = useState([]); // 'DEBIT' | 'CREDIT'
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [mobileKhataView, setMobileKhataView] = useState('list'); // 'list' | 'passbook'

  // Add / Edit Customer Form State
  const [newCust, setNewCust] = useState({
    name: '',
    phone: '',
    email: '',
    gstin: '',
    address: '',
    creditLimit: '',
    openingBalance: '',
    date: getTodayStr()
  });

  const openAddCustomerModal = () => {
    setEditingCustomer(null);
    setNewCust({
      name: '',
      phone: '',
      email: '',
      gstin: '',
      address: '',
      creditLimit: '',
      openingBalance: '',
      date: getTodayStr()
    });
    setIsAddCustomerOpen(true);
  };

  const openEditCustomerModal = (cust, e) => {
    if (e) e.stopPropagation();
    if (!cust) return;
    setEditingCustomer(cust);
    setNewCust({
      name: cust.name || '',
      phone: cust.phone || '',
      email: cust.email || '',
      gstin: cust.gstin || '',
      address: cust.address || '',
      creditLimit: Number(cust.creditLimit) > 0 ? String(cust.creditLimit) : '',
      openingBalance: '',
      date: getTodayStr()
    });
    setIsAddCustomerOpen(true);
  };

  // Load Customer Khata Passbook
  const loadHistory = async (cust) => {
    const custId = getCustomerId(cust);
    if (!custId) return;
    lastCustomerSyncSigRef.current = getCustomerSyncSig(cust);
    setSelectedCustomer(cust);
    setMobileKhataView('passbook');
    setLoadingHistory(true);
    try {
      const { ok, data } = await fetchAllPages(`/api/customers/${custId}/khata`, 'history', {
        headers: getAuthHeaders()
      });
      if (ok && data.success) {
        setKhataHistory(data.history || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingHistory(false);
    }
  };

  // Add or Update Customer
  const handleSaveCustomer = async (e) => {
    e.preventDefault();
    const isEditing = Boolean(editingCustomer);
    if (isEditing && isOptimisticRecord(editingCustomer)) {
      alert(t('Error updating customer'));
      return;
    }

    const editingTarget = editingCustomer;
    const editingId = editingTarget ? getCustomerId(editingTarget) : '';
    const endpoint = isEditing ? `/api/customers/${editingId}` : '/api/customers';
    const parsedLimit = Math.max(0, Number(newCust.creditLimit) || 0);
    const payload = isEditing
      ? {
          name: newCust.name.trim(),
          phone: newCust.phone.trim(),
          email: (newCust.email || '').trim().toLowerCase(),
          gstin: newCust.gstin.trim().toUpperCase(),
          address: newCust.address.trim(),
          creditLimit: parsedLimit
        }
      : {
          ...newCust,
          creditLimit: parsedLimit,
          openingBalance: Number(newCust.openingBalance) || 0,
          date: newCust.date
        };

    const tempCustomer = isEditing
      ? {
          ...editingTarget,
          ...payload,
          id: editingId,
          _id: editingTarget._id || editingId,
          updatedAt: new Date().toISOString()
        }
      : {
          ...payload,
          id: createOptimisticId('cust'),
          balance: Number(payload.openingBalance) || 0,
          lastTransactionDate: payload.date || getTodayStr(),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
    const tempId = getCustomerId(tempCustomer);

    setIsAddCustomerOpen(false);
    setEditingCustomer(null);
    setNewCust({ name: '', phone: '', email: '', gstin: '', address: '', creditLimit: '', openingBalance: '', date: getTodayStr() });
    setIsSavingCustomer(false);

    if (isEditing) {
      if (getCustomerId(selectedCustomer) === tempId) {
        lastCustomerSyncSigRef.current = getCustomerSyncSig(tempCustomer);
        setSelectedCustomer(tempCustomer);
      }
    } else {
      lastCustomerSyncSigRef.current = getCustomerSyncSig(tempCustomer);
      setSelectedCustomer(tempCustomer);
      setMobileKhataView('passbook');
      setKhataHistory(
        Number(payload.openingBalance) > 0
          ? [
              {
                id: createOptimisticId('khata'),
                type: 'DEBIT',
                amount: Number(payload.openingBalance),
                note: t('Opening Balance'),
                date: payload.date || getTodayStr(),
                createdAt: new Date().toISOString()
              }
            ]
          : []
      );
    }

    void runOptimisticDomain({
      actions: [
        isEditing
          ? {
              type: 'update',
              domain: 'customers',
              targetId: tempId,
              patch: tempCustomer,
              resolveServerItem: (d) => d?.customer
            }
          : {
              type: 'create',
              domain: 'customers',
              tempItem: tempCustomer,
              resolveServerItem: (d) => d?.customer
            }
      ],
      request: async () => {
        const config = { headers: getAuthHeaders(), silent: true };
        const res = isEditing
          ? await apiClient.put(endpoint, payload, config)
          : await apiClient.post(endpoint, payload, config);
        return { res, data: getApiData(res) };
      },
      scope: 'customers',
      errorMessage: isEditing ? t('Error updating customer') : t('Error adding customer'),
      onCommit: async (data) => {
        if (data?.customer) {
          const cid = getCustomerId(data.customer);
          if (!isEditing || getCustomerId(selectedCustomer) === tempId || getCustomerId(selectedCustomer) === cid) {
            lastCustomerSyncSigRef.current = getCustomerSyncSig(data.customer);
            setSelectedCustomer(data.customer);
            if (!isEditing) {
              await loadHistory(data.customer);
            }
          }
        }
      },
      onRollback: () => {
        if (!isEditing && getCustomerId(selectedCustomer) === tempId) {
          const fallback = customers.find((c) => getCustomerId(c) !== tempId) || null;
          if (fallback) {
            void loadHistory(fallback);
          } else {
            lastCustomerSyncSigRef.current = '';
            setSelectedCustomer(null);
            setKhataHistory([]);
          }
        }
      }
    });
  };

  // Record Payment (Jama)
  const handleRecordPayment = async (e) => {
    e.preventDefault();
    if (!selectedCustomer || !paymentAmount) return;
    if (isOptimisticRecord(selectedCustomer)) {
      alert(t('Failed to connect to server'));
      return;
    }

    const custTarget = selectedCustomer;
    const custId = getCustomerId(custTarget);
    const amt = Number(paymentAmount);
    const note = paymentNote;
    const date = paymentDate;
    const selectedMode = paymentMode || 'Cash';
    const selectedAcc =
      khataAccountSelection.accounts.find(
        (acc) => String(acc?.id || acc?._id || '') === String(paymentAccountId || '')
      ) || khataAccountSelection.defaultAccount;
    const submittedAccountId = selectedAcc
      ? String(selectedAcc.id || selectedAcc._id || '')
      : String(paymentAccountId || '');
    const submittedAccountName =
      selectedAcc?.name ||
      (khataAccountSelection.channel === 'BANK'
        ? 'Primary Bank'
        : khataAccountSelection.channel === 'UPI'
          ? 'Primary UPI'
          : 'Cash Drawer');
    const entryId = createOptimisticId('khata');
    const tempEntry = {
      id: entryId,
      type: 'CREDIT',
      amount: amt,
      note,
      date,
      paymentMode: selectedMode,
      accountId: submittedAccountId,
      accountName: submittedAccountName,
      createdAt: new Date().toISOString()
    };
    const nextCust = {
      ...custTarget,
      balance: (Number(custTarget.balance) || 0) - amt
    };

    lastCustomerSyncSigRef.current = getCustomerSyncSig(nextCust);
    setSelectedCustomer(nextCust);
    setKhataHistory((prev) => [tempEntry, ...prev]);
    setIsPaymentOpen(false);
    setPaymentAmount('');
    setPaymentNote('');
    setPaymentDate(getTodayStr());
    setPaymentMode('Cash');
    setPaymentAccountId('');
    setIsSavingPayment(false);

    void runOptimisticDomain({
      actions: [
        {
          type: 'balanceDelta',
          domain: 'customers',
          targetId: custId,
          delta: -amt
        }
      ],
      request: async () => {
        const res = await apiClient.post(
          `/api/customers/${custId}/payment`,
          {
            amount: amt,
            note,
            date,
            paymentMode: selectedMode,
            paymentAccountId: submittedAccountId,
            paymentAccountName: submittedAccountName
          },
          { headers: getAuthHeaders(), silent: true }
        );
        return { res, data: getApiData(res) };
      },
      scope: 'khata',
      errorMessage: t('Failed to connect to server'),
      onCommit: async (data) => {
        const latestCust = data?.customer || nextCust;
        lastCustomerSyncSigRef.current = getCustomerSyncSig(latestCust);
        setSelectedCustomer(latestCust);
        await fetchHistoryQuietly(latestCust);
      },
      onRollback: () => {
        lastCustomerSyncSigRef.current = getCustomerSyncSig(custTarget);
        setSelectedCustomer(custTarget);
        setKhataHistory((prev) => prev.filter((item) => getEntityId(item) !== entryId));
      }
    });
  };

  // Record Udhaar (Naame)
  const handleRecordDebit = async (e) => {
    e.preventDefault();
    if (!selectedCustomer || !debitAmount) return;
    if (isOptimisticRecord(selectedCustomer)) {
      alert(t('Error adding udhaar'));
      return;
    }

    const custTarget = selectedCustomer;
    const custId = getCustomerId(custTarget);
    const amt = Number(debitAmount);
    const note = debitNote || 'Udhaar Diya (Naame Entry)';
    const date = debitDate;
    const selectedMode = debitMode || 'Cash';
    const selectedAcc =
      debitAccountSelection.accounts.find(
        (acc) => String(acc?.id || acc?._id || '') === String(debitAccountId || '')
      ) || debitAccountSelection.defaultAccount;
    const submittedAccountId = selectedAcc
      ? String(selectedAcc.id || selectedAcc._id || '')
      : String(debitAccountId || '');
    const submittedAccountName =
      selectedAcc?.name ||
      (debitAccountSelection.channel === 'BANK'
        ? 'Primary Bank'
        : debitAccountSelection.channel === 'UPI'
          ? 'Primary UPI'
          : 'Cash Drawer');
    const entryId = createOptimisticId('khata');
    const tempEntry = {
      id: entryId,
      type: 'DEBIT',
      amount: amt,
      note,
      date,
      paymentMode: selectedMode,
      accountId: submittedAccountId,
      accountName: submittedAccountName,
      createdAt: new Date().toISOString()
    };
    const nextCust = {
      ...custTarget,
      balance: (Number(custTarget.balance) || 0) + amt
    };

    lastCustomerSyncSigRef.current = getCustomerSyncSig(nextCust);
    setSelectedCustomer(nextCust);
    setKhataHistory((prev) => [tempEntry, ...prev]);
    setIsDebitOpen(false);
    setDebitAmount('');
    setDebitNote('');
    setDebitDate(getTodayStr());
    setDebitMode('Cash');
    setDebitAccountId('');
    setIsSavingDebit(false);

    void runOptimisticDomain({
      actions: [
        {
          type: 'balanceDelta',
          domain: 'customers',
          targetId: custId,
          delta: amt
        }
      ],
      request: async () => {
        const res = await apiClient.post(
          `/api/customers/${custId}/debit`,
          {
            amount: amt,
            note,
            date,
            paymentMode: selectedMode,
            accountId: submittedAccountId,
            accountName: submittedAccountName
          },
          { headers: getAuthHeaders(), silent: true }
        );
        return { res, data: getApiData(res) };
      },
      scope: 'customers',
      errorMessage: t('Error adding udhaar'),
      onCommit: async (data) => {
        const latestCust = data?.customer || nextCust;
        lastCustomerSyncSigRef.current = getCustomerSyncSig(latestCust);
        setSelectedCustomer(latestCust);
        await fetchHistoryQuietly(latestCust);
      },
      onRollback: () => {
        lastCustomerSyncSigRef.current = getCustomerSyncSig(custTarget);
        setSelectedCustomer(custTarget);
        setKhataHistory((prev) => prev.filter((item) => getEntityId(item) !== entryId));
      }
    });
  };

  // Helper to find linked Udhaar invoices in sales register
  const getCustomerUdhaarInvoices = (cust) => {
    if (!cust) return [];
    const custId = cust.id || cust._id;
    return (invoices || []).filter(inv => {
      const isUdhaar = inv.paymentMode === 'Udhaar' || inv.paymentMode === 'Credit' || (inv.dueAmount && inv.dueAmount > 0);
      const isSameCust = (inv.customer?.id && (inv.customer.id === custId || inv.customer.id === cust.id)) ||
        (inv.customer?.phone && cust.phone && inv.customer.phone === cust.phone) ||
        (inv.customer?.name && cust.name && inv.customer.name.trim().toLowerCase() === cust.name.trim().toLowerCase());
      return isUdhaar && isSameCust;
    });
  };

  // Delete a specific passbook ledger entry (Naame / Jama)
  const handleDeleteKhataEntry = async (entry, e) => {
    if (e) e.stopPropagation();
    if (!selectedCustomer || !entry) return;
    const entryId = entry.id || entry._id;

    // Protect invoice entries from being deleted from khata ledger directly
    if (entry.referenceInvoice) {
      alert(
        t("This entry belongs to invoice {{invoiceNumber}} in the Sales Register.\n\nPlease edit or delete that invoice from the 'Invoices' screen to remove this entry.", {
          invoiceNumber: entry.referenceInvoice
        })
      );
      return;
    }

    const isDebit = entry.type === 'DEBIT';
    const typeLabel = isDebit ? t('Naame (Udhaar)') : t('Jama (Payment)');

    const confirmDelete = window.confirm(
      t("Delete this passbook entry?\nType: {{type}}\nAmount: ₹{{amount}}\n\nThe customer's balance will be adjusted automatically.", {
        type: typeLabel,
        amount: entry.amount
      })
    );
    if (!confirmDelete) return;

    setDeletingEntryId(entryId);
    try {
      const res = await apiClient.delete(`/api/customers/${selectedCustomer.id || selectedCustomer._id}/khata/${entryId}`, {
        headers: getAuthHeaders()
      });
      const data = getApiData(res);
      if (data.success) {
        if (data.history) {
          setKhataHistory(data.history);
        } else {
          setKhataHistory(prev => prev.filter(item => (item.id || item._id) !== entryId));
        }
        if (data.customer) {
          lastCustomerSyncSigRef.current = getCustomerSyncSig(data.customer);
          setSelectedCustomer(data.customer);
        }
        if (onRefresh) await onRefresh();
      } else {
        alert(data.message || t('Error deleting passbook entry'));
      }
    } catch (err) {
      console.error(err);
      alert(t('Failed to delete passbook entry'));
    } finally {
      setDeletingEntryId(null);
    }
  };

  // Delete Customer
  const handleDeleteCustomer = async (cust, e) => {
    if (e) e.stopPropagation();
    const targetCust = cust || selectedCustomer;
    if (!targetCust) return;

    // Check if customer has Udhaar invoices in Invoices & sales register
    const linkedInvoices = getCustomerUdhaarInvoices(targetCust);
    if (linkedInvoices.length > 0) {
      const billNumbers = linkedInvoices.map(i => i.invoiceNumber).join(', ');
      alert(
        t("Cannot delete customer!\n\nUdhaar invoice(s) ({{bills}}) exist in the Invoices & Sales Register.\nThis customer and their passbook ledger cannot be deleted while Udhaar invoices remain.\n\nPlease settle or delete the invoice from the 'Invoices' screen first.", {
          bills: billNumbers
        })
      );
      return;
    }

    // Check if customer has pending balance
    if (targetCust.balance > 0) {
      alert(
        t('Cannot delete customer while ₹{{balance}} pending Udhaar balance remains.\nPlease settle the balance before deleting the passbook ledger.', {
          balance: targetCust.balance
        })
      );
      return;
    }

    const confirmDelete = window.confirm(
      t('Are you sure you want to delete "{{name}}"?', { name: targetCust.name })
    );
    if (!confirmDelete) return;

    const targetId = targetCust.id || targetCust._id;
    setDeletingCustomerId(targetId);
    try {
      const res = await apiClient.delete(`/api/customers/${targetId}`, {
        headers: getAuthHeaders()
      });
      const data = getApiData(res);
      if (data.success) {
        if (getCustomerId(selectedCustomer) === getCustomerId(targetCust)) {
          const remaining = customers.filter(c => getCustomerId(c) !== getCustomerId(targetCust));
          if (remaining.length > 0) {
            await loadHistory(remaining[0]);
          } else {
            lastCustomerSyncSigRef.current = '';
            setSelectedCustomer(null);
            setKhataHistory([]);
          }
        }
        if (onRefresh) await onRefresh();
      } else {
        alert(data.message || t('Error deleting customer'));
      }
    } catch (err) {
      console.error(err);
      alert(t('Failed to delete customer'));
    } finally {
      setDeletingCustomerId(null);
    }
  };

  // WhatsApp Reminder Link Generator
  const sendWhatsAppReminder = (customer) => {
    if (!customer) return;
    const text = `Namaste ${customer.name} ji,\nThis is a friendly payment reminder${settings?.storeName ? ` from *${settings.storeName}*` : ''}.\nYour pending balance is *₹${customer.balance}*.\n${settings?.upiVpa ? `Please pay via UPI to: *${settings.upiVpa}*.\n` : ''}Thank you!`;
    window.open(buildWhatsAppUrl(customer.phone, text), '_blank', 'noopener,noreferrer');
  };

  const statement = useMemo(() => {
    return computeKhataLedgerStatement({
      entries: khataHistory,
      range: ledgerDateRange,
      customStartDate: ledgerCustomStartDate,
      customEndDate: ledgerCustomEndDate,
      typeFilter: ledgerTypeFilters,
      search: ledgerSearch
    });
  }, [khataHistory, ledgerDateRange, ledgerCustomStartDate, ledgerCustomEndDate, ledgerTypeFilters, ledgerSearch]);

  const handleWhatsAppStatement = () => {
    if (!selectedCustomer) return;
    const msg = buildWhatsAppKhataStatementMessage(selectedCustomer, statement.summary, settings);
    window.open(buildWhatsAppUrl(selectedCustomer.phone, msg), '_blank', 'noopener,noreferrer');
  };

  const handleExportCsv = () => {
    if (!selectedCustomer) return;
    const csv = buildKhataLedgerCsv(statement.rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = buildKhataCsvFilename(selectedCustomer.name);
    a.click();
    URL.revokeObjectURL(url);
  };

  const filtered = customers.filter(c => {
    const bal = Number(c.balance) || 0;
    if (balanceStatusFilters.length > 0) {
      const okBal = balanceStatusFilters.some((st) => {
        if (st === 'due') return bal > 0.01;
        if (st === 'settled') return Math.abs(bal) <= 0.01;
        if (st === 'advance') return bal < -0.01;
        return false;
      });
      if (!okBal) return false;
    }
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    return (c.name || '').toLowerCase().includes(q) || (c.phone || '').includes(q);
  });

  useEffect(() => {
    setCustomerPage(1);
  }, [searchTerm, balanceStatusFilters]);

  useEffect(() => {
    setLedgerPage(1);
  }, [selectedCustomer?.id, ledgerDateRange, ledgerCustomStartDate, ledgerCustomEndDate, ledgerTypeFilters, ledgerSearch]);

  const pagedCustomers = paginate(filtered, customerPage, 10);
  const displayedHistory = statement.rows;
  const pagedHistory = paginate(displayedHistory, ledgerPage, 10);

  const totalOutstanding = customers.reduce((sum, c) => sum + (c.balance || 0), 0);

  return (
    <div className="flex flex-col gap-4">
      
      {/* Top Action Bar */}
      <div className="bg-white p-3 sm:p-3.5 rounded-xl border border-gray-200/80 shadow-2xs flex items-center justify-between gap-2.5 flex-wrap">
        <div className="bg-gray-50 border border-gray-200/80 px-3 py-1.5 rounded-lg text-xs">
          <span className="text-[11px] font-medium text-gray-500 block">
            {t('Market credit receivable')}
          </span>
          <span className="text-sm font-semibold font-mono tabular-nums text-rose-700">₹{totalOutstanding.toLocaleString('en-IN')}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          {selectedCustomer && (
            <>
              <button
                type="button"
                onClick={handleWhatsAppStatement}
                disabled={loadingHistory}
                className="px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 disabled:opacity-60 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <LuMessageSquare className="w-[18px] h-[18px]" />
                <span>{t('WhatsApp Statement')}</span>
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={loadingHistory}
                className="px-3 py-2 rounded-xl border border-gray-200 bg-white text-gray-700 theme-hover-item disabled:opacity-60 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <LuDownload className="w-[18px] h-[18px]" />
                <span>{t('Export CSV')}</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={openAddCustomerModal}
            className="bg-gray-900 hover:bg-gray-800 text-white font-medium text-xs py-2 px-3 rounded-lg flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
          >
            <LuPlus className="w-[18px] h-[18px]" />
            {t('Add customer')}
          </button>
        </div>
      </div>

      {/* Mobile View Switcher (< md) */}
      <div className="md:hidden flex items-center bg-gray-200/70 p-1 rounded-xl shrink-0 gap-1 select-none">
        <button
          type="button"
          onClick={() => setMobileKhataView('list')}
          className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            mobileKhataView === 'list'
              ? 'bg-white text-gray-900 shadow-xs'
              : 'text-gray-600 hover:text-gray-900'
          }`}
        >
          <LuUsers className="w-[18px] h-[18px]" />
          <span>{t('Customers ({{count}})', { count: customers.length })}</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileKhataView('passbook')}
          className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
            mobileKhataView === 'passbook'
              ? 'bg-white text-gray-900 shadow-xs'
              : 'text-gray-600 hover:text-gray-900'
          }`}
        >
          <LuBookOpen className="w-[18px] h-[18px]" />
          <span className="truncate">
            {selectedCustomer ? `${selectedCustomer.name}` : t('Passbook')}
          </span>
          {selectedCustomer && selectedCustomer.balance > 0 && (
            <span className="bg-rose-600 text-white text-[10px] px-1.5 py-0.2 rounded-full font-mono">
              ₹{selectedCustomer.balance}
            </span>
          )}
        </button>
      </div>

      {/* 2-Column Split on Tablet & Desktop (>= md): Customer List on Left, Passbook on Right */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
        
        {/* Left 5 Cols: Customers List */}
        <div className={`${mobileKhataView === 'passbook' ? 'hidden md:flex' : 'flex'} md:col-span-5 bg-white rounded-xl shadow-2xs border border-gray-200/80 p-3.5 flex-col h-[calc(100dvh-280px)] sm:h-[480px] md:h-[calc(100dvh-195px)] min-h-[280px]`}>
          
          {/* Search box & Balance Status filter */}
          <div className="space-y-2 mb-2.5">
            <div className="relative">
              <LuSearch className="w-[18px] h-[18px] absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={t('Search customers or mobile...')}
                className="w-full pl-8 pr-3 py-1.5 bg-gray-50/70 border border-gray-200 rounded-lg text-xs text-gray-900 placeholder:text-gray-400 focus:bg-white focus:border-gray-900 focus:ring-1 focus:ring-gray-900 transition-colors"
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {[
                { id: 'due', label: t('Due') },
                { id: 'settled', label: t('Settled') },
                { id: 'advance', label: t('Advance') }
              ].map((opt) => {
                const active = balanceStatusFilters.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setBalanceStatusFilters(prev => toggleMultiFilterValue(prev, opt.id))}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-medium border cursor-pointer ${
                      active ? 'bg-gray-900 text-white border-gray-900' : 'bg-gray-50 text-gray-600 border-gray-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* List */}
          <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
            {pagedCustomers.slice.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-gray-400 py-12 text-center">
                <LuUsers className="w-7 h-7 mb-1.5 text-gray-300" />
                <p className="text-xs font-medium text-gray-600">{t('No customers found')}</p>
                <p className="text-[11px] text-gray-400 mt-0.5">{t('Click "Add customer" to start tracking credits.')}</p>
              </div>
            ) : (
              pagedCustomers.slice.map(cust => {
                const isSelected = getCustomerId(selectedCustomer) === getCustomerId(cust);
                const hasBalance = cust.balance > 0;

                return (
                  <div
                    key={cust.id}
                    onClick={() => loadHistory(cust)}
                    className={`p-2.5 rounded-lg border transition-colors cursor-pointer flex items-center justify-between ${
                      isSelected
                        ? 'theme-card-selected shadow-2xs'
                        : 'bg-white border-gray-200/80 theme-card-interactive'
                    }`}
                  >
                    <div>
                      <h4 className="font-medium text-xs text-gray-900">{cust.name}</h4>
                      <p className="text-[11px] text-gray-500 flex items-center gap-1 mt-0.5 font-mono">
                        <LuPhone className="w-2.5 h-2.5 text-gray-400" />
                        {cust.phone}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <div className="text-right mr-0.5">
                        <span className={`text-xs font-semibold font-mono tabular-nums ${hasBalance ? 'text-rose-700' : 'text-gray-700'}`}>
                          ₹{cust.balance}
                        </span>
                        <span className="block text-[10px] text-gray-400">
                          {hasBalance ? t('Due') : t('Settled')}
                        </span>
                        {Number(cust.creditLimit) > 0 && (
                          <span className={`block text-[10px] font-mono ${Number(cust.balance || 0) > Number(cust.creditLimit) ? 'text-amber-700 font-semibold' : 'text-gray-400'}`}>
                            {t('Limit')}: ₹{cust.creditLimit}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => openEditCustomerModal(cust, e)}
                        className="p-1 rounded-md text-gray-400 hover:text-gray-900 hover:bg-gray-100 transition-colors cursor-pointer"
                        title={t('Edit {{name}}', { name: cust.name })}
                      >
                        <LuPenLine className="w-[18px] h-[18px]" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleDeleteCustomer(cust, e)}
                        disabled={deletingCustomerId === (cust.id || cust._id)}
                        className={`p-1 rounded-md transition-colors cursor-pointer ${
                          hasBalance || getCustomerUdhaarInvoices(cust).length > 0
                            ? 'text-gray-300 hover:text-amber-600 hover:bg-amber-50'
                            : 'text-gray-400 hover:text-rose-600 hover:bg-rose-50'
                        }`}
                        title={
                          hasBalance || getCustomerUdhaarInvoices(cust).length > 0
                            ? t('Udhaar invoice exists in Invoices & Sales Register (passbook ledger cannot be deleted)')
                            : t('Delete {{name}}', { name: cust.name })
                        }
                      >
                        {deletingCustomerId === (cust.id || cust._id) ? (
                          <LuLoaderCircle className="w-[18px] h-[18px] animate-spin text-rose-600" />
                        ) : (
                          <LuTrash2 className="w-[18px] h-[18px]" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <Pagination
            compact
            currentPage={pagedCustomers.safePage}
            totalItems={filtered.length}
            pageSize={10}
            onPageChange={setCustomerPage}
            label={t('customers')}
            className="mt-2 rounded-b-lg"
          />

        </div>

        {/* Right 7 Cols: Selected Customer Khata Details & Passbook */}
        <div className={`${mobileKhataView !== 'passbook' ? 'hidden md:flex' : 'flex'} md:col-span-7 bg-white rounded-xl shadow-2xs border border-gray-200/80 p-3.5 sm:p-4 flex-col h-[calc(100dvh-260px)] sm:h-[520px] md:h-[calc(100dvh-190px)] min-h-[280px]`}>
          {selectedCustomer ? (
            <>
              {/* Mobile Back to Customers bar */}
              <div className="md:hidden pb-2 mb-2 border-b border-gray-100 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setMobileKhataView('list')}
                  className="text-xs font-medium text-gray-600 hover:text-gray-900 bg-gray-100 hover:bg-gray-200 px-2.5 py-1 rounded-md flex items-center gap-1 cursor-pointer"
                >
                  {t('← All customers')}
                </button>
                <span className="text-[11px] text-gray-400 font-mono">
                  {t('{{count}} entries', { count: khataHistory.length })}
                </span>
              </div>

              {/* Customer Profile Card */}
              <div className="bg-gray-50/70 p-3 rounded-lg border border-gray-200/80 flex flex-wrap items-center justify-between gap-2.5 mb-3">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900">{selectedCustomer.name}</h3>
                  <p className="text-xs text-gray-500 font-mono mt-0.5">{t('Phone')}: {selectedCustomer.phone}</p>
                  {selectedCustomer.gstin && (
                    <p className="text-[11px] text-gray-500 font-mono mt-0.5">{t('GSTIN')}: {selectedCustomer.gstin}</p>
                  )}
                  {selectedCustomer.address && (
                    <p className="text-[11px] text-gray-400 mt-0.5">{selectedCustomer.address}</p>
                  )}
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {selectedCustomer.balance > 0 && (
                    <button
                      onClick={() => sendWhatsAppReminder(selectedCustomer)}
                      className="bg-white hover:bg-gray-50 text-emerald-700 border border-emerald-200 text-xs font-medium py-1.5 px-2.5 rounded-md flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                      title={t('Send WhatsApp payment reminder')}
                    >
                      <LuMessageSquare className="w-[18px] h-[18px]" />
                      {t('Reminder')}
                    </button>
                  )}

                  {/* Add Udhaar (Naame) Button */}
                  <button
                    onClick={openDebitModal}
                    className="bg-white hover:bg-gray-50 text-rose-700 border border-rose-200 text-xs font-medium py-1.5 px-2.5 rounded-md flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                  >
                    <LuArrowUpRight className="w-[18px] h-[18px]" />
                    {t('+ Add debit')}
                  </button>

                  {/* Record Jama (Payment) Button */}
                  <button
                    onClick={openPaymentModal}
                    className="bg-gray-900 hover:bg-gray-800 text-white text-xs font-medium py-1.5 px-2.5 rounded-md flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                  >
                    <LuCreditCard className="w-[18px] h-[18px]" />
                    {t('Record payment')}
                  </button>

                  {/* Edit Customer Button */}
                  <button
                    type="button"
                    onClick={(e) => openEditCustomerModal(selectedCustomer, e)}
                    className="bg-white hover:bg-gray-50 text-gray-700 border border-gray-200/80 text-xs font-medium py-1.5 px-2.5 rounded-md flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                    title={t('Edit customer details')}
                  >
                    <LuPenLine className="w-[18px] h-[18px]" />
                    {t('Edit')}
                  </button>

                  {/* Delete Customer Button */}
                  <button
                    type="button"
                    onClick={() => handleDeleteCustomer(selectedCustomer)}
                    disabled={deletingCustomerId === (selectedCustomer.id || selectedCustomer._id)}
                    className={`p-1.5 rounded-md transition-colors cursor-pointer border ${
                      selectedCustomer.balance > 0 || getCustomerUdhaarInvoices(selectedCustomer).length > 0
                        ? 'text-gray-300 border-gray-200/60 hover:text-amber-600 hover:bg-amber-50'
                        : 'text-gray-400 border-gray-200/80 hover:text-rose-600 hover:bg-rose-50'
                    }`}
                    title={
                      selectedCustomer.balance > 0 || getCustomerUdhaarInvoices(selectedCustomer).length > 0
                        ? t('Invoices & sales register me Udhaar bill maujood hai (Pura passbook ledger delete nahi ho sakta)')
                        : t('Delete Customer')
                    }
                  >
                    {deletingCustomerId === (selectedCustomer.id || selectedCustomer._id) ? (
                      <LuLoaderCircle className="w-[18px] h-[18px] animate-spin text-rose-600" />
                    ) : (
                      <LuTrash2 className="w-[18px] h-[18px]" />
                    )}
                  </button>
                </div>
              </div>

              {/* Outstanding Balance Banner */}
              <div className="bg-gray-900 text-white p-3 rounded-lg flex flex-wrap items-center justify-between gap-2 mb-3 border border-gray-800 shadow-2xs">
                <div>
                  <span className="text-[10px] text-gray-400 font-medium block">
                    {t('Pending balance')}
                  </span>
                  <span className="text-xl font-semibold font-mono tabular-nums text-amber-400">
                    ₹{selectedCustomer.balance}
                  </span>
                </div>
                {Number(selectedCustomer.creditLimit) > 0 ? (
                  <div className="text-right">
                    <span className="text-[10px] text-gray-400 font-medium block">
                      {t('Credit Limit: ₹{{limit}}', { limit: selectedCustomer.creditLimit })}
                    </span>
                    {(() => {
                      const rem = Math.max(0, Number(selectedCustomer.creditLimit) - Math.max(0, Number(selectedCustomer.balance) || 0));
                      const over = Math.max(0, (Number(selectedCustomer.balance) || 0) - Number(selectedCustomer.creditLimit));
                      return over > 0 ? (
                        <span className="text-xs font-semibold text-rose-400 font-mono">
                          {t('Exceeded by ₹{{amount}}', { amount: over.toFixed(2) })}
                        </span>
                      ) : (
                        <span className="text-xs font-medium text-emerald-400 font-mono">
                          {t('Available Credit: ₹{{amount}}', { amount: rem.toFixed(2) })}
                        </span>
                      );
                    })()}
                  </div>
                ) : (
                  <span className="text-xs text-gray-400">
                    {selectedCustomer.balance > 0 ? t('Customer balance due') : t('Account settled')}
                  </span>
                )}
              </div>

              {/* Transactions Passbook Ledger */}
              <div className="space-y-2 mb-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-medium text-gray-500">
                    {t('Passbook entries (Naame / Jama)')}
                  </h4>
                  <DateRangeFilterBar
                    range={ledgerDateRange}
                    onRangeChange={setLedgerDateRange}
                    customStartDate={ledgerCustomStartDate}
                    customEndDate={ledgerCustomEndDate}
                    onCustomStartChange={setLedgerCustomStartDate}
                    onCustomEndChange={setLedgerCustomEndDate}
                    presets={SHORT_DATE_RANGE_PRESETS}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <MultiSelectFilter
                    label={t('Type')}
                    allLabel={t('All Types')}
                    selected={ledgerTypeFilters}
                    onChange={setLedgerTypeFilters}
                    options={[
                      { value: 'DEBIT', label: t('Naame (Debit)') },
                      { value: 'CREDIT', label: t('Jama (Credit)') }
                    ]}
                  />
                  <div className="relative flex-1 min-w-[160px] max-w-xs">
                    <LuSearch className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={ledgerSearch}
                      onChange={(e) => setLedgerSearch(e.target.value)}
                      placeholder={t('Search note or invoice ref...')}
                      className="w-full pl-7 pr-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-[11px] text-slate-900 focus:outline-hidden focus:bg-white focus:border-slate-900"
                    />
                  </div>
                  {(ledgerDateRange !== 'all' || ledgerTypeFilters.length > 0 || ledgerSearch) && (
                    <button
                      type="button"
                      onClick={() => {
                        setLedgerDateRange('all');
                        setLedgerCustomStartDate('');
                        setLedgerCustomEndDate('');
                        setLedgerTypeFilters([]);
                        setLedgerSearch('');
                      }}
                      className="text-[10px] text-rose-600 hover:underline cursor-pointer"
                    >
                      {t('Clear')}
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto space-y-2 pr-1 border border-slate-100 rounded-xl p-2 bg-slate-50/50">
                {loadingHistory ? (
                  <SkeletonLedgerEntries count={5} />
                ) : pagedHistory.slice.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-slate-400 text-center py-12">
                    <LuFileText className="w-10 h-10 stroke-[1.2] mb-1 text-slate-300" />
                    <p className="text-xs">
                      {(ledgerDateRange !== 'all' || ledgerTypeFilters.length > 0 || ledgerSearch)
                        ? t('No transactions found for selected filters')
                        : t('No transactions recorded yet for this customer')}
                    </p>
                  </div>
                ) : (
                  pagedHistory.slice.map(entry => {
                    const isDebit = entry.type === 'DEBIT'; // Purchase on credit (Naame)
                    return (
                      <div 
                        key={entry.id || entry._id} 
                        className="bg-white p-2.5 sm:p-3 rounded-lg border border-slate-200 flex items-center justify-between gap-2 hover:border-slate-300 transition-colors group"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div className={`p-2 rounded-lg shrink-0 ${isDebit ? 'bg-red-50 text-red-600' : 'bg-emerald-50 text-emerald-600'}`}>
                            {isDebit ? <LuArrowUpRight className="w-[18px] h-[18px]" /> : <LuArrowDownLeft className="w-[18px] h-[18px]" />}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-800 truncate">
                              {entry.note || (isDebit ? 'Udhaar Diya (Naame)' : 'Payment Received (Jama)')}
                            </p>
                            <span className="text-[10px] text-slate-400 font-mono block truncate">
                              {new Date(entry.date).toLocaleString()}
                              {entry.referenceInvoice && ` • ${entry.referenceInvoice}`}
                            </span>
                            {!entry.referenceInvoice && (entry.paymentMode || entry.accountName) && (
                              <span
                                className={`inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded border text-[10px] font-medium ${
                                  isDebit
                                    ? 'bg-rose-50 text-rose-700 border-rose-200/70'
                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200/70'
                                }`}
                              >
                                {t(entry.paymentMode || 'Cash')}
                                {entry.accountName ? ` • ${entry.accountName}` : ''}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                          <div className="text-right">
                            <span className={`text-sm font-bold font-mono ${isDebit ? 'text-red-600' : 'text-emerald-600'}`}>
                              {isDebit ? `+₹${entry.amount}` : `-₹${entry.amount}`}
                            </span>
                            <span className="block text-[9px] uppercase font-bold text-slate-400">
                              {isDebit ? t('Naame (Udhaar)') : t('Jama (Payment)')}
                            </span>
                            <span className="block text-[10px] font-mono font-semibold text-slate-600">
                              {t('Bal')}: ₹{Math.abs(entry.runningBalance || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                              {(entry.runningBalance || 0) < -0.005 ? ` ${t('Cr')}` : ''}
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => handleDeleteKhataEntry(entry, e)}
                            disabled={deletingEntryId === (entry.id || entry._id)}
                            className="p-1.5 text-gray-400 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-60 rounded-md transition-colors cursor-pointer"
                            title={t('Delete this entry (Naame/Jama entry delete karein)')}
                          >
                            {deletingEntryId === (entry.id || entry._id) ? (
                              <LuLoaderCircle className="w-[18px] h-[18px] animate-spin text-rose-600" />
                            ) : (
                              <LuTrash2 className="w-[18px] h-[18px]" />
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <Pagination
                compact
                currentPage={pagedHistory.safePage}
                totalItems={displayedHistory.length}
                pageSize={10}
                onPageChange={setLedgerPage}
                label={t('entries')}
                className="mt-2 rounded-b-lg"
              />
            </>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-slate-400 text-center py-12">
              <LuUsers className="w-12 h-12 mb-2 text-slate-300" />
              <p className="text-sm font-semibold text-slate-700">{t('No Customer Selected')}</p>
              <p className="text-xs text-slate-400 mt-1 max-w-xs">
                {t('Select a customer from the left list or click "Add Customer" to view and manage their credit ledger.')}
              </p>
            </div>
          )}
        </div>

      </div>

      {/* Record Payment (Jama) Modal */}
      {isPaymentOpen && selectedCustomer && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full overflow-hidden my-auto max-h-[92dvh] flex flex-col animate-scaleIn">
            <div className="bg-slate-900 text-white px-4 sm:px-5 py-3.5 sm:py-4 flex items-center justify-between shrink-0">
              <h3 className="font-bold text-sm">{t('Record Jama (Payment)')}</h3>
              <button onClick={() => setIsPaymentOpen(false)} className="text-slate-400 hover:text-white">
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>

            <form onSubmit={handleRecordPayment} className="p-4 sm:p-5 space-y-3.5 overflow-y-auto">
              <div>
                <p className="text-xs text-slate-500">Customer: <b>{selectedCustomer.name}</b></p>
                <p className="text-xs text-red-600 font-mono">Current Udhaar: <b>₹{selectedCustomer.balance}</b></p>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-600 block mb-1">{t('Payment Date *')}</label>
                <div className="relative">
                  <LuCalendar className="w-[18px] h-[18px] absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    type="date"
                    required
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    className="w-full pl-8 pr-3 py-2 border border-slate-200 rounded-xl text-xs font-mono focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-600 block mb-1">{t('Amount Received (₹) *')}</label>
                <input
                  type="number"
                  required
                  min="1"
                  max={selectedCustomer.balance}
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(e.target.value)}
                  placeholder={t('e.g. 500')}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-base font-bold font-mono focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-600 block mb-1.5">{t('Payment Mode')}</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: 'Cash', label: t('Cash'), Icon: LuBanknote },
                    { id: 'Bank Transfer', label: t('Bank'), Icon: LuBuilding2 },
                    { id: 'UPI', label: t('UPI'), Icon: LuQrCode },
                    { id: 'Card', label: t('Card'), Icon: LuCreditCard },
                    { id: 'Cheque', label: t('Cheque'), Icon: LuFileText }
                  ].map(({ id, label, Icon }) => {
                    const active = paymentMode === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => handlePaymentModeChange(id)}
                        className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                          active
                            ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {khataAccountSelection.channel === 'CASH' ? (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200/80 text-xs">
                  <span className="font-semibold text-emerald-800">{t('Cash in Hand')} (+)</span>
                  <span className="text-emerald-700 font-medium truncate">
                    {khataAccountSelection.defaultAccount?.name || t('Cash Drawer')}
                  </span>
                </div>
              ) : (
                <div>
                  <label className="text-xs font-semibold text-slate-600 block mb-1">
                    {khataAccountSelection.channel === 'UPI' ? t('UPI Account') : t('Bank Account')}
                  </label>
                  <div className="relative">
                    <select
                      value={paymentAccountId}
                      onChange={(e) => setPaymentAccountId(e.target.value)}
                      className="w-full appearance-none pl-3 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                    >
                      {khataAccountSelection.accounts.length === 0 ? (
                        <option value="">
                          {khataAccountSelection.channel === 'UPI' ? t('Primary UPI') : t('Primary Bank')}
                        </option>
                      ) : (
                        khataAccountSelection.accounts.map((acc) => {
                          const accId = String(acc._id || acc.id || '');
                          const fallbackLabel =
                            khataAccountSelection.channel === 'UPI' ? t('Primary UPI') : t('Primary Bank');
                          const baseLabel = formatKhataAccountOptionLabel(
                            acc,
                            khataAccountSelection.channel,
                            fallbackLabel
                          );
                          return (
                            <option key={accId} value={accId}>
                              {acc.isDefault ? `${baseLabel} (${t('Default')})` : baseLabel}
                            </option>
                          );
                        })
                      )}
                    </select>
                    <LuChevronDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                  </div>
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-slate-600 block mb-1">{t('Note / Reference')}</label>
                <input
                  type="text"
                  value={paymentNote}
                  onChange={(e) => setPaymentNote(e.target.value)}
                  placeholder={t('e.g. Cash / GPay payment received')}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsPaymentOpen(false)}
                  className="px-3 py-1.5 border border-slate-200 text-slate-600 rounded-lg text-xs cursor-pointer"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isSavingPayment}
                  className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-75 text-white rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5"
                >
                  {isSavingPayment && <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" />}
                  <span>{isSavingPayment ? t('Saving payment...') : t('Save Payment')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Give Udhaar (Debit / Naame) Modal */}
      {isDebitOpen && selectedCustomer && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full overflow-hidden my-auto max-h-[92dvh] flex flex-col animate-scaleIn">
            <div className="bg-red-950 text-white px-4 sm:px-5 py-3.5 sm:py-4 flex items-center justify-between shrink-0">
              <h3 className="font-bold text-sm flex items-center gap-1.5 text-red-100">
                <LuArrowUpRight className="w-[18px] h-[18px] text-red-400" />
                {t('Add Udhaar (Naame Entry)')}
              </h3>
              <button onClick={() => setIsDebitOpen(false)} className="text-slate-400 hover:text-white cursor-pointer">
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>

            <form onSubmit={handleRecordDebit} className="p-4 sm:p-5 space-y-3.5 overflow-y-auto">
              <div>
                <p className="text-xs text-slate-500">Customer: <b>{selectedCustomer.name}</b></p>
                <p className="text-xs text-slate-700 font-mono mt-0.5">
                  Abhi ka Udhaar: <b className="text-red-600">₹{selectedCustomer.balance}</b>
                </p>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-600 block mb-1">{t('Udhaar Date *')}</label>
                <div className="relative">
                  <LuCalendar className="w-[18px] h-[18px] absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    type="date"
                    required
                    value={debitDate}
                    onChange={(e) => setDebitDate(e.target.value)}
                    className="w-full pl-8 pr-3 py-2 border border-slate-200 rounded-xl text-xs font-mono focus:ring-2 focus:ring-red-500 focus:outline-hidden"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-600 block mb-1">{t('Udhaar Amount (₹) *')}</label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold">₹</span>
                  <input
                    type="number"
                    required
                    min="1"
                    step="any"
                    value={debitAmount}
                    onChange={(e) => setDebitAmount(e.target.value)}
                    placeholder={t('e.g. 500')}
                    className="w-full pl-7 pr-3 py-2 border border-slate-200 rounded-xl text-base font-bold font-mono focus:ring-2 focus:ring-red-500 focus:outline-hidden"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-600 block mb-1.5">{t('Payment Mode')}</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: 'Cash', label: t('Cash'), Icon: LuBanknote },
                    { id: 'Bank Transfer', label: t('Bank'), Icon: LuBuilding2 },
                    { id: 'UPI', label: t('UPI'), Icon: LuQrCode },
                    { id: 'Card', label: t('Card'), Icon: LuCreditCard },
                    { id: 'Cheque', label: t('Cheque'), Icon: LuFileText }
                  ].map(({ id, label, Icon }) => {
                    const active = debitMode === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => handleDebitModeChange(id)}
                        className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                          active
                            ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {debitAccountSelection.channel === 'CASH' ? (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-rose-50 border border-rose-200/80 text-xs">
                  <span className="font-semibold text-rose-800">{t('Cash in Hand')} (-)</span>
                  <span className="text-rose-700 font-medium truncate">
                    {debitAccountSelection.defaultAccount?.name || t('Cash Drawer')}
                  </span>
                </div>
              ) : (
                <div>
                  <label className="text-xs font-semibold text-slate-600 block mb-1">
                    {debitAccountSelection.channel === 'UPI' ? t('UPI Account') : t('Bank Account')}
                  </label>
                  <div className="relative">
                    <select
                      value={debitAccountId}
                      onChange={(e) => setDebitAccountId(e.target.value)}
                      className="w-full appearance-none pl-3 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:ring-2 focus:ring-red-500 focus:outline-hidden"
                    >
                      {debitAccountSelection.accounts.length === 0 ? (
                        <option value="">
                          {debitAccountSelection.channel === 'UPI' ? t('Primary UPI') : t('Primary Bank')}
                        </option>
                      ) : (
                        debitAccountSelection.accounts.map((acc) => {
                          const accId = String(acc._id || acc.id || '');
                          const fallbackLabel =
                            debitAccountSelection.channel === 'UPI' ? t('Primary UPI') : t('Primary Bank');
                          const baseLabel = formatKhataAccountOptionLabel(
                            acc,
                            debitAccountSelection.channel,
                            fallbackLabel
                          );
                          return (
                            <option key={accId} value={accId}>
                              {acc.isDefault ? `${baseLabel} (${t('Default')})` : baseLabel}
                            </option>
                          );
                        })
                      )}
                    </select>
                    <LuChevronDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
                  </div>
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-slate-600 block mb-1">{t('Reason / Note')}</label>
                <input
                  type="text"
                  value={debitNote}
                  onChange={(e) => setDebitNote(e.target.value)}
                  placeholder={t('e.g. Purana Baki / Items taken on credit')}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-red-500 focus:outline-hidden"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsDebitOpen(false)}
                  className="px-3 py-1.5 border border-slate-200 text-slate-600 rounded-lg text-xs cursor-pointer"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isSavingDebit}
                  className="px-4 py-1.5 bg-red-600 hover:bg-red-700 disabled:opacity-75 text-white rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5"
                >
                  {isSavingDebit && <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" />}
                  <span>{isSavingDebit ? t('Saving udhaar...') : t('Save Udhaar')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Customer Modal */}
      {isAddCustomerOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-xl max-w-sm w-full overflow-hidden my-auto max-h-[92dvh] flex flex-col animate-scaleIn">
            <div className="bg-slate-900 text-white px-4 sm:px-5 py-3.5 sm:py-4 flex items-center justify-between shrink-0">
              <h3 className="font-bold text-sm">
                {editingCustomer ? t('Edit Customer Details') : t('Add New Customer')}
              </h3>
              <button
                onClick={() => {
                  setIsAddCustomerOpen(false);
                  setEditingCustomer(null);
                }}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>

            <form onSubmit={handleSaveCustomer} className="p-4 sm:p-5 space-y-3 overflow-y-auto">
              <div>
                <label className="text-xs font-semibold text-slate-600 block mb-1">{t('Customer Name *')}</label>
                <input
                  type="text"
                  required
                  value={newCust.name}
                  onChange={(e) => setNewCust({ ...newCust, name: e.target.value })}
                  placeholder={t('e.g. Anand Sharma')}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-600 block mb-1">{t('Mobile Number *')}</label>
                <input
                  type="text"
                  required
                  value={newCust.phone}
                  onChange={(e) => setNewCust({ ...newCust, phone: e.target.value })}
                  placeholder={t('10 digit mobile')}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-600 block mb-1">{t('Email (for Auto-Reminders)')}</label>
                <input
                  type="email"
                  value={newCust.email || ''}
                  onChange={(e) => setNewCust({ ...newCust, email: e.target.value })}
                  placeholder={t('accounts@buyer.com')}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-600 block mb-1">{t('GSTIN (Optional)')}</label>
                <input
                  type="text"
                  value={newCust.gstin}
                  onChange={(e) => setNewCust({ ...newCust, gstin: e.target.value })}
                  placeholder={t('e.g. 24AAAAA0000A1Z5')}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono uppercase focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-600 block mb-1">{t('Address')}</label>
                <input
                  type="text"
                  value={newCust.address}
                  onChange={(e) => setNewCust({ ...newCust, address: e.target.value })}
                  placeholder={t('Locality / Shop address')}
                  className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-600 block mb-1">
                  {t('Credit Limit (₹)')}
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold">₹</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={newCust.creditLimit}
                    onChange={(e) => setNewCust({ ...newCust, creditLimit: e.target.value })}
                    placeholder={t('0 (No Limit)')}
                    className="w-full pl-7 pr-3 py-2 border border-slate-200 rounded-xl text-xs font-mono font-bold focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                  />
                </div>
                <p className="text-[10px] text-slate-400 mt-1">
                  {t('Max total Udhaar allowed (0 = unlimited). Admin approval required to exceed.')}
                </p>
              </div>

              {!editingCustomer && (
                <>
                  <div>
                    <label className="text-xs font-semibold text-slate-600 block mb-1">
                      {t('Purana Udhaar / Baki Amount (₹)')}
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold">₹</span>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={newCust.openingBalance}
                        onChange={(e) => setNewCust({ ...newCust, openingBalance: e.target.value })}
                        placeholder={t('0 (agar pehle se udhaar baki ho)')}
                        className="w-full pl-7 pr-3 py-2 border border-slate-200 rounded-xl text-xs font-mono font-bold focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                      />
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1">
                      {t('Customer ka pehle se kitna udhaar baki hai, yahan daal sakte hain.')}
                    </p>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-600 block mb-1">{t('Date')}</label>
                    <div className="relative">
                      <LuCalendar className="w-[18px] h-[18px] absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                      <input
                        type="date"
                        value={newCust.date || ''}
                        onChange={(e) => setNewCust({ ...newCust, date: e.target.value })}
                        className="w-full pl-8 pr-3 py-2 border border-slate-200 rounded-xl text-xs font-mono focus:ring-2 focus:ring-blue-500 focus:outline-hidden"
                      />
                    </div>
                  </div>
                </>
              )}

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsAddCustomerOpen(false);
                    setEditingCustomer(null);
                  }}
                  className="px-3 py-1.5 border border-slate-200 text-slate-600 rounded-lg text-xs cursor-pointer"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isSavingCustomer}
                  className="px-4 py-1.5 theme-btn disabled:opacity-75 rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5"
                >
                  {isSavingCustomer && <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" />}
                  <span>
                    {isSavingCustomer
                      ? editingCustomer
                        ? t('Updating...')
                        : t('Saving customer...')
                      : editingCustomer
                      ? t('Update Customer')
                      : t('Save Customer')}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
