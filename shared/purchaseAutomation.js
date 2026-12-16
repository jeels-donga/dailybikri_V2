/**
 * Shared Purchase Management Automation Engine (Pure ESM, zero runtime dependencies)
 * Used across Backend API, Web Client, and Node Test Suite:
 * 1. Purchase Entry line item, discount, GST ITC & shipping breakdown
 * 2. Purchase Return (Debit Note) breakdown
 * 3. Purchase Due Aging summary (reusing invoiceAutomation aging rules)
 * 4. Purchase History, Supplier Summary, Item Purchase Ledger & GSTR-2 ITC summary
 */

import {
  GST_STATE_MAP,
  cleanDigits,
  computeAgingSummary,
  computeDueDate,
  computeInvoiceAging,
  formatDisplayDateIN,
  formatIsoDate
} from './invoiceAutomation.js';

export const PURCHASE_PAYMENT_MODES = [
  'Cash',
  'UPI',
  'Bank Transfer',
  'Card',
  'Cheque',
  'Credit'
];

export const PURCHASE_RETURN_MODES = [
  'Adjust Payable',
  'Debit Note',
  'Cash',
  'UPI',
  'Bank Transfer',
  'Cheque'
];

export const PURCHASE_RETURN_REASONS = [
  'Damaged / Defective Goods',
  'Wrong Item Supplied',
  'Expired / Near Expiry',
  'Excess Quantity Supplied',
  'Quality Mismatch',
  'Price Discrepancy',
  'Other'
];

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function normalizePhoneTail(phone) {
  const digits = cleanDigits(phone);
  return digits.length > 10 ? digits.slice(-10) : digits;
}

function resolveStateLabel(gstin = '', fallbackState = '24-Gujarat') {
  const clean = String(gstin || '').trim().toUpperCase();
  if (clean.length >= 2) {
    const code = clean.slice(0, 2);
    if (GST_STATE_MAP[code]) return GST_STATE_MAP[code];
  }
  return fallbackState;
}

/**
 * Resolve the due date shown when an existing purchase is opened for editing.
 * A stored due date that matches the auto-computed date is treated as automatic,
 * so changing the purchase date or payment term keeps it in sync. A custom due
 * date is preserved until the user changes it.
 */
export function resolvePurchaseDueDateOnEdit({ date, paymentTerm = 'Due on Receipt', dueDate = null } = {}) {
  const autoDueDate = formatIsoDate(computeDueDate(date || new Date(), paymentTerm));
  const storedDueDate = dueDate ? formatIsoDate(dueDate) : '';
  return {
    dueDate: storedDueDate || autoDueDate,
    isManual: Boolean(storedDueDate) && storedDueDate !== autoDueDate
  };
}

/**
 * Resolve the due date for a purchase update. When the purchase date or payment
 * term changes and the old due date was auto-derived, the submitted stale due
 * date is ignored and a fresh one is computed.
 */
export function resolvePurchaseDueDateUpdate({
  currentDate,
  currentPaymentTerm = 'Due on Receipt',
  currentDueDate = null,
  nextDate,
  nextPaymentTerm = 'Due on Receipt',
  submittedDueDate = undefined
} = {}) {
  const currentMeta = resolvePurchaseDueDateOnEdit({
    date: currentDate,
    paymentTerm: currentPaymentTerm,
    dueDate: currentDueDate
  });
  const dateChanged = new Date(nextDate || 0).getTime() !== new Date(currentDate || 0).getTime();
  const termChanged = String(nextPaymentTerm || '') !== String(currentPaymentTerm || '');
  const submittedIso = submittedDueDate ? formatIsoDate(submittedDueDate) : '';

  let explicitDueDate;
  if (!currentMeta.isManual && (dateChanged || termChanged) && (!submittedIso || submittedIso === currentMeta.dueDate)) {
    // The client only echoed the old auto due date; let the new date/term drive it.
    explicitDueDate = null;
  } else if (submittedDueDate === '') {
    explicitDueDate = null;
  } else if (submittedDueDate !== undefined && submittedDueDate !== null) {
    explicitDueDate = submittedDueDate;
  } else if (currentMeta.isManual) {
    explicitDueDate = currentDueDate;
  } else {
    explicitDueDate = null;
  }

  return {
    dueDate: computeDueDate(nextDate, nextPaymentTerm, explicitDueDate),
    isManual: Boolean(explicitDueDate)
  };
}

