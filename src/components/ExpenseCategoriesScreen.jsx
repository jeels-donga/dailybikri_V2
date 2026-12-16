import React, { useMemo, useState } from 'react';
import {
  LuPlus,
  LuPenLine,
  LuTrash2,
  LuX,
  LuCircleCheckBig,
  LuTriangleAlert,
  LuArrowRight,
  LuSearch
} from 'react-icons/lu';
import MultiSelectFilter from './common/MultiSelectFilter';
import { matchesMultiFilter } from '../../shared/filterUtils';
import {
  EXPENSE_CATEGORY_COLORS,
  computeExpenseCategorySummary
} from '../../shared/expenseAutomation';
import { usePageHeader } from '../utils/pageHeader';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { apiClient, getApiData } from '../utils/apiClient';

const EMPTY_CAT = {
  name: '',
  color: '#4f46e5',
  description: '',
  monthlyBudget: '',
  isTaxDeductible: true,
  status: 'ACTIVE'
};

export default function ExpenseCategoriesScreen({
  expenses = [],
  categories = [],
  token,
  onRefresh,
  onOpenCategoryExpenses
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  usePageHeader('Expense Categories & Budgets', 'Organize cost centers, tax deductibility & monthly budget caps');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCat, setEditingCat] = useState(null);
  const [form, setForm] = useState(EMPTY_CAT);
  const [saving, setSaving] = useState(false);
  const [deletingCat, setDeletingCat] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [toast, setToast] = useState(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState([]);
  const [overBudgetOnly, setOverBudgetOnly] = useState(false);
  const [taxDeductibleOnly, setTaxDeductibleOnly] = useState(false);

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const summary = useMemo(
    () => computeExpenseCategorySummary({ expenses, categories }),
    [expenses, categories]
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (summary.rows || []).filter((row) => {
      const rowStatus = row.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
      if (!matchesMultiFilter(statusFilter, rowStatus)) return false;
      if (overBudgetOnly && !(row.monthlyBudget > 0 && row.budgetUtilizationPct > 100)) return false;
      if (taxDeductibleOnly && row.isTaxDeductible === false) return false;
      if (!q) return true;
      return (
        (row.name || '').toLowerCase().includes(q) ||
        (row.description || '').toLowerCase().includes(q)
      );
    });
  }, [summary.rows, search, statusFilter, overBudgetOnly, taxDeductibleOnly]);

  const openAdd = () => {
    setEditingCat(null);
    setForm(EMPTY_CAT);
    setModalOpen(true);
  };

  const openEdit = (cat) => {
    setEditingCat(cat);
    setForm({
      name: cat.name || '',
      color: cat.color || '#4f46e5',
      description: cat.description || '',
      monthlyBudget: cat.monthlyBudget > 0 ? String(cat.monthlyBudget) : '',
      isTaxDeductible: cat.isTaxDeductible !== false,
      status: cat.status || 'ACTIVE'
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      showToast('error', t('Category name is required.'));
      return;
    }
    if (editingCat && isOptimisticRecord(editingCat)) {
      showToast('error', t('Could not save category.'));
      return;
    }

    const editingTarget = editingCat;
    const id = editingTarget ? getEntityId(editingTarget) : '';
    const isEdit = Boolean(id);
    const payload = {
      name: form.name.trim(),
      color: form.color,
      description: form.description.trim(),
      monthlyBudget: Math.max(0, Number(form.monthlyBudget) || 0),
      isTaxDeductible: Boolean(form.isTaxDeductible),
      status: form.status
    };
    const tempCat = isEdit
      ? {
          ...editingTarget,
          ...payload,
          id,
          _id: editingTarget._id || id,
          updatedAt: new Date().toISOString()
        }
      : {
          ...payload,
          id: createOptimisticId('expcat'),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };

    setModalOpen(false);
    setSaving(false);
    showToast('success', isEdit ? t('Category updated.') : t('Category created.'));

    void runOptimisticDomain({
      actions: [
        isEdit
          ? {
              type: 'update',
              domain: 'expenseCategories',
              targetId: id,
              patch: tempCat,
              resolveServerItem: (d) => d?.category
            }
          : {
              type: 'create',
              domain: 'expenseCategories',
              tempItem: tempCat,
              resolveServerItem: (d) => d?.category
            }
      ],
      request: async () => {
        const url = isEdit ? `/api/expense-categories/${id}` : '/api/expense-categories';
        const config = {
          headers: { Authorization: `Bearer ${token}` },
          silent: true
        };
        const res = isEdit
          ? await apiClient.put(url, payload, config)
          : await apiClient.post(url, payload, config);
        return { res, data: getApiData(res) };
      },
      scope: 'expenses',
      errorMessage: t('Could not save category.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Could not save category.'));
      }
    });
  };

  const handleDelete = async () => {
    if (!deletingCat) return;
    setDeleting(true);
    try {
      const res = await apiClient.delete(`/api/expense-categories/${deletingCat.id || deletingCat._id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = getApiData(res);
      if (res.ok && data.success) {
        showToast('success', t('Category deleted.'));
        setDeletingCat(null);
        onRefresh?.();
      } else {
        showToast('error', data.message || t('Delete failed.'));
      }
    } catch {
      showToast('error', t('Network error.'));
    } finally {
      setDeleting(false);
    }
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
          <button
            type="button"
            onClick={openAdd}
            className="px-3.5 py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800 flex items-center gap-1.5 cursor-pointer"
          >
            <LuPlus className="w-[18px] h-[18px]" /> {t('Add Category')}
          </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Active Categories')}</div>
          <div className="text-lg font-bold text-gray-900 mt-1">{summary.summary.activeCategories}</div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Monthly Budget Cap')}</div>
          <div className="text-lg font-bold text-gray-900 mt-1">
            ₹{summary.summary.totalBudget.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('This Month Spend')}</div>
          <div className="text-lg font-bold text-indigo-700 mt-1">
            ₹{summary.summary.currentMonthSpend.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Over Budget Alerts')}</div>
          <div className="text-lg font-bold text-rose-700 mt-1">{summary.summary.overBudgetCount}</div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-3 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <LuSearch className="w-[16px] h-[16px] text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('Search category name or description...')}
            className="w-full pl-8 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs focus:outline-hidden focus:bg-white focus:border-gray-900"
          />
        </div>
        <MultiSelectFilter
          label="Status"
          allLabel="All Status"
          options={[
            { value: 'ACTIVE', label: 'ACTIVE' },
            { value: 'INACTIVE', label: 'INACTIVE' }
          ]}
          selected={statusFilter}
          onChange={setStatusFilter}
        />
        <button
          type="button"
          onClick={() => setOverBudgetOnly((v) => !v)}
          className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
            overBudgetOnly ? 'bg-rose-600 text-white border-rose-600' : 'bg-gray-50 text-gray-700 border-gray-200'
          }`}
        >
          {t('Over Budget')}
        </button>
        <button
          type="button"
          onClick={() => setTaxDeductibleOnly((v) => !v)}
          className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
            taxDeductibleOnly ? 'bg-gray-900 text-white border-gray-900' : 'bg-gray-50 text-gray-700 border-gray-200'
          }`}
        >
          {t('Tax-Deductible')}
        </button>
      </div>

      {filteredRows.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-200/80 p-10 text-center text-xs text-gray-400">
          {t('No matching expense categories found.')}
        </div>
      ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
        {filteredRows.map((row) => {
          const matchedOriginal = (categories || []).find(
            (c) => String(c.id || c._id) === String(row.id) || c.name === row.name
          );
          const pctWidth = row.monthlyBudget > 0 ? Math.min(100, row.budgetUtilizationPct) : 0;

          return (
            <div key={row.id || row.name} className="bg-white rounded-2xl border border-gray-200/80 p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/10"
                    style={{ backgroundColor: row.color || '#4f46e5' }}
                  />
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-gray-900 truncate">{row.name}</h3>
                    <p className="text-[11px] text-gray-500 truncate">{row.description || 'Store expense category'}</p>
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    row.status === 'INACTIVE'
                      ? 'bg-gray-100 text-gray-500'
                      : 'bg-emerald-50 text-emerald-700'
                  }`}
                >
                  {row.status === 'INACTIVE' ? t('INACTIVE') : t('ACTIVE')}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 bg-gray-50 rounded-xl p-2.5 text-xs">
                <div>
                  <div className="text-[10px] text-gray-500">{t('This Month')}</div>
                  <div className="font-bold text-gray-900">
                    ₹{row.currentMonthAmount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-gray-500">{t('All-Time ({{count}})', { count: row.periodCount })}</div>
                  <div className="font-bold text-gray-900">
                    ₹{row.periodAmount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                  </div>
                </div>
              </div>

              {row.monthlyBudget > 0 ? (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-gray-500">{t('Budget')}: ₹{row.monthlyBudget.toLocaleString('en-IN')}</span>
                    <span className={row.isOverBudget ? 'font-bold text-rose-600' : 'font-semibold text-gray-700'}>
                      {t('{{pct}}% used', { pct: row.budgetUtilizationPct })}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${row.isOverBudget ? 'bg-rose-500' : 'bg-emerald-500'}`}
                      style={{ width: `${pctWidth}%` }}
                    />
                  </div>
                </div>
              ) : (
                <div className="text-[11px] text-gray-400">
                  {row.isTaxDeductible ? t('Tax-deductible business head') : t('Non-deductible expense')} • {t('No budget cap')}
                </div>
              )}

              <div className="flex items-center justify-between pt-1 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => onOpenCategoryExpenses?.(matchedOriginal || row)}
                  className="text-xs font-semibold text-gray-700 hover:text-gray-950 flex items-center gap-1 cursor-pointer"
                >
                  {t('View Vouchers')} <LuArrowRight className="w-[18px] h-[18px]" />
                </button>
                {matchedOriginal && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(matchedOriginal)}
                      className="p-1.5 rounded-md text-gray-500 hover:text-gray-900 hover:bg-gray-100 cursor-pointer"
                      title={t('Edit')}
                    >
                      <LuPenLine className="w-[18px] h-[18px]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingCat(matchedOriginal)}
                      className="p-1.5 rounded-md text-rose-500 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                      title={t('Delete')}
                    >
                      <LuTrash2 className="w-[18px] h-[18px]" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100">
              <h3 className="text-sm font-bold text-gray-900">
                {editingCat ? t('Edit Expense Category') : t('Add Expense Category')}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer">
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Category Name *')}</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder={t('e.g. Fuel & Travel')}
                  className="w-full px-3 py-2 rounded-lg border border-gray-200 focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Monthly Budget (₹)')}</label>
                <input
                  type="number"
                  min="0"
                  placeholder={t('0 = No Budget Limit')}
                  value={form.monthlyBudget}
                  onChange={(e) => setForm((f) => ({ ...f, monthlyBudget: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-gray-200 focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1.5">{t('Tag Color')}</label>
                <div className="flex flex-wrap gap-2">
                  {EXPENSE_CATEGORY_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, color: hex }))}
                      className={`w-6 h-6 rounded-full cursor-pointer border-2 ${
                        form.color === hex ? 'border-gray-900 scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Description')}</label>
                <input
                  type="text"
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder={t('What goes under this head?')}
                  className="w-full px-3 py-2 rounded-lg border border-gray-200 focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-2 text-gray-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isTaxDeductible}
                    onChange={(e) => setForm((f) => ({ ...f, isTaxDeductible: e.target.checked }))}
                  />
                  {t('Tax-Deductible Expense')}
                </label>
                <select
                  value={form.status}
                  onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                  className="px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white"
                >
                  <option value="ACTIVE">{t('Active')}</option>
                  <option value="INACTIVE">{t('Inactive')}</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-gray-200 font-semibold text-gray-700 cursor-pointer"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-gray-900 text-white font-semibold hover:bg-gray-800 disabled:opacity-60 cursor-pointer"
                >
                  {saving ? t('Saving...') : t('Save Category')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deletingCat && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-xl w-full max-w-md p-5 space-y-4">
            <h3 className="text-sm font-bold text-gray-900">{t('Delete Category')}</h3>
            <p className="text-xs text-gray-600">
              {t('Delete {{name}}? Existing expenses keep their category label.', { name: deletingCat.name })}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingCat(null)}
                className="px-3.5 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-700 cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDelete}
                className="px-3.5 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
              >
                {deleting ? t('Deleting...') : t('Delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
