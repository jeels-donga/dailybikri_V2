import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import {
  buildPublicAssetUrl,
  getS3Config,
  isS3Configured,
  uploadBufferToS3,
} from '../../server/utils/s3Storage.js';
import { findLocalApk, readMobileManifest } from '../../server/utils/apkRelease.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MOBILE_ROOT = path.resolve(__dirname, '..');
const PROJECT_ROOT = path.resolve(MOBILE_ROOT, '..');
const RELEASES_DIR = path.join(MOBILE_ROOT, 'releases');

function loadRootEnvIfPresent() {
  const envPath = path.join(PROJECT_ROOT, '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    const content = fs.readFileSync(envPath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore .env read errors
  }
}

/**
 * Formats an APK filename like `dailybikri_V_DD_MM_YY_HH.apk` in IST (`Asia/Kolkata`).
 */
export function formatApkName(date = new Date(), prefix = 'dailybikri') {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hour = map.hour === '24' ? '00' : map.hour;
  const cleanPrefix = String(prefix || 'dailybikri')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '');

  return `${cleanPrefix || 'dailybikri'}_V_${map.day}_${map.month}_${map.year}_${hour}.apk`;
}

function runEas(args, { capture = false } = {}) {
  const easArgs = ['eas-cli@latest', ...args];
  const command = process.platform === 'win32' ? 'cmd.exe' : 'npx';
  const spawnArgs =
    process.platform === 'win32' ? ['/d', '/s', '/c', 'npx', ...easArgs] : easArgs;

  const result = spawnSync(command, spawnArgs, {
    cwd: MOBILE_ROOT,
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf8',
    windowsHide: true,
  });
  if (result.error) {
    throw result.error;
  }
  return result;
}

function parseJsonOutput(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    throw new Error('EAS CLI returned empty JSON output.');
  }
  const startIdx = trimmed.indexOf('[');
  const objIdx = trimmed.indexOf('{');
  const jsonStart =
    startIdx === -1 ? objIdx : objIdx === -1 ? startIdx : Math.min(startIdx, objIdx);
  if (jsonStart === -1) {
    throw new Error(`Unexpected EAS CLI output:\n${trimmed}`);
  }
  return JSON.parse(trimmed.slice(jsonStart));
}

function fetchLatestFinishedBuild(profile = 'preview') {
  const res = runEas(
    [
      'build:list',
      '--platform',
      'android',
      '--profile',
      profile,
      '--status',
      'finished',
      '--limit',
      '1',
      '--json',
      '--non-interactive',
    ],
    { capture: true }
  );

  if (res.status !== 0) {
    throw new Error(res.stderr || res.stdout || `eas build:list exited with code ${res.status}`);
  }

  const parsed = parseJsonOutput(res.stdout);
  const builds = Array.isArray(parsed) ? parsed : [parsed];
  const latest = builds.find((b) => b && (b.artifacts?.buildUrl || b.artifacts?.applicationArchiveUrl));
  if (!latest) {
    throw new Error(`No finished Android build found for EAS profile "${profile}".`);
  }
  return latest;
}

async function downloadApk(url, destPath) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const tmpPath = `${destPath}.tmp`;

  try {
    const response = await fetch(url, { redirect: 'follow' });
    if (!response.ok || !response.body) {
      throw new Error(`Download failed with HTTP ${response.status} ${response.statusText}`);
    }

    await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(tmpPath));

    const stat = fs.statSync(tmpPath);
    if (!stat.size) {
      throw new Error('Downloaded APK file is empty.');
    }

    const fd = fs.openSync(tmpPath, 'r');
    const header = Buffer.alloc(2);
    fs.readSync(fd, header, 0, 2, 0);
    fs.closeSync(fd);
    if (header[0] !== 0x50 || header[1] !== 0x4b) {
      throw new Error('Downloaded file is not a valid APK/ZIP archive.');
    }

    fs.renameSync(tmpPath, destPath);
    return stat.size;
  } catch (err) {
    if (fs.existsSync(tmpPath)) {
      fs.rmSync(tmpPath, { force: true });
    }
    throw err;
  }
}

