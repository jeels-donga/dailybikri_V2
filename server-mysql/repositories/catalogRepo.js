import { exec, query, queryOne, withTransaction } from '../config/db.js';
import { ensureId, isValidId, newId } from '../lib/ids.js';
import {
  PRODUCT_CACHE_NAMESPACES,
  UNIT_CACHE_NAMESPACES,
  invalidateStoreCache
} from '../lib/cache.js';
import {
  addTimestamps,
  buildInClause,
  escapeLike,
  fromMysqlDate,
  parseJson,
  str,
  toBool,
  toInt,
  toJson,
  toMysqlDate,
  toNum,
  toTinyInt,
  trimmedStr
} from '../lib/sql.js';

function mapVariantRow(row) {
  return {
    id: str(row.variant_id),
    title: str(row.title),
    options: parseJson(row.options_json, {}) || {},
    optionKey: str(row.option_key),
    barcode: str(row.barcode),
    sku: str(row.sku),
    originalPrice: toNum(row.original_price, 0),
    discount: toNum(row.discount, 0),
    discountType: str(row.discount_type, 'percent'),
    sellingPrice: toNum(row.selling_price, 0),
    stock: toNum(row.stock, 0),
    openingStock: toNum(row.opening_stock, 0),
    trackQuantity: toBool(row.track_quantity, true),
    costPrice: toNum(row.cost_price, 0),
    warrantyMonths: toInt(row.warranty_months, 0),
    isActive: toBool(row.is_active, true)
  };
}

function mapProductRow(row, variants = []) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    barcode: str(row.barcode),
    sku: str(row.sku),
    name: str(row.name),
    productType: str(row.product_type, 'physical'),
    photoUrl: str(row.photo_url),
    photoUrls: parseJson(row.photo_urls_json, []) || [],
    description: str(row.description),
    keyHighlights: parseJson(row.key_highlights_json, []) || [],
    hasVariants: toBool(row.has_variants, false),
    options: parseJson(row.options_json, []) || [],
    variants,
    excludedVariantKeys: parseJson(row.excluded_variant_keys_json, []) || [],
    trackingType: str(row.tracking_type, 'none'),
    defaultWarrantyMonths: toInt(row.default_warranty_months, 0),
    warrantyStartsOn: str(row.warranty_starts_on, 'sale_date'),
    originalPrice: toNum(row.original_price, 0),
    discount: toNum(row.discount, 0),
    discountType: str(row.discount_type, 'flat'),
    sellingPrice: toNum(row.selling_price, 0),
    costPrice: toNum(row.cost_price, 0),
    wholesalePrice: toNum(row.wholesale_price, 0),
    stock: toNum(row.stock, 0),
    openingStock: toNum(row.opening_stock, 0),
    openingStockDate: fromMysqlDate(row.opening_stock_date),
    trackQuantity: toBool(row.track_quantity, true),
    minStockAlert: toNum(row.min_stock_alert, 10),
    unit: str(row.unit, 'pcs'),
    gstRate: toNum(row.gst_rate, 0),
    isTaxInclusive: toBool(row.is_tax_inclusive, true),
    taxType: str(row.tax_type, 'inclusive'),
    hsnCode: str(row.hsn_code, '9999'),
    category: str(row.category, 'General'),
    badge: str(row.badge),
    manufactureDate: str(row.manufacture_date),
    expiryDate: str(row.expiry_date),
    processingTime: toInt(row.processing_time, 0),
    weight: toNum(row.weight, 0),
    length: toNum(row.length, 0),
    breadth: toNum(row.breadth, 0),
    height: toNum(row.height, 0),
    ...addTimestamps(row)
  };
}

async function attachVariants(rows = [], conn = null) {
  if (!rows.length) return [];
  const ids = rows.map((r) => str(r.id));
  const inClause = buildInClause(ids);
  const variantRows = await query(
    `SELECT * FROM product_variants WHERE product_id IN ${inClause.sql} ORDER BY sort_order ASC`,
    inClause.params,
    conn
  );
  const map = new Map();
  for (const vr of variantRows) {
    const pid = str(vr.product_id);
    if (!map.has(pid)) map.set(pid, []);
    map.get(pid).push(mapVariantRow(vr));
  }
  return rows.map((r) => mapProductRow(r, map.get(str(r.id)) || []));
}

