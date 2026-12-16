import { isDbConnected, withTransaction } from '../config/db.js';
import { isValidId } from '../lib/ids.js';
import { createHttpError } from '../lib/errors.js';
import * as catalogRepo from '../repositories/catalogRepo.js';
import { parseDateOrNow, round2 } from './dateHelper.js';
import {
  computeUnitTotalCost,
  computeWarrantyEndDate,
  normalizeTrackingType,
  normalizeUnitCondition,
  UNIT_COST_CATEGORIES,
  UNIT_GRADES,
  validateUnitIdentifiers
} from '../../shared/unitTracking.js';
import { isRegisteredCustomerId, sanitizeCustomerName } from '../../shared/invoiceAutomation.js';

export async function syncTrackedStockCaches({ userId, productIds = [] }, conn = null) {
  if (!userId) return;
  const uniqueIds = Array.from(new Set((productIds || []).map((id) => String(id || '')).filter(isValidId)));
  if (uniqueIds.length === 0) return;

  const products = await catalogRepo.findProductsByIds(uniqueIds, userId, conn);
  for (const product of products) {
    if (normalizeTrackingType(product.trackingType) === 'none') continue;
    const byVariant = await catalogRepo.listInStockUnitCountsByVariant(userId, product.id, conn);
    const counts = new Map(byVariant.map((r) => [String(r.variantId || ''), Number(r.count) || 0]));
    const total = byVariant.reduce((s, r) => s + (Number(r.count) || 0), 0);

    if (product.hasVariants && Array.isArray(product.variants) && product.variants.length > 0) {
      const nextVariants = product.variants.map((v) => ({
        ...v,
        stock: counts.get(String(v.id || '')) || 0
      }));
      await catalogRepo.updateProduct(product.id, userId, { stock: total, variants: nextVariants }, conn);
    } else {
      await catalogRepo.updateProduct(product.id, userId, { stock: total }, conn);
    }
  }
}

export async function validateNoDuplicateStoreIdentifiers({
  userId,
  identifiers = [],
  excludeUnitIds = []
}, conn = null) {
  const cleanIds = Array.from(new Set((identifiers || []).map((x) => String(x || '').trim()).filter(Boolean)));
  if (cleanIds.length === 0) return;

  const existing = await catalogRepo.findExistingIdentifiers(
    userId,
    cleanIds,
    cleanIds,
    cleanIds,
    { excludeIds: excludeUnitIds },
    conn
  );
  if (existing.length > 0) {
    const conflict = existing[0];
    const matchedCode =
      cleanIds.find((c) => c === conflict.serialNumber || c === conflict.imei2 || c === conflict.srNo) ||
      conflict.serialNumber;
    throw createHttpError(
      400,
      `Duplicate IMEI/Serial "${matchedCode}" already exists in store (${conflict.productName || 'Unit'} • ${conflict.status}).`
    );
  }
}

