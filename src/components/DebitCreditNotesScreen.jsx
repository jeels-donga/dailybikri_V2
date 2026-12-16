import React, { useMemo, useState } from 'react';
import {
  LuPlus,
  LuSearch,
  LuTrash2,
  LuX,
  LuDownload
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
import { usePageHeader } from '../utils/pageHeader';
import {
  ACCOUNT_NOTE_REASONS,
  computeAccountNoteTotals,
  formatAccountingIsoDate
} from '../../shared/accountingAutomation';
import {
  SHORT_DATE_RANGE_PRESETS,
  isDateInFilterRange,
  matchesMultiFilter,
  toggleMultiFilterValue
} from '../../shared/filterUtils';
import MultiSelectFilter from './common/MultiSelectFilter';
import DateRangeFilterBar from './common/DateRangeFilterBar';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticId } from '../utils/liveSync';
import { apiClient, getApiData } from '../utils/apiClient';

function fmtAmt(n) {
  return `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function DebitCreditNotesScreen({
  accountNotes = [],
  customers = [],
  suppliers = [],
  token,
  onRefresh
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  usePageHeader('Debit Note / Credit Note', 'Post-bill price adjustments, GST corrections & rebates with Customer Khata / Supplier Ledger sync');
  const [typeFilters, setTypeFilters] = useState([]);
  const [partyFilters, setPartyFilters] = useState([]);
  const [reasonFilters, setReasonFilters] = useState([]);
  const [gstFilter, setGstFilter] = useState('all'); // 'all' | 'with_gst' | 'no_gst'
  const [dateRange, setDateRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);

  const [form, setForm] = useState({
    noteType: 'CREDIT_NOTE',
    partyType: 'CUSTOMER',
    partyId: '',
    partyName: '',
    date: formatAccountingIsoDate(new Date()),
    referenceDocNumber: '',
    amount: '',
    gstRate: '0',
    isTaxInclusive: false,
    reason: ACCOUNT_NOTE_REASONS[0],
    notes: '',
    adjustPartyLedger: true
  });

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const previewTotals = useMemo(
    () =>
      computeAccountNoteTotals({
        amount: Number(form.amount) || 0,
        gstRate: Number(form.gstRate) || 0,
        isTaxInclusive: form.isTaxInclusive
      }),
    [form.amount, form.gstRate, form.isTaxInclusive]
  );

  const reasonFilterOptions = useMemo(() => {
    const reasons = new Set(ACCOUNT_NOTE_REASONS);
    (accountNotes || []).forEach((n) => {
      if (n.reason) reasons.add(n.reason);
    });
    return Array.from(reasons).map((r) => ({ value: r, label: t(r) }));
  }, [accountNotes, t]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (accountNotes || []).filter((n) => {
      if (!matchesMultiFilter(typeFilters, n.noteType)) return false;
      if (!matchesMultiFilter(partyFilters, n.partyType)) return false;
      if (!matchesMultiFilter(reasonFilters, n.reason || '')) return false;
      if (gstFilter === 'with_gst' && (Number(n.gstRate) || 0) <= 0) return false;
      if (gstFilter === 'no_gst' && (Number(n.gstRate) || 0) > 0) return false;
      if (!isDateInFilterRange(n.date || n.createdAt, dateRange, customStartDate, customEndDate)) return false;
      if (!q) return true;
      return (
        String(n.noteNumber || '').toLowerCase().includes(q) ||
        String(n.partyName || '').toLowerCase().includes(q) ||
        String(n.referenceDocNumber || '').toLowerCase().includes(q) ||
        String(n.reason || '').toLowerCase().includes(q)
      );
    });
  }, [accountNotes, typeFilters, partyFilters, reasonFilters, gstFilter, dateRange, customStartDate, customEndDate, search]);

  const { slice: pagedNotes, totalItems, totalPages, safePage } = useMemo(
    () => paginate(filtered, page, pageSize),
    [filtered, page, pageSize]
  );

  const stats = useMemo(() => {
    const debitTotal = (accountNotes || [])
      .filter((n) => n.noteType === 'DEBIT_NOTE')
      .reduce((s, n) => s + (Number(n.totalAmount) || 0), 0);
    const creditTotal = (accountNotes || [])
      .filter((n) => n.noteType === 'CREDIT_NOTE')
      .reduce((s, n) => s + (Number(n.totalAmount) || 0), 0);
    const debitCount = (accountNotes || []).filter((n) => n.noteType === 'DEBIT_NOTE').length;
    const creditCount = (accountNotes || []).filter((n) => n.noteType === 'CREDIT_NOTE').length;
    return { debitTotal, creditTotal, debitCount, creditCount };
  }, [accountNotes]);

  const partyOptions = form.partyType === 'CUSTOMER' ? customers : suppliers;

  const openModal = (presetType = 'CREDIT_NOTE') => {
    setForm({
      noteType: presetType,
      partyType: presetType === 'DEBIT_NOTE' ? 'SUPPLIER' : 'CUSTOMER',
      partyId: '',
      partyName: '',
      date: formatAccountingIsoDate(new Date()),
      referenceDocNumber: '',
      amount: '',
      gstRate: '0',
      isTaxInclusive: false,
      reason: ACCOUNT_NOTE_REASONS[0],
      notes: '',
      adjustPartyLedger: true
    });
    setModalOpen(true);
  };

  const handleSelectParty = (selectedId) => {
    const match = partyOptions.find((p) => String(p.id || p._id) === String(selectedId));
    setForm((prev) => ({
      ...prev,
      partyId: selectedId,
      partyName: match ? match.name : prev.partyName
    }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.partyName.trim()) {
      showToast(
        'error',
        form.partyType === 'CUSTOMER'
          ? t('Please select or enter customer name.')
          : t('Please select or enter supplier name.')
      );
      return;
    }
    if (!(Number(form.amount) > 0)) {
      showToast('error', t('Amount must be greater than zero.'));
      return;
    }

    const payload = {
      ...form,
      amount: Number(form.amount),
      gstRate: Number(form.gstRate) || 0
    };
    const tempNote = {
      ...payload,
      id: createOptimisticId('note'),
      noteNumber: payload.noteType === 'CREDIT_NOTE' ? 'CN-PENDING' : 'DN-PENDING',
      subTotal: previewTotals.subTotal,
      taxAmount: previewTotals.taxAmount,
      totalAmount: previewTotals.totalAmount,
      createdAt: new Date().toISOString()
    };

    const actions = [
      {
        type: 'create',
        domain: 'accountNotes',
        tempItem: tempNote,
        resolveServerItem: (d) => d?.accountNote
      }
    ];
    const partyDomain = payload.partyType === 'CUSTOMER' ? 'customers' : 'suppliers';
    if (payload.adjustPartyLedger && payload.partyId && !isOptimisticId(payload.partyId)) {
      const sign =
        payload.partyType === 'CUSTOMER'
          ? payload.noteType === 'CREDIT_NOTE'
            ? -1
            : 1
          : payload.noteType === 'DEBIT_NOTE'
            ? -1
            : 1;
      actions.push({
        type: 'balanceDelta',
        domain: partyDomain,
        targetId: payload.partyId,
        delta: sign * previewTotals.totalAmount
      });
    }

    setModalOpen(false);
    setSaving(false);
    showToast('success', t('Issued {{note}}.', { note: tempNote.noteNumber }));

    void runOptimisticDomain({
      actions,
      request: async () => {
        const res = await apiClient.post('/api/debit-credit-notes', payload, {
          headers: { Authorization: `Bearer ${token}` },
          silent: true
        });
        return { res, data: getApiData(res) };
      },
      scope: 'accounting',
      errorMessage: t('Could not issue note.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Could not issue note.'));
      }
    });
  };

  const handleDelete = async (note) => {
    if (
      !window.confirm(
        t('Delete {{note}}? Any synced Customer/Supplier balance adjustment will be reversed.', {
          note: note.noteNumber,
        })
      )
    ) {
      return;
    }
    const id = note.id || note._id;
    try {
      const res = await apiClient.delete(`/api/debit-credit-notes/${id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = getApiData(res);
      if (res.ok && data.success) {
        showToast('success', data.message || t('Note deleted.'));
        onRefresh?.();
      } else {
        showToast('error', data.message || t('Could not delete note.'));
      }
    } catch {
      showToast('error', t('Network error.'));
    }
  };

  const handleExportCsv = () => {
    const headers = ['Note #', 'Type', 'Date', 'Party Type', 'Party Name', 'Ref Doc', 'SubTotal', 'GST %', 'Tax', 'Total', 'Reason'];
    const lines = filtered.map((n) => [
      n.noteNumber,
      n.noteType,
      formatAccountingIsoDate(n.date),
      n.partyType,
      `"${String(n.partyName || '').replace(/"/g, '""')}"`,
      `"${String(n.referenceDocNumber || '').replace(/"/g, '""')}"`,
      n.subTotal || 0,
      n.gstRate || 0,
      n.taxAmount || 0,
      n.totalAmount || 0,
      `"${String(n.reason || '').replace(/"/g, '""')}"`
    ].join(','));
    const blob = new Blob([[headers.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'debit-credit-notes.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {toast && (
        <div
          className={`px-4 py-3 rounded-xl text-sm font-medium border ${
            toast.type === 'error'
              ? 'bg-rose-500/10 border-rose-500/30 text-rose-500'
              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-500'
          }`}
        >
          {toast.message}
        </div>
      )}

      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-end gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 sm:p-3.5">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
          >
            <LuDownload className="w-[18px] h-[18px]" /> {t('Export CSV')}
          </button>
          <button
            type="button"
            onClick={() => openModal('DEBIT_NOTE')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl bg-amber-600 text-white hover:bg-amber-700"
          >
            <LuPlus className="w-[18px] h-[18px]" /> {t('Debit Note')}
          </button>
          <button
            type="button"
            onClick={() => openModal('CREDIT_NOTE')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl bg-indigo-600 text-white hover:bg-indigo-700"
          >
            <LuPlus className="w-[18px] h-[18px]" /> {t('Credit Note')}
          </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500">{t('Debit Notes Total')}</div>
          <div className="text-lg font-bold text-amber-500 tabular-nums mt-1">{fmtAmt(stats.debitTotal)}</div>
          <div className="text-[11px] text-slate-400">
            {t('{{count}} notes issued', { count: stats.debitCount })}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500">{t('Credit Notes Total')}</div>
          <div className="text-lg font-bold text-indigo-500 tabular-nums mt-1">{fmtAmt(stats.creditTotal)}</div>
          <div className="text-[11px] text-slate-400">
            {t('{{count}} notes issued', { count: stats.creditCount })}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500">{t('Total Adjustments')}</div>
          <div className="text-lg font-bold text-slate-900 dark:text-white mt-1">{accountNotes.length}</div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500">{t('Net Variance')}</div>
          <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums mt-1">
            {fmtAmt(Math.abs(stats.debitTotal - stats.creditTotal))}
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => { setTypeFilters([]); setPage(1); }}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer ${
                typeFilters.length === 0
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
              }`}
            >
              {t('All Notes')}
            </button>
            {['DEBIT_NOTE', 'CREDIT_NOTE'].map((noteType) => {
              const active = typeFilters.includes(noteType);
              return (
                <button
                  key={noteType}
                  type="button"
                  onClick={() => { setTypeFilters((prev) => toggleMultiFilterValue(prev, noteType)); setPage(1); }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer ${
                    active
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                  }`}
                >
                  {noteType === 'DEBIT_NOTE' ? t('Debit Notes') : t('Credit Notes')}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => { setPartyFilters([]); setPage(1); }}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer ${
                partyFilters.length === 0
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
              }`}
            >
              {t('All Parties')}
            </button>
            {['CUSTOMER', 'SUPPLIER'].map((p) => {
              const active = partyFilters.includes(p);
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => { setPartyFilters((prev) => toggleMultiFilterValue(prev, p)); setPage(1); }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer ${
                    active
                      ? 'bg-indigo-600 text-white'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                  }`}
                >
                  {p === 'CUSTOMER' ? t('Customers') : t('Suppliers')}
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-72">
            <LuSearch className="w-[18px] h-[18px] text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder={t('Search note #, party, ref doc...')}
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <DateRangeFilterBar
            range={dateRange}
            onRangeChange={(v) => { setDateRange(v); setPage(1); }}
            customStartDate={customStartDate}
            onCustomStartChange={(v) => { setCustomStartDate(v); setPage(1); }}
            customEndDate={customEndDate}
            onCustomEndChange={(v) => { setCustomEndDate(v); setPage(1); }}
            presets={SHORT_DATE_RANGE_PRESETS}
          />
          <MultiSelectFilter
            label={t('Reason')}
            allLabel={t('All Reasons')}
            selected={reasonFilters}
            onChange={(vals) => { setReasonFilters(vals); setPage(1); }}
            options={reasonFilterOptions}
          />
          <select
            value={gstFilter}
            onChange={(e) => { setGstFilter(e.target.value); setPage(1); }}
            className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs font-medium"
          >
            <option value="all">{t('All GST')}</option>
            <option value="with_gst">{t('With GST')}</option>
            <option value="no_gst">{t('Without GST')}</option>
          </select>
          {(search || typeFilters.length > 0 || partyFilters.length > 0 || reasonFilters.length > 0 || gstFilter !== 'all' || dateRange !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setTypeFilters([]);
                setPartyFilters([]);
                setReasonFilters([]);
                setGstFilter('all');
                setDateRange('all');
                setCustomStartDate('');
                setCustomEndDate('');
                setPage(1);
              }}
              className="px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 rounded-lg border border-rose-200 cursor-pointer ml-auto"
            >
              {t('Clear Filters')}
            </button>
          )}
        </div>
      </div>

      {/* Notes Table & Mobile Cards */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
          {pagedNotes.length === 0 ? (
            <div className="py-10 px-4 text-center text-slate-400">
              {t('No Debit or Credit Notes issued yet.')}
            </div>
          ) : (
            pagedNotes.map((n) => (
              <div key={n.id || n._id} className="p-3.5 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">{n.noteNumber}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          n.noteType === 'DEBIT_NOTE'
                            ? 'bg-amber-500/15 text-amber-500'
                            : 'bg-indigo-500/15 text-indigo-500'
                        }`}
                      >
                        {n.noteType === 'DEBIT_NOTE' ? t('Debit Note') : t('Credit Note')}
                      </span>
                    </div>
                    <p className="font-medium text-slate-900 dark:text-white mt-0.5">{n.partyName}</p>
                    <p className="text-[10px] text-slate-400">
                      {formatAccountingIsoDate(n.date)} • {t(n.partyType)} {n.adjustPartyLedger ? t('• Synced to Ledger') : ''}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="tabular-nums font-bold text-slate-900 dark:text-white">{fmtAmt(n.totalAmount)}</div>
                    <div className="text-[10px] text-slate-400">{t('Tax')}: {fmtAmt(n.taxAmount)}</div>
                  </div>
                </div>
                <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 dark:border-slate-800/60">
                  <div className="text-[11px] text-slate-500 truncate pr-2">
                    {n.referenceDocNumber ? `${t('Ref')}: ${n.referenceDocNumber} • ` : ''}{n.reason ? t(n.reason) : ''}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(n)}
                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10 shrink-0"
                    title={t('Delete & Reverse')}
                  >
                    <LuTrash2 className="w-[18px] h-[18px]" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">{t('Note #')}</th>
                <th className="py-3 px-4">{t('Date')}</th>
                <th className="py-3 px-4">{t('Type')}</th>
                <th className="py-3 px-4">{t('Party')}</th>
                <th className="py-3 px-4">{t('Ref Bill')}</th>
                <th className="py-3 px-4">{t('Reason')}</th>
                <th className="py-3 px-4 text-right">{t('Tax')}</th>
                <th className="py-3 px-4 text-right">{t('Total (₹)')}</th>
                <th className="py-3 px-4 text-right">{t('Action')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {pagedNotes.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-400">
                    {t('No Debit or Credit Notes issued yet.')}
                  </td>
                </tr>
              ) : (
                pagedNotes.map((n) => (
                  <tr key={n.id || n._id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-800 dark:text-slate-100">
                      {n.noteNumber}
                    </td>
                    <td className="py-3 px-4 text-slate-500">{formatAccountingIsoDate(n.date)}</td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          n.noteType === 'DEBIT_NOTE'
                            ? 'bg-amber-500/15 text-amber-500'
                            : 'bg-indigo-500/15 text-indigo-500'
                        }`}
                      >
                        {n.noteType === 'DEBIT_NOTE' ? t('Debit Note') : t('Credit Note')}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 dark:text-white">{n.partyName}</div>
                      <div className="text-[10px] text-slate-400">
                        {n.partyType} {n.adjustPartyLedger ? t('• Synced to Ledger') : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-500">{n.referenceDocNumber || '—'}</td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{n.reason}</td>
                    <td className="py-3 px-4 text-right tabular-nums text-slate-500">{fmtAmt(n.taxAmount)}</td>
                    <td className="py-3 px-4 text-right tabular-nums font-bold text-slate-900 dark:text-white">
                      {fmtAmt(n.totalAmount)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleDelete(n)}
                        className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10"
                        title={t('Delete & Reverse')}
                      >
                        <LuTrash2 className="w-[18px] h-[18px]" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {totalItems > 0 && (
        <Pagination
          page={safePage}
          totalPages={totalPages}
          totalItems={totalItems}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(sz) => { setPageSize(sz); setPage(1); }}
        />
      )}

      {/* Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                {t('Issue')} {form.noteType === 'DEBIT_NOTE' ? t('Debit Note') : t('Credit Note')}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">{t('Note Type')}</label>
                  <select
                    value={form.noteType}
                    onChange={(e) => setForm({ ...form, noteType: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value="DEBIT_NOTE">{t('Debit Note')}</option>
                    <option value="CREDIT_NOTE">{t('Credit Note')}</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">{t('Party Type')}</label>
                  <select
                    value={form.partyType}
                    onChange={(e) => setForm({ ...form, partyType: e.target.value, partyId: '', partyName: '' })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value="CUSTOMER">{t('Customer (Debtors / Khata)')}</option>
                    <option value="SUPPLIER">{t('Supplier (Creditors)')}</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {form.partyType === 'CUSTOMER' ? t('Select Customer') : t('Select Supplier')}
                  </label>
                  <select
                    value={form.partyId}
                    onChange={(e) => handleSelectParty(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value="">{t('-- Optional Registered Party --')}</option>
                    {partyOptions.map((p) => (
                      <option key={p.id || p._id} value={p.id || p._id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">{t('Party Name *')}</label>
                  <input
                    type="text"
                    required
                    value={form.partyName}
                    onChange={(e) => setForm({ ...form, partyName: e.target.value })}
                    placeholder={t('Party name...')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">{t('Date')}</label>
                  <input
                    type="date"
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">{t('Ref Invoice / Bill #')}</label>
                  <input
                    type="text"
                    value={form.referenceDocNumber}
                    onChange={(e) => setForm({ ...form, referenceDocNumber: e.target.value })}
                    placeholder={t('e.g. INV-1024 or PUR-1009')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">{t('Amount (₹) *')}</label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={form.amount}
                    onChange={(e) => setForm({ ...form, amount: e.target.value })}
                    placeholder="0.00"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">{t('GST %')}</label>
                  <select
                    value={form.gstRate}
                    onChange={(e) => setForm({ ...form, gstRate: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value="0">{t('0% (Exempt)')}</option>
                    <option value="5">5%</option>
                    <option value="12">12%</option>
                    <option value="18">18%</option>
                    <option value="28">28%</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 py-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isTaxInclusive}
                    onChange={(e) => setForm({ ...form, isTaxInclusive: e.target.checked })}
                  />
                  <span>{t('GST Inclusive')}</span>
                </label>
              </div>

              {Number(form.amount) > 0 && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 flex justify-between text-[11px]">
                  <span>{t('Taxable')}: <strong>{fmtAmt(previewTotals.subTotal)}</strong></span>
                  <span>{t('GST')}: <strong>{fmtAmt(previewTotals.taxAmount)}</strong></span>
                  <span>{t('Total Note')}: <strong className="text-indigo-500">{fmtAmt(previewTotals.totalAmount)}</strong></span>
                </div>
              )}

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">{t('Reason')}</label>
                <select
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  {ACCOUNT_NOTE_REASONS.map((r) => (
                    <option key={r} value={r}>{t(r)}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">{t('Notes')}</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder={t('Optional details...')}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              {form.partyId && (
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.adjustPartyLedger}
                    onChange={(e) => setForm({ ...form, adjustPartyLedger: e.target.checked })}
                  />
                  <span>
                    {form.partyType === 'CUSTOMER'
                      ? t('Sync automatically with Customer Khata balance')
                      : t('Sync automatically with Supplier Ledger balance')}
                  </span>
                </label>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-semibold hover:bg-indigo-700 disabled:opacity-50"
                >
                  {saving ? t('Issuing...') : t('Issue Note')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
