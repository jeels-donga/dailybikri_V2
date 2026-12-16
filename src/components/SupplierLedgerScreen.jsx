import React, { useState, useEffect, useMemo, useRef } from 'react';
import { fetchAllPages } from '../utils/fetchAllPages';
import {
  LuSearch,
  LuBuilding2,
  LuArrowUpRight,
  LuArrowDownLeft,
  LuDownload,
  LuMessageSquare,
  LuPenLine,
  LuTrash2,
  LuLoaderCircle,
  LuX,
  LuCircleCheckBig,
  LuTriangleAlert,
  LuCalendar
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
import { usePageHeader } from '../utils/pageHeader';
import { formatDisplayDateIN } from '../../shared/invoiceAutomation';
import { computeSupplierLedgerStatement } from '../../shared/supplierAutomation';
import { matchesMultiFilter } from '../../shared/filterUtils';
import MultiSelectFilter from './common/MultiSelectFilter';
import PaymentAccountSelector from './common/PaymentAccountSelector';
import { resolveSelectedAccountPayload } from '../../shared/cashBankAutomation';
import { buildWhatsAppUrl } from '../utils/whatsapp';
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

const DATE_PRESETS = [
  { id: 'all', label: 'All Time' },
  { id: 'today', label: 'Today' },
  { id: '7days', label: '7 Days' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'custom', label: 'Custom' }
];

export default function SupplierLedgerScreen({
  suppliers = [],
  financialAccounts = [],
  settings = {},
  token,
  initialSupplier = null,
  onClearInitialSupplier,
  onRefresh
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const skipAutoLoadRef = useRef(false);
  usePageHeader('Supplier Ledger Passbook', 'Chronological Debit/Credit statement with running payable balance, adjustments & CSV export');
  const [supplierSearch, setSupplierSearch] = useState('');
  const [supplierPage, setSupplierPage] = useState(1);
  const [selectedSupplier, setSelectedSupplier] = useState(initialSupplier || suppliers[0] || null);
  const [rawEntries, setRawEntries] = useState([]);
  const [loadingLedger, setLoadingLedger] = useState(false);

  const [dateFilter, setDateFilter] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [entryKindFilters, setEntryKindFilters] = useState([]);
  const [paymentMethodFilters, setPaymentMethodFilters] = useState([]);
  const [entrySearch, setEntrySearch] = useState('');
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerPageSize, setLedgerPageSize] = useState(15);

  const [toast, setToast] = useState(null);

  // Payment / Credit / Debit Adjustment Modals
  const [modalMode, setModalMode] = useState(null); // 'payment' | 'credit' | 'debit'
  const [editingEntry, setEditingEntry] = useState(null);
  const [deletingEntry, setDeletingEntry] = useState(null);
  const [isDeletingEntry, setIsDeletingEntry] = useState(false);
  const [adjAmount, setAdjAmount] = useState('');
  const [adjMethod, setAdjMethod] = useState('Cash');
  const [adjAccountId, setAdjAccountId] = useState('');
  const [adjUtr, setAdjUtr] = useState('');
  const [adjDate, setAdjDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [adjNote, setAdjNote] = useState('');
  const [isSavingAdj, setIsSavingAdj] = useState(false);

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const getSupId = (s) => String(s?.id || s?._id || '');

  const getAuthHeaders = () => {
    const authToken = token || localStorage.getItem('ezo_token');
    return {
      'Content-Type': 'application/json',
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
    };
  };

  const loadLedger = async (sup, { silent = false } = {}) => {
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
        setRawEntries(data.entries || data.history || []);
      }
    } catch {
      // Keep last state
    } finally {
      if (!silent) setLoadingLedger(false);
    }
  };

  useEffect(() => {
    if (initialSupplier) {
      loadLedger(initialSupplier);
      onClearInitialSupplier?.();
    }
  }, [initialSupplier]);

  useEffect(() => {
    if (!selectedSupplier && suppliers.length > 0) {
      loadLedger(suppliers[0]);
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
          loadLedger(updated);
        }
      } else if (suppliers.length > 0) {
        loadLedger(suppliers[0]);
      } else {
        setSelectedSupplier(null);
        setRawEntries([]);
      }
    }
  }, [suppliers]);

  useEffect(() => {
    setLedgerPage(1);
  }, [dateFilter, customStartDate, customEndDate, entryKindFilters, paymentMethodFilters, entrySearch]);

  const statement = useMemo(() => {
    return computeSupplierLedgerStatement({
      entries: rawEntries,
      range: dateFilter,
      customStartDate,
      customEndDate,
      entryKindFilter: entryKindFilters
    });
  }, [rawEntries, dateFilter, customStartDate, customEndDate, entryKindFilters]);

  const filteredStatementRows = useMemo(() => {
    const q = entrySearch.toLowerCase().trim();
    return statement.rows.filter((e) => {
      if (paymentMethodFilters.length > 0 && !matchesMultiFilter(paymentMethodFilters, e.paymentMethod || '')) {
        return false;
      }
      if (!q) return true;
      return (
        (e.referenceNumber || '').toLowerCase().includes(q) ||
        (e.note || '').toLowerCase().includes(q) ||
        (e.utr || '').toLowerCase().includes(q) ||
        (e.paymentMethod || '').toLowerCase().includes(q)
      );
    });
  }, [statement.rows, paymentMethodFilters, entrySearch]);

  const filteredSuppliers = useMemo(() => {
    const q = supplierSearch.toLowerCase().trim();
    if (!q) return suppliers;
    return suppliers.filter(
      (s) =>
        (s.name || '').toLowerCase().includes(q) ||
        (s.phone || '').includes(q) ||
        (s.gstin || '').toLowerCase().includes(q)
    );
  }, [suppliers, supplierSearch]);

  const openActionModal = (mode) => {
    setEditingEntry(null);
    setModalMode(mode);
    setAdjAmount(mode === 'payment' && selectedSupplier && Number(selectedSupplier.balance) > 0 ? String(selectedSupplier.balance) : '');
    setAdjMethod('Cash');
    setAdjAccountId('');
    setAdjUtr('');
    setAdjDate(new Date().toISOString().split('T')[0]);
    setAdjNote('');
  };

  const openEditEntryModal = (entry) => {
    if (!entry || !selectedSupplier) return;
    if (isOptimisticRecord(entry) || isOptimisticRecord(selectedSupplier)) {
      showToast('error', t('Operation failed'));
      return;
    }
    const mode = entry.entryKind === 'PAYMENT'
      ? 'payment'
      : (entry.type === 'CREDIT' ? 'credit' : 'debit');
    setEditingEntry(entry);
    setModalMode(mode);
    setAdjAmount(String(entry.amount || ''));
    setAdjMethod(entry.paymentMethod || 'Cash');
    setAdjAccountId(entry.accountId || '');
    setAdjUtr(entry.utr || '');
    setAdjDate(toDateInputValue(entry.date || entry.createdAt));
    setAdjNote(entry.note || '');
  };

  const handleSubmitAdjustment = async (e) => {
    e.preventDefault();
    const amt = Number(adjAmount);
    if (!selectedSupplier || !amt || amt <= 0) return;
    if (isOptimisticRecord(selectedSupplier)) {
      showToast('error', t('Operation failed'));
      return;
    }

    const supTarget = selectedSupplier;
    const sid = getSupId(supTarget);
    const mode = modalMode;
    const methodVal = adjMethod;
    const payAccPayload = mode === 'payment' || mode === 'credit'
      ? resolveSelectedAccountPayload(financialAccounts, methodVal, adjAccountId)
      : { paymentAccountId: '', paymentAccountName: '' };
    const utrVal = adjUtr.trim();
    const dateVal = adjDate;
    const noteVal = adjNote.trim();

    if (editingEntry) {
      setIsSavingAdj(true);
      try {
        const entryId = editingEntry.id || editingEntry._id;
        const res = await apiClient.put(
          `/api/suppliers/${sid}/ledger/${entryId}`,
          {
            amount: amt,
            method: methodVal,
            paymentMethod: methodVal,
            paymentAccountId: payAccPayload.paymentAccountId,
            paymentAccountName: payAccPayload.paymentAccountName,
            utr: utrVal,
            date: dateVal,
            note: noteVal,
            type: mode === 'credit' ? 'CREDIT' : 'DEBIT'
          },
          { headers: getAuthHeaders() }
        );
        const data = getApiData(res);
        if (res.ok && data.success) {
          showToast('success', mode === 'payment' ? t('Payment updated') : t('Entry updated'));
          setModalMode(null);
          setEditingEntry(null);
          if (onRefresh) await onRefresh();
          await loadLedger(data.supplier || supTarget, { silent: true });
        } else {
          showToast('error', data.message || t('Operation failed'));
        }
      } catch {
        showToast('error', t('Network error'));
      } finally {
        setIsSavingAdj(false);
      }
      return;
    }

    const endpoint =
      mode === 'payment'
        ? `/api/suppliers/${sid}/payment`
        : mode === 'credit'
          ? `/api/suppliers/${sid}/credit`
          : `/api/suppliers/${sid}/debit`;

    const tempEntryId = createOptimisticId('sledger');
    const tempEntry = {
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
      note:
        noteVal ||
        (mode === 'payment'
          ? 'Supplier Payment'
          : mode === 'credit'
            ? 'Payable Added (Supplier Credit)'
            : 'Payable Rebate / Discount Adjustment'),
      createdAt: new Date().toISOString()
    };

    const actions = [
      {
        type: 'balanceDelta',
        domain: 'suppliers',
        targetId: sid,
        delta: mode === 'credit' ? amt : -amt
      }
    ];
    if (mode === 'payment') {
      actions.push({
        type: 'create',
        domain: 'purchasePayments',
        tempItem: {
          id: createOptimisticId('ppay'),
          paymentNumber: 'PENDING',
          supplierId: sid,
          supplierName: supTarget.name || '',
          amount: amt,
          method: methodVal,
          accountId: payAccPayload.paymentAccountId,
          accountName: payAccPayload.paymentAccountName,
          utr: utrVal,
          date: dateVal,
          note: noteVal,
          createdAt: new Date().toISOString()
        },
        resolveServerItem: (d) => d?.payment
      });
    }

    skipAutoLoadRef.current = true;
    setRawEntries((prev) => [...prev, tempEntry]);
    setModalMode(null);
    setIsSavingAdj(false);
    showToast(
      'success',
      mode === 'payment'
        ? t('Supplier payment recorded')
        : mode === 'credit'
          ? t('Payable credit added')
          : t('Debit adjustment recorded')
    );

    void runOptimisticDomain({
      actions,
      request: async () => {
        const res = await apiClient.post(
          endpoint,
          {
            amount: amt,
            method: methodVal,
            paymentAccountId: payAccPayload.paymentAccountId,
            paymentAccountName: payAccPayload.paymentAccountName,
            utr: utrVal,
            date: dateVal,
            note: noteVal
          },
          { headers: getAuthHeaders(), silent: true }
        );
        return { res, data: getApiData(res) };
      },
      scope: 'purchases',
      errorMessage: t('Operation failed'),
      silentGlobalError: true,
      onCommit: async (data) => {
        skipAutoLoadRef.current = false;
        await loadLedger(data?.supplier || supTarget, { silent: true });
      },
      onRollback: (msg) => {
        skipAutoLoadRef.current = false;
        setRawEntries((prev) => prev.filter((item) => getEntityId(item) !== tempEntryId));
        showToast('error', msg || t('Operation failed'));
      }
    });
  };

  const handleDeleteEntry = async () => {
    if (!selectedSupplier || !deletingEntry) return;
    if (isOptimisticRecord(deletingEntry) || isOptimisticRecord(selectedSupplier)) {
      showToast('error', t('Could not remove entry'));
      return;
    }
    setIsDeletingEntry(true);
    try {
      const res = await apiClient.delete(
        `/api/suppliers/${getSupId(selectedSupplier)}/ledger/${deletingEntry.id || deletingEntry._id}`,
        { headers: getAuthHeaders() }
      );
      const data = getApiData(res);
      if (res.ok && data.success) {
        const wasPayment = deletingEntry.entryKind === 'PAYMENT';
        showToast('success', wasPayment ? t('Payment reversed & deleted') : t('Ledger entry removed'));
        setDeletingEntry(null);
        if (onRefresh) await onRefresh();
        await loadLedger(data.supplier || selectedSupplier);
      } else {
        showToast('error', data.message || t('Could not remove entry'));
      }
    } catch {
      showToast('error', t('Network error'));
    } finally {
      setIsDeletingEntry(false);
    }
  };

  const handleExportCsv = () => {
    if (!selectedSupplier) return;
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['Date', 'Type', 'Reference', 'Particulars', 'Method / Ref', 'Payable (+)', 'Paid / Return (-)', 'Running Balance'];
    const rows = statement.rows.map((e) =>
      [
        formatDisplayDateIN(e.date || e.createdAt),
        e.entryKind,
        e.referenceNumber || '',
        e.note || '',
        [e.paymentMethod, e.utr].filter(Boolean).join(' / '),
        e.type === 'CREDIT' ? e.amount.toFixed(2) : '',
        e.type === 'DEBIT' ? e.amount.toFixed(2) : '',
        e.runningBalance.toFixed(2)
      ]
        .map(esc)
        .join(',')
    );
    const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Supplier_Ledger_${selectedSupplier.name.replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleWhatsAppShare = () => {
    if (!selectedSupplier) return;
    const bal = Number(selectedSupplier.balance) || 0;
    const storeName = String(settings?.storeName || '').trim();
    const msg = [
      `Hello ${selectedSupplier.name},`,
      `Account Statement Summary${storeName ? ` from ${storeName}` : ''}:`,
      `Total Purchases / Payable: ₹${statement.summary.totalCreditPayable.toLocaleString('en-IN')}`,
      `Total Paid / Returns: ₹${statement.summary.totalDebitSettled.toLocaleString('en-IN')}`,
      `Current ${bal < 0 ? 'Advance Balance' : 'Payable Balance'}: ₹${Math.abs(bal).toLocaleString('en-IN')}`,
      ...(storeName ? [`Regards, ${storeName}`] : [])
    ].join('\n');
    window.open(buildWhatsAppUrl(selectedSupplier.phone, msg), '_blank', 'noopener,noreferrer');
  };

  const pagedSuppliers = paginate(filteredSuppliers, supplierPage, 10);
  const { slice: pagedLedger, safePage } = paginate(filteredStatementRows, ledgerPage, ledgerPageSize);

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
      {selectedSupplier && (
        <div className="bg-white border border-gray-200/90 rounded-2xl p-3 sm:p-3.5 flex flex-wrap items-center justify-end gap-3 shadow-2xs">
            <button
              type="button"
              onClick={handleWhatsAppShare}
              className="px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <LuMessageSquare className="w-[18px] h-[18px]" />
              <span>{t('WhatsApp Statement')}</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-3 py-2 rounded-xl border border-gray-200 bg-white text-gray-700 theme-hover-item text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <LuDownload className="w-[18px] h-[18px]" />
              <span>{t('Export CSV')}</span>
            </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Supplier Selector */}
        <div className="lg:col-span-4 bg-white border border-gray-200/90 rounded-2xl overflow-hidden flex flex-col shadow-2xs">
          <div className="p-3 border-b border-gray-100">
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
                className="w-full pl-9 pr-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs"
              />
            </div>
          </div>

          <div className="divide-y divide-gray-100 flex-1">
            {pagedSuppliers.slice.length === 0 ? (
              <div className="p-8 text-center text-xs text-gray-400">
                <LuBuilding2 className="w-7 h-7 mx-auto mb-2 opacity-50" />
                {t('No suppliers found.')}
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
                    onClick={() => loadLedger(sup)}
                    className={`w-full px-4 py-3 text-left flex items-center justify-between gap-2 cursor-pointer transition-colors ${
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
                      <p className="text-[9px] text-gray-400">{bal > 0 ? t('Payable') : bal < 0 ? t('Advance') : t('Settled')}</p>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {filteredSuppliers.length > 10 && (
            <Pagination
              compact
              currentPage={pagedSuppliers.safePage}
              totalItems={filteredSuppliers.length}
              pageSize={10}
              onPageChange={setSupplierPage}
              label={t('suppliers')}
            />
          )}
        </div>

        {/* Right: Ledger Statement */}
        <div className="lg:col-span-8 space-y-4">
          {!selectedSupplier ? (
            <div className="bg-white border border-gray-200/90 rounded-2xl p-10 text-center text-xs text-gray-400">
              {t('Select a supplier from the list to inspect their passbook ledger.')}
            </div>
          ) : (
            <>
              {/* Account Header & Quick Actions */}
              <div className="bg-white border border-gray-200/90 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-gray-950">{selectedSupplier.name}</h3>
                    <p className="text-[11px] text-gray-500 font-mono">
                      {[selectedSupplier.phone, selectedSupplier.gstin, selectedSupplier.paymentTerms]
                        .filter(Boolean)
                        .join(' • ') || 'Registered Supplier'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => openActionModal('payment')}
                      className="px-3.5 py-2 bg-gray-900 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <LuArrowUpRight className="w-[18px] h-[18px]" />
                      <span>{t('Record Payment')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openActionModal('credit')}
                      className="px-3 py-2 rounded-xl border border-gray-200 bg-white theme-hover-item text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <LuArrowDownLeft className="w-[18px] h-[18px] text-rose-600" />
                      <span>{t('+ Payable')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openActionModal('debit')}
                      className="px-3 py-2 rounded-xl border border-gray-200 bg-white theme-hover-item text-xs font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <LuArrowUpRight className="w-[18px] h-[18px] text-emerald-600" />
                      <span>{t('- Rebate / Debit')}</span>
                    </button>
                  </div>
                </div>

                {/* Statement KPIs */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-gray-100 text-xs">
                  <div className="p-2.5 rounded-xl bg-gray-50 border border-gray-200">
                    <p className="text-[10px] text-gray-500">{t('Opening Balance')}</p>
                    <p className="font-mono font-bold text-gray-900 mt-0.5">
                      ₹{statement.summary.openingBalanceBeforeRange.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-rose-50/60 border border-rose-200">
                    <p className="text-[10px] text-rose-700">{t('Payable Added (+)')}</p>
                    <p className="font-mono font-bold text-rose-700 mt-0.5">
                      ₹{statement.summary.totalCreditPayable.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-emerald-50/60 border border-emerald-200">
                    <p className="text-[10px] text-emerald-700">{t('Paid / Returned (-)')}</p>
                    <p className="font-mono font-bold text-emerald-700 mt-0.5">
                      ₹{statement.summary.totalDebitSettled.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-gray-900 text-white">
                    <p className="text-[10px] text-gray-300">{t('Closing Balance')}</p>
                    <p className="font-mono font-bold mt-0.5">
                      ₹{Math.abs(statement.summary.closingBalance).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      {statement.summary.closingBalance < 0 ? t('(Adv)') : ''}
                    </p>
                  </div>
                </div>
              </div>

              {/* Filter Bar + Passbook Table */}
              <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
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
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <MultiSelectFilter
                      label={t('Entry Type')}
                      allLabel={t('All Entries')}
                      selected={entryKindFilters}
                      onChange={setEntryKindFilters}
                      options={[
                        { value: 'PURCHASE', label: t('Purchases') },
                        { value: 'PAYMENT', label: t('Payments') },
                        { value: 'RETURN', label: t('Returns / Debit Notes') },
                        { value: 'OPENING', label: t('Opening Balance') },
                        { value: 'ADJUSTMENT', label: t('Manual Adjustments') }
                      ]}
                    />
                    <MultiSelectFilter
                      label={t('Method')}
                      allLabel={t('All Modes')}
                      selected={paymentMethodFilters}
                      onChange={setPaymentMethodFilters}
                      options={[
                        { value: 'Cash', label: t('Cash') },
                        { value: 'UPI', label: t('UPI') },
                        { value: 'Bank Transfer', label: t('Bank Transfer') },
                        { value: 'Card', label: t('Card') },
                        { value: 'Cheque', label: t('Cheque') }
                      ]}
                    />
                    <div className="relative w-44">
                      <LuSearch className="w-[16px] h-[16px] text-gray-400 absolute left-2.5 top-2" />
                      <input
                        type="text"
                        value={entrySearch}
                        onChange={(e) => setEntrySearch(e.target.value)}
                        placeholder={t('Search entry, ref, note...')}
                        className="w-full pl-8 pr-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-[11px]"
                      />
                    </div>
                  </div>
                </div>

                {dateFilter === 'custom' && (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="date"
                      value={customStartDate}
                      onChange={(e) => setCustomStartDate(e.target.value)}
                      className="px-2.5 py-1 bg-gray-50 border border-gray-200 rounded-lg text-xs font-mono"
                    />
                    <span className="text-xs text-gray-400">{t('to')}</span>
                    <input
                      type="date"
                      value={customEndDate}
                      onChange={(e) => setCustomEndDate(e.target.value)}
                      className="px-2.5 py-1 bg-gray-50 border border-gray-200 rounded-lg text-xs font-mono"
                    />
                  </div>
                )}

                <div className="border border-gray-200 rounded-xl overflow-hidden">
                  <div className="flex items-center justify-between px-3.5 py-2 bg-gray-50 border-b border-gray-200">
                    <span className="text-[11px] font-bold text-gray-600">
                      {t('Statement Entries ({{count}})', { count: filteredStatementRows.length })}
                    </span>
                  </div>

                  {loadingLedger ? (
                    <SkeletonLedgerEntries count={5} variant="table" />
                  ) : pagedLedger.length === 0 ? (
                    <p className="py-10 text-center text-xs text-gray-400">{t('No ledger entries in this period.')}</p>
                  ) : (
                    <>
                      <div className="md:hidden divide-y divide-gray-100 text-xs">
                        {pagedLedger.map((e) => {
                          const isCredit = e.type === 'CREDIT';
                          return (
                            <div key={e.id || e._id} className="p-3.5 space-y-1.5">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${
                                      e.entryKind === 'PURCHASE'
                                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                                        : e.entryKind === 'PAYMENT'
                                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                          : e.entryKind === 'RETURN'
                                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                                            : 'bg-gray-100 text-gray-700 border-gray-200'
                                    }`}>
                                      {t(e.entryKind)}
                                    </span>
                                    <span className="font-mono text-[11px] text-gray-400">
                                      {formatDisplayDateIN(e.date || e.createdAt)}
                                    </span>
                                  </div>
                                  <p className="font-semibold text-gray-900 mt-1">{e.note || e.referenceNumber || '-'}</p>
                                  {(e.referenceNumber || e.paymentMethod || e.utr) && (
                                    <p className="text-[10px] font-mono text-gray-400 mt-0.5">
                                      {[e.referenceNumber, e.paymentMethod ? t(e.paymentMethod) : '', e.utr ? `${t('Ref')}: ${e.utr}` : '']
                                        .filter(Boolean)
                                        .join(' • ')}
                                    </p>
                                  )}
                                </div>
                                <div className="text-right shrink-0">
                                  <p className={`font-mono font-bold ${isCredit ? 'text-rose-600' : 'text-emerald-700'}`}>
                                    {isCredit ? '+' : '-'}₹{e.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                  </p>
                                  <p className="font-mono text-[10px] font-bold text-gray-700">
                                    {t('Bal')}: ₹{Math.abs(e.runningBalance).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                    {e.runningBalance < 0 ? ` ${t('Cr')}` : ''}
                                  </p>
                                </div>
                              </div>
                              {(e.entryKind === 'ADJUSTMENT' || e.entryKind === 'PAYMENT' || e.entryKind === 'OPENING') && (
                                <div className="flex justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => openEditEntryModal(e)}
                                    className="p-1 text-gray-400 hover:text-gray-900 cursor-pointer"
                                    title={t('Edit Entry')}
                                  >
                                    <LuPenLine className="w-[18px] h-[18px]" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeletingEntry(e)}
                                    className="p-1 text-gray-400 hover:text-rose-600 cursor-pointer"
                                    title={e.entryKind === 'PAYMENT' ? t('Reverse Payment') : t('Remove manual adjustment')}
                                  >
                                    <LuTrash2 className="w-[18px] h-[18px]" />
                                  </button>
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
                              <th className="px-3.5 py-2">{t('Date')}</th>
                              <th className="px-3.5 py-2">{t('Particulars')}</th>
                              <th className="px-3.5 py-2 text-right">{t('Payable (+)')}</th>
                              <th className="px-3.5 py-2 text-right">{t('Settled (-)')}</th>
                              <th className="px-3.5 py-2 text-right">{t('Balance')}</th>
                              <th className="px-2 py-2 w-10"></th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100">
                            {pagedLedger.map((e) => {
                              const isCredit = e.type === 'CREDIT';
                              return (
                                <tr key={e.id || e._id} className="hover:bg-gray-50/70">
                                  <td className="px-3.5 py-2.5 font-mono text-[11px]">
                                    {formatDisplayDateIN(e.date || e.createdAt)}
                                  </td>
                                  <td className="px-3.5 py-2.5">
                                    <div className="flex items-center gap-1.5">
                                      <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold border ${
                                        e.entryKind === 'PURCHASE'
                                          ? 'bg-blue-50 text-blue-700 border-blue-200'
                                          : e.entryKind === 'PAYMENT'
                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                            : e.entryKind === 'RETURN'
                                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                                              : 'bg-gray-100 text-gray-700 border-gray-200'
                                      }`}>
                                        {t(e.entryKind)}
                                      </span>
                                      <span className="font-semibold text-gray-900">{e.note || e.referenceNumber || '-'}</span>
                                    </div>
                                    {(e.referenceNumber || e.paymentMethod || e.utr) && (
                                      <p className="text-[10px] font-mono text-gray-400 mt-0.5">
                                        {[e.referenceNumber, e.paymentMethod ? t(e.paymentMethod) : '', e.utr ? `${t('Ref')}: ${e.utr}` : '']
                                          .filter(Boolean)
                                          .join(' • ')}
                                      </p>
                                    )}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-mono font-semibold text-rose-600">
                                    {isCredit ? `₹${e.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '-'}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-mono font-semibold text-emerald-700">
                                    {!isCredit ? `₹${e.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '-'}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right font-mono font-bold text-gray-900">
                                    ₹{Math.abs(e.runningBalance).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                    {e.runningBalance < 0 ? t('Cr') : ''}
                                  </td>
                                  <td className="px-2 py-2.5 text-center">
                                    {(e.entryKind === 'ADJUSTMENT' || e.entryKind === 'PAYMENT' || e.entryKind === 'OPENING') && (
                                      <div className="flex items-center justify-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => openEditEntryModal(e)}
                                          className="p-1 text-gray-400 hover:text-gray-900 cursor-pointer"
                                          title={t('Edit Entry')}
                                        >
                                          <LuPenLine className="w-[18px] h-[18px]" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setDeletingEntry(e)}
                                          className="p-1 text-gray-400 hover:text-rose-600 cursor-pointer"
                                          title={e.entryKind === 'PAYMENT' ? t('Reverse Payment') : t('Remove manual adjustment')}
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
                        currentPage={safePage}
                        totalItems={filteredStatementRows.length}
                        pageSize={ledgerPageSize}
                        onPageChange={setLedgerPage}
                        onPageSizeChange={setLedgerPageSize}
                        label={t('entries')}
                      />
                    </>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Payment / Adjustment Modal */}
      {modalMode && selectedSupplier && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitAdjustment}
            className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-md w-full overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-gray-900">
                {editingEntry
                  ? modalMode === 'payment'
                    ? `${t('Edit Payment')} • ${editingEntry.referenceNumber || selectedSupplier.name}`
                    : `${t('Edit Entry')} • ${selectedSupplier.name}`
                  : modalMode === 'payment'
                    ? t('Record Payment • {{name}}', { name: selectedSupplier.name })
                    : modalMode === 'credit'
                      ? t('Add Payable (+) • {{name}}', { name: selectedSupplier.name })
                      : t('Add Rebate / Debit (-) • {{name}}', { name: selectedSupplier.name })}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setModalMode(null);
                  setEditingEntry(null);
                }}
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
                    value={adjAmount}
                    onChange={(e) => setAdjAmount(e.target.value)}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Date')}</label>
                  <input
                    type="date"
                    value={adjDate}
                    onChange={(e) => setAdjDate(e.target.value)}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono"
                  />
                </div>
              </div>
              {(modalMode === 'payment' || modalMode === 'credit') && (
                <>
                  <div className={modalMode === 'payment' ? 'grid grid-cols-2 gap-2.5' : ''}>
                    <div>
                      <label className="block font-semibold text-gray-700 mb-1">{t('Method')}</label>
                      <select
                        value={adjMethod}
                        onChange={(e) => setAdjMethod(e.target.value)}
                        className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                      >
                        {['Cash', 'UPI', 'Bank Transfer', 'Card', 'Cheque'].map((m) => (
                          <option key={m} value={m}>{m}</option>
                        ))}
                      </select>
                    </div>
                    {modalMode === 'payment' && (
                      <div>
                        <label className="block font-semibold text-gray-700 mb-1">{t('UTR / Ref #')}</label>
                        <input
                          type="text"
                          value={adjUtr}
                          onChange={(e) => setAdjUtr(e.target.value)}
                          className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono"
                        />
                      </div>
                    )}
                  </div>
                  <PaymentAccountSelector
                    financialAccounts={financialAccounts}
                    paymentMode={adjMethod}
                    accountId={adjAccountId}
                    onChangeAccountId={setAdjAccountId}
                    showCashSummary={modalMode === 'payment'}
                  />
                </>
              )}
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Note')}</label>
                <input
                  type="text"
                  value={adjNote}
                  onChange={(e) => setAdjNote(e.target.value)}
                  placeholder={modalMode === 'debit' ? t('Cash discount / rebate received') : t('Optional note')}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-100 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setModalMode(null);
                  setEditingEntry(null);
                }}
                className="px-3.5 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                disabled={isSavingAdj}
                className="px-4 py-2 rounded-xl bg-gray-900 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {isSavingAdj
                  ? t('Saving...')
                  : editingEntry
                    ? t('Save Changes')
                    : t('Confirm')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Entry Confirmation */}
      {deletingEntry && selectedSupplier && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-md w-full p-5 space-y-4">
            <h3 className="text-sm font-bold text-gray-900">
              {deletingEntry.entryKind === 'PAYMENT' && deletingEntry.referenceNumber
                ? t('Reverse & Delete {{paymentNumber}}?', { paymentNumber: deletingEntry.referenceNumber })
                : t('Delete Ledger Entry?')}
            </h3>
            <p className="text-xs text-gray-600">
              {deletingEntry.entryKind === 'PAYMENT'
                ? t('This will restore ₹{{amount}} back to linked purchase bills and supplier payable balance.', {
                    amount: (Number(deletingEntry.amount) || 0).toLocaleString('en-IN')
                  })
                : t('This removes the entry and recalculates supplier payable balance.')}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingEntry(null)}
                className="px-4 py-2 rounded-xl border border-gray-200 bg-white text-xs font-semibold cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                disabled={isDeletingEntry}
                onClick={handleDeleteEntry}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {isDeletingEntry
                  ? t('Deleting...')
                  : deletingEntry.entryKind === 'PAYMENT'
                    ? t('Reverse Payment')
                    : t('Delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
