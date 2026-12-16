import express from 'express';
import * as catalogRepo from '../repositories/catalogRepo.js';
import {
  addUnitCostForUser,
  createOpeningUnitsForUser,
  deleteUnitCostForUser,
  deleteUnitForUser,
  updateUnitDetailsForUser
} from '../services/unitService.js';
import { parseDateOrNow } from '../services/dateHelper.js';
import { importBulkProducts } from '../lib/bulkProductImport.js';
import { cacheGet, cacheSet, storeCacheKey } from '../lib/cache.js';
import { isValidId } from '../lib/ids.js';
import { pickAllowedFields, resolveProductPhotoPayload, sendSafeError } from '../lib/security.js';
import { authenticateToken, requireRole, validateIdParam } from '../middleware/auth.js';
import { ALL_ROLES, getStoreUserId } from '../../server/utils/authHelpers.js';
import { deleteS3Objects, extractS3KeyFromRef, isS3Configured, resolveMediaReadUrl } from '../../server/utils/s3Storage.js';
import { normalizeTrackingType } from '../../shared/unitTracking.js';
import { isValidProductTypeInput, normalizeProductType, productTypeRequiresStock } from '../../shared/productTypes.js';

const router = express.Router();
const PRODUCTS_CACHE_TTL = 60;

const PRODUCT_ALLOWED_UPDATE_FIELDS = [
  'name', 'productType', 'photoUrl', 'photoUrls', 'barcode', 'sku', 'category', 'hsnCode', 'description', 'keyHighlights',
  'hasVariants', 'options', 'variants', 'excludedVariantKeys', 'trackingType',
  'defaultWarrantyMonths', 'warrantyStartsOn', 'originalPrice', 'discount', 'discountType',
  'sellingPrice', 'costPrice', 'wholesalePrice', 'gstRate', 'isTaxInclusive', 'taxType',
  'stock', 'trackQuantity', 'minStockAlert', 'unit', 'badge', 'manufactureDate',
  'expiryDate', 'processingTime', 'weight', 'length', 'breadth', 'height'
];

async function resolveProductMediaUrls(product) {
  if (!product || !isS3Configured()) return product;
  const list = Array.isArray(product.photoUrls) ? product.photoUrls : [];
  const needsSingle = Boolean(product.photoUrl && String(product.photoUrl).startsWith('s3://'));
  const needsList = list.some((u) => String(u || '').startsWith('s3://'));
  if (!needsSingle && !needsList) return product;
  const resolvedList = await Promise.all(list.map((u) => (String(u || '').startsWith('s3://') ? resolveMediaReadUrl(u) : u)));
  const resolvedSingle = needsSingle ? await resolveMediaReadUrl(product.photoUrl) : (product.photoUrl || resolvedList[0] || '');
  return {
    ...product,
    photoUrl: resolvedSingle,
    photoUrls: resolvedList.length > 0 ? resolvedList : (resolvedSingle ? [resolvedSingle] : [])
  };
}

function collectProductS3Keys(product) {
  if (!product || !isS3Configured()) return [];
  const rawList = [product.photoUrl, ...(Array.isArray(product.photoUrls) ? product.photoUrls : [])].filter(Boolean);
  const keys = new Set();
  for (const raw of rawList) {
    const key = extractS3KeyFromRef(raw);
    if (key) keys.add(key);
  }
  return [...keys];
}

