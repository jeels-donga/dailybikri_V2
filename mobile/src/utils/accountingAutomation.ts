/**
 * Mobile Double-Entry Accounting Management Engine (TypeScript strict + Node 26 ESM safe)
 * Mirrors shared/accountingAutomation.js identically for 100% web/server/mobile parity.
 */
import type {
  AccountNote,
  AccountType,
  CashBankTransaction,
  Expense,
  FinancialAccount,
  Invoice,
  JournalEntry,
  KhataEntry,
  LedgerAccount,
  Purchase,
  PurchasePayment,
  PurchaseReturn,
  SellReturn,
} from '../types';

export const ACCOUNT_TYPES: AccountType[] = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'];

function cleanCustomerName(name?: string | null): string {
  const clean = String(name || '').trim();
  return !clean || /^walk[-\s]?in(\s+customer(\s*\(general\))?)?$/i.test(clean) ? '' : clean;
}

export const DEFAULT_CHART_OF_ACCOUNTS: Array<{
  code: string;
  name: string;
  accountType: AccountType;
  subGroup: string;
  normalBalance: 'DEBIT' | 'CREDIT';
  isSystem: boolean;
}> = [
  // Assets (1xxx)
  { code: '1010', name: 'Cash in Hand', accountType: 'ASSET', subGroup: 'Current Assets', normalBalance: 'DEBIT', isSystem: true },
  { code: '1020', name: 'Bank Accounts', accountType: 'ASSET', subGroup: 'Current Assets', normalBalance: 'DEBIT', isSystem: true },
  { code: '1030', name: 'UPI Clearing / Wallets', accountType: 'ASSET', subGroup: 'Current Assets', normalBalance: 'DEBIT', isSystem: true },
  { code: '1100', name: 'Accounts Receivable (Debtors)', accountType: 'ASSET', subGroup: 'Current Assets', normalBalance: 'DEBIT', isSystem: true },
  { code: '1200', name: 'Inventory Stock Asset', accountType: 'ASSET', subGroup: 'Current Assets', normalBalance: 'DEBIT', isSystem: true },
  { code: '1300', name: 'Input GST Receivable (ITC)', accountType: 'ASSET', subGroup: 'Duties & Taxes', normalBalance: 'DEBIT', isSystem: true },
  { code: '1500', name: 'Store Fixtures & Equipment', accountType: 'ASSET', subGroup: 'Fixed Assets', normalBalance: 'DEBIT', isSystem: true },
  // Liabilities (2xxx)
  { code: '2010', name: 'Accounts Payable (Creditors)', accountType: 'LIABILITY', subGroup: 'Current Liabilities', normalBalance: 'CREDIT', isSystem: true },
  { code: '2100', name: 'Output GST Payable', accountType: 'LIABILITY', subGroup: 'Duties & Taxes', normalBalance: 'CREDIT', isSystem: true },
  { code: '2200', name: 'Accrued Expenses Payable', accountType: 'LIABILITY', subGroup: 'Current Liabilities', normalBalance: 'CREDIT', isSystem: true },
  { code: '2300', name: 'Loans & Borrowings', accountType: 'LIABILITY', subGroup: 'Non-Current Liabilities', normalBalance: 'CREDIT', isSystem: true },
  // Equity (3xxx)
  { code: '3010', name: 'Owner Capital', accountType: 'EQUITY', subGroup: 'Capital Account', normalBalance: 'CREDIT', isSystem: true },
  { code: '3020', name: 'Owner Drawings', accountType: 'EQUITY', subGroup: 'Capital Account', normalBalance: 'DEBIT', isSystem: true },
  { code: '3030', name: 'Opening Balance Equity', accountType: 'EQUITY', subGroup: 'Reserves & Surplus', normalBalance: 'CREDIT', isSystem: true },
  // Income (4xxx)
  { code: '4010', name: 'Sales Revenue', accountType: 'INCOME', subGroup: 'Direct Income', normalBalance: 'CREDIT', isSystem: true },
  { code: '4020', name: 'Sales Returns & Allowances', accountType: 'INCOME', subGroup: 'Direct Income', normalBalance: 'DEBIT', isSystem: true },
  { code: '4030', name: 'Shipping & Other Income', accountType: 'INCOME', subGroup: 'Indirect Income', normalBalance: 'CREDIT', isSystem: true },
  // Expenses (5xxx)
  { code: '5010', name: 'Purchases / Cost of Goods', accountType: 'EXPENSE', subGroup: 'Direct Expenses', normalBalance: 'DEBIT', isSystem: true },
  { code: '5020', name: 'Purchase Returns & Rebates', accountType: 'EXPENSE', subGroup: 'Direct Expenses', normalBalance: 'CREDIT', isSystem: true },
  { code: '5030', name: 'Operating & Admin Expenses', accountType: 'EXPENSE', subGroup: 'Indirect Expenses', normalBalance: 'DEBIT', isSystem: true },
  { code: '5040', name: 'Freight & Inward Shipping', accountType: 'EXPENSE', subGroup: 'Direct Expenses', normalBalance: 'DEBIT', isSystem: true },
];

export const ACCOUNT_NOTE_REASONS = [
  'Rate / Price Difference',
  'Goods Returned / Short Supply',
  'Damaged / Defective Stock',
  'GST Correction',
  'Trade Discount / Scheme Rebate',
  'Additional Freight / Packing Charge',
  'Post-Bill Adjustment',
];

