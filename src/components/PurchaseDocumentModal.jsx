import React, { useState } from 'react';
import {
  LuX,
  LuPrinter,
  LuDownload,
  LuLoaderCircle,
  LuCircleCheckBig,
  LuCircleAlert,
  LuFileText,
  LuBuilding2
} from 'react-icons/lu';
import { formatDisplayDateIN } from '../../shared/invoiceAutomation';
import { useTranslation } from '../context/LanguageContext';
import { formatUnitPrintLines } from '../../shared/unitTracking';

function formatCurrency(val) {
  return (Number(val) || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

export default function PurchaseDocumentModal({ docData, settings = {}, onClose }) {
  const { t } = useTranslation();
  if (!docData) return null;

  const [isProcessing, setIsProcessing] = useState(false);
  const [status, setStatus] = useState({ msg: '', isError: false });

  const docKind = docData._docKind || (docData.returnNumber ? 'return' : docData.paymentNumber ? 'payment' : 'purchase');
  const docNumber = docData.purchaseNumber || docData.returnNumber || docData.paymentNumber || 'DOC';
  const docTitle = docData.documentTitle || (
    docKind === 'return'
      ? 'PURCHASE RETURN / DEBIT NOTE'
      : docKind === 'payment'
        ? 'SUPPLIER PAYMENT VOUCHER'
        : (docData.status === 'DRAFT' ? 'PURCHASE ORDER (DRAFT)' : 'PURCHASE INVOICE')
  );

  const supplier = docData.supplier || {
    name: docData.supplierName || 'Walk-in Supplier',
    phone: docData.supplierPhone || '',
    gstin: docData.supplierGstin || '',
    address: docData.supplierAddress || ''
  };

  const items = Array.isArray(docData.items) ? docData.items : [];
  const totalQty = items.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);

  const handleDownloadPdf = async () => {
    setIsProcessing(true);
    setStatus({ msg: '', isError: false });
    try {
      const el = document.getElementById('purchase-doc-print');
      if (!el) throw new Error(t('Document container missing'));

      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
        import('html2canvas-pro'),
        import('jspdf')
      ]);

      const canvas = await html2canvas(el, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false
      });

      const imgData = canvas.toDataURL('image/png');
      const pdfWidth = 210; // A4 width mm
      const pdfHeight = Math.max(140, (canvas.height * pdfWidth) / canvas.width);
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: [pdfWidth, pdfHeight]
      });
      pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight, undefined, 'FAST');
      pdf.save(`${docNumber}.pdf`);
      setStatus({ msg: t('Downloaded {{fileName}} successfully', { fileName: `${docNumber}.pdf` }), isError: false });
    } catch (err) {
      console.error('Purchase PDF error:', err);
      setStatus({ msg: t('Could not generate PDF. Use Print option instead.'), isError: true });
    } finally {
      setIsProcessing(false);
    }
  };

  const handlePrint = () => {
    const style = document.createElement('style');
    style.id = 'purchase-print-override';
    style.textContent = '@page { size: A4 portrait; margin: 10mm; }';
    document.head.appendChild(style);
    const cleanup = () => {
      const existing = document.getElementById('purchase-print-override');
      if (existing) existing.remove();
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    setTimeout(cleanup, 1500);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full overflow-hidden flex flex-col my-auto max-h-[94dvh]">
        {/* Header Bar */}
        <div className="bg-gray-900 text-white px-4 sm:px-6 py-3.5 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <LuFileText className="w-[18px] h-[18px] text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="font-semibold text-sm sm:text-base truncate">
                {t(docTitle)} • {docNumber}
              </h3>
              <p className="text-[11px] text-gray-300 truncate">
                {t('Supplier')}: {supplier.name || t('Walk-in Supplier')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-300 hover:text-white p-1 rounded-lg cursor-pointer shrink-0"
          >
            <LuX className="w-[18px] h-[18px]" />
          </button>
        </div>

        {/* Action Toolbar */}
        <div className="bg-gray-100 px-4 py-2.5 border-b border-gray-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isProcessing}
              className="px-3.5 py-2 bg-gray-900 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {isProcessing ? <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" /> : <LuDownload className="w-[18px] h-[18px]" />}
              <span>{t('Download PDF')}</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="px-3.5 py-2 bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <LuPrinter className="w-[18px] h-[18px]" />
              <span>{t('Print')}</span>
            </button>
          </div>
          {status.msg && (
            <div className={`text-xs font-medium flex items-center gap-1.5 px-2.5 py-1 rounded-md border ${
              status.isError ? 'bg-rose-50 text-rose-700 border-rose-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'
            }`}>
              {status.isError ? <LuCircleAlert className="w-[18px] h-[18px]" /> : <LuCircleCheckBig className="w-[18px] h-[18px]" />}
              <span>{status.msg}</span>
            </div>
          )}
        </div>

        {/* Printable Document Sheet (Always preserved light for crisp PDF & print) */}
        <div className="p-3 sm:p-6 bg-gray-200 overflow-y-auto flex-1">
          <div
            id="purchase-doc-print"
            className="preserve-light bg-white text-gray-900 p-5 sm:p-8 rounded-lg border border-gray-300 shadow-md max-w-2xl mx-auto space-y-5 text-xs"
          >
            {/* Top Banner */}
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-gray-200 pb-4">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-gray-500">
                  {t(docTitle)}
                </p>
                <h2 className="text-lg font-bold text-gray-950 mt-0.5">{docNumber}</h2>
                {docData.supplierInvoiceNumber && (
                  <p className="text-[11px] text-gray-600 mt-0.5 font-mono">
                    {t('Supplier Bill #')}: <span className="font-semibold text-gray-900">{docData.supplierInvoiceNumber}</span>
                  </p>
                )}
                {docData.originalPurchaseNumber && (
                  <p className="text-[11px] text-gray-600 mt-0.5 font-mono">
                    {t('Against Purchase')}: <span className="font-semibold text-gray-900">{docData.originalPurchaseNumber}</span>
                  </p>
                )}
              </div>

              <div className="text-right">
                {settings?.storeName && (
                  <p className="font-bold text-sm text-gray-950 uppercase">{settings.storeName}</p>
                )}
                {settings?.gstin && <p className="text-[11px] font-mono text-gray-700">{t('GSTIN')}: {settings.gstin}</p>}
                {settings?.phone && <p className="text-[11px] text-gray-600">{t('Ph')}: {settings.phone}</p>}
                {settings?.address && <p className="text-[11px] text-gray-500 max-w-[240px] ml-auto">{settings.address}</p>}
              </div>
            </div>

            {/* Supplier & Metadata Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-gray-50 p-3.5 rounded-lg border border-gray-200">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500 mb-1 flex items-center gap-1">
                  <LuBuilding2 className="w-[18px] h-[18px]" /> {t('Supplier / Vendor')}
                </p>
                <p className="font-bold text-sm text-gray-950">{supplier.name || t('Walk-in Supplier')}</p>
                {supplier.phone && <p className="text-gray-600 font-mono">{t('Ph')}: {supplier.phone}</p>}
                {supplier.gstin && <p className="text-gray-700 font-mono font-semibold">{t('GSTIN')}: {supplier.gstin}</p>}
                {supplier.address && <p className="text-gray-600 mt-0.5">{supplier.address}</p>}
              </div>
              <div className="sm:text-right space-y-1">
                <p><span className="text-gray-500">{t('Date:')}</span> <span className="font-semibold font-mono">{formatDisplayDateIN(docData.date || docData.createdAt)}</span></p>
                {docData.dueDate && docKind === 'purchase' && (
                  <p><span className="text-gray-500">{t('Due Date:')}</span> <span className="font-semibold font-mono">{formatDisplayDateIN(docData.dueDate)}</span></p>
                )}
                {docData.paymentTerm && (
                  <p><span className="text-gray-500">{t('Terms:')}</span> <span className="font-medium">{docData.paymentTerm}</span></p>
                )}
                {docData.paymentMode && (
                  <p><span className="text-gray-500">{t('Mode:')}</span> <span className="font-semibold">{docData.paymentMode}</span></p>
                )}
                {docData.refundMode && (
                  <p><span className="text-gray-500">{t('Settlement:')}</span> <span className="font-semibold">{docData.refundMode}</span></p>
                )}
                {docData.method && (
                  <p><span className="text-gray-500">{t('Method:')}</span> <span className="font-semibold">{docData.method}</span></p>
                )}
                {docData.status && (
                  <p><span className="text-gray-500">{t('Status:')}</span> <span className="font-bold uppercase">{docData.status.replace(/_/g, ' ')}</span></p>
                )}
              </div>
            </div>

            {/* Payment Voucher Body OR Items Table */}
            {docKind === 'payment' ? (
              <div className="space-y-4">
                <div className="p-4 rounded-lg border border-gray-200 bg-emerald-50/40 flex items-center justify-between">
                  <div>
                    <p className="text-[11px] uppercase tracking-wider font-semibold text-gray-500">{t('Amount Paid to Supplier')}</p>
                    <p className="text-2xl font-bold font-mono text-gray-950 mt-0.5">₹{formatCurrency(docData.amount)}</p>
                  </div>
                  <div className="text-right text-[11px] space-y-0.5">
                    {docData.utr && <p className="font-mono"><span className="text-gray-500">{t('UTR/Ref:')}</span> <b>{docData.utr}</b></p>}
                    {docData.reference && <p className="font-mono"><span className="text-gray-500">{t('Against:')}</span> <b>{docData.reference}</b></p>}
                  </div>
                </div>

                {Array.isArray(docData.allocations) && docData.allocations.length > 0 && (
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5">{t('Bill Allocations')}</p>
                    <table className="w-full border border-gray-200 text-xs">
                      <thead className="bg-gray-100 text-gray-700 font-semibold">
                        <tr>
                          <th className="text-left px-3 py-2 border-b border-gray-200">{t('Purchase Bill #')}</th>
                          <th className="text-right px-3 py-2 border-b border-gray-200">{t('Allocated Amount')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {docData.allocations.map((a, idx) => (
                          <tr key={idx} className="border-b border-gray-100">
                            <td className="px-3 py-2 font-mono font-semibold">{a.purchaseNumber}</td>
                            <td className="px-3 py-2 text-right font-mono">₹{formatCurrency(a.amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {docData.note && (
                  <p className="text-gray-600"><span className="font-semibold text-gray-800">{t('Note:')}</span> {docData.note}</p>
                )}
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full border border-gray-200 border-collapse text-[11px]">
                    <thead className="bg-gray-100 text-gray-800 font-bold">
                      <tr>
                        <th className="border-b border-gray-200 px-2.5 py-2 text-left">#</th>
                        <th className="border-b border-gray-200 px-2.5 py-2 text-left">{t('Item & HSN')}</th>
                        <th className="border-b border-gray-200 px-2.5 py-2 text-right">{t('Qty')}</th>
                        <th className="border-b border-gray-200 px-2.5 py-2 text-right">{t('Rate')}</th>
                        <th className="border-b border-gray-200 px-2.5 py-2 text-right">{t('Disc')}</th>
                        <th className="border-b border-gray-200 px-2.5 py-2 text-right">{t('GST')}</th>
                        <th className="border-b border-gray-200 px-2.5 py-2 text-right">{t('Total')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((it, idx) => {
                        const rawUnits = Array.isArray(it.unitSnapshots) && it.unitSnapshots.length > 0
                          ? it.unitSnapshots
                          : (Array.isArray(it.units) ? it.units : []);
                        const enrichedUnits = rawUnits.map((u) => ({
                          ...u,
                          warrantyMonths: u?.warrantyMonths !== undefined ? u.warrantyMonths : it.warrantyMonths
                        }));
                        const unitPrintText = formatUnitPrintLines(enrichedUnits, it.trackingType);
                        return (
                        <tr key={idx} className="border-b border-gray-100">
                          <td className="px-2.5 py-2 font-mono text-gray-500">{idx + 1}</td>
                          <td className="px-2.5 py-2">
                            <p className="font-semibold text-gray-900">
                              {it.name}{it.variantTitle ? ` (${it.variantTitle})` : ''}
                            </p>
                            <p className="text-[10px] text-gray-500 font-mono">
                              {t('HSN')}: {it.hsnCode || '-'}
                              {it.batchNumber ? ` • ${t('Batch')}: ${it.batchNumber}` : ''}
                              {it.expiryDate ? ` • ${t('Exp')}: ${it.expiryDate}` : ''}
                            </p>
                            {unitPrintText && (
                              <p className="text-[10px] text-gray-700 font-mono mt-0.5 break-all">
                                {unitPrintText}
                              </p>
                            )}
                          </td>
                          <td className="px-2.5 py-2 text-right font-mono">{it.quantity}</td>
                          <td className="px-2.5 py-2 text-right font-mono">₹{formatCurrency(it.price)}</td>
                          <td className="px-2.5 py-2 text-right font-mono">
                            {Number(it.discount) > 0 ? `₹${formatCurrency(it.discount)}` : '-'}
                          </td>
                          <td className="px-2.5 py-2 text-right font-mono">
                            {Number(it.gstRate) > 0
                              ? `${it.gstRate}% (${it.isTaxInclusive ? 'Inc' : 'Exc'}) • ₹${formatCurrency(it.taxAmount)}`
                              : '0%'}
                          </td>
                          <td className="px-2.5 py-2 text-right font-mono font-bold">₹{formatCurrency(it.total)}</td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Totals & Tax Summary */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <div className="space-y-1.5 text-[11px] text-gray-600">
                    <p><span className="font-semibold text-gray-800">{t('Total Qty:')}</span> <span className="font-mono font-bold">{totalQty}</span></p>
                    {docData.reason && (
                      <p><span className="font-semibold text-gray-800">{t('Return Reason:')}</span> {docData.reason}</p>
                    )}
                    {docData.shippingDetails && (
                      <p><span className="font-semibold text-gray-800">{t('Transport/Ref:')}</span> {docData.shippingDetails}</p>
                    )}
                    {docData.notes && (
                      <p><span className="font-semibold text-gray-800">{t('Notes:')}</span> {docData.notes}</p>
                    )}
                  </div>

                  <div className="bg-gray-50 p-3 rounded-lg border border-gray-200 space-y-1 text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-gray-600">{t('Taxable Value')}</span>
                      <span className="font-mono font-medium">₹{formatCurrency(docData.subTotal)}</span>
                    </div>
                    {Number(docData.cgst) > 0 && (
                      <div className="flex justify-between">
                        <span className="text-gray-600">{t('CGST (Input)')}</span>
                        <span className="font-mono">₹{formatCurrency(docData.cgst)}</span>
                      </div>
                    )}
                    {Number(docData.sgst) > 0 && (
                      <div className="flex justify-between">
                        <span className="text-gray-600">{t('SGST (Input)')}</span>
                        <span className="font-mono">₹{formatCurrency(docData.sgst)}</span>
                      </div>
                    )}
                    {Number(docData.igst) > 0 && (
                      <div className="flex justify-between">
                        <span className="text-gray-600">{t('IGST (Input)')}</span>
                        <span className="font-mono">₹{formatCurrency(docData.igst)}</span>
                      </div>
                    )}
                    {Number(docData.discount) > 0 && (
                      <div className="flex justify-between text-emerald-700">
                        <span>{t('Bill Discount')}</span>
                        <span className="font-mono">-₹{formatCurrency(docData.discount)}</span>
                      </div>
                    )}
                    {Number(docData.shippingCharges) > 0 && (
                      <div className="flex justify-between">
                        <span className="text-gray-600">{t('Freight / Shipping')}</span>
                        <span className="font-mono">₹{formatCurrency(docData.shippingCharges)}</span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-gray-300 pt-1.5 mt-1 font-bold text-sm text-gray-950">
                      <span>{t('Grand Total')}</span>
                      <span className="font-mono">₹{formatCurrency(docData.grandTotal)}</span>
                    </div>
                    {docKind === 'purchase' && (
                      <>
                        <div className="flex justify-between text-emerald-700 font-semibold">
                          <span>{t('Paid')}</span>
                          <span className="font-mono">₹{formatCurrency(docData.paidAmount)}</span>
                        </div>
                        {Number(docData.returnedAmount) > 0 && (
                          <div className="flex justify-between text-amber-700 font-semibold">
                            <span>{t('Returned')}</span>
                            <span className="font-mono">₹{formatCurrency(docData.returnedAmount)}</span>
                          </div>
                        )}
                        <div className="flex justify-between text-rose-700 font-bold">
                          <span>{t('Balance Payable')}</span>
                          <span className="font-mono">₹{formatCurrency(docData.dueAmount)}</span>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Payment History on this bill */}
                {Array.isArray(docData.payments) && docData.payments.length > 0 && (
                  <div className="pt-2 border-t border-gray-200">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500 mb-1.5">
                      {t('Payments Recorded')}
                    </p>
                    <div className="space-y-1">
                      {docData.payments.map((pm, idx) => (
                        <div key={idx} className="flex flex-wrap items-center justify-between text-[11px] bg-gray-50 px-2.5 py-1.5 rounded border border-gray-200">
                          <span className="font-mono">
                            {pm.paymentNumber || `#${idx + 1}`} • {formatDisplayDateIN(pm.date)} • <b>{t(pm.method)}</b>
                            {pm.utr ? ` • ${t('Ref')}: ${pm.utr}` : ''}
                          </span>
                          <span className="font-mono font-bold text-emerald-700">₹{formatCurrency(pm.amount)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            <div className="border-t border-dashed border-gray-300 pt-3 flex items-center justify-between text-[10px] text-gray-500">
              <span>{t('Generated by DailyBikri Purchase Management')}</span>
              <span>{t('E & O E.')}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