async function uploadApkToS3(apkPath, env = process.env) {
  if (!isS3Configured(env)) {
    throw new Error('S3 is not configured. Set S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY.');
  }
  const stat = fs.statSync(apkPath);
  const fileName = path.basename(apkPath);
  const manifest = readMobileManifest(PROJECT_ROOT);
  const cfg = getS3Config(env);
  const basePrefix = cfg.keyPrefix ? `${cfg.keyPrefix}/${cfg.apkPrefix}` : cfg.apkPrefix;
  const apkKey = `${basePrefix}/${fileName}`;
  const manifestKey = `${basePrefix}/latest.json`;
  const updatedAt = stat.mtime.toISOString();

  console.log(`[DailyBikri APK] Uploading ${fileName} (${(stat.size / (1024 * 1024)).toFixed(2)} MB) to s3://${cfg.bucket}/${apkKey}...`);
  await uploadBufferToS3(
    {
      key: apkKey,
      body: fs.createReadStream(apkPath),
      contentType: 'application/vnd.android.package-archive',
      cacheControl: 'public, max-age=31536000, immutable',
    },
    { env }
  );

  const latestPayload = {
    appName: manifest.appName,
    version: String(env.APK_VERSION || manifest.version),
    versionCode: manifest.versionCode,
    packageName: manifest.packageName,
    fileName,
    key: apkKey,
    sizeBytes: stat.size,
    updatedAt,
  };

  await uploadBufferToS3(
    {
      key: manifestKey,
      body: Buffer.from(JSON.stringify(latestPayload, null, 2)),
      contentType: 'application/json',
      cacheControl: 'no-cache, max-age=60',
    },
    { env }
  );

  const cdnUrl = cfg.publicBaseUrl ? buildPublicAssetUrl(apkKey, env) : `s3://${apkKey}`;
  console.log(`[DailyBikri APK] Uploaded to S3: ${cdnUrl}`);
  console.log(`[DailyBikri APK] Manifest updated: s3://${cfg.bucket}/${manifestKey}`);
  return { apkKey, manifestKey, cdnUrl };
}

async function main() {
  loadRootEnvIfPresent();
  const args = process.argv.slice(2);
  const mode = args.find((a) => !a.startsWith('--')) || 'build';
  const shouldUploadS3 =
    args.includes('--s3') ||
    process.env.APK_AUTO_UPLOAD_S3 === 'true' ||
    process.env.APK_AUTO_UPLOAD_S3 === '1';
  const profile = process.env.EAS_BUILD_PROFILE || 'preview';
  const prefix = process.env.APK_NAME_PREFIX || 'dailybikri';

  if (mode === 'upload') {
    const localApk = findLocalApk(PROJECT_ROOT, process.env.APK_LOCAL_PATH);
    if (!localApk) {
      throw new Error('No .apk file found in mobile/releases/. Build or download an APK first.');
    }
    await uploadApkToS3(localApk.localPath);
    return;
  }

  if (mode === 'local') {
    const apkName = formatApkName(new Date(), prefix);
    const destPath = path.join(RELEASES_DIR, apkName);
    fs.mkdirSync(RELEASES_DIR, { recursive: true });

    console.log(`[DailyBikri APK] Starting local EAS build -> ${destPath}`);
    const buildRes = runEas([
      'build',
      '--platform',
      'android',
      '--profile',
      profile,
      '--local',
      '--output',
      destPath,
    ]);
    if ((buildRes.status ?? 1) === 0 && shouldUploadS3 && fs.existsSync(destPath)) {
      await uploadApkToS3(destPath);
    }
    process.exit(buildRes.status ?? 1);
  }

  if (mode === 'build') {
    console.log(`[DailyBikri APK] Starting EAS Cloud build (profile: ${profile})...`);
    const buildRes = runEas(['build', '--platform', 'android', '--profile', profile, '--wait']);
    if (buildRes.status !== 0) {
      process.exit(buildRes.status ?? 1);
    }
  } else if (mode !== 'download') {
    console.error(`Unknown mode "${mode}". Use: build | download | local | upload`);
    process.exit(1);
  }

  console.log(`[DailyBikri APK] Fetching latest finished EAS Android build URL...`);
  const build = fetchLatestFinishedBuild(profile);
  const apkUrl = build.artifacts?.buildUrl || build.artifacts?.applicationArchiveUrl;
  const buildDate = build.completedAt ? new Date(build.completedAt) : new Date();
  const apkName = formatApkName(buildDate, prefix);
  const destPath = path.join(RELEASES_DIR, apkName);

  console.log(`[DailyBikri APK] Downloading build ${build.id} -> ${destPath}`);
  const sizeBytes = await downloadApk(apkUrl, destPath);
  const sizeMb = (sizeBytes / (1024 * 1024)).toFixed(2);
  console.log(`[DailyBikri APK] Saved ${apkName} (${sizeMb} MB)`);
  console.log(`[DailyBikri APK] Path: ${destPath}`);

  if (shouldUploadS3) {
    await uploadApkToS3(destPath);
  }
}

const isCliEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isCliEntry) {
  main().catch((err) => {
    console.error('[DailyBikri APK] Error:', err?.message || err);
    process.exit(1);
  });
}
