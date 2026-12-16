import crypto from 'crypto';
import { canonicalizeStoreMediaRef, getS3CspOrigins } from './s3Storage.js';

// Load Mongoose lazily so MySQL runtime never pulls in MongoDB at startup.
let defaultMongoStorePromise = null;
function loadDefaultMongoStore() {
  if (!defaultMongoStorePromise) {
    defaultMongoStorePromise = Promise.all([
      import('mongoose'),
      import('../models/RateLimit.js')
    ]).then(([mongooseMod, rateLimitMod]) => ({
      mongoose: mongooseMod.default || mongooseMod,
      RateLimit: rateLimitMod.default || rateLimitMod
    }));
  }
  return defaultMongoStorePromise;
}

const WEAK_JWT_SECRETS = new Set([
  'ezo-billing-secret-key-2026',
  'your_jwt_secret_key_here',
  'secret',
  'changeme',
  'default'
]);

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Resolve JWT signing secret safely.
 * Fails fast in production/Vercel if missing or weak; generates an ephemeral secret in dev/test.
 */
export function resolveJwtSecret(env = process.env) {
  const raw = String(env.JWT_SECRET || '').trim();
  const isProd = env.NODE_ENV === 'production' || Boolean(env.VERCEL);

  if (raw && !WEAK_JWT_SECRETS.has(raw) && raw.length >= 16) {
    return raw;
  }

  if (isProd) {
    throw new Error(
      'Strong JWT_SECRET (>= 16 chars) is required in production/Vercel environments.'
    );
  }

  if (raw && !WEAK_JWT_SECRETS.has(raw)) {
    return raw;
  }

  return crypto.randomBytes(32).toString('hex');
}

/**
 * Escape special regular expression characters in user-supplied filter strings.
 */
export function escapeRegex(value) {
  return String(value ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Recursively remove MongoDB `$`-operator keys and prototype-pollution keys from input objects.
 */
export function sanitizeInputObject(input, depth = 0) {
  if (depth > 12 || input === null || input === undefined || typeof input !== 'object') {
    return input;
  }

  if (Array.isArray(input)) {
    for (let i = 0; i < input.length; i += 1) {
      input[i] = sanitizeInputObject(input[i], depth + 1);
    }
    return input;
  }

  for (const key of Object.keys(input)) {
    if (key.startsWith('$') || FORBIDDEN_KEYS.has(key)) {
      delete input[key];
      continue;
    }
    input[key] = sanitizeInputObject(input[key], depth + 1);
  }
  return input;
}

/**
 * Express middleware that sanitizes req.body, req.query, and req.params against NoSQL/prototype injection.
 */
export function sanitizeRequestInputs(req, res, next) {
  if (req.body && typeof req.body === 'object') sanitizeInputObject(req.body);
  if (req.query && typeof req.query === 'object') sanitizeInputObject(req.query);
  if (req.params && typeof req.params === 'object') sanitizeInputObject(req.params);
  next();
}

/**
 * Escape special HTML characters to prevent XSS in generated HTML/email markup.
 */
export function escapeHtml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const MAX_LOGO_URL_LENGTH = 1024 * 1024; // ~750 KB decoded raster image

/**
 * Validate an image field: allow empty string, safe HTTPS image URLs, or bounded raster data URIs (no SVG/scripts).
 */
export function validateImageUrlOrDataUri(
  raw,
  { maxLength = MAX_LOGO_URL_LENGTH, label = 'Image', storeUserId = '', expectedFolder = '' } = {}
) {
  const val = String(raw ?? '').trim();
  if (!val) return { ok: true, value: '' };
  if (storeUserId) {
    try {
      const canon = canonicalizeStoreMediaRef(val, storeUserId, { expectedFolder });
      if (canon.handled) {
        return { ok: true, value: canon.value };
      }
    } catch (err) {
      return { ok: false, message: err?.message || `Invalid ${label.toLowerCase()}.` };
    }
  }
  if (val.length > maxLength) {
    return { ok: false, message: `${label} exceeds maximum allowed size (750 KB).` };
  }
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=]+$/i.test(val)) {
    return { ok: true, value: val };
  }
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:' && val.length <= 2048) {
      return { ok: true, value: val };
    }
  } catch {
    // Invalid URL
  }
  return {
    ok: false,
    message: `Invalid ${label.toLowerCase()}. Upload a PNG/JPG/WebP/GIF image under 750 KB or use an HTTPS image URL.`
  };
}

