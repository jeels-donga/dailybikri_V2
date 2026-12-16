import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  findLocalApk,
  formatApkSize,
  readMobileManifest,
  resolveLatestApkInfo,
} from '../server/utils/apkRelease.js';

test('formatApkSize formats bytes consistently', () => {
  assert.equal(formatApkSize(0), null);
  assert.equal(formatApkSize(512 * 1024), '512 KB');
  assert.equal(formatApkSize(104196703), '99.4 MB');
});

test('readMobileManifest reads app metadata from mobile/app.json', () => {
  const manifest = readMobileManifest(path.resolve('.'));
  assert.equal(manifest.appName, 'DailyBikri');
  assert.equal(manifest.packageName, 'com.dailybikri.app');
  assert.ok(manifest.version.length > 0);
});

test('findLocalApk prefers newest APK in mobile/releases over older files', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dailybikri-apk-test-'));
  try {
    const mobileDir = path.join(tmpDir, 'mobile');
    const releasesDir = path.join(mobileDir, 'releases');
    fs.mkdirSync(releasesDir, { recursive: true });
    fs.writeFileSync(path.join(mobileDir, 'app.json'), JSON.stringify({
      expo: { name: 'DailyBikri', version: '1.0.2', android: { package: 'com.dailybikri.app', versionCode: 3 } }
    }));

    const oldApk = path.join(releasesDir, 'old.apk');
    const newApk = path.join(releasesDir, 'dailybikri_V_30_11_26_12.apk');
    fs.writeFileSync(oldApk, Buffer.from('PKold'));
    fs.writeFileSync(newApk, Buffer.from('PKnewer-binary'));

    const earlier = new Date('2026-11-29T10:00:00Z');
    const later = new Date('2026-11-30T12:00:00Z');
    fs.utimesSync(oldApk, earlier, earlier);
    fs.utimesSync(newApk, later, later);

    const found = findLocalApk(tmpDir);
    assert.ok(found);
    assert.equal(found.fileName, 'dailybikri_V_30_11_26_12.apk');
    assert.equal(found.localPath, newApk);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('resolveLatestApkInfo resolves env override, local APK, and unavailable fallback accurately', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dailybikri-apk-resolve-'));
  try {
    const mobileDir = path.join(tmpDir, 'mobile');
    const releasesDir = path.join(mobileDir, 'releases');
    fs.mkdirSync(releasesDir, { recursive: true });
    fs.writeFileSync(path.join(mobileDir, 'app.json'), JSON.stringify({
      expo: { name: 'DailyBikri', version: '1.0.2', android: { package: 'com.dailybikri.app', versionCode: 3 } }
    }));

    // 1. No local APK and no APK_DOWNLOAD_URL -> unavailable state without GitHub fallback
    const fallbackInfo = await resolveLatestApkInfo({
      projectRoot: tmpDir,
      env: {},
    });
    assert.equal(fallbackInfo.available, false);
    assert.equal(fallbackInfo.hasDirectApk, false);
    assert.equal(fallbackInfo.source, 'unavailable');
    assert.equal(fallbackInfo.downloadUrl, null);
    assert.equal(fallbackInfo.directUrl, null);
    assert.equal('releasePageUrl' in fallbackInfo, false);

    // 2. Explicit APK_DOWNLOAD_URL override takes priority
    const envInfo = await resolveLatestApkInfo({
      projectRoot: tmpDir,
      env: {
        APK_DOWNLOAD_URL: 'https://cdn.example.com/dailybikri-latest.apk',
        APK_VERSION: '1.0.5',
      },
    });
    assert.equal(envInfo.available, true);
    assert.equal(envInfo.hasDirectApk, true);
    assert.equal(envInfo.source, 'env');
    assert.equal(envInfo.fileName, 'dailybikri-latest.apk');
    assert.equal(envInfo.version, '1.0.5');
    assert.equal(envInfo.downloadUrl, '/api/apk/download');
    assert.equal(envInfo.directUrl, 'https://cdn.example.com/dailybikri-latest.apk');

    // 3. Local APK file on disk resolves without needing remote URL
    const localApkPath = path.join(releasesDir, 'dailybikri_V_30_11_26_12.apk');
    fs.writeFileSync(localApkPath, Buffer.alloc(2 * 1024 * 1024, 1));
    const localInfo = await resolveLatestApkInfo({
      projectRoot: tmpDir,
      env: {},
    });
    assert.equal(localInfo.available, true);
    assert.equal(localInfo.hasDirectApk, true);
    assert.equal(localInfo.source, 'local');
    assert.equal(localInfo.fileName, 'dailybikri_V_30_11_26_12.apk');
    assert.equal(localInfo.sizeLabel, '2.0 MB');
    assert.equal(localInfo.downloadUrl, '/api/apk/download');

    // 4. On Vercel, skips local streaming and resolves upstream APK with self-loop guard
    let upstreamFetchCalls = 0;
    const upstreamFetch = async (url) => {
      upstreamFetchCalls += 1;
      assert.equal(url, 'https://dailybikri.com/api/apk/latest');
      return {
        ok: true,
        json: async () => ({
          success: true,
          apk: {
            available: true,
            hasDirectApk: true,
            source: 'local',
            appName: 'DailyBikri',
            version: '1.0.2',
            versionCode: 3,
            packageName: 'com.dailybikri.app',
            fileName: 'dailybikri_V_30_11_26_12.apk',
            sizeBytes: 104196703,
            sizeLabel: '99.4 MB',
            updatedAt: '2026-12-03T10:45:10.986Z',
            downloadUrl: '/api/apk/download',
            directUrl: '/api/apk/download',
          },
        }),
      };
    };

    const vercelInfo = await resolveLatestApkInfo({
      projectRoot: tmpDir,
      env: { VERCEL: '1' },
      requestHost: 'dailybikri.vercel.app',
      fetchImpl: upstreamFetch,
      bypassCache: true,
    });
    assert.equal(upstreamFetchCalls, 1);
    assert.equal(vercelInfo.available, true);
    assert.equal(vercelInfo.hasDirectApk, true);
    assert.equal(vercelInfo.source, 'remote');
    assert.equal(vercelInfo.fileName, 'dailybikri_V_30_11_26_12.apk');
    assert.equal(vercelInfo.sizeLabel, '99.4 MB');
    assert.equal(vercelInfo.downloadUrl, '/api/apk/download');
    assert.equal(vercelInfo.directUrl, 'https://dailybikri.com/api/apk/download');

    // Self-loop guard: never call dailybikri.com if requestHost is already dailybikri.com
    const selfLoopInfo = await resolveLatestApkInfo({
      projectRoot: tmpDir,
      env: { VERCEL: '1' },
      requestHost: 'www.dailybikri.com',
      fetchImpl: async () => {
        throw new Error('Upstream fetch should not run on matching host');
      },
      bypassCache: true,
    });
    assert.equal(selfLoopInfo.available, false);
    assert.equal(selfLoopInfo.hasDirectApk, false);
    assert.equal(selfLoopInfo.source, 'unavailable');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