/**
 * Compute line items, item discounts, bill discount, GST input tax, and freight/shipping charges for a purchase entry.
 */
export function computePurchaseBreakdown({
  items = [],
  discount = 0,
  discountType = 'flat',
  discountValue = 0,
  isInterState = false,
  shippingCharges = 0
} = {}) {
  let grossAmount = 0;
  let totalTax = 0;
  let totalTaxable = 0;
  const calculatedItems = [];

  for (const item of items || []) {
    const qty = Math.max(0, Number(item.quantity) || 0);
    if (qty <= 0) continue;
    const price = Math.max(0, Number(item.price ?? item.costPrice) || 0);
    const rawLineGross = price * qty;
    const itemDisc = Math.min(rawLineGross, Math.max(0, Number(item.discount) || 0));
    const lineTotal = round2(Math.max(0, rawLineGross - itemDisc));
    grossAmount += lineTotal;

    const gstRate = Math.max(0, Number(item.gstRate) || 0);
    const isInclusive = item.isTaxInclusive !== undefined
      ? Boolean(item.isTaxInclusive)
      : (item.taxType !== undefined ? item.taxType === 'inclusive' : false);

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
      hsnCode: String(item.hsnCode || item.hsn || '').trim(),
      sku: String(item.sku || '').trim(),
      barcode: String(item.barcode || '').trim(),
      unit: String(item.unit || 'pcs').trim(),
      quantity: qty,
      price: round2(price),
      mrp: Number(item.mrp || item.originalPrice) || 0,
      sellingPrice: Number(item.sellingPrice) || 0,
      discount: round2(itemDisc),
      gstRate,
      isTaxInclusive: isInclusive,
      taxAmount: round2(taxAmt),
      total: round2(isInclusive ? lineTotal : lineTotal + taxAmt),
      batchNumber: String(item.batchNumber || '').trim(),
      expiryDate: String(item.expiryDate || '').trim(),
      trackingType: item.trackingType === 'imei' || item.trackingType === 'serial' ? item.trackingType : 'none',
      condition: item.condition === 'used' ? 'used' : 'new',
      warrantyMonths: Math.max(0, Math.floor(Number(item.warrantyMonths) || 0)),
      units: Array.isArray(item.units)
        ? item.units.map((u) => ({
            unitId: String(u?.unitId || '').trim(),
            serialNumber: String(u?.serialNumber || '').trim(),
            imei2: String(u?.imei2 || '').trim(),
            srNo: String(u?.srNo || '').trim(),
            batteryHealth: (u?.batteryHealth !== undefined && u?.batteryHealth !== null && String(u.batteryHealth) !== '')
              ? Number(u.batteryHealth)
              : null,
            grade: String(u?.grade || '').trim().toUpperCase(),
            sellerName: String(u?.sellerName || '').trim(),
            sellerPhone: String(u?.sellerPhone || '').trim(),
            sellerIdProofType: String(u?.sellerIdProofType || '').trim(),
            sellerIdProofNumber: String(u?.sellerIdProofNumber || '').trim()
          }))
        : [],
      updateCostPrice: item.updateCostPrice !== undefined ? Boolean(item.updateCostPrice) : true,
      updateSellingPrice: Boolean(item.updateSellingPrice)
    });
  }

  let discountAmount = Math.max(0, Number(discount) || 0);
  const rawDiscountVal = Math.max(0, Number(discountValue) || 0);
  if (discountType === 'percentage' && rawDiscountVal > 0 && grossAmount > 0) {
    discountAmount = round2((grossAmount * Math.min(100, rawDiscountVal)) / 100);
  }
  discountAmount = Math.min(grossAmount, round2(discountAmount));

  const taxableRatio = grossAmount > 0 && discountAmount > 0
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
    grandTotal
  };
}

/**
 * Compute line items and taxes for a purchase return (debit note).
 */
export function computePurchaseReturnBreakdown({ items = [], isInterState = false } = {}) {
  let subtotalGross = 0;
  let totalItemDiscount = 0;
  let totalTaxable = 0;
  let totalTax = 0;
  const calculatedItems = [];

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
            imei2: String(u?.imei2 || '').trim()
          }))
        : []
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
    grandTotal
  };
}

