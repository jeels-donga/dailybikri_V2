import type {
  Customer,
  Invoice,
  Product,
  ProductVariant,
  Purchase,
  PurchaseDocPreview,
  PurchasePayment,
  PurchaseReturn,
  SellReturn,
  Supplier,
} from '../types';
import { isStockTrackedProduct, normalizeProductType } from './productTypes.js';

export type DateRangePreset =
  | 'all'
  | 'today'
  | 'yesterday'
  | '7days'
  | 'this_month'
  | 'last_month'
  | 'custom';

export type ItemLedgerEntryType = 'OPENING' | 'SALE' | 'RETURN' | 'PURCHASE' | 'PURCHASE_RETURN';

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

const ENTRY_SORT_PRIORITY: Record<string, number> = {
  OPENING: 0,
  PURCHASE: 1,
  RETURN: 2,
  SALE: 3,
  PURCHASE_RETURN: 4,
};

function toTimeMs(val?: string | number | Date | null): number | null {
  if (!val) return null;
  const ms = new Date(val).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function compareLedgerEntriesAsc(
  a: { date?: string; entryType?: string },
  b: { date?: string; entryType?: string }
): number {
  const ta = toTimeMs(a?.date) ?? 0;
  const tb = toTimeMs(b?.date) ?? 0;
  if (ta !== tb) return ta - tb;
  return (ENTRY_SORT_PRIORITY[a?.entryType || ''] ?? 9) - (ENTRY_SORT_PRIORITY[b?.entryType || ''] ?? 9);
}

function compareLedgerEntriesDesc(
  a: { date?: string; entryType?: string },
  b: { date?: string; entryType?: string }
): number {
  return compareLedgerEntriesAsc(b, a);
}

function formatLedgerIsoDate(val?: string | number | Date | null): string {
  if (!val) return '';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function escapeCsvCell(val: unknown): string {
  return `"${String(val ?? '').replace(/"/g, '""')}"`;
}

/**
 * Formats a barcode value for CSV so Excel displays all digits (including leading zeros
 * and 12+ digit barcodes) as text instead of scientific notation in General format.
 */
export function formatCsvBarcodeCell(val: unknown): string {
  const clean = String(val ?? '').trim();
  if (!clean) return '';
  if (/^\d+$/.test(clean)) {
    return `="${clean}"`;
  }
  return clean;
}

function colToExcelLetter(colIdx: number): string {
  let n = colIdx + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/**
 * Applies explicit Excel Text (`@`) and numeric formats on a SheetJS worksheet in-place
 * so Barcode columns never open in General / scientific notation format.
 */
export function applyExcelColumnFormats(
  ws: Record<string, any>,
  {
    rowCount = 0,
    columnWidths = [],
    textColumnIndexes = [],
    numberFormatMap = {},
  }: {
    rowCount?: number;
    columnWidths?: number[];
    textColumnIndexes?: number[];
    numberFormatMap?: Record<number, string>;
  } = {}
) {
  for (let rowIdx = 1; rowIdx <= rowCount; rowIdx += 1) {
    const excelRow = rowIdx + 1;
    for (const colIdx of textColumnIndexes) {
      const addr = `${colToExcelLetter(colIdx)}${excelRow}`;
      const existing = ws[addr];
      const clean = existing && existing.v !== undefined && existing.v !== null
        ? String(existing.v).trim()
        : '';
      ws[addr] = { t: 's', v: clean, z: '@' };
    }
    for (const [rawColIdx, fmt] of Object.entries(numberFormatMap)) {
      const colIdx = Number(rawColIdx);
      if (!Number.isInteger(colIdx) || !fmt) continue;
      const addr = `${colToExcelLetter(colIdx)}${excelRow}`;
      const existing = ws[addr];
      if (!existing || existing.v === '' || existing.v === null || existing.v === undefined) continue;
      const numVal = typeof existing.v === 'number' ? existing.v : Number(existing.v);
      if (Number.isFinite(numVal)) {
        ws[addr] = { ...existing, t: 'n', v: numVal, z: fmt };
      }
    }
  }
  if (columnWidths.length > 0) {
    ws['!cols'] = columnWidths.map((wch) => ({ wch }));
  }
  return ws;
}

function slugifyFilePart(name: string): string {
  const clean = String(name || 'item')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean.slice(0, 48) || 'item';
}

function cleanCustomerName(name?: string | null): string {
  const clean = String(name || '').trim();
  return !clean || /^walk[-\s]?in(\s+customer(\s*\(general\))?)?$/i.test(clean) ? '' : clean;
}

export interface MatchedItemBill {
  entryType: ItemLedgerEntryType;
  stockDirection?: 'IN' | 'OUT';
  docNumber: string;
  parentInvoice?: string;
  parentPurchase?: string;
  supplierInvoiceNumber?: string;
  docId: string;
  date?: string;
  customerName: string;
  partyName?: string;
  variantTitle?: string;
  quantity: number;
  price: number;
  total: number;
  mode: string;
  docObj: Invoice | PurchaseDocPreview | null;
}

export function getProductUnitCost(p?: Partial<Product> | null): number {
  if (!p) return 0;
  const wholesale = Number(p.wholesalePrice) || 0;
  if (wholesale > 0) return wholesale;
  return Number(p.costPrice) || 0;
}

function resolveVariantIndexForProduct(
  product: Product | undefined,
  lineItem: { variantId?: string; variantTitle?: string; barcode?: string; name?: string }
): number | null {
  if (!product?.hasVariants || !Array.isArray(product.variants) || product.variants.length === 0) {
    return null;
  }
  const lVarId = String(lineItem?.variantId || '').trim();
  if (lVarId) {
    const byId = product.variants.findIndex((v) => String(v?.id || '').trim() === lVarId);
    if (byId !== -1) return byId;
  }
  const lVarBarcode = String(lineItem?.barcode || '').trim();
  if (lVarBarcode) {
    const byBarcode = product.variants.findIndex((v) => String(v?.barcode || '').trim() === lVarBarcode);
    if (byBarcode !== -1) return byBarcode;
  }
  const lVarTitle = String(lineItem?.variantTitle || '').trim().toLowerCase();
  if (lVarTitle) {
    const byTitle = product.variants.findIndex(
      (v) => String(v?.title || '').trim().toLowerCase() === lVarTitle
    );
    if (byTitle !== -1) return byTitle;
  }
  const pNameLower = String(product?.name || '').trim().toLowerCase();
  const lNameLower = String(lineItem?.name || '').trim().toLowerCase();
  if (pNameLower && lNameLower.startsWith(`${pNameLower} (`) && lNameLower.endsWith(')')) {
    const extracted = lNameLower.slice(pNameLower.length + 2, -1).trim();
    if (extracted) {
      const byExtracted = product.variants.findIndex(
        (v) => String(v?.title || '').trim().toLowerCase() === extracted
      );
      if (byExtracted !== -1) return byExtracted;
    }
  }
  return null;
}

export function getVariantUnitCost(
  variant?: Partial<ProductVariant> | null,
  parentProduct?: Partial<Product> | null
): number {
  const vCost = Number(variant?.costPrice) || 0;
  if (vCost > 0) return vCost;
  return getProductUnitCost(parentProduct);
}

export function getProductValuationUnitCost(p?: Partial<Product> | null): number {
  if (!p) return 0;
  return Number(p.wholesalePrice || p.costPrice || p.sellingPrice) || 0;
}

export function isLowStockProduct(p?: Partial<Product> | null): boolean {
  if (!p) return false;
  if (!isStockTrackedProduct(p)) return false;
  const stk = Math.max(0, Number(p.stock) || 0);
  const rawMin = p.minStockAlert;
  const minAlert =
    rawMin !== undefined && rawMin !== null && !Number.isNaN(Number(rawMin))
      ? Number(rawMin)
      : 10;
  return stk <= minAlert;
}

export function buildProductCostMap(products: Product[] = []): Map<string, number> {
  const map = new Map<string, number>();
  (products || []).forEach((p) => {
    const pId = p.id || p._id;
    if (!pId) return;
    const pCost = getProductUnitCost(p);
    map.set(String(pId), pCost);
    if (Array.isArray(p.variants)) {
      p.variants.forEach((v) => {
        if (v?.id) {
          map.set(`${pId}_${v.id}`, getVariantUnitCost(v, p));
        }
      });
    }
  });
  return map;
}

export function getDateRangeBounds(
  range: DateRangePreset,
  now: Date = new Date(),
  customStartDate?: string,
  customEndDate?: string
): { start: Date | null; end: Date | null } {
  const startOfDay = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  const endOfDay = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

  if (range === 'today') {
    return { start: startOfDay(now), end: endOfDay(now) };
  }
  if (range === 'yesterday') {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    return { start: startOfDay(y), end: endOfDay(y) };
  }
  if (range === '7days') {
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    return { start: startOfDay(start), end: endOfDay(now) };
  }
  if (range === 'this_month') {
    return {
      start: new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0),
      end: endOfDay(now),
    };
  }
  if (range === 'last_month') {
    return {
      start: new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0),
      end: new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999),
    };
  }
  if (range === 'custom') {
    let start: Date | null = null;
    let end: Date | null = null;
    if (customStartDate && /^\d{4}-\d{2}-\d{2}$/.test(customStartDate)) {
      const s = new Date(`${customStartDate}T00:00:00`);
      if (!Number.isNaN(s.getTime())) start = s;
    }
    if (customEndDate && /^\d{4}-\d{2}-\d{2}$/.test(customEndDate)) {
      const e = new Date(`${customEndDate}T23:59:59.999`);
      if (!Number.isNaN(e.getTime())) end = e;
    }
    return { start, end };
  }
  return { start: null, end: null };
}

