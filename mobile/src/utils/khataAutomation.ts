/**
 * Mobile Khata Ledger Statement & CSV Export Engine (TypeScript strict + Node 26 ESM safe)
 * Mirrors shared/khataAutomation.js identically for 100% web/mobile parity.
 */

import type { FinancialAccount, KhataEntry } from '../types';

export interface KhataStatementRow extends KhataEntry {
  type: 'DEBIT' | 'CREDIT';
  amount: number;
  signedDelta: number;
  runningBalance: number;
  createdAt?: string;
}

export interface KhataStatementSummary {
  range: string;
  periodLabel: string;
  openingBalanceBeforeRange: number;
  totalDebit: number;
  totalCredit: number;
  closingBalance: number;
  entryCount: number;
}

export interface KhataStatementResult {
  rows: KhataStatementRow[];
  summary: KhataStatementSummary;
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

function endOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
}

function parseLocalFilterDate(raw: unknown, asEndOfDay = false): Date | null {
  if (!raw) return null;
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    return asEndOfDay ? endOfDay(raw) : startOfDay(raw);
  }
  const str = String(raw).trim();
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (ymd) {
    const dt = new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
    if (Number.isNaN(dt.getTime())) return null;
    return asEndOfDay ? endOfDay(dt) : startOfDay(dt);
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

function resolveFilterDateBounds(
  range = 'all',
  now: Date = new Date(),
  customStartDate = '',
  customEndDate = ''
): { start: Date | null; end: Date | null; label: string } {
  if (range === 'today') {
    return { start: startOfDay(now), end: endOfDay(now), label: 'Today' };
  }
  if (range === 'yesterday') {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    return { start: startOfDay(y), end: endOfDay(y), label: 'Yesterday' };
  }
  if (range === '7days') {
    const s = new Date(now);
    s.setDate(s.getDate() - 6);
    return { start: startOfDay(s), end: endOfDay(now), label: 'Last 7 Days' };
  }
  if (range === 'this_month') {
    const s = new Date(now.getFullYear(), now.getMonth(), 1);
    return { start: startOfDay(s), end: endOfDay(now), label: 'This Month' };
  }
  if (range === 'last_month') {
    const s = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const e = new Date(now.getFullYear(), now.getMonth(), 0);
    return { start: startOfDay(s), end: endOfDay(e), label: 'Last Month' };
  }
  if (range === 'this_quarter') {
    const qStartMonth = Math.floor(now.getMonth() / 3) * 3;
    const s = new Date(now.getFullYear(), qStartMonth, 1);
    return { start: startOfDay(s), end: endOfDay(now), label: 'This Quarter' };
  }
  if (range === 'this_year') {
    const fyYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    const s = new Date(fyYear, 3, 1);
    return {
      start: startOfDay(s),
      end: endOfDay(now),
      label: `FY ${fyYear}-${String(fyYear + 1).slice(-2)}`,
    };
  }
  if (range === 'custom') {
    return {
      start: parseLocalFilterDate(customStartDate, false),
      end: parseLocalFilterDate(customEndDate, true),
      label: 'Custom Range',
    };
  }
  return { start: null, end: null, label: 'All Time' };
}

function normalizeMultiFilter(value: unknown): string[] {
  if (value === null || value === undefined) return [];
  const rawList = Array.isArray(value) ? value : [value];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of rawList) {
    if (item === null || item === undefined) continue;
    const s = String(item).trim();
    if (!s || s.toLowerCase() === 'all') continue;
    const raw = String(item);
    if (!seen.has(raw)) {
      seen.add(raw);
      out.push(raw);
    }
  }
  return out;
}

function formatDisplayDateIN(d?: Date | string | null): string {
  if (!d) return '-';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '-';
  const day = String(dt.getDate()).padStart(2, '0');
  const month = String(dt.getMonth() + 1).padStart(2, '0');
  const year = dt.getFullYear();
  return `${day}-${month}-${year}`;
}

