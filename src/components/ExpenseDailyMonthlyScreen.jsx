import React, { useMemo, useState } from 'react';
import {
  LuPlus,
  LuSearch,
  LuChevronDown,
  LuChevronUp,
  LuDownload,
  LuCircleCheckBig,
  LuTriangleAlert
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
import { usePageHeader } from '../utils/pageHeader';
import ExpenseFormModal from './ExpenseFormModal';
import {
  EXPENSE_PAYMENT_MODES,
  computeDailyMonthlyExpenses,
  formatExpenseIsoDate,
  formatExpenseMonthKey
} from '../../shared/expenseAutomation';
import MultiSelectFilter from './common/MultiSelectFilter';
import { useTranslation } from '../context/LanguageContext';

export default function ExpenseDailyMonthlyScreen({
  expenses = [],
  categories = [],
  suppliers = [],
  financialAccounts = [],
  token,
  onRefresh
}) {
  const { t } = useTranslation();
  usePageHeader('Daily / Monthly Expenses', 'Track day-by-day store cash outflow or compare monthly overheads');
  const now = new Date();
  const [mode, setMode] = useState('daily'); // 'daily' | 'monthly'
  const [monthKey, setMonthKey] = useState(formatExpenseMonthKey(now));
  const [year, setYear] = useState(String(now.getFullYear()));
  const [categoryFilters, setCategoryFilters] = useState([]);
  const [paymentModes, setPaymentModes] = useState([]);
  const [search, setSearch] = useState('');
  const [expandedKey, setExpandedKey] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [presetDate, setPresetDate] = useState('');
  const [toast, setToast] = useState(null);

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const yearOptions = useMemo(() => {
    const yrs = new Set([now.getFullYear(), now.getFullYear() - 1]);
    (expenses || []).forEach((e) => {
      const d = new Date(e.date || e.createdAt || '');
      if (!Number.isNaN(d.getTime())) yrs.add(d.getFullYear());
    });
    return Array.from(yrs).sort((a, b) => b - a);
  }, [expenses]);

  const grouped = useMemo(
    () =>
      computeDailyMonthlyExpenses({
        expenses,
        mode,
        monthKey,
        year,
        categoryFilter: categoryFilters,
        paymentMode: paymentModes,
        search
      }),
    [expenses, mode, monthKey, year, categoryFilters, paymentModes, search]
  );

  const { slice: pagedRows, totalItems, totalPages, safePage } = useMemo(
    () => paginate(grouped.rows, page, pageSize),
    [grouped.rows, page, pageSize]
  );

  const handleExportCsv = () => {
    const headers = ['Period', 'Vouchers Count', 'Top Category', 'Paid', 'Due', 'GST', 'Total Spend'];
    const lines = grouped.rows.map((r) => [
      `"${r.label}"`,
      r.count,
      `"${r.topCategory}"`,
      r.paidAmount,
      r.dueAmount,
      r.gstAmount,
      r.totalAmount
    ]);
    const csv = [headers.join(','), ...lines.map((l) => l.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `expense_${mode}_${mode === 'daily' ? monthKey : year}.csv`;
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
          <div className="inline-flex rounded-xl bg-gray-100 p-1 border border-gray-200">
            <button
              type="button"
              onClick={() => {
                setMode('daily');
                setPage(1);
                setExpandedKey('');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                mode === 'daily' ? 'bg-gray-900 text-white shadow-xs' : 'text-gray-600'
              }`}
            >
              {t('Daily Breakdown')}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('monthly');
                setPage(1);
                setExpandedKey('');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                mode === 'monthly' ? 'bg-gray-900 text-white shadow-xs' : 'text-gray-600'
              }`}
            >
              {t('Monthly Breakdown')}
            </button>
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 flex items-center gap-1.5 cursor-pointer"
          >
            <LuDownload className="w-[18px] h-[18px]" /> {t('CSV')}
          </button>
          <button
            type="button"
            onClick={() => {
              setPresetDate(formatExpenseIsoDate(new Date()));
              setAddModalOpen(true);
            }}
            className="px-3.5 py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800 flex items-center gap-1.5 cursor-pointer"
          >
            <LuPlus className="w-[18px] h-[18px]" /> {t('Log Today')}
          </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">
            {mode === 'daily' ? t('Month Total Spend') : t('Year Total Spend')}
          </div>
          <div className="text-lg font-bold text-gray-900 mt-1">
            ₹{grouped.summary.totalSpend.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] text-gray-400 mt-0.5">
            {mode === 'daily'
              ? t('{{count}} entries across {{periods}} days', { count: grouped.summary.expenseCount, periods: grouped.summary.periodCount })
              : t('{{count}} entries across {{periods}} months', { count: grouped.summary.expenseCount, periods: grouped.summary.periodCount })}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">
            {mode === 'daily' ? t('Avg per Active Day') : t('Avg per Active Month')}
          </div>
          <div className="text-lg font-bold text-gray-900 mt-1">
            ₹{grouped.summary.averagePerPeriod.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
          <div className="text-[11px] text-gray-400 mt-0.5">
            {t('Recurring')}: ₹{grouped.summary.recurringSpend.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">
            {mode === 'daily' ? t('Highest Spend Day') : t('Highest Spend Month')}
          </div>
          <div className="text-lg font-bold text-amber-700 mt-1">
            ₹{grouped.summary.highestPeriodAmount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
          <div className="text-[11px] text-gray-500 mt-0.5 truncate">{grouped.summary.highestPeriodLabel}</div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Pending & Input GST')}</div>
          <div className="text-lg font-bold text-rose-700 mt-1">
            {t('₹{{amount}} due', { amount: grouped.summary.pendingSpend.toLocaleString('en-IN', { maximumFractionDigits: 0 }) })}
          </div>
          <div className="text-[11px] text-gray-500 mt-0.5">
            {t('GST')}: ₹{grouped.summary.totalGst.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        {mode === 'daily' ? (
          <div className="flex items-center gap-1.5">
            <input
              type="month"
              value={monthKey === 'all' ? '' : monthKey}
              onChange={(e) => {
                setMonthKey(e.target.value || 'all');
                setPage(1);
              }}
              className="flex-1 px-2.5 py-2 rounded-lg border border-gray-200 text-xs bg-white focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setMonthKey(monthKey === 'all' ? formatExpenseMonthKey(now) : 'all')}
              className={`px-2.5 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                monthKey === 'all' ? 'bg-gray-900 text-white border-gray-900' : 'border-gray-200 text-gray-600'
              }`}
            >
              {t('All')}
            </button>
          </div>
        ) : (
          <select
            value={year}
            onChange={(e) => {
              setYear(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-2 rounded-lg border border-gray-200 text-xs bg-white focus:outline-none"
          >
            <option value="all">{t('All Years')}</option>
            {yearOptions.map((y) => (
              <option key={y} value={String(y)}>{y}</option>
            ))}
          </select>
        )}

        <MultiSelectFilter
          label={t('Category')}
          allLabel={t('All Categories')}
          searchable
          selected={categoryFilters}
          onChange={(vals) => {
            setCategoryFilters(vals);
            setPage(1);
          }}
          options={(categories || []).map((c) => ({
            value: String(c.id || c._id || c.name),
            label: c.name
          }))}
        />

        <MultiSelectFilter
          label={t('Payment Mode')}
          allLabel={t('All Payment Modes')}
          selected={paymentModes}
          onChange={(vals) => {
            setPaymentModes(vals);
            setPage(1);
          }}
          options={EXPENSE_PAYMENT_MODES.map((m) => ({ value: m, label: t(m) }))}
        />

        <div className="lg:col-span-2 relative">
          <LuSearch className="w-[18px] h-[18px] text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder={t('Filter period items by title, payee, category...')}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="w-full pl-8 pr-3 py-2 rounded-lg border border-gray-200 text-xs focus:outline-none"
          />
        </div>
      </div>

      {/* Period Accordion Rows */}
      <div className="space-y-2.5">
        {pagedRows.map((row) => {
          const isOpen = expandedKey === row.periodKey;
          const barPct = grouped.maxPeriodSpend > 0 ? Math.max(4, Math.round((row.totalAmount / grouped.maxPeriodSpend) * 100)) : 0;

          return (
            <div key={row.periodKey} className="bg-white rounded-2xl border border-gray-200/80 overflow-hidden">
              <div
                onClick={() => setExpandedKey(isOpen ? '' : row.periodKey)}
                className="p-3.5 flex flex-wrap items-center justify-between gap-3 cursor-pointer hover:bg-gray-50/70"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-gray-900">{row.label}</span>
                    <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 text-[10px] font-semibold">
                      {t('{{count}} vouchers', { count: row.count })}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-semibold">
                      {t('Top')}: {t(row.topCategory)}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden max-w-md">
                    <div className="h-full rounded-full bg-gray-900" style={{ width: `${barPct}%` }} />
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  {mode === 'daily' && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPresetDate(row.periodKey);
                        setAddModalOpen(true);
                      }}
                      className="px-2.5 py-1 rounded-lg border border-gray-200 text-[11px] font-semibold text-gray-700 hover:bg-gray-100 cursor-pointer"
                    >
                      {t('+ Add on Day')}
                    </button>
                  )}
                  <div className="text-right">
                    <div className="text-sm font-bold text-gray-900">
                      ₹{row.totalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </div>
                    {row.dueAmount > 0.01 && (
                      <div className="text-[10px] font-semibold text-rose-600">
                        {t('Due')} ₹{row.dueAmount.toLocaleString('en-IN')}
                      </div>
                    )}
                  </div>
                  {isOpen ? <LuChevronUp className="w-[18px] h-[18px] text-gray-400" /> : <LuChevronDown className="w-[18px] h-[18px] text-gray-400" />}
                </div>
              </div>

              {isOpen && (
                <div className="border-t border-gray-100 bg-gray-50/50 divide-y divide-gray-100">
                  {row.items.map((item) => (
                    <div key={item.id || item._id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-gray-900 truncate">
                          <span className="font-mono text-gray-500 mr-2">{item.expenseNumber}</span>
                          {item.title}
                        </div>
                        <div className="text-[11px] text-gray-500">
                          {t(item.categoryName)} • {t(item.paymentMode)} {item.vendorName ? `• ${item.vendorName}` : ''}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="font-bold text-gray-900">
                          ₹{Number(item.totalAmount ?? item.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </div>
                        <div className="text-[10px] text-gray-400">{t(item.paymentStatus || 'PAID')}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {pagedRows.length === 0 && (
          <div className="bg-white rounded-2xl border border-gray-200/80 py-12 text-center text-xs text-gray-400">
            {mode === 'monthly' ? t('No monthly expense records found for the selected filters.') : t('No daily expense records found for the selected filters.')}
          </div>
        )}
      </div>

      {totalItems > 0 && (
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
          itemLabel={mode === 'daily' ? 'days' : 'months'}
        />
      )}

      <ExpenseFormModal
        isOpen={addModalOpen}
        presetDate={presetDate}
        categories={categories}
        suppliers={suppliers}
        financialAccounts={financialAccounts}
        token={token}
        onClose={() => setAddModalOpen(false)}
        onSaved={() => {
          showToast('success', t('Expense recorded.'));
        }}
        onError={(msg) => showToast('error', msg)}
      />
    </div>
  );
}