export function getDateRangeLabel(
  range: DateRangePreset,
  customStartDate?: string,
  customEndDate?: string,
  now: Date = new Date()
): string {
  const fmt = (d: Date) =>
    d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  if (range === 'today') return `Today (${fmt(now)})`;
  if (range === 'yesterday') {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    return `Yesterday (${fmt(y)})`;
  }
  if (range === '7days') return 'Last 7 Days';
  if (range === 'this_month') {
    return now.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  }
  if (range === 'last_month') {
    const lm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    return lm.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  }
  if (range === 'custom') {
    if (customStartDate && customEndDate) return `${customStartDate} → ${customEndDate}`;
    if (customStartDate) return `From ${customStartDate}`;
    if (customEndDate) return `Up to ${customEndDate}`;
    return 'Custom Range';
  }
  return 'All Time';
}

export function filterDocsByDateRange<T extends { date?: string; createdAt?: string }>(
  docs: T[] = [],
  range: DateRangePreset,
  now: Date = new Date(),
  customStartDate?: string,
  customEndDate?: string
): T[] {
  const sorted = [...(docs || [])].sort(
    (a, b) =>
      new Date(b.date || b.createdAt || 0).getTime() -
      new Date(a.date || a.createdAt || 0).getTime()
  );

  if (range === 'all') return sorted;
  const { start, end } = getDateRangeBounds(range, now, customStartDate, customEndDate);
  if (!start && !end) return sorted;

  return sorted.filter((doc) => {
    const dVal = doc.date || doc.createdAt;
    if (!dVal) return false;
    const t = new Date(dVal);
    if (Number.isNaN(t.getTime())) return false;
    if (start && t < start) return false;
    if (end && t > end) return false;
    return true;
  });
}