router.get('/api/products', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const { search, category } = req.query;
    const hasSearch = Boolean(search && String(search).trim());
    const hasCategory = Boolean(category && category !== 'All');
    const cacheable = !hasSearch && !hasCategory;
    const cacheKey = cacheable ? storeCacheKey(storeUserId, 'products') : '';
    if (cacheable) {
      const cached = await cacheGet(cacheKey);
      if (Array.isArray(cached)) {
        return res.json({ success: true, count: cached.length, products: cached });
      }
    }

    const products = await catalogRepo.listProductsByUser(storeUserId, {
      category: hasCategory ? String(category) : '',
      search: hasSearch ? String(search).trim() : ''
    });

    const trackedIds = products
      .filter((p) => p.trackingType && p.trackingType !== 'none')
      .map((p) => p.id)
      .filter(isValidId);

    if (trackedIds.length > 0) {
      const summaryRows = await catalogRepo.summarizeInStockUnitsByProduct(storeUserId, trackedIds);
      const map = new Map();
      for (const r of summaryRows) {
        if (!map.has(r.productId)) {
          map.set(r.productId, { totalValuation: 0, unitCount: 0, variantCounts: new Map() });
        }
        const entry = map.get(r.productId);
        entry.totalValuation += Number(r.totalValuation) || 0;
        entry.unitCount += Number(r.unitCount) || 0;
        entry.variantCounts.set(r.variantId, (entry.variantCounts.get(r.variantId) || 0) + (Number(r.unitCount) || 0));
      }
      for (const p of products) {
        if (p.trackingType && p.trackingType !== 'none') {
          const hit = map.get(String(p.id));
          p.trackedValuationTotal = hit ? Math.round(hit.totalValuation * 100) / 100 : 0;
          p.stock = hit ? hit.unitCount : 0;
          if (p.hasVariants && Array.isArray(p.variants)) {
            p.variants = p.variants.map((v) => ({
              ...v,
              stock: hit ? (hit.variantCounts.get(String(v.id || '')) || 0) : 0
            }));
          }
        }
      }
    }

    const hydrated = isS3Configured() ? await Promise.all(products.map(resolveProductMediaUrls)) : products;
    if (cacheable) await cacheSet(cacheKey, hydrated, PRODUCTS_CACHE_TTL);
    res.json({ success: true, count: hydrated.length, products: hydrated });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/products', authenticateToken, requireRole('superAdmin', 'admin', 'manager'), async (req, res) => {
  try {
    const {
      name, productType: rawProductType, barcode, sku, category, hsnCode,
      costPrice, sellingPrice, originalPrice, discount, discountType,
      description, keyHighlights, gstRate, stock, trackQuantity,
      minStockAlert, unit, badge, manufactureDate, expiryDate
    } = req.body;

    if (rawProductType !== undefined && rawProductType !== '' && !isValidProductTypeInput(rawProductType)) {
      return res.status(400).json({ success: false, message: 'productType must be physical, service, license, or digital.' });
    }
    const cleanProductType = normalizeProductType(rawProductType);
    const requiresStock = productTypeRequiresStock(cleanProductType);
    const storeUserId = getStoreUserId(req.user);

    const photoCheck = resolveProductPhotoPayload(req.body, {
      fallbackWhenUndefined: true,
      storeUserId,
      expectedFolder: 'products'
    });
    if (!photoCheck.ok) return res.status(400).json({ success: false, message: photoCheck.message });

    const cleanMfgDate = manufactureDate ? String(manufactureDate).trim().slice(0, 10) : '';
    const cleanExpDate = expiryDate ? String(expiryDate).trim().slice(0, 10) : '';
    if (cleanMfgDate && cleanExpDate && cleanExpDate < cleanMfgDate) {
      return res.status(400).json({ success: false, message: 'Expiry Date cannot be earlier than Manufacture Date.' });
    }

    const finalPrice = sellingPrice !== undefined && sellingPrice !== ''
      ? Number(sellingPrice)
      : (originalPrice !== undefined && originalPrice !== '' ? Number(originalPrice) : undefined);

    if (!name || !String(name).trim() || String(name).trim().length > 200 || finalPrice === undefined || !Number.isFinite(finalPrice) || finalPrice < 0) {
      return res.status(400).json({ success: false, message: 'Product Title (max 200 chars) and valid non-negative Price are required' });
    }
    if ((stock !== undefined && stock !== '' && (!Number.isFinite(Number(stock)) || Number(stock) < 0)) ||
        (costPrice !== undefined && costPrice !== '' && (!Number.isFinite(Number(costPrice)) || Number(costPrice) < 0))) {
      return res.status(400).json({ success: false, message: 'Stock and Cost Price must be non-negative numbers' });
    }

    const finalBarcode = barcode?.trim() || `${Math.floor(1000000000000 + Math.random() * 9000000000000)}`;
    const existing = await catalogRepo.findProductByBarcodeOrSku(storeUserId, finalBarcode);
    if (existing && existing.barcode === finalBarcode) {
      return res.status(400).json({ success: false, message: `Barcode "${finalBarcode}" already exists in your inventory.` });
    }

    let parsedHighlights = [];
    if (Array.isArray(keyHighlights)) parsedHighlights = keyHighlights.map((h) => String(h).trim()).filter(Boolean);
    else if (typeof keyHighlights === 'string') parsedHighlights = keyHighlights.split('\n').map((h) => h.trim().replace(/^[•\-*]\s*/, '')).filter(Boolean);

    const hasVariants = Boolean(req.body.hasVariants);
    const options = Array.isArray(req.body.options) ? req.body.options : [];
    let variants = Array.isArray(req.body.variants) ? req.body.variants : [];
    const trackingType = requiresStock ? normalizeTrackingType(req.body.trackingType) : 'none';
    const defaultWarrantyMonths = Math.max(0, Math.floor(Number(req.body.defaultWarrantyMonths) || 0));
    const warrantyStartsOn = req.body.warrantyStartsOn === 'purchase_date' ? 'purchase_date' : 'sale_date';
    const excludedVariantKeys = Array.isArray(req.body.excludedVariantKeys)
      ? req.body.excludedVariantKeys.map((k) => String(k || '').trim()).filter(Boolean)
      : [];
    const isTrackQty = requiresStock && (trackQuantity !== undefined ? Boolean(trackQuantity) : true);

    if (!requiresStock && variants.length > 0) {
      variants = variants.map((v) => ({ ...v, stock: 0, openingStock: 0, trackQuantity: false, isActive: v.isActive !== false }));
    } else if (trackingType !== 'none' && hasVariants && variants.length > 0) {
      variants = variants.map((v) => ({
        ...v, stock: 0, openingStock: 0, trackQuantity: true, isActive: v.isActive !== false,
        warrantyMonths: v.warrantyMonths !== undefined ? Math.max(0, Math.floor(Number(v.warrantyMonths) || 0)) : defaultWarrantyMonths
      }));
    } else if (hasVariants && variants.length > 0) {
      variants = variants.map((v) => {
        const vTrackQty = isTrackQty && v.trackQuantity !== false;
        const vStock = vTrackQty ? Math.max(0, Number(v.stock) || 0) : 0;
        return { ...v, stock: vStock, trackQuantity: vTrackQty, openingStock: vTrackQty ? vStock : 0 };
      });
    }

    let computedStock = !isTrackQty || trackingType !== 'none' ? 0 : (Number(stock) || 0);
    let computedOpeningStock = !isTrackQty || trackingType !== 'none' ? 0 : Math.max(0, Number(stock) || 0);
    let computedSellingPrice = finalPrice;
    let computedOriginalPrice = originalPrice ? Number(originalPrice) : finalPrice;

    if (hasVariants && variants.length > 0) {
      computedStock = !isTrackQty || trackingType !== 'none' ? 0 : variants.reduce((acc, v) => acc + (Number(v.stock) || 0), 0);
      computedOpeningStock = !isTrackQty || trackingType !== 'none' ? 0 : variants.reduce((acc, v) => acc + (Number(v.openingStock) || 0), 0);
      const minVarPrice = Math.min(...variants.map((v) => Number(v.sellingPrice) || 0));
      if (!Number.isNaN(minVarPrice) && minVarPrice > 0) {
        computedSellingPrice = minVarPrice;
        const matchingVar = variants.find((v) => Number(v.sellingPrice) === minVarPrice);
        if (matchingVar?.originalPrice) computedOriginalPrice = Number(matchingVar.originalPrice);
      }
    }

    const isInc = req.body.isTaxInclusive !== undefined
      ? Boolean(req.body.isTaxInclusive)
      : (req.body.taxType !== undefined ? req.body.taxType === 'inclusive' : true);

    const created = await catalogRepo.createProduct({
      userId: storeUserId,
      barcode: finalBarcode,
      sku: sku?.trim() || '',
      name: name.trim(),
      productType: cleanProductType,
      photoUrl: photoCheck.photoUrl,
      photoUrls: photoCheck.photoUrls,
      description: description?.trim() || '',
      keyHighlights: parsedHighlights,
      hasVariants,
      options,
      variants,
      excludedVariantKeys,
      trackingType,
      defaultWarrantyMonths,
      warrantyStartsOn,
      originalPrice: computedOriginalPrice,
      discount: discount ? Number(discount) : 0,
      discountType: discountType || 'flat',
      sellingPrice: computedSellingPrice,
      costPrice: Number(req.body.wholesalePrice || costPrice) || 0,
      wholesalePrice: Number(req.body.wholesalePrice || costPrice) || 0,
      gstRate: Number(gstRate) || 0,
      isTaxInclusive: isInc,
      taxType: isInc ? 'inclusive' : 'exclusive',
      stock: computedStock,
      openingStock: computedOpeningStock,
      openingStockDate: computedOpeningStock > 0 ? (req.body.openingStockDate ? parseDateOrNow(req.body.openingStockDate) : new Date()) : null,
      trackQuantity: isTrackQty,
      minStockAlert: requiresStock && minStockAlert !== undefined ? Number(minStockAlert) : (requiresStock ? 10 : 0),
      unit: unit || 'pcs',
      category: category?.trim() || 'General',
      hsnCode: hsnCode?.trim() || '9999',
      badge: badge?.trim() || '',
      manufactureDate: cleanMfgDate,
      expiryDate: cleanExpDate,
      processingTime: requiresStock ? (Number(req.body.processingTime) || 0) : 0,
      weight: requiresStock ? (Number(req.body.weight) || 0) : 0,
      length: requiresStock ? (Number(req.body.length) || 0) : 0,
      breadth: requiresStock ? (Number(req.body.breadth) || 0) : 0,
      height: requiresStock ? (Number(req.body.height) || 0) : 0
    });

    res.status(201).json({ success: true, product: await resolveProductMediaUrls(created) });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/products/bulk', authenticateToken, requireRole('superAdmin', 'admin', 'manager'), async (req, res) => {
  try {
    const { products: rawProducts, updateIfExists = true } = req.body;
    if (!Array.isArray(rawProducts) || rawProducts.length === 0) {
      return res.status(400).json({ success: false, message: 'Products list cannot be empty' });
    }
    if (rawProducts.length > 2000) {
      return res.status(400).json({ success: false, message: 'Bulk import cannot exceed 2000 products per request' });
    }
    const { createdCount, updatedCount, total, errors } = await importBulkProducts({
      targetUserId: getStoreUserId(req.user),
      rawProducts,
      updateIfExists
    });
    res.status(200).json({
      success: true,
      count: createdCount,
      updated: updatedCount,
      total,
      errors: errors.length > 0 ? errors : undefined,
      message: `Successfully processed ${total} products (${createdCount} added, ${updatedCount} updated).`
    });
  } catch (err) {
    return sendSafeError(res, err, 500, err.message);
  }
});

