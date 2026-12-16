import React, { useEffect, useMemo, useState } from 'react';
import { fetchAllPages } from '../utils/fetchAllPages';
import {
  LuCalendar,
  LuCircleCheck,
  LuClock,
  LuPenLine,
  LuLoaderCircle,
  LuPause,
  LuPlay,
  LuPlus,
  LuRepeat,
  LuSearch,
  LuTrash2,
  LuX,
  LuZap
} from 'react-icons/lu';
import MultiSelectFilter from './common/MultiSelectFilter';
import { matchesMultiFilter } from '../../shared/filterUtils';
import {
  PAYMENT_TERM_OPTIONS,
  RECURRING_FREQUENCIES,
  estimateMonthlyRecurringRevenue,
  formatDisplayDateIN,
  isRegisteredCustomerId,
  sanitizeCustomerName
} from '../../shared/invoiceAutomation';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { Skeleton } from './common/Skeleton';
import { RecurringInvoicesSkeleton } from './common/ScreenSkeletons';
import { apiClient, getApiData } from '../utils/apiClient';

export default function RecurringInvoicesPanel({
  products = [],
  customers = [],
  token,
  onInvoiceGenerated,
  onToast
}) {
  const { t } = useTranslation();
  const { runOptimisticLocal } = useOptimistic();
  const [schedules, setSchedules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [runningDue, setRunningDue] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState([]);
  const [frequencyFilter, setFrequencyFilter] = useState([]);
  const [dueOnly, setDueOnly] = useState(false);

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState(null);
  const [saving, setSaving] = useState(false);

  const [templateName, setTemplateName] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [frequency, setFrequency] = useState('monthly');
  const [intervalCount, setIntervalCount] = useState('1');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [paymentTerm, setPaymentTerm] = useState('Net 15 Days');
  const [defaultPaymentMode, setDefaultPaymentMode] = useState('Udhaar');
  const [autoMarkPaid, setAutoMarkPaid] = useState(false);
  const [autoSendReminder, setAutoSendReminder] = useState(true);
  const [isInterState, setIsInterState] = useState(false);
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState([
    { id: '', name: '', hsnCode: '', quantity: 1, price: 0, gstRate: 18, isTaxInclusive: false }
  ]);

  const authHeaders = () => {
    const authToken = token || localStorage.getItem('ezo_token');
    return {
      'Content-Type': 'application/json',
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
    };
  };

  const loadSchedules = async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const { ok, data } = await fetchAllPages('/api/recurring-invoices', 'schedules', {
        headers: authHeaders(),
        silent
      });
      if (ok && data.success) {
        setSchedules(data.schedules || []);
      }
    } catch {
      onToast?.('error', t('Failed to load recurring schedules'));
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    loadSchedules();
  }, []);

  const mrrStats = useMemo(() => estimateMonthlyRecurringRevenue(schedules), [schedules]);

  const totalGeneratedCount = useMemo(
    () => schedules.reduce((sum, s) => sum + (Number(s.generatedCount) || 0), 0),
    [schedules]
  );

  const filteredSchedules = useMemo(() => {
    const q = search.trim().toLowerCase();
    const nowMs = Date.now();
    return (schedules || []).filter((s) => {
      if (!matchesMultiFilter(statusFilter, s.status)) return false;
      if (!matchesMultiFilter(frequencyFilter, s.frequency)) return false;
      const isDueNow = s.status === 'ACTIVE' && new Date(s.nextRunDate).getTime() <= nowMs;
      if (dueOnly && !isDueNow) return false;
      if (!q) return true;
      return (
        (s.templateName || '').toLowerCase().includes(q) ||
        (s.customer?.name || '').toLowerCase().includes(q) ||
        (s.customer?.phone || '').toLowerCase().includes(q) ||
        (s.notes || '').toLowerCase().includes(q)
      );
    });
  }, [schedules, search, statusFilter, frequencyFilter, dueOnly]);

  const openCreateModal = () => {
    setEditingSchedule(null);
    setTemplateName('');
    setCustomerId(customers[0]?.id || customers[0]?._id || '');
    setFrequency('monthly');
    setIntervalCount('1');
    setStartDate(new Date().toISOString().slice(0, 10));
    setPaymentTerm('Net 15 Days');
    setDefaultPaymentMode('Udhaar');
    setAutoMarkPaid(false);
    setAutoSendReminder(true);
    setIsInterState(false);
    setNotes('');
    setItems([{ id: '', name: '', hsnCode: '', quantity: 1, price: 0, gstRate: 18, isTaxInclusive: false }]);
    setModalOpen(true);
  };

  const openEditModal = (sched) => {
    setEditingSchedule(sched);
    setTemplateName(sched.templateName || '');
    setCustomerId(isRegisteredCustomerId(sched.customer?.id) ? sched.customer.id : '');
    setFrequency(sched.frequency || 'monthly');
    setIntervalCount(String(sched.intervalCount || 1));
    setStartDate(
      sched.nextRunDate ? new Date(sched.nextRunDate).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10)
    );
    setPaymentTerm(sched.paymentTerm || 'Net 15 Days');
    setDefaultPaymentMode(sched.defaultPaymentMode || 'Udhaar');
    setAutoMarkPaid(Boolean(sched.autoMarkPaid));
    setAutoSendReminder(sched.autoSendReminder !== false);
    setIsInterState(Boolean(sched.isInterState));
    setNotes(sched.notes || '');
    setItems(
      (sched.items || []).length > 0
        ? sched.items.map((it) => ({
            id: it.id || '',
            variantId: it.variantId || '',
            variantTitle: it.variantTitle || '',
            name: it.name || '',
            hsnCode: it.hsnCode || '',
            quantity: Number(it.quantity) || 1,
            price: Number(it.price) || 0,
            gstRate: Number(it.gstRate) || 0,
            isTaxInclusive: Boolean(it.isTaxInclusive)
          }))
        : [{ id: '', name: '', hsnCode: '', quantity: 1, price: 0, gstRate: 18, isTaxInclusive: false }]
    );
    setModalOpen(true);
  };

  const handleProductPick = (idx, prodId) => {
    const prod = products.find((p) => String(p.id || p._id) === String(prodId));
    if (!prod) return;
    setItems((prev) =>
      prev.map((row, i) =>
        i === idx
          ? {
              ...row,
              id: prod.id || prod._id,
              name: prod.name,
              hsnCode: prod.hsnCode || '',
              price: Number(prod.sellingPrice) || 0,
              costPrice: Number(prod.costPrice) || 0,
              gstRate: Number(prod.gstRate) || 0,
              isTaxInclusive: prod.isTaxInclusive !== undefined ? Boolean(prod.isTaxInclusive) : true
            }
          : row
      )
    );
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const validItems = items.filter((it) => it.name && it.name.trim());
    if (!templateName.trim() || validItems.length === 0) {
      onToast?.('error', t('Provide a schedule name and at least one line item.'));
      return;
    }

    const cust = customers.find((c) => String(c.id || c._id) === String(customerId));
    const customerPayload = cust
      ? {
          id: cust.id || cust._id,
          name: cust.name,
          phone: cust.phone || '',
          email: cust.email || '',
          gstin: cust.gstin || '',
          address: cust.address || ''
        }
      : { id: '', name: '', phone: '', email: '', gstin: '', address: '' };

    if (editingSchedule && isOptimisticRecord(editingSchedule)) {
      onToast?.('error', t('Could not save recurring schedule'));
      return;
    }

    const editingTarget = editingSchedule;
    const sid = editingTarget ? getEntityId(editingTarget) : '';
    const isEdit = Boolean(sid);
    const payload = {
      templateName: templateName.trim(),
      customer: customerPayload,
      items: validItems.map((it) => ({
        ...it,
        quantity: Math.max(1, Number(it.quantity) || 1),
        price: Math.max(0, Number(it.price) || 0),
        gstRate: Math.max(0, Number(it.gstRate) || 0)
      })),
      frequency,
      intervalCount: Math.max(1, Number(intervalCount) || 1),
      startDate,
      nextRunDate: startDate,
      paymentTerm,
      defaultPaymentMode,
      autoMarkPaid,
      autoSendReminder,
      isInterState,
      notes
    };
    const url = isEdit ? `/api/recurring-invoices/${sid}` : '/api/recurring-invoices';
    const tempSched = isEdit
      ? {
          ...editingTarget,
          ...payload,
          id: sid,
          _id: editingTarget._id || sid
        }
      : {
          ...payload,
          id: createOptimisticId('recinv'),
          status: 'ACTIVE',
          generatedCount: 0
        };

    setModalOpen(false);
    setSaving(false);
    onToast?.('success', t('Recurring schedule "{{name}}" saved!', { name: tempSched.templateName }));

    void runOptimisticLocal({
      currentList: schedules,
      setList: setSchedules,
      actions: [
        isEdit
          ? {
              type: 'update',
              targetId: sid,
              patch: tempSched,
              resolveServerItem: (d) => d?.schedule
            }
          : {
              type: 'create',
              tempItem: tempSched,
              resolveServerItem: (d) => d?.schedule
            }
      ],
      request: async () => {
        const config = { headers: authHeaders(), silent: true };
        const res = isEdit
          ? await apiClient.put(url, payload, config)
          : await apiClient.post(url, payload, config);
        return { res, data: getApiData(res) };
      },
      errorMessage: t('Could not save recurring schedule'),
      silentGlobalError: true,
      onCommit: async () => {
        await loadSchedules({ silent: true });
      },
      onRollback: (msg) => {
        onToast?.('error', msg || t('Could not save recurring schedule'));
      }
    });
  };

  const handleGenerateNow = async (sched) => {
    const sid = sched.id || sched._id;
    setBusyId(sid);
    try {
      const res = await apiClient.post(
        `/api/recurring-invoices/${sid}/generate`,
        { advanceSchedule: true },
        { headers: authHeaders() }
      );
      const data = getApiData(res);
      if (res.ok && data.success) {
        onToast?.('success', t('Generated Invoice {{invoiceNumber}} from "{{name}}"!', { invoiceNumber: data.invoice.invoiceNumber, name: sched.templateName }));
        await loadSchedules();
        if (onInvoiceGenerated) await onInvoiceGenerated(data.invoice);
      } else {
        onToast?.('error', data.message || t('Failed to generate invoice'));
      }
    } catch {
      onToast?.('error', t('Network error generating invoice'));
    } finally {
      setBusyId('');
    }
  };

  const handleRunDue = async () => {
    setRunningDue(true);
    try {
      const res = await apiClient.post('/api/recurring-invoices/run-due', {}, {
        headers: authHeaders()
      });
      const data = getApiData(res);
      if (res.ok && data.success) {
        onToast?.(
          'success',
          data.queued
            ? (data.message || 'Recurring invoice run started in the background.')
            : data.processed > 0
              ? t('Generated {{count}} due recurring invoice(s)!', { count: data.processed })
              : t('No recurring schedules are due right now.')
        );
        await loadSchedules();
        if (data.processed > 0 && onInvoiceGenerated) await onInvoiceGenerated(null);
      } else {
        onToast?.('error', data.message || t('Failed to run due schedules'));
      }
    } catch {
      onToast?.('error', t('Network error running due schedules'));
    } finally {
      setRunningDue(false);
    }
  };

  const handleTogglePause = async (sched) => {
    const sid = getEntityId(sched);
    if (!sid || isOptimisticRecord(sched)) return;
    const nextStatus = sched.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    setBusyId('');

    void runOptimisticLocal({
      currentList: schedules,
      setList: setSchedules,
      actions: [
        {
          type: 'update',
          targetId: sid,
          patch: { status: nextStatus },
          resolveServerItem: (d) => d?.schedule
        }
      ],
      request: async () => {
        const res = await apiClient.put(
          `/api/recurring-invoices/${sid}`,
          { status: nextStatus },
          { headers: authHeaders(), silent: true }
        );
        return { res, data: getApiData(res) };
      },
      errorMessage: t('Could not update schedule status'),
      silentGlobalError: true,
      onCommit: async () => {
        await loadSchedules({ silent: true });
      },
      onRollback: (msg) => {
        onToast?.('error', msg || t('Could not update schedule status'));
      }
    });
  };

  const handleDelete = async (sched) => {
    const sid = sched.id || sched._id;
    try {
      const res = await apiClient.delete(`/api/recurring-invoices/${sid}`, {
        headers: authHeaders()
      });
      if (res.ok) {
        onToast?.('success', t('Deleted schedule "{{name}}"', { name: sched.templateName }));
        await loadSchedules();
      }
    } catch {
      onToast?.('error', t('Could not delete schedule'));
    }
  };

  if (loading && schedules.length === 0) {
    return <RecurringInvoicesSkeleton />;
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
            <LuRepeat className="w-[18px] h-[18px] text-blue-600" />
            {t('Recurring Invoices (Repeat B2B & Retainer Billing)')}
          </h3>
          <p className="text-xs text-gray-500 mt-0.5">
            {t('Automate weekly, monthly, or quarterly B2B invoices with auto-Khata credit, GST & email notifications.')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleRunDue}
            disabled={runningDue}
            className="px-3 py-1.5 bg-white hover:bg-gray-50 border border-gray-200 text-gray-800 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {runningDue ? <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" /> : <LuZap className="w-[18px] h-[18px] text-amber-600" />}
            <span>{t('Run Due Schedules ({{count}})', { count: mrrStats.dueNowCount })}</span>
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="px-3 py-1.5 bg-gray-900 hover:bg-gray-800 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-2xs"
          >
            <LuPlus className="w-[18px] h-[18px]" />
            <span>{t('New Schedule')}</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
        <div className="bg-white p-3.5 rounded-xl border border-gray-200/80 shadow-2xs">
          <span className="text-[11px] font-medium text-gray-500">{t('Active Schedules')}</span>
          <p className="text-lg font-bold font-mono text-gray-900 mt-1">{mrrStats.activeCount}</p>
          <span className="text-[10px] text-gray-400">{t('Total templates: {{count}}', { count: schedules.length })}</span>
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-emerald-200/80 shadow-2xs">
          <span className="text-[11px] font-medium text-emerald-800">{t('Estimated Monthly (MRR)')}</span>
          <p className="text-lg font-bold font-mono text-emerald-700 mt-1">
            ₹{mrrStats.mrr.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </p>
          <span className="text-[10px] text-emerald-600">{t('Normalized monthly recurring')}</span>
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-amber-200/80 shadow-2xs">
          <span className="text-[11px] font-medium text-amber-800">{t('Due to Generate')}</span>
          <p className="text-lg font-bold font-mono text-amber-700 mt-1">{mrrStats.dueNowCount}</p>
          <span className="text-[10px] text-amber-600">{t('Ready to issue now')}</span>
        </div>
        <div className="bg-white p-3.5 rounded-xl border border-blue-200/80 shadow-2xs">
          <span className="text-[11px] font-medium text-blue-800">{t('Total Auto-Generated')}</span>
          <p className="text-lg font-bold font-mono text-blue-700 mt-1">{totalGeneratedCount}</p>
          <span className="text-[10px] text-blue-600">{t('Invoices issued from schedules')}</span>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white p-3 rounded-xl border border-gray-200/80 shadow-2xs flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <LuSearch className="w-[16px] h-[16px] text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('Search schedule, customer, notes...')}
            className="w-full pl-8 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs focus:outline-hidden focus:bg-white focus:border-gray-900"
          />
        </div>
        <MultiSelectFilter
          label="Status"
          allLabel="All Status"
          options={[
            { value: 'ACTIVE', label: 'ACTIVE' },
            { value: 'PAUSED', label: 'PAUSED' },
            { value: 'COMPLETED', label: 'COMPLETED' }
          ]}
          selected={statusFilter}
          onChange={setStatusFilter}
        />
        <MultiSelectFilter
          label="Frequency"
          allLabel="All Frequencies"
          options={RECURRING_FREQUENCIES.map((f) => ({ value: f.id, label: f.label }))}
          selected={frequencyFilter}
          onChange={setFrequencyFilter}
        />
        <button
          type="button"
          onClick={() => setDueOnly((v) => !v)}
          className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
            dueOnly
              ? 'bg-gray-900 text-white border-gray-900'
              : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-white'
          }`}
        >
          {t('Due Now')}
        </button>
      </div>

      {/* Schedules List */}
      <div className="bg-white rounded-xl border border-gray-200/80 shadow-2xs overflow-hidden">
        {loading ? (
          <div aria-hidden="true" className="divide-y divide-gray-100">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="space-y-1.5 flex-1">
                  <Skeleton className="h-4 w-48" />
                  <Skeleton className="h-3 w-64" />
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Skeleton className="h-7 w-24 rounded-lg" />
                  <Skeleton className="h-7 w-7 rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredSchedules.length === 0 ? (
          <div className="py-12 text-center text-gray-400 px-4">
            <LuRepeat className="w-8 h-8 mx-auto mb-2 text-gray-300" />
            <p className="text-xs font-medium text-gray-600">{t('No recurring invoice schedules yet')}</p>
            <p className="text-[11px] text-gray-400 mt-0.5">
              {t('Create a monthly retainer, AMC, or wholesale supply schedule to auto-generate bills on time.')}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {filteredSchedules.map((s) => {
              const sid = s.id || s._id;
              const isDueNow = s.status === 'ACTIVE' && new Date(s.nextRunDate) <= new Date();
              return (
                <div key={sid} className="p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-gray-50/50">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-semibold text-gray-900">{s.templateName}</span>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                          s.status === 'ACTIVE'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : s.status === 'PAUSED'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-gray-100 text-gray-600 border-gray-200'
                        }`}
                      >
                        {t(s.status)}
                      </span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 uppercase">
                        {s.intervalCount > 1
                          ? t('Every {{count}} {{freq}}', { count: s.intervalCount, freq: t(s.frequency) })
                          : t('Every {{freq}}', { freq: t(s.frequency) })}
                      </span>
                      {isDueNow && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200">
                          {t('Due Now')}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-gray-600">
                      {t('Customer')}: <b className="text-gray-900">{sanitizeCustomerName(s.customer?.name) || '-'}</b>
                      {s.customer?.gstin ? ` (${t('GSTIN')}: ${s.customer.gstin})` : ''} • {t('{{count}} item(s)', { count: s.items?.length || 0 })} •{' '}
                      <span className="font-mono font-bold text-gray-900">
                        ₹{Number(s.grandTotal || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </span>
                    </p>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-gray-500">
                      <span className="inline-flex items-center gap-1">
                        <LuCalendar className="w-[18px] h-[18px]" /> {t('Next Run')}: <b className="font-mono text-gray-700">{formatDisplayDateIN(s.nextRunDate)}</b>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <LuClock className="w-[18px] h-[18px]" /> {t('Term')}: {t(s.paymentTerm || 'Net 15 Days')}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <LuCircleCheck className="w-[18px] h-[18px] text-emerald-600" /> {t('Generated')}: {s.generatedCount || 0}
                        {s.lastInvoiceNumber ? ` (${t('Last')}: ${s.lastInvoiceNumber})` : ''}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === sid}
                      onClick={() => handleGenerateNow(s)}
                      className="px-2.5 py-1.5 bg-gray-900 hover:bg-gray-800 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                    >
                      {busyId === sid ? <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" /> : <LuZap className="w-[18px] h-[18px] text-amber-300" />}
                      <span>{t('Generate Now')}</span>
                    </button>
                    {s.status !== 'COMPLETED' && (
                      <button
                        type="button"
                        disabled={busyId === sid}
                        onClick={() => handleTogglePause(s)}
                        className="px-2.5 py-1.5 bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                      >
                        {s.status === 'ACTIVE' ? <LuPause className="w-[18px] h-[18px]" /> : <LuPlay className="w-[18px] h-[18px]" />}
                        <span>{s.status === 'ACTIVE' ? t('Pause') : t('Resume')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEditModal(s)}
                      className="p-1.5 bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 rounded-lg cursor-pointer"
                      title={t('Edit schedule')}
                    >
                      <LuPenLine className="w-[18px] h-[18px]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(s)}
                      className="p-1.5 bg-white hover:bg-rose-50 border border-gray-200 text-gray-400 hover:text-rose-600 rounded-lg cursor-pointer"
                      title={t('Delete schedule')}
                    >
                      <LuTrash2 className="w-[18px] h-[18px]" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full overflow-hidden my-auto max-h-[92dvh] flex flex-col">
            <div className="bg-gray-900 text-white px-4 py-3.5 flex items-center justify-between shrink-0">
              <h3 className="text-sm font-semibold">
                {editingSchedule ? t('Edit Schedule • {{name}}', { name: editingSchedule.templateName }) : t('New Recurring Invoice Schedule')}
              </h3>
              <button onClick={() => setModalOpen(false)} className="text-gray-400 hover:text-white cursor-pointer">
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-4 space-y-3.5 overflow-y-auto text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-gray-600 mb-1">{t('Schedule / Retainer Name *')}</label>
                  <input
                    type="text"
                    required
                    value={templateName}
                    onChange={(e) => setTemplateName(e.target.value)}
                    placeholder={t('e.g. Monthly AMC - Sharma Traders')}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-gray-600 mb-1">{t('Customer *')}</label>
                  <select
                    value={customerId}
                    onChange={(e) => setCustomerId(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg bg-white"
                  >
                    <option value="">{t('Select Customer')}</option>
                    {customers.map((c) => (
                      <option key={c.id || c._id} value={c.id || c._id}>
                        {c.name} ({c.phone})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-gray-600 mb-1">{t('Frequency')}</label>
                  <select
                    value={frequency}
                    onChange={(e) => setFrequency(e.target.value)}
                    className="w-full px-2.5 py-2 border border-gray-200 rounded-lg bg-white"
                  >
                    {RECURRING_FREQUENCIES.map((f) => (
                      <option key={f.id} value={f.id}>{f.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-gray-600 mb-1">{t('Next / Start Date')}</label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full px-2.5 py-2 border border-gray-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-gray-600 mb-1">{t('Pay Term')}</label>
                  <select
                    value={paymentTerm}
                    onChange={(e) => setPaymentTerm(e.target.value)}
                    className="w-full px-2.5 py-2 border border-gray-200 rounded-lg bg-white"
                  >
                    {PAYMENT_TERM_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-gray-600 mb-1">{t('Tax Region')}</label>
                  <select
                    value={isInterState ? 'inter' : 'intra'}
                    onChange={(e) => setIsInterState(e.target.value === 'inter')}
                    className="w-full px-2.5 py-2 border border-gray-200 rounded-lg bg-white"
                  >
                    <option value="intra">{t('CGST + SGST')}</option>
                    <option value="inter">{t('IGST')}</option>
                  </select>
                </div>
              </div>

              {/* Line Items */}
              <div className="border border-gray-200 rounded-xl p-3 space-y-2.5 bg-gray-50/50">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-gray-800">{t('Line Items ({{count}})', { count: items.length })}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setItems((prev) => [
                        ...prev,
                        { id: '', name: '', hsnCode: '', quantity: 1, price: 0, gstRate: 18, isTaxInclusive: false }
                      ])
                    }
                    className="px-2 py-1 bg-white border border-gray-200 rounded-md text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                  >
                    <LuPlus className="w-[18px] h-[18px]" /> {t('Add Item')}
                  </button>
                </div>

                {items.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-end bg-white p-2 rounded-lg border border-gray-200/80">
                    <div className="col-span-12 sm:col-span-5 space-y-1">
                      <select
                        value={row.id || ''}
                        onChange={(e) => handleProductPick(idx, e.target.value)}
                        className="w-full px-2 py-1 border border-gray-200 rounded text-[11px] bg-gray-50"
                      >
                        <option value="">{t('-- Pick catalog item (optional) --')}</option>
                        {products.map((p) => (
                          <option key={p.id || p._id} value={p.id || p._id}>
                            {p.name} (₹{p.sellingPrice})
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        required
                        value={row.name}
                        onChange={(e) =>
                          setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r)))
                        }
                        placeholder={t('Service or Item Name *')}
                        className="w-full px-2 py-1.5 border border-gray-200 rounded text-xs"
                      />
                    </div>
                    <div className="col-span-3 sm:col-span-2">
                      <label className="block text-[10px] text-gray-400">{t('Qty')}</label>
                      <input
                        type="number"
                        min="1"
                        value={row.quantity}
                        onChange={(e) =>
                          setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: e.target.value } : r)))
                        }
                        className="w-full px-2 py-1.5 border border-gray-200 rounded font-mono"
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-2">
                      <label className="block text-[10px] text-gray-400">{t('Rate ₹')}</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={row.price}
                        onChange={(e) =>
                          setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, price: e.target.value } : r)))
                        }
                        className="w-full px-2 py-1.5 border border-gray-200 rounded font-mono"
                      />
                    </div>
                    <div className="col-span-3 sm:col-span-2">
                      <label className="block text-[10px] text-gray-400">{t('GST %')}</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={row.gstRate}
                        onChange={(e) =>
                          setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, gstRate: e.target.value } : r)))
                        }
                        className="w-full px-2 py-1.5 border border-gray-200 rounded font-mono"
                      />
                    </div>
                    <div className="col-span-2 sm:col-span-1 flex justify-end">
                      {items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1.5 text-gray-400 hover:text-rose-600 cursor-pointer"
                        >
                          <LuTrash2 className="w-[18px] h-[18px]" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-4 pt-1">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoMarkPaid}
                    onChange={(e) => setAutoMarkPaid(e.target.checked)}
                  />
                  <span>{t('Auto-mark generated bills as Paid (otherwise Udhaar/Due)')}</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoSendReminder}
                    onChange={(e) => setAutoSendReminder(e.target.checked)}
                  />
                  <span>{t('Auto-email invoice notice on generation')}</span>
                </label>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-gray-600 mb-1">{t('Notes')}</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t('Optional invoice remarks...')}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 border border-gray-200 rounded-lg text-gray-600 cursor-pointer"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 bg-gray-900 text-white font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {saving && <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" />}
                  <span>{editingSchedule ? t('Update Schedule') : t('Create Schedule')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
