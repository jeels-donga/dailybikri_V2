import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';

export const QR_ERROR_CORRECTION = 'M';
export const QR_QUIET_ZONE = 4;
export const QR_MIN_RECOMMENDED_MM = 12;

/**
 * Supported barcode symbologies. QRCODE is 2D; all others are 1D.
 */
export const BARCODE_SYMBOLOGIES = [
  { id: 'AUTO', label: 'Auto (Smart)', desc: 'Valid EAN-13 or Code 128' },
  { id: 'CODE128', label: 'Code 128', desc: 'Universal (numbers & text)' },
  { id: 'EAN13', label: 'EAN-13', desc: '13-digit retail standard' },
  { id: 'EAN8', label: 'EAN-8', desc: '8-digit compact retail' },
  { id: 'UPC', label: 'UPC-A', desc: '12-digit retail standard' },
  { id: 'CODE39', label: 'Code 39', desc: 'Uppercase alphanumeric' },
  { id: 'ITF', label: 'ITF', desc: 'Even-length numeric' },
  { id: 'CODABAR', label: 'Codabar', desc: 'Numeric & delimiters' },
  { id: 'QRCODE', label: 'QR Code', desc: '2D code — same value as barcode' },
];

export const FORMAT_CATEGORIES = [
  { id: 'all', label: 'All Formats' },
  { id: 'thermal-label', label: 'Thermal Label Roll' },
  { id: 'thermal-roll', label: 'Thermal Receipt Roll' },
  { id: 'a4-sheet', label: 'A4 Sticker Sheet' },
  { id: 'custom', label: 'Custom Size' },
];

/**
 * Complete catalog of label and sheet print formats.
 */
export const LABEL_FORMATS = [
  // Thermal Die-cut Label Rolls
  {
    id: 'label_50x25',
    category: 'thermal-label',
    name: '50 × 25 mm (2" × 1" Sticker)',
    shortName: '50×25 mm',
    desc: 'Single label per row • TVS / TSC / Zebra / Retsol',
    pageType: 'label',
    pageWidthMm: 50,
    pageHeightMm: 25,
    labelWidthMm: 50,
    labelHeightMm: 25,
    cols: 1,
    rows: 1,
    marginXMm: 0,
    marginYMm: 0,
    gapXMm: 0,
    gapYMm: 0,
  },
  {
    id: 'label_50x25_2up',
    category: 'thermal-label',
    name: '50 × 25 mm (2-Up Roll • 104 mm)',
    shortName: '50×25 (2-Up)',
    desc: '2 stickers side-by-side per row on 4-inch roll',
    pageType: 'label-row',
    pageWidthMm: 104,
    pageHeightMm: 25,
    labelWidthMm: 50,
    labelHeightMm: 25,
    cols: 2,
    rows: 1,
    marginXMm: 1,
    marginYMm: 0,
    gapXMm: 2,
    gapYMm: 0,
  },
  {
    id: 'label_38x25',
    category: 'thermal-label',
    name: '38 × 25 mm (1.5" × 1" Compact)',
    shortName: '38×25 mm',
    desc: 'Compact single sticker roll for small items',
    pageType: 'label',
    pageWidthMm: 38,
    pageHeightMm: 25,
    labelWidthMm: 38,
    labelHeightMm: 25,
    cols: 1,
    rows: 1,
    marginXMm: 0,
    marginYMm: 0,
    gapXMm: 0,
    gapYMm: 0,
  },
  {
    id: 'label_38x25_2up',
    category: 'thermal-label',
    name: '38 × 25 mm (2-Up Roll • 80 mm)',
    shortName: '38×25 (2-Up)',
    desc: '2 compact stickers side-by-side per row',
    pageType: 'label-row',
    pageWidthMm: 80,
    pageHeightMm: 25,
    labelWidthMm: 38,
    labelHeightMm: 25,
    cols: 2,
    rows: 1,
    marginXMm: 1,
    marginYMm: 0,
    gapXMm: 2,
    gapYMm: 0,
  },
  {
    id: 'label_40x30',
    category: 'thermal-label',
    name: '40 × 30 mm (Retail Sticker)',
    shortName: '40×30 mm',
    desc: 'Grocery & pharma sticker roll',
    pageType: 'label',
    pageWidthMm: 40,
    pageHeightMm: 30,
    labelWidthMm: 40,
    labelHeightMm: 30,
    cols: 1,
    rows: 1,
    marginXMm: 0,
    marginYMm: 0,
    gapXMm: 0,
    gapYMm: 0,
  },
  {
    id: 'label_50x30',
    category: 'thermal-label',
    name: '50 × 30 mm (Standard Retail)',
    shortName: '50×30 mm',
    desc: 'Extra vertical space for long titles & MRP',
    pageType: 'label',
    pageWidthMm: 50,
    pageHeightMm: 30,
    labelWidthMm: 50,
    labelHeightMm: 30,
    cols: 1,
    rows: 1,
    marginXMm: 0,
    marginYMm: 0,
    gapXMm: 0,
    gapYMm: 0,
  },
  {
    id: 'label_60x40',
    category: 'thermal-label',
    name: '60 × 40 mm (Apparel / Box Tag)',
    shortName: '60×40 mm',
    desc: 'Large retail price & SKU tag',
    pageType: 'label',
    pageWidthMm: 60,
    pageHeightMm: 40,
    labelWidthMm: 60,
    labelHeightMm: 40,
    cols: 1,
    rows: 1,
    marginXMm: 0,
    marginYMm: 0,
    gapXMm: 0,
    gapYMm: 0,
  },
  {
    id: 'label_100x50',
    category: 'thermal-label',
    name: '100 × 50 mm (4" × 2" Carton Label)',
    shortName: '100×50 mm',
    desc: 'Warehouse box & outer carton barcode label',
    pageType: 'label',
    pageWidthMm: 100,
    pageHeightMm: 50,
    labelWidthMm: 100,
    labelHeightMm: 50,
    cols: 1,
    rows: 1,
    marginXMm: 0,
    marginYMm: 0,
    gapXMm: 0,
    gapYMm: 0,
  },

  // Continuous Thermal Receipt Rolls (POS Bill Printers)
  {
    id: 'thermal_58',
    category: 'thermal-roll',
    name: '58 mm Thermal Roll (2" POS)',
    shortName: '58mm Roll',
    desc: 'Continuous 58mm receipt roll • 1 label per block',
    pageType: 'roll',
    pageWidthMm: 58,
    pageHeightMm: 0,
    labelWidthMm: 52,
    labelHeightMm: 28,
    cols: 1,
    rows: 1,
    marginXMm: 3,
    marginYMm: 2,
    gapXMm: 0,
    gapYMm: 3,
  },
  {
    id: 'thermal_80_1up',
    category: 'thermal-roll',
    name: '80 mm Thermal Roll (3" 1-Up)',
    shortName: '80mm 1-Up',
    desc: 'Continuous 80mm receipt roll • wide single labels',
    pageType: 'roll',
    pageWidthMm: 80,
    pageHeightMm: 0,
    labelWidthMm: 74,
    labelHeightMm: 32,
    cols: 1,
    rows: 1,
    marginXMm: 3,
    marginYMm: 2,
    gapXMm: 0,
    gapYMm: 3,
  },
  {
    id: 'thermal_80_2up',
    category: 'thermal-roll',
    name: '80 mm Thermal Roll (3" 2-Up)',
    shortName: '80mm 2-Up',
    desc: 'Continuous 80mm receipt roll • 2 labels per row',
    pageType: 'roll',
    pageWidthMm: 80,
    pageHeightMm: 0,
    labelWidthMm: 36,
    labelHeightMm: 26,
    cols: 2,
    rows: 1,
    marginXMm: 3,
    marginYMm: 2,
    gapXMm: 2,
    gapYMm: 3,
  },

  // A4 Sticker Sheets
  {
    id: 'a4_12',
    category: 'a4-sheet',
    name: 'A4 — 12 Labels (2 × 6 • 99 × 44 mm)',
    shortName: 'A4 (12)',
    desc: 'Large A4 sticker sheet • 2 columns × 6 rows',
    pageType: 'sheet',
    pageWidthMm: 210,
    pageHeightMm: 297,
    labelWidthMm: 99,
    labelHeightMm: 44,
    cols: 2,
    rows: 6,
    marginXMm: 5,
    marginYMm: 11.5,
    gapXMm: 2,
    gapYMm: 2,
  },
  {
    id: 'a4_24',
    category: 'a4-sheet',
    name: 'A4 — 24 Labels (3 × 8 • 64 × 33.8 mm)',
    shortName: 'A4 (24)',
    desc: 'Popular A4 sticker sheet • 3 columns × 8 rows',
    pageType: 'sheet',
    pageWidthMm: 210,
    pageHeightMm: 297,
    labelWidthMm: 64,
    labelHeightMm: 33.8,
    cols: 3,
    rows: 8,
    marginXMm: 7,
    marginYMm: 11.5,
    gapXMm: 2,
    gapYMm: 0.5,
  },
  {
    id: 'a4_40',
    category: 'a4-sheet',
    name: 'A4 — 40 Labels (4 × 10 • 48.5 × 25.4 mm)',
    shortName: 'A4 (40)',
    desc: 'Standard retail A4 sticker sheet • 4 × 10 grid',
    pageType: 'sheet',
    pageWidthMm: 210,
    pageHeightMm: 297,
    labelWidthMm: 48.5,
    labelHeightMm: 25.4,
    cols: 4,
    rows: 10,
    marginXMm: 5.75,
    marginYMm: 19,
    gapXMm: 1.5,
    gapYMm: 0.5,
  },
  {
    id: 'a4_48',
    category: 'a4-sheet',
    name: 'A4 — 48 Labels (4 × 12 • 46 × 21.2 mm)',
    shortName: 'A4 (48)',
    desc: 'Compact A4 sticker sheet • 4 × 12 grid',
    pageType: 'sheet',
    pageWidthMm: 210,
    pageHeightMm: 297,
    labelWidthMm: 46,
    labelHeightMm: 21.2,
    cols: 4,
    rows: 12,
    marginXMm: 10,
    marginYMm: 16.9,
    gapXMm: 2,
    gapYMm: 0.8,
  },
  {
    id: 'a4_65',
    category: 'a4-sheet',
    name: 'A4 — 65 Labels (5 × 13 • 38.1 × 21.2 mm)',
    shortName: 'A4 (65)',
    desc: 'High-density mini A4 sticker sheet • 5 × 13 grid',
    pageType: 'sheet',
    pageWidthMm: 210,
    pageHeightMm: 297,
    labelWidthMm: 38.1,
    labelHeightMm: 21.2,
    cols: 5,
    rows: 13,
    marginXMm: 6.55,
    marginYMm: 10.7,
    gapXMm: 1.6,
    gapYMm: 0,
  },

  // Custom Size
  {
    id: 'custom',
    category: 'custom',
    name: 'Custom Label Size (mm)',
    shortName: 'Custom',
    desc: 'Configure custom width, height & columns',
    pageType: 'label-row',
    pageWidthMm: 50,
    pageHeightMm: 25,
    labelWidthMm: 50,
    labelHeightMm: 25,
    cols: 1,
    rows: 1,
    marginXMm: 0,
    marginYMm: 0,
    gapXMm: 2,
    gapYMm: 2,
  },
];

