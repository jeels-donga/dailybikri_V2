import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import {
  DEFAULT_THEME_COLOR,
  DEFAULT_THEME_MODE,
  parseStoredThemePayload,
  sanitizeHexColor,
  sanitizeThemeMode,
  THEME_STORAGE_VERSION,
} from '../utils/theme';
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_STORAGE_KEY,
  parseStoredLanguagePayload,
  sanitizeLanguage,
  type StoredLanguageMeta,
} from '../i18n';
import { AppLanguage, ThemeMode } from '../types';

// Injected at bundle time by Metro/React Native; declared here so single-file/IDE TS checks also see it.
declare const __DEV__: boolean | undefined;

const TOKEN_KEY = 'ezo_token';
const SERVER_URL_KEY = 'ezo_server_url';
const THEME_KEY = 'ezo_theme_prefs';
const LANGUAGE_KEY = LANGUAGE_STORAGE_KEY;

export const PRODUCTION_API_URL = 'https://dailybikri.com';

let cachedAuthToken: string | undefined;
let cachedServerUrl: string | undefined;

export function normalizeBaseUrl(raw?: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  let clean = trimmed.replace(/\/+$/, '');
  if (clean.endsWith('/api')) {
    clean = clean.slice(0, -4);
  }
  if (!/^https?:\/\//i.test(clean)) {
    const isLocalTarget =
      /^(localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(clean);
    clean = `${isLocalTarget ? 'http' : 'https'}://${clean}`;
  }
  return clean;
}

export function getDefaultApiBaseUrl(): string {
  const envUrl = normalizeBaseUrl(process.env.EXPO_PUBLIC_API_URL);
  if (envUrl && !envUrl.includes('localhost') && !envUrl.includes('127.0.0.1')) {
    return envUrl;
  }

  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const webHost = window.location?.hostname || '';
    const isLocalHost =
      !webHost ||
      webHost === 'localhost' ||
      webHost === '127.0.0.1' ||
      /^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\./.test(webHost);
    if (!isLocalHost && window.location?.origin) {
      return window.location.origin;
    }
    return envUrl || `http://${webHost || 'localhost'}:5001`;
  }

  // Extract Metro / Expo dev server host LAN IP so physical devices reach local Express (:5001) automatically
  const hostUri =
    Constants.expoConfig?.hostUri ||
    (Constants as unknown as { manifest2?: { extra?: { expoClient?: { hostUri?: string } } } })
      ?.manifest2?.extra?.expoClient?.hostUri ||
    '';

  if (hostUri) {
    const host = hostUri.split(':')[0];
    if (host && host !== 'localhost' && host !== '127.0.0.1') {
      return `http://${host}:5001`;
    }
  }

  if (typeof __DEV__ !== 'undefined' && !__DEV__) {
    return envUrl || PRODUCTION_API_URL;
  }

  if (Platform.OS === 'android') {
    return 'http://10.0.2.2:5001';
  }
  return envUrl || 'http://localhost:5001';
}

export async function getAuthToken(): Promise<string> {
  if (cachedAuthToken !== undefined) {
    return cachedAuthToken;
  }
  if (Platform.OS !== 'web') {
    try {
      const secureVal = await SecureStore.getItemAsync(TOKEN_KEY);
      if (secureVal) {
        cachedAuthToken = secureVal;
        AsyncStorage.removeItem(TOKEN_KEY).catch(() => {});
        return secureVal;
      }
      // Migrate any legacy token stored in AsyncStorage into SecureStore, then delete plaintext copy
      const legacyVal = (await AsyncStorage.getItem(TOKEN_KEY)) || '';
      if (legacyVal) {
        await SecureStore.setItemAsync(TOKEN_KEY, legacyVal);
        await AsyncStorage.removeItem(TOKEN_KEY);
        cachedAuthToken = legacyVal;
        return legacyVal;
      }
      cachedAuthToken = '';
      return '';
    } catch {
      // Fall back to AsyncStorage only when SecureStore is unavailable
    }
  }
  try {
    const val = (await AsyncStorage.getItem(TOKEN_KEY)) || '';
    cachedAuthToken = val;
    return val;
  } catch {
    return '';
  }
}

export async function setAuthToken(token: string): Promise<void> {
  cachedAuthToken = token || '';
  if (Platform.OS !== 'web') {
    try {
      if (token) {
        await SecureStore.setItemAsync(TOKEN_KEY, token);
      } else {
        await SecureStore.deleteItemAsync(TOKEN_KEY);
      }
      // Always remove any plaintext AsyncStorage token copy on native devices
      await AsyncStorage.removeItem(TOKEN_KEY).catch(() => {});
      return;
    } catch {
      // Fall back to AsyncStorage only on unsupported environments
    }
  }
  try {
    if (token) {
      await AsyncStorage.setItem(TOKEN_KEY, token);
    } else {
      await AsyncStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // Ignore AsyncStorage errors
  }
}

export async function clearAuthToken(): Promise<void> {
  await setAuthToken('');
}

export async function getStoredServerUrl(): Promise<string> {
  if (cachedServerUrl !== undefined) {
    return cachedServerUrl;
  }
  try {
    const val = await AsyncStorage.getItem(SERVER_URL_KEY);
    const normalized = normalizeBaseUrl(val || '');
    cachedServerUrl = normalized;
    return normalized;
  } catch {
    return '';
  }
}

export async function loadStoredTheme(): Promise<{
  themeColor: string;
  themeMode: ThemeMode;
}> {
  try {
    const raw = await AsyncStorage.getItem(THEME_KEY);
    if (!raw) {
      return { themeColor: DEFAULT_THEME_COLOR, themeMode: DEFAULT_THEME_MODE };
    }
    const { themeColor, themeMode, migrated } = parseStoredThemePayload(raw);
    if (migrated) {
      await saveStoredTheme({ themeColor, themeMode });
    }
    return { themeColor, themeMode };
  } catch {
    return { themeColor: DEFAULT_THEME_COLOR, themeMode: DEFAULT_THEME_MODE };
  }
}

export async function saveStoredTheme(prefs: {
  themeColor?: string;
  themeMode?: string;
}): Promise<void> {
  try {
    await AsyncStorage.setItem(
      THEME_KEY,
      JSON.stringify({
        themeColor: sanitizeHexColor(prefs.themeColor),
        themeMode: sanitizeThemeMode(prefs.themeMode),
        themeVersion: THEME_STORAGE_VERSION,
      })
    );
  } catch {
    // Ignore storage errors
  }
}

export async function clearStoredTheme(): Promise<void> {
  try {
    await AsyncStorage.removeItem(THEME_KEY);
  } catch {
    // Ignore storage errors
  }
}

export async function loadStoredLanguageMeta(): Promise<StoredLanguageMeta> {
  try {
    const raw = await AsyncStorage.getItem(LANGUAGE_KEY);
    return parseStoredLanguagePayload(raw);
  } catch {
    return { language: DEFAULT_LANGUAGE, source: 'default', explicit: false };
  }
}

export async function loadStoredLanguage(): Promise<AppLanguage> {
  const meta = await loadStoredLanguageMeta();
  return meta.language;
}

export async function saveStoredLanguage(
  language: string,
  source: 'user' | 'store' = 'user'
): Promise<AppLanguage> {
  const clean = sanitizeLanguage(language);
  try {
    await AsyncStorage.setItem(
      LANGUAGE_KEY,
      JSON.stringify({ language: clean, source })
    );
  } catch {
    // Ignore storage errors
  }
  return clean;
}
