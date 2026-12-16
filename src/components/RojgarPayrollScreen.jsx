import React, { useMemo, useState } from 'react';
import {
  LuSearch,
  LuDownload,
  LuBookOpen,
  LuCircleCheckBig,
  LuTriangleAlert,
  LuX
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
import PaymentAccountSelector from './common/PaymentAccountSelector';
import { usePageHeader } from '../utils/pageHeader';
import {
  ROJGAR_PAYMENT_MODES,
  computeRojgarPayrollSummary,
  formatRojgarIsoDate,
  formatRojgarMonthKey
} from '../../shared/rojgarAutomation';
import { resolveSelectedAccountPayload } from '../../shared/cashBankAutomation';
import { matchesMultiFilter, toggleMultiFilterValue } from '../../shared/filterUtils';
import MultiSelectFilter from './common/MultiSelectFilter';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, isOptimisticId } from '../utils/liveSync';
import { apiClient, getApiData } from '../utils/apiClient';

function formatCurrency(val) {
  return `₹${Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

export default function RojgarPayrollScreen({
  workers = [],
  entries = [],
  token,
  financialAccounts = [],
  onRefresh,
  onOpenLedger
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  usePageHeader(
    'Payroll Summary & Register',
    'Monthly or custom-period team attendance, earnings, Upad deductions & net payable settlement'
  );

  const [rangeMode, setRangeMode] = useState('month');
  const [monthKey, setMonthKey] = useState(() => formatRojgarMonthKey(new Date()));
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [statusFilters, setStatusFilters] = useState(['ACTIVE']);
  const [wageTypeFilters, setWageTypeFilters] = useState([]);
  const [balanceFilters, setBalanceFilters] = useState([]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [toast, setToast] = useState(null);

  const [payRow, setPayRow] = useState(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(() => formatRojgarIsoDate(new Date()));
  const [payMode, setPayMode] = useState('Cash');
  const [payAccountId, setPayAccountId] = useState('');
  const [payNote, setPayNote] = useState('');
  const [syncToBooks, setSyncToBooks] = useState(true);
  const [savingPay, setSavingPay] = useState(false);

  const getAuthHeaders = () => {
    const authToken = token || localStorage.getItem('ezo_token');
    return {
      'Content-Type': 'application/json',
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
    };
  };

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const payroll = useMemo(
    () =>
      computeRojgarPayrollSummary({
        workers,
        entries,
        monthKey,
        range: rangeMode,
        customStartDate,
        customEndDate,
        search,
        statusFilter: statusFilters
      }),
    [workers, entries, monthKey, rangeMode, customStartDate, customEndDate, search, statusFilters]
  );

  const filteredPayrollRows = useMemo(() => {
    return payroll.rows.filter((row) => {
      if (wageTypeFilters.length > 0 && !matchesMultiFilter(wageTypeFilters, row.wageType || 'DAILY')) {
        return false;
      }
      if (balanceFilters.length > 0) {
        const bal = Number(row.currentBalance || 0);
        const okBal = balanceFilters.some((bf) => {
          if (bf === 'DUE') return bal > 0.01;
          if (bf === 'ADVANCE') return bal < -0.01;
          if (bf === 'SETTLED') return Math.abs(bal) <= 0.01;
          return false;
        });
        if (!okBal) return false;
      }
      return true;
    });
  }, [payroll.rows, wageTypeFilters, balanceFilters]);

  const { slice: pagedRows, safePage } = useMemo(
    () => paginate(filteredPayrollRows, page, pageSize),
    [filteredPayrollRows, page, pageSize]
  );

  const openSettleModal = (row) => {
    const worker = (workers || []).find(
      (w) => String(w.id || w._id) === String(row.workerId)
    );
    setPayRow(row);
    setPayAmount(row.currentBalance > 0 ? String(row.currentBalance) : '');
    setPayDate(formatRojgarIsoDate(new Date()));
    setPayMode(
      ROJGAR_PAYMENT_MODES.includes(worker?.salaryPaymentMode) ? worker.salaryPaymentMode : 'Cash'
    );
    setPayAccountId(worker?.salaryAccountId || '');
    setPayNote(`${t('Salary settlement')} (${payroll.rangeLabel})`);
    setSyncToBooks(true);
  };

  const handleSettleBalance = async (e) => {
    e.preventDefault();
    if (!payRow) return;
    const amt = Number(payAmount) || 0;
    if (amt <= 0) {
      showToast('error', t('Amount must be greater than 0.'));
      return;
    }
    if (isOptimisticId(payRow.workerId)) {
      showToast('error', t('Could not record payout.'));
      return;
    }

    const rowTarget = payRow;
    const paymentAccount = resolveSelectedAccountPayload(financialAccounts, payMode, payAccountId);
    const payload = {
      workerId: rowTarget.workerId,
      entryKind: 'PAYOUT',
      amount: amt,
      date: payDate,
      paymentMode: payMode,
      accountId: paymentAccount.paymentAccountId,
      accountName: paymentAccount.paymentAccountName,
      note: payNote.trim(),
      syncToBooks
    };
    const tempEntry = {
      ...payload,
      id: createOptimisticId('rentry'),
      workerName: rowTarget.name,
      entryNumber: 'RJ-PENDING',
      dateKey: payDate,
      type: 'DEBIT',
      createdAt: new Date().toISOString()
    };

    setPayRow(null);
    setSavingPay(false);
    showToast('success', t('Payout recorded for {{name}}.', { name: rowTarget.name }));

    void runOptimisticDomain({
      actions: [
        {
          type: 'create',
          domain: 'rojgarEntries',
          tempItem: tempEntry,
          resolveServerItem: (d) => d?.entry
        },
        {
          type: 'balanceDelta',
          domain: 'rojgarWorkers',
          targetId: rowTarget.workerId,
          delta: -amt
        }
      ],
      request: async () => {
        const res = await apiClient.post('/api/rojgar/entries', payload, {
          headers: getAuthHeaders(),
          silent: true
        });
        return { res, data: getApiData(res) };
      },
      scope: 'rojgar',
      errorMessage: t('Could not record payout.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Could not record payout.'));
      }
    });
  };

  const handleExportCsv = () => {
    const headers = [
      'Worker',
      'Role',
      'Wage Type',
      'Rate',
      'Present',
      'Half Day',
      'Absent',
      'Period Earned',
      'Advance (Upad)',
      'Payout Done',
      'Deductions',
      'Current Balance'
    ];
    const lines = payroll.rows.map((r) => [
      `"${(r.name || '').replace(/"/g, '""')}"`,
      `"${(r.roleTitle || '').replace(/"/g, '""')}"`,
      r.wageType,
      r.wageRate,
      r.presentDays,
      r.halfDays,
      r.absentDays,
      r.periodEarned,
      r.advanceTaken,
      r.payoutDone,
      r.deductions,
      r.currentBalance
    ]);
    const csv = [headers.join(','), ...lines.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rojgar_payroll_${rangeMode === 'month' ? monthKey : rangeMode}.csv`;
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

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5 shadow-2xs">
          <div className="text-[11px] font-medium text-gray-500">{t('Team Attendance')}</div>
          <div className="text-lg font-bold font-mono text-gray-900 mt-1">
            {payroll.summary.totalPresentDays}P / {payroll.summary.totalHalfDays}H
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5 shadow-2xs">
          <div className="text-[11px] font-medium text-gray-500">{t('Period Earned')}</div>
          <div className="text-lg font-bold font-mono text-emerald-700 mt-1">
            {formatCurrency(payroll.summary.totalEarned)}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5 shadow-2xs">
          <div className="text-[11px] font-medium text-gray-500">{t('Upad / Advance')}</div>
          <div className="text-lg font-bold font-mono text-rose-700 mt-1">
            {formatCurrency(payroll.summary.totalAdvance)}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5 shadow-2xs">
          <div className="text-[11px] font-medium text-gray-500">{t('Payouts Done')}</div>
          <div className="text-lg font-bold font-mono text-gray-900 mt-1">
            {formatCurrency(payroll.summary.totalPayout)}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5 shadow-2xs col-span-2 sm:col-span-1">
          <div className="text-[11px] font-medium text-gray-500">{t('Pending Payable')}</div>
          <div className="text-lg font-bold font-mono text-amber-700 mt-1">
            {formatCurrency(payroll.summary.totalPendingBalance)}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-3.5 shadow-2xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'month', label: 'By Month' },
              { id: 'this_month', label: 'This Month' },
              { id: 'last_month', label: 'Last Month' },
              { id: '7days', label: '7 Days' },
              { id: 'all', label: 'All Time' },
              { id: 'custom', label: 'Custom' }
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setRangeMode(opt.id);
                  setPage(1);
                }}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                  rangeMode === opt.id
                    ? 'bg-gray-900 text-white border-gray-900'
                    : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                }`}
              >
                {t(opt.label)}
              </button>
            ))}

            {rangeMode === 'month' && (
              <input
                type="month"
                value={monthKey}
                onChange={(e) => setMonthKey(e.target.value || formatRojgarMonthKey(new Date()))}
                className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold bg-white"
              />
            )}

            {rangeMode === 'custom' && (
              <div className="flex items-center gap-1.5 text-xs">
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  className="px-2.5 py-1.5 border border-gray-200 rounded-lg"
                />
                <span>→</span>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  className="px-2.5 py-1.5 border border-gray-200 rounded-lg"
                />
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
            >
              <LuDownload className="w-[15px] h-[15px]" />
              {t('CSV')}
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="relative flex-1 max-w-sm">
            <LuSearch className="w-[16px] h-[16px] text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder={t('Search worker, role or phone...')}
              className="w-full pl-9 pr-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-hidden focus:bg-white focus:border-gray-900"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setStatusFilters([]);
                setPage(1);
              }}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                statusFilters.length === 0
                  ? 'bg-gray-900 text-white border-gray-900'
                  : 'bg-white text-gray-600 border-gray-200'
              }`}
            >
              {t('All')}
            </button>
            {['ACTIVE', 'INACTIVE'].map((st) => {
              const active = statusFilters.includes(st);
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setStatusFilters((prev) => toggleMultiFilterValue(prev, st));
                    setPage(1);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                    active
                      ? 'bg-gray-900 text-white border-gray-900'
                      : 'bg-white text-gray-600 border-gray-200'
                  }`}
                >
                  {t(st === 'ACTIVE' ? 'Active' : 'Inactive')}
                </button>
              );
            })}
            <MultiSelectFilter
              label={t('Wage Type')}
              allLabel={t('All Wages')}
              selected={wageTypeFilters}
              onChange={(vals) => {
                setWageTypeFilters(vals);
                setPage(1);
              }}
              options={[
                { value: 'DAILY', label: t('Daily Wage') },
                { value: 'MONTHLY', label: t('Monthly') }
              ]}
            />
            <MultiSelectFilter
              label={t('Balance')}
              allLabel={t('All Balances')}
              selected={balanceFilters}
              onChange={(vals) => {
                setBalanceFilters(vals);
                setPage(1);
              }}
              options={[
                { value: 'DUE', label: t('Payable Due') },
                { value: 'SETTLED', label: t('Settled') },
                { value: 'ADVANCE', label: t('Advance (Upad)') }
              ]}
            />
          </div>
        </div>
      </div>

      {/* Payroll Register Table */}
      <div className="bg-white rounded-2xl border border-gray-200/80 shadow-2xs overflow-hidden">
        {pagedRows.length === 0 ? (
          <div className="p-8 text-center text-xs text-gray-500">
            {t('No payroll records match the selected filters.')}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-gray-50/80 border-b border-gray-200/80 text-[11px] uppercase tracking-wide text-gray-500">
                    <th className="py-2.5 px-4 font-semibold">{t('Worker')}</th>
                    <th className="py-2.5 px-3 font-semibold">{t('Attendance')}</th>
                    <th className="py-2.5 px-3 font-semibold text-right">{t('Earned')}</th>
                    <th className="py-2.5 px-3 font-semibold text-right">{t('Upad / Paid')}</th>
                    <th className="py-2.5 px-3 font-semibold text-right">{t('Overall Balance')}</th>
                    <th className="py-2.5 px-4 font-semibold text-right">{t('Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {pagedRows.map((row) => (
                    <tr key={row.workerId} className="hover:bg-gray-50/60">
                      <td className="py-3 px-4">
                        <div className="font-bold text-gray-900">{row.name}</div>
                        <div className="text-[11px] text-gray-500">
                          {row.roleTitle} • {formatCurrency(row.wageRate)}/{row.wageType === 'MONTHLY' ? t('Mo') : t('Day')}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono">
                        <span className="text-emerald-700 font-semibold">{row.presentDays}P</span>{' '}
                        <span className="text-amber-600">{row.halfDays}H</span>{' '}
                        <span className="text-rose-600">{row.absentDays}A</span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold text-emerald-700">
                        <div>{formatCurrency(row.periodEarned)}</div>
                        {(row.overtimeEarned > 0 || row.bonusEarned > 0) && (
                          <div className="text-[10px] text-gray-400">
                            OT: {formatCurrency(row.overtimeEarned)} • B: {formatCurrency(row.bonusEarned)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-gray-700">
                        <div>{formatCurrency(row.advanceTaken + row.payoutDone)}</div>
                        <div className="text-[10px] text-gray-400">
                          {t('Upad')}: {formatCurrency(row.advanceTaken)} • {t('Paid')}: {formatCurrency(row.payoutDone)}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-md font-bold ${
                            row.currentBalance > 0.01
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : row.currentBalance < -0.01
                                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                : 'bg-gray-100 text-gray-600'
                          }`}
                        >
                          {row.currentBalance > 0.01
                            ? `${t('Due')}: ${formatCurrency(row.currentBalance)}`
                            : row.currentBalance < -0.01
                              ? `${t('Upad')}: ${formatCurrency(Math.abs(row.currentBalance))}`
                              : t('Settled')}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {row.currentBalance > 0.01 && (
                            <button
                              type="button"
                              onClick={() => openSettleModal(row)}
                              className="px-2.5 py-1.5 rounded-lg bg-gray-900 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              {t('Pay Balance')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenLedger?.({ id: row.workerId, name: row.name })}
                            className="p-1.5 rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50 cursor-pointer"
                            title={t('Open Ledger')}
                          >
                            <LuBookOpen className="w-[15px] h-[15px]" />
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
              totalItems={payroll.rows.length}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              label="workers"
            />
          </>
        )}
      </div>

      {/* Settle Balance Modal */}
      {payRow && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 max-w-md w-full shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between bg-gray-50/70">
              <h3 className="text-sm font-bold text-gray-900">
                {t('Pay Balance')} — {payRow.name}
              </h3>
              <button
                type="button"
                onClick={() => setPayRow(null)}
                className="p-1 text-gray-400 hover:text-gray-700 rounded-lg cursor-pointer"
              >
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <form onSubmit={handleSettleBalance} className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Amount (₹)')} *</label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Date')}</label>
                  <input
                    type="date"
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Payment Mode')}</label>
                <select
                  value={payMode}
                  onChange={(e) => setPayMode(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-200 rounded-xl bg-white"
                >
                  {ROJGAR_PAYMENT_MODES.map((m) => (
                    <option key={m} value={m}>
                      {t(m)}
                    </option>
                  ))}
                </select>
              </div>
              <PaymentAccountSelector
                financialAccounts={financialAccounts}
                paymentMode={payMode}
                accountId={payAccountId}
                onChangeAccountId={setPayAccountId}
              />
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Note')}</label>
                <input
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-200 rounded-xl"
                />
              </div>
              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-gray-50 border border-gray-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncToBooks}
                  onChange={(e) => setSyncToBooks(e.target.checked)}
                  className="mt-0.5"
                />
                <div>
                  <div className="font-semibold text-gray-900">{t('Sync to Expenses & Cash/Bank Book')}</div>
                  <div className="text-[11px] text-gray-500">
                    {t('Automatically records under Staff Salaries & Wages and updates Cash/Bank Book.')}
                  </div>
                </div>
              </label>
              <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setPayRow(null)}
                  className="px-4 py-2 rounded-xl border border-gray-200 font-semibold text-gray-700 cursor-pointer"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingPay}
                  className="px-4 py-2 rounded-xl bg-gray-900 text-white font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingPay ? t('Saving...') : t('Confirm Payout')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