export function computeDashboardMetrics({
  products = [],
  invoices = [],
  customers = [],
  suppliers = [],
  purchases = [],
  purchasePayments = [],
  supplierPayable,
  range = 'all',
  customStartDate,
  customEndDate,
  now = new Date(),
}: {
  products: Product[];
  invoices: Invoice[];
  customers: Customer[];
  suppliers?: Supplier[];
  purchases?: Purchase[];
  purchasePayments?: PurchasePayment[];
  supplierPayable?: number;
  range?: DateRangePreset;
  customStartDate?: string;
  customEndDate?: string;
  now?: Date;
}) {
  const filteredInvoices = filterDocsByDateRange(
    invoices,
    range,
    now,
    customStartDate,
    customEndDate
  );
  const productCostMap = buildProductCostMap(products);

  let sales = 0;
  let totalCost = 0;
  const split: Record<string, number> = {
    Cash: 0,
    UPI: 0,
    Card: 0,
    'Bank Transfer': 0,
    Udhaar: 0,
  };

  filteredInvoices.forEach((inv) => {
    const grandTotal = Number(inv.grandTotal) || 0;
    sales += grandTotal;

    (inv.items || []).forEach((it) => {
      let cp = Number(it.costPrice);
      if (!cp || cp === 0) {
        const vKey = it.variantId ? `${it.id}_${it.variantId}` : null;
        if (vKey && productCostMap.has(vKey)) {
          cp = productCostMap.get(vKey) || 0;
        } else if (it.id && productCostMap.has(String(it.id))) {
          cp = productCostMap.get(String(it.id)) || 0;
        } else {
          cp = 0;
        }
      }
      totalCost += (Number(cp) || 0) * (Number(it.quantity) || 1);
    });

    const modeLower = String(inv.paymentMode || 'Cash').toLowerCase();
    const isCreditMode = modeLower.includes('partial') || modeLower.includes('udhaar') || modeLower.includes('credit');
    if (isCreditMode) {
      const paid = Math.min(grandTotal, Math.max(0, Number(inv.paidAmount) || 0));
      const due = Math.max(0, grandTotal - paid);
      let attributedPaid = 0;
      if (paid > 0 && Array.isArray(inv.payments) && inv.payments.length > 0) {
        inv.payments.forEach((p) => {
          const pm = String(p?.method || '').toLowerCase();
          const amt = Math.min(paid - attributedPaid, Math.max(0, Number(p?.amount) || 0));
          if (amt <= 0 || pm.includes('udhaar') || pm.includes('credit')) return;
          attributedPaid += amt;
          if (pm.includes('cash')) split.Cash += amt;
          else if (pm.includes('upi') || pm.includes('qr') || pm.includes('online')) split.UPI += amt;
          else if (pm.includes('card')) split.Card += amt;
          else if (pm.includes('bank') || pm.includes('neft') || pm.includes('rtgs') || pm.includes('imps')) split['Bank Transfer'] += amt;
          else split.Cash += amt;
        });
      }
      if (paid > attributedPaid) {
        split.Cash += paid - attributedPaid;
      }
      split.Udhaar += due;
    } else if (modeLower.includes('cash')) {
      split.Cash += grandTotal;
    } else if (
      modeLower.includes('upi') ||
      modeLower.includes('qr') ||
      modeLower.includes('online')
    ) {
      split.UPI += grandTotal;
    } else if (modeLower.includes('card')) {
      split.Card += grandTotal;
    } else if (
      modeLower.includes('bank') ||
      modeLower.includes('neft') ||
      modeLower.includes('rtgs') ||
      modeLower.includes('imps')
    ) {
      split['Bank Transfer'] += grandTotal;
    } else {
      split.Cash += grandTotal;
    }
  });

  const profit = Math.max(0, sales - totalCost);
  const profitMargin = sales > 0 ? (profit / sales) * 100 : 0;
  const avgBill = filteredInvoices.length > 0 ? sales / filteredInvoices.length : 0;
  const customerReceivable = (customers || []).reduce(
    (s, c) => s + Math.max(0, Number(c.balance) || 0),
    0
  );
  const pendingUdhaar = range === 'all' ? customerReceivable : split.Udhaar;
  const resolvePurchaseDue = (purchase: Purchase): number => {
    if (purchase.dueAmount !== undefined && purchase.dueAmount !== null) {
      return Math.max(0, Number(purchase.dueAmount) || 0);
    }
    return Math.max(
      0,
      (Number(purchase.grandTotal) || 0) -
        (Number(purchase.paidAmount) || 0) -
        (Number(purchase.returnedCreditApplied) || 0)
    );
  };
  const resolvedSupplierPayable = round2(
    supplierPayable !== undefined && supplierPayable !== null
      ? Math.max(0, Number(supplierPayable) || 0)
      : (suppliers || []).reduce((s, sup) => s + Math.max(0, Number(sup.balance) || 0), 0)
  );
  const periodPurchases = filterDocsByDateRange(
    purchases,
    range,
    now,
    customStartDate,
    customEndDate
  ).filter((p) => String(p?.status || '').toUpperCase() !== 'DRAFT');
  const periodPayable = round2(
    periodPurchases.reduce((sum, purchase) => sum + resolvePurchaseDue(purchase), 0)
  );
  const pendingPayable = range === 'all' ? resolvedSupplierPayable : periodPayable;

  const lowStock = (products || []).filter(isLowStockProduct);
  const stockValuation = (products || []).reduce((sum, p) => {
    if (p.trackingType && p.trackingType !== 'none' && p.trackedValuationTotal !== undefined && p.trackedValuationTotal !== null) {
      return sum + Math.max(0, Number(p.trackedValuationTotal) || 0);
    }
    const stk = Math.max(0, Number(p.stock) || 0);
    return sum + stk * getProductValuationUnitCost(p);
  }, 0);

  const normPhoneDash = (p?: string) => {
    const d = String(p || '').replace(/[^0-9]/g, '');
    return d.length > 10 ? d.slice(-10) : d;
  };

  const ledgerReportList = (customers || [])
    .map((customer) => {
      const cId = String(customer.id || customer._id || '');
      const cPhone = normPhoneDash(customer.phone);
      const custInvoices = filteredInvoices.filter((inv) => {
        const invCId = String(inv.customer?.id || '');
        const invPhone = normPhoneDash(inv.customer?.phone);
        return (cId && invCId === cId) || (cPhone && invPhone && cPhone === invPhone);
      });
      const periodSales = custInvoices.reduce(
        (sum, inv) => sum + (Number(inv.grandTotal) || 0),
        0
      );
      const periodUdhaar = custInvoices
        .filter((inv) => {
          const m = (inv.paymentMode || '').toLowerCase();
          return m.includes('udhaar') || m.includes('credit');
        })
        .reduce((sum, inv) => sum + (Number(inv.grandTotal) || 0), 0);
      const currentBalance = Number(customer.balance) || 0;
      const latestDate =
        custInvoices.length > 0
          ? custInvoices[0].date || custInvoices[0].createdAt
          : customer.lastTransactionDate;

      return {
        id: cId,
        name: cleanCustomerName(customer.name) || '-',
        phone: customer.phone || '',
        currentBalance,
        periodBillsCount: custInvoices.length,
        periodSales,
        periodUdhaar,
        latestDate,
        hasActivity: custInvoices.length > 0,
      };
    })
    .sort((a, b) => {
      if (b.currentBalance !== a.currentBalance) return b.currentBalance - a.currentBalance;
      return b.periodSales - a.periodSales;
    });

  const periodPayments = filterDocsByDateRange(
    purchasePayments,
    range,
    now,
    customStartDate,
    customEndDate
  );

  const supplierLedgerReportList = (suppliers || [])
    .map((supplier) => {
      const sId = String(supplier.id || supplier._id || '');
      const sPhone = normPhoneDash(supplier.phone);
      const sName = String(supplier.name || '').trim().toLowerCase();

      const matchesSupplier = (refId?: string, refPhone?: string, refName?: string) => {
        const cleanId = String(refId || '');
        if (sId && cleanId && cleanId !== 'walk-in' && cleanId === sId) return true;
        const pTail = normPhoneDash(refPhone);
        if (sPhone && pTail && sPhone === pTail) return true;
        const nameLower = String(refName || '').trim().toLowerCase();
        return Boolean(sName && nameLower && nameLower !== 'walk-in supplier' && nameLower === sName);
      };

      const supPurchases = periodPurchases.filter((pur) =>
        matchesSupplier(pur.supplier?.id, pur.supplier?.phone, pur.supplier?.name)
      );
      const supPayments = periodPayments.filter((pm) =>
        matchesSupplier(pm.supplierId, pm.supplierPhone, pm.supplierName)
      );

      const periodPurchasesTotal = supPurchases.reduce(
        (sum, pur) => sum + (Number(pur.grandTotal) || 0),
        0
      );
      const periodPayableTotal = supPurchases.reduce(
        (sum, pur) => sum + resolvePurchaseDue(pur),
        0
      );
      const currentBalance = Number(supplier.balance) || 0;

      return {
        id: sId,
        name: String(supplier.name || '').trim() || '-',
        phone: supplier.phone || '',
        currentBalance,
        periodBillsCount: supPurchases.length,
        periodPurchases: periodPurchasesTotal,
        periodPayable: periodPayableTotal,
        hasActivity: supPurchases.length > 0 || supPayments.length > 0,
        rawSupplier: supplier,
      };
    })
    .sort((a, b) => {
      if (b.currentBalance !== a.currentBalance) return b.currentBalance - a.currentBalance;
      return b.periodPurchases - a.periodPurchases;
    });

  return {
    filteredInvoices,
    sales,
    totalCost,
    profit,
    profitMargin,
    avgBill,
    count: filteredInvoices.length,
    split,
    pendingUdhaar,
    customerReceivable,
    pendingPayable,
    supplierPayable: resolvedSupplierPayable,
    lowStock,
    stockValuation,
    ledgerReportList,
    supplierLedgerReportList,
  };
}

