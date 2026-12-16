import type {
  Product,
  Purchase,
  PurchaseItem,
  PurchasePayment,
  PurchaseReturn,
  PurchaseReturnItem,
  StoreSettings,
  Supplier,
} from '../types';

const GST_STATE_MAP: Record<string, string> = {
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

function formatIsoDate(d: string | Date): string {
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDisplayDateIN(d: string | Date): string {
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '-';
  const day = String(dt.getDate()).padStart(2, '0');
  const month = String(dt.getMonth() + 1).padStart(2, '0');
  const year = dt.getFullYear();
  return `${day}-${month}-${year}`;
}

function parsePaymentTermDays(paymentTerm = ''): number {
  const clean = String(paymentTerm || '').trim().toLowerCase();
  if (!clean || clean === 'due on receipt' || clean === 'immediate' || clean === 'cash on delivery' || clean === 'cod') {
    return 0;
  }
  const match = clean.match(/net\s*(\d+)/i) || clean.match(/(\d+)\s*day/i);
  if (match) return Math.max(0, Math.min(365, Number(match[1]) || 0));
  return 0;
}

function computeDueDate(baseDate: string | Date | undefined, paymentTerm = '', explicitDueDate?: string): Date {
  if (explicitDueDate) {
    const parsedExplicit = new Date(
      String(explicitDueDate).includes('T') ? explicitDueDate : `${explicitDueDate}T23:59:59`
    );
    if (!Number.isNaN(parsedExplicit.getTime())) return parsedExplicit;
  }
  const base = baseDate ? new Date(baseDate) : new Date();
  const validBase = Number.isNaN(base.getTime()) ? new Date() : base;
  const termDays = parsePaymentTermDays(paymentTerm);
  const out = new Date(validBase);
  out.setDate(out.getDate() + termDays);
  return out;
}

export function resolvePurchaseDueDateOnEdit({
  date,
  paymentTerm = 'Due on Receipt',
  dueDate = null,
}: {
  date?: string | Date | null;
  paymentTerm?: string;
  dueDate?: string | Date | null;
}): { dueDate: string; isManual: boolean } {
  const autoDueDate = formatIsoDate(computeDueDate(date || new Date(), paymentTerm));
  const storedDueDate = dueDate ? formatIsoDate(dueDate) : '';
  return {
    dueDate: storedDueDate || autoDueDate,
    isManual: Boolean(storedDueDate) && storedDueDate !== autoDueDate,
  };
}

function toStartOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

export const PURCHASE_PAYMENT_MODES = [
  'Cash',
  'UPI',
  'Bank Transfer',
  'Card',
  'Cheque',
  'Credit',
] as const;

export const PURCHASE_RETURN_MODES = [
  'Adjust Payable',
  'Debit Note',
  'Cash',
  'UPI',
  'Bank Transfer',
  'Cheque',
] as const;

export const PURCHASE_RETURN_REASONS = [
  'Damaged / Defective Goods',
  'Wrong Item Supplied',
  'Expired / Near Expiry',
  'Excess Quantity Supplied',
  'Quality Mismatch',
  'Price Discrepancy',
  'Other',
] as const;

function round2(n: number | string | undefined): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function cleanDigits(val?: string): string {
  return String(val || '').replace(/[^0-9]/g, '');
}

function normalizePhoneTail(phone?: string): string {
  const digits = cleanDigits(phone);
  return digits.length > 10 ? digits.slice(-10) : digits;
}

function resolveStateLabel(gstin = '', fallbackState = '24-Gujarat'): string {
  const clean = String(gstin || '').trim().toUpperCase();
  if (clean.length >= 2) {
    const code = clean.slice(0, 2);
    if (GST_STATE_MAP[code]) return GST_STATE_MAP[code];
  }
  return fallbackState;
}

export function computePurchaseBreakdown({
  items = [],
  discount = 0,
  discountType = 'flat',
  discountValue = 0,
  isInterState = false,
  shippingCharges = 0,
}: {
  items?: Array<Partial<PurchaseItem> & { taxType?: string }>;
  discount?: number;
  discountType?: string;
  discountValue?: number;
  isInterState?: boolean;
  shippingCharges?: number;
}) {
  let grossAmount = 0;
  let totalTax = 0;
  let totalTaxable = 0;
  const calculatedItems: PurchaseItem[] = [];

  for (const item of items || []) {
    const qty = Math.max(0, Number(item.quantity) || 0);
    if (qty <= 0) continue;
    const price = Math.max(0, Number(item.price) || 0);
    const rawLineGross = price * qty;
    const itemDisc = Math.min(rawLineGross, Math.max(0, Number(item.discount) || 0));
    const lineTotal = round2(Math.max(0, rawLineGross - itemDisc));
    grossAmount += lineTotal;

    const gstRate = Math.max(0, Number(item.gstRate) || 0);
    const isInclusive =
      item.isTaxInclusive !== undefined
        ? Boolean(item.isTaxInclusive)
        : item.taxType !== undefined
          ? item.taxType === 'inclusive'
          : false;

    let taxAmt = 0;
    let taxableAmt = lineTotal;

    if (gstRate > 0) {
      if (isInclusive) {
        taxAmt = (lineTotal * gstRate) / (100 + gstRate);
        taxableAmt = lineTotal - taxAmt;
      } else {
        taxAmt = lineTotal * (gstRate / 100);
        taxableAmt = lineTotal;
      }
    }

    totalTax += taxAmt;
    totalTaxable += taxableAmt;

    calculatedItems.push({
      id: item.id || '',
      variantId: item.variantId || '',
      variantTitle: item.variantTitle || '',
      name: String(item.name || '').trim() || 'Item',
      hsnCode: String(item.hsnCode || '').trim(),
      sku: String(item.sku || '').trim(),
      barcode: String(item.barcode || '').trim(),
      unit: String(item.unit || 'pcs').trim(),
      quantity: qty,
      price: round2(price),
      mrp: Number(item.mrp) || 0,
      sellingPrice: Number(item.sellingPrice) || 0,
      discount: round2(itemDisc),
      gstRate,
      isTaxInclusive: isInclusive,
      taxAmount: round2(taxAmt),
      total: round2(isInclusive ? lineTotal : lineTotal + taxAmt),
      batchNumber: String(item.batchNumber || '').trim(),
      expiryDate: String(item.expiryDate || '').trim(),
      trackingType: item.trackingType === 'imei' || item.trackingType === 'dual_serial' || item.trackingType === 'serial' ? item.trackingType : 'none',
      condition: item.condition === 'used' ? 'used' : 'new',
      warrantyMonths: Math.max(0, Math.floor(Number(item.warrantyMonths) || 0)),
      units: Array.isArray(item.units)
        ? item.units.map((u) => ({
            unitId: String(u?.unitId || '').trim(),
            serialNumber: String(u?.serialNumber || '').trim(),
            imei2: String(u?.imei2 || '').trim(),
            srNo: String((u as { srNo?: string })?.srNo || '').trim(),
            batteryHealth: (u?.batteryHealth !== undefined && u?.batteryHealth !== null && String(u.batteryHealth) !== '')
              ? Number(u.batteryHealth)
              : null,
            grade: String(u?.grade || '').trim().toUpperCase(),
            sellerName: String(u?.sellerName || '').trim(),
            sellerPhone: String(u?.sellerPhone || '').trim(),
            sellerIdProofType: String(u?.sellerIdProofType || '').trim(),
            sellerIdProofNumber: String(u?.sellerIdProofNumber || '').trim(),
          }))
        : [],
      updateCostPrice: item.updateCostPrice !== undefined ? Boolean(item.updateCostPrice) : true,
      updateSellingPrice: Boolean(item.updateSellingPrice),
    });
  }

  let discountAmount = Math.max(0, Number(discount) || 0);
  const rawDiscountVal = Math.max(0, Number(discountValue) || 0);
  if (discountType === 'percentage' && rawDiscountVal > 0 && grossAmount > 0) {
    discountAmount = round2((grossAmount * Math.min(100, rawDiscountVal)) / 100);
  }
  discountAmount = Math.min(grossAmount, round2(discountAmount));

  const taxableRatio =
    grossAmount > 0 && discountAmount > 0
      ? Math.max(0, (grossAmount - discountAmount) / grossAmount)
      : 1;

  const effectiveTaxable = Math.max(0, totalTaxable * taxableRatio);
  const effectiveTax = Math.max(0, totalTax * taxableRatio);
  const shippingFee = Math.max(0, round2(shippingCharges));

  const subTotal = round2(effectiveTaxable);
  const taxTotal = round2(effectiveTax);
  const grandTotal = Math.max(0, round2(subTotal + taxTotal + shippingFee));

  let cgst = 0;
  let sgst = 0;
  let igst = 0;
  if (isInterState) {
    igst = taxTotal;
  } else {
    cgst = round2(taxTotal / 2);
    sgst = round2(taxTotal - cgst);
  }

  return {
    calculatedItems,
    grossAmount: round2(grossAmount),
    subTotal,
    taxTotal,
    cgst,
    sgst,
    igst,
    discountAmount,
    discountType: discountType === 'percentage' ? 'percentage' : 'flat',
    discountValue: discountType === 'percentage' ? rawDiscountVal : discountAmount,
    shippingFee,
    grandTotal,
  };
}

export function computePurchaseReturnBreakdown({
  items = [],
  isInterState = false,
}: {
  items?: Array<Partial<PurchaseReturnItem> & { rate?: number }>;
  isInterState?: boolean;
}) {
  let subtotalGross = 0;
  let totalItemDiscount = 0;
  let totalTaxable = 0;
  let totalTax = 0;
  const calculatedItems: PurchaseReturnItem[] = [];

  for (const item of items || []) {
    const qty = Math.max(0, Number(item.quantity) || 0);
    if (qty <= 0) continue;
    const rate = Math.max(0, Number(item.price ?? item.rate) || 0);
    const rawLineGross = rate * qty;
    const itemDisc = Math.min(rawLineGross, Math.max(0, Number(item.discount) || 0));
    const netLine = Math.max(0, rawLineGross - itemDisc);
    const gstRate = Math.max(0, Number(item.gstRate) || 0);
    const isInc = Boolean(item.isTaxInclusive);

    let taxAmt = 0;
    let taxableAmt = netLine;
    let lineReturnTotal = netLine;

    if (gstRate > 0) {
      if (isInc) {
        taxAmt = (netLine * gstRate) / (100 + gstRate);
        taxableAmt = netLine - taxAmt;
        lineReturnTotal = netLine;
      } else {
        taxAmt = netLine * (gstRate / 100);
        taxableAmt = netLine;
        lineReturnTotal = netLine + taxAmt;
      }
    }

    subtotalGross += rawLineGross;
    totalItemDiscount += itemDisc;
    totalTaxable += taxableAmt;
    totalTax += taxAmt;

    calculatedItems.push({
      id: item.id || '',
      variantId: item.variantId || '',
      variantTitle: item.variantTitle || '',
      name: String(item.name || '').trim() || 'Item',
      hsnCode: String(item.hsnCode || '').trim(),
      purchasedQty: Number(item.purchasedQty) || 0,
      previousReturn: Number(item.previousReturn) || 0,
      quantity: qty,
      price: round2(rate),
      discount: round2(itemDisc),
      gstRate,
      isTaxInclusive: isInc,
      taxAmount: round2(taxAmt),
      total: round2(lineReturnTotal),
      unitIds: Array.isArray(item.unitIds) ? item.unitIds.map((id) => String(id || '').trim()).filter(Boolean) : [],
      unitSnapshots: Array.isArray(item.unitSnapshots)
        ? item.unitSnapshots.map((u) => ({
            unitId: String(u?.unitId || '').trim(),
            serialNumber: String(u?.serialNumber || '').trim(),
            imei2: String(u?.imei2 || '').trim(),
            srNo: String((u as { srNo?: string })?.srNo || '').trim(),
          }))
        : [],
    });
  }

  const taxTotal = round2(totalTax);
  const subTotal = round2(totalTaxable);
  const grandTotal = round2(subTotal + taxTotal);
  const cgst = isInterState ? 0 : round2(taxTotal / 2);
  const sgst = isInterState ? 0 : round2(taxTotal - cgst);
  const igst = isInterState ? taxTotal : 0;

  return {
    calculatedItems,
    subtotalGross: round2(subtotalGross),
    discount: round2(totalItemDiscount),
    subTotal,
    taxTotal,
    cgst,
    sgst,
    igst,
    grandTotal,
  };
}

export function computePurchaseAging(purchase: Partial<Purchase>, now = new Date()) {
  if (purchase?.status === 'DRAFT') {
    return {
      isDue: false,
      isOverdue: false,
      daysOverdue: 0,
      dueAmount: 0,
      dueDate: purchase?.date ? new Date(purchase.date) : new Date(now),
      dueDateIso: formatIsoDate(purchase?.date || now),
      bucket: 'Draft',
    };
  }
  const dueAmount = round2(Math.max(0, Number(purchase?.dueAmount) || 0));
  const dueDate = computeDueDate(
    purchase?.date || purchase?.createdAt,
    purchase?.paymentTerm || '',
    purchase?.dueDate
  );

  if (dueAmount <= 0.01) {
    return {
      isDue: false,
      isOverdue: false,
      daysOverdue: 0,
      dueAmount: 0,
      dueDate,
      dueDateIso: formatIsoDate(dueDate),
      bucket: 'Paid',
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
    bucket,
  };
}

export function computePurchaseAgingSummary(purchases: Purchase[] = [], now = new Date()) {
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
      d30Plus: { label: '30+ Days', count: 0, amount: 0 },
    },
  };

  (purchases || []).forEach((pur) => {
    if (pur?.status === 'DRAFT') return;
    const aging = computePurchaseAging(pur, now);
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

export function getPurchaseDateRangeBounds(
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

function isWithinBounds(dateVal: string | undefined, start: Date | null, end: Date | null): boolean {
  if (!start && !end) return true;
  if (!dateVal) return false;
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return false;
  if (start && d < start) return false;
  if (end && d > end) return false;
  return true;
}

export function computePurchaseHistoryReport({
  purchases = [],
  purchaseReturns = [],
  purchasePayments = [],
  suppliers = [],
  products = [],
  settings = null,
  range = 'all',
  customStartDate = '',
  customEndDate = '',
  now = new Date(),
}: {
  purchases?: Purchase[];
  purchaseReturns?: PurchaseReturn[];
  purchasePayments?: PurchasePayment[];
  suppliers?: Supplier[];
  products?: Product[];
  settings?: StoreSettings | null;
  range?: string;
  customStartDate?: string;
  customEndDate?: string;
  now?: Date;
}) {
  const { start, end } = getPurchaseDateRangeBounds(range, now, customStartDate, customEndDate);
  const storeState = resolveStateLabel(settings?.gstin, '24-Gujarat');

  const periodPurchasesAll = (purchases || []).filter((p) => isWithinBounds(p.date || p.createdAt, start, end));
  const finalPurchases = periodPurchasesAll.filter((p) => p.status !== 'DRAFT');
  const draftPurchases = periodPurchasesAll.filter((p) => p.status === 'DRAFT');
  const periodReturns = (purchaseReturns || []).filter((r) => isWithinBounds(r.date || r.createdAt, start, end));
  const periodPayments = (purchasePayments || []).filter((pm) => isWithinBounds(pm.date || pm.createdAt, start, end));

  const supplierLookupById = new Map<string, Supplier>();
  const supplierLookupByPhone = new Map<string, Supplier>();
  const supplierLookupByName = new Map<string, Supplier>();
  (suppliers || []).forEach((s) => {
    const sid = String(s.id || s._id || '');
    if (sid) supplierLookupById.set(sid, s);
    const pTail = normalizePhoneTail(s.phone);
    if (pTail) supplierLookupByPhone.set(pTail, s);
    const nm = String(s.name || '').trim().toLowerCase();
    if (nm) supplierLookupByName.set(nm, s);
  });

  const resolveSupplier = (supObj: Partial<Supplier> = {}): Supplier | null => {
    const sid = String(supObj.id || '');
    if (sid && sid !== 'walk-in' && supplierLookupById.has(sid)) {
      return supplierLookupById.get(sid) || null;
    }
    const pTail = normalizePhoneTail(supObj.phone);
    if (pTail && supplierLookupByPhone.has(pTail)) {
      return supplierLookupByPhone.get(pTail) || null;
    }
    const nm = String(supObj.name || '').trim().toLowerCase();
    if (nm && nm !== 'walk-in supplier' && supplierLookupByName.has(nm)) {
      return supplierLookupByName.get(nm) || null;
    }
    return null;
  };

  let grossPurchases = 0;
  let totalPaidOnBills = 0;
  let totalPayableDue = 0;
  let inputCgst = 0;
  let inputSgst = 0;
  let inputIgst = 0;
  let totalUnitsPurchased = 0;

  const paymentModeSplit: Record<string, number> = {
    Cash: 0,
    UPI: 0,
    'Bank Transfer': 0,
    Card: 0,
    Cheque: 0,
    Credit: 0,
  };

  const addModeSplit = (mode: string | undefined, amount: number) => {
    const val = round2(amount);
    if (val <= 0) return;
    const m = String(mode || 'Cash').toLowerCase();
    if (m.includes('upi') || m.includes('qr')) paymentModeSplit.UPI = round2(paymentModeSplit.UPI + val);
    else if (m.includes('bank') || m.includes('neft') || m.includes('rtgs') || m.includes('imps')) {
      paymentModeSplit['Bank Transfer'] = round2(paymentModeSplit['Bank Transfer'] + val);
    } else if (m.includes('card')) paymentModeSplit.Card = round2(paymentModeSplit.Card + val);
    else if (m.includes('cheque')) paymentModeSplit.Cheque = round2(paymentModeSplit.Cheque + val);
    else if (m.includes('credit') || m.includes('udhaar')) paymentModeSplit.Credit = round2(paymentModeSplit.Credit + val);
    else paymentModeSplit.Cash = round2(paymentModeSplit.Cash + val);
  };

  const supplierAggMap = new Map<string, {
    key: string;
    id: string;
    name: string;
    phone: string;
    gstin: string;
    purchaseCount: number;
    returnCount: number;
    grossSpend: number;
    returnsAmount: number;
    netSpend: number;
    paidAmount: number;
    dueAmount: number;
    currentPayableBalance: number;
    lastPurchaseDate: string | null;
  }>();

  const ensureSupplierAgg = (supObj: Partial<Supplier> = {}) => {
    const matched = resolveSupplier(supObj);
    const key = matched
      ? `sup_${String(matched.id || matched._id)}`
      : supObj.id && supObj.id !== 'walk-in'
        ? `sup_${supObj.id}`
        : `walkin_${String(supObj.name || 'Walk-in Supplier').trim().toLowerCase()}`;

    if (!supplierAggMap.has(key)) {
      supplierAggMap.set(key, {
        key,
        id: matched ? String(matched.id || matched._id) : supObj.id || 'walk-in',
        name: matched?.name || supObj.name || 'Walk-in Supplier',
        phone: matched?.phone || supObj.phone || '',
        gstin: (matched?.gstin || supObj.gstin || '').toUpperCase(),
        purchaseCount: 0,
        returnCount: 0,
        grossSpend: 0,
        returnsAmount: 0,
        netSpend: 0,
        paidAmount: 0,
        dueAmount: 0,
        currentPayableBalance: matched ? round2(matched.balance) : 0,
        lastPurchaseDate: null,
      });
    }
    return supplierAggMap.get(key)!;
  };

  (suppliers || []).forEach((s) => {
    ensureSupplierAgg({ id: String(s.id || s._id), name: s.name, phone: s.phone, gstin: s.gstin });
  });

  const itemAggMap = new Map<string, {
    key: string;
    id: string;
    variantId: string;
    variantTitle: string;
    name: string;
    hsnCode: string;
    unit: string;
    qtyPurchased: number;
    qtyReturned: number;
    netQty: number;
    totalSpend: number;
    returnSpend: number;
    netSpend: number;
    lastCostPrice: number;
    avgCostPrice: number;
  }>();

  const productLookup = new Map<string, Product>();
  (products || []).forEach((p) => {
    const pid = String(p.id || p._id || '');
    if (pid) productLookup.set(pid, p);
  });

  const b2bRows: Array<{
    gstin: string;
    supplierName: string;
    purchaseNumber: string;
    dateDisplay: string;
    placeOfSupply: string;
    taxableValue: number;
    cgst: number;
    sgst: number;
    igst: number;
    invoiceValue: number;
  }> = [];

  let unregisteredCount = 0;

  finalPurchases.forEach((p) => {
    const gTotal = round2(p.grandTotal);
    const paid = round2(p.paidAmount !== undefined ? p.paidAmount : gTotal);
    const due = round2(p.dueAmount !== undefined ? p.dueAmount : Math.max(0, gTotal - paid));
    const pCgst = round2(p.cgst);
    const pSgst = round2(p.sgst);
    const pIgst = round2(p.igst);

    grossPurchases = round2(grossPurchases + gTotal);
    totalPaidOnBills = round2(totalPaidOnBills + paid);
    totalPayableDue = round2(totalPayableDue + due);
    inputCgst = round2(inputCgst + pCgst);
    inputSgst = round2(inputSgst + pSgst);
    inputIgst = round2(inputIgst + pIgst);

    if (paid > 0) addModeSplit(p.paymentMode, paid);
    if (due > 0) addModeSplit('Credit', due);

    const supAgg = ensureSupplierAgg(p.supplier);
    supAgg.purchaseCount += 1;
    supAgg.grossSpend = round2(supAgg.grossSpend + gTotal);
    supAgg.paidAmount = round2(supAgg.paidAmount + paid);
    supAgg.dueAmount = round2(supAgg.dueAmount + due);
    const pDate = p.date || p.createdAt || '';
    if (pDate && (!supAgg.lastPurchaseDate || new Date(pDate) > new Date(supAgg.lastPurchaseDate))) {
      supAgg.lastPurchaseDate = pDate;
    }

    const matchedSup = resolveSupplier(p.supplier);
    const supGstin = String(p.supplier?.gstin || matchedSup?.gstin || '').trim().toUpperCase();
    if (supGstin.length >= 15) {
      b2bRows.push({
        gstin: supGstin,
        supplierName: p.supplier?.name || matchedSup?.name || 'Registered Supplier',
        purchaseNumber: p.purchaseNumber,
        dateDisplay: formatDisplayDateIN(pDate),
        placeOfSupply: resolveStateLabel(supGstin, storeState),
        taxableValue: round2(p.subTotal),
        cgst: pCgst,
        sgst: pSgst,
        igst: pIgst,
        invoiceValue: gTotal,
      });
    } else {
      unregisteredCount += 1;
    }

    (p.items || []).forEach((it) => {
      const qty = Math.max(0, Number(it.quantity) || 0);
      totalUnitsPurchased = round2(totalUnitsPurchased + qty);
      const lineTotal = round2(it.total || (Number(it.price) || 0) * qty);
      const itemKey = it.id
        ? `${it.id}__${it.variantId || ''}`
        : `name__${String(it.name || 'Item').trim().toLowerCase()}`;
      if (!itemAggMap.has(itemKey)) {
        const prod = it.id ? productLookup.get(String(it.id)) : undefined;
        itemAggMap.set(itemKey, {
          key: itemKey,
          id: it.id || '',
          variantId: it.variantId || '',
          variantTitle: it.variantTitle || '',
          name: it.name || prod?.name || 'Item',
          hsnCode: it.hsnCode || prod?.hsnCode || '',
          unit: it.unit || prod?.unit || 'pcs',
          qtyPurchased: 0,
          qtyReturned: 0,
          netQty: 0,
          totalSpend: 0,
          returnSpend: 0,
          netSpend: 0,
          lastCostPrice: Number(it.price) || 0,
          avgCostPrice: 0,
        });
      }
      const ia = itemAggMap.get(itemKey)!;
      ia.qtyPurchased = round2(ia.qtyPurchased + qty);
      ia.totalSpend = round2(ia.totalSpend + lineTotal);
      ia.lastCostPrice = Number(it.price) || ia.lastCostPrice;
    });
  });

  let totalReturns = 0;
  let totalUnitsReturned = 0;
  let reversalItc = 0;

  periodReturns.forEach((ret) => {
    const rTotal = round2(ret.grandTotal);
    totalReturns = round2(totalReturns + rTotal);
    reversalItc = round2(reversalItc + (Number(ret.cgst) || 0) + (Number(ret.sgst) || 0) + (Number(ret.igst) || 0));

    const supAgg = ensureSupplierAgg(ret.supplier);
    supAgg.returnCount += 1;
    supAgg.returnsAmount = round2(supAgg.returnsAmount + rTotal);

    (ret.items || []).forEach((it) => {
      const qty = Math.max(0, Number(it.quantity) || 0);
      totalUnitsReturned = round2(totalUnitsReturned + qty);
      const lineTotal = round2(it.total || (Number(it.price) || 0) * qty);
      const itemKey = it.id
        ? `${it.id}__${it.variantId || ''}`
        : `name__${String(it.name || 'Item').trim().toLowerCase()}`;
      if (!itemAggMap.has(itemKey)) {
        itemAggMap.set(itemKey, {
          key: itemKey,
          id: it.id || '',
          variantId: it.variantId || '',
          variantTitle: it.variantTitle || '',
          name: it.name || 'Item',
          hsnCode: it.hsnCode || '',
          unit: 'pcs',
          qtyPurchased: 0,
          qtyReturned: 0,
          netQty: 0,
          totalSpend: 0,
          returnSpend: 0,
          netSpend: 0,
          lastCostPrice: Number(it.price) || 0,
          avgCostPrice: 0,
        });
      }
      const ia = itemAggMap.get(itemKey)!;
      ia.qtyReturned = round2(ia.qtyReturned + qty);
      ia.returnSpend = round2(ia.returnSpend + lineTotal);
    });
  });

  const totalPaymentsRecorded = round2(
    periodPayments.reduce((sum, pm) => sum + (Number(pm.amount) || 0), 0)
  );

  const supplierRows = Array.from(supplierAggMap.values())
    .map((s) => ({
      ...s,
      netSpend: round2(Math.max(0, s.grossSpend - s.returnsAmount)),
    }))
    .sort((a, b) => b.grossSpend - a.grossSpend || b.currentPayableBalance - a.currentPayableBalance);

  const itemRows = Array.from(itemAggMap.values())
    .map((ia) => ({
      ...ia,
      netQty: round2(ia.qtyPurchased - ia.qtyReturned),
      netSpend: round2(Math.max(0, ia.totalSpend - ia.returnSpend)),
      avgCostPrice: ia.qtyPurchased > 0 ? round2(ia.totalSpend / ia.qtyPurchased) : ia.lastCostPrice,
    }))
    .sort((a, b) => b.netSpend - a.netSpend);

  const timelineRows = [
    ...finalPurchases.map((p) => ({
      id: p.id || p._id || '',
      entryType: 'PURCHASE' as const,
      documentNumber: p.purchaseNumber,
      reference: p.supplierInvoiceNumber || '',
      date: p.date || p.createdAt || '',
      supplierName: p.supplier?.name || 'Walk-in Supplier',
      amount: round2(p.grandTotal),
      dueAmount: round2(p.dueAmount),
      mode: p.paymentMode || 'Cash',
      raw: p,
    })),
    ...periodReturns.map((r) => ({
      id: r.id || r._id || '',
      entryType: 'RETURN' as const,
      documentNumber: r.returnNumber,
      reference: r.originalPurchaseNumber || '',
      date: r.date || r.createdAt || '',
      supplierName: r.supplier?.name || 'Walk-in Supplier',
      amount: round2(r.grandTotal),
      dueAmount: 0,
      mode: r.refundMode || 'Debit Note',
      raw: r,
    })),
    ...periodPayments.map((pm) => ({
      id: pm.id || pm._id || '',
      entryType: 'PAYMENT' as const,
      documentNumber: pm.paymentNumber,
      reference: pm.purchaseNumber || pm.utr || pm.reference || '',
      date: pm.date || pm.createdAt || '',
      supplierName: pm.supplierName || 'Walk-in Supplier',
      amount: round2(pm.amount),
      dueAmount: 0,
      mode: pm.method || 'Cash',
      raw: pm,
    })),
  ].sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());

  const totalInputTax = round2(inputCgst + inputSgst + inputIgst);
  const netEligibleItc = round2(Math.max(0, totalInputTax - reversalItc));

  return {
    summary: {
      purchaseCount: finalPurchases.length,
      draftCount: draftPurchases.length,
      returnCount: periodReturns.length,
      paymentCount: periodPayments.length,
      grossPurchases,
      totalReturns,
      netPurchases: round2(Math.max(0, grossPurchases - totalReturns)),
      totalPaidOnBills,
      totalPaymentsRecorded,
      totalPayableDue,
      totalUnitsPurchased,
      totalUnitsReturned,
      inputCgst,
      inputSgst,
      inputIgst,
      totalInputTax,
      paymentModeSplit,
    },
    timelineRows,
    supplierRows,
    itemRows,
    gstr2Itc: {
      b2bRows,
      summary: {
        b2bCount: b2bRows.length,
        unregisteredCount,
        eligibleCgst: inputCgst,
        eligibleSgst: inputSgst,
        eligibleIgst: inputIgst,
        eligibleTotalItc: totalInputTax,
        reversalItc,
        netEligibleItc,
      },
    },
  };
}
