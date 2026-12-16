import crypto from 'crypto';
import path from 'path';
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { EXTERNAL_TIMEOUTS, retryExternalCall } from './externalRequest.js';

const IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif'
]);

const DOCUMENT_MIME_TYPES = new Set([
  ...IMAGE_MIME_TYPES,
  'application/pdf'
]);

export const S3_UPLOAD_SCOPES = {
  attachment: {
    folder: 'attachments',
    maxBytes: 4 * 1024 * 1024,
    allowPdf: true,
    allowPublicCdn: false
  },
  worker_document: {
    folder: 'worker-docs',
    maxBytes: 4 * 1024 * 1024,
    allowPdf: true,
    allowPublicCdn: false
  },
  worker_photo: {
    folder: 'worker-photos',
    maxBytes: 512 * 1024,
    allowPdf: false,
    allowPublicCdn: false
  },
  product_photo: {
    folder: 'products',
    maxBytes: 750 * 1024,
    allowPdf: false,
    allowPublicCdn: true
  },
  store_logo: {
    folder: 'logo',
    maxBytes: 750 * 1024,
    allowPdf: false,
    allowPublicCdn: true
  },
  expense_receipt: {
    folder: 'receipts',
    maxBytes: 750 * 1024,
    allowPdf: false,
    allowPublicCdn: false
  }
};

function clampInt(raw, min, max, fallback) {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function normalizeEndpointUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().replace(/\/+$/, '');
    }
  } catch {
    // Ignore malformed endpoint URL
  }
  return '';
}

function normalizePublicBaseUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().replace(/\/+$/, '');
    }
  } catch {
    // Ignore malformed public URL
  }
  return '';
}