export async function validatePurchaseUnitsBeforeSave({
  userId,
  items = [],
  productsById = new Map(),
  excludeUnitIds = []
}, conn = null) {
  const allIdentifiers = new Set();
  const validatedPlans = [];

  for (const item of items || []) {
    const pid = String(item.id || '');
    const product = pid && productsById.has(pid) ? productsById.get(pid) : null;
    const trackingType = normalizeTrackingType(product?.trackingType || item.trackingType);
    if (trackingType === 'none') continue;

    if (!pid || !isValidId(pid) || !product) {
      throw createHttpError(400, `Tracked item "${item.name || 'Item'}" must reference a valid catalog product.`);
    }
    const qty = Number(item.quantity);
    if (!Number.isInteger(qty) || qty <= 0) {
      throw createHttpError(400, `Quantity for tracked product "${item.name}" must be a positive whole number.`);
    }
    const condition = normalizeUnitCondition(item.condition);
    if (condition === 'used' && qty !== 1) {
      throw createHttpError(400, `Used device "${item.name}" must be entered as 1 row per unit (Qty = 1).`);
    }
    const rawUnits = Array.isArray(item.units) ? item.units : [];
    if (rawUnits.length !== qty) {
      const label = trackingType === 'imei' ? 'IMEI' : (trackingType === 'dual_serial' ? 'AC unit serial' : 'Serial number');
      throw createHttpError(400, `Count mismatch for "${item.name}": entered ${rawUnits.length} ${label}(s), expected ${qty}.`);
    }

    const normalizedUnits = [];
    for (let i = 0; i < rawUnits.length; i += 1) {
      const u = rawUnits[i] || {};
      const check = validateUnitIdentifiers({
        trackingType,
        serialNumber: u.serialNumber,
        imei2: u.imei2,
        srNo: u.srNo
      });
      if (!check.ok) throw createHttpError(400, `${item.name} (#${i + 1}): ${check.error}`);
      if (allIdentifiers.has(check.serialNumber)) {
        const primaryDupLabel = trackingType === 'imei' ? 'IMEI' : (trackingType === 'dual_serial' ? 'Indoor Serial' : 'Serial');
        throw createHttpError(400, `Duplicate ${primaryDupLabel} "${check.serialNumber}" within this purchase.`);
      }
      allIdentifiers.add(check.serialNumber);

      if (check.imei2) {
        if (allIdentifiers.has(check.imei2)) {
          const secondaryDupLabel = trackingType === 'dual_serial' ? 'Outdoor Serial' : 'IMEI 2';
          throw createHttpError(400, `Duplicate ${secondaryDupLabel} "${check.imei2}" within this purchase.`);
        }
        allIdentifiers.add(check.imei2);
      }
      if (check.srNo) {
        if (allIdentifiers.has(check.srNo)) {
          throw createHttpError(400, `Duplicate SR No. "${check.srNo}" within this purchase.`);
        }
        allIdentifiers.add(check.srNo);
      }

      const rawBat = u.batteryHealth !== undefined && u.batteryHealth !== '' && u.batteryHealth !== null
        ? Number(u.batteryHealth)
        : null;
      if (rawBat !== null && (!Number.isFinite(rawBat) || rawBat < 0 || rawBat > 100)) {
        throw createHttpError(400, `${item.name}: Battery health must be between 0 and 100%.`);
      }
      const cleanGrade = String(u.grade || '').trim().toUpperCase();
      if (cleanGrade && !UNIT_GRADES.includes(cleanGrade)) {
        throw createHttpError(400, `${item.name}: Grade must be A, B, or C.`);
      }

      normalizedUnits.push({
        serialNumber: check.serialNumber,
        imei2: check.imei2,
        srNo: check.srNo,
        batteryHealth: rawBat,
        grade: cleanGrade,
        sellerName: String(u.sellerName || '').trim(),
        sellerPhone: String(u.sellerPhone || '').trim(),
        sellerIdProofType: String(u.sellerIdProofType || '').trim(),
        sellerIdProofNumber: String(u.sellerIdProofNumber || '').trim()
      });
    }

    const variant = product.hasVariants && Array.isArray(product.variants)
      ? product.variants.find((v) => String(v.id) === String(item.variantId || ''))
      : null;
    if (product.hasVariants && Array.isArray(product.variants) && product.variants.length > 0 && !variant) {
      throw createHttpError(400, `Please select a valid variant for "${product.name}".`);
    }

    const warrantyMonths = item.warrantyMonths !== undefined && item.warrantyMonths !== ''
      ? Math.max(0, Math.floor(Number(item.warrantyMonths) || 0))
      : Math.max(0, Math.floor(Number(variant?.warrantyMonths ?? product.defaultWarrantyMonths) || 0));

    validatedPlans.push({ item, product, variant, trackingType, condition, warrantyMonths, normalizedUnits });
  }

  await validateNoDuplicateStoreIdentifiers({ userId, identifiers: Array.from(allIdentifiers), excludeUnitIds }, conn);
  return validatedPlans;
}

export async function createUnitsFromPurchasePlans({
  userId,
  purchase,
  plans = [],
  supplier = {},
  purchaseDate = new Date()
}, conn = null) {
  if (!Array.isArray(plans) || plans.length === 0) return;
  const pDate = parseDateOrNow(purchaseDate);
  const touchedProductIds = [];

  for (const plan of plans) {
    const { item, product, variant, trackingType, condition, warrantyMonths, normalizedUnits } = plan;
    const qty = Math.max(1, Number(item.quantity) || 1);
    const itemDiscountPerUnit = (Number(item.discount) || 0) / qty;
    const unitPurchaseCost = round2(Math.max(0, (Number(item.price) || 0) - itemDiscountPerUnit));
    const warrantyStartsOn = product.warrantyStartsOn === 'purchase_date' ? 'purchase_date' : 'sale_date';
    const warrantyStartDate = warrantyStartsOn === 'purchase_date' && warrantyMonths > 0 ? pDate : null;
    const warrantyEndDate = warrantyStartDate ? computeWarrantyEndDate(warrantyStartDate, warrantyMonths) : null;

    const updatedUnitsMeta = [];
    for (const u of normalizedUnits) {
      const created = await catalogRepo.createInventoryUnit({
        userId,
        productId: product.id,
        productName: product.name || item.name,
        variantId: variant ? String(variant.id) : '',
        variantTitle: variant ? variant.title : (item.variantTitle || ''),
        trackingType,
        serialNumber: u.serialNumber,
        imei2: u.imei2,
        srNo: u.srNo || '',
        condition,
        batteryHealth: condition === 'used' ? u.batteryHealth : null,
        grade: condition === 'used' ? u.grade : '',
        seller: condition === 'used'
          ? { name: u.sellerName, phone: u.sellerPhone, idProofType: u.sellerIdProofType, idProofNumber: u.sellerIdProofNumber }
          : { name: '', phone: '', idProofType: '', idProofNumber: '' },
        purchaseCost: unitPurchaseCost,
        costs: [],
        repairCostTotal: 0,
        totalCost: unitPurchaseCost,
        warrantyMonths,
        warrantyStartsOn,
        warrantyStartDate,
        warrantyEndDate,
        status: 'in_stock',
        purchaseId: String(purchase.id || ''),
        purchaseNumber: purchase.purchaseNumber || '',
        purchaseDate: pDate,
        supplierId: String(supplier?.id || ''),
        supplierName: String(supplier?.name || 'Walk-in Supplier'),
        history: [{
          event: 'PURCHASED',
          refId: String(purchase.id || ''),
          refNumber: purchase.purchaseNumber || '',
          date: pDate,
          note: condition === 'used'
            ? `Purchased Used${u.grade ? ` (Grade ${u.grade})` : ''} at ₹${unitPurchaseCost}`
            : `Purchased New at ₹${unitPurchaseCost}`
        }]
      }, conn);

      updatedUnitsMeta.push({
        unitId: String(created.id),
        serialNumber: created.serialNumber,
        imei2: created.imei2 || '',
        srNo: created.srNo || '',
        batteryHealth: created.batteryHealth,
        grade: created.grade || '',
        sellerName: u.sellerName,
        sellerPhone: u.sellerPhone,
        sellerIdProofType: u.sellerIdProofType,
        sellerIdProofNumber: u.sellerIdProofNumber
      });
    }

    item.trackingType = trackingType;
    item.condition = condition;
    item.warrantyMonths = warrantyMonths;
    item.units = updatedUnitsMeta;
    touchedProductIds.push(String(product.id));
  }

  await syncTrackedStockCaches({ userId, productIds: touchedProductIds }, conn);
}

