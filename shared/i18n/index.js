// Translation dictionaries are loaded on demand. Keeping them out of the entry
// chunk saves about 1 MB of JavaScript for English users.
export const DEFAULT_LANGUAGE = 'en';
export const SUPPORTED_LANGUAGES = ['en', 'gu', 'hi'];
export const LANGUAGE_STORAGE_KEY = 'ezo_language';

export const LANGUAGE_OPTIONS = [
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

export const TRANSLATIONS = {};

const TRANSLATION_LOADERS = {
  gu: () => import('./gu.js').then((mod) => mod.GU_TRANSLATIONS),
  hi: () => import('./hi.js').then((mod) => mod.HI_TRANSLATIONS),
};

export async function loadLanguage(language) {
  const lang = sanitizeLanguage(language);
  if (lang === DEFAULT_LANGUAGE) return null;
  if (TRANSLATIONS[lang]) return TRANSLATIONS[lang];
  const dict = await TRANSLATION_LOADERS[lang]();
  TRANSLATIONS[lang] = dict;
  return dict;
}

export function sanitizeLanguage(input) {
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

export function getLanguageOption(language) {
  const code = sanitizeLanguage(language);
  return LANGUAGE_OPTIONS.find((opt) => opt.code === code) || LANGUAGE_OPTIONS[0];
}

export function interpolate(template, params) {
  const raw = String(template ?? '');
  if (!params || typeof params !== 'object') return raw;
  return raw
    .replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, key) =>
      params[key] !== undefined && params[key] !== null ? String(params[key]) : ''
    )
    .replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key) =>
      params[key] !== undefined && params[key] !== null ? String(params[key]) : ''
    );
}

export function translate(language, keyOrText, params) {
  if (keyOrText === null || keyOrText === undefined) return '';
  const rawKey = String(keyOrText);
  const lang = sanitizeLanguage(language);

  if (lang === DEFAULT_LANGUAGE) {
    return interpolate(rawKey, params);
  }

  const dict = TRANSLATIONS[lang];
  let resolved = dict && Object.prototype.hasOwnProperty.call(dict, rawKey) ? dict[rawKey] : undefined;

  if (resolved === undefined) {
    const normalized = rawKey.replace(/\s+/g, ' ').trim();
    if (dict && Object.prototype.hasOwnProperty.call(dict, normalized)) {
      resolved = dict[normalized];
    }
  }

  return interpolate(resolved !== undefined ? resolved : rawKey, params);
}

export function parseStoredLanguagePayload(raw) {
  if (!raw) return { language: DEFAULT_LANGUAGE, source: 'default', explicit: false };
  try {
    const str = String(raw).trim();
    if (str.startsWith('{')) {
      const parsed = JSON.parse(str);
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

export function loadStoredLanguage() {
  if (typeof window === 'undefined') return DEFAULT_LANGUAGE;
  try {
    const raw = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return parseStoredLanguagePayload(raw).language;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

export function loadStoredLanguageMeta() {
  if (typeof window === 'undefined') {
    return { language: DEFAULT_LANGUAGE, source: 'default', explicit: false };
  }
  try {
    const raw = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return parseStoredLanguagePayload(raw);
  } catch {
    return { language: DEFAULT_LANGUAGE, source: 'default', explicit: false };
  }
}

export function saveStoredLanguage(language, source = 'user') {
  const clean = sanitizeLanguage(language);
  if (typeof window === 'undefined') return clean;
  try {
    window.localStorage.setItem(
      LANGUAGE_STORAGE_KEY,
      JSON.stringify({ language: clean, source: source === 'store' ? 'store' : 'user' })
    );
  } catch {
    // Ignore storage quota / privacy mode errors
  }
  return clean;
}

export function resolveSessionLanguage({ isAuthenticated, settingsLanguage, storedMeta } = {}) {
  const localMeta = storedMeta || loadStoredLanguageMeta();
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
