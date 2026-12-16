import React, { useState, useMemo, useEffect } from 'react';
import {
  LuSearch,
  LuWallet,
  LuChevronDown,
  LuChevronUp,
  LuDownload,
  LuTriangleAlert,
  LuCircleCheckBig,
  LuX,
  LuBookOpen
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
import { usePageHeader } from '../utils/pageHeader';
import PaymentAccountSelector from './common/PaymentAccountSelector';
import { resolveSelectedAccountPayload } from '../../shared/cashBankAutomation';
import { formatDisplayDateIN } from '../../shared/invoiceAutomation';
import { computeSupplierOutstandingSummary } from '../../shared/supplierAutomation';
import { toggleMultiFilterValue } from '../../shared/filterUtils';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId } from '../utils/liveSync';
import { apiClient, getApiData } from '../utils/apiClient';

export default function SupplierOutstandingScreen({
  suppliers = [],
  purchases = [],
  financialAccounts = [],
  token,
  initialSupplier = null,
  onClearInitialSupplier,
  onRefresh,
  onOpenLedger
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  usePageHeader('Supplier Outstanding & Aging', 'Monitor accounts payable, overdue aging buckets, credit limit alerts & one-click bill settlement');
  const [searchTerm, setSearchTerm] = useState(initialSupplier?.name || '');
  const [bucketFilters, setBucketFilters] = useState([]); // [] = ALL | ['OVERDUE', 'OVER_LIMIT', 'Current', '1-7 Days', '8-15 Days', '16-30 Days', '30+ Days']
  const [expandedId, setExpandedId] = useState(initialSupplier ? String(initialSupplier.id || initialSupplier._id) : '');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [payModal, setPayModal] = useState(null); // { supplierId, supplierName, purchaseId, purchaseNumber, dueAmount }
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Cash');
  const [payAccountId, setPayAccountId] = useState('');
  const [payUtr, setPayUtr] = useState('');
  const [payDate, setPayDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [payNote, setPayNote] = useState('');
  const [isSavingPay, setIsSavingPay] = useState(false);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    if (initialSupplier) {
      setSearchTerm(initialSupplier.name || '');
      setExpandedId(String(initialSupplier.id || initialSupplier._id || ''));
      onClearInitialSupplier?.();
    }
  }, [initialSupplier]);

  useEffect(() => {
    setPage(1);
  }, [searchTerm, bucketFilters]);

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const outstanding = useMemo(
    () => computeSupplierOutstandingSummary({ suppliers, purchases }),
    [suppliers, purchases]
  );

  const filteredRows = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    return outstanding.dueRows.filter((row) => {
      if (bucketFilters.length > 0) {
        const matchesBucket = bucketFilters.some((bf) => {
          if (bf === 'OVERDUE') return row.overdueAmount > 0.01;
          if (bf === 'OVER_LIMIT') return Boolean(row.isOverCreditLimit);
          if (bf === 'Current') return row.buckets.current > 0.01;
          if (bf === '1-7 Days') return row.buckets.d1_7 > 0.01;
          if (bf === '8-15 Days') return row.buckets.d8_15 > 0.01;
          if (bf === '16-30 Days') return row.buckets.d16_30 > 0.01;
          if (bf === '30+ Days') return row.buckets.d30Plus > 0.01;
          return false;
        });
        if (!matchesBucket) return false;
      }
      if (!q) return true;
      return (
        (row.name || '').toLowerCase().includes(q) ||
        (row.phone || '').includes(q) ||
        (row.gstin || '').toLowerCase().includes(q)
      );
    });
  }, [outstanding.dueRows, searchTerm, bucketFilters]);

  const openPayment = ({ supplierId, supplierName, purchaseId = '', purchaseNumber = '', dueAmount = 0 }) => {
    setPayModal({ supplierId, supplierName, purchaseId, purchaseNumber, dueAmount });
    setPayAmount(dueAmount > 0 ? String(dueAmount) : '');
    setPayMethod('Cash');
    setPayAccountId('');
    setPayUtr('');
    setPayDate(new Date().toISOString().split('T')[0]);
    setPayNote(purchaseNumber ? t('Settlement for {{purchaseNumber}}', { purchaseNumber }) : t('Outstanding settlement'));
  };

  const handleConfirmPay = async (e) => {
    e.preventDefault();
    const amt = Number(payAmount);
    if (!payModal || !amt) return;

    const modalSnap = { ...payModal };
    const supIdRaw = modalSnap.supplierId || '';
    const isRealSup = Boolean(supIdRaw && !supIdRaw.startsWith('walkin_') && supIdRaw !== 'walk-in');
    const supId = isRealSup ? supIdRaw : 'walk-in';
    const purchaseId = modalSnap.purchaseId || '';
    const methodVal = payMethod;
    const { paymentAccountId: resolvedAccId, paymentAccountName: resolvedAccName } =
      resolveSelectedAccountPayload(financialAccounts, methodVal, payAccountId);
    const utrVal = payUtr.trim();
    const dateVal = payDate;
    const noteVal = payNote.trim();
    const authToken = token || localStorage.getItem('ezo_token');

    const actions = [
      {
        type: 'create',
        domain: 'purchasePayments',
        tempItem: {
          id: createOptimisticId('ppay'),
          paymentNumber: 'PENDING',
          supplierId: supId,
          supplierName: modalSnap.supplierName || '',
          purchaseId,
          purchaseNumber: modalSnap.purchaseNumber || '',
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
    const targetPurchase = purchaseId
      ? (purchases || []).find((p) => getEntityId(p) === purchaseId)
      : null;
    if (targetPurchase) {
      const nextPaid = (Number(targetPurchase.paidAmount) || 0) + amt;
      const total = Number(targetPurchase.totalAmount) || 0;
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

    setPayModal(null);
    setIsSavingPay(false);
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
            allocationMode: purchaseId ? 'specific' : 'fifo'
          },
          {
            headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
            silent: true
          }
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

  const handleExportCsv = () => {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['Supplier', 'Phone', 'GSTIN', 'Open Bills', 'Payable Balance', 'Overdue Amount', 'Max Days Overdue', 'Credit Limit'];
    const rows = filteredRows.map((r) =>
      [
        r.name,
        r.phone,
        r.gstin,
        r.openBillsCount,
        r.payableBalance.toFixed(2),
        r.overdueAmount.toFixed(2),
        r.maxDaysOverdue,
        r.creditLimit.toFixed(2)
      ]
        .map(esc)
        .join(',')
    );
    const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Supplier_Outstanding_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const { slice: pagedRows, safePage } = paginate(filteredRows, page, pageSize);
  const { summary } = outstanding;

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
            className="px-3.5 py-2.5 bg-gray-900 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <LuDownload className="w-[18px] h-[18px]" />
            <span>{t('Export CSV')}</span>
          </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Total Payable Outstanding')}</p>
          <p className="text-xl font-bold font-mono text-rose-700 mt-1">
            ₹{summary.totalPayableOutstanding.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </p>
          <p className="text-[10px] text-gray-400 mt-0.5">{t('{{count}} supplier(s) with due', { count: summary.totalSuppliersWithDue })}</p>
        </div>
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Overdue Payables')}</p>
          <p className="text-xl font-bold font-mono text-amber-700 mt-1">
            ₹{summary.totalOverdueAmount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </p>
          <p className="text-[10px] text-gray-400 mt-0.5">{t('{{count}} supplier(s) overdue', { count: summary.overdueSuppliersCount })}</p>
        </div>
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Open Bills Due')}</p>
          <p className="text-xl font-bold font-mono text-gray-950 mt-1">
            ₹{summary.totalOpenBillsDue.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </p>
          <p className="text-[10px] text-gray-400 mt-0.5">{t('Tracked across purchase bills')}</p>
        </div>
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Over Credit Limit')}</p>
          <p className="text-xl font-bold font-mono text-rose-600 mt-1">{summary.overCreditLimitCount}</p>
          <p className="text-[10px] text-gray-400 mt-0.5">{t('Suppliers exceeding limit')}</p>
        </div>
      </div>

      {/* Aging Bucket Filter Pills */}
      <div className="bg-white border border-gray-200/90 rounded-2xl p-3.5 space-y-3 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[220px]">
            <LuSearch className="w-[18px] h-[18px] text-gray-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('Search supplier name, phone, GSTIN...')}
              className="w-full pl-9 pr-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setBucketFilters([])}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                bucketFilters.length === 0
                  ? 'bg-gray-900 text-white border-gray-900'
                  : 'bg-gray-50 text-gray-600 border-gray-200 theme-hover-item'
              }`}
            >
              {t('All Due ({{count}})', { count: summary.totalSuppliersWithDue })}
            </button>
            {[
              { id: 'OVERDUE', label: t('Overdue ({{count}})', { count: summary.overdueSuppliersCount }) },
              { id: 'OVER_LIMIT', label: t('Over Limit ({{count}})', { count: summary.overCreditLimitCount }) },
              ...Object.values(summary.buckets).map((b) => ({
                id: b.label,
                label: `${t(b.label)}: ₹${b.amount.toLocaleString('en-IN')}`
              }))
            ].map((f) => {
              const active = bucketFilters.includes(f.id);
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setBucketFilters((prev) => toggleMultiFilterValue(prev, f.id))}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                    active
                      ? 'bg-gray-900 text-white border-gray-900'
                      : 'bg-gray-50 text-gray-600 border-gray-200 theme-hover-item'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Outstanding Table */}
        {pagedRows.length === 0 ? (
          <div className="py-12 text-center text-gray-400 space-y-2 border-t border-gray-100">
            <LuCircleCheckBig className="w-8 h-8 mx-auto text-emerald-500 opacity-70" />
            <p className="text-xs font-semibold text-gray-600">{t('No outstanding supplier balances in this filter!')}</p>
          </div>
        ) : (
          <div className="border border-gray-200 rounded-xl overflow-hidden">
            <div className="md:hidden divide-y divide-gray-100 text-xs">
              {pagedRows.map((row) => {
                const isOpen = expandedId === row.id;
                return (
                  <div key={row.id} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-bold text-gray-900">{row.name}</p>
                          {row.isOverCreditLimit && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-100 text-rose-700 border border-rose-200">
                              {t('OVER LIMIT')}
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] font-mono text-gray-500 mt-0.5">
                          {row.phone || '-'}{row.oldestDueDateIso ? ` • ${t('Oldest due')}: ${row.oldestDueDateIso}` : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono font-bold text-rose-600">
                          ₹{row.payableBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </p>
                        {row.overdueAmount > 0 && (
                          <p className="text-[10px] font-mono text-amber-700 font-semibold">
                            {t('Overdue')}: ₹{row.overdueAmount.toLocaleString('en-IN')}{row.maxDaysOverdue > 0 ? ` (${t('{{days}}d', { days: row.maxDaysOverdue })})` : ''}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-gray-100 flex-wrap">
                      <span className="text-[10px] font-mono text-gray-500">
                        {t('{{count}} open bill(s)', { count: row.openBillsCount })} • {row.creditLimit > 0 ? t('Cap ₹{{cap}} ({{pct}}%)', { cap: row.creditLimit.toLocaleString('en-IN'), pct: row.creditUtilizationPct }) : t('No cap')}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            openPayment({
                              supplierId: row.id,
                              supplierName: row.name,
                              dueAmount: row.payableBalance
                            })
                          }
                          className="px-2.5 py-1 rounded-lg bg-gray-900 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <LuWallet className="w-[18px] h-[18px]" />
                          <span>{t('Settle')}</span>
                        </button>
                        {onOpenLedger && !row.id.startsWith('walkin_') && (
                          <button
                            type="button"
                            onClick={() => {
                              const supObj = suppliers.find((s) => String(s.id || s._id) === row.id);
                              if (supObj) onOpenLedger(supObj);
                            }}
                            title={t('Open Supplier Ledger')}
                            className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 cursor-pointer"
                          >
                            <LuBookOpen className="w-[18px] h-[18px]" />
                          </button>
                        )}
                        {row.openBills.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setExpandedId(isOpen ? '' : row.id)}
                            className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 cursor-pointer"
                            title={t('Expand Open Bills')}
                          >
                            {isOpen ? <LuChevronUp className="w-[18px] h-[18px]" /> : <LuChevronDown className="w-[18px] h-[18px]" />}
                          </button>
                        )}
                      </div>
                    </div>
                    {isOpen && row.openBills.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        {row.openBills.map((b) => (
                          <div
                            key={b.id}
                            className="flex flex-wrap items-center justify-between gap-2 bg-gray-50 px-2.5 py-2 rounded-lg border border-gray-200 text-[11px]"
                          >
                            <div className="font-mono min-w-0">
                              <span className="font-bold text-gray-900">{b.purchaseNumber}</span>
                              {b.supplierInvoiceNumber ? ` • ${t('Ref')}: ${b.supplierInvoiceNumber}` : ''}
                              <p className="text-[10px] text-gray-500">
                                {t('Bill')}: {formatDisplayDateIN(b.date)} • {t('Due')}: {b.dueDateIso}
                                {b.isOverdue ? ` (${t('{{days}}d overdue', { days: b.daysOverdue })})` : ''}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-mono font-bold text-rose-600">
                                {t('Due')} ₹{b.dueAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  openPayment({
                                    supplierId: row.id,
                                    supplierName: row.name,
                                    purchaseId: b.id,
                                    purchaseNumber: b.purchaseNumber,
                                    dueAmount: b.dueAmount
                                  })
                                }
                                className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-semibold cursor-pointer"
                              >
                                {t('Pay Bill')}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-gray-50 text-gray-600 font-semibold border-b border-gray-200 text-[11px]">
                  <tr>
                    <th className="px-3.5 py-2.5">{t('Supplier')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('Open Bills')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('Overdue')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('Credit Limit')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('Net Payable')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {pagedRows.map((row) => {
                    const isOpen = expandedId === row.id;
                    return (
                      <React.Fragment key={row.id}>
                        <tr className="hover:bg-gray-50/70">
                          <td className="px-3.5 py-3">
                            <div className="flex items-center gap-2">
                              <p className="font-bold text-gray-900">{row.name}</p>
                              {row.isOverCreditLimit && (
                                <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-rose-100 text-rose-700 border border-rose-200">
                                  {t('OVER LIMIT')}
                                </span>
                              )}
                            </div>
                            <p className="text-[10px] font-mono text-gray-500">
                              {row.phone || '-'}{row.oldestDueDateIso ? ` • ${t('Oldest due')}: ${row.oldestDueDateIso}` : ''}
                            </p>
                          </td>
                          <td className="px-3.5 py-3 text-right font-mono">
                            <p className="font-semibold">{row.openBillsCount}</p>
                            <p className="text-[10px] text-gray-400">₹{row.openBillsDue.toLocaleString('en-IN')}</p>
                          </td>
                          <td className="px-3.5 py-3 text-right font-mono">
                            <p className={`font-bold ${row.overdueAmount > 0 ? 'text-amber-700' : 'text-gray-400'}`}>
                              ₹{row.overdueAmount.toLocaleString('en-IN')}
                            </p>
                            {row.maxDaysOverdue > 0 && (
                              <p className="text-[10px] text-rose-600 font-semibold">{t('{{days}}d overdue', { days: row.maxDaysOverdue })}</p>
                            )}
                          </td>
                          <td className="px-3.5 py-3 text-right font-mono text-[11px]">
                            {row.creditLimit > 0 ? (
                              <div>
                                <p>₹{row.creditLimit.toLocaleString('en-IN')}</p>
                                <p className={`text-[10px] ${row.isOverCreditLimit ? 'text-rose-600 font-bold' : 'text-gray-400'}`}>
                                  {t('{{pct}}% used', { pct: row.creditUtilizationPct })}
                                </p>
                              </div>
                            ) : (
                              <span className="text-gray-400">{t('No cap')}</span>
                            )}
                          </td>
                          <td className="px-3.5 py-3 text-right font-mono font-bold text-rose-600">
                            ₹{row.payableBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </td>
                          <td className="px-3.5 py-3">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  openPayment({
                                    supplierId: row.id,
                                    supplierName: row.name,
                                    dueAmount: row.payableBalance
                                  })
                                }
                                className="px-2.5 py-1.5 rounded-lg bg-gray-900 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                              >
                                <LuWallet className="w-[18px] h-[18px]" />
                                <span>{t('Settle')}</span>
                              </button>
                              {onOpenLedger && !row.id.startsWith('walkin_') && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const supObj = suppliers.find((s) => String(s.id || s._id) === row.id);
                                    if (supObj) onOpenLedger(supObj);
                                  }}
                                  title={t('Open Supplier Ledger')}
                                  className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 theme-hover-item cursor-pointer"
                                >
                                  <LuBookOpen className="w-[18px] h-[18px]" />
                                </button>
                              )}
                              {row.openBills.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setExpandedId(isOpen ? '' : row.id)}
                                  className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 cursor-pointer"
                                  title={t('Expand Open Bills')}
                                >
                                  {isOpen ? <LuChevronUp className="w-[18px] h-[18px]" /> : <LuChevronDown className="w-[18px] h-[18px]" />}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                        {isOpen && row.openBills.length > 0 && (
                          <tr className="bg-gray-50/70">
                            <td colSpan={6} className="px-4 py-3">
                              <div className="space-y-1.5">
                                {row.openBills.map((b) => (
                                  <div
                                    key={b.id}
                                    className="flex flex-wrap items-center justify-between gap-2 bg-white px-3 py-2 rounded-lg border border-gray-200 text-[11px]"
                                  >
                                    <div className="font-mono">
                                      <span className="font-bold text-gray-900">{b.purchaseNumber}</span>
                                      {b.supplierInvoiceNumber ? ` • ${t('Ref')}: ${b.supplierInvoiceNumber}` : ''}
                                      <span className="text-gray-500">
                                        {' '}• {t('Bill')}: {formatDisplayDateIN(b.date)} • {t('Due')}: {b.dueDateIso}
                                      </span>
                                      {b.isOverdue && (
                                        <span className="ml-2 px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-semibold">
                                          {t('{{days}}d overdue', { days: b.daysOverdue })}
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-3">
                                      <span className="font-mono font-bold text-rose-600">
                                        {t('Due')} ₹{b.dueAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          openPayment({
                                            supplierId: row.id,
                                            supplierName: row.name,
                                            purchaseId: b.id,
                                            purchaseNumber: b.purchaseNumber,
                                            dueAmount: b.dueAmount
                                          })
                                        }
                                        className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-semibold cursor-pointer"
                                      >
                                        {t('Pay Bill')}
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              currentPage={safePage}
              totalItems={filteredRows.length}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              label={t('suppliers')}
            />
          </div>
        )}
      </div>

      {/* Settle Payment Modal */}
      {payModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmPay}
            className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-md w-full overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-gray-900">{t('Settle Supplier Payable')}</h3>
                <p className="text-[11px] text-gray-500">
                  {payModal.supplierName}{payModal.purchaseNumber ? ` • ${payModal.purchaseNumber}` : t('(Auto FIFO)')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayModal(null)}
                className="p-1 text-gray-400 hover:text-gray-800 cursor-pointer"
              >
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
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
                onClick={() => setPayModal(null)}
                className="px-3.5 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                disabled={isSavingPay}
                className="px-4 py-2 rounded-xl bg-gray-900 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {isSavingPay ? t('Saving...') : t('Confirm Settlement')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
