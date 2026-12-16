import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  buildPublicAssetUrl,
  createPresignedGetUrl,
  getS3Config,
  isS3Configured,
  listS3ObjectsByPrefix,
  readS3JsonObject
} from './s3Storage.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_PROJECT_ROOT = path.resolve(__dirname, '../..');
const DEFAULT_APK_UPSTREAM_ORIGIN = 'https://dailybikri.com';
const UPSTREAM_CACHE_TTL_MS = 5 * 60 * 1000;

let upstreamApkCache = {
  origin: '',
  expiresAt: 0,
  data: null,
};

/**
 * Format byte count into a concise human-readable size label.
 */
export function formatApkSize(bytes) {
  const num = Number(bytes);
  if (!Number.isFinite(num) || num <= 0) return null;
  if (num >= 1024 * 1024 * 1024) {
    return `${(num / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  if (num >= 1024 * 1024) {
    return `${(num / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(num / 1024))} KB`;
}

/**
 * Read mobile app metadata from mobile/app.json without throwing.
 */
export function readMobileManifest(projectRoot = DEFAULT_PROJECT_ROOT) {
  const fallback = {
    appName: 'DailyBikri',
    version: '1.0.2',
    versionCode: 3,
    packageName: 'com.dailybikri.app',
  };

  try {
    const manifestPath = path.join(projectRoot, 'mobile', 'app.json');
    if (!fs.existsSync(manifestPath)) return fallback;
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const expo = parsed?.expo || {};
    return {
      appName: String(expo.name || fallback.appName),
      version: String(expo.version || fallback.version),
      versionCode: Number(expo.android?.versionCode || fallback.versionCode) || fallback.versionCode,
      packageName: String(expo.android?.package || fallback.packageName),
    };
  } catch {
    return fallback;
  }
}

function listApkCandidatesInDir(dirPath) {
  if (!dirPath || !fs.existsSync(dirPath)) return [];
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (!entry.name.toLowerCase().endsWith('.apk')) continue;
      const fullPath = path.join(dirPath, entry.name);
      const stat = fs.statSync(fullPath);
      if (stat.size <= 0) continue;
      files.push({
        fileName: entry.name,
        localPath: fullPath,
        sizeBytes: stat.size,
        mtimeMs: stat.mtimeMs,
        updatedAt: stat.mtime.toISOString(),
      });
    }
    return files.sort((a, b) => b.mtimeMs - a.mtimeMs);
  } catch {
    return [];
  }
}

/**
 * Locate the newest built Android APK on disk (releases folder first, then mobile root).
 */
export function findLocalApk(projectRoot = DEFAULT_PROJECT_ROOT, explicitLocalPath = process.env.APK_LOCAL_PATH) {
  const customPath = String(explicitLocalPath || '').trim();
  if (customPath) {
    const resolvedCustom = path.isAbsolute(customPath)
      ? customPath
      : path.resolve(projectRoot, customPath);
    if (fs.existsSync(resolvedCustom)) {
      const stat = fs.statSync(resolvedCustom);
      if (stat.isFile() && stat.size > 0) {
        return {
          fileName: path.basename(resolvedCustom),
          localPath: resolvedCustom,
          sizeBytes: stat.size,
          mtimeMs: stat.mtimeMs,
          updatedAt: stat.mtime.toISOString(),
        };
      }
    }
  }

  const releaseCandidates = listApkCandidatesInDir(path.join(projectRoot, 'mobile', 'releases'));
  if (releaseCandidates.length > 0) {
    return releaseCandidates[0];
  }

  const mobileRootCandidates = listApkCandidatesInDir(path.join(projectRoot, 'mobile'));
  if (mobileRootCandidates.length > 0) {
    return mobileRootCandidates[0];
  }

  return null;
}

function inferFileNameFromUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    const segment = decodeURIComponent(path.posix.basename(parsed.pathname || ''));
    if (segment && segment.toLowerCase().endsWith('.apk')) {
      return segment;
    }
  } catch {
    // Ignore malformed URLs
  }
  return null;
}

function sanitizeHttpUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // Ignore invalid URL
  }
  return '';
}

function normalizeOrigin(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.origin;
    }
  } catch {
    // Ignore invalid URL
  }
  return '';
}

function normalizeHostname(rawHostOrUrl) {
  const raw = String(rawHostOrUrl || '').trim().toLowerCase();
  if (!raw) return '';
  try {
    const host = raw.includes('://') ? new URL(raw).hostname : raw.split('/')[0].split(':')[0];
    return host.replace(/^www\./, '');
  } catch {
    return '';
  }
}

async function fetchUpstreamApkInfo({
  upstreamOrigin,
  requestHost = '',
  fetchImpl = globalThis.fetch,
  bypassCache = false,
} = {}) {
  const cleanOrigin = normalizeOrigin(upstreamOrigin);
  if (!cleanOrigin || typeof fetchImpl !== 'function') return null;

  // Never query ourselves if the primary domain itself points to this runtime.
  const reqNormHost = normalizeHostname(requestHost);
  const upstreamNormHost = normalizeHostname(cleanOrigin);
  if (reqNormHost && upstreamNormHost && reqNormHost === upstreamNormHost) {
    return null;
  }

  const now = Date.now();
  if (
    !bypassCache &&
    upstreamApkCache.origin === cleanOrigin &&
    upstreamApkCache.expiresAt > now
  ) {
    return upstreamApkCache.data;
  }

  try {
    const res = await fetchImpl(`${cleanOrigin}/api/apk/latest`, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'DailyBikri-Web',
      },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(2500) : undefined,
    });

    if (!res.ok) {
      upstreamApkCache = { origin: cleanOrigin, expiresAt: now + 30 * 1000, data: null };
      return null;
    }

    const payload = await res.json();
    const apk = payload?.success ? payload?.apk : null;
    if (!apk?.hasDirectApk || apk.source === 'remote') {
      upstreamApkCache = { origin: cleanOrigin, expiresAt: now + 30 * 1000, data: null };
      return null;
    }

    const candidateDirect = sanitizeHttpUrl(apk.directUrl);
    const directUrl =
      candidateDirect && normalizeHostname(candidateDirect) !== reqNormHost
        ? candidateDirect
        : `${cleanOrigin}/api/apk/download`;

    const resolved = {
      appName: apk.appName || null,
      version: apk.version || null,
      versionCode: Number(apk.versionCode) || null,
      packageName: apk.packageName || null,
      fileName: apk.fileName ? String(apk.fileName) : null,
      sizeBytes: Number(apk.sizeBytes) > 0 ? Number(apk.sizeBytes) : null,
      sizeLabel: apk.sizeLabel || formatApkSize(apk.sizeBytes),
      updatedAt: apk.updatedAt || null,
      directUrl,
    };

    upstreamApkCache = {
      origin: cleanOrigin,
      expiresAt: now + UPSTREAM_CACHE_TTL_MS,
      data: resolved,
    };
    return resolved;
  } catch {
    upstreamApkCache = { origin: cleanOrigin, expiresAt: now + 30 * 1000, data: null };
    return null;
  }
}

let s3ApkCache = {
  signature: '',
  expiresAt: 0,
  data: null,
};

async function resolveS3ApkInfo({
  manifest,
  env = process.env,
  bypassCache = false,
} = {}) {
  if (env.APK_S3_ENABLED === 'false' || !isS3Configured(env)) {
    return null;
  }

  const cfg = getS3Config(env);
  const basePrefix = cfg.keyPrefix ? `${cfg.keyPrefix}/${cfg.apkPrefix}` : cfg.apkPrefix;
  const sig = `${cfg.bucket}:${basePrefix}:${cfg.publicBaseUrl}`;
  const now = Date.now();
  if (!bypassCache && s3ApkCache.signature === sig && s3ApkCache.expiresAt > now) {
    return s3ApkCache.data;
  }

  try {
    let manifestData = await readS3JsonObject(`${basePrefix}/latest.json`, { env });
    let apkKey = manifestData?.key ? String(manifestData.key).trim() : '';
    let fileName = manifestData?.fileName ? String(manifestData.fileName).trim() : '';
    let sizeBytes = Number(manifestData?.sizeBytes) > 0 ? Number(manifestData.sizeBytes) : null;
    let updatedAt = manifestData?.updatedAt || null;

    if (!apkKey) {
      const objects = await listS3ObjectsByPrefix(`${basePrefix}/`, { env, maxKeys: 100 });
      const apks = objects
        .filter((item) => item?.Key && String(item.Key).toLowerCase().endsWith('.apk') && Number(item.Size) > 0)
        .sort((a, b) => new Date(b.LastModified || 0).getTime() - new Date(a.LastModified || 0).getTime());
      if (apks[0]) {
        apkKey = apks[0].Key;
        fileName = path.posix.basename(apkKey);
        sizeBytes = Number(apks[0].Size) || null;
        updatedAt = apks[0].LastModified ? new Date(apks[0].LastModified).toISOString() : null;
      }
    }

    if (!apkKey) {
      s3ApkCache = { signature: sig, expiresAt: now + 30 * 1000, data: null };
      return null;
    }

    const safeFileName = fileName || path.posix.basename(apkKey) || `dailybikri-v${manifest.version}.apk`;
    const directUrl = cfg.publicBaseUrl
      ? buildPublicAssetUrl(apkKey, env)
      : await createPresignedGetUrl(apkKey, {
          expiresIn: 600,
          downloadFileName: safeFileName,
          contentType: 'application/vnd.android.package-archive',
          env,
        });

    const resolved = {
      available: true,
      hasDirectApk: true,
      source: 's3',
      appName: manifestData?.appName || manifest.appName,
      version: String(manifestData?.version || manifest.version),
      versionCode: Number(manifestData?.versionCode) || manifest.versionCode,
      packageName: manifestData?.packageName || manifest.packageName,
      fileName: safeFileName,
      sizeBytes,
      sizeLabel: formatApkSize(sizeBytes),
      updatedAt,
      downloadUrl: '/api/apk/download',
      directUrl,
    };

    s3ApkCache = {
      signature: sig,
      expiresAt: now + 60 * 1000,
      data: resolved,
    };
    return resolved;
  } catch {
    s3ApkCache = { signature: sig, expiresAt: now + 30 * 1000, data: null };
    return null;
  }
}

/**
 * Resolve the best available Android APK artifact metadata for web visitors.
 * Priority: explicit APK_DOWNLOAD_URL env -> S3 APK artifact -> local built APK (non-Vercel) -> upstream server fallback -> unavailable.
 */
export async function resolveLatestApkInfo({
  projectRoot = DEFAULT_PROJECT_ROOT,
  env = process.env,
  requestHost = '',
  fetchImpl = globalThis.fetch,
  bypassCache = false,
} = {}) {
  const manifest = readMobileManifest(projectRoot);
  const envUrl = sanitizeHttpUrl(env.APK_DOWNLOAD_URL);

  if (envUrl) {
    const sizeBytes = Number(env.APK_SIZE_BYTES) > 0 ? Number(env.APK_SIZE_BYTES) : null;
    return {
      available: true,
      hasDirectApk: true,
      source: 'env',
      appName: manifest.appName,
      version: String(env.APK_VERSION || manifest.version),
      versionCode: manifest.versionCode,
      packageName: manifest.packageName,
      fileName: String(env.APK_FILE_NAME || inferFileNameFromUrl(envUrl) || 'dailybikri-android.apk'),
      sizeBytes,
      sizeLabel: formatApkSize(sizeBytes),
      updatedAt: null,
      downloadUrl: '/api/apk/download',
      directUrl: envUrl,
    };
  }

  const s3Apk = await resolveS3ApkInfo({ manifest, env, bypassCache });
  if (s3Apk) {
    return s3Apk;
  }

  // Vercel Serverless Functions cannot bundle or stream >4.5 MB binaries directly.
  if (!env.VERCEL) {
    const localApk = findLocalApk(projectRoot, env.APK_LOCAL_PATH);
    if (localApk) {
      return {
        available: true,
        hasDirectApk: true,
        source: 'local',
        localPath: localApk.localPath,
        appName: manifest.appName,
        version: manifest.version,
        versionCode: manifest.versionCode,
        packageName: manifest.packageName,
        fileName: localApk.fileName,
        sizeBytes: localApk.sizeBytes,
        sizeLabel: formatApkSize(localApk.sizeBytes),
        updatedAt: localApk.updatedAt,
        downloadUrl: '/api/apk/download',
        directUrl: '/api/apk/download',
      };
    }
  }

  const upstreamOrigin = normalizeOrigin(
    env.APK_UPSTREAM_URL || (env.VERCEL ? DEFAULT_APK_UPSTREAM_ORIGIN : '')
  );
  if (upstreamOrigin) {
    const upstreamApk = await fetchUpstreamApkInfo({
      upstreamOrigin,
      requestHost,
      fetchImpl,
      bypassCache,
    });
    if (upstreamApk) {
      return {
        available: true,
        hasDirectApk: true,
        source: 'remote',
        appName: upstreamApk.appName || manifest.appName,
        version: upstreamApk.version || manifest.version,
        versionCode: upstreamApk.versionCode || manifest.versionCode,
        packageName: upstreamApk.packageName || manifest.packageName,
        fileName: upstreamApk.fileName || `dailybikri-v${manifest.version}.apk`,
        sizeBytes: upstreamApk.sizeBytes,
        sizeLabel: upstreamApk.sizeLabel,
        updatedAt: upstreamApk.updatedAt,
        downloadUrl: '/api/apk/download',
        directUrl: upstreamApk.directUrl,
      };
    }
  }

  return {
    available: false,
    hasDirectApk: false,
    source: 'unavailable',
    appName: manifest.appName,
    version: manifest.version,
    versionCode: manifest.versionCode,
    packageName: manifest.packageName,
    fileName: `dailybikri-v${manifest.version}.apk`,
    sizeBytes: null,
    sizeLabel: null,
    updatedAt: null,
    downloadUrl: null,
    directUrl: null,
  };
}
