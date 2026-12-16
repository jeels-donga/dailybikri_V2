export function toMysqlDate(value, { defaultNow = false } = {}) {
  if (value === undefined || value === null || value === '') {
    return defaultNow ? new Date() : null;
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) {
    return defaultNow ? new Date() : null;
  }
  return d;
}

export function fromMysqlDate(value) {
  if (value === undefined || value === null || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const raw = String(value).trim();
  if (!raw) return null;
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(raw) && !raw.endsWith('Z')
    ? `${raw.replace(' ', 'T')}Z`
    : raw;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function toIsoOrNull(value) {
  const d = fromMysqlDate(value);
  return d ? d.toISOString() : null;
}

export function toNum(value, fallback = 0) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function toRound2(value, fallback = 0) {
  return parseFloat(toNum(value, fallback).toFixed(2));
}

export function toInt(value, fallback = 0) {
  return Math.trunc(toNum(value, fallback));
}

export function toBool(value, fallback = false) {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  const s = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(s)) return true;
  if (['0', 'false', 'no', 'off', ''].includes(s)) return false;
  return fallback;
}

export function toTinyInt(value, fallback = 0) {
  if (value === undefined || value === null) return fallback;
  return toBool(value, Boolean(fallback)) ? 1 : 0;
}

export function str(value, fallback = '') {
  if (value === undefined || value === null) return fallback;
  return String(value);
}

export function trimmedStr(value, fallback = '') {
  return str(value, fallback).trim();
}

export function nullableStr(value) {
  if (value === undefined || value === null) return null;
  const s = String(value).trim();
  return s ? s : null;
}

export function parseJson(value, fallback = null) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(String(value));
  } catch {
    return fallback;
  }
}

export function toJson(value, fallback = null) {
  if (value === undefined) return fallback === null ? null : JSON.stringify(fallback);
  if (value === null) return null;
  return JSON.stringify(value);
}

export function escapeLike(value) {
  return String(value || '').replace(/[\\%_]/g, '\\$&');
}

export function buildInClause(values = []) {
  const list = Array.isArray(values) ? values.filter((v) => v !== undefined && v !== null && v !== '') : [];
  if (list.length === 0) return { sql: '(NULL)', params: [], empty: true };
  return {
    sql: `(${list.map(() => '?').join(', ')})`,
    params: list,
    empty: false
  };
}

export function clampLimit(raw, defaultLimit = 50, maxLimit = 500) {
  const n = Math.trunc(Number(raw));
  if (!Number.isFinite(n) || n < 1) return defaultLimit;
  return Math.min(n, maxLimit);
}

export function addTimestamps(row) {
  return {
    createdAt: fromMysqlDate(row.created_at),
    updatedAt: fromMysqlDate(row.updated_at)
  };
}