function normalizePurchaseUnitValue(value) {
  return String(value || '').trim().replace(/\s+/g, '').toUpperCase();
}

function isLockedPurchaseUnit(unit = {}) {
  return unit.status !== 'in_stock' || (Array.isArray(unit.costs) && unit.costs.length > 0);
}

function purchaseUnitLockError(purchase, unit) {
  const reason = unit.status === 'in_stock' ? 'has recorded repair costs' : `is currently "${unit.status}"`;
  return createHttpError(
    400,
    `Cannot change IMEI/serial units on ${purchase.purchaseNumber}: unit "${unit.serialNumber}" ${reason}. You can still update the purchase date, bill number, supplier, payment and other bill details.`
  );
}

export async function prepareLockedPurchaseUnitEdit({ userId, purchase, items = [] } = {}, conn = null) {
  const purchaseId = String(purchase?.id || '');
  const unitIds = [];
  for (const item of purchase?.items || []) {
    for (const u of item.units || []) {
      if (u.unitId && isValidId(u.unitId)) unitIds.push(u.unitId);
    }
  }
  const existingUnits = unitIds.length > 0
    ? await catalogRepo.findInventoryUnitsByIds(unitIds, userId, conn)
    : (purchaseId ? await catalogRepo.listInventoryUnits(userId, { purchaseId, limit: 1000 }) : []);

  const lockedUnits = existingUnits.filter(isLockedPurchaseUnit);
  if (lockedUnits.length === 0) return null;

  const existingByKey = new Map(existingUnits.map((u) => [normalizePurchaseUnitValue(u.serialNumber), u]));
  const submittedByKey = new Map();
  for (const item of items || []) {
    for (const unit of item.units || []) {
      const key = normalizePurchaseUnitValue(unit.serialNumber);
      if (!key || submittedByKey.has(key)) throw purchaseUnitLockError(purchase, lockedUnits[0]);
      const existing = existingByKey.get(key);
      if (!existing) throw purchaseUnitLockError(purchase, lockedUnits[0]);
      if (String(existing.productId || '') !== String(item.id || '') || String(existing.variantId || '') !== String(item.variantId || '')) {
        throw purchaseUnitLockError(purchase, lockedUnits[0]);
      }
      submittedByKey.set(key, existing);
    }
  }
  if (existingByKey.size !== submittedByKey.size) throw purchaseUnitLockError(purchase, lockedUnits[0]);

  for (const item of items || []) {
    for (const unit of item.units || []) {
      const existing = submittedByKey.get(normalizePurchaseUnitValue(unit.serialNumber));
      unit.unitId = String(existing.id);
      unit.serialNumber = existing.serialNumber || '';
      unit.imei2 = existing.imei2 || '';
      unit.srNo = existing.srNo || '';
      unit.batteryHealth = existing.batteryHealth ?? null;
      unit.grade = existing.grade || '';
      unit.sellerName = existing.seller?.name || '';
      unit.sellerPhone = existing.seller?.phone || '';
      unit.sellerIdProofType = existing.seller?.idProofType || '';
      unit.sellerIdProofNumber = existing.seller?.idProofNumber || '';
    }
  }
  return { existingUnits, lockedUnits };
}

export async function rollbackUnitsForPurchase({ userId, purchase }, conn = null) {
  if (!purchase) return;
  const purchaseId = String(purchase.id || '');
  const unitIds = [];
  const productIds = [];
  for (const item of purchase.items || []) {
    if (item.id) productIds.push(String(item.id));
    for (const u of item.units || []) {
      if (u.unitId && isValidId(u.unitId)) unitIds.push(u.unitId);
    }
  }
  const existingUnits = unitIds.length > 0
    ? await catalogRepo.findInventoryUnitsByIds(unitIds, userId, conn)
    : (purchaseId ? await catalogRepo.listInventoryUnits(userId, { purchaseId, limit: 1000 }) : []);
  if (existingUnits.length === 0) return;

  for (const u of existingUnits) {
    productIds.push(String(u.productId));
    if (u.status !== 'in_stock') {
      throw createHttpError(400, `Cannot modify or delete ${purchase.purchaseNumber}: unit "${u.serialNumber}" is currently "${u.status}".`);
    }
    if (Array.isArray(u.costs) && u.costs.length > 0) {
      throw createHttpError(400, `Cannot modify or delete ${purchase.purchaseNumber}: unit "${u.serialNumber}" has recorded repair costs.`);
    }
  }
  await catalogRepo.deleteInventoryUnitsByIds(existingUnits.map((u) => u.id), userId, conn);
  await syncTrackedStockCaches({ userId, productIds }, conn);
}

