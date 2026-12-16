import React, { useEffect, useMemo, useState } from 'react';
import {
  LuPlus,
  LuSearch,
  LuPenLine,
  LuTrash2,
  LuCopy,
  LuDownload,
  LuCircleCheckBig,
  LuTriangleAlert,
  LuTag,
  LuChartColumn
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
import { usePageHeader } from '../utils/pageHeader';
import ExpenseFormModal from './ExpenseFormModal';
import {
  EXPENSE_PAYMENT_MODES,
  computeExpenseReport,
  formatExpenseIsoDate
} from '../../shared/expenseAutomation';
import MultiSelectFilter from './common/MultiSelectFilter';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { apiClient, getApiData } from '../utils/apiClient';

export default function ExpenseEntryScreen({
  expenses = [],
  categories = [],
  suppliers = [],
  financialAccounts = [],
  initialCategory = null,
  onClearInitialCategory,
  token,
  onRefresh,
  onOpenCategories,
  onOpenReports
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  usePageHeader('Add / Edit Expenses', 'Record store overheads, salaries, rent, transport & GST input bills');
  const [search, setSearch] = useState('');
  const [categoryFilters, setCategoryFilters] = useState([]);
  const [modeFilters, setModeFilters] = useState([]);
  const [statusFilters, setStatusFilters] = useState([]);
  const [range, setRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState(null);
  const [deletingExpense, setDeletingExpense] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    if (initialCategory) {
      setCategoryFilters([String(initialCategory.id || initialCategory._id || initialCategory.name || '')].filter(Boolean));
      onClearInitialCategory?.();
    }
  }, [initialCategory, onClearInitialCategory]);

  useEffect(() => {
    setPage(1);
  }, [search, categoryFilters, modeFilters, statusFilters, range, customStartDate, customEndDate]);

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const report = useMemo(() => {
    return computeExpenseReport({
      expenses,
      categories,
      range,
      customStartDate,
      customEndDate,
      categoryFilter: categoryFilters,
      paymentMode: modeFilters,
      paymentStatus: statusFilters,
      search
    });
  }, [expenses, categories, range, customStartDate, customEndDate, categoryFilters, modeFilters, statusFilters, search]);

  const { slice: pagedRows, totalItems, totalPages, safePage } = useMemo(
    () => paginate(report.rows, page, pageSize),
    [report.rows, page, pageSize]
  );

  const handleMarkPaid = async (exp) => {
    const id = getEntityId(exp);
    if (!id || isOptimisticRecord(exp)) {
      showToast('error', t('Could not update expense.'));
      return;
    }
    const total = Number(exp.totalAmount ?? exp.amount) || 0;
    showToast('success', t('{{expenseNumber}} marked Paid.', { expenseNumber: exp.expenseNumber }));

    void runOptimisticDomain({
      actions: [
        {
          type: 'update',
          domain: 'expenses',
          targetId: id,
          patch: {
            paymentStatus: 'PAID',
            paidAmount: total,
            dueAmount: 0
          },
          resolveServerItem: (d) => d?.expense
        }
      ],
      request: async () => {
        const res = await apiClient.put(
          `/api/expenses/${id}`,
          { paymentStatus: 'PAID' },
          {
            headers: { Authorization: `Bearer ${token}` },
            silent: true
          }
        );
        return { res, data: getApiData(res) };
      },
      scope: 'expenses',
      errorMessage: t('Could not update expense.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Could not update expense.'));
      }
    });
  };

  const handleDuplicate = (exp) => {
    setEditingExpense({
      ...exp,
      id: undefined,
      _id: undefined,
      expenseNumber: '',
      date: formatExpenseIsoDate(new Date())
    });
    setModalOpen(true);
  };

  const handleDelete = async () => {
    if (!deletingExpense) return;
    const id = deletingExpense.id || deletingExpense._id;
    setIsDeleting(true);
    try {
      const res = await apiClient.delete(`/api/expenses/${id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = getApiData(res);
      if (res.ok && data.success) {
        showToast('success', t('{{expenseNumber}} deleted.', { expenseNumber: deletingExpense.expenseNumber }));
        setDeletingExpense(null);
        onRefresh?.();
      } else {
        showToast('error', data.message || t('Delete failed.'));
      }
    } catch {
      showToast('error', t('Network error.'));
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExportCsv = () => {
    const headers = ['Voucher #', 'Date', 'Title', 'Category', 'Payee', 'Mode', 'Status', 'Base', 'GST', 'Total', 'Due', 'Ref #'];
    const lines = report.rows.map((r) => [
      r.expenseNumber,
      formatExpenseIsoDate(r.date || r.createdAt),
      `"${String(r.title || '').replace(/"/g, '""')}"`,
      `"${String(r.categoryName || '').replace(/"/g, '""')}"`,
      `"${String(r.vendorName || '').replace(/"/g, '""')}"`,
      r.paymentMode || '',
      r.paymentStatus || 'PAID',
      r.baseAmount || 0,
      r.gstAmount || 0,
      r.totalAmount ?? r.amount ?? 0,
      r.dueAmount || 0,
      `"${String(r.referenceNumber || '').replace(/"/g, '""')}"`
    ]);
    const csv = [headers.join(','), ...lines.map((l) => l.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `expenses_${formatExpenseIsoDate(new Date())}.csv`;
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
          {onOpenCategories && (
            <button
              type="button"
              onClick={onOpenCategories}
              className="px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 flex items-center gap-1.5 cursor-pointer"
            >
              <LuTag className="w-[18px] h-[18px]" /> {t('Categories')}
            </button>
          )}
          {onOpenReports && (
            <button
              type="button"
              onClick={onOpenReports}
              className="px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 flex items-center gap-1.5 cursor-pointer"
            >
              <LuChartColumn className="w-[18px] h-[18px]" /> {t('Reports')}
            </button>
          )}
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
              setEditingExpense(null);
              setModalOpen(true);
            }}
            className="px-3.5 py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800 flex items-center gap-1.5 cursor-pointer"
          >
            <LuPlus className="w-[18px] h-[18px]" /> {t('Add Expense')}
          </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Filtered Spend')}</div>
          <div className="text-lg font-bold text-gray-900 mt-1">
            ₹{report.summary.totalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] text-gray-400 mt-0.5">{t('{{count}} vouchers', { count: report.summary.totalCount })}</div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Paid Out')}</div>
          <div className="text-lg font-bold text-emerald-700 mt-1">
            ₹{report.summary.paidAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] text-gray-400 mt-0.5">{t('Avg ₹{{amount}} / entry', { amount: report.summary.averageExpense.toLocaleString('en-IN', { maximumFractionDigits: 0 }) })}</div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Pending / Unpaid')}</div>
          <div className="text-lg font-bold text-rose-700 mt-1">
            ₹{report.summary.pendingAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] text-gray-400 mt-0.5">{t('GST Credit')}: ₹{report.summary.gstAmount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Top Category')}</div>
          <div className="text-sm font-bold text-gray-900 mt-1 truncate">{report.summary.topCategoryName}</div>
          <div className="text-[11px] text-gray-500 mt-0.5">
            ₹{report.summary.topCategoryAmount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-3.5 grid grid-cols-1 md:grid-cols-6 gap-2.5">
        <div className="md:col-span-2 relative">
          <LuSearch className="w-[18px] h-[18px] text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder={t('Search voucher #, title, category, payee, ref...')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-8 pr-3 py-2 rounded-lg border border-gray-200 text-xs focus:outline-none"
          />
        </div>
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
          selected={modeFilters}
          onChange={setModeFilters}
          options={EXPENSE_PAYMENT_MODES.map((m) => ({ value: m, label: t(m) }))}
        />
        <MultiSelectFilter
          label={t('Status')}
          allLabel={t('All Status')}
          selected={statusFilters}
          onChange={setStatusFilters}
          options={[
            { value: 'PAID', label: t('Paid') },
            { value: 'PENDING', label: t('Pending') },
            { value: 'PARTIAL', label: t('Partial') }
          ]}
        />
        <select
          value={range}
          onChange={(e) => setRange(e.target.value)}
          className="px-2.5 py-2 rounded-lg border border-gray-200 text-xs bg-white focus:outline-none"
        >
          <option value="all">{t('All Time')}</option>
          <option value="today">{t('Today')}</option>
          <option value="yesterday">{t('Yesterday')}</option>
          <option value="7days">{t('Last 7 Days')}</option>
          <option value="this_month">{t('This Month')}</option>
          <option value="last_month">{t('Last Month')}</option>
          <option value="custom">{t('Custom Range')}</option>
        </select>

        {range === 'custom' && (
          <div className="md:col-span-6 flex flex-wrap items-center gap-2 pt-1">
            <input
              type="date"
              value={customStartDate}
              onChange={(e) => setCustomStartDate(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs"
            />
            <span className="text-xs text-gray-400">{t('to')}</span>
            <input
              type="date"
              value={customEndDate}
              onChange={(e) => setCustomEndDate(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs"
            />
          </div>
        )}
      </div>

      {/* Expense Table */}
      <div className="bg-white rounded-2xl border border-gray-200/80 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-gray-500 font-semibold">
                <th className="py-2.5 px-3.5">{t('Date & Voucher')}</th>
                <th className="py-2.5 px-3.5">{t('Title & Notes')}</th>
                <th className="py-2.5 px-3.5">{t('Category')}</th>
                <th className="py-2.5 px-3.5">{t('Payee / Mode')}</th>
                <th className="py-2.5 px-3.5">{t('Status')}</th>
                <th className="py-2.5 px-3.5 text-right">{t('Amount')}</th>
                <th className="py-2.5 px-3.5 text-right">{t('Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {pagedRows.map((exp) => {
                const status = exp.paymentStatus || 'PAID';
                const total = Number(exp.totalAmount ?? exp.amount) || 0;
                const due = Number(exp.dueAmount) || 0;
                return (
                  <tr key={exp.id || exp._id} className="hover:bg-gray-50/70">
                    <td className="py-2.5 px-3.5 whitespace-nowrap">
                      <div className="font-mono font-bold text-gray-900">{exp.expenseNumber}</div>
                      <div className="text-[11px] text-gray-500">
                        {formatExpenseIsoDate(exp.date || exp.createdAt)}
                      </div>
                    </td>
                    <td className="py-2.5 px-3.5 max-w-xs">
                      <div className="font-semibold text-gray-900 flex items-center gap-1.5">
                        <span className="truncate">{exp.title}</span>
                        {exp.isRecurringGenerated && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                            {t('AUTO')}
                          </span>
                        )}
                      </div>
                      {(exp.notes || exp.referenceNumber) && (
                        <div className="text-[11px] text-gray-400 truncate">
                          {exp.referenceNumber ? `${t('Ref')}: ${exp.referenceNumber} ` : ''}
                          {exp.notes}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3.5 whitespace-nowrap">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-gray-100 text-gray-700 border border-gray-200">
                        {t(exp.categoryName || 'General')}
                      </span>
                    </td>
                    <td className="py-2.5 px-3.5">
                      <div className="text-gray-800 font-medium">{exp.vendorName || t('Direct')}</div>
                      <div className="text-[11px] text-gray-400">{t(exp.paymentMode || 'Cash')}</div>
                    </td>
                    <td className="py-2.5 px-3.5 whitespace-nowrap">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          status === 'PAID'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : status === 'PARTIAL'
                            ? 'bg-amber-50 text-amber-700 border border-amber-200'
                            : 'bg-rose-50 text-rose-700 border border-rose-200'
                        }`}
                      >
                        {t(status)}
                        {due > 0.01 ? ` (₹${due.toLocaleString('en-IN', { maximumFractionDigits: 0 })})` : ''}
                      </span>
                    </td>
                    <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                      <div className="font-bold text-gray-900">
                        ₹{total.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </div>
                      {Number(exp.gstAmount) > 0 && (
                        <div className="text-[10px] text-gray-400">
                          {t('incl. ₹{{amount}} GST', { amount: Number(exp.gstAmount).toLocaleString('en-IN') })}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {status !== 'PAID' && (
                          <button
                            type="button"
                            onClick={() => handleMarkPaid(exp)}
                            className="px-2 py-1 rounded-md bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-[11px] font-semibold cursor-pointer"
                          >
                            {t('Mark Paid')}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingExpense(exp);
                            setModalOpen(true);
                          }}
                          title={t('Edit expense')}
                          className="p-1.5 rounded-md text-gray-500 hover:text-gray-900 hover:bg-gray-100 cursor-pointer"
                        >
                          <LuPenLine className="w-[18px] h-[18px]" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDuplicate(exp)}
                          title={t('Duplicate for today')}
                          className="p-1.5 rounded-md text-gray-500 hover:text-gray-900 hover:bg-gray-100 cursor-pointer"
                        >
                          <LuCopy className="w-[18px] h-[18px]" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingExpense(exp)}
                          title={t('Delete expense')}
                          className="p-1.5 rounded-md text-rose-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                        >
                          <LuTrash2 className="w-[18px] h-[18px]" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {pagedRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-gray-400 text-xs">
                    {t('No expenses matched your filters. Click {{action}} to log your first voucher.', {
                      action: t('Add Expense'),
                    })}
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
          itemLabel="expenses"
        />
      </div>

      <ExpenseFormModal
        isOpen={modalOpen}
        editingExpense={editingExpense}
        categories={categories}
        suppliers={suppliers}
        financialAccounts={financialAccounts}
        token={token}
        onClose={() => {
          setModalOpen(false);
          setEditingExpense(null);
        }}
        onSaved={(_saved, isEdit) => {
          showToast('success', isEdit ? t('Expense updated.') : t('Expense added.'));
        }}
        onError={(msg) => showToast('error', msg)}
      />

      {deletingExpense && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-xl w-full max-w-md p-5 space-y-4">
            <h3 className="text-sm font-bold text-gray-900">{t('Delete Expense Voucher?')}</h3>
            <p className="text-xs text-gray-600">
              {t('Permanently remove {{number}} ({{title}}) of ₹{{amount}}?', {
                number: deletingExpense.expenseNumber,
                title: deletingExpense.title,
                amount: Number(deletingExpense.totalAmount ?? deletingExpense.amount).toLocaleString('en-IN'),
              })}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingExpense(null)}
                className="px-3.5 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-700 cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleDelete}
                className="px-3.5 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
              >
                {isDeleting ? t('Deleting...') : t('Delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
