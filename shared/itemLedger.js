/**
 * Shared Item Ledger Computation Engine (Pure ESM, zero runtime dependencies)
 * Aggregates Sales, Sell Returns, Purchases (excluding drafts), and Purchase Returns per item.
 */

import { normalizeMultiFilter } from './filterUtils.js';
import { formatIsoDate, sanitizeCustomerName } from './invoiceAutomation.js';

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

const ENTRY_SORT_PRIORITY = {
  OPENING: 0,
  PURCHASE: 1,
  RETURN: 2,
  SALE: 3,
  PURCHASE_RETURN: 4
};

function toTimeMs(val) {
  if (!val) return null;
  const ms = new Date(val).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function compareLedgerEntriesAsc(a, b) {
  const ta = toTimeMs(a?.date) ?? 0;
  const tb = toTimeMs(b?.date) ?? 0;
  if (ta !== tb) return ta - tb;
  return (ENTRY_SORT_PRIORITY[a?.entryType] ?? 9) - (ENTRY_SORT_PRIORITY[b?.entryType] ?? 9);
}

function compareLedgerEntriesDesc(a, b) {
  return compareLedgerEntriesAsc(b, a);
}

export function escapeCsvCell(val) {
  return `"${String(val ?? '').replace(/"/g, '""')}"`;
}

/**
 * Formats a barcode value for CSV so Excel displays all digits (including leading zeros
 * and 12+ digit barcodes) as text instead of scientific notation in General format.
 */
export function formatCsvBarcodeCell(val) {
  const clean = String(val ?? '').trim();
  if (!clean) return '';
  if (/^\d+$/.test(clean)) {
    return `="${clean}"`;
  }
  return clean;
}

function slugifyFilePart(name) {
  const clean = String(name || 'item')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean.slice(0, 48) || 'item';
}

function getDefaultProductCost(p) {
  const wholesale = Number(p?.wholesalePrice) || 0;
  if (wholesale > 0) return wholesale;
  return Number(p?.costPrice) || 0;
}

function resolveVariantIndexForProduct(product, lineItem) {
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

function toReturnReceiptDoc(ret) {
  return {
    ...ret,
    isReturn: true,
    documentTitle: 'Sales Return / Credit Note',
    invoiceNumber: ret.returnNumber || ret.id,
    paymentMode: ret.refundMode || 'Cash',
    paidAmount: ret.grandTotal,
    dueAmount: 0
  };
}

/**
 * Compute per-item ledger rows and summary metrics across Sales, Sell Returns, Purchases, and Purchase Returns.
 *
 * @param {Object} params
 * @param {Array} params.products - Catalog products
 * @param {Array} params.invoices - Date-filtered sales invoices
 * @param {Array} params.sellReturns - Date-filtered sales returns
 * @param {Array} params.purchases - Date-filtered purchases (drafts ignored internally)
 * @param {Array} params.purchaseReturns - Date-filtered purchase returns
 * @param {Array} [params.allInvoices] - Full unfiltered sales invoices (for prior period opening stock)
 * @param {Array} [params.allSellReturns] - Full unfiltered sell returns (for prior period opening stock)
 * @param {Array} [params.allPurchases] - Full unfiltered purchases (for prior period opening stock)
 * @param {Array} [params.allPurchaseReturns] - Full unfiltered purchase returns (for prior period opening stock)
 * @param {Date|string|null} [params.dateStart] - Optional start date bound for period calculations
 * @param {Date|string|null} [params.dateEnd] - Optional end date bound for period calculations
 * @param {string} [params.search] - Optional search filter (name, barcode, category)
 * @param {string} [params.entryTypeFilter] - 'all' | 'OPENING' | 'SALE' | 'RETURN' | 'PURCHASE' | 'PURCHASE_RETURN'
 * @param {boolean} [params.includeInactive] - Whether to include zero-activity catalog products (true on desktop, false on mobile)
 */
export function computeItemLedgerReport({
  products = [],
  invoices = [],
  sellReturns = [],
  purchases = [],
  purchaseReturns = [],
  allInvoices = null,
  allSellReturns = null,
  allPurchases = null,
  allPurchaseReturns = null,
  dateStart = null,
  dateEnd = null,
  search = '',
  entryTypeFilter = 'all',
  includeInactive = true
} = {}) {
  const safeProducts = Array.isArray(products) ? products : [];
  const safeInvoices = Array.isArray(invoices) ? invoices : [];
  const safeSellReturns = Array.isArray(sellReturns) ? sellReturns : [];
  const safePurchases = (Array.isArray(purchases) ? purchases : []).filter(
    (p) => String(p?.status || '').toUpperCase() !== 'DRAFT'
  );
  const safePurchaseReturns = Array.isArray(purchaseReturns) ? purchaseReturns : [];
  const fullInvoices = Array.isArray(allInvoices) ? allInvoices : safeInvoices;
  const fullSellReturns = Array.isArray(allSellReturns) ? allSellReturns : safeSellReturns;
  const fullPurchases = (Array.isArray(allPurchases) ? allPurchases : safePurchases).filter(
    (p) => String(p?.status || '').toUpperCase() !== 'DRAFT'
  );
  const fullPurchaseReturns = Array.isArray(allPurchaseReturns) ? allPurchaseReturns : safePurchaseReturns;
  const startMs = toTimeMs(dateStart);
  const endMs = toTimeMs(dateEnd);

  const productIndexById = new Map();
  const productIndexByBarcode = new Map();
  const productIndexByName = new Map();
  const productNamesList = [];

  const baseRows = safeProducts.map((p, idx) => {
    const pId = String(p.id || p._id || '').trim();
    const pName = p.name || 'Unnamed Product';
    const pNameLower = pName.toLowerCase().trim();
    const pBarcode = String(p.barcode || '').trim();

    if (pId && !productIndexById.has(pId)) {
      productIndexById.set(pId, idx);
    }
    if (pBarcode && !productIndexByBarcode.has(pBarcode)) {
      productIndexByBarcode.set(pBarcode, idx);
    }
    if (pNameLower && !productIndexByName.has(pNameLower)) {
      productIndexByName.set(pNameLower, idx);
    }
    if (pNameLower) {
      productNamesList.push({ idx, pNameLower });
    }

    return {
      _defaultCost: getDefaultProductCost(p),
      id: pId || pName,
      name: pName,
      category: p.category || 'General',
      barcode: pBarcode,
      sku: p.sku || '',
      currentStock: Number(p.stock) || 0,
      unit: p.unit || 'pcs',
      openingQty: 0,
      openingValue: 0,
      openingCount: 0,
      priorOpeningStock: 0,
      qtySold: 0,
      qtyReturned: 0,
      netQtySold: 0,
      billsCount: 0,
      returnsCount: 0,
      qtyPurchased: 0,
      qtyPurchaseReturned: 0,
      netQtyPurchased: 0,
      purchasesCount: 0,
      purchaseReturnsCount: 0,
      grossRevenue: 0,
      returnedRevenue: 0,
      totalRevenue: 0,
      grossCost: 0,
      returnedCost: 0,
      totalCost: 0,
      grossProfit: 0,
      profitMargin: 0,
      grossPurchaseSpend: 0,
      purchaseReturnedSpend: 0,
      netPurchaseSpend: 0,
      netStockMovement: 0,
      matchedBills: [],
      hasActivity: false
    };
  });

  // Sort longest product names first for safe variant-prefix matching ("Name (Variant)")
  productNamesList.sort((a, b) => b.pNameLower.length - a.pNameLower.length);

  // Register variant barcodes as fallback lookup keys (after parent barcodes take priority)
  safeProducts.forEach((p, idx) => {
    if (!p?.hasVariants || !Array.isArray(p.variants)) return;
    p.variants.forEach((v) => {
      const vBarcode = String(v?.barcode || '').trim();
      if (vBarcode && !productIndexByBarcode.has(vBarcode)) {
        productIndexByBarcode.set(vBarcode, idx);
      }
    });
  });

  /**
   * Resolve which catalog product row a line item belongs to.
   * Priority:
   * 1. If lineItem has an ID that exists in the catalog, match ONLY that exact product ID
   *    (prevents double-counting when two products share the same name).
   * 2. Else if lineItem has a matching barcode, match by barcode.
   * 3. Else match by exact name or "Name (Variant)" prefix (first matching product).
   * Returns null if unmatched (handled in customMap).
   */
  const resolveProductIndex = (lineItem) => {
    const lId = String(lineItem?.id || '').trim();
    const lProdId = String(lineItem?.productId || '').trim();

    if (lId && productIndexById.has(lId)) {
      return productIndexById.get(lId);
    }
    if (lProdId && productIndexById.has(lProdId)) {
      return productIndexById.get(lProdId);
    }

    // If lineItem carried an explicit product ID belonging to a deleted product,
    // still allow barcode/name fallback only if no conflicting known product exists.
    const lBarcode = String(lineItem?.barcode || '').trim();
    if (lBarcode && productIndexByBarcode.has(lBarcode)) {
      return productIndexByBarcode.get(lBarcode);
    }

    const lNameLower = String(lineItem?.name || '').toLowerCase().trim();
    if (!lNameLower) return null;

    if (productIndexByName.has(lNameLower)) {
      return productIndexByName.get(lNameLower);
    }

    for (const entry of productNamesList) {
      if (lNameLower.startsWith(`${entry.pNameLower} (`)) {
        return entry.idx;
      }
    }

    return null;
  };

  const customMap = new Map();
  const ensureCustomRow = (lineItem) => {
    const lId = String(lineItem?.id || lineItem?.productId || '').trim();
    const rawName = String(lineItem?.name || '').trim() || 'Custom Item';
    const normName = rawName.toLowerCase();
    const key = lId ? `deleted_${lId}` : `custom_${normName}`;
    if (!customMap.has(key)) {
      customMap.set(key, {
        _defaultCost: Number(lineItem?.costPrice) || 0,
        id: key,
        name: rawName,
        category: 'Custom',
        barcode: String(lineItem?.barcode || '').trim(),
        sku: String(lineItem?.sku || '').trim(),
        currentStock: 0,
        unit: String(lineItem?.unit || 'pcs').trim() || 'pcs',
        openingQty: 0,
        openingValue: 0,
        openingCount: 0,
        priorOpeningStock: 0,
        qtySold: 0,
        qtyReturned: 0,
        netQtySold: 0,
        billsCount: 0,
        returnsCount: 0,
        qtyPurchased: 0,
        qtyPurchaseReturned: 0,
        netQtyPurchased: 0,
        purchasesCount: 0,
        purchaseReturnsCount: 0,
        grossRevenue: 0,
        returnedRevenue: 0,
        totalRevenue: 0,
        grossCost: 0,
        returnedCost: 0,
        totalCost: 0,
        grossProfit: 0,
        profitMargin: 0,
        grossPurchaseSpend: 0,
        purchaseReturnedSpend: 0,
        netPurchaseSpend: 0,
        netStockMovement: 0,
        matchedBills: [],
        hasActivity: true
      });
    }
    return customMap.get(key);
  };

  const getTargetRow = (lineItem) => {
    const idx = resolveProductIndex(lineItem);
    return idx !== null ? baseRows[idx] : ensureCustomRow(lineItem);
  };

  // Compute all-time per-product and per-variant net transaction deltas (used to safely recover
  // unrecorded opening stock for legacy/edited variant items without double-counting purchases)
  const allTimeProductDeltaByIdx = new Array(safeProducts.length).fill(0);
  const allTimeVariantDeltaByIdx = safeProducts.map(() => new Map());
  const accumulateAllTimeDelta = (list, getItems, getQty, sign, filterDoc = null) => {
    if (!Array.isArray(list)) return;
    list.forEach((doc) => {
      if (filterDoc && !filterDoc(doc)) return;
      (getItems(doc) || []).forEach((item) => {
        const idx = resolveProductIndex(item);
        if (idx === null) return;
        const q = Number(getQty(item)) || 0;
        if (q <= 0) return;
        allTimeProductDeltaByIdx[idx] = round2(allTimeProductDeltaByIdx[idx] + sign * q);
        const vIdx = resolveVariantIndexForProduct(safeProducts[idx], item);
        if (vIdx !== null) {
          const map = allTimeVariantDeltaByIdx[idx];
          map.set(vIdx, round2((map.get(vIdx) || 0) + sign * q));
        }
      });
    });
  };
  accumulateAllTimeDelta(fullPurchases, (d) => d.items, (it) => it.quantity, 1);
  accumulateAllTimeDelta(fullPurchaseReturns, (d) => d.items, (it) => it.quantity ?? it.returnQty, -1);
  accumulateAllTimeDelta(fullInvoices, (d) => d.items, (it) => it.quantity ?? 1, -1);
  accumulateAllTimeDelta(fullSellReturns, (d) => d.items, (it) => it.returnQty ?? it.quantity, 1);

  // 0. Opening Stock Entries (from ItemMaster Add/Edit when qty > 0, plus safe variant stock fallback)
  safeProducts.forEach((p, idx) => {
    const target = baseRows[idx];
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
              unitCost: Number(v.costPrice) > 0 ? Number(v.costPrice) : target._defaultCost
            }))
        : [];

    const totalProductStock =
      p.stock !== undefined && p.stock !== null
        ? Number(p.stock) || 0
        : (Array.isArray(p.variants) ? p.variants.reduce((s, v) => s + (Number(v?.stock) || 0), 0) : 0);
    const productInferredTotal = round2(Math.max(0, totalProductStock - (allTimeProductDeltaByIdx[idx] || 0)));
    const varDeltaMap = allTimeVariantDeltaByIdx[idx];

    const fallbackOpeningQty = round2(Number(p.openingStock) || 0);
    let openingPieces = [];

    if (variantOpenings.length > 0) {
      openingPieces = [...variantOpenings];
      if (isPlainTrackedVariantProd) {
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
                unitCost: Number(v.costPrice) > 0 ? Number(v.costPrice) : target._defaultCost
              });
              remainingGap = round2(remainingGap - allocated);
            }
          });
        }
      }
    } else if (fallbackOpeningQty > 0) {
      if (isPlainTrackedVariantProd) {
        let remaining = fallbackOpeningQty;
        const derivedPieces = [];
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
              unitCost: Number(v.costPrice) > 0 ? Number(v.costPrice) : target._defaultCost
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
    } else if (isPlainTrackedVariantProd && productInferredTotal > 0) {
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
            unitCost: Number(v.costPrice) > 0 ? Number(v.costPrice) : target._defaultCost
          });
          remaining = round2(remaining - allocated);
        }
      });
    }

    if (openingPieces.length === 0) return;

    const openingDate = p.openingStockDate || p.createdAt || null;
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
        docId: `open_${target.id}${piece.variantId ? `_${piece.variantId}` : (piece.variantKey ? `_${piece.variantKey}` : '')}`,
        date: openingDate,
        customerName: 'Opening Stock',
        partyName: 'Opening Stock (Item Master)',
        variantTitle: piece.variantTitle,
        quantity: piece.qty,
        price: piece.unitCost,
        total: lineTotal,
        mode: 'Item Master',
        docObj: null
      });
    });
  });

  // Compute prior stock balance before dateStart when full transaction history is available
  if (startMs !== null) {
    const applyPriorDelta = (list, getDate, getItems, getQty, sign, filterDoc = null) => {
      if (!Array.isArray(list)) return;
      list.forEach((doc) => {
        if (filterDoc && !filterDoc(doc)) return;
        const ms = toTimeMs(getDate(doc));
        if (ms === null || ms >= startMs) return;
        (getItems(doc) || []).forEach((item) => {
          const idx = resolveProductIndex(item);
          if (idx === null) return;
          const q = Number(getQty(item)) || 0;
          if (q <= 0) return;
          baseRows[idx].priorOpeningStock = round2(baseRows[idx].priorOpeningStock + sign * q);
        });
      });
    };

    applyPriorDelta(
      allPurchases,
      (d) => d.date || d.createdAt,
      (d) => d.items,
      (it) => it.quantity,
      1,
      (d) => String(d?.status || '').toUpperCase() !== 'DRAFT'
    );
    applyPriorDelta(allPurchaseReturns, (d) => d.date || d.createdAt, (d) => d.items, (it) => it.quantity ?? it.returnQty, -1);
    applyPriorDelta(allInvoices, (d) => d.date || d.createdAt, (d) => d.items, (it) => it.quantity ?? 1, -1);
    applyPriorDelta(allSellReturns, (d) => d.date || d.createdAt, (d) => d.items, (it) => it.returnQty ?? it.quantity, 1);
  }

  // 1. Sales Invoices (Stock OUT)
  safeInvoices.forEach((inv) => {
    (inv.items || []).forEach((lineItem) => {
      const target = getTargetRow(lineItem);
      const lineQty = Number(lineItem.quantity) || 1;
      const linePrice = Number(lineItem.price) || 0;
      const baseLineTotal = Number(lineItem.total) > 0 ? Number(lineItem.total) : lineQty * linePrice;
      const exclusiveTaxAdded = lineItem.isTaxInclusive === false ? (Number(lineItem.taxAmount) || 0) : 0;
      const lineTotal = baseLineTotal + exclusiveTaxAdded;
      const lineCost = Number(lineItem.costPrice) > 0 ? Number(lineItem.costPrice) : target._defaultCost;

      target.qtySold += lineQty;
      target.grossRevenue += lineTotal;
      target.grossCost += lineCost * lineQty;
      target.billsCount += 1;

      target.matchedBills.push({
        entryType: 'SALE',
        stockDirection: 'OUT',
        docNumber: inv.invoiceNumber || inv.id || '',
        docId: String(inv.id || inv._id || inv.invoiceNumber || ''),
        date: inv.date || inv.createdAt,
        customerName: sanitizeCustomerName(inv.customer?.name) || '-',
        partyName: sanitizeCustomerName(inv.customer?.name) || '-',
        variantTitle: lineItem.variantTitle || '',
        quantity: lineQty,
        price: linePrice,
        total: lineTotal,
        mode: inv.paymentMode || 'Cash',
        docObj: inv
      });
    });
  });

  // 2. Sell Returns (Stock IN)
  safeSellReturns.forEach((ret) => {
    (ret.items || []).forEach((retItem) => {
      const retQty = Number(retItem.returnQty ?? retItem.quantity) || 0;
      if (retQty <= 0) return;

      const target = getTargetRow(retItem);
      const retPrice = Number(retItem.price ?? retItem.rate) || 0;
      const rawTotal = Number(retItem.total ?? retItem.returnAmount);
      const retTotal = rawTotal > 0 ? rawTotal : retQty * retPrice;
      const retCost = Number(retItem.costPrice) > 0 ? Number(retItem.costPrice) : target._defaultCost;

      target.qtyReturned += retQty;
      target.returnedRevenue += retTotal;
      target.returnedCost += retCost * retQty;
      target.returnsCount += 1;

      target.matchedBills.push({
        entryType: 'RETURN',
        stockDirection: 'IN',
        docNumber: ret.returnNumber || ret.id || '',
        parentInvoice: ret.originalInvoiceNumber || '',
        docId: String(ret.id || ret._id || ret.returnNumber || ''),
        date: ret.date || ret.createdAt,
        customerName: sanitizeCustomerName(ret.customer?.name) || '-',
        partyName: sanitizeCustomerName(ret.customer?.name) || '-',
        variantTitle: retItem.variantTitle || '',
        quantity: retQty,
        price: retPrice,
        total: retTotal,
        mode: ret.refundMode || 'Cash',
        reason: ret.reason || '',
        docObj: toReturnReceiptDoc(ret)
      });
    });
  });

  // 3. Purchases (Stock IN, non-draft)
  safePurchases.forEach((pur) => {
    (pur.items || []).forEach((purItem) => {
      const purQty = Number(purItem.quantity) || 0;
      if (purQty <= 0) return;

      const target = getTargetRow(purItem);
      const purPrice = Number(purItem.price ?? purItem.costPrice) || 0;
      const rawTotal = Number(purItem.total);
      const exclusiveTaxAdded =
        rawTotal <= 0 && purItem.isTaxInclusive === false ? (Number(purItem.taxAmount) || 0) : 0;
      const purTotal =
        rawTotal > 0
          ? rawTotal
          : Math.max(0, purQty * purPrice - (Number(purItem.discount) || 0) + exclusiveTaxAdded);

      target.qtyPurchased += purQty;
      target.grossPurchaseSpend += purTotal;
      target.purchasesCount += 1;

      const supplierName = pur.supplier?.name || 'Walk-in Supplier';
      target.matchedBills.push({
        entryType: 'PURCHASE',
        stockDirection: 'IN',
        docNumber: pur.purchaseNumber || pur.id || '',
        supplierInvoiceNumber: pur.supplierInvoiceNumber || '',
        docId: String(pur.id || pur._id || pur.purchaseNumber || ''),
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
          _docKind: 'purchase'
        }
      });
    });
  });

  // 4. Purchase Returns / Debit Notes (Stock OUT)
  safePurchaseReturns.forEach((pret) => {
    (pret.items || []).forEach((retItem) => {
      const retQty = Number(retItem.quantity ?? retItem.returnQty) || 0;
      if (retQty <= 0) return;

      const target = getTargetRow(retItem);
      const retPrice = Number(retItem.price ?? retItem.rate) || 0;
      const rawTotal = Number(retItem.total ?? retItem.returnAmount);
      const exclusiveTaxAdded =
        rawTotal <= 0 && retItem.isTaxInclusive === false ? (Number(retItem.taxAmount) || 0) : 0;
      const retTotal =
        rawTotal > 0
          ? rawTotal
          : Math.max(0, retQty * retPrice - (Number(retItem.discount) || 0) + exclusiveTaxAdded);

      target.qtyPurchaseReturned += retQty;
      target.purchaseReturnedSpend += retTotal;
      target.purchaseReturnsCount += 1;

      const supplierName = pret.supplier?.name || 'Walk-in Supplier';
      target.matchedBills.push({
        entryType: 'PURCHASE_RETURN',
        stockDirection: 'OUT',
        docNumber: pret.returnNumber || pret.id || '',
        parentPurchase: pret.originalPurchaseNumber || '',
        docId: String(pret.id || pret._id || pret.returnNumber || ''),
        date: pret.date || pret.createdAt,
        customerName: supplierName,
        partyName: supplierName,
        variantTitle: retItem.variantTitle || '',
        quantity: retQty,
        price: retPrice,
        total: retTotal,
        mode: pret.refundMode || 'Adjust Payable',
        reason: pret.reason || '',
        docObj: {
          ...pret,
          _docKind: 'return'
        }
      });
    });
  });

  const allRows = [...baseRows, ...Array.from(customMap.values())].map((row) => {
    row.matchedBills.sort(compareLedgerEntriesDesc);

    const netQtySold = Math.max(0, row.qtySold - row.qtyReturned);
    const totalRevenue = Math.max(0, row.grossRevenue - row.returnedRevenue);
    const totalCost = Math.max(0, row.grossCost - row.returnedCost);
    const grossProfit = Math.max(0, totalRevenue - totalCost);
    const profitMargin = totalRevenue > 0 ? (grossProfit / totalRevenue) * 100 : 0;

    const netQtyPurchased = Math.max(0, row.qtyPurchased - row.qtyPurchaseReturned);
    const netPurchaseSpend = Math.max(0, row.grossPurchaseSpend - row.purchaseReturnedSpend);
    const netStockMovement = round2(
      row.openingQty + row.qtyPurchased - row.qtyPurchaseReturned - row.qtySold + row.qtyReturned
    );

    const hasActivity =
      row.openingQty > 0 ||
      row.qtySold > 0 ||
      row.qtyReturned > 0 ||
      row.qtyPurchased > 0 ||
      row.qtyPurchaseReturned > 0;

    const { _defaultCost, ...cleanRow } = row;
    return {
      ...cleanRow,
      openingQty: round2(row.openingQty),
      openingValue: round2(row.openingValue),
      priorOpeningStock: round2(row.priorOpeningStock),
      netQtySold,
      totalRevenue,
      totalCost,
      grossProfit,
      profitMargin,
      netQtyPurchased,
      netPurchaseSpend,
      netStockMovement,
      hasActivity
    };
  });

  let filteredRows = includeInactive ? allRows : allRows.filter((r) => r.hasActivity);

  const activeEntryTypes = normalizeMultiFilter(entryTypeFilter);
  if (activeEntryTypes.length > 0) {
    filteredRows = filteredRows.filter((item) =>
      item.matchedBills.some((b) => activeEntryTypes.includes(b.entryType))
    );
  }

  const q = String(search || '').toLowerCase().trim();
  if (q) {
    filteredRows = filteredRows.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.barcode.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
    );
  }

  filteredRows.sort((a, b) => {
    if (b.hasActivity !== a.hasActivity) return Number(b.hasActivity) - Number(a.hasActivity);
    if (b.netQtySold !== a.netQtySold) return b.netQtySold - a.netQtySold;
    const aAct = a.openingQty + a.qtySold + a.qtyReturned + a.qtyPurchased + a.qtyPurchaseReturned;
    const bAct = b.openingQty + b.qtySold + b.qtyReturned + b.qtyPurchased + b.qtyPurchaseReturned;
    if (bAct !== aAct) return bAct - aAct;
    if (b.totalRevenue !== a.totalRevenue) return b.totalRevenue - a.totalRevenue;
    if (b.netPurchaseSpend !== a.netPurchaseSpend) return b.netPurchaseSpend - a.netPurchaseSpend;
    return a.name.localeCompare(b.name);
  });

  const summary = {
    totalOpeningUnits: round2(filteredRows.reduce((sum, it) => sum + (it.openingQty || 0), 0)),
    totalOpeningValue: round2(filteredRows.reduce((sum, it) => sum + (it.openingValue || 0), 0)),
    openingCount: filteredRows.reduce((sum, it) => sum + (it.openingCount || 0), 0),
    totalSoldUnits: filteredRows.reduce((sum, it) => sum + it.qtySold, 0),
    totalReturnedUnits: filteredRows.reduce((sum, it) => sum + it.qtyReturned, 0),
    totalItemRevenue: filteredRows.reduce((sum, it) => sum + it.totalRevenue, 0),
    totalReturnedAmount: filteredRows.reduce((sum, it) => sum + it.returnedRevenue, 0),
    totalItemProfit: filteredRows.reduce((sum, it) => sum + it.grossProfit, 0),
    totalPurchasedUnits: filteredRows.reduce((sum, it) => sum + it.qtyPurchased, 0),
    totalPurchaseReturnedUnits: filteredRows.reduce((sum, it) => sum + it.qtyPurchaseReturned, 0),
    totalPurchaseSpend: filteredRows.reduce((sum, it) => sum + it.netPurchaseSpend, 0),
    totalPurchaseReturnedAmount: filteredRows.reduce((sum, it) => sum + it.purchaseReturnedSpend, 0),
    activeSoldItemsCount: filteredRows.filter((it) => it.hasActivity).length,
    billsCount: safeInvoices.length,
    returnsCount: safeSellReturns.length,
    purchasesCount: safePurchases.length,
    purchaseReturnsCount: safePurchaseReturns.length
  };

  return {
    rows: filteredRows,
    summary
  };
}

const SELECTED_LEDGER_ENTRY_LABELS = {
  OPENING: 'Opening Stock',
  SALE: 'Sale',
  RETURN: 'Sell Return',
  PURCHASE: 'Purchase',
  PURCHASE_RETURN: 'Purchase Return'
};

/**
 * Build chronological per-item ledger export rows & CSV with running stock balance
 * for one or more selected items.
 */
export function buildSelectedItemLedgerExport({
  items = [],
  entryTypeFilter = 'all',
  rangeLabel = 'All Time',
  now = new Date()
} = {}) {
  const selectedItems = (Array.isArray(items) ? items : []).filter(Boolean);
  const activeEntryTypes = normalizeMultiFilter(entryTypeFilter);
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
    'Mode'
  ];

  const rows = [];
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
        ''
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
        b.date ? formatIsoDate(b.date) : '',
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
        b.mode || ''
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
        '-'
      ]);
    }
  });

  const stamp = formatIsoDate(now) || new Date().toISOString().slice(0, 10);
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
      )
    ].join('\n');

  return {
    headers,
    rows,
    csv,
    filename,
    xlsxFilename,
    barcodeColumnIndex
  };
}
