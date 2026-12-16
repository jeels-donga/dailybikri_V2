import mongoose from 'mongoose';
import Product from '../models/Product.js';
import InventoryUnit from '../models/InventoryUnit.js';
import {
  computeUnitTotalCost,
  computeWarrantyEndDate,
  normalizeIdentifier,
  normalizeTrackingType,
  normalizeUnitCondition,
  UNIT_COST_CATEGORIES,
  UNIT_GRADES,
  validateUnitIdentifiers
} from '../../shared/unitTracking.js';
import {
  isRegisteredCustomerId,
  sanitizeCustomerName
} from '../../shared/invoiceAutomation.js';

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function parseDateOrNow(val) {
  if (!val) return new Date();
  const str = String(val).trim();
  const d = new Date(str.includes('T') ? str : `${str}T12:00:00`);
  return Number.isNaN(d.getTime()) ? new Date() : d;
}

function hasUnitStoreActive() {
  return (
    mongoose.connection.readyState === 1 ||
    Boolean(
      InventoryUnit.find?.mock ||
      InventoryUnit.findOne?.mock ||
      InventoryUnit.create?.mock ||
      InventoryUnit.findOneAndUpdate?.mock ||
      InventoryUnit.insertMany?.mock ||
      InventoryUnit.deleteMany?.mock
    )
  );
}

export async function syncTrackedStockCaches({ userId, productIds = [] }) {
  if (!userId) return;
  const uniqueIds = Array.from(
    new Set((productIds || []).map((id) => String(id || '')).filter((id) => mongoose.Types.ObjectId.isValid(id)))
  );
  if (uniqueIds.length === 0) return;

  const productQuery = Product.find({ _id: { $in: uniqueIds }, userId });
  const products = typeof productQuery?.lean === 'function'
    ? await productQuery.lean()
    : await productQuery;
  const trackedProducts = (Array.isArray(products) ? products : []).filter(
    (product) => normalizeTrackingType(product.trackingType) !== 'none'
  );
  if (trackedProducts.length === 0) return;

  const trackedProductIdSet = new Set(
    trackedProducts
      .map((product) => String(product._id || product.id || ''))
      .filter(Boolean)
  );
  const inStockUnits = await InventoryUnit.find(
    { userId, status: 'in_stock' },
    'productId variantId'
  ).lean();
  const unitsByProduct = new Map();
  for (const u of inStockUnits || []) {
    const pid = String(u.productId || '');
    if (!pid || !trackedProductIdSet.has(pid)) continue;
    if (!unitsByProduct.has(pid)) unitsByProduct.set(pid, []);
    unitsByProduct.get(pid).push(u);
  }

  for (const product of trackedProducts) {
    const pid = String(product._id || product.id || '');
    const productUnits = unitsByProduct.get(pid) || [];
    if (product.hasVariants && Array.isArray(product.variants) && product.variants.length > 0) {
      const counts = new Map();
      for (const u of productUnits) {
        const vid = String(u.variantId || '');
        counts.set(vid, (counts.get(vid) || 0) + 1);
      }
      product.variants = product.variants.map((v) => {
        const plain = typeof v.toObject === 'function' ? v.toObject() : { ...v };
        plain.stock = counts.get(String(plain.id || '')) || 0;
        return plain;
      });
      product.stock = productUnits.length;
    } else {
      product.stock = productUnits.length;
    }
    await product.save();
  }
}

export async function validateNoDuplicateStoreIdentifiers({
  userId,
  identifiers = [],
  excludeUnitIds = []
}) {
  const cleanIds = Array.from(new Set((identifiers || []).map((x) => String(x || '').trim()).filter(Boolean)));
  if (cleanIds.length === 0) return;

  const excludeSet = new Set((excludeUnitIds || []).map((id) => String(id || '')).filter(Boolean));
  const existing = await InventoryUnit.find({
    userId,
    $or: [
      { serialNumber: { $in: cleanIds } },
      { imei2: { $in: cleanIds } },
      { srNo: { $in: cleanIds } }
    ]
  })
    .select('_id serialNumber imei2 srNo productName status')
    .lean();

  const conflict = existing.find((u) => !excludeSet.has(String(u._id || u.id || '')));
  if (conflict) {
    const matchedCode =
      cleanIds.find((c) => c === conflict.serialNumber || c === conflict.imei2 || c === conflict.srNo) ||
      conflict.serialNumber;
    const err = new Error(
      `Duplicate IMEI/Serial "${matchedCode}" already exists in store (${conflict.productName || 'Unit'} • ${conflict.status}).`
    );
    err.status = 400;
    throw err;
  }
}

/**
 * Validate tracked purchase line items before DB writes.
 */
