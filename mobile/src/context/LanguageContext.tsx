import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_OPTIONS,
  getLanguageOption,
  sanitizeLanguage,
  translate,
  type AppLanguage,
  type LanguageOption,
  type TranslationParams,
} from '../i18n';
import { loadStoredLanguage, saveStoredLanguage } from '../services/storage';

interface LanguageContextValue {
  language: AppLanguage;
  languageOption: LanguageOption;
  languages: LanguageOption[];
  setLanguage: (
    nextLang: string,
    opts?: { persistLocal?: boolean; source?: 'user' | 'store' }
  ) => AppLanguage;
  t: (keyOrText: string | null | undefined, params?: TranslationParams) => string;
}

const LanguageContext = createContext<LanguageContextValue>({
  language: DEFAULT_LANGUAGE,
  languageOption: LANGUAGE_OPTIONS[0],
  languages: LANGUAGE_OPTIONS,
  setLanguage: () => DEFAULT_LANGUAGE,
  t: (keyOrText, params) => translate(DEFAULT_LANGUAGE, keyOrText, params),
});

export function useLanguage() {
  return useContext(LanguageContext);
}

export function useTranslation() {
  return useContext(LanguageContext);
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<AppLanguage>(DEFAULT_LANGUAGE);

  useEffect(() => {
    let cancelled = false;
    loadStoredLanguage().then((stored) => {
      if (!cancelled) {
        setLanguageState(stored);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const setLanguage = useCallback(
    (nextLang: string, opts?: { persistLocal?: boolean; source?: 'user' | 'store' }) => {
      const clean = sanitizeLanguage(nextLang);
      setLanguageState(clean);
      if (opts?.persistLocal !== false) {
        saveStoredLanguage(clean, opts?.source || 'user');
      }
      return clean;
    },
    []
  );

  const t = useCallback(
    (keyOrText: string | null | undefined, params?: TranslationParams) =>
      translate(language, keyOrText, params),
    [language]
  );

  const languageOption = useMemo(() => getLanguageOption(language), [language]);

  const value = useMemo(
    () => ({
      language,
      languageOption,
      languages: LANGUAGE_OPTIONS,
      setLanguage,
      t,
    }),
    [language, languageOption, setLanguage, t]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}
