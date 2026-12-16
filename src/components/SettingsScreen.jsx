import React, { useState, useEffect, useRef } from 'react';
import { toast } from 'react-toastify';
import {
  LuUpload,
  LuX,
  LuSun,
  LuMoon,
  LuMonitor,
  LuCreditCard,
  LuArrowUpRight
} from 'react-icons/lu';
import {
  THEME_PRESETS,
  DEFAULT_THEME_COLOR,
  DEFAULT_THEME_MODE,
  applyTheme,
  resolveMigratedThemeColor,
  sanitizeHexColor,
  sanitizeThemeMode,
  resolveEffectiveMode
} from '../utils/theme';
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_OPTIONS,
  sanitizeLanguage
} from '../../shared/i18n/index.js';
import {
  BUSINESS_TYPE_OPTIONS,
  BUSINESS_CATEGORY_OPTIONS,
  resolveBusinessOptions
} from '../../shared/businessOptions.js';
import {
  SHOW_STORE_PLAN_PAGE,
  isModuleUnlockedForSubscription,
  isSettingAllowedForSubscription
} from '../../shared/subscriptionPlans.js';
import { validatePhoneNumber } from '../../shared/phoneCountries.js';
import { useTranslation } from '../context/LanguageContext';
import { usePageHeader } from '../utils/pageHeader';
import AppCheckbox from './common/AppCheckbox';
import AppComboInput from './common/AppComboInput';
import AppInput from './common/AppInput';
import AppPhoneInput from './common/AppPhoneInput';
import AppSelect from './common/AppSelect';
import { apiClient, getApiData } from '../utils/apiClient';
import AppTextarea from './common/AppTextarea';
import { uploadToS3IfEnabled } from '../utils/s3Upload';

const THEME_TOAST_ID = 'settings-theme-toast';
const SETTINGS_TOAST_ID = 'settings-config-toast';
const LOGO_UPLOAD_TOAST_ID = 'settings-logo-upload-toast';
const CONFIG_SAVE_DEBOUNCE_MS = 600;
const ALLOWED_LOGO_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg']);

function isValidLogoImageFile(file) {
  if (!file) return false;
  const mimeType = String(file.type || '').trim().toLowerCase();
  const fileName = String(file.name || '').trim();
  const hasValidExt = /\.(png|jpe?g)$/i.test(fileName);
  const hasAnyExt = /\.[a-z0-9]+$/i.test(fileName);
  const isValidMime = mimeType ? ALLOWED_LOGO_MIME_TYPES.has(mimeType) : hasValidExt;
  return isValidMime && (!hasAnyExt || hasValidExt);
}

function isValidOptionalEmail(value) {
  const trimmed = String(value || '').trim();
  if (!trimmed) return true;
  return trimmed.length <= 120 && /^[^\s@]+@([^\s@.]+\.)+[^\s@.]{2,}$/.test(trimmed);
}

function isValidOptionalPan(value) {
  const normalized = String(value || '').trim().toUpperCase();
  if (!normalized) return true;
  return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(normalized);
}

const CONFIG_DEFAULTS = {
  logoUrl: '',
  storeName: '',
  tagline: '',
  businessType: '',
  businessCategory: '',
  gstin: '',
  pan: '',
  website: '',
  phone: '',
  email: '',
  upiVpa: '',
  address: '',
  invoiceTerms: '',
  printerPaperWidth: '58mm',
  invoicePrefix: 'INV',
  purchasePrefix: 'PUR',
  rojgarPrefix: 'ROJ',
  expensePrefix: 'EXP',
  cashBankPrefix: 'CBT',
  journalPrefix: 'JV',
  notePrefix: 'ACN',
  autoReminderDaysAfterDue: 3,
  autoReminderCooldownDays: 7,
  autoReminderEnabled: true,
  enableSerialTracking: false
};

const PREFIX_CONFIG_FIELDS = [
  { key: 'purchasePrefix', label: 'Purchase number prefix', defaultVal: 'PUR' },
  { key: 'rojgarPrefix', label: 'Rojgar voucher prefix', defaultVal: 'ROJ' },
  { key: 'expensePrefix', label: 'Expense voucher prefix', defaultVal: 'EXP' },
  { key: 'cashBankPrefix', label: 'Cash/Bank voucher prefix', defaultVal: 'CBT' },
  { key: 'journalPrefix', label: 'Journal voucher prefix', defaultVal: 'JV' },
  { key: 'notePrefix', label: 'Debit/Credit note prefix', defaultVal: 'ACN' }
];
const PREFIX_KEY_SET = new Set([
  'printerPaperWidth',
  'invoicePrefix',
  ...PREFIX_CONFIG_FIELDS.map(f => f.key)
]);

const REQUIRED_CONFIG_FIELDS = new Set(['storeName', 'phone', 'address']);

function showStatusToast(toastId, message, type = 'success') {
  if (toast.isActive(toastId)) {
    toast.update(toastId, { render: message, type, autoClose: 2500 });
  } else {
    toast[type](message, { toastId, autoClose: 2500 });
  }
}

async function putSettingsUpdate(authToken, payload) {
  const res = await apiClient.put('/api/settings', payload, {
    headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
    silent: true
  });
  return { res, data: getApiData(res) };
}

function normalizeConfigField(key, source) {
  const raw = source?.[key];
  if (key === 'enableSerialTracking') return raw === true;
  if (key === 'autoReminderEnabled') return raw !== false;
  if (key === 'autoReminderDaysAfterDue') return Number(raw ?? CONFIG_DEFAULTS[key]) || 0;
  if (key === 'autoReminderCooldownDays') return Math.max(1, Number(raw ?? CONFIG_DEFAULTS[key]) || 7);
  if (PREFIX_KEY_SET.has(key)) return String(raw || CONFIG_DEFAULTS[key]);
  return String(raw ?? CONFIG_DEFAULTS[key]);
}

