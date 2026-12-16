import React, { useState, useEffect } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { LuShare2, LuX, LuCircleCheckBig, LuCheck, LuLoaderCircle, LuDownload, LuCircleAlert, LuPrinter, LuFileText } from 'react-icons/lu';
import { useTranslation } from '../context/LanguageContext';
import A4TaxInvoice from './A4TaxInvoice';
import { resolveDefaultReceiptFormat } from '../../shared/a4InvoiceTemplate';
import { formatUnitPrintLines } from '../../shared/unitTracking';
import { sanitizeCustomerName } from '../../shared/invoiceAutomation';
import {
  cleanPhone,
  formatDateDDMMYYYY,
  formatTimeAMPM,
  buildWhatsAppInvoiceMessage,
  buildWhatsAppUrl
} from '../utils/whatsapp';

// Indian state code mapping from GSTIN
const GST_STATE_MAP = {
  '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh',
  '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan',
  '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh',
  '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura',
  '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand',
  '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat',
  '26': 'Dadra & Nagar Haveli', '27': 'Maharashtra', '28': 'Andhra Pradesh',
  '29': 'Karnataka', '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala',
  '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman & Nicobar', '36': 'Telangana',
  '37': 'Andhra Pradesh', '38': 'Ladakh'
};

function getPlaceOfSupply(gstin) {
  if (gstin && gstin.trim().length >= 2) {
    const code = gstin.trim().substring(0, 2);
    if (GST_STATE_MAP[code]) return GST_STATE_MAP[code];
  }
  return 'Gujarat';
}

// Convert numbers into standard Indian Currency words: e.g. "Rupees Four Thousand Eight Hundred and Eighty Only"
function numberToIndianWords(num) {
  const n = Math.round(Number(num) || 0);
  if (n === 0) return 'Rupees Zero Only';

  const a = ['', 'One ', 'Two ', 'Three ', 'Four ', 'Five ', 'Six ', 'Seven ', 'Eight ', 'Nine ', 'Ten ', 'Eleven ', 'Twelve ', 'Thirteen ', 'Fourteen ', 'Fifteen ', 'Sixteen ', 'Seventeen ', 'Eighteen ', 'Nineteen '];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  function inWords(val) {
    const numStr = ('000000000' + val).substr(-9);
    const match = numStr.match(/^(\d{2})(\d{2})(\d{2})(\d{1})(\d{2})$/);
    if (!match) return '';
    let str = '';
    str += (Number(match[1]) !== 0) ? (a[Number(match[1])] || b[match[1][0]] + ' ' + a[match[1][1]]) + 'Crore ' : '';
    str += (Number(match[2]) !== 0) ? (a[Number(match[2])] || b[match[2][0]] + ' ' + a[match[2][1]]) + 'Lakh ' : '';
    str += (Number(match[3]) !== 0) ? (a[Number(match[3])] || b[match[3][0]] + ' ' + a[match[3][1]]) + 'Thousand ' : '';
    str += (Number(match[4]) !== 0) ? (a[Number(match[4])] || b[match[4][0]] + ' ' + a[match[4][1]]) + 'Hundred ' : '';
    str += (Number(match[5]) !== 0) ? ((str !== '') ? 'and ' : '') + (a[Number(match[5])] || b[match[5][0]] + ' ' + a[match[5][1]]) : '';
    return str.trim();
  }

  return `Rupees ${inWords(n)} Only`;
}