function round2(n: number | string | undefined): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatAccountingIsoDate(d: string | number | Date): string {
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

function mapModeToBookChannel(mode = 'Cash'): 'CASH' | 'BANK' | 'UPI' | null {
  const m = String(mode || 'Cash').trim().toLowerCase();
  if (!m || m === 'udhaar' || m === 'credit' || m === 'adjust khata' || m === 'credit note' || m === 'adjust payable' || m === 'debit note') {
    return null;
  }
  if (m === 'cash' || m === 'petty cash' || m === 'cod') return 'CASH';
  if (m.includes('upi')) return 'UPI';
  if (m.includes('bank') || m.includes('card') || m.includes('cheque') || m.includes('neft') || m.includes('rtgs') || m.includes('imps')) {
    return 'BANK';
  }
  return 'CASH';
}

function getAccountingDateRangeBounds(
  range = 'all',
  now = new Date(),
  customStartDate = '',
  customEndDate = ''
) {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  const endOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

  if (range === 'today') return { start: startOfDay(now), end: endOfDay(now), label: 'Today' };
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
    return { start: startOfDay(s), end: endOfDay(now), label: `FY ${fyYear}-${String(fyYear + 1).slice(-2)}` };
  }
  if (range === 'custom') {
    const start = customStartDate ? startOfDay(new Date(customStartDate)) : null;
    const end = customEndDate ? endOfDay(new Date(customEndDate)) : null;
    return {
      start: start && !Number.isNaN(start.getTime()) ? start : null,
      end: end && !Number.isNaN(end.getTime()) ? end : null,
      label: 'Custom Range',
    };
  }
  return { start: null, end: null, label: 'All Time' };
}

function isWithinDateBounds(dateVal: string | undefined, start: Date | null, end: Date | null): boolean {
  if (!start && !end) return true;
  if (!dateVal) return false;
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return false;
  if (start && d < start) return false;
  if (end && d > end) return false;
  return true;
}

export function computeAccountNoteTotals({
  amount = 0,
  gstRate = 0,
  isTaxInclusive = false,
}: {
  amount?: number;
  gstRate?: number;
  isTaxInclusive?: boolean;
} = {}) {
  const raw = Math.max(0, round2(amount));
  const rate = Math.max(0, Math.min(100, Number(gstRate) || 0));
  let subTotal = raw;
  let taxAmount = 0;
  let totalAmount = raw;

  if (rate > 0 && raw > 0) {
    if (isTaxInclusive) {
      taxAmount = round2((raw * rate) / (100 + rate));
      subTotal = round2(raw - taxAmount);
      totalAmount = raw;
    } else {
      taxAmount = round2((raw * rate) / 100);
      subTotal = raw;
      totalAmount = round2(raw + taxAmount);
    }
  }
  return { subTotal, gstRate: rate, taxAmount, totalAmount };
}

export interface VoucherLine {
  accountId: string;
  accountCode: string;
  accountName: string;
  accountType: AccountType;
  debit: number;
  credit: number;
  description: string;
}

export interface AccountingVoucher {
  id: string;
  voucherNumber: string;
  source: string;
  date: string;
  narration: string;
  partyName: string;
  totalDebit: number;
  totalCredit: number;
  lines: VoucherLine[];
}

