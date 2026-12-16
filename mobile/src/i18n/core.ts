import type { AppLanguage } from '../types';

export const DEFAULT_LANGUAGE: AppLanguage = 'en';
export const SUPPORTED_LANGUAGES: AppLanguage[] = ['en', 'gu', 'hi'];
export const LANGUAGE_STORAGE_KEY = 'ezo_language';

export interface LanguageOption {
  code: AppLanguage;
  name: string;
  nativeName: string;
  shortLabel: string;
  intlLocale: string;
  description: string;
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  {
    code: 'en',
    name: 'English',
    nativeName: 'English',
    shortLabel: 'EN',
    intlLocale: 'en-IN',
    description: 'Default English interface',
  },
  {
    code: 'gu',
    name: 'Gujarati',
    nativeName: 'ગુજરાતી',
    shortLabel: 'ગુ',
    intlLocale: 'gu-IN',
    description: 'ગુજરાતી ભાષા (Gujarati)',
  },
  {
    code: 'hi',
    name: 'Hindi',
    nativeName: 'हिन्दी',
    shortLabel: 'हि',
    intlLocale: 'hi-IN',
    description: 'हिन्दी भाषा (Hindi)',
  },
];

export type TranslationParams = Record<string, string | number | boolean | null | undefined>;

export interface StoredLanguageMeta {
  language: AppLanguage;
  source: 'user' | 'store' | 'default';
  explicit: boolean;
}

export function sanitizeLanguage(input?: string | null): AppLanguage {
  if (!input || typeof input !== 'string') return DEFAULT_LANGUAGE;
  const trimmed = input.trim().toLowerCase();
  if (trimmed === 'gu' || trimmed === 'gu-in' || trimmed === 'gujarati' || trimmed === 'ગુજરાતી') {
    return 'gu';
  }
  if (trimmed === 'hi' || trimmed === 'hi-in' || trimmed === 'hindi' || trimmed === 'हिन्दी' || trimmed === 'हिंदी') {
    return 'hi';
  }
  if (trimmed === 'en' || trimmed === 'en-in' || trimmed === 'en-us' || trimmed === 'english') {
    return 'en';
  }
  return DEFAULT_LANGUAGE;
}

export function getLanguageOption(language?: string | null): LanguageOption {
  const code = sanitizeLanguage(language);
  return LANGUAGE_OPTIONS.find((opt) => opt.code === code) || LANGUAGE_OPTIONS[0];
}

export function interpolate(template: string, params?: TranslationParams): string {
  const raw = String(template ?? '');
  if (!params || typeof params !== 'object') return raw;
  return raw
    .replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key: string) =>
      params[key] !== undefined && params[key] !== null ? String(params[key]) : ''
    )
    .replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key: string) =>
      params[key] !== undefined && params[key] !== null ? String(params[key]) : ''
    );
}

export function parseStoredLanguagePayload(raw?: string | null): StoredLanguageMeta {
  if (!raw) return { language: DEFAULT_LANGUAGE, source: 'default', explicit: false };
  try {
    const str = String(raw).trim();
    if (str.startsWith('{')) {
      const parsed = JSON.parse(str) as { language?: string; source?: string };
      return {
        language: sanitizeLanguage(parsed?.language),
        source: parsed?.source === 'store' ? 'store' : 'user',
        explicit: Boolean(parsed?.language),
      };
    }
    return {
      language: sanitizeLanguage(str),
      source: 'user',
      explicit: true,
    };
  } catch {
    return { language: DEFAULT_LANGUAGE, source: 'default', explicit: false };
  }
}

export function resolveSessionLanguage({
  isAuthenticated,
  settingsLanguage,
  storedMeta,
}: {
  isAuthenticated?: boolean;
  settingsLanguage?: string | null;
  storedMeta?: StoredLanguageMeta;
} = {}): AppLanguage {
  const localMeta = storedMeta || { language: DEFAULT_LANGUAGE, source: 'default', explicit: false };
  if (!isAuthenticated) {
    return localMeta.explicit ? localMeta.language : DEFAULT_LANGUAGE;
  }
  if (localMeta.explicit && localMeta.source === 'user') {
    return localMeta.language;
  }
  if (settingsLanguage) {
    return sanitizeLanguage(settingsLanguage);
  }
  return localMeta.explicit ? localMeta.language : DEFAULT_LANGUAGE;
}

export function translateWithCatalog(
  translations: Partial<Record<AppLanguage, Record<string, string>>>,
  language: string | null | undefined,
  keyOrText: string | null | undefined,
  params?: TranslationParams
): string {
  if (keyOrText === null || keyOrText === undefined) return '';
  const rawKey = String(keyOrText);
  const lang = sanitizeLanguage(language);

  if (lang === DEFAULT_LANGUAGE) {
    return interpolate(rawKey, params);
  }

  const dict = translations[lang];
  let resolved = dict && Object.prototype.hasOwnProperty.call(dict, rawKey) ? dict[rawKey] : undefined;

  if (resolved === undefined) {
    const normalized = rawKey.replace(/\s+/g, ' ').trim();
    if (dict && Object.prototype.hasOwnProperty.call(dict, normalized)) {
      resolved = dict[normalized];
    }
  }

  return interpolate(resolved !== undefined ? resolved : rawKey, params);
}
