import React, { useEffect, useMemo, useState } from 'react';
import {
  LuLock,
  LuLockOpen,
  LuCircleCheckBig,
  LuTriangleAlert,
  LuDownload
} from 'react-icons/lu';
import {
  DENOMINATION_NOTES,
  buildUnifiedCashBankLedger,
  computeDailyClosingSummary,
  computeDenominationTotal,
  formatCashBankIsoDate
} from '../../shared/cashBankAutomation';
import { usePageHeader } from '../utils/pageHeader';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import MultiSelectFilter from './common/MultiSelectFilter';
import DateRangeFilterBar from './common/DateRangeFilterBar';
import { VirtualizedList, VirtualizedTable } from './common/VirtualizedList';
import { isDateInFilterRange, matchesMultiFilter } from '../../shared/filterUtils';
import { apiClient, getApiData } from '../utils/apiClient';

const EMPTY_DENOMS = {
  n500: '',
  n200: '',
  n100: '',
  n50: '',
  n20: '',
  n10: '',
  coins: ''
};

export default function DailyClosingScreen({
  accounts = [],
  cashBankTxns = [],
  dailyClosings = [],
  invoices = [],
  sellReturns = [],
  purchasePayments = [],
  purchaseReturns = [],
  expenses = [],
  khataEntries = [],
  token,
  onRefresh
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  usePageHeader('Daily Closing Balance (EOD Register)', 'Reconcile opening & closing cash drawer with note denominations, Bank & UPI totals');
  const [selectedDate, setSelectedDate] = useState(formatCashBankIsoDate(new Date()));
  const [denominations, setDenominations] = useState(EMPTY_DENOMS);
  const [manualCountedCash, setManualCountedCash] = useState('');
  const [notes, setNotes] = useState('');
  const [closingStatus, setClosingStatus] = useState('CLOSED');
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);
  const [histRange, setHistRange] = useState('all');
  const [histCustomStart, setHistCustomStart] = useState('');
  const [histCustomEnd, setHistCustomEnd] = useState('');
  const [histStatusFilter, setHistStatusFilter] = useState([]);
  const [varianceOnly, setVarianceOnly] = useState(false);

  const filteredClosings = useMemo(() => {
    return (dailyClosings || []).filter((c) => {
      if (!isDateInFilterRange(c.dateKey || c.createdAt, histRange, histCustomStart, histCustomEnd)) return false;
      if (!matchesMultiFilter(histStatusFilter, c.status || 'CLOSED')) return false;
      if (varianceOnly && Math.abs(Number(c.cashVariance) || 0) <= 0.01) return false;
      return true;
    });
  }, [dailyClosings, histRange, histCustomStart, histCustomEnd, histStatusFilter, varianceOnly]);

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const daySummary = useMemo(() => {
    const ledger = buildUnifiedCashBankLedger({
      accounts,
      cashBankTxns,
      invoices,
      sellReturns,
      purchasePayments,
      purchaseReturns,
      expenses,
      khataEntries
    });
    return computeDailyClosingSummary({
      chronological: ledger.allChronological,
      dailyClosings,
      targetDateKey: selectedDate
    });
  }, [
    accounts, cashBankTxns, dailyClosings, invoices,
    sellReturns, purchasePayments, purchaseReturns, expenses, khataEntries, selectedDate
  ]);

  useEffect(() => {
    const rec = daySummary.existingClosing;
    if (rec) {
      setDenominations({
        n500: rec.denominations?.n500 ? String(rec.denominations.n500) : '',
        n200: rec.denominations?.n200 ? String(rec.denominations.n200) : '',
        n100: rec.denominations?.n100 ? String(rec.denominations.n100) : '',
        n50: rec.denominations?.n50 ? String(rec.denominations.n50) : '',
        n20: rec.denominations?.n20 ? String(rec.denominations.n20) : '',
        n10: rec.denominations?.n10 ? String(rec.denominations.n10) : '',
        coins: rec.denominations?.coins ? String(rec.denominations.coins) : ''
      });
      setManualCountedCash(String(rec.countedCash ?? ''));
      setNotes(rec.notes || '');
      setClosingStatus(rec.status || 'CLOSED');
    } else {
      setDenominations(EMPTY_DENOMS);
      setManualCountedCash(String(daySummary.expectedClosingCash));
      setNotes('');
      setClosingStatus('CLOSED');
    }
  }, [selectedDate, daySummary.existingClosing, daySummary.expectedClosingCash]);

  const denomTotal = useMemo(() => computeDenominationTotal(denominations), [denominations]);
  const effectiveCountedCash = useMemo(() => {
    if (manualCountedCash !== '' && !Number.isNaN(Number(manualCountedCash))) {
      return Number(manualCountedCash);
    }
    return denomTotal > 0 ? denomTotal : daySummary.expectedClosingCash;
  }, [manualCountedCash, denomTotal, daySummary.expectedClosingCash]);

  const liveVariance = Math.round((effectiveCountedCash - daySummary.expectedClosingCash) * 100) / 100;

  const handleSaveClosing = async (e) => {
    e.preventDefault();
    const existing = daySummary.existingClosing;
    if (existing && isOptimisticRecord(existing)) {
      showToast('error', t('Could not save daily closing.'));
      return;
    }

    const payload = {
      dateKey: selectedDate,
      denominations,
      countedCash: effectiveCountedCash,
      status: closingStatus,
      notes: notes.trim()
    };
    const existingId = existing ? getEntityId(existing) : '';
    const tempClosing = {
      ...(existing || {}),
      id: existingId || createOptimisticId('eod'),
      dateKey: selectedDate,
      openingCash: daySummary.openingCash,
      cashInTotal: daySummary.cashInTotal,
      cashOutTotal: daySummary.cashOutTotal,
      expectedClosingCash: daySummary.expectedClosingCash,
      countedCash: effectiveCountedCash,
      cashVariance: liveVariance,
      closingBankTotal: daySummary.closingBankTotal,
      closingUpiTotal: daySummary.closingUpiTotal,
      totalLiquidity: daySummary.totalLiquidity,
      denominations,
      status: closingStatus,
      notes: payload.notes,
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    setSaving(false);
    showToast('success', t('Saved Daily Closing Balance for {{date}}.', { date: selectedDate }));

    void runOptimisticDomain({
      actions: [
        existing
          ? {
              type: 'update',
              domain: 'dailyClosings',
              targetId: existingId,
              patch: tempClosing,
              resolveServerItem: (d) => d?.closing || d?.dailyClosing
            }
          : {
              type: 'create',
              domain: 'dailyClosings',
              tempItem: tempClosing,
              resolveServerItem: (d) => d?.closing || d?.dailyClosing
            }
      ],
      request: async () => {
        const res = await apiClient.post('/api/daily-closings', payload, {
          headers: { Authorization: `Bearer ${token}` },
          silent: true
        });
        return { res, data: getApiData(res) };
      },
      scope: 'cashBank',
      errorMessage: t('Could not save daily closing.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Could not save daily closing.'));
      }
    });
  };

  const handleReopen = async (rec) => {
    const id = getEntityId(rec);
    if (!id || isOptimisticRecord(rec)) {
      showToast('error', t('Failed to reopen register.'));
      return;
    }
    showToast('success', t('Reopened register for {{date}}.', { date: rec.dateKey }));

    void runOptimisticDomain({
      actions: [
        {
          type: 'remove',
          domain: 'dailyClosings',
          targetId: id
        }
      ],
      request: async () => {
        const res = await apiClient.delete(`/api/daily-closings/${id}`, {
          headers: { Authorization: `Bearer ${token}` },
          silent: true
        });
        return { res, data: getApiData(res) };
      },
      scope: 'cashBank',
      errorMessage: t('Failed to reopen register.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Failed to reopen register.'));
      }
    });
  };

  const handleExportCsv = () => {
    const headers = ['Date', 'Status', 'Opening Cash', 'Cash In', 'Cash Out', 'Expected Cash', 'Counted Cash', 'Variance', 'Closing Bank', 'Closing UPI', 'Total Liquidity', 'Closed By'];
    const lines = (dailyClosings || []).map((c) => [
      c.dateKey,
      c.status,
      c.openingCash,
      c.cashInTotal,
      c.cashOutTotal,
      c.expectedClosingCash,
      c.countedCash,
      c.cashVariance,
      c.closingBankTotal,
      c.closingUpiTotal,
      c.totalClosingLiquidity,
      `"${c.closedByName || ''}"`
    ]);
    const csv = [headers.join(','), ...lines.map((l) => l.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `daily_closing_register_${formatCashBankIsoDate(new Date())}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {toast && (
        <div
          className={`fixed top-16 right-4 z-50 px-4 py-2.5 rounded-xl border shadow-lg text-xs font-semibold flex items-center gap-2 ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {toast.type === 'success' ? <LuCircleCheckBig className="w-[18px] h-[18px]" /> : <LuTriangleAlert className="w-[18px] h-[18px]" />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Action Bar */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-3 sm:p-3.5 flex flex-wrap items-center justify-end gap-3">
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value || formatCashBankIsoDate(new Date()))}
            className="px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold bg-white"
          />
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 flex items-center gap-1.5 cursor-pointer"
          >
            <LuDownload className="w-[18px] h-[18px]" /> {t('CSV')}
          </button>
      </div>

      {/* Day Position Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <div className="bg-white rounded-2xl border border-gray-200/80 p-4 space-y-2 text-xs">
          <div className="text-gray-500 font-semibold uppercase tracking-wide text-[10px]">{t('Cash Register Position')}</div>
          <div className="flex justify-between">
            <span className="text-gray-500">{t('Opening Cash')}</span>
            <span className="font-semibold text-gray-900">₹{daySummary.openingCash.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
          </div>
          <div className="flex justify-between text-emerald-700">
            <span>{t('+ Cash In ({{date}})', { date: selectedDate })}</span>
            <span className="font-semibold">+₹{daySummary.cashInTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
          </div>
          <div className="flex justify-between text-rose-700">
            <span>{t('- Cash Out ({{date}})', { date: selectedDate })}</span>
            <span className="font-semibold">-₹{daySummary.cashOutTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
          </div>
          <div className="flex justify-between pt-2 border-t border-gray-100 text-sm font-bold text-gray-900">
            <span>{t('Expected Closing Cash')}</span>
            <span>₹{daySummary.expectedClosingCash.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200/80 p-4 space-y-2 text-xs">
          <div className="text-gray-500 font-semibold uppercase tracking-wide text-[10px]">{t('Bank Accounts Position')}</div>
          <div className="flex justify-between">
            <span className="text-gray-500">{t('Opening Bank')}</span>
            <span className="font-semibold text-gray-900">₹{daySummary.openingBankTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
          </div>
          <div className="flex justify-between text-emerald-700">
            <span>{t('+ Bank Credits / Deposits')}</span>
            <span className="font-semibold">+₹{daySummary.bankInTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
          </div>
          <div className="flex justify-between text-rose-700">
            <span>{t('- Bank Debits / Withdrawals')}</span>
            <span className="font-semibold">-₹{daySummary.bankOutTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
          </div>
          <div className="flex justify-between pt-2 border-t border-gray-100 text-sm font-bold text-indigo-700">
            <span>{t('Closing Bank Balance')}</span>
            <span>₹{daySummary.closingBankTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200/80 p-4 space-y-2 text-xs">
          <div className="text-gray-500 font-semibold uppercase tracking-wide text-[10px]">{t('UPI & Combined Liquidity')}</div>
          <div className="flex justify-between">
            <span className="text-gray-500">{t('Opening UPI')}</span>
            <span className="font-semibold text-gray-900">₹{daySummary.openingUpiTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
          </div>
          <div className="flex justify-between text-emerald-700">
            <span>{t('+ UPI Receipts')}</span>
            <span className="font-semibold">+₹{daySummary.upiInTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
          </div>
          <div className="flex justify-between text-rose-700">
            <span>{t('- UPI Payouts / Settlements')}</span>
            <span className="font-semibold">-₹{daySummary.upiOutTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
          </div>
          <div className="flex justify-between pt-2 border-t border-gray-100 text-sm font-bold text-emerald-700">
            <span>{t('Total Closing Liquidity')}</span>
            <span>₹{daySummary.totalClosingLiquidity.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
          </div>
        </div>
      </div>

      {/* Physical Cash Denomination & Lock Form */}
      <form onSubmit={handleSaveClosing} className="bg-white rounded-2xl border border-gray-200/80 p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-gray-900">
              {t('Physical Cash Count & Denomination Tally ({{date}})', { date: selectedDate })}
            </h3>
            <p className="text-[11px] text-gray-500">
              {t('Enter currency notes count or override physical drawer cash total to lock EOD balance')}
            </p>
          </div>
          {daySummary.existingClosing && (
            <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
              {t('SAVED')}: {t(daySummary.existingClosing.status)}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-xs">
          {DENOMINATION_NOTES.map((note) => (
            <div key={note.key} className="bg-gray-50 border border-gray-200 rounded-xl p-2.5">
              <label className="block font-semibold text-gray-600 mb-1 text-[11px]">{t(note.label)}</label>
              <input
                type="number"
                min="0"
                placeholder="0"
                value={denominations[note.key]}
                onChange={(e) => {
                  const next = { ...denominations, [note.key]: e.target.value };
                  setDenominations(next);
                  setManualCountedCash(String(computeDenominationTotal(next)));
                }}
                className="w-full px-2 py-1.5 rounded-lg border border-gray-200 bg-white font-bold text-gray-900"
              />
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs items-end">
          <div>
            <label className="block font-semibold text-gray-700 mb-1">{t('Actual Physical Cash Count (₹)')}</label>
            <input
              type="number"
              step="0.01"
              value={manualCountedCash}
              onChange={(e) => setManualCountedCash(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-gray-200 font-bold text-sm"
            />
          </div>
          <div>
            <label className="block font-semibold text-gray-700 mb-1">{t('Cash Variance (Short / Excess)')}</label>
            <div
              className={`px-3 py-2 rounded-lg border font-bold text-sm ${
                Math.abs(liveVariance) <= 0.01
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : liveVariance > 0
                  ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                  : 'bg-rose-50 border-rose-200 text-rose-700'
              }`}
            >
              {liveVariance > 0 ? `+₹${liveVariance.toLocaleString('en-IN')}` : `₹${liveVariance.toLocaleString('en-IN')}`}
              {Math.abs(liveVariance) <= 0.01 ? t('(Matched)') : liveVariance > 0 ? t('(Excess)') : t('(Shortage)')}
            </div>
          </div>
          <div>
            <label className="block font-semibold text-gray-700 mb-1">{t('Closing Status')}</label>
            <select
              value={closingStatus}
              onChange={(e) => setClosingStatus(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white font-semibold"
            >
              <option value="CLOSED">{t('CLOSED (End of Day)')}</option>
              <option value="VERIFIED">{t('VERIFIED (Manager Audit)')}</option>
              <option value="OPEN">{t('OPEN')}</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <input
            type="text"
            placeholder={t('Shift remarks / hand-over notes...')}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="flex-1 min-w-[160px] w-full sm:w-auto px-3 py-2 rounded-lg border border-gray-200 text-xs"
          />
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2.5 rounded-xl bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800 disabled:opacity-60 flex items-center gap-1.5 cursor-pointer"
          >
            <LuLock className="w-[18px] h-[18px]" /> {saving ? t('Locking...') : daySummary.existingClosing ? t('Update Daily Closing') : t('Close & Lock Day')}
          </button>
        </div>
      </form>

      {/* Historical Daily Closings */}
      <div className="bg-white rounded-2xl border border-gray-200/80 overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2.5">
          <h3 className="text-sm font-bold text-gray-900">{t('Saved Daily Closing Register History')}</h3>
          <div className="flex flex-wrap items-center gap-2">
            <DateRangeFilterBar
              range={histRange}
              onRangeChange={setHistRange}
              customStartDate={histCustomStart}
              customEndDate={histCustomEnd}
              onCustomStartChange={setHistCustomStart}
              onCustomEndChange={setHistCustomEnd}
            />
            <MultiSelectFilter
              label="Status"
              allLabel="All Status"
              options={[
                { value: 'CLOSED', label: 'CLOSED' },
                { value: 'VERIFIED', label: 'VERIFIED' },
                { value: 'OPEN', label: 'OPEN' }
              ]}
              selected={histStatusFilter}
              onChange={setHistStatusFilter}
            />
            <button
              type="button"
              onClick={() => setVarianceOnly((v) => !v)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                varianceOnly ? 'bg-rose-600 text-white border-rose-600' : 'bg-gray-50 text-gray-700 border-gray-200'
              }`}
            >
              {t('Variance Only')}
            </button>
          </div>
        </div>
        <div className="md:hidden text-xs">
          <VirtualizedList
            items={filteredClosings}
            estimateSize={128}
            getItemKey={(c) => c.id || c._id}
            ariaLabel={t('Daily Closing History')}
            empty={
              <div className="py-10 px-4 text-center text-gray-400 text-xs">
                {t('No days closed & locked yet. Select a date above to reconcile and lock your register.')}
              </div>
            }
            renderItem={(c) => (
              <div className="p-3.5 space-y-2 border-b border-gray-100">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-gray-900">{c.dateKey}</span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      {t(c.status)}
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    {t('Expected')} ₹{Number(c.expectedClosingCash).toLocaleString('en-IN')} • {t('Counted')} ₹{Number(c.countedCash).toLocaleString('en-IN')}
                  </p>
                  <p className="text-[11px] text-gray-500">
                    {t('Bank+UPI')} ₹{((Number(c.closingBankTotal) || 0) + (Number(c.closingUpiTotal) || 0)).toLocaleString('en-IN')}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-bold text-gray-900">₹{Number(c.totalClosingLiquidity).toLocaleString('en-IN')}</p>
                  <p className={`text-[11px] font-bold ${Math.abs(c.cashVariance) <= 0.01 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {t('Var')} ₹{Number(c.cashVariance).toLocaleString('en-IN')}
                  </p>
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => handleReopen(c)}
                  className="px-2.5 py-1 rounded-md border border-gray-200 text-[11px] font-semibold text-gray-600 hover:bg-gray-100 inline-flex items-center gap-1 cursor-pointer"
                >
                  <LuLockOpen className="w-[18px] h-[18px]" /> {t('Reopen')}
                </button>
              </div>
            </div>
            )}
          />
        </div>
        <div className="hidden md:block">
          <VirtualizedTable
            items={filteredClosings}
            estimateSize={42}
            getItemKey={(c) => c.id || c._id}
            colSpan={8}
            ariaLabel={t('Daily Closing History')}
            tableClassName="w-full text-left border-collapse text-xs"
            bodyClassName="divide-y divide-gray-100"
            emptyContent={
              <div className="py-10 text-center text-gray-400 text-xs">
                {t('No days closed & locked yet. Select a date above to reconcile and lock your register.')}
              </div>
            }
            header={
              <thead className="sticky top-0 z-10">
                <tr className="bg-gray-50 border-b border-gray-200 text-gray-500 font-semibold">
                  <th className="py-2.5 px-3.5">{t('Date')}</th>
                  <th className="py-2.5 px-3.5">{t('Status')}</th>
                  <th className="py-2.5 px-3.5 text-right">{t('Expected Cash')}</th>
                  <th className="py-2.5 px-3.5 text-right">{t('Counted Cash')}</th>
                  <th className="py-2.5 px-3.5 text-right">{t('Variance')}</th>
                  <th className="py-2.5 px-3.5 text-right">{t('Bank + UPI')}</th>
                  <th className="py-2.5 px-3.5 text-right">{t('Total Liquidity')}</th>
                  <th className="py-2.5 px-3.5 text-right">{t('Action')}</th>
                </tr>
              </thead>
            }
            rowClassName="hover:bg-gray-50/70"
            renderCells={(c) => (
              <>
                <td className="py-2.5 px-3.5 font-mono font-bold text-gray-900">{c.dateKey}</td>
                <td className="py-2.5 px-3.5">
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    {c.status}
                  </span>
                </td>
                <td className="py-2.5 px-3.5 text-right">₹{Number(c.expectedClosingCash).toLocaleString('en-IN')}</td>
                <td className="py-2.5 px-3.5 text-right font-semibold">₹{Number(c.countedCash).toLocaleString('en-IN')}</td>
                <td className={`py-2.5 px-3.5 text-right font-bold ${Math.abs(c.cashVariance) <= 0.01 ? 'text-emerald-700' : 'text-rose-700'}`}>
                  ₹{Number(c.cashVariance).toLocaleString('en-IN')}
                </td>
                <td className="py-2.5 px-3.5 text-right">
                  ₹{((Number(c.closingBankTotal) || 0) + (Number(c.closingUpiTotal) || 0)).toLocaleString('en-IN')}
                </td>
                <td className="py-2.5 px-3.5 text-right font-bold text-gray-900">
                  ₹{Number(c.totalClosingLiquidity).toLocaleString('en-IN')}
                </td>
                <td className="py-2.5 px-3.5 text-right">
                  <button
                    type="button"
                    onClick={() => handleReopen(c)}
                    title={t('Delete & Reopen')}
                    className="px-2 py-1 rounded-md border border-gray-200 text-[11px] font-semibold text-gray-600 hover:bg-gray-100 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <LuLockOpen className="w-[18px] h-[18px]" /> {t('Reopen')}
                  </button>
                </td>
              </>
            )}
          />
        </div>
      </div>
    </div>
  );
}
