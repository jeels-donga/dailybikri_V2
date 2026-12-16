import React, { useState, useMemo, useEffect } from 'react';
import {
  LuFileText,
  LuSearch,
  LuEye,
  LuPenLine,
  LuTrash2,
  LuRotateCcw,
  LuWallet,
  LuPlus,
  LuCircleCheckBig,
  LuTriangleAlert,
  LuClock,
  LuLoaderCircle,
  LuX,
  LuArrowRight
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
import { formatDisplayDateIN } from '../../shared/invoiceAutomation';
import {
  PURCHASE_PAYMENT_MODES,
  computePurchaseAging,
  computePurchaseAgingSummary
} from '../../shared/purchaseAutomation';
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
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticId, isOptimisticRecord } from '../utils/liveSync';
import { apiClient, getApiData } from '../utils/apiClient';

export default function PurchaseInvoicesScreen({
  purchases = [],
  financialAccounts = [],
  token,
  onRefresh,
  onSelectPurchaseDoc,
  onAddPurchase,
  onEditPurchase,
  onReturnPurchase,
  onPayPurchase
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  usePageHeader('Purchase Invoices', 'Manage supplier purchase bills, payables aging, printable GST invoices & returns');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilters, setStatusFilters] = useState([]);
  const [paymentModeFilters, setPaymentModeFilters] = useState([]);
  const [supplierFilters, setSupplierFilters] = useState([]);
  const [dateRange, setDateRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [agingBucketFilter, setAgingBucketFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [toast, setToast] = useState(null);
  const [payingPurchase, setPayingPurchase] = useState(null);
  const [payAmountInput, setPayAmountInput] = useState('');
  const [payMethodInput, setPayMethodInput] = useState('Cash');
  const [payAccountIdInput, setPayAccountIdInput] = useState('');
  const [payUtrInput, setPayUtrInput] = useState('');
  const [payNoteInput, setPayNoteInput] = useState('');
  const [isRecordingPayment, setIsRecordingPayment] = useState(false);

  const [deletingPurchase, setDeletingPurchase] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [convertingId, setConvertingId] = useState('');

  useEffect(() => {
    setPage(1);
  }, [
    searchTerm,
    statusFilters,
    paymentModeFilters,
    supplierFilters,
    dateRange,
    customStartDate,
    customEndDate,
    agingBucketFilter
  ]);

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const getAuthHeaders = () => {
    const authToken = token || localStorage.getItem('ezo_token');
    return {
      'Content-Type': 'application/json',
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
    };
  };

  const agingSummary = useMemo(() => computePurchaseAgingSummary(purchases), [purchases]);

  const summaryMetrics = useMemo(() => {
    const finals = purchases.filter((p) => p.status !== 'DRAFT');
    const totalPurchased = finals.reduce((s, p) => s + (Number(p.grandTotal) || 0), 0);
    const totalPaid = finals.reduce((s, p) => s + (Number(p.paidAmount) || 0), 0);
    const totalDue = finals.reduce((s, p) => s + (Number(p.dueAmount) || 0), 0);
    const draftCount = purchases.filter((p) => p.status === 'DRAFT').length;
    return { totalPurchased, totalPaid, totalDue, finalCount: finals.length, draftCount };
  }, [purchases]);

  const supplierFilterOptions = useMemo(() => {
    const map = new Map();
    purchases.forEach((p) => {
      const name = (p.supplier?.name || 'Walk-in Supplier').trim();
      if (name && !map.has(name)) {
        map.set(name, { value: name, label: name });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [purchases]);

  const filtered = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    return purchases.filter((p) => {
      if (!isDateInFilterRange(p.date || p.createdAt, dateRange, customStartDate, customEndDate)) {
        return false;
      }
      const aging = computePurchaseAging(p);
      const due = Number(p.dueAmount) || 0;
      const paid = Number(p.paidAmount) || 0;
      const isDraft = p.status === 'DRAFT';

      if (statusFilters.length > 0) {
        const matchesStatus = statusFilters.some((st) => {
          if (st === 'Paid') return !isDraft && due <= 0.01;
          if (st === 'Partial') return !isDraft && due > 0.01 && paid > 0.01;
          if (st === 'Unpaid') return !isDraft && due > 0.01 && paid <= 0.01;
          if (st === 'Due') return !isDraft && due > 0.01;
          if (st === 'Overdue') return !isDraft && aging.isOverdue;
          if (st === 'Draft') return isDraft;
          return false;
        });
        if (!matchesStatus) return false;
      }

      if (paymentModeFilters.length > 0) {
        if (!matchesMultiFilter(paymentModeFilters, p.paymentMode || 'Cash', (v) => String(v).trim().toLowerCase())) {
          return false;
        }
      }

      if (supplierFilters.length > 0) {
        const supName = (p.supplier?.name || 'Walk-in Supplier').trim();
        if (!matchesMultiFilter(supplierFilters, supName)) return false;
      }

      const matchBucket = agingBucketFilter === 'all' ? true : aging.bucket === agingBucketFilter;
      if (!matchBucket) return false;

      const matchQuery = !q ||
        (p.purchaseNumber || '').toLowerCase().includes(q) ||
        (p.supplierInvoiceNumber || '').toLowerCase().includes(q) ||
        (p.supplier?.name || '').toLowerCase().includes(q) ||
        (p.supplier?.phone || '').toLowerCase().includes(q);

      return matchQuery;
    });
  }, [
    purchases,
    searchTerm,
    statusFilters,
    paymentModeFilters,
    supplierFilters,
    dateRange,
    customStartDate,
    customEndDate,
    agingBucketFilter
  ]);

  const { slice: pagedPurchases, safePage } = paginate(filtered, page, pageSize);

  const handleOpenQuickPay = (pur) => {
    const due = Number(pur.dueAmount) || 0;
    setPayingPurchase(pur);
    setPayAmountInput(String(due));
    setPayMethodInput('Cash');
    setPayAccountIdInput('');
    setPayUtrInput('');
    setPayNoteInput('');
  };

  const handleConfirmQuickPay = async (e) => {
    e.preventDefault();
    const amt = Number(payAmountInput);
    if (!payingPurchase || !amt || amt <= 0) return;
    if (isOptimisticRecord(payingPurchase)) {
      showToast('error', t('Failed to record payment'));
      return;
    }

    const purTarget = payingPurchase;
    const pid = getEntityId(purTarget);
    const supId = String(purTarget.supplier?.id || '');
    const isRealSup = Boolean(supId && supId !== 'walk-in' && !isOptimisticId(supId));
    const methodVal = payMethodInput;
    const { paymentAccountId: resolvedAccId, paymentAccountName: resolvedAccName } =
      resolveSelectedAccountPayload(financialAccounts, methodVal, payAccountIdInput);
    const utrVal = payUtrInput.trim();
    const noteVal = payNoteInput.trim() || t('Payment for {{purchaseNumber}}', { purchaseNumber: purTarget.purchaseNumber });

    const nextPaid = (Number(purTarget.paidAmount) || 0) + amt;
    const total = Number(purTarget.grandTotal ?? purTarget.totalAmount) || 0;
    const nextDue = Math.max(0, total - nextPaid);
    const nextStatus = nextDue <= 0 ? 'PAID' : nextPaid > 0 ? 'PARTIAL' : 'UNPAID';

    const actions = [
      {
        type: 'update',
        domain: 'purchases',
        targetId: pid,
        patch: {
          paidAmount: nextPaid,
          dueAmount: nextDue,
          paymentStatus: nextStatus
        },
        resolveServerItem: (d) => d?.purchase
      },
      {
        type: 'create',
        domain: 'purchasePayments',
        tempItem: {
          id: createOptimisticId('ppay'),
          paymentNumber: 'PENDING',
          supplierId: supId || 'walk-in',
          supplierName: purTarget.supplier?.name || 'Walk-in Supplier',
          purchaseId: pid,
          purchaseNumber: purTarget.purchaseNumber || '',
          amount: amt,
          method: methodVal,
          accountId: resolvedAccId,
          accountName: resolvedAccName,
          utr: utrVal,
          date: new Date().toISOString().split('T')[0],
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

    setPayingPurchase(null);
    setIsRecordingPayment(false);
    showToast('success', t('Purchase payment recorded'));

    void runOptimisticDomain({
      actions,
      request: async () => {
        const res = await apiClient.post(
          `/api/purchases/${pid}/payment`,
          {
            amount: amt,
            method: methodVal,
            paymentAccountId: resolvedAccId,
            paymentAccountName: resolvedAccName,
            utr: utrVal,
            note: noteVal
          },
          { headers: getAuthHeaders(), silent: true }
        );
        return { res, data: getApiData(res) };
      },
      scope: 'purchases',
      errorMessage: t('Failed to record payment'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Failed to record payment'));
      }
    });
  };

  const handleConvertDraft = async (pur) => {
    const pid = getEntityId(pur);
    if (!pid || isOptimisticRecord(pur)) {
      showToast('error', t('Could not convert draft'));
      return;
    }

    const total = Number(pur.grandTotal ?? pur.totalAmount) || 0;
    const supId = String(pur.supplier?.id || '');
    const isRealSup = Boolean(supId && supId !== 'walk-in' && !isOptimisticId(supId));
    const stockItems = (Array.isArray(pur.items) ? pur.items : [])
      .filter((it) => it.id && Number(it.quantity) > 0)
      .map((it) => ({
        id: it.id,
        variantId: it.variantId || '',
        quantity: Number(it.quantity) || 0
      }));

    const actions = [
      {
        type: 'update',
        domain: 'purchases',
        targetId: pid,
        patch: {
          status: 'COMPLETED',
          paidAmount: Number(pur.paidAmount) || 0,
          dueAmount: Math.max(0, total - (Number(pur.paidAmount) || 0)),
          paymentStatus: (Number(pur.paidAmount) || 0) > 0 ? 'PARTIAL' : 'UNPAID'
        },
        resolveServerItem: (d) => d?.purchase
      }
    ];
    if (stockItems.length > 0) {
      actions.push({
        type: 'stockDelta',
        domain: 'products',
        items: stockItems,
        direction: 1
      });
    }
    if (isRealSup && total > 0) {
      actions.push({
        type: 'balanceDelta',
        domain: 'suppliers',
        targetId: supId,
        delta: total
      });
    }

    setConvertingId('');
    showToast('success', t('Converted {{purchaseNumber}} to Purchase Invoice & added stock!', { purchaseNumber: pur.purchaseNumber }));

    void runOptimisticDomain({
      actions,
      request: async () => {
        const res = await apiClient.post(
          `/api/purchases/${pid}/convert`,
          {},
          { headers: getAuthHeaders(), silent: true }
        );
        return { res, data: getApiData(res) };
      },
      scope: 'purchases',
      errorMessage: t('Could not convert draft'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Could not convert draft'));
      }
    });
  };

  const handleDeletePurchase = async () => {
    if (!deletingPurchase) return;
    setIsDeleting(true);
    try {
      const res = await apiClient.delete(`/api/purchases/${deletingPurchase.id || deletingPurchase._id}`, {
        headers: getAuthHeaders()
      });
      const data = getApiData(res);
      if (res.ok && data.success) {
        showToast('success', t('Purchase {{purchaseNumber}} deleted & stock reversed.', { purchaseNumber: deletingPurchase.purchaseNumber }));
        setDeletingPurchase(null);
        if (onRefresh) await onRefresh();
      } else {
        showToast('error', data.message || t('Failed to delete purchase'));
      }
    } catch {
      showToast('error', t('Network error deleting purchase'));
    } finally {
      setIsDeleting(false);
    }
  };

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
      {onAddPurchase && (
        <div className="bg-white border border-gray-200/90 rounded-2xl p-3 sm:p-3.5 flex flex-wrap items-center justify-end gap-3 shadow-2xs">
          <button
            type="button"
            onClick={onAddPurchase}
            className="px-4 py-2.5 bg-gray-900 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <LuPlus className="w-[18px] h-[18px]" />
            <span>{t('New Purchase Entry')}</span>
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Total Purchase Value')}</p>
          <p className="text-xl font-bold font-mono text-gray-950 mt-1">
            ₹{summaryMetrics.totalPurchased.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </p>
          <p className="text-[10px] text-gray-400 mt-0.5">
            {t('{{finalCount}} finalized • {{draftCount}} draft PO', { finalCount: summaryMetrics.finalCount, draftCount: summaryMetrics.draftCount })}
          </p>
        </div>
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Paid to Suppliers')}</p>
          <p className="text-xl font-bold font-mono text-emerald-700 mt-1">
            ₹{summaryMetrics.totalPaid.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </p>
          <p className="text-[10px] text-gray-400 mt-0.5">{t('Settled against bills')}</p>
        </div>
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Payable Due')}</p>
          <p className="text-xl font-bold font-mono text-rose-700 mt-1">
            ₹{summaryMetrics.totalDue.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </p>
          <p className="text-[10px] text-gray-400 mt-0.5">
            {t('{{count}} open bill(s)', { count: agingSummary.totalDueCount })}
          </p>
        </div>
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Overdue Payables')}</p>
          <p className="text-xl font-bold font-mono text-amber-700 mt-1">
            ₹{agingSummary.overdueAmount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </p>
          <p className="text-[10px] text-gray-400 mt-0.5">
            {t('{{count}} overdue bill(s)', { count: agingSummary.overdueCount })}
          </p>
        </div>
      </div>

      {/* Aging Bucket Pills */}
      {agingSummary.totalDueCount > 0 && (
        <div className="bg-white border border-gray-200/90 rounded-2xl p-3 flex flex-wrap items-center gap-2 shadow-2xs">
          <span className="text-[11px] font-semibold text-gray-500 flex items-center gap-1 px-1">
            <LuClock className="w-[18px] h-[18px]" /> {t('Payables Aging:')}
          </span>
          <button
            type="button"
            onClick={() => setAgingBucketFilter('all')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
              agingBucketFilter === 'all' ? 'bg-gray-900 text-white border-gray-900' : 'bg-gray-50 text-gray-700 border-gray-200'
            }`}
          >
            {t('All ({{count}})', { count: agingSummary.totalDueCount })}
          </button>
          {Object.values(agingSummary.buckets).map((b) => (
            <button
              key={b.label}
              type="button"
              onClick={() => setAgingBucketFilter(agingBucketFilter === b.label ? 'all' : b.label)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                agingBucketFilter === b.label
                  ? 'bg-gray-900 text-white border-gray-900'
                  : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
              }`}
            >
              {t(b.label)}: {b.count} (₹{b.amount.toLocaleString('en-IN')})
            </button>
          ))}
        </div>
      )}

      {/* Search & Status Filters */}
      <div className="bg-white border border-gray-200/90 rounded-2xl p-3.5 space-y-3 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[220px]">
            <LuSearch className="w-[18px] h-[18px] text-gray-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('Search Purchase #, Supplier Bill #, Supplier name or phone...')}
              className="w-full pl-9 pr-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-hidden"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                setStatusFilters([]);
                setPaymentModeFilters([]);
              }}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                statusFilters.length === 0 && paymentModeFilters.length === 0
                  ? 'bg-gray-900 text-white border-gray-900'
                  : 'bg-gray-50 text-gray-600 border-gray-200 theme-hover-item'
              }`}
            >
              {t('All')}
            </button>
            {['Paid', 'Partial', 'Unpaid', 'Overdue', 'Draft'].map((f) => {
              const active = statusFilters.includes(f);
              return (
                <button
                  key={f}
                  type="button"
                  onClick={() => setStatusFilters((prev) => toggleMultiFilterValue(prev, f))}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
                    active
                      ? 'bg-gray-900 text-white border-gray-900'
                      : 'bg-gray-50 text-gray-600 border-gray-200 theme-hover-item'
                  }`}
                >
                  {t(f)}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-100">
          <DateRangeFilterBar
            range={dateRange}
            onRangeChange={setDateRange}
            customStartDate={customStartDate}
            customEndDate={customEndDate}
            onCustomStartChange={setCustomStartDate}
            onCustomEndChange={setCustomEndDate}
            presets={SHORT_DATE_RANGE_PRESETS}
          />
          <MultiSelectFilter
            label={t('Supplier')}
            allLabel={t('All Suppliers')}
            searchable
            selected={supplierFilters}
            onChange={setSupplierFilters}
            options={supplierFilterOptions}
          />
          <MultiSelectFilter
            label={t('Payment Mode')}
            allLabel={t('All Modes')}
            selected={paymentModeFilters}
            onChange={setPaymentModeFilters}
            options={PURCHASE_PAYMENT_MODES.slice(0, 4).map((m) => ({ value: m, label: t(m) }))}
          />
          {(searchTerm || statusFilters.length > 0 || paymentModeFilters.length > 0 || supplierFilters.length > 0 || dateRange !== 'all' || agingBucketFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setStatusFilters([]);
                setPaymentModeFilters([]);
                setSupplierFilters([]);
                setDateRange('all');
                setCustomStartDate('');
                setCustomEndDate('');
                setAgingBucketFilter('all');
              }}
              className="px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 rounded-lg border border-rose-200 cursor-pointer ml-auto"
            >
              {t('Clear Filters')}
            </button>
          )}
        </div>

        {/* Table */}
        {pagedPurchases.length === 0 ? (
          <div className="py-12 text-center text-gray-400 space-y-2 border-t border-gray-100">
            <LuFileText className="w-8 h-8 mx-auto opacity-50" />
            <p className="text-xs font-semibold text-gray-600">{t('No purchase invoices found')}</p>
            <p className="text-[11px]">{t('Create a Purchase Entry to record incoming stock and supplier bills.')}</p>
          </div>
        ) : (
          <div className="border border-gray-200 rounded-xl overflow-hidden">
            <div className="md:hidden divide-y divide-gray-100 text-xs">
              {pagedPurchases.map((pur) => {
                const pid = pur.id || pur._id;
                const aging = computePurchaseAging(pur);
                const due = Number(pur.dueAmount) || 0;
                const isDraft = pur.status === 'DRAFT';
                return (
                  <div key={pid} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => onSelectPurchaseDoc && onSelectPurchaseDoc({ ...pur, _docKind: 'purchase' })}
                            className="font-mono font-bold text-gray-900 hover:underline cursor-pointer"
                          >
                            {pur.purchaseNumber}
                          </button>
                          {isDraft ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-gray-100 text-gray-700 border border-gray-200">
                              {t('DRAFT PO')}
                            </span>
                          ) : due <= 0.01 ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              {t('PAID')} ({t(pur.paymentMode)})
                            </span>
                          ) : aging.isOverdue ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                              {t('OVERDUE')}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                              {pur.status === 'PAID_PARTIAL' ? t('PARTIAL') : t('UNPAID')}
                            </span>
                          )}
                        </div>
                        <p className="font-semibold text-gray-900 mt-1 truncate">{pur.supplier?.name || t('Walk-in Supplier')}</p>
                        <p className="text-[10px] font-mono text-gray-500">
                          {formatDisplayDateIN(pur.date || pur.createdAt)}
                          {pur.supplierInvoiceNumber ? ` • ${t('Bill')}: ${pur.supplierInvoiceNumber}` : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono font-bold text-gray-950">
                          ₹{(Number(pur.grandTotal) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </p>
                        {due > 0 && (
                          <p className="font-mono text-[10px] text-rose-600 font-bold">
                            {t('Due')} ₹{due.toLocaleString('en-IN')}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-gray-100 flex-wrap">
                      <span className="text-[10px] font-mono text-gray-500">
                        {t('Paid')} ₹{(Number(pur.paidAmount) || 0).toLocaleString('en-IN')} • {t('ITC')} ₹{(Number(pur.taxTotal) || 0).toLocaleString('en-IN')}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onSelectPurchaseDoc && onSelectPurchaseDoc({ ...pur, _docKind: 'purchase' })}
                          className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 cursor-pointer"
                          title={t('View / Print Purchase Invoice')}
                        >
                          <LuEye className="w-[18px] h-[18px]" />
                        </button>
                        {isDraft && (
                          <button
                            type="button"
                            disabled={convertingId === pid}
                            onClick={() => handleConvertDraft(pur)}
                            className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-60"
                          >
                            {convertingId === pid ? <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" /> : <LuArrowRight className="w-[18px] h-[18px]" />}
                            <span>{t('Receive')}</span>
                          </button>
                        )}
                        {!isDraft && due > 0.01 && (
                          <button
                            type="button"
                            onClick={() => handleOpenQuickPay(pur)}
                            className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <LuWallet className="w-[18px] h-[18px]" />
                            <span>{t('Pay')}</span>
                          </button>
                        )}
                        {!isDraft && onReturnPurchase && (
                          <button
                            type="button"
                            onClick={() => onReturnPurchase(pur)}
                            className="p-1.5 rounded-lg border border-gray-200 bg-white text-amber-700 cursor-pointer"
                            title={t('Purchase Return')}
                          >
                            <LuRotateCcw className="w-[18px] h-[18px]" />
                          </button>
                        )}
                        {onEditPurchase && (
                          <button
                            type="button"
                            onClick={() => onEditPurchase(pur)}
                            className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 cursor-pointer"
                            title={t('Edit Purchase')}
                          >
                            <LuPenLine className="w-[18px] h-[18px]" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDeletingPurchase(pur)}
                          className="p-1.5 rounded-lg border border-gray-200 bg-white text-rose-600 cursor-pointer"
                          title={t('Delete Purchase')}
                        >
                          <LuTrash2 className="w-[18px] h-[18px]" />
                        </button>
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
                    <th className="px-3.5 py-2.5">{t('Purchase #')}</th>
                    <th className="px-3.5 py-2.5">{t('Date & Due')}</th>
                    <th className="px-3.5 py-2.5">{t('Supplier')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('Taxable / GST')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('Total')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('Paid / Due')}</th>
                    <th className="px-3.5 py-2.5">{t('Status')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {pagedPurchases.map((pur) => {
                    const pid = pur.id || pur._id;
                    const aging = computePurchaseAging(pur);
                    const due = Number(pur.dueAmount) || 0;
                    const isDraft = pur.status === 'DRAFT';

                    return (
                      <tr key={pid} className="hover:bg-gray-50/70">
                        <td className="px-3.5 py-3">
                          <button
                            type="button"
                            onClick={() => onSelectPurchaseDoc && onSelectPurchaseDoc({ ...pur, _docKind: 'purchase' })}
                            className="font-mono font-bold text-gray-900 hover:underline cursor-pointer"
                          >
                            {pur.purchaseNumber}
                          </button>
                          {pur.supplierInvoiceNumber && (
                            <p className="text-[10px] font-mono text-gray-500">
                              {t('Bill')}: {pur.supplierInvoiceNumber}
                            </p>
                          )}
                        </td>
                        <td className="px-3.5 py-3 font-mono text-[11px]">
                          <p className="text-gray-800">{formatDisplayDateIN(pur.date || pur.createdAt)}</p>
                          {!isDraft && due > 0 && (
                            <p className={`text-[10px] ${aging.isOverdue ? 'text-rose-600 font-semibold' : 'text-gray-400'}`}>
                              {t('Due')}: {aging.dueDateIso ? formatDisplayDateIN(aging.dueDate) : '-'}
                              {aging.isOverdue ? ` (${t('{{days}}d overdue', { days: aging.daysOverdue })})` : ''}
                            </p>
                          )}
                        </td>
                        <td className="px-3.5 py-3">
                          <p className="font-semibold text-gray-900">{pur.supplier?.name || t('Walk-in Supplier')}</p>
                          <p className="text-[10px] text-gray-500 font-mono">
                            {pur.supplier?.phone || '-'}{pur.supplier?.gstin ? ` • ${pur.supplier.gstin}` : ''}
                          </p>
                        </td>
                        <td className="px-3.5 py-3 text-right font-mono text-[11px]">
                          <p className="text-gray-700">₹{(Number(pur.subTotal) || 0).toLocaleString('en-IN')}</p>
                          <p className="text-[10px] text-gray-400">
                            {t('ITC')} ₹{(Number(pur.taxTotal) || 0).toLocaleString('en-IN')}
                          </p>
                        </td>
                        <td className="px-3.5 py-3 text-right font-mono font-bold text-gray-950">
                          ₹{(Number(pur.grandTotal) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          {Number(pur.returnedAmount) > 0 && (
                            <p className="text-[10px] text-amber-700 font-normal">
                              {t('Ret')}: ₹{Number(pur.returnedAmount).toLocaleString('en-IN')}
                            </p>
                          )}
                        </td>
                        <td className="px-3.5 py-3 text-right font-mono text-[11px]">
                          <p className="text-emerald-700 font-semibold">
                            {t('Paid')} ₹{(Number(pur.paidAmount) || 0).toLocaleString('en-IN')}
                          </p>
                          {due > 0 && (
                            <p className="text-rose-600 font-bold">
                              {t('Due')} ₹{due.toLocaleString('en-IN')}
                            </p>
                          )}
                        </td>
                        <td className="px-3.5 py-3">
                          {isDraft ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-gray-100 text-gray-700 border border-gray-200">
                              {t('DRAFT PO')}
                            </span>
                          ) : due <= 0.01 ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              {t('PAID')} ({t(pur.paymentMode)})
                            </span>
                          ) : aging.isOverdue ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                              {t('OVERDUE')}
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                              {pur.status === 'PAID_PARTIAL' ? t('PARTIAL') : t('UNPAID')}
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-3">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => onSelectPurchaseDoc && onSelectPurchaseDoc({ ...pur, _docKind: 'purchase' })}
                              title={t('View / Print Purchase Invoice')}
                              className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 theme-hover-item cursor-pointer"
                            >
                              <LuEye className="w-[18px] h-[18px]" />
                            </button>

                            {isDraft && (
                              <button
                                type="button"
                                disabled={convertingId === pid}
                                onClick={() => handleConvertDraft(pur)}
                                title={t('Receive Stock & Convert to Purchase Invoice')}
                                className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-60"
                              >
                                {convertingId === pid ? <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" /> : <LuArrowRight className="w-[18px] h-[18px]" />}
                                <span>{t('Receive')}</span>
                              </button>
                            )}

                            {!isDraft && due > 0.01 && (
                              <button
                                type="button"
                                onClick={() => handleOpenQuickPay(pur)}
                                title={t('Pay Supplier Due')}
                                className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                              >
                                <LuWallet className="w-[18px] h-[18px]" />
                                <span>{t('Pay')}</span>
                              </button>
                            )}

                            {!isDraft && onReturnPurchase && (
                              <button
                                type="button"
                                onClick={() => onReturnPurchase(pur)}
                                title={t('Purchase Return (Debit Note)')}
                                className="p-1.5 rounded-lg border border-gray-200 bg-white text-amber-700 hover:bg-amber-50 cursor-pointer"
                              >
                                <LuRotateCcw className="w-[18px] h-[18px]" />
                              </button>
                            )}

                            {onEditPurchase && (
                              <button
                                type="button"
                                onClick={() => onEditPurchase(pur)}
                                title={t('Edit Purchase')}
                                className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 theme-hover-item cursor-pointer"
                              >
                                <LuPenLine className="w-[18px] h-[18px]" />
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => setDeletingPurchase(pur)}
                              title={t('Delete Purchase')}
                              className="p-1.5 rounded-lg border border-gray-200 bg-white text-rose-600 hover:bg-rose-50 cursor-pointer"
                            >
                              <LuTrash2 className="w-[18px] h-[18px]" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              currentPage={safePage}
              totalItems={filtered.length}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              label={t('purchases')}
            />
          </div>
        )}
      </div>

      {/* Record Payment Modal */}
      {payingPurchase && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmQuickPay}
            className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-md w-full overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-gray-900">{t('Record Purchase Payment')}</h3>
                <p className="text-[11px] text-gray-500">
                  {payingPurchase.purchaseNumber} • {payingPurchase.supplier?.name || 'Walk-in Supplier'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayingPurchase(null)}
                className="p-1 text-gray-400 hover:text-gray-800 cursor-pointer"
              >
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between">
                <span className="font-semibold text-rose-800">{t('Balance Due')}</span>
                <span className="font-mono font-bold text-rose-900 text-sm">
                  ₹{(Number(payingPurchase.dueAmount) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Amount Paying (₹) *')}</label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  required
                  value={payAmountInput}
                  onChange={(e) => setPayAmountInput(e.target.value)}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono font-bold"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Payment Method')}</label>
                  <select
                    value={payMethodInput}
                    onChange={(e) => setPayMethodInput(e.target.value)}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                  >
                    {['Cash', 'UPI', 'Bank Transfer', 'Card', 'Cheque'].map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('UTR / Ref #')}</label>
                  <input
                    type="text"
                    value={payUtrInput}
                    onChange={(e) => setPayUtrInput(e.target.value)}
                    placeholder={t('Optional ref')}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono"
                  />
                </div>
              </div>
              <PaymentAccountSelector
                financialAccounts={financialAccounts}
                paymentMode={payMethodInput}
                accountId={payAccountIdInput}
                onChangeAccountId={setPayAccountIdInput}
              />
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Note')}</label>
                <input
                  type="text"
                  value={payNoteInput}
                  onChange={(e) => setPayNoteInput(e.target.value)}
                  placeholder={t('Optional remark')}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-100 flex items-center justify-between gap-2">
              {onPayPurchase && (
                <button
                  type="button"
                  onClick={() => {
                    const target = payingPurchase;
                    setPayingPurchase(null);
                    onPayPurchase(target);
                  }}
                  className="text-[11px] font-semibold theme-text hover:underline cursor-pointer"
                >
                  {t('Open in Payment Center →')}
                </button>
              )}
              <div className="flex gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => setPayingPurchase(null)}
                  className="px-3.5 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold cursor-pointer"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isRecordingPayment}
                  className="px-4 py-2 rounded-xl bg-gray-900 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {isRecordingPayment ? t('Saving...') : t('Confirm Payment')}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingPurchase && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center shrink-0">
                <LuTriangleAlert className="w-[18px] h-[18px] text-rose-600" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-gray-900">{t('Delete {{purchaseNumber}}?', { purchaseNumber: deletingPurchase.purchaseNumber })}</h3>
                <p className="text-xs text-gray-600 mt-1">
                  {t('This will reverse purchased quantities from product stock and adjust the supplier payable ledger.')}
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingPurchase(null)}
                className="px-4 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleDeletePurchase}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {isDeleting ? t('Deleting...') : t('Delete Purchase')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