export const DEFAULT_CUSTOM_CONFIG = {
  labelWidthMm: 50,
  labelHeightMm: 25,
  cols: 1,
  gapXMm: 2,
  gapYMm: 2,
  pageTarget: 'label', // 'label' | 'a4'
};

export const DEFAULT_PRINT_OPTIONS = {
  formatId: 'label_50x25',
  symbology: 'AUTO',
  showStoreName: true,
  showProductName: true,
  showVariant: true,
  showSellingPrice: true,
  showMrp: true,
  showSku: false,
  showGst: false,
  showDates: true,
  showBarcodeText: true,
  showBorder: false,
  storeNameOverride: '',
  unitBarcodeMode: 'combined',
  showSrNo: true,
  showImei1: true,
  showImei2: true,
};

/**
 * Resolve effective scannable barcode and extra unit metadata line (SR No / IMEI 1 / IMEI 2 / Indoor / Outdoor)
 * for combined or separate unit labels while keeping regular catalog products unchanged.
 */
export function resolveBarcodeLabelDisplay(label, options = DEFAULT_PRINT_OPTIONS) {
  const unitPrimary = String(label?.unitPrimary || '').trim();
  const unitSecondary = String(label?.unitSecondary || '').trim();
  const unitSrNo = String(label?.unitSrNo || '').trim();
  const fallbackBarcode = String(label?.barcode || '').trim();

  if (!unitPrimary && !unitSecondary && !unitSrNo) {
    return { effectiveBarcode: fallbackBarcode, unitInfoText: '' };
  }

  if (label?.unitMode === 'separate') {
    return { effectiveBarcode: fallbackBarcode, unitInfoText: '' };
  }

  const isDualSerial = String(label?.unitTrackingType || '').toLowerCase() === 'dual_serial';
  const usePrimary = options?.showImei1 !== false;
  const useSrNo = !isDualSerial && options?.showSrNo !== false;
  const useSecondary = options?.showImei2 !== false;

  const effectiveBarcode =
    (usePrimary && unitPrimary) ||
    (useSrNo && unitSrNo) ||
    (useSecondary && unitSecondary) ||
    fallbackBarcode ||
    unitPrimary ||
    unitSrNo ||
    unitSecondary;

  const showDigits = options?.showBarcodeText !== false;
  const parts = [];
  if (isDualSerial) {
    if (usePrimary && unitPrimary && (unitPrimary !== effectiveBarcode || !showDigits)) {
      parts.push(`Indoor: ${unitPrimary}`);
    }
    if (useSecondary && unitSecondary && (unitSecondary !== effectiveBarcode || !showDigits)) {
      parts.push(`Outdoor: ${unitSecondary}`);
    }
  } else {
    if (useSrNo && unitSrNo && (unitSrNo !== effectiveBarcode || !showDigits)) {
      parts.push(`SR: ${unitSrNo}`);
    }
    if (usePrimary && unitPrimary && (unitPrimary !== effectiveBarcode || !showDigits)) {
      parts.push(`IMEI1: ${unitPrimary}`);
    }
    if (useSecondary && unitSecondary && (unitSecondary !== effectiveBarcode || !showDigits)) {
      parts.push(`IMEI2: ${unitSecondary}`);
    }
  }

  return {
    effectiveBarcode,
    unitInfoText: parts.join(' • '),
  };
}

/**
 * Build barcode queue items for tracked inventory units in either:
 * - `'combined'`: 1 label per unit with primary barcode + companion SRNo/IMEI2/Outdoor metadata line
 * - `'separate'`: separate scannable sticker per enabled code (SR No., IMEI 1, IMEI 2 / Indoor, Outdoor)
 */
