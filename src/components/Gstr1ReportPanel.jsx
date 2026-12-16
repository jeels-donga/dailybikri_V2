import React, { useEffect, useMemo, useState } from 'react';
import {
  LuDownload,
  LuFileCode2,
  LuFileSpreadsheet,
  LuFileText,
  LuPrinter,
  LuSearch
} from 'react-icons/lu';
import Pagination, { paginate } from './Pagination';
import { computeGstr1Report } from '../../shared/invoiceAutomation';
import { buildMultiSheetXlsxBlob, objectsToCsv, triggerBlobDownload } from '../utils/spreadsheet';
import { useTranslation } from '../context/LanguageContext';
import MultiSelectFilter from './common/MultiSelectFilter';
import { matchesMultiFilter, toggleMultiFilterValue } from '../../shared/filterUtils';

export default function Gstr1ReportPanel({
  invoices = [],
  sellReturns = [],
  customers = [],
  settings = {},
  rangeLabel = 'All Time',
  onSelectInvoice
}) {
  const { t } = useTranslation();
  const [section, setSection] = useState('register'); // 'register' | 'b2b' | 'b2cs' | 'hsn' | 'cdnr'
  const [supplyFilters, setSupplyFilters] = useState([]); // 'B2B' | 'B2C'
  const [taxModeFilters, setTaxModeFilters] = useState([]); // 'Intra-State' | 'Inter-State'
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  useEffect(() => {
    setPage(1);
  }, [section, supplyFilters, taxModeFilters, searchTerm, invoices.length]);

  const gstr1 = useMemo(
    () => computeGstr1Report({ invoices, sellReturns, customers, settings }),
    [invoices, sellReturns, customers, settings]
  );

  const invoiceById = useMemo(() => {
    const map = new Map();
    (invoices || []).forEach((inv) => {
      map.set(String(inv.id || inv._id || ''), inv);
    });
    return map;
  }, [invoices]);

  const activeList = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (section === 'register') {
      return gstr1.registerRows.filter((row) => {
        if (!matchesMultiFilter(supplyFilters, row.supplyType)) return false;
        if (!matchesMultiFilter(taxModeFilters, row.taxMode || '')) return false;
        if (!q) return true;
        return (
          (row.invoiceNumber || '').toLowerCase().includes(q) ||
          (row.customerName || '').toLowerCase().includes(q) ||
          (row.buyerGstin || '').toLowerCase().includes(q) ||
          (row.placeOfSupply || '').toLowerCase().includes(q)
        );
      });
    }
    if (section === 'b2b') {
      return gstr1.b2bRows.filter((r) =>
        !q ||
        (r.invoiceNumber || '').toLowerCase().includes(q) ||
        (r.receiverName || '').toLowerCase().includes(q) ||
        (r.gstin || '').toLowerCase().includes(q)
      );
    }
    if (section === 'b2cs') {
      return gstr1.b2csRows.filter((r) =>
        !q ||
        (r.placeOfSupply || '').toLowerCase().includes(q) ||
        String(r.rate).includes(q)
      );
    }
    if (section === 'hsn') {
      return gstr1.hsnRows.filter((r) =>
        !q ||
        (r.hsnCode || '').toLowerCase().includes(q) ||
        (r.description || '').toLowerCase().includes(q)
      );
    }
    return gstr1.cdnrRows.filter((r) =>
      !q ||
      (r.returnNumber || '').toLowerCase().includes(q) ||
      (r.originalInvoiceNumber || '').toLowerCase().includes(q) ||
      (r.customerName || '').toLowerCase().includes(q) ||
      (r.buyerGstin || '').toLowerCase().includes(q)
    );
  }, [gstr1, section, supplyFilters, taxModeFilters, searchTerm]);

  const { slice: pagedRows, safePage } = paginate(activeList, page, pageSize);

  const handleExportWorkbook = async () => {
    const s = gstr1.summary;
    const summarySheetRows = [
      { Metric: 'Store Name', Value: settings?.storeName || '' },
      { Metric: 'Store GSTIN', Value: settings?.gstin || 'Not Configured' },
      { Metric: 'Period', Value: rangeLabel },
      { Metric: 'Total Invoices', Value: s.totalInvoices },
      { Metric: 'B2B Invoices (with GSTIN)', Value: s.b2bCount },
      { Metric: 'B2C Invoices', Value: s.b2cCount },
      { Metric: 'Total Taxable Value (₹)', Value: s.totalTaxableValue },
      { Metric: 'Total CGST (₹)', Value: s.totalCgst },
      { Metric: 'Total SGST (₹)', Value: s.totalSgst },
      { Metric: 'Total IGST (₹)', Value: s.totalIgst },
      { Metric: 'Gross GST Tax (₹)', Value: s.totalTax },
      { Metric: 'Total Invoice Value (₹)', Value: s.totalInvoiceValue },
      { Metric: 'Total Collected (₹)', Value: s.totalPaid },
      { Metric: 'Total Pending Due (₹)', Value: s.totalDue },
      { Metric: 'Sales Returns / Credit Notes Count', Value: s.returnsCount },
      { Metric: 'Credit Notes Value (₹)', Value: s.totalCreditNoteValue },
      { Metric: 'Credit Notes Tax Reversal (₹)', Value: s.totalCreditTax },
      { Metric: 'Net GST Payable (₹)', Value: s.netTaxPayable }
    ];

    const blob = await buildMultiSheetXlsxBlob([
      {
        name: 'CA_Monthly_Summary',
        rows: summarySheetRows,
        emptyFallback: { Metric: 'Summary', Value: 0 }
      },
      {
        name: 'Invoice_Register',
        rows: gstr1.registerRows.map((r) => ({
          'Invoice No': r.invoiceNumber,
          'Invoice Date': r.dateDisplay,
          'Due Date': r.dueDateDisplay,
          'Aging': r.agingBucket,
          'Customer Name': r.customerName,
          'Phone': r.customerPhone,
          'Buyer GSTIN': r.buyerGstin || 'Unregistered',
          'Supply Type': r.supplyType,
          'Place of Supply': r.placeOfSupply,
          'Tax Mode': r.taxMode,
          'Taxable Value': r.taxableValue,
          'CGST': r.cgst,
          'SGST': r.sgst,
          'IGST': r.igst,
          'Total GST': r.taxTotal,
          'Shipping': r.shippingCharges,
          'Discount': r.discount,
          'Grand Total': r.grandTotal,
          'Paid': r.paidAmount,
          'Due': r.dueAmount,
          'Payment Mode': r.paymentMode,
          'Status': r.status
        })),
        emptyFallback: { 'Invoice No': 'No Invoices in Period' }
      },
      {
        name: 'GSTR1_B2B',
        rows: gstr1.b2bRows.map((r) => ({
          'GSTIN/UIN of Recipient': r.gstin,
          'Receiver Name': r.receiverName,
          'Invoice Number': r.invoiceNumber,
          'Invoice Date': r.invoiceDate,
          'Invoice Value': r.invoiceValue,
          'Place of Supply': r.placeOfSupply,
          'Reverse Charge': r.reverseCharge,
          'Invoice Type': r.invoiceType,
          'Rate (%)': r.rate,
          'Taxable Value': r.taxableValue,
          'IGST': r.igst,
          'CGST': r.cgst,
          'SGST': r.sgst,
          'Cess': r.cess
        })),
        emptyFallback: { 'GSTIN/UIN of Recipient': 'No B2B Invoices' }
      },
      {
        name: 'GSTR1_B2CS',
        rows: gstr1.b2csRows.map((r) => ({
          'Type': r.type,
          'Place of Supply': r.placeOfSupply,
          'Rate (%)': r.rate,
          'Invoice Count': r.invoiceCount,
          'Taxable Value': r.taxableValue,
          'IGST': r.igst,
          'CGST': r.cgst,
          'SGST': r.sgst,
          'Cess': r.cess
        })),
        emptyFallback: { 'Type': 'OE', 'Place of Supply': 'No B2C Summary' }
      },
      {
        name: 'GSTR1_HSN_Summary',
        rows: gstr1.hsnRows.map((h) => ({
          'HSN': h.hsnCode,
          'Description': h.description,
          'UQC': h.uqc,
          'Rate (%)': h.gstRate,
          'Total Quantity': h.totalQty,
          'Total Value': h.totalValue,
          'Taxable Value': h.taxableValue,
          'IGST': h.igst,
          'CGST': h.cgst,
          'SGST': h.sgst
        })),
        emptyFallback: { 'HSN': 'No HSN Items' }
      },
      {
        name: 'Credit_Notes_Returns',
        rows: gstr1.cdnrRows.map((c) => ({
          'Note Number': c.returnNumber,
          'Note Date': c.returnDate,
          'Original Invoice No': c.originalInvoiceNumber,
          'Original Invoice Date': c.originalInvoiceDate,
          'Customer Name': c.customerName,
          'Buyer GSTIN': c.buyerGstin || 'Unregistered',
          'Type': c.supplyType,
          'Place of Supply': c.placeOfSupply,
          'Taxable Value': c.taxableValue,
          'CGST': c.cgst,
          'SGST': c.sgst,
          'IGST': c.igst,
          'Note Value': c.noteValue,
          'Reason': c.reason
        })),
        emptyFallback: { 'Note Number': 'No Credit Notes' }
      }
    ]);
    triggerBlobDownload(blob, `DailyBikri_CA_GSTR1_Workbook_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const handleExportGstr1Json = () => {
    const json = JSON.stringify(gstr1.gstr1Json, null, 2);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8;' });
    triggerBlobDownload(blob, `DailyBikri_GSTR1_${gstr1.gstr1Json.fp || 'export'}.json`);
  };

  const handleExportRegisterCsv = async () => {
    const csvBody = await objectsToCsv(
      gstr1.registerRows.map((r) => ({
        Invoice_No: r.invoiceNumber,
        Date: r.dateDisplay,
        Due_Date: r.dueDateDisplay,
        Customer: r.customerName,
        Phone: r.customerPhone,
        Buyer_GSTIN: r.buyerGstin,
        Supply_Type: r.supplyType,
        Place_Of_Supply: r.placeOfSupply,
        Taxable_Value: r.taxableValue,
        CGST: r.cgst,
        SGST: r.sgst,
        IGST: r.igst,
        Total_Tax: r.taxTotal,
        Grand_Total: r.grandTotal,
        Paid: r.paidAmount,
        Due: r.dueAmount,
        Mode: r.paymentMode,
        Status: r.status
      }))
    );
    const csv = '\uFEFF' + csvBody;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    triggerBlobDownload(blob, `Invoice_Register_${new Date().toISOString().slice(0, 10)}.csv`);
  };

  const s = gstr1.summary;

  return (
    <div className="space-y-4">
      {/* CA / GSTR-1 KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3.5">
        <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs">
          <span className="text-[11px] sm:text-xs font-medium text-gray-500 block">{t('Invoices ({{range}})', { range: rangeLabel })}</span>
          <span className="text-lg sm:text-xl font-semibold font-mono text-gray-900 block mt-1">
            {s.totalInvoices}
          </span>
          <p className="text-[10px] text-gray-500 mt-0.5">
            {t('B2B')}: <b>{s.b2bCount}</b> • {t('B2C')}: <b>{s.b2cCount}</b>
          </p>
        </div>

        <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs">
          <span className="text-[11px] sm:text-xs font-medium text-gray-500 block">{t('Taxable Sales Value')}</span>
          <span className="text-lg sm:text-xl font-semibold font-mono text-gray-900 block mt-1 truncate">
            ₹{s.totalTaxableValue.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </span>
          <p className="text-[10px] text-gray-500 mt-0.5">
            {t('Invoice Total')}: ₹{s.totalInvoiceValue.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </p>
        </div>

        <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-blue-200/80 shadow-2xs">
          <span className="text-[11px] sm:text-xs font-medium text-blue-800 block">{t('Gross GST Collected')}</span>
          <span className="text-lg sm:text-xl font-semibold font-mono text-blue-700 block mt-1 truncate">
            ₹{s.totalTax.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </span>
          <p className="text-[10px] text-blue-600 mt-0.5 truncate">
            C: ₹{s.totalCgst} • S: ₹{s.totalSgst} • I: ₹{s.totalIgst}
          </p>
        </div>

        <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-emerald-200/80 shadow-2xs">
          <span className="text-[11px] sm:text-xs font-medium text-emerald-800 block">{t('Net Tax Payable')}</span>
          <span className="text-lg sm:text-xl font-semibold font-mono text-emerald-700 block mt-1 truncate">
            ₹{s.netTaxPayable.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </span>
          <p className="text-[10px] text-emerald-600 mt-0.5">
            {t('After {{count}} credit note(s) (-₹{{tax}})', { count: s.returnsCount, tax: s.totalCreditTax })}
          </p>
        </div>
      </div>

      {/* Main Container */}
      <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-gray-200/80 shadow-2xs flex flex-col gap-3.5">
        {/* Controls */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-gray-100">
          <div className="flex flex-wrap items-center gap-1 bg-gray-100 p-1 rounded-lg text-xs">
            {[
              { id: 'register', label: t('Invoice Register ({{count}})', { count: gstr1.registerRows.length }) },
              { id: 'b2b', label: `${t('B2B')} (${gstr1.b2bRows.length})` },
              { id: 'b2cs', label: `${t('B2CS')} (${gstr1.b2csRows.length})` },
              { id: 'hsn', label: `${t('HSN')} (${gstr1.hsnRows.length})` },
              { id: 'cdnr', label: t('Credit Notes ({{count}})', { count: gstr1.cdnrRows.length }) }
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                  section === tab.id ? 'bg-white text-gray-900 shadow-2xs font-semibold' : 'text-gray-600'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportRegisterCsv}
              className="px-2.5 py-1.5 bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LuDownload className="w-[18px] h-[18px]" />
              <span>{t('Register CSV')}</span>
            </button>
            <button
              type="button"
              onClick={handleExportGstr1Json}
              className="px-2.5 py-1.5 bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LuFileCode2 className="w-[18px] h-[18px] text-blue-600" />
              <span>{t('GSTR-1 JSON')}</span>
            </button>
            <button
              type="button"
              onClick={handleExportWorkbook}
              className="px-3 py-1.5 bg-gray-900 hover:bg-gray-800 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <LuFileSpreadsheet className="w-[18px] h-[18px] text-emerald-400" />
              <span>{t('CA Workbook (.xlsx)')}</span>
            </button>
          </div>
        </div>

        {/* Search & Supply filter */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="relative flex-1 max-w-sm">
            <LuSearch className="w-[18px] h-[18px] absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={t('Search invoice #, GSTIN, HSN, customer, state...')}
              className="w-full pl-8 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs"
            />
          </div>

          {section === 'register' && (
            <div className="flex flex-wrap items-center gap-2 self-start">
              <div className="flex items-center gap-1 bg-gray-100 p-0.5 rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => setSupplyFilters([])}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    supplyFilters.length === 0 ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600'
                  }`}
                >
                  {t('All Supplies')}
                </button>
                {['B2B', 'B2C'].map((st) => {
                  const active = supplyFilters.includes(st);
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setSupplyFilters((prev) => toggleMultiFilterValue(prev, st))}
                      className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                        active ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600'
                      }`}
                    >
                      {st}
                    </button>
                  );
                })}
              </div>

              <MultiSelectFilter
                label={t('Tax Mode')}
                allLabel={t('All Tax Modes')}
                options={[
                  { value: 'Intra-State', label: t('Intra-State') },
                  { value: 'Inter-State', label: t('Inter-State') },
                ]}
                selected={taxModeFilters}
                onChange={setTaxModeFilters}
              />

              {(supplyFilters.length > 0 || taxModeFilters.length > 0 || searchTerm) && (
                <button
                  type="button"
                  onClick={() => {
                    setSupplyFilters([]);
                    setTaxModeFilters([]);
                    setSearchTerm('');
                  }}
                  className="px-2.5 py-1.5 text-xs font-medium text-gray-600 hover:text-gray-900 bg-gray-100 hover:bg-gray-200/70 rounded-lg transition-colors cursor-pointer"
                >
                  {t('Clear Filters')}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Table Content */}
        {pagedRows.length === 0 ? (
          <div className="py-10 text-center text-gray-400">
            <LuFileText className="w-8 h-8 mx-auto mb-1.5 text-gray-300" />
            <p className="text-xs font-medium text-gray-600">{t('No records in this GSTR-1 section for {{range}}', { range: rangeLabel })}</p>
          </div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-gray-100 text-xs">
              {section === 'register' && pagedRows.map((r) => {
                const invObj = invoiceById.get(r.id);
                return (
                  <div key={r.id || r.invoiceNumber} className="p-3.5 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono font-semibold text-gray-900">{r.invoiceNumber}</span>
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded font-semibold border ${
                              r.supplyType === 'B2B'
                                ? 'bg-blue-50 text-blue-700 border-blue-200'
                                : 'bg-gray-100 text-gray-700 border-gray-200'
                            }`}
                          >
                            {r.supplyType}
                          </span>
                        </div>
                        <p className="font-medium text-gray-900 mt-0.5 truncate">{r.customerName}</p>
                        <p className="text-[10px] font-mono text-gray-400">
                          {r.dateDisplay} • {r.buyerGstin || 'B2C'} • {r.placeOfSupply}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-mono font-bold text-gray-900">₹{r.grandTotal.toFixed(2)}</p>
                        <p className="text-[10px] font-mono text-gray-500">{t('Tax')} ₹{r.taxTotal.toFixed(2)}</p>
                        {r.dueAmount > 0 && (
                          <p className="text-[10px] font-mono text-amber-700 font-semibold">{t('Due')} ₹{r.dueAmount}</p>
                        )}
                      </div>
                    </div>
                    {invObj && onSelectInvoice && (
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[10px] font-mono text-gray-400">
                          {t('Taxable')} ₹{r.taxableValue.toFixed(2)} ({r.igst > 0 ? `I:${r.igst}` : `C:${r.cgst} S:${r.sgst}`})
                        </span>
                        <button
                          type="button"
                          onClick={() => onSelectInvoice(invObj)}
                          className="p-1.5 text-gray-600 hover:text-gray-900 border border-gray-200 rounded-md cursor-pointer"
                        >
                          <LuPrinter className="w-[18px] h-[18px]" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}

              {section === 'b2b' && pagedRows.map((r, i) => (
                <div key={`${r.invoiceNumber}-${r.rate}-${i}`} className="p-3.5 space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono font-semibold text-blue-700">{r.gstin}</p>
                      <p className="font-medium text-gray-900 truncate">{r.receiverName}</p>
                      <p className="text-[10px] font-mono text-gray-500">
                        {r.invoiceNumber} • {r.invoiceDate} • {r.placeOfSupply} ({r.rate}%)
                      </p>
                    </div>
                    <div className="text-right shrink-0 font-mono">
                      <p className="font-bold text-gray-900">₹{r.invoiceValue.toFixed(2)}</p>
                      <p className="text-[10px] text-gray-500">{t('Taxable')} ₹{r.taxableValue.toFixed(2)}</p>
                      <p className="text-[10px] text-gray-500">
                        {r.igst > 0 ? `${t('IGST')} ₹${r.igst}` : `C ₹${r.cgst} / S ₹${r.sgst}`}
                      </p>
                    </div>
                  </div>
                </div>
              ))}

              {section === 'b2cs' && pagedRows.map((r, i) => (
                <div key={`${r.placeOfSupply}-${r.rate}-${i}`} className="p-3.5 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900">{r.placeOfSupply}</p>
                    <p className="text-[10px] font-mono text-gray-500">
                      {r.type} • {t('GST')} {r.rate}%
                    </p>
                  </div>
                  <div className="text-right shrink-0 font-mono">
                    <p className="font-semibold text-gray-900">₹{r.taxableValue.toFixed(2)}</p>
                    <p className="text-[10px] text-gray-500">
                      C ₹{r.cgst.toFixed(2)} • S ₹{r.sgst.toFixed(2)} • I ₹{r.igst.toFixed(2)}
                    </p>
                  </div>
                </div>
              ))}

              {section === 'hsn' && pagedRows.map((h, i) => (
                <div key={`${h.hsnCode}-${h.gstRate}-${i}`} className="p-3.5 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono font-semibold text-gray-900">{t('HSN')} {h.hsnCode} ({h.gstRate}%)</p>
                    <p className="text-gray-700 truncate">{h.description}</p>
                    <p className="text-[10px] font-mono text-gray-500">
                      {t('Qty')} {h.totalQty} • {t('Taxable')} ₹{h.taxableValue.toFixed(2)}
                    </p>
                  </div>
                  <div className="text-right shrink-0 font-mono">
                    <p className="font-semibold text-gray-900">₹{h.totalValue.toFixed(2)}</p>
                    <p className="text-[10px] text-gray-500">
                      {h.igst > 0 ? `I ₹${h.igst}` : `C ₹${h.cgst} / S ₹${h.sgst}`}
                    </p>
                  </div>
                </div>
              ))}

              {section === 'cdnr' && pagedRows.map((c, i) => (
                <div key={`${c.returnNumber}-${i}`} className="p-3.5 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-rose-700">{c.returnNumber}</span>
                      <span className="text-[10px] font-mono text-gray-400">{c.returnDate}</span>
                    </div>
                    <p className="font-medium text-gray-900 truncate">{c.customerName}</p>
                    <p className="text-[10px] font-mono text-gray-500">
                      {t('Orig')}: {c.originalInvoiceNumber} • {t(c.supplyType)} • {c.buyerGstin || t('Unregistered')}
                    </p>
                  </div>
                  <div className="text-right shrink-0 font-mono">
                    <p className="font-bold text-rose-700">₹{c.noteValue.toFixed(2)}</p>
                    <p className="text-[10px] text-gray-500">
                      {t('Taxable')} ₹{c.taxableValue.toFixed(2)} • {t('Tax')} ₹{(c.cgst + c.sgst + c.igst).toFixed(2)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
            <div className="hidden md:block overflow-x-auto">
              {section === 'register' && (
              <table className="w-full min-w-[780px] text-left text-xs">
                <thead className="bg-gray-50 border-b border-gray-200 text-gray-500 font-medium">
                  <tr>
                    <th className="py-2 px-3">{t('Invoice #')}</th>
                    <th className="py-2 px-3">{t('Date / Due')}</th>
                    <th className="py-2 px-3">{t('Customer / GSTIN')}</th>
                    <th className="py-2 px-3">{t('Type / PoS')}</th>
                    <th className="py-2 px-3 text-right">{t('Taxable')}</th>
                    <th className="py-2 px-3 text-right">{t('GST')}</th>
                    <th className="py-2 px-3 text-right">{t('Total / Due')}</th>
                    <th className="py-2 px-3 text-center">{t('View')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {pagedRows.map((r) => {
                    const invObj = invoiceById.get(r.id);
                    return (
                      <tr key={r.id || r.invoiceNumber} className="hover:bg-gray-50/70">
                        <td className="py-2 px-3 font-mono font-semibold text-gray-900">{r.invoiceNumber}</td>
                        <td className="py-2 px-3 font-mono text-gray-600">
                          <div>{r.dateDisplay}</div>
                          <div className="text-[10px] text-gray-400">{t('Due')}: {r.dueDateDisplay}</div>
                        </td>
                        <td className="py-2 px-3">
                          <div className="font-medium text-gray-900">{r.customerName}</div>
                          <div className="text-[10px] font-mono text-gray-400">
                            {r.buyerGstin || t('Unregistered (B2C)')}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded font-semibold border ${
                              r.supplyType === 'B2B'
                                ? 'bg-blue-50 text-blue-700 border-blue-200'
                                : 'bg-gray-100 text-gray-700 border-gray-200'
                            }`}
                          >
                            {r.supplyType}
                          </span>
                          <div className="text-[10px] text-gray-500 mt-0.5">{r.placeOfSupply}</div>
                        </td>
                        <td className="py-2 px-3 text-right font-mono">₹{r.taxableValue.toFixed(2)}</td>
                        <td className="py-2 px-3 text-right font-mono text-gray-600">
                          ₹{r.taxTotal.toFixed(2)}
                          <div className="text-[10px] text-gray-400">
                            {r.igst > 0 ? `I:${r.igst}` : `C:${r.cgst} S:${r.sgst}`}
                          </div>
                        </td>
                        <td className="py-2 px-3 text-right font-mono">
                          <div className="font-bold text-gray-900">₹{r.grandTotal.toFixed(2)}</div>
                          {r.dueAmount > 0 && (
                            <div className="text-[10px] text-amber-700 font-semibold">{t('Due')} ₹{r.dueAmount}</div>
                          )}
                        </td>
                        <td className="py-2 px-3 text-center">
                          {invObj && onSelectInvoice && (
                            <button
                              type="button"
                              onClick={() => onSelectInvoice(invObj)}
                              className="p-1.5 text-gray-600 hover:text-gray-900 border border-gray-200 rounded-md cursor-pointer"
                            >
                              <LuPrinter className="w-[18px] h-[18px]" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}

            {section === 'b2b' && (
              <table className="w-full min-w-[700px] text-left text-xs">
                <thead className="bg-gray-50 border-b border-gray-200 text-gray-500 font-medium">
                  <tr>
                    <th className="py-2 px-3">{t('Recipient GSTIN')}</th>
                    <th className="py-2 px-3">{t('Receiver')}</th>
                    <th className="py-2 px-3">{t('Invoice # / Date')}</th>
                    <th className="py-2 px-3">{t('Place of Supply')}</th>
                    <th className="py-2 px-3 text-right">{t('Rate')}</th>
                    <th className="py-2 px-3 text-right">{t('Taxable')}</th>
                    <th className="py-2 px-3 text-right">{t('CGST+SGST / IGST')}</th>
                    <th className="py-2 px-3 text-right">{t('Inv Value')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {pagedRows.map((r, i) => (
                    <tr key={`${r.invoiceNumber}-${r.rate}-${i}`} className="hover:bg-gray-50/70">
                      <td className="py-2 px-3 font-mono font-semibold text-blue-700">{r.gstin}</td>
                      <td className="py-2 px-3 font-medium text-gray-900">{r.receiverName}</td>
                      <td className="py-2 px-3 font-mono">
                        {r.invoiceNumber}
                        <div className="text-[10px] text-gray-400">{r.invoiceDate}</div>
                      </td>
                      <td className="py-2 px-3 text-gray-600">{r.placeOfSupply}</td>
                      <td className="py-2 px-3 text-right font-mono">{r.rate}%</td>
                      <td className="py-2 px-3 text-right font-mono">₹{r.taxableValue.toFixed(2)}</td>
                      <td className="py-2 px-3 text-right font-mono text-gray-600">
                        {r.igst > 0 ? `${t('IGST')} ₹${r.igst}` : `C ₹${r.cgst} / S ₹${r.sgst}`}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold">₹{r.invoiceValue.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {section === 'b2cs' && (
              <table className="w-full min-w-[600px] text-left text-xs">
                <thead className="bg-gray-50 border-b border-gray-200 text-gray-500 font-medium">
                  <tr>
                    <th className="py-2 px-3">{t('Type')}</th>
                    <th className="py-2 px-3">{t('Place of Supply')}</th>
                    <th className="py-2 px-3 text-right">{t('GST Rate')}</th>
                    <th className="py-2 px-3 text-right">{t('Taxable Value')}</th>
                    <th className="py-2 px-3 text-right">{t('CGST')}</th>
                    <th className="py-2 px-3 text-right">{t('SGST')}</th>
                    <th className="py-2 px-3 text-right">{t('IGST')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {pagedRows.map((r, i) => (
                    <tr key={`${r.placeOfSupply}-${r.rate}-${i}`} className="hover:bg-gray-50/70">
                      <td className="py-2 px-3 font-mono font-semibold">{r.type}</td>
                      <td className="py-2 px-3 text-gray-800">{r.placeOfSupply}</td>
                      <td className="py-2 px-3 text-right font-mono">{r.rate}%</td>
                      <td className="py-2 px-3 text-right font-mono font-semibold">₹{r.taxableValue.toFixed(2)}</td>
                      <td className="py-2 px-3 text-right font-mono">₹{r.cgst.toFixed(2)}</td>
                      <td className="py-2 px-3 text-right font-mono">₹{r.sgst.toFixed(2)}</td>
                      <td className="py-2 px-3 text-right font-mono">₹{r.igst.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {section === 'hsn' && (
              <table className="w-full min-w-[660px] text-left text-xs">
                <thead className="bg-gray-50 border-b border-gray-200 text-gray-500 font-medium">
                  <tr>
                    <th className="py-2 px-3">{t('HSN Code')}</th>
                    <th className="py-2 px-3">{t('Description')}</th>
                    <th className="py-2 px-3 text-right">{t('Rate')}</th>
                    <th className="py-2 px-3 text-right">{t('Total Qty')}</th>
                    <th className="py-2 px-3 text-right">{t('Taxable Value')}</th>
                    <th className="py-2 px-3 text-right">{t('Total Value')}</th>
                    <th className="py-2 px-3 text-right">{t('GST')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {pagedRows.map((h, i) => (
                    <tr key={`${h.hsnCode}-${h.gstRate}-${i}`} className="hover:bg-gray-50/70">
                      <td className="py-2 px-3 font-mono font-semibold text-gray-900">{h.hsnCode}</td>
                      <td className="py-2 px-3 text-gray-700">{h.description}</td>
                      <td className="py-2 px-3 text-right font-mono">{h.gstRate}%</td>
                      <td className="py-2 px-3 text-right font-mono">{h.totalQty}</td>
                      <td className="py-2 px-3 text-right font-mono">₹{h.taxableValue.toFixed(2)}</td>
                      <td className="py-2 px-3 text-right font-mono font-semibold">₹{h.totalValue.toFixed(2)}</td>
                      <td className="py-2 px-3 text-right font-mono text-gray-600">
                        {h.igst > 0 ? `I ₹${h.igst}` : `C ₹${h.cgst} / S ₹${h.sgst}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {section === 'cdnr' && (
              <table className="w-full min-w-[660px] text-left text-xs">
                <thead className="bg-gray-50 border-b border-gray-200 text-gray-500 font-medium">
                  <tr>
                    <th className="py-2 px-3">{t('Note #')}</th>
                    <th className="py-2 px-3">{t('Orig Invoice')}</th>
                    <th className="py-2 px-3">{t('Customer / GSTIN')}</th>
                    <th className="py-2 px-3">{t('Type')}</th>
                    <th className="py-2 px-3 text-right">{t('Taxable')}</th>
                    <th className="py-2 px-3 text-right">{t('Tax Reversal')}</th>
                    <th className="py-2 px-3 text-right">{t('Note Value')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {pagedRows.map((c, i) => (
                    <tr key={`${c.returnNumber}-${i}`} className="hover:bg-gray-50/70">
                      <td className="py-2 px-3 font-mono font-semibold text-rose-700">
                        {c.returnNumber}
                        <div className="text-[10px] text-gray-400">{c.returnDate}</div>
                      </td>
                      <td className="py-2 px-3 font-mono">{c.originalInvoiceNumber}</td>
                      <td className="py-2 px-3">
                        <div className="font-medium text-gray-900">{c.customerName}</div>
                        <div className="text-[10px] font-mono text-gray-400">{c.buyerGstin || 'Unregistered'}</div>
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px]">{c.supplyType}</td>
                      <td className="py-2 px-3 text-right font-mono">₹{c.taxableValue.toFixed(2)}</td>
                      <td className="py-2 px-3 text-right font-mono text-gray-600">
                        ₹{(c.cgst + c.sgst + c.igst).toFixed(2)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-rose-700">₹{c.noteValue.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          </>
        )}

        <Pagination
          currentPage={safePage}
          totalItems={activeList.length}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
          label={t('records')}
        />
      </div>
    </div>
  );
}
