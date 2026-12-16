import React, { useEffect, useRef, useState } from 'react';
import {
  Image,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as Clipboard from 'expo-clipboard';
import { File, Paths } from 'expo-file-system';
import QRCode from 'react-native-qrcode-svg';
import { FinancialAccount, Invoice, Product, StoreSettings } from '../types';
import { useTheme } from '../context/ThemeContext';
import { useResponsive } from '../utils/responsive';
import { buildA4InvoiceHtml, buildReceiptHtml } from '../utils/receiptHtml';
import { resolveDefaultReceiptFormat, ReceiptFormat } from '../utils/a4InvoiceTemplate';
import { sanitizeCustomerName } from '../utils/invoiceAutomation';
import A4TaxInvoiceView from './A4TaxInvoiceView';
import {
  buildWhatsAppInvoiceMessage,
  cleanPhone,
  formatDateDDMMYYYY,
  formatTimeAMPM,
  openWhatsAppChat,
} from '../utils/whatsapp';
import {
  formatFullPrintedOn,
  formatIndianCurrency,
  getPlaceOfSupply,
  numberToIndianWords,
} from '../utils/formatters';
import { ModalHeader, ThemedButton } from './UIPrimitives';
import { useTranslation } from '../context/LanguageContext';
import { formatUnitPrintLines } from '../utils/unitTracking';

interface QrRefHandle {
  toDataURL?: (cb: (dataUrl: string) => void) => void;
}

export interface ThermalReceiptModalProps {
  visible: boolean;
  invoice: Invoice | null;
  settings: StoreSettings | null;
  financialAccounts?: FinancialAccount[];
  products?: Product[];
  onClose: () => void;
}

export default function ThermalReceiptModal({
  visible,
  invoice,
  settings,
  financialAccounts = [],
  products = [],
  onClose,
}: ThermalReceiptModalProps) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const r = useResponsive();
  const qrRef = useRef<QrRefHandle | null>(null);
  const [billFormat, setBillFormat] = useState<ReceiptFormat>(() =>
    resolveDefaultReceiptFormat(invoice)
  );
  const [busyAction, setBusyAction] = useState<'print' | 'pdf' | 'save' | 'wa' | null>(null);
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    setBillFormat(resolveDefaultReceiptFormat(invoice));
  }, [invoice?.id, invoice?._id, invoice?.invoiceNumber, invoice?.source, invoice?.printFormat]);

  if (!invoice) return null;

  const storeName = settings?.storeName || '';
  const is58mm = settings?.printerPaperWidth === '58mm';
  const items = invoice.items || [];
  const totalQty = items.reduce((s, it) => s + (Number(it.quantity) || 1), 0);
  const placeOfSupply = getPlaceOfSupply(settings?.gstin);
  const dateStr = formatDateDDMMYYYY(invoice.date);
  const timeStr = formatTimeAMPM(invoice.date);
  const printedOnStr = formatFullPrintedOn(invoice.date);
  const displayUpiId =
    settings?.upiVpa || (settings?.phone ? `${cleanPhone(settings.phone)}@upi` : '');

  const upiAmount =
    invoice.dueAmount && Number(invoice.dueAmount) > 0
      ? Number(invoice.dueAmount)
      : Number(invoice.grandTotal) || 0;
  const upiUri = displayUpiId
    ? `upi://pay?pa=${encodeURIComponent(displayUpiId)}&pn=${encodeURIComponent(
        storeName
      )}&am=${upiAmount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(
        `Inv ${invoice.invoiceNumber || ''}`
      )}`
    : '';

  const paidVal =
    invoice.dueAmount && Number(invoice.dueAmount) > 0
      ? Number(invoice.paidAmount) || 0
      : Number(invoice.grandTotal) || 0;
  const dueVal = Number(invoice.dueAmount) || 0;

  const extractQrDataUrl = (): Promise<string> => {
    return new Promise((resolve) => {
      if (invoice.isReturn || !qrRef.current?.toDataURL) {
        resolve('');
        return;
      }
      try {
        qrRef.current.toDataURL((base64: string) => {
          resolve(base64 ? `data:image/png;base64,${base64}` : '');
        });
      } catch {
        resolve('');
      }
    });
  };

  const buildActiveHtml = async () => {
    const qrDataUrl = await extractQrDataUrl();
    return billFormat === 'a4'
      ? buildA4InvoiceHtml(invoice, settings, qrDataUrl, financialAccounts, products)
      : buildReceiptHtml(invoice, settings, qrDataUrl);
  };

  const handlePrint = async () => {
    setBusyAction('print');
    setFeedback('');
    try {
      const html = await buildActiveHtml();
      await Print.printAsync({ html });
    } catch (err) {
      setFeedback((err as Error)?.message || t('Printing failed on this device.'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleSharePdf = async () => {
    setBusyAction('pdf');
    setFeedback('');
    try {
      const html = await buildActiveHtml();
      const messageText = buildWhatsAppInvoiceMessage(invoice, settings);
      await Clipboard.setStringAsync(messageText).catch(() => {});

      const { uri } = await Print.printToFileAsync({ html });
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(uri, {
          mimeType: 'application/pdf',
          dialogTitle: t('Share {{invoice}} PDF', { invoice: invoice.invoiceNumber || t('Invoice') }),
          UTI: 'com.adobe.pdf',
        });
        setFeedback(t('PDF shared & caption copied to clipboard.'));
      } else {
        setFeedback(t('PDF saved to {{uri}}', { uri }));
      }
    } catch (err) {
      setFeedback((err as Error)?.message || t('Failed to generate PDF.'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadPdf = async () => {
    setBusyAction('save');
    setFeedback('');
    try {
      const html = await buildActiveHtml();
      const safeName = `${String(invoice.invoiceNumber || 'Invoice').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;

      if (Platform.OS === 'web') {
        const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const w = window.open(url, '_blank');
        if (w) {
          w.onload = () => w.print();
        }
        setFeedback(t('Opened printable view for {{fileName}}', { fileName: safeName }));
        return;
      }

      const { uri } = await Print.printToFileAsync({ html });
      const dest = new File(Paths.document, safeName);
      const src = new File(uri);
      await src.copy(dest);
      setFeedback(t('Saved PDF: {{uri}}', { uri: dest.uri }));
    } catch (err) {
      setFeedback((err as Error)?.message || t('Could not save PDF.'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleWhatsAppText = async () => {
    setBusyAction('wa');
    setFeedback('');
    try {
      const messageText = buildWhatsAppInvoiceMessage(invoice, settings);
      await Clipboard.setStringAsync(messageText).catch(() => {});
      const opened = await openWhatsAppChat(invoice.customer?.phone, messageText);
      if (!opened) {
        setFeedback(t('WhatsApp link could not be opened. Receipt caption copied to clipboard.'));
      }
    } finally {
      setBusyAction(null);
    }
  };

  const sumItemsTotal = items.reduce(
    (acc, it) =>
      acc + (Number(it.total) > 0 ? Number(it.total) : Number(it.price) * (Number(it.quantity) || 1)),
    0
  );
  const hasTaxExclusive = items.some((it) => !it.isTaxInclusive && (Number(it.gstRate) || 0) > 0);
  const hasTaxBreakdown =
    hasTaxExclusive ||
    Math.abs(Number(invoice.grandTotal) - sumItemsTotal) > 0.05 ||
    Number(invoice.cgst) > 0 ||
    Number(invoice.sgst) > 0 ||
    Number(invoice.igst) > 0;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View
          style={[
            styles.sheet,
            r.modalCardStyle(billFormat === 'a4'),
            r.isTabletOrDesktop && { maxWidth: billFormat === 'a4' ? 820 : 460 },
            { backgroundColor: tokens.card, borderColor: tokens.border },
          ]}
        >
          <ModalHeader
            title={`${t(invoice.documentTitle || 'Invoice')} • ${invoice.invoiceNumber}`}
            subtitle={
              billFormat === 'a4'
                ? t('A4 Tax Invoice • PDF • WhatsApp Share')
                : t('Thermal Preview • PDF • WhatsApp Share')
            }
            onClose={onClose}
          />

          {/* Action Toolbar */}
          <View
            style={[
              styles.toolbar,
              { backgroundColor: tokens.cardSecondary, borderBottomColor: tokens.border },
            ]}
          >
            <View
              style={[
                styles.formatSwitch,
                { borderColor: tokens.border, backgroundColor: tokens.card },
              ]}
            >
              <TouchableOpacity
                onPress={() => setBillFormat('a4')}
                style={[
                  styles.formatOption,
                  billFormat === 'a4' && { backgroundColor: tokens.palette.accent },
                ]}
              >
                <Text
                  style={[
                    styles.formatOptionText,
                    { color: billFormat === 'a4' ? tokens.palette.accentFg : tokens.textSecondary },
                  ]}
                >
                  {t('A4')}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setBillFormat('thermal')}
                style={[
                  styles.formatOption,
                  billFormat === 'thermal' && { backgroundColor: tokens.palette.accent },
                ]}
              >
                <Text
                  style={[
                    styles.formatOptionText,
                    {
                      color:
                        billFormat === 'thermal' ? tokens.palette.accentFg : tokens.textSecondary,
                    },
                  ]}
                >
                  {t('Thermal')}
                </Text>
              </TouchableOpacity>
            </View>
            <ThemedButton
              title={t('WA Chat')}
              variant="emerald"
              icon="logo-whatsapp"
              compact
              loading={busyAction === 'wa'}
              onPress={handleWhatsAppText}
            />
            <ThemedButton
              title={t('Share PDF')}
              variant="primary"
              icon="share-outline"
              compact
              loading={busyAction === 'pdf'}
              onPress={handleSharePdf}
            />
            <ThemedButton
              title={t('PDF')}
              variant="secondary"
              icon="download-outline"
              compact
              loading={busyAction === 'save'}
              onPress={handleDownloadPdf}
            />
            <ThemedButton
              title={t('Print')}
              variant="secondary"
              icon="print-outline"
              compact
              loading={busyAction === 'print'}
              onPress={handlePrint}
            />
          </View>

          {feedback ? (
            <View
              style={[
                styles.feedbackBanner,
                { backgroundColor: tokens.blueBg, borderColor: tokens.blueBorder },
              ]}
            >
              <Text style={[styles.feedbackText, { color: tokens.blueText }]}>{feedback}</Text>
            </View>
          ) : null}

          {/* Printable Sheet Container (always white paper & black ink) */}
          <ScrollView
            style={{ maxHeight: 540 }}
            contentContainerStyle={styles.paperStage}
            showsVerticalScrollIndicator={false}
          >
            {billFormat === 'a4' ? (
              <A4TaxInvoiceView
                invoice={invoice}
                settings={settings}
                financialAccounts={financialAccounts}
                products={products}
                onQrRef={(c) => {
                  qrRef.current = c;
                }}
              />
            ) : (
            <View style={[styles.paper, is58mm && styles.paper58]}>
              {settings?.logoUrl ? (
                <View style={{ alignItems: 'center', marginBottom: 6 }}>
                  <Image
                    source={{ uri: settings.logoUrl }}
                    style={{ width: is58mm ? 74 : 96, height: is58mm ? 38 : 48, resizeMode: 'contain' }}
                  />
                </View>
              ) : null}
              {storeName ? (
                <Text style={[styles.storeTitle, is58mm && styles.storeTitle58]}>
                  {storeName.toUpperCase()}
                </Text>
              ) : null}
              <Text style={[styles.docBanner, is58mm && styles.docBanner58]}>
                {t(invoice.documentTitle || 'INVOICE').toUpperCase()}
              </Text>
              {settings?.address ? (
                <Text style={[styles.paperMeta, is58mm && styles.paperMeta58]}>{settings.address}</Text>
              ) : null}
              {settings?.gstin ? (
                <Text style={[styles.paperMeta, is58mm && styles.paperMeta58, styles.bold]}>
                  {t('GSTIN NO : {{gstin}}', { gstin: settings.gstin })}
                </Text>
              ) : null}
              {settings?.email ? (
                <Text style={[styles.paperMeta, is58mm && styles.paperMeta58]}>
                  {t('Email : {{email}}', { email: settings.email })}
                </Text>
              ) : null}
              {settings?.phone ? (
                <Text style={[styles.paperMeta, is58mm && styles.paperMeta58, styles.bold]}>
                  {t('Phone No : +91-{{phone}}', { phone: cleanPhone(settings.phone).slice(-10) })}
                </Text>
              ) : null}

              <View style={styles.dash} />

              {sanitizeCustomerName(invoice.customer?.name) ? (
                <Text style={[styles.kvText, is58mm && styles.kvText58]}>
                  {t('Name :')}{' '}
                  <Text style={styles.bold}>
                    {sanitizeCustomerName(invoice.customer?.name).toUpperCase()}
                  </Text>
                </Text>
              ) : null}
              <View style={styles.kvRow}>
                <Text style={[styles.kvText, is58mm && styles.kvText58, styles.bold]}>
                  {invoice.isReturn ? t('Return:') : t('Invoice:')}
                  {invoice.invoiceNumber}
                </Text>
                <Text style={[styles.kvText, is58mm && styles.kvText58]}>
                  {t('Date: {{date}}', { date: dateStr })}
                </Text>
              </View>
              <View style={styles.kvRow}>
                <Text style={[styles.kvText, is58mm && styles.kvText58]}>
                  {t('Mobile: {{mobile}}', {
                    mobile: invoice.customer?.phone
                      ? `+91-${cleanPhone(invoice.customer.phone).slice(-10)}`
                      : '-',
                  })}
                </Text>
                <Text style={[styles.kvText, is58mm && styles.kvText58]}>
                  {t('Time: {{time}}', { time: timeStr })}
                </Text>
              </View>

              <View style={styles.dash} />

              {/* Item Headers (6 columns matching Desktop) */}
              <View style={styles.tableHeader}>
                <Text style={[styles.th, is58mm && styles.th58, { flex: is58mm ? 0.4 : 0.45 }]}>#</Text>
                <Text style={[styles.th, is58mm && styles.th58, { flex: is58mm ? 2.1 : 2.3 }]}>{t('Item')}</Text>
                <Text style={[styles.th, is58mm && styles.th58, { flex: is58mm ? 0.65 : 0.75, textAlign: 'right' }]}>{t('Qty')}</Text>
                <Text style={[styles.th, is58mm && styles.th58, { flex: is58mm ? 1.0 : 1.05, textAlign: 'right' }]}>{t('MRP')}</Text>
                <Text style={[styles.th, is58mm && styles.th58, { flex: is58mm ? 0.85 : 0.95, textAlign: 'right' }]}>{t('Disc')}</Text>
                <Text style={[styles.th, is58mm && styles.th58, { flex: 1.2, textAlign: 'right' }]}>{t('Net')}</Text>
              </View>

              {items.map((item, idx) => {
                const origPrice =
                  Number(item.originalPrice) > 0 ? Number(item.originalPrice) : Number(item.price);
                const disc = origPrice > Number(item.price) ? origPrice - Number(item.price) : 0;
                const qtyNum = Number(item.quantity) || 1;
                const lineNet =
                  Number(item.total) > 0 ? Number(item.total) : Number(item.price) * qtyNum;
                const exclTaxAmt =
                  Number(item.taxAmount) || (lineNet * (Number(item.gstRate) || 0)) / 100;
                const itemName =
                  (item.name || '') +
                  (item.variantTitle && !item.name?.includes(item.variantTitle)
                    ? ` (${item.variantTitle})`
                    : '');
                const unitPrint = formatUnitPrintLines(item.unitSnapshots, item.trackingType);
                return (
                  <View key={`${idx}-${itemName}`} style={styles.itemBlock}>
                    <View style={styles.itemRow}>
                      <Text style={[styles.td, is58mm && styles.td58, { flex: is58mm ? 0.4 : 0.45 }]}>{idx + 1}</Text>
                      <Text style={[styles.td, is58mm && styles.td58, styles.bold, { flex: is58mm ? 2.1 : 2.3 }]}>
                        {itemName.toUpperCase()}
                      </Text>
                      <Text style={[styles.td, is58mm && styles.td58, { flex: is58mm ? 0.65 : 0.75, textAlign: 'right' }]}>{qtyNum}</Text>
                      <Text style={[styles.td, is58mm && styles.td58, { flex: is58mm ? 1.0 : 1.05, textAlign: 'right' }]}>
                        {origPrice.toFixed(0)}
                      </Text>
                      <Text style={[styles.td, is58mm && styles.td58, { flex: is58mm ? 0.85 : 0.95, textAlign: 'right' }]}>
                        {disc.toFixed(0)}
                      </Text>
                      <Text style={[styles.td, is58mm && styles.td58, styles.bold, { flex: 1.2, textAlign: 'right' }]}>
                        {lineNet.toFixed(2)}
                      </Text>
                    </View>
                    <View style={styles.kvRow}>
                      <Text style={[styles.itemSub, is58mm && styles.itemSub58]}>
                        {t('HSN: {{hsn}} • GST {{rate}}% ({{mode}})', {
                          hsn: item.hsnCode || '-',
                          rate: item.gstRate || 0,
                          mode: item.isTaxInclusive ? t('Inc') : t('Exc'),
                        })}
                      </Text>
                      {!item.isTaxInclusive && Number(item.gstRate) > 0 ? (
                        <Text style={[styles.itemSub, is58mm && styles.itemSub58, { color: '#1d4ed8', fontWeight: '700' }]}>
                          {t('+GST: ₹{{amount}}', { amount: exclTaxAmt.toFixed(2) })}
                        </Text>
                      ) : null}
                    </View>
                    {unitPrint ? (
                      <Text style={[styles.itemSub, is58mm && styles.itemSub58, { marginTop: 1 }]}>
                        {unitPrint}
                      </Text>
                    ) : null}
                  </View>
                );
              })}

              <View style={styles.dash} />

              {hasTaxBreakdown && (
                <>
                  <View style={styles.kvRow}>
                    <Text style={styles.kvText}>{t('TAXABLE VALUE')}</Text>
                    <Text style={styles.kvText}>
                      ₹{formatIndianCurrency(invoice.subTotal || sumItemsTotal)}
                    </Text>
                  </View>
                  {Number(invoice.igst) > 0 ? (
                    <View style={styles.kvRow}>
                      <Text style={styles.kvText}>{t('IGST')}</Text>
                      <Text style={styles.kvText}>₹{formatIndianCurrency(invoice.igst)}</Text>
                    </View>
                  ) : (
                    <>
                      <View style={styles.kvRow}>
                        <Text style={styles.kvText}>{t('CGST')}</Text>
                        <Text style={styles.kvText}>₹{formatIndianCurrency(invoice.cgst || 0)}</Text>
                      </View>
                      <View style={styles.kvRow}>
                        <Text style={styles.kvText}>{t('SGST')}</Text>
                        <Text style={styles.kvText}>₹{formatIndianCurrency(invoice.sgst || 0)}</Text>
                      </View>
                    </>
                  )}
                </>
              )}

              {Number(invoice.discount) > 0 && (
                <View style={styles.kvRow}>
                  <Text style={styles.kvText}>{t('DISCOUNT')}</Text>
                  <Text style={styles.kvText}>-₹{formatIndianCurrency(invoice.discount)}</Text>
                </View>
              )}

              {Number(invoice.shippingCharges) > 0 && (
                <View style={styles.kvRow}>
                  <Text style={styles.kvText}>{t('SHIPPING')}</Text>
                  <Text style={styles.kvText}>+₹{formatIndianCurrency(invoice.shippingCharges)}</Text>
                </View>
              )}

              <View style={styles.kvRow}>
                <Text style={[styles.kvText, styles.bold]}>
                  {invoice.isReturn ? t('REFUND TOTAL') : t('TOTAL')}
                </Text>
                <Text style={styles.grandTotalText}>
                  ₹{formatIndianCurrency(invoice.grandTotal)}
                </Text>
              </View>

              <View style={styles.kvRow}>
                <Text style={styles.kvText}>{t('ROUND OFF')}</Text>
                <Text style={styles.kvText}>0.00</Text>
              </View>

              {invoice.isReturn ? (
                <View style={styles.kvRow}>
                  <Text style={[styles.kvText, styles.bold]}>
                    {t('REFUND MODE ({{mode}})', { mode: t(invoice.refundMode || 'Cash') })}
                  </Text>
                  <Text style={[styles.kvText, styles.bold]}>
                    ₹{formatIndianCurrency(invoice.grandTotal)}
                  </Text>
                </View>
              ) : (
                <>
                  <View style={styles.kvRow}>
                    <Text style={[styles.kvText, styles.bold]}>
                      {t('BY {{mode}}', { mode: t(invoice.paymentMode || 'CASH').toUpperCase() })}
                    </Text>
                    <Text style={[styles.kvText, styles.bold]}>₹{formatIndianCurrency(paidVal)}</Text>
                  </View>
                  {dueVal > 0 && (
                    <View style={styles.kvRow}>
                      <Text style={[styles.kvText, { color: '#b91c1c', fontWeight: '700' }]}>
                        {t('BALANCE DUE (UDHAAR)')}
                      </Text>
                      <Text style={[styles.kvText, { color: '#b91c1c', fontWeight: '700' }]}>
                        ₹{formatIndianCurrency(dueVal)}
                      </Text>
                    </View>
                  )}
                </>
              )}

              <View style={styles.dash} />

              <Text style={[styles.kvText, styles.bold, { textAlign: 'center' }]}>
                {t('NO OF QTY : {{qty}}', { qty: totalQty % 1 === 0 ? totalQty : totalQty.toFixed(2) })}
              </Text>

              <View style={styles.dash} />

              <Text style={styles.words}>{numberToIndianWords(invoice.grandTotal)}</Text>
              <Text style={[styles.itemSub, { marginLeft: 0, marginTop: 2 }]}>
                {hasTaxExclusive
                  ? t('Prices exclude tax for applicable items • Place of Supply: {{place}}', { place: placeOfSupply })
                  : t('Prices are inclusive of all taxes • Place of Supply: {{place}}', { place: placeOfSupply })}
              </Text>

              {/* TAX SUMMARY Table Box matching Desktop */}
              <View style={{ marginTop: 8 }}>
                <Text style={[styles.kvText, styles.bold, { textAlign: 'center', marginBottom: 3 }]}>
                  {t('TAX SUMMARY')}
                </Text>
                <View style={styles.taxGridTable}>
                  <View style={[styles.taxGridRow, { borderBottomWidth: 1, borderColor: '#000' }]}>
                    <Text style={[styles.taxGridTh, styles.taxGridCellBorder]}>{t('TAXABLE')}</Text>
                    <Text style={[styles.taxGridTh, styles.taxGridCellBorder]}>{t('CGST')}</Text>
                    <Text style={[styles.taxGridTh, styles.taxGridCellBorder]}>{t('SGST')}</Text>
                    <Text style={[styles.taxGridTh, styles.taxGridCellBorder]}>{t('Cess')}</Text>
                    <Text style={styles.taxGridTh}>{t('IGST')}</Text>
                  </View>
                  <View style={styles.taxGridRow}>
                    <Text style={[styles.taxGridTd, styles.taxGridCellBorder]}>
                      {formatIndianCurrency(invoice.subTotal || 0)}
                    </Text>
                    <Text style={[styles.taxGridTd, styles.taxGridCellBorder]}>
                      {formatIndianCurrency(invoice.cgst || 0)}
                    </Text>
                    <Text style={[styles.taxGridTd, styles.taxGridCellBorder]}>
                      {formatIndianCurrency(invoice.sgst || 0)}
                    </Text>
                    <Text style={[styles.taxGridTd, styles.taxGridCellBorder]}>0.00</Text>
                    <Text style={styles.taxGridTd}>
                      {formatIndianCurrency(invoice.igst || 0)}
                    </Text>
                  </View>
                </View>
              </View>

              {invoice.customer?.address ? (
                <>
                  <View style={styles.dash} />
                  <Text style={[styles.kvText, styles.bold]}>{t('Customer Details')}</Text>
                  <Text style={styles.kvText}>
                    {t('Address: {{address}}', { address: invoice.customer.address })}
                  </Text>
                </>
              ) : null}

              <View style={styles.dash} />

              <Text style={[styles.kvText, styles.bold, { textAlign: 'center' }]}>{t('T & C')}</Text>
              <Text style={styles.footerThanks}>{t('Thank you for shopping with us!')}</Text>
              <Text style={[styles.footerPrint, { color: '#18181b' }]}>{t('For Home Delivery')}</Text>
              {settings?.phone ? (
                <Text style={[styles.footerThanks, { fontSize: 12.5, marginTop: 2 }]}>
                  {cleanPhone(settings.phone).slice(-10)}
                </Text>
              ) : null}

              {!invoice.isReturn && displayUpiId ? (
                <View style={styles.qrSection}>
                  <Text style={styles.qrHeading}>{t('SCAN & PAY VIA ANY UPI APP')}</Text>
                  <View style={styles.qrWrap}>
                    <QRCode
                      value={upiUri}
                      size={98}
                      backgroundColor="#ffffff"
                      color="#000000"
                      getRef={(ref) => {
                        qrRef.current = ref as QrRefHandle;
                      }}
                    />
                  </View>
                  <Text style={styles.qrUpi}>{t('UPI ID: {{upiId}}', { upiId: displayUpiId })}</Text>
                </View>
              ) : null}

              <View style={[styles.kvRow, { marginTop: 6 }]}>
                <Text style={styles.footerPrint}>
                  {t('Printed On: {{date}}', { date: printedOnStr })}
                </Text>
                <Text style={styles.footerPrint}>{t('E & O E.')}</Text>
              </View>
            </View>
            )}
          </ScrollView>

          <TouchableOpacity
            onPress={onClose}
            style={[styles.bottomClose, { borderTopColor: tokens.border }]}
          >
            <Text style={[styles.bottomCloseText, { color: tokens.textSecondary }]}>
              {t('Close Receipt')}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.62)',
    justifyContent: 'center',
    padding: 12,
  },
  sheet: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    maxHeight: '92%',
  },
  toolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    gap: 6,
  },
  formatSwitch: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 10,
    padding: 2,
  },
  formatOption: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  formatOptionText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  feedbackBanner: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  feedbackText: {
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  paperStage: {
    padding: 14,
    backgroundColor: '#e4e4e7',
    alignItems: 'center',
  },
  paper: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: '#ffffff',
    padding: 14,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#d4d4d8',
  },
  paper58: {
    maxWidth: 240,
    padding: 9,
  },
  storeTitle58: {
    fontSize: 14,
  },
  docBanner58: {
    fontSize: 9.5,
    paddingVertical: 1.5,
  },
  paperMeta58: {
    fontSize: 9,
  },
  kvText58: {
    fontSize: 9.5,
  },
  th58: {
    fontSize: 8.5,
  },
  td58: {
    fontSize: 8.5,
  },
  itemSub58: {
    fontSize: 8,
    marginLeft: 10,
  },
  storeTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#000000',
    textAlign: 'center',
  },
  paperMeta: {
    fontSize: 10.5,
    color: '#18181b',
    textAlign: 'center',
    marginTop: 1,
  },
  bold: {
    fontWeight: '700',
  },
  docBanner: {
    textAlign: 'center',
    fontSize: 11.5,
    fontWeight: '800',
    color: '#000',
    marginTop: 8,
    letterSpacing: 0.6,
  },
  dash: {
    borderBottomWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#27272a',
    marginVertical: 7,
  },
  kvRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginVertical: 1.5,
  },
  kvText: {
    fontSize: 10.5,
    color: '#000000',
    fontFamily: Platform.OS === 'web' ? "'Roboto', sans-serif" : undefined,
    fontVariant: ['tabular-nums'],
  },
  tableHeader: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderColor: '#000',
    paddingBottom: 3,
    marginBottom: 4,
  },
  th: {
    fontSize: 10,
    fontWeight: '800',
    color: '#000',
  },
  itemBlock: {
    marginBottom: 4,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  td: {
    fontSize: 10,
    color: '#000',
  },
  itemSub: {
    fontSize: 9,
    color: '#3f3f46',
    marginLeft: 14,
  },
  grandTotalText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#000',
  },
  gstBox: {
    marginTop: 4,
    paddingVertical: 3,
    paddingHorizontal: 5,
    backgroundColor: '#f4f4f5',
    borderRadius: 3,
  },
  words: {
    fontSize: 9.5,
    fontStyle: 'italic',
    color: '#18181b',
    marginTop: 4,
  },
  qrSection: {
    alignItems: 'center',
    marginVertical: 4,
    gap: 4,
  },
  qrHeading: {
    fontSize: 10,
    fontWeight: '800',
    color: '#000',
  },
  qrWrap: {
    padding: 5,
    borderWidth: 1,
    borderColor: '#d4d4d8',
    borderRadius: 4,
  },
  qrUpi: {
    fontSize: 10,
    fontWeight: '700',
    color: '#000',
  },
  footerThanks: {
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '700',
    color: '#000',
    marginTop: 6,
  },
  footerPrint: {
    textAlign: 'center',
    fontSize: 9,
    color: '#52525b',
    marginTop: 2,
  },
  bottomClose: {
    paddingVertical: 12,
    borderTopWidth: 1,
    alignItems: 'center',
  },
  bottomCloseText: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  taxGridTable: {
    borderWidth: 1,
    borderColor: '#000',
  },
  taxGridRow: {
    flexDirection: 'row',
  },
  taxGridCellBorder: {
    borderRightWidth: 1,
    borderColor: '#000',
  },
  taxGridTh: {
    flex: 1,
    textAlign: 'center',
    fontSize: 8.5,
    fontWeight: '800',
    color: '#000',
    paddingVertical: 3,
  },
  taxGridTd: {
    flex: 1,
    textAlign: 'center',
    fontSize: 8.5,
    color: '#000',
    paddingVertical: 3,
    fontFamily: Platform.OS === 'web' ? "'Roboto', sans-serif" : undefined,
    fontVariant: ['tabular-nums'],
  },
});
