import type {
  AgingSummary,
  Customer,
  Gstr1Report,
  Invoice,
  InvoiceAgingInfo,
  InvoiceItem,
  RecurringInvoice,
  SellReturn,
  StoreSettings,
} from '../types';

const WALK_IN_CUSTOMER_PATTERN = /^walk[-\s]?in(\s+customer(\s*\(general\))?)?$/i;

export function sanitizeCustomerName(name?: string | null): string {
  const clean = String(name || '').trim();
  if (!clean || WALK_IN_CUSTOMER_PATTERN.test(clean)) return '';
  return clean;
}

export function isRegisteredCustomerId(customerId?: string | null): boolean {
  const clean = String(customerId || '').trim();
  return Boolean(clean && clean.toLowerCase() !== 'walk-in');
}

export const GST_STATE_MAP: Record<string, string> = {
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
  '38': '38-Ladakh',
};

export const PAYMENT_TERM_OPTIONS = [
  'Due on Receipt',
  'Net 7 Days',
  'Net 15 Days',
  'Net 30 Days',
  'Net 45 Days',
  'Net 60 Days',
  'Cash on Delivery',
];

export const RECURRING_FREQUENCIES: Array<{ id: RecurringInvoice['frequency']; label: string }> = [
  { id: 'weekly', label: 'Weekly' },
  { id: 'biweekly', label: 'Bi-Weekly (14d)' },
  { id: 'monthly', label: 'Monthly' },
  { id: 'quarterly', label: 'Quarterly (3m)' },
  { id: 'yearly', label: 'Yearly' },
];

function round2(n: unknown): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function toStartOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

