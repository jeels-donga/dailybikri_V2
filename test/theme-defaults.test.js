import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  DAILYBIKRI_NAVY,
  DAILYBIKRI_ORANGE,
  DEFAULT_THEME_COLOR,
  DEFAULT_THEME_MODE,
  LEGACY_DEFAULT_THEME_COLOR,
  THEME_PRESETS,
  THEME_STORAGE_KEY,
  THEME_STORAGE_VERSION,
  clearStoredTheme,
  getBrandDefaultTheme,
  getContrastForeground,
  loadStoredTheme,
  parseStoredThemePayload,
  resolveMigratedThemeColor,
  resolveSessionTheme,
  resolveThemePalette,
  sanitizeHexColor,
} from '../src/utils/theme.js';

test('default theme color matches DailyBikri logo navy and includes orange preset', () => {
  const logoSvg = fs.readFileSync(path.resolve('public/logo.svg'), 'utf8');
  const wordmarkSvg = fs.readFileSync(path.resolve('public/dailybikri-logo.svg'), 'utf8');

  assert.equal(DAILYBIKRI_NAVY, '#022159');
  assert.equal(DAILYBIKRI_ORANGE, '#fe6202');
  assert.equal(DEFAULT_THEME_COLOR, DAILYBIKRI_NAVY);
  assert.equal(DEFAULT_THEME_MODE, 'light');
  assert.match(logoSvg, /#022159/i);
  assert.match(logoSvg, /#FE6202/i);
  assert.match(wordmarkSvg, /#022159/i);
  assert.match(wordmarkSvg, /#FE6202/i);

  assert.equal(THEME_PRESETS[0].id, 'navy');
  assert.equal(THEME_PRESETS[0].hex, DAILYBIKRI_NAVY);
  assert.equal(THEME_PRESETS[1].id, 'orange');
  assert.equal(THEME_PRESETS[1].hex, DAILYBIKRI_ORANGE);
});

test('palette resolves DailyBikri Navy cleanly for light and dark UI', () => {
  const lightPalette = resolveThemePalette(DEFAULT_THEME_COLOR, false);
  assert.equal(lightPalette.baseHex, '#022159');
  assert.equal(lightPalette.accent, '#022159');
  assert.equal(lightPalette.accentFg, '#ffffff');
  assert.equal(lightPalette.headerBg, '#022159');
  assert.equal(lightPalette.headerFg, '#ffffff');
  assert.equal(lightPalette.presetName, 'DailyBikri Navy');

  const darkPalette = resolveThemePalette(DEFAULT_THEME_COLOR, true);
  assert.equal(darkPalette.baseHex, '#022159');
  assert.equal(darkPalette.accent, '#356fe0');
  assert.equal(darkPalette.accentFg, '#ffffff');
  assert.equal(darkPalette.headerBg, '#103475');
  assert.equal(getContrastForeground(darkPalette.accent), '#ffffff');
});

test('legacy #18181b theme migrates to logo color while preserving intentional custom colors', () => {
  // Unversioned legacy default -> migrates to DailyBikri Navy
  assert.equal(resolveMigratedThemeColor(LEGACY_DEFAULT_THEME_COLOR), DEFAULT_THEME_COLOR);
  assert.equal(resolveMigratedThemeColor('#18181b', 1), DEFAULT_THEME_COLOR);

  // Unversioned non-default user selection -> preserved
  assert.equal(resolveMigratedThemeColor('#059669'), '#059669');
  assert.equal(resolveMigratedThemeColor('#fe6202', 1), '#fe6202');

  // Versioned explicit selection of #18181b after migration -> preserved
  assert.equal(resolveMigratedThemeColor('#18181b', THEME_STORAGE_VERSION), '#18181b');
  assert.equal(sanitizeHexColor('#18181b'), '#18181b');
  assert.equal(sanitizeHexColor('midnight'), DEFAULT_THEME_COLOR);

  const legacyPayload = parseStoredThemePayload(
    JSON.stringify({ themeColor: '#18181b', themeMode: 'dark' })
  );
  assert.deepEqual(legacyPayload, {
    themeColor: '#022159',
    themeMode: 'dark',
    migrated: true,
  });

  const customPayload = parseStoredThemePayload(
    JSON.stringify({ themeColor: '#059669', themeMode: 'light' })
  );
  assert.deepEqual(customPayload, {
    themeColor: '#059669',
    themeMode: 'light',
    migrated: true,
  });

  const v2CustomDarkPayload = parseStoredThemePayload(
    JSON.stringify({
      themeColor: '#18181b',
      themeMode: 'light',
      themeVersion: THEME_STORAGE_VERSION,
    })
  );
  assert.deepEqual(v2CustomDarkPayload, {
    themeColor: '#18181b',
    themeMode: 'light',
    migrated: false,
  });
});

test('loadStoredTheme migrates legacy localStorage value and persists version 2', () => {
  const store = new Map([
    [THEME_STORAGE_KEY, JSON.stringify({ themeColor: '#18181b', themeMode: 'light' })],
  ]);
  const prevWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    },
  };

  try {
    const loaded = loadStoredTheme();
    assert.deepEqual(loaded, { themeColor: '#022159', themeMode: 'light' });
    const persisted = JSON.parse(store.get(THEME_STORAGE_KEY));
    assert.deepEqual(persisted, {
      themeColor: '#022159',
      themeMode: 'light',
      themeVersion: THEME_STORAGE_VERSION,
    });
  } finally {
    globalThis.window = prevWindow;
  }
});

test('unauthenticated sessions (login/signup) always use logo brand theme instead of cached store color', () => {
  assert.deepEqual(getBrandDefaultTheme(), {
    themeColor: '#022159',
    themeMode: 'light',
  });

  // Even if another store saved Ocean Teal (#0d9488) and dark mode before logging out,
  // unauthenticated Login/Signup views must resolve strictly to DailyBikri logo defaults.
  assert.deepEqual(
    resolveSessionTheme({
      isAuthenticated: false,
      settings: { themeColor: '#0d9488', themeMode: 'dark', themeVersion: 2 },
      storedTheme: { themeColor: '#0d9488', themeMode: 'dark' },
    }),
    { themeColor: '#022159', themeMode: 'light' }
  );

  // Authenticated sessions restore that store's configured theme
  assert.deepEqual(
    resolveSessionTheme({
      isAuthenticated: true,
      settings: { themeColor: '#0d9488', themeMode: 'dark', themeVersion: 2 },
    }),
    { themeColor: '#0d9488', themeMode: 'dark' }
  );

  // clearStoredTheme removes cached store theme on logout
  const store = new Map([
    [THEME_STORAGE_KEY, JSON.stringify({ themeColor: '#0d9488', themeMode: 'dark', themeVersion: 2 })],
  ]);
  const prevWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
  };
  try {
    clearStoredTheme();
    assert.equal(store.has(THEME_STORAGE_KEY), false);
  } finally {
    globalThis.window = prevWindow;
  }
});

test('backend, CSS, HTML, and mobile theme defaults stay aligned with logo navy', () => {
  const schemaSql = fs.readFileSync(path.resolve('server-mysql/migrations/001_initial_schema.sql'), 'utf8');
  assert.match(schemaSql, /CREATE TABLE IF NOT EXISTS settings[\s\S]*?\btheme_color\s+VARCHAR\(20\)\s+NOT NULL\s+DEFAULT\s+'#022159'/);

  const indexCss = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
  assert.match(indexCss, /--ezo-accent:\s*#022159;/);
  assert.match(indexCss, /--ezo-header-bg:\s*#022159;/);

  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  assert.match(indexHtml, /<meta\s+name="theme-color"\s+content="#022159"\s*\/>/);
  assert.match(indexHtml, /<script\s+src="\/theme-init\.js"\s*><\/script>/);

  const themeInitJs = fs.readFileSync(path.resolve('public/theme-init.js'), 'utf8');
  assert.match(themeInitJs, /localStorage\.getItem\('ezo_token'\)/);

  const mainJsx = fs.readFileSync(path.resolve('src/main.jsx'), 'utf8');
  assert.match(mainJsx, /ezo_token/);
  assert.match(mainJsx, /getBrandDefaultTheme/);

  const appJsx = fs.readFileSync(path.resolve('src/App.jsx'), 'utf8');
  assert.match(appJsx, /clearStoredTheme/);
  assert.match(appJsx, /resolveSessionTheme/);

  const mobileTheme = fs.readFileSync(path.resolve('mobile/src/utils/theme.ts'), 'utf8');
  assert.match(mobileTheme, /DAILYBIKRI_NAVY = '#022159'/);
  assert.match(mobileTheme, /DAILYBIKRI_ORANGE = '#fe6202'/);
  assert.match(mobileTheme, /DEFAULT_THEME_COLOR = DAILYBIKRI_NAVY/);
  assert.match(mobileTheme, /resolveSessionTheme/);

  const mobileApp = fs.readFileSync(path.resolve('mobile/App.tsx'), 'utf8');
  assert.match(mobileApp, /clearStoredTheme/);
  assert.match(mobileApp, /getBrandDefaultTheme/);

  const mobileContext = fs.readFileSync(path.resolve('mobile/src/context/ThemeContext.tsx'), 'utf8');
  assert.match(mobileContext, /getAuthToken/);

  const settingsRoutes = fs.readFileSync(path.resolve('server-mysql/routes/settings.js'), 'utf8');
  assert.match(settingsRoutes, /BRAND_DEFAULT_THEME_COLOR = '#022159'/);
  assert.match(settingsRoutes, /ensureMigratedStoreSettings/);
});
