export {
  isCacheConfigured,
  storeCacheKey,
  cacheGet,
  cacheSet,
  cacheDelete,
  invalidateStoreCache,
  getCachedStoreValue,
  setCachedStoreValue
} from '../../server/utils/cacheService.js';

export const PRODUCT_CACHE_NAMESPACES = ['products', 'dashboard'];
export const UNIT_CACHE_NAMESPACES = ['products', 'dashboard'];
export const INVOICE_CACHE_NAMESPACES = ['dashboard'];
export const CUSTOMER_CACHE_NAMESPACES = ['dashboard'];
export const SETTINGS_CACHE_NAMESPACES = ['settings'];