router.put('/api/products/:id', authenticateToken, requireRole('superAdmin', 'admin', 'manager'), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const existingProd = await catalogRepo.findProductById(req.params.id, storeUserId);
    if (!existingProd) return res.status(404).json({ success: false, message: 'Product not found or access denied' });

    const updateData = pickAllowedFields(req.body, PRODUCT_ALLOWED_UPDATE_FIELDS);
    if (updateData.name !== undefined) {
      if (typeof updateData.name !== 'string' || !updateData.name.trim() || updateData.name.trim().length > 200) {
        return res.status(400).json({ success: false, message: 'Product name must be between 1 and 200 characters.' });
      }
      updateData.name = updateData.name.trim();
    }
    for (const [textField, maxLen] of [['sku', 100], ['barcode', 100], ['hsnCode', 30], ['category', 100], ['unit', 50]]) {
      if (updateData[textField] !== undefined) {
        const cleanVal = String(updateData[textField] ?? '').trim();
        if (cleanVal.length > maxLen) return res.status(400).json({ success: false, message: `${textField} cannot exceed ${maxLen} characters.` });
        updateData[textField] = cleanVal;
      }
    }
    for (const numField of ['sellingPrice', 'originalPrice', 'costPrice', 'wholesalePrice', 'discount', 'stock', 'minStockAlert', 'gstRate', 'defaultWarrantyMonths']) {
      if (updateData[numField] !== undefined) {
        const numVal = Number(updateData[numField]);
        if (!Number.isFinite(numVal) || numVal < 0) return res.status(400).json({ success: false, message: `${numField} must be a valid non-negative number.` });
        if (numField === 'gstRate' && numVal > 100) return res.status(400).json({ success: false, message: 'gstRate cannot exceed 100%.' });
      }
    }

    const photoCheck = resolveProductPhotoPayload({
      ...updateData,
      ...(req.body?.imageUrl !== undefined ? { imageUrl: req.body.imageUrl } : {}),
      ...(req.body?.imageUrls !== undefined ? { imageUrls: req.body.imageUrls } : {}),
      ...(req.body?.images !== undefined ? { images: req.body.images } : {})
    }, { storeUserId, expectedFolder: 'products' });
    if (!photoCheck.ok) return res.status(400).json({ success: false, message: photoCheck.message });
    if (photoCheck.provided) {
      updateData.photoUrl = photoCheck.photoUrl;
      updateData.photoUrls = photoCheck.photoUrls;
    }

    if (updateData.productType !== undefined) {
      if (!isValidProductTypeInput(updateData.productType)) {
        return res.status(400).json({ success: false, message: 'productType must be physical, service, license, or digital.' });
      }
      updateData.productType = normalizeProductType(updateData.productType);
    }
    if (updateData.trackingType !== undefined) {
      const raw = String(updateData.trackingType || '').trim().toLowerCase();
      const norm = normalizeTrackingType(raw);
      if (norm === 'none' && raw !== 'none') {
        return res.status(400).json({ success: false, message: 'trackingType must be none, serial, dual_serial, or imei.' });
      }
      updateData.trackingType = norm;
    }
    if (updateData.warrantyStartsOn !== undefined) {
      updateData.warrantyStartsOn = updateData.warrantyStartsOn === 'purchase_date' ? 'purchase_date' : 'sale_date';
    }
    if (Array.isArray(updateData.excludedVariantKeys)) {
      updateData.excludedVariantKeys = updateData.excludedVariantKeys.map((k) => String(k || '').trim()).filter(Boolean);
    }

    if (updateData.productType !== undefined || updateData.trackingType !== undefined || updateData.variants !== undefined) {
      const existingUnits = await catalogRepo.listInventoryUnits(storeUserId, { productId: req.params.id, limit: 1000 });
      const prevProductType = normalizeProductType(existingProd.productType);
      const nextProductType = updateData.productType !== undefined ? updateData.productType : prevProductType;
      const prevTracking = normalizeTrackingType(existingProd.trackingType);
      const nextTracking = !productTypeRequiresStock(nextProductType) ? 'none' : (updateData.trackingType !== undefined ? updateData.trackingType : prevTracking);

      if (existingUnits.length > 0 && !productTypeRequiresStock(nextProductType)) {
        return res.status(400).json({ success: false, message: `Cannot change product type while ${existingUnits.length} IMEI/Serial unit record(s) exist for this product.` });
      }
      if (existingUnits.length > 0 && nextTracking !== prevTracking) {
        return res.status(400).json({ success: false, message: `Cannot change tracking type while ${existingUnits.length} IMEI/Serial unit record(s) exist for this product.` });
      }
      if (Array.isArray(updateData.variants) && existingUnits.length > 0) {
        const nextVarIds = new Set(updateData.variants.map((v) => String(v.id || '')));
        const orphan = existingUnits.find((u) => u.variantId && !nextVarIds.has(String(u.variantId)));
        if (orphan) {
          return res.status(400).json({ success: false, message: `Cannot delete variant "${orphan.variantTitle || orphan.variantId}" because IMEI/Serial units exist for it. Disable the variant instead.` });
        }
      }
      if (nextTracking !== 'none') {
        const inStockUnits = existingUnits.filter((u) => u.status === 'in_stock');
        if (Array.isArray(updateData.variants) && updateData.variants.length > 0) {
          const counts = new Map();
          inStockUnits.forEach((u) => { const vid = String(u.variantId || ''); counts.set(vid, (counts.get(vid) || 0) + 1); });
          updateData.variants = updateData.variants.map((v) => ({ ...v, stock: counts.get(String(v.id || '')) || 0, trackQuantity: true }));
        }
        updateData.stock = inStockUnits.length;
      }
    }

    const resolvedProductType = updateData.productType !== undefined ? updateData.productType : normalizeProductType(existingProd.productType);
    const isNonStock = !productTypeRequiresStock(resolvedProductType);
    if (isNonStock) {
      Object.assign(updateData, { trackQuantity: false, trackingType: 'none', stock: 0, processingTime: 0, weight: 0, length: 0, breadth: 0, height: 0 });
      if (updateData.variants === undefined && Array.isArray(existingProd.variants) && existingProd.variants.length > 0) {
        updateData.variants = existingProd.variants.map((v) => ({ ...v, stock: 0, openingStock: 0, trackQuantity: false }));
      }
    }
    if (updateData.manufactureDate !== undefined) updateData.manufactureDate = updateData.manufactureDate ? String(updateData.manufactureDate).trim().slice(0, 10) : '';
    if (updateData.expiryDate !== undefined) updateData.expiryDate = updateData.expiryDate ? String(updateData.expiryDate).trim().slice(0, 10) : '';
    if (updateData.manufactureDate && updateData.expiryDate && updateData.expiryDate < updateData.manufactureDate) {
      return res.status(400).json({ success: false, message: 'Expiry Date cannot be earlier than Manufacture Date.' });
    }
    if (typeof updateData.keyHighlights === 'string') {
      updateData.keyHighlights = updateData.keyHighlights.split('\n').map((h) => h.trim().replace(/^[•\-*]\s*/, '')).filter(Boolean);
    }
    if (updateData.wholesalePrice !== undefined || updateData.costPrice !== undefined) {
      const priceVal = Number(updateData.wholesalePrice ?? updateData.costPrice) || 0;
      updateData.wholesalePrice = priceVal;
      updateData.costPrice = priceVal;
    }

    if (Array.isArray(updateData.variants) && updateData.variants.length > 0 && (updateData.hasVariants || isNonStock)) {
      const isStockProd = productTypeRequiresStock(resolvedProductType);
      const nextTracking = !isStockProd ? 'none' : (updateData.trackingType !== undefined ? updateData.trackingType : normalizeTrackingType(existingProd.trackingType));
      const isUnitTracked = isStockProd && nextTracking !== 'none';
      const prevOpening = new Map((existingProd.variants || []).map((pv) => [String(pv.id || ''), Math.max(0, Number(pv.openingStock) || 0)]));
      const prevVarIds = new Set((existingProd.variants || []).map((pv) => String(pv.id || '')));

      updateData.variants = updateData.variants.map((v) => {
        if (!isStockProd) return { ...v, stock: 0, openingStock: 0, trackQuantity: false };
        const vid = String(v.id || '');
        if (prevVarIds.has(vid)) return { ...v, openingStock: prevOpening.get(vid) ?? 0 };
        return { ...v, openingStock: !isUnitTracked && v.trackQuantity !== false ? Math.max(0, Number(v.stock) || 0) : 0 };
      });
      if (isStockProd) {
        const computedVarOpening = updateData.variants.reduce((acc, v) => acc + (Number(v.openingStock) || 0), 0);
        const prevProdOpening = Math.max(0, Number(existingProd.openingStock) || 0);
        if (computedVarOpening > prevProdOpening || (prevProdOpening === 0 && computedVarOpening > 0)) {
          updateData.openingStock = computedVarOpening;
          if (!existingProd.openingStockDate) updateData.openingStockDate = new Date();
        }
        updateData.stock = updateData.variants.reduce((acc, v) => acc + (Number(v.stock) || 0), 0);
      }
      const minVarPrice = Math.min(...updateData.variants.map((v) => Number(v.sellingPrice) || 0));
      if (!Number.isNaN(minVarPrice) && minVarPrice > 0) updateData.sellingPrice = minVarPrice;
    }

    if (updateData.isTaxInclusive !== undefined || updateData.taxType !== undefined) {
      const isInc = updateData.isTaxInclusive !== undefined ? Boolean(updateData.isTaxInclusive) : (updateData.taxType === 'inclusive');
      updateData.isTaxInclusive = isInc;
      updateData.taxType = isInc ? 'inclusive' : 'exclusive';
    }

    const prevKeys = isS3Configured() && photoCheck.provided ? collectProductS3Keys(existingProd) : [];
    const updated = await catalogRepo.updateProduct(req.params.id, storeUserId, updateData);
    if (!updated) return res.status(404).json({ success: false, message: 'Product not found or access denied' });
    if (prevKeys.length > 0) {
      const nextKeys = new Set(collectProductS3Keys(updated));
      const removed = prevKeys.filter((k) => !nextKeys.has(k));
      if (removed.length > 0) await deleteS3Objects(removed);
    }
    res.json({ success: true, product: await resolveProductMediaUrls(updated) });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Failed to update product.');
  }
});