async function replaceVariants(productId, variants = [], conn = null) {
  await exec('DELETE FROM product_variants WHERE product_id = ?', [String(productId)], conn);
  if (!Array.isArray(variants) || variants.length === 0) return;
  for (let i = 0; i < variants.length; i++) {
    const v = variants[i] || {};
    await exec(
      `INSERT INTO product_variants
        (id, product_id, variant_id, sort_order, title, options_json, option_key, barcode, sku,
         original_price, discount, discount_type, selling_price, stock, opening_stock,
         track_quantity, cost_price, warranty_months, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newId(),
        String(productId),
        trimmedStr(v.id) || `var_${Date.now()}_${i}`,
        i,
        trimmedStr(v.title) || `Variant ${i + 1}`,
        toJson(v.options && typeof v.options === 'object' ? v.options : {}),
        trimmedStr(v.optionKey),
        trimmedStr(v.barcode),
        trimmedStr(v.sku),
        toNum(v.originalPrice, 0),
        toNum(v.discount, 0),
        str(v.discountType, 'percent'),
        toNum(v.sellingPrice, 0),
        toNum(v.stock, 0),
        toNum(v.openingStock, 0),
        toTinyInt(v.trackQuantity, 1),
        toNum(v.costPrice, 0),
        toInt(v.warrantyMonths, 0),
        toTinyInt(v.isActive, 1)
      ],
      conn
    );
  }
}

export async function listProductsByUser(userId, { category = '', search = '', productType = '' } = {}) {
  const conds = ['p.user_id = ?'];
  const params = [String(userId)];

  if (category && String(category).toLowerCase() !== 'all') {
    conds.push('LOWER(p.category) = LOWER(?)');
    params.push(trimmedStr(category));
  }
  if (productType && String(productType).toLowerCase() !== 'all') {
    conds.push('p.product_type = ?');
    params.push(trimmedStr(productType).toLowerCase());
  }
  if (search) {
    const like = `%${escapeLike(trimmedStr(search))}%`;
    conds.push(
      `(p.name LIKE ? OR p.barcode LIKE ? OR p.sku LIKE ? OR p.category LIKE ? OR p.hsn_code LIKE ?
        OR EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id = p.id AND (pv.barcode LIKE ? OR pv.sku LIKE ? OR pv.title LIKE ?)))`
    );
    params.push(like, like, like, like, like, like, like, like);
  }

  const rows = await query(
    `SELECT p.* FROM products p WHERE ${conds.join(' AND ')} ORDER BY p.created_at DESC`,
    params
  );
  return attachVariants(rows);
}

export async function findProductById(id, userId = null, conn = null) {
  if (!isValidId(id)) return null;
  const sql = userId
    ? 'SELECT * FROM products WHERE id = ? AND user_id = ?'
    : 'SELECT * FROM products WHERE id = ?';
  const params = userId ? [String(id), String(userId)] : [String(id)];
  const row = await queryOne(sql, params, conn);
  if (!row) return null;
  const [mapped] = await attachVariants([row], conn);
  return mapped;
}

export async function findProductsByIds(ids = [], userId = null, conn = null) {
  const cleanIds = Array.from(new Set((ids || []).map((x) => str(x)).filter(isValidId)));
  if (!cleanIds.length) return [];
  const inClause = buildInClause(cleanIds);
  const sql = userId
    ? `SELECT * FROM products WHERE user_id = ? AND id IN ${inClause.sql}`
    : `SELECT * FROM products WHERE id IN ${inClause.sql}`;
  const params = userId ? [String(userId), ...inClause.params] : inClause.params;
  const rows = await query(sql, params, conn);
  return attachVariants(rows, conn);
}

export async function findProductByBarcodeOrSku(userId, code, { excludeProductId = null } = {}) {
  const clean = trimmedStr(code);
  if (!clean) return null;
  const params = [String(userId), clean, clean, clean, clean];
  let excludeSql = '';
  if (excludeProductId && isValidId(excludeProductId)) {
    excludeSql = ' AND p.id <> ?';
    params.push(String(excludeProductId));
  }
  const row = await queryOne(
    `SELECT p.* FROM products p
     WHERE p.user_id = ?
       AND (p.barcode = ? OR p.sku = ?
            OR EXISTS (SELECT 1 FROM product_variants pv WHERE pv.product_id = p.id AND (pv.barcode = ? OR pv.sku = ?)))
       ${excludeSql}
     LIMIT 1`,
    params
  );
  if (!row) return null;
  const [mapped] = await attachVariants([row]);
  return mapped;
}

export async function createProduct(data, conn = null) {
  const id = ensureId(data.id);
  const now = new Date();
  const run = async (txConn) => {
    await exec(
      `INSERT INTO products
        (id, user_id, barcode, sku, name, product_type, photo_url, photo_urls_json, description, key_highlights_json,
         has_variants, options_json, excluded_variant_keys_json, tracking_type, default_warranty_months, warranty_starts_on,
         original_price, discount, discount_type, selling_price, cost_price, wholesale_price,
         stock, opening_stock, opening_stock_date, track_quantity, min_stock_alert, unit, gst_rate,
         is_tax_inclusive, tax_type, hsn_code, category, badge, manufacture_date, expiry_date,
         processing_time, weight, length, breadth, height, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        String(data.userId),
        trimmedStr(data.barcode),
        trimmedStr(data.sku),
        trimmedStr(data.name),
        str(data.productType, 'physical'),
        str(data.photoUrl),
        toJson(Array.isArray(data.photoUrls) ? data.photoUrls : []),
        trimmedStr(data.description),
        toJson(Array.isArray(data.keyHighlights) ? data.keyHighlights : []),
        toTinyInt(data.hasVariants, 0),
        toJson(Array.isArray(data.options) ? data.options : []),
        toJson(Array.isArray(data.excludedVariantKeys) ? data.excludedVariantKeys : []),
        str(data.trackingType, 'none'),
        toInt(data.defaultWarrantyMonths, 0),
        str(data.warrantyStartsOn, 'sale_date'),
        toNum(data.originalPrice, 0),
        toNum(data.discount, 0),
        str(data.discountType, 'flat'),
        toNum(data.sellingPrice, 0),
        toNum(data.costPrice, 0),
        toNum(data.wholesalePrice, 0),
        toNum(data.stock, 0),
        toNum(data.openingStock, 0),
        toMysqlDate(data.openingStockDate),
        toTinyInt(data.trackQuantity, 1),
        toNum(data.minStockAlert, 10),
        trimmedStr(data.unit, 'pcs'),
        toNum(data.gstRate, 0),
        toTinyInt(data.isTaxInclusive, 1),
        str(data.taxType, 'inclusive'),
        trimmedStr(data.hsnCode, '9999'),
        trimmedStr(data.category, 'General'),
        trimmedStr(data.badge),
        trimmedStr(data.manufactureDate),
        trimmedStr(data.expiryDate),
        toInt(data.processingTime, 0),
        toNum(data.weight, 0),
        toNum(data.length, 0),
        toNum(data.breadth, 0),
        toNum(data.height, 0),
        toMysqlDate(data.createdAt || now),
        toMysqlDate(data.updatedAt || now)
      ],
      txConn
    );
    if (Array.isArray(data.variants) && data.variants.length > 0) {
      await replaceVariants(id, data.variants, txConn);
    }
    return findProductById(id, data.userId, txConn);
  };

  const created = conn ? await run(conn) : await withTransaction(run);
  await invalidateStoreCache(data.userId, PRODUCT_CACHE_NAMESPACES);
  return created;
}

