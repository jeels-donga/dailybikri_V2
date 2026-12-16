import React, { useMemo, useState } from 'react';
import {
  LuDownload,
  LuArrowRight
} from 'react-icons/lu';
import {
  EXPENSE_PAYMENT_MODES,
  computeExpenseReport,
  formatExpenseIsoDate
} from '../../shared/expenseAutomation';
import MultiSelectFilter from './common/MultiSelectFilter';
import { usePageHeader } from '../utils/pageHeader';
import { useTranslation } from '../context/LanguageContext';

export default function ExpenseReportsScreen({
  expenses = [],
  categories = [],
  recurringExpenses = [],
  onOpenExpenses
}) {
  const { t } = useTranslation();
  usePageHeader('Expense Reports & Tax Audit', 'Category split, payment mode outflow, vendor ranking, monthly trend & GST summary');
  const [range, setRange] = useState('this_month');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [categoryFilters, setCategoryFilters] = useState([]);
  const [paymentModes, setPaymentModes] = useState([]);
  const [paymentStatuses, setPaymentStatuses] = useState([]);

  const report = useMemo(() => {
    return computeExpenseReport({
      expenses,
      categories,
      recurringExpenses,
      range,
      customStartDate,
      customEndDate,
      categoryFilter: categoryFilters,
      paymentMode: paymentModes,
      paymentStatus: paymentStatuses
    });
  }, [expenses, categories, recurringExpenses, range, customStartDate, customEndDate, categoryFilters, paymentModes, paymentStatuses]);

  const maxTrend = useMemo(
    () => report.monthlyTrend.reduce((m, t) => Math.max(m, t.amount), 0),
    [report.monthlyTrend]
  );

  const handleExportReportCsv = () => {
    const sections = [];
    sections.push(`EXPENSE REPORT (${report.rangeLabel})`);
    sections.push(`Total Spend,${report.summary.totalAmount}`);
    sections.push(`Base Spend,${report.summary.baseAmount}`);
    sections.push(`GST Input Tax,${report.summary.gstAmount}`);
    sections.push(`Tax-Deductible Spend,${report.summary.taxDeductibleAmount}`);
    sections.push('');
    sections.push('CATEGORY BREAKDOWN');
    sections.push('Category,Count,Amount,Share %,GST');
    report.categoryBreakdown.forEach((c) => {
      sections.push(`"${c.name}",${c.count},${c.amount},${c.sharePct}%,${c.gstAmount}`);
    });
    sections.push('');
    sections.push('PAYMENT MODE BREAKDOWN');
    sections.push('Mode,Count,Amount,Share %');
    report.modeBreakdown.forEach((m) => {
      sections.push(`"${m.mode}",${m.count},${m.amount},${m.sharePct}%`);
    });

    const blob = new Blob([sections.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `expense_report_${range}_${formatExpenseIsoDate(new Date())}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      {/* Action Bar */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-3 sm:p-3.5 flex flex-wrap items-center justify-end gap-3">
          {onOpenExpenses && (
            <button
              type="button"
              onClick={onOpenExpenses}
              className="px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 flex items-center gap-1 cursor-pointer"
            >
              {t('Ledger')} <LuArrowRight className="w-[18px] h-[18px]" />
            </button>
          )}
          <button
            type="button"
            onClick={handleExportReportCsv}
            className="px-3.5 py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800 flex items-center gap-1.5 cursor-pointer"
          >
            <LuDownload className="w-[18px] h-[18px]" /> {t('Export Report')}
          </button>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-3.5 flex flex-wrap items-center gap-2.5">
        <select
          value={range}
          onChange={(e) => setRange(e.target.value)}
          className="px-3 py-2 rounded-lg border border-gray-200 text-xs bg-white font-semibold"
        >
          <option value="today">{t('Today')}</option>
          <option value="yesterday">{t('Yesterday')}</option>
          <option value="7days">{t('Last 7 Days')}</option>
          <option value="this_month">{t('This Month')}</option>
          <option value="last_month">{t('Last Month')}</option>
          <option value="all">{t('All Time')}</option>
          <option value="custom">{t('Custom Range')}</option>
        </select>

        {range === 'custom' && (
          <>
            <input
              type="date"
              value={customStartDate}
              onChange={(e) => setCustomStartDate(e.target.value)}
              className="px-2.5 py-2 rounded-lg border border-gray-200 text-xs"
            />
            <span className="text-xs text-gray-400">{t('to')}</span>
            <input
              type="date"
              value={customEndDate}
              onChange={(e) => setCustomEndDate(e.target.value)}
              className="px-2.5 py-2 rounded-lg border border-gray-200 text-xs"
            />
          </>
        )}

        <MultiSelectFilter
          label={t('Category')}
          allLabel={t('All Categories')}
          searchable
          selected={categoryFilters}
          onChange={setCategoryFilters}
          options={(categories || []).map((c) => ({
            value: String(c.id || c._id || c.name),
            label: c.name
          }))}
        />

        <MultiSelectFilter
          label={t('Payment Mode')}
          allLabel={t('All Modes')}
          selected={paymentModes}
          onChange={setPaymentModes}
          options={EXPENSE_PAYMENT_MODES.map((m) => ({ value: m, label: t(m) }))}
        />

        <MultiSelectFilter
          label={t('Status')}
          allLabel={t('All Status')}
          selected={paymentStatuses}
          onChange={setPaymentStatuses}
          options={[
            { value: 'PAID', label: t('Paid') },
            { value: 'PENDING', label: t('Pending') },
            { value: 'PARTIAL', label: t('Partial') }
          ]}
        />
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Total Expenses ({{count}})', { count: report.summary.totalCount })}</div>
          <div className="text-lg font-bold text-gray-900 mt-1">
            ₹{report.summary.totalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Tax-Deductible')}</div>
          <div className="text-lg font-bold text-emerald-700 mt-1">
            ₹{report.summary.taxDeductibleAmount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Input GST Total')}</div>
          <div className="text-lg font-bold text-indigo-700 mt-1">
            ₹{report.summary.gstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Pending Payables')}</div>
          <div className="text-lg font-bold text-rose-700 mt-1">
            ₹{report.summary.pendingAmount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Monthly Fixed Commit')}</div>
          <div className="text-lg font-bold text-amber-700 mt-1">
            ₹{report.summary.monthlyRecurringCommitment.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
        </div>
      </div>

      {/* Category & Payment Mode Breakdowns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-gray-200/80 p-4 space-y-3">
          <h3 className="text-sm font-bold text-gray-900">{t('Spend by Category')}</h3>
          <div className="space-y-2.5">
            {report.categoryBreakdown.map((c) => (
              <div key={c.name} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: c.color }} />
                    <span className="font-semibold text-gray-800">{t(c.name)}</span>
                    <span className="text-gray-400">({c.count})</span>
                  </div>
                  <div className="font-bold text-gray-900">
                    ₹{c.amount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                    <span className="text-gray-400 font-normal ml-1.5">{c.sharePct}%</span>
                  </div>
                </div>
                <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${Math.min(100, c.sharePct)}%`, backgroundColor: c.color || '#4f46e5' }}
                  />
                </div>
              </div>
            ))}
            {report.categoryBreakdown.length === 0 && (
              <p className="text-xs text-gray-400 py-6 text-center">{t('No expense data in selected period.')}</p>
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200/80 p-4 space-y-3">
          <h3 className="text-sm font-bold text-gray-900">{t('Spend by Payment Mode')}</h3>
          <div className="space-y-2.5">
            {report.modeBreakdown.map((m) => (
              <div key={m.mode} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-gray-800">
                    {t(m.mode)} <span className="text-gray-400 font-normal">({m.count})</span>
                  </span>
                  <span className="font-bold text-gray-900">
                    ₹{m.amount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                    <span className="text-gray-400 font-normal ml-1.5">{m.sharePct}%</span>
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden">
                  <div className="h-full rounded-full bg-gray-900" style={{ width: `${Math.min(100, m.sharePct)}%` }} />
                </div>
              </div>
            ))}
            {report.modeBreakdown.length === 0 && (
              <p className="text-xs text-gray-400 py-6 text-center">{t('No payment mode activity in period.')}</p>
            )}
          </div>
        </div>
      </div>

      {/* Trend + Top Vendors */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-gray-200/80 p-4 space-y-3">
          <h3 className="text-sm font-bold text-gray-900">{t('Monthly Spend Trend')}</h3>
          <div className="space-y-2">
            {report.monthlyTrend.map((pt) => {
              const pct = maxTrend > 0 ? Math.max(4, Math.round((pt.amount / maxTrend) * 100)) : 0;
              return (
                <div key={pt.monthKey} className="flex items-center gap-3 text-xs">
                  <span className="w-16 font-mono text-gray-600 shrink-0">{pt.label}</span>
                  <div className="flex-1 h-2.5 rounded-full bg-gray-100 overflow-hidden">
                    <div className="h-full rounded-full bg-indigo-600" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="w-24 text-right font-bold text-gray-900 shrink-0">
                    ₹{pt.amount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                  </span>
                </div>
              );
            })}
            {report.monthlyTrend.length === 0 && (
              <p className="text-xs text-gray-400 py-6 text-center">{t('No monthly trend points yet.')}</p>
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-gray-200/80 p-4 space-y-3">
          <h3 className="text-sm font-bold text-gray-900">{t('Top Payees / Vendors')}</h3>
          <div className="md:hidden divide-y divide-gray-100 text-xs">
            {report.vendorBreakdown.map((v) => (
              <div key={v.vendorName} className="py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-gray-800 truncate">{v.vendorName}</p>
                  <p className="text-[11px] text-gray-500">
                    {t('{{count}} expense(s)', { count: v.count })}{v.pendingAmount > 0 ? ` • ${t('Due')} ₹${v.pendingAmount.toLocaleString('en-IN')}` : ''}
                  </p>
                </div>
                <span className="font-bold text-gray-900 shrink-0 tabular-nums">
                  ₹{v.amount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                </span>
              </div>
            ))}
            {report.vendorBreakdown.length === 0 && (
              <p className="py-6 text-center text-gray-400">{t('No vendor payouts recorded.')}</p>
            )}
          </div>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-gray-200 text-gray-500">
                  <th className="py-2">{t('Payee')}</th>
                  <th className="py-2 text-right">{t('Count')}</th>
                  <th className="py-2 text-right">{t('Due')}</th>
                  <th className="py-2 text-right">{t('Total')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {report.vendorBreakdown.map((v) => (
                  <tr key={v.vendorName}>
                    <td className="py-2 font-semibold text-gray-800">{v.vendorName}</td>
                    <td className="py-2 text-right text-gray-500">{v.count}</td>
                    <td className="py-2 text-right text-rose-600">
                      {v.pendingAmount > 0 ? `₹${v.pendingAmount.toLocaleString('en-IN')}` : '-'}
                    </td>
                    <td className="py-2 text-right font-bold text-gray-900">
                      ₹{v.amount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                    </td>
                  </tr>
                ))}
                {report.vendorBreakdown.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-gray-400">{t('No vendor payouts recorded.')}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
