import type { AppLanguage } from '../types';
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_OPTIONS,
  LANGUAGE_STORAGE_KEY,
  SUPPORTED_LANGUAGES,
  getLanguageOption,
  interpolate,
  parseStoredLanguagePayload,
  resolveSessionLanguage,
  sanitizeLanguage,
  translateWithCatalog,
  type LanguageOption,
  type StoredLanguageMeta,
  type TranslationParams,
} from './core';
import { GU_TRANSLATIONS } from './gu';
import { HI_TRANSLATIONS } from './hi';

export const TRANSLATIONS: Record<'gu' | 'hi', Record<string, string>> = {
  gu: GU_TRANSLATIONS,
  hi: HI_TRANSLATIONS,
};

export function translate(
  language: string | null | undefined,
  keyOrText: string | null | undefined,
  params?: TranslationParams
): string {
  return translateWithCatalog(TRANSLATIONS, language, keyOrText, params);
}

export {
  DEFAULT_LANGUAGE,
  LANGUAGE_OPTIONS,
  LANGUAGE_STORAGE_KEY,
  SUPPORTED_LANGUAGES,
  getLanguageOption,
  interpolate,
  parseStoredLanguagePayload,
  resolveSessionLanguage,
  sanitizeLanguage,
};
export type { AppLanguage, LanguageOption, StoredLanguageMeta, TranslationParams };
