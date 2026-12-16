export const THEME_STORAGE_KEY = 'ezo_theme_prefs';
export const THEME_STORAGE_VERSION = 2;
export const LEGACY_DEFAULT_THEME_COLOR = '#18181b';

export const DAILYBIKRI_NAVY = '#022159';
export const DAILYBIKRI_ORANGE = '#fe6202';

export const THEME_PRESETS = [
  {
    id: 'navy',
    name: 'DailyBikri Navy',
    hex: DAILYBIKRI_NAVY,
    hoverHex: '#063380',
    darkHex: '#356fe0',
    darkHoverHex: '#275ec9',
  },
  {
    id: 'orange',
    name: 'DailyBikri Orange',
    hex: DAILYBIKRI_ORANGE,
    hoverHex: '#dc5300',
    darkHex: '#ff7017',
    darkHoverHex: '#fe6202',
  },
  {
    id: 'royal',
    name: 'Royal Blue',
    hex: '#2563eb',
    hoverHex: '#1d4ed8',
    darkHex: '#3b82f6',
    darkHoverHex: '#2563eb',
  },
  {
    id: 'indigo',
    name: 'Indigo',
    hex: '#4f46e5',
    hoverHex: '#4338ca',
    darkHex: '#6366f1',
    darkHoverHex: '#4f46e5',
  },
  {
    id: 'emerald',
    name: 'Emerald Green',
    hex: '#059669',
    hoverHex: '#047857',
    darkHex: '#10b981',
    darkHoverHex: '#059669',
  },
  {
    id: 'teal',
    name: 'Ocean Teal',
    hex: '#0d9488',
    hoverHex: '#0f766e',
    darkHex: '#14b8a6',
    darkHoverHex: '#0d9488',
  },
  {
    id: 'violet',
    name: 'Royal Violet',
    hex: '#7c3aed',
    hoverHex: '#6d28d9',
    darkHex: '#8b5cf6',
    darkHoverHex: '#7c3aed',
  },
  {
    id: 'rose',
    name: 'Crimson Rose',
    hex: '#e11d48',
    hoverHex: '#be123c',
    darkHex: '#f43f5e',
    darkHoverHex: '#e11d48',
  },
];

export const DEFAULT_THEME_COLOR = DAILYBIKRI_NAVY;
export const DEFAULT_THEME_MODE = 'light';

const LEGACY_PRESET_ID_MAP = {
  midnight: DEFAULT_THEME_COLOR,
  amber: '#ea580c',
};

