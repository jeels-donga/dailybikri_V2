import assert from 'node:assert/strict';
import test from 'node:test';

import {
  REQUEST_TIMEOUT_MS,
  apiClient,
  getApiData,
  subscribeApiLoading,
  subscribeSubscriptionGuard
} from '../src/utils/apiClient.js';
import { EMPTY_RESPONSE_MESSAGE } from '../src/utils/apiResponse.js';
import { parseJsonResponse } from '../src/utils/authClient.js';
import { fetchAllPages } from '../src/utils/fetchAllPages.js';
import { clearSharedFetchCache, fetchSharedJson } from '../src/utils/sharedFetch.js';

test('apiClient tracks loading for non-silent /api requests, skips silent ones, and fires subscription guard', async (t) => {
  const loadingEvents = [];
  const guardEvents = [];
  const unsubLoading = subscribeApiLoading((delta) => loadingEvents.push(delta));
  const unsubGuard = subscribeSubscriptionGuard((payload) => guardEvents.push(payload));

  const prevAdapter = apiClient.defaults.adapter;
  t.after(() => {
    apiClient.defaults.adapter = prevAdapter;
    unsubLoading();
    unsubGuard();
  });

  apiClient.defaults.adapter = async (config) => {
    if (config.url === '/api/products') {
      return {
        status: 200,
        statusText: 'OK',
        headers: { 'content-type': 'application/json' },
        data: JSON.stringify({ success: true, products: [{ id: 'p1' }] }),
        config
      };
    }
    if (config.url === '/api/invoices') {
      return {
        status: 402,
        statusText: 'Payment Required',
        headers: { 'content-type': 'application/json' },
        data: {
          success: false,
          code: 'SUBSCRIPTION_EXPIRED',
          message: 'Trial expired',
          requiredPlan: 'base'
        },
        config
      };
    }
    if (config.url === '/api/empty-error') {
      return {
        status: 502,
        statusText: 'Bad Gateway',
        headers: { 'content-type': 'application/json' },
        data: '',
        config
      };
    }
    if (config.url === '/api/html-404') {
      return {
        status: 404,
        statusText: 'Not Found',
        headers: { 'content-type': 'text/html' },
        data: '<html>Not Found</html>',
        config
      };
    }
    if (config.url === '/api/timeout') {
      const err = new Error('timeout');
      err.code = 'ETIMEDOUT';
      err.config = config;
      throw err;
    }
    throw new Error(`Unexpected URL: ${config.url}`);
  };

  const okRes = await apiClient.get('/api/products');
  assert.equal(okRes.ok, true);
  assert.equal(okRes.status, 200);
  assert.deepEqual(getApiData(okRes), { success: true, products: [{ id: 'p1' }] });
  assert.deepEqual(loadingEvents, [1, -1]);

  const silentRes = await apiClient.post('/api/invoices', { total: 100 }, { silent: true });
  assert.equal(silentRes.ok, false);
  assert.equal(silentRes.status, 402);
  assert.deepEqual(loadingEvents, [1, -1]);
  assert.equal(guardEvents.length, 1);
  assert.equal(guardEvents[0].code, 'SUBSCRIPTION_EXPIRED');

  const emptyRes = await apiClient.get('/api/empty-error');
  assert.deepEqual(getApiData(emptyRes), { success: false, message: EMPTY_RESPONSE_MESSAGE });
  await assert.rejects(() => parseJsonResponse(emptyRes), /empty response/i);

  const htmlRes = await apiClient.get('/api/html-404');
  assert.deepEqual(getApiData(htmlRes), {});
  await assert.rejects(() => parseJsonResponse(htmlRes), /route not found \(404\)/i);

  await assert.rejects(
    () => apiClient.get('/api/timeout'),
    new RegExp(`Request timed out after ${REQUEST_TIMEOUT_MS / 1000} seconds`)
  );
  // Loading counter must still balance back to 0 even when adapter throws.
  assert.equal(
    loadingEvents.reduce((sum, delta) => sum + delta, 0),
    0
  );
});

test('sharedFetch and fetchAllPages work end-to-end over apiClient', async (t) => {
  clearSharedFetchCache();
  const prevAdapter = apiClient.defaults.adapter;
  t.after(() => {
    clearSharedFetchCache();
    apiClient.defaults.adapter = prevAdapter;
  });

  let sharedCalls = 0;
  apiClient.defaults.adapter = async (config) => {
    if (config.url === '/api/subscription') {
      sharedCalls += 1;
      return {
        status: 200,
        statusText: 'OK',
        headers: { 'content-type': 'application/json' },
        data: { success: true, subscription: { tier: 'standard' } },
        config
      };
    }
    if (String(config.url).startsWith('/api/attachments')) {
      const hasCursor = String(config.url).includes('cursor=page2');
      return {
        status: 200,
        statusText: 'OK',
        headers: { 'content-type': 'application/json' },
        data: hasCursor
          ? { success: true, attachments: [{ id: 'a2' }], pagination: { hasMore: false, nextCursor: null } }
          : { success: true, attachments: [{ id: 'a1' }], pagination: { hasMore: true, nextCursor: 'page2' } },
        config
      };
    }
    throw new Error(`Unexpected URL: ${config.url}`);
  };

  const first = await fetchSharedJson('/api/subscription', { headers: { Authorization: 'Bearer tok' } });
  const second = await fetchSharedJson('/api/subscription', { headers: { Authorization: 'Bearer tok' } });
  assert.equal(first.ok, true);
  assert.equal(first.fromCache, false);
  assert.equal(second.fromCache, true);
  assert.equal(sharedCalls, 1);

  const paged = await fetchAllPages('/api/attachments?parentType=PURCHASE&parentId=p1', 'attachments', {
    headers: { Authorization: 'Bearer tok' }
  });
  assert.equal(paged.ok, true);
  assert.deepEqual(paged.data.attachments, [{ id: 'a1' }, { id: 'a2' }]);
});