export function computePurchaseAging(purchase, now = new Date()) {
  if (purchase?.status === 'DRAFT') {
    return {
      isDue: false,
      isOverdue: false,
      daysOverdue: 0,
      dueAmount: 0,
      dueDate: purchase?.date ? new Date(purchase.date) : new Date(now),
      dueDateIso: formatIsoDate(purchase?.date || now),
      bucket: 'Draft'
    };
  }
  return computeInvoiceAging(purchase, now);
}

export function computePurchaseAgingSummary(purchases = [], now = new Date()) {
  const nonDraft = (purchases || []).filter((p) => p?.status !== 'DRAFT');
  return computeAgingSummary(nonDraft, now);
}

export function getPurchaseDateRangeBounds(range = 'all', now = new Date(), customStartDate = '', customEndDate = '') {
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  const endOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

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
  if (range === 'custom') {
    const start = customStartDate ? startOfDay(new Date(customStartDate)) : null;
    const end = customEndDate ? endOfDay(new Date(customEndDate)) : null;
    return {
      start: start && !Number.isNaN(start.getTime()) ? start : null,
      end: end && !Number.isNaN(end.getTime()) ? end : null,
      label: 'Custom Range'
    };
  }
  return { start: null, end: null, label: 'All Time' };
}

function isWithinBounds(dateVal, start, end) {
  if (!start && !end) return true;
  if (!dateVal) return false;
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return false;
  if (start && d < start) return false;
  if (end && d > end) return false;
  return true;
}

/**
 * Aggregate comprehensive Purchase History, Supplier Summary, Item Purchase History,
 * Unified Timeline, and GSTR-2 / Input Tax Credit (ITC) report.
 */
