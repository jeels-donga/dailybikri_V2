import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_OPTIONS,
  getLanguageOption,
  loadLanguage,
  loadStoredLanguage,
  saveStoredLanguage,
  sanitizeLanguage,
  translate,
} from '../../shared/i18n/index.js';

const LanguageContext = createContext({
  language: DEFAULT_LANGUAGE,
  languageOption: LANGUAGE_OPTIONS[0],
  languages: LANGUAGE_OPTIONS,
  setLanguage: () => {},
  t: (keyOrText, params) => translate(DEFAULT_LANGUAGE, keyOrText, params),
});

function syncDocumentLanguage(lang) {
  if (typeof document === 'undefined') return;
  const clean = sanitizeLanguage(lang);
  document.documentElement.lang = clean;
  document.documentElement.dataset.language = clean;
}

export function LanguageProvider({ children }) {
  const [language, setLanguageState] = useState(() => {
    const initial = loadStoredLanguage();
    syncDocumentLanguage(initial);
    return initial;
  });
  const [dictVersion, setDictVersion] = useState(0);

  useEffect(() => {
    syncDocumentLanguage(language);
  }, [language]);

  useEffect(() => {
    if (language === DEFAULT_LANGUAGE) return undefined;
    let cancelled = false;
    loadLanguage(language)
      .then(() => {
        if (!cancelled) setDictVersion((v) => v + 1);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [language]);

  const setLanguage = useCallback((nextLang, { persistLocal = true, source = 'user' } = {}) => {
    const clean = sanitizeLanguage(nextLang);
    setLanguageState(clean);
    syncDocumentLanguage(clean);
    if (persistLocal) {
      saveStoredLanguage(clean, source);
    }
    return clean;
  }, []);

  const t = useCallback(
    (keyOrText, params) => translate(language, keyOrText, params),
    [language, dictVersion]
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

export function useLanguage() {
  return useContext(LanguageContext);
}

export function useTranslation() {
  return useContext(LanguageContext);
}