export function getS3Config(env = process.env) {
  const bucket = String(env.S3_BUCKET || env.AWS_S3_BUCKET || '').trim();
  const region = String(env.S3_REGION || env.AWS_REGION || env.AWS_DEFAULT_REGION || 'us-east-1').trim();
  const accessKeyId = String(env.S3_ACCESS_KEY_ID || env.AWS_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(env.S3_SECRET_ACCESS_KEY || env.AWS_SECRET_ACCESS_KEY || '').trim();
  const sessionToken = String(env.S3_SESSION_TOKEN || env.AWS_SESSION_TOKEN || '').trim();
  const endpoint = normalizeEndpointUrl(env.S3_ENDPOINT || env.AWS_S3_ENDPOINT || '');
  const forcePathStyle =
    env.S3_FORCE_PATH_STYLE === 'true' ||
    env.S3_FORCE_PATH_STYLE === '1' ||
    Boolean(endpoint && !/\.amazonaws\.com$/i.test(endpoint));
  const publicBaseUrl = normalizePublicBaseUrl(env.S3_PUBLIC_BASE_URL || env.S3_CDN_URL || '');
  const keyPrefix = String(env.S3_KEY_PREFIX || '')
    .trim()
    .replace(/^\/+|\/+$/g, '');
  const apkPrefix = String(env.S3_APK_PREFIX || 'releases/android')
    .trim()
    .replace(/^\/+|\/+$/g, '') || 'releases/android';
  const presignTtlSeconds = clampInt(env.S3_PRESIGN_TTL_SECONDS, 60, 3600, 900);
  const mediaReadTtlSeconds = clampInt(env.S3_MEDIA_PRESIGN_TTL_SECONDS, 300, 604800, 43200);

  const explicitlyDisabled = env.S3_ENABLED === 'false' || env.S3_ENABLED === '0';
  const explicitlyEnabled = env.S3_ENABLED === 'true' || env.S3_ENABLED === '1';
  const hasCredentials = Boolean(accessKeyId && secretAccessKey);
  const enabled = !explicitlyDisabled && Boolean(bucket) && (hasCredentials || explicitlyEnabled);

  return {
    enabled,
    bucket,
    region,
    accessKeyId,
    secretAccessKey,
    sessionToken,
    endpoint,
    forcePathStyle,
    publicBaseUrl,
    keyPrefix,
    apkPrefix,
    presignTtlSeconds,
    mediaReadTtlSeconds
  };
}

export function isS3Configured(env = process.env) {
  return getS3Config(env).enabled;
}

let cachedClientSig = '';
let cachedClient = null;

export function getS3Client(env = process.env, overrideClient = null) {
  if (overrideClient) return overrideClient;
  const cfg = getS3Config(env);
  if (!cfg.enabled) {
    throw new Error('S3 object storage is not configured.');
  }

  const sig = JSON.stringify([
    cfg.bucket,
    cfg.region,
    cfg.accessKeyId,
    cfg.secretAccessKey,
    cfg.sessionToken,
    cfg.endpoint,
    cfg.forcePathStyle
  ]);

  if (cachedClient && cachedClientSig === sig) {
    return cachedClient;
  }

  const clientConfig = {
    region: cfg.region,
    forcePathStyle: cfg.forcePathStyle
  };
  if (cfg.endpoint) {
    clientConfig.endpoint = cfg.endpoint;
  }
  if (cfg.accessKeyId && cfg.secretAccessKey) {
    clientConfig.credentials = {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
      ...(cfg.sessionToken ? { sessionToken: cfg.sessionToken } : {})
    };
  }

  cachedClient = new S3Client(clientConfig);
  cachedClientSig = sig;
  return cachedClient;
}

async function sendS3Command(
  s3,
  command,
  { timeoutMs = EXTERNAL_TIMEOUTS.s3Read, label = 'Cloud storage request', attempts = 2 } = {}
) {
  return retryExternalCall(
    () =>
      s3.send(command, {
        abortSignal:
          typeof AbortSignal !== 'undefined' && AbortSignal.timeout
            ? AbortSignal.timeout(timeoutMs)
            : undefined
      }),
    {
      timeoutMs,
      label,
      maxAttempts: attempts
    }
  );
}

export function normalizeUploadMimeType(rawMime, { allowPdf = true } = {}) {
  const clean = String(rawMime || '').trim().toLowerCase().split(';')[0];
  const normalized = clean === 'image/jpg' ? 'image/jpeg' : clean;
  const allowed = allowPdf ? DOCUMENT_MIME_TYPES : IMAGE_MIME_TYPES;
  if (!allowed.has(normalized)) {
    return '';
  }
  return normalized;
}

function extensionForMime(mimeType) {
  switch (mimeType) {
    case 'image/png':
      return '.png';
    case 'image/webp':
      return '.webp';
    case 'image/gif':
      return '.gif';
    case 'application/pdf':
      return '.pdf';
    case 'image/jpeg':
    default:
      return '.jpg';
  }
}

export function sanitizeS3FileName(rawName, mimeType = '') {
  const base = path.basename(String(rawName || '').trim() || 'file');
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_{2,}/g, '_').slice(0, 80);
  const ext = path.extname(cleaned);
  if (ext) return cleaned;
  return `${cleaned || 'file'}${mimeType ? extensionForMime(mimeType) : ''}`;
}

