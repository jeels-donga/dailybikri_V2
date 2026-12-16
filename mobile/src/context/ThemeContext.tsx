import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance } from 'react-native';
import {
  DEFAULT_THEME_COLOR,
  DEFAULT_THEME_MODE,
  getSurfaceTokens,
  sanitizeHexColor,
  sanitizeThemeMode,
  SurfaceTokens,
} from '../utils/theme';
import { getAuthToken, loadStoredTheme, saveStoredTheme } from '../services/storage';
import { ensureWebAutofillStyles, syncWebInputTheme } from '../utils/webAutofill';
import { ThemeMode } from '../types';

interface ThemeContextValue {
  themeColor: string;
  themeMode: ThemeMode;
  tokens: SurfaceTokens;
  isDark: boolean;
  setThemePrefs: (
    next: { themeColor?: string; themeMode?: ThemeMode },
    persistLocal?: boolean
  ) => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  themeColor: DEFAULT_THEME_COLOR,
  themeMode: DEFAULT_THEME_MODE,
  tokens: getSurfaceTokens(DEFAULT_THEME_COLOR, DEFAULT_THEME_MODE),
  isDark: false,
  setThemePrefs: () => {},
});

export const useTheme = () => useContext(ThemeContext);

ensureWebAutofillStyles();

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [themeColor, setThemeColor] = useState(DEFAULT_THEME_COLOR);
  const [themeMode, setThemeMode] = useState<ThemeMode>(DEFAULT_THEME_MODE);
  const [, setSystemTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getAuthToken(), loadStoredTheme()]).then(([token, stored]) => {
      if (cancelled) return;
      if (token) {
        setThemeColor(stored.themeColor);
        setThemeMode(stored.themeMode);
      } else {
        setThemeColor(DEFAULT_THEME_COLOR);
        setThemeMode(DEFAULT_THEME_MODE);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (themeMode !== 'system') return;
    const sub = Appearance.addChangeListener(() => {
      setSystemTick((t) => t + 1);
    });
    return () => sub.remove();
  }, [themeMode]);

  // Keep the setter stable so memoized consumers do not re-render just because
  // the provider re-rendered.
  const setThemePrefs = useCallback(
    (
      next: { themeColor?: string; themeMode?: ThemeMode },
      persistLocal = true
    ) => {
      const cleanColor = next.themeColor !== undefined ? sanitizeHexColor(next.themeColor) : themeColor;
      const cleanMode = next.themeMode !== undefined ? sanitizeThemeMode(next.themeMode) : themeMode;
      setThemeColor(cleanColor);
      setThemeMode(cleanMode);
      if (persistLocal) {
        saveStoredTheme({ themeColor: cleanColor, themeMode: cleanMode });
      }
    },
    [themeColor, themeMode]
  );

  const tokens = useMemo(() => getSurfaceTokens(themeColor, themeMode), [themeColor, themeMode]);

  useEffect(() => {
    syncWebInputTheme(tokens);
  }, [tokens]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      themeColor,
      themeMode,
      tokens,
      isDark: tokens.isDark,
      setThemePrefs,
    }),
    [themeColor, themeMode, tokens, setThemePrefs]
  );

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
}