export function buildTrackedUnitQueueItems(
  unitRecords = [],
  options = DEFAULT_PRINT_OPTIONS,
  qtyByKey = null
) {
  const mode = options?.unitBarcodeMode === 'separate' ? 'separate' : 'combined';
  const includeSrNo = options?.showSrNo !== false;
  const includePrimary = options?.showImei1 !== false;
  const includeSecondary = options?.showImei2 !== false;
  const items = [];

  for (const rec of unitRecords || []) {
    const tType = String(rec?.trackingType || '').toLowerCase();
    const primary = String(rec?.serialNumber || '').trim();
    const secondary = String(rec?.imei2 || '').trim();
    const srNo = tType === 'imei' ? String(rec?.srNo || '').trim() : '';
    const unitKeyBase = String(rec?.unitId || primary || srNo || secondary || items.length);
    const baseVariant = [rec?.variantTitle || '', rec?.conditionTag || ''].filter(Boolean).join(' • ');

    if (mode === 'separate') {
      const slices = [];
      if (tType === 'imei' && includeSrNo && srNo) {
        slices.push({ codeKey: 'srno', labelTag: 'SR No.', code: srNo });
      }
      if (includePrimary && primary) {
        const pTag = tType === 'imei' ? 'IMEI 1' : (tType === 'dual_serial' ? 'Srno-Indoor' : 'S/N');
        slices.push({ codeKey: 'primary', labelTag: pTag, code: primary });
      }
      if ((tType === 'imei' || tType === 'dual_serial') && includeSecondary && secondary) {
        const sTag = tType === 'imei' ? 'IMEI 2' : 'Srno-Outdoor';
        slices.push({ codeKey: 'secondary', labelTag: sTag, code: secondary });
      }

      for (const slice of slices) {
        const key = `unit_${unitKeyBase}_${slice.codeKey}`;
        const savedQty = qtyByKey && typeof qtyByKey.get === 'function' ? qtyByKey.get(key) : undefined;
        items.push({
          key,
          productId: String(rec?.productId || ''),
          variantId: String(rec?.variantId || ''),
          name: rec?.productName || 'Product',
          variantTitle: [baseVariant, slice.labelTag].filter(Boolean).join(' • '),
          barcode: slice.code,
          sku: String(rec?.sku || ''),
          sellingPrice: Number(rec?.sellingPrice) || 0,
          originalPrice: Number(rec?.originalPrice) || 0,
          gstRate: Number(rec?.gstRate) || 0,
          isTaxInclusive: rec?.isTaxInclusive !== undefined ? Boolean(rec.isTaxInclusive) : true,
          manufactureDate: rec?.manufactureDate || '',
          expiryDate: rec?.expiryDate || '',
          stock: 1,
          quantity: savedQty !== undefined ? savedQty : 1,
          unitTrackingType: tType,
          unitPrimary: primary,
          unitSecondary: secondary,
          unitSrNo: srNo,
          unitMode: 'separate',
          unitIdentifierLabel: slice.labelTag,
        });
      }
      continue;
    }

    const tempLabel = {
      unitTrackingType: tType,
      unitPrimary: primary,
      unitSecondary: secondary,
      unitSrNo: srNo,
      unitMode: 'combined',
      barcode: primary || srNo || secondary,
    };
    const { effectiveBarcode } = resolveBarcodeLabelDisplay(tempLabel, {
      ...DEFAULT_PRINT_OPTIONS,
      ...options,
      unitBarcodeMode: 'combined',
    });
    if (!effectiveBarcode) continue;

    const key = `unit_${unitKeyBase}_combined`;
    const savedQty = qtyByKey && typeof qtyByKey.get === 'function' ? qtyByKey.get(key) : undefined;
    items.push({
      key,
      productId: String(rec?.productId || ''),
      variantId: String(rec?.variantId || ''),
      name: rec?.productName || 'Product',
      variantTitle: baseVariant,
      barcode: effectiveBarcode,
      sku: String(rec?.sku || ''),
      sellingPrice: Number(rec?.sellingPrice) || 0,
      originalPrice: Number(rec?.originalPrice) || 0,
      gstRate: Number(rec?.gstRate) || 0,
      isTaxInclusive: rec?.isTaxInclusive !== undefined ? Boolean(rec.isTaxInclusive) : true,
      manufactureDate: rec?.manufactureDate || '',
      expiryDate: rec?.expiryDate || '',
      stock: 1,
      quantity: savedQty !== undefined ? savedQty : 1,
      unitTrackingType: tType,
      unitPrimary: primary,
      unitSecondary: secondary,
      unitSrNo: srNo,
      unitMode: 'combined',
    });
  }

  return items;
}

/**
 * Convert `/api/inventory-units` records for a product into `TrackedUnitBarcodeRecord[]`.
 */
export function mapInventoryUnitsToBarcodeRecords(product, units = [], usedLabel = 'Used') {
  const pid = String(product?.id || product?._id || '');
  if (!pid || !Array.isArray(units) || units.length === 0) return [];
  const variants = product?.hasVariants && Array.isArray(product?.variants) ? product.variants : [];
  const out = [];

  units.forEach((u) => {
    const matchedVar = variants.find((v) => String(v.id) === String(u.variantId || '')) || null;
    const sellPrice = Number(matchedVar?.sellingPrice ?? product?.sellingPrice) || 0;
    const origPrice = Number(matchedVar?.originalPrice ?? product?.originalPrice) || sellPrice;
    const condTag = u?.condition === 'used' ? `${usedLabel}${u?.grade ? ` ${u.grade}` : ''}` : '';
    out.push({
      unitId: String(u?.id || u?._id || u?.serialNumber || `${pid}-${out.length}`),
      productId: pid,
      variantId: String(matchedVar?.id || u?.variantId || ''),
      productName: product?.name || 'Product',
      variantTitle: u?.variantTitle || matchedVar?.title || '',
      conditionTag: condTag,
      trackingType: product?.trackingType || u?.trackingType || 'serial',
      serialNumber: String(u?.serialNumber || ''),
      imei2: String(u?.imei2 || ''),
      srNo: String(u?.srNo || ''),
      sku: String(matchedVar?.sku || product?.sku || ''),
      originalPrice: origPrice,
      sellingPrice: sellPrice,
      gstRate: Number(product?.gstRate) || 0,
      isTaxInclusive: product?.isTaxInclusive !== undefined ? Boolean(product.isTaxInclusive) : true,
      manufactureDate: product?.manufactureDate || '',
      expiryDate: product?.expiryDate || '',
    });
  });

  return out;
}

/**
 * Merge tracked unit records while deduplicating by `(productId, unit identity)`.
 */
