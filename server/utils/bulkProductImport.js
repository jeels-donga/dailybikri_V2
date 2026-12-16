/**
 * Server-side bulk product create/update processor supporting standalone and multi-variant products.
 */

import { normalizeTrackingType } from '../../shared/unitTracking.js';
import { normalizeProductType, productTypeRequiresStock } from '../../shared/productTypes.js';
import { resolveProductPhotoPayload } from './security.js';

function generateUniqueBarcode(usedBarcodes) {
  let candidate = '';
  do {
    candidate = `${Math.floor(1000000000000 + Math.random() * 9000000000000)}`;
  } while (usedBarcodes.has(candidate));
  usedBarcodes.add(candidate);
  return candidate;
}

function registerProductBarcodes(productDoc, barcodeMap, usedBarcodes) {
  if (!productDoc || !productDoc._id) return;
  if (productDoc.barcode) {
    const b = String(productDoc.barcode).trim();
    if (b) {
      barcodeMap.set(b, productDoc);
      usedBarcodes.add(b);
    }
  }
  if (productDoc.hasVariants && Array.isArray(productDoc.variants)) {
    productDoc.variants.forEach(v => {
      if (v.barcode) {
        const vb = String(v.barcode).trim();
        if (vb) {
          barcodeMap.set(vb, productDoc);
          usedBarcodes.add(vb);
        }
      }
    });
  }
}

function findExistingProductByBarcode(rawBarcode, rawVariants, barcodeMap) {
  if (rawBarcode && barcodeMap.has(rawBarcode)) {
    return barcodeMap.get(rawBarcode);
  }
  if (Array.isArray(rawVariants)) {
    for (const v of rawVariants) {
      const vb = v?.barcode ? String(v.barcode).trim() : '';
      if (vb && barcodeMap.has(vb)) {
        return barcodeMap.get(vb);
      }
    }
  }
  return null;
}