/**
 * Validate store logoUrl: allow empty string, safe HTTPS image URLs, or bounded raster data URIs (no SVG/scripts).
 */
export function validateImageLogoUrl(raw, options = {}) {
  return validateImageUrlOrDataUri(raw, { maxLength: MAX_LOGO_URL_LENGTH, label: 'Logo image', ...options });
}

export const MAX_PRODUCT_PHOTOS = 5;

/**
 * Validate product photoUrl: allow empty string, safe HTTPS image URLs, or bounded raster data URIs (no SVG/scripts).
 */
export function validateProductPhotoUrl(raw, options = {}) {
  return validateImageUrlOrDataUri(raw, { maxLength: MAX_LOGO_URL_LENGTH, label: 'Product photo', ...options });
}

/**
 * Validate an array of product images (up to MAX_PRODUCT_PHOTOS = 5).
 */
export function validateProductPhotoUrls(raw, { maxCount = MAX_PRODUCT_PHOTOS, storeUserId = '', expectedFolder = '' } = {}) {
  if (!Array.isArray(raw)) {
    return { ok: false, message: 'Product photos must be an array of images.' };
  }
  if (raw.length > maxCount) {
    return { ok: false, message: `You can upload at most ${maxCount} product images.` };
  }
  const clean = [];
  for (const item of raw) {
    if (item !== undefined && item !== null && typeof item !== 'string') {
      return {
        ok: false,
        message: 'Invalid product photo. Upload a PNG/JPG/WebP/GIF image under 750 KB or use an HTTPS image URL.'
      };
    }
    const check = validateProductPhotoUrl(item, { storeUserId, expectedFolder });
    if (!check.ok) return check;
    if (check.value) clean.push(check.value);
  }
  return { ok: true, value: clean };
}

/**
 * Normalize and validate single/multi product photo fields while keeping `photoUrl` synced to the first image.
 */
export function resolveProductPhotoPayload(
  source = {},
  { fallbackWhenUndefined = false, storeUserId = '', expectedFolder = 'products' } = {}
) {
  const rawList =
    source.photoUrls !== undefined
      ? source.photoUrls
      : source.imageUrls !== undefined
        ? source.imageUrls
        : source.images;
  const rawSingle = source.photoUrl !== undefined ? source.photoUrl : source.imageUrl;

  if (rawList !== undefined) {
    const listCheck = validateProductPhotoUrls(rawList, { storeUserId, expectedFolder });
    if (!listCheck.ok) return listCheck;

    let singleVal = '';
    if (rawSingle !== undefined) {
      const singleCheck = validateProductPhotoUrl(rawSingle, { storeUserId, expectedFolder });
      if (!singleCheck.ok) return singleCheck;
      singleVal = singleCheck.value;
    }

    const photoUrls =
      listCheck.value.length > 0
        ? listCheck.value
        : singleVal
          ? [singleVal]
          : [];
    return {
      ok: true,
      provided: true,
      photoUrl: photoUrls[0] || '',
      photoUrls
    };
  }

    if (rawSingle !== undefined) {
    const singleCheck = validateProductPhotoUrl(rawSingle, { storeUserId, expectedFolder });
    if (!singleCheck.ok) return singleCheck;
    return {
      ok: true,
      provided: true,
      photoUrl: singleCheck.value,
      photoUrls: singleCheck.value ? [singleCheck.value] : []
    };
  }

  if (fallbackWhenUndefined) {
    return { ok: true, provided: false, photoUrl: '', photoUrls: [] };
  }
  return { ok: true, provided: false };
}

