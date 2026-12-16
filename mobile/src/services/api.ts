import axios, { type AxiosInstance, type AxiosRequestConfig, type GenericAbortSignal } from 'axios';
import {
  getAuthToken,
  getDefaultApiBaseUrl,
  getStoredServerUrl,
  normalizeBaseUrl,
} from './storage';

import type { StoreSubscription } from '../utils/subscriptionPlans';

type LoadingListener = (delta: 1 | -1) => void;
const loadingListeners = new Set<LoadingListener>();

export interface SubscriptionGuardEvent {
  code: 'SUBSCRIPTION_EXPIRED' | 'PLAN_UPGRADE_REQUIRED' | 'STAFF_LIMIT_REACHED';
  message: string;
  requiredPlan?: string;
  subscription?: StoreSubscription;
}

type SubscriptionGuardListener = (event: SubscriptionGuardEvent) => void;
const subscriptionGuardListeners = new Set<SubscriptionGuardListener>();

export function subscribeSubscriptionGuard(listener: SubscriptionGuardListener): () => void {
  subscriptionGuardListeners.add(listener);
  return () => {
    subscriptionGuardListeners.delete(listener);
  };
}

function notifySubscriptionGuard(event: SubscriptionGuardEvent) {
  subscriptionGuardListeners.forEach((fn) => fn(event));
}

export function subscribeLoading(listener: LoadingListener): () => void {
  loadingListeners.add(listener);
  return () => {
    loadingListeners.delete(listener);
  };
}

function notifyLoading(delta: 1 | -1) {
  loadingListeners.forEach((fn) => fn(delta));
}

let cachedBaseUrl = '';

export async function initApiBaseUrl(): Promise<string> {
  const stored = await getStoredServerUrl();
  cachedBaseUrl = stored || getDefaultApiBaseUrl();
  return cachedBaseUrl;
}

export function getApiBaseUrl(): string {
  return cachedBaseUrl || getDefaultApiBaseUrl();
}

export const apiClient: AxiosInstance = axios.create({
  transitional: { clarifyTimeoutError: true },
  validateStatus: () => true,
});

export interface ApiFetchOptions extends RequestInit {
  token?: string;
  silent?: boolean;
  timeoutMs?: number;
}

type ApiResult<T> = { res: Response; data: T };

// GET requests that are still running, so identical calls share one request.
const inFlight = new Map<string, Promise<ApiResult<any>>>();

export async function apiFetch<T = Record<string, unknown>>(
  path: string,
  options: ApiFetchOptions = {}
): Promise<{ res: Response; data: T }> {
  const { token, silent, timeoutMs = 15000, headers, ...rest } = options;
  const base = normalizeBaseUrl(getApiBaseUrl()) || getDefaultApiBaseUrl();
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${base}${cleanPath}`;

  const authToken = token || (await getAuthToken());
  const finalHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(headers as Record<string, string>),
  };
  if (authToken && !finalHeaders.Authorization && !finalHeaders.authorization) {
    finalHeaders.Authorization = `Bearer ${authToken}`;
  }

  const method = (rest.method || 'GET').toString().toUpperCase();
  const authorization = finalHeaders.Authorization || finalHeaders.authorization || '';
  const canShare = method === 'GET' && !rest.body && !rest.signal;
  const key = `${method}:${url}:${authorization}`;

  const pending = canShare ? inFlight.get(key) : undefined;
  if (pending) {
    if (!silent) notifyLoading(1);
    try {
      return (await pending) as ApiResult<T>;
    } finally {
      if (!silent) notifyLoading(-1);
    }
  }

  const callerSignal = rest.signal as AbortSignal | undefined;

  if (!silent) notifyLoading(1);

  const task: Promise<ApiResult<T>> = (async () => {
    try {
      const requestConfig: AxiosRequestConfig = {
        url,
        method,
        headers: finalHeaders,
        timeout: timeoutMs,
        ...(rest.body !== undefined ? { data: rest.body } : {}),
        ...(typeof rest.body === 'string' ? { transformRequest: [(d) => d] } : {}),
        ...(callerSignal ? { signal: callerSignal as unknown as GenericAbortSignal } : {}),
      };

      const axiosRes = await apiClient.request(requestConfig);
      const rawHeaders = axiosRes.headers as Record<string, unknown> & {
        get?: (name: string) => unknown;
      };
      const contentType = String(
        typeof rawHeaders?.get === 'function'
          ? rawHeaders.get('content-type') || ''
          : rawHeaders?.['content-type'] || ''
      );

      if (contentType.includes('application/json')) {
        const parsedData =
          typeof axiosRes.data === 'string'
            ? axiosRes.data.trim()
              ? JSON.parse(axiosRes.data)
              : {}
            : axiosRes.data ?? {};
        const data = parsedData as T & {
          code?: string;
          message?: string;
          requiredPlan?: string;
          subscription?: StoreSubscription;
        };
        if (
          (axiosRes.status === 402 || axiosRes.status === 403) &&
          (data?.code === 'SUBSCRIPTION_EXPIRED' ||
            data?.code === 'PLAN_UPGRADE_REQUIRED' ||
            data?.code === 'STAFF_LIMIT_REACHED')
        ) {
          notifySubscriptionGuard({
            code: data.code,
            message: data.message || 'Please upgrade your subscription plan to continue.',
            requiredPlan: data.requiredPlan,
            subscription: data.subscription,
          });
        }
        const res = {
          ok: axiosRes.status >= 200 && axiosRes.status < 300,
          status: axiosRes.status,
          statusText: axiosRes.statusText || '',
          headers: {
            get(name: string) {
              if (typeof rawHeaders?.get === 'function') {
                const val = rawHeaders.get(name);
                return val !== undefined && val !== null ? String(val) : null;
              }
              const val = rawHeaders?.[name.toLowerCase()];
              if (Array.isArray(val)) return val.join(', ');
              return val !== undefined && val !== null ? String(val) : null;
            },
          } as Headers,
          url,
          json: async () => data,
          text: async () =>
            typeof axiosRes.data === 'string' ? axiosRes.data : JSON.stringify(data ?? ''),
        } as unknown as Response;
        return { res, data };
      }

      const text =
        typeof axiosRes.data === 'string' ? axiosRes.data : JSON.stringify(axiosRes.data ?? '');
      throw new Error(
        axiosRes.status === 404
          ? `API route not found (404) at ${base}. Verify your Backend Server URL.`
          : `Server returned status ${axiosRes.status}: ${text.slice(0, 120)}`
      );
    } catch (err) {
      const errObj = err as { code?: string; name?: string };
      if (
        errObj?.code === 'ETIMEDOUT' ||
        errObj?.code === 'ECONNABORTED' ||
        errObj?.name === 'TimeoutError' ||
        (!callerSignal?.aborted && errObj?.name === 'AbortError')
      ) {
        throw new Error(`Request timed out connecting to ${base}. Check your server & network.`);
      }
      throw err;
    }
  })();

  if (canShare) {
    inFlight.set(key, task);
    // Remove the entry once it settles, whether it succeeded or failed.
    task.finally(() => inFlight.delete(key)).catch(() => {});
  }

  try {
    return await task;
  } finally {
    if (!silent) notifyLoading(-1);
  }
}