export function mergeTrackedUnitRecords(existing = [], incoming = []) {
  const seen = new Set();
  const merged = [];
  for (const rec of [...(existing || []), ...(incoming || [])]) {
    const identity = String(
      rec?.unitId || rec?.serialNumber || rec?.srNo || rec?.imei2 || merged.length
    );
    const dedupeKey = `${String(rec?.productId || '')}::${identity}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    merged.push(rec);
  }
  return merged;
}

/**
 * Replace generic product queue entries for `replacedProductIds` with expanded unit sticker items,
 * preserving unrelated products and existing unit items in the queue.
 */
export function replaceProductsWithTrackedUnitItems(
  queueItems = [],
  replacedProductIds = [],
  unitItems = []
) {
  const targetIds = new Set(
    (replacedProductIds || []).map((id) => String(id || '')).filter(Boolean)
  );
  if (targetIds.size === 0) return queueItems || [];

  const next = [];
  let inserted = false;
  const existingKeys = new Set();

  for (const item of queueItems || []) {
    const key = String(item?.key || '');
    const pid = String(item?.productId || '');
    const isGenericPlaceholder = !key.startsWith('unit_') && targetIds.has(pid);
    if (isGenericPlaceholder) {
      if (!inserted) {
        for (const uItem of unitItems || []) {
          if (!existingKeys.has(uItem.key)) {
            existingKeys.add(uItem.key);
            next.push(uItem);
          }
        }
        inserted = true;
      }
      continue;
    }
    if (!existingKeys.has(key)) {
      existingKeys.add(key);
      next.push(item);
    }
  }

  if (!inserted) {
    for (const uItem of unitItems || []) {
      if (!existingKeys.has(uItem.key)) {
        existingKeys.add(uItem.key);
        next.push(uItem);
      }
    }
  }

  return next;
}

/**
 * Clamp a numeric value safely within [min, max].
 */
function clampNum(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/**
 * Resolve effective page and label geometry for any preset or custom configuration.
 */
export function resolveLabelLayout(formatId, customConfig = DEFAULT_CUSTOM_CONFIG) {
  const preset = LABEL_FORMATS.find((f) => f.id === formatId) || LABEL_FORMATS[0];
  if (preset.id !== 'custom') {
    return { ...preset };
  }

  const labelWidthMm = clampNum(customConfig?.labelWidthMm, 20, 200, 50);
  const labelHeightMm = clampNum(customConfig?.labelHeightMm, 15, 150, 25);
  const gapXMm = clampNum(customConfig?.gapXMm, 0, 15, 2);
  const gapYMm = clampNum(customConfig?.gapYMm, 0, 15, 2);
  const pageTarget = customConfig?.pageTarget === 'a4' ? 'a4' : 'label';

  if (pageTarget === 'a4') {
    const usableW = 200; // 210mm A4 width - 5mm minimum margins
    const usableH = 277; // 297mm A4 height - 10mm minimum margins
    const maxCols = Math.max(1, Math.floor((usableW + gapXMm) / (labelWidthMm + gapXMm)));
    const cols = clampNum(customConfig?.cols, 1, maxCols, Math.min(3, maxCols));
    const rows = Math.max(1, Math.floor((usableH + gapYMm) / (labelHeightMm + gapYMm)));
    const gridW = cols * labelWidthMm + (cols - 1) * gapXMm;
    const gridH = rows * labelHeightMm + (rows - 1) * gapYMm;
    const marginXMm = Math.max(2, (210 - gridW) / 2);
    const marginYMm = Math.max(4, (297 - gridH) / 2);

    return {
      ...preset,
      name: `Custom A4 (${cols} × ${rows} • ${labelWidthMm} × ${labelHeightMm} mm)`,
      pageType: 'sheet',
      pageWidthMm: 210,
      pageHeightMm: 297,
      labelWidthMm,
      labelHeightMm,
      cols,
      rows,
      marginXMm,
      marginYMm,
      gapXMm,
      gapYMm,
    };
  }

  const cols = clampNum(customConfig?.cols, 1, 6, 1);
  const marginXMm = cols > 1 ? 1 : 0;
  const pageWidthMm = marginXMm * 2 + cols * labelWidthMm + (cols - 1) * gapXMm;

  return {
    ...preset,
    name: `Custom Roll (${cols}× ${labelWidthMm} × ${labelHeightMm} mm)`,
    pageType: cols > 1 ? 'label-row' : 'label',
    pageWidthMm,
    pageHeightMm: labelHeightMm,
    labelWidthMm,
    labelHeightMm,
    cols,
    rows: 1,
    marginXMm,
    marginYMm: 0,
    gapXMm,
    gapYMm: 0,
  };
}

/**
 * GS1 EAN-13 check digit validator.
 */
export function isValidEan13(rawCode) {
  const code = String(rawCode || '').trim();
  if (!/^\d{13}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    sum += Number(code[i]) * (i % 2 === 0 ? 1 : 3);
  }
  const check = (10 - (sum % 10)) % 10;
  return Number(code[12]) === check;
}

/**
 * Convert a binary bitstring ('10110...') into merged horizontal black bar runs.
 */
export function binaryToRuns(binary) {
  const runs = [];
  let start = -1;
  for (let i = 0; i < binary.length; i += 1) {
    if (binary[i] === '1') {
      if (start === -1) start = i;
    } else if (start !== -1) {
      runs.push({ x: start, width: i - start });
      start = -1;
    }
  }
  if (start !== -1) {
    runs.push({ x: start, width: binary.length - start });
  }
  return runs;
}

function tryJsBarcode(code, format) {
  const target = {};
  JsBarcode(target, code, {
    format,
    displayValue: false,
    flat: true,
    margin: 0,
  });
  const first = target.encodings?.[0];
  if (!first?.data) {
    throw new Error(`No encoding produced for ${format}`);
  }
  return {
    binary: first.data,
    displayCode: first.text || code,
  };
}

function buildQrMatrix(code) {
  const qr = QRCode.create(code, { errorCorrectionLevel: QR_ERROR_CORRECTION });
  const size = Number(qr?.modules?.size) || 0;
  if (!size || !qr.modules.data?.length) {
    throw new Error('QR encoder produced an empty matrix');
  }
  return {
    size,
    data: Array.from(qr.modules.data, (v) => (v ? 1 : 0)),
    quietZone: QR_QUIET_ZONE,
    errorCorrectionLevel: QR_ERROR_CORRECTION,
  };
}

/**
 * Encode any barcode string using JsBarcode with smart AUTO selection and graceful fallback.
 * QR Code values use the product barcode string directly so existing POS lookup keeps working.
 */
export function encodeBarcodeData(rawCode, requestedSymbology = 'AUTO') {
  const code = String(rawCode || '').trim();
  const requestedFormat = String(requestedSymbology || 'AUTO').toUpperCase();

  if (!code) {
    return {
      kind: 'none',
      binary: '',
      runs: [],
      totalModules: 0,
      displayCode: 'NO BARCODE',
      formatUsed: 'NONE',
      requestedFormat,
      fallbackUsed: false,
      fallbackReason: 'Product has no barcode value',
      qr: null,
    };
  }

  let targetFormat = requestedFormat;
  if (targetFormat === 'AUTO') {
    targetFormat = isValidEan13(code) ? 'EAN13' : 'CODE128';
  }

  if (targetFormat === 'QRCODE') {
    try {
      return {
        kind: '2d',
        binary: '',
        runs: [],
        totalModules: 0,
        displayCode: code,
        formatUsed: 'QRCODE',
        requestedFormat,
        fallbackUsed: false,
        fallbackReason: '',
        qr: buildQrMatrix(code),
      };
    } catch (err) {
      const errText = typeof err === 'string' ? err : err?.message || 'QR encoding failed';
      return {
        kind: 'none',
        binary: '',
        runs: [],
        totalModules: 0,
        displayCode: code,
        formatUsed: 'ERROR',
        requestedFormat,
        fallbackUsed: true,
        fallbackReason: `QR Code rejected "${code}" — ${errText}`,
        qr: null,
      };
    }
  }

  try {
    const { binary, displayCode } = tryJsBarcode(code, targetFormat);
    return {
      kind: '1d',
      binary,
      runs: binaryToRuns(binary),
      totalModules: binary.length,
      displayCode,
      formatUsed: targetFormat,
      requestedFormat,
      fallbackUsed: false,
      fallbackReason: '',
      qr: null,
    };
  } catch (err) {
    const errText = typeof err === 'string' ? err : err?.message || `Incompatible with ${targetFormat}`;
    if (targetFormat !== 'CODE128') {
      try {
        const { binary, displayCode } = tryJsBarcode(code, 'CODE128');
        return {
          kind: '1d',
          binary,
          runs: binaryToRuns(binary),
          totalModules: binary.length,
          displayCode,
          formatUsed: 'CODE128',
          requestedFormat,
          fallbackUsed: true,
          fallbackReason: `${targetFormat} rejected "${code}" — used Code 128`,
          qr: null,
        };
      } catch (fallbackErr) {
        return {
          kind: 'none',
          binary: '',
          runs: [],
          totalModules: 0,
          displayCode: code,
          formatUsed: 'ERROR',
          requestedFormat,
          fallbackUsed: true,
          fallbackReason: String(fallbackErr || errText),
          qr: null,
        };
      }
    }
    return {
      kind: 'none',
      binary: '',
      runs: [],
      totalModules: 0,
      displayCode: code,
      formatUsed: 'ERROR',
      requestedFormat,
      fallbackUsed: false,
      fallbackReason: errText,
      qr: null,
    };
  }
}

/**
 * Expand selected print queue items into individual label entries.
 */
export function expandPrintItems(queueItems = []) {
  const expanded = [];
  for (const item of queueItems) {
    const qty = Math.max(0, Math.min(500, Math.floor(Number(item.quantity) || 0)));
    for (let i = 0; i < qty; i += 1) {
      expanded.push({
        ...item,
        copyIndex: i + 1,
        copyTotal: qty,
      });
    }
  }
  return expanded;
}

/**
 * Build pure vector SVG markup for a single barcode bitstring.
 */
export function buildBarcodeSvgMarkup(encoded, widthAttr = '100%', heightAttr = '100%') {
  if (!encoded?.runs?.length || !encoded.totalModules) {
    return '';
  }
  const rects = encoded.runs
    .map((r) => `<rect x="${r.x}" y="0" width="${r.width}" height="100" />`)
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${encoded.totalModules} 100" preserveAspectRatio="none" width="${widthAttr}" height="${heightAttr}" style="display:block;shape-rendering:crispEdges;" fill="#000000">${rects}</svg>`;
}

/**
 * Merge every row of a QR matrix into horizontal black runs, including the quiet zone offset.
 */
export function buildQrModuleRuns(encoded) {
  const qr = encoded?.qr;
  const size = Number(qr?.size) || 0;
  if (!size || !qr?.data?.length) return [];
  const quiet = Math.max(0, Math.min(16, Number(qr.quietZone) || 0));
  const runs = [];
  for (let row = 0; row < size; row += 1) {
    let col = 0;
    while (col < size) {
      if (qr.data[row * size + col]) {
        const start = col;
        while (col < size && qr.data[row * size + col]) col += 1;
        runs.push({ x: start + quiet, y: row + quiet, width: col - start, height: 1 });
      } else {
        col += 1;
      }
    }
  }
  return runs;
}

/**
 * Build pure vector SVG markup for a QR matrix with a white quiet zone.
 */
export function buildQrSvgMarkup(encoded, widthAttr = '100%', heightAttr = '100%') {
  const qr = encoded?.qr;
  const size = Number(qr?.size) || 0;
  if (!size || !qr?.data?.length) return '';
  const quiet = Math.max(0, Math.min(16, Number(qr.quietZone) || 0));
  const span = size + quiet * 2;
  const rects = buildQrModuleRuns(encoded)
    .map((r) => `<rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" />`)
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${span} ${span}" preserveAspectRatio="xMidYMid meet" width="${widthAttr}" height="${heightAttr}" style="display:block;shape-rendering:crispEdges;" fill="#000000"><rect width="${span}" height="${span}" fill="#ffffff" />${rects}</svg>`;
}

function escapeHtml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatPriceNum(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return '0';
  return num % 1 === 0 ? String(num) : num.toFixed(2);
}

export function formatLabelDate(ymd) {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}/.test(String(ymd))) return '';
  const [y, m, d] = String(ymd).slice(0, 10).split('-');
  return `${d}/${m}/${y.slice(-2)}`;
}

