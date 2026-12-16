/**
 * Shared Invoice Automation Engine (Pure ESM, zero runtime dependencies)
 * Used across Backend API, Web Client, and Node Test Suite:
 * 1. Due Date, Overdue Aging & Auto-Reminder eligibility/templates
 * 2. Bank / UPI Settlement CSV/XLSX normalization & confidence matching
 * 3. Invoice Register & GSTR-1 (B2B, B2CS, HSN, CDNR) CA-ready aggregation
 * 4. Recurring Billing date advancement & MRR helpers
 */

const WALK_IN_CUSTOMER_PATTERN = /^walk[-\s]?in(\s+customer(\s*\(general\))?)?$/i;

export function sanitizeCustomerName(name) {
  const clean = String(name || '').trim();
  if (!clean || WALK_IN_CUSTOMER_PATTERN.test(clean)) return '';
  return clean;
}

export function isRegisteredCustomerId(customerId) {
  const clean = String(customerId || '').trim();
  return Boolean(clean && clean.toLowerCase() !== 'walk-in');
}

export const GST_STATE_MAP = {
  '01': '01-Jammu & Kashmir',
  '02': '02-Himachal Pradesh',
  '03': '03-Punjab',
  '04': '04-Chandigarh',
  '05': '05-Uttarakhand',
  '06': '06-Haryana',
  '07': '07-Delhi',
  '08': '08-Rajasthan',
  '09': '09-Uttar Pradesh',
  '10': '10-Bihar',
  '11': '11-Sikkim',
  '12': '12-Arunachal Pradesh',
  '13': '13-Nagaland',
  '14': '14-Manipur',
  '15': '15-Mizoram',
  '16': '16-Tripura',
  '17': '17-Meghalaya',
  '18': '18-Assam',
  '19': '19-West Bengal',
  '20': '20-Jharkhand',
  '21': '21-Odisha',
  '22': '22-Chhattisgarh',
  '23': '23-Madhya Pradesh',
  '24': '24-Gujarat',
  '26': '26-Dadra & Nagar Haveli and Daman & Diu',
  '27': '27-Maharashtra',
  '29': '29-Karnataka',
  '30': '30-Goa',
  '31': '31-Lakshadweep',
  '32': '32-Kerala',
  '33': '33-Tamil Nadu',
  '34': '34-Puducherry',
  '35': '35-Andaman & Nicobar Islands',
  '36': '36-Telangana',
  '37': '37-Andhra Pradesh',
  '38': '38-Ladakh'
};

export const PAYMENT_TERM_OPTIONS = [
  'Due on Receipt',
  'Net 7 Days',
  'Net 15 Days',
  'Net 30 Days',
  'Net 45 Days',
  'Net 60 Days',
  'Cash on Delivery'
];

export const RECURRING_FREQUENCIES = [
  { id: 'weekly', label: 'Weekly' },
  { id: 'biweekly', label: 'Bi-Weekly (14d)' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'quarterly', label: 'Quarterly (3m)' },
  { id: 'yearly', label: 'Yearly' }
];

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function toStartOfDay(d) {
  const dt = new Date(d);
  return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate(), 0, 0, 0, 0);
}

export function cleanDigits(val) {
  return String(val || '').replace(/[^0-9]/g, '');
}