export function computePurchaseHistoryReport({
  purchases = [],
  purchaseReturns = [],
  purchasePayments = [],
  suppliers = [],
  products = [],
  settings = {},
  range = 'all',
  customStartDate = '',
  customEndDate = '',
  now = new Date()
} = {}) {
  const { start, end } = getPurchaseDateRangeBounds(range, now, customStartDate, customEndDate);
  const storeState = resolveStateLabel(settings?.gstin, '24-Gujarat');

  const periodPurchasesAll = (purchases || []).filter((p) => isWithinBounds(p.date || p.createdAt, start, end));
  const finalPurchases = periodPurchasesAll.filter((p) => p.status !== 'DRAFT');
  const draftPurchases = periodPurchasesAll.filter((p) => p.status === 'DRAFT');
  const periodReturns = (purchaseReturns || []).filter((r) => isWithinBounds(r.date || r.createdAt, start, end));
  const periodPayments = (purchasePayments || []).filter((pm) => isWithinBounds(pm.date || pm.createdAt, start, end));

  const supplierLookupById = new Map();
  const supplierLookupByPhone = new Map();
  const supplierLookupByName = new Map();
  (suppliers || []).forEach((s) => {
    const sid = String(s.id || s._id || '');
    if (sid) supplierLookupById.set(sid, s);
    const pTail = normalizePhoneTail(s.phone);
    if (pTail) supplierLookupByPhone.set(pTail, s);
    const nm = String(s.name || '').trim().toLowerCase();
    if (nm) supplierLookupByName.set(nm, s);
  });

  const resolveSupplier = (supObj = {}) => {
    const sid = String(supObj.id || '');
    if (sid && sid !== 'walk-in' && supplierLookupById.has(sid)) {
      return supplierLookupById.get(sid);
    }
    const pTail = normalizePhoneTail(supObj.phone);
    if (pTail && supplierLookupByPhone.has(pTail)) {
      return supplierLookupByPhone.get(pTail);
    }
    const nm = String(supObj.name || '').trim().toLowerCase();
    if (nm && nm !== 'walk-in supplier' && supplierLookupByName.has(nm)) {
      return supplierLookupByName.get(nm);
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

  const paymentModeSplit = {
    Cash: 0,
    UPI: 0,
    'Bank Transfer': 0,
    Card: 0,
    Cheque: 0,
    Credit: 0
  };

  const addModeSplit = (mode, amount) => {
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

  const supplierAggMap = new Map();
  const ensureSupplierAgg = (supObj = {}) => {
    const matched = resolveSupplier(supObj);
    const key = matched
      ? `sup_${String(matched.id || matched._id)}`
      : (supObj.id && supObj.id !== 'walk-in'
        ? `sup_${supObj.id}`
        : `walkin_${String(supObj.name || 'Walk-in Supplier').trim().toLowerCase()}`);

    if (!supplierAggMap.has(key)) {
      supplierAggMap.set(key, {
        key,
        id: matched ? String(matched.id || matched._id) : (supObj.id || 'walk-in'),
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
        matchedBills: []
      });
    }
    return supplierAggMap.get(key);
  };

  // Seed registered suppliers so zero-activity suppliers are visible in Supplier Summary
  (suppliers || []).forEach((s) => {
    ensureSupplierAgg({ id: String(s.id || s._id), name: s.name, phone: s.phone, gstin: s.gstin });
  });

  const itemAggMap = new Map();
  const productLookup = new Map();
  (products || []).forEach((p) => {
    const pid = String(p.id || p._id || '');
    if (pid) productLookup.set(pid, p);
  });

  const b2bRows = [];
  const unregisteredRows = [];
  const hsnMap = new Map();
  const debitNoteRows = [];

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
    const pDate = p.date || p.createdAt;
    if (pDate && (!supAgg.lastPurchaseDate || new Date(pDate) > new Date(supAgg.lastPurchaseDate))) {
      supAgg.lastPurchaseDate = pDate;
    }
    supAgg.matchedBills.push({
      id: p.id || p._id,
      entryType: 'PURCHASE',
      documentNumber: p.purchaseNumber,
      supplierInvoiceNumber: p.supplierInvoiceNumber || '',
      date: pDate,
      amount: gTotal,
      paidAmount: paid,
      dueAmount: due,
      status: p.status
    });

    const matchedSup = resolveSupplier(p.supplier);
    const supGstin = String(p.supplier?.gstin || matchedSup?.gstin || '').trim().toUpperCase();
    const pos = resolveStateLabel(supGstin, storeState);
    const taxableVal = round2(p.subTotal || Math.max(0, gTotal - p.taxTotal - (Number(p.shippingCharges) || 0)));

    if (supGstin.length >= 15) {
      b2bRows.push({
        gstin: supGstin,
        supplierName: p.supplier?.name || matchedSup?.name || 'Registered Supplier',
        purchaseNumber: p.purchaseNumber,
        supplierInvoiceNumber: p.supplierInvoiceNumber || '',
        date: pDate,
        dateDisplay: formatDisplayDateIN(pDate),
        placeOfSupply: pos,
        taxableValue: taxableVal,
        cgst: pCgst,
        sgst: pSgst,
        igst: pIgst,
        taxTotal: round2(pCgst + pSgst + pIgst),
        invoiceValue: gTotal
      });
    } else {
      unregisteredRows.push({
        supplierName: p.supplier?.name || 'Unregistered Supplier',
        purchaseNumber: p.purchaseNumber,
        supplierInvoiceNumber: p.supplierInvoiceNumber || '',
        date: pDate,
        dateDisplay: formatDisplayDateIN(pDate),
        placeOfSupply: pos,
        taxableValue: taxableVal,
        cgst: pCgst,
        sgst: pSgst,
        igst: pIgst,
        invoiceValue: gTotal
      });
    }

    (p.items || []).forEach((it) => {
      const qty = Math.max(0, Number(it.quantity) || 0);
      totalUnitsPurchased = round2(totalUnitsPurchased + qty);
      const lineTotal = round2(it.total || (Number(it.price) || 0) * qty);
      const taxAmt = round2(it.taxAmount);

      const itemKey = it.id
        ? `${it.id}__${it.variantId || ''}`
        : `name__${String(it.name || 'Item').trim().toLowerCase()}`;
      if (!itemAggMap.has(itemKey)) {
        const prod = it.id ? productLookup.get(String(it.id)) : null;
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
          totalTax: 0,
          lastCostPrice: Number(it.price) || 0,
          lastPurchaseDate: pDate,
          avgCostPrice: 0,
          matchedBills: []
        });
      }
      const ia = itemAggMap.get(itemKey);
      ia.qtyPurchased = round2(ia.qtyPurchased + qty);
      ia.totalSpend = round2(ia.totalSpend + lineTotal);
      ia.totalTax = round2(ia.totalTax + taxAmt);
      if (pDate && (!ia.lastPurchaseDate || new Date(pDate) >= new Date(ia.lastPurchaseDate))) {
        ia.lastPurchaseDate = pDate;
        ia.lastCostPrice = Number(it.price) || ia.lastCostPrice;
      }
      ia.matchedBills.push({
        entryType: 'PURCHASE',
        documentNumber: p.purchaseNumber,
        supplierName: p.supplier?.name || 'Walk-in Supplier',
        date: pDate,
        quantity: qty,
        price: round2(it.price),
        total: lineTotal
      });

      // HSN inward summary
      const hsn = String(it.hsnCode || '9999').trim() || '9999';
      const gstRate = Number(it.gstRate) || 0;
      const hsnKey = `${hsn}__${gstRate}`;
      if (!hsnMap.has(hsnKey)) {
        hsnMap.set(hsnKey, {
          hsnCode: hsn,
          description: it.name || 'Goods',
          gstRate,
          totalQty: 0,
          taxableValue: 0,
          cgst: 0,
          sgst: 0,
          igst: 0,
          totalValue: 0
        });
      }
      const hRow = hsnMap.get(hsnKey);
      const itemTaxable = it.isTaxInclusive ? round2(lineTotal - taxAmt) : round2(lineTotal - taxAmt);
      hRow.totalQty = round2(hRow.totalQty + qty);
      hRow.taxableValue = round2(hRow.taxableValue + Math.max(0, itemTaxable));
      hRow.totalValue = round2(hRow.totalValue + lineTotal);
      if (p.isInterState || pIgst > 0) {
        hRow.igst = round2(hRow.igst + taxAmt);
      } else {
        const half = round2(taxAmt / 2);
        hRow.cgst = round2(hRow.cgst + half);
        hRow.sgst = round2(hRow.sgst + (taxAmt - half));
      }
    });
  });

  let totalReturns = 0;
  let totalUnitsReturned = 0;
  let reversalCgst = 0;
  let reversalSgst = 0;
  let reversalIgst = 0;

  periodReturns.forEach((ret) => {
    const rTotal = round2(ret.grandTotal);
    totalReturns = round2(totalReturns + rTotal);
    reversalCgst = round2(reversalCgst + (Number(ret.cgst) || 0));
    reversalSgst = round2(reversalSgst + (Number(ret.sgst) || 0));
    reversalIgst = round2(reversalIgst + (Number(ret.igst) || 0));

    const supAgg = ensureSupplierAgg(ret.supplier);
    supAgg.returnCount += 1;
    supAgg.returnsAmount = round2(supAgg.returnsAmount + rTotal);
    supAgg.matchedBills.push({
      id: ret.id || ret._id,
      entryType: 'RETURN',
      documentNumber: ret.returnNumber,
      supplierInvoiceNumber: ret.originalPurchaseNumber || '',
      date: ret.date || ret.createdAt,
      amount: rTotal,
      paidAmount: 0,
      dueAmount: 0,
      status: ret.refundMode
    });

    const matchedSup = resolveSupplier(ret.supplier);
    const supGstin = String(ret.supplier?.gstin || matchedSup?.gstin || '').trim().toUpperCase();
    debitNoteRows.push({
      returnNumber: ret.returnNumber,
      returnDate: formatDisplayDateIN(ret.date || ret.createdAt),
      originalPurchaseNumber: ret.originalPurchaseNumber || '-',
      supplierName: ret.supplier?.name || matchedSup?.name || 'Supplier',
      supplierGstin: supGstin || '-',
      taxableValue: round2(ret.subTotal),
      cgst: round2(ret.cgst),
      sgst: round2(ret.sgst),
      igst: round2(ret.igst),
      noteValue: rTotal,
      reason: ret.reason || '-'
    });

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
          totalTax: 0,
          lastCostPrice: Number(it.price) || 0,
          lastPurchaseDate: ret.date || ret.createdAt,
          avgCostPrice: 0,
          matchedBills: []
        });
      }
      const ia = itemAggMap.get(itemKey);
      ia.qtyReturned = round2(ia.qtyReturned + qty);
      ia.returnSpend = round2(ia.returnSpend + lineTotal);
      ia.matchedBills.push({
        entryType: 'RETURN',
        documentNumber: ret.returnNumber,
        supplierName: ret.supplier?.name || 'Supplier',
        date: ret.date || ret.createdAt,
        quantity: qty,
        price: round2(it.price),
        total: lineTotal
      });
    });
  });

  const totalPaymentsRecorded = round2(
    periodPayments.reduce((sum, pm) => sum + (Number(pm.amount) || 0), 0)
  );

  // Finalize Supplier & Item aggregates
  const supplierRows = Array.from(supplierAggMap.values())
    .map((s) => ({
      ...s,
      netSpend: round2(Math.max(0, s.grossSpend - s.returnsAmount)),
      matchedBills: s.matchedBills.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0))
    }))
    .sort((a, b) => (b.grossSpend - a.grossSpend) || (b.currentPayableBalance - a.currentPayableBalance));

  const itemRows = Array.from(itemAggMap.values())
    .map((ia) => {
      const netQty = round2(ia.qtyPurchased - ia.qtyReturned);
      const netSpend = round2(Math.max(0, ia.totalSpend - ia.returnSpend));
      const avgCostPrice = ia.qtyPurchased > 0 ? round2(ia.totalSpend / ia.qtyPurchased) : ia.lastCostPrice;
      return {
        ...ia,
        netQty,
        netSpend,
        avgCostPrice,
        matchedBills: ia.matchedBills.sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0))
      };
    })
    .sort((a, b) => b.netSpend - a.netSpend);

  // Unified chronological timeline
  const timelineRows = [
    ...finalPurchases.map((p) => ({
      id: p.id || p._id,
      entryType: 'PURCHASE',
      documentNumber: p.purchaseNumber,
      reference: p.supplierInvoiceNumber || '',
      date: p.date || p.createdAt,
      supplierName: p.supplier?.name || 'Walk-in Supplier',
      supplierPhone: p.supplier?.phone || '',
      amount: round2(p.grandTotal),
      settledAmount: round2(p.paidAmount),
      dueAmount: round2(p.dueAmount),
      mode: p.paymentMode || 'Cash',
      status: p.status || 'COMPLETED',
      raw: p
    })),
    ...periodReturns.map((r) => ({
      id: r.id || r._id,
      entryType: 'RETURN',
      documentNumber: r.returnNumber,
      reference: r.originalPurchaseNumber || '',
      date: r.date || r.createdAt,
      supplierName: r.supplier?.name || 'Walk-in Supplier',
      supplierPhone: r.supplier?.phone || '',
      amount: round2(r.grandTotal),
      settledAmount: round2(r.grandTotal),
      dueAmount: 0,
      mode: r.refundMode || 'Debit Note',
      status: 'RETURNED',
      raw: r
    })),
    ...periodPayments.map((pm) => ({
      id: pm.id || pm._id,
      entryType: 'PAYMENT',
      documentNumber: pm.paymentNumber,
      reference: pm.purchaseNumber || pm.utr || pm.reference || '',
      date: pm.date || pm.createdAt,
      supplierName: pm.supplierName || 'Walk-in Supplier',
      supplierPhone: pm.supplierPhone || '',
      amount: round2(pm.amount),
      settledAmount: round2(pm.amount),
      dueAmount: 0,
      mode: pm.method || 'Cash',
      status: 'PAID',
      raw: pm
    }))
  ].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

  const totalInputTax = round2(inputCgst + inputSgst + inputIgst);
  const reversalItc = round2(reversalCgst + reversalSgst + reversalIgst);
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
      paymentModeSplit
    },
    timelineRows,
    supplierRows,
    itemRows,
    gstr2Itc: {
      b2bRows,
      unregisteredRows,
      hsnRows: Array.from(hsnMap.values()).sort((a, b) => b.totalValue - a.totalValue),
      debitNoteRows,
      summary: {
        b2bCount: b2bRows.length,
        unregisteredCount: unregisteredRows.length,
        eligibleCgst: inputCgst,
        eligibleSgst: inputSgst,
        eligibleIgst: inputIgst,
        eligibleTotalItc: totalInputTax,
        reversalItc,
        netEligibleItc
      }
    }
  };
}