export function buildAccountingLedger({
  accounts = [],
  journalEntries = [],
  accountNotes = [],
  financialAccounts = [],
  cashBankTxns = [],
  invoices = [],
  sellReturns = [],
  purchases = [],
  purchaseReturns = [],
  purchasePayments = [],
  expenses = [],
  khataEntries = [],
}: {
  accounts?: Partial<LedgerAccount>[];
  journalEntries?: Partial<JournalEntry>[];
  accountNotes?: Partial<AccountNote>[];
  financialAccounts?: Partial<FinancialAccount>[];
  cashBankTxns?: Partial<CashBankTransaction>[];
  invoices?: Partial<Invoice>[];
  sellReturns?: Partial<SellReturn>[];
  purchases?: Partial<Purchase>[];
  purchaseReturns?: Partial<PurchaseReturn>[];
  purchasePayments?: Partial<PurchasePayment>[];
  expenses?: Partial<Expense>[];
  khataEntries?: Array<Partial<KhataEntry> & { partyName?: string }>;
} = {}) {
  const sourceAccs = accounts && accounts.length > 0 ? accounts : DEFAULT_CHART_OF_ACCOUNTS;
  const effectiveAccounts: LedgerAccount[] = sourceAccs.map((a: any) => ({
    ...a,
    id: String(a.id || a._id || a.code),
    code: String(a.code || ''),
    name: String(a.name || ''),
    accountType: (a.accountType || 'EXPENSE') as AccountType,
    subGroup: a.subGroup || 'General',
    normalBalance: a.normalBalance || (['ASSET', 'EXPENSE'].includes(a.accountType) ? 'DEBIT' : 'CREDIT'),
  }));

  const byCode = new Map<string, LedgerAccount>();
  const byId = new Map<string, LedgerAccount>();
  effectiveAccounts.forEach((a) => {
    byCode.set(a.code, a);
    byId.set(a.id, a);
  });

  const getAcc = (codeOrId: string): LedgerAccount => {
    const k = String(codeOrId || '');
    if (byCode.has(k)) return byCode.get(k)!;
    if (byId.has(k)) return byId.get(k)!;
    return {
      id: k || '9999',
      code: k || '9999',
      name: k || 'Suspense Account',
      accountType: 'EXPENSE',
      subGroup: 'Other',
      normalBalance: 'DEBIT',
    };
  };

  const mapChannelCode = (mode?: string) => {
    const ch = mapModeToBookChannel(mode);
    if (ch === 'UPI') return '1030';
    if (ch === 'BANK') return '1020';
    if (ch === 'CASH') return '1010';
    return null;
  };

  const vouchers: AccountingVoucher[] = [];

  const pushBalancedVoucher = ({
    id,
    voucherNumber,
    source,
    date,
    narration,
    partyName = '',
    lines = [],
  }: {
    id: string;
    voucherNumber?: string;
    source: string;
    date?: string;
    narration?: string;
    partyName?: string;
    lines: Array<{
      accountCode?: string;
      accountId?: string;
      code?: string;
      accountName?: string;
      accountType?: AccountType;
      debit?: number;
      credit?: number;
      description?: string;
    }>;
  }) => {
    const cleanLines: VoucherLine[] = lines
      .map((l) => {
        const acc = getAcc(l.accountCode || l.accountId || l.code || '');
        return {
          accountId: acc.id,
          accountCode: acc.code,
          accountName: l.accountName || acc.name,
          accountType: (l.accountType || acc.accountType) as AccountType,
          debit: round2(l.debit || 0),
          credit: round2(l.credit || 0),
          description: l.description || '',
        };
      })
      .filter((l) => l.debit > 0.001 || l.credit > 0.001);

    if (cleanLines.length === 0) return;

    const totalDr = round2(cleanLines.reduce((s, l) => s + l.debit, 0));
    const totalCr = round2(cleanLines.reduce((s, l) => s + l.credit, 0));
    const diff = round2(totalDr - totalCr);

    if (Math.abs(diff) > 0.009) {
      const target = cleanLines[cleanLines.length - 1];
      if (diff > 0) target.credit = round2(target.credit + diff);
      else target.debit = round2(target.debit + Math.abs(diff));
    }

    vouchers.push({
      id: String(id),
      voucherNumber: voucherNumber || String(id),
      source,
      date: date || '1970-01-01T00:00:00.000Z',
      narration: narration || '',
      partyName,
      totalDebit: round2(cleanLines.reduce((s, l) => s + l.debit, 0)),
      totalCredit: round2(cleanLines.reduce((s, l) => s + l.credit, 0)),
      lines: cleanLines,
    });
  };

  const financialById = new Map<string, Partial<FinancialAccount>>();
  (financialAccounts || []).forEach((fa) => {
    const fid = String(fa?.id || fa?._id || '');
    if (fid) financialById.set(fid, fa);
  });

  // 1. Chart of Accounts Opening Balances
  effectiveAccounts.forEach((a) => {
    const ob = round2(a.openingBalance || 0);
    if (Math.abs(ob) <= 0.001 || a.code === '3030') return;
    const isDebitNatural = a.normalBalance === 'DEBIT';
    const debitFirst = isDebitNatural ? ob > 0 : ob < 0;
    const absOb = Math.abs(ob);
    pushBalancedVoucher({
      id: `coa_open_${a.code}`,
      voucherNumber: `OB-${a.code}`,
      source: 'OPENING',
      date: a.createdAt || '1970-01-01T00:00:00.000Z',
      narration: `Opening Balance — ${a.name}`,
      lines: debitFirst
        ? [{ accountCode: a.code, debit: absOb }, { accountCode: '3030', credit: absOb }]
        : [{ accountCode: '3030', debit: absOb }, { accountCode: a.code, credit: absOb }],
    });
  });

  // 2. Financial Accounts Opening Balances
  (financialAccounts || []).forEach((fa) => {
    const ob = round2(fa.openingBalance || 0);
    if (Math.abs(ob) <= 0.001) return;
    const code = fa.accountType === 'BANK' ? '1020' : fa.accountType === 'UPI' ? '1030' : '1010';
    const absOb = Math.abs(ob);
    pushBalancedVoucher({
      id: `fa_open_${fa.id || fa._id || fa.name}`,
      voucherNumber: `OB-${fa.accountType || 'CASH'}`,
      source: 'OPENING',
      date: fa.createdAt || '1970-01-01T00:00:00.000Z',
      narration: `Opening Balance — ${fa.name}`,
      lines: ob > 0
        ? [{ accountCode: code, debit: absOb }, { accountCode: '3030', credit: absOb }]
        : [{ accountCode: '3030', debit: absOb }, { accountCode: code, credit: absOb }],
    });
  });

  // 3. Manual Double-Entry Journal Entries
  (journalEntries || []).forEach((je) => {
    if (je.status === 'VOID') return;
    pushBalancedVoucher({
      id: `je_${je.id || je._id || je.entryNumber}`,
      voucherNumber: je.entryNumber || 'JV',
      source: 'JOURNAL',
      date: je.date || je.createdAt,
      narration: je.narration || 'Journal Voucher',
      partyName: je.referenceNumber || '',
      lines: (je.lines || []).map((l) => ({
        accountCode: l.accountCode || l.accountId,
        accountName: l.accountName,
        debit: Number(l.debit) || 0,
        credit: Number(l.credit) || 0,
        description: l.description || '',
      })),
    });
  });

  // 4. Sales Invoices
  (invoices || []).forEach((inv: any) => {
    if (!inv || inv.status === 'DRAFT' || inv.status === 'QUOTATION') return;
    const grand = round2(inv.grandTotal);
    if (grand <= 0) return;

    const tax = round2(inv.taxTotal || (Number(inv.cgst) || 0) + (Number(inv.sgst) || 0) + (Number(inv.igst) || 0));
    const ship = round2(inv.shippingCharges || 0);
    const salesRev = round2(Math.max(0, grand - tax - ship));

    const lines: any[] = [];
    const payments = Array.isArray(inv.payments) && inv.payments.length > 0 ? inv.payments : null;
    let cashCollected = 0;

    if (payments) {
      payments.forEach((p: any) => {
        const amt = round2(p.amount);
        const code = mapChannelCode(p.method);
        if (code && amt > 0) {
          cashCollected = round2(cashCollected + amt);
          lines.push({ accountCode: code, debit: amt, description: `${p.method} receipt` });
        }
      });
    } else {
      const code = mapChannelCode(inv.paymentMode);
      const paidAmt = round2(inv.paidAmount ?? (code ? grand : 0));
      if (code && paidAmt > 0) {
        cashCollected = Math.min(grand, paidAmt);
        lines.push({ accountCode: code, debit: cashCollected, description: `${inv.paymentMode} receipt` });
      }
    }

    const receivable = round2(Math.max(0, grand - cashCollected));
    if (receivable > 0.009) lines.push({ accountCode: '1100', debit: receivable, description: 'Credit receivable' });
    if (salesRev > 0) lines.push({ accountCode: '4010', credit: salesRev, description: 'Sales value' });
    if (ship > 0) lines.push({ accountCode: '4030', credit: ship, description: 'Shipping recovered' });
    if (tax > 0) lines.push({ accountCode: '2100', credit: tax, description: 'Output GST' });

    pushBalancedVoucher({
      id: `inv_${inv.id || inv._id || inv.invoiceNumber}`,
      voucherNumber: inv.invoiceNumber,
      source: 'SALE',
      date: inv.date || inv.createdAt,
      narration: `Sales Invoice ${inv.invoiceNumber}`,
      partyName: cleanCustomerName(inv.customer?.name) || '-',
      lines,
    });
  });

  // 5. Sell Returns
  (sellReturns || []).forEach((ret: any) => {
    const grand = round2(ret.grandTotal);
    if (grand <= 0) return;
    const tax = round2(ret.taxTotal || (Number(ret.cgst) || 0) + (Number(ret.sgst) || 0) + (Number(ret.igst) || 0));
    const sub = round2(Math.max(0, grand - tax));
    const code = mapChannelCode(ret.refundMode) || '1100';

    const lines: any[] = [];
    if (sub > 0) lines.push({ accountCode: '4020', debit: sub, description: 'Sales return' });
    if (tax > 0) lines.push({ accountCode: '2100', debit: tax, description: 'Output GST reversal' });
    lines.push({ accountCode: code, credit: grand, description: ret.refundMode || 'Refund' });

    pushBalancedVoucher({
      id: `sret_${ret.id || ret._id || ret.returnNumber}`,
      voucherNumber: ret.returnNumber,
      source: 'SALE_RETURN',
      date: ret.date || ret.createdAt,
      narration: `Sales Return ${ret.returnNumber}`,
      partyName: ret.customer?.name || 'Customer',
      lines,
    });
  });

  // 6. Purchases
  (purchases || []).forEach((pur: any) => {
    if (!pur || pur.status === 'DRAFT') return;
    const grand = round2(pur.grandTotal);
    if (grand <= 0) return;
    const tax = round2(pur.taxTotal || (Number(pur.cgst) || 0) + (Number(pur.sgst) || 0) + (Number(pur.igst) || 0));
    const ship = round2(pur.shippingCharges || 0);
    const purBase = round2(Math.max(0, grand - tax - ship));

    const lines: any[] = [];
    if (purBase > 0) lines.push({ accountCode: '5010', debit: purBase, description: 'Goods purchased' });
    if (ship > 0) lines.push({ accountCode: '5040', debit: ship, description: 'Inward freight' });
    if (tax > 0) lines.push({ accountCode: '1300', debit: tax, description: 'Input GST ITC' });
    lines.push({ accountCode: '2010', credit: grand, description: 'Supplier payable' });

    pushBalancedVoucher({
      id: `pur_${pur.id || pur._id || pur.purchaseNumber}`,
      voucherNumber: pur.purchaseNumber,
      source: 'PURCHASE',
      date: pur.date || pur.createdAt,
      narration: `Purchase Bill ${pur.purchaseNumber}`,
      partyName: pur.supplier?.name || 'Supplier',
      lines,
    });
  });

  // 7. Purchase Payments
  (purchasePayments || []).forEach((pm: any) => {
    const amt = round2(pm.amount);
    if (amt <= 0) return;
    const matchedFa = pm.accountId ? financialById.get(String(pm.accountId)) : null;
    const code = matchedFa
      ? (matchedFa.accountType === 'BANK' ? '1020' : matchedFa.accountType === 'UPI' ? '1030' : '1010')
      : (mapChannelCode(pm.method) || '1010');
    pushBalancedVoucher({
      id: `ppay_${pm.id || pm._id || pm.paymentNumber}`,
      voucherNumber: pm.paymentNumber,
      source: 'PURCHASE_PAYMENT',
      date: pm.date || pm.createdAt,
      narration: `Supplier Payment ${pm.paymentNumber}`,
      partyName: pm.supplierName || 'Supplier',
      lines: [
        { accountCode: '2010', debit: amt, description: 'Payable settled' },
        { accountCode: code, credit: amt, description: pm.accountName || pm.method || 'Cash' },
      ],
    });
  });

  // 8. Purchase Returns
  (purchaseReturns || []).forEach((pret: any) => {
    const grand = round2(pret.grandTotal);
    if (grand <= 0) return;
    const tax = round2(pret.taxTotal || (Number(pret.cgst) || 0) + (Number(pret.sgst) || 0) + (Number(pret.igst) || 0));
    const sub = round2(Math.max(0, grand - tax));
    const code = mapChannelCode(pret.refundMode) || '2010';

    const lines: any[] = [{ accountCode: code, debit: grand, description: pret.refundMode || 'Payable adjusted' }];
    if (sub > 0) lines.push({ accountCode: '5020', credit: sub, description: 'Purchase return' });
    if (tax > 0) lines.push({ accountCode: '1300', credit: tax, description: 'Input ITC reversal' });

    pushBalancedVoucher({
      id: `pret_${pret.id || pret._id || pret.returnNumber}`,
      voucherNumber: pret.returnNumber,
      source: 'PURCHASE_RETURN',
      date: pret.date || pret.createdAt,
      narration: `Purchase Return ${pret.returnNumber}`,
      partyName: pret.supplier?.name || 'Supplier',
      lines,
    });
  });

  // 9. Store Expenses
  (expenses || []).forEach((exp: any) => {
    const total = round2(exp.totalAmount ?? exp.amount);
    if (total <= 0) return;
    const gst = round2(exp.gstAmount || 0);
    const base = round2(Math.max(0, total - gst));
    const paid = exp.paymentStatus === 'PENDING' ? 0 : round2(exp.paidAmount ?? total);
    const due = round2(Math.max(0, total - paid));

    const lines: any[] = [];
    if (base > 0) lines.push({ accountCode: '5030', debit: base, description: exp.categoryName || exp.title });
    if (gst > 0) lines.push({ accountCode: '1300', debit: gst, description: 'Expense Input GST' });
    if (paid > 0) {
      const code = mapChannelCode(exp.paymentMode || 'Cash') || '1010';
      lines.push({ accountCode: code, credit: paid, description: exp.paymentMode || 'Cash' });
    }
    if (due > 0.009) lines.push({ accountCode: '2200', credit: due, description: 'Expense payable' });

    pushBalancedVoucher({
      id: `exp_${exp.id || exp._id || exp.expenseNumber}`,
      voucherNumber: exp.expenseNumber,
      source: 'EXPENSE',
      date: exp.date || exp.createdAt,
      narration: `Expense: ${exp.title}`,
      partyName: exp.vendorName || exp.categoryName || '',
      lines,
    });
  });

  // 10. Manual Cash & Bank Transactions
  (cashBankTxns || []).forEach((tx) => {
    const amt = round2(tx.amount);
    if (amt <= 0) return;
    const t = tx.txnType;
    let lines: any[] = [];

    if (t === 'BANK_DEPOSIT') {
      lines = [
        { accountCode: '1020', debit: amt, description: `Deposit to ${tx.targetAccountName || 'Bank'}` },
        { accountCode: '1010', credit: amt, description: `From ${tx.accountName || 'Cash'}` },
      ];
    } else if (t === 'BANK_WITHDRAWAL') {
      lines = [
        { accountCode: '1010', debit: amt, description: `Withdrawn to ${tx.targetAccountName || 'Cash'}` },
        { accountCode: '1020', credit: amt, description: `From ${tx.accountName || 'Bank'}` },
      ];
    } else if (t === 'UPI_SETTLEMENT') {
      lines = [
        { accountCode: '1020', debit: amt, description: 'UPI settlement to Bank' },
        { accountCode: '1030', credit: amt, description: 'UPI wallet sweep' },
      ];
    } else if (t === 'TRANSFER') {
      lines = [
        { accountCode: '1020', debit: amt, description: `In to ${tx.targetAccountName || 'Bank'}` },
        { accountCode: '1020', credit: amt, description: `Out from ${tx.accountName || 'Bank'}` },
      ];
    } else if (t === 'CASH_IN') {
      const cashCode = mapChannelCode(tx.paymentMode || 'Cash') || '1010';
      const creditCode = /capital|float/i.test(tx.category || '') ? '3010' : '4030';
      lines = [
        { accountCode: cashCode, debit: amt, description: tx.category || 'Cash In' },
        { accountCode: creditCode, credit: amt, description: tx.category || 'Cash Receipt' },
      ];
    } else if (t === 'CASH_OUT') {
      const cashCode = mapChannelCode(tx.paymentMode || 'Cash') || '1010';
      const debitCode = /drawing/i.test(tx.category || '') ? '3020' : '5030';
      lines = [
        { accountCode: debitCode, debit: amt, description: tx.category || 'Cash Out' },
        { accountCode: cashCode, credit: amt, description: tx.category || 'Cash Payout' },
      ];
    } else {
      lines = [
        { accountCode: '1010', debit: amt },
        { accountCode: '3030', credit: amt },
      ];
    }

    pushBalancedVoucher({
      id: `cbt_${tx.id || tx._id || tx.entryNumber}`,
      voucherNumber: tx.entryNumber || 'CBT',
      source: 'CASH_BANK',
      date: tx.date || tx.createdAt,
      narration: tx.notes || tx.category || String(t),
      partyName: tx.partyName || tx.targetAccountName || '',
      lines,
    });
  });

  // 11. Debit Notes & Credit Notes
  (accountNotes || []).forEach((note: any) => {
    if (!note || note.status === 'CANCELLED') return;
    const totals = computeAccountNoteTotals({
      amount: note.subTotal ?? note.amount,
      gstRate: note.gstRate,
      isTaxInclusive: false,
    });
    const grand = round2(note.totalAmount || totals.totalAmount);
    if (grand <= 0) return;
    const tax = round2(note.taxAmount ?? totals.taxAmount);
    const sub = round2(Math.max(0, grand - tax));

    const isCreditNote = note.noteType === 'CREDIT_NOTE';
    const isSupplier = note.partyType === 'SUPPLIER';
    const partyCode = note.offsetAccountCode || (isSupplier ? '2010' : '1100');

    let lines: any[] = [];
    if (isCreditNote && !isSupplier) {
      if (sub > 0) lines.push({ accountCode: '4020', debit: sub, description: note.reason || 'Credit Note' });
      if (tax > 0) lines.push({ accountCode: '2100', debit: tax, description: 'GST reversal' });
      lines.push({ accountCode: partyCode, credit: grand, description: note.partyName || 'Customer credit' });
    } else if (isCreditNote && isSupplier) {
      if (sub > 0) lines.push({ accountCode: '5010', debit: sub, description: note.reason || 'Supplier credit' });
      if (tax > 0) lines.push({ accountCode: '1300', debit: tax, description: 'Input GST' });
      lines.push({ accountCode: partyCode, credit: grand, description: note.partyName || 'Supplier payable' });
    } else if (!isCreditNote && isSupplier) {
      lines.push({ accountCode: partyCode, debit: grand, description: note.partyName || 'Supplier debit note' });
      if (sub > 0) lines.push({ accountCode: '5020', credit: sub, description: note.reason || 'Debit Note' });
      if (tax > 0) lines.push({ accountCode: '1300', credit: tax, description: 'Input ITC reversal' });
    } else {
      lines.push({ accountCode: partyCode, debit: grand, description: note.partyName || 'Customer debit note' });
      if (sub > 0) lines.push({ accountCode: '4030', credit: sub, description: note.reason || 'Additional charge' });
      if (tax > 0) lines.push({ accountCode: '2100', credit: tax, description: 'Output GST' });
    }

    pushBalancedVoucher({
      id: `note_${note.id || note._id || note.noteNumber}`,
      voucherNumber: note.noteNumber,
      source: note.noteType,
      date: note.date || note.createdAt,
      narration: `${isCreditNote ? 'Credit Note' : 'Debit Note'} (${note.noteNumber}) — ${note.reason || ''}`,
      partyName: note.partyName || '',
      lines,
    });
  });

  // 12. Customer Khata Receipts (Dr Cash/Bank/UPI -> Cr 1100 Accounts Receivable)
  (khataEntries || []).forEach((entry, idx) => {
    if (!entry || String(entry.type || '').toUpperCase() !== 'CREDIT') return;
    if (entry.referenceInvoice) return;
    const rawMode = String(entry.paymentMode || '').trim();
    if (!rawMode) return;
    const amt = round2(entry.amount);
    if (amt <= 0) return;
    const matchedFa = entry.accountId ? financialById.get(String(entry.accountId)) : null;
    const code = matchedFa
      ? (matchedFa.accountType === 'BANK' ? '1020' : matchedFa.accountType === 'UPI' ? '1030' : '1010')
      : mapChannelCode(rawMode);
    if (!code) return;
    const entryId = String(entry.id || entry._id || `${entry.customerId || 'khata'}_${idx}`);
    const custName = cleanCustomerName(entry.customerName || entry.partyName) || 'Customer';
    pushBalancedVoucher({
      id: `khata_${entryId}`,
      voucherNumber: `KHT-${entryId.slice(-6).toUpperCase()}`,
      source: 'KHATA_PAYMENT',
      date: entry.date || entry.createdAt,
      narration: entry.note ? `Khata Payment — ${entry.note}` : `Khata Payment (${rawMode})`,
      partyName: custName,
      lines: [
        { accountCode: code, debit: amt, description: entry.accountName || rawMode },
        { accountCode: '1100', credit: amt, description: 'Customer Khata settlement' },
      ],
    });
  });

  vouchers.sort((a, b) => {
    const ta = new Date(a.date || 0).getTime();
    const tb = new Date(b.date || 0).getTime();
    if (ta !== tb) return ta - tb;
    if (a.source === 'OPENING' && b.source !== 'OPENING') return -1;
    if (b.source === 'OPENING' && a.source !== 'OPENING') return 1;
    return String(a.id).localeCompare(String(b.id));
  });

  return { accounts: effectiveAccounts, vouchers };
}

