import React, { useMemo, useState } from 'react';
import {
  LuDownload,
  LuBookOpen
} from 'react-icons/lu';
import {
  buildAccountingLedger,
  computeProfitAndLoss
} from '../../shared/accountingAutomation';
import { usePageHeader } from '../utils/pageHeader';
import { useTranslation } from '../context/LanguageContext';

function fmtAmt(n) {
  const num = Number(n) || 0;
  const sign = num < 0 ? '-' : '';
  return `${sign}₹${Math.abs(num).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function ProfitAndLossScreen({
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
  const [range, setRange] = useState('this_month');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');

  const pnl = useMemo(() => {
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
    return computeProfitAndLoss({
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
    'Profit & Loss Statement',
    t('Trading Gross Margin & Net Operating Income • {{range}}', { range: t(pnl.rangeLabel) })
  );

  const s = pnl.summary;
  const isProfit = s.netProfit >= 0;

  const handleExportCsv = () => {
    const rows = [
      ['Section', 'Code', 'Account', 'Amount'],
      ...pnl.incomeRows.map((r) => ['Income', r.code, `"${r.name}"`, r.amount]),
      ['Summary', '', '"Total Income"', s.totalIncome],
      ['Summary', '', '"Gross Profit"', s.grossProfit],
      ...pnl.expenseRows.map((r) => ['Expense', r.code, `"${r.name}"`, r.amount]),
      ['Summary', '', '"Total Expenses"', s.totalExpenses],
      ['Summary', '', isProfit ? '"Net Profit"' : '"Net Loss"', s.netProfit]
    ];
    const blob = new Blob([rows.map((r) => r.join(',')).join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'profit-and-loss.csv';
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

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500">{t('Total Income')}</div>
          <div className="text-lg font-bold text-sky-500 tabular-nums mt-1">{fmtAmt(s.totalIncome)}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {t('Net Sales: {{amount}}', { amount: fmtAmt(s.netSales) })}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500">{t('Trading Gross Profit')}</div>
          <div className={`text-lg font-bold tabular-nums mt-1 ${s.grossProfit >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
            {fmtAmt(s.grossProfit)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {t('Direct Cost: {{amount}}', { amount: fmtAmt(s.totalDirectCost) })}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500">{t('Total Expenses')}</div>
          <div className="text-lg font-bold text-amber-500 tabular-nums mt-1">{fmtAmt(s.totalExpenses)}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {t('Indirect Opex: {{amount}}', { amount: fmtAmt(s.indirectExpenses) })}
          </div>
        </div>
        <div
          className={`p-4 rounded-2xl border ${
            isProfit
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-500'
          }`}
        >
          <div className="text-xs opacity-80">{t(isProfit ? 'Net Profit' : 'Net Loss')}</div>
          <div className="text-xl font-bold tabular-nums mt-1">{fmtAmt(s.netProfit)}</div>
          <div className="text-[11px] opacity-80 mt-0.5">
            {t('Net Margin: {{pct}}%', { pct: s.netMarginPct })}
          </div>
        </div>
      </div>

      {/* Income vs Expense Two-Column Schedule */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Expenses / Debit Side */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-amber-500/5 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
              {t('Cost of Goods & Expenses (Dr)')}
            </span>
            <span className="text-xs font-bold tabular-nums text-slate-900 dark:text-white">{fmtAmt(s.totalExpenses)}</span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/70 flex-1 text-xs">
            {pnl.expenseRows.length === 0 ? (
              <div className="p-8 text-center text-slate-400">{t('No expense postings in this period.')}</div>
            ) : (
              pnl.expenseRows.map((row) => (
                <div key={row.code} className="flex items-center justify-between px-4 py-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <div>
                    <div className="font-medium text-slate-900 dark:text-white flex items-center gap-2">
                      <span className="font-mono text-slate-400">{row.code}</span>
                      {t(row.name)}
                    </div>
                    <div className="text-[11px] text-slate-400">{t(row.subGroup)}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold tabular-nums text-slate-900 dark:text-white">{fmtAmt(row.amount)}</span>
                    {onOpenGeneralLedger && (
                      <button
                        type="button"
                        onClick={() => onOpenGeneralLedger(row.code)}
                        className="p-1 rounded-lg text-indigo-500 hover:bg-indigo-500/10"
                        title={t('Open GL')}
                      >
                        <LuBookOpen className="w-[18px] h-[18px]" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Income / Credit Side */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-sky-500/5 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-sky-600 dark:text-sky-400">
              {t('Revenue & Other Income (Cr)')}
            </span>
            <span className="text-xs font-bold tabular-nums text-slate-900 dark:text-white">{fmtAmt(s.totalIncome)}</span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/70 flex-1 text-xs">
            {pnl.incomeRows.length === 0 ? (
              <div className="p-8 text-center text-slate-400">{t('No income postings in this period.')}</div>
            ) : (
              pnl.incomeRows.map((row) => (
                <div key={row.code} className="flex items-center justify-between px-4 py-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <div>
                    <div className="font-medium text-slate-900 dark:text-white flex items-center gap-2">
                      <span className="font-mono text-slate-400">{row.code}</span>
                      {t(row.name)}
                    </div>
                    <div className="text-[11px] text-slate-400">{t(row.subGroup)}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold tabular-nums text-slate-900 dark:text-white">{fmtAmt(row.amount)}</span>
                    {onOpenGeneralLedger && (
                      <button
                        type="button"
                        onClick={() => onOpenGeneralLedger(row.code)}
                        className="p-1 rounded-lg text-indigo-500 hover:bg-indigo-500/10"
                        title={t('Open GL')}
                      >
                        <LuBookOpen className="w-[18px] h-[18px]" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
