import React, { useEffect, useRef, useState } from 'react';
import {
  Image,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { File } from 'expo-file-system';
import Svg, { Path } from 'react-native-svg';
import {
  LuArrowUpRight,
  LuCheck,
  LuCreditCard,
  LuMonitor,
  LuMoon,
  LuSun,
  LuUpload,
  LuX,
} from 'react-icons/lu';
import { AppLanguage, StoreSettings, ThemeMode } from '../types';
import { uploadFileToS3IfEnabled } from '../utils/s3Upload';
import type { A4BankDetail } from '../utils/a4InvoiceTemplate';
import {
  SHOW_STORE_PLAN_PAGE,
  isModuleUnlockedForSubscription,
  isSettingAllowedForSubscription,
  type StoreSubscription,
} from '../utils/subscriptionPlans';
import { validatePhoneNumber } from '../utils/phoneCountries';
import { useTheme } from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';
import { DEFAULT_LANGUAGE, LANGUAGE_OPTIONS, sanitizeLanguage } from '../i18n';
import { useResponsive, centeredContentStyle } from '../utils/responsive';
import { apiFetch } from '../services/api';
import { getAuthToken } from '../services/storage';
import {
  DEFAULT_THEME_COLOR,
  DEFAULT_THEME_MODE,
  resolveMigratedThemeColor,
  sanitizeHexColor,
  sanitizeThemeMode,
  THEME_PRESETS,
} from '../utils/theme';
import {
  Card,
  ColorPickerModal,
  KeyboardAwareScrollView,
  LabeledInput,
  PhoneInputField,
  SelectField,
  ThemedButton,
} from '../components/UIPrimitives';
import { ReactIcon } from '../components/ReactIcon';
import {
  BUSINESS_CATEGORY_OPTIONS,
  BUSINESS_TYPE_OPTIONS,
  resolveBusinessOptions,
} from '../utils/businessOptions';

export interface SettingsScreenProps {
  settings: StoreSettings;
  subscription?: StoreSubscription | null;
  defaultBankDetail?: A4BankDetail | null;
  onOpenBankAccounts?: () => void;
  onOpenSubscription?: () => void;
  onSettingsUpdated: (next: StoreSettings) => void;
  onServerUrlUpdated?: (url: string) => Promise<void>;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

interface ConfigFormState {
  logoUrl: string;
  storeName: string;
  tagline: string;
  businessType: string;
  businessCategory: string;
  gstin: string;
  pan: string;
  website: string;
  phone: string;
  email: string;
  upiVpa: string;
  address: string;
  invoiceTerms: string;
  printerPaperWidth: string;
  invoicePrefix: string;
  purchasePrefix: string;
  rojgarPrefix: string;
  expensePrefix: string;
  cashBankPrefix: string;
  journalPrefix: string;
  notePrefix: string;
  autoReminderDaysAfterDue: string;
  autoReminderCooldownDays: string;
  autoReminderEnabled: boolean;
  enableSerialTracking: boolean;
}

const PREFIX_CONFIG_FIELDS: Array<{
  key:
    | 'purchasePrefix'
    | 'rojgarPrefix'
    | 'expensePrefix'
    | 'cashBankPrefix'
    | 'journalPrefix'
    | 'notePrefix';
  label: string;
  defaultVal: string;
}> = [
  { key: 'purchasePrefix', label: 'Purchase number prefix', defaultVal: 'PUR' },
  { key: 'rojgarPrefix', label: 'Rojgar voucher prefix', defaultVal: 'ROJ' },
  { key: 'expensePrefix', label: 'Expense voucher prefix', defaultVal: 'EXP' },
  { key: 'cashBankPrefix', label: 'Cash/Bank voucher prefix', defaultVal: 'CBT' },
  { key: 'journalPrefix', label: 'Journal voucher prefix', defaultVal: 'JV' },
  { key: 'notePrefix', label: 'Debit/Credit note prefix', defaultVal: 'ACN' },
];

const PRINTER_PAPER_WIDTH_OPTIONS = [
  { value: '58mm', label: '58mm (2-inch standard portable roll)' },
  { value: '80mm', label: '80mm (3-inch high-speed desktop roll)' },
];

const THEME_SAVE_DEBOUNCE_MS = 400;
const CONFIG_SAVE_DEBOUNCE_MS = 600;
const ALLOWED_LOGO_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg']);
const REQUIRED_CONFIG_FIELDS = new Set<keyof ConfigFormState>([
  'storeName',
  'phone',
  'address',
]);

const STRING_CONFIG_KEYS: Array<
  | 'logoUrl'
  | 'storeName'
  | 'tagline'
  | 'businessType'
  | 'businessCategory'
  | 'gstin'
  | 'pan'
  | 'website'
  | 'phone'
  | 'email'
  | 'upiVpa'
  | 'address'
  | 'invoiceTerms'
> = [
  'logoUrl',
  'storeName',
  'tagline',
  'businessType',
  'businessCategory',
  'gstin',
  'pan',
  'website',
  'phone',
  'email',
  'upiVpa',
  'address',
  'invoiceTerms',
];

const DISPLAY_MODE_OPTIONS = [
  {
    id: 'light' as ThemeMode,
    label: 'Light Mode',
    desc: 'Bright daylight counter UI',
    icon: LuSun,
  },
  {
    id: 'dark' as ThemeMode,
    label: 'Dark Mode',
    desc: 'Low-glare dark workspace',
    icon: LuMoon,
  },
  {
    id: 'system' as ThemeMode,
    label: 'System Auto',
    desc: 'Match device appearance',
    icon: LuMonitor,
  },
];

const WHEEL_SLICE_COLORS = [
  '#ef4444',
  '#f97316',
  '#eab308',
  '#10b981',
  '#06b6d4',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
];

const COLOR_WHEEL_PATHS = WHEEL_SLICE_COLORS.map((color, idx) => {
  const startAngle = ((idx * 45 - 90) * Math.PI) / 180;
  const endAngle = (((idx + 1) * 45 - 90) * Math.PI) / 180;
  const x1 = (14 + 14 * Math.cos(startAngle)).toFixed(2);
  const y1 = (14 + 14 * Math.sin(startAngle)).toFixed(2);
  const x2 = (14 + 14 * Math.cos(endAngle)).toFixed(2);
  const y2 = (14 + 14 * Math.sin(endAngle)).toFixed(2);
  return { color, d: `M14 14 L${x1} ${y1} A14 14 0 0 1 ${x2} ${y2} Z` };
});

function isValidLogoImageAsset(asset: ImagePicker.ImagePickerAsset): boolean {
  const dataUrlMime = /^data:([^;,]+);/i.exec(String(asset.uri || '').trim())?.[1] || '';
  const mimeType = String(asset.mimeType || dataUrlMime || '').trim().toLowerCase();
  const uriPath = String(asset.uri || '').split('?')[0];
  const fileName = String(
    asset.fileName || (uriPath.startsWith('data:') ? '' : uriPath) || ''
  ).trim();
  const hasValidExt = /\.(png|jpe?g)$/i.test(fileName);
  const hasAnyExt = /\.[a-z0-9]+$/i.test(fileName);
  const isValidMime = mimeType ? ALLOWED_LOGO_MIME_TYPES.has(mimeType) : hasValidExt;
  return isValidMime && (!hasAnyExt || hasValidExt);
}

function isValidOptionalEmail(value?: string | null): boolean {
  const trimmed = String(value || '').trim();
  if (!trimmed) return true;
  return trimmed.length <= 120 && /^[^\s@]+@([^\s@.]+\.)+[^\s@.]{2,}$/.test(trimmed);
}

function isValidOptionalPan(value?: string | null): boolean {
  const normalized = String(value || '').trim().toUpperCase();
  if (!normalized) return true;
  return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(normalized);
}

function buildConfigForm(source?: Partial<StoreSettings> | null): ConfigFormState {
  return {
    logoUrl: source?.logoUrl || '',
    storeName: source?.storeName || '',
    tagline: source?.tagline || '',
    businessType: source?.businessType || '',
    businessCategory: source?.businessCategory || '',
    gstin: source?.gstin || '',
    pan: source?.pan || '',
    website: source?.website || '',
    phone: source?.phone || '',
    email: source?.email || '',
    upiVpa: source?.upiVpa || '',
    address: source?.address || '',
    invoiceTerms: source?.invoiceTerms || '',
    printerPaperWidth: source?.printerPaperWidth || '58mm',
    invoicePrefix: source?.invoicePrefix || 'INV',
    purchasePrefix: source?.purchasePrefix || 'PUR',
    rojgarPrefix: source?.rojgarPrefix || 'ROJ',
    expensePrefix: source?.expensePrefix || 'EXP',
    cashBankPrefix: source?.cashBankPrefix || 'CBT',
    journalPrefix: source?.journalPrefix || 'JV',
    notePrefix: source?.notePrefix || 'ACN',
    autoReminderDaysAfterDue: String(source?.autoReminderDaysAfterDue ?? 3),
    autoReminderCooldownDays: String(source?.autoReminderCooldownDays ?? 7),
    autoReminderEnabled: source?.autoReminderEnabled !== false,
    enableSerialTracking: source?.enableSerialTracking === true,
  };
}

function getChangedConfigPatch(
  currentForm: ConfigFormState,
  savedSettings?: Partial<StoreSettings> | null,
  subscription?: StoreSubscription | null
): Partial<StoreSettings> {
  const patch: Partial<StoreSettings> = {};

  for (const key of STRING_CONFIG_KEYS) {
    if (!isSettingAllowedForSubscription(key, subscription)) continue;
    const nextVal = currentForm[key] ?? '';
    const savedVal = savedSettings?.[key] ?? '';
    if (nextVal === savedVal) continue;
    // Skip wiping previously populated required fields while the user clears & retypes them
    if (
      REQUIRED_CONFIG_FIELDS.has(key) &&
      nextVal.trim() === '' &&
      savedVal.trim() !== ''
    ) {
      continue;
    }
    if (key === 'phone' && !validatePhoneNumber(nextVal, { required: true }).valid) {
      continue;
    }
    if (key === 'email' && !isValidOptionalEmail(nextVal)) {
      continue;
    }
    if (key === 'pan' && !isValidOptionalPan(nextVal)) {
      continue;
    }
    patch[key] =
      key === 'email'
        ? nextVal.trim()
        : key === 'pan'
          ? nextVal.trim().toUpperCase()
          : nextVal;
  }

  const nextWidth = currentForm.printerPaperWidth || '58mm';
  const savedWidth = savedSettings?.printerPaperWidth || '58mm';
  if (isSettingAllowedForSubscription('printerPaperWidth', subscription) && nextWidth !== savedWidth) {
    patch.printerPaperWidth = nextWidth;
  }

  const nextPrefix = currentForm.invoicePrefix || 'INV';
  const savedPrefix = savedSettings?.invoicePrefix || 'INV';
  if (isSettingAllowedForSubscription('invoicePrefix', subscription) && nextPrefix !== savedPrefix) {
    patch.invoicePrefix = nextPrefix;
  }

  for (const pref of PREFIX_CONFIG_FIELDS) {
    if (!isSettingAllowedForSubscription(pref.key, subscription)) continue;
    const nextPref = currentForm[pref.key] || pref.defaultVal;
    const savedPref = savedSettings?.[pref.key] || pref.defaultVal;
    if (nextPref !== savedPref) {
      patch[pref.key] = nextPref;
    }
  }

  const nextReminderEnabled = currentForm.autoReminderEnabled !== false;
  const savedReminderEnabled = savedSettings?.autoReminderEnabled !== false;
  if (nextReminderEnabled !== savedReminderEnabled) {
    patch.autoReminderEnabled = nextReminderEnabled;
  }

  const nextSerialTracking = currentForm.enableSerialTracking === true;
  const savedSerialTracking = savedSettings?.enableSerialTracking === true;
  if (nextSerialTracking !== savedSerialTracking) {
    patch.enableSerialTracking = nextSerialTracking;
  }

  if (currentForm.autoReminderDaysAfterDue.trim() !== '') {
    const nextDays = Math.max(0, Math.min(90, Number(currentForm.autoReminderDaysAfterDue) || 0));
    const savedDays = Math.max(
      0,
      Math.min(90, Number(savedSettings?.autoReminderDaysAfterDue ?? 3) || 0)
    );
    if (nextDays !== savedDays) {
      patch.autoReminderDaysAfterDue = nextDays;
    }
  }

  if (currentForm.autoReminderCooldownDays.trim() !== '') {
    const nextCooldown = Math.max(
      1,
      Math.min(60, Number(currentForm.autoReminderCooldownDays) || 7)
    );
    const savedCooldown = Math.max(
      1,
      Math.min(60, Number(savedSettings?.autoReminderCooldownDays ?? 7) || 7)
    );
    if (nextCooldown !== savedCooldown) {
      patch.autoReminderCooldownDays = nextCooldown;
    }
  }

  return patch;
}

export default function SettingsScreen({
  settings,
  subscription = null,
  defaultBankDetail = null,
  onOpenBankAccounts,
  onOpenSubscription,
  onSettingsUpdated,
  onShowToast,
}: SettingsScreenProps) {
  const { tokens, themeColor, themeMode, setThemePrefs } = useTheme();
  const { language, setLanguage, t } = useLanguage();
  const r = useResponsive();

  const [configForm, setConfigForm] = useState<ConfigFormState>(() => buildConfigForm(settings));
  const [colorPickerOpen, setColorPickerOpen] = useState(false);

  const savedSettingsRef = useRef<StoreSettings>(settings);
  const subscriptionRef = useRef<StoreSubscription | null>(subscription);
  const configFormRef = useRef<ConfigFormState>(configForm);
  const themeColorRef = useRef(themeColor);
  const themeModeRef = useRef(themeMode);
  const setThemePrefsRef = useRef(setThemePrefs);
  const onSettingsUpdatedRef = useRef(onSettingsUpdated);
  const onShowToastRef = useRef(onShowToast);
  const isMountedRef = useRef(true);

  const themeDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestThemeSaveIdRef = useRef(0);
  const themeAutoSavedRef = useRef(false);

  const configDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestConfigSaveIdRef = useRef(0);
  const settingsAutoSavedRef = useRef(false);

  configFormRef.current = configForm;
  subscriptionRef.current = subscription;
  themeColorRef.current = themeColor;
  themeModeRef.current = themeMode;
  setThemePrefsRef.current = setThemePrefs;
  onSettingsUpdatedRef.current = onSettingsUpdated;
  onShowToastRef.current = onShowToast;

  const handleSelectLanguage = async (nextLang: AppLanguage) => {
    const prevLang = sanitizeLanguage(
      savedSettingsRef.current?.language || language || DEFAULT_LANGUAGE
    );
    const cleanLang = setLanguage(nextLang, { persistLocal: true, source: 'user' });
    onSettingsUpdatedRef.current({ ...savedSettingsRef.current, language: cleanLang });
    try {
      const { res, data } = await apiFetch<{
        success?: boolean;
        settings?: StoreSettings;
        message?: string;
      }>('/api/settings', {
        method: 'PUT',
        silent: true,
        body: JSON.stringify({ language: cleanLang }),
      });
      if (res.ok && data?.success && data.settings) {
        savedSettingsRef.current = data.settings;
        settingsAutoSavedRef.current = true;
        onSettingsUpdatedRef.current(data.settings);
        onShowToastRef.current('success', t('Language updated across app'));
        return;
      }
      setLanguage(prevLang, { persistLocal: true, source: 'user' });
      onSettingsUpdatedRef.current(savedSettingsRef.current);
      onShowToastRef.current(
        'error',
        data?.message ? t(data.message) : t('Failed to save settings')
      );
    } catch {
      setLanguage(prevLang, { persistLocal: true, source: 'user' });
      onSettingsUpdatedRef.current(savedSettingsRef.current);
      onShowToastRef.current('error', t('Failed to save settings'));
    }
  };

  const saveThemeOnly = async (nextColor: string, nextMode: ThemeMode) => {
    if (themeDebounceRef.current) {
      clearTimeout(themeDebounceRef.current);
      themeDebounceRef.current = null;
    }

    const prevColor = resolveMigratedThemeColor(
      savedSettingsRef.current?.themeColor || DEFAULT_THEME_COLOR,
      savedSettingsRef.current?.themeVersion
    );
    const prevMode = sanitizeThemeMode(savedSettingsRef.current?.themeMode || DEFAULT_THEME_MODE);
    const cleanColor = sanitizeHexColor(nextColor);
    const cleanMode = sanitizeThemeMode(nextMode);
    const requestId = ++latestThemeSaveIdRef.current;

    if (isMountedRef.current) {
      setThemePrefsRef.current({ themeColor: cleanColor, themeMode: cleanMode }, true);
    }

    try {
      const { res, data } = await apiFetch<{
        success?: boolean;
        settings?: StoreSettings;
        message?: string;
      }>('/api/settings', {
        method: 'PUT',
        silent: true,
        body: JSON.stringify({ themeColor: cleanColor, themeMode: cleanMode }),
      });
      if (requestId !== latestThemeSaveIdRef.current || themeDebounceRef.current) return;

      if (!res.ok || !data?.success || !data.settings) {
        if (isMountedRef.current) {
          setThemePrefsRef.current({ themeColor: prevColor, themeMode: prevMode }, true);
        }
        onSettingsUpdatedRef.current(savedSettingsRef.current);
        onShowToastRef.current(
          'error',
          data?.message ? t(data.message) : t('Failed to save settings')
        );
        return;
      }

      if (isMountedRef.current) {
        savedSettingsRef.current = data.settings;
        themeAutoSavedRef.current = true;
      }
      onSettingsUpdatedRef.current(data.settings);
      onShowToastRef.current('success', t('Theme updated across app'));
    } catch {
      if (requestId !== latestThemeSaveIdRef.current || themeDebounceRef.current) return;

      if (isMountedRef.current) {
        setThemePrefsRef.current({ themeColor: prevColor, themeMode: prevMode }, true);
      }
      onSettingsUpdatedRef.current(savedSettingsRef.current);
      onShowToastRef.current('error', t('Failed to save settings'));
    }
  };

  const saveConfigPatch = async (patch: Partial<StoreSettings>) => {
    if (!patch || Object.keys(patch).length === 0) return;
    if (configDebounceRef.current) {
      clearTimeout(configDebounceRef.current);
      configDebounceRef.current = null;
    }
    const requestId = ++latestConfigSaveIdRef.current;

    const rollbackPatchKeys = () => {
      if (!isMountedRef.current) return;
      const savedConfig = buildConfigForm(savedSettingsRef.current);
      const sentConfig = buildConfigForm(patch);
      setConfigForm((prev) => {
        const next = { ...prev };
        (Object.keys(patch) as Array<keyof ConfigFormState>).forEach((key) => {
          if (prev[key] === sentConfig[key]) {
            (next as Record<string, unknown>)[key] = savedConfig[key];
          }
        });
        return next;
      });
    };

    try {
      const { res, data } = await apiFetch<{
        success?: boolean;
        settings?: StoreSettings;
        message?: string;
      }>('/api/settings', {
        method: 'PUT',
        silent: true,
        body: JSON.stringify(patch),
      });
      if (!res.ok || !data?.success || !data?.settings) {
        if (requestId === latestConfigSaveIdRef.current) {
          rollbackPatchKeys();
          onShowToastRef.current(
            'error',
            data?.message ? t(data.message) : t('Failed to save settings')
          );
        }
        return;
      }

      if (isMountedRef.current) {
        savedSettingsRef.current = data.settings;
        settingsAutoSavedRef.current = true;
      }
      onSettingsUpdatedRef.current(data.settings);
      if (requestId === latestConfigSaveIdRef.current && !configDebounceRef.current) {
        onShowToastRef.current('success', t('Settings updated'));
      }
    } catch (err) {
      if (requestId === latestConfigSaveIdRef.current) {
        rollbackPatchKeys();
        const msg = (err as Error)?.message;
        onShowToastRef.current('error', msg ? t(msg) : t('Failed to save settings'));
      }
    }
  };

  // Sync external store settings changes without overwriting in-progress edits
  useEffect(() => {
    savedSettingsRef.current = settings;
    if (themeAutoSavedRef.current) {
      themeAutoSavedRef.current = false;
      return;
    }
    if (settingsAutoSavedRef.current) {
      settingsAutoSavedRef.current = false;
      return;
    }
    setConfigForm(buildConfigForm(settings));
  }, [settings]);

  // Auto-save theme changes with 400ms debounce
  useEffect(() => {
    const nextColor = sanitizeHexColor(themeColor);
    const nextMode = sanitizeThemeMode(themeMode);
    const savedColor = resolveMigratedThemeColor(
      savedSettingsRef.current?.themeColor || DEFAULT_THEME_COLOR,
      savedSettingsRef.current?.themeVersion
    );
    const savedMode = sanitizeThemeMode(
      savedSettingsRef.current?.themeMode || DEFAULT_THEME_MODE
    );

    if (nextColor === savedColor && nextMode === savedMode) {
      if (themeDebounceRef.current) {
        clearTimeout(themeDebounceRef.current);
        themeDebounceRef.current = null;
      }
      return;
    }

    ++latestThemeSaveIdRef.current;
    themeDebounceRef.current = setTimeout(() => {
      themeDebounceRef.current = null;
      saveThemeOnly(
        sanitizeHexColor(themeColorRef.current),
        sanitizeThemeMode(themeModeRef.current)
      );
    }, THEME_SAVE_DEBOUNCE_MS);

    return () => {
      if (themeDebounceRef.current) {
        clearTimeout(themeDebounceRef.current);
        themeDebounceRef.current = null;
      }
    };
  }, [themeColor, themeMode]);

  // Auto-save store, printer & reminder changes with 600ms debounce
  useEffect(() => {
    const changedPatch = getChangedConfigPatch(
      configForm,
      savedSettingsRef.current,
      subscriptionRef.current
    );
    if (Object.keys(changedPatch).length === 0) {
      if (configDebounceRef.current) {
        clearTimeout(configDebounceRef.current);
        configDebounceRef.current = null;
      }
      return;
    }

    configDebounceRef.current = setTimeout(() => {
      configDebounceRef.current = null;
      const latestPatch = getChangedConfigPatch(
        configFormRef.current,
        savedSettingsRef.current,
        subscriptionRef.current
      );
      saveConfigPatch(latestPatch);
    }, CONFIG_SAVE_DEBOUNCE_MS);

    return () => {
      if (configDebounceRef.current) {
        clearTimeout(configDebounceRef.current);
        configDebounceRef.current = null;
      }
    };
  }, [configForm, subscription]);

  // Flush pending signed-in edits if the user navigates away before debounce completes
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      const hadPendingTheme = Boolean(themeDebounceRef.current);
      const hadPendingConfig = Boolean(configDebounceRef.current);
      if (themeDebounceRef.current) {
        clearTimeout(themeDebounceRef.current);
        themeDebounceRef.current = null;
      }
      if (configDebounceRef.current) {
        clearTimeout(configDebounceRef.current);
        configDebounceRef.current = null;
      }
      if (!hadPendingTheme && !hadPendingConfig) return;

      getAuthToken().then((authToken) => {
        if (!authToken) return;
        if (hadPendingTheme) {
          saveThemeOnly(
            sanitizeHexColor(themeColorRef.current),
            sanitizeThemeMode(themeModeRef.current)
          );
        }
        if (hadPendingConfig) {
          const pendingPatch = getChangedConfigPatch(
            configFormRef.current,
            savedSettingsRef.current,
            subscriptionRef.current
          );
          if (Object.keys(pendingPatch).length > 0) {
            saveConfigPatch(pendingPatch);
          }
        }
      });
    };
  }, []);

  const updateField = <K extends keyof ConfigFormState>(key: K, value: ConfigFormState[K]) => {
    setConfigForm((prev) => ({ ...prev, [key]: value }));
  };

  const handlePickLogo = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.55,
        base64: true,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];

      if (!isValidLogoImageAsset(asset)) {
        onShowToast('error', t('Please upload a PNG or JPG image file only.'));
        return;
      }

      if (asset.fileSize && asset.fileSize > 10 * 1024 * 1024) {
        onShowToast('error', t('Image file is too large. Please select an image under 10MB.'));
        return;
      }

      const dataUrlMime = /^data:([^;,]+);/i.exec(String(asset.uri || '').trim())?.[1] || '';
      const mimeType = String(asset.mimeType || dataUrlMime || 'image/jpeg')
        .trim()
        .toLowerCase();

      let base64 = asset.base64 || '';
      if (!base64 && asset.uri && Platform.OS !== 'web') {
        base64 = await new File(asset.uri).base64().catch(() => '');
      }

      const uploaded = await uploadFileToS3IfEnabled({
        scope: 'store_logo',
        uri: asset.uri,
        base64,
        fileName: asset.fileName || (mimeType === 'image/png' ? 'store-logo.png' : 'store-logo.jpg'),
        mimeType,
        sizeBytes: asset.fileSize || 0,
      });

      if (uploaded.directUpload && uploaded.previewUrl) {
        updateField('logoUrl', uploaded.previewUrl);
        return;
      }

      if (base64) {
        const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
        const bytes = Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
        if (bytes > 700 * 1024) {
          onShowToast('error', t('Image file is too large. Please select an image under 10MB.'));
          return;
        }
        updateField('logoUrl', `data:${mimeType};base64,${base64}`);
      } else if (asset.uri) {
        updateField('logoUrl', asset.uri);
      }
    } catch (err) {
      onShowToast(
        'error',
        err instanceof Error && err.message
          ? err.message
          : t('Unable to process the image file. Please try another image.')
      );
    }
  };

  const activeColor = sanitizeHexColor(themeColor);
  const activeMode = sanitizeThemeMode(themeMode);
  const isCustomColor = !THEME_PRESETS.some(
    (p) => p.hex.toLowerCase() === activeColor.toLowerCase()
  );
  const swatchBorderColor = tokens.isDark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.15)';
  const getSwatchRingStyle = (selected: boolean, outlineHex: string) => [
    styles.swatchRing,
    {
      borderColor: selected ? outlineHex : 'transparent',
      transform: [{ scale: selected ? 1.05 : 1 }],
    },
  ];

  const businessTypeOptions = resolveBusinessOptions(
    BUSINESS_TYPE_OPTIONS,
    configForm.businessType
  );
  const businessCategoryOptions = resolveBusinessOptions(
    BUSINESS_CATEGORY_OPTIONS,
    configForm.businessCategory
  );
  const canUseStaff = isModuleUnlockedForSubscription('staff', subscription);
  const canPrintBarcode = isModuleUnlockedForSubscription('barcodePrint', subscription);
  const canUseCashBank = isSettingAllowedForSubscription('defaultBankDetails', subscription);
  const visiblePlanPrefixes = PREFIX_CONFIG_FIELDS.filter((item) =>
    isSettingAllowedForSubscription(item.key, subscription)
  );
  const hasInvalidBusinessEmail = !isValidOptionalEmail(configForm.email);
  const hasInvalidPan = !isValidOptionalPan(configForm.pan);
  const defaultBankSummary = defaultBankDetail
    ? [
        defaultBankDetail.name ? `${t('A/C Name')}: ${defaultBankDetail.name}` : '',
        defaultBankDetail.bankName,
        defaultBankDetail.branchName ? `${t('Branch')}: ${defaultBankDetail.branchName}` : '',
        defaultBankDetail.accountNumber
          ? `${t('A/C number')}: ${defaultBankDetail.accountNumber}`
          : '',
        defaultBankDetail.ifscCode ? `${t('IFSC code')}: ${defaultBankDetail.ifscCode}` : '',
      ]
        .filter(Boolean)
        .join(' • ')
    : '';

  const monoInputStyle = {
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  } as const;

  return (
    <KeyboardAwareScrollView
      contentContainerStyle={[
        styles.scroll,
        centeredContentStyle(r),
        { paddingHorizontal: r.paddingX },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <View style={[styles.columnsWrap, r.isDesktop ? styles.columnsRow : styles.columnsCol]}>
        {/* Left Column */}
        <View style={[styles.column, r.isDesktop && styles.columnDesktop]}>
          {/* Business Details Card */}
          <Card style={{ gap: 12 }}>
            {SHOW_STORE_PLAN_PAGE && subscription && !subscription.isPlatformAdmin ? (
              <View
                style={[
                  styles.planBanner,
                  { borderBottomColor: tokens.border },
                  r.isTabletOrDesktop && styles.planBannerRow,
                ]}
              >
                <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
                  <View style={styles.planBadgeRow}>
                    <ReactIcon icon={LuCreditCard} size={17} color={tokens.textSecondary} />
                    <Text style={{ fontSize: 13.5, fontWeight: '700', color: tokens.text }}>
                      {t(subscription.planName)}
                    </Text>
                    <View
                      style={[
                        styles.planPill,
                        {
                          backgroundColor: subscription.isExpired
                            ? tokens.roseBg
                            : subscription.isTrial
                              ? tokens.amberBg
                              : tokens.emeraldBg,
                          borderColor: subscription.isExpired
                            ? tokens.roseBorder
                            : subscription.isTrial
                              ? tokens.amberBorder
                              : tokens.emeraldBorder,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          fontSize: 10,
                          fontWeight: '700',
                          color: subscription.isExpired
                            ? tokens.roseText
                            : subscription.isTrial
                              ? tokens.amberText
                              : tokens.emeraldText,
                        }}
                      >
                        {subscription.isExpired
                          ? t('Expired')
                          : subscription.isTrial
                            ? t('15-Day Free Trial')
                            : t('Active')}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.planPill,
                        {
                          backgroundColor: tokens.cardSecondary,
                          borderColor: tokens.border,
                        },
                      ]}
                    >
                      <Text style={{ fontSize: 10, fontWeight: '600', color: tokens.textSecondary }}>
                        {t('Showing settings included in {{plan}}', {
                          plan: t(subscription.shortName || subscription.planName),
                        })}
                      </Text>
                    </View>
                  </View>
                  <Text style={{ fontSize: 11.5, color: tokens.textMuted }}>
                    {t(subscription.billingCycleLabel)} •{' '}
                    {subscription.isExpired
                      ? t('Plan expired — upgrade to resume billing & edits.')
                      : t('{{days}} day(s) remaining', {
                          days: subscription.daysRemaining ?? 0,
                        })}{' '}
                    •{' '}
                    {canUseStaff
                      ? `${t('Staff limit')}: ${subscription.maxStaff ?? t('Unlimited')}`
                      : t('Single Store Admin account only (no sub-users)')}
                  </Text>
                </View>
                {onOpenSubscription ? (
                  <ThemedButton
                    title="Manage Plan & Billing"
                    icon={LuArrowUpRight}
                    compact
                    onPress={onOpenSubscription}
                    style={{ alignSelf: r.isTabletOrDesktop ? 'center' : 'flex-start' }}
                  />
                ) : null}
              </View>
            ) : null}

            <View>
              <Text style={[styles.heading, { color: tokens.text }]}>{t('Business details')}</Text>
              <Text style={{ fontSize: 11.5, color: tokens.textMuted, marginTop: 2 }}>
                {t('Manage your business logo, contact details, business profile, and GSTIN.')}
              </Text>
            </View>

            {/* Logo Square Uploader matching Web */}
            <View style={{ alignItems: 'flex-start', gap: 8 }}>
              <View style={{ position: 'relative' }}>
                <TouchableOpacity
                  activeOpacity={0.82}
                  onPress={handlePickLogo}
                  accessibilityRole="button"
                  accessibilityLabel={
                    configForm.logoUrl ? t('Change logo') : t('Upload logo')
                  }
                  style={[
                    styles.logoBox,
                    {
                      backgroundColor: configForm.logoUrl
                        ? tokens.card
                        : tokens.cardSecondary,
                      borderColor: configForm.logoUrl ? tokens.borderStrong : tokens.border,
                    },
                  ]}
                >
                  {configForm.logoUrl ? (
                    <Image
                      source={{ uri: configForm.logoUrl }}
                      style={styles.logoImg}
                      resizeMode="contain"
                    />
                  ) : (
                    <View style={styles.logoEmptyInner}>
                      <ReactIcon icon={LuUpload} size={18} color={tokens.textMuted} />
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: '600',
                          color: tokens.textSecondary,
                          marginTop: 5,
                          textAlign: 'center',
                        }}
                      >
                        {t('Upload logo')}
                      </Text>
                      {Platform.OS === 'web' ? (
                        <Text
                          style={{
                            fontSize: 9.5,
                            color: tokens.textMuted,
                            textAlign: 'center',
                            marginTop: 1,
                          }}
                        >
                          {t('Click or drag')}
                        </Text>
                      ) : null}
                    </View>
                  )}
                </TouchableOpacity>

                {configForm.logoUrl ? (
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() => updateField('logoUrl', '')}
                    accessibilityRole="button"
                    accessibilityLabel={t('Remove logo')}
                    hitSlop={6}
                    style={styles.logoRemoveBtn}
                  >
                    <ReactIcon icon={LuX} size={13} color="#ffffff" />
                  </TouchableOpacity>
                ) : null}
              </View>

              <Text style={{ fontSize: 10.5, color: tokens.textMuted }}>
                {configForm.logoUrl
                  ? t('Preview on bills & header')
                  : t('Supports PNG, JPG, JPEG.')}
              </Text>
            </View>

            <View style={{ gap: 10 }}>
              <LabeledInput
                label="Business name"
                required
                value={configForm.storeName}
                onChangeText={(val) => updateField('storeName', val)}
              />
              <LabeledInput
                label="Business description or caption"
                value={configForm.tagline}
                onChangeText={(val) => updateField('tagline', val)}
              />
              <PhoneInputField
                label="Business phone number"
                required
                value={configForm.phone}
                onChangeText={(val) => updateField('phone', val)}
              />
              <LabeledInput
                label="Business email"
                keyboardType="email-address"
                autoCapitalize="none"
                placeholder="store@example.com"
                value={configForm.email}
                onChangeText={(val) => updateField('email', val)}
                isInvalid={hasInvalidBusinessEmail}
                errorMessage={
                  hasInvalidBusinessEmail ? t('Please enter a valid email address.') : undefined
                }
              />
              <SelectField
                label="Business type"
                placeholder="Select or type business type"
                searchPlaceholder="Search or type custom..."
                allowCustom
                value={configForm.businessType}
                options={businessTypeOptions}
                onChange={(val) => updateField('businessType', val)}
              />
              <SelectField
                label="Business category"
                placeholder="Select or type business category"
                searchPlaceholder="Search or type custom..."
                allowCustom
                value={configForm.businessCategory}
                options={businessCategoryOptions}
                onChange={(val) => updateField('businessCategory', val)}
              />
              <LabeledInput
                label="Business GSTIN"
                autoCapitalize="characters"
                value={configForm.gstin}
                onChangeText={(val) => updateField('gstin', val)}
                style={monoInputStyle}
              />
              <LabeledInput
                label="Business address"
                required
                multiline
                value={configForm.address}
                onChangeText={(val) => updateField('address', val)}
              />
            </View>
          </Card>

          {/* Tax, UPI & Invoice Details Card */}
          <Card style={{ gap: 12 }}>
            <View>
              <Text style={[styles.heading, { color: tokens.text }]}>
                {t('Tax, UPI & invoice details')}
              </Text>
              <Text style={{ fontSize: 11.5, color: tokens.textMuted, marginTop: 2 }}>
                {t('Configure PAN, website, merchant UPI payment VPA, and A4 invoice terms.')}
              </Text>
            </View>
            <View style={{ gap: 10 }}>
              <LabeledInput
                label="PAN number (optional)"
                autoCapitalize="characters"
                maxLength={10}
                placeholder="Auto from GSTIN if blank"
                value={configForm.pan}
                onChangeText={(val) =>
                  updateField(
                    'pan',
                    val
                      .toUpperCase()
                      .replace(/[^A-Z0-9]/g, '')
                      .slice(0, 10)
                  )
                }
                style={monoInputStyle}
                isInvalid={hasInvalidPan}
                errorMessage={
                  hasInvalidPan
                    ? t('PAN must be 10 characters (e.g. ABCDE1234F).')
                    : undefined
                }
              />
              <LabeledInput
                label="Store website (optional)"
                keyboardType="url"
                autoCapitalize="none"
                placeholder="https://example.com"
                value={configForm.website}
                onChangeText={(val) => updateField('website', val)}
              />
              <LabeledInput
                label="Merchant UPI VPA ID"
                autoCapitalize="none"
                value={configForm.upiVpa}
                onChangeText={(val) => updateField('upiVpa', val)}
                placeholder="e.g. yourstore@okhdfcbank"
                style={monoInputStyle}
              />
              <LabeledInput
                label="A4 Invoice Terms & Conditions (one per line)"
                multiline
                value={configForm.invoiceTerms}
                onChangeText={(val) => updateField('invoiceTerms', val)}
                placeholder="(1) Goods once sold will not be accepted return"
              />
            </View>
            {canUseCashBank ? (
              <View style={{ borderTopWidth: 1, borderTopColor: tokens.border, paddingTop: 10, gap: 6 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: tokens.text }}>
                  {t('A4 invoice bank details')}
                </Text>
                <Text style={{ fontSize: 11.5, color: tokens.textMuted, lineHeight: 16 }}>
                  {defaultBankDetail
                    ? t('Showing default bank account: {{bank}}', {
                        bank: defaultBankSummary,
                      })
                    : t('Automatically uses your Default Bank Account from Bank Accounts (no separate setting required).')}
                </Text>
                {onOpenBankAccounts ? (
                  <ThemedButton
                    title={t('Manage Bank Accounts')}
                    variant="secondary"
                    icon={LuArrowUpRight}
                    compact
                    onPress={onOpenBankAccounts}
                    style={{ alignSelf: 'flex-start' }}
                  />
                ) : null}
              </View>
            ) : null}
          </Card>

          {/* Thermal Printer Card */}
          <Card style={{ gap: 12 }}>
            <View>
              <Text style={[styles.heading, { color: tokens.text }]}>
                {t('Thermal printer')}
              </Text>
              <Text style={{ fontSize: 11.5, color: tokens.textMuted, marginTop: 2 }}>
                {t('Select the roll paper width used for POS receipts and PDF prints.')}
              </Text>
            </View>
            <SelectField
              label="Printer roll paper width"
              allowClear={false}
              searchable={false}
              value={configForm.printerPaperWidth || '58mm'}
              options={PRINTER_PAPER_WIDTH_OPTIONS}
              onChange={(width) => updateField('printerPaperWidth', width || '58mm')}
            />
          </Card>
        </View>

        {/* Right Column */}
        <View style={[styles.column, r.isDesktop && styles.columnDesktop]}>
          {/* Document & Voucher Prefixes Card */}
          <Card style={{ gap: 12 }}>
            <View>
              <Text style={[styles.heading, { color: tokens.text }]}>
                {t('Document & voucher prefixes')}
              </Text>
              <Text style={{ fontSize: 11.5, color: tokens.textMuted, marginTop: 2 }}>
                {t('Set starting prefixes for auto-generated invoice and voucher numbers.')}
              </Text>
            </View>
            <View style={{ gap: 10 }}>
              <LabeledInput
                label="Invoice number prefix"
                autoCapitalize="characters"
                value={configForm.invoicePrefix}
                onChangeText={(val) => updateField('invoicePrefix', val)}
                style={monoInputStyle}
              />
              {visiblePlanPrefixes.map((pref) => (
                <LabeledInput
                  key={pref.key}
                  label={pref.label}
                  autoCapitalize="characters"
                  value={configForm[pref.key]}
                  onChangeText={(val) => updateField(pref.key, val)}
                  style={monoInputStyle}
                />
              ))}
            </View>
          </Card>

          {/* Automated Overdue Reminders Card */}
          <Card style={{ gap: 12 }}>
            <View>
              <Text style={[styles.heading, { color: tokens.text }]}>
                {t('Automated overdue reminders')}
              </Text>
              <Text style={{ fontSize: 11.5, color: tokens.textMuted, marginTop: 2 }}>
                {t('Configure automatic WhatsApp link queueing and Email reminders for overdue invoices.')}
              </Text>
            </View>
            <TouchableOpacity
              activeOpacity={0.78}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: configForm.autoReminderEnabled }}
              onPress={() => updateField('autoReminderEnabled', !configForm.autoReminderEnabled)}
              style={styles.checkboxRow}
            >
              <View
                style={[
                  styles.checkboxBox,
                  {
                    backgroundColor: configForm.autoReminderEnabled
                      ? tokens.palette.accent
                      : 'transparent',
                    borderColor: configForm.autoReminderEnabled
                      ? tokens.palette.accent
                      : tokens.borderStrong,
                  },
                ]}
              >
                {configForm.autoReminderEnabled ? (
                  <ReactIcon icon={LuCheck} size={13} color={tokens.palette.accentFg} />
                ) : null}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: tokens.text }}>
                  {t('Enable automated overdue reminders')}
                </Text>
                <Text style={{ fontSize: 11, color: tokens.textMuted, marginTop: 2 }}>
                  {t('Automatically queue WhatsApp links and send Email reminders for overdue invoices.')}
                </Text>
              </View>
            </TouchableOpacity>

            <View style={{ gap: 10 }}>
              <LabeledInput
                label="Days after due date to start reminding"
                keyboardType="numeric"
                value={configForm.autoReminderDaysAfterDue}
                onChangeText={(val) =>
                  updateField('autoReminderDaysAfterDue', val.replace(/[^0-9]/g, ''))
                }
                style={monoInputStyle}
              />
              <LabeledInput
                label="Minimum days between repeat reminders"
                keyboardType="numeric"
                value={configForm.autoReminderCooldownDays}
                onChangeText={(val) =>
                  updateField('autoReminderCooldownDays', val.replace(/[^0-9]/g, ''))
                }
                style={monoInputStyle}
              />
            </View>
          </Card>

          {/* Inventory & Barcode Tracking Card */}
          <Card style={{ gap: 12 }}>
            <View>
              <Text style={[styles.heading, { color: tokens.text }]}>
                {t('Inventory & barcode tracking')}
              </Text>
              <Text style={{ fontSize: 11.5, color: tokens.textMuted, marginTop: 2 }}>
                {t('Control item-level serial number and IMEI tracking across inventory and billing.')}
              </Text>
            </View>
            <TouchableOpacity
              activeOpacity={0.78}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: configForm.enableSerialTracking }}
              onPress={() => updateField('enableSerialTracking', !configForm.enableSerialTracking)}
              style={styles.checkboxRow}
            >
              <View
                style={[
                  styles.checkboxBox,
                  {
                    backgroundColor: configForm.enableSerialTracking
                      ? tokens.palette.accent
                      : 'transparent',
                    borderColor: configForm.enableSerialTracking
                      ? tokens.palette.accent
                      : tokens.borderStrong,
                  },
                ]}
              >
                {configForm.enableSerialTracking ? (
                  <ReactIcon icon={LuCheck} size={13} color={tokens.palette.accentFg} />
                ) : null}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: tokens.text }}>
                  {t('Track Serial / IMEI')}
                </Text>
                <Text style={{ fontSize: 11, color: tokens.textMuted, marginTop: 2 }}>
                  {canPrintBarcode
                    ? t('Show SR No. / IMEI fields in Inventory items and barcode sticker options.')
                    : t('Show SR No. / IMEI fields in Inventory items and sales bills.')}
                </Text>
              </View>
            </TouchableOpacity>
          </Card>

          {/* Appearance, Language, Display Mode & Project Theme Color Card */}
          <Card style={{ gap: 14, borderRadius: 20 }}>
            {/* Application Language: English / Gujarati / Hindi */}
            <View style={{ gap: 8 }}>
              <Text style={[styles.fieldLabel, { color: tokens.textSecondary, marginBottom: 0 }]}>
                {t('Application language')}
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                {LANGUAGE_OPTIONS.map((opt) => {
                  const isSelected = language === opt.code;
                  return (
                    <TouchableOpacity
                      key={opt.code}
                      activeOpacity={0.8}
                      onPress={() => handleSelectLanguage(opt.code)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isSelected }}
                      style={[
                        styles.optionCard,
                        {
                          minWidth: 138,
                          backgroundColor: isSelected
                            ? tokens.palette.accent
                            : tokens.cardSecondary,
                          borderColor: isSelected ? tokens.palette.accent : tokens.border,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.optionIconWrap,
                          {
                            backgroundColor: isSelected
                              ? tokens.isDark
                                ? 'rgba(0,0,0,0.14)'
                                : 'rgba(255,255,255,0.18)'
                              : tokens.card,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '700',
                            color: isSelected ? tokens.palette.accentFg : tokens.text,
                          }}
                        >
                          {opt.shortLabel}
                        </Text>
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text
                          numberOfLines={1}
                          style={{
                            fontSize: 12.5,
                            fontWeight: '700',
                            color: isSelected ? tokens.palette.accentFg : tokens.text,
                          }}
                        >
                          {opt.nativeName}
                        </Text>
                        <Text
                          numberOfLines={1}
                          style={{
                            fontSize: 10.5,
                            color: isSelected ? tokens.palette.accentFg : tokens.textMuted,
                            opacity: isSelected ? 0.82 : 1,
                          }}
                        >
                          {opt.code === 'en' ? t('English') : t(opt.name)}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Display Mode: Light / Dark / System */}
            <View style={{ gap: 8 }}>
              <Text style={[styles.fieldLabel, { color: tokens.textSecondary, marginBottom: 0 }]}>
                {t('Display mode (Light & Dark)')}
              </Text>
              <View style={styles.modeGrid}>
                {DISPLAY_MODE_OPTIONS.map((opt) => {
                  const isSelected = activeMode === opt.id;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      activeOpacity={0.82}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isSelected }}
                      onPress={() => setThemePrefs({ themeMode: opt.id }, false)}
                      style={[
                        styles.optionCard,
                        {
                          minWidth: 160,
                          backgroundColor: isSelected
                            ? tokens.palette.accent
                            : tokens.cardSecondary,
                          borderColor: isSelected ? tokens.palette.accent : tokens.border,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.optionIconWrap,
                          {
                            backgroundColor: isSelected
                              ? tokens.isDark
                                ? 'rgba(0,0,0,0.14)'
                                : 'rgba(255,255,255,0.18)'
                              : tokens.card,
                          },
                        ]}
                      >
                        <ReactIcon
                          icon={opt.icon}
                          size={17}
                          color={isSelected ? tokens.palette.accentFg : tokens.textSecondary}
                        />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text
                          numberOfLines={1}
                          style={{
                            fontSize: 12.5,
                            fontWeight: '700',
                            color: isSelected ? tokens.palette.accentFg : tokens.text,
                          }}
                        >
                          {t(opt.label)}
                        </Text>
                        <Text
                          numberOfLines={1}
                          style={{
                            fontSize: 10.5,
                            color: isSelected ? tokens.palette.accentFg : tokens.textMuted,
                            opacity: isSelected ? 0.82 : 1,
                          }}
                        >
                          {t(opt.desc)}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Project Theme Accent Color Presets + Custom Color Picker */}
            <View style={{ gap: 10 }}>
              <Text style={[styles.fieldLabel, { color: tokens.textSecondary, marginBottom: 0 }]}>
                {t('Project theme color')}
              </Text>
              <View style={styles.swatchRow}>
                {THEME_PRESETS.map((preset) => {
                  const isSelected = activeColor.toLowerCase() === preset.hex.toLowerCase();
                  const swatchHex = tokens.isDark ? preset.darkHex : preset.hex;
                  return (
                    <TouchableOpacity
                      key={preset.id}
                      activeOpacity={0.82}
                      accessibilityLabel={t(preset.name)}
                      accessibilityState={{ selected: isSelected }}
                      onPress={() => setThemePrefs({ themeColor: preset.hex }, false)}
                      style={getSwatchRingStyle(isSelected, swatchHex)}
                    >
                      <View
                        style={[
                          styles.swatchCircle,
                          { backgroundColor: swatchHex, borderColor: swatchBorderColor },
                        ]}
                      />
                    </TouchableOpacity>
                  );
                })}

                {/* Last Circle: Custom Brand Color Picker */}
                <TouchableOpacity
                  activeOpacity={0.82}
                  accessibilityLabel={
                    isCustomColor
                      ? t('Custom brand color {{color}}', { color: activeColor.toUpperCase() })
                      : t('Custom brand color')
                  }
                  accessibilityState={{ selected: isCustomColor }}
                  onPress={() => setColorPickerOpen(true)}
                  style={getSwatchRingStyle(isCustomColor, activeColor)}
                >
                  <View
                    style={[
                      styles.swatchCircle,
                      {
                        backgroundColor: isCustomColor ? activeColor : 'transparent',
                        borderColor: swatchBorderColor,
                      },
                    ]}
                  >
                    {!isCustomColor ? (
                      <Svg width={28} height={28} viewBox="0 0 28 28">
                        {COLOR_WHEEL_PATHS.map((slice) => (
                          <Path key={slice.color} d={slice.d} fill={slice.color} />
                        ))}
                      </Svg>
                    ) : null}
                  </View>
                </TouchableOpacity>
              </View>
            </View>
          </Card>
        </View>
      </View>

      <ColorPickerModal
        visible={colorPickerOpen}
        initialColor={activeColor}
        title="Choose Store Brand Color"
        onClose={() => setColorPickerOpen(false)}
        onSelect={(hex) => setThemePrefs({ themeColor: hex }, false)}
      />
    </KeyboardAwareScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { padding: 12, gap: 12, paddingBottom: 40 },
  columnsWrap: { gap: 12 },
  columnsRow: { flexDirection: 'row', alignItems: 'flex-start' },
  columnsCol: { flexDirection: 'column' },
  column: { gap: 12, minWidth: 0 },
  columnDesktop: { flex: 1 },
  planBanner: {
    paddingBottom: 12,
    borderBottomWidth: 1,
    gap: 10,
  },
  planBannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  planBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  planPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  heading: { fontSize: 15, fontWeight: '800' },
  fieldLabel: { fontSize: 12, fontWeight: '600', marginBottom: 6 },
  logoBox: {
    width: 112,
    height: 112,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  logoEmptyInner: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  logoImg: { width: '100%', height: '100%' },
  logoRemoveBtn: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#dc2626',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingTop: 2,
  },
  checkboxBox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  modeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    flexGrow: 1,
  },
  optionIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
  },
  swatchRing: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 2,
    padding: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
