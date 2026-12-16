import type {
  FinancialAccount,
  Invoice,
  Product,
  StoreSettings,
} from '../types';
import { formatUnitPrintLines } from './unitTracking';

const cleanCustomerName = (name?: string | null): string => {
  const clean = String(name || '').trim();
  return !clean || /^walk[-\s]?in(\s+customer(\s*\(general\))?)?$/i.test(clean) ? '' : clean;
};

export const GST_STATE_CODE_MAP: Record<string, string> = {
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

export const DEFAULT_INVOICE_TERMS: string[] = [
  '(1) Goods once sold will not be accepted return',
  '(2) In case of late payment interest 18% p.a. will be levied',
  '(3) Subject to Jurisdiction. E & O E.',
];

export type ReceiptFormat = 'thermal' | 'a4';

export interface A4LineItem {
  sr: number;
  name: string;
  subText: string;
  hsn: string;
  qty: number;
  qtyDisplay: string;
  unit: string;
  rate: number;
  rateDisplay: string;
  itemDiscount: number;
  itemDiscountDisplay: string;
  invDiscount: number;
  invDiscountDisplay: string;
  taxableAmount: number;
  taxableDisplay: string;
  gstRate: number;
  taxAmount: number;
  taxDisplay: string;
  total: number;
  totalDisplay: string;
}

export interface A4HsnSummaryRow {
  hsn: string;
  gstRate: number;
  taxableAmount: number;
  cgstRate: number;
  sgstRate: number;
  igstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  taxAmount: number;
}

export interface A4BankDetail {
  name: string;
  bankName: string;
  accountNumber: string;
  ifscCode: string;
  branchName: string;
}

export interface A4InvoiceViewModel {
  documentTitle: string;
  invoiceNumber: string;
  dateStr: string;
  dueDateStr: string;
  paymentTerm: string;
  notes: string;
  seller: {
    storeName: string;
    tagline: string;
    logoUrl: string;
    address: string;
    phone: string;
    email: string;
    website: string;
    gstin: string;
    pan: string;
    placeOfSupply: string;
  };
  buyer: {
    name: string;
    address: string;
    phone: string;
    email: string;
    gstin: string;
    pan: string;
    shippingAddress: string;
    deliveredTo: string;
  };
  items: A4LineItem[];
  totalQty: number;
  totalQtyDisplay: string;
  hsnRows: A4HsnSummaryRow[];
  hsnTotals: {
    taxableAmount: number;
    cgstAmount: number;
    sgstAmount: number;
    igstAmount: number;
    taxAmount: number;
  };
  totals: {
    basicAmount: number;
    shippingCharges: number;
    discount: number;
    cgst: number;
    sgst: number;
    igst: number;
    taxTotal: number;
    netPayable: number;
    paidAmount: number;
    dueAmount: number;
    isInterState: boolean;
    netPayableWords: string;
    taxAmountWords: string;
  };
  bankDetail: A4BankDetail | null;
  termsList: string[];
  upi: {
    upiId: string;
    upiUrl: string;
    showQr: boolean;
  };
}

function round2(n: unknown): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function formatIndianNumber(val: unknown): string {
  return (Number(val) || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatQtyNumber(val: unknown): string {
  const n = Number(val) || 0;
  return n % 1 === 0 ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');
}

export function formatUnitLabel(unit?: string): string {
  const raw = String(unit || '').trim();
  if (!raw) return 'Pcs';
  if (/^[a-z]+$/.test(raw)) {
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }
  return raw;
}

export function extractPanFromGstin(gstin?: string): string {
  const clean = String(gstin || '').trim().toUpperCase();
  if (/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]{3}$/.test(clean)) {
    return clean.slice(2, 12);
  }
  if (/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]/.test(clean) && clean.length >= 12) {
    return clean.slice(2, 12);
  }
  return '';
}

export function resolvePlaceOfSupplyFromGstin(gstin?: string): string {
  const clean = String(gstin || '').trim();
  if (clean.length >= 2) {
    const code = clean.slice(0, 2);
    if (GST_STATE_CODE_MAP[code]) return GST_STATE_CODE_MAP[code];
  }
  return '24-Gujarat';
}

export function formatInvoiceDateSlash(dateVal?: string): string {
  if (!dateVal) return '-';
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return '-';
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
}

export function resolveDefaultReceiptFormat(invoice?: Partial<Invoice> | null): ReceiptFormat {
  if (!invoice) return 'thermal';
  if (invoice.printFormat === 'a4') return 'a4';
  if (invoice.printFormat === 'thermal') return 'thermal';
  const source = String(invoice.source || '').trim().toLowerCase();
  if (
    source === 'add_sale' ||
    source === 'converted_quotation' ||
    source === 'converted_draft'
  ) {
    return 'a4';
  }
  const title = String(invoice.documentTitle || '').trim().toLowerCase();
  if (title.includes('quotation') || title.includes('draft')) {
    return 'a4';
  }
  return 'thermal';
}

export function resolveDefaultBankAccount(
  financialAccounts: Partial<FinancialAccount>[] = []
): A4BankDetail | null {
  const list = Array.isArray(financialAccounts) ? financialAccounts : [];
  const activeBanks = list.filter((acc) => {
    if (!acc) return false;
    const accountType = String(acc.accountType || '').trim().toUpperCase();
    const status = String(acc.status || 'ACTIVE').trim().toUpperCase();
    if (accountType !== 'BANK' || status === 'INACTIVE') return false;
    const name = String(acc.name || '').trim();
    const bankName = String(acc.bankName || '').trim();
    const accountNumber = String(acc.accountNumber || '').trim();
    const ifscCode = String(acc.ifscCode || '').trim();
    const branchName = String(acc.branchName || '').trim();
    return Boolean(bankName || accountNumber || ifscCode || branchName || name);
  });
  if (activeBanks.length === 0) return null;
  const preferred =
    activeBanks.find((acc) => Boolean(acc.isDefault)) ||
    activeBanks.find((acc) =>
      Boolean(
        String(acc.bankName || '').trim() ||
        String(acc.accountNumber || '').trim() ||
        String(acc.ifscCode || '').trim() ||
        String(acc.branchName || '').trim()
      )
    ) ||
    activeBanks[0];
  const name = String(preferred.name || '').trim();
  const bankName = String(preferred.bankName || '').trim();
  return {
    name,
    bankName: bankName || name,
    accountNumber: String(preferred.accountNumber || '').trim(),
    ifscCode: String(preferred.ifscCode || '').trim().toUpperCase(),
    branchName: String(preferred.branchName || '').trim(),
  };
}

export function amountToIndianRupeesWords(amount: unknown): string {
  const num = Math.abs(Number(amount) || 0);
  const whole = Math.floor(num);
  const paise = Math.round((num - whole) * 100);

  const ones = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const tens = [
    '',
    '',
    'Twenty',
    'Thirty',
    'Forty',
    'Fifty',
    'Sixty',
    'Seventy',
    'Eighty',
    'Ninety',
  ];

  const twoDigits = (n: number): string => {
    if (n < 20) return ones[n];
    return tens[Math.floor(n / 10)] + (n % 10 ? ` ${ones[n % 10]}` : '');
  };

  const threeDigits = (n: number): string => {
    let out = '';
    let rem = n;
    if (rem >= 100) {
      out += `${ones[Math.floor(rem / 100)]} Hundred`;
      rem %= 100;
      if (rem > 0) out += ' ';
    }
    if (rem > 0) out += twoDigits(rem);
    return out;
  };

  const convertInt = (n: number): string => {
    if (n === 0) return 'Zero';
    let rem = n;
    const crore = Math.floor(rem / 10000000);
    rem %= 10000000;
    const lakh = Math.floor(rem / 100000);
    rem %= 100000;
    const thousand = Math.floor(rem / 1000);
    rem %= 1000;

    const parts: string[] = [];
    if (crore > 0) parts.push(`${convertInt(crore)} Crore`);
    if (lakh > 0) parts.push(`${twoDigits(lakh)} ${lakh === 1 ? 'Lakh' : 'Lakhs'}`);
    if (thousand > 0) parts.push(`${twoDigits(thousand)} Thousand`);
    if (rem > 0) parts.push(threeDigits(rem));
    return parts.join(' ').trim();
  };

  const rupeesPart = `${convertInt(whole)} Rupees`;
  if (paise > 0) {
    return `${rupeesPart} and ${twoDigits(paise)} Paise Only`;
  }
  return `${rupeesPart} Only`;
}

export function sanitizeWebsiteUrl(raw?: string): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (/^https?:\/\/[^\s<>'"]+$/i.test(val)) return val;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/[^\s<>'"]*)?$/i.test(val)) return `https://${val}`;
  return '';
}

export function buildA4InvoiceData(
  invoice?: Partial<Invoice> | null,
  settings?: Partial<StoreSettings> | null,
  financialAccounts: Partial<FinancialAccount>[] = [],
  products: Partial<Product>[] = []
): A4InvoiceViewModel {
  const safeInv = invoice || {};
  const safeSettings = settings || {};
  const rawItems = Array.isArray(safeInv.items) ? safeInv.items : [];

  const productMap = new Map<string, Partial<Product>>();
  if (Array.isArray(products)) {
    products.forEach((p) => {
      const pid = String(p?.id || p?._id || '');
      if (pid) productMap.set(pid, p);
    });
  }

  const grossLinesTotal = rawItems.reduce((sum, it) => {
    const qty = Math.max(0.0001, Number(it?.quantity) || 1);
    const price = Math.max(0, Number(it?.price) || 0);
    const lineGross = Number(it?.total) > 0 ? Number(it.total) : price * qty;
    return sum + lineGross;
  }, 0);

  const invoiceDiscount = Math.max(0, Number(safeInv.discount) || 0);
  const taxableRatio =
    grossLinesTotal > 0 && invoiceDiscount > 0
      ? Math.max(0, Math.min(1, (grossLinesTotal - invoiceDiscount) / grossLinesTotal))
      : 1;

  const isInterState =
    Number(safeInv.igst || 0) > 0 ||
    (Boolean((safeInv as { isInterState?: boolean }).isInterState) &&
      Number(safeInv.cgst || 0) === 0 &&
      Number(safeInv.sgst || 0) === 0);

  const normalizedItems: A4LineItem[] = [];
  const unitSet = new Set<string>();
  let totalQty = 0;

  rawItems.forEach((it, index) => {
    const qty = Math.max(0, Number(it?.quantity) || 0) || 1;
    totalQty += qty;

    const prod = it?.id ? productMap.get(String(it.id)) : undefined;
    const unitLabel = formatUnitLabel(it?.unit || prod?.unit || 'Pcs');
    unitSet.add(unitLabel);

    const price = Math.max(0, Number(it?.price) || 0);
    const originalPrice = Number(it?.originalPrice) > 0 ? Number(it.originalPrice) : price;
    const gstRate = Math.max(0, Number(it?.gstRate) || 0);
    const isInclusive = Boolean(it?.isTaxInclusive);
    const lineGross = Number(it?.total) > 0 ? Number(it.total) : round2(price * qty);

    const divisor = isInclusive && gstRate > 0 ? 1 + gstRate / 100 : 1;
    const baseSellingTotal = lineGross / divisor;
    const nominalOrigTotal = (originalPrice * qty) / divisor;
    const rawRateUnit = originalPrice > price ? originalPrice / divisor : price / divisor;

    let itemDiscount = 0;
    if (nominalOrigTotal > baseSellingTotal + 0.005) {
      itemDiscount = round2(nominalOrigTotal - baseSellingTotal);
    } else if (Number(it?.discount) > 0 && lineGross < price * qty - 0.005) {
      itemDiscount = round2((price * qty - lineGross) / divisor);
    }

    const invDiscount = round2(baseSellingTotal * (1 - taxableRatio));
    const taxableAmount = round2(baseSellingTotal * taxableRatio);

    const rawTaxBeforeInvDisc =
      isInclusive && gstRate > 0
        ? (lineGross * gstRate) / (100 + gstRate)
        : lineGross * (gstRate / 100);
    const taxAmount = round2(rawTaxBeforeInvDisc * taxableRatio);
    const lineTotal = round2(taxableAmount + taxAmount);

    let mainName = String(it?.name || 'Item').trim();
    const variantTitle = String(it?.variantTitle || '').trim();
    if (variantTitle && !mainName.toLowerCase().includes(variantTitle.toLowerCase())) {
      mainName = `${mainName} (${variantTitle})`;
    }
    const unitLines = formatUnitPrintLines(it?.unitSnapshots, it?.trackingType);
    const subText = [String(it?.description || '').trim(), unitLines].filter(Boolean).join('\n');

    const ratePercentDisplay = gstRate % 1 === 0 ? String(gstRate) : gstRate.toFixed(1);

    normalizedItems.push({
      sr: index + 1,
      name: mainName,
      subText,
      hsn: String(it?.hsnCode || '').trim() || '-',
      qty,
      qtyDisplay: `${formatQtyNumber(qty)} ${unitLabel}`,
      unit: unitLabel,
      rate: round2(rawRateUnit),
      rateDisplay: formatIndianNumber(rawRateUnit),
      itemDiscount,
      itemDiscountDisplay: formatIndianNumber(itemDiscount),
      invDiscount,
      invDiscountDisplay: formatIndianNumber(invDiscount),
      taxableAmount,
      taxableDisplay: formatIndianNumber(taxableAmount),
      gstRate,
      taxAmount,
      taxDisplay: `${formatIndianNumber(taxAmount)} (${ratePercentDisplay}%)`,
      total: lineTotal,
      totalDisplay: formatIndianNumber(lineTotal),
    });
  });

  const hsnMap = new Map<string, A4HsnSummaryRow>();
  normalizedItems.forEach((row) => {
    const key = `${row.hsn}__${row.gstRate}`;
    if (!hsnMap.has(key)) {
      hsnMap.set(key, {
        hsn: row.hsn,
        gstRate: row.gstRate,
        taxableAmount: 0,
        cgstRate: isInterState ? 0 : round2(row.gstRate / 2),
        sgstRate: isInterState ? 0 : round2(row.gstRate / 2),
        igstRate: isInterState ? row.gstRate : 0,
        cgstAmount: 0,
        sgstAmount: 0,
        igstAmount: 0,
        taxAmount: 0,
      });
    }
    const entry = hsnMap.get(key)!;
    entry.taxableAmount = round2(entry.taxableAmount + row.taxableAmount);
    entry.taxAmount = round2(entry.taxAmount + row.taxAmount);
    if (isInterState) {
      entry.igstAmount = round2(entry.igstAmount + row.taxAmount);
    } else {
      const half = round2(row.taxAmount / 2);
      entry.cgstAmount = round2(entry.cgstAmount + half);
      entry.sgstAmount = round2(entry.sgstAmount + (row.taxAmount - half));
    }
  });

  const hsnRows = Array.from(hsnMap.values());
  const summedTaxable = round2(normalizedItems.reduce((s, r) => s + r.taxableAmount, 0));
  const summedTax = round2(normalizedItems.reduce((s, r) => s + r.taxAmount, 0));

  const basicAmount =
    safeInv.subTotal !== undefined && safeInv.subTotal !== null && Number(safeInv.subTotal) > 0
      ? round2(Number(safeInv.subTotal))
      : summedTaxable;

  const shippingCharges = Math.max(0, round2(Number(safeInv.shippingCharges) || 0));
  const taxTotal =
    safeInv.taxTotal !== undefined && safeInv.taxTotal !== null
      ? round2(Number(safeInv.taxTotal))
      : summedTax;

  let cgst = 0;
  let sgst = 0;
  let igst = 0;
  if (isInterState) {
    igst = Number(safeInv.igst) > 0 ? round2(Number(safeInv.igst)) : taxTotal;
  } else if (Number(safeInv.cgst) > 0 || Number(safeInv.sgst) > 0) {
    cgst = round2(Number(safeInv.cgst) || 0);
    sgst = round2(Number(safeInv.sgst) || 0);
  } else if (taxTotal > 0) {
    cgst = round2(taxTotal / 2);
    sgst = round2(taxTotal - cgst);
  }

  const netPayable =
    safeInv.grandTotal !== undefined && safeInv.grandTotal !== null
      ? round2(Number(safeInv.grandTotal))
      : round2(basicAmount + shippingCharges + taxTotal);

  if (hsnRows.length === 1) {
    if (Math.abs(hsnRows[0].taxableAmount - basicAmount) <= 0.05) {
      hsnRows[0].taxableAmount = basicAmount;
    }
    if (!isInterState && Math.abs(hsnRows[0].cgstAmount + hsnRows[0].sgstAmount - (cgst + sgst)) <= 0.05) {
      hsnRows[0].cgstAmount = cgst;
      hsnRows[0].sgstAmount = sgst;
      hsnRows[0].taxAmount = round2(cgst + sgst);
    } else if (isInterState && Math.abs(hsnRows[0].igstAmount - igst) <= 0.05) {
      hsnRows[0].igstAmount = igst;
      hsnRows[0].taxAmount = igst;
    }
  }

  const hsnTotals = hsnRows.reduce(
    (acc, r) => ({
      taxableAmount: round2(acc.taxableAmount + r.taxableAmount),
      cgstAmount: round2(acc.cgstAmount + r.cgstAmount),
      sgstAmount: round2(acc.sgstAmount + r.sgstAmount),
      igstAmount: round2(acc.igstAmount + r.igstAmount),
      taxAmount: round2(acc.taxAmount + r.taxAmount),
    }),
    { taxableAmount: 0, cgstAmount: 0, sgstAmount: 0, igstAmount: 0, taxAmount: 0 }
  );

  const singleUnit = unitSet.size === 1 ? Array.from(unitSet)[0] : '';
  const totalQtyStr = formatQtyNumber(totalQty);
  const totalQtyDisplay = singleUnit ? `${totalQtyStr}(${singleUnit})` : totalQtyStr;

  const sellerGstin = String(safeSettings.gstin || '').trim().toUpperCase();
  const sellerPan =
    String(safeSettings.pan || '').trim().toUpperCase() || extractPanFromGstin(sellerGstin);
  const buyerGstin = String(safeInv.customer?.gstin || '').trim().toUpperCase();
  const buyerPan =
    String((safeInv.customer as { pan?: string })?.pan || '').trim().toUpperCase() ||
    extractPanFromGstin(buyerGstin);

  const cleanPhoneNum = String(safeSettings.phone || '').replace(/[^0-9]/g, '');
  const displayUpiId =
    String(safeSettings.upiVpa || '').trim() ||
    (cleanPhoneNum ? `${cleanPhoneNum.slice(-10)}@upi` : '');

  const dueVal = round2(Number(safeInv.dueAmount) || 0);
  const paidVal = dueVal > 0 ? round2(Number(safeInv.paidAmount) || 0) : netPayable;
  const upiAmount = dueVal > 0 ? dueVal : netPayable;
  const storeName = String(safeSettings.storeName || '').trim();
  const upiUrl = displayUpiId
    ? `upi://pay?pa=${encodeURIComponent(displayUpiId)}&pn=${encodeURIComponent(
        storeName
      )}&am=${upiAmount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(
        `Inv ${safeInv.invoiceNumber || ''}`
      )}`
    : '';

  const customTerms = String(safeSettings.invoiceTerms || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const termsList = customTerms.length > 0 ? customTerms : DEFAULT_INVOICE_TERMS;

  let documentTitle = 'TAX INVOICE';
  if (safeInv.isReturn) {
    documentTitle = String(safeInv.documentTitle || 'CREDIT NOTE / SALES RETURN').toUpperCase();
  } else if (safeInv.documentTitle) {
    documentTitle = String(safeInv.documentTitle).toUpperCase();
  }

  return {
    documentTitle,
    invoiceNumber: String(safeInv.invoiceNumber || '-'),
    dateStr: formatInvoiceDateSlash(safeInv.date),
    dueDateStr: safeInv.dueDate ? formatInvoiceDateSlash(safeInv.dueDate) : '',
    paymentTerm: String(safeInv.paymentTerm || '').trim(),
    notes: String(safeInv.notes || '').trim(),
    seller: {
      storeName,
      tagline: String(safeSettings.tagline || '').trim(),
      logoUrl: String(safeSettings.logoUrl || '').trim(),
      address: String(safeSettings.address || '').trim(),
      phone: String(safeSettings.phone || '').trim(),
      email: String(safeSettings.email || '').trim(),
      website: sanitizeWebsiteUrl(safeSettings.website),
      gstin: sellerGstin,
      pan: sellerPan,
      placeOfSupply: resolvePlaceOfSupplyFromGstin(sellerGstin),
    },
    buyer: {
      name: cleanCustomerName(safeInv.customer?.name),
      address: String(safeInv.customer?.address || '').trim(),
      phone: String(safeInv.customer?.phone || '').trim(),
      email: String(safeInv.customer?.email || '').trim(),
      gstin: buyerGstin,
      pan: buyerPan,
      shippingAddress: String(safeInv.shippingAddress || '').trim(),
      deliveredTo: String(safeInv.deliveredTo || '').trim(),
    },
    items: normalizedItems,
    totalQty,
    totalQtyDisplay,
    hsnRows,
    hsnTotals,
    totals: {
      basicAmount,
      shippingCharges,
      discount: invoiceDiscount,
      cgst,
      sgst,
      igst,
      taxTotal,
      netPayable,
      paidAmount: paidVal,
      dueAmount: dueVal,
      isInterState,
      netPayableWords: amountToIndianRupeesWords(netPayable),
      taxAmountWords: amountToIndianRupeesWords(isInterState ? igst : round2(cgst + sgst)),
    },
    bankDetail: resolveDefaultBankAccount(financialAccounts),
    termsList,
    upi: {
      upiId: displayUpiId,
      upiUrl,
      showQr: Boolean(!safeInv.isReturn && displayUpiId),
    },
  };
}