export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024; // 4 MB per employee document

/**
 * Validate an uploaded worker photo/document supplied as a bounded base64 data URI.
 * Images may be PNG/JPEG/WebP/GIF; documents may additionally be PDFs.
 */
export function validateAttachmentDataUrl(
  raw,
  { maxBytes = MAX_ATTACHMENT_BYTES, allowPdf = true, label = 'File' } = {}
) {
  const val = String(raw ?? '').trim();
  if (!val) {
    return { ok: false, message: `${label} is required.` };
  }

  const allowedMime = allowPdf
    ? '(?:image\\/(?:png|jpe?g|webp|gif)|application\\/pdf)'
    : '(?:image\\/(?:png|jpe?g|webp|gif))';
  const match = new RegExp(`^data:(${allowedMime});base64,([a-z0-9+/=]+)$`, 'i').exec(val);
  if (!match) {
    return {
      ok: false,
      message: allowPdf
        ? `${label} must be a PNG, JPG, WebP, GIF image or PDF file.`
        : `${label} must be a PNG, JPG, WebP or GIF image.`
    };
  }

  const base64 = match[2];
  let padding = 0;
  if (base64.endsWith('==')) padding = 2;
  else if (base64.endsWith('=')) padding = 1;
  const size = Math.max(0, Math.floor((base64.length * 3) / 4) - padding);

  if (size > maxBytes) {
    const limitMb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
    return { ok: false, message: `${label} exceeds the maximum allowed size of ${limitMb} MB.` };
  }

  return { ok: true, value: val, mimeType: match[1].toLowerCase(), size };
}

/**
 * Pick only explicit whitelisted properties from an untrusted payload.
 */
export function pickAllowedFields(source, allowedKeys) {
  const out = {};
  if (!source || typeof source !== 'object') return out;
  for (const key of allowedKeys) {
    if (Object.prototype.hasOwnProperty.call(source, key) && source[key] !== undefined) {
      out[key] = source[key];
    }
  }
  return out;
}

/**
 * Return safe error message in production (never leaking DB/stack details).
 */
export function sendSafeError(res, err, status = 500, fallbackMessage = 'Internal server error') {
  const isProd = process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
  if (err && status >= 500) {
    console.error(`[API Error ${status}]`, err.message || err);
  }
  const message = isProd ? fallbackMessage : (err?.message || fallbackMessage);
  return res.status(status).json({ success: false, message });
}

/**
 * Build Content-Security-Policy header supporting Clerk auth, Google Fonts, and strict frame protection.
 */
export function buildCspHeader(
  isProd = process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production',
  env = process.env
) {
  const scriptSrc = isProd
    ? "script-src 'self' https://*.clerk.accounts.dev https://*.clerk.com https://challenges.cloudflare.com"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://*.clerk.accounts.dev https://*.clerk.com https://challenges.cloudflare.com";
  const s3Origins = getS3CspOrigins(env).join(' ');
  const connectSrc = [
    "connect-src 'self'",
    'https://*.clerk.accounts.dev',
    'https://*.clerk.com',
    'https://api.clerk.com',
    'https://dailybikri.com',
    'https://www.dailybikri.com',
    'https://*.amazonaws.com',
    'https://*.r2.cloudflarestorage.com',
    'https://*.cloudfront.net',
    s3Origins
  ].filter(Boolean).join(' ');
  const frameSrc = [
    "frame-src 'self'",
    'https://*.clerk.accounts.dev',
    'https://*.clerk.com',
    'https://challenges.cloudflare.com',
    'https://*.amazonaws.com',
    'https://*.r2.cloudflarestorage.com',
    'https://*.cloudfront.net',
    s3Origins
  ].filter(Boolean).join(' ');

  return [
    "default-src 'self'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    connectSrc,
    frameSrc,
    "worker-src 'self' blob:"
  ].join('; ');
}

