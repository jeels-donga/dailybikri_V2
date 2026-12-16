export type DateRangePresetId =
  | 'all'
  | 'today'
  | 'yesterday'
  | '7days'
  | 'this_month'
  | 'last_month'
  | 'this_quarter'
  | 'this_year'
  | 'custom';

export type MultiFilterValue = string | string[] | null | undefined;

export interface DateRangePresetOption {
  id: DateRangePresetId;
  label: string;
}

export const SHORT_DATE_RANGE_PRESETS: DateRangePresetOption[] = [
  { id: 'all', label: 'All Time' },
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: '7days', label: 'Last 7 Days' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'custom', label: 'Custom Range' },
];

export const DATE_RANGE_PRESETS: DateRangePresetOption[] = [
  { id: 'all', label: 'All Time' },
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: '7days', label: 'Last 7 Days' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'this_quarter', label: 'This Quarter' },
  { id: 'this_year', label: 'This Financial Year' },
  { id: 'custom', label: 'Custom Range' },
];

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

function endOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
}

export function parseLocalFilterDate(raw?: string | Date | null, asEndOfDay = false): Date | null {
  if (!raw) return null;
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    return asEndOfDay ? endOfDay(raw) : startOfDay(raw);
  }
  const str = String(raw).trim();
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (ymd) {
    const dt = new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]));
    if (Number.isNaN(dt.getTime())) return null;
    return asEndOfDay ? endOfDay(dt) : startOfDay(dt);
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

export function resolveFilterDateBounds(
  range: string = 'all',
  now: Date = new Date(),
  customStartDate = '',
  customEndDate = ''
): { start: Date | null; end: Date | null; label: string } {
  if (range === 'today') {
    return { start: startOfDay(now), end: endOfDay(now), label: 'Today' };
  }
  if (range === 'yesterday') {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    return { start: startOfDay(y), end: endOfDay(y), label: 'Yesterday' };
  }
  if (range === '7days') {
    const s = new Date(now);
    s.setDate(s.getDate() - 6);
    return { start: startOfDay(s), end: endOfDay(now), label: 'Last 7 Days' };
  }
  if (range === 'this_month') {
    const s = new Date(now.getFullYear(), now.getMonth(), 1);
    return { start: startOfDay(s), end: endOfDay(now), label: 'This Month' };
  }
  if (range === 'last_month') {
    const s = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const e = new Date(now.getFullYear(), now.getMonth(), 0);
    return { start: startOfDay(s), end: endOfDay(e), label: 'Last Month' };
  }
  if (range === 'this_quarter') {
    const qStartMonth = Math.floor(now.getMonth() / 3) * 3;
    const s = new Date(now.getFullYear(), qStartMonth, 1);
    return { start: startOfDay(s), end: endOfDay(now), label: 'This Quarter' };
  }
  if (range === 'this_year') {
    const fyYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    const s = new Date(fyYear, 3, 1);
    return {
      start: startOfDay(s),
      end: endOfDay(now),
      label: `FY ${fyYear}-${String(fyYear + 1).slice(-2)}`,
    };
  }
  if (range === 'custom') {
    const start = parseLocalFilterDate(customStartDate, false);
    const end = parseLocalFilterDate(customEndDate, true);
    return { start, end, label: 'Custom Range' };
  }
  return { start: null, end: null, label: 'All Time' };
}

export function isDateInFilterRange(
  dateVal?: string | Date | null,
  range: string = 'all',
  customStartDate = '',
  customEndDate = '',
  now: Date = new Date()
): boolean {
  const { start, end } = resolveFilterDateBounds(range, now, customStartDate, customEndDate);
  if (!start && !end) return true;
  if (!dateVal) return false;
  const parsed = parseLocalFilterDate(dateVal, false);
  if (!parsed) return false;
  const raw =
    typeof dateVal === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateVal.trim())
      ? parsed
      : new Date(dateVal);
  if (Number.isNaN(raw.getTime())) return false;
  if (start && raw < start) return false;
  if (end && raw > end) return false;
  return true;
}

export function isAllFilterToken(val: unknown): boolean {
  if (val === null || val === undefined) return true;
  const s = String(val).trim().toLowerCase();
  return s === '' || s === 'all';
}

export function normalizeMultiFilter(value: MultiFilterValue): string[] {
  if (value === null || value === undefined) return [];
  const rawList = Array.isArray(value) ? value : [value];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of rawList) {
    if (isAllFilterToken(item)) continue;
    const str = String(item);
    if (!seen.has(str)) {
      seen.add(str);
      out.push(str);
    }
  }
  return out;
}

export function toggleMultiFilterValue(
  current: MultiFilterValue = [],
  value: string,
  allValue = 'all'
): string[] {
  const list = normalizeMultiFilter(current);
  if (isAllFilterToken(value) || String(value) === String(allValue)) {
    return [];
  }
  const key = String(value);
  return list.includes(key) ? list.filter((v) => v !== key) : [...list, key];
}

export function matchesMultiFilter<T = string>(
  selected: MultiFilterValue,
  candidate: T | T[],
  normalizeFn?: ((val: T | string) => string) | null
): boolean {
  const active = normalizeMultiFilter(selected);
  if (active.length === 0) return true;

  const norm =
    typeof normalizeFn === 'function'
      ? (v: T | string) => String(normalizeFn(v) ?? '')
      : (v: T | string) => String(v ?? '').trim().toLowerCase();

  const activeSet = new Set(active.map(norm));
  const candidates = Array.isArray(candidate) ? candidate : [candidate];
  return candidates.some((c) => activeSet.has(norm(c)));
}
