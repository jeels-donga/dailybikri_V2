import React, { useMemo } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { buildA4InvoiceData, formatIndianNumber } from '../../shared/a4InvoiceTemplate';
import { sanitizeCustomerName } from '../../shared/invoiceAutomation';
import { useTranslation } from '../context/LanguageContext';

export default function A4TaxInvoice({
  invoice,
  settings = {},
  financialAccounts = [],
  products = []
}) {
  const { t } = useTranslation();

  const data = useMemo(
    () => buildA4InvoiceData(invoice, settings, financialAccounts, products),
    [invoice, settings, financialAccounts, products]
  );

  const fillerRowHeight = Math.max(24, (9 - Math.min(9, data.items.length)) * 28);

  return (
    <div
      id="a4-invoice-print"
      className="preserve-light bg-white text-black w-[760px] mx-auto border border-black text-[11px] leading-[1.35] font-sans shadow-lg select-all"
    >
      {/* Top Band: Store Identity & Tax Credentials */}
      <div className="border-b border-black px-3 py-2.5 flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 flex-1 min-w-0">
          {data.seller.logoUrl ? (
            <img
              src={data.seller.logoUrl}
              alt={t('Store Logo')}
              crossOrigin="anonymous"
              className="w-24 max-h-16 object-contain shrink-0"
              onError={(e) => { e.currentTarget.style.display = 'none'; }}
            />
          ) : null}
          <div className="min-w-0 flex-1">
            {data.seller.storeName ? (
              <h1 className="text-[17px] font-bold uppercase tracking-wide leading-tight text-black">
                {data.seller.storeName}
              </h1>
            ) : null}
            {data.seller.tagline && (
              <p className="text-[10px] text-gray-700 mt-0.5">{data.seller.tagline}</p>
            )}
            {data.seller.address && (
              <p className="text-[10.5px] mt-0.5 leading-snug text-black break-words">
                {data.seller.address}
              </p>
            )}
            {(data.seller.phone || data.seller.email) && (
              <p className="text-[10.5px] mt-0.5 text-black">
                {data.seller.phone ? (
                  <span>
                    {t('Phone')}: {data.seller.phone}
                  </span>
                ) : null}
                {data.seller.phone && data.seller.email ? <span> &nbsp;|&nbsp; </span> : null}
                {data.seller.email ? (
                  <span>
                    {t('Email')}: {data.seller.email}
                  </span>
                ) : null}
              </p>
            )}
            {data.seller.website && (
              <p className="text-[10.5px] mt-0.5 text-black break-all">
                {t('Web')}: {data.seller.website}
              </p>
            )}
          </div>
        </div>

        {(data.seller.gstin || data.seller.pan) && (
          <div className="shrink-0 text-right text-[10.5px] space-y-1 min-w-[175px]">
            {data.seller.gstin && (
              <div className="flex justify-between gap-3">
                <span className="font-semibold">{t('GSTIN')}:</span>
                <span className="font-mono font-semibold text-black">{data.seller.gstin}</span>
              </div>
            )}
            {data.seller.pan && (
              <div className="flex justify-between gap-3">
                <span className="font-semibold">{t('PAN')}:</span>
                <span className="font-mono font-semibold text-black">{data.seller.pan}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Band 2: Bill To & Document Meta */}
      <div className="border-b border-black flex items-stretch">
        <div className="flex-1 min-w-0 border-r border-black px-3 py-2 flex gap-4">
          <div className="text-[10.5px] font-semibold shrink-0 pt-0.5 w-14">
            {t('Bill To')}:
          </div>
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-[12px] font-bold uppercase text-black">
              {sanitizeCustomerName(data.buyer.name) || '-'}
            </p>
            {data.buyer.address && (
              <p className="text-[10.5px] leading-snug text-black break-words">
                {data.buyer.address}
              </p>
            )}
            {data.buyer.phone && (
              <p className="text-[10.5px] text-black">
                {t('Phone')}: {data.buyer.phone}
                {data.buyer.email ? ` | ${t('Email')}: ${data.buyer.email}` : ''}
              </p>
            )}
            {(data.buyer.gstin || data.buyer.pan) && (
              <p className="text-[10.5px] pt-1 font-medium text-black flex flex-wrap gap-x-4 gap-y-0.5">
                {data.buyer.gstin && (
                  <span>
                    {t('GSTIN')}: <span className="font-mono">{data.buyer.gstin}</span>
                  </span>
                )}
                {data.buyer.pan && (
                  <span>
                    {t('PAN')}: <span className="font-mono">{data.buyer.pan}</span>
                  </span>
                )}
              </p>
            )}
            {data.buyer.shippingAddress && data.buyer.shippingAddress !== data.buyer.address && (
              <p className="text-[10px] pt-0.5 text-gray-800">
                <span className="font-semibold">{t('Ship To')}:</span>{' '}
                {data.buyer.deliveredTo ? `${data.buyer.deliveredTo}, ` : ''}
                {data.buyer.shippingAddress}
              </p>
            )}
          </div>
        </div>

        <div className="w-[215px] shrink-0 flex flex-col">
          <div className="border-b border-black px-2 py-1.5 text-center font-bold text-[12.5px] uppercase tracking-wider">
            {t(data.documentTitle)}
          </div>
          <div className="px-2.5 py-2 space-y-1 text-[10.5px] flex-1">
            <div className="flex justify-between gap-2">
              <span className="font-medium">{t('Number')}:</span>
              <span className="font-bold font-mono text-right">{data.invoiceNumber}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="font-medium">{t('Date')}:</span>
              <span className="text-right">{data.dateStr}</span>
            </div>
            {data.dueDateStr && data.totals.dueAmount > 0 && (
              <div className="flex justify-between gap-2">
                <span className="font-medium">{t('Due Date')}:</span>
                <span className="text-right">{data.dueDateStr}</span>
              </div>
            )}
            {data.paymentTerm && data.paymentTerm !== 'Due on Receipt' && (
              <div className="flex justify-between gap-2">
                <span className="font-medium">{t('Terms')}:</span>
                <span className="text-right">{data.paymentTerm}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Band 3: Line Items Table */}
      <table className="w-full border-collapse text-[10.5px]">
        <thead>
          <tr className="border-b border-black font-semibold text-black">
            <th className="border-r border-black px-1.5 py-1.5 w-7 text-center">#</th>
            <th className="border-r border-black px-2 py-1.5 text-left w-[24%]">{t('Item')}</th>
            <th className="border-r border-black px-1.5 py-1.5 text-left w-[10%]">{t('HSN')}</th>
            <th className="border-r border-black px-1.5 py-1.5 text-right w-[8.5%]">{t('Qty')}</th>
            <th className="border-r border-black px-1.5 py-1.5 text-right w-[10%]">{t('Rate')}</th>
            <th className="border-r border-black px-1.5 py-1.5 text-right w-[9.5%] leading-tight">
              {t('Item')}<br />{t('Discount')}
            </th>
            <th className="border-r border-black px-1.5 py-1.5 text-right w-[8%] leading-tight">
              {t('Inv.')}<br />{t('Disc.')}
            </th>
            <th className="border-r border-black px-1.5 py-1.5 text-right w-[11%]">{t('Amount')}</th>
            <th className="border-r border-black px-1.5 py-1.5 text-right w-[12%]">{t('Taxes')}</th>
            <th className="px-2 py-1.5 text-right w-[11%]">{t('Total')}</th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((item) => (
            <tr key={item.sr} className="align-top">
              <td className="border-r border-black px-1.5 py-2 text-center font-mono">{item.sr}</td>
              <td className="border-r border-black px-2 py-2 text-left">
                <div className="font-semibold uppercase text-black break-words leading-snug">
                  {item.name}
                </div>
                {item.subText && (
                  <div className="text-[9.5px] italic uppercase text-gray-800 mt-0.5 leading-snug break-words">
                    {item.subText}
                  </div>
                )}
              </td>
              <td className="border-r border-black px-1.5 py-2 text-left font-mono">{item.hsn}</td>
              <td className="border-r border-black px-1.5 py-2 text-right whitespace-nowrap">{item.qtyDisplay}</td>
              <td className="border-r border-black px-1.5 py-2 text-right font-mono">{item.rateDisplay}</td>
              <td className="border-r border-black px-1.5 py-2 text-right font-mono">{item.itemDiscountDisplay}</td>
              <td className="border-r border-black px-1.5 py-2 text-right font-mono">{item.invDiscountDisplay}</td>
              <td className="border-r border-black px-1.5 py-2 text-right font-mono">{item.taxableDisplay}</td>
              <td className="border-r border-black px-1.5 py-2 text-right font-mono whitespace-nowrap">{item.taxDisplay}</td>
              <td className="px-2 py-2 text-right font-mono font-semibold">{item.totalDisplay}</td>
            </tr>
          ))}
          {/* Vertical-bordered filler spacer matching tall clean A4 body */}
          <tr aria-hidden="true">
            <td className="border-r border-black" style={{ height: `${fillerRowHeight}px` }} />
            <td className="border-r border-black" />
            <td className="border-r border-black" />
            <td className="border-r border-black" />
            <td className="border-r border-black" />
            <td className="border-r border-black" />
            <td className="border-r border-black" />
            <td className="border-r border-black" />
            <td className="border-r border-black" />
            <td />
          </tr>
          {/* Total Qty Row */}
          <tr className="border-t border-b border-black font-bold">
            <td className="border-r border-black px-2 py-1.5 text-right" colSpan={3}>
              {t('Total qty')}
            </td>
            <td className="border-r border-black px-1.5 py-1.5 text-right whitespace-nowrap">
              {data.totalQtyDisplay}
            </td>
            <td className="border-r border-black" />
            <td className="border-r border-black" />
            <td className="border-r border-black" />
            <td className="border-r border-black" />
            <td className="border-r border-black" />
            <td />
          </tr>
        </tbody>
      </table>

      {/* Band 4: Words, HSN Summary, Bank Details & Right Tax Totals */}
      <div className="border-b border-black flex items-stretch">
        {/* Left: Words + HSN Summary Table + Bank Detail */}
        <div className="w-[62%] border-r border-black flex flex-col justify-between">
          <div className="px-2.5 py-2 space-y-2">
            <div>
              <p className="text-[9.5px] font-medium text-black">{t('Net Payable in Words')}</p>
              <p className="text-[11px] font-bold text-black mt-0.5">{data.totals.netPayableWords}</p>
            </div>

            {/* HSN/SAC Summary Table */}
            <table className="w-full border-collapse border border-black text-[9.5px]">
              <thead>
                <tr className="border-b border-black font-semibold">
                  <th className="border-r border-black px-1.5 py-1 text-left">{t('HSN/SAC')}</th>
                  <th className="border-r border-black px-1.5 py-1 text-right">{t('Taxable Amount')}</th>
                  {data.totals.isInterState ? (
                    <th className="border-r border-black px-1.5 py-1 text-right">{t('IGST')}</th>
                  ) : (
                    <>
                      <th className="border-r border-black px-1.5 py-1 text-right">{t('CGST')}</th>
                      <th className="border-r border-black px-1.5 py-1 text-right">{t('SGST')}</th>
                    </>
                  )}
                  <th className="px-1.5 py-1 text-right">{t('Tax Amount')}</th>
                </tr>
              </thead>
              <tbody>
                {data.hsnRows.map((row, idx) => (
                  <tr key={`${row.hsn}-${idx}`} className="border-b border-black">
                    <td className="border-r border-black px-1.5 py-1 font-mono text-left">{row.hsn}</td>
                    <td className="border-r border-black px-1.5 py-1 font-mono text-right">
                      {formatIndianNumber(row.taxableAmount)}
                    </td>
                    {data.totals.isInterState ? (
                      <td className="border-r border-black px-1.5 py-1 font-mono text-right whitespace-nowrap">
                        {formatIndianNumber(row.igstAmount)} ({row.igstRate}%)
                      </td>
                    ) : (
                      <>
                        <td className="border-r border-black px-1.5 py-1 font-mono text-right whitespace-nowrap">
                          {formatIndianNumber(row.cgstAmount)} ({row.cgstRate}%)
                        </td>
                        <td className="border-r border-black px-1.5 py-1 font-mono text-right whitespace-nowrap">
                          {formatIndianNumber(row.sgstAmount)} ({row.sgstRate}%)
                        </td>
                      </>
                    )}
                    <td className="px-1.5 py-1 font-mono text-right">
                      {formatIndianNumber(row.taxAmount)}
                    </td>
                  </tr>
                ))}
                <tr className="font-semibold">
                  <td className="border-r border-black px-1.5 py-1 text-center">{t('Total')}</td>
                  <td className="border-r border-black px-1.5 py-1 font-mono text-right">
                    {formatIndianNumber(data.hsnTotals.taxableAmount)}
                  </td>
                  {data.totals.isInterState ? (
                    <td className="border-r border-black px-1.5 py-1 font-mono text-right">
                      {formatIndianNumber(data.hsnTotals.igstAmount)}
                    </td>
                  ) : (
                    <>
                      <td className="border-r border-black px-1.5 py-1 font-mono text-right">
                        {formatIndianNumber(data.hsnTotals.cgstAmount)}
                      </td>
                      <td className="border-r border-black px-1.5 py-1 font-mono text-right">
                        {formatIndianNumber(data.hsnTotals.sgstAmount)}
                      </td>
                    </>
                  )}
                  <td className="px-1.5 py-1 font-mono text-right">
                    {formatIndianNumber(data.hsnTotals.taxAmount)}
                  </td>
                </tr>
              </tbody>
            </table>

            <p className="text-[10px] leading-snug text-black">
              <span className="font-bold">{t('Tax amount in words')}:</span>{' '}
              <span className="font-semibold">{data.totals.taxAmountWords}</span>
            </p>
          </div>

          {data.bankDetail && (
            <div className="border-t border-black px-2.5 py-2 text-[10px] space-y-0.5">
              <p className="font-bold">{t('Bank detail')}</p>
              {data.bankDetail.name && (
                <p>
                  {t('A/C Name')}: <span className="font-semibold uppercase">{data.bankDetail.name}</span>
                </p>
              )}
              {(data.bankDetail.bankName || data.bankDetail.branchName) && (
                <p>
                  {data.bankDetail.bankName ? (
                    <>
                      {t('Bank')}: <span className="font-semibold uppercase">{data.bankDetail.bankName}</span>
                    </>
                  ) : null}
                  {data.bankDetail.bankName && data.bankDetail.branchName ? <span> &nbsp;|&nbsp; </span> : null}
                  {data.bankDetail.branchName ? (
                    <>
                      {t('Branch')}: <span className="font-medium">{data.bankDetail.branchName}</span>
                    </>
                  ) : null}
                </p>
              )}
              {(data.bankDetail.accountNumber || data.bankDetail.ifscCode) && (
                <p className="font-mono text-[9.5px]">
                  {data.bankDetail.accountNumber ? `${t('A/C number')}: ${data.bankDetail.accountNumber}` : ''}
                  {data.bankDetail.accountNumber && data.bankDetail.ifscCode ? ', ' : ''}
                  {data.bankDetail.ifscCode ? `${t('IFSC code')}: ${data.bankDetail.ifscCode}` : ''}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Right: Numeric Summary Stack */}
        <div className="w-[38%] px-3 py-2.5 flex flex-col justify-between text-[11px]">
          <div className="space-y-2.5">
            <div className="flex justify-between items-baseline">
              <span>{t('Basic Amount')}</span>
              <span className="font-mono">₹ {formatIndianNumber(data.totals.basicAmount)}</span>
            </div>
            {data.totals.shippingCharges > 0 && (
              <div className="flex justify-between items-baseline">
                <span>{t('Shipping')}</span>
                <span className="font-mono">₹ {formatIndianNumber(data.totals.shippingCharges)}</span>
              </div>
            )}
            {data.totals.isInterState ? (
              <div className="flex justify-between items-baseline">
                <span>{t('IGST')}</span>
                <span className="font-mono">₹ {formatIndianNumber(data.totals.igst)}</span>
              </div>
            ) : (
              <>
                <div className="flex justify-between items-baseline">
                  <span>{t('CGST')}</span>
                  <span className="font-mono">₹ {formatIndianNumber(data.totals.cgst)}</span>
                </div>
                <div className="flex justify-between items-baseline">
                  <span>{t('SGST')}</span>
                  <span className="font-mono">₹ {formatIndianNumber(data.totals.sgst)}</span>
                </div>
              </>
            )}
            <div className="flex justify-between items-baseline pt-1.5 border-t border-black/20">
              <span className="font-bold text-[12px]">{t('Net payable')}</span>
              <span className="font-mono font-bold text-[15px]">
                ₹ {formatIndianNumber(data.totals.netPayable)}
              </span>
            </div>
          </div>

          {(data.totals.dueAmount > 0 || data.notes) && (
            <div className="pt-2 mt-2 border-t border-black/15 text-[9.5px] space-y-0.5 text-gray-800">
              {data.totals.dueAmount > 0 && (
                <div className="flex justify-between font-semibold text-black">
                  <span>
                    {t('Paid')}: ₹{formatIndianNumber(data.totals.paidAmount)}
                  </span>
                  <span>
                    {t('Balance Due')}: ₹{formatIndianNumber(data.totals.dueAmount)}
                  </span>
                </div>
              )}
              {data.notes && (
                <p className="italic break-words">
                  {t('Note')}: {data.notes}
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Band 5: Terms and Conditions, Signatures & UPI QR */}
      <div className="flex items-stretch min-h-[104px]">
        <div className="w-[46%] border-r border-black px-2.5 py-2 text-[9.5px] space-y-0.5">
          <p className="font-bold text-[10px] mb-1">{t('Terms and Conditions')}</p>
          {data.termsList.map((line, idx) => (
            <p key={idx} className="leading-snug text-black break-words">
              {line}
            </p>
          ))}
        </div>

        <div className="w-[21%] border-r border-black px-2 py-2 flex flex-col justify-end items-center text-center">
          <div className="w-full border-t border-black pt-1 text-[9.5px] font-medium">
            {t("Receiver's Signature")}
          </div>
        </div>

        <div className="w-[21%] border-r border-black px-2 py-2 flex flex-col justify-end items-center text-center">
          <div className="w-full border-t border-black pt-1 text-[9.5px] font-medium">
            {t('Authorised Signature')}
          </div>
        </div>

        <div className="w-[12%] p-1.5 flex flex-col items-center justify-center">
          {data.upi.showQr ? (
            <QRCodeCanvas
              id="a4-receipt-qr-code"
              value={data.upi.upiUrl}
              size={74}
              level="M"
            />
          ) : (
            <span className="text-[8.5px] font-semibold text-center uppercase">
              {t('Credit Note')}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