router.delete('/api/products/:id', authenticateToken, requireRole('superAdmin', 'admin', 'manager'), validateIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const unitCount = await catalogRepo.countUnitsByProduct(storeUserId, req.params.id);
    if (unitCount > 0) {
      return res.status(400).json({ success: false, message: `Cannot delete product while ${unitCount} IMEI/Serial unit record(s) exist.` });
    }
    const existing = await catalogRepo.findProductById(req.params.id, storeUserId);
    if (!existing) return res.status(404).json({ success: false, message: 'Product not found or access denied' });
    await catalogRepo.deleteProductById(req.params.id, storeUserId);
    const s3Keys = collectProductS3Keys(existing);
    if (s3Keys.length > 0) await deleteS3Objects(s3Keys);
    res.json({ success: true, message: 'Product deleted successfully' });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// --- Inventory Units ---

router.get('/api/inventory-units', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    let productIds = [];
    let productId = '';
    if (req.query.productIds !== undefined && req.query.productIds !== '') {
      const raw = Array.isArray(req.query.productIds) ? req.query.productIds.join(',') : String(req.query.productIds);
      productIds = Array.from(new Set(raw.split(',').map((id) => id.trim()).filter(Boolean)));
      if (productIds.length === 0 || productIds.some((id) => !isValidId(id))) {
        return res.status(400).json({ success: false, message: 'Invalid productIds parameter.' });
      }
    } else if (req.query.productId) {
      if (!isValidId(req.query.productId)) return res.status(400).json({ success: false, message: 'Invalid productId parameter.' });
      productId = String(req.query.productId);
    }
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(500, Math.floor(rawLimit)) : 250;
    let units = await catalogRepo.listInventoryUnits(storeUserId, {
      productId,
      productIds,
      variantId: req.query.variantId !== undefined && req.query.variantId !== '' ? String(req.query.variantId) : '',
      status: req.query.status ? String(req.query.status) : '',
      search: req.query.search ? String(req.query.search).trim() : '',
      limit
    });
    if (req.query.condition && req.query.condition !== 'all') {
      units = units.filter((u) => u.condition === String(req.query.condition));
    }
    res.json({ success: true, count: units.length, units });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Failed to fetch inventory units.');
  }
});

