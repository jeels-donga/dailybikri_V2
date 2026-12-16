import React, { useMemo, useState } from 'react';
import {
  LuPlus,
  LuSearch,
  LuPenLine,
  LuTrash2,
  LuBookOpen,
  LuX,
  LuDownload
} from 'react-icons/lu';
import {
  ACCOUNT_TYPES,
  buildAccountingLedger,
  computeTrialBalance
} from '../../shared/accountingAutomation';
import { toggleMultiFilterValue } from '../../shared/filterUtils';
import { usePageHeader } from '../utils/pageHeader';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { VirtualizedList, VirtualizedTable } from './common/VirtualizedList';
import { apiClient, getApiData } from '../utils/apiClient';

const TYPE_META = {
  ASSET: { label: 'Assets', badge: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30', hint: '1000–1999' },
  LIABILITY: { label: 'Liabilities', badge: 'bg-rose-500/15 text-rose-500 border-rose-500/30', hint: '2000–2999' },
  EQUITY: { label: 'Equity & Capital', badge: 'bg-indigo-500/15 text-indigo-500 border-indigo-500/30', hint: '3000–3999' },
  INCOME: { label: 'Income / Revenue', badge: 'bg-sky-500/15 text-sky-500 border-sky-500/30', hint: '4000–4999' },
  EXPENSE: { label: 'Expenses / COGS', badge: 'bg-amber-500/15 text-amber-500 border-amber-500/30', hint: '5000–5999' }
};

function fmtAmt(n) {
  return `₹${Math.abs(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function ChartOfAccountsScreen({
  ledgerAccounts = [],
  journalEntries = [],
  accountNotes = [],
  financialAccounts = [],
  cashBankTxns = [],
  invoices = [],
  sellReturns = [],
  purchases = [],
  purchaseReturns = [],
  purchasePayments = [],
  expenses = [],
  khataEntries = [],
  token,
  onRefresh,
  onOpenGeneralLedger
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  const [typeFilters, setTypeFilters] = useState([]);
  const [nonZeroOnly, setNonZeroOnly] = useState(false);
  const [originFilter, setOriginFilter] = useState('all'); // 'all' | 'system' | 'custom'
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);

  const [form, setForm] = useState({
    code: '',
    name: '',
    accountType: 'EXPENSE',
    subGroup: 'Indirect Expenses',
    normalBalance: 'DEBIT',
    openingBalance: '0',
    description: '',
    status: 'ACTIVE'
  });

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const enrichedAccounts = useMemo(() => {
    const built = buildAccountingLedger({
      accounts: ledgerAccounts,
      journalEntries,
      accountNotes,
      financialAccounts,
      cashBankTxns,
      invoices,
      sellReturns,
      purchases,
      purchaseReturns,
      purchasePayments,
      expenses,
      khataEntries
    });
    const tb = computeTrialBalance({ accounts: built.accounts, vouchers: built.vouchers, range: 'all' });
    const rowMap = new Map();
    (tb.rows || []).forEach((r) => rowMap.set(String(r.code), r));

    return built.accounts
      .map((acc) => {
        const row = rowMap.get(String(acc.code));
        const totalDebit = row?.totalDebit || 0;
        const totalCredit = row?.totalCredit || 0;
        const isDebitNormal = acc.normalBalance === 'DEBIT' || ['ASSET', 'EXPENSE'].includes(acc.accountType);
        const currentBalance = isDebitNormal ? totalDebit - totalCredit : totalCredit - totalDebit;
        const balanceSide = currentBalance >= 0 ? (isDebitNormal ? 'Dr' : 'Cr') : (isDebitNormal ? 'Cr' : 'Dr');
        return {
          ...acc,
          totalDebit,
          totalCredit,
          currentBalance: Math.round(currentBalance * 100) / 100,
          balanceSide
        };
      })
      .sort((a, b) => String(a.code).localeCompare(String(b.code)));
  }, [
    ledgerAccounts, journalEntries, accountNotes, financialAccounts,
    cashBankTxns, invoices, sellReturns, purchases, purchaseReturns,
    purchasePayments, expenses, khataEntries
  ]);
  usePageHeader(
    'Chart of Accounts',
    t('{{count}} double-entry ledger accounts across Assets, Liabilities, Equity, Income & Expenses', {
      count: enrichedAccounts.length,
    })
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedAccounts.filter((acc) => {
      if (typeFilters.length > 0 && !typeFilters.includes(acc.accountType)) return false;
      if (nonZeroOnly && Math.abs(Number(acc.currentBalance) || 0) <= 0.01) return false;
      if (originFilter === 'system' && !acc.isSystem) return false;
      if (originFilter === 'custom' && acc.isSystem) return false;
      if (!q) return true;
      return (
        String(acc.code).toLowerCase().includes(q) ||
        String(acc.name).toLowerCase().includes(q) ||
        String(acc.subGroup || '').toLowerCase().includes(q)
      );
    });
  }, [enrichedAccounts, typeFilters, nonZeroOnly, originFilter, search]);

  const summaryByType = useMemo(() => {
    const res = {};
    ACCOUNT_TYPES.forEach((t) => { res[t] = { count: 0, net: 0 }; });
    enrichedAccounts.forEach((a) => {
      if (!res[a.accountType]) res[a.accountType] = { count: 0, net: 0 };
      res[a.accountType].count += 1;
      res[a.accountType].net = Math.round((res[a.accountType].net + a.currentBalance) * 100) / 100;
    });
    return res;
  }, [enrichedAccounts]);

  const openCreateModal = () => {
    const defaultType = typeFilters.length === 1 ? typeFilters[0] : 'EXPENSE';
    setEditing(null);
    setForm({
      code: '',
      name: '',
      accountType: defaultType,
      subGroup: defaultType === 'ASSET' ? 'Current Assets' : defaultType === 'LIABILITY' ? 'Current Liabilities' : 'General',
      normalBalance: defaultType === 'ASSET' || defaultType === 'EXPENSE' ? 'DEBIT' : 'CREDIT',
      openingBalance: '0',
      description: '',
      status: 'ACTIVE'
    });
    setModalOpen(true);
  };

  const openEditModal = (acc) => {
    setEditing(acc);
    setForm({
      code: acc.code || '',
      name: acc.name || '',
      accountType: acc.accountType || 'EXPENSE',
      subGroup: acc.subGroup || 'General',
      normalBalance: acc.normalBalance || 'DEBIT',
      openingBalance: String(acc.openingBalance ?? 0),
      description: acc.description || '',
      status: acc.status || 'ACTIVE'
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!form.code.trim() || !form.name.trim()) {
      showToast('error', t('Account code and name are required.'));
      return;
    }
    if (editing && isOptimisticRecord(editing)) {
      showToast('error', t('Could not save account.'));
      return;
    }

    const editingTarget = editing;
    const rawId = editingTarget ? getEntityId(editingTarget) : '';
    const hasPersistedId = Boolean(editingTarget && /^[0-9a-fA-F]{24}$/.test(rawId));
    const url = hasPersistedId ? `/api/chart-of-accounts/${rawId}` : '/api/chart-of-accounts';
    const method = hasPersistedId ? 'PUT' : 'POST';
    const payload = {
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      accountType: form.accountType,
      subGroup: form.subGroup.trim() || 'General',
      normalBalance: form.normalBalance,
      openingBalance: Number(form.openingBalance) || 0,
      description: form.description.trim(),
      status: form.status
    };
    const tempAcc = hasPersistedId
      ? {
          ...editingTarget,
          ...payload,
          id: rawId,
          _id: editingTarget._id || rawId,
          updatedAt: new Date().toISOString()
        }
      : {
          ...payload,
          id: createOptimisticId('coa'),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };

    setModalOpen(false);
    setSaving(false);
    showToast('success', hasPersistedId ? t('Ledger account updated.') : t('Ledger account created.'));

    void runOptimisticDomain({
      actions: [
        hasPersistedId
          ? {
              type: 'update',
              domain: 'ledgerAccounts',
              targetId: rawId,
              patch: tempAcc,
              resolveServerItem: (d) => d?.account || d?.ledgerAccount
            }
          : {
              type: 'create',
              domain: 'ledgerAccounts',
              tempItem: tempAcc,
              resolveServerItem: (d) => d?.account || d?.ledgerAccount
            }
      ],
      request: async () => {
        const res = await apiClient.request({
          url,
          method,
          data: payload,
          headers: { Authorization: `Bearer ${token}` },
          silent: true
        });
        return { res, data: getApiData(res) };
      },
      scope: 'accounting',
      errorMessage: t('Could not save account.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Could not save account.'));
      }
    });
  };

  const handleDelete = async (acc) => {
    if (acc.isSystem) {
      showToast('error', t('System accounts cannot be deleted.'));
      return;
    }
    const id = acc.id || acc._id;
    if (!/^[0-9a-fA-F]{24}$/.test(String(id || ''))) return;
    if (!window.confirm(t('Delete account {{code}} — {{name}}?', { code: acc.code, name: acc.name }))) return;
    try {
      const res = await apiClient.delete(`/api/chart-of-accounts/${id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = getApiData(res);
      if (res.ok && data.success) {
        showToast('success', data.message || t('Account deleted.'));
        onRefresh?.();
      } else {
        showToast('error', data.message || t('Could not delete account.'));
      }
    } catch {
      showToast('error', t('Network error.'));
    }
  };

  const handleExportCsv = () => {
    const headers = ['Code', 'Account Name', 'Type', 'Sub-Group', 'Normal Balance', 'Opening Balance', 'Total Debit', 'Total Credit', 'Current Balance', 'Side'];
    const lines = filtered.map((a) => [
      a.code,
      `"${String(a.name).replace(/"/g, '""')}"`,
      a.accountType,
      `"${String(a.subGroup || '').replace(/"/g, '""')}"`,
      a.normalBalance,
      a.openingBalance || 0,
      a.totalDebit || 0,
      a.totalCredit || 0,
      Math.abs(a.currentBalance || 0),
      a.balanceSide
    ].join(','));
    const blob = new Blob([[headers.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'chart-of-accounts.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {toast && (
        <div
          className={`px-4 py-3 rounded-xl text-sm font-medium border ${
            toast.type === 'error'
              ? 'bg-rose-500/10 border-rose-500/30 text-rose-500'
              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-500'
          }`}
        >
          {toast.message}
        </div>
      )}

      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-end gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 sm:p-3.5">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <LuDownload className="w-[18px] h-[18px]" /> {t('Export CSV')}
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-indigo-600 text-white hover:bg-indigo-700 shadow-sm"
          >
            <LuPlus className="w-[18px] h-[18px]" /> {t('Add Ledger Account')}
          </button>
      </div>

      {/* Category Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {ACCOUNT_TYPES.map((accType) => {
          const meta = TYPE_META[accType];
          const stat = summaryByType[accType] || { count: 0, net: 0 };
          const active = typeFilters.includes(accType);
          return (
            <button
              key={accType}
              type="button"
              onClick={() => setTypeFilters((prev) => toggleMultiFilterValue(prev, accType))}
              className={`text-left p-3.5 rounded-2xl border transition cursor-pointer ${
                active
                  ? 'bg-indigo-600/10 border-indigo-500 ring-1 ring-indigo-500/40'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className={`px-2 py-0.5 text-[10px] font-semibold rounded-full border ${meta.badge}`}>
                  {t(meta.label)}
                </span>
                <span className="text-[11px] text-slate-400">{stat.count}</span>
              </div>
              <div className="text-sm font-bold text-slate-900 dark:text-white tabular-nums mt-1">
                {fmtAmt(stat.net)}
              </div>
              <div className="text-[11px] text-slate-400">{t('Codes {{hint}}', { hint: meta.hint })}</div>
            </button>
          );
        })}
      </div>

      {/* Search & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTypeFilters([])}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer ${
              typeFilters.length === 0
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
            }`}
          >
            {t('All ({{count}})', { count: enrichedAccounts.length })}
          </button>
          {ACCOUNT_TYPES.map((acctType) => {
            const active = typeFilters.includes(acctType);
            return (
              <button
                key={acctType}
                type="button"
                onClick={() => setTypeFilters((prev) => toggleMultiFilterValue(prev, acctType))}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                }`}
              >
                {t(TYPE_META[acctType].label)}
              </button>
            );
          })}
          <select
            value={originFilter}
            onChange={(e) => setOriginFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-xl text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
          >
            <option value="all">{t('All Accounts')}</option>
            <option value="system">{t('System')}</option>
            <option value="custom">{t('Custom')}</option>
          </select>
          <button
            type="button"
            onClick={() => setNonZeroOnly((v) => !v)}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium border cursor-pointer ${
              nonZeroOnly
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
            }`}
          >
            {t('Non-Zero Only')}
          </button>
        </div>

        <div className="relative w-full sm:w-72">
          <LuSearch className="w-[18px] h-[18px] text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('Search account code, name, group...')}
            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
          />
        </div>
      </div>

      {/* Accounts Table & Mobile Cards */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="md:hidden text-xs">
          <VirtualizedList
            items={filtered}
            estimateSize={128}
            getItemKey={(acc) => acc.code}
            ariaLabel={t('Chart of Accounts')}
            empty={
              <div className="py-10 px-4 text-center text-slate-400">
                {t('No matching ledger accounts found.')}
              </div>
            }
            renderItem={(acc) => {
              const meta = TYPE_META[acc.accountType] || TYPE_META.EXPENSE;
              return (
                <div className="p-3.5 space-y-2 border-b border-slate-100 dark:border-slate-800/80">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">{acc.code}</span>
                        <span className={`px-2 py-0.5 text-[10px] font-semibold rounded-full border ${meta.badge}`}>
                          {t(acc.accountType)}
                        </span>
                        {acc.isSystem && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                            {t('System')}
                          </span>
                        )}
                        {acc.status === 'INACTIVE' && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-500">
                            {t('Inactive')}
                          </span>
                        )}
                      </div>
                      <p className="font-medium text-slate-900 dark:text-white mt-0.5">{t(acc.name)}</p>
                      <p className="text-[11px] text-slate-500">{t(acc.subGroup)}</p>
                      {acc.description && (
                        <p className="text-[11px] text-slate-400 mt-0.5">{acc.description}</p>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <div className="tabular-nums font-bold text-slate-900 dark:text-white">
                        {fmtAmt(acc.currentBalance)}{' '}
                        <span className="text-[10px] font-bold text-indigo-500">{t(acc.balanceSide)}</span>
                      </div>
                      <div className="text-[10px] text-slate-400">{t('Net Balance')}</div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 dark:border-slate-800/60">
                    <div className="flex items-center gap-3 text-[11px] text-slate-500 tabular-nums">
                      <span>{t('Dr')}: {fmtAmt(acc.totalDebit)}</span>
                      <span>{t('Cr')}: {fmtAmt(acc.totalCredit)}</span>
                    </div>
                    <div className="inline-flex items-center gap-1">
                      {onOpenGeneralLedger && (
                        <button
                          type="button"
                          onClick={() => onOpenGeneralLedger(acc.code)}
                          title={t('Open General Ledger')}
                          className="p-1.5 rounded-lg text-indigo-500 hover:bg-indigo-500/10"
                        >
                          <LuBookOpen className="w-[18px] h-[18px]" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditModal(acc)}
                        title={t('Edit Account')}
                        className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <LuPenLine className="w-[18px] h-[18px]" />
                      </button>
                      {!acc.isSystem && (
                        <button
                          type="button"
                          onClick={() => handleDelete(acc)}
                          title={t('Delete Account')}
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10"
                        >
                          <LuTrash2 className="w-[18px] h-[18px]" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            }}
          />
        </div>
        <div className="hidden md:block">
          <VirtualizedTable
            items={filtered}
            estimateSize={48}
            getItemKey={(acc) => acc.code}
            colSpan={8}
            ariaLabel={t('Chart of Accounts')}
            tableClassName="w-full text-left border-collapse"
            bodyClassName="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs"
            emptyContent={
              <div className="py-10 text-center text-slate-400">
                {t('No matching ledger accounts found.')}
              </div>
            }
            header={
              <thead className="sticky top-0 z-10">
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">{t('Code')}</th>
                  <th className="py-3 px-4">{t('Account Name')}</th>
                  <th className="py-3 px-4">{t('Type')}</th>
                  <th className="py-3 px-4">{t('Sub-Group')}</th>
                  <th className="py-3 px-4 text-right">{t('Total Debit')}</th>
                  <th className="py-3 px-4 text-right">{t('Total Credit')}</th>
                  <th className="py-3 px-4 text-right">{t('Net Balance')}</th>
                  <th className="py-3 px-4 text-right">{t('Actions')}</th>
                </tr>
              </thead>
            }
            rowClassName="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
            renderCells={(acc) => {
              const meta = TYPE_META[acc.accountType] || TYPE_META.EXPENSE;
              return (
                <>
                  <td className="py-3 px-4 font-mono font-semibold text-slate-800 dark:text-slate-100">
                    {acc.code}
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-900 dark:text-white flex items-center gap-2">
                      {t(acc.name)}
                      {acc.isSystem && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                          {t('System')}
                        </span>
                      )}
                      {acc.status === 'INACTIVE' && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-500">
                          {t('Inactive')}
                        </span>
                      )}
                    </div>
                    {acc.description && (
                      <div className="text-[11px] text-slate-400 mt-0.5">{t(acc.description)}</div>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <span className={`px-2 py-0.5 text-[10px] font-semibold rounded-full border ${meta.badge}`}>
                      {t(acc.accountType)}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{t(acc.subGroup)}</td>
                  <td className="py-3 px-4 text-right tabular-nums text-slate-600 dark:text-slate-300">
                    {fmtAmt(acc.totalDebit)}
                  </td>
                  <td className="py-3 px-4 text-right tabular-nums text-slate-600 dark:text-slate-300">
                    {fmtAmt(acc.totalCredit)}
                  </td>
                  <td className="py-3 px-4 text-right tabular-nums font-semibold text-slate-900 dark:text-white">
                    {fmtAmt(acc.currentBalance)}{' '}
                    <span className="text-[10px] font-bold text-indigo-500">{t(acc.balanceSide)}</span>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-1">
                      {onOpenGeneralLedger && (
                        <button
                          type="button"
                          onClick={() => onOpenGeneralLedger(acc.code)}
                          title={t('Open General Ledger')}
                          className="p-1.5 rounded-lg text-indigo-500 hover:bg-indigo-500/10"
                        >
                          <LuBookOpen className="w-[18px] h-[18px]" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditModal(acc)}
                        title={t('Edit Account')}
                        className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <LuPenLine className="w-[18px] h-[18px]" />
                      </button>
                      {!acc.isSystem && (
                        <button
                          type="button"
                          onClick={() => handleDelete(acc)}
                          title={t('Delete Account')}
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-500/10"
                        >
                          <LuTrash2 className="w-[18px] h-[18px]" />
                        </button>
                      )}
                    </div>
                  </td>
                </>
              );
            }}
          />
        </div>
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                {editing ? t('Edit Account {{code}}', { code: editing.code }) : t('New Ledger Account')}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">{t('Account Code *')}</label>
                  <input
                    type="text"
                    required
                    disabled={Boolean(editing)}
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value })}
                    placeholder={t('e.g. 5050')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">{t('Account Type *')}</label>
                  <select
                    disabled={Boolean(editing?.isSystem)}
                    value={form.accountType}
                    onChange={(e) => {
                      const nextType = e.target.value;
                      setForm({
                        ...form,
                        accountType: nextType,
                        normalBalance: ['ASSET', 'EXPENSE'].includes(nextType) ? 'DEBIT' : 'CREDIT'
                      });
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                  >
                    {ACCOUNT_TYPES.map((accType) => (
                      <option key={accType} value={accType}>{t(accType)}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">{t('Account Name *')}</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder={t('e.g. Shop Electricity & Internet')}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">{t('Sub-Group')}</label>
                  <input
                    type="text"
                    value={form.subGroup}
                    onChange={(e) => setForm({ ...form, subGroup: e.target.value })}
                    placeholder={t('e.g. Indirect Expenses')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">{t('Opening Balance (₹)')}</label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.openingBalance}
                    onChange={(e) => setForm({ ...form, openingBalance: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">{t('Description')}</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder={t('Optional notes about what gets posted here...')}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-semibold hover:bg-indigo-700 disabled:opacity-50"
                >
                  {saving ? t('Saving...') : t('Save Account')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
