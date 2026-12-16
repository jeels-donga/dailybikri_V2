import {
  BarcodeSymbology,
  buildBarcodeSvgMarkup,
  buildQrSvgMarkup,
  encodeBarcodeData,
} from './barcodeEncoder';

export type FormatCategoryId =
  | 'all'
  | 'thermal-label'
  | 'thermal-roll'
  | 'a4-sheet'
  | 'custom';

export type LabelPageType = 'label' | 'label-row' | 'roll' | 'sheet';

export interface LabelFormatPreset {
  id: string;
  category: Exclude<FormatCategoryId, 'all'>;
  name: string;
  shortName: string;
  desc: string;
  pageType: LabelPageType;
  pageWidthMm: number;
  pageHeightMm: number;
  labelWidthMm: number;
  labelHeightMm: number;
  cols: number;
  rows: number;
  marginXMm: number;
  marginYMm: number;
  gapXMm: number;
  gapYMm: number;
}

export interface CustomLabelConfig {
  labelWidthMm: number;
  labelHeightMm: number;
  cols: number;
  gapXMm: number;
  gapYMm: number;
  pageTarget: 'label' | 'a4';
}

export interface BarcodePrintOptions {
  formatId: string;
  symbology: BarcodeSymbology;
  showStoreName: boolean;
  showProductName: boolean;
  showVariant: boolean;
  showSellingPrice: boolean;
  showMrp: boolean;
  showSku: boolean;
  showGst: boolean;
  showDates: boolean;
  showBarcodeText: boolean;
  showBorder: boolean;
  storeNameOverride: string;
  unitBarcodeMode?: 'combined' | 'separate';
  showSrNo?: boolean;
  showImei1?: boolean;
  showImei2?: boolean;
}

export interface BarcodeQueueItem {
  key: string;
  productId: string;
  variantId: string;
  name: string;
  variantTitle: string;
  barcode: string;
  sku: string;
  sellingPrice: number;
  originalPrice: number;
  gstRate: number;
  isTaxInclusive: boolean;
  manufactureDate?: string;
  expiryDate?: string;
  stock: number;
  quantity: number;
  unitTrackingType?: string;
  unitPrimary?: string;
  unitSecondary?: string;
  unitSrNo?: string;
  unitMode?: 'combined' | 'separate';
  unitIdentifierLabel?: string;
}

export interface TrackedUnitBarcodeRecord {
  unitId?: string;
  productId?: string;
  variantId?: string;
  productName?: string;
  variantTitle?: string;
  conditionTag?: string;
  trackingType?: string;
  serialNumber?: string;
  imei2?: string;
  srNo?: string;
  sku?: string;
  sellingPrice?: number;
  originalPrice?: number;
  gstRate?: number;
  isTaxInclusive?: boolean;
  manufactureDate?: string;
  expiryDate?: string;
}

export const FORMAT_CATEGORIES: Array<{ id: FormatCategoryId; label: string }> = [
  { id: 'all', label: 'All Formats' },
  { id: 'thermal-label', label: 'Thermal Label' },
  { id: 'thermal-roll', label: 'Thermal Roll' },
  { id: 'a4-sheet', label: 'A4 Sheet' },
  { id: 'custom', label: 'Custom' },
];