function sanitizeSegment(raw, fallback = 'item') {
  const clean = String(raw || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  return clean || fallback;
}

function prefixKey(key, cfg) {
  const cleanKey = String(key || '').replace(/^\/+/, '');
  return cfg.keyPrefix ? `${cfg.keyPrefix}/${cleanKey}` : cleanKey;
}

export function buildStoreObjectKey({
  storeUserId,
  scope,
  fileName = 'file',
  mimeType = '',
  parentType = '',
  parentId = '',
  workerId = ''
}, env = process.env) {
  const cfg = getS3Config(env);
  const spec = S3_UPLOAD_SCOPES[scope];
  if (!spec) {
    throw new Error(`Unsupported upload scope "${scope}".`);
  }

  const uid = sanitizeSegment(storeUserId, '');
  if (!uid) {
    throw new Error('Store user id is required for S3 object keys.');
  }

  const safeName = sanitizeS3FileName(fileName, mimeType);
  const uniqueId = crypto.randomUUID();
  const segments = ['stores', uid, spec.folder];

  if (scope === 'attachment') {
    const pType = sanitizeSegment(String(parentType || '').toLowerCase(), 'general');
    const pId = sanitizeSegment(parentId, 'pending');
    segments.push(pType, pId);
  } else if (scope === 'worker_document' && workerId) {
    segments.push(sanitizeSegment(workerId, 'worker'));
  }

  segments.push(`${uniqueId}-${safeName}`);
  return prefixKey(segments.join('/'), cfg);
}

export function assertValidS3KeyFormat(rawKey) {
  const key = String(rawKey || '').trim().replace(/^\/+/, '');
  if (!key || key.length > 512 || key.includes('\0') || key.includes('\\')) {
    throw new Error('Invalid S3 object key.');
  }
  const parts = key.split('/');
  if (parts.some((seg) => !seg || seg === '.' || seg === '..')) {
    throw new Error('Invalid S3 object key path.');
  }
  return key;
}

export function assertStoreKeyOwnership(rawKey, storeUserId, { expectedFolder = '' } = {}, env = process.env) {
  const key = assertValidS3KeyFormat(rawKey);
  const uid = sanitizeSegment(storeUserId, '');
  if (!uid) {
    throw new Error('Invalid store user id.');
  }
  const cfg = getS3Config(env);
  const expectedPrefix = prefixKey(`stores/${uid}/`, cfg);
  if (!key.startsWith(expectedPrefix)) {
    throw new Error('Access denied: S3 object key does not belong to your store.');
  }
  if (expectedFolder) {
    const expectedFolderPrefix = `${expectedPrefix}${expectedFolder}/`;
    if (!key.startsWith(expectedFolderPrefix)) {
      throw new Error(`Invalid S3 object folder for ${expectedFolder}.`);
    }
  }
  return key;
}

export function buildPublicAssetUrl(key, env = process.env) {
  const cfg = getS3Config(env);
  if (!cfg.publicBaseUrl) return '';
  const cleanKey = assertValidS3KeyFormat(key);
  return `${cfg.publicBaseUrl}/${cleanKey.split('/').map(encodeURIComponent).join('/')}`;
}

export function toS3Ref(key) {
  return `s3://${assertValidS3KeyFormat(key)}`;
}

export function extractS3KeyFromRef(rawValue, env = process.env) {
  const val = String(rawValue ?? '').trim();
  if (!val) return '';

  if (val.startsWith('s3://')) {
    try {
      return assertValidS3KeyFormat(val.slice('s3://'.length));
    } catch {
      return '';
    }
  }

  const cfg = getS3Config(env);
  if (cfg.publicBaseUrl && val.startsWith(`${cfg.publicBaseUrl}/`)) {
    const rawPath = val.slice(cfg.publicBaseUrl.length + 1).split(/[?#]/)[0];
    try {
      return assertValidS3KeyFormat(decodeURIComponent(rawPath));
    } catch {
      return '';
    }
  }

  if (!/^https?:\/\//i.test(val)) return '';

  try {
    const parsed = new URL(val);
    const host = parsed.hostname.toLowerCase();
    const pathname = parsed.pathname.replace(/^\/+/, '');
    if (!pathname || !cfg.bucket) return '';

    const bucketLower = cfg.bucket.toLowerCase();
    const isAwsVirtualHost =
      host === `${bucketLower}.s3.amazonaws.com` ||
      host.startsWith(`${bucketLower}.s3.`) && host.endsWith('.amazonaws.com');
    const isAwsPathStyle =
      (host === 's3.amazonaws.com' || (host.startsWith('s3.') && host.endsWith('.amazonaws.com'))) &&
      pathname.toLowerCase().startsWith(`${bucketLower}/`);

    let endpointHost = '';
    if (cfg.endpoint) {
      endpointHost = new URL(cfg.endpoint).hostname.toLowerCase();
    }

    const isEndpointPathStyle =
      endpointHost && host === endpointHost && pathname.toLowerCase().startsWith(`${bucketLower}/`);
    const isEndpointVirtualHost =
      endpointHost && host === `${bucketLower}.${endpointHost}`;

    let rawKey = '';
    if (isAwsVirtualHost || isEndpointVirtualHost) {
      rawKey = pathname;
    } else if (isAwsPathStyle || isEndpointPathStyle) {
      rawKey = pathname.slice(cfg.bucket.length + 1);
    }

    if (!rawKey) return '';
    return assertValidS3KeyFormat(decodeURIComponent(rawKey));
  } catch {
    return '';
  }
}

export function canonicalizeStoreMediaRef(rawValue, storeUserId, { expectedFolder = '' } = {}, env = process.env) {
  const val = String(rawValue ?? '').trim();
  if (!val) return { handled: false, value: '' };

  const extractedKey = extractS3KeyFromRef(val, env);
  if (!extractedKey) {
    if (val.startsWith('s3://')) {
      throw new Error('Invalid S3 media reference.');
    }
    return { handled: false, value: val };
  }

  const verifiedKey = assertStoreKeyOwnership(extractedKey, storeUserId, { expectedFolder }, env);
  const cfg = getS3Config(env);
  const specFolder = expectedFolder;
  const matchingScope = Object.values(S3_UPLOAD_SCOPES).find((s) => s.folder === specFolder);
  const allowPublic = matchingScope ? matchingScope.allowPublicCdn : true;
  const canonical = allowPublic && cfg.publicBaseUrl ? buildPublicAssetUrl(verifiedKey, env) : toS3Ref(verifiedKey);

  return { handled: true, key: verifiedKey, value: canonical };
}

export async function createPresignedGetUrl(
  key,
  {
    expiresIn,
    downloadFileName = '',
    inlineFileName = '',
    contentType = '',
    env = process.env,
    client = null,
    presigner = getSignedUrl
  } = {}
) {
  const cfg = getS3Config(env);
  if (!cfg.enabled) return '';
  const cleanKey = assertValidS3KeyFormat(key);
  const s3 = getS3Client(env, client);
  const ttl = clampInt(expiresIn ?? cfg.presignTtlSeconds, 60, 604800, cfg.presignTtlSeconds);

  const params = {
    Bucket: cfg.bucket,
    Key: cleanKey
  };

  if (downloadFileName) {
    const safeName = sanitizeS3FileName(downloadFileName);
    params.ResponseContentDisposition = `attachment; filename="${safeName}"`;
  } else if (inlineFileName) {
    const safeName = sanitizeS3FileName(inlineFileName);
    params.ResponseContentDisposition = `inline; filename="${safeName}"`;
  }
  if (contentType) {
    params.ResponseContentType = contentType;
  }

  return presigner(s3, new GetObjectCommand(params), { expiresIn: ttl });
}

export async function resolveMediaReadUrl(
  rawValue,
  {
    env = process.env,
    client = null,
    presigner = getSignedUrl,
    expiresIn,
    allowPublicCdn = true
  } = {}
) {
  const val = String(rawValue ?? '').trim();
  if (!val) return '';
  if (val.startsWith('data:')) return val;

  const cfg = getS3Config(env);
  if (!val.startsWith('s3://')) {
    return val;
  }

  const key = extractS3KeyFromRef(val, env);
  if (!key || !cfg.enabled) {
    return '';
  }

  if (allowPublicCdn && cfg.publicBaseUrl) {
    return buildPublicAssetUrl(key, env);
  }

  return createPresignedGetUrl(key, {
    expiresIn: expiresIn ?? cfg.mediaReadTtlSeconds,
    env,
    client,
    presigner
  });
}

export async function createPresignedUpload(
  {
    storeUserId,
    scope,
    fileName = 'file',
    mimeType = '',
    sizeBytes = 0,
    parentType = '',
    parentId = '',
    workerId = ''
  },
  { env = process.env, client = null, presigner = getSignedUrl } = {}
) {
  const cfg = getS3Config(env);
  if (!cfg.enabled) {
    return { directUpload: false, mode: 'inline' };
  }

  const spec = S3_UPLOAD_SCOPES[scope];
  if (!spec) {
    throw new Error('Unsupported upload scope.');
  }

  const cleanMime = normalizeUploadMimeType(mimeType, { allowPdf: spec.allowPdf });
  if (!cleanMime) {
    throw new Error(
      spec.allowPdf
        ? 'File must be a PNG, JPG, WebP, GIF image or PDF file.'
        : 'File must be a PNG, JPG, WebP or GIF image.'
    );
  }

  const numericSize = Number(sizeBytes);
  if (!Number.isFinite(numericSize) || numericSize <= 0) {
    throw new Error('Valid positive file size is required.');
  }
  if (numericSize > spec.maxBytes) {
    const limitLabel =
      spec.maxBytes >= 1024 * 1024
        ? `${Math.round((spec.maxBytes / (1024 * 1024)) * 10) / 10} MB`
        : `${Math.round(spec.maxBytes / 1024)} KB`;
    throw new Error(`File exceeds maximum allowed size of ${limitLabel}.`);
  }

  const key = buildStoreObjectKey(
    { storeUserId, scope, fileName, mimeType: cleanMime, parentType, parentId, workerId },
    env
  );
  const s3 = getS3Client(env, client);

  const command = new PutObjectCommand({
    Bucket: cfg.bucket,
    Key: key,
    ContentType: cleanMime
  });

  const uploadUrl = await presigner(s3, command, { expiresIn: cfg.presignTtlSeconds });
  const publicUrl = spec.allowPublicCdn && cfg.publicBaseUrl ? buildPublicAssetUrl(key, env) : '';
  const assetRef = publicUrl || toS3Ref(key);
  const previewUrl =
    publicUrl ||
    (await createPresignedGetUrl(key, {
      expiresIn: spec.allowPdf ? cfg.presignTtlSeconds : cfg.mediaReadTtlSeconds,
      env,
      client,
      presigner
    }));

  return {
    directUpload: true,
    mode: 's3',
    method: 'PUT',
    uploadUrl,
    headers: {
      'Content-Type': cleanMime
    },
    key,
    assetRef,
    previewUrl,
    publicUrl,
    expiresIn: cfg.presignTtlSeconds
  };
}

export async function uploadBufferToS3(
  { key, body, contentType = 'application/octet-stream', cacheControl },
  { env = process.env, client = null } = {}
) {
  const cfg = getS3Config(env);
  if (!cfg.enabled) {
    throw new Error('S3 object storage is not configured.');
  }
  const cleanKey = assertValidS3KeyFormat(key);
  const s3 = getS3Client(env, client);

  const params = {
    Bucket: cfg.bucket,
    Key: cleanKey,
    Body: body,
    ContentType: contentType
  };
  if (cacheControl) {
    params.CacheControl = cacheControl;
  }

  await sendS3Command(s3, new PutObjectCommand(params), {
    timeoutMs: EXTERNAL_TIMEOUTS.s3Write,
    label: 'Cloud storage upload',
    attempts: 2
  });
  return {
    key: cleanKey,
    assetRef: cfg.publicBaseUrl ? buildPublicAssetUrl(cleanKey, env) : toS3Ref(cleanKey)
  };
}

export async function readS3JsonObject(key, { env = process.env, client = null } = {}) {
  const cfg = getS3Config(env);
  if (!cfg.enabled) return null;
  const cleanKey = assertValidS3KeyFormat(key);
  const s3 = getS3Client(env, client);
  try {
    const res = await sendS3Command(s3, new GetObjectCommand({ Bucket: cfg.bucket, Key: cleanKey }), {
      timeoutMs: EXTERNAL_TIMEOUTS.s3Read,
      label: 'Cloud storage read',
      attempts: 2
    });
    const text = await res?.Body?.transformToString?.();
    if (!text) return null;
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export async function listS3ObjectsByPrefix(prefix, { env = process.env, client = null, maxKeys = 100 } = {}) {
  const cfg = getS3Config(env);
  if (!cfg.enabled) return [];
  const s3 = getS3Client(env, client);
  const res = await sendS3Command(
    s3,
    new ListObjectsV2Command({
      Bucket: cfg.bucket,
      Prefix: String(prefix || '').replace(/^\/+/, ''),
      MaxKeys: maxKeys
    }),
    { timeoutMs: EXTERNAL_TIMEOUTS.s3Read, label: 'Cloud storage list', attempts: 2 }
  );
  return Array.isArray(res?.Contents) ? res.Contents : [];
}

export async function deleteS3Object(rawKeyOrRef, { env = process.env, client = null } = {}) {
  const cfg = getS3Config(env);
  if (!cfg.enabled) return false;
  const key = extractS3KeyFromRef(rawKeyOrRef, env) || (
    rawKeyOrRef && !String(rawKeyOrRef).startsWith('data:') && !/^https?:/i.test(String(rawKeyOrRef))
      ? String(rawKeyOrRef).trim()
      : ''
  );
  if (!key) return false;

  try {
    const cleanKey = assertValidS3KeyFormat(key);
    const s3 = getS3Client(env, client);
    await sendS3Command(s3, new DeleteObjectCommand({ Bucket: cfg.bucket, Key: cleanKey }), {
      timeoutMs: EXTERNAL_TIMEOUTS.s3Delete,
      label: 'Cloud storage delete',
      attempts: 2
    });
    return true;
  } catch (err) {
    console.warn('[s3] deleteS3Object failed:', err?.message || err);
    return false;
  }
}

export async function deleteS3Objects(rawKeysOrRefs = [], { env = process.env, client = null } = {}) {
  const cfg = getS3Config(env);
  if (!cfg.enabled) return 0;

  const uniqueKeys = [];
  const seen = new Set();
  for (const raw of Array.isArray(rawKeysOrRefs) ? rawKeysOrRefs : []) {
    if (!raw) continue;
    const key = extractS3KeyFromRef(raw, env) || (
      !String(raw).startsWith('data:') && !/^https?:/i.test(String(raw))
        ? String(raw).trim()
        : ''
    );
    if (!key) continue;
    try {
      const cleanKey = assertValidS3KeyFormat(key);
      if (!seen.has(cleanKey)) {
        seen.add(cleanKey);
        uniqueKeys.push(cleanKey);
      }
    } catch {
      // Skip invalid refs
    }
  }

  if (uniqueKeys.length === 0) return 0;

  try {
    const s3 = getS3Client(env, client);
    if (uniqueKeys.length === 1) {
      await sendS3Command(s3, new DeleteObjectCommand({ Bucket: cfg.bucket, Key: uniqueKeys[0] }), {
        timeoutMs: EXTERNAL_TIMEOUTS.s3Delete,
        label: 'Cloud storage delete',
        attempts: 2
      });
      return 1;
    }
    await sendS3Command(
      s3,
      new DeleteObjectsCommand({
        Bucket: cfg.bucket,
        Delete: {
          Objects: uniqueKeys.map((Key) => ({ Key })),
          Quiet: true
        }
      }),
      { timeoutMs: EXTERNAL_TIMEOUTS.s3Delete, label: 'Cloud storage delete', attempts: 2 }
    );
    return uniqueKeys.length;
  } catch (err) {
    console.warn('[s3] deleteS3Objects failed:', err?.message || err);
    return 0;
  }
}

export function parseDataUrlToBuffer(dataUrl) {
  const val = String(dataUrl || '').trim();
  const match = /^data:([^;,]+);base64,([a-z0-9+/=]+)$/i.exec(val);
  if (!match) return null;
  const mimeType = normalizeUploadMimeType(match[1], { allowPdf: true });
  if (!mimeType) return null;
  const buffer = Buffer.from(match[2], 'base64');
  return {
    mimeType,
    buffer,
    size: buffer.length
  };
}

export function getS3CspOrigins(env = process.env) {
  const cfg = getS3Config(env);
  const origins = new Set();
  if (cfg.endpoint) {
    try {
      origins.add(new URL(cfg.endpoint).origin);
    } catch {
      // Ignore
    }
  }
  if (cfg.publicBaseUrl) {
    try {
      origins.add(new URL(cfg.publicBaseUrl).origin);
    } catch {
      // Ignore
    }
  }
  if (cfg.bucket && cfg.region) {
    origins.add(`https://${cfg.bucket}.s3.${cfg.region}.amazonaws.com`);
    origins.add(`https://${cfg.bucket}.s3.amazonaws.com`);
    origins.add(`https://s3.${cfg.region}.amazonaws.com`);
  }
  return [...origins];
}