export async function validatePurchaseUnitsBeforeSave({
  userId,
  items = [],
  productsById = new Map(),
  excludeUnitIds = []
}) {
  const allIdentifiers = new Set();
  const validatedPlans = [];

  for (const item of items || []) {
    const pid = String(item.id || '');
    const product = pid && productsById.has(pid) ? productsById.get(pid) : null;
    const trackingType = normalizeTrackingType(product?.trackingType || item.trackingType);
    if (trackingType === 'none') continue;

    if (!pid || !mongoose.Types.ObjectId.isValid(pid) || !product) {
      const err = new Error(`Tracked item "${item.name || 'Item'}" must reference a valid catalog product.`);
      err.status = 400;
      throw err;
    }

    const qty = Number(item.quantity);
    if (!Number.isInteger(qty) || qty <= 0) {
      const err = new Error(`Quantity for tracked product "${item.name}" must be a positive whole number.`);
      err.status = 400;
      throw err;
    }

    const condition = normalizeUnitCondition(item.condition);
    if (condition === 'used' && qty !== 1) {
      const err = new Error(`Used device "${item.name}" must be entered as 1 row per unit (Qty = 1).`);
      err.status = 400;
      throw err;
    }

    const rawUnits = Array.isArray(item.units) ? item.units : [];
    if (rawUnits.length !== qty) {
      const label = trackingType === 'imei' ? 'IMEI' : (trackingType === 'dual_serial' ? 'AC unit serial' : 'Serial number');
      const err = new Error(
        `Count mismatch for "${item.name}": entered ${rawUnits.length} ${label}(s), expected ${qty}.`
      );
      err.status = 400;
      throw err;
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
      if (!check.ok) {
        const err = new Error(`${item.name} (#${i + 1}): ${check.error}`);
        err.status = 400;
        throw err;
      }

      if (allIdentifiers.has(check.serialNumber)) {
        const primaryDupLabel = trackingType === 'imei' ? 'IMEI' : (trackingType === 'dual_serial' ? 'Indoor Serial' : 'Serial');
        const err = new Error(`Duplicate ${primaryDupLabel} "${check.serialNumber}" within this purchase.`);
        err.status = 400;
        throw err;
      }
      allIdentifiers.add(check.serialNumber);

      if (check.imei2) {
        if (allIdentifiers.has(check.imei2)) {
          const secondaryDupLabel = trackingType === 'dual_serial' ? 'Outdoor Serial' : 'IMEI 2';
          const err = new Error(`Duplicate ${secondaryDupLabel} "${check.imei2}" within this purchase.`);
          err.status = 400;
          throw err;
        }
        allIdentifiers.add(check.imei2);
      }

      if (check.srNo) {
        if (allIdentifiers.has(check.srNo)) {
          const err = new Error(`Duplicate SR No. "${check.srNo}" within this purchase.`);
          err.status = 400;
          throw err;
        }
        allIdentifiers.add(check.srNo);
      }

      const rawBat = u.batteryHealth !== undefined && u.batteryHealth !== '' && u.batteryHealth !== null
        ? Number(u.batteryHealth)
        : null;
      if (rawBat !== null && (!Number.isFinite(rawBat) || rawBat < 0 || rawBat > 100)) {
        const err = new Error(`${item.name}: Battery health must be between 0 and 100%.`);
        err.status = 400;
        throw err;
      }

      const cleanGrade = String(u.grade || '').trim().toUpperCase();
      if (cleanGrade && !UNIT_GRADES.includes(cleanGrade)) {
        const err = new Error(`${item.name}: Grade must be A, B, or C.`);
        err.status = 400;
        throw err;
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
      const err = new Error(`Please select a valid variant for "${product.name}".`);
      err.status = 400;
      throw err;
    }

    const warrantyMonths = item.warrantyMonths !== undefined && item.warrantyMonths !== ''
      ? Math.max(0, Math.floor(Number(item.warrantyMonths) || 0))
      : Math.max(0, Math.floor(Number(variant?.warrantyMonths ?? product.defaultWarrantyMonths) || 0));

    validatedPlans.push({
      item,
      product,
      variant,
      trackingType,
      condition,
      warrantyMonths,
      normalizedUnits
    });
  }

  await validateNoDuplicateStoreIdentifiers({
    userId,
    identifiers: Array.from(allIdentifiers),
    excludeUnitIds
  });

  return validatedPlans;
}

export async function createUnitsFromPurchasePlans({
  userId,
  purchase,
  plans = [],
  supplier = {},
  purchaseDate = new Date()
}) {
  if (!Array.isArray(plans) || plans.length === 0) return;

  const createdIds = [];
  const touchedProductIds = [];
  const pDate = parseDateOrNow(purchaseDate);

  try {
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
        const created = await InventoryUnit.create({
          userId,
          productId: product._id,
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
            ? {
                name: u.sellerName,
                phone: u.sellerPhone,
                idProofType: u.sellerIdProofType,
                idProofNumber: u.sellerIdProofNumber
              }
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
          purchaseId: String(purchase._id || purchase.id || ''),
          purchaseNumber: purchase.purchaseNumber || '',
          purchaseDate: pDate,
          supplierId: String(supplier?.id || ''),
          supplierName: String(supplier?.name || 'Walk-in Supplier'),
          history: [{
            event: 'PURCHASED',
            refId: String(purchase._id || purchase.id || ''),
            refNumber: purchase.purchaseNumber || '',
            date: pDate,
            note: condition === 'used'
              ? `Purchased Used${u.grade ? ` (Grade ${u.grade})` : ''} at ₹${unitPurchaseCost}`
              : `Purchased New at ₹${unitPurchaseCost}`
          }]
        });

        createdIds.push(created._id);
        updatedUnitsMeta.push({
          unitId: String(created._id),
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
      touchedProductIds.push(String(product._id));
    }
  } catch (err) {
    if (createdIds.length > 0) {
      await InventoryUnit.deleteMany({ _id: { $in: createdIds }, userId }).catch(() => {});
    }
    throw err;
  }

  await syncTrackedStockCaches({ userId, productIds: touchedProductIds });
}

function normalizePurchaseUnitValue(value) {
  return String(value || '').trim().replace(/\s+/g, '').toUpperCase();
}

function purchaseUnitKey(unit = {}) {
  return normalizePurchaseUnitValue(unit.serialNumber);
}

function isLockedPurchaseUnit(unit = {}) {
  return unit.status !== 'in_stock' || (Array.isArray(unit.costs) && unit.costs.length > 0);
}

function purchaseUnitLockError(purchase, unit) {
  const reason = unit.status === 'in_stock'
    ? 'has recorded repair costs'
    : `is currently "${unit.status}"`;
  const err = new Error(
    `Cannot change IMEI/serial units on ${purchase.purchaseNumber}: unit "${unit.serialNumber}" ${reason}. You can still update the purchase date, bill number, supplier, payment and other bill details.`
  );
  err.status = 400;
  return err;
}

/**
 * A saved purchase that has units which were sold, repaired, or moved can no
 * longer rewrite those unit rows. It can still be edited as a bill as long as
 * the tracked IMEI/serial list stays exactly the same.
 *
 * Returns null when no unit is locked so the normal rewrite path can run.
 */
export async function prepareLockedPurchaseUnitEdit({ userId, purchase, items = [] } = {}) {
  const purchaseId = String(purchase?._id || purchase?.id || '');
  const unitIds = [];
  for (const item of purchase?.items || []) {
    for (const u of item.units || []) {
      if (u.unitId && mongoose.Types.ObjectId.isValid(u.unitId)) unitIds.push(u.unitId);
    }
  }

  const query = unitIds.length > 0
    ? { userId, _id: { $in: unitIds } }
    : (purchaseId ? { userId, purchaseId } : null);
  if (!query) return null;

  const existingUnits = await InventoryUnit.find(query).lean();
  const lockedUnits = existingUnits.filter(isLockedPurchaseUnit);
  if (lockedUnits.length === 0) return null;

  // Match units by their primary IMEI/serial number. Secondary fields (IMEI 2,
  // SR No.) are refreshed from the stored unit row so old clients that do not
  // echo them can still edit the bill.
  const existingByKey = new Map();
  for (const unit of existingUnits) {
    existingByKey.set(purchaseUnitKey(unit), unit);
  }

  const submittedByKey = new Map();
  for (const item of items || []) {
    for (const unit of item.units || []) {
      const key = purchaseUnitKey(unit);
      if (!key || submittedByKey.has(key)) {
        throw purchaseUnitLockError(purchase, lockedUnits[0]);
      }
      const existing = existingByKey.get(key);
      if (!existing) throw purchaseUnitLockError(purchase, lockedUnits[0]);
      if (String(existing.productId || '') !== String(item.id || '')
        || String(existing.variantId || '') !== String(item.variantId || '')) {
        throw purchaseUnitLockError(purchase, lockedUnits[0]);
      }
      submittedByKey.set(key, existing);
    }
  }

  if (existingByKey.size !== submittedByKey.size) {
    throw purchaseUnitLockError(purchase, lockedUnits[0]);
  }

  for (const item of items || []) {
    for (const unit of item.units || []) {
      const existing = submittedByKey.get(purchaseUnitKey(unit));
      unit.unitId = String(existing._id);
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

export async function rollbackUnitsForPurchase({ userId, purchase }) {
  if (!purchase) return;
  const purchaseId = String(purchase._id || purchase.id || '');
  const unitIds = [];
  const productIds = [];

  for (const item of purchase.items || []) {
    if (item.id) productIds.push(String(item.id));
    for (const u of item.units || []) {
      if (u.unitId && mongoose.Types.ObjectId.isValid(u.unitId)) {
        unitIds.push(u.unitId);
      }
    }
  }

  const query = unitIds.length > 0
    ? { userId, _id: { $in: unitIds } }
    : (purchaseId ? { userId, purchaseId } : null);

  if (!query) return;

  const existingUnits = await InventoryUnit.find(query).lean();
  if (existingUnits.length === 0) return;

  for (const u of existingUnits) {
    productIds.push(String(u.productId));
    if (u.status !== 'in_stock') {
      const err = new Error(
        `Cannot modify or delete ${purchase.purchaseNumber}: unit "${u.serialNumber}" is currently "${u.status}".`
      );
      err.status = 400;
      throw err;
    }
    if (Array.isArray(u.costs) && u.costs.length > 0) {
      const err = new Error(
        `Cannot modify or delete ${purchase.purchaseNumber}: unit "${u.serialNumber}" has recorded repair costs.`
      );
      err.status = 400;
      throw err;
    }
  }

  await InventoryUnit.deleteMany({
    userId,
    _id: { $in: existingUnits.map((u) => u._id) }
  });
  await syncTrackedStockCaches({ userId, productIds });
}

export async function createOpeningUnitsForUser({
  userId,
  productId,
  variantId = '',
  condition = 'new',
  units = [],
  purchaseCost = 0,
  warrantyMonths,
  notes = ''
}) {
  if (!mongoose.Types.ObjectId.isValid(productId)) {
    throw Object.assign(new Error('Valid productId is required.'), { status: 400 });
  }
  const product = await Product.findOne({ _id: productId, userId });
  if (!product) {
    throw Object.assign(new Error('Product not found or access denied.'), { status: 404 });
  }
  const trackingType = normalizeTrackingType(product.trackingType);
  if (trackingType === 'none') {
    throw Object.assign(new Error('Enable Serial or IMEI tracking on this product first.'), { status: 400 });
  }

  let variant = null;
  if (product.hasVariants && Array.isArray(product.variants) && product.variants.length > 0) {
    variant = product.variants.find((v) => String(v.id) === String(variantId || ''));
    if (!variant) {
      throw Object.assign(new Error('Valid variantId is required for this product.'), { status: 400 });
    }
  }

  if (!Array.isArray(units) || units.length === 0) {
    throw Object.assign(new Error('Provide at least one IMEI or Serial number.'), { status: 400 });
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
      trackingType,
      serialNumber: raw.serialNumber,
      imei2: raw.imei2,
      srNo: raw.srNo
    });
    if (!check.ok) {
      throw Object.assign(new Error(`Entry #${idx + 1}: ${check.error}`), { status: 400 });
    }
    if (seen.has(check.serialNumber) || (check.imei2 && seen.has(check.imei2)) || (check.srNo && seen.has(check.srNo))) {
      const dupDisplay = seen.has(check.serialNumber)
        ? check.serialNumber
        : (check.imei2 && seen.has(check.imei2) ? check.imei2 : check.srNo);
      throw Object.assign(new Error(`Duplicate identifier in request: "${dupDisplay}".`), { status: 400 });
    }
    seen.add(check.serialNumber);
    if (check.imei2) seen.add(check.imei2);
    if (check.srNo) seen.add(check.srNo);

    const bat = raw.batteryHealth !== undefined && raw.batteryHealth !== '' && raw.batteryHealth !== null
      ? Number(raw.batteryHealth)
      : null;
    if (bat !== null && (!Number.isFinite(bat) || bat < 0 || bat > 100)) {
      throw Object.assign(new Error('Battery health must be between 0 and 100.'), { status: 400 });
    }

    const grade = String(raw.grade || '').trim().toUpperCase();
    if (grade && !UNIT_GRADES.includes(grade)) {
      throw Object.assign(new Error('Grade must be A, B, or C.'), { status: 400 });
    }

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

  await validateNoDuplicateStoreIdentifiers({
    userId,
    identifiers: Array.from(seen)
  });

  const now = new Date();
  const warrantyStartsOn = product.warrantyStartsOn === 'purchase_date' ? 'purchase_date' : 'sale_date';
  const warrantyStartDate = warrantyStartsOn === 'purchase_date' && resolvedWarranty > 0 ? now : null;
  const warrantyEndDate = warrantyStartDate ? computeWarrantyEndDate(warrantyStartDate, resolvedWarranty) : null;

  const docsToInsert = validated.map((v) => ({
    userId,
    productId: product._id,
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
    history: [{
      event: 'OPENING_STOCK',
      date: now,
      note: 'Added from Inventory unit manager'
    }]
  }));

  const createdUnits = await InventoryUnit.insertMany(docsToInsert);
  product.openingStock = Math.max(0, Number(product.openingStock) || 0) + createdUnits.length;
  if (!product.openingStockDate) product.openingStockDate = now;
  if (variant) {
    variant.openingStock = Math.max(0, Number(variant.openingStock) || 0) + createdUnits.length;
  }
  if (typeof product.save === 'function') {
    await product.save();
  }
  await syncTrackedStockCaches({ userId, productIds: [String(product._id)] });
  return createdUnits;
}

export async function addUnitCostForUser({
  userId,
  unitId,
  category = 'repair',
  title,
  amount,
  date,
  paymentMode = 'Cash',
  note = ''
}) {
  const unit = await InventoryUnit.findOne({ _id: unitId, userId });
  if (!unit) {
    throw Object.assign(new Error('Inventory unit not found or access denied.'), { status: 404 });
  }
  const cleanTitle = String(title || '').trim();
  const numericAmount = round2(amount);
  if (!cleanTitle) {
    throw Object.assign(new Error('Cost title/description is required.'), { status: 400 });
  }
  if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
    throw Object.assign(new Error('Cost amount must be a positive number.'), { status: 400 });
  }
  const cleanCat = UNIT_COST_CATEGORIES.includes(String(category || '').toLowerCase())
    ? String(category).toLowerCase()
    : 'repair';

  const costEntry = {
    id: `ucost_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    category: cleanCat,
    title: cleanTitle,
    amount: numericAmount,
    date: parseDateOrNow(date),
    paymentMode: String(paymentMode || 'Cash').trim() || 'Cash',
    note: String(note || '').trim()
  };

  unit.costs = [...(unit.costs || []), costEntry];
  const totals = computeUnitTotalCost(unit);
  unit.repairCostTotal = totals.repairCostTotal;
  unit.totalCost = totals.totalCost;
  unit.history = [
    ...(unit.history || []),
    {
      event: 'COST_ADDED',
      refId: costEntry.id,
      date: costEntry.date,
      note: `${cleanTitle} (+₹${numericAmount})`
    }
  ];

  await unit.save();
  return unit;
}

export async function deleteUnitCostForUser({ userId, unitId, costId }) {
  const unit = await InventoryUnit.findOne({ _id: unitId, userId });
  if (!unit) {
    throw Object.assign(new Error('Inventory unit not found or access denied.'), { status: 404 });
  }
  const prevLen = (unit.costs || []).length;
  unit.costs = (unit.costs || []).filter((c) => String(c.id) !== String(costId));
  if (unit.costs.length === prevLen) {
    throw Object.assign(new Error('Cost entry not found on this unit.'), { status: 404 });
  }
  const totals = computeUnitTotalCost(unit);
  unit.repairCostTotal = totals.repairCostTotal;
  unit.totalCost = totals.totalCost;
  await unit.save();
  return unit;
}

/**
 * Atomically claim in_stock units for a finalized sale invoice.
 * Updates line items with exact unitSnapshots & average unit totalCost.
 */
export async function allocateUnitsForSale({
  userId,
  items = [],
  invoiceId = '',
  invoiceNumber = '',
  saleDate = new Date(),
  customer = {}
}) {
  if (!Array.isArray(items) || items.length === 0) return;

  const hasExplicitUnits = items.some(
    (it) => (Array.isArray(it.unitIds) && it.unitIds.length > 0) || (it.trackingType && it.trackingType !== 'none')
  );
  if (!hasExplicitUnits && !hasUnitStoreActive()) return;

  const productIds = Array.from(
    new Set(items.map((it) => String(it.id || '')).filter((id) => mongoose.Types.ObjectId.isValid(id)))
  );
  if (productIds.length === 0) return;

  const prodDocs = await Product.find({ _id: { $in: productIds }, userId }, 'trackingType').lean();
  const prodMap = new Map(prodDocs.map((p) => [String(p._id), p]));

  const trackedLines = [];
  const requestedUnitIds = new Set();

  for (const item of items) {
    const prod = item.id ? prodMap.get(String(item.id)) : null;
    const tType = normalizeTrackingType(prod?.trackingType || item.trackingType);
    if (tType === 'none') {
      item.trackingType = 'none';
      continue;
    }

    const qty = Number(item.quantity);
    if (!Number.isInteger(qty) || qty <= 0) {
      throw Object.assign(new Error(`Quantity for "${item.name}" must be a whole number > 0.`), { status: 400 });
    }

    const rawIds = Array.isArray(item.unitIds) && item.unitIds.length > 0
      ? item.unitIds
      : (Array.isArray(item.unitSnapshots) ? item.unitSnapshots.map((u) => u.unitId) : []);
    const cleanIds = rawIds.map((id) => String(id || '').trim()).filter((id) => mongoose.Types.ObjectId.isValid(id));

    if (cleanIds.length !== qty) {
      const label = tType === 'imei' ? 'IMEI' : (tType === 'dual_serial' ? 'AC unit serial' : 'Serial number');
      throw Object.assign(
        new Error(`Select ${qty} ${label}(s) for "${item.name}" before completing the bill.`),
        { status: 400 }
      );
    }

    for (const uid of cleanIds) {
      if (requestedUnitIds.has(uid)) {
        const dupLabel = tType === 'imei' ? 'IMEI' : (tType === 'dual_serial' ? 'AC unit' : 'Serial');
        throw Object.assign(new Error(`Same ${dupLabel} cannot be billed twice in one invoice.`), { status: 400 });
      }
      requestedUnitIds.add(uid);
    }

    trackedLines.push({ item, prod, tType, cleanIds });
  }

  if (trackedLines.length === 0) return;

  const sDate = parseDateOrNow(saleDate);
  const claimedUnits = [];
  const touchedProductIds = [];

  try {
    for (const line of trackedLines) {
      const { item, prod, tType, cleanIds } = line;
      const snapshots = [];
      let sumUnitCost = 0;

      for (const uid of cleanIds) {
        const existingUnit = await InventoryUnit.findOne({ _id: uid, userId }).lean();
        if (!existingUnit) {
          throw Object.assign(new Error(`Selected unit for "${item.name}" does not exist.`), { status: 404 });
        }
        if (String(existingUnit.productId) !== String(item.id)) {
          throw Object.assign(new Error(`Unit "${existingUnit.serialNumber}" does not belong to "${item.name}".`), { status: 400 });
        }
        if (prod?.hasVariants && item.variantId && String(existingUnit.variantId || '') !== String(item.variantId)) {
          throw Object.assign(new Error(`Unit "${existingUnit.serialNumber}" belongs to a different variant.`), { status: 400 });
        }

        const wMonths = Math.max(0, Number(existingUnit.warrantyMonths) || 0);
        const wStart = existingUnit.warrantyStartsOn === 'purchase_date' && existingUnit.warrantyStartDate
          ? existingUnit.warrantyStartDate
          : (wMonths > 0 ? sDate : null);
        const wEnd = wStart && wMonths > 0 ? computeWarrantyEndDate(wStart, wMonths) : existingUnit.warrantyEndDate;

        const cleanCustomerId = isRegisteredCustomerId(customer?.id) ? String(customer.id) : '';
        const cleanCustomerName = sanitizeCustomerName(customer?.name);
        const claimed = await InventoryUnit.findOneAndUpdate(
          { _id: uid, userId, status: 'in_stock' },
          {
            $set: {
              status: 'sold',
              soldInvoiceId: String(invoiceId || ''),
              soldInvoiceNumber: String(invoiceNumber || ''),
              soldDate: sDate,
              soldPrice: round2(item.price),
              customerId: cleanCustomerId,
              customerName: cleanCustomerName,
              warrantyStartDate: wStart,
              warrantyEndDate: wEnd
            },
            $push: {
              history: {
                event: 'SOLD',
                refId: String(invoiceId || ''),
                refNumber: String(invoiceNumber || ''),
                date: sDate,
                note: cleanCustomerName
                  ? `Sold at ₹${round2(item.price)} to ${cleanCustomerName}`
                  : `Sold at ₹${round2(item.price)}`
              }
            }
          },
          { new: true }
        );

        if (!claimed) {
          throw Object.assign(
            new Error(`Unit "${existingUnit.serialNumber}" is no longer in stock (already ${existingUnit.status}).`),
            { status: 409 }
          );
        }

        claimedUnits.push(claimed);
        const uTotalCost = round2(claimed.totalCost || claimed.purchaseCost || 0);
        sumUnitCost += uTotalCost;
        snapshots.push({
          unitId: String(claimed._id),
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
  } catch (err) {
    if (claimedUnits.length > 0) {
      await Promise.all(
        claimedUnits.map((u) =>
          InventoryUnit.updateOne(
            { _id: u._id, userId },
            {
              $set: {
                status: 'in_stock',
                soldInvoiceId: '',
                soldInvoiceNumber: '',
                soldDate: null,
                soldPrice: 0,
                customerId: '',
                customerName: '',
                ...(u.warrantyStartsOn !== 'purchase_date' ? { warrantyStartDate: null, warrantyEndDate: null } : {})
              }
            }
          ).catch(() => {})
        )
      );
    }
    throw err;
  }

  await syncTrackedStockCaches({ userId, productIds: touchedProductIds });
}

export async function stampInvoiceRefOnSoldUnits({ userId, items = [], invoiceId, invoiceNumber }) {
  const unitIds = [];
  for (const item of items || []) {
    for (const uid of item.unitIds || []) {
      if (mongoose.Types.ObjectId.isValid(uid)) unitIds.push(uid);
    }
  }
  if (unitIds.length === 0) return;

  await InventoryUnit.updateMany(
    { _id: { $in: unitIds }, userId },
    {
      $set: {
        soldInvoiceId: String(invoiceId || ''),
        soldInvoiceNumber: String(invoiceNumber || '')
      }
    }
  );
}

export async function releaseUnitsFromSale({
  userId,
  items = [],
  invoiceId = '',
  invoiceNumber = '',
  reason = 'INVOICE_DELETED'
}) {
  const unitIds = [];
  const productIds = [];
  for (const item of items || []) {
    if (item.id) productIds.push(String(item.id));
    for (const uid of item.unitIds || []) {
      if (mongoose.Types.ObjectId.isValid(uid)) unitIds.push(uid);
    }
  }
  if (unitIds.length === 0) return;

  const units = await InventoryUnit.find({ _id: { $in: unitIds }, userId }).lean();
  for (const u of units) {
    productIds.push(String(u.productId));
    await InventoryUnit.updateOne(
      { _id: u._id, userId },
      {
        $set: {
          status: 'in_stock',
          soldInvoiceId: '',
          soldInvoiceNumber: '',
          soldDate: null,
          soldPrice: 0,
          customerId: '',
          customerName: '',
          ...(u.warrantyStartsOn !== 'purchase_date' ? { warrantyStartDate: null, warrantyEndDate: null } : {})
        },
        $push: {
          history: {
            event: reason,
            refId: String(invoiceId || ''),
            refNumber: String(invoiceNumber || ''),
            date: new Date(),
            note: `Restored to stock from ${invoiceNumber || 'sale'}`
          }
        }
      }
    );
  }
  await syncTrackedStockCaches({ userId, productIds });
}

export async function restockUnitsFromSellReturn({
  userId,
  items = [],
  returnId = '',
  returnNumber = '',
  returnDate = new Date()
}) {
  const rDate = parseDateOrNow(returnDate);
  const productIds = [];
  const updatedUnitIds = [];

  for (const item of items || []) {
    if (item.id) productIds.push(String(item.id));
    const unitIds = (item.unitIds || []).filter((id) => mongoose.Types.ObjectId.isValid(id));
    if (unitIds.length === 0) continue;

    if (unitIds.length !== Number(item.quantity || 0)) {
      throw Object.assign(
        new Error(`Return quantity (${item.quantity}) must match selected IMEI/Serial units (${unitIds.length}) for "${item.name}".`),
        { status: 400 }
      );
    }

    const snapshots = [];
    for (const uid of unitIds) {
      const u = await InventoryUnit.findOneAndUpdate(
        { _id: uid, userId, status: 'sold' },
        {
          $set: {
            status: 'in_stock',
            sellReturnId: String(returnId || ''),
            sellReturnNumber: String(returnNumber || ''),
            soldInvoiceId: '',
            soldInvoiceNumber: '',
            soldDate: null,
            soldPrice: 0,
            customerId: '',
            customerName: ''
          },
          $push: {
            history: {
              event: 'SELL_RETURN',
              refId: String(returnId || ''),
              refNumber: String(returnNumber || ''),
              date: rDate,
              note: `Returned by customer (${returnNumber || 'Sell Return'})`
            }
          }
        },
        { new: true }
      );

      if (!u) {
        throw Object.assign(new Error(`Selected unit is not currently in sold status for return on "${item.name}".`), { status: 400 });
      }
      updatedUnitIds.push(u._id);
      productIds.push(String(u.productId));
      snapshots.push({
        unitId: String(u._id),
        serialNumber: u.serialNumber,
        imei2: u.imei2 || '',
        srNo: u.srNo || ''
      });
    }
    item.unitSnapshots = snapshots;
  }

  if (updatedUnitIds.length > 0) {
    await syncTrackedStockCaches({ userId, productIds });
  }
}

export async function revertUnitsFromSellReturn({
  userId,
  items = [],
  returnId = '',
  returnNumber = '',
  originalInvoiceId = '',
  originalInvoiceNumber = ''
}) {
  const productIds = [];
  for (const item of items || []) {
    if (item.id) productIds.push(String(item.id));
    const unitIds = (item.unitIds || []).filter((id) => mongoose.Types.ObjectId.isValid(id));
    if (unitIds.length === 0) continue;

    await InventoryUnit.updateMany(
      { _id: { $in: unitIds }, userId },
      {
        $set: {
          status: 'sold',
          soldInvoiceId: String(originalInvoiceId || ''),
          soldInvoiceNumber: String(originalInvoiceNumber || '')
        },
        $push: {
          history: {
            event: 'SELL_RETURN_DELETED',
            refId: String(returnId || ''),
            refNumber: String(returnNumber || ''),
            date: new Date(),
            note: `Reverted sell return ${returnNumber || ''}`
          }
        }
      }
    );
  }
  await syncTrackedStockCaches({ userId, productIds });
}

export async function returnUnitsToSupplier({
  userId,
  items = [],
  purchaseReturnId = '',
  returnNumber = '',
  returnDate = new Date()
}) {
  const rDate = parseDateOrNow(returnDate);
  const productIds = [];

  for (const item of items || []) {
    if (item.id) productIds.push(String(item.id));
    const unitIds = (item.unitIds || []).filter((id) => mongoose.Types.ObjectId.isValid(id));
    if (unitIds.length === 0) continue;

    if (unitIds.length !== Number(item.quantity || 0)) {
      throw Object.assign(
        new Error(`Purchase return quantity (${item.quantity}) must match selected IMEI/Serial units (${unitIds.length}) for "${item.name}".`),
        { status: 400 }
      );
    }

    const snapshots = [];
    for (const uid of unitIds) {
      const updated = await InventoryUnit.findOneAndUpdate(
        { _id: uid, userId, status: 'in_stock' },
        {
          $set: {
            status: 'returned_to_supplier',
            purchaseReturnId: String(purchaseReturnId || ''),
            purchaseReturnNumber: String(returnNumber || '')
          },
          $push: {
            history: {
              event: 'PURCHASE_RETURN',
              refId: String(purchaseReturnId || ''),
              refNumber: String(returnNumber || ''),
              date: rDate,
              note: `Returned to supplier (${returnNumber || 'Debit Note'})`
            }
          }
        },
        { new: true }
      );
      if (!updated) {
        throw Object.assign(new Error(`Selected unit for "${item.name}" is not available in stock to return.`), { status: 400 });
      }
      productIds.push(String(updated.productId));
      snapshots.push({
        unitId: String(updated._id),
        serialNumber: updated.serialNumber,
        imei2: updated.imei2 || '',
        srNo: updated.srNo || ''
      });
    }
    item.unitSnapshots = snapshots;
  }

  await syncTrackedStockCaches({ userId, productIds });
}

export async function revertUnitsFromPurchaseReturn({
  userId,
  items = [],
  purchaseReturnId = '',
  returnNumber = ''
}) {
  const productIds = [];
  for (const item of items || []) {
    if (item.id) productIds.push(String(item.id));
    const unitIds = (item.unitIds || []).filter((id) => mongoose.Types.ObjectId.isValid(id));
    if (unitIds.length === 0) continue;

    await InventoryUnit.updateMany(
      { _id: { $in: unitIds }, userId },
      {
        $set: {
          status: 'in_stock',
          purchaseReturnId: '',
          purchaseReturnNumber: ''
        },
        $push: {
          history: {
            event: 'PURCHASE_RETURN_DELETED',
            refId: String(purchaseReturnId || ''),
            refNumber: String(returnNumber || ''),
            date: new Date(),
            note: `Restored from deleted purchase return ${returnNumber || ''}`
          }
        }
      }
    );
  }
  await syncTrackedStockCaches({ userId, productIds });
}

export async function updateUnitDetailsForUser({ userId, unitId, body = {} }) {
  const unit = await InventoryUnit.findOne({ _id: unitId, userId });
  if (!unit) {
    throw Object.assign(new Error('Inventory unit not found or access denied.'), { status: 404 });
  }

  const nextPrimary = body.serialNumber !== undefined
    ? body.serialNumber
    : unit.serialNumber;
  const nextSecondary = body.imei2 !== undefined
    ? body.imei2
    : unit.imei2;
  const nextSrNo = body.srNo !== undefined
    ? body.srNo
    : unit.srNo;

  const check = validateUnitIdentifiers({
    trackingType: unit.trackingType,
    serialNumber: nextPrimary,
    imei2: nextSecondary,
    srNo: nextSrNo
  });
  if (!check.ok) {
    throw Object.assign(new Error(check.error), { status: 400 });
  }

  await validateNoDuplicateStoreIdentifiers({
    userId,
    identifiers: [check.serialNumber, check.imei2, check.srNo].filter(Boolean),
    excludeUnitIds: [String(unit._id)]
  });

  unit.serialNumber = check.serialNumber;
  unit.imei2 = check.imei2;
  unit.srNo = check.srNo;

  if (body.condition !== undefined) {
    unit.condition = normalizeUnitCondition(body.condition);
  }
  if (body.batteryHealth !== undefined) {
    const bat = body.batteryHealth === '' || body.batteryHealth === null ? null : Number(body.batteryHealth);
    if (bat !== null && (!Number.isFinite(bat) || bat < 0 || bat > 100)) {
      throw Object.assign(new Error('Battery health must be between 0 and 100.'), { status: 400 });
    }
    unit.batteryHealth = bat;
  }
  if (body.grade !== undefined) {
    const g = String(body.grade || '').trim().toUpperCase();
    if (g && !UNIT_GRADES.includes(g)) {
      throw Object.assign(new Error('Grade must be A, B, or C.'), { status: 400 });
    }
    unit.grade = g;
  }
  if (body.warrantyMonths !== undefined) {
    const wm = Math.max(0, Math.floor(Number(body.warrantyMonths) || 0));
    unit.warrantyMonths = wm;
    if (unit.warrantyStartDate && wm > 0) {
      unit.warrantyEndDate = computeWarrantyEndDate(unit.warrantyStartDate, wm);
    } else if (wm === 0) {
      unit.warrantyEndDate = null;
    }
  }
  if (body.status !== undefined && ['in_stock', 'damaged', 'in_repair'].includes(String(body.status))) {
    if (unit.status === 'sold' || unit.status === 'returned_to_supplier') {
      throw Object.assign(new Error(`Cannot manually change status while unit is "${unit.status}".`), { status: 400 });
    }
    unit.status = String(body.status);
  }
  if (body.seller && typeof body.seller === 'object') {
    unit.seller = {
      name: String(body.seller.name ?? unit.seller?.name ?? '').trim(),
      phone: String(body.seller.phone ?? unit.seller?.phone ?? '').trim(),
      idProofType: String(body.seller.idProofType ?? unit.seller?.idProofType ?? '').trim(),
      idProofNumber: String(body.seller.idProofNumber ?? unit.seller?.idProofNumber ?? '').trim()
    };
  }
  if (body.purchaseCost !== undefined && !unit.purchaseId) {
    const pCost = round2(body.purchaseCost);
    if (!Number.isFinite(pCost) || pCost < 0) {
      throw Object.assign(new Error('Purchase cost must be non-negative.'), { status: 400 });
    }
    unit.purchaseCost = pCost;
    const totals = computeUnitTotalCost(unit);
    unit.repairCostTotal = totals.repairCostTotal;
    unit.totalCost = totals.totalCost;
  }
  if (body.notes !== undefined) {
    unit.notes = String(body.notes || '').trim();
  }

  await unit.save();
  await syncTrackedStockCaches({ userId, productIds: [String(unit.productId)] });
  return unit;
}

export async function deleteUnitForUser({ userId, unitId }) {
  const unit = await InventoryUnit.findOne({ _id: unitId, userId });
  if (!unit) {
    throw Object.assign(new Error('Inventory unit not found or access denied.'), { status: 404 });
  }
  if (unit.status !== 'in_stock' && unit.status !== 'damaged') {
    throw Object.assign(new Error(`Cannot delete unit "${unit.serialNumber}" while status is "${unit.status}".`), { status: 400 });
  }
  if (unit.purchaseId) {
    throw Object.assign(
      new Error(`Unit "${unit.serialNumber}" is linked to Purchase ${unit.purchaseNumber || unit.purchaseId}. Edit or return that purchase instead.`),
      { status: 400 }
    );
  }
  const productId = String(unit.productId);
  await InventoryUnit.deleteOne({ _id: unit._id, userId });
  await syncTrackedStockCaches({ userId, productIds: [productId] });
  return unit;
}