export const LABEL_FORMATS: LabelFormatPreset[] = [
  {
    id: 'label_50x25',
    category: 'thermal-label',
    name: '50 × 25 mm (2" × 1" Sticker)',
    shortName: '50×25 mm',
    desc: 'Single sticker roll • TVS / TSC / Zebra / Retsol',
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
    desc: '2 stickers side-by-side on 4-inch roll',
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
    desc: 'Compact single sticker roll',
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

export const DEFAULT_CUSTOM_CONFIG: CustomLabelConfig = {
  labelWidthMm: 50,
  labelHeightMm: 25,
  cols: 1,
  gapXMm: 2,
  gapYMm: 2,
  pageTarget: 'label',
};

export const DEFAULT_PRINT_OPTIONS: BarcodePrintOptions = {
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

export function resolveBarcodeLabelDisplay(
  label: Partial<BarcodeQueueItem>,
  options: BarcodePrintOptions = DEFAULT_PRINT_OPTIONS
): { effectiveBarcode: string; unitInfoText: string } {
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
  const parts: string[] = [];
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

export function buildTrackedUnitQueueItems(
  unitRecords: TrackedUnitBarcodeRecord[] = [],
  options: BarcodePrintOptions = DEFAULT_PRINT_OPTIONS,
  qtyByKey: Map<string, number> | null = null
): BarcodeQueueItem[] {
  const mode = options?.unitBarcodeMode === 'separate' ? 'separate' : 'combined';
  const includeSrNo = options?.showSrNo !== false;
  const includePrimary = options?.showImei1 !== false;
  const includeSecondary = options?.showImei2 !== false;
  const items: BarcodeQueueItem[] = [];

  for (const rec of unitRecords || []) {
    const tType = String(rec?.trackingType || '').toLowerCase();
    const primary = String(rec?.serialNumber || '').trim();
    const secondary = String(rec?.imei2 || '').trim();
    const srNo = tType === 'imei' ? String(rec?.srNo || '').trim() : '';
    const unitKeyBase = String(rec?.unitId || primary || srNo || secondary || items.length);
    const baseVariant = [rec?.variantTitle || '', rec?.conditionTag || ''].filter(Boolean).join(' • ');

    if (mode === 'separate') {
      const slices: Array<{ codeKey: string; labelTag: string; code: string }> = [];
      if (tType === 'imei' && includeSrNo && srNo) {
        slices.push({ codeKey: 'srno', labelTag: 'SR No.', code: srNo });
      }
      if (includePrimary && primary) {
        const pTag = tType === 'imei' ? 'IMEI 1' : tType === 'dual_serial' ? 'Srno-Indoor' : 'S/N';
        slices.push({ codeKey: 'primary', labelTag: pTag, code: primary });
      }
      if ((tType === 'imei' || tType === 'dual_serial') && includeSecondary && secondary) {
        const sTag = tType === 'imei' ? 'IMEI 2' : 'Srno-Outdoor';
        slices.push({ codeKey: 'secondary', labelTag: sTag, code: secondary });
      }

      for (const slice of slices) {
        const key = `unit_${unitKeyBase}_${slice.codeKey}`;
        const savedQty = qtyByKey?.get(key);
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

    const tempLabel: Partial<BarcodeQueueItem> = {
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
    const savedQty = qtyByKey?.get(key);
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

export interface RawInventoryUnitLike {
  id?: string;
  _id?: string;
  variantId?: string;
  variantTitle?: string;
  condition?: string;
  grade?: string;
  trackingType?: string;
  serialNumber?: string;
  imei2?: string;
  srNo?: string;
}

export interface TrackedProductLike {
  id?: string;
  _id?: string;
  name?: string;
  trackingType?: string;
  sku?: string;
  sellingPrice?: number;
  originalPrice?: number;
  gstRate?: number;
  isTaxInclusive?: boolean;
  manufactureDate?: string;
  expiryDate?: string;
  hasVariants?: boolean;
  variants?: Array<{
    id?: string;
    title?: string;
    sku?: string;
    sellingPrice?: number;
    originalPrice?: number;
  }>;
}

export function mapInventoryUnitsToBarcodeRecords(
  product: TrackedProductLike | null | undefined,
  units: RawInventoryUnitLike[] = [],
  usedLabel = 'Used'
): TrackedUnitBarcodeRecord[] {
  const pid = String(product?.id || product?._id || '');
  if (!pid || !Array.isArray(units) || units.length === 0) return [];
  const variants = product?.hasVariants && Array.isArray(product?.variants) ? product.variants : [];
  const out: TrackedUnitBarcodeRecord[] = [];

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

export function mergeTrackedUnitRecords(
  existing: TrackedUnitBarcodeRecord[] = [],
  incoming: TrackedUnitBarcodeRecord[] = []
): TrackedUnitBarcodeRecord[] {
  const seen = new Set<string>();
  const merged: TrackedUnitBarcodeRecord[] = [];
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

export function replaceProductsWithTrackedUnitItems(
  queueItems: BarcodeQueueItem[] = [],
  replacedProductIds: string[] = [],
  unitItems: BarcodeQueueItem[] = []
): BarcodeQueueItem[] {
  const targetIds = new Set(
    (replacedProductIds || []).map((id) => String(id || '')).filter(Boolean)
  );
  if (targetIds.size === 0) return queueItems || [];

  const next: BarcodeQueueItem[] = [];
  let inserted = false;
  const existingKeys = new Set<string>();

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

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function resolveLabelLayout(
  formatId: string,
  customConfig: Partial<CustomLabelConfig> = DEFAULT_CUSTOM_CONFIG
): LabelFormatPreset {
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
    const usableW = 200;
    const usableH = 277;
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

export function expandPrintItems(queueItems: BarcodeQueueItem[] = []) {
  const expanded: Array<BarcodeQueueItem & { copyIndex: number; copyTotal: number }> = [];
  for (const item of queueItems) {
    const qty = Math.max(0, Math.min(500, Math.floor(Number(item.quantity) || 0)));
    for (let i = 0; i < qty; i += 1) {
      expanded.push({ ...item, copyIndex: i + 1, copyTotal: qty });
    }
  }
  return expanded;
}

const PT_TO_MM = 0.352778;

export interface AdaptiveLabelMetrics {
  padXMm: number;
  padYMm: number;
  storePt: number;
  titlePt: number;
  variantPt: number;
  pricePt: number;
  mrpPt: number;
  metaPt: number;
  digitsPt: number;
  topGapMm: number;
  lineGapMm: number;
  bottomGapMm: number;
  wrapPadYMm: number;
  minBarMm: number;
  estimatedTextMm: number;
  textScale: number;
}

export function getLabelMetrics(layout: LabelFormatPreset) {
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

export function resolveAdaptiveLabelMetrics(
  layout: LabelFormatPreset,
  label: Partial<BarcodeQueueItem>,
  options: BarcodePrintOptions = DEFAULT_PRINT_OPTIONS,
  storeName = ''
): AdaptiveLabelMetrics {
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

  const scalePt = (v: number, floor: number) => Number(Math.max(floor, v * textScale).toFixed(2));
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

export function resolveQrSizeMm(
  layout: LabelFormatPreset,
  metrics: AdaptiveLabelMetrics
): number {
  const w = Number(layout?.labelWidthMm) || 50;
  const h = Number(layout?.labelHeightMm) || 25;
  const padX = Number(metrics?.padXMm) || 0;
  const padY = Number(metrics?.padYMm) || 0;
  const textMm = Number(metrics?.estimatedTextMm) || 0;
  const availableW = Math.max(4, w - padX * 2 - 2);
  const availableH = Math.max(4, h - padY * 2 - textMm - 0.7);
  return Number(Math.min(availableW, availableH).toFixed(2));
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatPriceNum(val: number): string {
  const num = Number(val);
  if (!Number.isFinite(num)) return '0';
  return num % 1 === 0 ? String(num) : num.toFixed(2);
}

export function formatLabelDate(ymd?: string): string {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}/.test(String(ymd))) return '';
  const [y, m, d] = String(ymd).slice(0, 10).split('-');
  return `${d}/${m}/${y.slice(-2)}`;
}

function renderSingleLabelHtml(
  label: BarcodeQueueItem,
  layout: LabelFormatPreset,
  options: BarcodePrintOptions,
  storeName: string
): string {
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

function chunkArray<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

export function getExpoPrintPageSizePt(
  layout: LabelFormatPreset,
  labelCount: number
): { width: number; height: number } {
  const mmToPt = (mm: number) => Math.max(72, Math.round((mm * 72) / 25.4));
  const width = mmToPt(layout.pageWidthMm);
  if (layout.pageType === 'roll') {
    const rows = Math.max(1, Math.ceil(labelCount / Math.max(1, layout.cols)));
    const totalHeightMm = Math.max(
      40,
      layout.marginYMm * 2 + rows * layout.labelHeightMm + Math.max(0, rows - 1) * layout.gapYMm
    );
    return { width, height: mmToPt(totalHeightMm) };
  }
  return { width, height: mmToPt(layout.pageHeightMm) };
}

export function buildBarcodePrintHtml(
  queueItems: BarcodeQueueItem[],
  options: BarcodePrintOptions = DEFAULT_PRINT_OPTIONS,
  customConfig: Partial<CustomLabelConfig> = DEFAULT_CUSTOM_CONFIG,
  fallbackStoreName = ''
): string {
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
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;600;700&display=swap" />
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