router.get('/api/inventory-units/:id', authenticateToken, requireRole(...ALL_ROLES), validateIdParam(), async (req, res) => {
  try {
    const unit = await catalogRepo.findInventoryUnitById(req.params.id, getStoreUserId(req.user));
    if (!unit) return res.status(404).json({ success: false, message: 'Inventory unit not found or access denied.' });
    res.json({ success: true, unit });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Failed to fetch inventory unit.');
  }
});

router.post('/api/inventory-units', authenticateToken, requireRole('superAdmin', 'admin', 'manager'), async (req, res) => {
  try {
    const createdUnits = await createOpeningUnitsForUser({
      userId: getStoreUserId(req.user),
      productId: req.body?.productId,
      variantId: req.body?.variantId || '',
      condition: req.body?.condition || 'new',
      units: req.body?.units,
      purchaseCost: req.body?.purchaseCost,
      warrantyMonths: req.body?.warrantyMonths,
      notes: req.body?.notes || ''
    });
    res.status(201).json({ success: true, count: createdUnits.length, units: createdUnits });
  } catch (err) {
    if (err?.status && err.status < 500) return res.status(err.status).json({ success: false, message: err.message });
    return sendSafeError(res, err, 400, err?.message || 'Unable to add IMEI/Serial units.');
  }
});