const PT_TO_MM = 0.352778;

/**
 * Build scale typography metrics tailored to label dimensions.
 */
export function getLabelMetrics(layout) {
  const w = layout.labelWidthMm;
  const h = layout.labelHeightMm;
  const isMini = h <= 23 || w <= 40;
  const isLarge = h >= 38 && w >= 58;

  return {
    padXMm: isMini ? 2.0 : isLarge ? 3.8 : 2.6,
    padYMm: isMini ? 1.0 : isLarge ? 2.4 : 1.4,
    storePt: isMini ? 5.2 : isLarge ? 7.8 : 6.0,
    titlePt: isMini ? 5.8 : isLarge ? 9.2 : 7.0,
    variantPt: isMini ? 5.2 : isLarge ? 8.0 : 6.2,
    pricePt: isMini ? 6.8 : isLarge ? 10.5 : 8.2,
    mrpPt: isMini ? 5.2 : isLarge ? 8.0 : 6.2,
    metaPt: isMini ? 4.8 : isLarge ? 6.8 : 5.2,
    digitsPt: isMini ? 5.8 : isLarge ? 8.8 : 6.8,
  };
}

/**
 * Adapt label font sizes and vertical spacing so dense multi-line labels never crush the barcode bars.
 */
export function resolveAdaptiveLabelMetrics(
  layout,
  label,
  options = DEFAULT_PRINT_OPTIONS,
  storeName = ''
) {
  const base = getLabelMetrics(layout);
  const h = Number(layout?.labelHeightMm) || 25;

  const hasStore = Boolean(options?.showStoreName && storeName);
  const hasName = Boolean(options?.showProductName);
  const variantText = String(label?.variantTitle || '').trim();
  const hasVariant = Boolean(options?.showVariant !== false && variantText);
  const hasDigits = Boolean(options?.showBarcodeText);

  const sellingPrice = Number(label?.sellingPrice) || 0;
  const originalPrice = Number(label?.originalPrice) || 0;
  const hasMrp = Boolean(options?.showMrp && originalPrice > sellingPrice);
  const hasSelling = Boolean(options?.showSellingPrice);
  const hasPrice = hasMrp || hasSelling;
  const { unitInfoText } = resolveBarcodeLabelDisplay(label, options);
  const hasMeta = Boolean((options?.showSku && label?.sku) || options?.showGst);
  const hasUnitInfo = Boolean(unitInfoText);
  const hasDates = Boolean(
    options?.showDates !== false && (label?.manufactureDate || label?.expiryDate)
  );

  const topCount = (hasStore ? 1 : 0) + (hasName ? 1 : 0) + (hasVariant ? 1 : 0);
  const bottomCount = (hasPrice ? 1 : 0) + (hasMeta ? 1 : 0) + (hasUnitInfo ? 1 : 0) + (hasDates ? 1 : 0);

  const rawTopMm =
    (hasStore ? base.storePt * PT_TO_MM * 1.15 : 0) +
    (hasName ? base.titlePt * PT_TO_MM * 1.15 + 0.25 : 0) +
    (hasVariant ? base.variantPt * PT_TO_MM * 1.15 + 0.2 : 0) +
    (topCount > 0 ? 0.5 : 0);

  const rawDigitsMm = hasDigits ? base.digitsPt * PT_TO_MM * 1.1 + 0.3 : 0;

  const priceMaxPt = Math.max(hasSelling ? base.pricePt : 0, hasMrp ? base.mrpPt : 0);
  const rawBottomMm =
    (hasPrice ? priceMaxPt * PT_TO_MM * 1.15 : 0) +
    (hasMeta ? base.metaPt * PT_TO_MM * 1.15 + 0.2 : 0) +
    (hasUnitInfo ? base.metaPt * PT_TO_MM * 1.15 + 0.2 : 0) +
    (hasDates ? base.metaPt * PT_TO_MM * 1.15 + 0.2 : 0) +
    (bottomCount > 0 ? 0.3 : 0);

  const rawTextMm = rawTopMm + rawDigitsMm + rawBottomMm;
  const targetMinBarMm = Math.max(5.5, Math.min(10.5, h * 0.31));
  const rawAvailForTextMm = h - base.padYMm * 2 - 0.5 - targetMinBarMm;

  let textScale = 1;
  let padYMm = base.padYMm;
  let padXMm = base.padXMm;
  let gapScale = 1;

  if (rawTextMm > rawAvailForTextMm && rawTextMm > 0) {
    padYMm = Math.max(0.65, Number((base.padYMm * 0.65).toFixed(2)));
    padXMm = Math.max(1.4, Number((base.padXMm * 0.85).toFixed(2)));
    const tightAvailMm = Math.max(4, h - padYMm * 2 - 0.35 - targetMinBarMm);
    textScale = Math.max(0.62, Math.min(1, tightAvailMm / rawTextMm));
    gapScale = Math.max(0.45, textScale);
  }

  const scalePt = (v, floor) => Number(Math.max(floor, v * textScale).toFixed(2));
  const estimatedTextMm = rawTextMm * textScale;
  const minBarMm = Number(
    Math.max(4.5, Math.min(targetMinBarMm, h - padYMm * 2 - estimatedTextMm - 0.4)).toFixed(2)
  );

  return {
    padXMm,
    padYMm,
    storePt: scalePt(base.storePt, 4.0),
    titlePt: scalePt(base.titlePt, 4.4),
    variantPt: scalePt(base.variantPt, 4.0),
    pricePt: scalePt(base.pricePt, 5.0),
    mrpPt: scalePt(base.mrpPt, 4.0),
    metaPt: scalePt(base.metaPt, 3.6),
    digitsPt: scalePt(base.digitsPt, 4.4),
    topGapMm: Number((0.45 * gapScale).toFixed(2)),
    lineGapMm: Number((0.22 * gapScale).toFixed(2)),
    bottomGapMm: Number((0.28 * gapScale).toFixed(2)),
    wrapPadYMm: Number((0.25 * gapScale).toFixed(2)),
    minBarMm,
    estimatedTextMm: Number(estimatedTextMm.toFixed(2)),
    textScale: Number(textScale.toFixed(3)),
  };
}

