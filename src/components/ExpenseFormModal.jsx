import React, { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { LuX, LuReceipt, LuLoaderCircle } from 'react-icons/lu';
import {
  EXPENSE_PAYMENT_MODES,
  computeExpenseBreakdown,
  formatExpenseIsoDate
} from '../../shared/expenseAutomation';
import { resolveSelectedAccountPayload } from '../../shared/cashBankAutomation';
import PaymentAccountSelector from './common/PaymentAccountSelector';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
const AttachmentManager = lazy(() => import('./AttachmentManager'));
import { uploadPendingAttachments } from '../utils/attachments';
import { apiClient, getApiData } from '../utils/apiClient';

const GST_SLABS = [0, 5, 12, 18, 28];

const buildInitialForm = (editingExpense, presetDate, presetCategory, categories) => {
  if (editingExpense) {
    return {
      title: editingExpense.title || '',
      categoryId: editingExpense.categoryId || '',
      categoryName: editingExpense.categoryName || 'General',
      vendorName: editingExpense.vendorName || '',
      supplierId: editingExpense.supplierId || '',
      date: formatExpenseIsoDate(editingExpense.date || editingExpense.createdAt || new Date()),
      amount: editingExpense.amount !== undefined ? String(editingExpense.amount) : '',
      gstRate: String(editingExpense.gstRate || 0),
      isTaxInclusive: Boolean(editingExpense.isTaxInclusive),
      paymentMode: editingExpense.paymentMode || 'Cash',
      accountId: editingExpense.accountId || '',
      paymentStatus: editingExpense.paymentStatus || 'PAID',
      paidAmount: editingExpense.paidAmount !== undefined ? String(editingExpense.paidAmount) : '',
      referenceNumber: editingExpense.referenceNumber || '',
      notes: editingExpense.notes || ''
    };
  }
  const firstCat =
    presetCategory ||
    (categories || []).find((c) => c.status !== 'INACTIVE') ||
    (categories || [])[0] ||
    null;

  return {
    title: '',
    categoryId: firstCat ? String(firstCat.id || firstCat._id || '') : '',
    categoryName: firstCat?.name || 'General',
    vendorName: '',
    supplierId: '',
    date: presetDate || formatExpenseIsoDate(new Date()),
    amount: '',
    gstRate: '0',
    isTaxInclusive: false,
    paymentMode: 'Cash',
    accountId: '',
    paymentStatus: 'PAID',
    paidAmount: '',
    referenceNumber: '',
    notes: ''
  };
};

export default function ExpenseFormModal({
  isOpen,
  editingExpense = null,
  presetDate = '',
  presetCategory = null,
  categories = [],
  suppliers = [],
  financialAccounts = [],
  token,
  onClose,
  onSaved,
  onError
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const [form, setForm] = useState(() =>
    buildInitialForm(editingExpense, presetDate, presetCategory, categories)
  );
  const [isSaving, setIsSaving] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState([]);

  useEffect(() => {
    if (!isOpen) return;
    setForm(buildInitialForm(editingExpense, presetDate, presetCategory, categories));
    setPendingAttachments([]);
  }, [isOpen, editingExpense, presetDate, presetCategory, categories]);

  const preview = useMemo(() => {
    return computeExpenseBreakdown({
      amount: form.amount,
      gstRate: form.gstRate,
      isTaxInclusive: form.isTaxInclusive,
      paidAmount: form.paymentStatus === 'PARTIAL' ? form.paidAmount : undefined,
      paymentStatus: form.paymentStatus
    });
  }, [form.amount, form.gstRate, form.isTaxInclusive, form.paymentStatus, form.paidAmount]);

  if (!isOpen) return null;

  const handleCategoryChange = (val) => {
    const found = (categories || []).find(
      (c) => String(c.id || c._id) === String(val) || c.name === val
    );
    if (found) {
      setForm((f) => ({ ...f, categoryId: String(found.id || found._id), categoryName: found.name }));
    } else {
      setForm((f) => ({ ...f, categoryId: '', categoryName: val || 'General' }));
    }
  };

  const handleSupplierPick = (sid) => {
    if (!sid) {
      setForm((f) => ({ ...f, supplierId: '' }));
      return;
    }
    const sup = (suppliers || []).find((s) => String(s.id || s._id) === String(sid));
    setForm((f) => ({
      ...f,
      supplierId: sid,
      vendorName: sup ? sup.name : f.vendorName
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) {
      onError?.('Please enter an expense title / description.');
      return;
    }
    if (preview.totalAmount <= 0) {
      onError?.('Please enter a valid positive amount.');
      return;
    }
    if (editingExpense && isOptimisticRecord(editingExpense)) {
      onError?.('Could not save expense.');
      return;
    }

    const editingTarget = editingExpense;
    const id = editingTarget ? getEntityId(editingTarget) : '';
    const isEdit = Boolean(id);
    const paymentAccount = resolveSelectedAccountPayload(
      financialAccounts,
      form.paymentMode,
      form.accountId
    );
    const payload = {
      title: form.title.trim(),
      categoryId: form.categoryId,
      categoryName: form.categoryName,
      vendorName: form.vendorName.trim(),
      supplierId: form.supplierId,
      date: form.date,
      amount: Number(form.amount) || 0,
      gstRate: Number(form.gstRate) || 0,
      isTaxInclusive: Boolean(form.isTaxInclusive),
      paymentMode: form.paymentMode,
      accountId: paymentAccount.paymentAccountId,
      accountName: paymentAccount.paymentAccountName,
      paymentStatus: form.paymentStatus,
      paidAmount: form.paymentStatus === 'PARTIAL' ? Number(form.paidAmount) || 0 : undefined,
      referenceNumber: form.referenceNumber.trim(),
      notes: form.notes.trim()
    };

    const tempExpense = isEdit
      ? {
          ...editingTarget,
          ...payload,
          id,
          _id: editingTarget._id || id,
          netAmount: preview.netAmount,
          taxAmount: preview.taxAmount,
          totalAmount: preview.totalAmount,
          paidAmount: preview.paidAmount,
          dueAmount: preview.dueAmount,
          updatedAt: new Date().toISOString()
        }
      : {
          ...payload,
          id: createOptimisticId('exp'),
          expenseNumber: 'EXP-PENDING',
          netAmount: preview.netAmount,
          taxAmount: preview.taxAmount,
          totalAmount: preview.totalAmount,
          paidAmount: preview.paidAmount,
          dueAmount: preview.dueAmount,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };

    setIsSaving(false);
    onSaved?.(tempExpense, isEdit);
    onClose?.();

    void runOptimisticDomain({
      actions: [
        isEdit
          ? {
              type: 'update',
              domain: 'expenses',
              targetId: id,
              patch: tempExpense,
              resolveServerItem: (d) => d?.expense
            }
          : {
              type: 'create',
              domain: 'expenses',
              tempItem: tempExpense,
              resolveServerItem: (d) => d?.expense
            }
      ],
      request: async () => {
        const url = isEdit ? `/api/expenses/${id}` : '/api/expenses';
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
      errorMessage: 'Could not save expense.',
      silentGlobalError: Boolean(onError),
      onCommit: (data) => {
        const savedId = getEntityId(data?.expense || null) || id;
        if (savedId && pendingAttachments.length > 0) {
          void uploadPendingAttachments({
            parentType: 'EXPENSE',
            parentId: savedId,
            token,
            items: pendingAttachments
          });
        }
      },
      onRollback: (msg) => {
        onError?.(msg || 'Could not save expense.');
      }
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-gray-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-gray-900 text-white flex items-center justify-center">
              <LuReceipt className="w-[18px] h-[18px]" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-gray-900">
                {editingExpense ? t('Edit Expense ({{expenseNumber}})', { expenseNumber: editingExpense.expenseNumber }) : t('Add New Expense')}
              </h3>
              <p className="text-[11px] text-gray-500">{t('Record business voucher, GST input tax & payout status')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-800 hover:bg-gray-100 cursor-pointer"
          >
            <LuX className="w-[18px] h-[18px]" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-gray-700 mb-1">
                {t('Expense Title / Description *')}
              </label>
              <input
                type="text"
                required
                placeholder={t('e.g. Monthly Shop Electricity Bill / Freight Dispatch')}
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-gray-200 text-xs focus:outline-none focus:ring-2 focus:ring-gray-900/20"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-gray-700 mb-1">{t('Category *')}</label>
              <select
                value={form.categoryId || form.categoryName}
                onChange={(e) => handleCategoryChange(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-gray-200 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-gray-900/20"
              >
                {(categories || []).map((c) => (
                  <option key={c.id || c._id || c.name} value={c.id || c._id || c.name}>
                    {t(c.name)}
                  </option>
                ))}
                {!(categories || []).some((c) => c.name === form.categoryName) && (
                  <option value={form.categoryName}>{t(form.categoryName)}</option>
                )}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-gray-700 mb-1">{t('Date *')}</label>
              <input
                type="date"
                required
                value={form.date}
                onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-gray-200 text-xs focus:outline-none focus:ring-2 focus:ring-gray-900/20"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-gray-700 mb-1">{t('Amount (₹) *')}</label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                placeholder="0.00"
                value={form.amount}
                onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-gray-900/20"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-gray-700 mb-1">{t('GST Rate & Mode')}</label>
              <div className="flex items-center gap-2">
                <select
                  value={form.gstRate}
                  onChange={(e) => setForm((f) => ({ ...f, gstRate: e.target.value }))}
                  className="flex-1 px-3 py-2 rounded-lg border border-gray-200 text-xs bg-white focus:outline-none"
                >
                  {GST_SLABS.map((g) => (
                    <option key={g} value={String(g)}>
                      {g}% {t('GST')}
                    </option>
                  ))}
                </select>
                <label className="flex items-center gap-1.5 text-[11px] text-gray-600 cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={form.isTaxInclusive}
                    onChange={(e) => setForm((f) => ({ ...f, isTaxInclusive: e.target.checked }))}
                    className="rounded border-gray-300"
                  />
                  {t('Tax Incl.')}
                </label>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-gray-700 mb-1">{t('Payment Mode')}</label>
              <select
                value={form.paymentMode}
                onChange={(e) => setForm((f) => ({ ...f, paymentMode: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-gray-200 text-xs bg-white focus:outline-none"
              >
                {EXPENSE_PAYMENT_MODES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <PaymentAccountSelector
                financialAccounts={financialAccounts}
                paymentMode={form.paymentMode}
                accountId={form.accountId}
                onChangeAccountId={(accId) => setForm((f) => ({ ...f, accountId: accId }))}
                showCashSummary={false}
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-gray-700 mb-1">{t('Payment Status')}</label>
              <select
                value={form.paymentStatus}
                onChange={(e) => setForm((f) => ({ ...f, paymentStatus: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-gray-200 text-xs bg-white focus:outline-none"
              >
                <option value="PAID">{t('Paid in Full')}</option>
                <option value="PENDING">{t('Pending / Unpaid')}</option>
                <option value="PARTIAL">{t('Partially Paid')}</option>
              </select>
            </div>

            {form.paymentStatus === 'PARTIAL' && (
              <div>
                <label className="block text-[11px] font-semibold text-gray-700 mb-1">{t('Paid Now (₹)')}</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="0.00"
                  value={form.paidAmount}
                  onChange={(e) => setForm((f) => ({ ...f, paidAmount: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-gray-200 text-xs focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] font-semibold text-gray-700 mb-1">{t('Paid To / Payee Name')}</label>
              <input
                type="text"
                placeholder={t('e.g. Torrent Power / Staff Name / Landlord')}
                value={form.vendorName}
                onChange={(e) => setForm((f) => ({ ...f, vendorName: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-gray-200 text-xs focus:outline-none"
              />
            </div>

            {suppliers?.length > 0 && (
              <div>
                <label className="block text-[11px] font-semibold text-gray-700 mb-1">{t('Link Supplier (Optional)')}</label>
                <select
                  value={form.supplierId}
                  onChange={(e) => handleSupplierPick(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-gray-200 text-xs bg-white focus:outline-none"
                >
                  <option value="">{t('-- Direct Expense --')}</option>
                  {suppliers.map((s) => (
                    <option key={s.id || s._id} value={s.id || s._id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-semibold text-gray-700 mb-1">{t('Bill / UTR / Reference No.')}</label>
              <input
                type="text"
                placeholder={t('Receipt #, UTR, Cheque #')}
                value={form.referenceNumber}
                onChange={(e) => setForm((f) => ({ ...f, referenceNumber: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-gray-200 text-xs focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-gray-700 mb-1">{t('Notes')}</label>
              <textarea
                rows={2}
                placeholder={t('Optional internal audit note...')}
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-gray-200 text-xs focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <Suspense fallback={null}>
                <AttachmentManager
                  parentType="EXPENSE"
                  parentId={editingExpense ? getEntityId(editingExpense) : ''}
                  token={token}
                  pending={pendingAttachments}
                  onPendingChange={setPendingAttachments}
                  onError={onError}
                />
              </Suspense>
            </div>
          </div>

          <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <span className="text-gray-500">{t('Base:')} </span>
              <span className="font-semibold text-gray-900">₹{preview.baseAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
            </div>
            <div>
              <span className="text-gray-500">{t('GST ({{rate}}%):', { rate: preview.gstRate })} </span>
              <span className="font-semibold text-gray-900">₹{preview.gstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
            </div>
            <div>
              <span className="text-gray-500">{t('Total Expense:')} </span>
              <span className="font-bold text-gray-900 text-sm">
                ₹{preview.totalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </span>
            </div>
            {preview.dueAmount > 0 && (
              <div className="text-rose-600 font-semibold">
                {t('Due')}: ₹{preview.dueAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
            >
              {t('Cancel')}
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-4 py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800 disabled:opacity-60 flex items-center gap-1.5 cursor-pointer"
            >
              {isSaving && <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" />}
              {editingExpense ? t('Save Changes') : t('Save Expense')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
