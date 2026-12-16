/**
 * Shared Khata Ledger Statement & CSV Export Engine (Pure ESM, zero runtime dependencies)
 * Used across Web Client, Mobile parity mirrors, and Node Test Suite.
 */

import { formatDisplayDateIN } from './invoiceAutomation.js';
import {
  normalizeMultiFilter,
  parseLocalFilterDate,
  resolveFilterDateBounds
} from './filterUtils.js';

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function parseEntrySortTime(entry) {
  const rawDate = entry?.date || entry?.createdAt;
  if (!rawDate) return 0;
  const str = String(rawDate).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const dt = new Date(`${str}T12:00:00`);
    return Number.isNaN(dt.getTime()) ? 0 : dt.getTime();
  }
  const dt = new Date(str);
  return Number.isNaN(dt.getTime()) ? 0 : dt.getTime();
}

function parseEntryRangeDate(entry) {
  const rawDate = entry?.date || entry?.createdAt;
  if (!rawDate) return null;
  const str = String(rawDate).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return parseLocalFilterDate(str, false);
  }
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function escapeKhataCsvCell(value) {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

export function buildKhataCsvFilename(customerName = '', date = new Date()) {
  const safeName = String(customerName || '')
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'Customer';
  const dt = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const isoDate = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  return `Khata_Ledger_${safeName}_${isoDate}.csv`;
}

/**
 * Compute chronological running receivable balance on KhataEntry records.
 * DEBIT (Udhaar / Naame) increases balance (+), CREDIT (Payment / Jama / Return) decreases balance (-).
 */
export function computeKhataLedgerStatement({
  entries = [],
  range = 'all',
  customStartDate = '',
  customEndDate = '',
  typeFilter = [],
  search = '',
  now = new Date()
} = {}) {
  const chronological = [...(entries || [])].sort((a, b) => {
    const da = parseEntrySortTime(a);
    const db = parseEntrySortTime(b);
    if (da !== db) return da - db;
    const ca = new Date(a?.createdAt || 0).getTime() || 0;
    const cb = new Date(b?.createdAt || 0).getTime() || 0;
    return ca - cb;
  });

  const { start, end, label } = resolveFilterDateBounds(range, now, customStartDate, customEndDate);
  const activeTypes = normalizeMultiFilter(typeFilter).map((v) => v.toUpperCase());
  const q = String(search || '').trim().toLowerCase();

  let running = 0;
  let openingBalanceBeforeRange = 0;
  let periodDebit = 0;
  let periodCredit = 0;
  const rowsAsc = [];

  for (const entry of chronological) {
    const amt = round2(Math.abs(Number(entry?.amount) || 0));
    const entryType = String(entry?.type || '').toUpperCase() === 'CREDIT' ? 'CREDIT' : 'DEBIT';
    const isDebit = entryType === 'DEBIT';
    const delta = isDebit ? amt : -amt;
    const cmpDate = parseEntryRangeDate(entry);

    if ((start || end) && !cmpDate) {
      continue;
    }

    if (start && cmpDate && cmpDate < start) {
      running = round2(running + delta);
      openingBalanceBeforeRange = running;
      continue;
    }

    if (end && cmpDate && cmpDate > end) {
      continue;
    }

    running = round2(running + delta);
    if (isDebit) periodDebit = round2(periodDebit + amt);
    else periodCredit = round2(periodCredit + amt);

    if (activeTypes.length > 0 && !activeTypes.includes(entryType)) {
      continue;
    }

    if (q) {
      const note = String(entry?.note || '').toLowerCase();
      const ref = String(entry?.referenceInvoice || '').toLowerCase();
      if (!note.includes(q) && !ref.includes(q)) {
        continue;
      }
    }

    rowsAsc.push({
      ...entry,
      type: entryType,
      amount: amt,
      signedDelta: delta,
      runningBalance: running
    });
  }

  const rows = rowsAsc.reverse();
  return {
    rows,
    summary: {
      range,
      periodLabel: label,
      openingBalanceBeforeRange: round2(openingBalanceBeforeRange),
      totalDebit: periodDebit,
      totalCredit: periodCredit,
      closingBalance: round2(running),
      entryCount: rows.length
    }
  };
}

/**
 * Serialize Khata Ledger statement rows into UTF-8 BOM CSV text matching Supplier Ledger format.
 */
export function buildKhataLedgerCsv(rows = []) {
  const headers = [
    'Date',
    'Type',
    'Reference',
    'Particulars',
    'Udhaar / Debit (+)',
    'Payment / Credit (-)',
    'Running Balance'
  ];

  const lines = (rows || []).map((entry) => {
    const isDebit = String(entry?.type || '').toUpperCase() !== 'CREDIT';
    const amount = round2(Math.abs(Number(entry?.amount) || 0));
    const running = round2(entry?.runningBalance || 0);
    const defaultNote = isDebit ? 'Udhaar Diya (Naame)' : 'Payment Received (Jama)';
    return [
      formatDisplayDateIN(entry?.date || entry?.createdAt),
      isDebit ? 'Naame (Udhaar)' : 'Jama (Payment)',
      entry?.referenceInvoice || '',
      entry?.note || defaultNote,
      isDebit ? amount.toFixed(2) : '',
      !isDebit ? amount.toFixed(2) : '',
      running.toFixed(2)
    ]
      .map(escapeKhataCsvCell)
      .join(',');
  });

  return '\uFEFF' + [headers.map(escapeKhataCsvCell).join(','), ...lines].join('\n');
}

export const KHATA_PAYMENT_MODES = ['Cash', 'Bank Transfer', 'UPI', 'Card', 'Cheque'];

export function resolveKhataPaymentChannel(mode = 'Cash') {
  const m = String(mode || 'Cash').trim().toLowerCase();
  if (!m) return 'CASH';
  if (m.includes('upi')) return 'UPI';
  if (
    m.includes('bank') ||
    m.includes('card') ||
    m.includes('cheque') ||
    m.includes('neft') ||
    m.includes('rtgs') ||
    m.includes('imps')
  ) {
    return 'BANK';
  }
  return 'CASH';
}

export function resolveKhataAccountSelection(financialAccounts = [], mode = 'Cash') {
  const channel = resolveKhataPaymentChannel(mode);
  const activeSorted = (Array.isArray(financialAccounts) ? financialAccounts : [])
    .filter((acc) => String(acc?.status || 'ACTIVE').toUpperCase() !== 'INACTIVE')
    .sort((a, b) => Number(Boolean(b?.isDefault)) - Number(Boolean(a?.isDefault)));

  const accounts = activeSorted.filter(
    (acc) => String(acc?.accountType || '').toUpperCase() === channel
  );
  const defaultAccount = accounts.find((acc) => acc?.isDefault) || accounts[0] || null;
  const defaultAccountId = defaultAccount
    ? String(defaultAccount.id || defaultAccount._id || '')
    : '';

  return {
    channel,
    accounts,
    defaultAccount,
    defaultAccountId
  };
}

export function formatKhataAccountOptionLabel(acc, channel = 'BANK', primaryFallback = '') {
  if (!acc) return primaryFallback || '';
  if (channel === 'UPI') {
    const base = acc.name || acc.upiId || primaryFallback;
    const details = [
      acc.upiId && acc.upiId !== base ? acc.upiId : '',
      acc.upiProvider || ''
    ].filter(Boolean);
    return details.length ? `${base} (${details.join(' · ')})` : base;
  }
  if (channel === 'CASH') {
    return acc.name || primaryFallback || 'Cash Drawer';
  }
  const base = acc.name || acc.bankName || primaryFallback;
  const digits = String(acc.accountNumber || '').replace(/\s+/g, '');
  const maskedAcc = digits.length >= 4 ? `••••${digits.slice(-4)}` : digits;
  const details = [
    acc.bankName && acc.bankName !== base ? acc.bankName : '',
    maskedAcc
  ].filter(Boolean);
  return details.length ? `${base} (${details.join(' · ')})` : base;
}
