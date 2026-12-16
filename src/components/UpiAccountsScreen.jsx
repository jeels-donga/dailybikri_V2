import React, { useMemo, useState } from 'react';
import {
  LuPlus,
  LuPenLine,
  LuTrash2,
  LuX,
  LuCircleCheckBig,
  LuTriangleAlert,
  LuArrowRightLeft,
  LuBookOpen,
  LuSearch
} from 'react-icons/lu';
import MultiSelectFilter from './common/MultiSelectFilter';
import { matchesMultiFilter } from '../../shared/filterUtils';
import {
  UPI_PROVIDERS,
  buildUnifiedCashBankLedger,
  computeCashBankAccountBalances,
  formatCashBankIsoDate
} from '../../shared/cashBankAutomation';
import { usePageHeader } from '../utils/pageHeader';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { apiClient, getApiData } from '../utils/apiClient';

const EMPTY_FORM = {
  name: '',
  upiId: '',
  upiProvider: 'PhonePe',
  linkedBankAccountId: '',
  openingBalance: '',
  isDefault: false,
  status: 'ACTIVE',
  notes: ''
};

export default function UpiAccountsScreen({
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
  onOpenUpiBook
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  usePageHeader('UPI Accounts & Wallets', 'Track PhonePe, GPay, Paytm, BharatPe QR handles & settle UPI wallets to linked bank');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAcc, setEditingAcc] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const [settleTarget, setSettleTarget] = useState(null);
  const [settleAmount, setSettleAmount] = useState('');
  const [settleBankId, setSettleBankId] = useState('');
  const [settleRef, setSettleRef] = useState('');
  const [settling, setSettling] = useState(false);

  const [deletingAcc, setDeletingAcc] = useState(null);
  const [toast, setToast] = useState(null);
  const [search, setSearch] = useState('');
  const [providerFilter, setProviderFilter] = useState([]);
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

  const filteredUpiAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (balances.upiAccounts || []).filter((acc) => {
      const provider = acc.upiProvider || 'PhonePe';
      const status = acc.status || 'ACTIVE';
      if (!matchesMultiFilter(providerFilter, provider)) return false;
      if (!matchesMultiFilter(statusFilter, status)) return false;
      if (!q) return true;
      return (
        (acc.name || '').toLowerCase().includes(q) ||
        (acc.upiId || '').toLowerCase().includes(q) ||
        (acc.upiProvider || '').toLowerCase().includes(q)
      );
    });
  }, [balances.upiAccounts, search, providerFilter, statusFilter]);

  const openAdd = () => {
    setEditingAcc(null);
    setForm({
      ...EMPTY_FORM,
      linkedBankAccountId: balances.bankAccounts[0]?.id || '',
      isDefault: balances.upiAccounts.length === 0
    });
    setModalOpen(true);
  };

  const openEdit = (acc) => {
    setEditingAcc(acc);
    setForm({
      name: acc.name || '',
      upiId: acc.upiId || '',
      upiProvider: acc.upiProvider || 'PhonePe',
      linkedBankAccountId: acc.linkedBankAccountId || '',
      openingBalance: String(acc.openingBalance ?? ''),
      isDefault: Boolean(acc.isDefault),
      status: acc.status || 'ACTIVE',
      notes: acc.notes || ''
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.name.trim() || !form.upiId.trim()) {
      showToast('error', t('Display name and UPI VPA are required.'));
      return;
    }
    if (editingAcc && isOptimisticRecord(editingAcc)) {
      showToast('error', t('Could not save UPI account.'));
      return;
    }

    const editingTarget = editingAcc;
    const id = editingTarget ? getEntityId(editingTarget) : '';
    const isEdit = Boolean(id);
    const payload = {
      ...form,
      accountType: 'UPI',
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

    setModalOpen(false);
    setSaving(false);
    showToast('success', isEdit ? t('UPI account updated.') : t('UPI account added.'));

    void runOptimisticDomain({
      actions: [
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
        const url = isEdit ? `/api/financial-accounts/${id}` : '/api/financial-accounts';
        const config = {
          headers: { Authorization: `Bearer ${token}` },
          silent: true
        };
        const res = isEdit
          ? await apiClient.put(url, payload, config)
          : await apiClient.post(url, payload, config);
        return { res, data: getApiData(res) };
      },
      scope: 'cashBank',
      errorMessage: t('Could not save UPI account.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Could not save UPI account.'));
      }
    });
  };

  const openSettle = (upiAcc) => {
    setSettleTarget(upiAcc);
    setSettleAmount(String(Math.max(0, upiAcc.computedBalance || 0)));
    setSettleBankId(upiAcc.linkedBankAccountId || balances.bankAccounts[0]?.id || '');
    setSettleRef('');
  };

  const handleSettle = async (e) => {
    e.preventDefault();
    if (!settleTarget) return;
    const amt = Number(settleAmount);
    if (!amt || amt <= 0) {
      showToast('error', t('Enter a positive settlement amount.'));
      return;
    }

    const targetAcc = settleTarget;
    const targetBankId = settleBankId;
    const refVal = settleRef.trim();
    const noteText = t('UPI settlement from {{account}}', {
      account: targetAcc.upiId || targetAcc.name
    });
    const payload = {
      txnType: 'UPI_SETTLEMENT',
      direction: 'TRANSFER',
      date: formatCashBankIsoDate(new Date()),
      amount: amt,
      accountId: targetAcc.id,
      accountName: targetAcc.name,
      targetAccountId: targetBankId,
      paymentMode: 'UPI',
      referenceNumber: refVal,
      category: 'UPI Sweep to Bank',
      notes: noteText
    };
    const tempTxn = {
      ...payload,
      id: createOptimisticId('cbt'),
      entryNumber: 'CB-PENDING',
      createdAt: new Date().toISOString()
    };

    setSettleTarget(null);
    setSettling(false);
    showToast('success', t('UPI settlement recorded to bank account.'));

    void runOptimisticDomain({
      actions: [
        {
          type: 'create',
          domain: 'cashBankTxns',
          tempItem: tempTxn,
          resolveServerItem: (d) => d?.transaction
        }
      ],
      request: async () => {
        const res = await apiClient.post('/api/cash-bank-transactions', payload, {
          headers: { Authorization: `Bearer ${token}` },
          silent: true
        });
        return { res, data: getApiData(res) };
      },
      scope: 'cashBank',
      errorMessage: t('Settlement failed.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Settlement failed.'));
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
        showToast('success', t('UPI account deleted.'));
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
          <button
            type="button"
            onClick={openAdd}
            className="px-3.5 py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800 flex items-center gap-1.5 cursor-pointer"
          >
            <LuPlus className="w-[18px] h-[18px]" /> {t('Add UPI Account')}
          </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Total Unsettled UPI Wallet Balance')}</div>
          <div className="text-lg font-bold text-emerald-700 mt-1">
            ₹{balances.summary.upiBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Active UPI Handles')}</div>
          <div className="text-lg font-bold text-gray-900 mt-1">{balances.summary.upiCount}</div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Linked Bank Pool')}</div>
          <div className="text-lg font-bold text-gray-900 mt-1">
            ₹{balances.summary.bankBalance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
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
            placeholder={t('Search UPI handle, VPA ID, provider...')}
            className="w-full pl-8 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs focus:outline-hidden focus:bg-white focus:border-gray-900"
          />
        </div>
        <MultiSelectFilter
          label="Provider"
          allLabel="All Providers"
          options={UPI_PROVIDERS.map((p) => ({ value: p, label: p }))}
          selected={providerFilter}
          onChange={setProviderFilter}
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
        {filteredUpiAccounts.map((acc) => {
          const linkedBank = balances.bankAccounts.find((b) => String(b.id) === String(acc.linkedBankAccountId));
          return (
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
                  <p className="text-xs font-mono text-gray-500 truncate">{acc.upiId || '-'}</p>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-700 text-[10px] font-bold">
                  {acc.upiProvider || 'UPI'}
                </span>
              </div>

              <div className="bg-gray-50 rounded-xl p-3 space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className="text-gray-500">{t('Settlement Bank')}</span>
                  <span className="font-semibold text-gray-800">{linkedBank?.name || 'Not Linked'}</span>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-gray-200/70">
                  <span className="text-gray-600 font-semibold">{t('UPI Balance')}</span>
                  <span className="font-bold text-gray-900 text-sm">
                    ₹{Number(acc.computedBalance).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-1 border-t border-gray-100">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openSettle(acc)}
                    className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <LuArrowRightLeft className="w-[18px] h-[18px]" /> {t('Settle to Bank')}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenUpiBook?.(acc)}
                    className="text-xs font-semibold text-gray-600 hover:text-gray-900 flex items-center gap-1 cursor-pointer"
                  >
                    <LuBookOpen className="w-[18px] h-[18px]" /> {t('Ledger')}
                  </button>
                </div>
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => openEdit(acc)} className="p-1.5 rounded-md text-gray-500 hover:bg-gray-100 cursor-pointer">
                    <LuPenLine className="w-[18px] h-[18px]" />
                  </button>
                  <button type="button" onClick={() => setDeletingAcc(acc)} className="p-1.5 rounded-md text-rose-500 hover:bg-rose-50 cursor-pointer">
                    <LuTrash2 className="w-[18px] h-[18px]" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}

        {filteredUpiAccounts.length === 0 && (
          <div className="md:col-span-2 xl:col-span-3 bg-white rounded-2xl border border-gray-200/80 py-12 text-center text-xs text-gray-400">
            {balances.upiAccounts.length === 0
              ? t('No UPI accounts added yet. Click {{action}} to configure your QR VPA handles.', {
                  action: t('Add UPI Account'),
                })
              : t('No matching UPI accounts found.')}
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100">
              <h3 className="text-sm font-bold text-gray-900">
                {editingAcc ? t('Edit UPI Account') : t('Add UPI Account')}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer">
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Display Label *')}</label>
                <input
                  type="text"
                  required
                  placeholder={t('e.g. Counter PhonePe QR')}
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-gray-200"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('UPI ID / VPA *')}</label>
                <input
                  type="text"
                  required
                  placeholder={t('storename@okicici')}
                  value={form.upiId}
                  onChange={(e) => setForm((f) => ({ ...f, upiId: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-gray-200 font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Provider')}</label>
                  <select
                    value={form.upiProvider}
                    onChange={(e) => setForm((f) => ({ ...f, upiProvider: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white"
                  >
                    {UPI_PROVIDERS.map((p) => (
                      <option key={p} value={p}>{t(p)}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Opening Balance (₹)')}</label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.openingBalance}
                    onChange={(e) => setForm((f) => ({ ...f, openingBalance: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Linked Bank Account (Settlement)')}</label>
                <select
                  value={form.linkedBankAccountId}
                  onChange={(e) => setForm((f) => ({ ...f, linkedBankAccountId: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white"
                >
                  <option value="">{t('-- Optional --')}</option>
                  {balances.bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>{b.name} ({b.bankName || t('Bank')})</option>
                  ))}
                </select>
              </div>
              <label className="flex items-center gap-2 cursor-pointer text-gray-700">
                <input
                  type="checkbox"
                  checked={form.isDefault}
                  onChange={(e) => setForm((f) => ({ ...f, isDefault: e.target.checked }))}
                />
                {t('Default UPI wallet for POS UPI collections')}
              </label>
              <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-lg border border-gray-200 font-semibold text-gray-700 cursor-pointer">
                  {t('Cancel')}
                </button>
                <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-gray-900 text-white font-semibold hover:bg-gray-800 disabled:opacity-60 cursor-pointer">
                  {saving ? t('Saving...') : t('Save UPI')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {settleTarget && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100">
              <h3 className="text-sm font-bold text-gray-900">{t('Settle UPI Wallet to Bank')}</h3>
              <button type="button" onClick={() => setSettleTarget(null)} className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer">
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <form onSubmit={handleSettle} className="p-5 space-y-3 text-xs">
              <p className="text-gray-600">
                {t('Sweep funds from {{name}} ({{upiId}}) into your bank account.', {
                  name: settleTarget.name,
                  upiId: settleTarget.upiId,
                })}
              </p>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Settlement Amount (₹) *')}</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={settleAmount}
                  onChange={(e) => setSettleAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-gray-200 font-bold"
                />
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Destination Bank Account')}</label>
                <select
                  value={settleBankId}
                  onChange={(e) => setSettleBankId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white"
                >
                  {balances.bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                  {balances.bankAccounts.length === 0 && <option value="">{t('Primary Bank')}</option>}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Settlement / UTR Ref')}</label>
                <input
                  type="text"
                  placeholder={t('Optional UTR reference')}
                  value={settleRef}
                  onChange={(e) => setSettleRef(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-gray-200"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
                <button type="button" onClick={() => setSettleTarget(null)} className="px-4 py-2 rounded-lg border border-gray-200 font-semibold text-gray-700 cursor-pointer">
                  {t('Cancel')}
                </button>
                <button type="submit" disabled={settling} className="px-4 py-2 rounded-lg bg-emerald-600 text-white font-semibold hover:bg-emerald-700 disabled:opacity-60 cursor-pointer">
                  {settling ? t('Settling...') : t('Confirm Settlement')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deletingAcc && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-xl w-full max-w-md p-5 space-y-4">
            <h3 className="text-sm font-bold text-gray-900">{t('Delete UPI Account')}</h3>
            <p className="text-xs text-gray-600">
              {t('Remove {{name}}?', { name: deletingAcc.name })}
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
