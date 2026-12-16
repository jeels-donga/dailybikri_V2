import React, { useMemo } from 'react';
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import type { FinancialAccount, Invoice, Product, StoreSettings } from '../types';
import { buildA4InvoiceData, formatIndianNumber } from '../utils/a4InvoiceTemplate';
import { sanitizeCustomerName } from '../utils/invoiceAutomation';
import { useTranslation } from '../context/LanguageContext';

interface QrRefHandle {
  toDataURL?: (cb: (dataUrl: string) => void) => void;
}

export interface A4TaxInvoiceViewProps {
  invoice: Invoice;
  settings?: StoreSettings | null;
  financialAccounts?: FinancialAccount[];
  products?: Product[];
  onQrRef?: (ref: QrRefHandle | null) => void;
}

export default function A4TaxInvoiceView({
  invoice,
  settings,
  financialAccounts = [],
  products = [],
  onQrRef,
}: A4TaxInvoiceViewProps) {
  const { t } = useTranslation();

  const data = useMemo(
    () => buildA4InvoiceData(invoice, settings, financialAccounts, products),
    [invoice, settings, financialAccounts, products]
  );

  const fillerHeight = Math.max(18, (6 - Math.min(6, data.items.length)) * 22);

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={true}
      contentContainerStyle={{ paddingHorizontal: 4, flexGrow: 1, justifyContent: 'center' }}
    >
      <View style={styles.sheet}>
        {/* Top Band: Store Details & Tax Credentials */}
        <View style={[styles.headerBand, styles.bb]}>
          <View style={styles.sellerLeft}>
            {data.seller.logoUrl ? (
              <Image source={{ uri: data.seller.logoUrl }} style={styles.logo} />
            ) : null}
            <View style={{ flex: 1 }}>
              {data.seller.storeName ? (
                <Text style={styles.storeTitle}>{data.seller.storeName.toUpperCase()}</Text>
              ) : null}
              {data.seller.tagline ? (
                <Text style={styles.smallText}>{data.seller.tagline}</Text>
              ) : null}
              {data.seller.address ? (
                <Text style={styles.smallText}>{data.seller.address}</Text>
              ) : null}
              {data.seller.phone || data.seller.email ? (
                <Text style={styles.smallText}>
                  {data.seller.phone ? `${t('Phone')}: ${data.seller.phone}` : ''}
                  {data.seller.phone && data.seller.email ? '  |  ' : ''}
                  {data.seller.email ? `${t('Email')}: ${data.seller.email}` : ''}
                </Text>
              ) : null}
              {data.seller.website ? (
                <Text style={styles.smallText}>
                  {t('Web')}: {data.seller.website}
                </Text>
              ) : null}
            </View>
          </View>

          {data.seller.gstin || data.seller.pan ? (
            <View style={styles.taxIds}>
              {data.seller.gstin ? (
                <View style={styles.idRow}>
                  <Text style={styles.semi}>{t('GSTIN')}:</Text>
                  <Text style={styles.semi}>{data.seller.gstin}</Text>
                </View>
              ) : null}
              {data.seller.pan ? (
                <View style={styles.idRow}>
                  <Text style={styles.semi}>{t('PAN')}:</Text>
                  <Text style={styles.semi}>{data.seller.pan}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>

        {/* Band 2: Bill To & Document Meta */}
        <View style={[styles.rowStretch, styles.bb]}>
          <View style={[styles.partyLeft, styles.br]}>
            <Text style={[styles.semi, { width: 42, fontSize: 10 }]}>{t('Bill To')}:</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.buyerName}>
                {(sanitizeCustomerName(data.buyer.name) || '-').toUpperCase()}
              </Text>
              {data.buyer.address ? (
                <Text style={styles.smallText}>{data.buyer.address}</Text>
              ) : null}
              {data.buyer.phone ? (
                <Text style={styles.smallText}>
                  {t('Phone')}: {data.buyer.phone}
                  {data.buyer.email ? ` | ${t('Email')}: ${data.buyer.email}` : ''}
                </Text>
              ) : null}
              {data.buyer.gstin || data.buyer.pan ? (
                <Text style={[styles.smallText, { marginTop: 3 }]}>
                  {data.buyer.gstin ? `${t('GSTIN')}: ${data.buyer.gstin}   ` : ''}
                  {data.buyer.pan ? `${t('PAN')}: ${data.buyer.pan}` : ''}
                </Text>
              ) : null}
              {data.buyer.shippingAddress && data.buyer.shippingAddress !== data.buyer.address ? (
                <Text style={[styles.smallText, { marginTop: 2 }]}>
                  {t('Ship To')}:{' '}
                  {data.buyer.deliveredTo ? `${data.buyer.deliveredTo}, ` : ''}
                  {data.buyer.shippingAddress}
                </Text>
              ) : null}
            </View>
          </View>

          <View style={styles.partyRight}>
            <View style={[styles.docTitleBox, styles.bb]}>
              <Text style={styles.docTitleText}>{t(data.documentTitle).toUpperCase()}</Text>
            </View>
            <View style={styles.docMeta}>
              <View style={styles.metaRow}>
                <Text style={styles.smallText}>{t('Number')}:</Text>
                <Text style={[styles.smallText, styles.bold]}>{data.invoiceNumber}</Text>
              </View>
              <View style={styles.metaRow}>
                <Text style={styles.smallText}>{t('Date')}:</Text>
                <Text style={styles.smallText}>{data.dateStr}</Text>
              </View>
              {data.dueDateStr && data.totals.dueAmount > 0 ? (
                <View style={styles.metaRow}>
                  <Text style={styles.smallText}>{t('Due Date')}:</Text>
                  <Text style={styles.smallText}>{data.dueDateStr}</Text>
                </View>
              ) : null}
            </View>
          </View>
        </View>

        {/* Band 3: Items Table */}
        <View style={[styles.rowStretch, styles.bb, styles.thBg]}>
          <Text style={[styles.th, styles.br, { width: 24, textAlign: 'center' }]}>#</Text>
          <Text style={[styles.th, styles.br, { width: 158 }]}>{t('Item')}</Text>
          <Text style={[styles.th, styles.br, { width: 64 }]}>{t('HSN')}</Text>
          <Text style={[styles.th, styles.br, styles.r, { width: 54 }]}>{t('Qty')}</Text>
          <Text style={[styles.th, styles.br, styles.r, { width: 66 }]}>{t('Rate')}</Text>
          <Text style={[styles.th, styles.br, styles.r, { width: 60 }]}>{t('Item Discount')}</Text>
          <Text style={[styles.th, styles.br, styles.r, { width: 52 }]}>{t('Inv. Disc.')}</Text>
          <Text style={[styles.th, styles.br, styles.r, { width: 70 }]}>{t('Amount')}</Text>
          <Text style={[styles.th, styles.br, styles.r, { width: 80 }]}>{t('Taxes')}</Text>
          <Text style={[styles.th, styles.r, { flex: 1 }]}>{t('Total')}</Text>
        </View>

        {data.items.map((item) => (
          <View key={item.sr} style={styles.rowStretch}>
            <Text style={[styles.td, styles.br, { width: 24, textAlign: 'center' }]}>
              {item.sr}
            </Text>
            <View style={[styles.tdBox, styles.br, { width: 158 }]}>
              <Text style={[styles.tdText, styles.semi]}>{item.name.toUpperCase()}</Text>
              {item.subText ? (
                <Text style={styles.subItemText}>{item.subText.toUpperCase()}</Text>
              ) : null}
            </View>
            <Text style={[styles.td, styles.br, { width: 64 }]}>{item.hsn}</Text>
            <Text style={[styles.td, styles.br, styles.r, { width: 54 }]}>{item.qtyDisplay}</Text>
            <Text style={[styles.td, styles.br, styles.r, { width: 66 }]}>{item.rateDisplay}</Text>
            <Text style={[styles.td, styles.br, styles.r, { width: 60 }]}>
              {item.itemDiscountDisplay}
            </Text>
            <Text style={[styles.td, styles.br, styles.r, { width: 52 }]}>
              {item.invDiscountDisplay}
            </Text>
            <Text style={[styles.td, styles.br, styles.r, { width: 70 }]}>
              {item.taxableDisplay}
            </Text>
            <Text style={[styles.td, styles.br, styles.r, { width: 80 }]}>{item.taxDisplay}</Text>
            <Text style={[styles.td, styles.r, styles.bold, { flex: 1 }]}>
              {item.totalDisplay}
            </Text>
          </View>
        ))}

        {/* Vertical border filler */}
        <View style={[styles.rowStretch, { height: fillerHeight }]}>
          <View style={[styles.br, { width: 24 }]} />
          <View style={[styles.br, { width: 158 }]} />
          <View style={[styles.br, { width: 64 }]} />
          <View style={[styles.br, { width: 54 }]} />
          <View style={[styles.br, { width: 66 }]} />
          <View style={[styles.br, { width: 60 }]} />
          <View style={[styles.br, { width: 52 }]} />
          <View style={[styles.br, { width: 70 }]} />
          <View style={[styles.br, { width: 80 }]} />
          <View style={{ flex: 1 }} />
        </View>

        {/* Total Qty Row */}
        <View style={[styles.rowStretch, styles.bt, styles.bb]}>
          <Text style={[styles.td, styles.br, styles.r, styles.bold, { width: 246 }]}>
            {t('Total qty')}
          </Text>
          <Text style={[styles.td, styles.br, styles.r, styles.bold, { width: 54 }]}>
            {data.totalQtyDisplay}
          </Text>
          <View style={[styles.br, { width: 66 }]} />
          <View style={[styles.br, { width: 60 }]} />
          <View style={[styles.br, { width: 52 }]} />
          <View style={[styles.br, { width: 70 }]} />
          <View style={[styles.br, { width: 80 }]} />
          <View style={{ flex: 1 }} />
        </View>

        {/* Band 4: Words + HSN Table + Bank + Right Totals */}
        <View style={[styles.rowStretch, styles.bb]}>
          <View style={[styles.br, { width: '62%' }]}>
            <View style={{ padding: 8, gap: 5 }}>
              <View>
                <Text style={{ fontSize: 9, color: '#000' }}>{t('Net Payable in Words')}</Text>
                <Text style={{ fontSize: 10, fontWeight: '700', color: '#000' }}>
                  {data.totals.netPayableWords}
                </Text>
              </View>

              {/* HSN/SAC Summary Table */}
              <View style={styles.hsnTable}>
                <View style={[styles.rowStretch, styles.bb]}>
                  <Text style={[styles.hsnTh, styles.br, { flex: 1.1 }]}>{t('HSN/SAC')}</Text>
                  <Text style={[styles.hsnTh, styles.br, styles.r, { flex: 1.4 }]}>
                    {t('Taxable Amount')}
                  </Text>
                  {data.totals.isInterState ? (
                    <Text style={[styles.hsnTh, styles.br, styles.r, { flex: 1.5 }]}>
                      {t('IGST')}
                    </Text>
                  ) : (
                    <>
                      <Text style={[styles.hsnTh, styles.br, styles.r, { flex: 1.2 }]}>
                        {t('CGST')}
                      </Text>
                      <Text style={[styles.hsnTh, styles.br, styles.r, { flex: 1.2 }]}>
                        {t('SGST')}
                      </Text>
                    </>
                  )}
                  <Text style={[styles.hsnTh, styles.r, { flex: 1.2 }]}>{t('Tax Amount')}</Text>
                </View>

                {data.hsnRows.map((row, idx) => (
                  <View key={`${row.hsn}-${idx}`} style={[styles.rowStretch, styles.bb]}>
                    <Text style={[styles.hsnTd, styles.br, { flex: 1.1 }]}>{row.hsn}</Text>
                    <Text style={[styles.hsnTd, styles.br, styles.r, { flex: 1.4 }]}>
                      {formatIndianNumber(row.taxableAmount)}
                    </Text>
                    {data.totals.isInterState ? (
                      <Text style={[styles.hsnTd, styles.br, styles.r, { flex: 1.5 }]}>
                        {formatIndianNumber(row.igstAmount)} ({row.igstRate}%)
                      </Text>
                    ) : (
                      <>
                        <Text style={[styles.hsnTd, styles.br, styles.r, { flex: 1.2 }]}>
                          {formatIndianNumber(row.cgstAmount)} ({row.cgstRate}%)
                        </Text>
                        <Text style={[styles.hsnTd, styles.br, styles.r, { flex: 1.2 }]}>
                          {formatIndianNumber(row.sgstAmount)} ({row.sgstRate}%)
                        </Text>
                      </>
                    )}
                    <Text style={[styles.hsnTd, styles.r, { flex: 1.2 }]}>
                      {formatIndianNumber(row.taxAmount)}
                    </Text>
                  </View>
                ))}

                <View style={styles.rowStretch}>
                  <Text style={[styles.hsnTd, styles.br, styles.semi, { flex: 1.1, textAlign: 'center' }]}>
                    {t('Total')}
                  </Text>
                  <Text style={[styles.hsnTd, styles.br, styles.r, styles.semi, { flex: 1.4 }]}>
                    {formatIndianNumber(data.hsnTotals.taxableAmount)}
                  </Text>
                  {data.totals.isInterState ? (
                    <Text style={[styles.hsnTd, styles.br, styles.r, styles.semi, { flex: 1.5 }]}>
                      {formatIndianNumber(data.hsnTotals.igstAmount)}
                    </Text>
                  ) : (
                    <>
                      <Text style={[styles.hsnTd, styles.br, styles.r, styles.semi, { flex: 1.2 }]}>
                        {formatIndianNumber(data.hsnTotals.cgstAmount)}
                      </Text>
                      <Text style={[styles.hsnTd, styles.br, styles.r, styles.semi, { flex: 1.2 }]}>
                        {formatIndianNumber(data.hsnTotals.sgstAmount)}
                      </Text>
                    </>
                  )}
                  <Text style={[styles.hsnTd, styles.r, styles.semi, { flex: 1.2 }]}>
                    {formatIndianNumber(data.hsnTotals.taxAmount)}
                  </Text>
                </View>
              </View>

              <Text style={{ fontSize: 9, color: '#000' }}>
                <Text style={styles.bold}>{t('Tax amount in words')}: </Text>
                {data.totals.taxAmountWords}
              </Text>
            </View>

            {data.bankDetail ? (
              <View style={[styles.bt, { padding: 8 }]}>
                <Text style={[styles.bold, { fontSize: 9.5 }]}>{t('Bank detail')}</Text>
                {data.bankDetail.name ? (
                  <Text style={styles.smallText}>
                    {t('A/C Name')}: {data.bankDetail.name.toUpperCase()}
                  </Text>
                ) : null}
                {data.bankDetail.bankName || data.bankDetail.branchName ? (
                  <Text style={styles.smallText}>
                    {data.bankDetail.bankName
                      ? `${t('Bank')}: ${data.bankDetail.bankName.toUpperCase()}`
                      : ''}
                    {data.bankDetail.bankName && data.bankDetail.branchName ? '  |  ' : ''}
                    {data.bankDetail.branchName
                      ? `${t('Branch')}: ${data.bankDetail.branchName}`
                      : ''}
                  </Text>
                ) : null}
                {data.bankDetail.accountNumber || data.bankDetail.ifscCode ? (
                  <Text style={styles.smallText}>
                    {data.bankDetail.accountNumber
                      ? `${t('A/C number')}: ${data.bankDetail.accountNumber}`
                      : ''}
                    {data.bankDetail.accountNumber && data.bankDetail.ifscCode ? ', ' : ''}
                    {data.bankDetail.ifscCode
                      ? `${t('IFSC code')}: ${data.bankDetail.ifscCode}`
                      : ''}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>

          <View style={{ width: '38%', padding: 10, justifyContent: 'space-between' }}>
            <View style={{ gap: 7 }}>
              <View style={styles.metaRow}>
                <Text style={styles.sumLabel}>{t('Basic Amount')}</Text>
                <Text style={styles.sumVal}>₹ {formatIndianNumber(data.totals.basicAmount)}</Text>
              </View>
              {data.totals.shippingCharges > 0 ? (
                <View style={styles.metaRow}>
                  <Text style={styles.sumLabel}>{t('Shipping')}</Text>
                  <Text style={styles.sumVal}>
                    ₹ {formatIndianNumber(data.totals.shippingCharges)}
                  </Text>
                </View>
              ) : null}
              {data.totals.isInterState ? (
                <View style={styles.metaRow}>
                  <Text style={styles.sumLabel}>{t('IGST')}</Text>
                  <Text style={styles.sumVal}>₹ {formatIndianNumber(data.totals.igst)}</Text>
                </View>
              ) : (
                <>
                  <View style={styles.metaRow}>
                    <Text style={styles.sumLabel}>{t('CGST')}</Text>
                    <Text style={styles.sumVal}>₹ {formatIndianNumber(data.totals.cgst)}</Text>
                  </View>
                  <View style={styles.metaRow}>
                    <Text style={styles.sumLabel}>{t('SGST')}</Text>
                    <Text style={styles.sumVal}>₹ {formatIndianNumber(data.totals.sgst)}</Text>
                  </View>
                </>
              )}
              <View style={[styles.metaRow, { borderTopWidth: 1, borderTopColor: '#999', paddingTop: 6 }]}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: '#000' }}>
                  {t('Net payable')}
                </Text>
                <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#000' }}>
                  ₹ {formatIndianNumber(data.totals.netPayable)}
                </Text>
              </View>
            </View>

            {data.totals.dueAmount > 0 || data.notes ? (
              <View style={{ borderTopWidth: 1, borderTopColor: '#e5e7eb', paddingTop: 5, marginTop: 6 }}>
                {data.totals.dueAmount > 0 ? (
                  <View style={styles.metaRow}>
                    <Text style={{ fontSize: 9, fontWeight: '700', color: '#000' }}>
                      {t('Paid')}: ₹{formatIndianNumber(data.totals.paidAmount)}
                    </Text>
                    <Text style={{ fontSize: 9, fontWeight: '700', color: '#000' }}>
                      {t('Balance Due')}: ₹{formatIndianNumber(data.totals.dueAmount)}
                    </Text>
                  </View>
                ) : null}
                {data.notes ? (
                  <Text style={{ fontSize: 9, color: '#222' }}>
                    {t('Note')}: {data.notes}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
        </View>

        {/* Band 5: Terms, Signatures & UPI QR */}
        <View style={[styles.rowStretch, { minHeight: 88 }]}>
          <View style={[styles.br, { width: '46%', padding: 8, gap: 2 }]}>
            <Text style={[styles.bold, { fontSize: 9.5, marginBottom: 2 }]}>
              {t('Terms and Conditions')}
            </Text>
            {data.termsList.map((line, idx) => (
              <Text key={idx} style={{ fontSize: 8.5, color: '#000', lineHeight: 12 }}>
                {line}
              </Text>
            ))}
          </View>

          <View style={[styles.sigBox, styles.br, { width: '21%' }]}>
            <View style={styles.sigLine}>
              <Text style={styles.sigText}>{t("Receiver's Signature")}</Text>
            </View>
          </View>

          <View style={[styles.sigBox, styles.br, { width: '21%' }]}>
            <View style={styles.sigLine}>
              <Text style={styles.sigText}>{t('Authorised Signature')}</Text>
            </View>
          </View>

          <View style={{ width: '12%', alignItems: 'center', justifyContent: 'center', padding: 6 }}>
            {data.upi.showQr ? (
              <QRCode
                value={data.upi.upiUrl}
                size={62}
                getRef={(c) => {
                  onQrRef?.(c as QrRefHandle);
                }}
              />
            ) : (
              <Text style={[styles.bold, { fontSize: 8, textAlign: 'center' }]}>
                {t('CREDIT NOTE')}
              </Text>
            )}
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  sheet: {
    width: 710,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#000',
  },
  bb: { borderBottomWidth: 1, borderBottomColor: '#000' },
  bt: { borderTopWidth: 1, borderTopColor: '#000' },
  br: { borderRightWidth: 1, borderRightColor: '#000' },
  r: { textAlign: 'right' },
  bold: { fontWeight: '700' },
  semi: { fontWeight: '600' },
  headerBand: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 10,
  },
  sellerLeft: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, flex: 1 },
  logo: { width: 78, height: 52, resizeMode: 'contain' },
  storeTitle: { fontSize: 14, fontWeight: '800', color: '#000' },
  smallText: { fontSize: 9.5, color: '#000', lineHeight: 13 },
  taxIds: { minWidth: 158 },
  idRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginBottom: 2 },
  rowStretch: { flexDirection: 'row', alignItems: 'stretch' },
  partyLeft: { flex: 1, flexDirection: 'row', padding: 8, gap: 10 },
  buyerName: { fontSize: 10.5, fontWeight: '700', color: '#000' },
  partyRight: { width: 190 },
  docTitleBox: { paddingVertical: 5, paddingHorizontal: 6, alignItems: 'center' },
  docTitleText: { fontSize: 11, fontWeight: '800', color: '#000', letterSpacing: 0.4 },
  docMeta: { paddingHorizontal: 8, paddingVertical: 6, gap: 3 },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 6 },
  thBg: { backgroundColor: '#fff' },
  th: { fontSize: 9.5, fontWeight: '700', color: '#000', paddingHorizontal: 4, paddingVertical: 5 },
  td: { fontSize: 9.5, color: '#000', paddingHorizontal: 4, paddingVertical: 5 },
  tdBox: { paddingHorizontal: 4, paddingVertical: 5 },
  tdText: { fontSize: 9.5, color: '#000' },
  subItemText: { fontSize: 8.5, fontStyle: 'italic', color: '#222', marginTop: 2 },
  hsnTable: { borderWidth: 1, borderColor: '#000', marginTop: 3 },
  hsnTh: { fontSize: 8.5, fontWeight: '700', color: '#000', paddingHorizontal: 4, paddingVertical: 3 },
  hsnTd: { fontSize: 8.5, color: '#000', paddingHorizontal: 4, paddingVertical: 3 },
  sumLabel: { fontSize: 10.5, color: '#000' },
  sumVal: { fontSize: 10.5, color: '#000', fontWeight: '500' },
  sigBox: { padding: 8, justifyContent: 'flex-end', alignItems: 'center' },
  sigLine: { width: '100%', borderTopWidth: 1, borderTopColor: '#000', paddingTop: 3, alignItems: 'center' },
  sigText: { fontSize: 9, fontWeight: '600', color: '#000' },
});