/**
 * Resolve the square QR side length (mm) from the space left after label text.
 */
export function resolveQrSizeMm(layout, metrics) {
  const w = Number(layout?.labelWidthMm) || 50;
  const h = Number(layout?.labelHeightMm) || 25;
  const padX = Number(metrics?.padXMm) || 0;
  const padY = Number(metrics?.padYMm) || 0;
  const textMm = Number(metrics?.estimatedTextMm) || 0;
  const availableW = Math.max(4, w - padX * 2 - 2);
  const availableH = Math.max(4, h - padY * 2 - textMm - 0.7);
  return Number(Math.min(availableW, availableH).toFixed(2));
}

function renderSingleLabelHtml(label, layout, options, storeName) {
  const m = resolveAdaptiveLabelMetrics(layout, label, options, storeName);
  const { effectiveBarcode, unitInfoText } = resolveBarcodeLabelDisplay(label, options);
  const encoded = encodeBarcodeData(effectiveBarcode, options.symbology);
  const isQr = encoded.kind === '2d' && Boolean(encoded.qr);
  const svgHtml = isQr ? buildQrSvgMarkup(encoded) : buildBarcodeSvgMarkup(encoded);
  const qrSizeMm = isQr ? resolveQrSizeMm(layout, m) : 0;

  const productName = label.name || 'Product';
  const variantText = String(label.variantTitle || '').trim();
  const showVariant = Boolean(options.showVariant !== false && variantText);

  const sellingPrice = Number(label.sellingPrice) || 0;
  const originalPrice = Number(label.originalPrice) || 0;
  const showMrp = Boolean(options.showMrp && originalPrice > sellingPrice);
  const showPrice = Boolean(options.showSellingPrice);
  const gstRate = Number(label.gstRate) || 0;
  const gstTag = label.isTaxInclusive !== false ? 'Incl. GST' : `+${gstRate}% GST`;

  const borderCss = options.showBorder ? '1px dashed #94a3b8' : 'none';

  return `
    <div class="label-box" style="width:${layout.labelWidthMm}mm;height:${layout.labelHeightMm}mm;padding:${m.padYMm}mm ${m.padXMm}mm;border:${borderCss};">
      <div class="label-top" style="margin-bottom:${m.topGapMm}mm;">
        ${
          options.showStoreName && storeName
            ? `<div class="store-name" style="font-size:${m.storePt}pt;">${escapeHtml(storeName)}</div>`
            : ''
        }
        ${
          options.showProductName
            ? `<div class="prod-name" style="font-size:${m.titlePt}pt;margin-top:${m.lineGapMm}mm;">${escapeHtml(productName)}</div>`
            : ''
        }
        ${
          showVariant
            ? `<div class="variant-name" style="font-size:${m.variantPt}pt;margin-top:${m.lineGapMm}mm;">${escapeHtml(variantText)}</div>`
            : ''
        }
      </div>

      <div class="barcode-wrap" style="padding:${m.wrapPadYMm}mm 1mm;">
        ${
          svgHtml
            ? isQr
              ? `<div class="qr-svg" style="width:${qrSizeMm}mm;height:${qrSizeMm}mm;">${svgHtml}</div>`
              : `<div class="barcode-svg" style="min-height:${m.minBarMm}mm;">${svgHtml}</div>`
            : `<div class="barcode-empty">No Barcode</div>`
        }
        ${
          options.showBarcodeText
            ? `<div class="barcode-digits" style="font-size:${m.digitsPt}pt;margin-top:${m.lineGapMm}mm;">${escapeHtml(encoded.displayCode)}</div>`
            : ''
        }
      </div>

      <div class="label-bottom" style="margin-top:${m.bottomGapMm}mm;">
        ${
          showPrice || showMrp
            ? `<div class="price-row">
                ${showMrp ? `<span class="mrp-val" style="font-size:${m.mrpPt}pt;">MRP ₹${formatPriceNum(originalPrice)}</span>` : ''}
                ${showPrice ? `<span class="sell-val" style="font-size:${m.pricePt}pt;">₹${formatPriceNum(sellingPrice)}</span>` : ''}
              </div>`
            : ''
        }
        ${
          (options.showSku && label.sku) || options.showGst
            ? `<div class="meta-row" style="font-size:${m.metaPt}pt;margin-top:${m.lineGapMm}mm;">
                ${options.showSku && label.sku ? `<span>SKU: ${escapeHtml(label.sku)}</span>` : ''}
                ${options.showGst ? `<span>${escapeHtml(gstTag)}</span>` : ''}
              </div>`
            : ''
        }
        ${
          unitInfoText
            ? `<div class="meta-row" style="font-size:${m.metaPt}pt;margin-top:${m.lineGapMm}mm;color:#0f172a;font-weight:600;">
                <span>${escapeHtml(unitInfoText)}</span>
              </div>`
            : ''
        }
        ${
          options.showDates !== false && (label.manufactureDate || label.expiryDate)
            ? `<div class="meta-row" style="font-size:${m.metaPt}pt;margin-top:${m.lineGapMm}mm;">
                ${label.manufactureDate ? `<span>MFG: ${escapeHtml(formatLabelDate(label.manufactureDate))}</span>` : ''}
                ${label.expiryDate ? `<span>EXP: ${escapeHtml(formatLabelDate(label.expiryDate))}</span>` : ''}
              </div>`
            : ''
        }
      </div>
    </div>
  `;
}

/**
 * Chunk array into slices of `size`.
 */
