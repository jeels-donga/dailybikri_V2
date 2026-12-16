const CACHE_KEY_PREFIX = 'dailybikri:v1';
const UPSTASH_TIMEOUT_MS = 1500;

function getUpstashConfig() {
  const url = String(process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const token = String(process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (!url || !token) return null;
  return { url, token };
}

export function isCacheConfigured() {
  return Boolean(getUpstashConfig());
}

function normalizeStoreUserId(value) {
  if (!value) return '';
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim();
  if (typeof value.toString === 'function') return String(value).trim();
  return '';
}

export function getCacheUserIdFromQuery(query) {
  const filter = typeof query?.getQuery === 'function' ? query.getQuery() : (query || {});
  const raw = filter?.userId;
  if (raw && typeof raw === 'object' && '$in' in raw) return raw.$in;
  return raw;
}

export function storeCacheKey(storeUserId, namespace, suffix = '') {
  const uid = normalizeStoreUserId(storeUserId);
  if (!uid) throw new Error('A store user id is required for a store cache key');
  const cleanNamespace = String(namespace || '').trim();
  if (!cleanNamespace) throw new Error('A cache namespace is required');
  const base = `${CACHE_KEY_PREFIX}:store:${encodeURIComponent(uid)}:${cleanNamespace}`;
  return suffix ? `${base}:${encodeURIComponent(String(suffix))}` : base;
}

async function runRedisCommand(command) {
  const config = getUpstashConfig();
  if (!config) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTASH_TIMEOUT_MS);
  try {
    const response = await fetch(config.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(command),
      signal: controller.signal
    });
    if (!response.ok) return null;
    const payload = await response.json();
    return payload?.result ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function cacheGet(key) {
  if (!key || !isCacheConfigured()) return null;
  const raw = await runRedisCommand(['GET', key]);
  if (raw === null || raw === undefined) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function cacheSet(key, value, ttlSeconds) {
  if (!key || value === undefined || value === null) return false;
  const ttl = Math.floor(Number(ttlSeconds) || 0);
  if (!isCacheConfigured() || ttl <= 0) return false;

  try {
    const serialized = JSON.stringify(value);
    const result = await runRedisCommand(['SET', key, serialized, 'EX', ttl]);
    return result === 'OK';
  } catch {
    return false;
  }
}

export async function cacheDelete(keys = []) {
  if (!isCacheConfigured()) return false;
  const uniqueKeys = Array.from(new Set((Array.isArray(keys) ? keys : [keys]).filter(Boolean)));
  if (uniqueKeys.length === 0) return false;
  const result = await runRedisCommand(['DEL', ...uniqueKeys]);
  return result !== null;
}

export async function invalidateStoreCache(storeUserIds, namespaces = []) {
  if (!isCacheConfigured()) return false;
  const ids = (Array.isArray(storeUserIds) ? storeUserIds : [storeUserIds])
    .map(normalizeStoreUserId)
    .filter(Boolean);
  const cleanNamespaces = (Array.isArray(namespaces) ? namespaces : [namespaces])
    .map((ns) => String(ns || '').trim())
    .filter(Boolean);
  if (ids.length === 0 || cleanNamespaces.length === 0) return false;

  const keys = [];
  for (const uid of Array.from(new Set(ids))) {
    for (const namespace of Array.from(new Set(cleanNamespaces))) {
      keys.push(storeCacheKey(uid, namespace));
    }
  }
  return cacheDelete(keys);
}

export async function getCachedStoreValue(storeUserId, namespace) {
  const key = storeCacheKey(storeUserId, namespace);
  return cacheGet(key);
}

export async function setCachedStoreValue(storeUserId, namespace, value, ttlSeconds) {
  const key = storeCacheKey(storeUserId, namespace);
  return cacheSet(key, value, ttlSeconds);
}
