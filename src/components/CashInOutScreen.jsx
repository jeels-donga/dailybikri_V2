import React, { useMemo, useState } from 'react';
import {
  LuArrowUpRight,
  LuPlus,
  LuPenLine,
  LuTrash2,
  LuSearch,
  LuDownload,
  LuX,
  LuCircleCheckBig,
  LuTriangleAlert
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
import { usePageHeader } from '../utils/pageHeader';
import {
  CASH_IN_OUT_CATEGORIES,
  buildUnifiedCashBankLedger,
  computeCashBankAccountBalances,
  formatCashBankIsoDate
} from '../../shared/cashBankAutomation';
import {
  SHORT_DATE_RANGE_PRESETS,
  isDateInFilterRange,
  matchesMultiFilter,
  toggleMultiFilterValue
} from '../../shared/filterUtils';
import MultiSelectFilter from './common/MultiSelectFilter';
import DateRangeFilterBar from './common/DateRangeFilterBar';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId, getEntityId, isOptimisticRecord } from '../utils/liveSync';
import { apiClient, getApiData } from '../utils/apiClient';

const EMPTY_FORM = {
  txnType: 'CASH_IN',
  amount: '',
  date: formatCashBankIsoDate(new Date()),
  accountId: '',
  paymentMode: 'Cash',
  category: 'Counter Float',
  partyName: '',
  referenceNumber: '',
  notes: ''
};

