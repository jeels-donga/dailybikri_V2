/**
 * Small shared GET data layer.
 * - Deduplicates in-flight requests for the same URL and auth token.
 * - Keeps a short-lived response cache (staleTime) shared by App and screens.
 */

import { apiClient, getApiData } from './apiClient.js';

const DEFAULT_STALE_MS = 15000;
const responseCache = new Map();
const inFlight = new Map();

function buildKey(url, headers) {
  const auth = headers?.Authorization || headers?.authorization || '';
  return `${auth}::${url}`;
}

export async function fetchSharedJson(url, { headers, force = false, staleMs = DEFAULT_STALE_MS } = {}) {
  const key = buildKey(url, headers);
  const now = Date.now();

  if (!force) {
    const cached = responseCache.get(key);
    if (cached && now - cached.at < cached.staleMs) {
      return { ok: cached.ok, status: cached.status, data: cached.data, fromCache: true };
    }
    const pending = inFlight.get(key);
    if (pending) return pending;
  }

  const request = apiClient
    .get(url, { headers })
    .then((res) => {
      const data = getApiData(res);
      if (res.ok) {
        responseCache.set(key, {
          at: Date.now(),
          staleMs,
          ok: res.ok,
          status: res.status,
          data
        });
      }
      return { ok: res.ok, status: res.status, data, fromCache: false };
    })
    .finally(() => {
      if (inFlight.get(key) === request) inFlight.delete(key);
    });

  inFlight.set(key, request);
  return request;
}

export function invalidateSharedFetch(urlPrefix) {
  for (const key of Array.from(responseCache.keys())) {
    if (key.endsWith(`::${urlPrefix}`) || key.includes(`::${urlPrefix}`)) {
      responseCache.delete(key);
    }
  }
}

export function clearSharedFetchCache() {
  responseCache.clear();
  inFlight.clear();
}