export function formatIsoDate(d) {
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDisplayDateIN(d) {
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '-';
  const day = String(dt.getDate()).padStart(2, '0');
  const month = String(dt.getMonth() + 1).padStart(2, '0');
  const year = dt.getFullYear();
  return `${day}-${month}-${year}`;
}

// ============================================================
// 1. DUE DATE, OVERDUE AGING & AUTO-REMINDERS
// ============================================================

export function parsePaymentTermDays(paymentTerm = '') {
  const clean = String(paymentTerm || '').trim().toLowerCase();
  if (!clean || clean === 'due on receipt' || clean === 'immediate' || clean === 'cash on delivery' || clean === 'cod') {
    return 0;
  }
  const match = clean.match(/net\s*(\d+)/i) || clean.match(/(\d+)\s*day/i);
  if (match) {
    return Math.max(0, Math.min(365, Number(match[1]) || 0));
  }
  return 0;
}

export function computeDueDate(saleDate, paymentTerm = '', explicitDueDate = null) {
  if (explicitDueDate) {
    const parsedExplicit = new Date(
      String(explicitDueDate).includes('T') ? explicitDueDate : `${explicitDueDate}T23:59:59`
    );
    if (!Number.isNaN(parsedExplicit.getTime())) {
      return parsedExplicit;
    }
  }
  const base = saleDate ? new Date(saleDate) : new Date();
  const validBase = Number.isNaN(base.getTime()) ? new Date() : base;
  const termDays = parsePaymentTermDays(paymentTerm);
  const out = new Date(validBase);
  out.setDate(out.getDate() + termDays);
  return out;
}

export function computeInvoiceAging(invoice, now = new Date()) {
  const dueAmount = round2(Math.max(0, Number(invoice?.dueAmount) || 0));
  const dueDate = computeDueDate(
    invoice?.date || invoice?.createdAt,
    invoice?.paymentTerm || '',
    invoice?.dueDate || null
  );

  if (dueAmount <= 0.01) {
    return {
      isDue: false,
      isOverdue: false,
      daysOverdue: 0,
      dueAmount: 0,
      dueDate,
      dueDateIso: formatIsoDate(dueDate),
      bucket: 'Paid'
    };
  }

  const todayStart = toStartOfDay(now).getTime();
  const dueStart = toStartOfDay(dueDate).getTime();
  const diffDays = Math.floor((todayStart - dueStart) / 86400000);
  const daysOverdue = Math.max(0, diffDays);
  const isOverdue = diffDays > 0;

  let bucket = 'Current';
  if (daysOverdue >= 1 && daysOverdue <= 7) bucket = '1-7 Days';
  else if (daysOverdue >= 8 && daysOverdue <= 15) bucket = '8-15 Days';
  else if (daysOverdue >= 16 && daysOverdue <= 30) bucket = '16-30 Days';
  else if (daysOverdue > 30) bucket = '30+ Days';

  return {
    isDue: true,
    isOverdue,
    daysOverdue,
    dueAmount,
    dueDate,
    dueDateIso: formatIsoDate(dueDate),
    bucket
  };
}

export function computeAgingSummary(invoices = [], now = new Date()) {
  const summary = {
    totalDueCount: 0,
    totalDueAmount: 0,
    overdueCount: 0,
    overdueAmount: 0,
    buckets: {
      current: { label: 'Current', count: 0, amount: 0 },
      d1_7: { label: '1-7 Days', count: 0, amount: 0 },
      d8_15: { label: '8-15 Days', count: 0, amount: 0 },
      d16_30: { label: '16-30 Days', count: 0, amount: 0 },
      d30Plus: { label: '30+ Days', count: 0, amount: 0 }
    }
  };

  (invoices || []).forEach((inv) => {
    const aging = computeInvoiceAging(inv, now);
    if (!aging.isDue) return;

    summary.totalDueCount += 1;
    summary.totalDueAmount = round2(summary.totalDueAmount + aging.dueAmount);

    if (aging.isOverdue) {
      summary.overdueCount += 1;
      summary.overdueAmount = round2(summary.overdueAmount + aging.dueAmount);
    }

    if (aging.bucket === 'Current') {
      summary.buckets.current.count += 1;
      summary.buckets.current.amount = round2(summary.buckets.current.amount + aging.dueAmount);
    } else if (aging.bucket === '1-7 Days') {
      summary.buckets.d1_7.count += 1;
      summary.buckets.d1_7.amount = round2(summary.buckets.d1_7.amount + aging.dueAmount);
    } else if (aging.bucket === '8-15 Days') {
      summary.buckets.d8_15.count += 1;
      summary.buckets.d8_15.amount = round2(summary.buckets.d8_15.amount + aging.dueAmount);
    } else if (aging.bucket === '16-30 Days') {
      summary.buckets.d16_30.count += 1;
      summary.buckets.d16_30.amount = round2(summary.buckets.d16_30.amount + aging.dueAmount);
    } else if (aging.bucket === '30+ Days') {
      summary.buckets.d30Plus.count += 1;
      summary.buckets.d30Plus.amount = round2(summary.buckets.d30Plus.amount + aging.dueAmount);
    }
  });

  return summary;
}

export function isInvoiceEligibleForAutoReminder(invoice, settings = {}, now = new Date()) {
  if (settings?.autoReminderEnabled === false) return false;
  const aging = computeInvoiceAging(invoice, now);
  if (!aging.isDue || !aging.isOverdue) return false;

  const minDaysOverdue = Math.max(0, Number(settings?.autoReminderDaysAfterDue ?? 3));
  if (aging.daysOverdue < minDaysOverdue) return false;

  const cooldownDays = Math.max(1, Number(settings?.autoReminderCooldownDays ?? 7));
  if (invoice?.lastReminderAt) {
    const lastTs = new Date(invoice.lastReminderAt).getTime();
    if (!Number.isNaN(lastTs) && now.getTime() - lastTs < cooldownDays * 86400000) {
      return false;
    }
  }
  return true;
}

export function buildInvoiceReminderMessage(invoice, settings = {}, now = new Date()) {
  const aging = computeInvoiceAging(invoice, now);
  const storeName = String(settings?.storeName || '').trim();
  const customerName = String(invoice?.customer?.name || 'Customer').trim();
  const invoiceNo = invoice?.invoiceNumber || 'Invoice';
  const dueStr = aging.dueDateIso ? formatDisplayDateIN(aging.dueDate) : '-';
  const upiVpa = String(settings?.upiVpa || '').trim();
  const dueAmount = aging.dueAmount > 0 ? aging.dueAmount : round2(invoice?.grandTotal);

  const overdueClause = aging.isOverdue
    ? ` (overdue by ${aging.daysOverdue} day${aging.daysOverdue === 1 ? '' : 's'}, due on ${dueStr})`
    : ` (due on ${dueStr})`;

  const upiLink = upiVpa
    ? `upi://pay?pa=${encodeURIComponent(upiVpa)}&pn=${encodeURIComponent(storeName)}&am=${dueAmount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(invoiceNo)}`
    : '';

  const text = [
    `Namaste ${customerName} ji,`,
    `Payment reminder${storeName ? ` from *${storeName}*` : ''} for Invoice *${invoiceNo}*${overdueClause}.`,
    `Pending Amount: *₹${dueAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}*`,
    upiVpa ? `Pay via UPI ID: *${upiVpa}*` : '',
    upiLink ? `Quick UPI Link: ${upiLink}` : '',
    `Please quote *${invoiceNo}* in payment remarks for instant auto-reconciliation.`,
    `Thank you!`
  ]
    .filter(Boolean)
    .join('\n');

  const subjectBase = aging.isOverdue
    ? `Payment Reminder (${aging.daysOverdue}d overdue): ${invoiceNo} - ₹${dueAmount.toFixed(2)}`
    : `Payment Reminder: ${invoiceNo} - ₹${dueAmount.toFixed(2)}`;
  const subject = storeName ? `${subjectBase} | ${storeName}` : subjectBase;

  return {
    subject,
    text,
    upiVpa,
    upiLink,
    dueAmount,
    daysOverdue: aging.daysOverdue,
    dueDateIso: aging.dueDateIso
  };
}

// ============================================================
// 2. BANK / UPI SETTLEMENT PARSING & AUTO-RECONCILIATION
// ============================================================

function parseCurrencyVal(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const cleaned = String(raw || '')
    .replace(/[₹$,\s]/g, '')
    .replace(/(cr|dr)$/i, '')
    .trim();
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function parseFlexibleStatementDate(raw) {
  if (!raw && raw !== 0) return new Date();
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) return raw;
  // Excel serial date
  if (typeof raw === 'number' && raw > 25000 && raw < 80000) {
    const excelEpoch = new Date(Date.UTC(1899, 11, 30));
    const dt = new Date(excelEpoch.getTime() + raw * 86400000);
    if (!Number.isNaN(dt.getTime())) return dt;
  }
  const str = String(raw).trim();
  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})(?:\s+.*)?$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]) - 1;
    let year = Number(dmy[3]);
    if (year < 100) year += 2000;
    const dt = new Date(year, month, day, 12, 0, 0);
    if (!Number.isNaN(dt.getTime())) return dt;
  }
  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