function parseEntrySortTime(entry?: Partial<KhataEntry> & { createdAt?: string }): number {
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

function parseEntryRangeDate(entry?: Partial<KhataEntry> & { createdAt?: string }): Date | null {
  const rawDate = entry?.date || entry?.createdAt;
  if (!rawDate) return null;
  const str = String(rawDate).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return parseLocalFilterDate(str, false);
  }
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function escapeKhataCsvCell(value: unknown): string {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

export function buildKhataCsvFilename(customerName = '', date: Date = new Date()): string {
  const safeName =
    String(customerName || '')
      .trim()
      .replace(/[\\/:*?"<>|\s]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'Customer';
  const dt = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const isoDate = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`;
  return `Khata_Ledger_${safeName}_${isoDate}.csv`;
}

export function computeKhataLedgerStatement({
  entries = [],
  range = 'all',
  customStartDate = '',
  customEndDate = '',
  typeFilter = [],
  search = '',
  now = new Date(),
}: {
  entries?: Array<KhataEntry & { createdAt?: string }>;
  range?: string;
  customStartDate?: string;
  customEndDate?: string;
  typeFilter?: string | string[];
  search?: string;
  now?: Date;
} = {}): KhataStatementResult {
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
  const rowsAsc: KhataStatementRow[] = [];

  for (const entry of chronological) {
    const amt = round2(Math.abs(Number(entry?.amount) || 0));
    const entryType: 'DEBIT' | 'CREDIT' =
      String(entry?.type || '').toUpperCase() === 'CREDIT' ? 'CREDIT' : 'DEBIT';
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
      runningBalance: running,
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
      entryCount: rows.length,
    },
  };
}

export function buildKhataLedgerCsv(rows: KhataStatementRow[] = []): string {
  const headers = [
    'Date',
    'Type',
    'Reference',
    'Particulars',
    'Udhaar / Debit (+)',
    'Payment / Credit (-)',
    'Running Balance',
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
      running.toFixed(2),
    ]
      .map(escapeKhataCsvCell)
      .join(',');
  });

  return '\uFEFF' + [headers.map(escapeKhataCsvCell).join(','), ...lines].join('\n');
}

export const KHATA_PAYMENT_MODES = ['Cash', 'Bank Transfer', 'UPI', 'Card', 'Cheque'] as const;

export function resolveKhataPaymentChannel(mode = 'Cash'): 'CASH' | 'BANK' | 'UPI' {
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

export function resolveKhataAccountSelection(
  financialAccounts: Partial<FinancialAccount>[] = [],
  mode = 'Cash'
): {
  channel: 'CASH' | 'BANK' | 'UPI';
  accounts: Partial<FinancialAccount>[];
  defaultAccount: Partial<FinancialAccount> | null;
  defaultAccountId: string;
} {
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
    defaultAccountId,
  };
}

export function formatKhataAccountOptionLabel(
  acc: Partial<FinancialAccount> | null | undefined,
  channel: 'CASH' | 'BANK' | 'UPI' = 'BANK',
  primaryFallback = ''
): string {
  if (!acc) return primaryFallback || '';
  if (channel === 'UPI') {
    const base = acc.name || acc.upiId || primaryFallback;
    const details = [
      acc.upiId && acc.upiId !== base ? acc.upiId : '',
      acc.upiProvider || '',
    ].filter(Boolean);
    return details.length ? `${base} (${details.join(' · ')})` : String(base || '');
  }
  if (channel === 'CASH') {
    return String(acc.name || primaryFallback || 'Cash Drawer');
  }
  const base = acc.name || acc.bankName || primaryFallback;
  const digits = String(acc.accountNumber || '').replace(/\s+/g, '');
  const maskedAcc = digits.length >= 4 ? `••••${digits.slice(-4)}` : digits;
  const details = [
    acc.bankName && acc.bankName !== base ? acc.bankName : '',
    maskedAcc,
  ].filter(Boolean);
  return details.length ? `${base} (${details.join(' · ')})` : String(base || '');
}
