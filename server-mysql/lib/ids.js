import crypto from 'crypto';

const HEX_24_REGEX = /^[0-9a-fA-F]{24}$/;

export function newId() {
  return crypto.randomBytes(12).toString('hex');
}

export function isValidId(value) {
  if (value === null || value === undefined) return false;
  return HEX_24_REGEX.test(String(value).trim());
}

export function normalizeId(value) {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  if (!s) return null;
  return HEX_24_REGEX.test(s) ? s.toLowerCase() : s;
}

export function toIdString(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

export function ensureId(value) {
  const s = toIdString(value);
  return isValidId(s) ? s.toLowerCase() : newId();
}
