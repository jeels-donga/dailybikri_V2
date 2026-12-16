import type { Product, ProductVariant, ProductOption } from '../types';
import { isStockTrackedProduct } from './productTypes.js';

export const TRACKING_TYPES = ['none', 'serial', 'dual_serial', 'imei'] as const;
export type TrackingType = (typeof TRACKING_TYPES)[number];

export const UNIT_CONDITIONS = ['new', 'used'] as const;
export type UnitCondition = (typeof UNIT_CONDITIONS)[number];

export const UNIT_GRADES = ['A', 'B', 'C'] as const;
export type UnitGrade = (typeof UNIT_GRADES)[number];

export const UNIT_STATUSES = [
  'in_stock',
  'sold',
  'returned_to_supplier',
  'damaged',
  'in_repair',
] as const;
export type UnitStatus = (typeof UNIT_STATUSES)[number];

export const WARRANTY_STARTS_ON = ['sale_date', 'purchase_date'] as const;
export type WarrantyStartsOn = (typeof WARRANTY_STARTS_ON)[number];

export const UNIT_COST_CATEGORIES = [
  'repair',
  'parts',
  'accessories',
  'refurbish',
  'other',
] as const;

export const ID_PROOF_TYPES = [
  'Aadhaar (Last 4)',
  'PAN Card',
  'Driving License',
  'Voter ID',
  'Passport',
  'Other',
] as const;

export const WARRANTY_PRESETS = [
  { label: 'No Warranty', months: 0 },
  { label: '1 Month', months: 1 },
  { label: '3 Months', months: 3 },
  { label: '6 Months', months: 6 },
  { label: '1 Year', months: 12 },
  { label: '2 Years', months: 24 },
] as const;

export interface ParsedIdentifierEntry {
  lineNumber: number;
  serialNumber: string;
  imei2: string;
  srNo: string;
  valid: boolean;
  error: string;
}