function chunkArray(arr, size) {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

/**
 * Build standalone print-ready HTML for all supported label/sheet formats.
 */
export function buildBarcodePrintHtml(
  queueItems,
  options = DEFAULT_PRINT_OPTIONS,
  customConfig = DEFAULT_CUSTOM_CONFIG,
  fallbackStoreName = ''
) {
  const layout = resolveLabelLayout(options.formatId, customConfig);
  const labels = expandPrintItems(queueItems);
  const storeName = (options.storeNameOverride || fallbackStoreName || '').trim();

  const pageSizeCss =
    layout.pageType === 'roll'
      ? `${layout.pageWidthMm}mm auto`
      : `${layout.pageWidthMm}mm ${layout.pageHeightMm}mm`;

  const safePageHeightMm = Math.max(10, Number((layout.pageHeightMm - 0.35).toFixed(2)));

  let bodyMarkup = '';

  if (layout.pageType === 'sheet') {
    const perPage = Math.max(1, layout.cols * layout.rows);
    const pages = chunkArray(labels, perPage);
    bodyMarkup = pages
      .map(
        (pageLabels) => `
        <div class="sheet-page" style="width:${layout.pageWidthMm}mm;height:${safePageHeightMm}mm;padding:${layout.marginYMm}mm ${layout.marginXMm}mm;">
          <div class="label-grid" style="grid-template-columns:repeat(${layout.cols}, ${layout.labelWidthMm}mm);column-gap:${layout.gapXMm}mm;row-gap:${layout.gapYMm}mm;">
            ${pageLabels.map((lbl) => renderSingleLabelHtml(lbl, layout, options, storeName)).join('')}
          </div>
        </div>`
      )
      .join('');
  } else if (layout.pageType === 'label-row') {
    const rows = chunkArray(labels, Math.max(1, layout.cols));
    bodyMarkup = rows
      .map(
        (rowLabels) => `
        <div class="row-page" style="width:${layout.pageWidthMm}mm;height:${safePageHeightMm}mm;padding:0 ${layout.marginXMm}mm;">
          <div class="label-grid" style="grid-template-columns:repeat(${layout.cols}, ${layout.labelWidthMm}mm);column-gap:${layout.gapXMm}mm;">
            ${rowLabels.map((lbl) => renderSingleLabelHtml(lbl, layout, options, storeName)).join('')}
          </div>
        </div>`
      )
      .join('');
  } else if (layout.pageType === 'roll') {
    bodyMarkup = `
      <div class="roll-strip" style="width:${layout.pageWidthMm}mm;padding:${layout.marginYMm}mm ${layout.marginXMm}mm;">
        <div class="label-grid" style="grid-template-columns:repeat(${layout.cols}, ${layout.labelWidthMm}mm);column-gap:${layout.gapXMm}mm;row-gap:${layout.gapYMm}mm;">
          ${labels.map((lbl) => renderSingleLabelHtml(lbl, layout, options, storeName)).join('')}
        </div>
      </div>
    `;
  } else {
    bodyMarkup = labels
      .map(
        (lbl) => `
        <div class="single-page" style="width:${layout.pageWidthMm}mm;height:${safePageHeightMm}mm;">
          ${renderSingleLabelHtml(lbl, layout, options, storeName)}
        </div>`
      )
      .join('');
  }

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Barcode Labels</title>
  <link rel="stylesheet" href="${typeof window !== 'undefined' ? window.location.origin : ''}/fonts/fonts.css" />
  <style>
    @page {
      size: ${pageSizeCss};
      margin: 0mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #000000;
      font-family: 'Roboto', sans-serif;
    }
    .sheet-page, .row-page, .single-page {
      overflow: hidden;
      page-break-after: always;
      break-after: page;
    }
    .sheet-page:last-child, .row-page:last-child, .single-page:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    .label-grid {
      display: grid;
      align-content: start;
    }
    .label-box {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      align-items: stretch;
      overflow: hidden;
      background: #ffffff;
      color: #000000;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .label-top {
      flex-shrink: 0;
      text-align: center;
      margin-bottom: 0.6mm;
    }
    .store-name {
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      line-height: 1.15;
    }
    .prod-name {
      font-weight: 700;
      line-height: 1.15;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      margin-top: 0.25mm;
    }
    .variant-name {
      font-weight: 600;
      color: #1e293b;
      line-height: 1.15;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      margin-top: 0.2mm;
    }
    .barcode-wrap {
      flex: 1 1 0%;
      min-height: 0;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 0.3mm 1mm 0.2mm 1mm;
    }
    .barcode-svg {
      position: relative;
      width: 100%;
      flex: 1 1 0%;
      min-height: 3mm;
      max-height: 100%;
      overflow: hidden;
    }
    .barcode-svg > svg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      display: block;
    }
    .qr-svg {
      flex: 0 0 auto;
      max-width: 100%;
      max-height: 100%;
      overflow: hidden;
    }
    .qr-svg > svg {
      display: block;
      width: 100%;
      height: 100%;
    }
    .barcode-empty {
      font-size: 7pt;
      color: #666;
      border: 1px dashed #999;
      padding: 1mm 2mm;
    }
    .barcode-digits {
      flex-shrink: 0;
      font-family: 'Roboto', sans-serif;
      font-weight: 700;
      letter-spacing: 0.06em;
      line-height: 1.1;
      margin-top: 0.3mm;
      white-space: nowrap;
    }
    .label-bottom {
      flex-shrink: 0;
      text-align: center;
      margin-top: 0.3mm;
    }
    .price-row {
      display: flex;
      align-items: baseline;
      justify-content: center;
      gap: 1.5mm;
      line-height: 1.15;
    }
    .mrp-val {
      text-decoration: line-through;
      color: #333333;
      font-weight: 500;
    }
    .sell-val {
      font-weight: 800;
      color: #000000;
    }
    .meta-row {
      display: flex;
      justify-content: center;
      gap: 2mm;
      color: #222222;
      line-height: 1.1;
      margin-top: 0.2mm;
      white-space: nowrap;
      overflow: hidden;
    }
  </style>
</head>
<body>${bodyMarkup}</body>
</html>`;
}

/**
 * Trigger direct browser/system printing via an isolated hidden iframe so main page @media print rules do not interfere.
 */
export function printBarcodeLabelsWeb(
  queueItems,
  options = DEFAULT_PRINT_OPTIONS,
  customConfig = DEFAULT_CUSTOM_CONFIG,
  fallbackStoreName = ''
) {
  const html = buildBarcodePrintHtml(queueItems, options, customConfig, fallbackStoreName);
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);

  let cleaned = false;
  const cleanup = (delayMs = 60000) => {
    setTimeout(() => {
      if (cleaned) return;
      cleaned = true;
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, delayMs);
  };

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    cleanup(0);
    const w = window.open('', '_blank', 'width=800,height=600');
    if (w) {
      w.document.open();
      w.document.write(html);
      w.document.close();
      w.focus();
      setTimeout(() => w.print(), 250);
    }
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const triggerPrint = () => {
    try {
      iframe.contentWindow.addEventListener('afterprint', () => cleanup(500), { once: true });
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
    } finally {
      cleanup(60000);
    }
  };

  setTimeout(triggerPrint, 180);
}

function truncateTextToFit(doc, text, maxWidthMm) {
  const raw = String(text || '');
  if (!raw || doc.getTextWidth(raw) <= maxWidthMm) return raw;
  let trimmed = raw;
  while (trimmed.length > 1 && doc.getTextWidth(`${trimmed}...`) > maxWidthMm) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}...`;
}

