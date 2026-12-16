import React, { useState, useEffect, useMemo, useRef } from 'react';
import { fetchAllPages } from '../utils/fetchAllPages';
import {
  LuWallet,
  LuBuilding2,
  LuPlus,
  LuSearch,
  LuPhone,
  LuArrowUpRight,
  LuArrowDownLeft,
  LuTrash2,
  LuPenLine,
  LuEye,
  LuX,
  LuCircleCheckBig,
  LuTriangleAlert,
  LuLoaderCircle,
  LuBookOpen,
  LuReceipt
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
import {
  SHORT_DATE_RANGE_PRESETS,
  isDateInFilterRange,
  matchesMultiFilter,
  toggleMultiFilterValue
} from '../../shared/filterUtils';
import MultiSelectFilter from './common/MultiSelectFilter';
import DateRangeFilterBar from './common/DateRangeFilterBar';
import PaymentAccountSelector from './common/PaymentAccountSelector';
import { resolveSelectedAccountPayload } from '../../shared/cashBankAutomation';
import { usePageHeader } from '../utils/pageHeader';
import { formatDisplayDateIN } from '../../shared/invoiceAutomation';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { SkeletonLedgerEntries } from './common/Skeleton';
import { apiClient, getApiData } from '../utils/apiClient';

function toDateInputValue(raw) {
  if (!raw) return new Date().toISOString().split('T')[0];
  const str = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return new Date().toISOString().split('T')[0];
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export default function PurchasePaymentScreen({
  suppliers = [],
  purchases = [],
  purchasePayments = [],
  financialAccounts = [],
  token,
  initialPurchaseTarget = null,
  onClearInitialTarget,
  onPreviewDoc,
  onRefresh
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const skipAutoLoadRef = useRef(false);
  usePageHeader('Purchase Payments & Supplier Payables', 'Settle supplier bills (FIFO or per-bill), maintain supplier passbooks & audit payment vouchers');
  const [activeSubTab, setActiveSubTab] = useState('suppliers'); // 'suppliers' | 'payments'
  const [supplierSearch, setSupplierSearch] = useState('');
  const [supplierBalanceFilters, setSupplierBalanceFilters] = useState([]);
  const [supplierPage, setSupplierPage] = useState(1);
  const [selectedSupplier, setSelectedSupplier] = useState(suppliers[0] || null);
  const [ledgerEntries, setLedgerEntries] = useState([]);
  const [openBills, setOpenBills] = useState([]);
  const [loadingLedger, setLoadingLedger] = useState(false);
  const [ledgerPage, setLedgerPage] = useState(1);

  const [paymentSearch, setPaymentSearch] = useState('');
  const [paymentDateRange, setPaymentDateRange] = useState('all');
  const [paymentCustomStartDate, setPaymentCustomStartDate] = useState('');
  const [paymentCustomEndDate, setPaymentCustomEndDate] = useState('');
  const [paymentSupplierFilters, setPaymentSupplierFilters] = useState([]);
  const [paymentMethodFilters, setPaymentMethodFilters] = useState([]);
  const [paymentPage, setPaymentPage] = useState(1);
  const [paymentPageSize, setPaymentPageSize] = useState(10);

  const [toast, setToast] = useState(null);

  // Add/Edit Supplier Modal
  const [isSupplierModalOpen, setIsSupplierModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState(null);
  const [isSavingSupplier, setIsSavingSupplier] = useState(false);
  const [supForm, setSupForm] = useState({
    name: '',
    companyName: '',
    phone: '',
    email: '',
    gstin: '',
    address: '',
    openingBalance: '',
    date: new Date().toISOString().split('T')[0]
  });

  // Record / Edit Payment Modal
  const [isPayModalOpen, setIsPayModalOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState(null);
  const [paySupplierId, setPaySupplierId] = useState('');
  const [payPurchaseId, setPayPurchaseId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Cash');
  const [payAccountId, setPayAccountId] = useState('');
  const [payUtr, setPayUtr] = useState('');
  const [payDate, setPayDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [payNote, setPayNote] = useState('');
  const [allocationMode, setAllocationMode] = useState('fifo');
  const [isSavingPayment, setIsSavingPayment] = useState(false);

  // Add / Edit Manual Ledger Entry Modal
  const [isCreditModalOpen, setIsCreditModalOpen] = useState(false);
  const [editingLedgerEntry, setEditingLedgerEntry] = useState(null);
  const [creditAmount, setCreditAmount] = useState('');
  const [creditDate, setCreditDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [creditNote, setCreditNote] = useState('');
  const [creditMethod, setCreditMethod] = useState('Cash');
  const [creditAccountId, setCreditAccountId] = useState('');
  const [creditUtr, setCreditUtr] = useState('');
  const [isSavingCredit, setIsSavingCredit] = useState(false);

  const [deletingPayment, setDeletingPayment] = useState(null);
  const [isDeletingPayment, setIsDeletingPayment] = useState(false);
  const [deletingLedgerEntry, setDeletingLedgerEntry] = useState(null);
  const [isDeletingLedgerEntry, setIsDeletingLedgerEntry] = useState(false);
  const [deletingSupplier, setDeletingSupplier] = useState(null);
  const [isDeletingSupplier, setIsDeletingSupplier] = useState(false);

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4500);
  };

  const getAuthHeaders = () => {
    const authToken = token || localStorage.getItem('ezo_token');
    return {
      'Content-Type': 'application/json',
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
    };
  };

  const getSupId = (s) => String(s?.id || s?._id || '');

  const loadSupplierLedger = async (sup, { silent = false } = {}) => {
    const sid = getSupId(sup);
    if (!sid) return;
    setSelectedSupplier(sup);
    setLedgerPage(1);
    if (!silent) setLoadingLedger(true);
    try {
      const { ok, data } = await fetchAllPages(`/api/suppliers/${sid}/ledger`, 'entries', {
        headers: getAuthHeaders(),
        silent
      });
      if (ok && data.success) {
        setLedgerEntries(data.entries || []);
        setOpenBills(data.openPurchases || []);
      }
    } catch {
      // Ignore transient error
    } finally {
      if (!silent) setLoadingLedger(false);
    }
  };

  useEffect(() => {
    if (!selectedSupplier && suppliers.length > 0) {
      loadSupplierLedger(suppliers[0]);
      return;
    }
    if (selectedSupplier) {
      const sid = getSupId(selectedSupplier);
      const updated = suppliers.find((s) => getSupId(s) === sid);
      if (updated) {
        setSelectedSupplier(updated);
        if (skipAutoLoadRef.current) {
          skipAutoLoadRef.current = false;
        } else {
          loadSupplierLedger(updated);
        }
      } else if (suppliers.length > 0) {
        loadSupplierLedger(suppliers[0]);
      } else {
        setSelectedSupplier(null);
        setLedgerEntries([]);
        setOpenBills([]);
      }
    }
  }, [suppliers, purchases.length, purchasePayments.length]);

  // Pre-open payment modal when navigated from Purchase Invoices -> Pay
  useEffect(() => {
    if (initialPurchaseTarget) {
      const sid = initialPurchaseTarget.supplier?.id || 'walk-in';
      const pid = initialPurchaseTarget.id || initialPurchaseTarget._id || '';
      setPaySupplierId(sid);
      setPayPurchaseId(pid);
      setPayAmount(String(initialPurchaseTarget.dueAmount || initialPurchaseTarget.grandTotal || ''));
      setPayMethod('Cash');
      setPayUtr('');
      setPayDate(new Date().toISOString().split('T')[0]);
      setPayNote(t('Payment for {{purchaseNumber}}', { purchaseNumber: initialPurchaseTarget.purchaseNumber }));
      setAllocationMode('specific');
      setIsPayModalOpen(true);
      if (onClearInitialTarget) onClearInitialTarget();
    }
  }, [initialPurchaseTarget]);

  const metrics = useMemo(() => {
    const totalPayable = suppliers.reduce((s, sup) => s + Math.max(0, Number(sup.balance) || 0), 0);
    const totalPaid = purchasePayments.reduce((s, pm) => s + (Number(pm.amount) || 0), 0);
    const openCreditBills = purchases.filter((p) => p.status !== 'DRAFT' && Number(p.dueAmount) > 0.01).length;
    return {
      supplierCount: suppliers.length,
      totalPayable,
      totalPaid,
      openCreditBills
    };
  }, [suppliers, purchasePayments, purchases]);

  const paymentSupplierOptions = useMemo(() => {
    const names = new Set();
    purchasePayments.forEach((pm) => {
      if (pm.supplierName) names.add(pm.supplierName);
    });
    return Array.from(names).sort().map((n) => ({ value: n, label: n }));
  }, [purchasePayments]);

  const paymentMethodOptions = useMemo(() => {
    const methods = new Set(['Cash', 'UPI', 'Bank Transfer', 'Cheque']);
    purchasePayments.forEach((pm) => {
      if (pm.method) methods.add(pm.method);
    });
    return Array.from(methods).map((m) => ({ value: m, label: t(m) }));
  }, [purchasePayments, t]);

  const filteredSuppliers = useMemo(() => {
    const q = supplierSearch.toLowerCase().trim();
    return suppliers.filter((s) => {
      const bal = Number(s.balance) || 0;
      if (supplierBalanceFilters.length > 0) {
        const okBal = supplierBalanceFilters.some((f) => {
          if (f === 'due') return bal > 0.01;
          if (f === 'settled') return Math.abs(bal) <= 0.01;
          if (f === 'advance') return bal < -0.01;
          return false;
        });
        if (!okBal) return false;
      }
      if (!q) return true;
      return (
        (s.name || '').toLowerCase().includes(q) ||
        (s.companyName || '').toLowerCase().includes(q) ||
        (s.phone || '').includes(q) ||
        (s.gstin || '').toLowerCase().includes(q)
      );
    });
  }, [suppliers, supplierSearch, supplierBalanceFilters]);

  const filteredPayments = useMemo(() => {
    const q = paymentSearch.toLowerCase().trim();
    return purchasePayments.filter((pm) => {
      if (!isDateInFilterRange(pm.date || pm.createdAt, paymentDateRange, paymentCustomStartDate, paymentCustomEndDate)) {
        return false;
      }
      if (!matchesMultiFilter(paymentSupplierFilters, pm.supplierName || '')) return false;
      if (!matchesMultiFilter(paymentMethodFilters, pm.method || 'Cash')) return false;
      if (!q) return true;
      return (
        (pm.paymentNumber || '').toLowerCase().includes(q) ||
        (pm.supplierName || '').toLowerCase().includes(q) ||
        (pm.purchaseNumber || '').toLowerCase().includes(q) ||
        (pm.utr || '').toLowerCase().includes(q) ||
        (pm.method || '').toLowerCase().includes(q)
      );
    });
  }, [
    purchasePayments,
    paymentSearch,
    paymentDateRange,
    paymentCustomStartDate,
    paymentCustomEndDate,
    paymentSupplierFilters,
    paymentMethodFilters
  ]);

  const openAddSupplier = () => {
    setEditingSupplier(null);
    setSupForm({
      name: '',
      companyName: '',
      phone: '',
      email: '',
      gstin: '',
      address: '',
      openingBalance: '',
      date: new Date().toISOString().split('T')[0]
    });
    setIsSupplierModalOpen(true);
  };

  const openEditSupplier = (sup) => {
    setEditingSupplier(sup);
    setSupForm({
      name: sup.name || '',
      companyName: sup.companyName || '',
      phone: sup.phone || '',
      email: sup.email || '',
      gstin: sup.gstin || '',
      address: sup.address || '',
      openingBalance: '',
      date: new Date().toISOString().split('T')[0]
    });
    setIsSupplierModalOpen(true);
  };

  const handleSaveSupplier = async (e) => {
    e.preventDefault();
    if (!supForm.name.trim()) return;
    const isEdit = Boolean(editingSupplier);
    if (isEdit && isOptimisticRecord(editingSupplier)) {
      showToast('error', t('Could not save supplier'));
      return;
    }

    const editingTarget = editingSupplier;
    const targetId = isEdit ? getSupId(editingTarget) : '';
    const url = isEdit ? `/api/suppliers/${targetId}` : '/api/suppliers';
    const method = isEdit ? 'PUT' : 'POST';
    const payload = {
      ...supForm,
      openingBalance: isEdit ? undefined : Number(supForm.openingBalance) || 0
    };
    const tempSupplier = isEdit
      ? {
          ...editingTarget,
          ...supForm,
          id: targetId,
          _id: editingTarget._id || targetId,
          updatedAt: new Date().toISOString()
        }
      : {
          ...supForm,
          id: createOptimisticId('sup'),
          balance: Number(supForm.openingBalance) || 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };

    skipAutoLoadRef.current = true;
    setIsSupplierModalOpen(false);
    setIsSavingSupplier(false);
    showToast('success', isEdit ? t('Supplier updated') : t('Supplier added'));

    void runOptimisticDomain({
      actions: [
        isEdit
          ? {
              type: 'update',
              domain: 'suppliers',
              targetId,
              patch: tempSupplier,
              resolveServerItem: (d) => d?.supplier
            }
          : {
              type: 'create',
              domain: 'suppliers',
              tempItem: tempSupplier,
              resolveServerItem: (d) => d?.supplier
            }
      ],
      request: async () => {
        const res = await apiClient.request({
          url,
          method,
          headers: getAuthHeaders(),
          data: payload,
          silent: true
        });
        return { res, data: getApiData(res) };
      },
      scope: 'purchases',
      errorMessage: t('Could not save supplier'),
      silentGlobalError: true,
      onCommit: () => {
        skipAutoLoadRef.current = false;
      },
      onRollback: (msg) => {
        skipAutoLoadRef.current = false;
        showToast('error', msg || t('Could not save supplier'));
      }
    });
  };

  const handleDeleteSupplier = async () => {
    if (!deletingSupplier) return;
    setIsDeletingSupplier(true);
    try {
      const res = await apiClient.delete(`/api/suppliers/${getSupId(deletingSupplier)}`, {
        headers: getAuthHeaders()
      });
      const data = getApiData(res);
      if (res.ok && data.success) {
        showToast('success', t('Supplier deleted'));
        setDeletingSupplier(null);
        if (onRefresh) await onRefresh();
      } else {
        showToast('error', data.message || t('Could not delete supplier'));
      }
    } catch {
      showToast('error', t('Network error deleting supplier'));
    } finally {
      setIsDeletingSupplier(false);
    }
  };

  const openPaymentModal = ({ supplier = selectedSupplier, purchase = null } = {}) => {
    const sid = supplier ? getSupId(supplier) : 'walk-in';
    setEditingPayment(null);
    setPaySupplierId(sid);
    setPayPurchaseId(purchase ? (purchase.id || purchase._id) : '');
    const defaultAmt = purchase
      ? Number(purchase.dueAmount) || 0
      : (supplier && Number(supplier.balance) > 0 ? Number(supplier.balance) : '');
    setPayAmount(defaultAmt ? String(defaultAmt) : '');
    setPayMethod('Cash');
    setPayAccountId('');
    setPayUtr('');
    setPayDate(new Date().toISOString().split('T')[0]);
    setPayNote(purchase ? t('Payment for {{purchaseNumber}}', { purchaseNumber: purchase.purchaseNumber }) : '');
    setAllocationMode(purchase ? 'specific' : 'fifo');
    setIsPayModalOpen(true);
  };

  const openEditPaymentModal = (pm) => {
    if (!pm) return;
    if (isOptimisticRecord(pm)) {
      showToast('error', t('Could not update payment'));
      return;
    }
    const linkedPurId = pm.allocations?.length === 1
      ? (pm.allocations[0].purchaseId || '')
      : (pm.allocations?.length > 1 ? '' : (pm.purchaseId || ''));
    setEditingPayment(pm);
    setPaySupplierId(pm.supplierId || 'walk-in');
    setPayPurchaseId(linkedPurId);
    setPayAmount(String(pm.amount || ''));
    setPayMethod(pm.method || 'Cash');
    setPayAccountId(pm.accountId || '');
    setPayUtr(pm.utr || '');
    setPayDate(toDateInputValue(pm.date || pm.createdAt));
    setPayNote(pm.note || '');
    setAllocationMode(linkedPurId ? 'specific' : 'fifo');
    setIsPayModalOpen(true);
  };

  const handleSubmitPayment = async (e) => {
    e.preventDefault();
    const amt = Number(payAmount);
    if (!amt || amt <= 0) {
      showToast('error', t('Enter a valid payment amount'));
      return;
    }
    const supId = paySupplierId || 'walk-in';
    const isRealSup = Boolean(supId && supId !== 'walk-in');
    const supObj = isRealSup ? suppliers.find((s) => getSupId(s) === supId) : null;
    if (supObj && isOptimisticRecord(supObj)) {
      showToast('error', t('Could not record payment'));
      return;
    }

    const purchaseId = payPurchaseId || '';
    const purObj = purchaseId ? purchases.find((p) => getEntityId(p) === purchaseId) : null;
    const methodVal = payMethod;
    const { paymentAccountId: resolvedAccId, paymentAccountName: resolvedAccName } =
      resolveSelectedAccountPayload(financialAccounts, methodVal, payAccountId);
    const utrVal = payUtr.trim();
    const dateVal = payDate;
    const noteVal = payNote.trim();
    const allocVal = purchaseId ? 'specific' : allocationMode;

    if (editingPayment) {
      setIsSavingPayment(true);
      try {
        const pid = editingPayment.id || editingPayment._id;
        const res = await apiClient.put(
          `/api/purchase-payments/${pid}`,
          {
            supplierId: supId,
            purchaseId,
            amount: amt,
            method: methodVal,
            paymentAccountId: resolvedAccId,
            paymentAccountName: resolvedAccName,
            utr: utrVal,
            date: dateVal,
            note: noteVal,
            allocationMode: allocVal
          },
          { headers: getAuthHeaders() }
        );
        const data = getApiData(res);
        if (res.ok && data.success) {
          showToast('success', t('Payment updated'));
          setIsPayModalOpen(false);
          setEditingPayment(null);
          if (onRefresh) await onRefresh();
          if (selectedSupplier) {
            await loadSupplierLedger(selectedSupplier, { silent: true });
          }
        } else {
          showToast('error', data.message || t('Could not update payment'));
        }
      } catch {
        showToast('error', t('Network error'));
      } finally {
        setIsSavingPayment(false);
      }
      return;
    }

    const activeSelected = selectedSupplier;
    const affectsSelectedLedger = activeSelected && getSupId(activeSelected) === supId;
    const tempLedgerId = createOptimisticId('sledger');

    const actions = [
      {
        type: 'create',
        domain: 'purchasePayments',
        tempItem: {
          id: createOptimisticId('ppay'),
          paymentNumber: 'PENDING',
          supplierId: supId,
          supplierName: supObj?.name || 'Walk-in Supplier',
          purchaseId,
          purchaseNumber: purObj?.purchaseNumber || '',
          amount: amt,
          method: methodVal,
          accountId: resolvedAccId,
          accountName: resolvedAccName,
          utr: utrVal,
          date: dateVal,
          note: noteVal,
          createdAt: new Date().toISOString()
        },
        resolveServerItem: (d) => d?.payment
      }
    ];
    if (isRealSup) {
      actions.push({
        type: 'balanceDelta',
        domain: 'suppliers',
        targetId: supId,
        delta: -amt
      });
    }
    if (purObj) {
      const nextPaid = (Number(purObj.paidAmount) || 0) + amt;
      const total = Number(purObj.grandTotal ?? purObj.totalAmount) || 0;
      const nextDue = Math.max(0, total - nextPaid);
      actions.push({
        type: 'update',
        domain: 'purchases',
        targetId: purchaseId,
        patch: {
          paidAmount: nextPaid,
          dueAmount: nextDue,
          paymentStatus: nextDue <= 0 ? 'PAID' : nextPaid > 0 ? 'PARTIAL' : 'UNPAID'
        }
      });
    }

    skipAutoLoadRef.current = true;
    if (affectsSelectedLedger) {
      setLedgerEntries((prev) => [
        ...prev,
        {
          id: tempLedgerId,
          supplierId: supId,
          date: dateVal,
          type: 'DEBIT',
          entryKind: 'PAYMENT',
          amount: amt,
          paymentMethod: methodVal,
          utr: utrVal,
          note: noteVal || 'Supplier Payment',
          createdAt: new Date().toISOString()
        }
      ]);
    }
    setIsPayModalOpen(false);
    setIsSavingPayment(false);
    showToast('success', t('Payment recorded'));

    void runOptimisticDomain({
      actions,
      request: async () => {
        const res = await apiClient.post(
          '/api/purchase-payments',
          {
            supplierId: supId,
            purchaseId,
            amount: amt,
            method: methodVal,
            paymentAccountId: resolvedAccId,
            paymentAccountName: resolvedAccName,
            utr: utrVal,
            date: dateVal,
            note: noteVal,
            allocationMode: allocVal
          },
          { headers: getAuthHeaders(), silent: true }
        );
        return { res, data: getApiData(res) };
      },
      scope: 'purchases',
      errorMessage: t('Could not record payment'),
      silentGlobalError: true,
      onCommit: async (data) => {
        skipAutoLoadRef.current = false;
        if (activeSelected) {
          await loadSupplierLedger(data?.supplier || activeSelected, { silent: true });
        }
      },
      onRollback: (msg) => {
        skipAutoLoadRef.current = false;
        if (affectsSelectedLedger) {
          setLedgerEntries((prev) => prev.filter((item) => getEntityId(item) !== tempLedgerId));
        }
        showToast('error', msg || t('Could not record payment'));
      }
    });
  };

  const openEditLedgerEntryModal = (entry) => {
    if (!entry) return;
    if (isOptimisticRecord(entry)) {
      showToast('error', t('Could not update entry'));
      return;
    }
    if (entry.entryKind === 'PAYMENT' && entry.referenceNumber) {
      const matchedPayment = purchasePayments.find((pm) => pm.paymentNumber === entry.referenceNumber);
      if (matchedPayment) {
        openEditPaymentModal(matchedPayment);
        return;
      }
    }
    setEditingLedgerEntry(entry);
    setCreditAmount(String(entry.amount || ''));
    setCreditDate(toDateInputValue(entry.date || entry.createdAt));
    setCreditNote(entry.note || '');
    setCreditMethod(entry.paymentMethod || 'Cash');
    setCreditAccountId(entry.accountId || '');
    setCreditUtr(entry.utr || '');
    setIsCreditModalOpen(true);
  };

  const requestDeleteLedgerEntry = (entry) => {
    if (!entry) return;
    if (isOptimisticRecord(entry)) {
      showToast('error', t('Could not delete entry'));
      return;
    }
    if (entry.entryKind === 'PAYMENT' && entry.referenceNumber) {
      const matchedPayment = purchasePayments.find((pm) => pm.paymentNumber === entry.referenceNumber);
      if (matchedPayment) {
        setDeletingPayment(matchedPayment);
        return;
      }
    }
    setDeletingLedgerEntry(entry);
  };

  const handleAddCreditEntry = async (e) => {
    e.preventDefault();
    const amt = Number(creditAmount);
    if (!selectedSupplier || !amt || amt <= 0) return;
    if (isOptimisticRecord(selectedSupplier)) {
      showToast('error', t('Could not add entry'));
      return;
    }

    const supTarget = selectedSupplier;
    const sid = getSupId(supTarget);
    const dateVal = creditDate;

    const creditAccPayload = resolveSelectedAccountPayload(
      financialAccounts,
      creditMethod,
      creditAccountId
    );

    if (editingLedgerEntry) {
      setIsSavingCredit(true);
      try {
        const entryId = editingLedgerEntry.id || editingLedgerEntry._id;
        const res = await apiClient.put(
          `/api/suppliers/${sid}/ledger/${entryId}`,
          {
            amount: amt,
            date: dateVal,
            note: creditNote.trim(),
            ...(editingLedgerEntry.entryKind === 'PURCHASE' || editingLedgerEntry.entryKind === 'RETURN'
              ? {}
              : {
                  method: creditMethod,
                  paymentMethod: creditMethod,
                  paymentAccountId: creditAccPayload.paymentAccountId,
                  paymentAccountName: creditAccPayload.paymentAccountName,
                  utr: creditUtr.trim()
                })
          },
          { headers: getAuthHeaders() }
        );
        const data = getApiData(res);
        if (res.ok && data.success) {
          showToast('success', t('Entry updated'));
          setIsCreditModalOpen(false);
          setEditingLedgerEntry(null);
          if (onRefresh) await onRefresh();
          await loadSupplierLedger(data.supplier || supTarget, { silent: true });
        } else {
          showToast('error', data.message || t('Could not update entry'));
        }
      } catch {
        showToast('error', t('Network error'));
      } finally {
        setIsSavingCredit(false);
      }
      return;
    }

    const noteVal = creditNote.trim() || 'Manual Payable Added';
    const tempLedgerId = createOptimisticId('sledger');

    skipAutoLoadRef.current = true;
    setLedgerEntries((prev) => [
      ...prev,
      {
        id: tempLedgerId,
        supplierId: sid,
        date: dateVal,
        type: 'CREDIT',
        entryKind: 'ADJUSTMENT',
        amount: amt,
        paymentMethod: creditMethod,
        accountId: creditAccPayload.paymentAccountId,
        accountName: creditAccPayload.paymentAccountName,
        note: noteVal,
        createdAt: new Date().toISOString()
      }
    ]);
    setIsCreditModalOpen(false);
    setCreditAmount('');
    setCreditNote('');
    setIsSavingCredit(false);
    showToast('success', t('Payable entry recorded'));

    void runOptimisticDomain({
      actions: [
        {
          type: 'balanceDelta',
          domain: 'suppliers',
          targetId: sid,
          delta: amt
        }
      ],
      request: async () => {
        const res = await apiClient.post(
          `/api/suppliers/${sid}/credit`,
          {
            amount: amt,
            date: dateVal,
            note: noteVal,
            method: creditMethod,
            paymentMethod: creditMethod,
            paymentAccountId: creditAccPayload.paymentAccountId,
            paymentAccountName: creditAccPayload.paymentAccountName
          },
          { headers: getAuthHeaders(), silent: true }
        );
        return { res, data: getApiData(res) };
      },
      scope: 'purchases',
      errorMessage: t('Could not add entry'),
      silentGlobalError: true,
      onCommit: async (data) => {
        skipAutoLoadRef.current = false;
        await loadSupplierLedger(data?.supplier || supTarget, { silent: true });
      },
      onRollback: (msg) => {
        skipAutoLoadRef.current = false;
        setLedgerEntries((prev) => prev.filter((item) => getEntityId(item) !== tempLedgerId));
        showToast('error', msg || t('Could not add entry'));
      }
    });
  };

  const handleDeleteLedgerEntry = async () => {
    if (!selectedSupplier || !deletingLedgerEntry) return;
    setIsDeletingLedgerEntry(true);
    try {
      const res = await apiClient.delete(
        `/api/suppliers/${getSupId(selectedSupplier)}/ledger/${deletingLedgerEntry.id || deletingLedgerEntry._id}`,
        { headers: getAuthHeaders() }
      );
      const data = getApiData(res);
      if (res.ok && data.success) {
        showToast('success', t('Ledger entry removed'));
        setDeletingLedgerEntry(null);
        if (onRefresh) await onRefresh();
        await loadSupplierLedger(data.supplier || selectedSupplier);
      } else {
        showToast('error', data.message || t('Could not delete entry'));
      }
    } catch {
      showToast('error', t('Network error'));
    } finally {
      setIsDeletingLedgerEntry(false);
    }
  };

  const handleDeletePayment = async () => {
    if (!deletingPayment) return;
    setIsDeletingPayment(true);
    try {
      const res = await apiClient.delete(`/api/purchase-payments/${deletingPayment.id || deletingPayment._id}`, {
        headers: getAuthHeaders()
      });
      const data = getApiData(res);
      if (res.ok && data.success) {
        showToast('success', t('Payment {{paymentNumber}} reversed & deleted', { paymentNumber: deletingPayment.paymentNumber }));
        setDeletingPayment(null);
        if (onRefresh) await onRefresh();
        if (selectedSupplier) {
          await loadSupplierLedger(selectedSupplier, { silent: true });
        }
      } else {
        showToast('error', data.message || t('Could not delete payment'));
      }
    } catch {
      showToast('error', t('Network error'));
    } finally {
      setIsDeletingPayment(false);
    }
  };

  const supplierOpenBillsForModal = useMemo(() => {
    if (!paySupplierId || paySupplierId === 'walk-in') return [];
    const linkedIds = new Set(
      (editingPayment?.allocations || []).map((a) => String(a.purchaseId || '')).filter(Boolean)
    );
    if (editingPayment?.purchaseId) linkedIds.add(String(editingPayment.purchaseId));
    return purchases.filter(
      (p) =>
        p.status !== 'DRAFT' &&
        String(p.supplier?.id || '') === String(paySupplierId) &&
        (Number(p.dueAmount) > 0.01 || linkedIds.has(String(p.id || p._id)))
    );
  }, [purchases, paySupplierId, editingPayment]);

  const pagedSuppliers = paginate(filteredSuppliers, supplierPage, 8);
  const pagedLedger = paginate(ledgerEntries, ledgerPage, 10);
  const pagedPayments = paginate(filteredPayments, paymentPage, paymentPageSize);

  return (
    <div className="max-w-7xl mx-auto space-y-5 pb-8">
      {toast && (
        <div className={`fixed top-16 right-4 z-50 px-4 py-3 rounded-xl shadow-lg border flex items-center gap-2 text-xs font-semibold ${
          toast.type === 'error'
            ? 'bg-rose-50 border-rose-200 text-rose-800'
            : 'bg-emerald-50 border-emerald-200 text-emerald-800'
        }`}>
          {toast.type === 'error' ? <LuTriangleAlert className="w-[18px] h-[18px]" /> : <LuCircleCheckBig className="w-[18px] h-[18px]" />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Action Bar */}
      <div className="bg-white border border-gray-200/90 rounded-2xl p-3 sm:p-3.5 flex flex-wrap items-center justify-end gap-3 shadow-2xs">
          <button
            type="button"
            onClick={openAddSupplier}
            className="px-3.5 py-2 rounded-xl border border-gray-200 bg-white theme-hover-item text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <LuPlus className="w-[18px] h-[18px]" />
            <span>{t('Add Supplier')}</span>
          </button>
          <button
            type="button"
            onClick={() => openPaymentModal({ supplier: selectedSupplier })}
            className="px-4 py-2 bg-gray-900 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <LuWallet className="w-[18px] h-[18px]" />
            <span>{t('Record Payment')}</span>
          </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Registered Suppliers')}</p>
          <p className="text-xl font-bold font-mono text-gray-950 mt-1">{metrics.supplierCount}</p>
        </div>
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Total Payable Outstanding')}</p>
          <p className="text-xl font-bold font-mono text-rose-700 mt-1">
            ₹{metrics.totalPayable.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </p>
        </div>
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Total Payments Made')}</p>
          <p className="text-xl font-bold font-mono text-emerald-700 mt-1">
            ₹{metrics.totalPaid.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </p>
        </div>
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Unpaid / Partial Bills')}</p>
          <p className="text-xl font-bold font-mono text-amber-700 mt-1">{metrics.openCreditBills}</p>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="inline-flex bg-gray-200/70 p-1 rounded-xl gap-1">
        <button
          type="button"
          onClick={() => setActiveSubTab('suppliers')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
            activeSubTab === 'suppliers' ? 'bg-white text-gray-950 shadow-xs' : 'text-gray-600 hover:text-gray-900'
          }`}
        >
          <LuBookOpen className="w-[18px] h-[18px]" />
          <span>{t('Suppliers & Payable Passbook')}</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveSubTab('payments')}
          className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
            activeSubTab === 'payments' ? 'bg-white text-gray-950 shadow-xs' : 'text-gray-600 hover:text-gray-900'
          }`}
        >
          <LuReceipt className="w-[18px] h-[18px]" />
          <span>{t('All Payment Vouchers ({{count}})', { count: purchasePayments.length })}</span>
        </button>
      </div>

      {activeSubTab === 'suppliers' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Supplier List */}
          <div className="lg:col-span-4 bg-white border border-gray-200/90 rounded-2xl overflow-hidden flex flex-col shadow-2xs">
            <div className="p-3 border-b border-gray-100 space-y-2">
              <div className="relative">
                <LuSearch className="w-[18px] h-[18px] text-gray-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={supplierSearch}
                  onChange={(e) => {
                    setSupplierSearch(e.target.value);
                    setSupplierPage(1);
                  }}
                  placeholder={t('Search supplier...')}
                  className="w-full pl-9 pr-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-hidden"
                />
              </div>
              <div className="flex flex-wrap gap-1">
                {[
                  { id: 'due', label: t('Payable Due') },
                  { id: 'settled', label: t('Settled') },
                  { id: 'advance', label: t('Advance') }
                ].map((opt) => {
                  const active = supplierBalanceFilters.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setSupplierBalanceFilters((prev) => toggleMultiFilterValue(prev, opt.id));
                        setSupplierPage(1);
                      }}
                      className={`px-2 py-1 rounded-md text-[11px] font-medium border cursor-pointer ${
                        active ? 'bg-gray-900 text-white border-gray-900' : 'bg-gray-50 text-gray-600 border-gray-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="divide-y divide-gray-100 flex-1">
              {pagedSuppliers.slice.length === 0 ? (
                <div className="p-8 text-center text-xs text-gray-400 space-y-2">
                  <LuBuilding2 className="w-8 h-8 mx-auto opacity-50" />
                  <p>{t('No suppliers found. Add your first supplier.')}</p>
                </div>
              ) : (
                pagedSuppliers.slice.map((sup) => {
                  const sid = getSupId(sup);
                  const isActive = selectedSupplier && getSupId(selectedSupplier) === sid;
                  const bal = Number(sup.balance) || 0;
                  return (
                    <button
                      key={sid}
                      type="button"
                      onClick={() => loadSupplierLedger(sup)}
                      className={`w-full px-4 py-3 text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                        isActive ? 'theme-soft-bg border-l-4 border-l-gray-900' : 'hover:bg-gray-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-gray-900 truncate">{sup.name}</p>
                        <p className="text-[10px] font-mono text-gray-500 truncate">
                          {sup.phone || 'No Phone'}{sup.gstin ? ` • ${sup.gstin}` : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className={`text-xs font-mono font-bold ${
                          bal > 0 ? 'text-rose-600' : bal < 0 ? 'text-emerald-700' : 'text-gray-500'
                        }`}>
                          ₹{Math.abs(bal).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                        </p>
                        <p className="text-[9px] text-gray-400">
                          {bal > 0 ? t('Payable') : bal < 0 ? t('Advance') : t('Settled')}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {filteredSuppliers.length > 8 && (
              <Pagination
                compact
                currentPage={pagedSuppliers.safePage}
                totalItems={filteredSuppliers.length}
                pageSize={8}
                onPageChange={setSupplierPage}
                label={t('suppliers')}
              />
            )}
          </div>

          {/* Right: Selected Supplier Ledger & Open Bills */}
          <div className="lg:col-span-8 space-y-4">
            {!selectedSupplier ? (
              <div className="bg-white border border-gray-200/90 rounded-2xl p-10 text-center text-gray-400 text-xs">
                {t('Select a supplier to view open bills and payable ledger.')}
              </div>
            ) : (
              <>
                <div className="bg-white border border-gray-200/90 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-bold text-gray-950">{selectedSupplier.name}</h3>
                        <button
                          type="button"
                          onClick={() => openEditSupplier(selectedSupplier)}
                          className="p-1 text-gray-400 hover:text-gray-800 cursor-pointer"
                          title={t('Edit Supplier')}
                        >
                          <LuPenLine className="w-[18px] h-[18px]" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingSupplier(selectedSupplier)}
                          className="p-1 text-gray-400 hover:text-rose-600 cursor-pointer"
                          title={t('Delete Supplier')}
                        >
                          <LuTrash2 className="w-[18px] h-[18px]" />
                        </button>
                      </div>
                      <p className="text-xs text-gray-500 font-mono flex flex-wrap items-center gap-2 mt-0.5">
                        {selectedSupplier.phone && (
                          <span className="inline-flex items-center gap-1">
                            <LuPhone className="w-[18px] h-[18px]" /> {selectedSupplier.phone}
                          </span>
                        )}
                        {selectedSupplier.gstin && <span>{t('GSTIN')}: {selectedSupplier.gstin}</span>}
                        {selectedSupplier.address && <span>• {selectedSupplier.address}</span>}
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="text-[11px] font-medium text-gray-500">
                        {Number(selectedSupplier.balance) < 0 ? t('Supplier Advance Balance') : t('Net Payable Balance')}
                      </p>
                      <p className={`text-2xl font-bold font-mono ${
                        Number(selectedSupplier.balance) > 0
                          ? 'text-rose-600'
                          : Number(selectedSupplier.balance) < 0
                            ? 'text-emerald-700'
                            : 'text-gray-900'
                      }`}>
                        ₹{Math.abs(Number(selectedSupplier.balance) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-2 border-t border-gray-100">
                    <button
                      type="button"
                      onClick={() => openPaymentModal({ supplier: selectedSupplier })}
                      className="px-3.5 py-2 bg-gray-900 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <LuArrowUpRight className="w-[18px] h-[18px]" />
                      <span>{t('Pay Supplier')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingLedgerEntry(null);
                        setCreditAmount('');
                        setCreditDate(new Date().toISOString().split('T')[0]);
                        setCreditNote('');
                        setIsCreditModalOpen(true);
                      }}
                      className="px-3.5 py-2 rounded-xl border border-gray-200 bg-white theme-hover-item text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <LuArrowDownLeft className="w-[18px] h-[18px]" />
                      <span>{t('Add Payable Adjustment')}</span>
                    </button>
                  </div>
                </div>

                {/* Open Unpaid Purchase Bills for Supplier */}
                {openBills.length > 0 && (
                  <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs space-y-2.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                      {t('Open Unpaid / Partial Bills ({{count}})', { count: openBills.length })}
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {openBills.map((bill) => (
                        <div
                          key={bill.id || bill._id}
                          className="p-3 rounded-xl border border-gray-200 bg-gray-50/70 flex items-center justify-between gap-2"
                        >
                          <div>
                            <p className="text-xs font-bold font-mono text-gray-900">{bill.purchaseNumber}</p>
                            <p className="text-[10px] text-gray-500 font-mono">
                              {formatDisplayDateIN(bill.date)} • {t('Total')} ₹{(Number(bill.grandTotal) || 0).toLocaleString('en-IN')}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-xs font-mono font-bold text-rose-600">
                              {t('Due')} ₹{(Number(bill.dueAmount) || 0).toLocaleString('en-IN')}
                            </p>
                            <button
                              type="button"
                              onClick={() => openPaymentModal({ supplier: selectedSupplier, purchase: bill })}
                              className="mt-1 px-2.5 py-1 rounded-lg bg-gray-900 text-white text-[10px] font-semibold cursor-pointer"
                            >
                              {t('Pay Bill')}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Supplier Passbook Table */}
                <div className="bg-white border border-gray-200/90 rounded-2xl overflow-hidden shadow-2xs">
                  <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
                    <h4 className="text-xs font-bold text-gray-900">{t('Supplier Ledger Passbook')}</h4>
                  </div>

                  {loadingLedger ? (
                    <SkeletonLedgerEntries count={5} variant="table" />
                  ) : pagedLedger.slice.length === 0 ? (
                    <p className="p-8 text-center text-xs text-gray-400">{t('No ledger entries yet for this supplier.')}</p>
                  ) : (
                    <>
                      <div className="md:hidden divide-y divide-gray-100 text-xs">
                        {pagedLedger.slice.map((entry) => {
                          const isPayableIncrease = entry.type === 'CREDIT';
                          return (
                            <div key={entry.id || entry._id} className="p-3.5 space-y-1.5">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="font-semibold text-gray-900">
                                    {entry.note || entry.entryKind}
                                  </p>
                                  <p className="text-[10px] font-mono text-gray-400">
                                    {formatDisplayDateIN(entry.date || entry.createdAt)} • {entry.referenceNumber || t(entry.entryKind)}
                                    {entry.paymentMethod ? ` • ${t(entry.paymentMethod)}` : ''}
                                    {entry.utr ? ` • ${t('Ref')}: ${entry.utr}` : ''}
                                  </p>
                                </div>
                                <div className="text-right shrink-0 flex items-center gap-1.5">
                                  <span className={`font-mono font-bold ${isPayableIncrease ? 'text-rose-600' : 'text-emerald-700'}`}>
                                    {isPayableIncrease ? '+' : '-'}₹{(Number(entry.amount) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                  </span>
                                  {(entry.entryKind === 'ADJUSTMENT' || entry.entryKind === 'PAYMENT' || entry.entryKind === 'OPENING') && (
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => openEditLedgerEntryModal(entry)}
                                        className="p-1 text-gray-400 hover:text-gray-900 cursor-pointer"
                                        title={t('Edit Entry')}
                                      >
                                        <LuPenLine className="w-[18px] h-[18px]" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => requestDeleteLedgerEntry(entry)}
                                        className="p-1 text-gray-400 hover:text-rose-600 cursor-pointer"
                                        title={entry.entryKind === 'PAYMENT' ? t('Reverse / Delete Payment') : t('Remove adjustment')}
                                      >
                                        <LuTrash2 className="w-[18px] h-[18px]" />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="bg-gray-50 text-gray-600 font-semibold border-b border-gray-200 text-[11px]">
                            <tr>
                              <th className="px-3.5 py-2.5">{t('Date')}</th>
                              <th className="px-3.5 py-2.5">{t('Particulars')}</th>
                              <th className="px-3.5 py-2.5 text-right">{t('Payable (+)')}</th>
                              <th className="px-3.5 py-2.5 text-right">{t('Paid / Return (-)')}</th>
                              <th className="px-2 py-2.5 w-10"></th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100">
                            {pagedLedger.slice.map((entry) => {
                              const isPayableIncrease = entry.type === 'CREDIT';
                              return (
                                <tr key={entry.id || entry._id} className="hover:bg-gray-50/70">
                                  <td className="px-3.5 py-2.5 font-mono text-[11px]">
                                    {formatDisplayDateIN(entry.date || entry.createdAt)}
                                  </td>
                                  <td className="px-3.5 py-2.5">
                                    <p className="font-semibold text-gray-900">
                                      {entry.note || entry.entryKind}
                                    </p>
                                    <p className="text-[10px] font-mono text-gray-400">
                                      {entry.referenceNumber || t(entry.entryKind)}
                                      {entry.paymentMethod ? ` • ${t(entry.paymentMethod)}` : ''}
                                      {entry.utr ? ` • ${t('Ref')}: ${entry.utr}` : ''}
                                    </p>
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-mono font-semibold text-rose-600">
                                    {isPayableIncrease ? `₹${(Number(entry.amount) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '-'}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-mono font-semibold text-emerald-700">
                                    {!isPayableIncrease ? `₹${(Number(entry.amount) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '-'}
                                  </td>
                                  <td className="px-2 py-2.5 text-center">
                                    {(entry.entryKind === 'ADJUSTMENT' || entry.entryKind === 'PAYMENT' || entry.entryKind === 'OPENING') && (
                                      <div className="flex items-center justify-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => openEditLedgerEntryModal(entry)}
                                          className="p-1 text-gray-400 hover:text-gray-900 cursor-pointer"
                                          title={t('Edit Entry')}
                                        >
                                          <LuPenLine className="w-[18px] h-[18px]" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => requestDeleteLedgerEntry(entry)}
                                          className="p-1 text-gray-400 hover:text-rose-600 cursor-pointer"
                                          title={entry.entryKind === 'PAYMENT' ? t('Reverse / Delete Payment') : t('Remove adjustment')}
                                        >
                                          <LuTrash2 className="w-[18px] h-[18px]" />
                                        </button>
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      <Pagination
                        currentPage={pagedLedger.safePage}
                        totalItems={ledgerEntries.length}
                        pageSize={10}
                        onPageChange={setLedgerPage}
                        label={t('entries')}
                      />
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      ) : (
        /* Payment Vouchers Register */
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <h3 className="text-sm font-bold text-gray-900">{t('Purchase Payments Register')}</h3>
            <div className="relative w-full sm:w-80">
              <LuSearch className="w-[18px] h-[18px] text-gray-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={paymentSearch}
                onChange={(e) => {
                  setPaymentSearch(e.target.value);
                  setPaymentPage(1);
                }}
                placeholder={t('Search PPAY #, Supplier, Bill #, UTR...')}
                className="w-full pl-8 pr-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-100">
            <DateRangeFilterBar
              range={paymentDateRange}
              onRangeChange={(v) => { setPaymentDateRange(v); setPaymentPage(1); }}
              customStartDate={paymentCustomStartDate}
              onCustomStartChange={(v) => { setPaymentCustomStartDate(v); setPaymentPage(1); }}
              customEndDate={paymentCustomEndDate}
              onCustomEndChange={(v) => { setPaymentCustomEndDate(v); setPaymentPage(1); }}
              presets={SHORT_DATE_RANGE_PRESETS}
            />
            <MultiSelectFilter
              label={t('Supplier')}
              allLabel={t('All Suppliers')}
              searchable
              selected={paymentSupplierFilters}
              onChange={(v) => { setPaymentSupplierFilters(v); setPaymentPage(1); }}
              options={paymentSupplierOptions}
            />
            <MultiSelectFilter
              label={t('Method')}
              allLabel={t('All Modes')}
              selected={paymentMethodFilters}
              onChange={(v) => { setPaymentMethodFilters(v); setPaymentPage(1); }}
              options={paymentMethodOptions}
            />
            {(paymentSearch || paymentDateRange !== 'all' || paymentSupplierFilters.length > 0 || paymentMethodFilters.length > 0) && (
              <button
                type="button"
                onClick={() => {
                  setPaymentSearch('');
                  setPaymentDateRange('all');
                  setPaymentCustomStartDate('');
                  setPaymentCustomEndDate('');
                  setPaymentSupplierFilters([]);
                  setPaymentMethodFilters([]);
                  setPaymentPage(1);
                }}
                className="px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 rounded-lg border border-rose-200 cursor-pointer ml-auto"
              >
                {t('Clear Filters')}
              </button>
            )}
          </div>

          {pagedPayments.slice.length === 0 ? (
            <p className="py-10 text-center text-xs text-gray-400">{t('No purchase payments recorded yet.')}</p>
          ) : (
            <div className="border border-gray-200 rounded-xl overflow-hidden">
              <div className="md:hidden divide-y divide-gray-100 text-xs">
                {pagedPayments.slice.map((pm) => (
                  <div key={pm.id || pm._id} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-gray-900">{pm.paymentNumber}</span>
                          <span className="text-[11px] font-mono text-gray-400">{formatDisplayDateIN(pm.date || pm.createdAt)}</span>
                        </div>
                        <p className="font-semibold text-gray-800 mt-0.5 truncate">{pm.supplierName || 'Walk-in Supplier'}</p>
                        <p className="text-[11px] font-mono text-gray-500 mt-0.5 break-words">
                          {pm.allocations?.length > 0
                            ? pm.allocations.map((a) => `${a.purchaseNumber} (₹${a.amount})`).join(', ')
                            : (pm.purchaseNumber || 'On Account')}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono font-bold text-emerald-700">
                          ₹{(Number(pm.amount) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </p>
                        <p className="text-[11px] font-semibold text-gray-600">{t(pm.method)}</p>
                        {pm.utr && <p className="text-[10px] font-mono text-gray-400">{t('Ref')}: {pm.utr}</p>}
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-1 pt-1.5 border-t border-gray-100">
                      {onPreviewDoc && (
                        <button
                          type="button"
                          onClick={() => onPreviewDoc({ ...pm, _docKind: 'payment' })}
                          className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 theme-hover-item cursor-pointer"
                          title={t('View Payment Voucher')}
                        >
                          <LuEye className="w-[18px] h-[18px]" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditPaymentModal(pm)}
                        className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-700 theme-hover-item cursor-pointer"
                        title={t('Edit Payment')}
                      >
                        <LuPenLine className="w-[18px] h-[18px]" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingPayment(pm)}
                        className="p-1.5 rounded-lg border border-gray-200 bg-white text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title={t('Reverse / Delete Payment')}
                      >
                        <LuTrash2 className="w-[18px] h-[18px]" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-gray-50 text-gray-600 font-semibold border-b border-gray-200 text-[11px]">
                    <tr>
                      <th className="px-3.5 py-2.5">{t('Voucher #')}</th>
                      <th className="px-3.5 py-2.5">{t('Date')}</th>
                      <th className="px-3.5 py-2.5">{t('Supplier')}</th>
                      <th className="px-3.5 py-2.5">{t('Bill / Allocations')}</th>
                      <th className="px-3.5 py-2.5">{t('Method / Ref')}</th>
                      <th className="px-3.5 py-2.5 text-right">{t('Amount')}</th>
                      <th className="px-3.5 py-2.5 text-right">{t('Actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {pagedPayments.slice.map((pm) => (
                      <tr key={pm.id || pm._id} className="hover:bg-gray-50/70">
                        <td className="px-3.5 py-2.5 font-mono font-bold text-gray-900">{pm.paymentNumber}</td>
                        <td className="px-3.5 py-2.5 font-mono text-[11px]">{formatDisplayDateIN(pm.date || pm.createdAt)}</td>
                        <td className="px-3.5 py-2.5 font-semibold text-gray-800">{pm.supplierName || t('Walk-in Supplier')}</td>
                        <td className="px-3.5 py-2.5 font-mono text-[11px] text-gray-600">
                          {pm.allocations?.length > 0
                            ? pm.allocations.map((a) => `${a.purchaseNumber} (₹${a.amount})`).join(', ')
                            : (pm.purchaseNumber || t('On Account'))}
                        </td>
                        <td className="px-3.5 py-2.5 text-[11px]">
                          <span className="font-semibold">{t(pm.method)}</span>
                          {pm.accountName && <p className="text-[10px] font-medium text-emerald-700">{pm.accountName}</p>}
                          {pm.utr && <p className="text-[10px] font-mono text-gray-400">{t('Ref')}: {pm.utr}</p>}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono font-bold text-emerald-700">
                          ₹{(Number(pm.amount) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </td>
                        <td className="px-3.5 py-2.5 text-right">
                          <div className="flex items-center justify-end gap-1">
                            {onPreviewDoc && (
                              <button
                                type="button"
                                onClick={() => onPreviewDoc({ ...pm, _docKind: 'payment' })}
                                className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 theme-hover-item cursor-pointer"
                                title={t('View Payment Voucher')}
                              >
                                <LuEye className="w-[18px] h-[18px]" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditPaymentModal(pm)}
                              className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-700 theme-hover-item cursor-pointer"
                              title={t('Edit Payment')}
                            >
                              <LuPenLine className="w-[18px] h-[18px]" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingPayment(pm)}
                              className="p-1.5 rounded-lg border border-gray-200 bg-white text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title={t('Reverse / Delete Payment')}
                            >
                              <LuTrash2 className="w-[18px] h-[18px]" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination
                currentPage={pagedPayments.safePage}
                totalItems={filteredPayments.length}
                pageSize={paymentPageSize}
                onPageChange={setPaymentPage}
                onPageSizeChange={setPaymentPageSize}
                label={t('payments')}
              />
            </div>
          )}
        </div>
      )}

      {/* Add / Edit Supplier Modal */}
      {isSupplierModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveSupplier}
            className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-md w-full overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-gray-900">
                {editingSupplier ? t('Edit Supplier') : t('Add Supplier')}
              </h3>
              <button
                type="button"
                onClick={() => setIsSupplierModalOpen(false)}
                className="p-1 text-gray-400 hover:text-gray-800 cursor-pointer"
              >
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Supplier Name *')}</label>
                <input
                  type="text"
                  required
                  value={supForm.name}
                  onChange={(e) => setSupForm({ ...supForm, name: e.target.value })}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Phone')}</label>
                  <input
                    type="tel"
                    value={supForm.phone}
                    onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('GSTIN')}</label>
                  <input
                    type="text"
                    value={supForm.gstin}
                    onChange={(e) => setSupForm({ ...supForm, gstin: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono uppercase"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Email')}</label>
                <input
                  type="email"
                  value={supForm.email}
                  onChange={(e) => setSupForm({ ...supForm, email: e.target.value })}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Address')}</label>
                <input
                  type="text"
                  value={supForm.address}
                  onChange={(e) => setSupForm({ ...supForm, address: e.target.value })}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                />
              </div>
              {!editingSupplier && (
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Opening Payable Balance (₹)')}</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={supForm.openingBalance}
                    onChange={(e) => setSupForm({ ...supForm, openingBalance: e.target.value })}
                    placeholder="0"
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono"
                  />
                </div>
              )}
            </div>
            <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-100 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsSupplierModalOpen(false)}
                className="px-3.5 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                disabled={isSavingSupplier}
                className="px-4 py-2 rounded-xl bg-gray-900 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {isSavingSupplier ? t('Saving...') : t('Save Supplier')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Record Supplier Payment Modal */}
      {isPayModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitPayment}
            className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-md w-full overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-gray-900">
                {editingPayment
                  ? `${t('Edit Payment')} • ${editingPayment.paymentNumber}`
                  : t('Record Purchase Payment')}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsPayModalOpen(false);
                  setEditingPayment(null);
                }}
                className="p-1 text-gray-400 hover:text-gray-800 cursor-pointer"
              >
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Supplier')}</label>
                <select
                  value={paySupplierId}
                  onChange={(e) => {
                    setPaySupplierId(e.target.value);
                    setPayPurchaseId('');
                  }}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                >
                  <option value="walk-in">{t('Walk-in Supplier')}</option>
                  {suppliers.map((s) => (
                    <option key={getSupId(s)} value={getSupId(s)}>
                      {s.name} ({t('Due')} ₹{(Number(s.balance) || 0).toLocaleString('en-IN')})
                    </option>
                  ))}
                </select>
              </div>

              {supplierOpenBillsForModal.length > 0 && (
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Apply to Bill')}</label>
                  <select
                    value={payPurchaseId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPayPurchaseId(val);
                      setAllocationMode(val ? 'specific' : 'fifo');
                      if (val && !editingPayment) {
                        const matched = supplierOpenBillsForModal.find((b) => (b.id || b._id) === val);
                        if (matched) setPayAmount(String(matched.dueAmount));
                      }
                    }}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                  >
                    <option value="">{t('Auto-allocate oldest open bills (FIFO)')}</option>
                    {supplierOpenBillsForModal.map((b) => (
                      <option key={b.id || b._id} value={b.id || b._id}>
                        {b.purchaseNumber} • {t('Due')} ₹{(Number(b.dueAmount) || 0).toLocaleString('en-IN')}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Amount (₹) *')}</label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Date')}</label>
                  <input
                    type="date"
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Method')}</label>
                  <select
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value)}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                  >
                    {['Cash', 'UPI', 'Bank Transfer', 'Card', 'Cheque'].map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('UTR / Cheque Ref')}</label>
                  <input
                    type="text"
                    value={payUtr}
                    onChange={(e) => setPayUtr(e.target.value)}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono"
                  />
                </div>
              </div>

              <PaymentAccountSelector
                financialAccounts={financialAccounts}
                paymentMode={payMethod}
                accountId={payAccountId}
                onChangeAccountId={setPayAccountId}
              />

              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Note')}</label>
                <input
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder={t('Optional payment note')}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-100 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsPayModalOpen(false);
                  setEditingPayment(null);
                }}
                className="px-3.5 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                disabled={isSavingPayment}
                className="px-4 py-2 rounded-xl bg-gray-900 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {isSavingPayment
                  ? t('Saving...')
                  : editingPayment
                    ? t('Save Changes')
                    : t('Save Payment')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add / Edit Payable Adjustment Modal */}
      {isCreditModalOpen && selectedSupplier && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleAddCreditEntry}
            className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-sm w-full overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-gray-900">
                {editingLedgerEntry ? t('Edit Entry') : t('Add Payable Adjustment')}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsCreditModalOpen(false);
                  setEditingLedgerEntry(null);
                }}
                className="p-1 text-gray-400 hover:text-gray-800 cursor-pointer"
              >
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Amount (₹) *')}</label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  required
                  value={creditAmount}
                  onChange={(e) => setCreditAmount(e.target.value)}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono font-bold"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Date')}</label>
                <input
                  type="date"
                  value={creditDate}
                  onChange={(e) => setCreditDate(e.target.value)}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Method')}</label>
                  <select
                    value={creditMethod}
                    onChange={(e) => setCreditMethod(e.target.value)}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                  >
                    {['Cash', 'UPI', 'Bank Transfer', 'Card', 'Cheque'].map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('UTR / Cheque Ref')}</label>
                  <input
                    type="text"
                    value={creditUtr}
                    onChange={(e) => setCreditUtr(e.target.value)}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono"
                  />
                </div>
              </div>
              <PaymentAccountSelector
                financialAccounts={financialAccounts}
                paymentMode={creditMethod}
                accountId={creditAccountId}
                onChangeAccountId={setCreditAccountId}
                showCashSummary={false}
              />
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Note')}</label>
                <input
                  type="text"
                  value={creditNote}
                  onChange={(e) => setCreditNote(e.target.value)}
                  placeholder={t('Previous balance / freight payable')}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-100 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsCreditModalOpen(false);
                  setEditingLedgerEntry(null);
                }}
                className="px-3.5 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                disabled={isSavingCredit}
                className="px-4 py-2 rounded-xl bg-gray-900 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {isSavingCredit
                  ? t('Saving...')
                  : editingLedgerEntry
                    ? t('Save Changes')
                    : t('Save Entry')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Ledger Entry Confirmation */}
      {deletingLedgerEntry && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-md w-full p-5 space-y-4">
            <h3 className="text-sm font-bold text-gray-900">{t('Delete Ledger Entry?')}</h3>
            <p className="text-xs text-gray-600">
              {t('This removes the entry and recalculates supplier payable balance.')}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingLedgerEntry(null)}
                className="px-4 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                disabled={isDeletingLedgerEntry}
                onClick={handleDeleteLedgerEntry}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {isDeletingLedgerEntry ? t('Deleting...') : t('Delete')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Payment Confirmation */}
      {deletingPayment && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-md w-full p-5 space-y-4">
            <h3 className="text-sm font-bold text-gray-900">{t('Reverse & Delete {{paymentNumber}}?', { paymentNumber: deletingPayment.paymentNumber })}</h3>
            <p className="text-xs text-gray-600">
              {t('This will restore ₹{{amount}} back to linked purchase bills and supplier payable balance.', { amount: (Number(deletingPayment.amount) || 0).toLocaleString('en-IN') })}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingPayment(null)}
                className="px-4 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                disabled={isDeletingPayment}
                onClick={handleDeletePayment}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {isDeletingPayment ? t('Reversing...') : t('Delete Payment')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Supplier Confirmation */}
      {deletingSupplier && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-md w-full p-5 space-y-4">
            <h3 className="text-sm font-bold text-gray-900">{t('Delete Supplier "{{name}}"?', { name: deletingSupplier.name })}</h3>
            <p className="text-xs text-gray-600">
              {t('All ledger passbook entries for this supplier will be removed. Historical purchase invoices remain intact.')}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingSupplier(null)}
                className="px-4 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                disabled={isDeletingSupplier}
                onClick={handleDeleteSupplier}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {isDeletingSupplier ? t('Deleting...') : t('Delete Supplier')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
