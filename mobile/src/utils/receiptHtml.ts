import type { FinancialAccount, Invoice, Product, StoreSettings } from '../types';
import {
  cleanPhone,
  formatDateDDMMYYYY,
  formatTimeAMPM,
} from './whatsapp';
import {
  formatFullPrintedOn,
  formatIndianCurrency,
  getPlaceOfSupply,
  numberToIndianWords,
} from './formatters';
import { buildA4InvoiceData, formatIndianNumber } from './a4InvoiceTemplate';
import { formatUnitPrintLines } from './unitTracking';

function escapeHtml(raw?: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cleanCustomerName(raw?: string | null): string {
  const clean = String(raw || '').trim();
  return !clean || /^walk[-\s]?in(\s+customer(\s*\(general\))?)?$/i.test(clean) ? '' : clean;
}

function sanitizeSafeImgSrc(raw?: string): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=]+$/i.test(val)) {
    return escapeHtml(val);
  }
  if (/^https:\/\/[^\s"'<>]+$/i.test(val)) {
    return escapeHtml(val);
  }
  return '';
}

export function buildReceiptHtml(
  invoice: Invoice,
  settings?: StoreSettings | null,
  qrDataUrl?: string
): string {
  const items = invoice.items || [];
  const totalQty = items.reduce((sum, it) => sum + (Number(it.quantity) || 1), 0);
  const placeOfSupply = getPlaceOfSupply(settings?.gstin);
  const invoiceDateStr = formatDateDDMMYYYY(invoice.date);
  const invoiceTimeStr = formatTimeAMPM(invoice.date);
  const printedOnStr = formatFullPrintedOn(invoice.date);
  const paperWidthMm = settings?.printerPaperWidth === '58mm' ? 58 : 80;

  const sumItemsTotal = items.reduce(
    (acc, it) =>
      acc + (Number(it.total) > 0 ? Number(it.total) : Number(it.price) * (Number(it.quantity) || 1)),
    0
  );
  const hasTaxExclusive = items.some((it) => !it.isTaxInclusive && (Number(it.gstRate) || 0) > 0);
  const isExclusiveTaxAdded =
    hasTaxExclusive || Math.abs(Number(invoice.grandTotal) - sumItemsTotal) > 0.05;
  const hasTaxBreakdown =
    isExclusiveTaxAdded ||
    Number(invoice.cgst) > 0 ||
    Number(invoice.sgst) > 0 ||
    Number(invoice.igst) > 0;

  const displayUpiId =
    settings?.upiVpa || (settings?.phone ? `${cleanPhone(settings.phone)}@upi` : '');

  const paidVal =
    invoice.dueAmount && Number(invoice.dueAmount) > 0
      ? Number(invoice.paidAmount) || 0
      : invoice.grandTotal;
  const dueVal = Number(invoice.dueAmount) || 0;

  const itemRowsHtml = items
    .map((item, idx) => {
      const origPrice =
        Number(item.originalPrice) > 0 ? Number(item.originalPrice) : Number(item.price);
      const disc = origPrice > Number(item.price) ? origPrice - Number(item.price) : 0;
      const itemName =
        (item.name || '') +
        (item.variantTitle && !item.name?.includes(item.variantTitle)
          ? ` (${item.variantTitle})`
          : '');
      const qtyNum = Number(item.quantity) || 1;
      const qtyStr = qtyNum % 1 === 0 ? String(qtyNum) : qtyNum.toFixed(2).replace(/\.?0+$/, '');
      const lineNet = Number(item.total) > 0 ? Number(item.total) : Number(item.price) * qtyNum;
      const taxAmt =
        Number(item.taxAmount) || (lineNet * (Number(item.gstRate) || 0)) / 100;
      const unitPrintLine = formatUnitPrintLines(item.unitSnapshots, item.trackingType);

      return `
        <div class="item-row">
          <div class="item-main">
            <span class="col-idx">${idx + 1}</span>
            <span class="col-name">${escapeHtml(itemName.toUpperCase())}</span>
            <span class="col-qty">${qtyStr}</span>
            <span class="col-mrp">${origPrice.toFixed(2)}</span>
            <span class="col-disc">${disc.toFixed(2)}</span>
            <span class="col-net">${lineNet.toFixed(2)}</span>
          </div>
          <div class="item-sub">
            <span>HSN: ${escapeHtml(item.hsnCode || '-')} GST ${item.gstRate || 0}% (${item.isTaxInclusive ? 'Inc' : 'Exc'})</span>
            ${
              !item.isTaxInclusive && Number(item.gstRate) > 0
                ? `<span class="exc-tax">+GST: ₹${taxAmt.toFixed(2)}</span>`
                : ''
            }
          </div>
          ${unitPrintLine ? `<div class="item-sub" style="word-break:break-all;color:#111;">${escapeHtml(unitPrintLine)}</div>` : ''}
        </div>
      `;
    })
    .join('');

  const safeLogoSrc = sanitizeSafeImgSrc(settings?.logoUrl);
  const safeQrSrc = sanitizeSafeImgSrc(qrDataUrl);

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;600;700&display=swap" />
  <style>
    @page { size: ${paperWidthMm}mm auto; margin: 0; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 10px;
      font-family: 'Roboto', sans-serif;
      color: #000;
      background: #fff;
      width: ${paperWidthMm === 58 ? '220px' : '300px'};
      font-size: 11px;
      line-height: 1.3;
    }
    .center { text-align: center; }
    .bold { font-weight: bold; }
    .upper { text-transform: uppercase; }
    .dash { border-top: 1px dashed #000; margin: 6px 0; }
    .logo { max-height: 56px; max-width: 130px; object-fit: contain; margin-bottom: 4px; }
    .row { display: flex; justify-content: space-between; align-items: baseline; gap: 4px; }
    .item-header { display: flex; font-size: 9.5px; font-weight: bold; }
    .item-row { margin-bottom: 5px; font-size: 10px; }
    .item-main { display: flex; align-items: flex-start; }
    .col-idx { width: 14px; font-weight: bold; flex-shrink: 0; }
    .col-name { flex: 1; font-weight: bold; padding-right: 4px; word-break: break-word; }
    .col-qty { width: 24px; text-align: right; flex-shrink: 0; }
    .col-mrp { width: 42px; text-align: right; flex-shrink: 0; }
    .col-disc { width: 36px; text-align: right; flex-shrink: 0; }
    .col-net { width: 46px; text-align: right; font-weight: bold; flex-shrink: 0; }
    .item-sub { padding-left: 14px; font-size: 9px; color: #333; display: flex; justify-content: space-between; }
    .exc-tax { color: #1d4ed8; font-weight: bold; }
    table { width: 100%; border-collapse: collapse; border: 1px solid #000; font-size: 9px; text-align: center; margin-top: 4px; }
    th, td { border: 1px solid #000; padding: 2px 3px; }
    .qr-box { display: inline-block; padding: 4px; border: 1px solid #000; margin-top: 4px; }
  </style>
</head>
<body>
  <div class="center">
    ${safeLogoSrc ? `<img class="logo" src="${safeLogoSrc}" />` : ''}
    ${settings?.storeName ? `<div class="bold upper" style="font-size:13px;">${escapeHtml(settings.storeName)}</div>` : ''}
    <div class="bold" style="margin-top:2px;">${escapeHtml(invoice.documentTitle || 'Invoice')}</div>
    ${settings?.address ? `<div class="upper" style="font-size:9.5px;margin-top:2px;">${escapeHtml(settings.address)}</div>` : ''}
    ${settings?.gstin ? `<div class="bold" style="font-size:10px;margin-top:2px;">GSTIN NO : ${escapeHtml(settings.gstin)}</div>` : ''}
    ${settings?.email ? `<div style="font-size:9.5px;">Email : ${escapeHtml(settings.email)}</div>` : ''}
    ${settings?.phone ? `<div class="bold" style="font-size:10px;">Phone No : +91-${cleanPhone(settings.phone).slice(-10)}</div>` : ''}
  </div>

  <div class="dash"></div>

  <div style="font-size:10px;">
    ${cleanCustomerName(invoice.customer?.name) ? `<div>Name &nbsp;&nbsp;&nbsp;: <b class="upper">${escapeHtml(cleanCustomerName(invoice.customer?.name))}</b></div>` : ''}
    <div class="row">
      <span>Invoice : ${escapeHtml(invoice.invoiceNumber)}</span>
      <span>Date : ${invoiceDateStr}</span>
    </div>
    <div class="row">
      <span>Mobile : ${invoice.customer?.phone ? `+91-${cleanPhone(invoice.customer.phone).slice(-10)}` : '-'}</span>
      <span>Time : ${invoiceTimeStr}</span>
    </div>
  </div>

  <div class="dash"></div>

  <div class="item-header">
    <span class="col-idx">#</span>
    <span class="col-name">Item</span>
    <span class="col-qty">Qty</span>
    <span class="col-mrp">MRP</span>
    <span class="col-disc">Disc</span>
    <span class="col-net">Net</span>
  </div>
  <div class="dash"></div>

  ${itemRowsHtml}

  <div class="dash"></div>

  <div style="font-size:10.5px;">
    ${
      hasTaxBreakdown
        ? `
          <div class="row"><span>TAXABLE VALUE</span><span>${formatIndianCurrency(invoice.subTotal || sumItemsTotal)}</span></div>
          ${
            Number(invoice.cgst) > 0 && Number(invoice.sgst) > 0
              ? `
                <div class="row"><span>CGST</span><span>${formatIndianCurrency(invoice.cgst)}</span></div>
                <div class="row"><span>SGST</span><span>${formatIndianCurrency(invoice.sgst)}</span></div>
              `
              : Number(invoice.igst) > 0
              ? `<div class="row"><span>IGST</span><span>${formatIndianCurrency(invoice.igst)}</span></div>`
              : `<div class="row"><span>TAX (GST)</span><span>${formatIndianCurrency(Number(invoice.grandTotal) - Number(invoice.subTotal || sumItemsTotal))}</span></div>`
          }
        `
        : ''
    }
    ${Number(invoice.discount) > 0 ? `<div class="row"><span>DISCOUNT</span><span>-${formatIndianCurrency(invoice.discount)}</span></div>` : ''}
    ${Number(invoice.shippingCharges) > 0 ? `<div class="row"><span>SHIPPING</span><span>${formatIndianCurrency(invoice.shippingCharges)}</span></div>` : ''}
    <div class="row bold"><span>TOTAL</span><span>${formatIndianCurrency(invoice.grandTotal)}</span></div>
    <div class="row"><span>ROUND OFF</span><span>0.00</span></div>
    <div class="row bold"><span>BY ${escapeHtml((invoice.paymentMode || 'CASH').toUpperCase())}</span><span>${formatIndianCurrency(paidVal)}</span></div>
    ${dueVal > 0 ? `<div class="row bold"><span>BALANCE DUE</span><span>${formatIndianCurrency(dueVal)}</span></div>` : ''}
  </div>

  <div class="dash"></div>
  <div class="center bold">NO OF QTY : ${totalQty % 1 === 0 ? totalQty : totalQty.toFixed(2)}</div>
  <div class="dash"></div>

  <div style="font-size:9.5px;">
    <div class="bold">${escapeHtml(numberToIndianWords(invoice.grandTotal))}</div>
    <div>${
      hasTaxExclusive
        ? `Prices exclude tax for applicable items - Place of Supply : ${escapeHtml(placeOfSupply)}`
        : `Prices are inclusive of all taxes - Place of Supply : ${escapeHtml(placeOfSupply)}`
    }</div>
  </div>

  <div style="margin-top:6px;">
    <div class="center bold" style="font-size:10px;">TAX SUMMARY</div>
    <table>
      <thead>
        <tr><th>TAXABLE VALUE</th><th>CGST</th><th>SGST</th><th>Cess</th><th>IGST</th></tr>
      </thead>
      <tbody>
        <tr>
          <td>${formatIndianCurrency(invoice.subTotal)}</td>
          <td>${formatIndianCurrency(invoice.cgst || 0)}</td>
          <td>${formatIndianCurrency(invoice.sgst || 0)}</td>
          <td>0.00</td>
          <td>${formatIndianCurrency(invoice.igst || 0)}</td>
        </tr>
      </tbody>
    </table>
  </div>

  ${
    invoice.customer?.address
      ? `<div class="dash"></div><div style="font-size:9.5px;"><div class="bold">Customer Details</div><div>Address : ${escapeHtml(invoice.customer.address)}</div></div>`
      : ''
  }

  <div class="dash"></div>

  <div class="center">
    <div class="bold" style="font-size:10px;">T &amp; C</div>
    <div class="bold" style="margin-top:2px;">Thank you for shopping with us</div>
    <div>For Home Delivery</div>
    ${settings?.phone ? `<div class="bold" style="font-size:13px;">${cleanPhone(settings.phone).slice(-10)}</div>` : ''}
    ${
      !invoice.isReturn && displayUpiId && safeQrSrc
        ? `
          <div class="dash"></div>
          <div class="bold upper" style="font-size:9.5px;">Scan &amp; Pay via any UPI App</div>
          <div class="qr-box"><img src="${safeQrSrc}" width="92" height="92" /></div>
          <div class="bold" style="font-size:9px;margin-top:2px;">UPI ID: ${escapeHtml(displayUpiId)}</div>
        `
        : !invoice.isReturn && displayUpiId
        ? `<div class="dash"></div><div class="bold" style="font-size:9.5px;">UPI ID: ${escapeHtml(displayUpiId)}</div>`
        : ''
    }
    <div class="row" style="font-size:8.5px;margin-top:8px;">
      <span>Printed On: ${escapeHtml(printedOnStr)}</span>
      <span>E &amp; O E.</span>
    </div>
  </div>
</body>
</html>`;
}

export function buildA4InvoiceHtml(
  invoice: Invoice,
  settings?: StoreSettings | null,
  qrDataUrl?: string,
  financialAccounts: Partial<FinancialAccount>[] = [],
  products: Partial<Product>[] = []
): string {
  const data = buildA4InvoiceData(invoice, settings, financialAccounts, products);
  const safeLogoSrc = sanitizeSafeImgSrc(data.seller.logoUrl);
  const safeQrSrc = sanitizeSafeImgSrc(qrDataUrl);
  const fillerHeightPx = Math.max(24, (9 - Math.min(9, data.items.length)) * 28);

  const itemRowsHtml = data.items
    .map(
      (item) => `
      <tr>
        <td class="c br">${item.sr}</td>
        <td class="l br">
          <div class="bold upper">${escapeHtml(item.name)}</div>
          ${item.subText ? `<div class="sub-item upper">${escapeHtml(item.subText)}</div>` : ''}
        </td>
        <td class="l br mono">${escapeHtml(item.hsn)}</td>
        <td class="r br nowrap">${escapeHtml(item.qtyDisplay)}</td>
        <td class="r br mono">${escapeHtml(item.rateDisplay)}</td>
        <td class="r br mono">${escapeHtml(item.itemDiscountDisplay)}</td>
        <td class="r br mono">${escapeHtml(item.invDiscountDisplay)}</td>
        <td class="r br mono">${escapeHtml(item.taxableDisplay)}</td>
        <td class="r br mono nowrap">${escapeHtml(item.taxDisplay)}</td>
        <td class="r mono bold">${escapeHtml(item.totalDisplay)}</td>
      </tr>
    `
    )
    .join('');

  const hsnRowsHtml = data.hsnRows
    .map(
      (row) => `
      <tr class="bb">
        <td class="l br mono">${escapeHtml(row.hsn)}</td>
        <td class="r br mono">${formatIndianNumber(row.taxableAmount)}</td>
        ${
          data.totals.isInterState
            ? `<td class="r br mono nowrap">${formatIndianNumber(row.igstAmount)} (${row.igstRate}%)</td>`
            : `<td class="r br mono nowrap">${formatIndianNumber(row.cgstAmount)} (${row.cgstRate}%)</td>
               <td class="r br mono nowrap">${formatIndianNumber(row.sgstAmount)} (${row.sgstRate}%)</td>`
        }
        <td class="r mono">${formatIndianNumber(row.taxAmount)}</td>
      </tr>
    `
    )
    .join('');

  const termsHtml = data.termsList
    .map((line) => `<div>${escapeHtml(line)}</div>`)
    .join('');

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;600;700&display=swap" />
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    html, body {
      margin: 0;
      padding: 0;
      background: #fff;
      color: #000;
      font-family: 'Roboto', sans-serif;
      font-size: 10.5px;
      line-height: 1.35;
    }
    .sheet {
      width: 100%;
      border: 1px solid #000;
    }
    .bb { border-bottom: 1px solid #000; }
    .bt { border-top: 1px solid #000; }
    .br { border-right: 1px solid #000; }
    .bold { font-weight: 700; }
    .semi { font-weight: 600; }
    .upper { text-transform: uppercase; }
    .mono { font-variant-numeric: tabular-nums; }
    .nowrap { white-space: nowrap; }
    .l { text-align: left; }
    .r { text-align: right; }
    .c { text-align: center; }
    .flex { display: flex; }
    .header-band { display: flex; justify-content: space-between; align-items: flex-start; padding: 10px 12px; gap: 12px; }
    .seller-left { display: flex; align-items: flex-start; gap: 10px; flex: 1; min-width: 0; }
    .logo { max-width: 96px; max-height: 62px; object-fit: contain; }
    .store-title { font-size: 16px; font-weight: 700; letter-spacing: 0.3px; }
    .tax-ids { min-width: 175px; font-size: 10px; text-align: right; }
    .id-row { display: flex; justify-content: space-between; gap: 10px; margin-bottom: 2px; }
    .party-band { display: flex; width: 100%; }
    .party-left { flex: 1; padding: 8px 12px; display: flex; gap: 14px; min-width: 0; }
    .party-right { width: 205px; flex-shrink: 0; display: flex; flex-direction: column; }
    .doc-title { padding: 6px 8px; text-align: center; font-size: 12px; font-weight: 700; letter-spacing: 0.5px; }
    .doc-meta { padding: 7px 10px; font-size: 10px; }
    .meta-row { display: flex; justify-content: space-between; gap: 6px; margin-bottom: 3px; }
    table { width: 100%; border-collapse: collapse; }
    .items-tbl th, .items-tbl td { padding: 5px 5px; vertical-align: top; font-size: 10px; }
    .items-tbl th { font-weight: 600; background: #fff; }
    .sub-item { font-size: 9px; font-style: italic; color: #222; margin-top: 2px; }
    .summary-band { display: flex; width: 100%; }
    .summary-left { width: 62%; display: flex; flex-direction: column; justify-content: space-between; }
    .summary-right { width: 38%; padding: 10px 12px; display: flex; flex-direction: column; justify-content: space-between; font-size: 11px; }
    .hsn-tbl { border: 1px solid #000; margin-top: 6px; margin-bottom: 6px; }
    .hsn-tbl th, .hsn-tbl td { padding: 3px 5px; font-size: 9px; }
    .bank-box { padding: 7px 10px; font-size: 9.5px; }
    .sum-line { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 7px; }
    .net-line { display: flex; justify-content: space-between; align-items: baseline; padding-top: 6px; border-top: 1px solid #999; margin-top: 2px; }
    .footer-band { display: flex; width: 100%; min-height: 98px; }
    .terms-col { width: 46%; padding: 8px 10px; font-size: 9px; }
    .sig-col { width: 21%; padding: 8px; display: flex; flex-direction: column; justify-content: flex-end; align-items: center; text-align: center; }
    .sig-line { width: 100%; border-top: 1px solid #000; padding-top: 3px; font-size: 9px; font-weight: 500; }
    .qr-col { width: 12%; padding: 6px; display: flex; align-items: center; justify-content: center; }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header-band bb">
      <div class="seller-left">
        ${safeLogoSrc ? `<img class="logo" src="${safeLogoSrc}" />` : ''}
        <div>
          <div class="store-title upper">${escapeHtml(data.seller.storeName)}</div>
          ${data.seller.tagline ? `<div style="font-size:9.5px;color:#333;">${escapeHtml(data.seller.tagline)}</div>` : ''}
          ${data.seller.address ? `<div style="margin-top:2px;">${escapeHtml(data.seller.address)}</div>` : ''}
          ${
            data.seller.phone || data.seller.email
              ? `<div style="margin-top:2px;">${data.seller.phone ? `Phone: ${escapeHtml(data.seller.phone)}` : ''}${
                  data.seller.phone && data.seller.email ? ' &nbsp;|&nbsp; ' : ''
                }${data.seller.email ? `Email: ${escapeHtml(data.seller.email)}` : ''}</div>`
              : ''
          }
          ${data.seller.website ? `<div>Web: ${escapeHtml(data.seller.website)}</div>` : ''}
        </div>
      </div>
      ${
        data.seller.gstin || data.seller.pan
          ? `<div class="tax-ids">
              ${data.seller.gstin ? `<div class="id-row"><span class="semi">GSTIN:</span><span class="mono semi">${escapeHtml(data.seller.gstin)}</span></div>` : ''}
              ${data.seller.pan ? `<div class="id-row"><span class="semi">PAN:</span><span class="mono semi">${escapeHtml(data.seller.pan)}</span></div>` : ''}
            </div>`
          : ''
      }
    </div>

    <div class="party-band bb">
      <div class="party-left br">
        <div class="semi" style="width:48px;flex-shrink:0;">Bill To:</div>
        <div style="flex:1;min-width:0;">
          <div class="bold upper" style="font-size:11.5px;">${escapeHtml(cleanCustomerName(data.buyer.name) || '-')}</div>
          ${data.buyer.address ? `<div style="margin-top:2px;">${escapeHtml(data.buyer.address)}</div>` : ''}
          ${
            data.buyer.phone
              ? `<div>Phone: ${escapeHtml(data.buyer.phone)}${data.buyer.email ? ` | Email: ${escapeHtml(data.buyer.email)}` : ''}</div>`
              : ''
          }
          ${
            data.buyer.gstin || data.buyer.pan
              ? `<div style="margin-top:4px;font-weight:500;">${
                  data.buyer.gstin ? `GSTIN: <span class="mono">${escapeHtml(data.buyer.gstin)}</span> &nbsp;&nbsp;` : ''
                }${data.buyer.pan ? `PAN: <span class="mono">${escapeHtml(data.buyer.pan)}</span>` : ''}</div>`
              : ''
          }
          ${
            data.buyer.shippingAddress && data.buyer.shippingAddress !== data.buyer.address
              ? `<div style="margin-top:2px;font-size:9.5px;"><b>Ship To:</b> ${
                  data.buyer.deliveredTo ? `${escapeHtml(data.buyer.deliveredTo)}, ` : ''
                }${escapeHtml(data.buyer.shippingAddress)}</div>`
              : ''
          }
        </div>
      </div>
      <div class="party-right">
        <div class="doc-title bb upper">${escapeHtml(data.documentTitle)}</div>
        <div class="doc-meta">
          <div class="meta-row"><span>Number:</span><span class="bold mono">${escapeHtml(data.invoiceNumber)}</span></div>
          <div class="meta-row"><span>Date:</span><span>${escapeHtml(data.dateStr)}</span></div>
          ${data.dueDateStr && data.totals.dueAmount > 0 ? `<div class="meta-row"><span>Due Date:</span><span>${escapeHtml(data.dueDateStr)}</span></div>` : ''}
          ${data.paymentTerm && data.paymentTerm !== 'Due on Receipt' ? `<div class="meta-row"><span>Terms:</span><span>${escapeHtml(data.paymentTerm)}</span></div>` : ''}
        </div>
      </div>
    </div>

    <table class="items-tbl bb">
      <thead>
        <tr class="bb">
          <th class="c br" style="width:28px;">#</th>
          <th class="l br" style="width:24%;">Item</th>
          <th class="l br" style="width:10%;">HSN</th>
          <th class="r br" style="width:8.5%;">Qty</th>
          <th class="r br" style="width:10%;">Rate</th>
          <th class="r br" style="width:9.5%;">Item<br/>Discount</th>
          <th class="r br" style="width:8%;">Inv.<br/>Disc.</th>
          <th class="r br" style="width:11%;">Amount</th>
          <th class="r br" style="width:12%;">Taxes</th>
          <th class="r" style="width:11%;">Total</th>
        </tr>
      </thead>
      <tbody>
        ${itemRowsHtml}
        <tr>
          <td class="br" style="height:${fillerHeightPx}px;"></td>
          <td class="br"></td><td class="br"></td><td class="br"></td><td class="br"></td>
          <td class="br"></td><td class="br"></td><td class="br"></td><td class="br"></td><td></td>
        </tr>
        <tr class="bt bold">
          <td class="r br" colspan="3">Total qty</td>
          <td class="r br nowrap">${escapeHtml(data.totalQtyDisplay)}</td>
          <td class="br"></td><td class="br"></td><td class="br"></td><td class="br"></td><td class="br"></td><td></td>
        </tr>
      </tbody>
    </table>

    <div class="summary-band bb">
      <div class="summary-left br">
        <div style="padding:8px 10px;">
          <div style="font-size:9px;">Net Payable in Words</div>
          <div class="bold" style="font-size:10.5px;margin-top:2px;">${escapeHtml(data.totals.netPayableWords)}</div>
          <table class="hsn-tbl">
            <thead>
              <tr class="bb">
                <th class="l br">HSN/SAC</th>
                <th class="r br">Taxable Amount</th>
                ${
                  data.totals.isInterState
                    ? `<th class="r br">IGST</th>`
                    : `<th class="r br">CGST</th><th class="r br">SGST</th>`
                }
                <th class="r">Tax Amount</th>
              </tr>
            </thead>
            <tbody>
              ${hsnRowsHtml}
              <tr class="semi">
                <td class="c br">Total</td>
                <td class="r br mono">${formatIndianNumber(data.hsnTotals.taxableAmount)}</td>
                ${
                  data.totals.isInterState
                    ? `<td class="r br mono">${formatIndianNumber(data.hsnTotals.igstAmount)}</td>`
                    : `<td class="r br mono">${formatIndianNumber(data.hsnTotals.cgstAmount)}</td>
                       <td class="r br mono">${formatIndianNumber(data.hsnTotals.sgstAmount)}</td>`
                }
                <td class="r mono">${formatIndianNumber(data.hsnTotals.taxAmount)}</td>
              </tr>
            </tbody>
          </table>
          <div style="font-size:9.5px;"><b>Tax amount in words:</b> <span class="semi">${escapeHtml(data.totals.taxAmountWords)}</span></div>
        </div>
        ${
          data.bankDetail
            ? `<div class="bank-box bt">
                <div class="bold">Bank detail</div>
                ${
                  data.bankDetail.name
                    ? `<div>A/C Name: <span class="semi upper">${escapeHtml(data.bankDetail.name)}</span></div>`
                    : ''
                }
                ${
                  data.bankDetail.bankName || data.bankDetail.branchName
                    ? `<div>${
                        data.bankDetail.bankName
                          ? `Bank: <span class="semi upper">${escapeHtml(data.bankDetail.bankName)}</span>`
                          : ''
                      }${
                        data.bankDetail.bankName && data.bankDetail.branchName ? ' &nbsp;|&nbsp; ' : ''
                      }${
                        data.bankDetail.branchName
                          ? `Branch: <span class="semi">${escapeHtml(data.bankDetail.branchName)}</span>`
                          : ''
                      }</div>`
                    : ''
                }
                ${
                  data.bankDetail.accountNumber || data.bankDetail.ifscCode
                    ? `<div class="mono">${data.bankDetail.accountNumber ? `A/C number: ${escapeHtml(data.bankDetail.accountNumber)}` : ''}${
                        data.bankDetail.accountNumber && data.bankDetail.ifscCode ? ', ' : ''
                      }${data.bankDetail.ifscCode ? `IFSC code: ${escapeHtml(data.bankDetail.ifscCode)}` : ''}</div>`
                    : ''
                }
              </div>`
            : ''
        }
      </div>

      <div class="summary-right">
        <div>
          <div class="sum-line"><span>Basic Amount</span><span class="mono">₹ ${formatIndianNumber(data.totals.basicAmount)}</span></div>
          ${data.totals.shippingCharges > 0 ? `<div class="sum-line"><span>Shipping</span><span class="mono">₹ ${formatIndianNumber(data.totals.shippingCharges)}</span></div>` : ''}
          ${
            data.totals.isInterState
              ? `<div class="sum-line"><span>IGST</span><span class="mono">₹ ${formatIndianNumber(data.totals.igst)}</span></div>`
              : `<div class="sum-line"><span>CGST</span><span class="mono">₹ ${formatIndianNumber(data.totals.cgst)}</span></div>
                 <div class="sum-line"><span>SGST</span><span class="mono">₹ ${formatIndianNumber(data.totals.sgst)}</span></div>`
          }
          <div class="net-line">
            <span class="bold" style="font-size:11.5px;">Net payable</span>
            <span class="bold mono" style="font-size:14.5px;">₹ ${formatIndianNumber(data.totals.netPayable)}</span>
          </div>
        </div>
        ${
          data.totals.dueAmount > 0 || data.notes
            ? `<div style="border-top:1px solid #ddd;padding-top:6px;margin-top:8px;font-size:9px;">
                ${data.totals.dueAmount > 0 ? `<div style="display:flex;justify-content:space-between;font-weight:700;"><span>Paid: ₹${formatIndianNumber(data.totals.paidAmount)}</span><span>Balance Due: ₹${formatIndianNumber(data.totals.dueAmount)}</span></div>` : ''}
                ${data.notes ? `<div style="font-style:italic;margin-top:2px;">Note: ${escapeHtml(data.notes)}</div>` : ''}
              </div>`
            : ''
        }
      </div>
    </div>

    <div class="footer-band">
      <div class="terms-col br">
        <div class="bold" style="margin-bottom:3px;font-size:9.5px;">Terms and Conditions</div>
        ${termsHtml}
      </div>
      <div class="sig-col br"><div class="sig-line">Receiver's Signature</div></div>
      <div class="sig-col br"><div class="sig-line">Authorised Signature</div></div>
      <div class="qr-col">
        ${safeQrSrc ? `<img src="${safeQrSrc}" width="66" height="66" />` : `<span style="font-size:8.5px;font-weight:700;">${escapeHtml(data.upi.showQr ? data.upi.upiId : 'CREDIT NOTE')}</span>`}
      </div>
    </div>
  </div>
</body>
</html>`;
}