export function sanitizeHexColor(input) {
  if (!input || typeof input !== 'string') return DEFAULT_THEME_COLOR;
  let trimmed = input.trim().toLowerCase();
  const presetById = THEME_PRESETS.find((p) => p.id === trimmed);
  if (presetById) return presetById.hex;
  if (LEGACY_PRESET_ID_MAP[trimmed]) return LEGACY_PRESET_ID_MAP[trimmed];
  if (!trimmed.startsWith('#') && /^[0-9a-f]{3}([0-9a-f]{3})?$/.test(trimmed)) {
    trimmed = `#${trimmed}`;
  }
  if (/^#[0-9a-f]{6}$/.test(trimmed)) return trimmed;
  if (/^#[0-9a-f]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return DEFAULT_THEME_COLOR;
}

export function resolveMigratedThemeColor(themeColor, themeVersion) {
  if (!themeColor || typeof themeColor !== 'string') return DEFAULT_THEME_COLOR;
  const clean = sanitizeHexColor(themeColor);
  const version = Number(themeVersion || 1);
  if (version < THEME_STORAGE_VERSION && clean === LEGACY_DEFAULT_THEME_COLOR) {
    return DEFAULT_THEME_COLOR;
  }
  return clean;
}

export function isValidHexInput(input) {
  if (!input || typeof input !== 'string') return false;
  const trimmed = input.trim();
  return /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(trimmed);
}

export function sanitizeThemeMode(mode) {
  if (mode === 'dark' || mode === 'system' || mode === 'light') return mode;
  return DEFAULT_THEME_MODE;
}

function hexToRgb(hex) {
  const clean = sanitizeHexColor(hex).slice(1);
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function rgbToHex(r, g, b) {
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

function getLuminance({ r, g, b }) {
  return (r * 299 + g * 587 + b * 114) / 1000;
}

function shiftBrightness(hex, delta) {
  const { r, g, b } = hexToRgb(hex);
  return rgbToHex(r + delta, g + delta, b + delta);
}

export function getContrastForeground(hex) {
  const lum = getLuminance(hexToRgb(hex));
  return lum >= 158 ? '#09090b' : '#ffffff';
}

export function resolveEffectiveMode(themeMode) {
  const cleanMode = sanitizeThemeMode(themeMode);
  if (cleanMode === 'dark') return 'dark';
  if (cleanMode === 'light') return 'light';
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function resolveThemePalette(themeColor, isDark = false) {
  const baseHex = sanitizeHexColor(themeColor);
  const preset = THEME_PRESETS.find((p) => p.hex === baseHex);
  const baseRgb = hexToRgb(baseHex);
  const lum = getLuminance(baseRgb);
  const saturation = Math.max(baseRgb.r, baseRgb.g, baseRgb.b) - Math.min(baseRgb.r, baseRgb.g, baseRgb.b);

  const mixWithWhite = (rgb, ratio) =>
    rgbToHex(
      rgb.r + (255 - rgb.r) * ratio,
      rgb.g + (255 - rgb.g) * ratio,
      rgb.b + (255 - rgb.b) * ratio
    );

  let accent = baseHex;
  let accentHover = lum > 180 ? shiftBrightness(baseHex, -22) : shiftBrightness(baseHex, -18);

  if (preset) {
    accent = isDark ? preset.darkHex : preset.hex;
    accentHover = isDark ? preset.darkHoverHex : preset.hoverHex;
  } else if (isDark) {
    // Keep custom colors recognizable on dark cards without turning chromatic dark shades white
    if (saturation < 16 && lum < 55) {
      accent = '#f4f4f5';
      accentHover = '#e4e4e7';
    } else if (lum < 55) {
      accent = mixWithWhite(baseRgb, 0.42);
      accentHover = mixWithWhite(baseRgb, 0.3);
    } else if (lum < 105) {
      accent = mixWithWhite(baseRgb, 0.22);
      accentHover = baseHex;
    } else {
      accentHover = shiftBrightness(baseHex, -18);
    }
  } else {
    if (lum > 220) {
      accentHover = shiftBrightness(baseHex, -24);
    } else if (lum < 45) {
      accentHover = shiftBrightness(baseHex, 20);
    }
  }

  const accentFg = getContrastForeground(accent);
  const { r, g, b } = hexToRgb(accent);
  const softAlpha = isDark ? 0.18 : 0.1;
  const borderAlpha = isDark ? 0.38 : 0.25;
  const ringAlpha = isDark ? 0.35 : 0.22;

  // Header tint for branded headers (e.g. POS Sales Return header)
  const headerBg = baseHex === DEFAULT_THEME_COLOR
    ? (isDark ? '#103475' : DAILYBIKRI_NAVY)
    : (isDark && lum < 45 ? mixWithWhite(baseRgb, 0.2) : baseHex);
  const headerFg = getContrastForeground(headerBg);

  return {
    baseHex,
    presetName: preset?.name || 'Custom Color',
    accent,
    accentHover,
    accentFg,
    accentSoft: `rgba(${r}, ${g}, ${b}, ${softAlpha})`,
    accentBorder: `rgba(${r}, ${g}, ${b}, ${borderAlpha})`,
    accentRing: `rgba(${r}, ${g}, ${b}, ${ringAlpha})`,
    headerBg,
    headerFg,
  };
}

export function parseStoredThemePayload(raw) {
  if (!raw) {
    return { themeColor: DEFAULT_THEME_COLOR, themeMode: DEFAULT_THEME_MODE, migrated: false };
  }
  const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const version = Number(parsed?.themeVersion || 1);
  const themeColor = resolveMigratedThemeColor(parsed?.themeColor, version);
  const themeMode = sanitizeThemeMode(parsed?.themeMode);
  return {
    themeColor,
    themeMode,
    migrated: version < THEME_STORAGE_VERSION,
  };
}

export function loadStoredTheme() {
  if (typeof window === 'undefined') {
    return { themeColor: DEFAULT_THEME_COLOR, themeMode: DEFAULT_THEME_MODE };
  }
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (!raw) return { themeColor: DEFAULT_THEME_COLOR, themeMode: DEFAULT_THEME_MODE };
    const { themeColor, themeMode, migrated } = parseStoredThemePayload(raw);
    if (migrated) {
      saveStoredTheme({ themeColor, themeMode });
    }
    return { themeColor, themeMode };
  } catch {
    return { themeColor: DEFAULT_THEME_COLOR, themeMode: DEFAULT_THEME_MODE };
  }
}

export function getBrandDefaultTheme() {
  return {
    themeColor: DEFAULT_THEME_COLOR,
    themeMode: DEFAULT_THEME_MODE,
  };
}

export function resolveSessionTheme({ isAuthenticated, settings, storedTheme } = {}) {
  if (!isAuthenticated) {
    return getBrandDefaultTheme();
  }
  return {
    themeColor: settings?.themeColor
      ? resolveMigratedThemeColor(settings.themeColor, settings.themeVersion)
      : (storedTheme?.themeColor || DEFAULT_THEME_COLOR),
    themeMode: sanitizeThemeMode(settings?.themeMode || storedTheme?.themeMode),
  };
}

export function clearStoredTheme() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(THEME_STORAGE_KEY);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function saveStoredTheme({ themeColor, themeMode }) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      THEME_STORAGE_KEY,
      JSON.stringify({
        themeColor: sanitizeHexColor(themeColor),
        themeMode: sanitizeThemeMode(themeMode),
        themeVersion: THEME_STORAGE_VERSION,
      })
    );
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function applyTheme({ themeColor, themeMode } = {}, { persistLocal = true } = {}) {
  const cleanColor = sanitizeHexColor(themeColor);
  const cleanMode = sanitizeThemeMode(themeMode);

  if (typeof document === 'undefined') {
    return { cleanColor, cleanMode, effectiveMode: 'light' };
  }

  const effectiveMode = resolveEffectiveMode(cleanMode);
  const isDark = effectiveMode === 'dark';
  const palette = resolveThemePalette(cleanColor, isDark);

  const root = document.documentElement;
  root.classList.toggle('dark', isDark);
  root.classList.toggle('light', !isDark);
  root.dataset.themeMode = effectiveMode;
  root.dataset.themePreference = cleanMode;
  root.style.colorScheme = effectiveMode;

  root.style.setProperty('--ezo-accent', palette.accent);
  root.style.setProperty('--ezo-accent-hover', palette.accentHover);
  root.style.setProperty('--ezo-accent-fg', palette.accentFg);
  root.style.setProperty('--ezo-accent-soft', palette.accentSoft);
  root.style.setProperty('--ezo-accent-border', palette.accentBorder);
  root.style.setProperty('--ezo-accent-ring', palette.accentRing);
  root.style.setProperty('--ezo-accent-raw', palette.baseHex);
  root.style.setProperty('--ezo-header-bg', palette.headerBg);
  root.style.setProperty('--ezo-header-fg', palette.headerFg);

  if (persistLocal) {
    saveStoredTheme({ themeColor: cleanColor, themeMode: cleanMode });
  }

  return { cleanColor, cleanMode, effectiveMode, palette };
}
