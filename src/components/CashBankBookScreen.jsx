import React, { useEffect, useMemo, useState } from 'react';
import {
  LuSearch,
  LuDownload
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
import { usePageHeader } from '../utils/pageHeader';
import {
  buildUnifiedCashBankLedger,
  computeCashBankAccountBalances,
  formatCashBankIsoDate
} from '../../shared/cashBankAutomation';
import { toggleMultiFilterValue } from '../../shared/filterUtils';
import MultiSelectFilter from './common/MultiSelectFilter';
import { useTranslation } from '../context/LanguageContext';

export default function CashBankBookScreen({
  accounts = [],
  cashBankTxns = [],
  invoices = [],
  sellReturns = [],
  purchasePayments = [],
  purchaseReturns = [],
  expenses = [],
  khataEntries = [],
  initialAccount = null,
  initialBookType = '',
  onClearInitialTarget
}) {
  const { t } = useTranslation();
  usePageHeader('Cash Book / Bank Book', 'Complete chronological passbook combining Sales, Returns, Purchases, Expenses & Contra Transfers');
  const [bookTypes, setBookTypes] = useState([]); // [] = ALL | ['CASH', 'BANK', 'UPI']
  const [accountIds, setAccountIds] = useState([]);
  const [sourceFilters, setSourceFilters] = useState([]);
  const [directionFilter, setDirectionFilter] = useState('ALL'); // 'ALL' | 'IN' | 'OUT'
  const [range, setRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  useEffect(() => {
    if (initialAccount) {
      setBookTypes(initialAccount.accountType ? [initialAccount.accountType] : []);
      const aid = String(initialAccount.id || initialAccount._id || '');
      setAccountIds(aid ? [aid] : []);
      onClearInitialTarget?.();
    } else if (initialBookType) {
      setBookTypes(initialBookType && initialBookType !== 'ALL' ? [initialBookType] : []);
      setAccountIds([]);
      onClearInitialTarget?.();
    }
  }, [initialAccount, initialBookType, onClearInitialTarget]);

  const { ledger, balances } = useMemo(() => {
    const l = buildUnifiedCashBankLedger({
      accounts,
      cashBankTxns,
      invoices,
      sellReturns,
      purchasePayments,
      purchaseReturns,
      expenses,
      khataEntries,
      bookType: bookTypes,
      accountId: accountIds,
      sourceFilter: sourceFilters,
      range,
      customStartDate,
      customEndDate,
      search
    });
    const b = computeCashBankAccountBalances({ accounts, chronological: l.allChronological });
    return { ledger: l, balances: b };
  }, [
    accounts, cashBankTxns, invoices, sellReturns, purchasePayments,
    purchaseReturns, expenses, khataEntries, bookTypes, accountIds, sourceFilters,
    range, customStartDate, customEndDate, search
  ]);

  const filteredLedgerRows = useMemo(() => {
    if (directionFilter === 'ALL') return ledger.rows;
    return ledger.rows.filter((r) => r.direction === directionFilter);
  }, [ledger.rows, directionFilter]);

  const { slice: pagedRows, totalItems, totalPages, safePage } = useMemo(
    () => paginate(filteredLedgerRows, page, pageSize),
    [filteredLedgerRows, page, pageSize]
  );

  const handleExportCsv = () => {
    const headers = ['Date', 'Book', 'Account', 'Source', 'Particulars', 'Party', 'Ref', 'Mode', 'In (+)', 'Out (-)', 'Running Balance'];
    const lines = filteredLedgerRows.map((r) => [
      formatCashBankIsoDate(r.date),
      r.channel,
      `"${r.accountName || ''}"`,
      r.source,
      `"${String(r.title || '').replace(/"/g, '""')}"`,
      `"${String(r.partyName || '').replace(/"/g, '""')}"`,
      `"${String(r.referenceNumber || '').replace(/"/g, '""')}"`,
      r.paymentMode || '',
      r.direction === 'IN' ? r.amount : 0,
      r.direction === 'OUT' ? r.amount : 0,
      r.runningBalance
    ]);
    const csv = [headers.join(','), ...lines.map((l) => l.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const tag = bookTypes.length > 0 ? bookTypes.join('_').toLowerCase() : 'all';
    a.download = `cash_bank_book_${tag}_${formatCashBankIsoDate(new Date())}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Action Bar */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-3 sm:p-3.5 flex flex-wrap items-center justify-end gap-3">
          <div className="inline-flex flex-wrap rounded-xl bg-gray-100 p-1 border border-gray-200 gap-0.5">
            <button
              type="button"
              onClick={() => {
                setBookTypes([]);
                setAccountIds([]);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                bookTypes.length === 0 ? 'bg-gray-900 text-white shadow-xs' : 'text-gray-600'
              }`}
            >
              {t('Combined Book')}
            </button>
            {[
              { id: 'CASH', label: 'Cash Book' },
              { id: 'BANK', label: 'Bank Book' },
              { id: 'UPI', label: 'UPI Book' }
            ].map((tab) => {
              const active = bookTypes.includes(tab.id);
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setBookTypes((prev) => toggleMultiFilterValue(prev, tab.id));
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    active ? 'bg-gray-900 text-white shadow-xs' : 'text-gray-600'
                  }`}
                >
                  {t(tab.label)}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 flex items-center gap-1.5 cursor-pointer"
          >
            <LuDownload className="w-[18px] h-[18px]" /> {t('CSV')}
          </button>
      </div>

      {/* Balances Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Opening / Prior Bal')}</div>
          <div className="text-lg font-bold text-gray-900 mt-1">
            ₹{ledger.summary.openingBeforeRange.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Total Inflow (+)')}</div>
          <div className="text-lg font-bold text-emerald-700 mt-1">
            +₹{ledger.summary.totalIn.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Total Outflow (-)')}</div>
          <div className="text-lg font-bold text-rose-700 mt-1">
            -₹{ledger.summary.totalOut.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Closing Book Balance')}</div>
          <div className="text-lg font-bold text-indigo-700 mt-1">
            ₹{ledger.summary.closingBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-[200px] relative">
            <LuSearch className="w-[18px] h-[18px] text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={t('Search particulars, party, ref #, invoice #...')}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="w-full pl-8 pr-3 py-2 rounded-lg border border-gray-200 text-xs focus:outline-none"
            />
          </div>
          <MultiSelectFilter
            label={t('Account')}
            allLabel={t('All Accounts')}
            searchable
            selected={accountIds}
            onChange={(vals) => {
              setAccountIds(vals);
              setPage(1);
            }}
            options={balances.accounts
              .filter((a) => bookTypes.length === 0 || bookTypes.includes(a.accountType))
              .map((a) => ({ value: a.id, label: `${a.name} (${a.accountType})` }))}
          />
          <MultiSelectFilter
            label={t('Source')}
            allLabel={t('All Sources')}
            selected={sourceFilters}
            onChange={(vals) => {
              setSourceFilters(vals);
              setPage(1);
            }}
            options={[
              { value: 'SALE', label: t('Sales Receipts') },
              { value: 'KHATA_PAYMENT', label: t('Khata Receipts') },
              { value: 'SALE_RETURN', label: t('Sales Return Refunds') },
              { value: 'PURCHASE_PAYMENT', label: t('Supplier Payments') },
              { value: 'PURCHASE_RETURN', label: t('Purchase Return Refunds') },
              { value: 'EXPENSE', label: t('Store Expenses') },
              { value: 'CONTRA', label: t('Contra Transfers / Deposits') },
              { value: 'MANUAL', label: t('Manual Cash In/Out') }
            ]}
          />
          <select
            value={directionFilter}
            onChange={(e) => {
              setDirectionFilter(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-2 rounded-lg border border-gray-200 text-xs bg-white"
          >
            <option value="ALL">{t('In & Out')}</option>
            <option value="IN">{t('Money In (+)')}</option>
            <option value="OUT">{t('Money Out (-)')}</option>
          </select>
          <select
            value={range}
            onChange={(e) => {
              setRange(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-2 rounded-lg border border-gray-200 text-xs bg-white"
          >
            <option value="all">{t('All Time')}</option>
            <option value="today">{t('Today')}</option>
            <option value="yesterday">{t('Yesterday')}</option>
            <option value="7days">{t('Last 7 Days')}</option>
            <option value="this_month">{t('This Month')}</option>
            <option value="last_month">{t('Last Month')}</option>
            <option value="custom">{t('Custom Range')}</option>
          </select>
        </div>

        {range === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <input type="date" value={customStartDate} onChange={(e) => setCustomStartDate(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs" />
            <span className="text-xs text-gray-400">{t('to')}</span>
            <input type="date" value={customEndDate} onChange={(e) => setCustomEndDate(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs" />
          </div>
        )}
      </div>

      {/* Passbook Table & Mobile Cards */}
      <div className="bg-white rounded-2xl border border-gray-200/80 overflow-hidden">
        <div className="md:hidden divide-y divide-gray-100 text-xs">
          {pagedRows.map((row) => (
            <div key={row.id} className="p-3.5 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        row.channel === 'CASH'
                          ? 'bg-amber-50 text-amber-700'
                          : row.channel === 'UPI'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-indigo-50 text-indigo-700'
                      }`}
                    >
                      {row.channel}
                    </span>
                    <span className="font-semibold text-gray-800">{row.accountName}</span>
                    <span className="text-[11px] text-gray-400">
                      • {row.source === 'OPENING' ? t('Opening') : formatCashBankIsoDate(row.date)}
                    </span>
                  </div>
                  <p className="font-semibold text-gray-900 mt-1">{t(row.title)}</p>
                  <p className="text-[11px] text-gray-400">
                    {t(row.source)} • {row.partyName || '-'} • {t(row.paymentMode)}{row.referenceNumber ? ` (${row.referenceNumber})` : ''}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className={`font-bold tabular-nums ${row.direction === 'IN' ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {row.direction === 'IN' ? '+' : '-'}₹{Number(row.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </p>
                  <p className="text-[10px] font-semibold text-gray-500 tabular-nums">
                    {t('Bal')} ₹{Number(row.runningBalance).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </p>
                </div>
              </div>
            </div>
          ))}
          {pagedRows.length === 0 && (
            <div className="py-12 px-4 text-center text-gray-400 text-xs">
              {t('No Cash Book or Bank Book entries matched the current filters.')}
            </div>
          )}
        </div>
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-gray-500 font-semibold">
                <th className="py-2.5 px-3.5">{t('Date')}</th>
                <th className="py-2.5 px-3.5">{t('Book & Account')}</th>
                <th className="py-2.5 px-3.5">{t('Particulars')}</th>
                <th className="py-2.5 px-3.5">{t('Mode / Ref')}</th>
                <th className="py-2.5 px-3.5 text-right">{t('Inflow (+)')}</th>
                <th className="py-2.5 px-3.5 text-right">{t('Outflow (-)')}</th>
                <th className="py-2.5 px-3.5 text-right">{t('Running Bal')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {pagedRows.map((row) => (
                <tr key={row.id} className="hover:bg-gray-50/70">
                  <td className="py-2.5 px-3.5 whitespace-nowrap text-gray-600">
                    {row.source === 'OPENING' ? t('Opening') : formatCashBankIsoDate(row.date)}
                  </td>
                  <td className="py-2.5 px-3.5 whitespace-nowrap">
                    <span
                      className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-bold mr-1.5 ${
                        row.channel === 'CASH'
                          ? 'bg-amber-50 text-amber-700'
                          : row.channel === 'UPI'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-indigo-50 text-indigo-700'
                      }`}
                    >
                      {row.channel}
                    </span>
                    <span className="font-semibold text-gray-800">{row.accountName}</span>
                  </td>
                  <td className="py-2.5 px-3.5 max-w-xs">
                    <div className="font-semibold text-gray-900 truncate">{row.title}</div>
                    <div className="text-[11px] text-gray-400 truncate">
                      {row.source} • {row.partyName || '-'}
                    </div>
                  </td>
                  <td className="py-2.5 px-3.5 text-gray-500 whitespace-nowrap">
                    {row.paymentMode} {row.referenceNumber ? `• ${row.referenceNumber}` : ''}
                  </td>
                  <td className="py-2.5 px-3.5 text-right font-bold text-emerald-700 whitespace-nowrap">
                    {row.direction === 'IN' ? `+₹${Number(row.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '-'}
                  </td>
                  <td className="py-2.5 px-3.5 text-right font-bold text-rose-700 whitespace-nowrap">
                    {row.direction === 'OUT' ? `-₹${Number(row.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : '-'}
                  </td>
                  <td className="py-2.5 px-3.5 text-right font-bold text-gray-900 whitespace-nowrap">
                    ₹{Number(row.runningBalance).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </td>
                </tr>
              ))}
              {pagedRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-gray-400 text-xs">
                    {t('No Cash Book or Bank Book entries matched the current filters.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          currentPage={safePage}
          totalItems={totalItems}
          totalPages={totalPages}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(n) => {
            setPageSize(n);
            setPage(1);
          }}
          itemLabel="entries"
        />
      </div>
    </div>
  );
}