/**
 * Express middleware adding baseline HTTP security headers without breaking Clerk popups or camera barcode scanning.
 */
export function securityHeaders(req, res, next) {
  const isProd = process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
  res.setHeader('Content-Security-Policy', buildCspHeader(isProd));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('X-XSS-Protection', '0');

  if (isProd || req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

function normalizeOriginUrl(raw) {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  return /^https?:\/\//i.test(trimmed) ? trimmed.toLowerCase() : `https://${trimmed.toLowerCase()}`;
}

function isLocalDevOrigin(origin) {
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      /^192\.168\.\d+\.\d+$/.test(host) ||
      /^10\.\d+\.\d+\.\d+$/.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(host)
    );
  } catch {
    return false;
  }
}

/**
 * Build CORS options allowing native mobile/same-origin requests and explicit trusted web origins.
 */
export function buildCorsOptions(env = process.env) {
  const allowedOrigins = new Set([
    'https://dailybikri.com',
    'https://www.dailybikri.com'
  ]);

  const envOrigins = [
    ...(String(env.CORS_ORIGINS || '').split(',')),
    env.APP_URL,
    env.VERCEL_URL,
    env.VERCEL_BRANCH_URL,
    env.VERCEL_PROJECT_PRODUCTION_URL
  ];

  for (const item of envOrigins) {
    const normalized = normalizeOriginUrl(item);
    if (normalized) allowedOrigins.add(normalized);
  }

  const isProd = env.NODE_ENV === 'production' || env.VERCEL_ENV === 'production';

  return {
    origin(origin, callback) {
      // Allow requests without Origin header (same-origin, native mobile apps, curl/tests)
      if (!origin) return callback(null, true);

      const normalized = normalizeOriginUrl(origin);
      if (allowedOrigins.has(normalized)) {
        return callback(null, true);
      }

      if (!isProd && isLocalDevOrigin(normalized)) {
        return callback(null, true);
      }

      return callback(null, false);
    },
    credentials: true
  };
}

/**
 * Create a sliding/fixed-window rate limiter middleware.
 * Uses MongoDB TTL storage (`RateLimit`) when Mongoose is connected so limits persist across
 * serverless invocations, falling back to an in-memory Map when DB is disconnected (e.g. unit tests).
 * When `skipSuccessful` is true, only responses with status >= 400 consume quota (ideal for login brute-force protection).
 */
