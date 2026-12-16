import { Linking } from 'react-native';
import { Invoice, StoreSettings } from '../types';

export function cleanPhone(phone?: string): string {
  return String(phone || '').replace(/[^0-9]/g, '');
}

/**
 * Normalize a phone number for wa.me links (defaults 10-digit Indian numbers to 91 prefix).
 */
export function formatWhatsAppPhone(phone?: string): string {
  const digits = cleanPhone(phone);
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  return digits;
}

function resolveValidDate(d?: string | number | Date): Date {
  const date = new Date(d || Date.now());
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

export function formatDateDDMMYYYY(d?: string | number | Date): string {
  const date = resolveValidDate(d);
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}

export function formatTimeAMPM(d?: string | number | Date): string {
  const date = resolveValidDate(d);
  return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
}

export function formatWhatsAppAmount(val?: number | string): string {
  const rounded = Math.round((Number(val) || 0) * 100) / 100;
  return Number.isInteger(rounded) ? rounded.toFixed(1) : String(rounded);
}

export function buildWhatsAppInvoiceMessage(invoice?: Partial<Invoice> | null, settings?: Partial<StoreSettings> | null): string {
  const rawCustomerName = String(invoice?.customer?.name || '').trim();
  const customerName =
    rawCustomerName && !/^walk[-\s]?in(\s+customer(\s*\(general\))?)?$/i.test(rawCustomerName)
      ? rawCustomerName
      : 'Customer';

  const storeName = String(settings?.storeName || '').trim();
  const storePhone = cleanPhone(settings?.phone).slice(-10);
  const dateStr = formatDateDDMMYYYY(invoice?.date);
  const timeStr = formatTimeAMPM(invoice?.date);
  const docId = invoice?.invoiceNumber || 'receipt';
  const totalAmount = formatWhatsAppAmount(invoice?.grandTotal);

  const atStore = storeName ? ` at ${storeName}` : '';
  let introLine: string;
  if (invoice?.isReturn) {
    introLine = `Hi ${customerName}, Your sales return${atStore} on ${dateStr} ${timeStr} is processed. Your Return id is ${docId} & your total refund amount is ${totalAmount}.`;
  } else {
    introLine = `Hi ${customerName}, Thank you for your purchase${atStore} on ${dateStr} ${timeStr}. Your Invoice id is ${docId} & your total amount is ${totalAmount}.`;
  }

  const regardsLines = [storeName, storePhone].filter(Boolean);
  const regardsBlock =
    regardsLines.length > 0
      ? `Regards\n${storeName && storePhone ? `${storeName},\n${storePhone}` : regardsLines[0]}`
      : '';

  return [introLine, 'We welcome you again.', regardsBlock].filter(Boolean).join('\n\n');
}

export function buildWhatsAppUrl(phone?: string, messageText?: string): string {
  const formattedPhone = formatWhatsAppPhone(phone);
  const encodedText = encodeURIComponent(messageText || '');
  return formattedPhone
    ? `https://wa.me/${formattedPhone}?text=${encodedText}`
    : `https://wa.me/?text=${encodedText}`;
}

export async function openWhatsAppChat(phone?: string, messageText?: string): Promise<boolean> {
  const url = buildWhatsAppUrl(phone, messageText);
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
}

export function buildWhatsAppRojgarMessage(
  worker?: { name?: string; balance?: number } | null,
  summary: { closingBalance?: number; totalCreditEarned?: number; totalDebitPaid?: number } = {},
  settings?: Partial<StoreSettings> | null
): string {
  const workerName = String(worker?.name || 'Worker').trim();
  const storeName = String(settings?.storeName || '').trim();
  const storePhone = cleanPhone(settings?.phone).slice(-10);
  const balance = Number(summary?.closingBalance ?? worker?.balance ?? 0);
  const absBal = Math.abs(balance).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const earned = Number(summary?.totalCreditEarned || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const paid = Number(summary?.totalDebitPaid || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const statusLine =
    balance > 0.01
      ? `Net Payable Due to You: ₹${absBal}`
      : balance < -0.01
        ? `Advance (Upad) Balance: ₹${absBal}`
        : 'Account Settled (₹0.00)';

  const regardsLines = [storeName, storePhone].filter(Boolean);
  const lines = [
    `Namaste ${workerName},`,
    `Your Rojgar / Salary Hisab${storeName ? ` at ${storeName}` : ''}:`,
    `Total Earned: ₹${earned}`,
    `Total Paid / Upad: ₹${paid}`,
    statusLine,
    ...(regardsLines.length > 0 ? ['', `Regards,\n${regardsLines.join('\n')}`] : []),
  ];

  return lines.join('\n');
}

export function buildWhatsAppKhataStatementMessage(
  customer?: { name?: string; balance?: number } | null,
  summary: {
    range?: string;
    periodLabel?: string;
    openingBalanceBeforeRange?: number;
    totalDebit?: number;
    totalCredit?: number;
    closingBalance?: number;
  } = {},
  settings?: Partial<StoreSettings> | null
): string {
  const customerName = String(customer?.name || 'Customer').trim();
  const storeName = String(settings?.storeName || '').trim();
  const storePhone = cleanPhone(settings?.phone).slice(-10);
  const upiVpa = String(settings?.upiVpa || '').trim();
  const balance = Number(customer?.balance ?? summary?.closingBalance ?? 0);
  const openingBeforeRange = Number(summary?.openingBalanceBeforeRange || 0);
  const totalDebit = Number(summary?.totalDebit || 0);
  const totalCredit = Number(summary?.totalCredit || 0);
  const hasPeriodFilter = Boolean(summary?.range && summary.range !== 'all' && summary?.periodLabel);

  const fmt = (n: number) => Math.abs(Number(n) || 0).toLocaleString('en-IN');

  const statusLine =
    balance > 0.01
      ? `Current Pending Balance: ₹${fmt(balance)}`
      : balance < -0.01
        ? `Current Advance Balance: ₹${fmt(balance)}`
        : 'Current Balance: ₹0 (Settled)';

  const regardsLines = [storeName, storePhone].filter(Boolean);
  const lines = [
    `Hello ${customerName},`,
    `Khata Account Statement Summary${storeName ? ` from ${storeName}` : ''}${hasPeriodFilter ? ` (${summary.periodLabel})` : ''}:`,
    ...(hasPeriodFilter && Math.abs(openingBeforeRange) > 0.01
      ? [`Opening Balance: ${openingBeforeRange < 0 ? '-' : ''}₹${fmt(openingBeforeRange)}`]
      : []),
    `Total Udhaar / Debit: ₹${fmt(totalDebit)}`,
    `Total Paid / Credit: ₹${fmt(totalCredit)}`,
    statusLine,
    ...(balance > 0.01 && upiVpa ? [`Pay via UPI: ${upiVpa}`] : []),
    ...(regardsLines.length > 0 ? [`Regards, ${regardsLines.join(' | ')}`] : []),
  ];

  return lines.join('\n');
}
