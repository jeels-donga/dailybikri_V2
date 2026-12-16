import React, { useMemo, useState } from 'react';
import {
  LuPlus,
  LuPenLine,
  LuTrash2,
  LuX,
  LuCircleCheckBig,
  LuTriangleAlert,
  LuBookOpen,
  LuArrowLeftRight,
  LuSearch
} from 'react-icons/lu';
import MultiSelectFilter from './common/MultiSelectFilter';
import { matchesMultiFilter } from '../../shared/filterUtils';
import {
  BANK_ACCOUNT_TYPES,
  buildUnifiedCashBankLedger,
  computeCashBankAccountBalances
} from '../../shared/cashBankAutomation';
import { usePageHeader } from '../utils/pageHeader';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { apiClient, getApiData } from '../utils/apiClient';

const EMPTY_FORM = {
  name: '',
  bankName: '',
  accountNumber: '',
  ifscCode: '',
  branchName: '',
  bankAccountType: 'CURRENT',
  openingBalance: '',
  isDefault: false,
  status: 'ACTIVE',
  notes: ''
};

export default function BankAccountsScreen({
  accounts = [],
  cashBankTxns = [],
  invoices = [],
  sellReturns = [],
  purchasePayments = [],
  purchaseReturns = [],
  expenses = [],
  khataEntries = [],
  token,
  onRefresh,
  onOpenBankBook,
  onOpenTransfers
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  usePageHeader('Bank Accounts', 'Manage store current/savings accounts, IFSC, opening balance & live bank ledger');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAcc, setEditingAcc] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deletingAcc, setDeletingAcc] = useState(null);
  const [toast, setToast] = useState(null);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState([]);
  const [statusFilter, setStatusFilter] = useState([]);

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const balances = useMemo(() => {
    const ledger = buildUnifiedCashBankLedger({
      accounts,
      cashBankTxns,
      invoices,
      sellReturns,
      purchasePayments,
      purchaseReturns,
      expenses,
      khataEntries
    });
    return computeCashBankAccountBalances({ accounts, chronological: ledger.allChronological });
  }, [accounts, cashBankTxns, invoices, sellReturns, purchasePayments, purchaseReturns, expenses, khataEntries]);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (balances.bankAccounts || []).filter((acc) => {
      const acctType = acc.bankAccountType || 'CURRENT';
      const status = acc.status || 'ACTIVE';
      if (!matchesMultiFilter(typeFilter, acctType)) return false;
      if (!matchesMultiFilter(statusFilter, status)) return false;
      if (!q) return true;
      return (
        (acc.name || '').toLowerCase().includes(q) ||
        (acc.bankName || '').toLowerCase().includes(q) ||
        (acc.accountNumber || '').toLowerCase().includes(q) ||
        (acc.ifscCode || '').toLowerCase().includes(q)
      );
    });
  }, [balances.bankAccounts, search, typeFilter, statusFilter]);

  const openAdd = () => {
    setEditingAcc(null);
    setForm({ ...EMPTY_FORM, isDefault: balances.bankAccounts.length === 0 });
    setModalOpen(true);
  };

  const openEdit = (acc) => {
    setEditingAcc(acc);
    setForm({
      name: acc.name || '',
      bankName: acc.bankName || '',
      accountNumber: acc.accountNumber || '',
      ifscCode: acc.ifscCode || '',
      branchName: acc.branchName || '',
      bankAccountType: acc.bankAccountType || 'CURRENT',
      openingBalance: String(acc.openingBalance ?? ''),
      isDefault: Boolean(acc.isDefault),
      status: acc.status || 'ACTIVE',
      notes: acc.notes || ''
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      showToast('error', t('Account display name is required.'));
      return;
    }
    if (editingAcc && isOptimisticRecord(editingAcc)) {
      showToast('error', t('Could not save bank account.'));
      return;
    }

    const editingTarget = editingAcc;
    const id = editingTarget ? getEntityId(editingTarget) : '';
    const isEdit = Boolean(id);
    const payload = {
      ...form,
      accountType: 'BANK',
      openingBalance: Number(form.openingBalance) || 0
    };
    const tempAcc = isEdit
      ? {
          ...editingTarget,
          ...payload,
          id,
          _id: editingTarget._id || id,
          updatedAt: new Date().toISOString()
        }
      : {
          ...payload,
          id: createOptimisticId('facc'),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };

    const otherDefaultResetActions = payload.isDefault
      ? (accounts || [])
          .filter(
            (acc) =>
              String(acc?.accountType || '').toUpperCase() === 'BANK' &&
              acc.isDefault &&
              getEntityId(acc) !== id
          )
          .map((acc) => ({
            type: 'update',
            domain: 'financialAccounts',
            targetId: getEntityId(acc),
            patch: { isDefault: false }
          }))
      : [];

    setModalOpen(false);
    setSaving(false);
    showToast('success', isEdit ? t('Bank account updated.') : t('Bank account added.'));

    void runOptimisticDomain({
      actions: [
        ...otherDefaultResetActions,
        isEdit
          ? {
              type: 'update',
              domain: 'financialAccounts',
              targetId: id,
              patch: tempAcc,
              resolveServerItem: (d) => d?.account
            }
          : {
              type: 'create',
              domain: 'financialAccounts',
              tempItem: tempAcc,
              resolveServerItem: (d) => d?.account
            }
      ],
      request: async () => {
        const res = isEdit
          ? await apiClient.put(`/api/financial-accounts/${id}`, payload, {
              headers: { Authorization: `Bearer ${token}` },
              silent: true
            })
          : await apiClient.post('/api/financial-accounts', payload, {
              headers: { Authorization: `Bearer ${token}` },
              silent: true
            });
        return { res, data: getApiData(res) };
      },
      scope: 'cashBank',
      errorMessage: t('Could not save bank account.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Could not save bank account.'));
      }
    });
  };

  const handleSetDefault = (acc) => {
    const id = getEntityId(acc);
    if (!id || isOptimisticRecord(acc) || acc.isDefault || acc.status === 'INACTIVE') return;
    const otherDefaultResetActions = (accounts || [])
      .filter(
        (item) =>
          String(item?.accountType || '').toUpperCase() === 'BANK' &&
          item.isDefault &&
          getEntityId(item) !== id
      )
      .map((item) => ({
        type: 'update',
        domain: 'financialAccounts',
        targetId: getEntityId(item),
        patch: { isDefault: false }
      }));

    showToast('success', t('Default bank account updated.'));

    void runOptimisticDomain({
      actions: [
        ...otherDefaultResetActions,
        {
          type: 'update',
          domain: 'financialAccounts',
          targetId: id,
          patch: { isDefault: true },
          resolveServerItem: (d) => d?.account
        }
      ],
      request: async () => {
        const res = await apiClient.put(
          `/api/financial-accounts/${id}`,
          { isDefault: true },
          {
            headers: { Authorization: `Bearer ${token}` },
            silent: true
          }
        );
        return { res, data: getApiData(res) };
      },
      scope: 'cashBank',
      errorMessage: t('Could not save bank account.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Could not save bank account.'));
      }
    });
  };

  const handleDelete = async () => {
    if (!deletingAcc) return;
    try {
      const res = await apiClient.delete(`/api/financial-accounts/${deletingAcc.id || deletingAcc._id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        showToast('success', t('Bank account removed.'));
        setDeletingAcc(null);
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
          {onOpenTransfers && (
            <button
              type="button"
              onClick={onOpenTransfers}
              className="px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 flex items-center gap-1.5 cursor-pointer"
            >
              <LuArrowLeftRight className="w-[18px] h-[18px]" /> {t('Deposit / Withdraw')}
            </button>
          )}
          <button
            type="button"
            onClick={openAdd}
            className="px-3.5 py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800 flex items-center gap-1.5 cursor-pointer"
          >
            <LuPlus className="w-[18px] h-[18px]" /> {t('Add Bank Account')}
          </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Total Bank Balance')}</div>
          <div className="text-lg font-bold text-indigo-700 mt-1">
            ₹{balances.summary.bankBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Active Bank Accounts')}</div>
          <div className="text-lg font-bold text-gray-900 mt-1">{balances.summary.bankCount}</div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Total Cash + Bank + UPI')}</div>
          <div className="text-lg font-bold text-emerald-700 mt-1">
            ₹{balances.summary.totalLiquidity.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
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
            placeholder={t('Search bank name, account #, IFSC...')}
            className="w-full pl-8 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs focus:outline-hidden focus:bg-white focus:border-gray-900"
          />
        </div>
        <MultiSelectFilter
          label="Account Type"
          allLabel="All Types"
          options={BANK_ACCOUNT_TYPES.map((tp) => ({ value: tp, label: tp }))}
          selected={typeFilter}
          onChange={setTypeFilter}
        />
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
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
        {filteredAccounts.map((acc) => (
          <div key={acc.id} className="bg-white rounded-2xl border border-gray-200/80 p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-gray-900 truncate">{acc.name}</h3>
                  {acc.isDefault && (
                    <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                      {t('DEFAULT')}
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-500 truncate">
                  {acc.bankName || 'Bank'} • {acc.bankAccountType || 'CURRENT'}
                </p>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  acc.status === 'INACTIVE' ? 'bg-gray-100 text-gray-500' : 'bg-emerald-50 text-emerald-700'
                }`}
              >
                {acc.status || 'ACTIVE'}
              </span>
            </div>

            <div className="bg-gray-50 rounded-xl p-3 space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="text-gray-500">{t('Account No.')}</span>
                <span className="font-mono font-semibold text-gray-800">{acc.accountNumber || '-'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">{t('IFSC Code')}</span>
                <span className="font-mono font-semibold text-gray-800">{acc.ifscCode || '-'}</span>
              </div>
              <div className="flex justify-between pt-1.5 border-t border-gray-200/70">
                <span className="text-gray-600 font-semibold">{t('Computed Balance')}</span>
                <span className="font-bold text-gray-900 text-sm">
                  ₹{Number(acc.computedBalance).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between pt-1 border-t border-gray-100">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onOpenBankBook?.(acc)}
                  className="text-xs font-semibold text-gray-700 hover:text-gray-950 flex items-center gap-1 cursor-pointer"
                >
                  <LuBookOpen className="w-[18px] h-[18px]" /> {t('Bank Book')}
                </button>
                {!acc.isDefault && acc.status !== 'INACTIVE' && (
                  <button
                    type="button"
                    onClick={() => handleSetDefault(acc)}
                    className="text-xs font-semibold text-indigo-700 hover:text-indigo-900 cursor-pointer"
                  >
                    {t('Set Default')}
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => openEdit(acc)}
                  className="p-1.5 rounded-md text-gray-500 hover:bg-gray-100 cursor-pointer"
                >
                  <LuPenLine className="w-[18px] h-[18px]" />
                </button>
                <button
                  type="button"
                  onClick={() => setDeletingAcc(acc)}
                  className="p-1.5 rounded-md text-rose-500 hover:bg-rose-50 cursor-pointer"
                >
                  <LuTrash2 className="w-[18px] h-[18px]" />
                </button>
              </div>
            </div>
          </div>
        ))}

        {filteredAccounts.length === 0 && (
          <div className="md:col-span-2 xl:col-span-3 bg-white rounded-2xl border border-gray-200/80 py-12 text-center text-xs text-gray-400">
            {balances.bankAccounts.length === 0
              ? t('No bank accounts added yet. Click {{action}} to track store deposits and NEFT/Card flows.', {
                  action: t('Add Bank Account'),
                })
              : t('No matching bank accounts found.')}
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100">
              <h3 className="text-sm font-bold text-gray-900">
                {editingAcc ? t('Edit Bank Account') : t('Add Bank Account')}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer">
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="block font-semibold text-gray-700 mb-1">{t('Account Display Name *')}</label>
                  <input
                    type="text"
                    required
                    placeholder={t('e.g. HDFC Main Current A/c')}
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Bank Name')}</label>
                  <input
                    type="text"
                    placeholder={t('HDFC Bank / SBI')}
                    value={form.bankName}
                    onChange={(e) => setForm((f) => ({ ...f, bankName: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Account Type')}</label>
                  <select
                    value={form.bankAccountType}
                    onChange={(e) => setForm((f) => ({ ...f, bankAccountType: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white"
                  >
                    {BANK_ACCOUNT_TYPES.map((acctType) => (
                      <option key={acctType} value={acctType}>{t(acctType)}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Account Number')}</label>
                  <input
                    type="text"
                    value={form.accountNumber}
                    onChange={(e) => setForm((f) => ({ ...f, accountNumber: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('IFSC Code')}</label>
                  <input
                    type="text"
                    value={form.ifscCode}
                    onChange={(e) => setForm((f) => ({ ...f, ifscCode: e.target.value.toUpperCase() }))}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200 font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Branch')}</label>
                  <input
                    type="text"
                    value={form.branchName}
                    onChange={(e) => setForm((f) => ({ ...f, branchName: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Opening Balance (₹)')}</label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.openingBalance}
                    onChange={(e) => setForm((f) => ({ ...f, openingBalance: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200 font-semibold"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-2 cursor-pointer text-gray-700">
                  <input
                    type="checkbox"
                    checked={form.isDefault}
                    onChange={(e) => setForm((f) => ({ ...f, isDefault: e.target.checked }))}
                  />
                  {t('Set as Default Bank Account (A4 Invoice & Card/NEFT)')}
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
                  {saving ? t('Saving...') : t('Save Account')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deletingAcc && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-xl w-full max-w-md p-5 space-y-4">
            <h3 className="text-sm font-bold text-gray-900">{t('Delete Bank Account')}</h3>
            <p className="text-xs text-gray-600">
              {t('Remove {{name}} from Bank Accounts?', { name: deletingAcc.name })}
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeletingAcc(null)} className="px-3.5 py-2 rounded-lg border border-gray-200 text-xs font-semibold cursor-pointer">
                {t('Cancel')}
              </button>
              <button type="button" onClick={handleDelete} className="px-3.5 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer">
                {t('Delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
