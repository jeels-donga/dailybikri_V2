/**
 * Column headers and parser/grouping utilities for Bulk Product Excel/CSV upload.
 */

import { normalizeProductType, productTypeRequiresStock } from '../../shared/productTypes.js';

export const BULK_PRODUCT_TEMPLATE_HEADERS = [
  'Product Name',
  'Variant Name',
  'Category',
  'Selling Price',
  'MRP',
  'Discount',
  'Stock',
  'Cost Price',
  'GST Rate (%)',
  'Tax Type',
  'Unit',
  'Barcode',
  'HSN Code',
  'Min Stock Alert',
  'SKU'
];

export const BULK_SAMPLE_PRODUCTS = [];

export function normalizeColumnKey(key) {
  if (!key) return '';
  return String(key).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function parseNumericCell(val) {
  if (typeof val === 'number') return val;
  const cleaned = String(val ?? '').replace(/[₹,%\s]/g, '').trim();
  if (!cleaned) return NaN;
  return Number(cleaned);
}

function parseDateCell(val) {
  if (val === undefined || val === null || val === '') return '';
  if (typeof val === 'number' && val > 20000 && val < 100000) {
    // Excel serial date
    const utcMs = Math.round((val - 25569) * 86400 * 1000);
    return new Date(utcMs).toISOString().slice(0, 10);
  }
  const str = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const dmy = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return str.slice(0, 10);
}

/**
 * Parse raw spreadsheet row objects into grouped product payloads (assembling multi-row variants).
 */
export function parseBulkProductRows(rawJson = []) {
  const rawValidRows = [];
  const invalidRows = [];

  (Array.isArray(rawJson) ? rawJson : []).forEach((row, index) => {
    const normalized = {};
    Object.keys(row || {}).forEach(k => {
      normalized[normalizeColumnKey(k)] = row[k];
    });

    const name = String(
      normalized.productname ||
      normalized.name ||
      normalized.itemname ||
      normalized.title ||
      normalized.item ||
      ''
    ).trim();

    const variantName = String(
      normalized.variantname ||
      normalized.variant ||
      normalized.variants ||
      normalized.varianttitle ||
      normalized.variantoptions ||
      normalized.option ||
      normalized.options ||
      normalized.itemvariant ||
      ''
    ).trim();

    let sellingPrice = parseNumericCell(
      normalized.sellingprice ??
      normalized.price ??
      normalized.finalprice ??
      normalized.rate ??
      normalized.saleprice ??
      ''
    );

    const originalPrice = parseNumericCell(
      normalized.mrp ??
      normalized.originalprice ??
      normalized.regularprice ??
      normalized.listprice ??
      ''
    );

    const parsedDiscount = parseNumericCell(
      normalized.discount ??
      normalized.disc ??
      0
    );
    const discount = isNaN(parsedDiscount) ? 0 : parsedDiscount;

    if (isNaN(sellingPrice) || sellingPrice <= 0) {
      if (!isNaN(originalPrice) && originalPrice > 0) {
        sellingPrice = Math.max(0, originalPrice - discount);
      }
    }

    if (!name) {
      const hasAnyData = Object.values(row || {}).some(v => v !== null && String(v).trim() !== '');
      if (hasAnyData) {
        invalidRows.push({ rowNumber: index + 2, reason: 'Product Name is missing' });
      }
      return;
    }

    if (isNaN(sellingPrice) || sellingPrice <= 0) {
      invalidRows.push({ rowNumber: index + 2, name, reason: 'Valid Selling Price or MRP is required' });
      return;
    }

    const finalOrigPrice = !isNaN(originalPrice) && originalPrice > 0 ? originalPrice : sellingPrice;
    const finalDiscount = discount > 0 ? discount : (finalOrigPrice > sellingPrice ? finalOrigPrice - sellingPrice : 0);

    const parsedStock = parseNumericCell(normalized.stock ?? normalized.quantity ?? normalized.qty ?? 0);
    const stock = isNaN(parsedStock) ? 0 : parsedStock;

    const parsedCost = parseNumericCell(normalized.costprice ?? normalized.wholesaleprice ?? normalized.purchaseprice ?? 0);
    const costPrice = isNaN(parsedCost) ? 0 : parsedCost;

    const rawGstCell = normalized.gstrate !== undefined && normalized.gstrate !== ''
      ? normalized.gstrate
      : normalized.gst;
    const parsedGst = rawGstCell !== undefined && rawGstCell !== '' ? parseNumericCell(rawGstCell) : 5;
    const gstRate = isNaN(parsedGst) ? 5 : parsedGst;

    const rawTaxType = String(normalized.taxtype || normalized.tax || '').toLowerCase();
    const isTaxInclusive = !rawTaxType.includes('exc');
    const taxType = isTaxInclusive ? 'inclusive' : 'exclusive';

    const barcode = String(normalized.barcode ?? normalized.bar ?? normalized.code ?? '').trim();
    const hsnCode = String(normalized.hsncode ?? normalized.hsn ?? '2106').trim() || '2106';
    const category = String(normalized.category ?? normalized.cat ?? 'General').trim() || 'General';
    const unit = String(normalized.unit ?? 'Pieces (pcs)').trim() || 'Pieces (pcs)';
    const sku = String(normalized.sku ?? '').trim();
    const parsedMinAlert = parseNumericCell(normalized.minstockalert ?? normalized.minstock ?? 10);
    const minStockAlert = isNaN(parsedMinAlert) || parsedMinAlert <= 0 ? 10 : parsedMinAlert;
    const rawProductType = normalized.producttype ?? normalized.itemtype ?? normalized.type ?? '';
    const productType = rawProductType ? normalizeProductType(rawProductType) : 'physical';
    const requiresStock = productTypeRequiresStock(productType);
    const manufactureDate = parseDateCell(
      normalized.manufacturedate ?? normalized.mfgdate ?? normalized.mfg ?? ''
    );
    const expiryDate = parseDateCell(
      normalized.expirydate ?? normalized.expdate ?? normalized.expiredate ?? normalized.exp ?? ''
    );

    rawValidRows.push({
      name,
      productType,
      trackQuantity: requiresStock,
      variantName,
      sellingPrice,
      originalPrice: finalOrigPrice,
      discount: finalDiscount,
      costPrice,
      stock: requiresStock ? stock : 0,
      gstRate,
      isTaxInclusive,
      taxType,
      barcode,
      hsnCode,
      category,
      unit,
      sku,
      minStockAlert,
      manufactureDate,
      expiryDate
    });
  });

  // Group rows by normalized Product Name to assemble products with variants
  const productGroups = new Map();
  rawValidRows.forEach(row => {
    const groupKey = row.name.replace(/\s+/g, ' ').toLowerCase();
    if (!productGroups.has(groupKey)) {
      productGroups.set(groupKey, {
        name: row.name,
        productType: row.productType,
        trackQuantity: row.trackQuantity,
        category: row.category,
        unit: row.unit,
        hsnCode: row.hsnCode,
        gstRate: row.gstRate,
        isTaxInclusive: row.isTaxInclusive,
        taxType: row.taxType,
        minStockAlert: row.minStockAlert,
        rows: []
      });
    }
    productGroups.get(groupKey).rows.push(row);
  });

  const parsedProducts = [];
  for (const group of productGroups.values()) {
    const isMultiRow = group.rows.length > 1;
    const hasAnyVariantName = group.rows.some(r => r.variantName && r.variantName.trim() !== '');

    if (isMultiRow || hasAnyVariantName) {
      const cleanVariants = group.rows.map((r, varIdx) => {
        const title = r.variantName && r.variantName.trim()
          ? r.variantName.trim()
          : (isMultiRow ? `Variant ${varIdx + 1}` : 'Standard');
        const vOrigPrice = r.originalPrice > 0 ? r.originalPrice : r.sellingPrice;
        const vDiscount = r.discount > 0 ? r.discount : Math.max(0, vOrigPrice - r.sellingPrice);

        return {
          id: `var_${Date.now()}_${varIdx}_${Math.random().toString(36).substring(2, 7)}`,
          title,
          options: { Variant: title },
          barcode: r.barcode || '',
          sku: r.sku || '',
          originalPrice: vOrigPrice,
          discount: vDiscount,
          discountType: 'flat',
          sellingPrice: r.sellingPrice,
          stock: group.trackQuantity ? (r.stock || 0) : 0,
          trackQuantity: group.trackQuantity,
          costPrice: r.costPrice || 0
        };
      });

      const totalStock = cleanVariants.reduce((sum, v) => sum + (v.stock || 0), 0);
      const sellingPrices = cleanVariants.map(v => v.sellingPrice);
      const minSellingPrice = Math.min(...sellingPrices);
      const maxSellingPrice = Math.max(...sellingPrices);
      const matchingVar = cleanVariants.find(v => v.sellingPrice === minSellingPrice) || cleanVariants[0];
      const finalOrigPrice = matchingVar.originalPrice || minSellingPrice;
      const minCostPrice = Math.min(...cleanVariants.map(v => v.costPrice || 0));

      const parentBarcode = group.rows.find(r => r.barcode)?.barcode || '';
      const parentSku = group.rows.find(r => r.sku)?.sku || '';

      const uniqueChoices = Array.from(new Set(cleanVariants.map(v => v.title).filter(Boolean)));
      const options = [
        {
          name: 'Variant',
          type: 'text',
          choices: uniqueChoices
        }
      ];

      parsedProducts.push({
        name: group.name,
        productType: group.productType,
        trackQuantity: group.trackQuantity,
        hasVariants: true,
        options,
        variants: cleanVariants,
        sellingPrice: minSellingPrice,
        minSellingPrice,
        maxSellingPrice,
        originalPrice: finalOrigPrice,
        discount: matchingVar.discount || 0,
        discountType: 'flat',
        costPrice: minCostPrice,
        wholesalePrice: minCostPrice,
        stock: totalStock,
        gstRate: group.gstRate,
        isTaxInclusive: group.isTaxInclusive,
        taxType: group.taxType,
        barcode: parentBarcode,
        hsnCode: group.hsnCode,
        category: group.category,
        unit: group.unit,
        sku: parentSku,
        minStockAlert: group.minStockAlert,
        manufactureDate: group.rows.find(r => r.manufactureDate)?.manufactureDate || '',
        expiryDate: group.rows.find(r => r.expiryDate)?.expiryDate || ''
      });
    } else {
      const r = group.rows[0];
      parsedProducts.push({
        name: group.name,
        productType: group.productType,
        trackQuantity: group.trackQuantity,
        hasVariants: false,
        options: [],
        variants: [],
        sellingPrice: r.sellingPrice,
        minSellingPrice: r.sellingPrice,
        maxSellingPrice: r.sellingPrice,
        originalPrice: r.originalPrice,
        discount: r.discount,
        discountType: 'flat',
        costPrice: r.costPrice,
        wholesalePrice: r.costPrice,
        stock: r.stock,
        gstRate: r.gstRate,
        isTaxInclusive: r.isTaxInclusive,
        taxType: r.taxType,
        barcode: r.barcode,
        hsnCode: r.hsnCode,
        category: r.category,
        unit: r.unit,
        sku: r.sku,
        minStockAlert: r.minStockAlert,
        manufactureDate: r.manufactureDate || '',
        expiryDate: r.expiryDate || ''
      });
    }
  }

  return { parsedProducts, invalidRows };
}
