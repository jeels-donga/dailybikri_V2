import React, { useMemo, useState } from 'react';
import {
  LuCircleCheck,
  LuTriangleAlert,
  LuDownload,
  LuBookOpen
} from 'react-icons/lu';
import {
  buildAccountingLedger,
  computeBalanceSheet,
  formatAccountingIsoDate
} from '../../shared/accountingAutomation';
import { usePageHeader } from '../utils/pageHeader';
import { useTranslation } from '../context/LanguageContext';
import { VirtualizedList } from './common/VirtualizedList';

function fmtAmt(n) {
  const num = Number(n) || 0;
  const sign = num < 0 ? '-' : '';
  return `${sign}₹${Math.abs(num).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function BalanceSheetScreen({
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
  const [asOfDate, setAsOfDate] = useState(formatAccountingIsoDate(new Date()));

  const bs = useMemo(() => {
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
    return computeBalanceSheet({
      accounts: built.accounts,
      vouchers: built.vouchers,
      asOfDate
    });
  }, [
    ledgerAccounts, journalEntries, accountNotes, financialAccounts,
    cashBankTxns, invoices, sellReturns, purchases, purchaseReturns,
    purchasePayments, expenses, khataEntries, asOfDate
  ]);
  usePageHeader(
    'Balance Sheet',
    t('Financial Position as of {{date}} • Assets = Liabilities + Equity + Net Profit', {
      date: bs.asOfDate,
    })
  );

  const s = bs.summary;

  const handleExportCsv = () => {
    const rows = [
      ['Section', 'Code', 'Account', 'Amount'],
      ...bs.assetRows.map((r) => ['Asset', r.code, `"${r.name}"`, r.balance]),
      ['Summary', '', '"Total Assets"', s.totalAssets],
      ...bs.liabilityRows.map((r) => ['Liability', r.code, `"${r.name}"`, r.balance]),
      ['Summary', '', '"Total Liabilities"', s.totalLiabilities],
      ...bs.equityRows.map((r) => ['Equity', r.code, `"${r.name}"`, r.balance]),
      ['Equity', 'P&L', '"Current Period Retained Profit/Loss"', s.retainedNetProfit],
      ['Summary', '', '"Total Liabilities & Equity"', s.totalLiabilitiesAndEquity]
    ];
    const blob = new Blob([rows.map((r) => r.join(',')).join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `balance-sheet-${bs.asOfDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const renderBalanceRow = (row) => (
    <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-slate-800/70 hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
      <div>
        <div className="font-medium text-slate-900 dark:text-white">
          <span className="font-mono text-slate-400 mr-2">{row.code}</span>
          {t(row.name)}
        </div>
        <div className="text-[11px] text-slate-400">{t(row.subGroup)}</div>
      </div>
      <div className="flex items-center gap-2">
        <span className="font-semibold tabular-nums text-slate-900 dark:text-white">{fmtAmt(row.balance)}</span>
        {onOpenGeneralLedger && (
          <button
            type="button"
            onClick={() => onOpenGeneralLedger(row.code)}
            className="p-1 rounded-lg text-indigo-500 hover:bg-indigo-500/10"
          >
            <LuBookOpen className="w-[18px] h-[18px]" />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-end gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 sm:p-3.5">
          <label className="text-xs text-slate-500">{t('As of:')}</label>
          <input
            type="date"
            value={asOfDate}
            onChange={(e) => setAsOfDate(e.target.value)}
            className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
          />
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
          >
            <LuDownload className="w-[18px] h-[18px]" /> {t('Export CSV')}
          </button>
      </div>

      {/* KPI Equation Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500">{t('Total Assets')}</div>
          <div className="text-xl font-bold text-emerald-500 tabular-nums mt-1">{fmtAmt(s.totalAssets)}</div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500">{t('Liabilities + Equity + Profit')}</div>
          <div className="text-xl font-bold text-indigo-500 tabular-nums mt-1">{fmtAmt(s.totalLiabilitiesAndEquity)}</div>
        </div>
        <div
          className={`p-4 rounded-2xl border flex items-center justify-between ${
            s.isBalanced
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-500'
          }`}
        >
          <div>
            <div className="text-xs opacity-80">{t('Accounting Equation')}</div>
            <div className="text-base font-bold mt-1">
              {s.isBalanced
                ? t('Reconciled (A = L + E)')
                : t('Variance: {{amount}}', { amount: fmtAmt(s.difference) })}
            </div>
          </div>
          {s.isBalanced ? <LuCircleCheck className="w-7 h-7" /> : <LuTriangleAlert className="w-7 h-7" />}
        </div>
      </div>

      {/* Assets vs Liabilities & Equity Side-by-Side */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Assets */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-emerald-500/5 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              {t('Assets (Application of Funds)')}
            </span>
            <span className="text-xs font-bold tabular-nums text-slate-900 dark:text-white">{fmtAmt(s.totalAssets)}</span>
          </div>
          <div className="flex-1 text-xs">
            <VirtualizedList
              items={bs.assetRows}
              estimateSize={58}
              getItemKey={(row) => row.code}
              maxHeight="55vh"
              ariaLabel={t('Assets')}
              empty={
                <div className="p-8 text-center text-slate-400">
                  {t('No asset balances recorded as of {{date}}.', { date: bs.asOfDate })}
                </div>
              }
              renderItem={renderBalanceRow}
            />
          </div>
        </div>

        {/* Liabilities & Equity */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-indigo-500/5 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              {t('Liabilities & Capital Equity')}
            </span>
            <span className="text-xs font-bold tabular-nums text-slate-900 dark:text-white">
              {fmtAmt(s.totalLiabilitiesAndEquity)}
            </span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/70 flex-1 text-xs">
            <div className="px-4 py-2 bg-slate-50/70 dark:bg-slate-800/40 text-[11px] font-semibold text-slate-500 uppercase">
              {t('Liabilities')} ({fmtAmt(s.totalLiabilities)})
            </div>
            <VirtualizedList
              items={bs.liabilityRows}
              estimateSize={58}
              getItemKey={(row) => row.code}
              maxHeight="45vh"
              ariaLabel={t('Liabilities')}
              empty={<div className="px-4 py-4 text-slate-400">{t('No liability balances.')}</div>}
              renderItem={renderBalanceRow}
            />

            <div className="px-4 py-2 bg-slate-50/70 dark:bg-slate-800/40 text-[11px] font-semibold text-slate-500 uppercase">
              {t('Equity & Retained Earnings')} ({fmtAmt(s.totalEquityCapital + s.retainedNetProfit)})
            </div>
            <VirtualizedList
              items={bs.equityRows}
              estimateSize={58}
              getItemKey={(row) => row.code}
              maxHeight="40vh"
              ariaLabel={t('Equity & Retained Earnings')}
              renderItem={renderBalanceRow}
            />
            <div className="flex items-center justify-between px-4 py-3 bg-indigo-500/5">
              <div>
                <div className="font-semibold text-indigo-600 dark:text-indigo-400">
                  {t('Net Profit / (Loss) Carried Forward')}
                </div>
                <div className="text-[11px] text-slate-400">
                  {t('Transferred from Profit & Loss as of {{date}}', { date: bs.asOfDate })}
                </div>
              </div>
              <span className="font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
                {fmtAmt(s.retainedNetProfit)}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