export async function createOpeningUnitsForUser({
  userId, productId, variantId = '', condition = 'new', units = [], purchaseCost = 0, warrantyMonths, notes = ''
}) {
  if (!isValidId(productId)) throw createHttpError(400, 'Valid productId is required.');
  const product = await catalogRepo.findProductById(productId, userId);
  if (!product) throw createHttpError(404, 'Product not found or access denied.');
  const trackingType = normalizeTrackingType(product.trackingType);
  if (trackingType === 'none') throw createHttpError(400, 'Enable Serial or IMEI tracking on this product first.');

  let variant = null;
  if (product.hasVariants && Array.isArray(product.variants) && product.variants.length > 0) {
    variant = product.variants.find((v) => String(v.id) === String(variantId || ''));
    if (!variant) throw createHttpError(400, 'Valid variantId is required for this product.');
  }
  if (!Array.isArray(units) || units.length === 0) {
    throw createHttpError(400, 'Provide at least one IMEI or Serial number.');
  }

  const cleanCond = normalizeUnitCondition(condition);
  const resolvedWarranty = warrantyMonths !== undefined && warrantyMonths !== ''
    ? Math.max(0, Math.floor(Number(warrantyMonths) || 0))
    : Math.max(0, Math.floor(Number(variant?.warrantyMonths ?? product.defaultWarrantyMonths) || 0));

  const seen = new Set();
  const validated = [];
  for (let idx = 0; idx < units.length; idx += 1) {
    const raw = units[idx] || {};
    const check = validateUnitIdentifiers({
      trackingType, serialNumber: raw.serialNumber, imei2: raw.imei2, srNo: raw.srNo
    });
    if (!check.ok) throw createHttpError(400, `Entry #${idx + 1}: ${check.error}`);
    if (seen.has(check.serialNumber) || (check.imei2 && seen.has(check.imei2)) || (check.srNo && seen.has(check.srNo))) {
      const dupDisplay = seen.has(check.serialNumber) ? check.serialNumber : (check.imei2 && seen.has(check.imei2) ? check.imei2 : check.srNo);
      throw createHttpError(400, `Duplicate identifier in request: "${dupDisplay}".`);
    }
    seen.add(check.serialNumber);
    if (check.imei2) seen.add(check.imei2);
    if (check.srNo) seen.add(check.srNo);

    const bat = raw.batteryHealth !== undefined && raw.batteryHealth !== '' && raw.batteryHealth !== null ? Number(raw.batteryHealth) : null;
    if (bat !== null && (!Number.isFinite(bat) || bat < 0 || bat > 100)) {
      throw createHttpError(400, 'Battery health must be between 0 and 100.');
    }
    const grade = String(raw.grade || '').trim().toUpperCase();
    if (grade && !UNIT_GRADES.includes(grade)) throw createHttpError(400, 'Grade must be A, B, or C.');
    const unitCost = raw.purchaseCost !== undefined && raw.purchaseCost !== ''
      ? Math.max(0, round2(raw.purchaseCost))
      : Math.max(0, round2(purchaseCost || variant?.costPrice || product.wholesalePrice || product.costPrice || 0));

    validated.push({
      serialNumber: check.serialNumber,
      imei2: check.imei2,
      srNo: check.srNo,
      batteryHealth: cleanCond === 'used' ? bat : null,
      grade: cleanCond === 'used' ? grade : '',
      seller: cleanCond === 'used'
        ? {
            name: String(raw.sellerName || '').trim(),
            phone: String(raw.sellerPhone || '').trim(),
            idProofType: String(raw.sellerIdProofType || '').trim(),
            idProofNumber: String(raw.sellerIdProofNumber || '').trim()
          }
        : { name: '', phone: '', idProofType: '', idProofNumber: '' },
      purchaseCost: unitCost
    });
  }

  return withTransaction(async (conn) => {
    await validateNoDuplicateStoreIdentifiers({ userId, identifiers: Array.from(seen) }, conn);
    const now = new Date();
    const warrantyStartsOn = product.warrantyStartsOn === 'purchase_date' ? 'purchase_date' : 'sale_date';
    const warrantyStartDate = warrantyStartsOn === 'purchase_date' && resolvedWarranty > 0 ? now : null;
    const warrantyEndDate = warrantyStartDate ? computeWarrantyEndDate(warrantyStartDate, resolvedWarranty) : null;

    const createdUnits = [];
    for (const v of validated) {
      createdUnits.push(await catalogRepo.createInventoryUnit({
        userId,
        productId: product.id,
        productName: product.name,
        variantId: variant ? String(variant.id) : '',
        variantTitle: variant ? variant.title : '',
        trackingType,
        serialNumber: v.serialNumber,
        imei2: v.imei2,
        srNo: v.srNo || '',
        condition: cleanCond,
        batteryHealth: v.batteryHealth,
        grade: v.grade,
        seller: v.seller,
        purchaseCost: v.purchaseCost,
        costs: [],
        repairCostTotal: 0,
        totalCost: v.purchaseCost,
        warrantyMonths: resolvedWarranty,
        warrantyStartsOn,
        warrantyStartDate,
        warrantyEndDate,
        status: 'in_stock',
        notes: String(notes || '').trim(),
        history: [{ event: 'OPENING_STOCK', date: now, note: 'Added from Inventory unit manager' }]
      }, conn));
    }

    const nextOpening = Math.max(0, Number(product.openingStock) || 0) + createdUnits.length;
    const nextVariants = variant
      ? product.variants.map((pv) =>
          String(pv.id) === String(variant.id)
            ? { ...pv, openingStock: Math.max(0, Number(pv.openingStock) || 0) + createdUnits.length }
            : pv
        )
      : undefined;
    await catalogRepo.updateProduct(product.id, userId, {
      openingStock: nextOpening,
      ...(product.openingStockDate ? {} : { openingStockDate: now }),
      ...(nextVariants ? { variants: nextVariants } : {})
    }, conn);

    await syncTrackedStockCaches({ userId, productIds: [product.id] }, conn);
    return createdUnits;
  });
}

