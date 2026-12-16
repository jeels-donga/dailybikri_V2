import React, { useMemo, useState } from 'react';
import {
  LuPlus,
  LuPlay,
  LuPause,
  LuPenLine,
  LuTrash2,
  LuX,
  LuCircleCheckBig,
  LuTriangleAlert,
  LuZap,
  LuSearch
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
import { matchesMultiFilter, toggleMultiFilterValue } from '../../shared/filterUtils';
import MultiSelectFilter from './common/MultiSelectFilter';
import { usePageHeader } from '../utils/pageHeader';
import {
  EXPENSE_FREQUENCIES,
  EXPENSE_PAYMENT_MODES,
  computeExpenseBreakdown,
  estimateMonthlyRecurringExpense,
  formatExpenseIsoDate
} from '../../shared/expenseAutomation';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { apiClient, getApiData } from '../utils/apiClient';

const EMPTY_FORM = {
  templateName: '',
  title: '',
  categoryId: '',
  categoryName: 'Rent & Lease',
  vendorName: '',
  amount: '',
  gstRate: '0',
  isTaxInclusive: false,
  paymentMode: 'Bank Transfer',
  autoMarkPaid: true,
  frequency: 'monthly',
  intervalCount: '1',
  nextRunDate: formatExpenseIsoDate(new Date()),
  endDate: '',
  maxOccurrences: '',
  status: 'ACTIVE',
  notes: ''
};

export default function RecurringExpensesScreen({
  recurringExpenses = [],
  categories = [],
  suppliers = [],
  token,
  onRefresh
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  usePageHeader('Recurring Expenses', 'Automate fixed store rent, internet bills, EMI, AMC & payroll schedules');
  const [search, setSearch] = useState('');
  const [statusFilters, setStatusFilters] = useState([]);
  const [categoryFilters, setCategoryFilters] = useState([]);
  const [frequencyFilters, setFrequencyFilters] = useState([]);
  const [dueOnly, setDueOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [runningDue, setRunningDue] = useState(false);
  const [deletingSchedule, setDeletingSchedule] = useState(null);
  const [toast, setToast] = useState(null);

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const summary = useMemo(
    () => estimateMonthlyRecurringExpense(recurringExpenses),
    [recurringExpenses]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const nowTs = Date.now();
    return (recurringExpenses || []).filter((r) => {
      if (!matchesMultiFilter(statusFilters, r.status || 'ACTIVE')) return false;
      if (categoryFilters.length > 0) {
        const catMatch = matchesMultiFilter(categoryFilters, String(r.categoryId || '')) ||
          matchesMultiFilter(categoryFilters, String(r.categoryName || ''));
        if (!catMatch) return false;
      }
      if (!matchesMultiFilter(frequencyFilters, r.frequency || 'monthly')) return false;
      if (dueOnly) {
        const isDue = r.status === 'ACTIVE' && new Date(r.nextRunDate || 0).getTime() <= nowTs;
        if (!isDue) return false;
      }
      if (!q) return true;
      return (
        (r.templateName || '').toLowerCase().includes(q) ||
        (r.title || '').toLowerCase().includes(q) ||
        (r.vendorName || '').toLowerCase().includes(q) ||
        (r.categoryName || '').toLowerCase().includes(q)
      );
    });
  }, [recurringExpenses, search, statusFilters, categoryFilters, frequencyFilters, dueOnly]);

  const { slice: pagedRows, totalItems, totalPages, safePage } = useMemo(
    () => paginate(filtered, page, pageSize),
    [filtered, page, pageSize]
  );

  const openAdd = () => {
    const firstCat = (categories || [])[0];
    setEditingSchedule(null);
    setForm({
      ...EMPTY_FORM,
      categoryId: firstCat ? String(firstCat.id || firstCat._id || '') : '',
      categoryName: firstCat?.name || 'Rent & Lease'
    });
    setModalOpen(true);
  };

  const openEdit = (sch) => {
    setEditingSchedule(sch);
    setForm({
      templateName: sch.templateName || '',
      title: sch.title || '',
      categoryId: sch.categoryId || '',
      categoryName: sch.categoryName || 'General',
      vendorName: sch.vendorName || '',
      amount: String(sch.amount || ''),
      gstRate: String(sch.gstRate || 0),
      isTaxInclusive: Boolean(sch.isTaxInclusive),
      paymentMode: sch.paymentMode || 'Bank Transfer',
      autoMarkPaid: sch.autoMarkPaid !== false,
      frequency: sch.frequency || 'monthly',
      intervalCount: String(sch.intervalCount || 1),
      nextRunDate: formatExpenseIsoDate(sch.nextRunDate || new Date()),
      endDate: sch.endDate ? formatExpenseIsoDate(sch.endDate) : '',
      maxOccurrences: sch.maxOccurrences ? String(sch.maxOccurrences) : '',
      status: sch.status || 'ACTIVE',
      notes: sch.notes || ''
    });
    setModalOpen(true);
  };

  const previewBreakdown = useMemo(
    () =>
      computeExpenseBreakdown({
        amount: form.amount,
        gstRate: form.gstRate,
        isTaxInclusive: form.isTaxInclusive
      }),
    [form.amount, form.gstRate, form.isTaxInclusive]
  );

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.templateName.trim() || previewBreakdown.totalAmount <= 0) {
      showToast('error', t('Template name and valid positive amount are required.'));
      return;
    }
    if (editingSchedule && isOptimisticRecord(editingSchedule)) {
      showToast('error', t('Could not save recurring schedule.'));
      return;
    }

    const editingTarget = editingSchedule;
    const id = editingTarget ? getEntityId(editingTarget) : '';
    const isEdit = Boolean(id);
    const payload = {
      templateName: form.templateName.trim(),
      title: (form.title || form.templateName).trim(),
      categoryId: form.categoryId,
      categoryName: form.categoryName,
      vendorName: form.vendorName.trim(),
      amount: Number(form.amount) || 0,
      gstRate: Number(form.gstRate) || 0,
      isTaxInclusive: Boolean(form.isTaxInclusive),
      paymentMode: form.paymentMode,
      autoMarkPaid: Boolean(form.autoMarkPaid),
      frequency: form.frequency,
      intervalCount: Math.max(1, Number(form.intervalCount) || 1),
      nextRunDate: form.nextRunDate,
      endDate: form.endDate || undefined,
      maxOccurrences: form.maxOccurrences ? Number(form.maxOccurrences) : undefined,
      status: form.status,
      notes: form.notes.trim()
    };
    const tempSch = isEdit
      ? {
          ...editingTarget,
          ...payload,
          id,
          _id: editingTarget._id || id,
          netAmount: previewBreakdown.netAmount,
          taxAmount: previewBreakdown.taxAmount,
          totalAmount: previewBreakdown.totalAmount,
          updatedAt: new Date().toISOString()
        }
      : {
          ...payload,
          id: createOptimisticId('recexp'),
          netAmount: previewBreakdown.netAmount,
          taxAmount: previewBreakdown.taxAmount,
          totalAmount: previewBreakdown.totalAmount,
          totalGeneratedCount: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };

    setModalOpen(false);
    setSaving(false);
    showToast('success', isEdit ? t('Recurring schedule updated.') : t('Recurring expense created.'));

    void runOptimisticDomain({
      actions: [
        isEdit
          ? {
              type: 'update',
              domain: 'recurringExpenses',
              targetId: id,
              patch: tempSch,
              resolveServerItem: (d) => d?.schedule
            }
          : {
              type: 'create',
              domain: 'recurringExpenses',
              tempItem: tempSch,
              resolveServerItem: (d) => d?.schedule
            }
      ],
      request: async () => {
        const url = isEdit ? `/api/recurring-expenses/${id}` : '/api/recurring-expenses';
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
      errorMessage: t('Could not save recurring schedule.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Could not save recurring schedule.'));
      }
    });
  };

  const handleToggleStatus = async (sch) => {
    const id = getEntityId(sch);
    if (!id || isOptimisticRecord(sch)) {
      showToast('error', t('Failed to update schedule.'));
      return;
    }
    const nextStatus = sch.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    showToast('success', nextStatus === 'ACTIVE' ? t('Schedule resumed.') : t('Schedule paused.'));

    void runOptimisticDomain({
      actions: [
        {
          type: 'update',
          domain: 'recurringExpenses',
          targetId: id,
          patch: { status: nextStatus },
          resolveServerItem: (d) => d?.schedule
        }
      ],
      request: async () => {
        const res = await apiClient.put(
          `/api/recurring-expenses/${id}`,
          { status: nextStatus },
          {
            headers: { Authorization: `Bearer ${token}` },
            silent: true
          }
        );
        return { res, data: getApiData(res) };
      },
      scope: 'expenses',
      errorMessage: t('Failed to update schedule.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Failed to update schedule.'));
      }
    });
  };

  const handleGenerateNow = async (sch) => {
    const id = getEntityId(sch);
    if (!id || isOptimisticRecord(sch)) {
      showToast('error', t('Could not generate expense.'));
      return;
    }
    const genTotal = Number(sch.totalAmount ?? sch.amount) || 0;
    const tempExpense = {
      id: createOptimisticId('exp'),
      expenseNumber: 'EXP-PENDING',
      title: sch.title || sch.templateName || 'Recurring Expense',
      categoryId: sch.categoryId || '',
      categoryName: sch.categoryName || 'General',
      vendorName: sch.vendorName || '',
      date: formatExpenseIsoDate(new Date()),
      amount: Number(sch.amount) || genTotal,
      gstRate: Number(sch.gstRate) || 0,
      isTaxInclusive: Boolean(sch.isTaxInclusive),
      netAmount: Number(sch.netAmount) || Number(sch.amount) || genTotal,
      taxAmount: Number(sch.taxAmount) || 0,
      totalAmount: genTotal,
      paymentMode: sch.paymentMode || 'Bank Transfer',
      paymentStatus: sch.autoMarkPaid !== false ? 'PAID' : 'UNPAID',
      paidAmount: sch.autoMarkPaid !== false ? genTotal : 0,
      dueAmount: sch.autoMarkPaid !== false ? 0 : genTotal,
      createdAt: new Date().toISOString()
    };

    showToast('success', t('Expense generated.'));

    void runOptimisticDomain({
      actions: [
        {
          type: 'create',
          domain: 'expenses',
          tempItem: tempExpense,
          resolveServerItem: (d) => d?.expense
        },
        {
          type: 'update',
          domain: 'recurringExpenses',
          targetId: id,
          patch: {
            totalGeneratedCount: (Number(sch.totalGeneratedCount) || 0) + 1,
            lastRunDate: formatExpenseIsoDate(new Date())
          },
          resolveServerItem: (d) => d?.schedule
        }
      ],
      request: async () => {
        const res = await apiClient.post(
          `/api/recurring-expenses/${id}/generate`,
          { advanceSchedule: true },
          {
            headers: { Authorization: `Bearer ${token}` },
            silent: true
          }
        );
        return { res, data: getApiData(res) };
      },
      scope: 'expenses',
      errorMessage: t('Could not generate expense.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Could not generate expense.'));
      }
    });
  };

  const handleRunDue = async () => {
    setRunningDue(true);
    try {
      const res = await apiClient.post('/api/recurring-expenses/run-due', undefined, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = getApiData(res);
      if (res.ok && data.success) {
        showToast('success', t('Posted {{count}} due recurring expense(s).', { count: data.count || 0 }));
        onRefresh?.();
      } else {
        showToast('error', data.message || t('Could not run due schedules.'));
      }
    } catch {
      showToast('error', t('Network error.'));
    } finally {
      setRunningDue(false);
    }
  };

  const handleDelete = async () => {
    if (!deletingSchedule) return;
    try {
      const res = await apiClient.delete(`/api/recurring-expenses/${deletingSchedule.id || deletingSchedule._id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        showToast('success', t('Recurring schedule removed.'));
        setDeletingSchedule(null);
        onRefresh?.();
      }
    } catch {
      showToast('error', t('Network error.'));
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
            disabled={runningDue}
            onClick={handleRunDue}
            className="px-3 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 text-xs font-semibold hover:bg-amber-100 flex items-center gap-1.5 cursor-pointer"
          >
            <LuZap className="w-[18px] h-[18px]" /> {runningDue ? t('Posting...') : t('Run Due ({{count}})', { count: summary.dueNowCount })}
          </button>
          <button
            type="button"
            onClick={openAdd}
            className="px-3.5 py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800 flex items-center gap-1.5 cursor-pointer"
          >
            <LuPlus className="w-[18px] h-[18px]" /> {t('New Schedule')}
          </button>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Active Schedules')}</div>
          <div className="text-lg font-bold text-gray-900 mt-1">{summary.activeCount}</div>
          <div className="text-[11px] text-gray-400 mt-0.5">{t('{{count}} paused', { count: summary.pausedCount })}</div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Monthly Commitment')}</div>
          <div className="text-lg font-bold text-indigo-700 mt-1">
            ₹{summary.monthlyCommitment.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
          <div className="text-[11px] text-gray-400 mt-0.5">{t('Est. normalized/month')}</div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Annual Run Rate')}</div>
          <div className="text-lg font-bold text-gray-900 mt-1">
            ₹{summary.yearlyProjection.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
          <div className="text-[11px] text-gray-400 mt-0.5">{t('Projected 12-mo cost')}</div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Due Right Now')}</div>
          <div className="text-lg font-bold text-amber-700 mt-1">{summary.dueNowCount}</div>
          <div className="text-[11px] text-gray-400 mt-0.5">{t('Ready to post')}</div>
        </div>
      </div>

      {/* Search & Multi-Select Filters */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <LuSearch className="w-[18px] h-[18px] text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder={t('Search schedule, payee, category...')}
              className="w-full pl-8 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                setStatusFilters([]);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                statusFilters.length === 0
                  ? 'bg-gray-900 text-white border-gray-900'
                  : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
              }`}
            >
              {t('ALL')}
            </button>
            {['ACTIVE', 'PAUSED', 'COMPLETED'].map((st) => {
              const active = statusFilters.includes(st);
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setStatusFilters((prev) => toggleMultiFilterValue(prev, st));
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                    active
                      ? 'bg-gray-900 text-white border-gray-900'
                      : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                  }`}
                >
                  {t(st)}
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-100">
          <MultiSelectFilter
            label={t('Category')}
            allLabel={t('All Categories')}
            searchable
            selected={categoryFilters}
            onChange={(vals) => { setCategoryFilters(vals); setPage(1); }}
            options={(categories || []).map((c) => ({
              value: String(c.id || c._id || c.name),
              label: c.name
            }))}
          />
          <MultiSelectFilter
            label={t('Frequency')}
            allLabel={t('All Frequencies')}
            selected={frequencyFilters}
            onChange={(vals) => { setFrequencyFilters(vals); setPage(1); }}
            options={EXPENSE_FREQUENCIES.map((f) => ({
              value: f.value || f.id || f,
              label: t(f.label || f)
            }))}
          />
          <button
            type="button"
            onClick={() => { setDueOnly((v) => !v); setPage(1); }}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
              dueOnly ? 'bg-amber-600 text-white border-amber-600' : 'bg-gray-50 text-gray-600 border-gray-200'
            }`}
          >
            {t('Due Right Now')}
          </button>
          {(search || statusFilters.length > 0 || categoryFilters.length > 0 || frequencyFilters.length > 0 || dueOnly) && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setStatusFilters([]);
                setCategoryFilters([]);
                setFrequencyFilters([]);
                setDueOnly(false);
                setPage(1);
              }}
              className="px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 rounded-lg border border-rose-200 cursor-pointer ml-auto"
            >
              {t('Clear Filters')}
            </button>
          )}
        </div>
      </div>

      {/* Schedules Table & Mobile Cards */}
      <div className="bg-white rounded-2xl border border-gray-200/80 overflow-hidden">
        <div className="md:hidden divide-y divide-gray-100 text-xs">
          {pagedRows.length === 0 ? (
            <p className="py-10 text-center text-gray-400">{t('No recurring expense schedules found.')}</p>
          ) : (
            pagedRows.map((sch) => {
              const isDue = sch.status === 'ACTIVE' && new Date(sch.nextRunDate || 0) <= new Date();
              return (
                <div key={sch.id || sch._id} className="p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-gray-900">{sch.templateName}</span>
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            sch.status === 'ACTIVE'
                              ? 'bg-emerald-50 text-emerald-700'
                              : sch.status === 'PAUSED'
                              ? 'bg-amber-50 text-amber-700'
                              : 'bg-gray-100 text-gray-600'
                          }`}
                        >
                          {t(sch.status)}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-500 mt-0.5">
                        {t(sch.categoryName)} • {t(sch.paymentMode)}{sch.vendorName ? ` • ${sch.vendorName}` : ''}
                      </p>
                      <p className="text-[11px] text-gray-500 capitalize">
                        {sch.intervalCount > 1
                          ? t('Every {{count}} {{freq}}', { count: sch.intervalCount, freq: t(sch.frequency) })
                          : t('Every {{freq}}', { freq: t(sch.frequency) })} • {t('Next:')}{' '}
                        <span className={isDue ? 'font-bold text-amber-700' : 'text-gray-700'}>
                          {formatExpenseIsoDate(sch.nextRunDate)}
                        </span>
                        {isDue ? t('(Due Now)') : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-bold text-gray-900">
                        ₹{Number(sch.totalAmount ?? sch.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </p>
                      <p className="text-[10px] text-gray-400">{t('{{count}} posted', { count: sch.generatedCount || 0 })}</p>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-1 pt-1.5 border-t border-gray-100">
                    <button
                      type="button"
                      onClick={() => handleGenerateNow(sch)}
                      className="px-2.5 py-1 rounded-md bg-gray-900 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      {t('Post Now')}
                    </button>
                    {sch.status !== 'COMPLETED' && (
                      <button
                        type="button"
                        onClick={() => handleToggleStatus(sch)}
                        title={sch.status === 'ACTIVE' ? t('Pause') : t('Resume')}
                        className="p-1.5 rounded-md text-gray-600 hover:bg-gray-100 cursor-pointer"
                      >
                        {sch.status === 'ACTIVE' ? <LuPause className="w-[18px] h-[18px]" /> : <LuPlay className="w-[18px] h-[18px]" />}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEdit(sch)}
                      className="p-1.5 rounded-md text-gray-500 hover:bg-gray-100 cursor-pointer"
                    >
                      <LuPenLine className="w-[18px] h-[18px]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingSchedule(sch)}
                      className="p-1.5 rounded-md text-rose-500 hover:bg-rose-50 cursor-pointer"
                    >
                      <LuTrash2 className="w-[18px] h-[18px]" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-gray-500 font-semibold">
                <th className="py-2.5 px-3.5">{t('Schedule & Category')}</th>
                <th className="py-2.5 px-3.5">{t('Frequency')}</th>
                <th className="py-2.5 px-3.5">{t('Next Run')}</th>
                <th className="py-2.5 px-3.5">{t('Posted')}</th>
                <th className="py-2.5 px-3.5">{t('Status')}</th>
                <th className="py-2.5 px-3.5 text-right">{t('Amount')}</th>
                <th className="py-2.5 px-3.5 text-right">{t('Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {pagedRows.map((sch) => {
                const isDue = sch.status === 'ACTIVE' && new Date(sch.nextRunDate || 0) <= new Date();
                return (
                  <tr key={sch.id || sch._id} className="hover:bg-gray-50/70">
                    <td className="py-2.5 px-3.5">
                      <div className="font-bold text-gray-900">{sch.templateName}</div>
                      <div className="text-[11px] text-gray-500">
                        {t(sch.categoryName)} • {t(sch.paymentMode)} {sch.vendorName ? `• ${sch.vendorName}` : ''}
                      </div>
                    </td>
                    <td className="py-2.5 px-3.5 capitalize">
                      {sch.intervalCount > 1
                        ? t('Every {{count}} {{freq}}', { count: sch.intervalCount, freq: t(sch.frequency) })
                        : t('Every {{freq}}', { freq: t(sch.frequency) })}
                    </td>
                    <td className="py-2.5 px-3.5 whitespace-nowrap">
                      <div className={isDue ? 'font-bold text-amber-700' : 'text-gray-800'}>
                        {formatExpenseIsoDate(sch.nextRunDate)}
                      </div>
                      {isDue && <div className="text-[10px] font-bold text-amber-600">{t('Due Now')}</div>}
                    </td>
                    <td className="py-2.5 px-3.5">
                      <div className="font-semibold text-gray-800">{t('{{count}} times', { count: sch.generatedCount || 0 })}</div>
                      {sch.lastExpenseNumber && (
                        <div className="text-[10px] text-gray-400">{t('Last:')}{' '}{sch.lastExpenseNumber}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3.5">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          sch.status === 'ACTIVE'
                            ? 'bg-emerald-50 text-emerald-700'
                            : sch.status === 'PAUSED'
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-gray-100 text-gray-600'
                        }`}
                      >
                        {sch.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3.5 text-right font-bold text-gray-900">
                      ₹{Number(sch.totalAmount ?? sch.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleGenerateNow(sch)}
                          className="px-2 py-1 rounded-md bg-gray-900 text-white text-[11px] font-semibold hover:bg-gray-800 cursor-pointer"
                        >
                          {t('Post Now')}
                        </button>
                        {sch.status !== 'COMPLETED' && (
                          <button
                            type="button"
                            onClick={() => handleToggleStatus(sch)}
                            title={sch.status === 'ACTIVE' ? t('Pause') : t('Resume')}
                            className="p-1.5 rounded-md text-gray-600 hover:bg-gray-100 cursor-pointer"
                          >
                            {sch.status === 'ACTIVE' ? <LuPause className="w-[18px] h-[18px]" /> : <LuPlay className="w-[18px] h-[18px]" />}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEdit(sch)}
                          className="p-1.5 rounded-md text-gray-500 hover:bg-gray-100 cursor-pointer"
                        >
                          <LuPenLine className="w-[18px] h-[18px]" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingSchedule(sch)}
                          className="p-1.5 rounded-md text-rose-500 hover:bg-rose-50 cursor-pointer"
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
                    {t('No recurring expense templates configured yet.')}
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
          itemLabel="schedules"
        />
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl w-full max-w-xl max-h-[90dvh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100">
              <h3 className="text-sm font-bold text-gray-900">
                {editingSchedule ? t('Edit Recurring Expense') : t('New Recurring Expense Schedule')}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer">
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-gray-700 mb-1">{t('Schedule Name *')}</label>
                  <input
                    type="text"
                    required
                    placeholder={t('e.g. Main Shop Monthly Rent')}
                    value={form.templateName}
                    onChange={(e) => setForm((f) => ({ ...f, templateName: e.target.value, title: f.title || e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-gray-700 mb-1">{t('Generated Expense Title *')}</label>
                  <input
                    type="text"
                    required
                    placeholder={t('e.g. Monthly Shop Rent')}
                    value={form.title}
                    onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Category')}</label>
                  <select
                    value={form.categoryId || form.categoryName}
                    onChange={(e) => {
                      const cat = (categories || []).find(
                        (c) => String(c.id || c._id) === e.target.value || c.name === e.target.value
                      );
                      setForm((f) => ({
                        ...f,
                        categoryId: cat ? String(cat.id || cat._id) : '',
                        categoryName: cat ? cat.name : e.target.value
                      }));
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white"
                  >
                    {(categories || []).map((c) => (
                      <option key={c.id || c._id || c.name} value={c.id || c._id || c.name}>{t(c.name)}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Payee / Vendor')}</label>
                  <input
                    type="text"
                    placeholder={t('Landlord / Fiber Provider')}
                    value={form.vendorName}
                    onChange={(e) => setForm((f) => ({ ...f, vendorName: e.target.value }))}
                    list="expense-recurring-vendors"
                    className="w-full px-3 py-2 rounded-lg border border-gray-200"
                  />
                  <datalist id="expense-recurring-vendors">
                    {(suppliers || []).map((s) => (
                      <option key={s.id || s._id} value={s.name} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Amount (₹) *')}</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={form.amount}
                    onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('GST %')}</label>
                  <div className="flex items-center gap-2">
                    <select
                      value={form.gstRate}
                      onChange={(e) => setForm((f) => ({ ...f, gstRate: e.target.value }))}
                      className="flex-1 px-3 py-2 rounded-lg border border-gray-200 bg-white"
                    >
                      {[0, 5, 12, 18, 28].map((g) => (
                        <option key={g} value={String(g)}>{g}% {t('GST')}</option>
                      ))}
                    </select>
                    <label className="flex items-center gap-1 cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={form.isTaxInclusive}
                        onChange={(e) => setForm((f) => ({ ...f, isTaxInclusive: e.target.checked }))}
                      />
                      {t('Incl.')}
                    </label>
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Frequency')}</label>
                  <select
                    value={form.frequency}
                    onChange={(e) => setForm((f) => ({ ...f, frequency: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white"
                  >
                    {EXPENSE_FREQUENCIES.map((fr) => (
                      <option key={fr.id} value={fr.id}>{t(fr.label)}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Every N Periods')}</label>
                  <input
                    type="number"
                    min="1"
                    value={form.intervalCount}
                    onChange={(e) => setForm((f) => ({ ...f, intervalCount: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Next Run Date *')}</label>
                  <input
                    type="date"
                    required
                    value={form.nextRunDate}
                    onChange={(e) => setForm((f) => ({ ...f, nextRunDate: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Payment Mode')}</label>
                  <select
                    value={form.paymentMode}
                    onChange={(e) => setForm((f) => ({ ...f, paymentMode: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white"
                  >
                    {EXPENSE_PAYMENT_MODES.map((m) => (
                      <option key={m} value={m}>{t(m)}</option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2 flex items-center justify-between pt-1">
                  <label className="flex items-center gap-2 cursor-pointer text-gray-700">
                    <input
                      type="checkbox"
                      checked={form.autoMarkPaid}
                      onChange={(e) => setForm((f) => ({ ...f, autoMarkPaid: e.target.checked }))}
                    />
                    {t('Auto-mark generated expenses as Paid')}
                  </label>
                  <span className="font-bold text-gray-900">
                    {t('Voucher Total:')}{' '}₹{previewBreakdown.totalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </span>
                </div>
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
                  {saving ? t('Saving...') : t('Save Schedule')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deletingSchedule && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-xl w-full max-w-md p-5 space-y-4">
            <h3 className="text-sm font-bold text-gray-900">{t('Delete Recurring Schedule')}</h3>
            <p className="text-xs text-gray-600">
              {t('Remove recurring template {{name}}? Previously generated expenses will remain untouched.', { name: deletingSchedule.templateName })}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingSchedule(null)}
                className="px-3.5 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-700 cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                onClick={handleDelete}
                className="px-3.5 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 cursor-pointer"
              >
                {t('Delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
