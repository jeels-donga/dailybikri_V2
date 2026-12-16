import React, { useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { PurchaseDocPreview, StoreSettings } from '../types';
import { useTheme } from '../context/ThemeContext';
import { formatDisplayDate, formatIndianCurrency } from '../utils/formatters';
import { ModalHeader, ResponsiveContainer, ThemedButton } from './UIPrimitives';
import { useTranslation } from '../context/LanguageContext';

export interface PurchaseDocumentModalProps {
  visible: boolean;
  docData: PurchaseDocPreview | null;
  settings: StoreSettings | null;
  onClose: () => void;
}

function escapeHtml(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildPurchaseDocHtml(doc: PurchaseDocPreview, settings: StoreSettings | null): string {
  const kind = doc._docKind;
  const docNumber =
    kind === 'purchase'
      ? doc.purchaseNumber
      : kind === 'return'
        ? doc.returnNumber
        : doc.paymentNumber;
  const title =
    doc.documentTitle ||
    (kind === 'return'
      ? 'PURCHASE RETURN / DEBIT NOTE'
      : kind === 'payment'
        ? 'SUPPLIER PAYMENT VOUCHER'
        : doc.status === 'DRAFT'
          ? 'PURCHASE ORDER (DRAFT)'
          : 'PURCHASE INVOICE');

  const sup =
    kind === 'payment'
      ? { name: doc.supplierName, phone: doc.supplierPhone, gstin: '', address: '' }
      : doc.supplier;

  let bodyHtml = '';
  if (kind === 'payment') {
    const allocRows = (doc.allocations || [])
      .map(
        (a) =>
          `<tr><td>${escapeHtml(a.purchaseNumber)}</td><td style="text-align:right">₹${formatIndianCurrency(a.amount)}</td></tr>`
      )
      .join('');
    bodyHtml = `
      <div style="padding:12px;border:1px solid #d4d4d8;border-radius:8px;margin-top:12px;background:#f4f4f5">
        <div style="font-size:11px;color:#52525b">AMOUNT PAID</div>
        <div style="font-size:22px;font-weight:700">₹${formatIndianCurrency(doc.amount)}</div>
        <div style="font-size:12px;margin-top:4px">Method: <b>${escapeHtml(doc.method)}</b>${doc.utr ? ` • Ref: ${escapeHtml(doc.utr)}` : ''}</div>
        ${doc.note ? `<div style="font-size:12px;margin-top:4px">${escapeHtml(doc.note)}</div>` : ''}
      </div>
      ${
        allocRows
          ? `<table style="width:100%;border-collapse:collapse;margin-top:12px;font-size:12px">
               <thead><tr style="background:#f4f4f5"><th style="text-align:left;padding:6px;border:1px solid #e4e4e7">Bill #</th><th style="text-align:right;padding:6px;border:1px solid #e4e4e7">Amount</th></tr></thead>
               <tbody>${allocRows}</tbody>
             </table>`
          : ''
      }
    `;
  } else {
    const rows = (doc.items || [])
      .map(
        (it, idx) => `
      <tr>
        <td style="padding:6px;border:1px solid #e4e4e7">${idx + 1}</td>
        <td style="padding:6px;border:1px solid #e4e4e7"><b>${escapeHtml(it.name)}</b>${it.variantTitle ? ` (${escapeHtml(it.variantTitle)})` : ''}<br/><small>HSN: ${escapeHtml(it.hsnCode || '-')}</small></td>
        <td style="padding:6px;border:1px solid #e4e4e7;text-align:right">${it.quantity}</td>
        <td style="padding:6px;border:1px solid #e4e4e7;text-align:right">₹${formatIndianCurrency(it.price)}</td>
        <td style="padding:6px;border:1px solid #e4e4e7;text-align:right">${it.gstRate || 0}%</td>
        <td style="padding:6px;border:1px solid #e4e4e7;text-align:right"><b>₹${formatIndianCurrency(it.total)}</b></td>
      </tr>`
      )
      .join('');
    bodyHtml = `
      <table style="width:100%;border-collapse:collapse;margin-top:12px;font-size:11px">
        <thead>
          <tr style="background:#f4f4f5">
            <th style="padding:6px;border:1px solid #e4e4e7;text-align:left">#</th>
            <th style="padding:6px;border:1px solid #e4e4e7;text-align:left">Item</th>
            <th style="padding:6px;border:1px solid #e4e4e7;text-align:right">Qty</th>
            <th style="padding:6px;border:1px solid #e4e4e7;text-align:right">Rate</th>
            <th style="padding:6px;border:1px solid #e4e4e7;text-align:right">GST</th>
            <th style="padding:6px;border:1px solid #e4e4e7;text-align:right">Total</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
      <div style="margin-top:12px;text-align:right;font-size:12px">
        <div>Taxable: ₹${formatIndianCurrency(doc.subTotal)}</div>
        ${Number(doc.cgst) > 0 ? `<div>CGST: ₹${formatIndianCurrency(doc.cgst)} | SGST: ₹${formatIndianCurrency(doc.sgst)}</div>` : ''}
        ${Number(doc.igst) > 0 ? `<div>IGST: ₹${formatIndianCurrency(doc.igst)}</div>` : ''}
        <div style="font-size:15px;font-weight:700;margin-top:4px">Grand Total: ₹${formatIndianCurrency(doc.grandTotal)}</div>
        ${kind === 'purchase' ? `<div>Paid: ₹${formatIndianCurrency(doc.paidAmount)} | Due: ₹${formatIndianCurrency(doc.dueAmount)}</div>` : ''}
      </div>
    `;
  }

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;600;700&display=swap"><style>body{font-family:'Roboto',sans-serif;color:#18181b;padding:18px;font-size:12px}</style></head><body>
    <div style="display:flex;justify-content:space-between;border-bottom:1px solid #d4d4d8;padding-bottom:10px">
      <div><div style="font-size:10px;color:#71717a;font-weight:700">${escapeHtml(title)}</div><div style="font-size:18px;font-weight:700">${escapeHtml(docNumber)}</div></div>
      <div style="text-align:right">${settings?.storeName ? `<b>${escapeHtml(settings.storeName)}</b><br/>` : ''}${settings?.gstin ? `GSTIN: ${escapeHtml(settings.gstin)}` : ''}</div>
    </div>
    <div style="margin-top:10px;font-size:12px">
      <b>Supplier:</b> ${escapeHtml(sup?.name || 'Walk-in Supplier')} ${sup?.phone ? `• ${escapeHtml(sup.phone)}` : ''} ${sup?.gstin ? `• GSTIN: ${escapeHtml(sup.gstin)}` : ''}<br/>
      <b>Date:</b> ${escapeHtml(formatDisplayDate(doc.date || doc.createdAt))}
    </div>
    ${bodyHtml}
  </body></html>`;
}

export default function PurchaseDocumentModal({
  visible,
  docData,
  settings,
  onClose,
}: PurchaseDocumentModalProps) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const [busy, setBusy] = useState(false);

  if (!docData) return null;

  const kind = docData._docKind;
  const docNumber =
    kind === 'purchase'
      ? docData.purchaseNumber
      : kind === 'return'
        ? docData.returnNumber
        : docData.paymentNumber;
  const title = docData.documentTitle
    ? t(docData.documentTitle)
    : kind === 'return'
      ? t('Purchase Return / Debit Note')
      : kind === 'payment'
        ? t('Supplier Payment Voucher')
        : docData.status === 'DRAFT'
          ? t('Purchase Order (Draft)')
          : t('Purchase Invoice');

  const sup =
    kind === 'payment'
      ? { name: docData.supplierName, phone: docData.supplierPhone, gstin: '' }
      : docData.supplier;

  const handlePrint = async () => {
    setBusy(true);
    try {
      const html = buildPurchaseDocHtml(docData, settings);
      await Print.printAsync({ html });
    } finally {
      setBusy(false);
    }
  };

  const handleSharePdf = async () => {
    setBusy(true);
    try {
      const html = buildPurchaseDocHtml(docData, settings);
      const { uri } = await Print.printToFileAsync({ html });
      const targetFile = new File(Paths.cache, `${docNumber}.pdf`);
      try {
        if (targetFile.exists) targetFile.delete();
      } catch {
        // Ignore cleanup
      }
      new File(uri).copy(targetFile);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(targetFile.uri, {
          mimeType: 'application/pdf',
          dialogTitle: t('Share {{doc}}', { doc: docNumber }),
        });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.container, { backgroundColor: tokens.bg }]}>
        <ModalHeader title={`${title} • ${docNumber}`} subtitle={sup?.name || t('Walk-in Supplier')} onClose={onClose} />

        <View style={[styles.toolbar, { backgroundColor: tokens.card, borderBottomColor: tokens.border }]}>
          <ThemedButton
            title={t('Print')}
            icon="print-outline"
            compact
            loading={busy}
            onPress={handlePrint}
            style={{ flex: 1 }}
          />
          <ThemedButton
            title={t('Share PDF')}
            icon="share-outline"
            variant="emerald"
            compact
            loading={busy}
            onPress={handleSharePdf}
            style={{ flex: 1 }}
          />
        </View>

        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          <ResponsiveContainer maxWidth={780}>
            <View style={[styles.sheet, { backgroundColor: '#ffffff', borderColor: '#e4e4e7' }]}>
            <View style={styles.sheetTop}>
              <View style={{ flex: 1 }}>
                <Text style={styles.kicker}>{title.toUpperCase()}</Text>
                <Text style={styles.docNo}>{docNumber}</Text>
                {kind === 'purchase' && docData.supplierInvoiceNumber ? (
                  <Text style={styles.meta}>
                    {t('Supplier Bill: {{bill}}', { bill: docData.supplierInvoiceNumber })}
                  </Text>
                ) : null}
                {kind === 'return' && docData.originalPurchaseNumber ? (
                  <Text style={styles.meta}>
                    {t('Against: {{doc}}', { doc: docData.originalPurchaseNumber })}
                  </Text>
                ) : null}
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                {settings?.storeName ? (
                  <Text style={styles.storeName}>{settings.storeName}</Text>
                ) : null}
                {settings?.gstin ? (
                  <Text style={styles.meta}>{t('GSTIN: {{gstin}}', { gstin: settings.gstin })}</Text>
                ) : null}
              </View>
            </View>

            <View style={styles.partyBox}>
              <Text style={styles.kicker}>{t('SUPPLIER')}</Text>
              <Text style={styles.partyName}>{sup?.name || t('Walk-in Supplier')}</Text>
              {sup?.phone ? <Text style={styles.meta}>{t('Phone: {{phone}}', { phone: sup.phone })}</Text> : null}
              {sup?.gstin ? <Text style={styles.meta}>{t('GSTIN: {{gstin}}', { gstin: sup.gstin })}</Text> : null}
              <Text style={[styles.meta, { marginTop: 4 }]}>
                {t('Date: {{date}}', { date: formatDisplayDate(docData.date || docData.createdAt) })}
              </Text>
            </View>

            {kind === 'payment' ? (
              <View style={styles.paymentBox}>
                <Text style={styles.kicker}>{t('AMOUNT PAID')}</Text>
                <Text style={styles.payBig}>₹{formatIndianCurrency(docData.amount)}</Text>
                <Text style={styles.meta}>
                  {t('Method: {{method}}', { method: t(docData.method) })}
                  {docData.utr ? ` • ${t('Ref: {{ref}}', { ref: docData.utr })}` : ''}
                </Text>
                {docData.note ? <Text style={styles.meta}>{docData.note}</Text> : null}
                {(docData.allocations || []).map((a, idx) => (
                  <View key={idx} style={styles.lineRow}>
                    <Text style={styles.lineName}>{a.purchaseNumber}</Text>
                    <Text style={styles.lineAmt}>₹{formatIndianCurrency(a.amount)}</Text>
                  </View>
                ))}
              </View>
            ) : (
              <>
                <View style={styles.itemsWrap}>
                  {(docData.items || []).map((it, idx) => (
                    <View key={idx} style={styles.lineRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.lineName}>
                          {idx + 1}. {it.name}
                          {it.variantTitle ? ` (${it.variantTitle})` : ''}
                        </Text>
                        <Text style={styles.meta}>
                          {t('Qty {{qty}} × ₹{{price}} • GST {{gst}}%', {
                            qty: it.quantity,
                            price: formatIndianCurrency(it.price),
                            gst: it.gstRate || 0,
                          })}
                        </Text>
                      </View>
                      <Text style={styles.lineAmt}>₹{formatIndianCurrency(it.total)}</Text>
                    </View>
                  ))}
                </View>

                <View style={styles.totalsBox}>
                  <View style={styles.totalRow}>
                    <Text style={styles.meta}>{t('Taxable Value')}</Text>
                    <Text style={styles.meta}>₹{formatIndianCurrency(docData.subTotal)}</Text>
                  </View>
                  {Number(docData.cgst) > 0 && (
                    <View style={styles.totalRow}>
                      <Text style={styles.meta}>{t('CGST / SGST')}</Text>
                      <Text style={styles.meta}>
                        ₹{formatIndianCurrency(docData.cgst)} / ₹{formatIndianCurrency(docData.sgst)}
                      </Text>
                    </View>
                  )}
                  {Number(docData.igst) > 0 && (
                    <View style={styles.totalRow}>
                      <Text style={styles.meta}>{t('IGST')}</Text>
                      <Text style={styles.meta}>₹{formatIndianCurrency(docData.igst)}</Text>
                    </View>
                  )}
                  <View style={[styles.totalRow, { borderTopWidth: 1, borderTopColor: '#e4e4e7', paddingTop: 6, marginTop: 4 }]}>
                    <Text style={styles.grandLabel}>{t('Grand Total')}</Text>
                    <Text style={styles.grandLabel}>₹{formatIndianCurrency(docData.grandTotal)}</Text>
                  </View>
                  {kind === 'purchase' && (
                    <View style={styles.totalRow}>
                      <Text style={styles.meta}>
                        {t('Paid: ₹{{amount}}', { amount: formatIndianCurrency(docData.paidAmount) })}
                      </Text>
                      <Text style={[styles.meta, { color: '#e11d48', fontWeight: '700' }]}>
                        {t('Due: ₹{{amount}}', { amount: formatIndianCurrency(docData.dueAmount) })}
                      </Text>
                    </View>
                  )}
                </View>
              </>
            )}
            </View>
          </ResponsiveContainer>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  toolbar: {
    flexDirection: 'row',
    gap: 10,
    padding: 12,
    borderBottomWidth: 1,
  },
  body: { padding: 14 },
  sheet: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  sheetTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#e4e4e7',
    paddingBottom: 10,
  },
  kicker: { fontSize: 10, fontWeight: '700', color: '#71717a' },
  docNo: { fontSize: 17, fontWeight: '800', color: '#09090b', marginTop: 2 },
  storeName: { fontSize: 13, fontWeight: '700', color: '#09090b' },
  partyBox: {
    backgroundColor: '#fafafa',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e4e4e7',
  },
  partyName: { fontSize: 14, fontWeight: '700', color: '#09090b', marginTop: 2 },
  meta: { fontSize: 11.5, color: '#52525b', marginTop: 2 },
  paymentBox: {
    backgroundColor: '#ecfdf5',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#a7f3d0',
    gap: 4,
  },
  payBig: { fontSize: 22, fontWeight: '800', color: '#065f46' },
  itemsWrap: { gap: 8 },
  lineRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#f4f4f5',
    paddingBottom: 6,
    gap: 8,
  },
  lineName: { fontSize: 12.5, fontWeight: '700', color: '#18181b' },
  lineAmt: { fontSize: 12.5, fontWeight: '700', color: '#09090b' },
  totalsBox: {
    backgroundColor: '#fafafa',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e4e4e7',
    gap: 4,
  },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between' },
  grandLabel: { fontSize: 14, fontWeight: '800', color: '#09090b' },
});
