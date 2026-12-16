import React, { useState, useMemo, useEffect } from 'react';
import {
  LuHistory,
  LuCalendar,
  LuDownload,
  LuSearch,
  LuBuilding2,
  LuPackage,
  LuReceipt,
  LuEye,
  LuChevronDown,
  LuChevronUp,
  LuFileSpreadsheet
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
import { matchesMultiFilter, toggleMultiFilterValue } from '../../shared/filterUtils';
import MultiSelectFilter from './common/MultiSelectFilter';
import { usePageHeader } from '../utils/pageHeader';
import { formatDisplayDateIN } from '../../shared/invoiceAutomation';
import { computePurchaseHistoryReport } from '../../shared/purchaseAutomation';
import { useTranslation } from '../context/LanguageContext';

const DATE_PRESETS = [
  { id: 'all', label: 'All Time' },
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: '7days', label: 'Last 7 Days' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'custom', label: 'Custom' }
];

function downloadCsv(headers, rows, filename) {
  const escapeCell = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const csv = '\uFEFF' + [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function PurchaseHistoryScreen({
  purchases = [],
  purchaseReturns = [],
  purchasePayments = [],
  suppliers = [],
  products = [],
  settings = {},
  onSelectPurchaseDoc
}) {
  const { t } = useTranslation();
  usePageHeader('Purchase History & Analytics', 'Complete audit log of purchase bills, returns, payments, supplier ledger & Input Tax Credit (ITC)');
  const [activeTab, setActiveTab] = useState('timeline'); // 'timeline' | 'suppliers' | 'items' | 'gstr2'
  const [dateFilter, setDateFilter] = useState('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');

  const [timelineTypeFilters, setTimelineTypeFilters] = useState([]); // [] = ALL | ['PURCHASE', 'RETURN', 'PAYMENT']
  const [supplierFilters, setSupplierFilters] = useState([]);
  const [paymentStatusFilters, setPaymentStatusFilters] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [expandedKey, setExpandedKey] = useState('');

  useEffect(() => {
    setPage(1);
  }, [activeTab, dateFilter, customStartDate, customEndDate, timelineTypeFilters, supplierFilters, paymentStatusFilters, searchTerm]);

  const report = useMemo(() => {
    return computePurchaseHistoryReport({
      purchases,
      purchaseReturns,
      purchasePayments,
      suppliers,
      products,
      settings,
      range: dateFilter,
      customStartDate,
      customEndDate
    });
  }, [purchases, purchaseReturns, purchasePayments, suppliers, products, settings, dateFilter, customStartDate, customEndDate]);

  const supplierFilterOptions = useMemo(() => {
    const names = new Set();
    report.supplierRows.forEach((s) => {
      if (s.name) names.add(s.name);
    });
    return Array.from(names).sort().map((n) => ({ value: n, label: n }));
  }, [report.supplierRows]);

  const filteredTimeline = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    return report.timelineRows.filter((row) => {
      if (!matchesMultiFilter(timelineTypeFilters, row.entryType)) return false;
      if (!matchesMultiFilter(supplierFilters, row.supplierName)) return false;
      if (paymentStatusFilters.length > 0 && !matchesMultiFilter(paymentStatusFilters, row.status || '')) return false;
      if (!q) return true;
      return (
        (row.documentNumber || '').toLowerCase().includes(q) ||
        (row.reference || '').toLowerCase().includes(q) ||
        (row.supplierName || '').toLowerCase().includes(q) ||
        (row.mode || '').toLowerCase().includes(q)
      );
    });
  }, [report.timelineRows, timelineTypeFilters, supplierFilters, paymentStatusFilters, searchTerm]);

  const filteredSuppliers = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    return report.supplierRows.filter((s) => {
      if (!matchesMultiFilter(supplierFilters, s.name)) return false;
      if (!q) return true;
      return (
        (s.name || '').toLowerCase().includes(q) ||
        (s.phone || '').includes(q) ||
        (s.gstin || '').toLowerCase().includes(q)
      );
    });
  }, [report.supplierRows, supplierFilters, searchTerm]);

  const filteredItems = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    if (!q) return report.itemRows;
    return report.itemRows.filter(
      (it) =>
        (it.name || '').toLowerCase().includes(q) ||
        (it.hsnCode || '').toLowerCase().includes(q) ||
        (it.variantTitle || '').toLowerCase().includes(q)
    );
  }, [report.itemRows, searchTerm]);

  const handleExportCsv = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    if (activeTab === 'timeline') {
      downloadCsv(
        ['Type', 'Document #', 'Reference', 'Date', 'Supplier', 'Mode', 'Amount', 'Settled', 'Due', 'Status'],
        filteredTimeline.map((r) => [
          r.entryType,
          r.documentNumber,
          r.reference,
          formatDisplayDateIN(r.date),
          r.supplierName,
          r.mode,
          r.amount.toFixed(2),
          r.settledAmount.toFixed(2),
          r.dueAmount.toFixed(2),
          r.status
        ]),
        `Purchase_History_Timeline_${stamp}.csv`
      );
    } else if (activeTab === 'suppliers') {
      downloadCsv(
        ['Supplier', 'Phone', 'GSTIN', 'Bills', 'Gross Spend', 'Returns', 'Net Spend', 'Paid', 'Payable Balance'],
        filteredSuppliers.map((s) => [
          s.name,
          s.phone,
          s.gstin,
          s.purchaseCount,
          s.grossSpend.toFixed(2),
          s.returnsAmount.toFixed(2),
          s.netSpend.toFixed(2),
          s.paidAmount.toFixed(2),
          s.currentPayableBalance.toFixed(2)
        ]),
        `Purchase_Supplier_Summary_${stamp}.csv`
      );
    } else if (activeTab === 'items') {
      downloadCsv(
        ['Item', 'Variant', 'HSN', 'Purchased Qty', 'Returned Qty', 'Net Qty', 'Avg Cost', 'Last Cost', 'Net Spend'],
        filteredItems.map((it) => [
          it.name,
          it.variantTitle,
          it.hsnCode,
          it.qtyPurchased,
          it.qtyReturned,
          it.netQty,
          it.avgCostPrice.toFixed(2),
          it.lastCostPrice.toFixed(2),
          it.netSpend.toFixed(2)
        ]),
        `Purchase_Item_History_${stamp}.csv`
      );
    } else {
      downloadCsv(
        ['Supplier GSTIN', 'Supplier Name', 'Purchase #', 'Supplier Bill #', 'Date', 'Place of Supply', 'Taxable Value', 'CGST', 'SGST', 'IGST', 'Total Value'],
        report.gstr2Itc.b2bRows.map((b) => [
          b.gstin,
          b.supplierName,
          b.purchaseNumber,
          b.supplierInvoiceNumber,
          b.dateDisplay,
          b.placeOfSupply,
          b.taxableValue.toFixed(2),
          b.cgst.toFixed(2),
          b.sgst.toFixed(2),
          b.igst.toFixed(2),
          b.invoiceValue.toFixed(2)
        ]),
        `Purchase_GSTR2_ITC_${stamp}.csv`
      );
    }
  };

  const currentList = activeTab === 'timeline'
    ? filteredTimeline
    : activeTab === 'suppliers'
      ? filteredSuppliers
      : activeTab === 'items'
        ? filteredItems
        : report.gstr2Itc.b2bRows;
  const { slice: pagedRows, safePage } = paginate(currentList, page, pageSize);
  const { summary } = report;

  return (
    <div className="max-w-7xl mx-auto space-y-5 pb-8">
      {/* Action Bar */}
      <div className="bg-white border border-gray-200/90 rounded-2xl p-3 sm:p-3.5 flex flex-wrap items-center justify-end gap-3 shadow-2xs">
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 py-2.5 bg-gray-900 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <LuDownload className="w-[18px] h-[18px]" />
            <span>{t('Export CSV')}</span>
          </button>
      </div>

      {/* Date Filter Bar */}
      <div className="bg-white border border-gray-200/90 rounded-2xl p-3.5 flex flex-wrap items-center gap-2 shadow-2xs">
        <span className="text-[11px] font-semibold text-gray-500 flex items-center gap-1 px-1">
          <LuCalendar className="w-[18px] h-[18px]" /> {t('Period:')}
        </span>
        {DATE_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => setDateFilter(preset.id)}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer transition-colors ${
              dateFilter === preset.id
                ? 'bg-gray-900 text-white border-gray-900'
                : 'bg-gray-50 text-gray-600 border-gray-200 theme-hover-item'
            }`}
          >
            {t(preset.label)}
          </button>
        ))}
        {dateFilter === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 ml-1">
            <input
              type="date"
              value={customStartDate}
              onChange={(e) => setCustomStartDate(e.target.value)}
              className="px-2.5 py-1 bg-gray-50 border border-gray-200 rounded-lg text-xs font-mono"
            />
            <span className="text-xs text-gray-400">{t('to')}</span>
            <input
              type="date"
              value={customEndDate}
              onChange={(e) => setCustomEndDate(e.target.value)}
              className="px-2.5 py-1 bg-gray-50 border border-gray-200 rounded-lg text-xs font-mono"
            />
          </div>
        )}
      </div>

      {/* Executive KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Gross Purchases')}</p>
          <p className="text-lg font-bold font-mono text-gray-950 mt-1">
            ₹{summary.grossPurchases.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </p>
          <p className="text-[10px] text-gray-400 mt-0.5">
            {t('{{bills}} bills • {{units}} units', { bills: summary.purchaseCount, units: summary.totalUnitsPurchased })}
          </p>
        </div>

        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Purchase Returns')}</p>
          <p className="text-lg font-bold font-mono text-amber-700 mt-1">
            ₹{summary.totalReturns.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </p>
          <p className="text-[10px] text-gray-400 mt-0.5">
            {t('{{notes}} debit notes • {{units}} units', { notes: summary.returnCount, units: summary.totalUnitsReturned })}
          </p>
        </div>

        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Net Purchases')}</p>
          <p className="text-lg font-bold font-mono text-gray-950 mt-1">
            ₹{summary.netPurchases.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </p>
          <p className="text-[10px] text-gray-400 mt-0.5">{t('After debit note returns')}</p>
        </div>

        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-gray-500">{t('Total Paid Out')}</p>
          <p className="text-lg font-bold font-mono text-emerald-700 mt-1">
            ₹{summary.totalPaymentsRecorded.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </p>
          <p className="text-[10px] text-gray-400 mt-0.5">
            {t('{{count}} voucher(s) • Due ₹{{due}}', { count: summary.paymentCount, due: summary.totalPayableDue.toLocaleString('en-IN') })}
          </p>
        </div>

        <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs col-span-2 lg:col-span-1">
          <p className="text-[11px] font-medium text-gray-500">{t('Net Eligible ITC')}</p>
          <p className="text-lg font-bold font-mono text-blue-700 mt-1">
            ₹{report.gstr2Itc.summary.netEligibleItc.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </p>
          <p className="text-[10px] text-gray-400 mt-0.5 font-mono">
            {t('CGST')} ₹{summary.inputCgst} • {t('SGST')} ₹{summary.inputSgst} • {t('IGST')} ₹{summary.inputIgst}
          </p>
        </div>
      </div>

      {/* Sub-view Switcher & Search */}
      <div className="bg-white border border-gray-200/90 rounded-2xl p-4 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'timeline', label: 'Transactions Timeline', icon: LuHistory },
              { id: 'suppliers', label: 'Supplier Summary', icon: LuBuilding2 },
              { id: 'items', label: 'Item Purchase Ledger', icon: LuPackage },
              { id: 'gstr2', label: 'GSTR-2 ITC Summary', icon: LuFileSpreadsheet }
            ].map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1.5 cursor-pointer transition-colors ${
                    activeTab === tab.id
                      ? 'bg-gray-900 text-white border-gray-900'
                      : 'bg-gray-50 text-gray-600 border-gray-200 theme-hover-item'
                  }`}
                >
                  <Icon className="w-[18px] h-[18px]" />
                  <span>{t(tab.label)}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeTab === 'timeline' && (
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => setTimelineTypeFilters([])}
                  className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold border cursor-pointer ${
                    timelineTypeFilters.length === 0
                      ? 'bg-gray-900 text-white border-gray-900'
                      : 'bg-gray-50 text-gray-600 border-gray-200'
                  }`}
                >
                  {t('ALL')}
                </button>
                {['PURCHASE', 'RETURN', 'PAYMENT'].map((typeCode) => {
                  const active = timelineTypeFilters.includes(typeCode);
                  return (
                    <button
                      key={typeCode}
                      type="button"
                      onClick={() => setTimelineTypeFilters((prev) => toggleMultiFilterValue(prev, typeCode))}
                      className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold border cursor-pointer ${
                        active
                          ? 'bg-gray-900 text-white border-gray-900'
                          : 'bg-gray-50 text-gray-600 border-gray-200'
                      }`}
                    >
                      {t(typeCode)}
                    </button>
                  );
                })}
              </div>
            )}

            {(activeTab === 'timeline' || activeTab === 'suppliers') && (
              <MultiSelectFilter
                label={t('Supplier')}
                allLabel={t('All Suppliers')}
                searchable
                selected={supplierFilters}
                onChange={setSupplierFilters}
                options={supplierFilterOptions}
              />
            )}

            {activeTab === 'timeline' && (
              <MultiSelectFilter
                label={t('Status')}
                allLabel={t('All Status')}
                selected={paymentStatusFilters}
                onChange={setPaymentStatusFilters}
                options={[
                  { value: 'PAID', label: t('Paid') },
                  { value: 'PAID_PARTIAL', label: t('Partial') },
                  { value: 'UNPAID', label: t('Unpaid') },
                  { value: 'RECORDED', label: t('Recorded') }
                ]}
              />
            )}

            {activeTab !== 'gstr2' && (
              <div className="relative w-64">
                <LuSearch className="w-[18px] h-[18px] text-gray-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder={t('Filter results...')}
                  className="w-full pl-8 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-xs"
                />
              </div>
            )}
          </div>
        </div>

        {/* Active View Content */}
        {activeTab === 'timeline' && (
          <div className="border border-gray-200 rounded-xl overflow-hidden">
            {pagedRows.length === 0 ? (
              <p className="py-10 text-center text-xs text-gray-400">{t('No purchase activity in selected period.')}</p>
            ) : (
              <>
                <div className="md:hidden divide-y divide-gray-100 text-xs">
                  {pagedRows.map((row) => (
                    <div key={`${row.entryType}_${row.id}`} className="p-3.5 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              row.entryType === 'PURCHASE'
                                ? 'bg-blue-50 text-blue-700 border-blue-200'
                                : row.entryType === 'RETURN'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            }`}>
                              {t(row.entryType)}
                            </span>
                            <span className="font-mono font-bold text-gray-900">{row.documentNumber}</span>
                          </div>
                          <p className="font-semibold text-gray-800 mt-1 truncate">{row.supplierName}</p>
                          <p className="text-[11px] font-mono text-gray-400">
                            {formatDisplayDateIN(row.date)}{row.mode ? ` • ${t(row.mode)}` : ''}
                            {row.reference ? ` • ${t('Ref')}: ${row.reference}` : ''}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-mono font-bold text-gray-950">
                            ₹{row.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </p>
                          {row.dueAmount > 0 && (
                            <p className="font-mono text-[11px] text-rose-600">
                              {t('Due')}: ₹{row.dueAmount.toLocaleString('en-IN')}
                            </p>
                          )}
                        </div>
                      </div>
                      {onSelectPurchaseDoc && row.raw && (
                        <div className="flex justify-end pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              onSelectPurchaseDoc({
                                ...row.raw,
                                _docKind: row.entryType === 'RETURN' ? 'return' : row.entryType === 'PAYMENT' ? 'payment' : 'purchase'
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-gray-200 bg-white text-gray-600 theme-hover-item text-[11px] font-medium cursor-pointer"
                          >
                            <LuEye className="w-[18px] h-[18px]" /> {t('View')}
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-gray-50 text-gray-600 font-semibold border-b border-gray-200 text-[11px]">
                      <tr>
                        <th className="px-3.5 py-2.5">{t('Type')}</th>
                        <th className="px-3.5 py-2.5">{t('Doc #')}</th>
                        <th className="px-3.5 py-2.5">{t('Date')}</th>
                        <th className="px-3.5 py-2.5">{t('Supplier')}</th>
                        <th className="px-3.5 py-2.5">{t('Mode / Ref')}</th>
                        <th className="px-3.5 py-2.5 text-right">{t('Amount')}</th>
                        <th className="px-3.5 py-2.5 text-right">{t('Due')}</th>
                        <th className="px-3.5 py-2.5 text-right">{t('View')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {pagedRows.map((row) => (
                        <tr key={`${row.entryType}_${row.id}`} className="hover:bg-gray-50/70">
                          <td className="px-3.5 py-2.5">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              row.entryType === 'PURCHASE'
                                ? 'bg-blue-50 text-blue-700 border-blue-200'
                                : row.entryType === 'RETURN'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            }`}>
                              {t(row.entryType)}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5 font-mono font-bold text-gray-900">
                            {row.documentNumber}
                            {row.reference && (
                              <p className="text-[10px] font-normal text-gray-400">{t('Ref')}: {row.reference}</p>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono text-[11px]">{formatDisplayDateIN(row.date)}</td>
                          <td className="px-3.5 py-2.5 font-semibold text-gray-800">{row.supplierName}</td>
                          <td className="px-3.5 py-2.5 text-[11px] text-gray-600">{row.mode ? t(row.mode) : ''}</td>
                          <td className="px-3.5 py-2.5 text-right font-mono font-bold text-gray-950">
                            ₹{row.amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </td>
                          <td className="px-3.5 py-2.5 text-right font-mono text-[11px] text-rose-600">
                            {row.dueAmount > 0 ? `₹${row.dueAmount.toLocaleString('en-IN')}` : '-'}
                          </td>
                          <td className="px-3.5 py-2.5 text-right">
                            {onSelectPurchaseDoc && row.raw && (
                              <button
                                type="button"
                                onClick={() =>
                                  onSelectPurchaseDoc({
                                    ...row.raw,
                                    _docKind: row.entryType === 'RETURN' ? 'return' : row.entryType === 'PAYMENT' ? 'payment' : 'purchase'
                                  })
                                }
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
                  totalItems={currentList.length}
                  pageSize={pageSize}
                  onPageChange={setPage}
                  onPageSizeChange={setPageSize}
                  label={t('transactions')}
                />
              </>
            )}
          </div>
        )}

        {activeTab === 'suppliers' && (
          <div className="border border-gray-200 rounded-xl overflow-hidden">
            {pagedRows.length === 0 ? (
              <p className="py-10 text-center text-xs text-gray-400">{t('No supplier purchase activity found.')}</p>
            ) : (
              <>
                <div className="md:hidden divide-y divide-gray-100 text-xs">
                  {pagedRows.map((sup) => {
                    const isOpen = expandedKey === sup.key;
                    return (
                      <div key={sup.key} className="p-3.5 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-bold text-gray-900 truncate">{sup.name}</p>
                            <p className="text-[10px] font-mono text-gray-500">
                              {sup.phone || '-'}{sup.gstin ? ` • ${sup.gstin}` : ''} • {t('{{count}} bills', { count: sup.purchaseCount })}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="font-mono font-bold text-gray-950">₹{sup.netSpend.toLocaleString('en-IN')}</p>
                            <p className="text-[10px] font-mono text-rose-600 font-semibold">
                              {t('Payable')}: ₹{sup.currentPayableBalance.toLocaleString('en-IN')}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center justify-between pt-1 border-t border-gray-100 text-[11px] font-mono text-gray-500">
                          <span>{t('Gross')} ₹{sup.grossSpend.toLocaleString('en-IN')} • {t('Ret')} ₹{sup.returnsAmount.toLocaleString('en-IN')}</span>
                          {sup.matchedBills.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setExpandedKey(isOpen ? '' : sup.key)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-gray-200 bg-white text-gray-600 cursor-pointer"
                            >
                              {isOpen ? t('Hide') : t('Bills')} {isOpen ? <LuChevronUp className="w-[18px] h-[18px]" /> : <LuChevronDown className="w-[18px] h-[18px]" />}
                            </button>
                          )}
                        </div>
                        {isOpen && (
                          <div className="space-y-1.5 pt-1">
                            {sup.matchedBills.map((b, i) => (
                              <div key={i} className="flex items-center justify-between text-[11px] bg-gray-50 px-2.5 py-1.5 rounded-lg border border-gray-200">
                                <span className="font-mono truncate pr-2">
                                  <b>{b.entryType}</b> • {b.documentNumber} • {formatDisplayDateIN(b.date)}
                                </span>
                                <span className="font-mono font-bold shrink-0">₹{b.amount.toLocaleString('en-IN')}</span>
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
                        <th className="px-3.5 py-2.5">{t('Supplier')}</th>
                        <th className="px-3.5 py-2.5 text-right">{t('Bills')}</th>
                        <th className="px-3.5 py-2.5 text-right">{t('Gross Spend')}</th>
                        <th className="px-3.5 py-2.5 text-right">{t('Returns')}</th>
                        <th className="px-3.5 py-2.5 text-right">{t('Net Spend')}</th>
                        <th className="px-3.5 py-2.5 text-right">{t('Current Payable')}</th>
                        <th className="px-2 py-2.5 w-10"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {pagedRows.map((sup) => {
                        const isOpen = expandedKey === sup.key;
                        return (
                          <React.Fragment key={sup.key}>
                            <tr className="hover:bg-gray-50/70">
                              <td className="px-3.5 py-2.5">
                                <p className="font-bold text-gray-900">{sup.name}</p>
                                <p className="text-[10px] font-mono text-gray-500">
                                  {sup.phone || '-'}{sup.gstin ? ` • ${sup.gstin}` : ''}
                                </p>
                              </td>
                              <td className="px-3.5 py-2.5 text-right font-mono">{sup.purchaseCount}</td>
                              <td className="px-3.5 py-2.5 text-right font-mono">₹{sup.grossSpend.toLocaleString('en-IN')}</td>
                              <td className="px-3.5 py-2.5 text-right font-mono text-amber-700">₹{sup.returnsAmount.toLocaleString('en-IN')}</td>
                              <td className="px-3.5 py-2.5 text-right font-mono font-bold text-gray-950">₹{sup.netSpend.toLocaleString('en-IN')}</td>
                              <td className="px-3.5 py-2.5 text-right font-mono font-bold text-rose-600">
                                ₹{sup.currentPayableBalance.toLocaleString('en-IN')}
                              </td>
                              <td className="px-2 py-2.5 text-center">
                                {sup.matchedBills.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setExpandedKey(isOpen ? '' : sup.key)}
                                    className="p-1 text-gray-400 hover:text-gray-800 cursor-pointer"
                                  >
                                    {isOpen ? <LuChevronUp className="w-[18px] h-[18px]" /> : <LuChevronDown className="w-[18px] h-[18px]" />}
                                  </button>
                                )}
                              </td>
                            </tr>
                            {isOpen && (
                              <tr className="bg-gray-50/70">
                                <td colSpan={7} className="px-4 py-3">
                                  <div className="space-y-1.5">
                                    {sup.matchedBills.map((b, i) => (
                                      <div key={i} className="flex items-center justify-between text-[11px] bg-white px-3 py-1.5 rounded-lg border border-gray-200">
                                        <span className="font-mono">
                                          <b>{b.entryType}</b> • {b.documentNumber} • {formatDisplayDateIN(b.date)}
                                        </span>
                                        <span className="font-mono font-bold">₹{b.amount.toLocaleString('en-IN')}</span>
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
                  totalItems={currentList.length}
                  pageSize={pageSize}
                  onPageChange={setPage}
                  onPageSizeChange={setPageSize}
                  label={t('suppliers')}
                />
              </>
            )}
          </div>
        )}

        {activeTab === 'items' && (
          <div className="border border-gray-200 rounded-xl overflow-hidden">
            {pagedRows.length === 0 ? (
              <p className="py-10 text-center text-xs text-gray-400">{t('No purchased items in selected period.')}</p>
            ) : (
              <>
                <div className="md:hidden divide-y divide-gray-100 text-xs">
                  {pagedRows.map((it) => {
                    const isOpen = expandedKey === it.key;
                    return (
                      <div key={it.key} className="p-3.5 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-bold text-gray-900">
                              {it.name}{it.variantTitle ? ` (${it.variantTitle})` : ''}
                            </p>
                            <p className="text-[10px] font-mono text-gray-500">
                              {t('HSN')}: {it.hsnCode || '-'} • {t('Avg')} ₹{it.avgCostPrice.toFixed(2)} ({t('Last')} ₹{it.lastCostPrice.toFixed(2)})
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="font-mono font-bold text-gray-950">
                              ₹{it.netSpend.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                            </p>
                            <p className="text-[10px] font-mono text-gray-500">{t('Net Qty')}: {it.netQty}</p>
                          </div>
                        </div>
                        <div className="flex items-center justify-between pt-1 border-t border-gray-100 text-[11px] font-mono text-gray-500">
                          <span>{t('Pur')}: {it.qtyPurchased} {t(it.unit)} • {t('Ret')}: {it.qtyReturned}</span>
                          {it.matchedBills?.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setExpandedKey(isOpen ? '' : it.key)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-gray-200 bg-white text-gray-600 cursor-pointer"
                            >
                              {isOpen ? t('Hide') : t('Bills')} {isOpen ? <LuChevronUp className="w-[18px] h-[18px]" /> : <LuChevronDown className="w-[18px] h-[18px]" />}
                            </button>
                          )}
                        </div>
                        {isOpen && (
                          <div className="space-y-1.5 pt-1">
                            {it.matchedBills.map((b, i) => (
                              <div key={i} className="flex items-center justify-between text-[11px] bg-gray-50 px-2.5 py-1.5 rounded-lg border border-gray-200 gap-2">
                                <span className="font-mono truncate">
                                  <b>{b.entryType}</b> • {b.documentNumber} • {b.supplierName} • {formatDisplayDateIN(b.date)}
                                </span>
                                <span className="font-mono shrink-0">
                                  {b.quantity} × ₹{b.price.toFixed(2)} = <b>₹{b.total.toLocaleString('en-IN')}</b>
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
                        <th className="px-3.5 py-2.5">{t('Item')}</th>
                        <th className="px-3.5 py-2.5 text-right">{t('Purchased')}</th>
                        <th className="px-3.5 py-2.5 text-right">{t('Returned')}</th>
                        <th className="px-3.5 py-2.5 text-right">{t('Net Qty')}</th>
                        <th className="px-3.5 py-2.5 text-right">{t('Avg / Last Cost')}</th>
                        <th className="px-3.5 py-2.5 text-right">{t('Net Spend')}</th>
                        <th className="px-2 py-2.5 w-10"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {pagedRows.map((it) => {
                        const isOpen = expandedKey === it.key;
                        return (
                          <React.Fragment key={it.key}>
                            <tr className="hover:bg-gray-50/70">
                              <td className="px-3.5 py-2.5">
                                <p className="font-bold text-gray-900">
                                  {it.name}{it.variantTitle ? ` (${it.variantTitle})` : ''}
                                </p>
                                <p className="text-[10px] font-mono text-gray-500">{t('HSN')}: {it.hsnCode || '-'}</p>
                              </td>
                              <td className="px-3.5 py-2.5 text-right font-mono">{it.qtyPurchased} {t(it.unit)}</td>
                              <td className="px-3.5 py-2.5 text-right font-mono text-amber-700">{it.qtyReturned}</td>
                              <td className="px-3.5 py-2.5 text-right font-mono font-bold">{it.netQty}</td>
                              <td className="px-3.5 py-2.5 text-right font-mono text-[11px]">
                                ₹{it.avgCostPrice.toFixed(2)}
                                <p className="text-[10px] text-gray-400">{t('Last')} ₹{it.lastCostPrice.toFixed(2)}</p>
                              </td>
                              <td className="px-3.5 py-2.5 text-right font-mono font-bold text-gray-950">
                                ₹{it.netSpend.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                              </td>
                              <td className="px-2 py-2.5 text-center">
                                <button
                                  type="button"
                                  onClick={() => setExpandedKey(isOpen ? '' : it.key)}
                                  className="p-1 text-gray-400 hover:text-gray-800 cursor-pointer"
                                >
                                  {isOpen ? <LuChevronUp className="w-[18px] h-[18px]" /> : <LuChevronDown className="w-[18px] h-[18px]" />}
                                </button>
                              </td>
                            </tr>
                            {isOpen && (
                              <tr className="bg-gray-50/70">
                                <td colSpan={7} className="px-4 py-3">
                                  <div className="space-y-1.5">
                                    {it.matchedBills.map((b, i) => (
                                      <div key={i} className="flex items-center justify-between text-[11px] bg-white px-3 py-1.5 rounded-lg border border-gray-200">
                                        <span className="font-mono">
                                          <b>{t(b.entryType)}</b> • {b.documentNumber} • {b.supplierName} • {formatDisplayDateIN(b.date)}
                                        </span>
                                        <span className="font-mono">
                                          {t('Qty')} {b.quantity} × ₹{b.price.toFixed(2)} = <b>₹{b.total.toLocaleString('en-IN')}</b>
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
                  totalItems={currentList.length}
                  pageSize={pageSize}
                  onPageChange={setPage}
                  onPageSizeChange={setPageSize}
                  label={t('items')}
                />
              </>
            )}
          </div>
        )}

        {activeTab === 'gstr2' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-gray-50 border border-gray-200">
                <p className="text-gray-500">{t('B2B GSTIN Bills')}</p>
                <p className="text-lg font-bold font-mono text-gray-900">{report.gstr2Itc.summary.b2bCount}</p>
              </div>
              <div className="p-3 rounded-xl bg-gray-50 border border-gray-200">
                <p className="text-gray-500">{t('Unregistered Bills')}</p>
                <p className="text-lg font-bold font-mono text-gray-900">{report.gstr2Itc.summary.unregisteredCount}</p>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                <p className="text-amber-800">{t('ITC Reversal (Returns)')}</p>
                <p className="text-lg font-bold font-mono text-amber-900">
                  ₹{report.gstr2Itc.summary.reversalItc.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                <p className="text-emerald-800">{t('Net Eligible ITC')}</p>
                <p className="text-lg font-bold font-mono text-emerald-900">
                  ₹{report.gstr2Itc.summary.netEligibleItc.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </p>
              </div>
            </div>

            <div className="border border-gray-200 rounded-xl overflow-hidden">
              {pagedRows.length === 0 ? (
                <p className="py-10 text-center text-xs text-gray-400">
                  {t('No B2B purchases with Supplier GSTIN recorded in this period.')}
                </p>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-gray-50 text-gray-600 font-semibold border-b border-gray-200 text-[11px]">
                        <tr>
                          <th className="px-3.5 py-2.5">{t('Supplier GSTIN')}</th>
                          <th className="px-3.5 py-2.5">{t('Supplier')}</th>
                          <th className="px-3.5 py-2.5">{t('Purchase #')}</th>
                          <th className="px-3.5 py-2.5">{t('Date')}</th>
                          <th className="px-3.5 py-2.5 text-right">{t('Taxable')}</th>
                          <th className="px-3.5 py-2.5 text-right">{t('CGST')}</th>
                          <th className="px-3.5 py-2.5 text-right">{t('SGST')}</th>
                          <th className="px-3.5 py-2.5 text-right">{t('IGST')}</th>
                          <th className="px-3.5 py-2.5 text-right">{t('Invoice Val')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {pagedRows.map((b, i) => (
                          <tr key={i} className="hover:bg-gray-50/70 font-mono text-[11px]">
                            <td className="px-3.5 py-2.5 font-bold text-gray-900">{b.gstin}</td>
                            <td className="px-3.5 py-2.5 font-sans font-semibold text-gray-800">{b.supplierName}</td>
                            <td className="px-3.5 py-2.5">{b.purchaseNumber}</td>
                            <td className="px-3.5 py-2.5">{b.dateDisplay}</td>
                            <td className="px-3.5 py-2.5 text-right">₹{b.taxableValue.toFixed(2)}</td>
                            <td className="px-3.5 py-2.5 text-right">₹{b.cgst.toFixed(2)}</td>
                            <td className="px-3.5 py-2.5 text-right">₹{b.sgst.toFixed(2)}</td>
                            <td className="px-3.5 py-2.5 text-right">₹{b.igst.toFixed(2)}</td>
                            <td className="px-3.5 py-2.5 text-right font-bold">₹{b.invoiceValue.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <Pagination
                    currentPage={safePage}
                    totalItems={currentList.length}
                    pageSize={pageSize}
                    onPageChange={setPage}
                    onPageSizeChange={setPageSize}
                    label={t('B2B bills')}
                  />
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