export function computeGeneralLedger({
  accounts = [],
  vouchers = [],
  accountCode = '1010',
  range = 'all',
  customStartDate = '',
  customEndDate = '',
  search = '',
  now = new Date(),
}: {
  accounts?: LedgerAccount[];
  vouchers?: AccountingVoucher[];
  accountCode?: string;
  range?: string;
  customStartDate?: string;
  customEndDate?: string;
  search?: string;
  now?: Date;
} = {}) {
  const fallback = DEFAULT_CHART_OF_ACCOUNTS[0];
  const targetAcc: LedgerAccount =
    accounts.find((a) => String(a.code) === String(accountCode) || String(a.id) === String(accountCode)) ||
    { ...fallback, id: fallback.code };
  const code = String(targetAcc.code);
  const isDebitNormal = targetAcc.normalBalance === 'DEBIT' || ['ASSET', 'EXPENSE'].includes(targetAcc.accountType);

  const { start, end, label: rangeLabel } = getAccountingDateRangeBounds(range, now, customStartDate, customEndDate);
  const q = String(search || '').trim().toLowerCase();

  let runningSigned = 0;
  let openingSignedBeforeRange = 0;
  let periodDebit = 0;
  let periodCredit = 0;
  const rowsAsc: Array<{
    id: string;
    voucherNumber: string;
    source: string;
    date: string;
    narration: string;
    partyName: string;
    debit: number;
    credit: number;
    runningBalance: number;
    balanceSide: 'Dr' | 'Cr';
  }> = [];

  for (const v of vouchers || []) {
    const matchingLines = (v.lines || []).filter((l) => String(l.accountCode) === code);
    if (matchingLines.length === 0) continue;

    const lineDr = round2(matchingLines.reduce((s, l) => s + (l.debit || 0), 0));
    const lineCr = round2(matchingLines.reduce((s, l) => s + (l.credit || 0), 0));
    const netDelta = isDebitNormal ? round2(lineDr - lineCr) : round2(lineCr - lineDr);

    const vDt = new Date(v.date || 0);
    if (start && !Number.isNaN(vDt.getTime()) && vDt < start) {
      runningSigned = round2(runningSigned + netDelta);
      openingSignedBeforeRange = runningSigned;
      continue;
    }
    if (end && !Number.isNaN(vDt.getTime()) && vDt > end) continue;

    runningSigned = round2(runningSigned + netDelta);
    periodDebit = round2(periodDebit + lineDr);
    periodCredit = round2(periodCredit + lineCr);

    if (q) {
      const hit =
        (v.voucherNumber || '').toLowerCase().includes(q) ||
        (v.narration || '').toLowerCase().includes(q) ||
        (v.partyName || '').toLowerCase().includes(q) ||
        (v.source || '').toLowerCase().includes(q);
      if (!hit) continue;
    }

    rowsAsc.push({
      id: `${v.id}_${code}`,
      voucherNumber: v.voucherNumber,
      source: v.source,
      date: v.date,
      narration: v.narration,
      partyName: v.partyName,
      debit: lineDr,
      credit: lineCr,
      runningBalance: runningSigned,
      balanceSide: runningSigned >= 0 ? (isDebitNormal ? 'Dr' : 'Cr') : (isDebitNormal ? 'Cr' : 'Dr'),
    });
  }

  return {
    account: targetAcc,
    rangeLabel,
    rows: rowsAsc.reverse(),
    summary: {
      openingBalance: round2(openingSignedBeforeRange),
      totalDebit: periodDebit,
      totalCredit: periodCredit,
      closingBalance: round2(runningSigned),
      balanceSide: (runningSigned >= 0 ? (isDebitNormal ? 'Dr' : 'Cr') : (isDebitNormal ? 'Cr' : 'Dr')) as 'Dr' | 'Cr',
      entryCount: rowsAsc.length,
    },
  };
}

