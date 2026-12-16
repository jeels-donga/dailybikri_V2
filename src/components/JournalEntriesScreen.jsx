import React, { useMemo, useState } from 'react';
import {
  LuPlus,
  LuSearch,
  LuPenLine,
  LuTrash2,
  LuBan,
  LuCircleCheck,
  LuX,
  LuDownload
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
import { usePageHeader } from '../utils/pageHeader';
import {
  DEFAULT_CHART_OF_ACCOUNTS,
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
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { apiClient, getApiData } from '../utils/apiClient';

let journalLineKeySeq = 0;
function makeJournalLineKey() {
  journalLineKeySeq += 1;
  return `jl_${journalLineKeySeq}`;
}

function fmtAmt(n) {
  return `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function JournalEntriesScreen({
  ledgerAccounts = [],
  journalEntries = [],
  token,
  onRefresh
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  usePageHeader('Journal Entries (Vouchers)', 'Post manual double-entry adjustments, accruals, capital infusions & depreciation');
  const [search, setSearch] = useState('');
  const [statusFilters, setStatusFilters] = useState([]);
  const [accountFilters, setAccountFilters] = useState([]);
  const [dateRange, setDateRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);

  const accounts = useMemo(
    () => (ledgerAccounts && ledgerAccounts.length > 0 ? ledgerAccounts : DEFAULT_CHART_OF_ACCOUNTS),
    [ledgerAccounts]
  );

  const emptyLine = (defaultCode = '1010') => ({
    _key: makeJournalLineKey(),
    accountCode: defaultCode,
    debit: '',
    credit: '',
    description: ''
  });

  const [form, setForm] = useState({
    date: formatAccountingIsoDate(new Date()),
    narration: '',
    referenceNumber: '',
    lines: [emptyLine('5030'), emptyLine('1010')]
  });

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (journalEntries || []).filter((je) => {
      if (!matchesMultiFilter(statusFilters, je.status || 'POSTED')) return false;
      if (!isDateInFilterRange(je.date || je.createdAt, dateRange, customStartDate, customEndDate)) return false;
      if (accountFilters.length > 0) {
        const hitAcc = (je.lines || []).some((l) => accountFilters.includes(String(l.accountCode || '')));
        if (!hitAcc) return false;
      }
      if (!q) return true;
      return (
        String(je.entryNumber || '').toLowerCase().includes(q) ||
        String(je.narration || '').toLowerCase().includes(q) ||
        String(je.referenceNumber || '').toLowerCase().includes(q) ||
        (je.lines || []).some((l) => String(l.accountName || l.accountCode).toLowerCase().includes(q))
      );
    });
  }, [journalEntries, search, statusFilters, accountFilters, dateRange, customStartDate, customEndDate]);

  const { slice: pagedEntries, totalItems, totalPages, safePage } = useMemo(
    () => paginate(filtered, page, pageSize),
    [filtered, page, pageSize]
  );

  const totals = useMemo(() => {
    const posted = (journalEntries || []).filter((j) => j.status !== 'VOID');
    const voided = (journalEntries || []).filter((j) => j.status === 'VOID');
    const totalVolume = posted.reduce((s, j) => s + (Number(j.totalDebit) || 0), 0);
    return { total: journalEntries.length, posted: posted.length, voided: voided.length, totalVolume };
  }, [journalEntries]);

  const formTotals = useMemo(() => {
    const dr = form.lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
    const cr = form.lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
    const diff = Math.round((dr - cr) * 100) / 100;
    return {
      dr: Math.round(dr * 100) / 100,
      cr: Math.round(cr * 100) / 100,
      diff,
      isBalanced: dr > 0 && Math.abs(diff) <= 0.01
    };
  }, [form.lines]);

  const openCreateModal = () => {
    setEditing(null);
    setForm({
      date: formatAccountingIsoDate(new Date()),
      narration: '',
      referenceNumber: '',
      lines: [emptyLine('5030'), emptyLine('1010')]
    });
    setModalOpen(true);
  };

  const openEditModal = (je) => {
    setEditing(je);
    setForm({
      date: formatAccountingIsoDate(je.date || new Date()),
      narration: je.narration || '',
      referenceNumber: je.referenceNumber || '',
      lines: (je.lines || []).map((l) => ({
        _key: makeJournalLineKey(),
        accountCode: l.accountCode || '1010',
        debit: l.debit > 0 ? String(l.debit) : '',
        credit: l.credit > 0 ? String(l.credit) : '',
        description: l.description || ''
      }))
    });
    setModalOpen(true);
  };

  const updateLine = (idx, key, val) => {
    setForm((prev) => {
      const next = [...prev.lines];
      const line = { ...next[idx], [key]: val };
      if (key === 'debit' && Number(val) > 0) line.credit = '';
      if (key === 'credit' && Number(val) > 0) line.debit = '';
      next[idx] = line;
      return { ...prev, lines: next };
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.narration.trim()) {
      showToast('error', t('Narration is required.'));
      return;
    }
    if (!formTotals.isBalanced) {
      showToast('error', t('Entry must balance (Difference: {{amount}}).', { amount: fmtAmt(Math.abs(formTotals.diff)) }));
      return;
    }
    if (editing && isOptimisticRecord(editing)) {
      showToast('error', t('Could not save journal entry.'));
      return;
    }

    const editingTarget = editing;
    const id = editingTarget ? getEntityId(editingTarget) : '';
    const isEdit = Boolean(id);
    const accMap = new Map(accounts.map((a) => [String(a.code), a.name]));
    const payload = {
      date: form.date,
      narration: form.narration.trim(),
      referenceNumber: form.referenceNumber.trim(),
      lines: form.lines.map((l) => ({
        accountCode: l.accountCode,
        accountName: accMap.get(String(l.accountCode)) || '',
        debit: Number(l.debit) || 0,
        credit: Number(l.credit) || 0,
        description: l.description.trim()
      }))
    };
    const tempJE = isEdit
      ? {
          ...editingTarget,
          ...payload,
          id,
          _id: editingTarget._id || id,
          totalDebit: formTotals.dr,
          totalCredit: formTotals.cr,
          updatedAt: new Date().toISOString()
        }
      : {
          ...payload,
          id: createOptimisticId('je'),
          entryNumber: 'JE-PENDING',
          status: 'POSTED',
          totalDebit: formTotals.dr,
          totalCredit: formTotals.cr,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };

    setModalOpen(false);
    setSaving(false);
    showToast(
      'success',
      isEdit
        ? t('Journal Entry updated.')
        : t('Posted {{entry}}.', { entry: tempJE.entryNumber || t('Journal Entry') })
    );

    void runOptimisticDomain({
      actions: [
        isEdit
          ? {
              type: 'update',
              domain: 'journalEntries',
              targetId: id,
              patch: tempJE,
              resolveServerItem: (d) => d?.journalEntry
            }
          : {
              type: 'create',
              domain: 'journalEntries',
              tempItem: tempJE,
              resolveServerItem: (d) => d?.journalEntry
            }
      ],
      request: async () => {
        const url = isEdit ? `/api/journal-entries/${id}` : '/api/journal-entries';
        const config = {
          headers: { Authorization: `Bearer ${token}` },
          silent: true
        };
        const res = isEdit
          ? await apiClient.put(url, payload, config)
          : await apiClient.post(url, payload, config);
        return { res, data: getApiData(res) };
      },
      scope: 'accounting',
      errorMessage: t('Could not save journal entry.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Could not save journal entry.'));
      }
    });
  };

  const handleToggleVoid = async (je) => {
    const id = getEntityId(je);
    if (!id || isOptimisticRecord(je)) {
      showToast('error', t('Action failed.'));
      return;
    }
    const nextStatus = je.status === 'VOID' ? 'POSTED' : 'VOID';
    showToast(
      'success',
      t('{{entry}} marked {{status}}.', {
        entry: je.entryNumber,
        status: t(nextStatus)
      })
    );

    void runOptimisticDomain({
      actions: [
        {
          type: 'update',
          domain: 'journalEntries',
          targetId: id,
          patch: { status: nextStatus },
          resolveServerItem: (d) => d?.journalEntry
        }
      ],
      request: async () => {
        const res = await apiClient.post(`/api/journal-entries/${id}/void`, undefined, {
          headers: { Authorization: `Bearer ${token}` },
          silent: true
        });
        return { res, data: getApiData(res) };
      },
      scope: 'accounting',
      errorMessage: t('Action failed.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Action failed.'));
      }
    });
  };

  const handleDelete = async (je) => {
    if (!window.confirm(t('Delete Journal Entry {{entry}}?', { entry: je.entryNumber }))) return;
    const id = je.id || je._id;
    try {
      const res = await apiClient.delete(`/api/journal-entries/${id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = getApiData(res);
      if (res.ok && data.success) {
        showToast('success', data.message || t('Deleted.'));
        onRefresh?.();
      } else {
        showToast('error', data.message || t('Could not delete entry.'));
      }
    } catch {
      showToast('error', t('Network error.'));
    }
  };

  const handleExportCsv = () => {
    const headers = ['Voucher #', 'Date', 'Status', 'Narration', 'Reference', 'Account Code', 'Account Name', 'Debit', 'Credit'];
    const rows = [];
    filtered.forEach((je) => {
      (je.lines || []).forEach((l) => {
        rows.push([
          je.entryNumber,
          formatAccountingIsoDate(je.date),
          je.status,
          `"${String(je.narration || '').replace(/"/g, '""')}"`,
          `"${String(je.referenceNumber || '').replace(/"/g, '""')}"`,
          l.accountCode,
          `"${String(l.accountName || '').replace(/"/g, '""')}"`,
          l.debit || 0,
          l.credit || 0
        ].join(','));
      });
    });
    const blob = new Blob([[headers.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'journal-entries.csv';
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
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-indigo-600 text-white hover:bg-indigo-700 shadow-sm"
          >
            <LuPlus className="w-[18px] h-[18px]" /> {t('New Journal Entry')}
          </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500">{t('Total Vouchers')}</div>
          <div className="text-lg font-bold text-slate-900 dark:text-white mt-1">{totals.total}</div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500">{t('Posted Entries')}</div>
          <div className="text-lg font-bold text-emerald-500 mt-1">{totals.posted}</div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500">{t('Voided')}</div>
          <div className="text-lg font-bold text-slate-500 mt-1">{totals.voided}</div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500">{t('Posted Volume')}</div>
          <div className="text-lg font-bold text-indigo-500 tabular-nums mt-1">{fmtAmt(totals.totalVolume)}</div>
        </div>
      </div>

      {/* Filters */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => { setStatusFilters([]); setPage(1); }}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer ${
                statusFilters.length === 0
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
              }`}
            >
              {t('ALL')}
            </button>
            {['POSTED', 'VOID'].map((st) => {
              const active = statusFilters.includes(st);
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => { setStatusFilters((prev) => toggleMultiFilterValue(prev, st)); setPage(1); }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer ${
                    active
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                  }`}
                >
                  {t(st)}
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
              placeholder={t('Search voucher #, narration, account...')}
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
            label={t('Account')}
            allLabel={t('All Accounts')}
            searchable
            selected={accountFilters}
            onChange={(vals) => { setAccountFilters(vals); setPage(1); }}
            options={accounts.map((a) => ({ value: String(a.code), label: `${a.code} — ${a.name}` }))}
          />
          {(search || statusFilters.length > 0 || accountFilters.length > 0 || dateRange !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setStatusFilters([]);
                setAccountFilters([]);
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

      {/* Entries List */}
      <div className="space-y-3">
        {pagedEntries.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-xs text-slate-400">
            {t('No manual journal vouchers yet. Click "New Journal Entry" to record your first balanced entry.')}
          </div>
        ) : (
          pagedEntries.map((je) => (
            <div
              key={je.id || je._id}
              className={`bg-white dark:bg-slate-900 border rounded-2xl p-4 ${
                je.status === 'VOID'
                  ? 'border-slate-200 dark:border-slate-800 opacity-65'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-indigo-500">{je.entryNumber}</span>
                    <span className="text-xs text-slate-400">{formatAccountingIsoDate(je.date)}</span>
                    <span
                      className={`px-2 py-0.5 text-[10px] font-semibold rounded-full ${
                        je.status === 'VOID'
                          ? 'bg-slate-500/15 text-slate-500'
                          : 'bg-emerald-500/15 text-emerald-500'
                      }`}
                    >
                      {t(je.status)}
                    </span>
                    {je.referenceNumber && (
                      <span className="text-[11px] text-slate-400">{t('Ref')}: {je.referenceNumber}</span>
                    )}
                  </div>
                  <div className="text-sm font-medium text-slate-900 dark:text-white mt-1">{je.narration}</div>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold tabular-nums text-slate-700 dark:text-slate-200 mr-2">
                    {fmtAmt(je.totalDebit)}
                  </span>
                  <button
                    type="button"
                    onClick={() => openEditModal(je)}
                    title={t('Edit')}
                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <LuPenLine className="w-[18px] h-[18px]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleVoid(je)}
                    title={je.status === 'VOID' ? t('Restore Entry') : t('Void Entry')}
                    className="p-1.5 rounded-lg text-amber-500 hover:bg-amber-500/10"
                  >
                    {je.status === 'VOID' ? <LuCircleCheck className="w-[18px] h-[18px]" /> : <LuBan className="w-[18px] h-[18px]" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(je)}
                    title={t('Delete')}
                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10"
                  >
                    <LuTrash2 className="w-[18px] h-[18px]" />
                  </button>
                </div>
              </div>

              <div className="md:hidden space-y-1.5 mt-2.5">
                {(je.lines || []).map((l, idx) => (
                  <div key={idx} className="p-2.5 rounded-lg bg-slate-50/80 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 flex items-start justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-800 dark:text-slate-200 truncate">
                        <span className="font-mono text-slate-400 mr-1.5">{l.accountCode}</span>
                        {t(l.accountName)}
                      </p>
                      {l.description && (
                        <p className="text-[11px] text-slate-500 mt-0.5">{l.description}</p>
                      )}
                    </div>
                    <div className="text-right tabular-nums font-medium shrink-0 text-[11px]">
                      {l.debit > 0 && <div className="text-emerald-600 dark:text-emerald-400">{t('Dr')} {fmtAmt(l.debit)}</div>}
                      {l.credit > 0 && <div className="text-sky-600 dark:text-sky-400">{t('Cr')} {fmtAmt(l.credit)}</div>}
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden md:block overflow-x-auto mt-2.5">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-[11px] text-slate-400">
                      <th className="py-1 text-left font-medium">{t('Account')}</th>
                      <th className="py-1 text-left font-medium">{t('Line Memo')}</th>
                      <th className="py-1 text-right font-medium">{t('Debit (₹)')}</th>
                      <th className="py-1 text-right font-medium">{t('Credit (₹)')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                    {(je.lines || []).map((l, idx) => (
                      <tr key={idx}>
                        <td className="py-1.5 font-medium text-slate-800 dark:text-slate-200">
                          <span className="font-mono text-slate-400 mr-1.5">{l.accountCode}</span>
                          {t(l.accountName)}
                        </td>
                        <td className="py-1.5 text-slate-500">{l.description || '—'}</td>
                        <td className="py-1.5 text-right tabular-nums text-emerald-600 dark:text-emerald-400 font-medium">
                          {l.debit > 0 ? fmtAmt(l.debit) : ''}
                        </td>
                        <td className="py-1.5 text-right tabular-nums text-sky-600 dark:text-sky-400 font-medium">
                          {l.credit > 0 ? fmtAmt(l.credit) : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))
        )}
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

      {/* Journal Voucher Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                {editing ? t('Edit Journal Entry {{entry}}', { entry: editing.entryNumber }) : t('New Double-Entry Journal Voucher')}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">{t('Voucher Date *')}</label>
                  <input
                    type="date"
                    required
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">{t('Reference / Party')}</label>
                  <input
                    type="text"
                    value={form.referenceNumber}
                    onChange={(e) => setForm({ ...form, referenceNumber: e.target.value })}
                    placeholder={t('Bill #, Cheque #, Partner...')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">{t('Narration *')}</label>
                  <input
                    type="text"
                    required
                    value={form.narration}
                    onChange={(e) => setForm({ ...form, narration: e.target.value })}
                    placeholder={t('Reason for adjustment...')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {form.lines.map((line, idx) => (
                  <div key={line._key} className="p-3 space-y-2.5 bg-white dark:bg-slate-900">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-500">{t('Line #{{num}}', { num: idx + 1 })}</span>
                      {form.lines.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setForm((p) => ({ ...p, lines: p.lines.filter((_, i) => i !== idx) }))}
                          className="text-rose-500 hover:text-rose-600 p-1"
                        >
                          <LuTrash2 className="w-[18px] h-[18px]" />
                        </button>
                      )}
                    </div>
                    <select
                      value={line.accountCode}
                      onChange={(e) => updateLine(idx, 'accountCode', e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                    >
                      {accounts.map((acc) => (
                        <option key={acc.code} value={acc.code}>
                          {acc.code} — {acc.name} ({acc.accountType})
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={line.description}
                      onChange={(e) => updateLine(idx, 'description', e.target.value)}
                      placeholder={t('Line description...')}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-medium text-slate-500 mb-1">{t('Debit (₹)')}</label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.debit}
                          onChange={(e) => updateLine(idx, 'debit', e.target.value)}
                          placeholder="0.00"
                          className="w-full px-2.5 py-1.5 text-right rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-medium text-slate-500 mb-1">{t('Credit (₹)')}</label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={line.credit}
                          onChange={(e) => updateLine(idx, 'credit', e.target.value)}
                          placeholder="0.00"
                          className="w-full px-2.5 py-1.5 text-right rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white tabular-nums"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden md:block border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                <table className="w-full min-w-[600px]">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-[11px] text-slate-500">
                    <tr>
                      <th className="py-2 px-3 text-left">{t('Ledger Account')}</th>
                      <th className="py-2 px-3 text-left">{t('Line Note')}</th>
                      <th className="py-2 px-3 text-right w-28">{t('Debit (₹)')}</th>
                      <th className="py-2 px-3 text-right w-28">{t('Credit (₹)')}</th>
                      <th className="py-2 px-2 w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {form.lines.map((line, idx) => (
                      <tr key={line._key}>
                        <td className="p-2">
                          <select
                            value={line.accountCode}
                            onChange={(e) => updateLine(idx, 'accountCode', e.target.value)}
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                          >
                            {accounts.map((acc) => (
                              <option key={acc.code} value={acc.code}>
                                {acc.code} — {acc.name} ({acc.accountType})
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            value={line.description}
                            onChange={(e) => updateLine(idx, 'description', e.target.value)}
                            placeholder={t('Line description...')}
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={line.debit}
                            onChange={(e) => updateLine(idx, 'debit', e.target.value)}
                            placeholder="0.00"
                            className="w-full px-2 py-1.5 text-right rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white tabular-nums"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={line.credit}
                            onChange={(e) => updateLine(idx, 'credit', e.target.value)}
                            placeholder="0.00"
                            className="w-full px-2 py-1.5 text-right rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white tabular-nums"
                          />
                        </td>
                        <td className="p-2 text-center">
                          {form.lines.length > 2 && (
                            <button
                              type="button"
                              onClick={() => setForm((p) => ({ ...p, lines: p.lines.filter((_, i) => i !== idx) }))}
                              className="text-rose-500 hover:text-rose-600"
                            >
                              <LuTrash2 className="w-[18px] h-[18px]" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, lines: [...p.lines, emptyLine('1010')] }))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-medium"
                >
                  <LuPlus className="w-[18px] h-[18px]" /> {t('Add Line')}
                </button>

                <div className="flex items-center gap-4 text-xs">
                  <span>{t('Total Dr')}: <strong className="tabular-nums text-emerald-500">{fmtAmt(formTotals.dr)}</strong></span>
                  <span>{t('Total Cr')}: <strong className="tabular-nums text-sky-500">{fmtAmt(formTotals.cr)}</strong></span>
                  <span
                    className={`px-2 py-0.5 rounded-full font-semibold ${
                      formTotals.isBalanced
                        ? 'bg-emerald-500/15 text-emerald-500'
                        : 'bg-rose-500/15 text-rose-500'
                    }`}
                  >
                    {formTotals.isBalanced ? t('Balanced') : t('Diff: {{amount}}', { amount: fmtAmt(Math.abs(formTotals.diff)) })}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving || !formTotals.isBalanced}
                  className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-semibold hover:bg-indigo-700 disabled:opacity-50"
                >
                  {saving ? t('Posting...') : t('Post Journal Entry')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
