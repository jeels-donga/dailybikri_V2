import React, { useMemo, useState } from 'react';
import {
  LuPlus,
  LuTrash2,
  LuX,
  LuDownload,
  LuCircleCheckBig,
  LuTriangleAlert,
  LuSearch
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
import {
  SHORT_DATE_RANGE_PRESETS,
  isDateInFilterRange,
  matchesMultiFilter,
  toggleMultiFilterValue
} from '../../shared/filterUtils';
import MultiSelectFilter from './common/MultiSelectFilter';
import DateRangeFilterBar from './common/DateRangeFilterBar';
import { usePageHeader } from '../utils/pageHeader';
import {
  buildUnifiedCashBankLedger,
  computeCashBankAccountBalances,
  formatCashBankIsoDate
} from '../../shared/cashBankAutomation';
import { useTranslation } from '../context/LanguageContext';
import { useOptimistic } from '../context/OptimisticContext';
import { createOptimisticId } from '../utils/liveSync';
import { apiClient, getApiData } from '../utils/apiClient';

const TRANSFER_TYPES = [
  { id: 'BANK_DEPOSIT', label: 'Bank Deposit (Cash → Bank)' },
  { id: 'BANK_WITHDRAWAL', label: 'Bank Withdrawal (Bank → Cash)' },
  { id: 'TRANSFER', label: 'Bank / Account Transfer' },
  { id: 'UPI_SETTLEMENT', label: 'UPI Settlement (UPI → Bank)' }
];

export default function BankTransfersScreen({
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
  usePageHeader('Bank Deposit / Withdrawal', 'Post contra cash deposits, ATM/cheque withdrawals, UPI settlements & inter-bank transfers');
  const [search, setSearch] = useState('');
  const [typeFilters, setTypeFilters] = useState([]);
  const [accountFilters, setAccountFilters] = useState([]);
  const [dateRange, setDateRange] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);

  const [modalOpen, setModalOpen] = useState(false);
  const [txnType, setTxnType] = useState('BANK_DEPOSIT');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(formatCashBankIsoDate(new Date()));
  const [accountId, setAccountId] = useState('');
  const [targetAccountId, setTargetAccountId] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [deletingTx, setDeletingTx] = useState(null);
  const [toast, setToast] = useState(null);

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

  const transferRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (cashBankTxns || []).filter((tx) => {
      if (!['BANK_DEPOSIT', 'BANK_WITHDRAWAL', 'TRANSFER', 'UPI_SETTLEMENT'].includes(tx.txnType)) {
        return false;
      }
      if (!matchesMultiFilter(typeFilters, tx.txnType)) return false;
      if (accountFilters.length > 0) {
        const hitAcc =
          matchesMultiFilter(accountFilters, String(tx.accountId || '')) ||
          matchesMultiFilter(accountFilters, String(tx.targetAccountId || ''));
        if (!hitAcc) return false;
      }
      if (!isDateInFilterRange(tx.date || tx.createdAt, dateRange, customStartDate, customEndDate)) {
        return false;
      }
      if (!q) return true;
      return (
        (tx.entryNumber || '').toLowerCase().includes(q) ||
        (tx.accountName || '').toLowerCase().includes(q) ||
        (tx.targetAccountName || '').toLowerCase().includes(q) ||
        (tx.referenceNumber || '').toLowerCase().includes(q) ||
        (tx.notes || '').toLowerCase().includes(q)
      );
    });
  }, [cashBankTxns, typeFilters, accountFilters, dateRange, customStartDate, customEndDate, search]);

  const metrics = useMemo(() => {
    let deposited = 0;
    let withdrawn = 0;
    let upiSettled = 0;
    (cashBankTxns || []).forEach((tx) => {
      const amt = Number(tx.amount) || 0;
      if (tx.txnType === 'BANK_DEPOSIT') deposited += amt;
      else if (tx.txnType === 'BANK_WITHDRAWAL') withdrawn += amt;
      else if (tx.txnType === 'UPI_SETTLEMENT') upiSettled += amt;
    });
    return {
      deposited: Math.round(deposited * 100) / 100,
      withdrawn: Math.round(withdrawn * 100) / 100,
      upiSettled: Math.round(upiSettled * 100) / 100
    };
  }, [cashBankTxns]);

  const { slice: pagedRows, totalItems, totalPages, safePage } = useMemo(
    () => paginate(transferRows, page, pageSize),
    [transferRows, page, pageSize]
  );

  const applyDefaultAccounts = (nextType) => {
    const cashAcc = balances.cashAccounts[0]?.id || '';
    const bankAcc = balances.bankAccounts[0]?.id || '';
    const bankAcc2 = balances.bankAccounts[1]?.id || '';
    const upiAcc = balances.upiAccounts[0]?.id || '';

    setTxnType(nextType);
    if (nextType === 'BANK_DEPOSIT') {
      setAccountId(cashAcc);
      setTargetAccountId(bankAcc);
    } else if (nextType === 'BANK_WITHDRAWAL') {
      setAccountId(bankAcc);
      setTargetAccountId(cashAcc);
    } else if (nextType === 'UPI_SETTLEMENT') {
      setAccountId(upiAcc);
      setTargetAccountId(bankAcc);
    } else {
      setAccountId(bankAcc);
      setTargetAccountId(bankAcc2);
    }
  };

  const openModal = (initialType = 'BANK_DEPOSIT') => {
    applyDefaultAccounts(initialType);
    setAmount('');
    setDate(formatCashBankIsoDate(new Date()));
    setReferenceNumber('');
    setNotes('');
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const amt = Number(amount);
    if (!amt || amt <= 0) {
      showToast('error', t('Enter a positive transfer amount.'));
      return;
    }

    const payload = {
      txnType,
      direction: 'TRANSFER',
      date,
      amount: amt,
      accountId,
      targetAccountId,
      paymentMode: txnType === 'BANK_DEPOSIT' ? 'Cash' : txnType === 'UPI_SETTLEMENT' ? 'UPI' : 'Bank Transfer',
      referenceNumber: referenceNumber.trim(),
      category: TRANSFER_TYPES.find((item) => item.id === txnType)?.label || txnType,
      notes: notes.trim()
    };
    const tempTxn = {
      ...payload,
      id: createOptimisticId('cbt'),
      entryNumber: 'CB-PENDING',
      createdAt: new Date().toISOString()
    };

    setModalOpen(false);
    setSaving(false);
    showToast('success', t('Contra entry posted.'));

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
      errorMessage: t('Could not post transfer.'),
      silentGlobalError: true,
      onRollback: (msg) => {
        showToast('error', msg || t('Could not post transfer.'));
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
        showToast('success', t('Transfer entry removed.'));
        setDeletingTx(null);
        onRefresh?.();
      }
    } catch {
      showToast('error', t('Delete failed.'));
    }
  };

  const handleExportCsv = () => {
    const headers = ['Voucher #', 'Date', 'Type', 'From Account', 'To Account', 'Amount', 'Reference', 'Notes'];
    const lines = transferRows.map((r) => [
      r.entryNumber,
      formatCashBankIsoDate(r.date || r.createdAt),
      r.txnType,
      `"${r.accountName || ''}"`,
      `"${r.targetAccountName || ''}"`,
      r.amount,
      `"${r.referenceNumber || ''}"`,
      `"${String(r.notes || '').replace(/"/g, '""')}"`
    ]);
    const csv = [headers.join(','), ...lines.map((l) => l.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bank_transfers_${formatCashBankIsoDate(new Date())}.csv`;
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
            onClick={() => openModal('BANK_DEPOSIT')}
            className="px-3 py-2 rounded-lg bg-gray-900 text-white text-xs font-semibold hover:bg-gray-800 flex items-center gap-1 cursor-pointer"
          >
            <LuPlus className="w-[18px] h-[18px]" /> {t('Cash → Bank Deposit')}
          </button>
          <button
            type="button"
            onClick={() => openModal('BANK_WITHDRAWAL')}
            className="px-3 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
          >
            {t('Bank → Cash Withdraw')}
          </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Cash in Hand')}</div>
          <div className="text-lg font-bold text-gray-900 mt-1">
            ₹{balances.summary.cashInHand.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Total Deposited to Bank')}</div>
          <div className="text-lg font-bold text-indigo-700 mt-1">
            ₹{metrics.deposited.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('Total Withdrawn to Cash')}</div>
          <div className="text-lg font-bold text-amber-700 mt-1">
            ₹{metrics.withdrawn.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200/80 p-3.5">
          <div className="text-[11px] font-medium text-gray-500">{t('UPI Settled to Bank')}</div>
          <div className="text-lg font-bold text-emerald-700 mt-1">
            ₹{metrics.upiSettled.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-gray-200/80 p-3.5 space-y-2.5">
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
              placeholder={t('Search voucher #, account, UTR, note...')}
              className="w-full pl-8 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              setTypeFilters([]);
              setPage(1);
            }}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
              typeFilters.length === 0 ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-600 border-gray-200'
            }`}
          >
            {t('All Transfers')}
          </button>
          {TRANSFER_TYPES.map((transferType) => {
            const active = typeFilters.includes(transferType.id);
            return (
              <button
                key={transferType.id}
                type="button"
                onClick={() => {
                  setTypeFilters((prev) => toggleMultiFilterValue(prev, transferType.id));
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                  active ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-600 border-gray-200'
                }`}
              >
                {t(transferType.label)}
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
            label={t('Account')}
            allLabel={t('All Accounts')}
            selected={accountFilters}
            onChange={(vals) => { setAccountFilters(vals); setPage(1); }}
            options={(accounts || []).map((a) => ({
              value: String(a.id || a._id),
              label: a.accountName
            }))}
          />
          {(search || typeFilters.length > 0 || accountFilters.length > 0 || dateRange !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setTypeFilters([]);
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
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-gray-500 font-semibold">
                <th className="py-2.5 px-3.5">{t('Date & Voucher')}</th>
                <th className="py-2.5 px-3.5">{t('Transfer Type')}</th>
                <th className="py-2.5 px-3.5">{t('From Account')}</th>
                <th className="py-2.5 px-3.5">{t('To Account')}</th>
                <th className="py-2.5 px-3.5">{t('Ref / Note')}</th>
                <th className="py-2.5 px-3.5 text-right">{t('Amount')}</th>
                <th className="py-2.5 px-3.5 text-right">{t('Action')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {pagedRows.map((tx) => (
                <tr key={tx.id || tx._id} className="hover:bg-gray-50/70">
                  <td className="py-2.5 px-3.5 whitespace-nowrap">
                    <div className="font-mono font-bold text-gray-900">{tx.entryNumber}</div>
                    <div className="text-[11px] text-gray-500">{formatCashBankIsoDate(tx.date || tx.createdAt)}</div>
                  </td>
                  <td className="py-2.5 px-3.5">
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                      {t(tx.txnType.replace('_', ' '))}
                    </span>
                  </td>
                  <td className="py-2.5 px-3.5 font-semibold text-gray-800">{tx.accountName || '-'}</td>
                  <td className="py-2.5 px-3.5 font-semibold text-gray-900">{tx.targetAccountName || '-'}</td>
                  <td className="py-2.5 px-3.5 text-gray-500">
                    {tx.referenceNumber ? `${t('Ref')}: ${tx.referenceNumber} ` : ''}
                    {tx.notes}
                  </td>
                  <td className="py-2.5 px-3.5 text-right font-bold text-gray-900">
                    ₹{Number(tx.amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </td>
                  <td className="py-2.5 px-3.5 text-right">
                    <button
                      type="button"
                      onClick={() => setDeletingTx(tx)}
                      className="p-1.5 rounded-md text-rose-500 hover:bg-rose-50 cursor-pointer"
                    >
                      <LuTrash2 className="w-[18px] h-[18px]" />
                    </button>
                  </td>
                </tr>
              ))}
              {pagedRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-gray-400 text-xs">
                    {t('No bank deposits, withdrawals, or contra transfers posted yet.')}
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
          itemLabel="transfers"
        />
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100">
              <h3 className="text-sm font-bold text-gray-900">{t('New Contra Transfer / Deposit / Withdrawal')}</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer">
                <LuX className="w-[18px] h-[18px]" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Transaction Type')}</label>
                <select
                  value={txnType}
                  onChange={(e) => applyDefaultAccounts(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white font-semibold"
                >
                  {TRANSFER_TYPES.map((tp) => (
                    <option key={tp.id} value={tp.id}>{t(tp.label)}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Amount (₹) *')}</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200 font-bold"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('Date *')}</label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('From Account')}</label>
                  <select
                    value={accountId}
                    onChange={(e) => setAccountId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white"
                  >
                    {balances.accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} (₹{Number(a.computedBalance).toLocaleString('en-IN', { maximumFractionDigits: 0 })})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">{t('To Account')}</label>
                  <select
                    value={targetAccountId}
                    onChange={(e) => setTargetAccountId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white"
                  >
                    {balances.accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.accountType})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Slip / Cheque / UTR Reference')}</label>
                <input
                  type="text"
                  placeholder={t('Deposit slip # or NEFT ref')}
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-gray-200"
                />
              </div>

              <div>
                <label className="block font-semibold text-gray-700 mb-1">{t('Notes')}</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-gray-200"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 rounded-lg border border-gray-200 font-semibold text-gray-700 cursor-pointer">
                  {t('Cancel')}
                </button>
                <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-gray-900 text-white font-semibold hover:bg-gray-800 disabled:opacity-60 cursor-pointer">
                  {saving ? t('Posting...') : t('Post Transfer')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deletingTx && (
        <div className="fixed inset-0 z-50 bg-gray-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-xl w-full max-w-md p-5 space-y-4">
            <h3 className="text-sm font-bold text-gray-900">{t('Reverse Transfer Entry')}</h3>
            <p className="text-xs text-gray-600">
              {t('Delete transfer {{entry}} of ₹{{amount}}?', {
                entry: deletingTx.entryNumber,
                amount: Number(deletingTx.amount).toLocaleString('en-IN'),
              })}
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeletingTx(null)} className="px-3.5 py-2 rounded-lg border border-gray-200 text-xs font-semibold cursor-pointer">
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