export function computeTrialBalance({
  accounts = [],
  vouchers = [],
  range = 'all',
  customStartDate = '',
  customEndDate = '',
  now = new Date(),
}: {
  accounts?: LedgerAccount[];
  vouchers?: AccountingVoucher[];
  range?: string;
  customStartDate?: string;
  customEndDate?: string;
  now?: Date;
} = {}) {
  const { start, end, label: rangeLabel } = getAccountingDateRangeBounds(range, now, customStartDate, customEndDate);
  const map = new Map<string, any>();

  (accounts || []).forEach((a) => {
    map.set(String(a.code), {
      id: a.id || a.code,
      code: String(a.code),
      name: a.name,
      accountType: a.accountType,
      subGroup: a.subGroup || '',
      normalBalance: a.normalBalance || (['ASSET', 'EXPENSE'].includes(a.accountType) ? 'DEBIT' : 'CREDIT'),
      totalDebit: 0,
      totalCredit: 0,
      netDebit: 0,
      netCredit: 0,
    });
  });

  (vouchers || []).forEach((v) => {
    if ((start || end) && !isWithinDateBounds(v.date, start, end)) return;
    (v.lines || []).forEach((l) => {
      const code = String(l.accountCode);
      if (!map.has(code)) {
        map.set(code, {
          id: code,
          code,
          name: l.accountName || code,
          accountType: l.accountType || 'EXPENSE',
          subGroup: 'Other',
          normalBalance: 'DEBIT',
          totalDebit: 0,
          totalCredit: 0,
          netDebit: 0,
          netCredit: 0,
        });
      }
      const row = map.get(code);
      row.totalDebit = round2(row.totalDebit + (l.debit || 0));
      row.totalCredit = round2(row.totalCredit + (l.credit || 0));
    });
  });

  const rows = Array.from(map.values())
    .map((r) => {
      const diff = round2(r.totalDebit - r.totalCredit);
      return {
        ...r,
        netDebit: diff > 0 ? diff : 0,
        netCredit: diff < 0 ? Math.abs(diff) : 0,
      };
    })
    .filter((r) => r.totalDebit > 0.001 || r.totalCredit > 0.001)
    .sort((a, b) => a.code.localeCompare(b.code));

  const grandTotalDebit = round2(rows.reduce((s, r) => s + r.netDebit, 0));
  const grandTotalCredit = round2(rows.reduce((s, r) => s + r.netCredit, 0));
  const grossDebitTurnover = round2(rows.reduce((s, r) => s + r.totalDebit, 0));
  const grossCreditTurnover = round2(rows.reduce((s, r) => s + r.totalCredit, 0));
  const difference = round2(grandTotalDebit - grandTotalCredit);

  return {
    rangeLabel,
    rows,
    summary: {
      accountCount: rows.length,
      grandTotalDebit,
      grandTotalCredit,
      grossDebitTurnover,
      grossCreditTurnover,
      difference,
      isBalanced: Math.abs(difference) <= 0.05,
    },
  };
}

