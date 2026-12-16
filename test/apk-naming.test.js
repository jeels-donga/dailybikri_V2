import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { formatApkName } from '../mobile/scripts/apk-build.mjs';

// 1. Standard IST midday timestamp: 2026-11-30 12:05 IST -> dailybikri_V_30_11_26_12.apk
const middayUtc = new Date('2026-11-30T06:35:25.558Z');
assert.equal(formatApkName(middayUtc), 'dailybikri_V_30_11_26_12.apk');

// 2. IST midnight boundary: 2026-11-30 18:45 UTC = 2026-12-01 00:15 IST -> hour must be 00, not 24
const midnightIst = new Date('2026-11-30T18:45:00.000Z');
assert.equal(formatApkName(midnightIst), 'dailybikri_V_01_12_26_00.apk');

// 3. Prefix sanitization
assert.equal(formatApkName(middayUtc, 'dailybikri test!'), 'dailybikritest_V_30_11_26_12.apk');

// 4. Mobile package.json wiring checks
const mobilePkg = JSON.parse(fs.readFileSync(path.resolve('mobile/package.json'), 'utf8'));
assert.equal(mobilePkg.scripts['build:apk'], 'node scripts/apk-build.mjs build');
assert.equal(mobilePkg.scripts['download:apk'], 'node scripts/apk-build.mjs download');

console.log('✔ APK naming, midnight IST formatting, and script checks passed');