function drawLabelOnPdf(doc, label, x, y, layout, options, storeName) {
  const m = resolveAdaptiveLabelMetrics(layout, label, options, storeName);
  const w = layout.labelWidthMm;
  const h = layout.labelHeightMm;
  const innerW = Math.max(8, w - m.padXMm * 2);
  const centerX = x + w / 2;

  if (options.showBorder) {
    doc.setDrawColor(150);
    doc.setLineDashPattern([1, 1], 0);
    doc.rect(x, y, w, h);
    doc.setLineDashPattern([], 0);
  }

  let topY = y + m.padYMm;

  if (options.showStoreName && storeName) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(m.storePt);
    doc.setTextColor(0, 0, 0);
    const storeLine = truncateTextToFit(doc, storeName.toUpperCase(), innerW);
    const lineH = m.storePt * 0.36;
    doc.text(storeLine, centerX, topY + lineH, { align: 'center' });
    topY += lineH + m.lineGapMm + 0.15;
  }

  if (options.showProductName) {
    const productName = label.name || 'Product';
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(m.titlePt);
    doc.setTextColor(0, 0, 0);
    const titleLine = truncateTextToFit(doc, productName, innerW);
    const lineH = m.titlePt * 0.36;
    doc.text(titleLine, centerX, topY + lineH, { align: 'center' });
    topY += lineH + m.lineGapMm + 0.15;
  }

  const variantText = String(label.variantTitle || '').trim();
  if (options.showVariant !== false && variantText) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(m.variantPt);
    doc.setTextColor(30, 41, 59);
    const variantLine = truncateTextToFit(doc, variantText, innerW);
    const lineH = m.variantPt * 0.36;
    doc.text(variantLine, centerX, topY + lineH, { align: 'center' });
    topY += lineH + m.lineGapMm + 0.15;
  }

  // Reserve exact bottom space for price / sku / dates / digits
  const sellingPrice = Number(label.sellingPrice) || 0;
  const originalPrice = Number(label.originalPrice) || 0;
  const showMrp = Boolean(options.showMrp && originalPrice > sellingPrice);
  const showPrice = Boolean(options.showSellingPrice);
  const { effectiveBarcode, unitInfoText } = resolveBarcodeLabelDisplay(label, options);
  const hasPriceRow = showPrice || showMrp;
  const hasMetaRow = Boolean((options.showSku && label.sku) || options.showGst);
  const hasUnitInfoRow = Boolean(unitInfoText);
  const hasDatesRow = Boolean(options.showDates !== false && (label.manufactureDate || label.expiryDate));

  const digitsStep = options.showBarcodeText ? m.digitsPt * 0.36 + m.lineGapMm + 0.15 : 0;
  const priceStep = hasPriceRow ? m.pricePt * 0.38 + m.bottomGapMm + 0.2 : 0;
  const metaStep = hasMetaRow ? m.metaPt * 0.36 + m.lineGapMm + 0.15 : 0;
  const unitInfoStep = hasUnitInfoRow ? m.metaPt * 0.36 + m.lineGapMm + 0.15 : 0;
  const datesStep = hasDatesRow ? m.metaPt * 0.36 + m.lineGapMm + 0.15 : 0;

  const bottomReserved =
    m.padYMm + digitsStep + priceStep + metaStep + unitInfoStep + datesStep + 0.25;

  const barStartY = topY + m.wrapPadYMm;
  const barHeight = Math.max(4, y + h - bottomReserved - barStartY);

  const encoded = encodeBarcodeData(effectiveBarcode, options.symbology);
  if (encoded.kind === '2d' && encoded.qr) {
    const qrTarget = resolveQrSizeMm(layout, m);
    const quiet = Math.max(0, Number(encoded.qr.quietZone) || 0);
    const span = encoded.qr.size + quiet * 2;
    const qrSize = Math.max(
      4,
      Math.min(qrTarget, barHeight, Math.max(8, w - m.padXMm * 2))
    );
    const qrX = centerX - qrSize / 2;
    const qrY = barStartY + Math.max(0, (barHeight - qrSize) / 2);
    const moduleMm = qrSize / span;

    doc.setFillColor(255, 255, 255);
    doc.rect(qrX, qrY, qrSize, qrSize, 'F');
    doc.setFillColor(0, 0, 0);
    for (const run of buildQrModuleRuns(encoded)) {
      doc.rect(
        qrX + run.x * moduleMm,
        qrY + run.y * moduleMm,
        run.width * moduleMm,
        run.height * moduleMm,
        'F'
      );
    }
  } else if (encoded.runs.length && encoded.totalModules > 0) {
    const quietPad = Math.max(1.5, m.padXMm);
    const barZoneW = Math.max(8, w - quietPad * 2);
    const modW = barZoneW / encoded.totalModules;
    doc.setFillColor(0, 0, 0);
    for (const run of encoded.runs) {
      doc.rect(x + quietPad + run.x * modW, barStartY, run.width * modW, barHeight, 'F');
    }
  }

  let cursorY = barStartY + barHeight;

  if (options.showBarcodeText) {
    cursorY += digitsStep;
    doc.setFont('courier', 'bold');
    doc.setFontSize(m.digitsPt);
    doc.setTextColor(0, 0, 0);
    doc.text(truncateTextToFit(doc, encoded.displayCode, innerW), centerX, cursorY, {
      align: 'center',
    });
  }

  if (hasPriceRow) {
    cursorY += priceStep;
    const parts = [];
    if (showMrp) parts.push(`MRP Rs.${formatPriceNum(originalPrice)}`);
    if (showPrice) parts.push(`Rs.${formatPriceNum(sellingPrice)}`);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(m.pricePt);
    doc.setTextColor(0, 0, 0);
    doc.text(truncateTextToFit(doc, parts.join('  '), innerW), centerX, cursorY, {
      align: 'center',
    });
  }

  if (hasMetaRow) {
    cursorY += metaStep;
    const gstRate = Number(label.gstRate) || 0;
    const gstTag = label.isTaxInclusive !== false ? 'Incl. GST' : `+${gstRate}% GST`;
    const metaParts = [];
    if (options.showSku && label.sku) metaParts.push(`SKU: ${label.sku}`);
    if (options.showGst) metaParts.push(gstTag);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(m.metaPt);
    doc.setTextColor(50, 50, 50);
    doc.text(truncateTextToFit(doc, metaParts.join(' | '), innerW), centerX, cursorY, {
      align: 'center',
    });
  }

  if (hasUnitInfoRow) {
    cursorY += unitInfoStep;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(m.metaPt);
    doc.setTextColor(15, 23, 42);
    doc.text(truncateTextToFit(doc, unitInfoText, innerW), centerX, cursorY, {
      align: 'center',
    });
  }

  if (hasDatesRow) {
    cursorY += datesStep;
    const dateParts = [];
    if (label.manufactureDate) dateParts.push(`MFG: ${formatLabelDate(label.manufactureDate)}`);
    if (label.expiryDate) dateParts.push(`EXP: ${formatLabelDate(label.expiryDate)}`);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(m.metaPt);
    doc.setTextColor(50, 50, 50);
    doc.text(truncateTextToFit(doc, dateParts.join('  '), innerW), centerX, cursorY, {
      align: 'center',
    });
  }
}

/**
 * Generate and download a crisp vector PDF of barcode labels using jsPDF.
 */
export async function generateBarcodePdfWeb(
  queueItems,
  options = DEFAULT_PRINT_OPTIONS,
  customConfig = DEFAULT_CUSTOM_CONFIG,
  fallbackStoreName = ''
) {
  const { default: jsPDF } = await import('jspdf');
  const layout = resolveLabelLayout(options.formatId, customConfig);
  const labels = expandPrintItems(queueItems);
  const storeName = (options.storeNameOverride || fallbackStoreName || '').trim();

  if (labels.length === 0) {
    throw new Error('Select at least 1 label to generate PDF.');
  }

  let pageW = layout.pageWidthMm;
  let pageH = layout.pageHeightMm;

  if (layout.pageType === 'roll') {
    const rowCount = Math.ceil(labels.length / Math.max(1, layout.cols));
    pageH = Math.max(
      40,
      layout.marginYMm * 2 + rowCount * layout.labelHeightMm + Math.max(0, rowCount - 1) * layout.gapYMm
    );
  }

  const orientation = pageW > pageH ? 'landscape' : 'portrait';
  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: [pageW, pageH],
  });

  if (layout.pageType === 'sheet') {
    const perPage = Math.max(1, layout.cols * layout.rows);
    const pages = chunkArray(labels, perPage);
    pages.forEach((pageLabels, pIdx) => {
      if (pIdx > 0) doc.addPage([pageW, pageH], orientation);
      pageLabels.forEach((lbl, idx) => {
        const col = idx % layout.cols;
        const row = Math.floor(idx / layout.cols);
        const lx = layout.marginXMm + col * (layout.labelWidthMm + layout.gapXMm);
        const ly = layout.marginYMm + row * (layout.labelHeightMm + layout.gapYMm);
        drawLabelOnPdf(doc, lbl, lx, ly, layout, options, storeName);
      });
    });
  } else if (layout.pageType === 'label-row') {
    const rows = chunkArray(labels, Math.max(1, layout.cols));
    rows.forEach((rowLabels, rIdx) => {
      if (rIdx > 0) doc.addPage([pageW, pageH], orientation);
      rowLabels.forEach((lbl, col) => {
        const lx = layout.marginXMm + col * (layout.labelWidthMm + layout.gapXMm);
        drawLabelOnPdf(doc, lbl, lx, 0, layout, options, storeName);
      });
    });
  } else if (layout.pageType === 'roll') {
    labels.forEach((lbl, idx) => {
      const col = idx % layout.cols;
      const row = Math.floor(idx / layout.cols);
      const lx = layout.marginXMm + col * (layout.labelWidthMm + layout.gapXMm);
      const ly = layout.marginYMm + row * (layout.labelHeightMm + layout.gapYMm);
      drawLabelOnPdf(doc, lbl, lx, ly, layout, options, storeName);
    });
  } else {
    labels.forEach((lbl, idx) => {
      if (idx > 0) doc.addPage([pageW, pageH], orientation);
      drawLabelOnPdf(doc, lbl, 0, 0, layout, options, storeName);
    });
  }

  const safeTag = layout.id.replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `Barcodes_${safeTag}_${labels.length}pcs.pdf`;
  doc.save(fileName);
  return fileName;
}