router.put('/api/inventory-units/:id', authenticateToken, requireRole('superAdmin', 'admin', 'manager'), validateIdParam(), async (req, res) => {
  try {
    const unit = await updateUnitDetailsForUser({ userId: getStoreUserId(req.user), unitId: req.params.id, body: req.body || {} });
    res.json({ success: true, unit });
  } catch (err) {
    if (err?.status && err.status < 500) return res.status(err.status).json({ success: false, message: err.message });
    return sendSafeError(res, err, 400, err?.message || 'Unable to update unit.');
  }
});

router.delete('/api/inventory-units/:id', authenticateToken, requireRole('superAdmin', 'admin', 'manager'), validateIdParam(), async (req, res) => {
  try {
    await deleteUnitForUser({ userId: getStoreUserId(req.user), unitId: req.params.id });
    res.json({ success: true, message: 'Unit deleted.' });
  } catch (err) {
    if (err?.status && err.status < 500) return res.status(err.status).json({ success: false, message: err.message });
    return sendSafeError(res, err, 400, err?.message || 'Unable to delete unit.');
  }
});

router.post('/api/inventory-units/:id/costs', authenticateToken, requireRole('superAdmin', 'admin', 'manager'), validateIdParam(), async (req, res) => {
  try {
    const unit = await addUnitCostForUser({
      userId: getStoreUserId(req.user),
      unitId: req.params.id,
      category: req.body?.category,
      title: req.body?.title,
      amount: req.body?.amount,
      date: req.body?.date,
      paymentMode: req.body?.paymentMode,
      note: req.body?.note
    });
    res.status(201).json({ success: true, unit });
  } catch (err) {
    if (err?.status && err.status < 500) return res.status(err.status).json({ success: false, message: err.message });
    return sendSafeError(res, err, 400, err?.message || 'Unable to add cost.');
  }
});

router.delete('/api/inventory-units/:id/costs/:costId', authenticateToken, requireRole('superAdmin', 'admin', 'manager'), validateIdParam(), async (req, res) => {
  try {
    const unit = await deleteUnitCostForUser({ userId: getStoreUserId(req.user), unitId: req.params.id, costId: req.params.costId });
    res.json({ success: true, unit });
  } catch (err) {
    if (err?.status && err.status < 500) return res.status(err.status).json({ success: false, message: err.message });
    return sendSafeError(res, err, 400, err?.message || 'Unable to remove cost.');
  }
});

export default router;
