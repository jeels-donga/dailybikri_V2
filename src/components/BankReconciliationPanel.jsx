import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  LuCircleAlert,
  LuArrowRight,
  LuCheck,
  LuCircleCheck,
  LuDownload,
  LuFileSpreadsheet,
  LuLink2,
  LuLoaderCircle,
  LuPlus,
  LuRefreshCw,
  LuSearch,
  LuSparkles,
  LuTrash2,
  LuUpload,
  LuX,
  LuBan
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
import { formatDisplayDateIN, sanitizeCustomerName } from '../../shared/invoiceAutomation';
import {
  SHORT_DATE_RANGE_PRESETS,
  isDateInFilterRange,
  matchesMultiFilter,
  toggleMultiFilterValue
} from '../../shared/filterUtils';
import MultiSelectFilter from './common/MultiSelectFilter';
import DateRangeFilterBar from './common/DateRangeFilterBar';
import { objectsToCsv, parseSpreadsheetBuffer, triggerBlobDownload } from '../utils/spreadsheet';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { Skeleton } from './common/Skeleton';
import { BankReconciliationSkeleton } from './common/ScreenSkeletons';
import { apiClient, getApiData } from '../utils/apiClient';

const BANK_STATEMENT_TEMPLATE_HEADERS = [
  'Txn Date',
  'UTR / Ref No',
  'Narration',
  'Payer Name',
  'UPI ID',
  'Credit Amount'
];