export interface TrackingTypeMeta {
  type: TrackingType;
  label: string;
  shortLabel: string;
  badgeLabel: string;
  primaryLabel: string;
  secondaryLabel: string;
  srNoLabel: string;
  hasSecondary: boolean;
  hasSrNo: boolean;
  primaryPlaceholder: string;
  secondaryPlaceholder: string;
  srNoPlaceholder: string;
  printPrefix: string;
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function normalizeTrackingType(raw?: string | null): TrackingType {
  const clean = String(raw || '').trim().toLowerCase();
  if (clean === 'imei' || clean === 'mobile' || clean === 'mobile_imei') return 'imei';
  if (clean === 'dual_serial' || clean === 'ac' || clean === 'ac_dual' || clean === 'indoor_outdoor' || clean === 'dual') {
    return 'dual_serial';
  }
  if (clean === 'serial' || clean === 'tv' || clean === 'tv_serial') return 'serial';
  return 'none';
}

/**
 * Picks the serial/IMEI tracking mode that fits the shop's business type or category,
 * so a Mobile Shop defaults to IMEI + SR No., an AC shop to indoor/outdoor serials and
 * a TV/electronics shop to plain serial numbers.
 */
export function resolveDefaultTrackingType(businessType?: string | null, businessCategory?: string | null): TrackingType {
  const clean = (value?: string | null) => String(value || '').trim().toLowerCase();
  const haystack = `${clean(businessCategory)} ${clean(businessType)}`.trim();
  if (!haystack) return 'none';
  if (/(mobile|smart ?phone|cell ?phone|phone shop)/.test(haystack)) return 'imei';
  if (/(\bac\b|air ?condition|refrigerat|cooler)/.test(haystack)) return 'dual_serial';
  if (/(electronics|television|\btv\b|home appliance|computer|cctv)/.test(haystack)) return 'serial';
  return 'none';
}

export function getTrackingTypeMeta(trackingType: string = 'none'): TrackingTypeMeta {
  const type = normalizeTrackingType(trackingType);
  if (type === 'imei') {
    return {
      type: 'imei',
      label: 'Mobile (SR No. / IMEI 1 / IMEI 2)',
      shortLabel: 'Mobile IMEI',
      badgeLabel: 'IMEI + SR Tracked',
      primaryLabel: 'IMEI 1',
      secondaryLabel: 'IMEI 2',
      srNoLabel: 'SR No.',
      hasSecondary: true,
      hasSrNo: true,
      primaryPlaceholder: '356938035643809',
      secondaryPlaceholder: '356938035643817',
      srNoPlaceholder: 'C02X1234ABCD',
      printPrefix: 'IMEI',
    };
  }
  if (type === 'dual_serial') {
    return {
      type: 'dual_serial',
      label: 'AC (Srno-Indoor & Srno-Outdoor)',
      shortLabel: 'AC Indoor/Outdoor',
      badgeLabel: 'AC Dual Serial',
      primaryLabel: 'Srno-Indoor',
      secondaryLabel: 'Srno-Outdoor',
      srNoLabel: '',
      hasSecondary: true,
      hasSrNo: false,
      primaryPlaceholder: 'IND-001',
      secondaryPlaceholder: 'OUT-001',
      srNoPlaceholder: '',
      printPrefix: 'AC S/N',
    };
  }
  if (type === 'serial') {
    return {
      type: 'serial',
      label: 'TV / Electronics (Serial No.)',
      shortLabel: 'TV / Serial No.',
      badgeLabel: 'Serial Tracked',
      primaryLabel: 'Serial No.',
      secondaryLabel: '',
      srNoLabel: '',
      hasSecondary: false,
      hasSrNo: false,
      primaryPlaceholder: 'TVSN-001',
      secondaryPlaceholder: '',
      srNoPlaceholder: '',
      printPrefix: 'S/N',
    };
  }
  return {
    type: 'none',
    label: 'None (Regular Stock)',
    shortLabel: 'None',
    badgeLabel: '',
    primaryLabel: 'Serial No.',
    secondaryLabel: '',
    srNoLabel: '',
    hasSecondary: false,
    hasSrNo: false,
    primaryPlaceholder: '',
    secondaryPlaceholder: '',
    srNoPlaceholder: '',
    printPrefix: 'S/N',
  };
}

export function normalizeUnitCondition(raw?: string | null): UnitCondition {
  return String(raw || '').trim().toLowerCase() === 'used' ? 'used' : 'new';
}

export function normalizeIdentifier(raw?: string | null, trackingType: string = 'serial'): string {
  const type = normalizeTrackingType(trackingType);
  const str = String(raw ?? '').trim();
  if (!str) return '';
  if (type === 'imei') {
    return str.replace(/[\s-]+/g, '');
  }
  return str.replace(/\s+/g, '').toUpperCase();
}

export function isValidLuhn15(rawImei?: string | null): boolean {
  const clean = normalizeIdentifier(rawImei, 'imei');
  if (!/^\d{15}$/.test(clean)) return false;

  let sum = 0;
  for (let i = 0; i < 15; i += 1) {
    let digit = Number(clean[i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

export function validateUnitIdentifiers({
  trackingType = 'none',
  serialNumber = '',
  imei2 = '',
  srNo = '',
}: {
  trackingType?: string;
  serialNumber?: string;
  imei2?: string;
  srNo?: string;
} = {}): { ok: boolean; error?: string; serialNumber: string; imei2: string; srNo: string } {
  const type = normalizeTrackingType(trackingType);
  const cleanPrimary = normalizeIdentifier(serialNumber, type);
  const cleanSecondary = type === 'imei'
    ? (imei2 ? normalizeIdentifier(imei2, 'imei') : '')
    : (type === 'dual_serial' ? (imei2 ? normalizeIdentifier(imei2, 'serial') : '') : '');
  const cleanSrNo = type === 'imei' && srNo ? normalizeIdentifier(srNo, 'serial') : '';

  if (type === 'none') {
    return {
      ok: true,
      serialNumber: cleanPrimary,
      imei2: imei2 ? normalizeIdentifier(imei2, 'imei') : '',
      srNo: srNo ? normalizeIdentifier(srNo, 'serial') : '',
    };
  }

  if (!cleanPrimary) {
    const reqErr = type === 'imei'
      ? 'IMEI 1 is required.'
      : (type === 'dual_serial' ? 'Indoor serial number (Srno-Indoor) is required.' : 'Serial number is required.');
    return {
      ok: false,
      error: reqErr,
      serialNumber: cleanPrimary,
      imei2: cleanSecondary,
      srNo: cleanSrNo,
    };
  }

  if (type === 'imei') {
    if (!isValidLuhn15(cleanPrimary)) {
      return {
        ok: false,
        error: `Invalid IMEI 1 "${cleanPrimary}": must be 15 digits passing Luhn check.`,
        serialNumber: cleanPrimary,
        imei2: cleanSecondary,
        srNo: cleanSrNo,
      };
    }
    if (cleanSecondary) {
      if (!isValidLuhn15(cleanSecondary)) {
        return {
          ok: false,
          error: `Invalid IMEI 2 "${cleanSecondary}": must be 15 digits passing Luhn check.`,
          serialNumber: cleanPrimary,
          imei2: cleanSecondary,
          srNo: cleanSrNo,
        };
      }
      if (cleanSecondary === cleanPrimary) {
        return {
          ok: false,
          error: `IMEI 2 "${cleanSecondary}" cannot match IMEI 1.`,
          serialNumber: cleanPrimary,
          imei2: cleanSecondary,
          srNo: cleanSrNo,
        };
      }
    }
    if (!cleanSrNo) {
      return {
        ok: false,
        error: 'SR No. is required for IMEI-tracked mobile units.',
        serialNumber: cleanPrimary,
        imei2: cleanSecondary,
        srNo: cleanSrNo,
      };
    }
    if (cleanSrNo) {
      if (cleanSrNo.length < 3 || cleanSrNo.length > 64) {
        return {
          ok: false,
          error: `Invalid SR No. "${cleanSrNo}": must be 3 to 64 characters.`,
          serialNumber: cleanPrimary,
          imei2: cleanSecondary,
          srNo: cleanSrNo,
        };
      }
      if (cleanSrNo === cleanPrimary || (cleanSecondary && cleanSrNo === cleanSecondary)) {
        return {
          ok: false,
          error: `SR No. "${cleanSrNo}" cannot match IMEI 1 or IMEI 2.`,
          serialNumber: cleanPrimary,
          imei2: cleanSecondary,
          srNo: cleanSrNo,
        };
      }
    }
  } else if (type === 'dual_serial') {
    if (cleanPrimary.length < 3 || cleanPrimary.length > 64) {
      return {
        ok: false,
        error: `Invalid Indoor serial number "${cleanPrimary}": must be 3 to 64 characters.`,
        serialNumber: cleanPrimary,
        imei2: cleanSecondary,
        srNo: '',
      };
    }
    if (cleanSecondary) {
      if (cleanSecondary.length < 3 || cleanSecondary.length > 64) {
        return {
          ok: false,
          error: `Invalid Outdoor serial number "${cleanSecondary}": must be 3 to 64 characters.`,
          serialNumber: cleanPrimary,
          imei2: cleanSecondary,
          srNo: '',
        };
      }
      if (cleanSecondary === cleanPrimary) {
        return {
          ok: false,
          error: `Outdoor serial number "${cleanSecondary}" cannot match Indoor serial number.`,
          serialNumber: cleanPrimary,
          imei2: cleanSecondary,
          srNo: '',
        };
      }
    }
  } else if (cleanPrimary.length < 3 || cleanPrimary.length > 64) {
    return {
      ok: false,
      error: `Invalid serial number "${cleanPrimary}": must be 3 to 64 characters.`,
      serialNumber: cleanPrimary,
      imei2: '',
      srNo: '',
    };
  }

  return {
    ok: true,
    serialNumber: cleanPrimary,
    imei2: type === 'imei' || type === 'dual_serial' ? cleanSecondary : '',
    srNo: type === 'imei' ? cleanSrNo : '',
  };
}

export function parseBulkIdentifierInput(
  rawText: string = '',
  trackingType: string = 'imei'
): {
  entries: ParsedIdentifierEntry[];
  validEntries: ParsedIdentifierEntry[];
  invalidEntries: ParsedIdentifierEntry[];
  duplicates: string[];
} {
  const type = normalizeTrackingType(trackingType);
  const text = String(rawText || '');
  const lines = text.split(/\r?\n/);

  const rawTokens: Array<{ lineNumber: number; primary: string; secondary: string; srNo: string }> = [];
  lines.forEach((line, lineIdx) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    if (trimmed.includes('\t') || trimmed.includes('|') || trimmed.includes('/')) {
      const parts = trimmed.split(/[\t|/]+/).map((p) => p.trim()).filter(Boolean);
      if (parts.length > 0) {
        if (type === 'imei') {
          let primary = parts[0];
          let secondary = '';
          let srNo = '';
          const firstIs15Digits = /^\d{15}$/.test(normalizeIdentifier(parts[0], 'imei'));
          const firstDigitsOnly = /^\d+$/.test(normalizeIdentifier(parts[0], 'imei'));
          if (parts.length >= 3) {
            // Deterministic by first column: a 15-digit first value is IMEI 1,
            // otherwise the line is SR No. | IMEI 1 | IMEI 2.
            if (firstIs15Digits) {
              primary = parts[0];
              secondary = parts[1] || '';
              srNo = parts[2] || '';
            } else {
              srNo = parts[0];
              primary = parts[1] || '';
              secondary = parts[2] || '';
            }
          } else if (parts.length === 2) {
            // Non-numeric first value = SR No.; all-digit first value = IMEI 1.
            if (!firstDigitsOnly) {
              srNo = parts[0];
              primary = parts[1] || '';
            } else {
              primary = parts[0];
              secondary = parts[1] || '';
            }
          }
          rawTokens.push({
            lineNumber: lineIdx + 1,
            primary,
            secondary,
            srNo,
          });
        } else if (type === 'dual_serial') {
          rawTokens.push({
            lineNumber: lineIdx + 1,
            primary: parts[0],
            secondary: parts[1] || '',
            srNo: '',
          });
        } else {
          rawTokens.push({
            lineNumber: lineIdx + 1,
            primary: parts[0],
            secondary: '',
            srNo: '',
          });
        }
      }
      return;
    }
    const commaParts = trimmed.split(',').map((p) => p.trim()).filter(Boolean);
    commaParts.forEach((part) => {
      if (type === 'imei') {
        // A lone non-numeric value is an SR No.; all-digit values are IMEI 1.
        const digitsOnly = /^\d+$/.test(normalizeIdentifier(part, 'imei'));
        rawTokens.push({
          lineNumber: lineIdx + 1,
          primary: digitsOnly ? part : '',
          secondary: '',
          srNo: digitsOnly ? '' : part,
        });
        return;
      }
      rawTokens.push({
        lineNumber: lineIdx + 1,
        primary: part,
        secondary: '',
        srNo: '',
      });
    });
  });

  const seen = new Set<string>();
  const entries: ParsedIdentifierEntry[] = [];
  const validEntries: ParsedIdentifierEntry[] = [];
  const invalidEntries: ParsedIdentifierEntry[] = [];
  const duplicates: string[] = [];

  for (const token of rawTokens) {
    const check = validateUnitIdentifiers({
      trackingType: type,
      serialNumber: token.primary,
      imei2: token.secondary,
      srNo: token.srNo,
    });

    const isDupPrimary = Boolean(check.serialNumber && seen.has(check.serialNumber));
    const isDupSecondary = Boolean(check.imei2 && seen.has(check.imei2));
    const isDupSrNo = Boolean(check.srNo && seen.has(check.srNo));

    let error = check.error || '';
    if (!error && isDupPrimary) {
      const dupLabel = type === 'imei' ? 'IMEI' : (type === 'dual_serial' ? 'Indoor Serial' : 'Serial');
      error = `Duplicate ${dupLabel} "${check.serialNumber}"`;
      duplicates.push(check.serialNumber);
    } else if (!error && isDupSecondary) {
      const dupLabel = type === 'dual_serial' ? 'Outdoor Serial' : 'IMEI 2';
      error = `Duplicate ${dupLabel} "${check.imei2}"`;
      duplicates.push(check.imei2);
    } else if (!error && isDupSrNo) {
      error = `Duplicate SR No. "${check.srNo}"`;
      duplicates.push(check.srNo);
    }

    if (check.serialNumber) seen.add(check.serialNumber);
    if (check.imei2) seen.add(check.imei2);
    if (check.srNo) seen.add(check.srNo);

    const entry: ParsedIdentifierEntry = {
      lineNumber: token.lineNumber,
      serialNumber: check.serialNumber,
      imei2: check.imei2,
      srNo: check.srNo,
      valid: !error,
      error,
    };
    entries.push(entry);
    if (entry.valid) {
      validEntries.push(entry);
    } else {
      invalidEntries.push(entry);
    }
  }

  return {
    entries,
    validEntries,
    invalidEntries,
    duplicates: Array.from(new Set(duplicates)),
  };
}

export function buildCanonicalOptionKey(optionsMap: Record<string, string> = {}): string {
  if (!optionsMap || typeof optionsMap !== 'object') return '';
  return Object.entries(optionsMap)
    .map(([k, v]) => [String(k || '').trim().toLowerCase(), String(v || '').trim().toLowerCase()])
    .filter(([k, v]) => k && v)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([k, v]) => `${k}=${v}`)
    .join('||');
}

function defaultComputeFinalPrice(orig: string | number, disc: string | number): string {
  const original = parseFloat(String(orig));
  const discountVal = parseFloat(String(disc));
  if (Number.isNaN(original) || original <= 0) return '';
  if (Number.isNaN(discountVal) || discountVal <= 0) return original.toString();
  const final = original - (original * discountVal) / 100;
  return Math.max(0, Math.round(final * 100) / 100).toString();
}

export interface VariantDraftShape {
  id: string;
  title: string;
  options: Record<string, string>;
  optionKey?: string;
  barcode: string;
  sku?: string;
  originalPrice: number | string;
  discount: number | string;
  discountType?: string;
  sellingPrice: number | string;
  stock: number | string;
  trackQuantity?: boolean;
  costPrice?: number;
  warrantyMonths?: number;
  isActive?: boolean;
}

export function mergeGeneratedVariants(
  optionsList: ProductOption[] = [],
  prevVariants: VariantDraftShape[] = [],
  excludedVariantKeys: string[] = [],
  defaults: {
    originalPrice?: string | number;
    sellingPrice?: string | number;
    discount?: string | number;
    costPrice?: number;
    stock?: string | number;
    warrantyMonths?: number;
    calculateFinalPrice?: (orig: string | number, disc: string | number) => string;
    generateBarcode?: () => string;
  } = {}
): VariantDraftShape[] {
  const validOptions = (optionsList || []).filter(
    (opt) => opt?.name?.trim() && Array.isArray(opt.choices) && opt.choices.length > 0
  );
  if (validOptions.length === 0) return [];

  let combinations: Array<Record<string, string>> = [{}];
  for (const opt of validOptions) {
    const optName = opt.name.trim();
    const nextComb: Array<Record<string, string>> = [];
    for (const existing of combinations) {
      for (const choice of opt.choices) {
        const cleanChoice = String(choice ?? '').trim();
        if (!cleanChoice) continue;
        nextComb.push({
          ...existing,
          [optName]: cleanChoice,
        });
      }
    }
    combinations = nextComb;
  }

  const excludedSet = new Set(
    (excludedVariantKeys || []).map((k) => String(k || '').trim()).filter(Boolean)
  );
  const prevByOptionKey = new Map<string, VariantDraftShape>();
  const prevByTitle = new Map<string, VariantDraftShape>();
  (prevVariants || []).forEach((v) => {
    const key = v.optionKey || buildCanonicalOptionKey(v.options);
    if (key && !prevByOptionKey.has(key)) prevByOptionKey.set(key, v);
    if (v.title && !prevByTitle.has(v.title)) prevByTitle.set(v.title, v);
  });

  const computeFinal =
    typeof defaults.calculateFinalPrice === 'function'
      ? defaults.calculateFinalPrice
      : defaultComputeFinalPrice;
  const makeBarcode =
    typeof defaults.generateBarcode === 'function'
      ? defaults.generateBarcode
      : () => `${Math.floor(1000000000000 + Math.random() * 9000000000000)}`;

  const regPrice = defaults.originalPrice ?? defaults.sellingPrice ?? '';
  const disc = defaults.discount ?? '';
  const finalPrice = computeFinal(regPrice, disc) || regPrice || '';
  const defaultStock = defaults.stock !== undefined ? String(defaults.stock) : '10';
  const defaultWarranty = Math.max(0, Number(defaults.warrantyMonths) || 0);

  const out: VariantDraftShape[] = [];
  combinations.forEach((comb, idx) => {
    const optionKey = buildCanonicalOptionKey(comb);
    if (optionKey && excludedSet.has(optionKey)) return;

    const title = Object.values(comb).join(' / ');
    const existing = (optionKey && prevByOptionKey.get(optionKey)) || prevByTitle.get(title);
    if (existing) {
      out.push({
        ...existing,
        title,
        options: comb,
        optionKey,
        isActive: existing.isActive !== false,
        warrantyMonths:
          existing.warrantyMonths !== undefined ? existing.warrantyMonths : defaultWarranty,
      });
      return;
    }

    out.push({
      id: `var_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
      title,
      options: comb,
      optionKey,
      barcode: makeBarcode(),
      sku: '',
      originalPrice: regPrice,
      discount: disc,
      discountType: 'percent',
      sellingPrice: finalPrice,
      stock: defaultStock,
      trackQuantity: true,
      costPrice: defaults.costPrice || 0,
      warrantyMonths: defaultWarranty,
      isActive: true,
    });
  });

  return out;
}

export function computeWarrantyEndDate(
  startDate?: string | Date | null,
  warrantyMonths: number = 0
): Date | null {
  const months = Math.max(0, Math.floor(Number(warrantyMonths) || 0));
  if (months <= 0 || !startDate) return null;
  const base = new Date(startDate);
  if (Number.isNaN(base.getTime())) return null;
  const end = new Date(base);
  const origDay = end.getDate();
  end.setMonth(end.getMonth() + months);
  if (end.getDate() < origDay) {
    end.setDate(0);
  }
  return end;
}

export function formatWarrantyLabel(months: number = 0): string {
  const m = Math.max(0, Math.floor(Number(months) || 0));
  if (m <= 0) return '';
  if (m % 12 === 0) {
    const yrs = m / 12;
    return `${yrs} ${yrs === 1 ? 'Year' : 'Years'}`;
  }
  return `${m} ${m === 1 ? 'Month' : 'Months'}`;
}

export function computeUnitTotalCost(unit: {
  purchaseCost?: number;
  repairCostTotal?: number;
  costs?: Array<{ amount?: number }>;
} = {}): { purchaseCost: number; repairCostTotal: number; totalCost: number } {
  const base = Math.max(0, Number(unit?.purchaseCost) || 0);
  const repairs = Array.isArray(unit?.costs)
    ? unit.costs.reduce((sum, c) => sum + Math.max(0, Number(c?.amount) || 0), 0)
    : Math.max(0, Number(unit?.repairCostTotal) || 0);
  return {
    purchaseCost: round2(base),
    repairCostTotal: round2(repairs),
    totalCost: round2(base + repairs),
  };
}

export function formatUnitPrintLines(
  unitSnapshots: Array<{
    serialNumber?: string;
    imei2?: string;
    srNo?: string;
    condition?: string;
    grade?: string;
    warrantyMonths?: number;
  }> = [],
  trackingType: string = 'none'
): string {
  if (!Array.isArray(unitSnapshots) || unitSnapshots.length === 0) return '';
  const type = normalizeTrackingType(trackingType);
  const prefix = type === 'imei' ? 'IMEI' : (type === 'dual_serial' ? 'AC S/N' : 'S/N');
  const parts = unitSnapshots
    .map((u) => {
      const primary = String(u?.serialNumber || '').trim();
      if (!primary) return '';
      const condTag =
        u?.condition === 'used' ? ` [Used${u?.grade ? ` ${u.grade}` : ''}]` : '';
      const warLabel = formatWarrantyLabel(u?.warrantyMonths);
      const warTag = warLabel ? ` (${warLabel} Warranty)` : '';
      if (type === 'dual_serial') {
        const outdoor = u?.imei2 ? ` / Outdoor: ${String(u.imei2).trim()}` : '';
        return `Indoor: ${primary}${outdoor}${condTag}${warTag}`;
      }
      const secondary = u?.imei2 ? ` / ${String(u.imei2).trim()}` : '';
      const srTag = u?.srNo ? ` (SR: ${String(u.srNo).trim()})` : '';
      return `${primary}${secondary}${srTag}${condTag}${warTag}`;
    })
    .filter(Boolean);
  if (parts.length === 0) return '';
  return `${prefix}: ${parts.join(', ')}`;
}

export interface VariantStockEntry {
  id: string;
  title: string;
  stock: number;
  trackQuantity: boolean;
  isActive: boolean;
  isOutOfStock: boolean;
  isLowStock: boolean;
}

export function resolveVariantDisplayTitle(variant?: Partial<ProductVariant> | null): string {
  if (!variant || typeof variant !== 'object') return 'Variant';
  const title = String(variant.title || '').trim();
  if (title) return title;
  if (variant.options && typeof variant.options === 'object') {
    const joined = Object.values(variant.options)
      .map((val) => String(val ?? '').trim())
      .filter(Boolean)
      .join(' / ');
    if (joined) return joined;
  }
  return String(variant.sku || variant.barcode || 'Variant').trim() || 'Variant';
}

export function getProductVariantStockEntries(
  product?: Partial<Product> | null
): VariantStockEntry[] {
  if (!product?.hasVariants || !Array.isArray(product?.variants) || product.variants.length === 0) {
    return [];
  }
  const parentTracked = isStockTrackedProduct(product);
  const rawMin = product.minStockAlert;
  const lowThreshold =
    rawMin !== undefined && rawMin !== null && !Number.isNaN(Number(rawMin))
      ? Number(rawMin)
      : 10;

  return product.variants.map((v, idx) => {
    const trackQuantity = parentTracked && v?.trackQuantity !== false;
    const rawStock = Number(v?.stock);
    const stock = Number.isFinite(rawStock) ? rawStock : 0;
    const isActive = v?.isActive !== false;
    return {
      id: String(v?.id || idx),
      title: resolveVariantDisplayTitle(v),
      stock,
      trackQuantity,
      isActive,
      isOutOfStock: trackQuantity && stock <= 0,
      isLowStock: trackQuantity && stock > 0 && stock <= lowThreshold,
    };
  });
}

export function formatVariantStockSummary(
  product?: Partial<Product> | null,
  {
    maxItems = Infinity,
    separator = ' • ',
    includeUntracked = true,
  }: { maxItems?: number; separator?: string; includeUntracked?: boolean } = {}
): string {
  const entries = getProductVariantStockEntries(product);
  if (entries.length === 0) return '';
  const visible = Number.isFinite(maxItems) ? entries.slice(0, Math.max(0, maxItems)) : entries;
  const parts = visible
    .filter((entry) => includeUntracked || entry.trackQuantity)
    .map((entry) => `${entry.title}: ${entry.trackQuantity ? entry.stock : '-'}`);
  if (Number.isFinite(maxItems) && entries.length > visible.length) {
    parts.push(`+${entries.length - visible.length}`);
  }
  return parts.join(separator);
}
