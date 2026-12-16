export type UsernameAvailabilityStatus = {
  checking: boolean;
  available: boolean | null;
  message: string;
};

const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 100;
const usernameCache = new Map<string, { at: number; status: UsernameAvailabilityStatus }>();

export function normalizeUsername(value: string): string {
  return String(value || '').trim().toLowerCase();
}

export function getCachedUsernameStatus(value: string): UsernameAvailabilityStatus | null {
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

export function cacheUsernameStatus(clean: string, status: UsernameAvailabilityStatus): void {
  usernameCache.set(clean, { at: Date.now(), status });
  if (usernameCache.size > MAX_CACHE_ENTRIES) {
    const oldest = usernameCache.keys().next().value;
    if (oldest) usernameCache.delete(oldest);
  }
}

export function clearUsernameAvailabilityCache(): void {
  usernameCache.clear();
}