function getChangedConfigPatch(currentForm, savedSettings, subscription = null) {
  const patch = {};
  for (const key of Object.keys(CONFIG_DEFAULTS)) {
    if (!isSettingAllowedForSubscription(key, subscription)) continue;
    const nextVal = normalizeConfigField(key, currentForm);
    const savedVal = normalizeConfigField(key, savedSettings);
    if (nextVal === savedVal) continue;
    // Skip wiping previously populated required fields while the user clears & retypes them
    if (REQUIRED_CONFIG_FIELDS.has(key) && String(nextVal).trim() === '' && String(savedVal).trim() !== '') {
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
        ? String(nextVal).trim()
        : key === 'pan'
          ? String(nextVal).trim().toUpperCase()
          : nextVal;
  }
  return patch;
}

export default function SettingsScreen({
  settings,
  onUpdateSettings,
  token,
  subscription = null,
  onOpenSubscription,
  defaultBankDetail = null,
  onOpenBankAccounts
}) {
  const { language, setLanguage, t } = useTranslation();
  usePageHeader(
    'Store & printer configuration',
    'Manage store details, tax credentials, UPI payment VPAs, and thermal printer settings.'
  );
  const [formData, setFormData] = useState({
    logoUrl: '',
    themeMode: DEFAULT_THEME_MODE,
    language: sanitizeLanguage(settings?.language || language || DEFAULT_LANGUAGE),
    ...settings,
    themeColor: settings?.themeColor
      ? resolveMigratedThemeColor(settings.themeColor, settings.themeVersion)
      : DEFAULT_THEME_COLOR,
  });
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef(null);
  const savedSettingsRef = useRef(settings);
  const subscriptionRef = useRef(subscription);
  const formDataRef = useRef(formData);
  const tokenRef = useRef(token);
  const onUpdateSettingsRef = useRef(onUpdateSettings);
  const isMountedRef = useRef(true);
  const themeDebounceRef = useRef(null);
  const latestThemeSaveIdRef = useRef(0);
  const themeAutoSavedRef = useRef(false);
  const configDebounceRef = useRef(null);
  const latestConfigSaveIdRef = useRef(0);
  const settingsAutoSavedRef = useRef(false);

  formDataRef.current = formData;
  subscriptionRef.current = subscription;
  tokenRef.current = token;
  onUpdateSettingsRef.current = onUpdateSettings;

  useEffect(() => {
    savedSettingsRef.current = settings;
    const cleanColor = resolveMigratedThemeColor(
      settings?.themeColor || DEFAULT_THEME_COLOR,
      settings?.themeVersion
    );
    const cleanMode = sanitizeThemeMode(settings?.themeMode || DEFAULT_THEME_MODE);
    if (themeAutoSavedRef.current) {
      themeAutoSavedRef.current = false;
      if (themeDebounceRef.current) return;
      setFormData(prev => ({
        ...prev,
        themeColor: cleanColor,
        themeMode: cleanMode
      }));
      return;
    }
    if (settingsAutoSavedRef.current) {
      settingsAutoSavedRef.current = false;
      return;
    }
    setFormData({
      logoUrl: '',
      ...settings,
      themeColor: cleanColor,
      themeMode: cleanMode
    });
  }, [settings]);

  // Live preview theme changes (throttled via rAF so native color-wheel drag never stutters)
  useEffect(() => {
    const frameId = requestAnimationFrame(() => {
      applyTheme(
        {
          themeColor: formData.themeColor || DEFAULT_THEME_COLOR,
          themeMode: formData.themeMode || DEFAULT_THEME_MODE
        },
        { persistLocal: false }
      );
    });
    return () => cancelAnimationFrame(frameId);
  }, [formData.themeColor, formData.themeMode]);

  // Auto-apply theme changes with debounce after mode or color selection
  useEffect(() => {
    const nextColor = sanitizeHexColor(formData.themeColor);
    const nextMode = sanitizeThemeMode(formData.themeMode);
    const savedColor = resolveMigratedThemeColor(
      savedSettingsRef.current?.themeColor || DEFAULT_THEME_COLOR,
      savedSettingsRef.current?.themeVersion
    );
    const savedMode = sanitizeThemeMode(savedSettingsRef.current?.themeMode || DEFAULT_THEME_MODE);

    if (nextColor === savedColor && nextMode === savedMode) {
      if (themeDebounceRef.current) {
        clearTimeout(themeDebounceRef.current);
        themeDebounceRef.current = null;
      }
      return;
    }

    themeDebounceRef.current = setTimeout(() => {
      themeDebounceRef.current = null;
      saveThemeOnly(nextColor, nextMode);
    }, 400);

    return () => {
      if (themeDebounceRef.current) {
        clearTimeout(themeDebounceRef.current);
        themeDebounceRef.current = null;
      }
    };
  }, [formData.themeColor, formData.themeMode]);

  // Auto-save store, printer & reminder settings with debounce
  useEffect(() => {
    const changedPatch = getChangedConfigPatch(formData, savedSettingsRef.current, subscriptionRef.current);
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
        formDataRef.current,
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
  }, [formData, subscription]);

  // Flush pending config edits and restore unsaved theme preview on unmount
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (themeDebounceRef.current) clearTimeout(themeDebounceRef.current);
      if (configDebounceRef.current) {
        clearTimeout(configDebounceRef.current);
        configDebounceRef.current = null;
        const pendingPatch = getChangedConfigPatch(
          formDataRef.current,
          savedSettingsRef.current,
          subscriptionRef.current
        );
        saveConfigPatch(pendingPatch);
      }
      const saved = savedSettingsRef.current;
      applyTheme(
        {
          themeColor: resolveMigratedThemeColor(saved?.themeColor, saved?.themeVersion),
          themeMode: saved?.themeMode || DEFAULT_THEME_MODE
        },
        { persistLocal: true }
      );
    };
  }, []);

  // Handle image compression and setting base64
  const processImageFile = (file) => {
    toast.dismiss(LOGO_UPLOAD_TOAST_ID);
    if (!file) return;

    if (!isValidLogoImageFile(file)) {
      showStatusToast(
        LOGO_UPLOAD_TOAST_ID,
        t('Please upload a PNG or JPG image file only.'),
        'error'
      );
      return;
    }

    // Limit raw upload to 10MB before canvas processing
    if (file.size > 10 * 1024 * 1024) {
      showStatusToast(
        LOGO_UPLOAD_TOAST_ID,
        t('Image file is too large. Please select an image under 10MB.'),
        'error'
      );
      return;
    }

    const reader = new FileReader();
    reader.onload = (readerEvent) => {
      const img = new window.Image();
      img.onload = async () => {
        // Scale proportionally to max 600px width/height for optimal receipt & layout performance
        const MAX_DIMENSION = 600;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > MAX_DIMENSION) {
            height = Math.round((height * MAX_DIMENSION) / width);
            width = MAX_DIMENSION;
          }
        } else {
          if (height > MAX_DIMENSION) {
            width = Math.round((width * MAX_DIMENSION) / height);
            height = MAX_DIMENSION;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        // WebP keeps transparency and is smaller. Fall back to PNG (transparent)
        // or JPEG (opaque) when the browser cannot encode WebP.
        let compressedBase64 = '';
        try {
          const webp = canvas.toDataURL('image/webp', 0.85);
          if (webp.startsWith('data:image/webp')) compressedBase64 = webp;
        } catch {
          compressedBase64 = '';
        }
        if (!compressedBase64) {
          const mimeType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
          compressedBase64 = canvas.toDataURL(mimeType, 0.88);
        }

        try {
          const uploaded = await uploadToS3IfEnabled({
            scope: 'store_logo',
            dataUrl: compressedBase64,
            fileName: file.name || 'store-logo.webp',
            token
          });
          setFormData(prev => ({ ...prev, logoUrl: uploaded.directUpload ? uploaded.previewUrl : compressedBase64 }));
        } catch (err) {
          showStatusToast(
            LOGO_UPLOAD_TOAST_ID,
            err?.message || t('Unable to process the image file. Please try another image.'),
            'error'
          );
        }
      };

      img.onerror = () => {
        showStatusToast(
          LOGO_UPLOAD_TOAST_ID,
          t('Unable to process the image file. Please try another image.'),
          'error'
        );
      };

      img.src = readerEvent.target.result;
    };

    reader.onerror = () => {
      showStatusToast(LOGO_UPLOAD_TOAST_ID, t('Error reading file. Please try again.'), 'error');
    };

    reader.readAsDataURL(file);
  };

  const handleFileInputChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      processImageFile(file);
    }
    e.target.value = '';
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processImageFile(file);
    }
  };

  const handleRemoveLogo = () => {
    setFormData(prev => ({ ...prev, logoUrl: '' }));
    toast.dismiss(LOGO_UPLOAD_TOAST_ID);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleSelectLanguage = async (nextLang) => {
    const prevLang = sanitizeLanguage(savedSettingsRef.current?.language || formData.language || language || DEFAULT_LANGUAGE);
    const cleanLang = setLanguage(nextLang, { persistLocal: true, source: 'user' });
    setFormData(prev => ({ ...prev, language: cleanLang }));
    onUpdateSettingsRef.current({ ...savedSettingsRef.current, language: cleanLang });

    try {
      const authToken = tokenRef.current || localStorage.getItem('ezo_token');
      const { res, data } = await putSettingsUpdate(authToken, { language: cleanLang });
      if (!res.ok || !data?.success || !data?.settings) {
        setLanguage(prevLang, { persistLocal: true, source: 'user' });
        setFormData(prev => ({ ...prev, language: prevLang }));
        onUpdateSettingsRef.current(savedSettingsRef.current);
        showStatusToast(THEME_TOAST_ID, t(data?.message || 'Failed to save settings'), 'error');
        return;
      }
      savedSettingsRef.current = data.settings;
      settingsAutoSavedRef.current = true;
      onUpdateSettingsRef.current(data.settings);
      showStatusToast(THEME_TOAST_ID, t('Language updated across app'));
    } catch (err) {
      console.error('Failed to save language:', err);
      setLanguage(prevLang, { persistLocal: true, source: 'user' });
      setFormData(prev => ({ ...prev, language: prevLang }));
      onUpdateSettingsRef.current(savedSettingsRef.current);
      showStatusToast(THEME_TOAST_ID, t('Failed to save settings'), 'error');
    }
  };

  const saveThemeOnly = async (nextColor = formData.themeColor, nextMode = formData.themeMode) => {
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

    setFormData(prev => (
      prev.themeColor === cleanColor && prev.themeMode === cleanMode
        ? prev
        : { ...prev, themeColor: cleanColor, themeMode: cleanMode }
    ));
    applyTheme({ themeColor: cleanColor, themeMode: cleanMode }, { persistLocal: true });

    try {
      const authToken = tokenRef.current || localStorage.getItem('ezo_token');
      const { res, data } = await putSettingsUpdate(authToken, { themeColor: cleanColor, themeMode: cleanMode });
      if (requestId !== latestThemeSaveIdRef.current) return;

      if (!res.ok || !data?.success || !data?.settings) {
        if (isMountedRef.current) {
          setFormData(prev => ({ ...prev, themeColor: prevColor, themeMode: prevMode }));
        }
        applyTheme({ themeColor: prevColor, themeMode: prevMode }, { persistLocal: true });
        onUpdateSettingsRef.current(savedSettingsRef.current);
        showStatusToast(THEME_TOAST_ID, t(data?.message || 'Failed to save settings'), 'error');
        return;
      }

      savedSettingsRef.current = data.settings;
      themeAutoSavedRef.current = true;
      onUpdateSettingsRef.current(data.settings);
      showStatusToast(THEME_TOAST_ID, t('Theme updated across app'));
    } catch (err) {
      console.error('Failed to save theme:', err);
      if (requestId !== latestThemeSaveIdRef.current) return;

      if (isMountedRef.current) {
        setFormData(prev => ({ ...prev, themeColor: prevColor, themeMode: prevMode }));
      }
      applyTheme({ themeColor: prevColor, themeMode: prevMode }, { persistLocal: true });
      onUpdateSettingsRef.current(savedSettingsRef.current);
      showStatusToast(THEME_TOAST_ID, t('Failed to save settings'), 'error');
    }
  };

  const saveConfigPatch = async (patch) => {
    if (!patch || Object.keys(patch).length === 0) return;
    if (configDebounceRef.current) {
      clearTimeout(configDebounceRef.current);
      configDebounceRef.current = null;
    }
    const requestId = ++latestConfigSaveIdRef.current;

    const rollbackPatchKeys = () => {
      if (!isMountedRef.current) return;
      const saved = savedSettingsRef.current;
      setFormData(prev => {
        const next = { ...prev };
        for (const key of Object.keys(patch)) {
          if (normalizeConfigField(key, prev) === patch[key]) {
            next[key] = saved?.[key] ?? CONFIG_DEFAULTS[key];
          }
        }
        return next;
      });
    };

    try {
      const authToken = tokenRef.current || localStorage.getItem('ezo_token');
      const { res, data } = await putSettingsUpdate(authToken, patch);
      if (!res.ok || !data?.success || !data?.settings) {
        if (requestId === latestConfigSaveIdRef.current) {
          rollbackPatchKeys();
          showStatusToast(SETTINGS_TOAST_ID, t(data?.message || 'Failed to save settings'), 'error');
        }
        return;
      }

      if (isMountedRef.current) {
        savedSettingsRef.current = data.settings;
        settingsAutoSavedRef.current = true;
      }
      onUpdateSettingsRef.current(data.settings);
      if (requestId === latestConfigSaveIdRef.current) {
        showStatusToast(SETTINGS_TOAST_ID, t('Settings updated'), 'success');
      }
    } catch (err) {
      console.error('Failed to save settings:', err);
      if (requestId === latestConfigSaveIdRef.current) {
        rollbackPatchKeys();
        showStatusToast(SETTINGS_TOAST_ID, t('Failed to save settings'), 'error');
      }
    }
  };

  const handleFormSubmit = (e) => {
    e.preventDefault();
    if (formDataRef.current.phone && !validatePhoneNumber(formDataRef.current.phone, { required: true }).valid) {
      showStatusToast(SETTINGS_TOAST_ID, t('Please enter a valid phone number.'), 'error');
    }
    if (!isValidOptionalEmail(formDataRef.current.email)) {
      showStatusToast(SETTINGS_TOAST_ID, t('Please enter a valid email address.'), 'error');
    }
    if (!isValidOptionalPan(formDataRef.current.pan)) {
      showStatusToast(SETTINGS_TOAST_ID, t('PAN must be 10 characters (e.g. ABCDE1234F).'), 'error');
    }
    const pendingPatch = getChangedConfigPatch(
      formDataRef.current,
      savedSettingsRef.current,
      subscriptionRef.current
    );
    if (Object.keys(pendingPatch).length > 0) {
      saveConfigPatch(pendingPatch);
    }
  };

  const canUseStaff = isModuleUnlockedForSubscription('staff', subscription);
  const canPrintBarcode = isModuleUnlockedForSubscription('barcodePrint', subscription);
  const canUseCashBank = isSettingAllowedForSubscription('defaultBankDetails', subscription);
  const visiblePlanPrefixes = PREFIX_CONFIG_FIELDS.filter(item =>
    isSettingAllowedForSubscription(item.key, subscription)
  );

  const businessTypeOptions = resolveBusinessOptions(BUSINESS_TYPE_OPTIONS, formData.businessType);
  const businessCategoryOptions = resolveBusinessOptions(BUSINESS_CATEGORY_OPTIONS, formData.businessCategory);
  const hasInvalidBusinessEmail = !isValidOptionalEmail(formData.email);
  const hasInvalidPan = !isValidOptionalPan(formData.pan);
  const defaultBankSummary = defaultBankDetail
    ? [
      defaultBankDetail.name ? `${t('A/C Name')}: ${defaultBankDetail.name}` : '',
      defaultBankDetail.bankName,
      defaultBankDetail.branchName ? `${t('Branch')}: ${defaultBankDetail.branchName}` : '',
      defaultBankDetail.accountNumber ? `${t('A/C number')}: ${defaultBankDetail.accountNumber}` : '',
      defaultBankDetail.ifscCode ? `${t('IFSC code')}: ${defaultBankDetail.ifscCode}` : ''
    ]
      .filter(Boolean)
      .join(' • ')
    : '';

  return (
    <div className=" mx-auto flex flex-col">

      <form onSubmit={handleFormSubmit} className="grid grid-cols-1 lg:grid-cols-2 gap-[10px] items-start">

        {/* Left Column */}
        <div className="space-y-[12px] min-w-0">

          {/* Business Details Card */}
          <div className="bg-white p-[12px] lg:p-[24px] rounded-[12px] shadow-sm">
            {SHOW_STORE_PLAN_PAGE && subscription && !subscription.isPlatformAdmin && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-[10px] pb-4 border-b border-gray-100">
                <div className="space-y-[12px]">
                  <div className="flex items-center gap-[10px] flex-wrap">
                    <LuCreditCard className="w-[18px] h-[18px] text-gray-700" />
                    <span className="text-sm font-semibold text-gray-900">
                      {t(subscription.planName)}
                    </span>
                    <span className={`px-2 py-0.5 text-[10px] font-semibold rounded-full border ${subscription.isExpired
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : subscription.isTrial
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}>
                      {subscription.isExpired ? t('Expired') : subscription.isTrial ? t('15-Day Free Trial') : t('Active')}
                    </span>
                    <span className="px-2 py-0.5 text-[10px] font-medium rounded-full bg-gray-100 text-gray-700 border border-gray-200">
                      {t('Showing settings included in {{plan}}', {
                        plan: t(subscription.shortName || subscription.planName)
                      })}
                    </span>
                  </div>
                  <p className="text-xs text-gray-500">
                    {t(subscription.billingCycleLabel)} •{' '}
                    {subscription.isExpired
                      ? t('Plan expired — upgrade to resume billing & edits.')
                      : t('{{days}} day(s) remaining', { days: subscription.daysRemaining })}{' '}
                    •{' '}
                    {canUseStaff
                      ? `${t('Staff limit')}: ${subscription.maxStaff ?? t('Unlimited')}`
                      : t('Single Store Admin account only (no sub-users)')}
                  </p>
                </div>
                {onOpenSubscription && (
                  <button
                    type="button"
                    onClick={onOpenSubscription}
                    className="inline-flex items-center justify-center gap-[10px] px-3.5 py-2 bg-gray-900 hover:bg-gray-800 text-white text-xs font-medium rounded-lg cursor-pointer shrink-0"
                  >
                    <span>{t('Manage Plan & Billing')}</span>
                    <LuArrowUpRight className="w-[18px] h-[18px]" />
                  </button>
                )}
              </div>
            )}

            {/* Business Details */}
            <div className="space-y-[12px]">
              <div>
                <h3 className="text-[14px] lg:text-[16px] 2xl:text-[18px] font-semibold text-gray-900">
                  {t('Business details')}
                </h3>
                <p className="text-[10px] lg:text-[12px] 2xl:text-[14px] text-gray-500">
                  {t('Manage your business logo, contact details, business profile, and GSTIN.')}
                </p>
              </div>

              <div className="flex items-center gap-[10px]">
                {/* Logo Preview Container */}
                <div className="shrink-0 flex flex-col items-start gap-[10px]">
                  <div className="relative">
                    <div
                      onDragOver={handleDragOver}
                      onDragLeave={handleDragLeave}
                      onDrop={handleDrop}
                      onClick={() => fileInputRef.current?.click()}
                      className={`w-28 aspect-[1/1] rounded-[12px] border flex flex-col items-center justify-center transition-all cursor-pointer overflow-hidden ${isDragging
                        ? 'border-gray-900 bg-gray-100/70 scale-102'
                        : formData.logoUrl
                          ? 'border-gray-300 bg-white hover:border-gray-500'
                          : 'border-gray-300 bg-gray-50/60 hover:bg-gray-100 hover:border-gray-400'
                        }`}
                      title={formData.logoUrl ? t('Change logo') : t('Click or drag & drop to upload logo')}
                    >
                      {formData.logoUrl ? (
                        <img
                          src={formData.logoUrl}
                          alt={t('Store logo preview')}
                          className="w-full h-full object-contain"
                          loading="lazy"
                          decoding="async"
                        />
                      ) : (
                        <div className="text-center  flex flex-col items-center justify-center">
                          <LuUpload className="w-[18px] h-[18px] text-gray-400 mb-[5px]" />
                          <span className="text-[10px] lg:text-[12px] 2xl:text-[14px] font-medium text-gray-600 ">{t('Upload logo')}</span>
                          <span className="text-[8px] lg:text-[10px] 2xl:text-[12px] text-gray-400">{t('Click or drag')}</span>
                        </div>
                      )}
                    </div>

                    {formData.logoUrl && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleRemoveLogo();
                        }}
                        title={t('Remove logo')}
                        aria-label={t('Remove logo')}
                        className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-red-600 hover:bg-red-700 shadow-sm flex items-center justify-center text-white transition-colors cursor-pointer"
                      >
                        <LuX className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <span className=" text-[8px] lg:text-[10px] 2xl:text-[12px] text-gray-400">
                    {formData.logoUrl
                      ? t('Preview on bills & header')
                      : t('Supports PNG, JPG, JPEG.')}
                  </span>
                </div>

                {/* Hidden file input */}
                <input
                  type="file"
                  ref={fileInputRef}
                  accept=".png,.jpg,.jpeg,image/png,image/jpeg"
                  onChange={handleFileInputChange}
                  className="hidden"
                />

              </div>

              <div className="flex flex-wrap gap-[10px] ">
                <AppInput
                  type="text"
                  label="Business name"
                  isRequired
                  value={formData.storeName || ''}
                  onChange={(e) => setFormData(prev => ({ ...prev, storeName: e.target.value }))}
                />

                <AppInput
                  type="text"
                  label="Business description or caption"
                  value={formData.tagline || ''}
                  onChange={(e) => setFormData(prev => ({ ...prev, tagline: e.target.value }))}
                />

                <AppPhoneInput
                  label="Business phone number"
                  isRequired
                  value={formData.phone || ''}
                  onChange={(nextPhone) => setFormData(prev => ({ ...prev, phone: nextPhone }))}
                />

                <AppInput
                  type="email"
                  label="Business email"
                  value={formData.email || ''}
                  onChange={(e) => setFormData(prev => ({ ...prev, email: e.target.value }))}
                  placeholder="store@example.com"
                  isInvalid={hasInvalidBusinessEmail}
                  errorMessage={hasInvalidBusinessEmail ? t('Please enter a valid email address.') : undefined}
                />

                <AppComboInput
                  label="Business type"
                  placeholder="Select or type business type"
                  value={formData.businessType || ''}
                  onChange={(nextVal) => setFormData(prev => ({ ...prev, businessType: nextVal }))}
                  options={businessTypeOptions}
                />

                <AppComboInput
                  label="Business category"
                  placeholder="Select or type business category"
                  value={formData.businessCategory || ''}
                  onChange={(nextVal) => setFormData(prev => ({ ...prev, businessCategory: nextVal }))}
                  options={businessCategoryOptions}
                />

                <AppInput
                  type="text"
                  label="Business GSTIN"
                  value={formData.gstin || ''}
                  onChange={(e) => setFormData(prev => ({ ...prev, gstin: e.target.value }))}
                  classNames={{ input: 'font-mono uppercase' }}
                />

                <AppTextarea
                  minRows={2}
                  label="Business address"
                  isRequired
                  value={formData.address || ''}
                  onChange={(e) => setFormData(prev => ({ ...prev, address: e.target.value }))}
                />
              </div>
            </div>
          </div>

          {/* Tax, UPI & Invoice Details Card */}
          <div className="bg-white p-[12px] lg:p-[24px] rounded-[12px] shadow-sm space-y-[12px]">
            <div>
              <h3 className="text-[14px] lg:text-[16px] 2xl:text-[18px] font-semibold text-gray-900">
                {t('Tax, UPI & invoice details')}
              </h3>
              <p className="text-[10px] lg:text-[12px] 2xl:text-[14px] text-gray-500">
                {t('Configure PAN, website, merchant UPI payment VPA, and A4 invoice terms.')}
              </p>
            </div>
            <div className="flex flex-wrap gap-[10px]">
              <AppInput
                type="text"
                label="PAN number (optional)"
                value={formData.pan || ''}
                onChange={(e) =>
                  setFormData(prev => ({
                    ...prev,
                    pan: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10)
                  }))
                }
                maxLength={10}
                placeholder="Auto from GSTIN if blank"
                classNames={{ input: 'font-mono uppercase' }}
                isInvalid={hasInvalidPan}
                errorMessage={hasInvalidPan ? t('PAN must be 10 characters (e.g. ABCDE1234F).') : undefined}
              />
              <AppInput
                type="text"
                label="Store website (optional)"
                value={formData.website || ''}
                onChange={(e) => setFormData(prev => ({ ...prev, website: e.target.value }))}
                placeholder="https://example.com"
              />
              <AppInput
                type="text"
                label="Merchant UPI VPA ID"
                value={formData.upiVpa || ''}
                onChange={(e) => setFormData(prev => ({ ...prev, upiVpa: e.target.value }))}
                placeholder="e.g. yourstore@okhdfcbank"
                classNames={{ input: 'font-mono' }}
              />
              <AppTextarea
                minRows={2}
                label="A4 Invoice Terms & Conditions (one per line)"
                value={formData.invoiceTerms || ''}
                onChange={(e) => setFormData(prev => ({ ...prev, invoiceTerms: e.target.value }))}
                placeholder="(1) Goods once sold will not be accepted return"
              />
            </div>
            {canUseCashBank && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-[10px] pt-2 border-t border-gray-100 text-[11px] text-gray-600">
                <div className="min-w-0">
                  <span className="font-semibold text-gray-800">{t('A4 invoice bank details')}: </span>
                  <span>
                    {defaultBankSummary
                      ? t('Showing default bank account: {{bank}}', { bank: defaultBankSummary })
                      : t('Automatically uses your Default Bank Account from Bank Accounts (no separate setting required).')}
                  </span>
                </div>
                {onOpenBankAccounts && (
                  <button
                    type="button"
                    onClick={onOpenBankAccounts}
                    className="inline-flex items-center gap-[10px] text-xs font-semibold text-gray-900 hover:underline cursor-pointer shrink-0"
                  >
                    <span>{t('Manage Bank Accounts')}</span>
                    <LuArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Thermal Printer Card */}
          <div className="bg-white p-[12px] lg:p-[24px] rounded-[12px] shadow-sm space-y-[12px]">
            <div>
              <h3 className="text-[14px] lg:text-[16px] 2xl:text-[18px] font-semibold text-gray-900">
                {t('Thermal printer')}
              </h3>
              <p className="text-[10px] lg:text-[12px] 2xl:text-[14px] text-gray-500">
                {t('Select the roll paper width used for POS receipts and PDF prints.')}
              </p>
            </div>
            <div className="">
              <AppSelect
                label="Printer roll paper width"
                value={formData.printerPaperWidth || '58mm'}
                onChange={(e) => setFormData({ ...formData, printerPaperWidth: e.target.value })}
                options={[
                  { value: '58mm', label: '58mm (2-inch standard portable roll)' },
                  { value: '80mm', label: '80mm (3-inch high-speed desktop roll)' }
                ]}
              />
            </div>
          </div>

        </div>

        {/* Right Column */}
        <div className="space-y-[12px] min-w-0">

          {/* Document & Voucher Prefixes Card */}
          <div className="bg-white p-[12px] lg:p-[24px] rounded-[12px] shadow-sm space-y-[12px]">
            <div>
              <h3 className="text-[14px] lg:text-[16px] 2xl:text-[18px] font-semibold text-gray-900">
                {t('Document & voucher prefixes')}
              </h3>
              <p className="text-[10px] lg:text-[12px] 2xl:text-[14px] text-gray-500">
                {t('Set starting prefixes for auto-generated invoice and voucher numbers.')}
              </p>
            </div>
            <div className="flex flex-col gap-[10px]">
              <AppInput
                type="text"
                label="Invoice number prefix"
                value={formData.invoicePrefix || 'INV'}
                onChange={(e) => setFormData({ ...formData, invoicePrefix: e.target.value })}
                classNames={{ input: 'font-mono uppercase' }}
              />
              {visiblePlanPrefixes.map((pref) => (
                <AppInput
                  key={pref.key}
                  type="text"
                  label={pref.label}
                  value={formData[pref.key] || pref.defaultVal}
                  onChange={(e) => setFormData({ ...formData, [pref.key]: e.target.value })}
                  classNames={{ input: 'font-mono uppercase' }}
                />
              ))}
            </div>
          </div>

          {/* Automated Overdue Reminders Card */}
          <div className="bg-white p-[12px] lg:p-[24px] rounded-[12px] shadow-sm space-y-[12px]">
            <div>
              <h3 className="text-[14px] lg:text-[16px] 2xl:text-[18px] font-semibold text-gray-900">
                {t('Automated overdue reminders')}
              </h3>
              <p className="text-[10px] lg:text-[12px] 2xl:text-[14px] text-gray-500">
                {t('Configure automatic WhatsApp link queueing and Email reminders for overdue invoices.')}
              </p>
            </div>
            <AppCheckbox
              isSelected={formData.autoReminderEnabled !== false}
              onValueChange={(checked) => setFormData({ ...formData, autoReminderEnabled: checked })}
              classNames={{
                base: 'max-w-full w-full m-0 p-0 gap-[10px]',
                wrapper: 'me-0',
                label: 'flex-1 min-w-0'
              }}
            >
              <span className="text-[12px] lg:text-[14px] 2xl:text-[16px] font-semibold text-gray-900 block">{t('Enable automated overdue reminders')}</span>
              <span className="text-[10px] lg:text-[12px] 2xl:text-[14px] text-gray-500 block">
                {t('Automatically queue WhatsApp links and send Email reminders for overdue invoices.')}
              </span>
            </AppCheckbox>
            <div className="flex flex-col gap-[10px] mt-[12px]">
              <AppInput
                type="number"
                min={0}
                max={90}
                label="Days after due date to start reminding"
                value={String(formData.autoReminderDaysAfterDue ?? 3)}
                onChange={(e) => setFormData({ ...formData, autoReminderDaysAfterDue: Number(e.target.value) || 0 })}
                classNames={{ input: 'font-mono' }}
              />
              <AppInput
                type="number"
                min={1}
                max={60}
                label="Minimum days between repeat reminders"
                value={String(formData.autoReminderCooldownDays ?? 7)}
                onChange={(e) => setFormData({ ...formData, autoReminderCooldownDays: Math.max(1, Number(e.target.value) || 7) })}
                classNames={{ input: 'font-mono' }}
              />
            </div>
          </div>

          {/* Inventory & Barcode Tracking Card */}
          <div className="bg-white p-[12px] lg:p-[24px] rounded-[12px] shadow-sm space-y-[12px]">
            <div>
              <h3 className="text-[14px] lg:text-[16px] 2xl:text-[18px] font-semibold text-gray-900">
                {t('Inventory & barcode tracking')}
              </h3>
              <p className="text-[10px] lg:text-[12px] 2xl:text-[14px] text-gray-500">
                {t('Control item-level serial number and IMEI tracking across inventory and billing.')}
              </p>
            </div>
            <AppCheckbox
              isSelected={formData.enableSerialTracking === true}
              onValueChange={(checked) => setFormData({ ...formData, enableSerialTracking: checked })}
              classNames={{
                base: 'max-w-full w-full m-0 p-0 gap-[10px]',
                wrapper: 'me-0',
                label: 'flex-1 min-w-0'
              }}
            >
              <span className="text-[12px] lg:text-[14px] 2xl:text-[16px] font-semibold text-gray-900 block">{t('Track Serial / IMEI')}</span>
              <span className="text-[10px] lg:text-[12px] 2xl:text-[14px] text-gray-500 block">
                {canPrintBarcode
                  ? t('Show SR No. / IMEI fields in Inventory items and barcode sticker options.')
                  : t('Show SR No. / IMEI fields in Inventory items and sales bills.')}
              </span>
            </AppCheckbox>
          </div>

          {/* Appearance, Language, Display Mode & Project Theme Color Card */}
          {(() => {
            const activeColor = sanitizeHexColor(formData.themeColor);
            const activeMode = sanitizeThemeMode(formData.themeMode);
            const effectivePreviewDark = resolveEffectiveMode(activeMode) === 'dark';
            const isCustomColor = !THEME_PRESETS.some(p => p.hex === activeColor);
            const modeOptions = [
              { id: 'light', label: 'Light Mode', desc: 'Bright daylight counter UI', icon: LuSun },
              { id: 'dark', label: 'Dark Mode', desc: 'Low-glare dark workspace', icon: LuMoon },
              { id: 'system', label: 'System Auto', desc: 'Match device appearance', icon: LuMonitor }
            ];
            const getSwatchClass = (selected) =>
              `theme-swatch w-8 h-8 rounded-full shrink-0 border border-black/15 dark:border-white/20 transition-transform cursor-pointer shadow-2xs ${selected ? 'scale-105' : 'hover:scale-110'}`;
            const getSwatchStyle = (background, selected, outlineColor) => ({
              background,
              ...(selected ? { outline: `2px solid ${outlineColor}`, outlineOffset: '2px' } : {})
            });

            return (
              <div className="bg-white p-[12px] lg:p-[24px] rounded-[20px] shadow-sm space-y-[12px]">
                {/* Application Language: English (Default) / Gujarati / Hindi */}
                <div className="space-y-[12px]">
                  <label className="text-[12px] lg:text-[14px] 2xl:text-[16px] font-medium text-gray-700 block">
                    {t('Application language')}
                  </label>
                  <div className="flex flex-wrap gap-[10px]">
                    {LANGUAGE_OPTIONS.map((opt) => {
                      const isSelected = language === opt.code;
                      return (
                        <button
                          key={opt.code}
                          type="button"
                          onClick={() => handleSelectLanguage(opt.code)}
                          aria-pressed={isSelected}
                          className={`p-[10px] rounded-[12px] border text-left transition-all cursor-pointer flex items-center gap-[10px]    ${isSelected
                            ? 'bg-gray-900 text-white border-gray-900 shadow-xs'
                            : 'bg-gray-50/70 text-gray-800 border-gray-200 theme-hover-item'
                            }`}
                        >
                          <div
                            className={`w-8 h-8 rounded-[12px] flex items-center justify-center shrink-0 text-xs font-bold ${isSelected ? '' : 'shadow-sm bg-white text-gray-700'
                              }`}
                            style={isSelected ? { backgroundColor: 'color-mix(in srgb, currentColor 14%, transparent)' } : undefined}
                          >
                            {opt.shortLabel}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-[12px] lg:text-[14px] 2xl:text-[16px] font-semibold leading-tight flex items-center gap-[10px]">
                              <span>{opt.nativeName}</span>
                            </div>
                            <p className={`text-[10px] lg:text-[12px] 2xl:text-[14px] truncate ${isSelected ? 'opacity-80' : 'text-gray-500'}`}>
                              {opt.code === 'en' ? t('English') : `${t(opt.name)}`}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Display Mode: Light / Dark / System */}
                <div className="space-y-[12px]">
                  <label className="text-[12px] lg:text-[14px] 2xl:text-[16px] font-medium text-gray-700 block">{t('Display mode (Light & Dark)')}</label>
                  <div className="flex flex-wrap gap-[10px]">
                    {modeOptions.map(opt => {
                      const Icon = opt.icon;
                      const isSelected = activeMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setFormData(prev => ({ ...prev, themeMode: opt.id }))}
                          className={`p-[10px] rounded-[12px] border text-left transition-all cursor-pointer flex items-center gap-[10px] ${isSelected
                            ? 'bg-gray-900 text-white border-gray-900 shadow-xs'
                            : 'bg-gray-50/70 text-gray-800 border-gray-200 theme-hover-item'
                            }`}
                        >
                          <div
                            className={`w-8 h-8 rounded-[12px] flex items-center justify-center shrink-0 ${isSelected ? '' : 'shadow-sm'
                              }`}
                            style={isSelected ? { backgroundColor: 'color-mix(in srgb, currentColor 14%, transparent)' } : undefined}
                          >
                            <Icon className="w-[18px] h-[18px]" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-[12px] lg:text-[14px] 2xl:text-[16px] font-semibold leading-tight">
                              {t(opt.label)}
                            </div>
                            <p className={`text-[10px] lg:text-[12px] 2xl:text-[14px] truncate ${isSelected ? 'opacity-80' : 'text-gray-500'}`}>
                              {t(opt.desc)}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Project Theme Accent Color Presets + Dedicated Custom Color Control */}
                <div className="space-y-[12px]">
                  <label className="text-[12px] lg:text-[14px] 2xl:text-[16px] font-medium text-gray-700 block">{t('Project theme color')}</label>

                  {/* Preset Color Circles + Custom Brand Color Picker Circle */}
                  <div className="flex flex-wrap items-center gap-[10px]">
                    {THEME_PRESETS.map(preset => {
                      const isSelected = activeColor === preset.hex;
                      const swatchHex = effectivePreviewDark ? preset.darkHex : preset.hex;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          title={t(preset.name)}
                          aria-label={t(preset.name)}
                          aria-pressed={isSelected}
                          onClick={() => setFormData(prev => ({ ...prev, themeColor: preset.hex }))}
                          className={getSwatchClass(isSelected)}
                          style={getSwatchStyle(swatchHex, isSelected, swatchHex)}
                        />
                      );
                    })}

                    {/* Relative native color picker wrapper (no sr-only clip jump!) */}
                    <label
                      className={`relative overflow-hidden ${getSwatchClass(isCustomColor)}`}
                      style={getSwatchStyle(
                        isCustomColor
                          ? activeColor
                          : 'conic-gradient(from 0deg, #ef4444, #f59e0b, #10b981, #06b6d4, #3b82f6, #8b5cf6, #ec4899, #ef4444)',
                        isCustomColor,
                        activeColor
                      )}
                      title={isCustomColor ? t('Custom brand color ({{color}})', { color: activeColor.toUpperCase() }) : t('Custom brand color')}
                    >
                      <input
                        type="color"
                        aria-label={t('Choose custom brand color')}
                        value={activeColor}
                        onChange={(e) => setFormData(prev => ({ ...prev, themeColor: e.target.value }))}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      />
                    </label>
                  </div>
                </div>
              </div>
            );
          })()}

        </div>

      </form>

    </div>
  );
}