function pickField(row, keys) {
  const rowEntries = Object.entries(row || {});
  for (const key of keys) {
    const exact = rowEntries.find(([k]) => k.trim().toLowerCase() === key);
    if (exact && exact[1] !== undefined && exact[1] !== null && String(exact[1]).trim() !== '') {
      return exact[1];
    }
  }
  for (const key of keys) {
    const fuzzy = rowEntries.find(([k]) => k.trim().toLowerCase().includes(key));
    if (fuzzy && fuzzy[1] !== undefined && fuzzy[1] !== null && String(fuzzy[1]).trim() !== '') {
      return fuzzy[1];
    }
  }
  return '';
}

export function parseBankStatementRows(rawRows = [], defaultSource = 'csv') {
  const validRows = [];
  const skippedRows = [];

  (rawRows || []).forEach((row, index) => {
    const rowNo = index + 1;
    const rawDate = pickField(row, ['txn date', 'transaction date', 'value date', 'date', 'settled at', 'created at']);
    const narration = String(
      pickField(row, ['narration', 'description', 'particulars', 'remarks', 'note', 'notes', 'details']) || ''
    ).trim();
    const utr = String(
      pickField(row, ['utr', 'rrn', 'ref no', 'reference', 'cheque/ref', 'transaction id', 'payment id', 'settlement id']) || ''
    ).trim();
    const payerName = String(
      pickField(row, ['payer name', 'payer', 'customer name', 'party', 'sender', 'remitter']) || ''
    ).trim();
    const payerPhone = cleanDigits(pickField(row, ['phone', 'mobile', 'contact'])).slice(-10);
    const upiId = String(pickField(row, ['upi id', 'vpa', 'payer vpa', 'upi']) || '').trim();
    const drCrRaw = String(pickField(row, ['dr/cr', 'type', 'txn type', 'cr/dr']) || '').trim().toUpperCase();

    const creditRaw = pickField(row, ['credit', 'credit amt', 'deposit', 'deposit amt', 'cr amount', 'settlement amount', 'amount']);
    const debitRaw = pickField(row, ['debit', 'debit amt', 'withdrawal', 'dr amount']);

    let amount = parseCurrencyVal(creditRaw);
    const debitAmt = parseCurrencyVal(debitRaw);

    if (drCrRaw === 'DR' || drCrRaw === 'DEBIT') {
      skippedRows.push({ rowNo, reason: 'Debit entry skipped', narration });
      return;
    }
    if (amount <= 0 && debitAmt > 0) {
      skippedRows.push({ rowNo, reason: 'Withdrawal / Debit entry skipped', narration });
      return;
    }
    if (amount <= 0) {
      skippedRows.push({ rowNo, reason: 'Non-positive or missing credit amount', narration });
      return;
    }

    const txnDate = parseFlexibleStatementDate(rawDate);
    const fallbackUtr =
      utr ||
      `AUTO-${formatIsoDate(txnDate).replace(/-/g, '')}-${Math.round(amount * 100)}-${rowNo}`;

    validRows.push({
      source: defaultSource,
      txnDate: txnDate.toISOString(),
      utr: fallbackUtr,
      hasExplicitRef: Boolean(utr),
      description: narration || (payerName ? `Payment from ${payerName}` : 'Bank / UPI Credit'),
      payerName,
      payerPhone,
      upiId,
      amount: round2(amount)
    });
  });

  return { validRows, skippedRows };
}