export async function updateProduct(id, userId, patch = {}, conn = null) {
  if (!isValidId(id)) return null;
  const run = async (txConn) => {
    const fieldMap = {
      barcode: ['barcode', (v) => trimmedStr(v)],
      sku: ['sku', (v) => trimmedStr(v)],
      name: ['name', (v) => trimmedStr(v)],
      productType: ['product_type', (v) => str(v, 'physical')],
      photoUrl: ['photo_url', (v) => str(v)],
      photoUrls: ['photo_urls_json', (v) => toJson(Array.isArray(v) ? v : [])],
      description: ['description', (v) => trimmedStr(v)],
      keyHighlights: ['key_highlights_json', (v) => toJson(Array.isArray(v) ? v : [])],
      hasVariants: ['has_variants', (v) => toTinyInt(v, 0)],
      options: ['options_json', (v) => toJson(Array.isArray(v) ? v : [])],
      excludedVariantKeys: ['excluded_variant_keys_json', (v) => toJson(Array.isArray(v) ? v : [])],
      trackingType: ['tracking_type', (v) => str(v, 'none')],
      defaultWarrantyMonths: ['default_warranty_months', (v) => toInt(v, 0)],
      warrantyStartsOn: ['warranty_starts_on', (v) => str(v, 'sale_date')],
      originalPrice: ['original_price', (v) => toNum(v, 0)],
      discount: ['discount', (v) => toNum(v, 0)],
      discountType: ['discount_type', (v) => str(v, 'flat')],
      sellingPrice: ['selling_price', (v) => toNum(v, 0)],
      costPrice: ['cost_price', (v) => toNum(v, 0)],
      wholesalePrice: ['wholesale_price', (v) => toNum(v, 0)],
      stock: ['stock', (v) => toNum(v, 0)],
      openingStock: ['opening_stock', (v) => toNum(v, 0)],
      openingStockDate: ['opening_stock_date', (v) => toMysqlDate(v)],
      trackQuantity: ['track_quantity', (v) => toTinyInt(v, 1)],
      minStockAlert: ['min_stock_alert', (v) => toNum(v, 10)],
      unit: ['unit', (v) => trimmedStr(v, 'pcs')],
      gstRate: ['gst_rate', (v) => toNum(v, 0)],
      isTaxInclusive: ['is_tax_inclusive', (v) => toTinyInt(v, 1)],
      taxType: ['tax_type', (v) => str(v, 'inclusive')],
      hsnCode: ['hsn_code', (v) => trimmedStr(v, '9999')],
      category: ['category', (v) => trimmedStr(v, 'General')],
      badge: ['badge', (v) => trimmedStr(v)],
      manufactureDate: ['manufacture_date', (v) => trimmedStr(v)],
      expiryDate: ['expiry_date', (v) => trimmedStr(v)],
      processingTime: ['processing_time', (v) => toInt(v, 0)],
      weight: ['weight', (v) => toNum(v, 0)],
      length: ['length', (v) => toNum(v, 0)],
      breadth: ['breadth', (v) => toNum(v, 0)],
      height: ['height', (v) => toNum(v, 0)]
    };

    const sets = [];
    const params = [];
    for (const [k, [col, fn]] of Object.entries(fieldMap)) {
      if (patch[k] !== undefined) {
        sets.push(`${col} = ?`);
        params.push(fn(patch[k]));
      }
    }
    if (sets.length > 0) {
      sets.push('updated_at = ?');
      params.push(toMysqlDate(new Date()));
      params.push(String(id), String(userId));
      await exec(`UPDATE products SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, params, txConn);
    }
    if (patch.variants !== undefined) {
      await replaceVariants(id, Array.isArray(patch.variants) ? patch.variants : [], txConn);
    }
    return findProductById(id, userId, txConn);
  };

  const updated = conn ? await run(conn) : await withTransaction(run);
  await invalidateStoreCache(userId, PRODUCT_CACHE_NAMESPACES);
  return updated;
}

export async function adjustProductStockDelta(userId, productId, variantId, delta, conn = null) {
  if (!isValidId(productId) || !Number.isFinite(delta) || delta === 0) return false;
  const run = async (txConn) => {
    const product = await queryOne(
      'SELECT id, track_quantity, product_type, stock FROM products WHERE id = ? AND user_id = ? FOR UPDATE',
      [String(productId), String(userId)],
      txConn
    );
    if (!product) return false;
    if (!toBool(product.track_quantity, true)) return false;
    if (['service', 'license', 'digital'].includes(str(product.product_type))) return false;

    if (variantId) {
      const variant = await queryOne(
        'SELECT id, track_quantity, stock FROM product_variants WHERE product_id = ? AND variant_id = ? FOR UPDATE',
        [String(productId), String(variantId)],
        txConn
      );
      if (!variant || !toBool(variant.track_quantity, true)) return false;
      await exec(
        'UPDATE product_variants SET stock = stock + ? WHERE id = ?',
        [delta, variant.id],
        txConn
      );
    }
    await exec(
      'UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ? AND user_id = ?',
      [delta, toMysqlDate(new Date()), String(productId), String(userId)],
      txConn
    );
    return true;
  };
  const changed = conn ? await run(conn) : await withTransaction(run);
  if (changed) await invalidateStoreCache(userId, PRODUCT_CACHE_NAMESPACES);
  return changed;
}

export async function deleteProductById(id, userId) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM products WHERE id = ? AND user_id = ?', [String(id), String(userId)]);
  await invalidateStoreCache(userId, PRODUCT_CACHE_NAMESPACES);
  return Number(result?.affectedRows || 0) > 0;
}

// --- Inventory Units ---

function mapCostRow(row) {
  return {
    id: str(row.cost_id),
    category: str(row.category, 'repair'),
    title: str(row.title),
    amount: toNum(row.amount, 0),
    date: fromMysqlDate(row.cost_date),
    paymentMode: str(row.payment_mode, 'Cash'),
    note: str(row.note)
  };
}

function mapHistoryRow(row) {
  return {
    event: str(row.event),
    refId: str(row.ref_id),
    refNumber: str(row.ref_number),
    date: fromMysqlDate(row.event_date),
    note: str(row.note)
  };
}

function mapUnitRow(row, costs = [], history = []) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    productId: str(row.product_id),
    productName: str(row.product_name),
    variantId: str(row.variant_id),
    variantTitle: str(row.variant_title),
    trackingType: str(row.tracking_type),
    serialNumber: str(row.serial_number),
    imei2: str(row.imei2),
    srNo: str(row.sr_no),
    condition: str(row.unit_condition, 'new'),
    batteryHealth: row.battery_health === null || row.battery_health === undefined ? null : toNum(row.battery_health),
    grade: str(row.grade),
    seller: {
      name: str(row.seller_name),
      phone: str(row.seller_phone),
      idProofType: str(row.seller_id_proof_type),
      idProofNumber: str(row.seller_id_proof_number)
    },
    purchaseCost: toNum(row.purchase_cost, 0),
    costs,
    repairCostTotal: toNum(row.repair_cost_total, 0),
    totalCost: toNum(row.total_cost, 0),
    warrantyMonths: toInt(row.warranty_months, 0),
    warrantyStartsOn: str(row.warranty_starts_on, 'sale_date'),
    warrantyStartDate: fromMysqlDate(row.warranty_start_date),
    warrantyEndDate: fromMysqlDate(row.warranty_end_date),
    status: str(row.status, 'in_stock'),
    purchaseId: str(row.purchase_id),
    purchaseNumber: str(row.purchase_number),
    purchaseDate: fromMysqlDate(row.purchase_date),
    supplierId: str(row.supplier_id),
    supplierName: str(row.supplier_name),
    soldInvoiceId: str(row.sold_invoice_id),
    soldInvoiceNumber: str(row.sold_invoice_number),
    soldDate: fromMysqlDate(row.sold_date),
    soldPrice: toNum(row.sold_price, 0),
    customerId: str(row.customer_id),
    customerName: str(row.customer_name),
    purchaseReturnId: str(row.purchase_return_id),
    purchaseReturnNumber: str(row.purchase_return_number),
    sellReturnId: str(row.sell_return_id),
    sellReturnNumber: str(row.sell_return_number),
    notes: str(row.notes),
    history,
    ...addTimestamps(row)
  };
}

async function attachUnitChildren(rows = [], conn = null) {
  if (!rows.length) return [];
  const ids = rows.map((r) => str(r.id));
  const inClause = buildInClause(ids);
  const [costRows, histRows] = await Promise.all([
    query(`SELECT * FROM inventory_unit_costs WHERE unit_id IN ${inClause.sql} ORDER BY cost_date ASC`, inClause.params, conn),
    query(`SELECT * FROM inventory_unit_history WHERE unit_id IN ${inClause.sql} ORDER BY sort_order ASC`, inClause.params, conn)
  ]);
  const costsMap = new Map();
  const histMap = new Map();
  for (const cr of costRows) {
    const uid = str(cr.unit_id);
    if (!costsMap.has(uid)) costsMap.set(uid, []);
    costsMap.get(uid).push(mapCostRow(cr));
  }
  for (const hr of histRows) {
    const uid = str(hr.unit_id);
    if (!histMap.has(uid)) histMap.set(uid, []);
    histMap.get(uid).push(mapHistoryRow(hr));
  }
  return rows.map((r) => mapUnitRow(r, costsMap.get(str(r.id)) || [], histMap.get(str(r.id)) || []));
}

export async function summarizeInStockUnitsByProduct(userId, productIds = []) {
  const cleanIds = Array.from(new Set((productIds || []).map(String).filter(isValidId)));
  if (!cleanIds.length) return [];
  const inClause = buildInClause(cleanIds);
  const rows = await query(
    `SELECT product_id, COALESCE(variant_id, '') AS variant_id,
            SUM(COALESCE(NULLIF(total_cost, 0), purchase_cost, 0)) AS total_valuation,
            COUNT(*) AS unit_count
     FROM inventory_units
     WHERE user_id = ? AND status = 'in_stock' AND product_id IN ${inClause.sql}
     GROUP BY product_id, COALESCE(variant_id, '')`,
    [String(userId), ...inClause.params]
  );
  return rows.map((r) => ({
    productId: str(r.product_id),
    variantId: str(r.variant_id),
    totalValuation: toNum(r.total_valuation, 0),
    unitCount: toInt(r.unit_count, 0)
  }));
}

export async function countUnitsByProduct(userId, productId) {
  const row = await queryOne(
    'SELECT COUNT(*) AS cnt FROM inventory_units WHERE user_id = ? AND product_id = ?',
    [String(userId), String(productId)]
  );
  return toInt(row?.cnt, 0);
}

export async function countUnitsByStatus(userId, productId, status = 'in_stock', variantId = null, conn = null) {
  const conds = ['user_id = ?', 'product_id = ?', 'status = ?'];
  const params = [String(userId), String(productId), String(status)];
  if (variantId !== null && variantId !== undefined) {
    conds.push('variant_id = ?');
    params.push(String(variantId));
  }
  const row = await queryOne(
    `SELECT COUNT(*) AS cnt FROM inventory_units WHERE ${conds.join(' AND ')}`,
    params,
    conn
  );
  return toInt(row?.cnt, 0);
}

export async function listInStockUnitCountsByVariant(userId, productId, conn = null) {
  const rows = await query(
    `SELECT variant_id, COUNT(*) AS cnt
     FROM inventory_units
     WHERE user_id = ? AND product_id = ? AND status = 'in_stock'
     GROUP BY variant_id`,
    [String(userId), String(productId)],
    conn
  );
  return rows.map((r) => ({ variantId: str(r.variant_id), count: toInt(r.cnt, 0) }));
}

export async function listInventoryUnits(userId, {
  productId = '',
  productIds = [],
  variantId = '',
  status = '',
  search = '',
  purchaseId = '',
  soldInvoiceId = '',
  limit = 250
} = {}) {
  const conds = ['user_id = ?'];
  const params = [String(userId)];
  if (productId && isValidId(productId)) {
    conds.push('product_id = ?');
    params.push(String(productId));
  } else if (Array.isArray(productIds) && productIds.length > 0) {
    const valid = productIds.map(String).filter(isValidId);
    if (!valid.length) return [];
    const inClause = buildInClause(valid);
    conds.push(`product_id IN ${inClause.sql}`);
    params.push(...inClause.params);
  }
  if (variantId !== '' && variantId !== undefined && variantId !== null) {
    conds.push('variant_id = ?');
    params.push(String(variantId));
  }
  if (status && status !== 'all') {
    conds.push('status = ?');
    params.push(String(status));
  }
  if (purchaseId) {
    conds.push('purchase_id = ?');
    params.push(String(purchaseId));
  }
  if (soldInvoiceId) {
    conds.push('sold_invoice_id = ?');
    params.push(String(soldInvoiceId));
  }
  if (search) {
    const like = `%${escapeLike(trimmedStr(search))}%`;
    conds.push('(serial_number LIKE ? OR imei2 LIKE ? OR sr_no LIKE ? OR product_name LIKE ? OR customer_name LIKE ? OR supplier_name LIKE ? OR sold_invoice_number LIKE ? OR purchase_number LIKE ?)');
    params.push(like, like, like, like, like, like, like, like);
  }
  const safeLimit = Math.min(1000, Math.max(1, toInt(limit, 250)));
  const rows = await query(
    `SELECT * FROM inventory_units WHERE ${conds.join(' AND ')} ORDER BY created_at DESC LIMIT ${safeLimit}`,
    params
  );
  return attachUnitChildren(rows);
}

export async function findInventoryUnitById(id, userId = null, conn = null) {
  if (!isValidId(id)) return null;
  const sql = userId
    ? 'SELECT * FROM inventory_units WHERE id = ? AND user_id = ?'
    : 'SELECT * FROM inventory_units WHERE id = ?';
  const params = userId ? [String(id), String(userId)] : [String(id)];
  const row = await queryOne(sql, params, conn);
  if (!row) return null;
  const [mapped] = await attachUnitChildren([row], conn);
  return mapped;
}

export async function findInventoryUnitsByIds(ids = [], userId = null, conn = null) {
  const cleanIds = Array.from(new Set((ids || []).map(String).filter(isValidId)));
  if (!cleanIds.length) return [];
  const inClause = buildInClause(cleanIds);
  const sql = userId
    ? `SELECT * FROM inventory_units WHERE user_id = ? AND id IN ${inClause.sql}`
    : `SELECT * FROM inventory_units WHERE id IN ${inClause.sql}`;
  const params = userId ? [String(userId), ...inClause.params] : inClause.params;
  const rows = await query(sql, params, conn);
  return attachUnitChildren(rows, conn);
}

export async function findExistingIdentifiers(userId, serials = [], imeis = [], srNos = [], { excludeIds = [] } = {}, conn = null) {
  const all = Array.from(new Set([...serials, ...imeis, ...srNos].map((x) => trimmedStr(x)).filter(Boolean)));
  if (!all.length) return [];
  const inClause = buildInClause(all);
  const params = [String(userId), ...inClause.params, ...inClause.params, ...inClause.params];
  let excludeSql = '';
  const validExclude = (excludeIds || []).map(String).filter(isValidId);
  if (validExclude.length > 0) {
    const exIn = buildInClause(validExclude);
    excludeSql = ` AND id NOT IN ${exIn.sql}`;
    params.push(...exIn.params);
  }
  const rows = await query(
    `SELECT id, serial_number, imei2, sr_no, product_name, status FROM inventory_units
     WHERE user_id = ? AND (serial_number IN ${inClause.sql} OR imei2 IN ${inClause.sql} OR sr_no IN ${inClause.sql})${excludeSql}`,
    params,
    conn
  );
  return rows.map((r) => ({
    id: str(r.id),
    serialNumber: str(r.serial_number),
    imei2: str(r.imei2),
    srNo: str(r.sr_no),
    productName: str(r.product_name),
    status: str(r.status)
  }));
}

export async function createInventoryUnit(data, conn = null) {
  const id = ensureId(data.id);
  const now = new Date();
  const run = async (txConn) => {
    const seller = data.seller || {};
    await exec(
      `INSERT INTO inventory_units
        (id, user_id, product_id, product_name, variant_id, variant_title, tracking_type, serial_number, imei2, sr_no,
         unit_condition, battery_health, grade, seller_name, seller_phone, seller_id_proof_type, seller_id_proof_number,
         purchase_cost, repair_cost_total, total_cost, warranty_months, warranty_starts_on, warranty_start_date, warranty_end_date,
         status, purchase_id, purchase_number, purchase_date, supplier_id, supplier_name,
         sold_invoice_id, sold_invoice_number, sold_date, sold_price, customer_id, customer_name,
         purchase_return_id, purchase_return_number, sell_return_id, sell_return_number, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        String(data.userId),
        String(data.productId),
        trimmedStr(data.productName),
        trimmedStr(data.variantId),
        trimmedStr(data.variantTitle),
        str(data.trackingType, 'serial'),
        trimmedStr(data.serialNumber),
        trimmedStr(data.imei2),
        trimmedStr(data.srNo),
        str(data.condition, 'new'),
        data.batteryHealth === null || data.batteryHealth === undefined || data.batteryHealth === '' ? null : toNum(data.batteryHealth),
        str(data.grade),
        trimmedStr(seller.name),
        trimmedStr(seller.phone),
        trimmedStr(seller.idProofType),
        trimmedStr(seller.idProofNumber),
        toNum(data.purchaseCost, 0),
        toNum(data.repairCostTotal, 0),
        toNum(data.totalCost, toNum(data.purchaseCost, 0) + toNum(data.repairCostTotal, 0)),
        toInt(data.warrantyMonths, 0),
        str(data.warrantyStartsOn, 'sale_date'),
        toMysqlDate(data.warrantyStartDate),
        toMysqlDate(data.warrantyEndDate),
        str(data.status, 'in_stock'),
        str(data.purchaseId),
        str(data.purchaseNumber),
        toMysqlDate(data.purchaseDate),
        str(data.supplierId),
        str(data.supplierName),
        str(data.soldInvoiceId),
        str(data.soldInvoiceNumber),
        toMysqlDate(data.soldDate),
        toNum(data.soldPrice, 0),
        str(data.customerId),
        str(data.customerName),
        str(data.purchaseReturnId),
        str(data.purchaseReturnNumber),
        str(data.sellReturnId),
        str(data.sellReturnNumber),
        trimmedStr(data.notes),
        toMysqlDate(data.createdAt || now),
        toMysqlDate(data.updatedAt || now)
      ],
      txConn
    );
    if (Array.isArray(data.costs) && data.costs.length > 0) {
      for (const c of data.costs) {
        await exec(
          `INSERT INTO inventory_unit_costs (id, unit_id, cost_id, category, title, amount, cost_date, payment_mode, note)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            newId(), id, trimmedStr(c.id) || newId(), str(c.category, 'repair'),
            trimmedStr(c.title), toNum(c.amount, 0), toMysqlDate(c.date || now),
            str(c.paymentMode, 'Cash'), trimmedStr(c.note)
          ],
          txConn
        );
      }
    }
    if (Array.isArray(data.history) && data.history.length > 0) {
      for (let i = 0; i < data.history.length; i++) {
        const h = data.history[i];
        await exec(
          `INSERT INTO inventory_unit_history (id, unit_id, sort_order, event, ref_id, ref_number, event_date, note)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            newId(), id, i, trimmedStr(h.event), str(h.refId), str(h.refNumber),
            toMysqlDate(h.date || now), trimmedStr(h.note)
          ],
          txConn
        );
      }
    }
    return findInventoryUnitById(id, data.userId, txConn);
  };
  const created = conn ? await run(conn) : await withTransaction(run);
  await invalidateStoreCache(data.userId, UNIT_CACHE_NAMESPACES);
  return created;
}