export function computeProfitAndLoss({
  accounts = [],
  vouchers = [],
  range = 'this_month',
  customStartDate = '',
  customEndDate = '',
  now = new Date(),
}: {
  accounts?: LedgerAccount[];
  vouchers?: AccountingVoucher[];
  range?: string;
  customStartDate?: string;
  customEndDate?: string;
  now?: Date;
} = {}) {
  const tb = computeTrialBalance({ accounts, vouchers, range, customStartDate, customEndDate, now });
  const incomeRows: any[] = [];
  const expenseRows: any[] = [];

  let salesRevenue = 0;
  let salesReturns = 0;
  let otherIncome = 0;
  let purchasesCost = 0;
  let purchaseReturns = 0;
  let directExpenses = 0;
  let indirectExpenses = 0;

  tb.rows.forEach((r) => {
    if (r.accountType === 'INCOME') {
      const net = round2(r.totalCredit - r.totalDebit);
      incomeRows.push({ ...r, amount: net });
      if (r.code === '4010') salesRevenue = round2(salesRevenue + net);
      else if (r.code === '4020') salesReturns = round2(salesReturns + Math.abs(net));
      else otherIncome = round2(otherIncome + net);
    } else if (r.accountType === 'EXPENSE') {
      const net = round2(r.totalDebit - r.totalCredit);
      expenseRows.push({ ...r, amount: net });
      if (r.code === '5010') purchasesCost = round2(purchasesCost + net);
      else if (r.code === '5020') purchaseReturns = round2(purchaseReturns + Math.abs(net));
      else if (r.subGroup === 'Direct Expenses' || r.code === '5040') directExpenses = round2(directExpenses + net);
      else indirectExpenses = round2(indirectExpenses + net);
    }
  });

  const netSales = round2(salesRevenue - salesReturns);
  const netPurchases = round2(purchasesCost - purchaseReturns);
  const totalDirectCost = round2(netPurchases + directExpenses);
  const grossProfit = round2(netSales - totalDirectCost);

  const totalIncome = round2(incomeRows.reduce((s, r) => s + r.amount, 0));
  const totalExpenses = round2(expenseRows.reduce((s, r) => s + r.amount, 0));
  const netProfit = round2(totalIncome - totalExpenses);
  const netMarginPct = netSales > 0 ? round2((netProfit / netSales) * 100) : 0;

  return {
    rangeLabel: tb.rangeLabel,
    incomeRows,
    expenseRows,
    summary: {
      salesRevenue,
      salesReturns,
      netSales,
      otherIncome,
      purchasesCost,
      purchaseReturns,
      netPurchases,
      directExpenses,
      totalDirectCost,
      grossProfit,
      indirectExpenses,
      totalIncome,
      totalExpenses,
      netProfit,
      netMarginPct,
    },
  };
}

