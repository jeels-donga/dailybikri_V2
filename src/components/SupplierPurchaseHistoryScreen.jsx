import React, { useState, useMemo, useEffect } from 'react';
import {
  LuSearch,
  LuCalendar,
  LuDownload,
  LuEye,
  LuRotateCcw,
  LuPenLine,
  LuChevronDown,
  LuChevronUp,
  LuPlus
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
import { usePageHeader } from '../utils/pageHeader';
import { formatDisplayDateIN } from '../../shared/invoiceAutomation';
import { computeSupplierPurchaseHistory } from '../../shared/supplierAutomation';
import MultiSelectFilter from './common/MultiSelectFilter';
import { useTranslation } from '../context/LanguageContext';

const DATE_PRESETS = [
  { id: 'all', label: 'All Time' },
  { id: 'today', label: 'Today' },
  { id: '7days', label: '7 Days' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'custom', label: 'Custom' }
];

export default function SupplierPurchaseHistoryScreen({
  suppliers = [],
  purchases = [],
  purchaseReturns = [],
  initialSupplier = null,
  onClearInitialSupplier,
  onSelectPurchaseDoc,
  onAddPurchase,
  onEditPurchase,
  onReturnPurchase
}) {
  const { t } = useTranslation();
  usePageHeader('Supplier Purchase History', 'Inspect vendor-wise purchase bills, itemized line details, debit note returns & Input GST');
  const [selectedSupplierIds, setSelectedSupplierIds] = useState(() =>
    initialSupplier ? [String(initialSupplier.id || initialSupplier._id)] : []
  );
  const [statusFilters, setStatusFilters] = useState([]); // [] | ['COMPLETED', 'PARTIAL', 'DUE', 'DRAFT']
  const [dateFilter, setDateFilter] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState('bills'); // 'bills' | 'returns'
  const [expandedId, setExpandedId] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  useEffect(() => {
    if (initialSupplier) {
      setSelectedSupplierIds([String(initialSupplier.id || initialSupplier._id)]);
      onClearInitialSupplier?.();
    }
  }, [initialSupplier]);

  useEffect(() => {
    setPage(1);
  }, [selectedSupplierIds, statusFilters, dateFilter, customStartDate, customEndDate, searchTerm, viewMode]);

  const result = useMemo(
    () =>
      computeSupplierPurchaseHistory({
        purchases,
        purchaseReturns,
        suppliers,
        supplierId: selectedSupplierIds,
        status: statusFilters,
        range: dateFilter,
        customStartDate,
        customEndDate,
        search: searchTerm
      }),
    [purchases, purchaseReturns, suppliers, selectedSupplierIds, statusFilters, dateFilter, customStartDate, customEndDate, searchTerm]
  );

  const handleExportCsv = () => {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const stamp = new Date().toISOString().slice(0, 10);
    if (viewMode === 'bills') {
      const headers = ['Purchase #', 'Supplier Bill #', 'Date', 'Supplier', 'Items', 'Taxable', 'GST', 'Total', 'Paid', 'Due', 'Status'];
      const rows = result.purchases.map((p) =>
        [
          p.purchaseNumber,
          p.supplierInvoiceNumber || '',
          formatDisplayDateIN(p.date || p.createdAt),
          p.supplier?.name || 'Walk-in Supplier',
          (p.items || []).length,
          Number(p.subTotal || 0).toFixed(2),
          Number(p.taxTotal || 0).toFixed(2),
          Number(p.grandTotal || 0).toFixed(2),
          Number(p.paidAmount || 0).toFixed(2),
          Number(p.dueAmount || 0).toFixed(2),
          p.status
        ]
          .map(esc)
          .join(',')
      );
      const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Supplier_Purchase_History_${stamp}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } else {
      const headers = ['Return #', 'Original Bill', 'Date', 'Supplier', 'Refund Mode', 'Reason', 'Total'];
      const rows = result.returns.map((r) =>
        [
          r.returnNumber,
          r.originalPurchaseNumber || '',
          formatDisplayDateIN(r.date || r.createdAt),
          r.supplier?.name || 'Walk-in Supplier',
          r.refundMode,
          r.reason || '',
          Number(r.grandTotal || 0).toFixed(2)
        ]
          .map(esc)
          .join(',')
      );
      const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Supplier_Return_History_${stamp}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  const activeList = viewMode === 'bills' ? result.purchases : result.returns;
  const { slice: pagedRows, safePage } = paginate(activeList, page, pageSize);
  const { summary } = result;

  return (
    <div className="max-w-7xl mx-auto space-y-5 pb-8">
      {/* Action Bar */}
      <div className="bg-white border border-gray-200/90 rounded-2xl p-3 sm:p-3.5 flex flex-wrap items-center justify-end gap-3 shadow-2xs">
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 py-2.5 rounded-xl border border-gray-200 bg-white text-gray-700 theme-hover-item text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <LuDownload className="w-[18px] h-[18px]" />
            <span>{t('Export CSV')}</span>
          </button>
          {onAddPurchase && (
            <button
              type="button"
              onClick={onAddPurchase}
              className="px-4 py-2.5 bg-gray-900 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <LuPlus className="w-[18px] h-[18px]" />
              <span>{t('New Purchase')}</span>
            </button>
          )}
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Purchase Bills')}</p>
          <p className="text-lg font-bold font-mono text-gray-950 mt-1">{summary.billCount}</p>
          <p className="text-[10px] text-gray-400 mt-0.5">{t('{{units}} units • {{draft}} draft', { units: summary.totalUnits, draft: summary.draftCount })}</p>
        </div>
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Gross Purchases')}</p>
          <p className="text-lg font-bold font-mono text-gray-950 mt-1">
            ₹{summary.grossAmount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </p>
        </div>
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Returns (Debit Notes)')}</p>
          <p className="text-lg font-bold font-mono text-amber-700 mt-1">
            ₹{summary.returnsAmount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </p>
          <p className="text-[10px] text-gray-400 mt-0.5">{t('{{count}} return(s)', { count: summary.returnCount })}</p>
        </div>
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Net Purchase Spend')}</p>
          <p className="text-lg font-bold font-mono text-emerald-700 mt-1">
            ₹{summary.netAmount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </p>
        </div>
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs col-span-2 lg:col-span-1">
          <p className="text-[11px] font-medium text-gray-500">{t('Bill Due / Input GST')}</p>
          <p className="text-lg font-bold font-mono text-rose-700 mt-1">
            ₹{summary.dueAmount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </p>
          <p className="text-[10px] text-gray-400 mt-0.5 font-mono">
            {t('ITC')} ₹{summary.inputTaxTotal.toLocaleString('en-IN')}
          </p>
        </div>
      </div>

      {/* Filters & Table */}
      <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          <MultiSelectFilter
            label={t('Suppliers')}
            allLabel={t('All Suppliers ({{count}})', { count: suppliers.length })}
            searchable
            selected={selectedSupplierIds}
            onChange={setSelectedSupplierIds}
            options={suppliers.map((s) => ({
              value: String(s.id || s._id),
              label: `${s.name}${s.phone ? ` (${s.phone})` : ''}`
            }))}
          />

          <MultiSelectFilter
            label={t('Status')}
            allLabel={t('All Statuses')}
            selected={statusFilters}
            onChange={setStatusFilters}
            options={[
              { value: 'COMPLETED', label: t('Paid Bills') },
              { value: 'PARTIAL', label: t('Partially Paid') },
              { value: 'DUE', label: t('With Balance Due') },
              { value: 'DRAFT', label: t('Draft PO') }
            ]}
          />

          <div className="relative">
            <LuSearch className="w-[18px] h-[18px] text-gray-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('Search Purchase #, Bill #, Item name...')}
              className="w-full pl-8 pr-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <LuCalendar className="w-[18px] h-[18px] text-gray-400" />
            {DATE_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setDateFilter(p.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                  dateFilter === p.id
                    ? 'bg-gray-900 text-white border-gray-900'
                    : 'bg-gray-50 text-gray-600 border-gray-200'
                }`}
              >
                {t(p.label)}
              </button>
            ))}
            {dateFilter === 'custom' && (
              <div className="flex items-center gap-2 ml-1">
                <input
                  type="date"
                  value={customStartDate}
                  onChange={(e) => setCustomStartDate(e.target.value)}
                  className="px-2 py-1 bg-gray-50 border border-gray-200 rounded-lg text-xs font-mono"
                />
                <span className="text-xs text-gray-400">{t('to')}</span>
                <input
                  type="date"
                  value={customEndDate}
                  onChange={(e) => setCustomEndDate(e.target.value)}
                  className="px-2 py-1 bg-gray-50 border border-gray-200 rounded-lg text-xs font-mono"
                />
              </div>
            )}
          </div>

          <div className="inline-flex bg-gray-100 p-1 rounded-xl gap-1">
            <button
              type="button"
              onClick={() => setViewMode('bills')}
              className={`px-3 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                viewMode === 'bills' ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-500'
              }`}
            >
              {t('Purchase Bills ({{count}})', { count: result.purchases.length })}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('returns')}
              className={`px-3 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                viewMode === 'returns' ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-500'
              }`}
            >
              {t('Returns / Debit Notes ({{count}})', { count: result.returns.length })}
            </button>
          </div>
        </div>

        {pagedRows.length === 0 ? (
          <p className="py-12 text-center text-xs text-gray-400 border-t border-gray-100">
            {viewMode === 'bills' ? t('No purchase bills found for this selection.') : t('No purchase returns found for this selection.')}
          </p>
        ) : viewMode === 'bills' ? (
          <div className="border border-gray-200 rounded-xl overflow-hidden">
            <div className="md:hidden divide-y divide-gray-100 text-xs">
              {pagedRows.map((pur) => {
                const pid = pur.id || pur._id;
                const isOpen = expandedId === pid;
                return (
                  <div key={pid} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-gray-900">{pur.purchaseNumber}</span>
                          <span className="font-mono text-[11px] text-gray-400">
                            {formatDisplayDateIN(pur.date || pur.createdAt)}
                          </span>
                        </div>
                        {pur.supplierInvoiceNumber && (
                          <p className="text-[10px] font-mono text-gray-500">{t('Bill')}: {pur.supplierInvoiceNumber}</p>
                        )}
                        <p className="font-semibold text-gray-800 mt-0.5 truncate">{pur.supplier?.name || t('Walk-in Supplier')}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono font-bold text-gray-950">
                          ₹{(Number(pur.grandTotal) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </p>
                        {Number(pur.dueAmount) > 0 && (
                          <p className="font-mono text-[10px] text-rose-600 font-bold">
                            {t('Due')} ₹{Number(pur.dueAmount).toLocaleString('en-IN')}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-gray-100">
                      <span className="text-[10px] font-mono text-gray-500">
                        {t('{{count}} item(s)', { count: (pur.items || []).length })} • {t('Paid')} ₹{(Number(pur.paidAmount) || 0).toLocaleString('en-IN')}
                      </span>
                      <div className="flex items-center gap-1">
                        {onSelectPurchaseDoc && (
                          <button
                            type="button"
                            onClick={() => onSelectPurchaseDoc({ ...pur, _docKind: 'purchase' })}
                            className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 cursor-pointer"
                            title={t('View Invoice')}
                          >
                            <LuEye className="w-[18px] h-[18px]" />
                          </button>
                        )}
                        {pur.status !== 'DRAFT' && onReturnPurchase && (
                          <button
                            type="button"
                            onClick={() => onReturnPurchase(pur)}
                            className="p-1.5 rounded-lg border border-gray-200 bg-white text-amber-700 cursor-pointer"
                            title={t('Purchase Return')}
                          >
                            <LuRotateCcw className="w-[18px] h-[18px]" />
                          </button>
                        )}
                        {onEditPurchase && (
                          <button
                            type="button"
                            onClick={() => onEditPurchase(pur)}
                            className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 cursor-pointer"
                            title={t('Edit Purchase')}
                          >
                            <LuPenLine className="w-[18px] h-[18px]" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setExpandedId(isOpen ? '' : pid)}
                          className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 cursor-pointer"
                          title={t('View Items')}
                        >
                          {isOpen ? <LuChevronUp className="w-[18px] h-[18px]" /> : <LuChevronDown className="w-[18px] h-[18px]" />}
                        </button>
                      </div>
                    </div>
                    {isOpen && (
                      <div className="space-y-1 pt-1">
                        {(pur.items || []).map((it, idx) => (
                          <div
                            key={idx}
                            className="flex flex-wrap items-center justify-between gap-1 bg-gray-50 px-2.5 py-1.5 rounded-lg border border-gray-200 text-[11px]"
                          >
                            <span className="font-semibold text-gray-800">
                              {idx + 1}. {it.name}{it.variantTitle ? ` (${it.variantTitle})` : ''}
                            </span>
                            <span className="font-mono">
                              {t('Qty')} {it.quantity} × ₹{(Number(it.price) || 0).toFixed(2)} = <b>₹{(Number(it.total) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</b>
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-gray-50 text-gray-600 font-semibold border-b border-gray-200 text-[11px]">
                  <tr>
                    <th className="px-3.5 py-2.5">{t('Purchase #')}</th>
                    <th className="px-3.5 py-2.5">{t('Date')}</th>
                    <th className="px-3.5 py-2.5">{t('Supplier')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('Items / GST')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('Total')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('Paid / Due')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {pagedRows.map((pur) => {
                    const pid = pur.id || pur._id;
                    const isOpen = expandedId === pid;
                    return (
                      <React.Fragment key={pid}>
                        <tr className="hover:bg-gray-50/70">
                          <td className="px-3.5 py-2.5 font-mono">
                            <p className="font-bold text-gray-900">{pur.purchaseNumber}</p>
                            {pur.supplierInvoiceNumber && (
                              <p className="text-[10px] text-gray-500">{t('Bill')}: {pur.supplierInvoiceNumber}</p>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono text-[11px]">
                            {formatDisplayDateIN(pur.date || pur.createdAt)}
                          </td>
                          <td className="px-3.5 py-2.5 font-semibold text-gray-800">
                            {pur.supplier?.name || t('Walk-in Supplier')}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono text-[11px]">
                            <p>{t('{{count}} item(s)', { count: (pur.items || []).length })}</p>
                            <p className="text-[10px] text-gray-400">{t('GST')} ₹{(Number(pur.taxTotal) || 0).toFixed(2)}</p>
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono font-bold text-gray-950">
                            ₹{(Number(pur.grandTotal) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono text-[11px]">
                            <p className="text-emerald-700">{t('Paid')} ₹{(Number(pur.paidAmount) || 0).toLocaleString('en-IN')}</p>
                            {Number(pur.dueAmount) > 0 && (
                              <p className="text-rose-600 font-bold">{t('Due')} ₹{Number(pur.dueAmount).toLocaleString('en-IN')}</p>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <div className="flex items-center justify-end gap-1">
                              {onSelectPurchaseDoc && (
                                <button
                                  type="button"
                                  onClick={() => onSelectPurchaseDoc({ ...pur, _docKind: 'purchase' })}
                                  className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 theme-hover-item cursor-pointer"
                                  title={t('View Invoice')}
                                >
                                  <LuEye className="w-[18px] h-[18px]" />
                                </button>
                              )}
                              {pur.status !== 'DRAFT' && onReturnPurchase && (
                                <button
                                  type="button"
                                  onClick={() => onReturnPurchase(pur)}
                                  className="p-1.5 rounded-lg border border-gray-200 bg-white text-amber-700 hover:bg-amber-50 cursor-pointer"
                                  title={t('Purchase Return')}
                                >
                                  <LuRotateCcw className="w-[18px] h-[18px]" />
                                </button>
                              )}
                              {onEditPurchase && (
                                <button
                                  type="button"
                                  onClick={() => onEditPurchase(pur)}
                                  className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 theme-hover-item cursor-pointer"
                                  title={t('Edit Purchase')}
                                >
                                  <LuPenLine className="w-[18px] h-[18px]" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setExpandedId(isOpen ? '' : pid)}
                                className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 cursor-pointer"
                                title={t('View Items')}
                              >
                                {isOpen ? <LuChevronUp className="w-[18px] h-[18px]" /> : <LuChevronDown className="w-[18px] h-[18px]" />}
                              </button>
                            </div>
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="bg-gray-50/70">
                            <td colSpan={7} className="px-4 py-3">
                              <div className="space-y-1">
                                {(pur.items || []).map((it, idx) => (
                                  <div
                                    key={idx}
                                    className="flex items-center justify-between bg-white px-3 py-1.5 rounded-lg border border-gray-200 text-[11px]"
                                  >
                                    <span className="font-semibold text-gray-800">
                                      {idx + 1}. {it.name}{it.variantTitle ? ` (${it.variantTitle})` : ''}
                                      <span className="ml-2 font-mono text-gray-400">{t('HSN')}: {it.hsnCode || '-'}</span>
                                    </span>
                                    <span className="font-mono">
                                      {t('Qty')} {it.quantity} × ₹{(Number(it.price) || 0).toFixed(2)} • {t('GST')} {it.gstRate || 0}% ={' '}
                                      <b>₹{(Number(it.total) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</b>
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              currentPage={safePage}
              totalItems={activeList.length}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              label={t('bills')}
            />
          </div>
        ) : (
          <div className="border border-gray-200 rounded-xl overflow-hidden">
            <div className="md:hidden divide-y divide-gray-100 text-xs">
              {pagedRows.map((ret) => (
                <div key={ret.id || ret._id} className="p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-bold text-gray-900">{ret.returnNumber}</span>
                        <span className="font-mono text-[11px] text-gray-400">
                          {formatDisplayDateIN(ret.date || ret.createdAt)}
                        </span>
                      </div>
                      <p className="font-semibold text-gray-800 mt-0.5 truncate">{ret.supplier?.name || t('Walk-in')}</p>
                      <p className="text-[11px] font-mono text-gray-500">
                        {t('Bill')}: {ret.originalPurchaseNumber || t('Manual')} • {t(ret.refundMode)}
                      </p>
                      {ret.reason && <p className="text-[10px] text-gray-400 mt-0.5">{t(ret.reason)}</p>}
                    </div>
                    <div className="text-right shrink-0 flex flex-col items-end gap-1.5">
                      <p className="font-mono font-bold text-amber-700">
                        ₹{(Number(ret.grandTotal) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </p>
                      {onSelectPurchaseDoc && (
                        <button
                          type="button"
                          onClick={() => onSelectPurchaseDoc({ ...ret, _docKind: 'return' })}
                          className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 cursor-pointer"
                        >
                          <LuEye className="w-[18px] h-[18px]" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-gray-50 text-gray-600 font-semibold border-b border-gray-200 text-[11px]">
                  <tr>
                    <th className="px-3.5 py-2.5">{t('Return #')}</th>
                    <th className="px-3.5 py-2.5">{t('Date')}</th>
                    <th className="px-3.5 py-2.5">{t('Supplier')}</th>
                    <th className="px-3.5 py-2.5">{t('Original Bill')}</th>
                    <th className="px-3.5 py-2.5">{t('Mode / Reason')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('Amount')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('View')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {pagedRows.map((ret) => (
                    <tr key={ret.id || ret._id} className="hover:bg-gray-50/70">
                      <td className="px-3.5 py-2.5 font-mono font-bold text-gray-900">{ret.returnNumber}</td>
                      <td className="px-3.5 py-2.5 font-mono text-[11px]">
                        {formatDisplayDateIN(ret.date || ret.createdAt)}
                      </td>
                      <td className="px-3.5 py-2.5 font-semibold text-gray-800">{ret.supplier?.name || 'Walk-in'}</td>
                      <td className="px-3.5 py-2.5 font-mono text-[11px]">{ret.originalPurchaseNumber || 'Manual'}</td>
                      <td className="px-3.5 py-2.5 text-[11px]">
                        <span className="font-semibold">{ret.refundMode}</span>
                        {ret.reason && <p className="text-[10px] text-gray-400">{ret.reason}</p>}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono font-bold text-amber-700">
                        ₹{(Number(ret.grandTotal) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        {onSelectPurchaseDoc && (
                          <button
                            type="button"
                            onClick={() => onSelectPurchaseDoc({ ...ret, _docKind: 'return' })}
                            className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 theme-hover-item cursor-pointer"
                          >
                            <LuEye className="w-[18px] h-[18px]" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              currentPage={safePage}
              totalItems={activeList.length}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
              label={t('returns')}
            />
          </div>
        )}
      </div>
    </div>
  );
}
