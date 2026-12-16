export type ProductType = 'physical' | 'service' | 'license' | 'digital';

export declare const PRODUCT_TYPES: ProductType[];
export declare const NON_STOCK_PRODUCT_TYPES: ProductType[];

export interface ProductTypeMeta {
  value: ProductType;
  label: string;
  shortLabel: string;
  maintainsStock: boolean;
  defaultHsn: string;
  defaultUnit: string;
  description: string;
}

export declare const PRODUCT_TYPE_META: Record<ProductType, ProductTypeMeta>;
export declare const PRODUCT_TYPE_OPTIONS: ProductTypeMeta[];
export declare const PRODUCT_UNIT_OPTIONS: string[];

export declare function normalizeProductType(raw?: string | null): ProductType;
export declare function productTypeRequiresStock(productType?: string | null): boolean;
export declare function isStockTrackedProduct(
  product?: { productType?: string | null; trackQuantity?: boolean } | null
): boolean;
export declare function getProductTypeMeta(productType?: string | null): ProductTypeMeta;
export declare function getProductTypeLabel(productType?: string | null): string;
export declare function getProductTypeShortLabel(productType?: string | null): string;