export function computeReportData({
  products = [],
  invoices = [],
  sellReturns = [],
  purchases = [],
  purchaseReturns = [],
  customers = [],
  range = 'all',
  customStartDate,
  customEndDate,
  query = '',
  entryTypeFilter = 'all',
  now = new Date(),
}: {
  products: Product[];
  invoices: Invoice[];
  sellReturns: SellReturn[];
  purchases?: Purchase[];
  purchaseReturns?: PurchaseReturn[];
  customers: Customer[];
  range?: DateRangePreset;
  customStartDate?: string;
  customEndDate?: string;
  query?: string;
  entryTypeFilter?: 'all' | ItemLedgerEntryType | ItemLedgerEntryType[];
  now?: Date;
}) {
  const q = query.trim().toLowerCase();
  const { start: rangeStart, end: rangeEnd } = getDateRangeBounds(
    range,
    now,
    customStartDate,
    customEndDate
  );
  const startMs = toTimeMs(rangeStart);
  const endMs = toTimeMs(rangeEnd);
  const filteredInvoices = filterDocsByDateRange(
    invoices,
    range,
    now,
    customStartDate,
    customEndDate
  );
  const filteredDateReturns = filterDocsByDateRange(
    sellReturns,
    range,
    now,
    customStartDate,
    customEndDate
  );
  const filteredDatePurchases = filterDocsByDateRange(
    purchases,
    range,
    now,
    customStartDate,
    customEndDate
  ).filter((p) => String(p?.status || '').toUpperCase() !== 'DRAFT');
  const filteredDatePurchaseReturns = filterDocsByDateRange(
    purchaseReturns,
    range,
    now,
    customStartDate,
    customEndDate
  );

  const stockRows = (products || [])
    .filter(
      (p) =>
        !q ||
        p.name?.toLowerCase().includes(q) ||
        p.category?.toLowerCase().includes(q) ||
        p.barcode?.toLowerCase().includes(q) ||
        p.sku?.toLowerCase().includes(q) ||
        (p.hasVariants &&
          Array.isArray(p.variants) &&
          p.variants.some(
            (v) =>
              v.title?.toLowerCase().includes(q) ||
              v.barcode?.toLowerCase().includes(q) ||
              v.sku?.toLowerCase().includes(q)
          ))
    )
    .map((p) => {
      const qty = Math.max(0, Number(p.stock) || 0);
      const sell = Number(p.sellingPrice) || 0;
      const cost = getProductUnitCost(p);
      const isTracked = isStockTrackedProduct(p);
      const isOutOfStock = isTracked && qty <= 0;
      return {
        id: String(p.id || p._id || ''),
        name: p.name,
        productType: normalizeProductType(p.productType),
        photoUrl: p.photoUrl || '',
        category: p.category || 'General',
        barcode: p.barcode || '',
        sku: p.sku || '',
        unit: p.unit || 'pcs',
        trackQuantity: isTracked,
        minStockAlert: p.minStockAlert ?? 10,
        stock: qty,
        sellPrice: sell,
        costPrice: cost,
        stockValueCost: qty * cost,
        stockValueRetail: qty * sell,
        lowStock: isLowStockProduct(p),
        isOutOfStock,
        hasVariants: Boolean(p.hasVariants),
        variants: Array.isArray(p.variants) ? p.variants : [],
      };
    });

  // Match Desktop ReportsScreen Item Ledger Report (Sales, Sell Returns, Purchases & Purchase Returns)
  const toReturnReceiptDoc = (ret: SellReturn): Invoice => ({
    id: String(ret.id || ret._id || ret.returnNumber),
    invoiceNumber: ret.returnNumber || ret.id,
    date: ret.date || ret.createdAt || new Date().toISOString(),
    customer: ret.customer || { id: '', name: '' },
    items: (ret.items || []).map((ri) => ({
      id: ri.id,
      variantId: ri.variantId,
      variantTitle: ri.variantTitle,
      name: ri.name,
      hsnCode: ri.hsnCode,
      quantity: Number((ri as { returnQty?: number }).returnQty ?? ri.quantity) || 1,
      price: Number((ri as { rate?: number }).rate ?? ri.price) || 0,
      discount: ri.discount,
      gstRate: ri.gstRate,
      isTaxInclusive: ri.isTaxInclusive,
      taxAmount: ri.taxAmount,
      total: Number((ri as { returnAmount?: number }).returnAmount ?? ri.total) || 0,
    })),
    subTotal: Number(ret.subTotal) || 0,
    taxTotal: Number(ret.taxTotal) || 0,
    cgst: Number(ret.cgst) || 0,
    sgst: Number(ret.sgst) || 0,
    igst: Number(ret.igst) || 0,
    discount: Number(ret.discount) || 0,
    grandTotal: Number(ret.grandTotal) || 0,
    paymentMode: ret.refundMode || 'Cash',
    refundMode: ret.refundMode || 'Cash',
    paidAmount: Number(ret.grandTotal) || 0,
    dueAmount: 0,
    documentTitle: 'Sales Return / Credit Note',
    isReturn: true,
  });

  type LedgerAccumulator = {
    _defaultCost: number;
    id: string;
    name: string;
    category: string;
    barcode: string;
    unit: string;
    currentStock: number;
    openingQty: number;
    openingValue: number;
    openingCount: number;
    priorOpeningStock: number;
    grossQtySold: number;
    qtyReturned: number;
    grossRevenue: number;
    returnedRevenue: number;
    grossCost: number;
    returnedCost: number;
    bills: number;
    returns: number;
    qtyPurchased: number;
    qtyPurchaseReturned: number;
    grossPurchaseSpend: number;
    purchaseReturnedSpend: number;
    purchasesCount: number;
    purchaseReturnsCount: number;
    matchedBills: MatchedItemBill[];
  };

  const productIndexById = new Map<string, number>();
  const productIndexByBarcode = new Map<string, number>();
  const productIndexByName = new Map<string, number>();
  const productNamesList: Array<{ idx: number; pNameLower: string }> = [];

  const baseAccumulators: LedgerAccumulator[] = (products || []).map((p, idx) => {
    const pId = String(p.id || p._id || '').trim();
    const pName = p.name || 'Unnamed Product';
    const pNameLower = pName.toLowerCase().trim();
    const pBarcode = String(p.barcode || '').trim();

    if (pId && !productIndexById.has(pId)) productIndexById.set(pId, idx);
    if (pBarcode && !productIndexByBarcode.has(pBarcode)) productIndexByBarcode.set(pBarcode, idx);
    if (pNameLower && !productIndexByName.has(pNameLower)) productIndexByName.set(pNameLower, idx);
    if (pNameLower) productNamesList.push({ idx, pNameLower });

    return {
      _defaultCost: getProductUnitCost(p),
      id: pId || pName,
      name: pName,
      category: p.category || 'General',
      barcode: pBarcode,
      unit: p.unit || 'pcs',
      currentStock: Math.max(0, Number(p.stock) || 0),
      openingQty: 0,
      openingValue: 0,
      openingCount: 0,
      priorOpeningStock: 0,
      grossQtySold: 0,
      qtyReturned: 0,
      grossRevenue: 0,
      returnedRevenue: 0,
      grossCost: 0,
      returnedCost: 0,
      bills: 0,
      returns: 0,
      qtyPurchased: 0,
      qtyPurchaseReturned: 0,
      grossPurchaseSpend: 0,
      purchaseReturnedSpend: 0,
      purchasesCount: 0,
      purchaseReturnsCount: 0,
      matchedBills: [],
    };
  });

  productNamesList.sort((a, b) => b.pNameLower.length - a.pNameLower.length);

  // Register variant barcodes as fallback lookup keys (after parent barcodes take priority)
  (products || []).forEach((p, idx) => {
    if (!p?.hasVariants || !Array.isArray(p.variants)) return;
    p.variants.forEach((v) => {
      const vBarcode = String(v?.barcode || '').trim();
      if (vBarcode && !productIndexByBarcode.has(vBarcode)) {
        productIndexByBarcode.set(vBarcode, idx);
      }
    });
  });

  const resolveProductIndex = (line: {
    id?: string;
    productId?: string;
    barcode?: string;
    name?: string;
  }): number | null => {
    const lId = String(line?.id || '').trim();
    const lProdId = String(line?.productId || '').trim();

    if (lId && productIndexById.has(lId)) return productIndexById.get(lId)!;
    if (lProdId && productIndexById.has(lProdId)) return productIndexById.get(lProdId)!;

    const lBarcode = String(line?.barcode || '').trim();
    if (lBarcode && productIndexByBarcode.has(lBarcode)) {
      return productIndexByBarcode.get(lBarcode)!;
    }

    const lNameLower = String(line?.name || '').toLowerCase().trim();
    if (!lNameLower) return null;
    if (productIndexByName.has(lNameLower)) return productIndexByName.get(lNameLower)!;
    for (const entry of productNamesList) {
      if (lNameLower.startsWith(`${entry.pNameLower} (`)) return entry.idx;
    }
    return null;
  };

  const customMap = new Map<string, LedgerAccumulator>();
  const ensureCustomRow = (line: {
    id?: string;
    productId?: string;
    barcode?: string;
    unit?: string;
    name?: string;
    costPrice?: number;
  }): LedgerAccumulator => {
    const lId = String(line?.id || line?.productId || '').trim();
    const rawName = String(line?.name || '').trim() || 'Custom Item';
    const key = lId ? `deleted_${lId}` : `custom_${rawName.toLowerCase()}`;
    const existing = customMap.get(key);
    if (existing) return existing;
    const created: LedgerAccumulator = {
      _defaultCost: Number(line?.costPrice) || 0,
      id: key,
      name: rawName,
      category: 'Custom',
      barcode: String(line?.barcode || '').trim(),
      unit: String(line?.unit || 'pcs').trim() || 'pcs',
      currentStock: 0,
      openingQty: 0,
      openingValue: 0,
      openingCount: 0,
      priorOpeningStock: 0,
      grossQtySold: 0,
      qtyReturned: 0,
      grossRevenue: 0,
      returnedRevenue: 0,
      grossCost: 0,
      returnedCost: 0,
      bills: 0,
      returns: 0,
      qtyPurchased: 0,
      qtyPurchaseReturned: 0,
      grossPurchaseSpend: 0,
      purchaseReturnedSpend: 0,
      purchasesCount: 0,
      purchaseReturnsCount: 0,
      matchedBills: [],
    };
    customMap.set(key, created);
    return created;
  };

  const getTargetRow = (line: {
    id?: string;
    productId?: string;
    barcode?: string;
    unit?: string;
    name?: string;
    costPrice?: number;
  }): LedgerAccumulator => {
    const idx = resolveProductIndex(line);
    return idx !== null ? baseAccumulators[idx] : ensureCustomRow(line);
  };

  // Compute all-time per-product and per-variant net transaction deltas (used to safely recover
  // unrecorded opening stock for legacy/edited variant items without double-counting purchases)
  const allTimeProductDeltaByIdx: number[] = new Array((products || []).length).fill(0);
  const allTimeVariantDeltaByIdx: Array<Map<number, number>> = (products || []).map(() => new Map());
  const accumulateAllTimeDelta = <T,>(
    list: T[],
    getItems: (d: T) => Array<{
      id?: string;
      productId?: string;
      variantId?: string;
      variantTitle?: string;
      barcode?: string;
      name?: string;
      quantity?: number;
      returnQty?: number;
    }>,
    getQty: (it: { quantity?: number; returnQty?: number }) => number,
    sign: number,
    filterDoc?: (d: T) => boolean
  ) => {
    (list || []).forEach((doc) => {
      if (filterDoc && !filterDoc(doc)) return;
      (getItems(doc) || []).forEach((item) => {
        const idx = resolveProductIndex(item);
        if (idx === null) return;
        const qVal = Number(getQty(item)) || 0;
        if (qVal <= 0) return;
        allTimeProductDeltaByIdx[idx] = round2(allTimeProductDeltaByIdx[idx] + sign * qVal);
        const vIdx = resolveVariantIndexForProduct(products[idx], item);
        if (vIdx !== null) {
          const map = allTimeVariantDeltaByIdx[idx];
          map.set(vIdx, round2((map.get(vIdx) || 0) + sign * qVal));
        }
      });
    });
  };
  accumulateAllTimeDelta(
    purchases,
    (d) => d.items || [],
    (it) => Number(it.quantity) || 0,
    1,
    (d) => String(d?.status || '').toUpperCase() !== 'DRAFT'
  );
  accumulateAllTimeDelta(
    purchaseReturns,
    (d) => d.items || [],
    (it) => Number(it.quantity ?? it.returnQty) || 0,
    -1
  );
  accumulateAllTimeDelta(
    invoices,
    (d) => d.items || [],
    (it) => Number(it.quantity) || 1,
    -1
  );
  accumulateAllTimeDelta(
    sellReturns,
    (d) => d.items || [],
    (it) => Number(it.returnQty ?? it.quantity) || 0,
    1
  );

  // Opening Stock Entries (from ItemMaster Add/Edit when qty > 0, plus safe variant stock fallback)
  (products || []).forEach((p, idx) => {
    const target = baseAccumulators[idx];
    if (!target) return;
    const isPlainTrackedVariantProd =
      Boolean(p.hasVariants && Array.isArray(p.variants) && p.variants.length > 0) &&
      (!p.trackingType || String(p.trackingType).toLowerCase() === 'none') &&
      p.trackQuantity !== false;

    const variantOpenings =
      p.hasVariants && Array.isArray(p.variants)
        ? p.variants
            .map((v, vIdx) => ({ v, vIdx }))
            .filter(({ v }) => (Number(v?.openingStock) || 0) > 0)
            .map(({ v, vIdx }) => ({
              qty: round2(Number(v.openingStock) || 0),
              variantId: String(v.id || ''),
              variantKey: String(vIdx),
              variantTitle: v.title || '',
              unitCost: Number(v.costPrice) > 0 ? Number(v.costPrice) : target._defaultCost,
            }))
        : [];

    const totalProductStock =
      p.stock !== undefined && p.stock !== null
        ? Number(p.stock) || 0
        : Array.isArray(p.variants)
          ? p.variants.reduce((s, v) => s + (Number(v?.stock) || 0), 0)
          : 0;
    const productInferredTotal = round2(Math.max(0, totalProductStock - (allTimeProductDeltaByIdx[idx] || 0)));
    const varDeltaMap = allTimeVariantDeltaByIdx[idx];

    const fallbackOpeningQty = round2(Number(p.openingStock) || 0);
    let openingPieces: Array<{
      qty: number;
      variantId: string;
      variantKey: string;
      variantTitle: string;
      unitCost: number;
    }> = [];

    if (variantOpenings.length > 0) {
      openingPieces = [...variantOpenings];
      if (isPlainTrackedVariantProd && Array.isArray(p.variants)) {
        const recordedSum = round2(variantOpenings.reduce((s, piece) => s + piece.qty, 0));
        let remainingGap = round2(Math.max(0, productInferredTotal - recordedSum));
        if (remainingGap > 0) {
          p.variants.forEach((v, vIdx) => {
            if (remainingGap <= 0) return;
            if (v?.trackQuantity === false || (Number(v?.openingStock) || 0) > 0) return;
            const vDelta = varDeltaMap.get(vIdx) || 0;
            const rawVarOpening = round2(Math.max(0, (Number(v?.stock) || 0) - vDelta));
            const allocated = round2(Math.min(rawVarOpening, remainingGap));
            if (allocated > 0) {
              openingPieces.push({
                qty: allocated,
                variantId: String(v.id || ''),
                variantKey: String(vIdx),
                variantTitle: v.title || '',
                unitCost: Number(v.costPrice) > 0 ? Number(v.costPrice) : target._defaultCost,
              });
              remainingGap = round2(remainingGap - allocated);
            }
          });
        }
      }
    } else if (fallbackOpeningQty > 0) {
      if (isPlainTrackedVariantProd && Array.isArray(p.variants)) {
        let remaining = fallbackOpeningQty;
        const derivedPieces: typeof openingPieces = [];
        p.variants.forEach((v, vIdx) => {
          if (remaining <= 0 || v?.trackQuantity === false) return;
          const vDelta = varDeltaMap.get(vIdx) || 0;
          const rawVarOpening = round2(Math.max(0, (Number(v?.stock) || 0) - vDelta));
          const allocated = round2(Math.min(rawVarOpening, remaining));
          if (allocated > 0) {
            derivedPieces.push({
              qty: allocated,
              variantId: String(v.id || ''),
              variantKey: String(vIdx),
              variantTitle: v.title || '',
              unitCost: Number(v.costPrice) > 0 ? Number(v.costPrice) : target._defaultCost,
            });
            remaining = round2(remaining - allocated);
          }
        });
        openingPieces =
          derivedPieces.length > 0 && remaining === 0
            ? derivedPieces
            : [{ qty: fallbackOpeningQty, variantId: '', variantKey: '', variantTitle: '', unitCost: target._defaultCost }];
      } else {
        openingPieces = [{ qty: fallbackOpeningQty, variantId: '', variantKey: '', variantTitle: '', unitCost: target._defaultCost }];
      }
    } else if (isPlainTrackedVariantProd && Array.isArray(p.variants) && productInferredTotal > 0) {
      let remaining = productInferredTotal;
      p.variants.forEach((v, vIdx) => {
        if (remaining <= 0 || v?.trackQuantity === false) return;
        const vDelta = varDeltaMap.get(vIdx) || 0;
        const rawVarOpening = round2(Math.max(0, (Number(v?.stock) || 0) - vDelta));
        const allocated = round2(Math.min(rawVarOpening, remaining));
        if (allocated > 0) {
          openingPieces.push({
            qty: allocated,
            variantId: String(v.id || ''),
            variantKey: String(vIdx),
            variantTitle: v.title || '',
            unitCost: Number(v.costPrice) > 0 ? Number(v.costPrice) : target._defaultCost,
          });
          remaining = round2(remaining - allocated);
        }
      });
    }

    if (openingPieces.length === 0) return;

    const openingDate = p.openingStockDate || p.createdAt || undefined;
    const openMs = toTimeMs(openingDate);

    if (startMs !== null && (openMs === null || openMs < startMs)) {
      openingPieces.forEach((piece) => {
        target.priorOpeningStock = round2(target.priorOpeningStock + piece.qty);
      });
      return;
    }

    if (endMs !== null && openMs !== null && openMs > endMs) {
      return;
    }

    openingPieces.forEach((piece) => {
      const lineTotal = round2(piece.qty * piece.unitCost);
      target.openingQty = round2(target.openingQty + piece.qty);
      target.openingValue = round2(target.openingValue + lineTotal);
      target.openingCount += 1;
      target.matchedBills.push({
        entryType: 'OPENING',
        stockDirection: 'IN',
        docNumber: 'OPENING',
        docId: `open_${target.id}${piece.variantId ? `_${piece.variantId}` : piece.variantKey ? `_${piece.variantKey}` : ''}`,
        date: openingDate,
        customerName: 'Opening Stock',
        partyName: 'Opening Stock (Item Master)',
        variantTitle: piece.variantTitle,
        quantity: piece.qty,
        price: piece.unitCost,
        total: lineTotal,
        mode: 'Item Master',
        docObj: null,
      });
    });
  });

  if (startMs !== null) {
    const applyPriorDelta = <T,>(
      list: T[],
      getDate: (d: T) => string | undefined,
      getItems: (d: T) => Array<{ id?: string; productId?: string; barcode?: string; name?: string; quantity?: number; returnQty?: number }>,
      getQty: (it: { quantity?: number; returnQty?: number }) => number,
      sign: number,
      filterDoc?: (d: T) => boolean
    ) => {
      (list || []).forEach((doc) => {
        if (filterDoc && !filterDoc(doc)) return;
        const ms = toTimeMs(getDate(doc));
        if (ms === null || ms >= startMs) return;
        (getItems(doc) || []).forEach((item) => {
          const idx = resolveProductIndex(item);
          if (idx === null) return;
          const qVal = Number(getQty(item)) || 0;
          if (qVal <= 0) return;
          baseAccumulators[idx].priorOpeningStock = round2(
            baseAccumulators[idx].priorOpeningStock + sign * qVal
          );
        });
      });
    };

    applyPriorDelta(
      purchases,
      (d) => d.date || d.createdAt,
      (d) => d.items || [],
      (it) => Number(it.quantity) || 0,
      1,
      (d) => String(d?.status || '').toUpperCase() !== 'DRAFT'
    );
    applyPriorDelta(
      purchaseReturns,
      (d) => d.date || d.createdAt,
      (d) => d.items || [],
      (it) => Number(it.quantity ?? it.returnQty) || 0,
      -1
    );
    applyPriorDelta(
      invoices,
      (d) => d.date || d.createdAt,
      (d) => d.items || [],
      (it) => Number(it.quantity) || 1,
      -1
    );
    applyPriorDelta(
      sellReturns,
      (d) => d.date || d.createdAt,
      (d) => d.items || [],
      (it) => Number(it.returnQty ?? it.quantity) || 0,
      1
    );
  }

  filteredInvoices.forEach((inv) => {
    (inv.items || []).forEach((lineItem) => {
      const target = getTargetRow(lineItem as { id?: string; productId?: string; name?: string; costPrice?: number });
      const lineQty = Number(lineItem.quantity) || 1;
      const linePrice = Number(lineItem.price) || 0;
      const baseTotal =
        Number(lineItem.total) > 0 ? Number(lineItem.total) : lineQty * linePrice;
      const exclTax =
        lineItem.isTaxInclusive === false ? Number(lineItem.taxAmount) || 0 : 0;
      const lineTotal = baseTotal + exclTax;
      const lineCost =
        Number(lineItem.costPrice) > 0 ? Number(lineItem.costPrice) : target._defaultCost;

      target.grossQtySold += lineQty;
      target.grossRevenue += lineTotal;
      target.grossCost += lineCost * lineQty;
      target.bills += 1;

      target.matchedBills.push({
        entryType: 'SALE',
        stockDirection: 'OUT',
        docNumber: inv.invoiceNumber,
        docId: String(inv.id || inv._id || inv.invoiceNumber),
        date: inv.date || inv.createdAt,
        customerName: cleanCustomerName(inv.customer?.name) || '-',
        partyName: cleanCustomerName(inv.customer?.name) || '-',
        variantTitle: lineItem.variantTitle || '',
        quantity: lineQty,
        price: linePrice,
        total: lineTotal,
        mode: inv.paymentMode || 'Cash',
        docObj: inv,
      });
    });
  });

  filteredDateReturns.forEach((ret) => {
    (ret.items || []).forEach((retItem) => {
      const retQty = Number((retItem as { returnQty?: number }).returnQty ?? retItem.quantity) || 0;
      if (retQty <= 0) return;

      const target = getTargetRow(retItem as { id?: string; productId?: string; name?: string; costPrice?: number });
      const retPrice = Number((retItem as { rate?: number }).rate ?? retItem.price) || 0;
      const rawTotal = Number((retItem as { returnAmount?: number }).returnAmount ?? retItem.total);
      const retTotal = rawTotal > 0 ? rawTotal : retQty * retPrice;
      const retCost =
        Number(retItem.costPrice) > 0 ? Number(retItem.costPrice) : target._defaultCost;

      target.qtyReturned += retQty;
      target.returnedRevenue += retTotal;
      target.returnedCost += retCost * retQty;
      target.returns += 1;

      target.matchedBills.push({
        entryType: 'RETURN',
        stockDirection: 'IN',
        docNumber: ret.returnNumber || ret.id,
        parentInvoice: ret.originalInvoiceNumber || '',
        docId: String(ret.id || ret._id || ret.returnNumber),
        date: ret.date || ret.createdAt,
        customerName: cleanCustomerName(ret.customer?.name) || '-',
        partyName: cleanCustomerName(ret.customer?.name) || '-',
        variantTitle: retItem.variantTitle || '',
        quantity: retQty,
        price: retPrice,
        total: retTotal,
        mode: ret.refundMode || 'Cash',
        docObj: toReturnReceiptDoc(ret),
      });
    });
  });

  filteredDatePurchases.forEach((pur) => {
    (pur.items || []).forEach((purItem) => {
      const purQty = Number(purItem.quantity) || 0;
      if (purQty <= 0) return;

      const target = getTargetRow(purItem as { id?: string; productId?: string; barcode?: string; unit?: string; name?: string });
      const purPrice = Number(purItem.price ?? (purItem as { costPrice?: number }).costPrice) || 0;
      const rawTotal = Number(purItem.total);
      const exclTax =
        rawTotal <= 0 && purItem.isTaxInclusive === false ? Number(purItem.taxAmount) || 0 : 0;
      const purTotal =
        rawTotal > 0
          ? rawTotal
          : Math.max(0, purQty * purPrice - (Number(purItem.discount) || 0) + exclTax);

      target.qtyPurchased += purQty;
      target.grossPurchaseSpend += purTotal;
      target.purchasesCount += 1;

      const supplierName = pur.supplier?.name || 'Walk-in Supplier';
      target.matchedBills.push({
        entryType: 'PURCHASE',
        stockDirection: 'IN',
        docNumber: pur.purchaseNumber || pur.id,
        supplierInvoiceNumber: pur.supplierInvoiceNumber || '',
        docId: String(pur.id || pur._id || pur.purchaseNumber),
        date: pur.date || pur.createdAt,
        customerName: supplierName,
        partyName: supplierName,
        variantTitle: purItem.variantTitle || '',
        quantity: purQty,
        price: purPrice,
        total: purTotal,
        mode: pur.paymentMode || 'Cash',
        docObj: {
          ...pur,
          _docKind: 'purchase',
        },
      });
    });
  });

  filteredDatePurchaseReturns.forEach((pret) => {
    (pret.items || []).forEach((retItem) => {
      const retQty = Number((retItem as { returnQty?: number }).returnQty ?? retItem.quantity) || 0;
      if (retQty <= 0) return;

      const target = getTargetRow(retItem as { id?: string; productId?: string; name?: string });
      const retPrice = Number((retItem as { rate?: number }).rate ?? retItem.price) || 0;
      const rawTotal = Number((retItem as { returnAmount?: number }).returnAmount ?? retItem.total);
      const exclTax =
        rawTotal <= 0 && retItem.isTaxInclusive === false ? Number(retItem.taxAmount) || 0 : 0;
      const retTotal =
        rawTotal > 0
          ? rawTotal
          : Math.max(0, retQty * retPrice - (Number(retItem.discount) || 0) + exclTax);

      target.qtyPurchaseReturned += retQty;
      target.purchaseReturnedSpend += retTotal;
      target.purchaseReturnsCount += 1;

      const supplierName = pret.supplier?.name || 'Walk-in Supplier';
      target.matchedBills.push({
        entryType: 'PURCHASE_RETURN',
        stockDirection: 'OUT',
        docNumber: pret.returnNumber || pret.id,
        parentPurchase: pret.originalPurchaseNumber || '',
        docId: String(pret.id || pret._id || pret.returnNumber),
        date: pret.date || pret.createdAt,
        customerName: supplierName,
        partyName: supplierName,
        variantTitle: retItem.variantTitle || '',
        quantity: retQty,
        price: retPrice,
        total: retTotal,
        mode: pret.refundMode || 'Adjust Payable',
        docObj: {
          ...pret,
          _docKind: 'return',
        },
      });
    });
  });

  const itemLedgerRows = [...baseAccumulators, ...Array.from(customMap.values())]
    .map((r) => {
      r.matchedBills.sort(compareLedgerEntriesDesc);
      const netQtySold = Math.max(0, r.grossQtySold - r.qtyReturned);
      const revenue = Math.max(0, r.grossRevenue - r.returnedRevenue);
      const totalCost = Math.max(0, r.grossCost - r.returnedCost);
      const profit = Math.max(0, revenue - totalCost);
      const netQtyPurchased = Math.max(0, r.qtyPurchased - r.qtyPurchaseReturned);
      const netPurchaseSpend = Math.max(0, r.grossPurchaseSpend - r.purchaseReturnedSpend);
      const netStockMovement = round2(
        r.openingQty + r.qtyPurchased - r.qtyPurchaseReturned - r.grossQtySold + r.qtyReturned
      );
      const hasActivity =
        r.openingQty > 0 ||
        r.grossQtySold > 0 ||
        r.qtyReturned > 0 ||
        r.qtyPurchased > 0 ||
        r.qtyPurchaseReturned > 0;

      return {
        id: r.id,
        name: r.name,
        category: r.category,
        barcode: r.barcode,
        unit: r.unit,
        currentStock: r.currentStock,
        openingQty: round2(r.openingQty),
        openingValue: round2(r.openingValue),
        openingCount: r.openingCount,
        priorOpeningStock: round2(r.priorOpeningStock),
        qtySold: netQtySold,
        grossQtySold: r.grossQtySold,
        qtyReturned: r.qtyReturned,
        returnedRevenue: r.returnedRevenue,
        revenue,
        profit,
        bills: r.bills,
        returns: r.returns,
        qtyPurchased: r.qtyPurchased,
        qtyPurchaseReturned: r.qtyPurchaseReturned,
        netQtyPurchased,
        purchasesCount: r.purchasesCount,
        purchaseReturnsCount: r.purchaseReturnsCount,
        grossPurchaseSpend: r.grossPurchaseSpend,
        purchaseReturnedSpend: r.purchaseReturnedSpend,
        netPurchaseSpend,
        netStockMovement,
        matchedBills: r.matchedBills,
        hasActivity,
      };
    })
    .filter((r) => {
      const activeEntryTypes = Array.isArray(entryTypeFilter)
        ? entryTypeFilter.filter((t) => String(t).toLowerCase() !== 'all')
        : entryTypeFilter && entryTypeFilter !== 'all'
          ? [entryTypeFilter]
          : [];
      return (
        r.hasActivity &&
        (activeEntryTypes.length === 0 ||
          r.matchedBills.some((b) => activeEntryTypes.includes(b.entryType))) &&
        (!q ||
          r.name.toLowerCase().includes(q) ||
          r.barcode.toLowerCase().includes(q) ||
          r.category.toLowerCase().includes(q))
      );
    })
    .sort((a, b) => {
      if (b.qtySold !== a.qtySold) return b.qtySold - a.qtySold;
      const aAct = a.openingQty + a.grossQtySold + a.qtyReturned + a.qtyPurchased + a.qtyPurchaseReturned;
      const bAct = b.openingQty + b.grossQtySold + b.qtyReturned + b.qtyPurchased + b.qtyPurchaseReturned;
      if (bAct !== aAct) return bAct - aAct;
      if (b.revenue !== a.revenue) return b.revenue - a.revenue;
      return b.netPurchaseSpend - a.netPurchaseSpend;
    });

  const filteredReturns = filteredDateReturns.filter(
    (r) =>
      !q ||
      r.returnNumber?.toLowerCase().includes(q) ||
      r.originalInvoiceNumber?.toLowerCase().includes(q) ||
      r.customer?.name?.toLowerCase().includes(q) ||
      r.reason?.toLowerCase().includes(q)
  );

  const normPhone = (p?: string) => {
    const d = String(p || '').replace(/[^0-9]/g, '');
    return d.length > 10 ? d.slice(-10) : d;
  };

  const customerRows = (customers || [])
    .filter(
      (c) =>
        !q ||
        c.name?.toLowerCase().includes(q) ||
        c.phone?.toLowerCase().includes(q)
    )
    .map((c) => {
      const cId = String(c.id || c._id || '');
      const cPhone = normPhone(c.phone);
      const custInvs = filteredInvoices.filter((inv) => {
        const invCId = String(inv.customer?.id || '');
        const invPhone = normPhone(inv.customer?.phone);
        return (cId && invCId === cId) || (cPhone && invPhone && cPhone === invPhone);
      });
      const custRets = filteredDateReturns.filter((ret) => {
        const retCId = String(ret.customer?.id || '');
        const retPhone = normPhone(ret.customer?.phone);
        return (cId && retCId === cId) || (cPhone && retPhone && cPhone === retPhone);
      });
      const totalBilled = custInvs.reduce(
        (s, i) => s + (Number(i.grandTotal) || 0),
        0
      );
      const totalReturned = custRets.reduce(
        (s, r) => s + (Number(r.grandTotal) || 0),
        0
      );
      const dueInvoicesCount = custInvs.filter(
        (i) => (Number(i.dueAmount) || 0) > 0
      ).length;
      return {
        id: cId,
        name: c.name,
        phone: c.phone,
        invoicesCount: custInvs.length,
        dueInvoicesCount,
        returnsCount: custRets.length,
        totalBilled,
        totalReturned,
        netBilled: Math.max(0, totalBilled - totalReturned),
        balance: Number(c.balance) || 0,
        lastDate:
          custInvs.length > 0
            ? custInvs[0].date || custInvs[0].createdAt
            : c.lastTransactionDate,
        hasActivity: custInvs.length > 0 || custRets.length > 0,
      };
    })
    .sort((a, b) => {
      if (b.balance !== a.balance) return b.balance - a.balance;
      return b.totalBilled - a.totalBilled;
    });

  const stockSummary = {
    totalItems: (products || []).length,
    totalStock: (products || []).reduce((sum, p) => sum + (Number(p.stock) || 0), 0),
    totalCostValuation: (products || []).reduce(
      (sum, p) => sum + Math.max(0, Number(p.stock) || 0) * getProductUnitCost(p),
      0
    ),
    totalRetailValuation: (products || []).reduce(
      (sum, p) => sum + Math.max(0, Number(p.stock) || 0) * (Number(p.sellingPrice) || 0),
      0
    ),
    lowStockCount: (products || []).filter(isLowStockProduct).length,
    outOfStockCount: (products || []).filter(
      (p) => isStockTrackedProduct(p) && (Number(p.stock) || 0) <= 0
    ).length,
  };

  const itemLedgerSummary = {
    totalOpeningUnits: round2(itemLedgerRows.reduce((sum, r) => sum + (r.openingQty || 0), 0)),
    totalOpeningValue: round2(itemLedgerRows.reduce((sum, r) => sum + (r.openingValue || 0), 0)),
    openingCount: itemLedgerRows.reduce((sum, r) => sum + (r.openingCount || 0), 0),
    totalSoldUnits: itemLedgerRows.reduce((sum, r) => sum + r.grossQtySold, 0),
    totalReturnedUnits: itemLedgerRows.reduce((sum, r) => sum + r.qtyReturned, 0),
    totalItemRevenue: itemLedgerRows.reduce((sum, r) => sum + r.revenue, 0),
    totalReturnedAmount: itemLedgerRows.reduce((sum, r) => sum + r.returnedRevenue, 0),
    totalItemProfit: itemLedgerRows.reduce((sum, r) => sum + r.profit, 0),
    totalPurchasedUnits: itemLedgerRows.reduce((sum, r) => sum + r.qtyPurchased, 0),
    totalPurchaseReturnedUnits: itemLedgerRows.reduce((sum, r) => sum + r.qtyPurchaseReturned, 0),
    totalPurchaseSpend: itemLedgerRows.reduce((sum, r) => sum + r.netPurchaseSpend, 0),
    totalPurchaseReturnedAmount: itemLedgerRows.reduce((sum, r) => sum + r.purchaseReturnedSpend, 0),
    activeSoldItemsCount: itemLedgerRows.length,
    billsCount: filteredInvoices.length,
    returnsCount: filteredDateReturns.length,
    purchasesCount: filteredDatePurchases.length,
    purchaseReturnsCount: filteredDatePurchaseReturns.length,
  };

  const sellReturnSummary = {
    totalReturnsCount: filteredReturns.length,
    totalReturnedUnits: filteredReturns.reduce(
      (sum, r) =>
        sum +
        (r.items || []).reduce(
          (s, it) => s + (Number((it as { returnQty?: number }).returnQty ?? it.quantity) || 0),
          0
        ),
      0
    ),
    totalRefundAmount: filteredReturns.reduce((sum, r) => sum + (Number(r.grandTotal) || 0), 0),
    creditNoteAdjusted: filteredReturns
      .filter((r) => (r.refundMode || '').toLowerCase() === 'credit note')
      .reduce((sum, r) => sum + (Number(r.grandTotal) || 0), 0),
  };

  const customerLedgerSummary = {
    totalCustomers: (customers || []).length,
    totalOutstandingBalance: (customers || []).reduce(
      (sum, c) => sum + Math.max(0, Number(c.balance) || 0),
      0
    ),
    customersWithDue: (customers || []).filter((c) => (Number(c.balance) || 0) > 0).length,
    periodActiveCustomers: customerRows.filter((c) => c.hasActivity).length,
  };

  return {
    stockRows,
    itemLedgerRows,
    filteredReturns,
    customerRows,
    stockSummary,
    itemLedgerSummary,
    sellReturnSummary,
    customerLedgerSummary,
  };
}

