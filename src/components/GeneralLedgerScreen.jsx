import React, { useEffect, useMemo, useState } from 'react';
import {
  LuSearch,
  LuDownload
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
import { usePageHeader } from '../utils/pageHeader';
import {
  buildAccountingLedger,
  computeGeneralLedger,
  formatAccountingIsoDate
} from '../../shared/accountingAutomation';
import { matchesMultiFilter } from '../../shared/filterUtils';
import MultiSelectFilter from './common/MultiSelectFilter';
import { useTranslation } from '../context/LanguageContext';

function fmtAmt(n) {
  return `₹${Math.abs(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function GeneralLedgerScreen({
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
  initialAccountCode = '',
  onClearInitialAccountCode
}) {
  const { t } = useTranslation();
  usePageHeader('General Ledger', 'Account-level chronological passbook across Sales, Purchases, Expenses, Cash/Bank & Journal Vouchers');
  const [selectedCode, setSelectedCode] = useState('1010');
  const [range, setRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [sourceFilters, setSourceFilters] = useState([]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  useEffect(() => {
    if (initialAccountCode) {
      setSelectedCode(String(initialAccountCode));
      setPage(1);
      onClearInitialAccountCode?.();
    }
  }, [initialAccountCode, onClearInitialAccountCode]);

  const { accounts, gl } = useMemo(() => {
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
    const report = computeGeneralLedger({
      accounts: built.accounts,
      vouchers: built.vouchers,
      accountCode: selectedCode,
      range,
      customStartDate,
      customEndDate,
      search
    });
    return { accounts: built.accounts, gl: report };
  }, [
    ledgerAccounts, journalEntries, accountNotes, financialAccounts,
    cashBankTxns, invoices, sellReturns, purchases, purchaseReturns,
    purchasePayments, expenses, khataEntries, selectedCode, range,
    customStartDate, customEndDate, search
  ]);

  const sourceOptions = useMemo(() => {
    const sources = new Set();
    (gl.rows || []).forEach((r) => {
      if (r.source) sources.add(r.source);
    });
    return Array.from(sources).sort().map((s) => ({ value: s, label: t(s) }));
  }, [gl.rows, t]);

  const filteredGlRows = useMemo(() => {
    if (sourceFilters.length === 0) return gl.rows || [];
    return (gl.rows || []).filter((r) => matchesMultiFilter(sourceFilters, r.source || ''));
  }, [gl.rows, sourceFilters]);

  const { slice: pagedRows, totalItems, totalPages, safePage } = useMemo(
    () => paginate(filteredGlRows, page, pageSize),
    [filteredGlRows, page, pageSize]
  );

  const handleExportCsv = () => {
    const headers = ['Date', 'Voucher #', 'Source', 'Narration', 'Party', 'Debit', 'Credit', 'Running Balance', 'Side'];
    const lines = (gl.rows || []).map((r) => [
      formatAccountingIsoDate(r.date),
      r.voucherNumber,
      r.source,
      `"${String(r.narration || '').replace(/"/g, '""')}"`,
      `"${String(r.partyName || '').replace(/"/g, '""')}"`,
      r.debit || 0,
      r.credit || 0,
      Math.abs(r.runningBalance || 0),
      r.balanceSide
    ].join(','));
    const blob = new Blob([[headers.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `general-ledger-${gl.account?.code || selectedCode}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-end gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 sm:p-3.5">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
          >
            <LuDownload className="w-[18px] h-[18px]" /> {t('Export CSV')}
          </button>
      </div>

      {/* Filters Bar */}
      <div className="grid grid-cols-1 md:grid-cols-5 gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 text-xs">
        <div className="md:col-span-2">
          <label className="block font-medium text-slate-500 mb-1">{t('Select Ledger Account')}</label>
          <select
            value={selectedCode}
            onChange={(e) => { setSelectedCode(e.target.value); setPage(1); }}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-medium"
          >
            {accounts.map((a) => (
              <option key={a.code} value={a.code}>
                {a.code} — {a.name} ({a.accountType})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block font-medium text-slate-500 mb-1">{t('Source')}</label>
          <MultiSelectFilter
            label={t('Source')}
            allLabel={t('All Sources')}
            selected={sourceFilters}
            onChange={(vals) => { setSourceFilters(vals); setPage(1); }}
            options={sourceOptions}
          />
        </div>

        <div>
          <label className="block font-medium text-slate-500 mb-1">{t('Period')}</label>
          <select
            value={range}
            onChange={(e) => { setRange(e.target.value); setPage(1); }}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
          >
            <option value="all">{t('All Time')}</option>
            <option value="today">{t('Today')}</option>
            <option value="this_month">{t('This Month')}</option>
            <option value="this_quarter">{t('This Quarter')}</option>
            <option value="this_year">{t('This Financial Year')}</option>
            <option value="custom">{t('Custom Range')}</option>
          </select>
        </div>

        <div>
          <label className="block font-medium text-slate-500 mb-1">{t('Search Entry')}</label>
          <div className="relative">
            <LuSearch className="w-[18px] h-[18px] text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder={t('Voucher #, party, narration...')}
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
            />
          </div>
        </div>

        {range === 'custom' && (
          <div className="md:col-span-4 grid grid-cols-2 md:grid-cols-4 gap-3 pt-1">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">{t('From Date')}</label>
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">{t('To Date')}</label>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
          </div>
        )}
      </div>

      {/* Account KPI Summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500">{t('Opening Balance')}</div>
          <div className="text-base font-bold text-slate-900 dark:text-white tabular-nums mt-1">
            {fmtAmt(gl.summary?.openingBalance)}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500">{t('Period Debits')}</div>
          <div className="text-base font-bold text-emerald-500 tabular-nums mt-1">
            {fmtAmt(gl.summary?.totalDebit)}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500">{t('Period Credits')}</div>
          <div className="text-base font-bold text-sky-500 tabular-nums mt-1">
            {fmtAmt(gl.summary?.totalCredit)}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500">{t('Closing Balance')}</div>
          <div className="text-base font-bold text-indigo-500 tabular-nums mt-1">
            {fmtAmt(gl.summary?.closingBalance)} {gl.summary?.balanceSide}
          </div>
        </div>
      </div>

      {/* Ledger Table & Mobile Cards */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
          {pagedRows.length === 0 ? (
            <div className="py-10 px-4 text-center text-slate-400">
              {t('No ledger postings recorded for {{code}} ({{name}}) in this period.', {
                code: gl.account?.code,
                name: gl.account?.name ? t(gl.account.name) : '',
              })}
            </div>
          ) : (
            pagedRows.map((row) => (
              <div key={row.id} className="p-3.5 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-semibold text-indigo-500">{row.voucherNumber}</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {t(row.source)}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">{formatAccountingIsoDate(row.date)}{row.partyName ? ` • ${row.partyName}` : ''}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="tabular-nums font-bold text-slate-900 dark:text-white">
                      {fmtAmt(row.runningBalance)}{' '}
                      <span className="text-[10px] text-indigo-500 font-bold">{t(row.balanceSide)}</span>
                    </div>
                    <div className="text-[10px] text-slate-400">{t('Balance')}</div>
                  </div>
                </div>
                {row.narration && (
                  <p className="text-xs text-slate-700 dark:text-slate-200 break-words">{row.narration}</p>
                )}
                <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800/60 text-[11px]">
                  <span className="text-emerald-600 dark:text-emerald-400 tabular-nums font-medium">
                    {t('Dr')}: {row.debit > 0 ? fmtAmt(row.debit) : '—'}
                  </span>
                  <span className="text-sky-600 dark:text-sky-400 tabular-nums font-medium">
                    {t('Cr')}: {row.credit > 0 ? fmtAmt(row.credit) : '—'}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">{t('Date')}</th>
                <th className="py-3 px-4">{t('Voucher #')}</th>
                <th className="py-3 px-4">{t('Source')}</th>
                <th className="py-3 px-4">{t('Particulars / Narration')}</th>
                <th className="py-3 px-4">{t('Party')}</th>
                <th className="py-3 px-4 text-right">{t('Debit')}</th>
                <th className="py-3 px-4 text-right">{t('Credit')}</th>
                <th className="py-3 px-4 text-right">{t('Balance')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {pagedRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    {t('No ledger postings recorded for {{code}} ({{name}}) in this period.', {
                      code: gl.account?.code,
                      name: gl.account?.name ? t(gl.account.name) : '',
                    })}
                  </td>
                </tr>
              ) : (
                pagedRows.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 text-slate-500 whitespace-nowrap">{formatAccountingIsoDate(row.date)}</td>
                    <td className="py-3 px-4 font-mono font-semibold text-indigo-500">{row.voucherNumber}</td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {row.source}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-800 dark:text-slate-200">{row.narration}</td>
                    <td className="py-3 px-4 text-slate-500">{row.partyName || '—'}</td>
                    <td className="py-3 px-4 text-right tabular-nums text-emerald-600 dark:text-emerald-400 font-medium">
                      {row.debit > 0 ? fmtAmt(row.debit) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums text-sky-600 dark:text-sky-400 font-medium">
                      {row.credit > 0 ? fmtAmt(row.credit) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                      {fmtAmt(row.runningBalance)}{' '}
                      <span className="text-[10px] text-indigo-500 font-bold">{row.balanceSide}</span>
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
    </div>
  );
}