export async function updateInventoryUnit(id, userId, patch = {}, conn = null) {
  if (!isValidId(id)) return null;
  const sets = [];
  const params = [];
  const add = (col, val) => { sets.push(`${col} = ?`); params.push(val); };

  if (patch.productName !== undefined) add('product_name', trimmedStr(patch.productName));
  if (patch.variantId !== undefined) add('variant_id', trimmedStr(patch.variantId));
  if (patch.variantTitle !== undefined) add('variant_title', trimmedStr(patch.variantTitle));
  if (patch.trackingType !== undefined) add('tracking_type', str(patch.trackingType));
  if (patch.serialNumber !== undefined) add('serial_number', trimmedStr(patch.serialNumber));
  if (patch.imei2 !== undefined) add('imei2', trimmedStr(patch.imei2));
  if (patch.srNo !== undefined) add('sr_no', trimmedStr(patch.srNo));
  if (patch.condition !== undefined) add('unit_condition', str(patch.condition));
  if (patch.batteryHealth !== undefined) {
    add('battery_health', patch.batteryHealth === null || patch.batteryHealth === '' ? null : toNum(patch.batteryHealth));
  }
  if (patch.grade !== undefined) add('grade', str(patch.grade));
  if (patch.seller !== undefined && patch.seller) {
    add('seller_name', trimmedStr(patch.seller.name));
    add('seller_phone', trimmedStr(patch.seller.phone));
    add('seller_id_proof_type', trimmedStr(patch.seller.idProofType));
    add('seller_id_proof_number', trimmedStr(patch.seller.idProofNumber));
  }
  if (patch.purchaseCost !== undefined) add('purchase_cost', toNum(patch.purchaseCost, 0));
  if (patch.repairCostTotal !== undefined) add('repair_cost_total', toNum(patch.repairCostTotal, 0));
  if (patch.totalCost !== undefined) add('total_cost', toNum(patch.totalCost, 0));
  if (patch.warrantyMonths !== undefined) add('warranty_months', toInt(patch.warrantyMonths, 0));
  if (patch.warrantyStartsOn !== undefined) add('warranty_starts_on', str(patch.warrantyStartsOn));
  if (patch.warrantyStartDate !== undefined) add('warranty_start_date', toMysqlDate(patch.warrantyStartDate));
  if (patch.warrantyEndDate !== undefined) add('warranty_end_date', toMysqlDate(patch.warrantyEndDate));
  if (patch.status !== undefined) add('status', str(patch.status));
  if (patch.purchaseId !== undefined) add('purchase_id', str(patch.purchaseId));
  if (patch.purchaseNumber !== undefined) add('purchase_number', str(patch.purchaseNumber));
  if (patch.purchaseDate !== undefined) add('purchase_date', toMysqlDate(patch.purchaseDate));
  if (patch.supplierId !== undefined) add('supplier_id', str(patch.supplierId));
  if (patch.supplierName !== undefined) add('supplier_name', str(patch.supplierName));
  if (patch.soldInvoiceId !== undefined) add('sold_invoice_id', str(patch.soldInvoiceId));
  if (patch.soldInvoiceNumber !== undefined) add('sold_invoice_number', str(patch.soldInvoiceNumber));
  if (patch.soldDate !== undefined) add('sold_date', toMysqlDate(patch.soldDate));
  if (patch.soldPrice !== undefined) add('sold_price', toNum(patch.soldPrice, 0));
  if (patch.customerId !== undefined) add('customer_id', str(patch.customerId));
  if (patch.customerName !== undefined) add('customer_name', str(patch.customerName));
  if (patch.purchaseReturnId !== undefined) add('purchase_return_id', str(patch.purchaseReturnId));
  if (patch.purchaseReturnNumber !== undefined) add('purchase_return_number', str(patch.purchaseReturnNumber));
  if (patch.sellReturnId !== undefined) add('sell_return_id', str(patch.sellReturnId));
  if (patch.sellReturnNumber !== undefined) add('sell_return_number', str(patch.sellReturnNumber));
  if (patch.notes !== undefined) add('notes', trimmedStr(patch.notes));

  if (sets.length > 0) {
    sets.push('updated_at = ?');
    params.push(toMysqlDate(new Date()));
    params.push(String(id), String(userId));
    await exec(`UPDATE inventory_units SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, params, conn);
    await invalidateStoreCache(userId, UNIT_CACHE_NAMESPACES);
  }
  return findInventoryUnitById(id, userId, conn);
}

export async function appendUnitHistory(unitId, entry = {}, conn = null) {
  const row = await queryOne(
    'SELECT COALESCE(MAX(sort_order), -1) + 1 AS next_order FROM inventory_unit_history WHERE unit_id = ?',
    [String(unitId)],
    conn
  );
  await exec(
    `INSERT INTO inventory_unit_history (id, unit_id, sort_order, event, ref_id, ref_number, event_date, note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      newId(),
      String(unitId),
      toInt(row?.next_order, 0),
      trimmedStr(entry.event),
      str(entry.refId),
      str(entry.refNumber),
      toMysqlDate(entry.date, { defaultNow: true }),
      trimmedStr(entry.note)
    ],
    conn
  );
}

export async function addUnitCostEntry(unitId, costEntry, conn = null) {
  await exec(
    `INSERT INTO inventory_unit_costs (id, unit_id, cost_id, category, title, amount, cost_date, payment_mode, note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      newId(),
      String(unitId),
      trimmedStr(costEntry.id) || newId(),
      str(costEntry.category, 'repair'),
      trimmedStr(costEntry.title),
      toNum(costEntry.amount, 0),
      toMysqlDate(costEntry.date, { defaultNow: true }),
      str(costEntry.paymentMode, 'Cash'),
      trimmedStr(costEntry.note)
    ],
    conn
  );
}

export async function deleteUnitCostEntry(unitId, costId, conn = null) {
  const result = await exec(
    'DELETE FROM inventory_unit_costs WHERE unit_id = ? AND cost_id = ?',
    [String(unitId), String(costId)],
    conn
  );
  return Number(result?.affectedRows || 0) > 0;
}

export async function deleteInventoryUnitById(id, userId, conn = null) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM inventory_units WHERE id = ? AND user_id = ?', [String(id), String(userId)], conn);
  await invalidateStoreCache(userId, UNIT_CACHE_NAMESPACES);
  return Number(result?.affectedRows || 0) > 0;
}

export async function deleteInventoryUnitsByIds(ids = [], userId, conn = null) {
  const cleanIds = Array.from(new Set((ids || []).map(String).filter(isValidId)));
  if (!cleanIds.length) return 0;
  const inClause = buildInClause(cleanIds);
  const result = await exec(
    `DELETE FROM inventory_units WHERE user_id = ? AND id IN ${inClause.sql}`,
    [String(userId), ...inClause.params],
    conn
  );
  await invalidateStoreCache(userId, UNIT_CACHE_NAMESPACES);
  return Number(result?.affectedRows || 0);
}

export async function stampSoldInvoiceOnUnits(unitIds = [], userId, { invoiceId, invoiceNumber }, conn = null) {
  const cleanIds = Array.from(new Set((unitIds || []).map(String).filter(isValidId)));
  if (!cleanIds.length) return 0;
  const inClause = buildInClause(cleanIds);
  const result = await exec(
    `UPDATE inventory_units
     SET sold_invoice_id = ?, sold_invoice_number = ?, updated_at = ?
     WHERE user_id = ? AND id IN ${inClause.sql}`,
    [str(invoiceId), str(invoiceNumber), toMysqlDate(new Date()), String(userId), ...inClause.params],
    conn
  );
  await invalidateStoreCache(userId, UNIT_CACHE_NAMESPACES);
  return Number(result?.affectedRows || 0);
}