export function extractInvoiceTokens(text = '') {
  const raw = String(text || '');
  const tokens = new Set();
  // Match prefixes like INV-1001, INV/1001, BILL-42, #1001
  const prefixed = raw.matchAll(/\b([A-Z]{2,8}[-\/]\d{2,8})\b/gi);
  for (const m of prefixed) {
    tokens.add(m[1].toUpperCase().replace('/', '-'));
  }
  const hashed = raw.matchAll(/#(\d{2,8})\b/g);
  for (const m of hashed) {
    tokens.add(m[1]);
  }
  return Array.from(tokens);
}

export function scoreSettlementMatch(settlement, invoice, customerRecord = null) {
  const due = round2(Number(invoice?.dueAmount) || 0);
  const grandTotal = round2(Number(invoice?.grandTotal) || 0);
  const amount = round2(Number(settlement?.amount) || 0);

  if (due <= 0.01 || amount <= 0) {
    return { score: 0, reasons: [] };
  }

  let score = 0;
  const reasons = [];

  const invNo = String(invoice?.invoiceNumber || '').trim().toUpperCase();
  const invSuffix = invNo.includes('-') ? invNo.split('-').pop() : invNo;
  const searchCorpus = [
    settlement?.description,
    settlement?.utr,
    settlement?.payerName,
    settlement?.upiId
  ]
    .filter(Boolean)
    .join(' ')
    .toUpperCase();

  const extractedTokens = extractInvoiceTokens(searchCorpus);

  if (invNo && (searchCorpus.includes(invNo) || extractedTokens.includes(invNo))) {
    score += 60;
    reasons.push(`Invoice ${invNo} referenced`);
  } else if (invSuffix && invSuffix.length >= 3 && (extractedTokens.includes(invSuffix) || new RegExp(`\\b${invSuffix}\\b`).test(searchCorpus))) {
    score += 35;
    reasons.push(`Invoice #${invSuffix} token matched`);
  }

  // Amount match
  if (Math.abs(amount - due) <= 1) {
    score += 40;
    reasons.push('Exact due amount match');
  } else if (Math.abs(amount - grandTotal) <= 1) {
    score += 30;
    reasons.push('Exact invoice total match');
  } else if (amount < due && amount >= 1) {
    score += 10;
    reasons.push('Partial settlement fits due balance');
  } else if (amount > due + 1) {
    score -= 15;
  }

  // Customer identity match (name, phone, or UPI handle prefix)
  const custName = sanitizeCustomerName(invoice?.customer?.name || customerRecord?.name).toLowerCase();
  const custPhone = cleanDigits(invoice?.customer?.phone || customerRecord?.phone).slice(-10);
  const corpusLower = searchCorpus.toLowerCase();
  const settlementPhone = cleanDigits(settlement?.payerPhone).slice(-10);

  if (custPhone && custPhone.length === 10 && (settlementPhone === custPhone || corpusLower.includes(custPhone))) {
    score += 30;
    reasons.push('Customer phone matched');
  } else if (custName) {
    const words = custName.split(/\s+/).filter((w) => w.length >= 3);
    const matchedWords = words.filter((w) => corpusLower.includes(w));
    if (matchedWords.length > 0 && (matchedWords.length === words.length || matchedWords.some((w) => w.length >= 4))) {
      score += 25;
      reasons.push('Customer name matched');
    }
  }

  // Date proximity (settlement on or after invoice date, within 45 days)
  const txnTime = new Date(settlement?.txnDate || Date.now()).getTime();
  const invTime = new Date(invoice?.date || invoice?.createdAt || Date.now()).getTime();
  if (!Number.isNaN(txnTime) && !Number.isNaN(invTime)) {
    const diffDays = (txnTime - invTime) / 86400000;
    if (diffDays >= -1 && diffDays <= 45) {
      score += 10;
      reasons.push('Settlement date within 45d window');
    }
  }

  return {
    score: Math.max(0, Math.min(100, score)),
    reasons
  };
}

export function findBestInvoiceMatches(settlement, openInvoices = [], customersById = new Map()) {
  const candidates = [];

  (openInvoices || []).forEach((inv) => {
    if ((Number(inv?.dueAmount) || 0) <= 0.01) return;
    const custId = String(inv?.customer?.id || '');
    const custRec = custId && customersById instanceof Map ? customersById.get(custId) : null;
    const { score, reasons } = scoreSettlementMatch(settlement, inv, custRec);
    if (score > 0) {
      candidates.push({
        invoiceId: String(inv.id || inv._id || ''),
        invoiceNumber: inv.invoiceNumber,
        customerName: sanitizeCustomerName(inv.customer?.name) || '-',
        dueAmount: round2(inv.dueAmount),
        grandTotal: round2(inv.grandTotal),
        score,
        reasons
      });
    }
  });

  candidates.sort((a, b) => b.score - a.score || a.dueAmount - b.dueAmount);

  const best = candidates[0] || null;
  const secondBest = candidates[1] || null;

  let decision = 'UNMATCHED';
  if (best && best.score >= 75 && (!secondBest || best.score - secondBest.score >= 15)) {
    decision = 'AUTO_RECONCILE';
  } else if (best && best.score >= 40) {
    decision = 'SUGGESTED';
  }

  return {
    best,
    secondBest,
    candidates: candidates.slice(0, 5),
    decision
  };
}

// ============================================================
// 3. INVOICE REGISTER & GSTR-1 / CA-READY AGGREGATION
// ============================================================

export function isValidGstin(gstin = '') {
  const clean = String(gstin || '').trim().toUpperCase();
  return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/.test(clean);
}

export function resolvePlaceOfSupply(invoice, storeSettings = {}, customerRecord = null) {
  const buyerGstin = String(invoice?.customer?.gstin || customerRecord?.gstin || '').trim().toUpperCase();
  if (buyerGstin.length >= 2 && GST_STATE_MAP[buyerGstin.slice(0, 2)]) {
    return GST_STATE_MAP[buyerGstin.slice(0, 2)];
  }
  const storeGstin = String(storeSettings?.gstin || '').trim().toUpperCase();
  if (storeGstin.length >= 2 && GST_STATE_MAP[storeGstin.slice(0, 2)]) {
    return GST_STATE_MAP[storeGstin.slice(0, 2)];
  }
  return GST_STATE_MAP['24'];
}

function computeLineItemTaxDetails(item, discountRatio = 1, isInterState = false) {
  const qty = Number(item?.quantity) || 1;
  const price = Number(item?.price) || 0;
  const rawLine = price * qty;
  const itemDisc = Math.min(rawLine, Math.max(0, Number(item?.discount) || 0));
  const lineTotal = Math.max(0, rawLine - itemDisc);
  const gstRate = Math.max(0, Number(item?.gstRate) || 0);
  const isInclusive = item?.isTaxInclusive !== undefined ? Boolean(item.isTaxInclusive) : true;

  let rawTaxable = lineTotal;
  let rawTax = 0;
  if (gstRate > 0) {
    if (isInclusive) {
      rawTax = (lineTotal * gstRate) / (100 + gstRate);
      rawTaxable = lineTotal - rawTax;
    } else {
      rawTax = lineTotal * (gstRate / 100);
      rawTaxable = lineTotal;
    }
  }

  const taxableValue = round2(rawTaxable * discountRatio);
  const taxAmount = round2(rawTax * discountRatio);
  const cgst = isInterState ? 0 : round2(taxAmount / 2);
  const sgst = isInterState ? 0 : round2(taxAmount / 2);
  const igst = isInterState ? taxAmount : 0;

  return {
    gstRate,
    taxableValue,
    taxAmount,
    cgst,
    sgst,
    igst,
    lineTotalAfterDiscount: round2(taxableValue + taxAmount)
  };
}

export function computeGstr1Report({
  invoices = [],
  sellReturns = [],
  customers = [],
  settings = {}
}) {
  const customerMap = new Map();
  (customers || []).forEach((c) => {
    const cid = String(c.id || c._id || '');
    if (cid) customerMap.set(cid, c);
  });

  const invoiceByNumber = new Map();
  (invoices || []).forEach((inv) => {
    if (inv?.invoiceNumber) invoiceByNumber.set(String(inv.invoiceNumber), inv);
  });

  const registerRows = [];
  const b2bRows = [];
  const b2csMap = new Map();
  const hsnMap = new Map();
  const cdnrRows = [];

  let totalTaxableValue = 0;
  let totalCgst = 0;
  let totalSgst = 0;
  let totalIgst = 0;
  let totalTax = 0;
  let totalInvoiceValue = 0;
  let totalPaid = 0;
  let totalDue = 0;
  let b2bCount = 0;
  let b2cCount = 0;

  (invoices || []).forEach((inv) => {
    const custId = String(inv?.customer?.id || '');
    const custRec = customerMap.get(custId) || null;
    const buyerGstin = String(inv?.customer?.gstin || custRec?.gstin || '').trim().toUpperCase();
    const isB2B = Boolean(buyerGstin && buyerGstin.length >= 15);
    const placeOfSupply = resolvePlaceOfSupply(inv, settings, custRec);
    const isInterState = Number(inv?.igst) > 0;

    const taxable = round2(inv?.subTotal);
    const cgst = round2(inv?.cgst);
    const sgst = round2(inv?.sgst);
    const igst = round2(inv?.igst);
    const taxTotal = round2(inv?.taxTotal || cgst + sgst + igst);
    const grandTotal = round2(inv?.grandTotal);
    const paid = round2(inv?.paidAmount);
    const due = round2(inv?.dueAmount);

    if (isB2B) b2bCount += 1;
    else b2cCount += 1;

    totalTaxableValue = round2(totalTaxableValue + taxable);
    totalCgst = round2(totalCgst + cgst);
    totalSgst = round2(totalSgst + sgst);
    totalIgst = round2(totalIgst + igst);
    totalTax = round2(totalTax + taxTotal);
    totalInvoiceValue = round2(totalInvoiceValue + grandTotal);
    totalPaid = round2(totalPaid + paid);
    totalDue = round2(totalDue + due);

    const aging = computeInvoiceAging(inv);

    registerRows.push({
      id: String(inv.id || inv._id || ''),
      invoiceNumber: inv.invoiceNumber,
      date: inv.date || inv.createdAt,
      dateDisplay: formatDisplayDateIN(inv.date || inv.createdAt),
      dueDateDisplay: aging.dueDateIso ? formatDisplayDateIN(aging.dueDate) : '-',
      agingBucket: aging.bucket,
      daysOverdue: aging.daysOverdue,
      customerName: sanitizeCustomerName(inv.customer?.name) || '-',
      customerPhone: inv.customer?.phone || custRec?.phone || '',
      buyerGstin,
      supplyType: isB2B ? 'B2B' : 'B2C',
      placeOfSupply,
      taxMode: isInterState ? 'Inter-State' : 'Intra-State',
      taxableValue: taxable,
      cgst,
      sgst,
      igst,
      taxTotal,
      shippingCharges: round2(inv.shippingCharges),
      discount: round2(inv.discount),
      grandTotal,
      paidAmount: paid,
      dueAmount: due,
      paymentMode: inv.paymentMode || 'Cash',
      status: inv.status || 'COMPLETED'
    });

    // Compute rate-wise breakdown from line items
    const items = Array.isArray(inv?.items) ? inv.items : [];
    const grossSum = items.reduce((s, it) => {
      const raw = (Number(it.price) || 0) * (Number(it.quantity) || 1);
      const disc = Math.min(raw, Math.max(0, Number(it.discount) || 0));
      return s + Math.max(0, raw - disc);
    }, 0);
    const discAmt = Math.max(0, Number(inv?.discount) || 0);
    const discountRatio = grossSum > 0 && discAmt > 0 ? Math.max(0, (grossSum - discAmt) / grossSum) : 1;

    const rateSplitMap = new Map();
    items.forEach((it) => {
      const line = computeLineItemTaxDetails(it, discountRatio, isInterState);

      // Rate-wise bucket for B2B / B2CS
      const existingRate = rateSplitMap.get(line.gstRate) || {
        rate: line.gstRate,
        taxableValue: 0,
        cgst: 0,
        sgst: 0,
        igst: 0
      };
      existingRate.taxableValue = round2(existingRate.taxableValue + line.taxableValue);
      existingRate.cgst = round2(existingRate.cgst + line.cgst);
      existingRate.sgst = round2(existingRate.sgst + line.sgst);
      existingRate.igst = round2(existingRate.igst + line.igst);
      rateSplitMap.set(line.gstRate, existingRate);

      // HSN Aggregation (Section 12)
      const hsnCode = String(it?.hsnCode || '').trim() || 'UNSPECIFIED';
      const hsnKey = `${hsnCode}__${line.gstRate}`;
      const existingHsn = hsnMap.get(hsnKey) || {
        hsnCode,
        description: it?.name || 'Goods',
        uqc: 'PCS',
        gstRate: line.gstRate,
        totalQty: 0,
        totalValue: 0,
        taxableValue: 0,
        cgst: 0,
        sgst: 0,
        igst: 0
      };
      existingHsn.totalQty = round2(existingHsn.totalQty + (Number(it?.quantity) || 1));
      existingHsn.totalValue = round2(existingHsn.totalValue + line.lineTotalAfterDiscount);
      existingHsn.taxableValue = round2(existingHsn.taxableValue + line.taxableValue);
      existingHsn.cgst = round2(existingHsn.cgst + line.cgst);
      existingHsn.sgst = round2(existingHsn.sgst + line.sgst);
      existingHsn.igst = round2(existingHsn.igst + line.igst);
      hsnMap.set(hsnKey, existingHsn);
    });

    const rateBuckets = Array.from(rateSplitMap.values());
    if (isB2B) {
      rateBuckets.forEach((rb) => {
        b2bRows.push({
          gstin: buyerGstin,
          receiverName: inv.customer?.name || custRec?.name || '',
          invoiceNumber: inv.invoiceNumber,
          invoiceDate: formatDisplayDateIN(inv.date || inv.createdAt),
          invoiceValue: grandTotal,
          placeOfSupply,
          reverseCharge: 'N',
          invoiceType: 'Regular',
          rate: rb.rate,
          taxableValue: rb.taxableValue,
          igst: rb.igst,
          cgst: rb.cgst,
          sgst: rb.sgst,
          cess: 0
        });
      });
    } else {
      rateBuckets.forEach((rb) => {
        const key = `${placeOfSupply}__${rb.rate}`;
        const existing = b2csMap.get(key) || {
          type: 'OE',
          placeOfSupply,
          rate: rb.rate,
          taxableValue: 0,
          igst: 0,
          cgst: 0,
          sgst: 0,
          cess: 0,
          invoiceCount: 0
        };
        existing.taxableValue = round2(existing.taxableValue + rb.taxableValue);
        existing.igst = round2(existing.igst + rb.igst);
        existing.cgst = round2(existing.cgst + rb.cgst);
        existing.sgst = round2(existing.sgst + rb.sgst);
        existing.invoiceCount += 1;
        b2csMap.set(key, existing);
      });
    }
  });

  // Credit Notes / Sales Returns (CDNR)
  let totalCreditNoteValue = 0;
  let totalCreditTax = 0;
  (sellReturns || []).forEach((ret) => {
    const custId = String(ret?.customer?.id || '');
    const custRec = customerMap.get(custId) || null;
    const origInv = invoiceByNumber.get(String(ret?.originalInvoiceNumber || '')) || null;
    const buyerGstin = String(
      ret?.customer?.gstin || origInv?.customer?.gstin || custRec?.gstin || ''
    )
      .trim()
      .toUpperCase();
    const placeOfSupply = resolvePlaceOfSupply(origInv || ret, settings, custRec);
    const val = round2(ret?.grandTotal);
    const retTax = round2(ret?.taxTotal || (Number(ret?.cgst) || 0) + (Number(ret?.sgst) || 0) + (Number(ret?.igst) || 0));

    totalCreditNoteValue = round2(totalCreditNoteValue + val);
    totalCreditTax = round2(totalCreditTax + retTax);

    cdnrRows.push({
      returnNumber: ret.returnNumber,
      returnDate: formatDisplayDateIN(ret.date || ret.createdAt),
      originalInvoiceNumber: ret.originalInvoiceNumber || '-',
      originalInvoiceDate: ret.invoiceDate ? formatDisplayDateIN(ret.invoiceDate) : '-',
      customerName: sanitizeCustomerName(ret.customer?.name) || '-',
      buyerGstin,
      supplyType: buyerGstin.length >= 15 ? 'CDNR (B2B)' : 'CDNUR (B2C)',
      placeOfSupply,
      taxableValue: round2(ret.subTotal),
      cgst: round2(ret.cgst),
      sgst: round2(ret.sgst),
      igst: round2(ret.igst),
      noteValue: val,
      reason: ret.reason || ''
    });
  });

  const b2csRows = Array.from(b2csMap.values()).sort(
    (a, b) => a.placeOfSupply.localeCompare(b.placeOfSupply) || a.rate - b.rate
  );
  const hsnRows = Array.from(hsnMap.values()).sort(
    (a, b) => a.hsnCode.localeCompare(b.hsnCode) || a.gstRate - b.gstRate
  );

  // Build standard GSTR-1 JSON skeleton
  const now = new Date();
  const fp = `${String(now.getMonth() + 1).padStart(2, '0')}${now.getFullYear()}`;

  const b2bGroupedMap = new Map();
  b2bRows.forEach((row) => {
    const ctin = row.gstin;
    if (!b2bGroupedMap.has(ctin)) b2bGroupedMap.set(ctin, new Map());
    const invMap = b2bGroupedMap.get(ctin);
    if (!invMap.has(row.invoiceNumber)) {
      invMap.set(row.invoiceNumber, {
        inum: row.invoiceNumber,
        idt: row.invoiceDate,
        val: row.invoiceValue,
        pos: row.placeOfSupply.slice(0, 2),
        rchrg: 'N',
        inv_typ: 'R',
        itms: []
      });
    }
    invMap.get(row.invoiceNumber).itms.push({
      num: invMap.get(row.invoiceNumber).itms.length + 1,
      itm_det: {
        rt: row.rate,
        txval: row.taxableValue,
        iamt: row.igst,
        camt: row.cgst,
        samt: row.sgst,
        csamt: 0
      }
    });
  });

  const gstr1Json = {
    gstin: String(settings?.gstin || '').trim().toUpperCase(),
    fp,
    b2b: Array.from(b2bGroupedMap.entries()).map(([ctin, invMap]) => ({
      ctin,
      inv: Array.from(invMap.values())
    })),
    b2cs: b2csRows.map((r) => ({
      sply_ty: r.igst > 0 ? 'INTER' : 'INTRA',
      pos: r.placeOfSupply.slice(0, 2),
      typ: r.type,
      rt: r.rate,
      txval: r.taxableValue,
      iamt: r.igst,
      camt: r.cgst,
      samt: r.sgst,
      csamt: 0
    })),
    hsn: {
      data: hsnRows.map((h, i) => ({
        num: i + 1,
        hsn_sc: h.hsnCode,
        desc: h.description,
        uqc: h.uqc,
        qty: h.totalQty,
        val: h.totalValue,
        txval: h.taxableValue,
        iamt: h.igst,
        camt: h.cgst,
        samt: h.sgst,
        rt: h.gstRate
      }))
    },
    cdnr: cdnrRows
  };

  return {
    registerRows,
    b2bRows,
    b2csRows,
    hsnRows,
    cdnrRows,
    gstr1Json,
    summary: {
      totalInvoices: registerRows.length,
      b2bCount,
      b2cCount,
      totalTaxableValue,
      totalCgst,
      totalSgst,
      totalIgst,
      totalTax,
      totalInvoiceValue,
      totalPaid,
      totalDue,
      returnsCount: cdnrRows.length,
      totalCreditNoteValue,
      totalCreditTax,
      netTaxPayable: round2(Math.max(0, totalTax - totalCreditTax))
    }
  };
}

// ============================================================
// 4. RECURRING INVOICE SCHEDULE HELPERS
// ============================================================

export function advanceRecurringDate(dateInput, frequency = 'monthly', intervalCount = 1) {
  const base = dateInput ? new Date(dateInput) : new Date();
  const valid = Number.isNaN(base.getTime()) ? new Date() : new Date(base);
  const count = Math.max(1, Number(intervalCount) || 1);
  const freq = String(frequency || 'monthly').toLowerCase();

  if (freq === 'weekly') {
    valid.setDate(valid.getDate() + 7 * count);
    return valid;
  }
  if (freq === 'biweekly') {
    valid.setDate(valid.getDate() + 14 * count);
    return valid;
  }
  if (freq === 'quarterly' || freq === 'monthly' || freq === 'yearly') {
    const monthsToAdd = freq === 'yearly' ? 12 * count : freq === 'quarterly' ? 3 * count : count;
    const origDay = valid.getDate();
    valid.setDate(1);
    valid.setMonth(valid.getMonth() + monthsToAdd);
    const maxDay = new Date(valid.getFullYear(), valid.getMonth() + 1, 0).getDate();
    valid.setDate(Math.min(origDay, maxDay));
    return valid;
  }
  valid.setMonth(valid.getMonth() + count);
  return valid;
}

export function estimateMonthlyRecurringRevenue(schedules = []) {
  let mrr = 0;
  let activeCount = 0;
  let dueNowCount = 0;
  const nowTs = Date.now();

  (schedules || []).forEach((s) => {
    if (s?.status !== 'ACTIVE') return;
    activeCount += 1;
    const nextTs = new Date(s?.nextRunDate || 0).getTime();
    if (!Number.isNaN(nextTs) && nextTs <= nowTs) {
      dueNowCount += 1;
    }
    const amt = Number(s?.grandTotal) || 0;
    const interval = Math.max(1, Number(s?.intervalCount) || 1);
    const freq = String(s?.frequency || 'monthly').toLowerCase();
    if (freq === 'weekly') mrr += (amt * 4.333) / interval;
    else if (freq === 'biweekly') mrr += (amt * 2.167) / interval;
    else if (freq === 'quarterly') mrr += amt / (3 * interval);
    else if (freq === 'yearly') mrr += amt / (12 * interval);
    else mrr += amt / interval;
  });

  return {
    activeCount,
    dueNowCount,
    mrr: round2(mrr)
  };
}

// ============================================================
// 5. CUSTOMER KHATA CREDIT LIMIT EVALUATION
// ============================================================

export function evaluateCustomerCreditLimit({
  customer = null,
  newDueAmount = 0,
  previousInvoiceDueAmount = 0
} = {}) {
  const creditLimit = round2(Math.max(0, Number(customer?.creditLimit) || 0));
  const rawBalance = round2(Math.max(0, Number(customer?.balance) || 0));
  const priorDue = round2(Math.max(0, Number(previousInvoiceDueAmount) || 0));
  const previousCredit = round2(Math.max(0, rawBalance - priorDue));
  const newDue = round2(Math.max(0, Number(newDueAmount) || 0));
  const projectedCredit = round2(previousCredit + newDue);
  const hasLimit = creditLimit > 0;
  const exceeded = hasLimit && newDue > 0 && projectedCredit > creditLimit + 0.001;
  const remainingBeforeBill = hasLimit ? round2(creditLimit - previousCredit) : null;
  const remainingAfterBill = hasLimit ? round2(creditLimit - projectedCredit) : null;
  const exceededBy = exceeded ? round2(projectedCredit - creditLimit) : 0;

  return {
    hasLimit,
    creditLimit,
    previousCredit,
    newDueAmount: newDue,
    projectedCredit,
    remainingBeforeBill,
    remainingAfterBill,
    exceeded,
    exceededBy
  };
}