export default function CashInOutScreen({
  accounts = [],
  cashBankTxns = [],
  invoices = [],
  sellReturns = [],
  purchasePayments = [],
  purchaseReturns = [],
  expenses = [],
  khataEntries = [],
  token,
  onRefresh
}) {
  const { t } = useTranslation();
  const { runOptimisticDomain } = useOptimistic();
  usePageHeader('Cash In / Cash Out', 'Record manual drawer float, owner capital, drawings & miscellaneous receipts');
  const [search, setSearch] = useState('');
  const [typeFilters, setTypeFilters] = useState([]);
  const [categoryFilters, setCategoryFilters] = useState([]);
  const [accountFilters, setAccountFilters] = useState([]);
  const [dateRange, setDateRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deletingTx, setDeletingTx] = useState(null);
  const [toast, setToast] = useState(null);

  const showToast = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const { balances } = useMemo(() => {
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
    return {
      balances: computeCashBankAccountBalances({ accounts, chronological: ledger.allChronological })
    };
  }, [accounts, cashBankTxns, invoices, sellReturns, purchasePayments, purchaseReturns, expenses, khataEntries]);

  const cashInOutRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (cashBankTxns || []).filter((tx) => {
      if (!['CASH_IN', 'CASH_OUT', 'ADJUSTMENT'].includes(tx.txnType)) return false;
      if (!matchesMultiFilter(typeFilters, tx.txnType)) return false;
      if (categoryFilters.length > 0 && !matchesMultiFilter(categoryFilters, tx.category || '')) return false;
      if (accountFilters.length > 0 && !matchesMultiFilter(accountFilters, String(tx.accountId || tx.accountName || ''))) {
        return false;
      }
      if (!isDateInFilterRange(tx.date || tx.createdAt, dateRange, customStartDate, customEndDate)) {
        return false;
      }
      if (!q) return true;
      return (
        (tx.entryNumber || '').toLowerCase().includes(q) ||
        (tx.category || '').toLowerCase().includes(q) ||
        (tx.partyName || '').toLowerCase().includes(q) ||
        (tx.accountName || '').toLowerCase().includes(q) ||
        (tx.notes || '').toLowerCase().includes(q)
      );
    });
  }, [cashBankTxns, typeFilters, categoryFilters, accountFilters, dateRange, customStartDate, customEndDate, search]);

  const metrics = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    (cashBankTxns || []).forEach((tx) => {
      if (tx.txnType === 'CASH_IN') totalIn += Number(tx.amount) || 0;
      else if (tx.txnType === 'CASH_OUT') totalOut += Number(tx.amount) || 0;
    });
    return {
      totalIn: Math.round(totalIn * 100) / 100,
      totalOut: Math.round(totalOut * 100) / 100,
      netManual: Math.round((totalIn - totalOut) * 100) / 100,
      cashInHand: balances.summary.cashInHand
    };
  }, [cashBankTxns, balances]);

  const { slice: pagedRows, totalItems, totalPages, safePage } = useMemo(
    () => paginate(cashInOutRows, page, pageSize),
    [cashInOutRows, page, pageSize]
  );

  const openModal = (defaultType = 'CASH_IN', tx = null) => {
    const defaultCash = balances.accounts.find((a) => a.accountType === 'CASH') || balances.accounts[0];
    if (tx) {
      setEditingTx(tx);
      setForm({
        txnType: tx.txnType,
        amount: String(tx.amount || ''),
        date: formatCashBankIsoDate(tx.date || tx.createdAt),
        accountId: tx.accountId || defaultCash?.id || '',
        paymentMode: tx.paymentMode || 'Cash',
        category: tx.category || 'Counter Float',
        partyName: tx.partyName || '',
        referenceNumber: tx.referenceNumber || '',
        notes: tx.notes || ''
      });
    } else {
      setEditingTx(null);
      setForm({
        ...EMPTY_FORM,
        txnType: defaultType,
        category: defaultType === 'CASH_IN' ? 'Counter Float' : 'Owner Drawings',
        accountId: defaultCash?.id || '',
        date: formatCashBankIsoDate(new Date())
      });
    }
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const amt = Number(form.amount);
    if (!amt || amt <= 0) {
      showToast('error', t('Enter a valid amount greater than 0.'));
      return;
    }
    if (editingTx && isOptimisticRecord(editingTx)) {
      showToast('error', t('Could not save entry.'));
      return;
    }

    const editingTarget = editingTx;
    const id = editingTarget ? getEntityId(editingTarget) : '';
    const isEdit = Boolean(id);
    const payload = {
      ...form,
      direction: form.txnType === 'CASH_OUT' ? 'OUT' : 'IN',
      amount: amt
    };
    const tempTx = isEdit
      ? {
          ...editingTarget,
          ...payload,
          id,
          _id: editingTarget._id || id,
          updatedAt: new Date().toISOString()
        }
      : {
          ...payload,
          id: createOptimisticId('cbt'),
          entryNumber: 'CB-PENDING',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };

    setModalOpen(false);
    setSaving(false);
    showToast('success', isEdit ? t('Cash entry updated.') : t('Cash entry recorded.'));

    void runOptimisticDomain({
      actions: [
        isEdit
          ? {
              type: 'update',
              domain: 'cashBankTxns',
              targetId: id,
              patch: tempTx,
              resolveServerItem: (d) => d?.transaction
            }
          : {
              type: 'create',
              domain: 'cashBankTxns',
              tempItem: tempTx,
              resolveServerItem: (d) => d?.transaction
            }
      ],
      request: async () => {
        const url = id ? `/api/cash-bank-transactions/${id}` : '/api/cash-bank-transactions';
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
      errorMessage: t('Could not save entry.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Could not save entry.'));
      }
    });
  };

  const handleDelete = async () => {
    if (!deletingTx) return;
    try {
      const res = await apiClient.delete(`/api/cash-bank-transactions/${deletingTx.id || deletingTx._id}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        showToast('success', t('Entry deleted.'));
        setDeletingTx(null);
        onRefresh?.();
      }
    } catch {
      showToast('error', t('Delete failed.'));
    }
  };

  const handleExportCsv = () => {
    const headers = ['Entry #', 'Date', 'Type', 'Account', 'Category', 'Party', 'Mode', 'Amount', 'Reference', 'Notes'];
    const lines = cashInOutRows.map((r) => [
      r.entryNumber,
      formatCashBankIsoDate(r.date || r.createdAt),
      r.txnType,
      `"${r.accountName || ''}"`,
      `"${r.category || ''}"`,
      `"${r.partyName || ''}"`,
      r.paymentMode || 'Cash',
      r.amount,
      `"${r.referenceNumber || ''}"`,
      `"${String(r.notes || '').replace(/"/g, '""')}"`
    ]);
    const csv = [headers.join(','), ...lines.map((l) => l.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cash_in_out_${formatCashBankIsoDate(new Date())}.csv`;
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
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 flex items-center gap-1.5 cursor-pointer"
          >
            <LuDownload className="w-[18px] h-[18px]" /> {t('CSV')}
          </button>
          <button
            type="button"
            onClick={() => openModal('CASH_IN')}
            className="px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 flex items-center gap-1 cursor-pointer"
          >
            <LuPlus className="w-[18px] h-[18px]" /> {t('Cash In (+)')}
          </button>
          <button
            type="button"
            onClick={() => openModal('CASH_OUT')}
            className="px-3 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 flex items-center gap-1 cursor-pointer"
          >
            <LuArrowUpRight className="w-[18px] h-[18px]" /> {t('Cash Out (-)')}
          </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Live Cash-in-Hand')}</div>
          <div className="text-lg font-bold text-gray-900 mt-1">
            ₹{metrics.cashInHand.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Manual Cash In')}</div>
          <div className="text-lg font-bold text-emerald-700 mt-1">
            +₹{metrics.totalIn.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Manual Cash Out')}</div>
          <div className="text-lg font-bold text-rose-700 mt-1">
            -₹{metrics.totalOut.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Net Manual Cash')}</div>
          <div className="text-lg font-bold text-gray-900 mt-1">
            ₹{metrics.netManual.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-gray-200/80 p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-full sm:w-auto sm:flex-1 sm:min-w-[220px] relative">
            <LuSearch className="w-[18px] h-[18px] text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={t('Search voucher #, category, party, account, notes...')}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="w-full pl-8 pr-3 py-2 rounded-lg border border-gray-200 text-xs focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              setTypeFilters([]);
              setPage(1);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
              typeFilters.length === 0
                ? 'bg-gray-900 text-white border-gray-900'
                : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
            }`}
          >
            {t('All Entries')}
          </button>
          {[
            { id: 'CASH_IN', label: t('Cash In (+)') },
            { id: 'CASH_OUT', label: t('Cash Out (-)') }
          ].map((f) => {
            const active = typeFilters.includes(f.id);
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setTypeFilters((prev) => toggleMultiFilterValue(prev, f.id));
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                  active
                    ? 'bg-gray-900 text-white border-gray-900'
                    : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-100">
          <DateRangeFilterBar
            range={dateRange}
            onRangeChange={(v) => { setDateRange(v); setPage(1); }}
            customStartDate={customStartDate}
            onCustomStartChange={(v) => { setCustomStartDate(v); setPage(1); }}
            customEndDate={customEndDate}
            onCustomEndChange={(v) => { setCustomEndDate(v); setPage(1); }}
            presets={SHORT_DATE_RANGE_PRESETS}
          />
          <MultiSelectFilter
            label={t('Category')}
            allLabel={t('All Categories')}
            searchable
            selected={categoryFilters}
            onChange={(vals) => { setCategoryFilters(vals); setPage(1); }}
            options={CASH_IN_OUT_CATEGORIES.map((c) => ({ value: c, label: t(c) }))}
          />
          <MultiSelectFilter
            label={t('Account')}
            allLabel={t('All Accounts')}
            selected={accountFilters}
            onChange={(vals) => { setAccountFilters(vals); setPage(1); }}
            options={(accounts || []).map((a) => ({
              value: String(a.id || a._id),
              label: a.accountName
            }))}
          />
          {(search || typeFilters.length > 0 || categoryFilters.length > 0 || accountFilters.length > 0 || dateRange !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setTypeFilters([]);
                setCategoryFilters([]);
                setAccountFilters([]);
                setDateRange('all');
                setCustomStartDate('');
                setCustomEndDate('');
                setPage(1);
              }}
              className="px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 rounded-lg border border-rose-200 cursor-pointer ml-auto"
            >
              {t('Clear Filters')}
            </button>
          )}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-gray-200/80 overflow-hidden">
        <div className="md:hidden divide-y divide-gray-100 text-xs">
          {pagedRows.map((tx) => {
            const isOut = tx.txnType === 'CASH_OUT' || tx.direction === 'OUT';
            return (
              <div key={tx.id || tx._id} className="p-3.5 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-bold text-gray-900">{tx.entryNumber}</span>
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          isOut
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        }`}
                      >
                        {isOut ? t('CASH OUT') : t('CASH IN')}
                      </span>
                    </div>
                    <p className="font-semibold text-gray-900 mt-1">{tx.category ? t(tx.category) : '-'}</p>
                    <p className="text-[11px] text-gray-500">
                      {formatCashBankIsoDate(tx.date || tx.createdAt)} • {tx.accountName || t('Cash Drawer')} ({t(tx.paymentMode || 'Cash')})
                    </p>
                    {(tx.partyName || tx.notes) && (
                      <p className="text-[11px] text-gray-500">
                        {tx.partyName ? `${tx.partyName} ` : ''}{tx.notes ? `• ${tx.notes}` : ''}
                      </p>
                    )}
                  </div>
                  <div className="text-right shrink-0 space-y-1.5">
                    <p className={`font-bold tabular-nums ${isOut ? 'text-rose-700' : 'text-emerald-700'}`}>
                      {isOut ? '-' : '+'}₹{Number(tx.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </p>
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => openModal(tx.txnType, tx)}
                        className="p-1.5 rounded-md text-gray-500 hover:bg-gray-100 cursor-pointer"
                      >
                        <LuPenLine className="w-[18px] h-[18px]" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingTx(tx)}
                        className="p-1.5 rounded-md text-rose-500 hover:bg-rose-50 cursor-pointer"
                      >
                        <LuTrash2 className="w-[18px] h-[18px]" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
          {pagedRows.length === 0 && (
            <div className="py-12 px-4 text-center text-gray-400 text-xs">
              {t('No manual Cash In / Cash Out entries recorded yet.')}
            </div>
          )}
        </div>
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-gray-500 font-semibold">
                <th className="py-2.5 px-3.5">{t('Date & Ref')}</th>
                <th className="py-2.5 px-3.5">{t('Type')}</th>
                <th className="py-2.5 px-3.5">{t('Account')}</th>
                <th className="py-2.5 px-3.5">{t('Category & Party')}</th>
                <th className="py-2.5 px-3.5 text-right">{t('Amount')}</th>
                <th className="py-2.5 px-3.5 text-right">{t('Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {pagedRows.map((tx) => {
                const isOut = tx.txnType === 'CASH_OUT' || tx.direction === 'OUT';
                return (
                  <tr key={tx.id || tx._id} className="hover:bg-gray-50/70">
                    <td className="py-2.5 px-3.5 whitespace-nowrap">
                      <div className="font-mono font-bold text-gray-900">{tx.entryNumber}</div>
                      <div className="text-[11px] text-gray-500">{formatCashBankIsoDate(tx.date || tx.createdAt)}</div>
                    </td>
                    <td className="py-2.5 px-3.5">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          isOut
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        }`}
                      >
                        {isOut ? t('CASH OUT (-)') : t('CASH IN (+)')}
                      </span>
                    </td>
                    <td className="py-2.5 px-3.5">
                      <div className="font-semibold text-gray-800">{tx.accountName || t('Cash Drawer')}</div>
                      <div className="text-[11px] text-gray-400">{t(tx.paymentMode || 'Cash')}</div>
                    </td>
                    <td className="py-2.5 px-3.5">
                      <div className="font-semibold text-gray-900">{tx.category ? t(tx.category) : '-'}</div>
                      <div className="text-[11px] text-gray-500">
                        {tx.partyName ? `${tx.partyName} ` : ''}
                        {tx.notes ? `• ${tx.notes}` : ''}
                      </div>
                    </td>
                    <td className={`py-2.5 px-3.5 text-right font-bold ${isOut ? 'text-rose-700' : 'text-emerald-700'}`}>
                      {isOut ? '-' : '+'}₹{Number(tx.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openModal(tx.txnType, tx)}
                        className="p-1.5 rounded-md text-gray-500 hover:bg-gray-100 cursor-pointer"
                      >
                        <LuPenLine className="w-[18px] h-[18px]" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingTx(tx)}
                        className="p-1.5 rounded-md text-rose-500 hover:bg-rose-50 cursor-pointer"
                      >
                        <LuTrash2 className="w-[18px] h-[18px]" />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {pagedRows.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-gray-400 text-xs">
                    {t('No manual Cash In / Cash Out entries recorded yet.')}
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
          itemLabel="entries"
        />
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100">
              <h3 className="text-sm font-bold text-gray-900">
                {editingTx
                  ? t('Edit {{entry}}', { entry: editingTx.entryNumber })
                  : form.txnType === 'CASH_OUT'
                  ? t('Record Cash Out (-)')
                  : t('Record Cash In (+)')}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer">
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-3.5 text-xs">
              {!editingTx && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, txnType: 'CASH_IN', category: 'Counter Float' }))}
                    className={`py-2 rounded-lg border font-bold cursor-pointer ${
                      form.txnType === 'CASH_IN'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-gray-50 text-gray-700 border-gray-200'
                    }`}
                  >
                    {t('Cash In (+)')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, txnType: 'CASH_OUT', category: 'Owner Drawings' }))}
                    className={`py-2 rounded-lg border font-bold cursor-pointer ${
                      form.txnType === 'CASH_OUT'
                        ? 'bg-rose-600 text-white border-rose-600'
                        : 'bg-gray-50 text-gray-700 border-gray-200'
                    }`}
                  >
                    {t('Cash Out (-)')}
                  </button>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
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
                  <label className="block font-semibold text-gray-700 mb-1">{t('Date *')}</label>
                  <input
                    type="date"
                    required
                    value={form.date}
                    onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Account')}</label>
                  <select
                    value={form.accountId}
                    onChange={(e) => setForm((f) => ({ ...f, accountId: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white"
                  >
                    {balances.accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.accountType})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Category / Purpose')}</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white"
                  >
                    {CASH_IN_OUT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Party / Person')}</label>
                  <input
                    type="text"
                    placeholder={t('Owner, Manager, Customer...')}
                    value={form.partyName}
                    onChange={(e) => setForm((f) => ({ ...f, partyName: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Ref / Slip #')}</label>
                  <input
                    type="text"
                    placeholder={t('Optional slip or UTR')}
                    value={form.referenceNumber}
                    onChange={(e) => setForm((f) => ({ ...f, referenceNumber: e.target.value }))}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Notes')}</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-gray-200"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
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
                  {saving ? t('Saving...') : t('Save Entry')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deletingTx && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-xl w-full max-w-md p-5 space-y-4">
            <h3 className="text-sm font-bold text-gray-900">{t('Delete Cash Entry')}</h3>
            <p className="text-xs text-gray-600">
              {t('Delete {{entry}} of ₹{{amount}}?', {
                entry: deletingTx.entryNumber,
                amount: Number(deletingTx.amount).toLocaleString('en-IN'),
              })}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingTx(null)}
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