const SELECTED_LEDGER_ENTRY_LABELS: Record<string, string> = {
  OPENING: 'Opening Stock',
  SALE: 'Sale',
  RETURN: 'Sell Return',
  PURCHASE: 'Purchase',
  PURCHASE_RETURN: 'Purchase Return',
};

export interface SelectedItemLedgerExportItem {
  id: string;
  name: string;
  category?: string;
  barcode?: string;
  unit?: string;
  currentStock: number;
  priorOpeningStock?: number;
  matchedBills: MatchedItemBill[];
}

export function buildSelectedItemLedgerExport({
  items = [],
  entryTypeFilter = 'all',
  rangeLabel = 'All Time',
  now = new Date(),
}: {
  items?: SelectedItemLedgerExportItem[];
  entryTypeFilter?: 'all' | ItemLedgerEntryType | ItemLedgerEntryType[];
  rangeLabel?: string;
  now?: Date;
} = {}) {
  const selectedItems = (Array.isArray(items) ? items : []).filter(Boolean);
  const activeEntryTypes = Array.isArray(entryTypeFilter)
    ? entryTypeFilter.filter((t) => String(t).toLowerCase() !== 'all')
    : entryTypeFilter && entryTypeFilter !== 'all'
      ? [entryTypeFilter]
      : [];

  const headers = [
    'Item Name',
    'Category',
    'Barcode',
    'Unit',
    'Date',
    'Entry Type',
    'Document #',
    'Reference',
    'Party / Particulars',
    'Variant',
    'In Qty (+)',
    'Out Qty (-)',
    'Running Stock',
    'Rate (₹)',
    'Amount (₹)',
    'Mode',
  ];

  const rows: Array<Array<string | number>> = [];
  selectedItems.forEach((item) => {
    const itemName = item.name || 'Unnamed Product';
    const itemCat = item.category || 'General';
    const itemBarcode = item.barcode || '';
    const itemUnit = item.unit || 'pcs';
    let runningStock = round2(item.priorOpeningStock || 0);
    let emittedCount = 0;

    if (runningStock !== 0) {
      rows.push([
        itemName,
        itemCat,
        itemBarcode,
        itemUnit,
        '',
        'Opening B/F',
        'B/F',
        '',
        `Brought Forward Balance (${rangeLabel})`,
        '',
        runningStock > 0 ? runningStock : 0,
        runningStock < 0 ? Math.abs(runningStock) : 0,
        runningStock,
        '',
        '',
        '',
      ]);
      emittedCount += 1;
    }

    const chronological = [...(Array.isArray(item.matchedBills) ? item.matchedBills : [])].sort(
      compareLedgerEntriesAsc
    );

    chronological.forEach((b) => {
      const isIn =
        b.stockDirection === 'IN' ||
        b.entryType === 'OPENING' ||
        b.entryType === 'PURCHASE' ||
        b.entryType === 'RETURN';
      const qty = round2(Number(b.quantity) || 0);
      const inQty = isIn ? qty : 0;
      const outQty = isIn ? 0 : qty;
      runningStock = round2(runningStock + inQty - outQty);

      if (activeEntryTypes.length > 0 && !activeEntryTypes.includes(b.entryType)) {
        return;
      }

      const refText = b.parentInvoice
        ? `vs ${b.parentInvoice}`
        : b.parentPurchase
          ? `vs ${b.parentPurchase}`
          : b.supplierInvoiceNumber
            ? `Bill: ${b.supplierInvoiceNumber}`
            : '';

      rows.push([
        itemName,
        itemCat,
        itemBarcode,
        itemUnit,
        b.date ? formatLedgerIsoDate(b.date) : '',
        SELECTED_LEDGER_ENTRY_LABELS[b.entryType] || b.entryType || 'Entry',
        b.docNumber || '',
        refText,
        b.partyName || b.customerName || '-',
        b.variantTitle || '',
        inQty,
        outQty,
        runningStock,
        round2(b.price).toFixed(2),
        round2(b.total).toFixed(2),
        b.mode || '',
      ]);
      emittedCount += 1;
    });

    if (emittedCount === 0) {
      rows.push([
        itemName,
        itemCat,
        itemBarcode,
        itemUnit,
        '',
        'No Activity',
        '-',
        '',
        `No transactions in ${rangeLabel}`,
        '',
        0,
        0,
        round2(item.currentStock),
        '0.00',
        '0.00',
        '-',
      ]);
    }
  });

  const stamp = formatLedgerIsoDate(now) || new Date().toISOString().slice(0, 10);
  const filename =
    selectedItems.length === 1
      ? `Item_Ledger_${slugifyFilePart(selectedItems[0].name)}_${stamp}.csv`
      : `Selected_Item_Ledger_${selectedItems.length}_Items_${stamp}.csv`;
  const xlsxFilename = filename.replace(/\.csv$/i, '.xlsx');
  const barcodeColumnIndex = 2;

  const csv =
    '\uFEFF' +
    [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((r) =>
        r
          .map((cell, colIdx) => escapeCsvCell(colIdx === barcodeColumnIndex ? formatCsvBarcodeCell(cell) : cell))
          .join(',')
      ),
    ].join('\n');

  return {
    headers,
    rows,
    csv,
    filename,
    xlsxFilename,
    barcodeColumnIndex,
  };
}
