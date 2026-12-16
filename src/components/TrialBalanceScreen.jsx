import React, { useMemo, useState } from 'react';
import {
  LuCircleCheck,
  LuTriangleAlert,
  LuBookOpen,
  LuDownload
} from 'react-icons/lu';
import {
  buildAccountingLedger,
  computeTrialBalance
} from '../../shared/accountingAutomation';
import { toggleMultiFilterValue } from '../../shared/filterUtils';
import { LuSearch } from 'react-icons/lu';
import { usePageHeader } from '../utils/pageHeader';
import { useTranslation } from '../context/LanguageContext';
import { VirtualizedList, VirtualizedTable } from './common/VirtualizedList';

function fmtAmt(n) {
  return `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function TrialBalanceScreen({
  ledgerAccounts = [],
  journalEntries = [],
  accountNotes = [],
  financialAccounts = [],
  cashBankTxns = [],
  invoices = [],
  sellReturns = [],
  purchases = [],
  purchaseReturns = [],
  purchasePayments = [],
  expenses = [],
  khataEntries = [],
  onOpenGeneralLedger
}) {
  const { t } = useTranslation();
  const [range, setRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [typeFilters, setTypeFilters] = useState([]);
  const [search, setSearch] = useState('');
  const [nonZeroOnly, setNonZeroOnly] = useState(false);

  const tb = useMemo(() => {
    const built = buildAccountingLedger({
      accounts: ledgerAccounts,
      journalEntries,
      accountNotes,
      financialAccounts,
      cashBankTxns,
      invoices,
      sellReturns,
      purchases,
      purchaseReturns,
      purchasePayments,
      expenses,
      khataEntries
    });
    return computeTrialBalance({
      accounts: built.accounts,
      vouchers: built.vouchers,
      range,
      customStartDate,
      customEndDate
    });
  }, [
    ledgerAccounts, journalEntries, accountNotes, financialAccounts,
    cashBankTxns, invoices, sellReturns, purchases, purchaseReturns,
    purchasePayments, expenses, khataEntries, range, customStartDate, customEndDate
  ]);
  usePageHeader(
    'Trial Balance',
    t('Double-entry equilibrium check ({{count}} active accounts • {{range}})', {
      count: tb.summary.accountCount,
      range: t(tb.rangeLabel),
    })
  );

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (tb.rows || []).filter((r) => {
      if (typeFilters.length > 0 && !typeFilters.includes(r.accountType)) return false;
      if (nonZeroOnly && Math.abs(Number(r.netDebit) || 0) <= 0.01 && Math.abs(Number(r.netCredit) || 0) <= 0.01) {
        return false;
      }
      if (!q) return true;
      return (
        String(r.code || '').toLowerCase().includes(q) ||
        String(r.name || '').toLowerCase().includes(q)
      );
    });
  }, [tb.rows, typeFilters, search, nonZeroOnly]);

  const handleExportCsv = () => {
    const headers = ['Code', 'Account Name', 'Type', 'Gross Debit', 'Gross Credit', 'Net Debit Balance', 'Net Credit Balance'];
    const lines = (tb.rows || []).map((r) => [
      r.code,
      `"${String(r.name).replace(/"/g, '""')}"`,
      r.accountType,
      r.totalDebit,
      r.totalCredit,
      r.netDebit,
      r.netCredit
    ].join(','));
    lines.push([
      'TOTAL',
      `"${tb.summary.isBalanced ? 'BALANCED' : 'UNBALANCED'}"`,
      '',
      tb.summary.grossDebitTurnover,
      tb.summary.grossCreditTurnover,
      tb.summary.grandTotalDebit,
      tb.summary.grandTotalCredit
    ].join(','));
    const blob = new Blob([[headers.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'trial-balance.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-end gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 sm:p-3.5">
          <select
            value={range}
            onChange={(e) => setRange(e.target.value)}
            className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
          >
            <option value="all">{t('All Time')}</option>
            <option value="today">{t('Today')}</option>
            <option value="this_month">{t('This Month')}</option>
            <option value="this_quarter">{t('This Quarter')}</option>
            <option value="this_year">{t('This Year')}</option>
            <option value="custom">{t('Custom')}</option>
          </select>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
          >
            <LuDownload className="w-[18px] h-[18px]" /> {t('Export CSV')}
          </button>
      </div>

      {range === 'custom' && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 text-xs">
          <div>
            <label className="block text-slate-500 mb-1">{t('From Date')}</label>
            <input
              type="date"
              value={customStartDate}
              onChange={(e) => setCustomStartDate(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">{t('To Date')}</label>
            <input
              type="date"
              value={customEndDate}
              onChange={(e) => setCustomEndDate(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            />
          </div>
        </div>
      )}

      {/* Equilibrium Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500">{t('Total Debit Balance')}</div>
          <div className="text-xl font-bold text-emerald-500 tabular-nums mt-1">
            {fmtAmt(tb.summary.grandTotalDebit)}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500">{t('Total Credit Balance')}</div>
          <div className="text-xl font-bold text-sky-500 tabular-nums mt-1">
            {fmtAmt(tb.summary.grandTotalCredit)}
          </div>
        </div>
        <div
          className={`p-4 rounded-2xl border flex items-center justify-between ${
            tb.summary.isBalanced
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-500'
          }`}
        >
          <div>
            <div className="text-xs opacity-80">{t('Equilibrium Status')}</div>
            <div className="text-base font-bold mt-1">
              {tb.summary.isBalanced
                ? t('Books Balanced (Dr = Cr)')
                : t('Out of Balance by {{amount}}', { amount: fmtAmt(Math.abs(tb.summary.difference)) })}
            </div>
          </div>
          {tb.summary.isBalanced ? <LuCircleCheck className="w-7 h-7" /> : <LuTriangleAlert className="w-7 h-7" />}
        </div>
      </div>

      {/* Type Tabs, Search & Non-Zero */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTypeFilters([])}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer ${
              typeFilters.length === 0
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
            }`}
          >
            {t('ALL')}
          </button>
          {['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'].map((acctType) => {
            const active = typeFilters.includes(acctType);
            return (
              <button
                key={acctType}
                type="button"
                onClick={() => setTypeFilters((prev) => toggleMultiFilterValue(prev, acctType))}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                }`}
              >
                {t(acctType)}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setNonZeroOnly((v) => !v)}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium border cursor-pointer ${
              nonZeroOnly
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
            }`}
          >
            {t('Non-Zero Only')}
          </button>
        </div>

        <div className="relative w-full sm:w-64">
          <LuSearch className="w-[18px] h-[18px] text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('Search account code or name...')}
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
          />
        </div>
      </div>

      {/* Table & Mobile Cards */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="md:hidden text-xs">
          <VirtualizedList
            items={rows}
            estimateSize={112}
            getItemKey={(r) => r.code}
            ariaLabel={t('Trial Balance Accounts')}
            empty={
              <div className="py-10 px-4 text-center text-slate-400">
                {t('No trial balance movements in this date range.')}
              </div>
            }
            renderItem={(r) => (
              <div className="p-3.5 space-y-2 border-b border-slate-100 dark:border-slate-800/80">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">{r.code}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                        {t(r.accountType)}
                      </span>
                    </div>
                    <p className="font-medium text-slate-900 dark:text-white mt-0.5">{t(r.name)}</p>
                  </div>
                  {onOpenGeneralLedger && (
                    <button
                      type="button"
                      onClick={() => onOpenGeneralLedger(r.code)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-500/10 text-indigo-500 hover:bg-indigo-500/20 text-[11px] font-medium shrink-0"
                    >
                      <LuBookOpen className="w-[18px] h-[18px]" /> {t('GL')}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800/60 text-[11px]">
                  <div>
                    <span className="text-slate-400 block">{t('Debit (Net)')}</span>
                    <span className="tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold">
                      {r.netDebit > 0 ? fmtAmt(r.netDebit) : '—'}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-slate-400 block">{t('Credit (Net)')}</span>
                    <span className="tabular-nums text-sky-600 dark:text-sky-400 font-semibold">
                      {r.netCredit > 0 ? fmtAmt(r.netCredit) : '—'}
                    </span>
                  </div>
                </div>
              </div>
            )}
          />
          <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 border-t-2 border-slate-200 dark:border-slate-700 space-y-1.5">
            <div className="font-bold text-slate-900 dark:text-white">
              {t('Grand Total ({{count}} Accounts)', { count: tb.rows.length })}
            </div>
            <div className="flex items-center justify-between text-[11px] font-bold">
              <span className="tabular-nums text-emerald-600 dark:text-emerald-400">
                {t('Dr')}: {fmtAmt(tb.summary.grandTotalDebit)}
              </span>
              <span className="tabular-nums text-sky-600 dark:text-sky-400">
                {t('Cr')}: {fmtAmt(tb.summary.grandTotalCredit)}
              </span>
            </div>
          </div>
        </div>
        <div className="hidden md:block">
          <VirtualizedTable
            items={rows}
            estimateSize={44}
            getItemKey={(r) => r.code}
            colSpan={6}
            ariaLabel={t('Trial Balance Accounts')}
            tableClassName="w-full text-left border-collapse"
            bodyClassName="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs"
            emptyContent={
              <div className="py-10 text-center text-slate-400">
                {t('No trial balance movements in this date range.')}
              </div>
            }
            header={
              <thead className="sticky top-0 z-10">
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">{t('Code')}</th>
                  <th className="py-3 px-4">{t('Ledger Account')}</th>
                  <th className="py-3 px-4">{t('Type')}</th>
                  <th className="py-3 px-4 text-right">{t('Debit (Net)')}</th>
                  <th className="py-3 px-4 text-right">{t('Credit (Net)')}</th>
                  <th className="py-3 px-4 text-right">{t('Ledger')}</th>
                </tr>
              </thead>
            }
            rowClassName="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
            renderCells={(r) => (
              <>
                <td className="py-3 px-4 font-mono font-semibold text-slate-700 dark:text-slate-200">{r.code}</td>
                <td className="py-3 px-4 font-medium text-slate-900 dark:text-white">{t(r.name)}</td>
                <td className="py-3 px-4 text-slate-500">{t(r.accountType)}</td>
                <td className="py-3 px-4 text-right tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold">
                  {r.netDebit > 0 ? fmtAmt(r.netDebit) : '—'}
                </td>
                <td className="py-3 px-4 text-right tabular-nums text-sky-600 dark:text-sky-400 font-semibold">
                  {r.netCredit > 0 ? fmtAmt(r.netCredit) : '—'}
                </td>
                <td className="py-3 px-4 text-right">
                  {onOpenGeneralLedger && (
                    <button
                      type="button"
                      onClick={() => onOpenGeneralLedger(r.code)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-500/10 text-indigo-500 hover:bg-indigo-500/20 text-[11px] font-medium"
                    >
                      <LuBookOpen className="w-[18px] h-[18px]" /> {t('GL')}
                    </button>
                  )}
                </td>
              </>
            )}
            footer={
              <tfoot>
                <tr className="border-t-2 border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 font-bold text-xs">
                  <td colSpan={3} className="py-3.5 px-4 text-slate-900 dark:text-white">
                    {t('Grand Total ({{count}} Accounts)', { count: tb.rows.length })}
                  </td>
                  <td className="py-3.5 px-4 text-right tabular-nums text-emerald-600 dark:text-emerald-400">
                    {fmtAmt(tb.summary.grandTotalDebit)}
                  </td>
                  <td className="py-3.5 px-4 text-right tabular-nums text-sky-600 dark:text-sky-400">
                    {fmtAmt(tb.summary.grandTotalCredit)}
                  </td>
                  <td></td>
                </tr>
              </tfoot>
            }
          />
        </div>
      </div>
    </div>
  );
}