export function formatIsoDate(d?: Date | string | null): string {
  if (!d) return '';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatDisplayDateIN(d?: Date | string | null): string {
  if (!d) return '-';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '-';
  const day = String(dt.getDate()).padStart(2, '0');
  const month = String(dt.getMonth() + 1).padStart(2, '0');
  const year = dt.getFullYear();
  return `${day}-${month}-${year}`;
}

export function parsePaymentTermDays(paymentTerm = ''): number {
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

export function computeDueDate(
  saleDate?: Date | string | null,
  paymentTerm = '',
  explicitDueDate?: Date | string | null
): Date {
  if (explicitDueDate) {
    const parsedExplicit = new Date(
      String(explicitDueDate).includes('T') ? String(explicitDueDate) : `${explicitDueDate}T23:59:59`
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

export function computeInvoiceAging(invoice: Partial<Invoice>, now: Date = new Date()): InvoiceAgingInfo {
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
      dueDateIso: formatIsoDate(dueDate),
      bucket: 'Paid',
    };
  }

  const todayStart = toStartOfDay(now).getTime();
  const dueStart = toStartOfDay(dueDate).getTime();
  const diffDays = Math.floor((todayStart - dueStart) / 86400000);
  const daysOverdue = Math.max(0, diffDays);
  const isOverdue = diffDays > 0;

  let bucket: InvoiceAgingInfo['bucket'] = 'Current';
  if (daysOverdue >= 1 && daysOverdue <= 7) bucket = '1-7 Days';
  else if (daysOverdue >= 8 && daysOverdue <= 15) bucket = '8-15 Days';
  else if (daysOverdue >= 16 && daysOverdue <= 30) bucket = '16-30 Days';
  else if (daysOverdue > 30) bucket = '30+ Days';

  return {
    isDue: true,
    isOverdue,
    daysOverdue,
    dueAmount,
    dueDateIso: formatIsoDate(dueDate),
    bucket,
  };
}

export function computeAgingSummary(invoices: Invoice[] = [], now: Date = new Date()): AgingSummary {
  const summary: AgingSummary = {
    totalDueCount: 0,
    totalDueAmount: 0,
    overdueCount: 0,
    overdueAmount: 0,
    buckets: {
      current: { label: 'Current', count: 0, amount: 0 },
      d1_7: { label: '1-7 Days', count: 0, amount: 0 },
      d8_15: { label: '8-15 Days', count: 0, amount: 0 },
      d16_30: { label: '16-30 Days', count: 0, amount: 0 },
      d30Plus: { label: '30+ Days', count: 0, amount: 0 },
    },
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

export function resolvePlaceOfSupply(
  invoice?: Partial<Invoice> | Partial<SellReturn> | null,
  storeSettings?: Partial<StoreSettings> | null,
  customerRecord?: Partial<Customer> | null
): string {
  const buyerGstin = String(
    (invoice as Partial<Invoice>)?.customer?.gstin || customerRecord?.gstin || ''
  )
    .trim()
    .toUpperCase();
  if (buyerGstin.length >= 2 && GST_STATE_MAP[buyerGstin.slice(0, 2)]) {
    return GST_STATE_MAP[buyerGstin.slice(0, 2)];
  }
  const storeGstin = String(storeSettings?.gstin || '').trim().toUpperCase();
  if (storeGstin.length >= 2 && GST_STATE_MAP[storeGstin.slice(0, 2)]) {
    return GST_STATE_MAP[storeGstin.slice(0, 2)];
  }
  return GST_STATE_MAP['24'];
}

function computeLineItemTaxDetails(item: InvoiceItem, discountRatio = 1, isInterState = false) {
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
    lineTotalAfterDiscount: round2(taxableValue + taxAmount),
  };
}

export function computeGstr1Report({
  invoices = [],
  sellReturns = [],
  customers = [],
  settings = {},
}: {
  invoices?: Invoice[];
  sellReturns?: SellReturn[];
  customers?: Customer[];
  settings?: Partial<StoreSettings> | null;
}): Gstr1Report {
  const customerMap = new Map<string, Customer>();
  (customers || []).forEach((c) => {
    const cid = String(c.id || c._id || '');
    if (cid) customerMap.set(cid, c);
  });

  const invoiceByNumber = new Map<string, Invoice>();
  (invoices || []).forEach((inv) => {
    if (inv?.invoiceNumber) invoiceByNumber.set(String(inv.invoiceNumber), inv);
  });

  const registerRows: Gstr1Report['registerRows'] = [];
  const b2bRows: Gstr1Report['b2bRows'] = [];
  const b2csMap = new Map<string, Gstr1Report['b2csRows'][number]>();
  const hsnMap = new Map<string, Gstr1Report['hsnRows'][number]>();
  const cdnrRows: Gstr1Report['cdnrRows'] = [];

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
      date: inv.date || inv.createdAt || '',
      dateDisplay: formatDisplayDateIN(inv.date || inv.createdAt),
      dueDateDisplay: aging.dueDateIso ? formatDisplayDateIN(aging.dueDateIso) : '-',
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
      status: inv.status || 'COMPLETED',
    });

    const items = Array.isArray(inv?.items) ? inv.items : [];
    const grossSum = items.reduce((s, it) => {
      const raw = (Number(it.price) || 0) * (Number(it.quantity) || 1);
      const disc = Math.min(raw, Math.max(0, Number(it.discount) || 0));
      return s + Math.max(0, raw - disc);
    }, 0);
    const discAmt = Math.max(0, Number(inv?.discount) || 0);
    const discountRatio = grossSum > 0 && discAmt > 0 ? Math.max(0, (grossSum - discAmt) / grossSum) : 1;

    const rateSplitMap = new Map<
      number,
      { rate: number; taxableValue: number; cgst: number; sgst: number; igst: number }
    >();

    items.forEach((it) => {
      const line = computeLineItemTaxDetails(it, discountRatio, isInterState);
      const existingRate = rateSplitMap.get(line.gstRate) || {
        rate: line.gstRate,
        taxableValue: 0,
        cgst: 0,
        sgst: 0,
        igst: 0,
      };
      existingRate.taxableValue = round2(existingRate.taxableValue + line.taxableValue);
      existingRate.cgst = round2(existingRate.cgst + line.cgst);
      existingRate.sgst = round2(existingRate.sgst + line.sgst);
      existingRate.igst = round2(existingRate.igst + line.igst);
      rateSplitMap.set(line.gstRate, existingRate);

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
        igst: 0,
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
          cess: 0,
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
          invoiceCount: 0,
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
    const retTax = round2(
      ret?.taxTotal || (Number(ret?.cgst) || 0) + (Number(ret?.sgst) || 0) + (Number(ret?.igst) || 0)
    );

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
      reason: ret.reason || '',
    });
  });

  const b2csRows = Array.from(b2csMap.values()).sort(
    (a, b) => a.placeOfSupply.localeCompare(b.placeOfSupply) || a.rate - b.rate
  );
  const hsnRows = Array.from(hsnMap.values()).sort(
    (a, b) => a.hsnCode.localeCompare(b.hsnCode) || a.gstRate - b.gstRate
  );

  const now = new Date();
  const fp = `${String(now.getMonth() + 1).padStart(2, '0')}${now.getFullYear()}`;
  const b2bGroupedMap = new Map<string, Map<string, Record<string, unknown>>>();
  b2bRows.forEach((row) => {
    const ctin = row.gstin;
    if (!b2bGroupedMap.has(ctin)) b2bGroupedMap.set(ctin, new Map());
    const invMap = b2bGroupedMap.get(ctin)!;
    if (!invMap.has(row.invoiceNumber)) {
      invMap.set(row.invoiceNumber, {
        inum: row.invoiceNumber,
        idt: row.invoiceDate,
        val: row.invoiceValue,
        pos: row.placeOfSupply.slice(0, 2),
        rchrg: 'N',
        inv_typ: 'R',
        itms: [],
      });
    }
    const invEntry = invMap.get(row.invoiceNumber) as { itms: unknown[] };
    invEntry.itms.push({
      num: invEntry.itms.length + 1,
      itm_det: {
        rt: row.rate,
        txval: row.taxableValue,
        iamt: row.igst,
        camt: row.cgst,
        samt: row.sgst,
        csamt: 0,
      },
    });
  });

  const gstr1Json = {
    gstin: String(settings?.gstin || '').trim().toUpperCase(),
    fp,
    b2b: Array.from(b2bGroupedMap.entries()).map(([ctin, invMap]) => ({
      ctin,
      inv: Array.from(invMap.values()),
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
      csamt: 0,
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
        rt: h.gstRate,
      })),
    },
    cdnr: cdnrRows,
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
      netTaxPayable: round2(Math.max(0, totalTax - totalCreditTax)),
    },
  };
}

export function estimateMonthlyRecurringRevenue(schedules: RecurringInvoice[] = []): {
  activeCount: number;
  dueNowCount: number;
  mrr: number;
} {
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
    mrr: round2(mrr),
  };
}

export interface CreditLimitEvaluation {
  hasLimit: boolean;
  creditLimit: number;
  previousCredit: number;
  newDueAmount: number;
  projectedCredit: number;
  remainingBeforeBill: number | null;
  remainingAfterBill: number | null;
  exceeded: boolean;
  exceededBy: number;
}

export function evaluateCustomerCreditLimit({
  customer = null,
  newDueAmount = 0,
  previousInvoiceDueAmount = 0,
}: {
  customer?: Pick<Customer, 'balance' | 'creditLimit'> | null;
  newDueAmount?: number;
  previousInvoiceDueAmount?: number;
} = {}): CreditLimitEvaluation {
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
    exceededBy,
  };
}
