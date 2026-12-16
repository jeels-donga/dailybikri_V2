import React, { useState, useMemo, useEffect } from 'react';
import {
  LuSearch,
  LuCalendar,
  LuDownload,
  LuEye,
  LuPenLine,
  LuTrash2,
  LuPlus,
  LuCircleCheckBig,
  LuTriangleAlert,
  LuX
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
import { usePageHeader } from '../utils/pageHeader';
import { formatDisplayDateIN } from '../../shared/invoiceAutomation';
import { computeSupplierPaymentHistory } from '../../shared/supplierAutomation';
import MultiSelectFilter from './common/MultiSelectFilter';
import PaymentAccountSelector from './common/PaymentAccountSelector';
import { resolveSelectedAccountPayload } from '../../shared/cashBankAutomation';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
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

const DATE_PRESETS = [
  { id: 'all', label: 'All Time' },
  { id: 'today', label: 'Today' },
  { id: '7days', label: '7 Days' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'custom', label: 'Custom' }
];

export default function SupplierPaymentHistoryScreen({
  suppliers = [],
  purchases = [],
  purchasePayments = [],
  financialAccounts = [],
  token,
  initialSupplier = null,
  onClearInitialSupplier,
  onPreviewDoc,
  onRefresh
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  usePageHeader('Supplier Payment History', 'Filter payment vouchers by supplier, method & period, view receipts, or reverse entries');
  const [selectedSupplierIds, setSelectedSupplierIds] = useState(() =>
    initialSupplier ? [String(initialSupplier.id || initialSupplier._id)] : []
  );
  const [methodFilters, setMethodFilters] = useState([]);
  const [dateFilter, setDateFilter] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [isRecordOpen, setIsRecordOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState(null);
  const [paySupId, setPaySupId] = useState('');
  const [payPurId, setPayPurId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Cash');
  const [payAccountId, setPayAccountId] = useState('');
  const [payUtr, setPayUtr] = useState('');
  const [payDate, setPayDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [payNote, setPayNote] = useState('');
  const [isSavingPay, setIsSavingPay] = useState(false);

  const [deletingPayment, setDeletingPayment] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    if (initialSupplier) {
      setSelectedSupplierIds([String(initialSupplier.id || initialSupplier._id)]);
      onClearInitialSupplier?.();
    }
  }, [initialSupplier]);

  useEffect(() => {
    setPage(1);
  }, [selectedSupplierIds, methodFilters, dateFilter, customStartDate, customEndDate, searchTerm]);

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

  const result = useMemo(
    () =>
      computeSupplierPaymentHistory({
        payments: purchasePayments,
        suppliers,
        supplierId: selectedSupplierIds,
        method: methodFilters,
        range: dateFilter,
        customStartDate,
        customEndDate,
        search: searchTerm
      }),
    [purchasePayments, suppliers, selectedSupplierIds, methodFilters, dateFilter, customStartDate, customEndDate, searchTerm]
  );

  const supplierBillsForModal = useMemo(() => {
    if (!paySupId || paySupId === 'walk-in') return [];
    const linkedIds = new Set(
      (editingPayment?.allocations || []).map((a) => String(a.purchaseId || '')).filter(Boolean)
    );
    if (editingPayment?.purchaseId) linkedIds.add(String(editingPayment.purchaseId));
    return (purchases || []).filter((p) => {
      if (p.status === 'DRAFT') return false;
      if (String(p.supplier?.id || '') !== String(paySupId)) return false;
      return Number(p.dueAmount) > 0.01 || linkedIds.has(String(p.id || p._id));
    });
  }, [purchases, paySupId, editingPayment]);

  const openEditPayment = (pm) => {
    if (!pm) return;
    if (isOptimisticRecord(pm)) {
      showToast('error', t('Could not update payment'));
      return;
    }
    const linkedPurId = pm.allocations?.length === 1
      ? (pm.allocations[0].purchaseId || '')
      : (pm.allocations?.length > 1 ? '' : (pm.purchaseId || ''));
    setEditingPayment(pm);
    setPaySupId(pm.supplierId || 'walk-in');
    setPayPurId(linkedPurId);
    setPayAmount(String(pm.amount || ''));
    setPayMethod(pm.method || 'Cash');
    setPayAccountId(pm.accountId || '');
    setPayUtr(pm.utr || '');
    setPayDate(toDateInputValue(pm.date || pm.createdAt));
    setPayNote(pm.note || '');
    setIsRecordOpen(true);
  };

  const handleRecordPayment = async (e) => {
    e.preventDefault();
    const amt = Number(payAmount);
    if (!amt || amt <= 0) return;

    const supId = paySupId || 'walk-in';
    const purId = payPurId || '';
    const supObj = suppliers.find((s) => getEntityId(s) === supId);
    const methodVal = payMethod;
    const { paymentAccountId: resolvedAccId, paymentAccountName: resolvedAccName } =
      resolveSelectedAccountPayload(financialAccounts, methodVal, payAccountId);
    const utrVal = payUtr.trim();
    const dateVal = payDate;
    const noteVal = payNote.trim();

    if (editingPayment) {
      setIsSavingPay(true);
      try {
        const pid = editingPayment.id || editingPayment._id;
        const res = await apiClient.put(
          `/api/purchase-payments/${pid}`,
          {
            supplierId: supId,
            purchaseId: purId,
            amount: amt,
            method: methodVal,
            paymentAccountId: resolvedAccId,
            paymentAccountName: resolvedAccName,
            utr: utrVal,
            date: dateVal,
            note: noteVal,
            allocationMode: purId ? 'specific' : 'fifo'
          },
          { headers: getAuthHeaders() }
        );
        const data = getApiData(res);
        if (res.ok && data.success) {
          showToast('success', t('Payment updated'));
          setIsRecordOpen(false);
          setEditingPayment(null);
          if (onRefresh) await onRefresh();
        } else {
          showToast('error', data.message || t('Could not update payment'));
        }
      } catch {
        showToast('error', t('Network error'));
      } finally {
        setIsSavingPay(false);
      }
      return;
    }

    const actions = [
      {
        type: 'create',
        domain: 'purchasePayments',
        tempItem: {
          id: createOptimisticId('ppay'),
          paymentNumber: 'PENDING',
          supplierId: supId,
          supplierName: supObj?.name || 'Walk-in Supplier',
          purchaseId: purId,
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
    if (supId !== 'walk-in') {
      actions.push({
        type: 'balanceDelta',
        domain: 'suppliers',
        targetId: supId,
        delta: -amt
      });
    }

    setIsRecordOpen(false);
    setIsSavingPay(false);
    showToast('success', t('Payment recorded'));

    void runOptimisticDomain({
      actions,
      request: async () => {
        const res = await apiClient.post(
          '/api/purchase-payments',
          {
            supplierId: supId,
            purchaseId: purId,
            amount: amt,
            method: methodVal,
            paymentAccountId: resolvedAccId,
            paymentAccountName: resolvedAccName,
            utr: utrVal,
            date: dateVal,
            note: noteVal,
            allocationMode: purId ? 'specific' : 'fifo'
          },
          { headers: getAuthHeaders(), silent: true }
        );
        return { res, data: getApiData(res) };
      },
      scope: 'purchases',
      errorMessage: t('Could not record payment'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Could not record payment'));
      }
    });
  };

  const handleDeletePayment = async () => {
    if (!deletingPayment) return;
    setIsDeleting(true);
    try {
      const res = await apiClient.delete(`/api/purchase-payments/${deletingPayment.id || deletingPayment._id}`, {
        headers: getAuthHeaders()
      });
      const data = getApiData(res);
      if (res.ok && data.success) {
        showToast('success', t('Reversed & deleted {{paymentNumber}}', { paymentNumber: deletingPayment.paymentNumber }));
        setDeletingPayment(null);
        if (onRefresh) await onRefresh();
      } else {
        showToast('error', data.message || t('Could not delete payment'));
      }
    } catch {
      showToast('error', t('Network error'));
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExportCsv = () => {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['Voucher #', 'Date', 'Supplier', 'Bill Allocations', 'Method', 'UTR / Ref', 'Amount', 'Note'];
    const rows = result.rows.map((pm) =>
      [
        pm.paymentNumber,
        formatDisplayDateIN(pm.date || pm.createdAt),
        pm.supplierName,
        pm.allocations?.length > 0
          ? pm.allocations.map((a) => `${a.purchaseNumber} (₹${a.amount})`).join('; ')
          : (pm.purchaseNumber || 'On Account'),
        pm.method,
        pm.utr || '',
        Number(pm.amount || 0).toFixed(2),
        pm.note || ''
      ]
        .map(esc)
        .join(',')
    );
    const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Supplier_Payment_History_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const { slice: pagedRows, safePage } = paginate(result.rows, page, pageSize);
  const { summary } = result;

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
            onClick={handleExportCsv}
            className="px-3.5 py-2.5 rounded-xl border border-gray-200 bg-white text-gray-700 theme-hover-item text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <LuDownload className="w-[18px] h-[18px]" />
            <span>{t('Export CSV')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const supId = selectedSupplierIds.length === 1 ? selectedSupplierIds[0] : (suppliers[0]?.id || suppliers[0]?._id || 'walk-in');
              const sup = suppliers.find((s) => String(s.id || s._id) === String(supId));
              setEditingPayment(null);
              setPaySupId(supId);
              setPayPurId('');
              setPayAmount(sup && Number(sup.balance) > 0 ? String(sup.balance) : '');
              setPayMethod('Cash');
              setPayUtr('');
              setPayDate(new Date().toISOString().split('T')[0]);
              setPayNote('');
              setIsRecordOpen(true);
            }}
            className="px-4 py-2.5 bg-gray-900 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <LuPlus className="w-[18px] h-[18px]" />
            <span>{t('Record Payment')}</span>
          </button>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Total Paid (Filtered)')}</p>
          <p className="text-xl font-bold font-mono text-emerald-700 mt-1">
            ₹{summary.totalAmount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </p>
          <p className="text-[10px] text-gray-400 mt-0.5">{t('{{count}} payment(s)', { count: summary.totalCount })}</p>
        </div>
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Cash Payments')}</p>
          <p className="text-xl font-bold font-mono text-gray-950 mt-1">
            ₹{summary.cashAmount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </p>
        </div>
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('UPI + Bank Transfer')}</p>
          <p className="text-xl font-bold font-mono text-blue-700 mt-1">
            ₹{(summary.upiAmount + summary.bankAmount).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </p>
          <p className="text-[10px] text-gray-400 mt-0.5">
            {t('UPI')} ₹{summary.upiAmount.toLocaleString('en-IN')} • {t('Bank')} ₹{summary.bankAmount.toLocaleString('en-IN')}
          </p>
        </div>
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Average Payment')}</p>
          <p className="text-xl font-bold font-mono text-gray-950 mt-1">
            ₹{summary.averageAmount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </p>
        </div>
      </div>

      {/* Filters + Table */}
      <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          <MultiSelectFilter
            label={t('Suppliers')}
            allLabel={t('All Suppliers ({{count}})', { count: suppliers.length })}
            searchable
            selected={selectedSupplierIds}
            onChange={setSelectedSupplierIds}
            options={suppliers.map((s) => ({
              value: String(s.id || s._id),
              label: `${s.name}${s.phone ? ` (${s.phone})` : ''}`
            }))}
          />

          <MultiSelectFilter
            label={t('Method')}
            allLabel={t('All Payment Methods')}
            selected={methodFilters}
            onChange={setMethodFilters}
            options={['Cash', 'UPI', 'Bank Transfer', 'Card', 'Cheque'].map((m) => ({
              value: m,
              label: t(m)
            }))}
          />

          <div className="relative">
            <LuSearch className="w-[18px] h-[18px] text-gray-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('Search Voucher #, UTR, Bill #, Note...')}
              className="w-full pl-8 pr-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <LuCalendar className="w-[18px] h-[18px] text-gray-400" />
          {DATE_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setDateFilter(p.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                dateFilter === p.id
                  ? 'bg-gray-900 text-white border-gray-900'
                  : 'bg-gray-50 text-gray-600 border-gray-200'
              }`}
            >
              {t(p.label)}
            </button>
          ))}
          {dateFilter === 'custom' && (
            <div className="flex items-center gap-2 ml-1">
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="px-2 py-1 bg-gray-50 border border-gray-200 rounded-lg text-xs font-mono"
              />
              <span className="text-xs text-gray-400">{t('to')}</span>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="px-2 py-1 bg-gray-50 border border-gray-200 rounded-lg text-xs font-mono"
              />
            </div>
          )}
        </div>

        {pagedRows.length === 0 ? (
          <p className="py-12 text-center text-xs text-gray-400 border-t border-gray-100">
            {t('No supplier payments match the selected filters.')}
          </p>
        ) : (
          <div className="border border-gray-200 rounded-xl overflow-hidden">
            <div className="md:hidden divide-y divide-gray-100 text-xs">
              {pagedRows.map((pm) => (
                <div key={pm.id || pm._id} className="p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold text-gray-900">{pm.paymentNumber}</span>
                        <span className="font-mono text-[11px] text-gray-400">{formatDisplayDateIN(pm.date || pm.createdAt)}</span>
                      </div>
                      <p className="font-semibold text-gray-800 mt-0.5 truncate">{pm.supplierName || t('Walk-in Supplier')}</p>
                      <p className="text-[11px] font-mono text-gray-600 mt-0.5 break-words">
                        {pm.allocations?.length > 0
                          ? pm.allocations.map((a) => `${a.purchaseNumber} (₹${a.amount})`).join(', ')
                          : (pm.purchaseNumber || t('On Account'))}
                      </p>
                      <p className="text-[10px] text-gray-400 mt-0.5">
                        {t(pm.method)}{pm.utr ? ` • ${t('Ref')}: ${pm.utr}` : ''}{pm.note ? ` • ${pm.note}` : ''}
                      </p>
                    </div>
                    <p className="font-mono font-bold text-emerald-700 shrink-0">
                      ₹{(Number(pm.amount) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </p>
                  </div>
                  <div className="flex items-center justify-end gap-1 pt-1.5 border-t border-gray-100">
                    {onPreviewDoc && (
                      <button
                        type="button"
                        onClick={() => onPreviewDoc({ ...pm, _docKind: 'payment' })}
                        className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 cursor-pointer"
                        title={t('View Voucher')}
                      >
                        <LuEye className="w-[18px] h-[18px]" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditPayment(pm)}
                      className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-700 cursor-pointer"
                      title={t('Edit Payment')}
                    >
                      <LuPenLine className="w-[18px] h-[18px]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingPayment(pm)}
                      className="p-1.5 rounded-lg border border-gray-200 bg-white text-rose-600 cursor-pointer"
                      title={t('Reverse Payment')}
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
                    <th className="px-3.5 py-2.5">{t('Bill Allocations')}</th>
                    <th className="px-3.5 py-2.5">{t('Method / Ref')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('Amount')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {pagedRows.map((pm) => (
                    <tr key={pm.id || pm._id} className="hover:bg-gray-50/70">
                      <td className="px-3.5 py-2.5 font-mono font-bold text-gray-900">{pm.paymentNumber}</td>
                      <td className="px-3.5 py-2.5 font-mono text-[11px]">
                        {formatDisplayDateIN(pm.date || pm.createdAt)}
                      </td>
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
                        {pm.note && <p className="text-[10px] text-gray-400 truncate max-w-[180px]">{pm.note}</p>}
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
                              title={t('View Voucher')}
                            >
                              <LuEye className="w-[18px] h-[18px]" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditPayment(pm)}
                            className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-700 theme-hover-item cursor-pointer"
                            title={t('Edit Payment')}
                          >
                            <LuPenLine className="w-[18px] h-[18px]" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingPayment(pm)}
                            className="p-1.5 rounded-lg border border-gray-200 bg-white text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title={t('Reverse Payment')}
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
              currentPage={safePage}
              totalItems={result.rows.length}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              label={t('payments')}
            />
          </div>
        )}
      </div>

      {/* Record Payment Modal */}
      {isRecordOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleRecordPayment}
            className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-md w-full overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-gray-900">
                {editingPayment
                  ? `${t('Edit Payment')} • ${editingPayment.paymentNumber}`
                  : t('Record Supplier Payment')}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsRecordOpen(false);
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
                  value={paySupId}
                  onChange={(e) => {
                    setPaySupId(e.target.value);
                    setPayPurId('');
                  }}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                >
                  <option value="walk-in">{t('Walk-in Supplier')}</option>
                  {suppliers.map((s) => (
                    <option key={s.id || s._id} value={s.id || s._id}>
                      {s.name} ({t('Due')} ₹{(Number(s.balance) || 0).toLocaleString('en-IN')})
                    </option>
                  ))}
                </select>
              </div>
              {supplierBillsForModal.length > 0 && (
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Apply to Bill')}</label>
                  <select
                    value={payPurId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPayPurId(val);
                      if (val && !editingPayment) {
                        const matched = supplierBillsForModal.find((b) => String(b.id || b._id) === val);
                        if (matched) setPayAmount(String(matched.dueAmount));
                      }
                    }}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                  >
                    <option value="">{t('Auto-allocate oldest open bills (FIFO)')}</option>
                    {supplierBillsForModal.map((b) => (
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
                      <option key={m} value={m}>{t(m)}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('UTR / Ref #')}</label>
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
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-100 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsRecordOpen(false);
                  setEditingPayment(null);
                }}
                className="px-3.5 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                disabled={isSavingPay}
                className="px-4 py-2 rounded-xl bg-gray-900 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {isSavingPay
                  ? t('Saving...')
                  : editingPayment
                    ? t('Save Changes')
                    : t('Save Payment')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation */}
      {deletingPayment && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-md w-full p-5 space-y-4">
            <h3 className="text-sm font-bold text-gray-900">{t('Reverse & Delete {{paymentNumber}}?', { paymentNumber: deletingPayment.paymentNumber })}</h3>
            <p className="text-xs text-gray-600">
              {t('This will restore ₹{{amount}} back to linked bills and supplier payable balance.', { amount: (Number(deletingPayment.amount) || 0).toLocaleString('en-IN') })}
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
                disabled={isDeleting}
                onClick={handleDeletePayment}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {isDeleting ? t('Reversing...') : t('Reverse Payment')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