export default function BankReconciliationPanel({
  invoices = [],
  token,
  onRefreshInvoices,
  onToast
}) {
  const { t } = useTranslation();
  const { runOptimisticLocal } = useOptimistic();
  const [settlements, setSettlements] = useState([]);
  const [stats, setStats] = useState({
    total: 0,
    reconciledCount: 0,
    suggestedCount: 0,
    unmatchedCount: 0,
    ignoredCount: 0,
    reconciledAmount: 0,
    unmatchedAmount: 0
  });
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [rescoring, setRescoring] = useState(false);
  const [autoApply, setAutoApply] = useState(true);
  const [statusFilters, setStatusFilters] = useState([]); // [] = all | ['SUGGESTED', 'UNMATCHED', 'RECONCILED', 'IGNORED']
  const [sourceFilters, setSourceFilters] = useState([]);
  const [dateRange, setDateRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [nextSettlementsCursor, setNextSettlementsCursor] = useState(null);
  const [hasMoreSettlements, setHasMoreSettlements] = useState(false);
  const [loadingMoreSettlements, setLoadingMoreSettlements] = useState(false);

  // Manual settlement entry modal
  const [manualOpen, setManualOpen] = useState(false);
  const [manualForm, setManualForm] = useState({
    txnDate: new Date().toISOString().slice(0, 10),
    utr: '',
    payerName: '',
    upiId: '',
    description: '',
    amount: ''
  });

  // Link to specific invoice modal
  const [linkingSettlement, setLinkingSettlement] = useState(null);
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [matchingBusyId, setMatchingBusyId] = useState('');

  const fileInputRef = useRef(null);

  const authHeaders = () => {
    const authToken = token || localStorage.getItem('ezo_token');
    return {
      'Content-Type': 'application/json',
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
    };
  };

  const loadSettlements = async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const res = await apiClient.get('/api/reconciliation/settlements?limit=50', {
        headers: authHeaders(),
        silent: true
      });
      const data = getApiData(res);
      if (res.ok && data.success) {
        setSettlements(data.settlements || []);
        setNextSettlementsCursor(data.pagination?.nextCursor || null);
        setHasMoreSettlements(Boolean(data.pagination?.hasMore && data.pagination?.nextCursor));
        if (data.stats) setStats(data.stats);
      }
    } catch {
      onToast?.('error', t('Failed to load bank settlements'));
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const loadMoreSettlements = async () => {
    if (!nextSettlementsCursor || loadingMoreSettlements) return;
    setLoadingMoreSettlements(true);
    try {
      const res = await apiClient.get(
        `/api/reconciliation/settlements?limit=50&cursor=${encodeURIComponent(nextSettlementsCursor)}`,
        { headers: authHeaders(), silent: true }
      );
      const data = getApiData(res);
      if (res.ok && data.success) {
        const nextRows = data.settlements || [];
        setSettlements((prev) => {
          const seen = new Set(prev.map((s) => String(s.id || s._id || s.utr || '')));
          return [...prev, ...nextRows.filter((s) => !seen.has(String(s.id || s._id || s.utr || '')))];
        });
        setNextSettlementsCursor(data.pagination?.nextCursor || null);
        setHasMoreSettlements(Boolean(data.pagination?.hasMore && data.pagination?.nextCursor));
      }
    } catch {
      onToast?.('error', t('Failed to load bank settlements'));
    } finally {
      setLoadingMoreSettlements(false);
    }
  };

  useEffect(() => {
    loadSettlements();
  }, []);

  useEffect(() => {
    setPage(1);
  }, [statusFilters, sourceFilters, dateRange, customStartDate, customEndDate, searchTerm]);

  const openInvoices = useMemo(
    () => (invoices || []).filter((inv) => (Number(inv.dueAmount) || 0) > 0.01),
    [invoices]
  );

  const filteredSettlements = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return settlements.filter((s) => {
      if (!matchesMultiFilter(statusFilters, s.status)) return false;
      if (!matchesMultiFilter(sourceFilters, s.source || 'csv')) return false;
      if (!isDateInFilterRange(s.txnDate || s.createdAt, dateRange, customStartDate, customEndDate)) return false;
      if (!q) return true;
      return (
        (s.utr || '').toLowerCase().includes(q) ||
        (s.description || '').toLowerCase().includes(q) ||
        (s.payerName || '').toLowerCase().includes(q) ||
        (s.upiId || '').toLowerCase().includes(q) ||
        (s.matchedInvoiceNumber || '').toLowerCase().includes(q)
      );
    });
  }, [settlements, statusFilters, sourceFilters, dateRange, customStartDate, customEndDate, searchTerm]);

  const { slice: pagedRows, safePage } = paginate(filteredSettlements, page, pageSize);

  const handleDownloadSampleCsv = async () => {
    const csv = await objectsToCsv([], BANK_STATEMENT_TEMPLATE_HEADERS);
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    triggerBlobDownload(blob, 'Bank_UPI_Settlement_Template.csv');
  };

  const handleImportRows = async (rows, source = 'csv') => {
    if (!rows.length) {
      onToast?.('error', 'No rows found in uploaded file');
      return;
    }
    setImporting(true);
    try {
      const res = await apiClient.post(
        '/api/reconciliation/import',
        { rows, autoApply, source },
        { headers: authHeaders() }
      );
      const data = getApiData(res);
      if (res.ok && data.success) {
        onToast?.(
          'success',
          t('Imported {{imported}} credits ({{auto}} auto-reconciled, {{suggested}} suggested, {{dup}} duplicates skipped).', {
            imported: data.importedCount,
            auto: data.autoReconciledCount,
            suggested: data.suggestedCount,
            dup: data.duplicateCount,
          })
        );
        await loadSettlements();
        if (data.autoReconciledCount > 0 && onRefreshInvoices) {
          await onRefreshInvoices();
        }
      } else {
        onToast?.('error', data.message ? t(data.message) : t('Statement import failed'));
      }
    } catch {
      onToast?.('error', t('Network error while importing statement'));
    } finally {
      setImporting(false);
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const rows = await parseSpreadsheetBuffer(buf, file.name);
      const ext = file.name.toLowerCase().endsWith('.csv') ? 'csv' : 'xlsx';
      await handleImportRows(rows, ext);
    } catch {
      onToast?.('error', t('Could not parse CSV/Excel statement file'));
    }
  };

  const handleAddManualSettlement = async (e) => {
    e.preventDefault();
    const amt = Number(manualForm.amount);
    if (!amt || amt <= 0) {
      onToast?.('error', t('Enter a valid positive settlement amount'));
      return;
    }

    const rowPayload = {
      'Txn Date': manualForm.txnDate,
      UTR: manualForm.utr.trim(),
      'Payer Name': manualForm.payerName.trim(),
      'UPI ID': manualForm.upiId.trim(),
      Narration:
        manualForm.description.trim() ||
        t('Payment from {{name}}', { name: manualForm.payerName.trim() || t('Customer') }),
      'Credit Amount': amt
    };
    const src = manualForm.upiId.trim() ? 'upi' : 'manual';
    const tempSettlement = {
      id: createOptimisticId('bankset'),
      txnDate: manualForm.txnDate,
      utr: manualForm.utr.trim(),
      payerName: manualForm.payerName.trim(),
      upiId: manualForm.upiId.trim(),
      description: rowPayload.Narration,
      amount: amt,
      source: src,
      status: 'UNMATCHED',
      confidenceScore: 0
    };

    setManualOpen(false);
    setManualForm({
      txnDate: new Date().toISOString().slice(0, 10),
      utr: '',
      payerName: '',
      upiId: '',
      description: '',
      amount: ''
    });
    onToast?.('success', t('Imported'));

    void runOptimisticLocal({
      currentList: settlements,
      setList: setSettlements,
      actions: [
        {
          type: 'create',
          tempItem: tempSettlement
        }
      ],
      request: async () => {
        const res = await apiClient.post(
          '/api/reconciliation/import',
          { rows: [rowPayload], autoApply, source: src },
          { headers: authHeaders(), silent: true }
        );
        return { res, data: getApiData(res) };
      },
      errorMessage: t('Statement import failed'),
      silentGlobalError: true,
      onCommit: async (data) => {
        await loadSettlements({ silent: true });
        if ((data?.autoReconciledCount || 0) > 0 && onRefreshInvoices) {
          await onRefreshInvoices();
        }
      },
      onRollback: (msg) => {
        onToast?.('error', msg || t('Statement import failed'));
      }
    });
  };

  const handleRescore = async () => {
    setRescoring(true);
    try {
      const res = await apiClient.post(
        '/api/reconciliation/auto-match',
        { autoApply },
        { headers: authHeaders() }
      );
      const data = getApiData(res);
      if (res.ok && data.success) {
        onToast?.(
          'success',
          t('Scanned {{checked}} pending entries: {{reconciled}} auto-reconciled, {{updated}} suggestions updated.', {
            checked: data.checked,
            reconciled: data.reconciledCount,
            updated: data.updatedSuggestions,
          })
        );
        await loadSettlements();
        if (data.reconciledCount > 0 && onRefreshInvoices) {
          await onRefreshInvoices();
        }
      } else {
        onToast?.('error', data.message ? t(data.message) : t('Auto-match failed'));
      }
    } catch {
      onToast?.('error', t('Network error during auto-match'));
    } finally {
      setRescoring(false);
    }
  };

  const handleMatchToInvoice = async (settlementId, invoiceId) => {
    const targetItem = settlements.find((s) => getEntityId(s) === settlementId);
    if (!targetItem || isOptimisticRecord(targetItem)) {
      onToast?.('error', 'Could not reconcile settlement');
      return;
    }
    const matchedInv = openInvoices.find((inv) => getEntityId(inv) === invoiceId);
    setLinkingSettlement(null);
    setMatchingBusyId('');
    onToast?.('success', t('Reconciled'));

    void runOptimisticLocal({
      currentList: settlements,
      setList: setSettlements,
      actions: [
        {
          type: 'update',
          targetId: settlementId,
          patch: {
            status: 'RECONCILED',
            matchedInvoiceId: invoiceId,
            matchedInvoiceNumber: matchedInv?.invoiceNumber || targetItem.matchedInvoiceNumber || '',
            reconciledAt: new Date().toISOString()
          }
        }
      ],
      request: async () => {
        const res = await apiClient.post(
          `/api/reconciliation/settlements/${settlementId}/match`,
          { invoiceId },
          { headers: authHeaders(), silent: true }
        );
        return { res, data: getApiData(res) };
      },
      errorMessage: 'Could not reconcile settlement',
      silentGlobalError: true,
      onCommit: async () => {
        await loadSettlements({ silent: true });
        if (onRefreshInvoices) await onRefreshInvoices();
      },
      onRollback: (msg) => {
        onToast?.('error', msg || 'Could not reconcile settlement');
      }
    });
  };

  const handleIgnoreToggle = async (s) => {
    const sid = getEntityId(s);
    if (!sid || isOptimisticRecord(s)) return;
    const reopen = s.status === 'IGNORED';
    const nextStatus = reopen ? (s.suggestedInvoiceId ? 'SUGGESTED' : 'UNMATCHED') : 'IGNORED';

    void runOptimisticLocal({
      currentList: settlements,
      setList: setSettlements,
      actions: [
        {
          type: 'update',
          targetId: sid,
          patch: { status: nextStatus }
        }
      ],
      request: async () => {
        const res = await apiClient.post(
          `/api/reconciliation/settlements/${sid}/ignore`,
          { reopen },
          { headers: authHeaders(), silent: true }
        );
        return { res, data: getApiData(res) };
      },
      errorMessage: 'Failed to update status',
      silentGlobalError: true,
      onCommit: async () => {
        await loadSettlements({ silent: true });
      },
      onRollback: (msg) => {
        onToast?.('error', msg || 'Failed to update status');
      }
    });
  };

  const handleDelete = async (s) => {
    try {
      const res = await apiClient.delete(`/api/reconciliation/settlements/${s.id || s._id}`, {
        headers: authHeaders()
      });
      if (res.ok) {
        await loadSettlements();
      }
    } catch {
      onToast?.('error', 'Failed to delete entry');
    }
  };

  const filteredModalInvoices = useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    return openInvoices.filter((inv) => {
      if (!q) return true;
      return (
        (inv.invoiceNumber || '').toLowerCase().includes(q) ||
        (inv.customer?.name || '').toLowerCase().includes(q) ||
        (inv.customer?.phone || '').includes(q)
      );
    });
  }, [openInvoices, invoiceSearch]);

  if (loading && settlements.length === 0) {
    return <BankReconciliationSkeleton />;
  }

  return (
    <div className="space-y-4">
      {/* Top Action Card */}
      <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
            <LuFileSpreadsheet className="w-[18px] h-[18px] text-emerald-600" />
            {t('Bank & UPI Settlement Auto-Reconciliation')}
          </h3>
          <p className="text-xs text-gray-500 mt-0.5">
            {t('Upload Bank CSV/Excel or Razorpay/UPI payout reports to auto-match UTRs, narration invoice #s & amounts to open invoices & Khata.')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs text-gray-700 bg-gray-50 border border-gray-200 px-2.5 py-1.5 rounded-lg cursor-pointer">
            <input
              type="checkbox"
              checked={autoApply}
              onChange={(e) => setAutoApply(e.target.checked)}
              className="rounded border-gray-300"
            />
            <span>{t('Auto-apply high-confidence (≥75%)')}</span>
          </label>

          <button
            type="button"
            onClick={handleDownloadSampleCsv}
            className="px-2.5 py-1.5 bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <LuDownload className="w-[18px] h-[18px]" />
            <span>{t('Sample CSV')}</span>
          </button>

          <button
            type="button"
            onClick={() => setManualOpen(true)}
            className="px-2.5 py-1.5 bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <LuPlus className="w-[18px] h-[18px]" />
            <span>{t('Add Entry')}</span>
          </button>

          <button
            type="button"
            onClick={handleRescore}
            disabled={rescoring}
            className="px-2.5 py-1.5 bg-white hover:bg-gray-50 border border-gray-200 text-gray-800 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <LuRefreshCw className={`w-[18px] h-[18px] ${rescoring ? 'animate-spin' : ''}`} />
            <span>{t('Re-Scan')}</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xlsx"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={importing}
            className="px-3 py-1.5 bg-gray-900 hover:bg-gray-800 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 shadow-2xs"
          >
            {importing ? <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" /> : <LuUpload className="w-[18px] h-[18px]" />}
            <span>{importing ? t('Importing...') : t('Upload Bank / UPI CSV')}</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
        <div className="bg-white p-3.5 rounded-xl border border-gray-200/80 shadow-2xs">
          <span className="text-[11px] font-medium text-gray-500">{t('Total Imported Credits')}</span>
          <p className="text-lg font-bold font-mono text-gray-900 mt-1">{stats.total}</p>
          <span className="text-[10px] text-gray-400">{t('Open due bills')}: {openInvoices.length}</span>
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-emerald-200/80 shadow-2xs">
          <span className="text-[11px] font-medium text-emerald-800">{t('Auto/Verified Reconciled')}</span>
          <p className="text-lg font-bold font-mono text-emerald-700 mt-1">
            ₹{Number(stats.reconciledAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </p>
          <span className="text-[10px] text-emerald-600">
            {t('{{count}} settlements matched', { count: stats.reconciledCount })}
          </span>
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-amber-200/80 shadow-2xs">
          <span className="text-[11px] font-medium text-amber-800">{t('Suggested (Review)')}</span>
          <p className="text-lg font-bold font-mono text-amber-700 mt-1">{stats.suggestedCount}</p>
          <span className="text-[10px] text-amber-600">{t('1-click approve candidates')}</span>
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-rose-200/80 shadow-2xs">
          <span className="text-[11px] font-medium text-rose-800">{t('Pending Unmatched')}</span>
          <p className="text-lg font-bold font-mono text-rose-700 mt-1">
            ₹{Number(stats.unmatchedAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </p>
          <span className="text-[10px] text-rose-600">
            {t('{{count}} unmatched credits', { count: stats.unmatchedCount })}
          </span>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="bg-white rounded-xl border border-gray-200/80 shadow-2xs overflow-hidden">
        <div className="p-3.5 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setStatusFilters([])}
              className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                statusFilters.length === 0
                  ? 'bg-gray-900 text-white'
                  : 'bg-gray-100 text-gray-600 hover:text-gray-900'
              }`}
            >
              {t('All ({{count}})', { count: stats.total })}
            </button>
            {[
              { id: 'SUGGESTED', label: t('Suggested ({{count}})', { count: stats.suggestedCount }) },
              { id: 'UNMATCHED', label: t('Unmatched ({{count}})', { count: stats.unmatchedCount }) },
              { id: 'RECONCILED', label: t('Reconciled ({{count}})', { count: stats.reconciledCount }) },
              { id: 'IGNORED', label: t('Ignored ({{count}})', { count: stats.ignoredCount }) }
            ].map((tab) => {
              const active = statusFilters.includes(tab.id);
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilters((prev) => toggleMultiFilterValue(prev, tab.id))}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                    active
                      ? 'bg-gray-900 text-white'
                      : 'bg-gray-100 text-gray-600 hover:text-gray-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <MultiSelectFilter
              label={t('Source')}
              allLabel={t('All Sources')}
              selected={sourceFilters}
              onChange={setSourceFilters}
              options={[
                { value: 'csv', label: 'CSV' },
                { value: 'xlsx', label: 'Excel' },
                { value: 'upi', label: 'UPI' },
                { value: 'razorpay', label: 'Razorpay' },
                { value: 'manual', label: t('Manual') }
              ]}
            />
            <DateRangeFilterBar
              range={dateRange}
              onRangeChange={setDateRange}
              customStartDate={customStartDate}
              customEndDate={customEndDate}
              onCustomStartChange={setCustomStartDate}
              onCustomEndChange={setCustomEndDate}
              presets={SHORT_DATE_RANGE_PRESETS}
            />
            <div className="relative w-full sm:w-56">
              <LuSearch className="w-[18px] h-[18px] absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={t('Search UTR, narration, invoice #...')}
                className="w-full pl-8 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs"
              />
            </div>
          </div>
        </div>

        {loading ? (
          <div aria-hidden="true" className="divide-y divide-gray-100">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="p-3.5 flex items-center justify-between gap-3">
                <div className="space-y-1.5 flex-1">
                  <Skeleton className="h-3.5 w-48" />
                  <Skeleton className="h-3 w-64" />
                </div>
                <Skeleton className="h-7 w-20 rounded-lg shrink-0" />
              </div>
            ))}
          </div>
        ) : pagedRows.length === 0 ? (
          <div className="py-12 text-center text-gray-400 px-4">
            <LuFileSpreadsheet className="w-8 h-8 mx-auto mb-2 text-gray-300" />
            <p className="text-xs font-medium text-gray-600">{t('No bank or UPI settlements found')}</p>
            <p className="text-[11px] text-gray-400 mt-0.5">
              {t('Upload a bank statement CSV/XLSX or click &ldquo;Add Entry&rdquo; to auto-reconcile against open invoices.')}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {pagedRows.map((s) => {
              const sid = s.id || s._id;
              const topCandidate = s.candidates?.[0];
              const targetInvoiceId = s.matchedInvoiceId || topCandidate?.invoiceId;
              const targetInvoiceNumber = s.matchedInvoiceNumber || topCandidate?.invoiceNumber;

              return (
                <div key={sid} className="p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-gray-50/50">
                  <div className="min-w-0 space-y-1 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-mono font-semibold text-gray-900">
                        ₹{Number(s.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </span>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                          s.status === 'RECONCILED'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : s.status === 'SUGGESTED'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : s.status === 'IGNORED'
                            ? 'bg-gray-100 text-gray-500 border-gray-200'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        {s.status}
                      </span>
                      {s.matchConfidence > 0 && s.status !== 'IGNORED' && (
                        <span className="text-[10px] font-mono text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded">
                          {t('{{pct}}% match', { pct: s.matchConfidence })}
                        </span>
                      )}
                      <span className="text-[11px] font-mono text-gray-400">
                        {formatDisplayDateIN(s.txnDate)} • {t('Ref')}: {s.utr}
                      </span>
                    </div>

                    <p className="text-xs text-gray-800 font-medium break-words">{s.description}</p>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-500">
                      {s.payerName && <span>{t('Payer')}: <b className="text-gray-700">{s.payerName}</b></span>}
                      {s.upiId && <span className="font-mono">{t('UPI')}: {s.upiId}</span>}
                      {Array.isArray(s.matchReasons) && s.matchReasons.length > 0 && (
                        <span className="text-emerald-700">• {s.matchReasons.join(' + ')}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {s.status === 'RECONCILED' ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-mono font-semibold">
                        <LuCircleCheck className="w-[18px] h-[18px]" />
                        {s.matchedInvoiceNumber}
                      </span>
                    ) : (
                      <>
                        {s.status === 'SUGGESTED' && targetInvoiceId && (
                          <button
                            type="button"
                            disabled={matchingBusyId === sid}
                            onClick={() => handleMatchToInvoice(sid, targetInvoiceId)}
                            className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                          >
                            {matchingBusyId === sid ? (
                              <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" />
                            ) : (
                              <LuSparkles className="w-[18px] h-[18px]" />
                            )}
                            <span>{t('Approve {{inv}}', { inv: targetInvoiceNumber })}</span>
                          </button>
                        )}
                        {s.status !== 'IGNORED' && (
                          <button
                            type="button"
                            onClick={() => {
                              setLinkingSettlement(s);
                              setInvoiceSearch('');
                            }}
                            className="px-2.5 py-1.5 bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <LuLink2 className="w-[18px] h-[18px]" />
                            <span>{t('Link Invoice')}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleIgnoreToggle(s)}
                          className="px-2 py-1.5 bg-white hover:bg-gray-50 border border-gray-200 text-gray-500 rounded-lg text-xs cursor-pointer"
                          title={s.status === 'IGNORED' ? t('Reopen entry') : t('Ignore non-invoice credit')}
                        >
                          <LuBan className="w-[18px] h-[18px]" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDelete(s)}
                      className="p-1.5 text-gray-400 hover:text-rose-600 border border-gray-200 rounded-lg cursor-pointer"
                      title={t('Delete settlement log')}
                    >
                      <LuTrash2 className="w-[18px] h-[18px]" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <Pagination
          currentPage={safePage}
          totalItems={filteredSettlements.length}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          label={t('settlements')}
        />
        {hasMoreSettlements && (
          <div className="flex justify-center pt-2">
            <button
              type="button"
              onClick={loadMoreSettlements}
              disabled={loadingMoreSettlements}
              className="px-3.5 py-2 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-xs font-medium text-gray-700 disabled:opacity-60 cursor-pointer"
            >
              {loadingMoreSettlements ? t('Loading...') : t('Load more settlements')}
            </button>
          </div>
        )}
      </div>

      {/* Manual Settlement Entry Modal */}
      {manualOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden my-auto">
            <div className="bg-gray-900 text-white px-4 py-3.5 flex items-center justify-between">
              <h3 className="text-sm font-semibold">{t('Add Bank / UPI Credit Entry')}</h3>
              <button onClick={() => setManualOpen(false)} className="text-gray-400 hover:text-white cursor-pointer">
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <form onSubmit={handleAddManualSettlement} className="p-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-gray-600 mb-1">{t('Txn Date *')}</label>
                  <input
                    type="date"
                    required
                    value={manualForm.txnDate}
                    onChange={(e) => setManualForm({ ...manualForm, txnDate: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-gray-600 mb-1">{t('Credit Amount (₹) *')}</label>
                  <input
                    type="number"
                    step="any"
                    min="1"
                    required
                    value={manualForm.amount}
                    onChange={(e) => setManualForm({ ...manualForm, amount: e.target.value })}
                    placeholder="2450"
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg font-mono font-bold"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-gray-600 mb-1">{t('UTR / RRN / Payment ID')}</label>
                  <input
                    type="text"
                    value={manualForm.utr}
                    onChange={(e) => setManualForm({ ...manualForm, utr: e.target.value })}
                    placeholder={t('UTR41289012345')}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-gray-600 mb-1">{t('Payer UPI ID')}</label>
                  <input
                    type="text"
                    value={manualForm.upiId}
                    onChange={(e) => setManualForm({ ...manualForm, upiId: e.target.value })}
                    placeholder={t('buyer@okaxis')}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-gray-600 mb-1">{t('Payer / Customer Name')}</label>
                <input
                  type="text"
                  value={manualForm.payerName}
                  onChange={(e) => setManualForm({ ...manualForm, payerName: e.target.value })}
                  placeholder={t('Sharma Traders')}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-gray-600 mb-1">{t('Bank Narration / Remarks')}</label>
                <input
                  type="text"
                  value={manualForm.description}
                  onChange={(e) => setManualForm({ ...manualForm, description: e.target.value })}
                  placeholder={t('e.g. UPI/INV-1001/SHARMA TRADERS')}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setManualOpen(false)}
                  className="px-3.5 py-2 border border-gray-200 rounded-lg text-gray-600 cursor-pointer"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={importing}
                  className="px-4 py-2 bg-gray-900 text-white font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {importing && <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" />}
                  <span>{t('Import & Match')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Link to Invoice Modal */}
      {linkingSettlement && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden my-auto max-h-[90dvh] flex flex-col">
            <div className="bg-gray-900 text-white px-4 py-3.5 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-semibold">
                  {t('Match ₹{{amount}} to Open Invoice', { amount: linkingSettlement.amount })}
                </h3>
                <p className="text-[11px] text-gray-300 truncate max-w-sm">{linkingSettlement.description}</p>
              </div>
              <button onClick={() => setLinkingSettlement(null)} className="text-gray-400 hover:text-white cursor-pointer">
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <div className="p-4 space-y-3 overflow-y-auto text-xs">
              <div className="relative">
                <LuSearch className="w-[18px] h-[18px] absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={invoiceSearch}
                  onChange={(e) => setInvoiceSearch(e.target.value)}
                  placeholder={t('Search open invoice # or customer...')}
                  className="w-full pl-8 pr-3 py-2 border border-gray-200 rounded-lg"
                />
              </div>

              {filteredModalInvoices.length === 0 ? (
                <div className="py-8 text-center text-gray-400">
                  <LuCircleAlert className="w-6 h-6 mx-auto mb-1 text-gray-300" />
                  <p>{t('No open/due invoices match your search.')}</p>
                </div>
              ) : (
                <div className="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden max-h-72 overflow-y-auto">
                  {filteredModalInvoices.slice(0, 25).map((inv) => {
                    const invId = inv.id || inv._id;
                    const exactMatch = Math.abs(Number(inv.dueAmount) - Number(linkingSettlement.amount)) <= 1;
                    return (
                      <button
                        key={invId}
                        type="button"
                        disabled={matchingBusyId === (linkingSettlement.id || linkingSettlement._id)}
                        onClick={() => handleMatchToInvoice(linkingSettlement.id || linkingSettlement._id, invId)}
                        className="w-full p-3 text-left hover:bg-gray-50 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-gray-900">{inv.invoiceNumber}</span>
                            {exactMatch && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">
                                {t('Exact Due')}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-gray-500 truncate">
                            {sanitizeCustomerName(inv.customer?.name) ? `${sanitizeCustomerName(inv.customer?.name)} • ` : ''}{formatDisplayDateIN(inv.date)}
                          </p>
                        </div>
                        <div className="text-right shrink-0 flex items-center gap-2">
                          <div>
                            <span className="block font-mono font-bold text-amber-700">{t('Due')} ₹{inv.dueAmount}</span>
                            <span className="block text-[10px] text-gray-400">{t('Total')} ₹{inv.grandTotal}</span>
                          </div>
                          <LuArrowRight className="w-[18px] h-[18px] text-gray-400" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