export function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 20,
  keyPrefix = 'api',
  message = 'Too many requests. Please try again later.',
  skipSuccessful = false,
  storeModel = undefined,
  isStoreConnected = undefined
} = {}) {
  const hits = new Map();

  function pruneExpired(now) {
    if (hits.size < 2000) return;
    for (const [k, entry] of hits.entries()) {
      if (now >= entry.resetAt) hits.delete(k);
    }
    if (hits.size >= 5000) {
      const oldestKey = hits.keys().next().value;
      if (oldestKey) hits.delete(oldestKey);
    }
  }

  function rejectTooMany(res, resetAtMs, now) {
    const retryAfterSeconds = Math.max(1, Math.ceil((resetAtMs - now) / 1000));
    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', '0');
    res.setHeader('Retry-After', String(retryAfterSeconds));
    return res.status(429).json({
      success: false,
      retryAfterSeconds,
      message
    });
  }

  function applyInMemoryLimiter(req, res, next, key, now) {
    pruneExpired(now);
    let entry = hits.get(key);

    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }

    if (entry.count >= max) {
      return rejectTooMany(res, entry.resetAt, now);
    }

    if (skipSuccessful) {
      res.on('finish', () => {
        if (res.statusCode >= 400) {
          const current = hits.get(key);
          if (current && Date.now() < current.resetAt) {
            current.count += 1;
          }
        }
      });
    } else {
      entry.count += 1;
    }

    const remaining = Math.max(0, max - entry.count);
    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(remaining));
    return next();
  }

  async function incrementPersistentCounter(activeStoreModel, key, nowDate, nextResetDate) {
    await activeStoreModel.findOneAndUpdate(
      { key, resetAt: { $lte: nowDate } },
      { $set: { count: 0, resetAt: nextResetDate } }
    );
    try {
      return await activeStoreModel.findOneAndUpdate(
        { key },
        {
          $inc: { count: 1 },
          $setOnInsert: { resetAt: nextResetDate }
        },
        { new: true, upsert: true }
      );
    } catch (err) {
      if (err?.code === 11000) {
        return activeStoreModel.findOneAndUpdate(
          { key },
          { $inc: { count: 1 } },
          { new: true }
        );
      }
      throw err;
    }
  }

  return async function rateLimitMiddleware(req, res, next) {
    if (process.env.NODE_ENV === 'test' && process.env.ENFORCE_RATE_LIMIT_IN_TEST !== 'true') {
      return next();
    }

    const now = Date.now();
    const clientIp = String(req.ip || req.socket?.remoteAddress || 'unknown').trim();
    const key = `${keyPrefix}:${clientIp}`;

    let activeStoreModel = storeModel;
    let storeConnected = typeof isStoreConnected === 'function' ? Boolean(isStoreConnected()) : false;
    if (isStoreConnected === undefined || (storeConnected && activeStoreModel === undefined)) {
      try {
        const defaults = await loadDefaultMongoStore();
        activeStoreModel = activeStoreModel ?? defaults.RateLimit;
        if (isStoreConnected === undefined) {
          storeConnected = defaults.mongoose.connection?.readyState === 1;
        }
      } catch (err) {
        storeConnected = false;
        console.warn('[rate-limit] persistent store fallback:', err?.message || err);
      }
    }

    if (storeConnected && activeStoreModel) {
      try {
        const nowDate = new Date(now);
        const nextResetDate = new Date(now + windowMs);

        if (skipSuccessful) {
          await activeStoreModel.findOneAndUpdate(
            { key, resetAt: { $lte: nowDate } },
            { $set: { count: 0, resetAt: nextResetDate } }
          );
          const query = activeStoreModel.findOne({ key });
          const currentDoc = typeof query?.lean === 'function' ? await query.lean() : await query;
          const resetAtMs = currentDoc?.resetAt ? new Date(currentDoc.resetAt).getTime() : now + windowMs;
          const currentCount = currentDoc && resetAtMs > now ? Number(currentDoc.count || 0) : 0;

          if (currentCount >= max) {
            return rejectTooMany(res, resetAtMs, now);
          }

          res.on('finish', () => {
            if (res.statusCode >= 400) {
              const finishNow = new Date();
              const finishReset = new Date(finishNow.getTime() + windowMs);
              incrementPersistentCounter(activeStoreModel, key, finishNow, finishReset).catch(() => {});
            }
          });

          const remaining = Math.max(0, max - currentCount);
          res.setHeader('RateLimit-Limit', String(max));
          res.setHeader('RateLimit-Remaining', String(remaining));
          return next();
        }

        const doc = await incrementPersistentCounter(activeStoreModel, key, nowDate, nextResetDate);
        const count = Number(doc?.count || 0);
        const resetAtMs = doc?.resetAt ? new Date(doc.resetAt).getTime() : now + windowMs;

        if (count > max) {
          return rejectTooMany(res, resetAtMs, now);
        }

        const remaining = Math.max(0, max - count);
        res.setHeader('RateLimit-Limit', String(max));
        res.setHeader('RateLimit-Remaining', String(remaining));
        return next();
      } catch (err) {
        console.warn('[rate-limit] persistent store fallback:', err?.message || err);
      }
    }

    return applyInMemoryLimiter(req, res, next, key, now);
  };
}
