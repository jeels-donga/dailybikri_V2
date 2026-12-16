import axios from 'axios';
import { EMPTY_RESPONSE_MESSAGE } from './apiResponse.js';

export const REQUEST_TIMEOUT_MS = 20000;

const loadingListeners = new Set();
const subscriptionGuardListeners = new Set();

export function subscribeApiLoading(listener) {
  loadingListeners.add(listener);
  return () => {
    loadingListeners.delete(listener);
  };
}

function notifyLoading(delta) {
  loadingListeners.forEach((fn) => fn(delta));
}

export function subscribeSubscriptionGuard(listener) {
  subscriptionGuardListeners.add(listener);
  return () => {
    subscriptionGuardListeners.delete(listener);
  };
}

function notifySubscriptionGuard(payload) {
  subscriptionGuardListeners.forEach((fn) => fn(payload));
}

export function isApiUrl(url = '') {
  const reqUrl = String(url || '');
  if (!reqUrl) return false;
  if (reqUrl.startsWith('/api/') || reqUrl === '/api' || reqUrl.startsWith('api/')) {
    return true;
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return reqUrl.startsWith(`${window.location.origin}/api/`);
  }
  return reqUrl.includes('/api/');
}

export function getResponseHeader(headers, name) {
  if (!headers || !name) return '';
  if (typeof headers.get === 'function') {
    const val = headers.get(name);
    return val !== undefined && val !== null ? String(val) : '';
  }
  const lower = name.toLowerCase();
  const val = headers[lower] ?? headers[name];
  if (Array.isArray(val)) return val.join(', ');
  return val !== undefined && val !== null ? String(val) : '';
}

export function getApiData(res) {
  return res?.data && typeof res.data === 'object' ? res.data : {};
}

function finishLoading(config) {
  if (config?._trackLoading && !config._loadingFinished) {
    config._loadingFinished = true;
    notifyLoading(-1);
  }
}

const TIMEOUT_MESSAGE = `Request timed out after ${REQUEST_TIMEOUT_MS / 1000} seconds. Check your network and try again.`;

export const apiClient = axios.create({
  timeout: REQUEST_TIMEOUT_MS,
  timeoutErrorMessage: TIMEOUT_MESSAGE,
  transitional: { clarifyTimeoutError: true },
  validateStatus: () => true,
  headers: {
    Accept: 'application/json'
  }
});

apiClient.interceptors.request.use((config) => {
  if (!config.silent && isApiUrl(config.url)) {
    config._trackLoading = true;
    config._loadingFinished = false;
    notifyLoading(1);
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => {
    finishLoading(response.config);
    response.ok = response.status >= 200 && response.status < 300;

    const contentType = getResponseHeader(response.headers, 'content-type');
    const isJsonHeader = contentType.includes('application/json');
    response._isJson = isJsonHeader;

    if (isJsonHeader) {
      if (typeof response.data === 'string') {
        const trimmed = response.data.trim();
        if (!trimmed) {
          response._jsonParseFailed = response.status !== 204;
          response.data =
            response.status === 204 ? {} : { success: false, message: EMPTY_RESPONSE_MESSAGE };
        } else {
          try {
            response.data = JSON.parse(trimmed);
          } catch {
            response._jsonParseFailed = true;
            response.data = { success: false, message: EMPTY_RESPONSE_MESSAGE };
          }
        }
      } else if (response.data == null) {
        response._jsonParseFailed = response.status !== 204;
        response.data =
          response.status === 204 ? {} : { success: false, message: EMPTY_RESPONSE_MESSAGE };
      }
    }

    if (
      isApiUrl(response.config?.url) &&
      (response.status === 402 || response.status === 403) &&
      response.data &&
      typeof response.data === 'object' &&
      (response.data.code === 'SUBSCRIPTION_EXPIRED' ||
        response.data.code === 'PLAN_UPGRADE_REQUIRED' ||
        response.data.code === 'STAFF_LIMIT_REACHED')
    ) {
      notifySubscriptionGuard(response.data);
    }

    return response;
  },
  (error) => {
    finishLoading(error?.config);
    if (
      error?.code === 'ETIMEDOUT' ||
      error?.code === 'ECONNABORTED' ||
      error?.name === 'TimeoutError'
    ) {
      return Promise.reject(new Error(TIMEOUT_MESSAGE));
    }
    return Promise.reject(error);
  }
);
