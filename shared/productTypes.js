/**
 * Shared Product Type & Stock-Tracking Rules (Pure ESM, zero dependencies).
 * Physical products maintain inventory stock; Service, License, and Digital products do not.
 */

export const PRODUCT_TYPES = ['physical', 'service', 'license', 'digital'];
export const NON_STOCK_PRODUCT_TYPES = ['service', 'license', 'digital'];

export const PRODUCT_TYPE_META = {
  physical: {
    value: 'physical',
    label: 'Physical Product',
    shortLabel: 'Physical',
    maintainsStock: true,
    defaultHsn: '2106',
    defaultUnit: 'Pieces (pcs)',
    description: 'Maintains stock & alerts'
  },
  service: {
    value: 'service',
    label: 'Service',
    shortLabel: 'Service',
    maintainsStock: false,
    defaultHsn: '9983',
    defaultUnit: 'Service (srv)',
    description: 'No stock needed'
  },
  license: {
    value: 'license',
    label: 'License',
    shortLabel: 'License',
    maintainsStock: false,
    defaultHsn: '9973',
    defaultUnit: 'Licenses (lic)',
    description: 'No stock needed'
  },
  digital: {
    value: 'digital',
    label: 'Digital Product',
    shortLabel: 'Digital',
    maintainsStock: false,
    defaultHsn: '9983',
    defaultUnit: 'Pieces (pcs)',
    description: 'No stock needed'
  }
};

export const PRODUCT_TYPE_OPTIONS = PRODUCT_TYPES.map((type) => PRODUCT_TYPE_META[type]);

export const PRODUCT_UNIT_OPTIONS = [
  'Pieces (pcs)',
  'Packet (pkt)',
  'Kilograms (kg)',
  'Grams (g)',
  'Litres (l)',
  'Millilitres (ml)',
  'Box (box)',
  'Dozen (dz)',
  'Bottles (btl)',
  'Rolls (roll)',
  'Service (srv)',
  'Hours (hr)',
  'Days (day)',
  'Months (mo)',
  'Years (yr)',
  'Licenses (lic)',
  'Subscription (sub)',
  'Users (usr)'
];

export function normalizeProductType(raw) {
  const clean = String(raw || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (clean === 'service' || clean === 'services') return 'service';
  if (clean === 'license' || clean === 'licence' || clean === 'licenses' || clean === 'licences') return 'license';
  if (clean === 'digital' || clean === 'digital_product' || clean === 'digital_products') return 'digital';
  return 'physical';
}

export function isValidProductTypeInput(raw) {
  const clean = String(raw ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  return [
    'physical',
    'goods',
    'product',
    'service',
    'services',
    'license',
    'licence',
    'licenses',
    'licences',
    'digital',
    'digital_product',
    'digital_products'
  ].includes(clean);
}

export function productTypeRequiresStock(productType) {
  return normalizeProductType(productType) === 'physical';
}

export function isStockTrackedProduct(product) {
  if (!product || typeof product !== 'object') return false;
  if (!productTypeRequiresStock(product.productType)) return false;
  return product.trackQuantity !== false;
}

export function getProductTypeMeta(productType) {
  const normalized = normalizeProductType(productType);
  return PRODUCT_TYPE_META[normalized] || PRODUCT_TYPE_META.physical;
}

export function getProductTypeLabel(productType) {
  return getProductTypeMeta(productType).label;
}

export function getProductTypeShortLabel(productType) {
  return getProductTypeMeta(productType).shortLabel;
}