export function computeBalanceSheet({
  accounts = [],
  vouchers = [],
  asOfDate = '',
  now = new Date(),
}: {
  accounts?: LedgerAccount[];
  vouchers?: AccountingVoucher[];
  asOfDate?: string;
  now?: Date;
} = {}) {
  const tb = computeTrialBalance({
    accounts,
    vouchers,
    range: asOfDate ? 'custom' : 'all',
    customEndDate: asOfDate || '',
    now,
  });
  const pnl = computeProfitAndLoss({
    accounts,
    vouchers,
    range: asOfDate ? 'custom' : 'all',
    customEndDate: asOfDate || '',
    now,
  });

  const assetRows: any[] = [];
  const liabilityRows: any[] = [];
  const equityRows: any[] = [];

  tb.rows.forEach((r) => {
    if (r.accountType === 'ASSET') {
      const bal = round2(r.totalDebit - r.totalCredit);
      assetRows.push({ ...r, balance: bal });
    } else if (r.accountType === 'LIABILITY') {
      const bal = round2(r.totalCredit - r.totalDebit);
      liabilityRows.push({ ...r, balance: bal });
    } else if (r.accountType === 'EQUITY') {
      const bal = round2(r.totalCredit - r.totalDebit);
      equityRows.push({ ...r, balance: bal });
    }
  });

  const totalAssets = round2(assetRows.reduce((s, r) => s + r.balance, 0));
  const totalLiabilities = round2(liabilityRows.reduce((s, r) => s + r.balance, 0));
  const totalEquityCapital = round2(equityRows.reduce((s, r) => s + r.balance, 0));
  const retainedNetProfit = round2(pnl.summary.netProfit);
  const totalLiabilitiesAndEquity = round2(totalLiabilities + totalEquityCapital + retainedNetProfit);
  const difference = round2(totalAssets - totalLiabilitiesAndEquity);

  return {
    asOfDate: asOfDate || formatAccountingIsoDate(now),
    assetRows,
    liabilityRows,
    equityRows,
    summary: {
      totalAssets,
      totalLiabilities,
      totalEquityCapital,
      retainedNetProfit,
      totalLiabilitiesAndEquity,
      difference,
      isBalanced: Math.abs(difference) <= 0.05,
    },
  };
}
