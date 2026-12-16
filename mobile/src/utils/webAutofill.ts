import { Platform, StyleProp, StyleSheet, TextStyle } from 'react-native';
import { SurfaceTokens } from '../utils/theme';

const AUTOFILL_STYLE_ELEMENT_ID = 'ezo-web-autofill-styles';

const WEB_AUTOFILL_CSS = `
input:-webkit-autofill,
input:-webkit-autofill:hover,
input:-webkit-autofill:focus,
input:-webkit-autofill:active,
input:autofill,
input:autofill:hover,
input:autofill:focus,
textarea:-webkit-autofill,
textarea:-webkit-autofill:hover,
textarea:-webkit-autofill:focus,
textarea:-webkit-autofill:active,
textarea:autofill,
select:-webkit-autofill,
select:-webkit-autofill:hover,
select:-webkit-autofill:focus,
select:autofill {
  -webkit-text-fill-color: var(--ezo-autofill-text, var(--ezo-input-text, #18181b)) !important;
  color: var(--ezo-autofill-text, var(--ezo-input-text, #18181b)) !important;
  caret-color: var(--ezo-autofill-text, var(--ezo-input-text, #18181b)) !important;
  -webkit-box-shadow: 0 0 0 1000px var(--ezo-autofill-bg, var(--ezo-input-bg, #f9fafb)) inset !important;
  box-shadow: 0 0 0 1000px var(--ezo-autofill-bg, var(--ezo-input-bg, #f9fafb)) inset !important;
  background-color: transparent !important;
  background-image: none !important;
  transition: background-color 999999s ease-in-out 0s;
}
`.trim();

/**
 * Injects the global web stylesheet that overrides browser yellow/blue autofill
 * backgrounds on inputs rendered via react-native-web.
 */
export function ensureWebAutofillStyles(): void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  if (document.getElementById(AUTOFILL_STYLE_ELEMENT_ID)) return;

  const styleEl = document.createElement('style');
  styleEl.id = AUTOFILL_STYLE_ELEMENT_ID;
  styleEl.textContent = WEB_AUTOFILL_CSS;
  (document.head || document.documentElement).appendChild(styleEl);
}

/**
 * Synchronizes active theme input surface and text colors to CSS custom
 * properties so browser-autofilled fields always match light/dark themes.
 */
export function syncWebInputTheme(tokens: SurfaceTokens): void {
  ensureWebAutofillStyles();
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;

  const rootStyle = document.documentElement.style;
  rootStyle.colorScheme = tokens.isDark ? 'dark' : 'light';
  rootStyle.setProperty('--ezo-input-bg', tokens.inputBg);
  rootStyle.setProperty('--ezo-input-text', tokens.text);
  rootStyle.setProperty('--ezo-card-bg', tokens.card);
}

/**
 * Returns web-only CSS custom properties for a TextInput so its autofill
 * highlight matches the surrounding container background cleanly.
 */
export function getWebAutofillVars(bgColor?: string, textColor?: string): TextStyle | undefined {
  if (Platform.OS !== 'web') return undefined;
  ensureWebAutofillStyles();

  const vars: Record<string, string> = {};
  if (bgColor && bgColor !== 'transparent') {
    vars['--ezo-autofill-bg'] = bgColor;
  }
  if (textColor) {
    vars['--ezo-autofill-text'] = textColor;
  }

  return Object.keys(vars).length > 0 ? (vars as unknown as TextStyle) : undefined;
}

/**
 * Resolves autofill CSS variables for a TextInput, honoring any custom
 * backgroundColor or color passed via its style prop.
 */
export function resolveInputAutofillStyle(
  style: StyleProp<TextStyle>,
  defaultBg: string,
  defaultText: string
): TextStyle | undefined {
  if (Platform.OS !== 'web') return undefined;
  const flattened = StyleSheet.flatten(style);
  const customBg =
    typeof flattened?.backgroundColor === 'string' && flattened.backgroundColor !== 'transparent'
      ? flattened.backgroundColor
      : defaultBg;
  const customText = typeof flattened?.color === 'string' ? flattened.color : defaultText;

  return getWebAutofillVars(customBg, customText);
}