export async function addUnitCostForUser({ userId, unitId, category = 'repair', title, amount, date, paymentMode = 'Cash', note = '' }) {
  const cleanTitle = String(title || '').trim();
  const numericAmount = round2(amount);
  if (!cleanTitle) throw createHttpError(400, 'Cost title/description is required.');
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) throw createHttpError(400, 'Cost amount must be a positive number.');
  const cleanCat = UNIT_COST_CATEGORIES.includes(String(category || '').toLowerCase()) ? String(category).toLowerCase() : 'repair';

  return withTransaction(async (conn) => {
    const unit = await catalogRepo.findInventoryUnitById(unitId, userId, conn);
    if (!unit) throw createHttpError(404, 'Inventory unit not found or access denied.');
    const costEntry = {
      id: `ucost_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      category: cleanCat,
      title: cleanTitle,
      amount: numericAmount,
      date: parseDateOrNow(date),
      paymentMode: String(paymentMode || 'Cash').trim() || 'Cash',
      note: String(note || '').trim()
    };
    await catalogRepo.addUnitCostEntry(unit.id, costEntry, conn);
    await catalogRepo.appendUnitHistory(unit.id, {
      event: 'COST_ADDED',
      refId: costEntry.id,
      date: costEntry.date,
      note: `${cleanTitle} (+₹${numericAmount})`
    }, conn);
    const totals = computeUnitTotalCost({ ...unit, costs: [...(unit.costs || []), costEntry] });
    return catalogRepo.updateInventoryUnit(unit.id, userId, {
      repairCostTotal: totals.repairCostTotal,
      totalCost: totals.totalCost
    }, conn);
  });
}

export async function deleteUnitCostForUser({ userId, unitId, costId }) {
  return withTransaction(async (conn) => {
    const unit = await catalogRepo.findInventoryUnitById(unitId, userId, conn);
    if (!unit) throw createHttpError(404, 'Inventory unit not found or access denied.');
    const deleted = await catalogRepo.deleteUnitCostEntry(unit.id, costId, conn);
    if (!deleted) throw createHttpError(404, 'Cost entry not found on this unit.');
    const remainingCosts = (unit.costs || []).filter((c) => String(c.id) !== String(costId));
    const totals = computeUnitTotalCost({ ...unit, costs: remainingCosts });
    return catalogRepo.updateInventoryUnit(unit.id, userId, {
      repairCostTotal: totals.repairCostTotal,
      totalCost: totals.totalCost
    }, conn);
  });
}

export async function allocateUnitsForSale({ userId, items = [], invoiceId = '', invoiceNumber = '', saleDate = new Date(), customer = {} }, conn = null) {
  if (!Array.isArray(items) || items.length === 0) return;
  const hasExplicitUnits = items.some((it) => (Array.isArray(it.unitIds) && it.unitIds.length > 0) || (it.trackingType && it.trackingType !== 'none'));
  if (!hasExplicitUnits && !isDbConnected()) return;

  const productIds = Array.from(new Set(items.map((it) => String(it.id || '')).filter(isValidId)));
  if (productIds.length === 0) return;

  const run = async (txConn) => {
    const prodDocs = await catalogRepo.findProductsByIds(productIds, userId, txConn);
    const prodMap = new Map(prodDocs.map((p) => [String(p.id), p]));

    const trackedLines = [];
    const requestedUnitIds = new Set();
    for (const item of items) {
      const prod = item.id ? prodMap.get(String(item.id)) : null;
      const tType = normalizeTrackingType(prod?.trackingType || item.trackingType);
      if (tType === 'none') { item.trackingType = 'none'; continue; }
      const qty = Number(item.quantity);
      if (!Number.isInteger(qty) || qty <= 0) {
        throw createHttpError(400, `Quantity for "${item.name}" must be a whole number > 0.`);
      }
      const rawIds = Array.isArray(item.unitIds) && item.unitIds.length > 0
        ? item.unitIds
        : (Array.isArray(item.unitSnapshots) ? item.unitSnapshots.map((u) => u.unitId) : []);
      const cleanIds = rawIds.map((id) => String(id || '').trim()).filter(isValidId);
      if (cleanIds.length !== qty) {
        const label = tType === 'imei' ? 'IMEI' : (tType === 'dual_serial' ? 'AC unit serial' : 'Serial number');
        throw createHttpError(400, `Select ${qty} ${label}(s) for "${item.name}" before completing the bill.`);
      }
      for (const uid of cleanIds) {
        if (requestedUnitIds.has(uid)) {
          const dupLabel = tType === 'imei' ? 'IMEI' : (tType === 'dual_serial' ? 'AC unit' : 'Serial');
          throw createHttpError(400, `Same ${dupLabel} cannot be billed twice in one invoice.`);
        }
        requestedUnitIds.add(uid);
      }
      trackedLines.push({ item, prod, tType, cleanIds });
    }
    if (trackedLines.length === 0) return;

    const sDate = parseDateOrNow(saleDate);
    const touchedProductIds = [];
    for (const { item, prod, tType, cleanIds } of trackedLines) {
      const snapshots = [];
      let sumUnitCost = 0;
      for (const uid of cleanIds) {
        const existingUnit = await catalogRepo.findInventoryUnitById(uid, userId, txConn);
        if (!existingUnit) throw createHttpError(404, `Selected unit for "${item.name}" does not exist.`);
        if (String(existingUnit.productId) !== String(item.id)) {
          throw createHttpError(400, `Unit "${existingUnit.serialNumber}" does not belong to "${item.name}".`);
        }
        if (prod?.hasVariants && item.variantId && String(existingUnit.variantId || '') !== String(item.variantId)) {
          throw createHttpError(400, `Unit "${existingUnit.serialNumber}" belongs to a different variant.`);
        }
        if (existingUnit.status !== 'in_stock') {
          throw createHttpError(409, `Unit "${existingUnit.serialNumber}" is no longer in stock (already ${existingUnit.status}).`);
        }

        const wMonths = Math.max(0, Number(existingUnit.warrantyMonths) || 0);
        const wStart = existingUnit.warrantyStartsOn === 'purchase_date' && existingUnit.warrantyStartDate
          ? existingUnit.warrantyStartDate
          : (wMonths > 0 ? sDate : null);
        const wEnd = wStart && wMonths > 0 ? computeWarrantyEndDate(wStart, wMonths) : existingUnit.warrantyEndDate;
        const cleanCustomerId = isRegisteredCustomerId(customer?.id) ? String(customer.id) : '';
        const cleanCustomerName = sanitizeCustomerName(customer?.name);

        const claimed = await catalogRepo.updateInventoryUnit(uid, userId, {
          status: 'sold',
          soldInvoiceId: String(invoiceId || ''),
          soldInvoiceNumber: String(invoiceNumber || ''),
          soldDate: sDate,
          soldPrice: round2(item.price),
          customerId: cleanCustomerId,
          customerName: cleanCustomerName,
          warrantyStartDate: wStart,
          warrantyEndDate: wEnd
        }, txConn);
        await catalogRepo.appendUnitHistory(uid, {
          event: 'SOLD',
          refId: String(invoiceId || ''),
          refNumber: String(invoiceNumber || ''),
          date: sDate,
          note: cleanCustomerName ? `Sold at ₹${round2(item.price)} to ${cleanCustomerName}` : `Sold at ₹${round2(item.price)}`
        }, txConn);

        const uTotalCost = round2(claimed.totalCost || claimed.purchaseCost || 0);
        sumUnitCost += uTotalCost;
        snapshots.push({
          unitId: String(claimed.id),
          serialNumber: claimed.serialNumber,
          imei2: claimed.imei2 || '',
          srNo: claimed.srNo || '',
          condition: claimed.condition || 'new',
          grade: claimed.grade || '',
          warrantyMonths: wMonths,
          warrantyEndDate: wEnd || null,
          costPrice: uTotalCost
        });
      }
      item.trackingType = tType;
      item.unitIds = snapshots.map((s) => s.unitId);
      item.unitSnapshots = snapshots;
      item.costPrice = round2(sumUnitCost / Math.max(1, snapshots.length));
      touchedProductIds.push(String(item.id));
    }
    await syncTrackedStockCaches({ userId, productIds: touchedProductIds }, txConn);
  };

  return conn ? run(conn) : withTransaction(run);
}

export async function stampInvoiceRefOnSoldUnits({ userId, items = [], invoiceId, invoiceNumber }, conn = null) {
  const unitIds = [];
  for (const item of items || []) {
    for (const uid of item.unitIds || []) {
      if (isValidId(uid)) unitIds.push(uid);
    }
  }
  if (unitIds.length === 0) return;
  await catalogRepo.stampSoldInvoiceOnUnits(unitIds, userId, { invoiceId, invoiceNumber }, conn);
}

export async function releaseUnitsFromSale({ userId, items = [], invoiceId = '', invoiceNumber = '', reason = 'INVOICE_DELETED' }, conn = null) {
  const unitIds = [];
  const productIds = [];
  for (const item of items || []) {
    if (item.id) productIds.push(String(item.id));
    for (const uid of item.unitIds || []) {
      if (isValidId(uid)) unitIds.push(uid);
    }
  }
  if (unitIds.length === 0) return;

  const units = await catalogRepo.findInventoryUnitsByIds(unitIds, userId, conn);
  for (const u of units) {
    productIds.push(String(u.productId));
    await catalogRepo.updateInventoryUnit(u.id, userId, {
      status: 'in_stock',
      soldInvoiceId: '',
      soldInvoiceNumber: '',
      soldDate: null,
      soldPrice: 0,
      customerId: '',
      customerName: '',
      ...(u.warrantyStartsOn !== 'purchase_date' ? { warrantyStartDate: null, warrantyEndDate: null } : {})
    }, conn);
    await catalogRepo.appendUnitHistory(u.id, {
      event: reason,
      refId: String(invoiceId || ''),
      refNumber: String(invoiceNumber || ''),
      date: new Date(),
      note: `Restored to stock from ${invoiceNumber || 'sale'}`
    }, conn);
  }
  await syncTrackedStockCaches({ userId, productIds }, conn);
}

export async function restockUnitsFromSellReturn({ userId, items = [], returnId = '', returnNumber = '', returnDate = new Date() }, conn = null) {
  const rDate = parseDateOrNow(returnDate);
  const productIds = [];
  let updatedCount = 0;

  for (const item of items || []) {
    if (item.id) productIds.push(String(item.id));
    const unitIds = (item.unitIds || []).filter(isValidId);
    if (unitIds.length === 0) continue;
    if (unitIds.length !== Number(item.quantity || 0)) {
      throw createHttpError(400, `Return quantity (${item.quantity}) must match selected IMEI/Serial units (${unitIds.length}) for "${item.name}".`);
    }
    const snapshots = [];
    for (const uid of unitIds) {
      const existing = await catalogRepo.findInventoryUnitById(uid, userId, conn);
      if (!existing || existing.status !== 'sold') {
        throw createHttpError(400, `Selected unit is not currently in sold status for return on "${item.name}".`);
      }
      await catalogRepo.updateInventoryUnit(uid, userId, {
        status: 'in_stock',
        sellReturnId: String(returnId || ''),
        sellReturnNumber: String(returnNumber || ''),
        soldInvoiceId: '',
        soldInvoiceNumber: '',
        soldDate: null,
        soldPrice: 0,
        customerId: '',
        customerName: ''
      }, conn);
      await catalogRepo.appendUnitHistory(uid, {
        event: 'SELL_RETURN',
        refId: String(returnId || ''),
        refNumber: String(returnNumber || ''),
        date: rDate,
        note: `Returned by customer (${returnNumber || 'Sell Return'})`
      }, conn);
      updatedCount++;
      productIds.push(String(existing.productId));
      snapshots.push({
        unitId: String(existing.id),
        serialNumber: existing.serialNumber,
        imei2: existing.imei2 || '',
        srNo: existing.srNo || ''
      });
    }
    item.unitSnapshots = snapshots;
  }
  if (updatedCount > 0) await syncTrackedStockCaches({ userId, productIds }, conn);
}

export async function revertUnitsFromSellReturn({ userId, items = [], returnId = '', returnNumber = '', originalInvoiceId = '', originalInvoiceNumber = '' }, conn = null) {
  const productIds = [];
  for (const item of items || []) {
    if (item.id) productIds.push(String(item.id));
    const unitIds = (item.unitIds || []).filter(isValidId);
    for (const uid of unitIds) {
      await catalogRepo.updateInventoryUnit(uid, userId, {
        status: 'sold',
        soldInvoiceId: String(originalInvoiceId || ''),
        soldInvoiceNumber: String(originalInvoiceNumber || '')
      }, conn);
      await catalogRepo.appendUnitHistory(uid, {
        event: 'SELL_RETURN_DELETED',
        refId: String(returnId || ''),
        refNumber: String(returnNumber || ''),
        date: new Date(),
        note: `Reverted sell return ${returnNumber || ''}`
      }, conn);
    }
  }
  await syncTrackedStockCaches({ userId, productIds }, conn);
}

export async function returnUnitsToSupplier({ userId, items = [], purchaseReturnId = '', returnNumber = '', returnDate = new Date() }, conn = null) {
  const rDate = parseDateOrNow(returnDate);
  const productIds = [];
  for (const item of items || []) {
    if (item.id) productIds.push(String(item.id));
    const unitIds = (item.unitIds || []).filter(isValidId);
    if (unitIds.length === 0) continue;
    if (unitIds.length !== Number(item.quantity || 0)) {
      throw createHttpError(400, `Purchase return quantity (${item.quantity}) must match selected IMEI/Serial units (${unitIds.length}) for "${item.name}".`);
    }
    const snapshots = [];
    for (const uid of unitIds) {
      const existing = await catalogRepo.findInventoryUnitById(uid, userId, conn);
      if (!existing || existing.status !== 'in_stock') {
        throw createHttpError(400, `Selected unit for "${item.name}" is not available in stock to return.`);
      }
      await catalogRepo.updateInventoryUnit(uid, userId, {
        status: 'returned_to_supplier',
        purchaseReturnId: String(purchaseReturnId || ''),
        purchaseReturnNumber: String(returnNumber || '')
      }, conn);
      await catalogRepo.appendUnitHistory(uid, {
        event: 'PURCHASE_RETURN',
        refId: String(purchaseReturnId || ''),
        refNumber: String(returnNumber || ''),
        date: rDate,
        note: `Returned to supplier (${returnNumber || 'Debit Note'})`
      }, conn);
      productIds.push(String(existing.productId));
      snapshots.push({
        unitId: String(existing.id),
        serialNumber: existing.serialNumber,
        imei2: existing.imei2 || '',
        srNo: existing.srNo || ''
      });
    }
    item.unitSnapshots = snapshots;
  }
  await syncTrackedStockCaches({ userId, productIds }, conn);
}

export async function revertUnitsFromPurchaseReturn({ userId, items = [], purchaseReturnId = '', returnNumber = '' }, conn = null) {
  const productIds = [];
  for (const item of items || []) {
    if (item.id) productIds.push(String(item.id));
    const unitIds = (item.unitIds || []).filter(isValidId);
    for (const uid of unitIds) {
      await catalogRepo.updateInventoryUnit(uid, userId, {
        status: 'in_stock',
        purchaseReturnId: '',
        purchaseReturnNumber: ''
      }, conn);
      await catalogRepo.appendUnitHistory(uid, {
        event: 'PURCHASE_RETURN_DELETED',
        refId: String(purchaseReturnId || ''),
        refNumber: String(returnNumber || ''),
        date: new Date(),
        note: `Restored from deleted purchase return ${returnNumber || ''}`
      }, conn);
    }
  }
  await syncTrackedStockCaches({ userId, productIds }, conn);
}

export async function updateUnitDetailsForUser({ userId, unitId, body = {} }) {
  return withTransaction(async (conn) => {
    const unit = await catalogRepo.findInventoryUnitById(unitId, userId, conn);
    if (!unit) throw createHttpError(404, 'Inventory unit not found or access denied.');

    const check = validateUnitIdentifiers({
      trackingType: unit.trackingType,
      serialNumber: body.serialNumber !== undefined ? body.serialNumber : unit.serialNumber,
      imei2: body.imei2 !== undefined ? body.imei2 : unit.imei2,
      srNo: body.srNo !== undefined ? body.srNo : unit.srNo
    });
    if (!check.ok) throw createHttpError(400, check.error);

    await validateNoDuplicateStoreIdentifiers({
      userId,
      identifiers: [check.serialNumber, check.imei2, check.srNo].filter(Boolean),
      excludeUnitIds: [String(unit.id)]
    }, conn);

    const patch = {
      serialNumber: check.serialNumber,
      imei2: check.imei2,
      srNo: check.srNo
    };
    if (body.condition !== undefined) patch.condition = normalizeUnitCondition(body.condition);
    if (body.batteryHealth !== undefined) {
      const bat = body.batteryHealth === '' || body.batteryHealth === null ? null : Number(body.batteryHealth);
      if (bat !== null && (!Number.isFinite(bat) || bat < 0 || bat > 100)) {
        throw createHttpError(400, 'Battery health must be between 0 and 100.');
      }
      patch.batteryHealth = bat;
    }
    if (body.grade !== undefined) {
      const g = String(body.grade || '').trim().toUpperCase();
      if (g && !UNIT_GRADES.includes(g)) throw createHttpError(400, 'Grade must be A, B, or C.');
      patch.grade = g;
    }
    if (body.warrantyMonths !== undefined) {
      const wm = Math.max(0, Math.floor(Number(body.warrantyMonths) || 0));
      patch.warrantyMonths = wm;
      if (unit.warrantyStartDate && wm > 0) patch.warrantyEndDate = computeWarrantyEndDate(unit.warrantyStartDate, wm);
      else if (wm === 0) patch.warrantyEndDate = null;
    }
    if (body.status !== undefined && ['in_stock', 'damaged', 'in_repair'].includes(String(body.status))) {
      if (unit.status === 'sold' || unit.status === 'returned_to_supplier') {
        throw createHttpError(400, `Cannot manually change status while unit is "${unit.status}".`);
      }
      patch.status = String(body.status);
    }
    if (body.seller && typeof body.seller === 'object') {
      patch.seller = {
        name: String(body.seller.name ?? unit.seller?.name ?? '').trim(),
        phone: String(body.seller.phone ?? unit.seller?.phone ?? '').trim(),
        idProofType: String(body.seller.idProofType ?? unit.seller?.idProofType ?? '').trim(),
        idProofNumber: String(body.seller.idProofNumber ?? unit.seller?.idProofNumber ?? '').trim()
      };
    }
    if (body.purchaseCost !== undefined && !unit.purchaseId) {
      const pCost = round2(body.purchaseCost);
      if (!Number.isFinite(pCost) || pCost < 0) throw createHttpError(400, 'Purchase cost must be non-negative.');
      const totals = computeUnitTotalCost({ ...unit, purchaseCost: pCost });
      patch.purchaseCost = pCost;
      patch.repairCostTotal = totals.repairCostTotal;
      patch.totalCost = totals.totalCost;
    }
    if (body.notes !== undefined) patch.notes = String(body.notes || '').trim();

    const updated = await catalogRepo.updateInventoryUnit(unit.id, userId, patch, conn);
    await syncTrackedStockCaches({ userId, productIds: [String(unit.productId)] }, conn);
    return updated;
  });
}

export async function deleteUnitForUser({ userId, unitId }) {
  return withTransaction(async (conn) => {
    const unit = await catalogRepo.findInventoryUnitById(unitId, userId, conn);
    if (!unit) throw createHttpError(404, 'Inventory unit not found or access denied.');
    if (unit.status !== 'in_stock' && unit.status !== 'damaged') {
      throw createHttpError(400, `Cannot delete unit "${unit.serialNumber}" while status is "${unit.status}".`);
    }
    if (unit.purchaseId) {
      throw createHttpError(400, `Unit "${unit.serialNumber}" is linked to Purchase ${unit.purchaseNumber || unit.purchaseId}. Edit or return that purchase instead.`);
    }
    await catalogRepo.deleteInventoryUnitById(unit.id, userId, conn);
    await syncTrackedStockCaches({ userId, productIds: [String(unit.productId)] }, conn);
    return unit;
  });
}
