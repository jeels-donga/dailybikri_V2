import { Appearance } from 'react-native';
import { ThemeMode } from '../types';

export const THEME_STORAGE_KEY = 'ezo_theme_prefs';
export const THEME_STORAGE_VERSION = 2;
export const LEGACY_DEFAULT_THEME_COLOR = '#18181b';

export const DAILYBIKRI_NAVY = '#022159';
export const DAILYBIKRI_ORANGE = '#fe6202';

export interface ThemePreset {
  id: string;
  name: string;
  hex: string;
  hoverHex: string;
  darkHex: string;
  darkHoverHex: string;
}

export const THEME_PRESETS: ThemePreset[] = [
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
export const DEFAULT_THEME_MODE: ThemeMode = 'light';

const LEGACY_PRESET_ID_MAP: Record<string, string> = {
  midnight: DEFAULT_THEME_COLOR,
  amber: '#ea580c',
};

export function sanitizeHexColor(input?: string): string {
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

export function resolveMigratedThemeColor(themeColor?: string, themeVersion?: number): string {
  if (!themeColor || typeof themeColor !== 'string') return DEFAULT_THEME_COLOR;
  const clean = sanitizeHexColor(themeColor);
  const version = Number(themeVersion || 1);
  if (version < THEME_STORAGE_VERSION && clean === LEGACY_DEFAULT_THEME_COLOR) {
    return DEFAULT_THEME_COLOR;
  }
  return clean;
}

export function isValidHexInput(input?: string): boolean {
  if (!input || typeof input !== 'string') return false;
  const trimmed = input.trim();
  return /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(trimmed);
}

export function sanitizeThemeMode(mode?: string): ThemeMode {
  if (mode === 'dark' || mode === 'system' || mode === 'light') return mode;
  return DEFAULT_THEME_MODE;
}

function hexToRgb(hex: string) {
  const clean = sanitizeHexColor(hex).slice(1);
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

function getLuminance({ r, g, b }: { r: number; g: number; b: number }): number {
  return (r * 299 + g * 587 + b * 114) / 1000;
}

function shiftBrightness(hex: string, delta: number): string {
  const { r, g, b } = hexToRgb(hex);
  return rgbToHex(r + delta, g + delta, b + delta);
}

export function getContrastForeground(hex: string): string {
  const lum = getLuminance(hexToRgb(hex));
  return lum >= 158 ? '#09090b' : '#ffffff';
}

export function resolveEffectiveMode(themeMode?: string): 'light' | 'dark' {
  const cleanMode = sanitizeThemeMode(themeMode);
  if (cleanMode === 'dark') return 'dark';
  if (cleanMode === 'light') return 'light';
  const systemScheme = Appearance.getColorScheme();
  return systemScheme === 'dark' ? 'dark' : 'light';
}

export interface ThemePalette {
  baseHex: string;
  presetName: string;
  accent: string;
  accentHover: string;
  accentFg: string;
  accentSoft: string;
  accentBorder: string;
  accentRing: string;
  headerBg: string;
  headerFg: string;
}

export function resolveThemePalette(themeColor?: string, isDark = false): ThemePalette {
  const baseHex = sanitizeHexColor(themeColor);
  const preset = THEME_PRESETS.find((p) => p.hex === baseHex);
  const baseRgb = hexToRgb(baseHex);
  const lum = getLuminance(baseRgb);
  const saturation = Math.max(baseRgb.r, baseRgb.g, baseRgb.b) - Math.min(baseRgb.r, baseRgb.g, baseRgb.b);

  const mixWithWhite = (rgb: { r: number; g: number; b: number }, ratio: number) =>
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

  const headerBg =
    baseHex === DEFAULT_THEME_COLOR
      ? isDark
        ? '#103475'
        : DAILYBIKRI_NAVY
      : isDark && lum < 45
      ? mixWithWhite(baseRgb, 0.2)
      : baseHex;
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

export function parseStoredThemePayload(raw?: string | null): {
  themeColor: string;
  themeMode: ThemeMode;
  migrated: boolean;
} {
  if (!raw) {
    return { themeColor: DEFAULT_THEME_COLOR, themeMode: DEFAULT_THEME_MODE, migrated: false };
  }
  const parsed = JSON.parse(raw) as {
    themeColor?: string;
    themeMode?: string;
    themeVersion?: number;
  };
  const version = Number(parsed?.themeVersion || 1);
  return {
    themeColor: resolveMigratedThemeColor(parsed?.themeColor, version),
    themeMode: sanitizeThemeMode(parsed?.themeMode),
    migrated: version < THEME_STORAGE_VERSION,
  };
}

export function getBrandDefaultTheme(): { themeColor: string; themeMode: ThemeMode } {
  return {
    themeColor: DEFAULT_THEME_COLOR,
    themeMode: DEFAULT_THEME_MODE,
  };
}

export function resolveSessionTheme({
  isAuthenticated,
  settings,
  storedTheme,
}: {
  isAuthenticated: boolean;
  settings?: { themeColor?: string; themeVersion?: number; themeMode?: string } | null;
  storedTheme?: { themeColor?: string; themeMode?: string } | null;
}): { themeColor: string; themeMode: ThemeMode } {
  if (!isAuthenticated) {
    return getBrandDefaultTheme();
  }
  return {
    themeColor: settings?.themeColor
      ? resolveMigratedThemeColor(settings.themeColor, settings.themeVersion)
      : storedTheme?.themeColor || DEFAULT_THEME_COLOR,
    themeMode: sanitizeThemeMode(settings?.themeMode || storedTheme?.themeMode),
  };
}

export interface SurfaceTokens {
  isDark: boolean;
  bg: string;
  card: string;
  cardSecondary: string;
  mutedBg: string;
  inputBg: string;
  border: string;
  borderStrong: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  darkBannerBg: string;
  darkBannerText: string;
  darkBannerMuted: string;
  emeraldText: string;
  emeraldBg: string;
  emeraldBorder: string;
  roseText: string;
  roseBg: string;
  roseBorder: string;
  amberText: string;
  amberBg: string;
  amberBorder: string;
  blueText: string;
  blueBg: string;
  blueBorder: string;
  purpleText: string;
  purpleBg: string;
  purpleBorder: string;
  palette: ThemePalette;
}

export function getSurfaceTokens(themeColor?: string, themeMode?: string): SurfaceTokens {
  const effectiveMode = resolveEffectiveMode(themeMode);
  const isDark = effectiveMode === 'dark';
  const palette = resolveThemePalette(themeColor, isDark);

  if (isDark) {
    return {
      isDark: true,
      bg: '#09090b',
      card: '#141419',
      cardSecondary: '#1b1b22',
      mutedBg: '#1f1f27',
      inputBg: '#1b1b22',
      border: '#272732',
      borderStrong: '#3a3a48',
      text: '#f3f4f6',
      textSecondary: '#e5e7eb',
      textMuted: '#9ca3af',
      darkBannerBg: '#111827',
      darkBannerText: '#ffffff',
      darkBannerMuted: '#9ca3af',
      emeraldText: '#6ee7b7',
      emeraldBg: 'rgba(16, 185, 129, 0.14)',
      emeraldBorder: 'rgba(16, 185, 129, 0.34)',
      roseText: '#fda4af',
      roseBg: 'rgba(244, 63, 94, 0.15)',
      roseBorder: 'rgba(244, 63, 94, 0.35)',
      amberText: '#fcd34d',
      amberBg: 'rgba(245, 158, 11, 0.14)',
      amberBorder: 'rgba(245, 158, 11, 0.35)',
      blueText: '#93c5fd',
      blueBg: 'rgba(59, 130, 246, 0.14)',
      blueBorder: 'rgba(59, 130, 246, 0.34)',
      purpleText: '#d8b4fe',
      purpleBg: 'rgba(168, 85, 247, 0.14)',
      purpleBorder: 'rgba(168, 85, 247, 0.35)',
      palette,
    };
  }

  return {
    isDark: false,
    bg: '#f3f4f6',
    card: '#ffffff',
    cardSecondary: '#f9fafb',
    mutedBg: '#e5e7eb',
    inputBg: '#f9fafb',
    border: '#e5e7eb',
    borderStrong: '#d1d5db',
    text: '#111827',
    textSecondary: '#374151',
    textMuted: '#6b7280',
    darkBannerBg: '#111827',
    darkBannerText: '#ffffff',
    darkBannerMuted: '#9ca3af',
    emeraldText: '#047857',
    emeraldBg: '#ecfdf5',
    emeraldBorder: '#a7f3d0',
    roseText: '#be123c',
    roseBg: '#fff1f2',
    roseBorder: '#fecdd3',
    amberText: '#b45309',
    amberBg: '#fffbeb',
    amberBorder: '#fde68a',
    blueText: '#1d4ed8',
    blueBg: '#eff6ff',
    blueBorder: '#bfdbfe',
    purpleText: '#7e22ce',
    purpleBg: '#faf5ff',
    purpleBorder: '#e9d5ff',
    palette,
  };
}
