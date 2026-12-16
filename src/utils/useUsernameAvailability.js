import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { apiClient, getApiData } from './apiClient.js';

const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 100;
const usernameCache = new Map();

const EMPTY_STATUS = { checking: false, available: null, message: '' };

function normalizeUsername(value) {
  return String(value || '').trim().toLowerCase();
}

export function getCachedUsernameStatus(value) {
  const clean = normalizeUsername(value);
  if (!clean) return null;
  const entry = usernameCache.get(clean);
  if (!entry) return null;
  if (Date.now() - entry.at >= CACHE_TTL_MS) {
    usernameCache.delete(clean);
    return null;
  }
  return entry.status;
}

function cacheUsernameStatus(clean, status) {
  usernameCache.set(clean, { at: Date.now(), status });
  if (usernameCache.size > MAX_CACHE_ENTRIES) {
    usernameCache.delete(usernameCache.keys().next().value);
  }
}

export function clearUsernameAvailabilityCache() {
  usernameCache.clear();
}

/**
 * Debounced username availability check.
 * - 300ms debounce
 * - minimum 2 characters (callers can pass 3 for username validation)
 * - AbortController cancels the previous request
 * - sequence guard ignores out-of-order responses
 * - recent results are cached for 5 minutes, so revisiting a username is instant
 */
export default function useUsernameAvailability({
  username,
  enabled = true,
  token = '',
  t = (value) => value,
  minLength = 2,
  debounceMs = 300
}) {
  const [status, setStatus] = useState(EMPTY_STATUS);
  const seqRef = useRef(0);

  useEffect(() => {
    const seq = ++seqRef.current;

    if (!enabled) {
      setStatus(EMPTY_STATUS);
      return undefined;
    }

    const clean = normalizeUsername(username);
    if (!clean) {
      setStatus(EMPTY_STATUS);
      return undefined;
    }

    if (clean.length < minLength || /\s/.test(clean)) {
      setStatus({
        checking: false,
        available: false,
        message: t('Username must be at least 3 characters with no spaces.')
      });
      return undefined;
    }

    const cached = getCachedUsernameStatus(clean);
    if (cached) {
      setStatus(cached);
      return undefined;
    }

    const controller = new AbortController();
    setStatus({ checking: true, available: null, message: t('Checking availability...') });

    const timer = setTimeout(async () => {
      if (seq !== seqRef.current) return;
      try {
        const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
        const res = await apiClient.get(
          `/api/auth/check-username?username=${encodeURIComponent(clean)}`,
          { headers, signal: controller.signal }
        );
        const data = getApiData(res);
        if (seq !== seqRef.current || controller.signal.aborted) return;
        if (res.ok && data.success) {
          const next = {
            checking: false,
            available: Boolean(data.available),
            message: data.message ? t(data.message) : ''
          };
          cacheUsernameStatus(clean, next);
          setStatus(next);
        }
      } catch (err) {
        if (
          seq === seqRef.current &&
          !axios.isCancel(err) &&
          err?.name !== 'AbortError' &&
          err?.name !== 'CanceledError'
        ) {
          setStatus(EMPTY_STATUS);
        }
      }
    }, debounceMs);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [username, enabled, token, t, minLength, debounceMs]);

  return [status, setStatus];
}