export async function importBulkProducts({ ProductModel, targetUserId, rawProducts, updateIfExists = true }) {
  let createdCount = 0;
  let updatedCount = 0;
  const errors = [];

  const existingProducts = await ProductModel.find(
    { userId: targetUserId },
    'barcode _id stock productType trackQuantity hasVariants variants trackingType defaultWarrantyMonths warrantyStartsOn excludedVariantKeys'
  ).lean();

  // barcodeMap only holds persisted DB documents (never _id: null);
  // usedBarcodes tracks all reserved/generated barcodes to avoid intra-batch collisions.
  const barcodeMap = new Map();
  const usedBarcodes = new Set();
  existingProducts.forEach(p => registerProductBarcodes(p, barcodeMap, usedBarcodes));

  for (let i = 0; i < rawProducts.length; i++) {
    const p = rawProducts[i];
    const name = p?.name ? String(p.name).trim() : '';
    const price = Number(p?.sellingPrice);

    if (!name || name.length > 200 || !Number.isFinite(price) || price < 0) {
      errors.push(`Row ${i + 1}: Valid Name (max 200 chars) and non-negative Selling Price are required`);
      continue;
    }

    const rawBarcode = p.barcode ? String(p.barcode).trim().slice(0, 80) : '';
    const origPrice = p.originalPrice !== undefined && p.originalPrice !== '' && !isNaN(Number(p.originalPrice))
      ? Number(p.originalPrice)
      : price;
    const discount = Number(p.discount) || 0;
    const costPrice = Number(p.wholesalePrice || p.costPrice) || 0;
    const rawStock = Number(p.stock) || 0;
    const gstRate = Number(p.gstRate !== undefined && !isNaN(Number(p.gstRate)) ? p.gstRate : 5);
    if (
      !Number.isFinite(costPrice) || costPrice < 0 ||
      !Number.isFinite(rawStock) || rawStock < 0 ||
      !Number.isFinite(discount) || discount < 0 ||
      !Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100
    ) {
      errors.push(`Row ${i + 1}: Stock, cost price, discount (>= 0), and GST rate (0-100) must be valid non-negative numbers`);
      continue;
    }
    const isInc = p.isTaxInclusive !== undefined
      ? Boolean(p.isTaxInclusive)
      : (p.taxType !== undefined ? String(p.taxType).toLowerCase() === 'inclusive' : true);
    const taxType = isInc ? 'inclusive' : 'exclusive';
    const category = p.category ? String(p.category).trim() : 'General';
    const unit = p.unit ? String(p.unit).trim() : 'Pieces (pcs)';
    const hsnCode = p.hsnCode ? String(p.hsnCode).trim() : '2106';
    const sku = p.sku ? String(p.sku).trim() : '';
    const minStockAlert = Number(p.minStockAlert) || 10;
    const manufactureDate = p.manufactureDate ? String(p.manufactureDate).trim().slice(0, 10) : '';
    const expiryDate = p.expiryDate ? String(p.expiryDate).trim().slice(0, 10) : '';

    // Check existing DB product BEFORE generating/reserving any new barcodes
    const matchedExisting = findExistingProductByBarcode(rawBarcode, p.variants, barcodeMap);
    const isUpdatingExisting = Boolean(matchedExisting && matchedExisting._id && updateIfExists);
    const productType = p.productType !== undefined && p.productType !== ''
      ? normalizeProductType(p.productType)
      : (isUpdatingExisting ? normalizeProductType(matchedExisting.productType) : 'physical');
    const requiresStock = productTypeRequiresStock(productType);
    const isTrackQty = requiresStock && p.trackQuantity !== false;
    const photoCheck = resolveProductPhotoPayload(p, { storeUserId: targetUserId, expectedFolder: 'products' });
    if (!photoCheck.ok) {
      errors.push(`Row ${i + 1}: ${photoCheck.message}`);
      continue;
    }
    const existingTracking = matchedExisting?.trackingType && matchedExisting.trackingType !== 'none'
      ? matchedExisting.trackingType
      : 'none';
    const nextTrackingType = !requiresStock
      ? 'none'
      : (isUpdatingExisting ? existingTracking : normalizeTrackingType(p.trackingType));

    const hasVariants = Boolean(p.hasVariants && Array.isArray(p.variants) && p.variants.length > 0);
    let cleanVariants = [];
    let finalSellingPrice = price;
    let finalOrigPrice = origPrice;
    let finalDiscount = discount;
    let finalStock = !isTrackQty
      ? 0
      : (nextTrackingType !== 'none'
          ? (isUpdatingExisting ? Number(matchedExisting.stock) || 0 : 0)
          : rawStock);

    if (hasVariants) {
      const existingVariantsByTitle = new Map();
      if (isUpdatingExisting && Array.isArray(matchedExisting.variants)) {
        matchedExisting.variants.forEach(ev => {
          if (ev?.title) existingVariantsByTitle.set(String(ev.title).trim().toLowerCase(), ev);
        });
      }

      cleanVariants = p.variants.map((v, vIdx) => {
        const title = v.title ? String(v.title).trim() : `Variant ${vIdx + 1}`;
        const existingVar = existingVariantsByTitle.get(title.toLowerCase());
        let vBarcode = v.barcode ? String(v.barcode).trim() : '';

        if (!vBarcode) {
          vBarcode = existingVar?.barcode
            ? String(existingVar.barcode).trim()
            : generateUniqueBarcode(usedBarcodes);
        } else if (!isUpdatingExisting && usedBarcodes.has(vBarcode)) {
          // When duplicating instead of overwriting, avoid barcode collisions with existing products
          vBarcode = generateUniqueBarcode(usedBarcodes);
        } else {
          usedBarcodes.add(vBarcode);
        }

        const vOriginal = Math.max(0, Number(v.originalPrice) || Number(v.sellingPrice) || price);
        const vSelling = Math.max(0, Number(v.sellingPrice) || price);
        const vDiscount = Math.max(0, Number(v.discount) || (vOriginal > vSelling ? vOriginal - vSelling : 0));
        const vTrackQty = isTrackQty && v.trackQuantity !== false;
        const vStock = !vTrackQty
          ? 0
          : (nextTrackingType !== 'none'
              ? (isUpdatingExisting ? Math.max(0, Number(existingVar?.stock) || 0) : 0)
              : Math.max(0, Number(v.stock) || 0));
        const vCost = Math.max(0, Number(v.costPrice) || costPrice);

        const vOpeningStock = isUpdatingExisting
          ? (existingVar
              ? Math.max(0, Number(existingVar.openingStock) || 0)
              : (nextTrackingType === 'none' && vTrackQty ? vStock : 0))
          : (nextTrackingType === 'none' && vTrackQty ? vStock : 0);

        return {
          id: v.id || existingVar?.id || `var_${Date.now()}_${vIdx}_${Math.random().toString(36).substring(2, 7)}`,
          title,
          options: v.options || { Variant: title },
          optionKey: v.optionKey || existingVar?.optionKey || '',
          barcode: vBarcode,
          sku: v.sku ? String(v.sku).trim() : '',
          originalPrice: vOriginal,
          discount: vDiscount,
          discountType: 'flat',
          sellingPrice: vSelling,
          stock: vStock,
          openingStock: vOpeningStock,
          trackQuantity: vTrackQty,
          costPrice: vCost,
          warrantyMonths: v.warrantyMonths !== undefined ? Math.max(0, Math.floor(Number(v.warrantyMonths) || 0)) : (existingVar?.warrantyMonths || 0),
          isActive: v.isActive !== undefined ? Boolean(v.isActive) : (existingVar?.isActive !== false)
        };
      });

      finalStock = cleanVariants.reduce((sum, v) => sum + (v.stock || 0), 0);
      const validPrices = cleanVariants.map(v => Number(v.sellingPrice)).filter(val => !isNaN(val) && val >= 0);
      if (validPrices.length > 0) {
        finalSellingPrice = Math.min(...validPrices);
        const matchingVar = cleanVariants.find(v => Number(v.sellingPrice) === finalSellingPrice) || cleanVariants[0];
        finalOrigPrice = matchingVar.originalPrice || finalSellingPrice;
        finalDiscount = matchingVar.discount || 0;
      }
    }

    const resolveParentBarcode = () => {
      if (isUpdatingExisting) {
        return rawBarcode || matchedExisting.barcode || cleanVariants[0]?.barcode || generateUniqueBarcode(usedBarcodes);
      }
      if (rawBarcode && !usedBarcodes.has(rawBarcode)) {
        usedBarcodes.add(rawBarcode);
        return rawBarcode;
      }
      if (hasVariants && cleanVariants[0]?.barcode) {
        return cleanVariants[0].barcode;
      }
      return generateUniqueBarcode(usedBarcodes);
    };

    const finalBarcode = resolveParentBarcode();
    const productFields = {
      barcode: finalBarcode,
      sku,
      name,
      hasVariants,
      productType,
      ...(photoCheck.provided ? { photoUrl: photoCheck.photoUrl, photoUrls: photoCheck.photoUrls } : {}),
      options: hasVariants ? (p.options || []) : [],
      variants: hasVariants ? cleanVariants : [],
      trackingType: nextTrackingType,
      defaultWarrantyMonths: p.defaultWarrantyMonths !== undefined
        ? Math.max(0, Math.floor(Number(p.defaultWarrantyMonths) || 0))
        : (matchedExisting?.defaultWarrantyMonths || 0),
      warrantyStartsOn: matchedExisting?.warrantyStartsOn || 'sale_date',
      excludedVariantKeys: matchedExisting?.excludedVariantKeys || [],
      originalPrice: finalOrigPrice,
      discount: finalDiscount,
      discountType: 'flat',
      sellingPrice: finalSellingPrice,
      costPrice,
      wholesalePrice: costPrice,
      stock: finalStock,
      trackQuantity: isTrackQty,
      minStockAlert,
      unit,
      gstRate,
      isTaxInclusive: isInc,
      taxType,
      hsnCode,
      category,
      manufactureDate,
      expiryDate
    };

    if (isUpdatingExisting) {
      if (hasVariants && cleanVariants.length > 0) {
        const nextOpeningSum = cleanVariants.reduce((sum, v) => sum + (Number(v.openingStock) || 0), 0);
        const prevOpening = Math.max(0, Number(matchedExisting.openingStock) || 0);
        if (nextOpeningSum > prevOpening || (prevOpening === 0 && nextOpeningSum > 0)) {
          productFields.openingStock = nextOpeningSum;
          if (!matchedExisting.openingStockDate) {
            productFields.openingStockDate = new Date();
          }
        }
      }
      await ProductModel.updateOne(
        { _id: matchedExisting._id, userId: targetUserId },
        { $set: productFields }
      );
      registerProductBarcodes(
        { _id: matchedExisting._id, barcode: finalBarcode, hasVariants, variants: cleanVariants },
        barcodeMap,
        usedBarcodes
      );
      updatedCount++;
    } else {
      const createdOpeningStock = hasVariants
        ? cleanVariants.reduce((sum, v) => sum + (v.openingStock || 0), 0)
        : (nextTrackingType === 'none' ? finalStock : 0);
      const created = await ProductModel.create({
        userId: targetUserId,
        ...productFields,
        openingStock: createdOpeningStock,
        openingStockDate: createdOpeningStock > 0 ? new Date() : null
      });
      registerProductBarcodes(created, barcodeMap, usedBarcodes);
      createdCount++;
    }
  }

  return {
    createdCount,
    updatedCount,
    total: createdCount + updatedCount,
    errors
  };
}