function formatIndianCurrency(val) {
  const num = Number(val) || 0;
  return num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatFullPrintedOn(d) {
  const date = new Date(d || Date.now());
  const dateStr = formatDateDDMMYYYY(date);
  const timeStr = date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
  return `${dateStr} ${timeStr}`;
}

export function resolveThermalPaperWidth(settings) {
  return String(settings?.printerPaperWidth || '58mm').startsWith('80') ? 80 : 58;
}

// jsPDF has no page-level scale, so wrap the horizontal drawing calls to fit
// the same 80mm layout onto narrower 58mm POS rolls.
function scalePdfLayoutWidth(doc, scale) {
  if (!scale || Math.abs(scale - 1) < 0.0001) return doc;
  const scaleX = (value) => (typeof value === 'number' ? value * scale : value);
  const scaleOptions = (options) => {
    if (!options || typeof options !== 'object' || typeof options.maxWidth !== 'number') {
      return options;
    }
    return { ...options, maxWidth: options.maxWidth * scale };
  };

  return new Proxy(doc, {
    get(target, prop) {
      const value = Reflect.get(target, prop);
      if (typeof value !== 'function') return value;
      if (prop === 'text') {
        return (text, x, y, options) => value.call(target, text, scaleX(x), y, scaleOptions(options));
      }
      if (prop === 'line') {
        return (x1, y1, x2, y2, style) =>
          value.call(target, scaleX(x1), y1, scaleX(x2), y2, style);
      }
      if (prop === 'rect') {
        return (x, y, w, h, style) =>
          value.call(target, scaleX(x), y, w * scale, h, style);
      }
      if (prop === 'addImage') {
        return (image, format, x, y, w, h, alias, compression, rotation) =>
          value.call(
            target,
            image,
            format,
            scaleX(x),
            y,
            w * scale,
            h * scale,
            alias,
            compression,
            rotation
          );
      }
      if (prop === 'splitTextToSize') {
        return (text, maxWidth, options) =>
          value.call(target, text, scaleX(maxWidth), options);
      }
      return value.bind(target);
    }
  });
}

export default function ThermalReceipt({ invoice, settings, financialAccounts = [], products = [], onClose }) {
  const { t } = useTranslation();
  if (!invoice) return null;

  const paperWidthMm = resolveThermalPaperWidth(settings);
  const isNarrowPaper = paperWidthMm === 58;
  const paperShellWidth = isNarrowPaper ? '240px' : '340px';
  const qtyColClass = `text-right shrink-0 ${isNarrowPaper ? 'w-7' : 'w-8'}`;
  const mrpColClass = `text-right shrink-0 ${isNarrowPaper ? 'w-10' : 'w-14'}`;
  const discColClass = `text-right shrink-0 ${isNarrowPaper ? 'w-9' : 'w-12'}`;
  const netColClass = `text-right shrink-0 ${isNarrowPaper ? 'w-11' : 'w-14'}`;

  const [billFormat, setBillFormat] = useState(() => resolveDefaultReceiptFormat(invoice));
  const [isProcessing, setIsProcessing] = useState(false);
  const [actionType, setActionType] = useState(''); // 'whatsapp' | 'download'
  const [status, setStatus] = useState({ msg: '', isError: false });

  useEffect(() => {
    setBillFormat(resolveDefaultReceiptFormat(invoice));
  }, [invoice?.id, invoice?._id, invoice?.invoiceNumber, invoice?.source, invoice?.printFormat]);

  const items = invoice.items || [];
  const totalQty = items.reduce((sum, item) => sum + (Number(item.quantity) || 1), 0);
  const placeOfSupply = getPlaceOfSupply(settings?.gstin);
  const invoiceDateStr = formatDateDDMMYYYY(invoice.date);
  const invoiceTimeStr = formatTimeAMPM(invoice.date);
  const printedOnStr = formatFullPrintedOn(invoice.date);

  const sumItemsTotal = items.reduce((acc, it) => acc + (Number(it.total) > 0 ? Number(it.total) : (Number(it.price) * (Number(it.quantity) || 1))), 0);
  const hasTaxExclusive = items.some(it => !it.isTaxInclusive && (Number(it.gstRate) || 0) > 0);
  const isExclusiveTaxAdded = hasTaxExclusive || Math.abs(Number(invoice.grandTotal) - sumItemsTotal) > 0.05;
  const hasTaxBreakdown = isExclusiveTaxAdded || Number(invoice.cgst) > 0 || Number(invoice.sgst) > 0 || Number(invoice.igst) > 0;

  // Dynamic UPI Payment ID & URL (only displayed when merchant UPI/phone is configured)
  const displayUpiId = settings?.upiVpa || (settings?.phone ? `${cleanPhone(settings.phone)}@upi` : '');
  const upiUrl = displayUpiId
    ? `upi://pay?pa=${encodeURIComponent(displayUpiId)}&pn=${encodeURIComponent(settings?.storeName || '')}&am=${invoice.grandTotal}&cu=INR&tn=Invoice_${invoice.invoiceNumber}`
    : '';

  // Fallback vector PDF generator with DYNAMIC AUTO HEIGHT (strictly single page)
  const generateFallbackVectorPdf = async (inv, set) => {
    const { jsPDF } = await import('jspdf');
    const pdfWidth = paperWidthMm;
    const layoutScale = pdfWidth / 80;
    // Calculate exact required continuous height based on invoice items and optional sections
    let calculatedHeight = 110; // Base header, customer meta, totals, tax summary & footer
    calculatedHeight += (inv.items?.length || 1) * 9;
    if (inv.customer?.address) calculatedHeight += 10;
    calculatedHeight += 38; // Continuous height for UPI QR code block
    calculatedHeight += 20; // safety margin
    if (layoutScale < 1) calculatedHeight += 24; // narrower rolls wrap more text

    const doc = scalePdfLayoutWidth(
      new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: [pdfWidth, calculatedHeight],
        autoPaging: false
      }),
      layoutScale
    );

    let y = 8;
    doc.setFont('courier', 'bold');
    if (set?.storeName) {
      doc.setFontSize(11);
      doc.text(set.storeName.toUpperCase(), 40, y, { align: 'center' });
      y += 5;
    }

    doc.setFontSize(10);
    doc.text(inv.documentTitle || 'Invoice', 40, y, { align: 'center' });
    y += 4;

    doc.setFont('courier', 'normal');
    doc.setFontSize(7.5);
    if (set?.address) {
      const addressLines = doc.splitTextToSize(set.address.toUpperCase(), 70);
      doc.text(addressLines, 40, y, { align: 'center' });
      y += addressLines.length * 3.2 + 1.2;
    }
    if (set?.gstin) {
      doc.setFont('courier', 'bold');
      doc.text(`GSTIN NO : ${set.gstin}`, 40, y, { align: 'center' });
      doc.setFont('courier', 'normal');
      y += 4;
    }
    if (set?.email) {
      doc.text(`Email : ${set.email}`, 40, y, { align: 'center' });
      y += 3.5;
    }
    if (set?.phone) {
      doc.setFont('courier', 'bold');
      doc.text(`Phone No : +91-${cleanPhone(set.phone).slice(-10)}`, 40, y, { align: 'center' });
      doc.setFont('courier', 'normal');
      y += 4;
    }

    doc.setLineDashPattern([1, 1], 0);
    doc.line(5, y, 75, y);
    y += 4;

    doc.setFontSize(7);
    const thermalCustomerName = sanitizeCustomerName(inv.customer?.name);
    if (thermalCustomerName) {
      doc.text(`Name    : ${thermalCustomerName.toUpperCase()}`, 5, y, { maxWidth: 70 });
      y += 3.5;
    }
    doc.text(`Invoice : ${inv.invoiceNumber}`, 5, y);
    doc.text(`Date : ${formatDateDDMMYYYY(inv.date)}`, 75, y, { align: 'right' });
    y += 3.5;
    const phoneStr = inv.customer?.phone ? `+91-${cleanPhone(inv.customer.phone).slice(-10)}` : '-';
    doc.text(`Mobile  : ${phoneStr}`, 5, y);
    doc.text(`Time : ${formatTimeAMPM(inv.date)}`, 75, y, { align: 'right' });
    y += 3.5;

    doc.line(5, y, 75, y);
    y += 3;

    // Items header (Perfect column spacing: # at 5, Item at 9, Qty at 40, MRP at 52, Disc at 63, Net at 75)
    doc.setFont('courier', 'bold');
    doc.setFontSize(7);
    doc.text('#', 5, y);
    doc.text('Item', 9, y);
    doc.text('Qty', 40, y, { align: 'right' });
    doc.text('MRP', 52, y, { align: 'right' });
    doc.text('Disc', 63, y, { align: 'right' });
    doc.text('Net', 75, y, { align: 'right' });
    y += 2.5;
    doc.line(5, y, 75, y);
    y += 3.5;

    doc.setFont('courier', 'normal');
    (inv.items || []).forEach((item, idx) => {
      const origPrice = Number(item.originalPrice) > 0 ? Number(item.originalPrice) : Number(item.price);
      const disc = origPrice > Number(item.price) ? (origPrice - Number(item.price)) : 0;
      const itemName = (item.name || '') + (item.variantTitle && !item.name?.includes(item.variantTitle) ? ` (${item.variantTitle})` : '');
      const qtyNum = Number(item.quantity) || 1;
      const qtyStr = qtyNum % 1 === 0 ? String(qtyNum) : qtyNum.toFixed(2).replace(/\.?0+$/, '');
      const lineNet = Number(item.total) > 0 ? Number(item.total) : (Number(item.price) * qtyNum);

      doc.setFont('courier', 'bold');
      doc.setFontSize(7);
      doc.text(String(idx + 1), 5, y);
      doc.text(itemName.toUpperCase().substring(0, 16), 9, y);
      doc.setFont('courier', 'normal');
      doc.text(qtyStr, 40, y, { align: 'right' });
      doc.text(origPrice.toFixed(2), 52, y, { align: 'right' });
      doc.text(disc.toFixed(2), 63, y, { align: 'right' });
      doc.setFont('courier', 'bold');
      doc.text(lineNet.toFixed(2), 75, y, { align: 'right' });
      y += 3;

      // Wrap item name if longer than 16 chars to prevent any truncation
      if (itemName.length > 16) {
        doc.setFont('courier', 'normal');
        doc.setFontSize(6.5);
        doc.text(itemName.toUpperCase().substring(16, 36), 9, y);
        y += 2.8;
      }

      doc.setFont('courier', 'normal');
      doc.setFontSize(6);
      const taxAmountVal = Number(item.taxAmount) > 0 ? Number(item.taxAmount) : ((lineNet * (Number(item.gstRate) || 0)) / 100);
      const taxLabel = `HSN: ${item.hsnCode || '-'} GST ${item.gstRate || 0}% (${item.isTaxInclusive ? 'Inc' : 'Exc'})`;
      doc.text(taxLabel, 9, y, { maxWidth: 44 });
      if (!item.isTaxInclusive && Number(item.gstRate) > 0) {
        doc.text(`+GST: Rs.${formatIndianCurrency(taxAmountVal)}`, 75, y, { align: 'right' });
      }
      doc.setFontSize(7);
      y += 2.2;
      const unitPrintLine = formatUnitPrintLines(item.unitSnapshots, item.trackingType);
      if (unitPrintLine) {
        doc.setFont('courier', 'normal');
        doc.setFontSize(6);
        const wrappedUnit = doc.splitTextToSize(unitPrintLine, 64);
        doc.text(wrappedUnit, 9, y);
        y += wrappedUnit.length * 2.5 + 0.5;
        doc.setFontSize(7);
      }
    });

    y += 0.8;
    doc.line(5, y, 75, y);
    y += 3.2;

    // Totals calculations
    const sumItemsTotal = (inv.items || []).reduce((acc, it) => acc + (Number(it.total) > 0 ? Number(it.total) : (Number(it.price) * (Number(it.quantity) || 1))), 0);
    const hasTaxExclusive = (inv.items || []).some(it => !it.isTaxInclusive && (Number(it.gstRate) || 0) > 0);
    const isExclusiveTaxAdded = hasTaxExclusive || Math.abs(Number(inv.grandTotal) - sumItemsTotal) > 0.05;
    const hasTaxBreakdown = isExclusiveTaxAdded || Number(inv.cgst) > 0 || Number(inv.sgst) > 0 || Number(inv.igst) > 0;

    if (hasTaxBreakdown) {
      doc.setFont('courier', 'normal');
      doc.setFontSize(7);
      doc.text('TAXABLE VALUE', 5, y);
      doc.text(':', 30, y);
      doc.text(formatIndianCurrency(inv.subTotal || sumItemsTotal), 75, y, { align: 'right' });
      y += 3.2;

      if (Number(inv.cgst) > 0 && Number(inv.sgst) > 0) {
        doc.text('CGST', 5, y);
        doc.text(':', 30, y);
        doc.text(formatIndianCurrency(inv.cgst), 75, y, { align: 'right' });
        y += 3.2;

        doc.text('SGST', 5, y);
        doc.text(':', 30, y);
        doc.text(formatIndianCurrency(inv.sgst), 75, y, { align: 'right' });
        y += 3.2;
      } else if (Number(inv.igst) > 0) {
        doc.text('IGST', 5, y);
        doc.text(':', 30, y);
        doc.text(formatIndianCurrency(inv.igst), 75, y, { align: 'right' });
        y += 3.2;
      } else {
        doc.text('TAX (GST)', 5, y);
        doc.text(':', 30, y);
        doc.text(formatIndianCurrency(Number(inv.grandTotal) - Number(inv.subTotal || sumItemsTotal)), 75, y, { align: 'right' });
        y += 3.2;
      }
    }

    if (Number(inv.discount) > 0) {
      doc.setFont('courier', 'normal');
      doc.setFontSize(7);
      doc.text('DISCOUNT', 5, y);
      doc.text(':', 30, y);
      doc.text(`-${formatIndianCurrency(inv.discount)}`, 75, y, { align: 'right' });
      y += 3.2;
    }

    if (Number(inv.shippingCharges) > 0) {
      doc.setFont('courier', 'normal');
      doc.setFontSize(7);
      doc.text('SHIPPING', 5, y);
      doc.text(':', 30, y);
      doc.text(formatIndianCurrency(inv.shippingCharges), 75, y, { align: 'right' });
      y += 3.2;
    }

    doc.setFont('courier', 'bold');
    doc.setFontSize(7.5);
    doc.text('TOTAL', 5, y);
    doc.text(':', 30, y);
    doc.text(formatIndianCurrency(inv.grandTotal), 75, y, { align: 'right' });
    y += 3.5;

    doc.setFont('courier', 'normal');
    doc.setFontSize(7);
    doc.text('ROUND OFF', 5, y);
    doc.text(':', 30, y);
    doc.text('0.00', 75, y, { align: 'right' });
    y += 3.2;

    doc.setFont('courier', 'bold');
    const paidVal = inv.paidAmount !== undefined ? Number(inv.paidAmount) : Number(inv.grandTotal);
    const dueVal = inv.dueAmount !== undefined ? Number(inv.dueAmount) : Math.max(0, Number(inv.grandTotal) - paidVal);
    doc.text(`BY ${(inv.paymentMode || 'CASH').toUpperCase()}`, 5, y);
    doc.text(':', 30, y);
    doc.text(formatIndianCurrency(dueVal > 0 ? paidVal : inv.grandTotal), 75, y, { align: 'right' });
    y += 3.5;

    if (dueVal > 0) {
      doc.text('BALANCE DUE', 5, y);
      doc.text(':', 30, y);
      doc.text(formatIndianCurrency(dueVal), 75, y, { align: 'right' });
      y += 3.5;
    }
    y += 0.3;

    doc.line(5, y, 75, y);
    y += 3.5;

    // No of Qty
    const totalQtyDisplay = totalQty % 1 === 0 ? totalQty : totalQty.toFixed(2);
    doc.text(`NO OF QTY : ${totalQtyDisplay}`, 40, y, { align: 'center' });
    y += 3.5;
    doc.line(5, y, 75, y);
    y += 3.5;

    // Amount in words
    doc.setFont('courier', 'normal');
    doc.setFontSize(6.5);
    const amountWordsLines = doc.splitTextToSize(numberToIndianWords(inv.grandTotal), 70);
    doc.text(amountWordsLines, 5, y);
    y += amountWordsLines.length * 3.2 + 0.8;
    const taxNotice = hasTaxExclusive
      ? `Prices exclude tax for applicable items - Place of Supply : ${placeOfSupply}`
      : `Prices are inclusive of all taxes - Place of Supply : ${placeOfSupply}`;
    const taxNoticeLines = doc.splitTextToSize(taxNotice, 70);
    doc.text(taxNoticeLines, 5, y);
    y += taxNoticeLines.length * 3 + 2;

    // Tax Summary Table
    doc.setFont('courier', 'bold');
    doc.setFontSize(7);
    doc.text('TAX SUMMARY', 40, y, { align: 'center' });
    y += 2.5;
    doc.setLineDashPattern([], 0);
    doc.rect(5, y, 70, 8.5);
    doc.line(5, y + 4.25, 75, y + 4.25);
    doc.line(22, y, 22, y + 8.5);
    doc.line(35, y, 35, y + 8.5);
    doc.line(48, y, 48, y + 8.5);
    doc.line(61, y, 61, y + 8.5);

    doc.setFontSize(5.5);
    doc.text('TAXABLE', 13.5, y + 3, { align: 'center' });
    doc.text('CGST', 28.5, y + 3, { align: 'center' });
    doc.text('SGST', 41.5, y + 3, { align: 'center' });
    doc.text('Cess', 54.5, y + 3, { align: 'center' });
    doc.text('IGST', 68, y + 3, { align: 'center' });

    doc.setFont('courier', 'normal');
    doc.text(formatIndianCurrency(inv.subTotal), 13.5, y + 7.2, { align: 'center' });
    doc.text(formatIndianCurrency(inv.cgst || 0), 28.5, y + 7.2, { align: 'center' });
    doc.text(formatIndianCurrency(inv.sgst || 0), 41.5, y + 7.2, { align: 'center' });
    doc.text('0.00', 54.5, y + 7.2, { align: 'center' });
    doc.text(formatIndianCurrency(inv.igst || 0), 68, y + 7.2, { align: 'center' });
    y += 11;

    doc.setLineDashPattern([1, 1], 0);
    doc.line(5, y, 75, y);
    y += 4;

    doc.setFont('courier', 'bold');
    doc.setFontSize(7.5);
    doc.text('T & C', 40, y, { align: 'center' });
    y += 5;

    doc.text('Thank you for shopping with us', 40, y, { align: 'center' });
    y += 3.5;
    doc.setFont('courier', 'normal');
    doc.text('For Home Delivery', 40, y, { align: 'center' });
    y += 4;
    if (set?.phone) {
      doc.setFont('courier', 'bold');
      doc.setFontSize(10);
      doc.text(cleanPhone(set.phone).slice(-10), 40, y, { align: 'center' });
      y += 5;
    }

    // Dynamic UPI QR Code in fallback vector PDF
    const qrCanvas = document.getElementById('receipt-qr-code');
    if (qrCanvas) {
      try {
        const qrDataUrl = qrCanvas.toDataURL('image/png');
        doc.setLineDashPattern([1, 1], 0);
        doc.line(5, y, 75, y);
        y += 3.5;
        doc.setFont('courier', 'bold');
        doc.setFontSize(6.5);
        doc.text('SCAN & PAY VIA ANY UPI APP', 40, y, { align: 'center' });
        y += 2.5;
        doc.addImage(qrDataUrl, 'PNG', (80 - 25) / 2, y, 25, 25);
        y += 27;
        doc.setFont('courier', 'normal');
        doc.setFontSize(6.5);
        doc.text(`UPI ID: ${displayUpiId}`, 40, y, { align: 'center' });
        y += 4;
      } catch (e) {
        console.warn('Fallback PDF QR Code issue:', e);
      }
    }

    doc.setFont('courier', 'normal');
    doc.setFontSize(6);
    doc.text(`Printed On: ${printedOnStr}`, 5, y);
    doc.text('E & O E.', 75, y, { align: 'right' });

    return doc;
  };

  // Helper to generate crisp PDF: A4 portrait when in A4 mode, continuous 80mm thermal roll otherwise
  const generateInvoicePdf = async () => {
    if (billFormat === 'a4') {
      const a4El = document.getElementById('a4-invoice-print');
      if (a4El) {
        try {
          const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
            import('html2canvas-pro'),
            import('jspdf')
          ]);
          const canvas = await html2canvas(a4El, {
            scale: 2.5,
            useCORS: true,
            allowTaint: true,
            logging: false,
            backgroundColor: '#ffffff',
            scrollX: 0,
            scrollY: 0,
            width: Math.max(a4El.offsetWidth, a4El.scrollWidth),
            height: a4El.scrollHeight,
            windowWidth: Math.max(document.documentElement.offsetWidth, a4El.scrollWidth + 60),
            windowHeight: Math.max(document.documentElement.offsetHeight, a4El.scrollHeight + 60)
          });

          const imgData = canvas.toDataURL('image/png');
          const doc = new jsPDF({
            orientation: 'portrait',
            unit: 'mm',
            format: 'a4'
          });
          const margin = 8;
          const maxWidthMm = 210 - margin * 2;
          const maxHeightMm = 297 - margin * 2;
          const renderedHeightMm = (canvas.height * maxWidthMm) / canvas.width;

          if (renderedHeightMm <= maxHeightMm) {
            doc.addImage(imgData, 'PNG', margin, margin, maxWidthMm, renderedHeightMm, undefined, 'FAST');
          } else {
            // Fit proportionally onto 1 A4 page if within 1.15x, else tile clean A4 slices
            if (renderedHeightMm <= maxHeightMm * 1.12) {
              const fittedWidthMm = (canvas.width * maxHeightMm) / canvas.height;
              const offsetX = (210 - fittedWidthMm) / 2;
              doc.addImage(imgData, 'PNG', offsetX, margin, fittedWidthMm, maxHeightMm, undefined, 'FAST');
            } else {
              let heightLeft = renderedHeightMm;
              let positionY = margin;
              doc.addImage(imgData, 'PNG', margin, positionY, maxWidthMm, renderedHeightMm, undefined, 'FAST');
              heightLeft -= maxHeightMm;
              while (heightLeft > 1) {
                positionY = margin - (renderedHeightMm - heightLeft);
                doc.addPage();
                doc.addImage(imgData, 'PNG', margin, positionY, maxWidthMm, renderedHeightMm, undefined, 'FAST');
                heightLeft -= maxHeightMm;
              }
            }
          }
          return doc;
        } catch (a4Err) {
          console.warn('A4 PDF canvas capture fallback:', a4Err);
        }
      }
    }

    const receiptElement = document.getElementById('thermal-receipt');
    if (!receiptElement) {
      return await generateFallbackVectorPdf(invoice, settings);
    }

    try {
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
        import('html2canvas-pro'),
        import('jspdf')
      ]);

      // Temporarily ensure scroll container is scrolled to the absolute top before capturing
      const scrollParent = receiptElement.parentElement;
      const originalScrollTop = scrollParent ? scrollParent.scrollTop : 0;
      if (scrollParent) {
        scrollParent.scrollTop = 0;
      }

      // Capture full continuous height with html2canvas-pro at 3x retina resolution
      const canvas = await html2canvas(receiptElement, {
        scale: 3,
        useCORS: true,
        allowTaint: true,
        logging: false,
        backgroundColor: '#ffffff',
        scrollX: 0,
        scrollY: 0,
        width: receiptElement.offsetWidth,
        height: receiptElement.scrollHeight,
        windowWidth: document.documentElement.offsetWidth,
        windowHeight: document.documentElement.offsetHeight,
      });

      // Restore user's previous scroll position
      if (scrollParent) {
        scrollParent.scrollTop = originalScrollTop;
      }

      const imgData = canvas.toDataURL('image/png');
      const pdfWidth = paperWidthMm; // POS roll width from Store Settings (58mm or 80mm)
      // EXACT continuous AUTO height matching the exact rendered receipt content:
      const pdfHeight = (canvas.height * pdfWidth) / canvas.width;

      // Single continuous page - NEVER break into multiple pages!
      const doc = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: [pdfWidth, pdfHeight],
        autoPaging: false
      });

      doc.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight, undefined, 'FAST');
      return doc;
    } catch (renderError) {
      console.warn('Canvas render fallback triggered:', renderError);
      return await generateFallbackVectorPdf(invoice, settings);
    }
  };

  // Direct PDF Download Handler
  const handleDownloadPdf = async () => {
    setIsProcessing(true);
    setActionType('download');
    setStatus({ msg: '', isError: false });

    try {
      const doc = await generateInvoicePdf();
      const fileName = `Invoice_${invoice.invoiceNumber || 'receipt'}.pdf`;
      doc.save(fileName);
      setStatus({
        msg: billFormat === 'a4'
          ? t('A4 Tax Invoice PDF downloaded successfully!')
          : t('Single-page Invoice PDF downloaded successfully!'),
        isError: false
      });
    } catch (err) {
      console.error('Download error:', err);
      setStatus({ msg: t('Failed to download PDF. Please try again.'), isError: true });
    } finally {
      setIsProcessing(false);
      setActionType('');
    }
  };

  // WhatsApp PDF Share Handler
  const handleSharePdfWhatsApp = async () => {
    setIsProcessing(true);
    setActionType('whatsapp');
    setStatus({ msg: '', isError: false });

    try {
      const doc = await generateInvoicePdf();
      const fileName = `Invoice_${invoice.invoiceNumber || 'receipt'}.pdf`;
      const phone = invoice.customer?.phone || '';
      const messageText = buildWhatsAppInvoiceMessage(invoice, settings);

      const pdfBlob = doc.output('blob');
      const pdfFile = new File([pdfBlob], fileName, { type: 'application/pdf' });

      const isMobileOrTablet =
        /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '') ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

      // On mobile/tablet browsers that support Web Share API with files, share PDF + caption directly
      if (isMobileOrTablet && navigator.canShare && navigator.canShare({ files: [pdfFile] })) {
        try {
          await navigator.share({
            files: [pdfFile],
            title: `Invoice ${invoice.invoiceNumber || ''}`.trim(),
            text: messageText,
          });
          setStatus({ msg: t('Shared successfully on WhatsApp!'), isError: false });
          return;
        } catch (err) {
          if (err.name === 'AbortError') {
            return;
          }
        }
      }

      // Desktop / Web Browser fallback: Download PDF and open WhatsApp chat with caption prefilled
      doc.save(fileName);

      const whatsappUrl = buildWhatsAppUrl(phone, messageText);
      window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
      setStatus({
        msg: t('Invoice PDF downloaded & WhatsApp opened! Attach the PDF to send.'),
        isError: false
      });
    } catch (error) {
      console.error('Error generating or sharing PDF:', error);
      setStatus({ msg: t('Failed to generate PDF. Please try again.'), isError: true });
    } finally {
      setIsProcessing(false);
      setActionType('');
    }
  };

  const handleBrowserPrint = () => {
    if (billFormat === 'a4') {
      const style = document.createElement('style');
      style.id = 'a4-invoice-print-override';
      style.textContent = '@page { size: A4 portrait; margin: 8mm; }';
      document.head.appendChild(style);
      const cleanup = () => {
        const existing = document.getElementById('a4-invoice-print-override');
        if (existing) existing.remove();
        window.removeEventListener('afterprint', cleanup);
      };
      window.addEventListener('afterprint', cleanup);
      window.print();
      setTimeout(cleanup, 1500);
      return;
    }
    const style = document.createElement('style');
    style.id = 'thermal-receipt-print-override';
    style.textContent = `@page { size: ${paperWidthMm}mm auto; margin: 0mm; } #thermal-receipt { width: ${paperWidthMm}mm !important; max-width: ${paperWidthMm}mm !important; }`;
    document.head.appendChild(style);
    const cleanup = () => {
      const existing = document.getElementById('thermal-receipt-print-override');
      if (existing) existing.remove();
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    setTimeout(cleanup, 1500);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className={`bg-white rounded-2xl shadow-2xl w-full overflow-hidden flex flex-col my-auto max-h-[95dvh] sm:max-h-[92dvh] animate-scaleIn transition-all ${
        billFormat === 'a4' ? 'max-w-4xl' : 'max-w-md'
      }`}>

        {/* Header Bar */}
        <div className="bg-slate-900 text-white px-4 sm:px-5 py-3 sm:py-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <LuCircleCheckBig className="w-[18px] h-[18px] text-emerald-400 shrink-0" />
            <h3 className="font-semibold text-sm sm:text-base truncate">
              {invoice.documentTitle
                ? t('{{title}} Ready', { title: t(invoice.documentTitle) })
                : t('Invoice Generated Successfully')}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white transition-colors p-1 rounded-lg cursor-pointer shrink-0"
          >
            <LuX className="w-[18px] h-[18px]" />
          </button>
        </div>

        {/* Action Toolbar */}
        <div className="bg-slate-100 p-3 sm:p-3.5 border-b border-slate-200 space-y-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            {/* Share WhatsApp Button */}
            <button
              onClick={handleSharePdfWhatsApp}
              disabled={isProcessing}
              className="flex-1 min-w-[170px] bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] disabled:opacity-75 text-white font-semibold py-2.5 px-3 rounded-xl flex items-center justify-center gap-2 shadow-md shadow-emerald-600/20 transition-all cursor-pointer text-xs sm:text-sm"
            >
              {isProcessing && actionType === 'whatsapp' ? (
                <>
                  <LuLoaderCircle className="w-[18px] h-[18px] animate-spin" />
                  <span>{t('Generating PDF...')}</span>
                </>
              ) : (
                <>
                  <LuShare2 className="w-[18px] h-[18px] shrink-0" />
                  <span className="truncate">{t('Share WhatsApp PDF')}</span>
                </>
              )}
            </button>

            <div className="flex items-center gap-2 shrink-0">
              {/* Format Toggle: A4 vs Thermal */}
              <div className="inline-flex items-center rounded-xl border border-slate-300 bg-white p-0.5 shadow-2xs">
                <button
                  type="button"
                  onClick={() => setBillFormat('a4')}
                  className={`px-2.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1 transition-all cursor-pointer ${
                    billFormat === 'a4'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <LuFileText className="w-[15px] h-[15px]" />
                  <span>{t('A4')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBillFormat('thermal')}
                  className={`px-2.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    billFormat === 'thermal'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>{t('Thermal')}</span>
                </button>
              </div>

              {/* Download PDF Button */}
              <button
                onClick={handleDownloadPdf}
                disabled={isProcessing}
                title={t('Download Single-page Continuous PDF')}
                className="px-3.5 py-2.5 bg-white theme-hover-item text-slate-700 font-semibold rounded-xl border border-slate-300 flex items-center justify-center gap-1.5 transition-all cursor-pointer text-xs sm:text-sm shadow-2xs"
              >
                {isProcessing && actionType === 'download' ? (
                  <LuLoaderCircle className="w-[18px] h-[18px] animate-spin theme-text" />
                ) : (
                  <>
                    <LuDownload className="w-[18px] h-[18px] theme-text" />
                    <span>{t('PDF')}</span>
                  </>
                )}
              </button>

              {/* Thermal Print Button */}
              <button
                onClick={handleBrowserPrint}
                title={t('Print via Printer')}
                className="p-2.5 bg-white hover:bg-slate-200 text-slate-700 rounded-xl border border-slate-300 flex items-center justify-center transition-all cursor-pointer shadow-2xs"
              >
                <LuPrinter className="w-[18px] h-[18px] text-purple-600" />
              </button>
            </div>
          </div>

          {status.msg && (
            <div className={`text-center text-xs font-medium py-1.5 px-3 rounded-lg border flex items-center justify-center gap-1.5 transition-all ${status.isError
                ? 'text-rose-800 bg-rose-50 border-rose-200'
                : 'text-emerald-800 bg-emerald-50 border-emerald-200'
              }`}>
              {status.isError ? (
                <LuCircleAlert className="w-[18px] h-[18px] text-rose-600 shrink-0" />
              ) : (
                <LuCheck className="w-[18px] h-[18px] text-emerald-600 shrink-0" />
              )}
              <span>{status.msg}</span>
            </div>
          )}
        </div>

        {/* Printable Invoice / Thermal Receipt Container */}
        <div className={`p-2.5 sm:p-6 bg-slate-200 overflow-y-auto overflow-x-auto max-h-[58dvh] sm:max-h-[70dvh] ${
          billFormat === 'a4' ? 'block' : 'flex justify-center'
        }`}>
          {billFormat === 'a4' ? (
            <A4TaxInvoice
              invoice={invoice}
              settings={settings}
              financialAccounts={financialAccounts}
              products={products}
            />
          ) : (
            <div
              id="thermal-receipt"
              style={{ maxWidth: paperShellWidth }}
              className={`bg-white shadow-lg border border-slate-300 w-full text-black leading-tight select-all rounded-xs h-auto min-h-fit ${
                isNarrowPaper ? 'p-3 text-[10.5px]' : 'p-4 sm:p-5 text-[11px]'
              }`}
            >
            {/* Store Details Header */}
            <div className="text-center">
              {settings?.logoUrl && (
                <div className="flex justify-center mb-2">
                  <img
                    src={settings.logoUrl}
                    alt={t('Store Logo')}
                    crossOrigin="anonymous"
                    className="max-h-16 max-w-[140px] object-contain"
                    onError={(e) => { e.currentTarget.style.display = 'none'; }}
                  />
                </div>
              )}
              {settings?.storeName ? (
                <h2 className="text-sm font-bold uppercase tracking-wider">{settings.storeName}</h2>
              ) : null}
              <p className="text-xs font-bold mt-1">{t(invoice.documentTitle || 'Invoice')}</p>
              {settings?.address && <p className="text-[10px] mt-1 uppercase leading-snug">{settings.address}</p>}
              {settings?.gstin && <p className="text-[11px] font-bold mt-0.5">{t('GSTIN NO')} : {settings.gstin}</p>}
              {settings?.email && <p className="text-[10px]">{t('Email')} : {settings.email}</p>}
              {settings?.phone && (
                <p className="text-[11px] font-bold">{t('Phone No')} : +91-{cleanPhone(settings.phone).slice(-10)}</p>
              )}
            </div>

            <div className="border-t border-dashed border-black my-1.5"></div>

            {/* Customer & Invoice Meta */}
            <div className="text-[11px] space-y-0.5">
              {sanitizeCustomerName(invoice.customer?.name) && (
                <div>
                  <span>{t('Name')} &nbsp;&nbsp;&nbsp;: <b className="uppercase">{sanitizeCustomerName(invoice.customer?.name)}</b></span>
                </div>
              )}
              <div className="flex justify-between">
                <span>{t('Invoice')} : {invoice.invoiceNumber}</span>
                <span>{t('Date')} &nbsp;&nbsp;&nbsp;: {invoiceDateStr}</span>
              </div>
              <div className="flex justify-between">
                <span>{t('Mobile')} &nbsp;: {invoice.customer?.phone ? `+91-${cleanPhone(invoice.customer.phone).slice(-10)}` : '-'}</span>
                <span>{t('Time')} &nbsp;&nbsp;&nbsp;: {invoiceTimeStr}</span>
              </div>
            </div>

            <div className="border-t border-dashed border-black my-1.5"></div>

            {/* Items Table Header */}
            <div className="flex items-center text-[10px] font-bold pb-0.5">
              <span className="w-4 shrink-0">#</span>
              <span className="flex-1 min-w-0 pr-1">{t('Item')}</span>
              <span className={qtyColClass}>{t('Qty')}</span>
              <span className={mrpColClass}>{t('MRP')}</span>
              <span className={discColClass}>{t('Disc')}</span>
              <span className={netColClass}>{t('Net')}</span>
            </div>

            <div className="border-t border-dashed border-black my-1"></div>

            {/* Items List */}
            <div className="pt-0.5 pb-0 space-y-1.5">
              {items.map((item, idx) => {
                const origPrice = Number(item.originalPrice) > 0 ? Number(item.originalPrice) : Number(item.price);
                const disc = origPrice > Number(item.price) ? (origPrice - Number(item.price)) : 0;
                const itemName = (item.name || '') + (item.variantTitle && !item.name?.includes(item.variantTitle) ? ` (${item.variantTitle})` : '');
                const qtyNum = Number(item.quantity) || 1;
                const qtyStr = qtyNum % 1 === 0 ? String(qtyNum) : qtyNum.toFixed(2).replace(/\.?0+$/, '');
                const lineNet = Number(item.total) > 0 ? Number(item.total) : (Number(item.price) * qtyNum);

                return (
                  <div key={idx} className="text-[10.5px]">
                    <div className="flex items-start">
                      <span className="w-4 font-bold shrink-0">{idx + 1}</span>
                      <span className="flex-1 min-w-0 font-bold uppercase leading-snug pr-1 break-words">{itemName}</span>
                      <span className={qtyColClass}>{qtyStr}</span>
                      <span className={mrpColClass}>{origPrice.toFixed(2)}</span>
                      <span className={discColClass}>{disc.toFixed(2)}</span>
                      <span className={`${netColClass} font-bold`}>{lineNet.toFixed(2)}</span>
                    </div>
                    <div className="pl-4 text-[9.5px] text-gray-700 flex flex-wrap items-center justify-between gap-x-2 pr-0">
                      <span className="min-w-0">
                        {t('HSN')}: {item.hsnCode || '-'} {item.isTaxInclusive
                          ? t('GST {{rate}}% (Inc)', { rate: item.gstRate || 0 })
                          : t('GST {{rate}}% (Exc)', { rate: item.gstRate || 0 })}
                      </span>
                      {!item.isTaxInclusive && Number(item.gstRate) > 0 && (
                        <span className="font-mono text-[9px] text-blue-700 font-semibold whitespace-nowrap shrink-0">
                          +{t('GST')}: ₹{(Number(item.taxAmount) || ((lineNet * Number(item.gstRate || 0)) / 100)).toFixed(2)}
                        </span>
                      )}
                    </div>
                    {(() => {
                      const unitPrintLine = formatUnitPrintLines(item.unitSnapshots, item.trackingType);
                      if (!unitPrintLine) return null;
                      return (
                        <div className="pl-4 text-[9px] font-mono text-gray-800 break-all mt-0.5">
                          {unitPrintLine}
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
            </div>

            <div className="border-t border-dashed border-black mt-1 mb-1.5"></div>

            {/* Totals Section */}
            <div className="space-y-1 text-[11px]">
              {hasTaxBreakdown && (
                <>
                  <div className="flex justify-between">
                    <span className="w-28">{t('TAXABLE VALUE')}</span>
                    <span>:</span>
                    <span className="w-24 text-right">{formatIndianCurrency(invoice.subTotal || sumItemsTotal)}</span>
                  </div>
                  {Number(invoice.cgst) > 0 && Number(invoice.sgst) > 0 ? (
                    <>
                      <div className="flex justify-between">
                        <span className="w-28">{t('CGST')}</span>
                        <span>:</span>
                        <span className="w-24 text-right">{formatIndianCurrency(invoice.cgst)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="w-28">{t('SGST')}</span>
                        <span>:</span>
                        <span className="w-24 text-right">{formatIndianCurrency(invoice.sgst)}</span>
                      </div>
                    </>
                  ) : Number(invoice.igst) > 0 ? (
                    <div className="flex justify-between">
                      <span className="w-28">{t('IGST')}</span>
                      <span>:</span>
                      <span className="w-24 text-right">{formatIndianCurrency(invoice.igst)}</span>
                    </div>
                  ) : (
                    <div className="flex justify-between">
                      <span className="w-28">{t('TAX (GST)')}</span>
                      <span>:</span>
                      <span className="w-24 text-right">{formatIndianCurrency(Number(invoice.grandTotal) - Number(invoice.subTotal || sumItemsTotal))}</span>
                    </div>
                  )}
                </>
              )}
              {Number(invoice.discount) > 0 && (
                <div className="flex justify-between">
                  <span className="w-28">{t('DISCOUNT')}</span>
                  <span>:</span>
                  <span className="w-24 text-right">-{formatIndianCurrency(invoice.discount)}</span>
                </div>
              )}
              {Number(invoice.shippingCharges) > 0 && (
                <div className="flex justify-between">
                  <span className="w-28">{t('SHIPPING')}</span>
                  <span>:</span>
                  <span className="w-24 text-right">{formatIndianCurrency(invoice.shippingCharges)}</span>
                </div>
              )}
              <div className="flex justify-between font-bold">
                <span className="w-28">{t('TOTAL')}</span>
                <span>:</span>
                <span className="w-24 text-right">{formatIndianCurrency(invoice.grandTotal)}</span>
              </div>
              <div className="flex justify-between">
                <span className="w-28">{t('ROUND OFF')}</span>
                <span>:</span>
                <span className="w-24 text-right">0.00</span>
              </div>
              <div className="flex justify-between font-bold">
                <span className="w-28">{t('BY')} {t((invoice.paymentMode || 'CASH').toUpperCase())}</span>
                <span>:</span>
                <span className="w-24 text-right">
                  {formatIndianCurrency(
                    (invoice.dueAmount && Number(invoice.dueAmount) > 0)
                      ? (Number(invoice.paidAmount) || 0)
                      : invoice.grandTotal
                  )}
                </span>
              </div>
              {Number(invoice.dueAmount) > 0 && (
                <div className="flex justify-between font-bold">
                  <span className="w-28">{t('BALANCE DUE')}</span>
                  <span>:</span>
                  <span className="w-24 text-right">{formatIndianCurrency(invoice.dueAmount)}</span>
                </div>
              )}
            </div>

            <div className="border-t border-dashed border-black my-1.5"></div>

            {/* Total Quantity */}
            <div className="text-center text-[11px] font-bold py-0.5">
              {t('NO OF QTY')} : {totalQty % 1 === 0 ? totalQty : totalQty.toFixed(2)}
            </div>

            <div className="border-t border-dashed border-black my-1.5"></div>

            {/* Amount in words & Place of Supply */}
            <div className="text-[10.5px] leading-snug space-y-0.5">
              <p className="font-semibold">{numberToIndianWords(invoice.grandTotal)}</p>
              <p>
                {hasTaxExclusive
                  ? t('Prices exclude tax for applicable items - Place of Supply : {{place}}', { place: placeOfSupply })
                  : t('Prices are inclusive of all taxes - Place of Supply : {{place}}', { place: placeOfSupply })}
              </p>
            </div>

            {/* TAX SUMMARY Table Box */}
            <div className="mt-2.5">
              <p className="text-[10.5px] font-bold text-center mb-1">{t('TAX SUMMARY')}</p>
              <table className="w-full border-collapse border border-black text-[9.5px] text-center">
                <thead>
                  <tr className="border-b border-black font-bold">
                    <th className="border-r border-black p-0.5">{t('TAXABLE')}<br />{t('VALUE')}</th>
                    <th className="border-r border-black p-0.5">{t('CGST')}</th>
                    <th className="border-r border-black p-0.5">{t('SGST')}</th>
                    <th className="border-r border-black p-0.5">{t('Cess')}</th>
                    <th className="p-0.5">{t('IGST')}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="border-r border-black p-1 font-mono">{formatIndianCurrency(invoice.subTotal)}</td>
                    <td className="border-r border-black p-1 font-mono">{formatIndianCurrency(invoice.cgst || 0)}</td>
                    <td className="border-r border-black p-1 font-mono">{formatIndianCurrency(invoice.sgst || 0)}</td>
                    <td className="border-r border-black p-1 font-mono">0.00</td>
                    <td className="p-1 font-mono">{formatIndianCurrency(invoice.igst || 0)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Customer Details if present */}
            {invoice.customer?.address && (
              <>
                <div className="border-t border-dashed border-black my-1.5"></div>
                <div className="text-[10.5px] space-y-0.5">
                  <p className="font-bold">{t('Customer Details')}</p>
                  <p>{t('Address')} : {invoice.customer.address}</p>
                </div>
              </>
            )}

            <div className="border-t border-dashed border-black my-2"></div>

            {/* Footer Terms & Dynamic UPI QR Code */}
            <div className="text-center space-y-1">
              <p className="text-[10px] font-bold tracking-wider">{t('T & C')}</p>

              <p className="text-[11px] font-semibold pt-0.5">{t('Thank you for shopping with us')}</p>
              <p className="text-[11px]">{t('For Home Delivery')}</p>
              {settings?.phone && (
                <p className="text-base font-bold tracking-wider">{cleanPhone(settings.phone).slice(-10)}</p>
              )}

              {/* Dynamic UPI Payment QR Code (Hidden on Sales Returns / Credit Notes or when UPI not configured) */}
              {!invoice.isReturn && displayUpiId && (
                <div className="mt-2.5 pt-2 border-t border-dashed border-black flex flex-col items-center">
                  <p className="text-[10px] font-bold uppercase mb-1 tracking-wider">{t('Scan & Pay via any UPI App')}</p>
                  <div className="p-1.5 bg-white border border-black rounded-xs inline-block shadow-2xs">
                    <QRCodeCanvas
                      id="receipt-qr-code"
                      value={upiUrl}
                      size={100}
                      level="M"
                    />
                  </div>
                  <p className="text-[9.5px] font-bold font-mono mt-1">{t('UPI ID')}: {displayUpiId}</p>
                </div>
              )}

              {/* Bottom timestamp and E & O E. */}
              <div className="flex justify-between text-[9px] pt-3 text-black">
                <span>{t('Printed On')}: {printedOnStr}</span>
                <span>E &amp; O E.</span>
              </div>
            </div>

            </div>
          )}
        </div>

      </div>
    </div>
  );
}
