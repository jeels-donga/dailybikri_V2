import React, { ComponentRef, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  ScrollViewProps,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import {
  LuCalendar,
  LuCheck,
  LuChevronDown,
  LuChevronLeft,
  LuChevronRight,
  LuCircleAlert,
  LuCircleCheck,
  LuCircleX,
  LuInfo,
  LuPlus,
  LuX,
} from 'react-icons/lu';
import { IconProp, ReactIcon } from './ReactIcon';
import { useTheme } from '../context/ThemeContext';
import { useTranslation } from '../context/LanguageContext';
import { formatDisplayDate, getTodayStr, resolveColorHex } from '../utils/formatters';
import { isValidHexInput, sanitizeHexColor } from '../utils/theme';
import { resolveInputAutofillStyle } from '../utils/webAutofill';
import { useResponsive } from '../utils/responsive';
import type { Product } from '../types';
import { getProductVariantStockEntries } from '../utils/unitTracking';
import {
  DEFAULT_PHONE_COUNTRY_ISO,
  PHONE_COUNTRIES,
  applyPhoneInputChange,
  formatPhoneValue,
  getPhoneCountryByIso,
  parsePhoneValue,
  validatePhoneNumber,
  type PhoneCountry,
} from '../utils/phoneCountries';
import {
  DateRangePresetOption,
  SHORT_DATE_RANGE_PRESETS,
  normalizeMultiFilter,
  toggleMultiFilterValue,
} from '../utils/filterUtils';

interface KeyboardScrollContextValue {
  onInputFocus: (token: object) => void;
  onInputBlur: (token: object) => void;
}

const KeyboardScrollContext = createContext<KeyboardScrollContextValue | null>(null);

export function useKeyboardScrollOnFocus() {
  return useContext(KeyboardScrollContext);
}

export function KeyboardModalOverlay({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'web' ? undefined : 'padding'}
      style={{ flex: 1 }}
    >
      <View style={style}>{children}</View>
    </KeyboardAvoidingView>
  );
}

export function ResponsiveContainer({
  children,
  maxWidth,
  style,
}: {
  children: React.ReactNode;
  maxWidth?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const r = useResponsive();
  const resolvedMax = maxWidth ?? r.contentMaxWidth;
  return (
    <View
      style={[
        { width: '100%' },
        r.isTabletOrDesktop && { maxWidth: resolvedMax, alignSelf: 'center' },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function ResponsiveGrid({
  children,
  columns,
  gap = 10,
  style,
}: {
  children: React.ReactNode;
  columns?: number;
  gap?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const r = useResponsive();
  const cols = Math.max(1, columns ?? r.colsFor(1, 2, 3, 4));
  const items = React.Children.toArray(children);

  if (cols <= 1) {
    return <View style={[{ gap }, style]}>{items}</View>;
  }

  const rows: React.ReactNode[][] = [];
  for (let i = 0; i < items.length; i += cols) {
    rows.push(items.slice(i, i + cols));
  }

  return (
    <View style={[{ gap }, style]}>
      {rows.map((row, rIdx) => (
        <View key={rIdx} style={{ flexDirection: 'row', gap, alignItems: 'stretch' }}>
          {row.map((child, cIdx) => (
            <View key={cIdx} style={{ flex: 1, minWidth: 0 }}>
              {child}
            </View>
          ))}
          {row.length < cols &&
            Array.from({ length: cols - row.length }).map((_, padIdx) => (
              <View key={`pad_${padIdx}`} style={{ flex: 1, minWidth: 0 }} />
            ))}
        </View>
      ))}
    </View>
  );
}

export function ResponsiveModalCard({
  children,
  wide = false,
  maxWidth,
  style,
}: {
  children: React.ReactNode;
  wide?: boolean;
  maxWidth?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { tokens } = useTheme();
  const r = useResponsive();
  const resolvedMax = maxWidth ?? (wide ? r.modalWideMaxWidth : r.modalMaxWidth);
  return (
    <View
      style={[
        {
          backgroundColor: tokens.card,
          borderColor: tokens.border,
          borderRadius: 16,
          borderWidth: 1,
          overflow: 'hidden',
          maxHeight: '94%',
          flexShrink: 1,
          width: '100%',
        },
        resolvedMax ? { maxWidth: resolvedMax, alignSelf: 'center' } : undefined,
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function KeyboardAwareScrollView({
  children,
  contentContainerStyle,
  keyboardShouldPersistTaps = 'handled',
  showsVerticalScrollIndicator = false,
  extraScrollHeight = 24,
  scrollEventThrottle = 16,
  onScroll,
  onLayout,
  ...rest
}: ScrollViewProps & {
  extraScrollHeight?: number;
}) {
  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const scrollYRef = useRef(0);
  const keyboardTopRef = useRef<number | null>(null);
  const keyboardVisibleRef = useRef(false);
  const activeFocusTokenRef = useRef<object | null>(null);
  const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const ensureFocusedInputVisible = useCallback(
    (explicitKeyboardTop?: number) => {
      if (Platform.OS === 'web') return;
      const kbTop =
        explicitKeyboardTop ??
        keyboardTopRef.current ??
        Keyboard.metrics()?.screenY;
      if (!kbTop || kbTop <= 0) return;

      const focusedInput = TextInput.State.currentlyFocusedInput?.();
      const scrollNode = scrollRef.current;

      if (
        !focusedInput ||
        typeof focusedInput.measureInWindow !== 'function' ||
        !scrollNode ||
        typeof scrollNode.measureInWindow !== 'function'
      ) {
        return;
      }

      scrollNode.measureInWindow((_sx, sy, _sw, sh) => {
        if (!sh) return;
        focusedInput.measureInWindow((_ix, iy, _iw, ih) => {
          const visibleBottom = Math.min(sy + sh, kbTop) - extraScrollHeight;
          const visibleTop = sy + 12;

          if (iy + ih > visibleBottom) {
            const delta = iy + ih - visibleBottom;
            if (delta > 2) {
              scrollRef.current?.scrollTo({
                y: Math.max(0, scrollYRef.current + delta),
                animated: true,
              });
            }
          } else if (iy < visibleTop) {
            const delta = visibleTop - iy;
            if (delta > 2) {
              scrollRef.current?.scrollTo({
                y: Math.max(0, scrollYRef.current - delta),
                animated: true,
              });
            }
          }
        });
      });
    },
    [extraScrollHeight]
  );

  const scheduleEnsureVisible = useCallback(
    (explicitKeyboardTop?: number) => {
      if (pendingTimerRef.current) {
        clearTimeout(pendingTimerRef.current);
      }
      pendingTimerRef.current = setTimeout(() => {
        pendingTimerRef.current = null;
        ensureFocusedInputVisible(explicitKeyboardTop);
      }, 75);
    },
    [ensureFocusedInputVisible]
  );

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (e) => {
      const kbHeight = e?.endCoordinates?.height ?? 0;
      const kbTop = e?.endCoordinates?.screenY ?? null;
      keyboardVisibleRef.current = kbHeight > 0;
      keyboardTopRef.current = kbHeight > 0 ? kbTop : null;
      if (kbHeight > 0 && activeFocusTokenRef.current !== null) {
        scheduleEnsureVisible(kbTop ?? undefined);
      }
    });

    const hideSub = Keyboard.addListener(hideEvent, () => {
      keyboardVisibleRef.current = false;
      keyboardTopRef.current = null;
    });

    return () => {
      showSub.remove();
      hideSub.remove();
      if (pendingTimerRef.current) {
        clearTimeout(pendingTimerRef.current);
      }
    };
  }, [scheduleEnsureVisible]);

  const contextValue = useMemo<KeyboardScrollContextValue>(
    () => ({
      onInputFocus: (token: object) => {
        activeFocusTokenRef.current = token;
        if (keyboardVisibleRef.current || Keyboard.isVisible()) {
          keyboardVisibleRef.current = true;
          scheduleEnsureVisible();
        }
      },
      onInputBlur: (token: object) => {
        if (activeFocusTokenRef.current === token) {
          activeFocusTokenRef.current = null;
        }
      },
    }),
    [scheduleEnsureVisible]
  );

  return (
    <KeyboardScrollContext.Provider value={contextValue}>
      <ScrollView
        ref={scrollRef}
        keyboardShouldPersistTaps={keyboardShouldPersistTaps}
        showsVerticalScrollIndicator={showsVerticalScrollIndicator}
        scrollEventThrottle={scrollEventThrottle}
        onScroll={(e) => {
          scrollYRef.current = e.nativeEvent.contentOffset.y;
          onScroll?.(e);
        }}
        onLayout={(e) => {
          onLayout?.(e);
          if (keyboardVisibleRef.current && activeFocusTokenRef.current !== null) {
            requestAnimationFrame(() => ensureFocusedInputVisible());
          }
        }}
        contentContainerStyle={contentContainerStyle}
        {...rest}
      >
        {children}
      </ScrollView>
    </KeyboardScrollContext.Provider>
  );
}

export function Card({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { tokens } = useTheme();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: tokens.card,
          borderColor: tokens.border,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function ThemedButton({
  title,
  onPress,
  variant = 'primary',
  icon,
  loading = false,
  disabled = false,
  compact = false,
  style,
}: {
  title?: string;
  onPress?: () => void;
  variant?: 'primary' | 'secondary' | 'emerald' | 'danger' | 'amber' | 'ghost';
  icon?: IconProp;
  loading?: boolean;
  disabled?: boolean;
  compact?: boolean;
  style?: ViewStyle | ViewStyle[];
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();

  let bg = tokens.palette.accent;
  let fg = tokens.palette.accentFg;
  let borderColor = tokens.palette.accent;

  if (variant === 'secondary') {
    bg = tokens.card;
    fg = tokens.text;
    borderColor = tokens.borderStrong;
  } else if (variant === 'emerald') {
    bg = '#059669';
    fg = '#ffffff';
    borderColor = '#059669';
  } else if (variant === 'danger') {
    bg = '#e11d48';
    fg = '#ffffff';
    borderColor = '#e11d48';
  } else if (variant === 'amber') {
    bg = tokens.amberBg;
    fg = tokens.amberText;
    borderColor = tokens.amberBorder;
  } else if (variant === 'ghost') {
    bg = 'transparent';
    fg = tokens.textMuted;
    borderColor = 'transparent';
  }

  return (
    <TouchableOpacity
      activeOpacity={0.78}
      onPress={onPress}
      disabled={disabled || loading}
      style={[
        styles.button,
        compact && styles.buttonCompact,
        {
          backgroundColor: bg,
          borderColor,
          opacity: disabled || loading ? 0.55 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : (
        icon && <ReactIcon icon={icon} size={compact ? 14 : 16} color={fg} />
      )}
      {title ? (
        <Text
          numberOfLines={1}
          style={[styles.buttonText, compact && styles.buttonTextCompact, { color: fg }]}
        >
          {t(title)}
        </Text>
      ) : null}
    </TouchableOpacity>
  );
}

export function LabeledInput({
  label,
  required,
  helper,
  isInvalid,
  errorMessage,
  leftIcon,
  leftElement,
  rightElement,
  style,
  containerStyle,
  onFocus,
  onBlur,
  ...rest
}: TextInputProps & {
  label?: string;
  required?: boolean;
  helper?: string;
  isInvalid?: boolean;
  errorMessage?: string;
  leftIcon?: IconProp;
  leftElement?: React.ReactNode;
  rightElement?: React.ReactNode;
  containerStyle?: ViewStyle;
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  const keyboardScroll = useKeyboardScrollOnFocus();
  const focusTokenRef = useRef<object>({});
  const { placeholder, ...inputRest } = rest;
  const hasError = Boolean(isInvalid || errorMessage);
  const borderColor = hasError ? tokens.roseText : tokens.borderStrong;
  const labelColor = hasError ? tokens.roseText : tokens.textSecondary;
  return (
    <View style={containerStyle}>
      {label ? (
        <Text style={[styles.label, { color: labelColor }]}>
          {t(label)}
          {required ? ' *' : ''}
        </Text>
      ) : null}
      <View
        style={[
          styles.inputWrap,
          {
            backgroundColor: tokens.inputBg,
            borderColor,
          },
        ]}
      >
        {leftElement}
        {leftIcon && (
          <ReactIcon
            icon={leftIcon}
            size={16}
            color={tokens.textMuted}
            style={{ marginRight: 8 }}
          />
        )}
        <TextInput
          placeholderTextColor={tokens.textMuted}
          placeholder={placeholder ? t(placeholder) : undefined}
          style={[
            styles.input,
            { color: tokens.text },
            inputRest.multiline && { minHeight: 62, textAlignVertical: 'top' },
            style,
            resolveInputAutofillStyle(style, tokens.inputBg, tokens.text),
          ]}
          {...inputRest}
          onFocus={(e) => {
            keyboardScroll?.onInputFocus(focusTokenRef.current);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            keyboardScroll?.onInputBlur(focusTokenRef.current);
            onBlur?.(e);
          }}
        />
        {rightElement}
      </View>
      {hasError && errorMessage ? (
        <Text style={[styles.helper, { color: tokens.roseText }]}>{errorMessage}</Text>
      ) : helper ? (
        <Text style={[styles.helper, { color: tokens.textMuted }]}>{t(helper)}</Text>
      ) : null}
    </View>
  );
}

export function PhoneInputField({
  label,
  value = '',
  onChangeText,
  onBlur,
  defaultCountryIso = DEFAULT_PHONE_COUNTRY_ISO,
  required = false,
  errorMessage,
  placeholder,
  editable = true,
  containerStyle,
}: {
  label?: string;
  value?: string;
  onChangeText?: (nextValue: string) => void;
  onBlur?: () => void;
  defaultCountryIso?: string;
  required?: boolean;
  errorMessage?: string;
  placeholder?: string;
  editable?: boolean;
  containerStyle?: ViewStyle;
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  const [countryIso, setCountryIso] = useState(
    () => parsePhoneValue(value, defaultCountryIso).country.iso
  );
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [touched, setTouched] = useState(false);

  // Sync selected country when external value carries an explicit +dialCode.
  useEffect(() => {
    const raw = String(value || '').trim();
    if (!raw.startsWith('+')) return;
    const parsed = parsePhoneValue(raw, countryIso);
    if (parsed.country.iso !== countryIso) {
      setCountryIso(parsed.country.iso);
    }
  }, [value, countryIso]);

  const parsed = useMemo(() => parsePhoneValue(value, countryIso), [value, countryIso]);
  const selectedCountry = useMemo(() => getPhoneCountryByIso(countryIso), [countryIso]);
  const nationalNumber = parsed.nationalNumber;

  const validation = useMemo(
    () => validatePhoneNumber(value, { iso: selectedCountry.iso, required }),
    [value, selectedCountry.iso, required]
  );

  const validationMessage = useMemo(() => {
    if (errorMessage) return errorMessage;
    const shouldShow = !validation.valid && (nationalNumber.length > 0 || touched);
    if (!shouldShow) return '';
    if (validation.reason === 'required') {
      return t('Phone number is required.');
    }
    if (selectedCountry.minLength === selectedCountry.maxLength) {
      return t('Enter a {{digits}}-digit phone number for {{country}} (+{{code}}).', {
        digits: selectedCountry.minLength,
        country: selectedCountry.name,
        code: selectedCountry.dialCode,
      });
    }
    return t('Enter a {{min}}-{{max}} digit phone number for {{country}} (+{{code}}).', {
      min: selectedCountry.minLength,
      max: selectedCountry.maxLength,
      country: selectedCountry.name,
      code: selectedCountry.dialCode,
    });
  }, [
    errorMessage,
    validation.valid,
    validation.reason,
    nationalNumber.length,
    touched,
    selectedCountry,
    t,
  ]);

  const filteredCountries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return PHONE_COUNTRIES;
    const digitsOnly = q.replace(/^\+/, '');
    return PHONE_COUNTRIES.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.iso.toLowerCase().includes(q) ||
        c.dialCode.includes(digitsOnly) ||
        `+${c.dialCode}`.includes(q)
    );
  }, [searchQuery]);

  const selectCountry = (country: PhoneCountry) => {
    setCountryIso(country.iso);
    setTouched(true);
    setOpen(false);
    setSearchQuery('');
    onChangeText?.(formatPhoneValue(country, nationalNumber));
  };

  const handleNumberChange = (rawText: string) => {
    setTouched(true);
    const { nextCountry, nextValue } = applyPhoneInputChange(rawText, selectedCountry.iso);
    if (nextCountry.iso !== countryIso) {
      setCountryIso(nextCountry.iso);
    }
    onChangeText?.(nextValue);
  };

  const countryTrigger = (
    <TouchableOpacity
      activeOpacity={0.75}
      disabled={!editable}
      onPress={() => {
        setSearchQuery('');
        setOpen(true);
      }}
      accessibilityRole="button"
      accessibilityLabel={t('Select country code')}
      style={[
        styles.phoneCountryBtn,
        {
          borderRightColor: tokens.border,
          opacity: editable ? 1 : 0.55,
        },
      ]}
    >
      <View style={[styles.phoneIsoBadge, { backgroundColor: tokens.cardSecondary }]}>
        <Text style={[styles.phoneIsoText, { color: tokens.textSecondary }]}>
          {selectedCountry.iso}
        </Text>
      </View>
      <Text style={[styles.phoneDialText, { color: tokens.text }]}>
        +{selectedCountry.dialCode}
      </Text>
      <ReactIcon icon={LuChevronDown} size={14} color={tokens.textMuted} />
    </TouchableOpacity>
  );

  return (
    <View style={containerStyle}>
      <LabeledInput
        label={label}
        required={required}
        editable={editable}
        keyboardType="phone-pad"
        value={nationalNumber}
        onChangeText={handleNumberChange}
        onBlur={() => {
          setTouched(true);
          onBlur?.();
        }}
        placeholder={placeholder ?? selectedCountry.example}
        isInvalid={Boolean(validationMessage)}
        errorMessage={validationMessage || undefined}
        leftElement={countryTrigger}
        style={{ fontVariant: ['tabular-nums'] }}
      />

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <KeyboardModalOverlay style={styles.dialogOverlay}>
          <ResponsiveModalCard style={{ maxHeight: '80%' }}>
            <ModalHeader title="Select country code" onClose={() => setOpen(false)} />
            <View style={{ padding: 14, gap: 10 }}>
              <LabeledInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                leftIcon="search-outline"
                placeholder="Search country or code..."
                autoCapitalize="none"
              />
              <ScrollView style={{ maxHeight: 320 }} contentContainerStyle={{ gap: 6 }}>
                {filteredCountries.length === 0 ? (
                  <Text
                    style={{
                      textAlign: 'center',
                      fontSize: 12,
                      color: tokens.textMuted,
                      paddingVertical: 14,
                    }}
                  >
                    {t('No matching options')}
                  </Text>
                ) : (
                  filteredCountries.map((country) => {
                    const isSelected = country.iso === selectedCountry.iso;
                    return (
                      <TouchableOpacity
                        key={country.iso}
                        activeOpacity={0.78}
                        onPress={() => selectCountry(country)}
                        style={[
                          styles.multiRow,
                          {
                            backgroundColor: isSelected
                              ? tokens.palette.accentSoft
                              : tokens.card,
                            borderColor: isSelected
                              ? tokens.palette.accentBorder
                              : tokens.border,
                          },
                        ]}
                      >
                        <View
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 8,
                            flex: 1,
                            minWidth: 0,
                          }}
                        >
                          <View
                            style={[
                              styles.phoneIsoBadge,
                              {
                                backgroundColor: isSelected
                                  ? tokens.palette.accent
                                  : tokens.cardSecondary,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.phoneIsoText,
                                {
                                  color: isSelected
                                    ? tokens.palette.accentFg
                                    : tokens.textSecondary,
                                },
                              ]}
                            >
                              {country.iso}
                            </Text>
                          </View>
                          <Text
                            numberOfLines={1}
                            style={{
                              flex: 1,
                              fontSize: 13,
                              fontWeight: isSelected ? '700' : '500',
                              color: isSelected ? tokens.palette.accent : tokens.text,
                            }}
                          >
                            {country.name}
                          </Text>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: '600',
                              fontVariant: ['tabular-nums'],
                              color: isSelected ? tokens.palette.accent : tokens.textMuted,
                            }}
                          >
                            +{country.dialCode}
                          </Text>
                          {isSelected ? (
                            <ReactIcon icon={LuCheck} size={15} color={tokens.palette.accent} />
                          ) : null}
                        </View>
                      </TouchableOpacity>
                    );
                  })
                )}
              </ScrollView>
            </View>
          </ResponsiveModalCard>
        </KeyboardModalOverlay>
      </Modal>
    </View>
  );
}

export function Badge({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: 'neutral' | 'emerald' | 'rose' | 'amber' | 'blue' | 'purple' | 'accent';
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  let bg = tokens.mutedBg;
  let color = tokens.textSecondary;
  let border = tokens.border;

  if (tone === 'emerald') {
    bg = tokens.emeraldBg;
    color = tokens.emeraldText;
    border = tokens.emeraldBorder;
  } else if (tone === 'rose') {
    bg = tokens.roseBg;
    color = tokens.roseText;
    border = tokens.roseBorder;
  } else if (tone === 'amber') {
    bg = tokens.amberBg;
    color = tokens.amberText;
    border = tokens.amberBorder;
  } else if (tone === 'blue') {
    bg = tokens.blueBg;
    color = tokens.blueText;
    border = tokens.blueBorder;
  } else if (tone === 'purple') {
    bg = tokens.purpleBg;
    color = tokens.purpleText;
    border = tokens.purpleBorder;
  } else if (tone === 'accent') {
    bg = tokens.palette.accentSoft;
    color = tokens.palette.accent;
    border = tokens.palette.accentBorder;
  }

  return (
    <View style={[styles.badge, { backgroundColor: bg, borderColor: border }]}>
      <Text style={[styles.badgeText, { color }]}>{t(label)}</Text>
    </View>
  );
}

export function ToastBanner({
  toast,
  onDismiss,
}: {
  toast: { type: 'success' | 'error' | 'info'; message: string } | null;
  onDismiss?: () => void;
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  if (!toast) return null;

  const isSuccess = toast.type === 'success';
  const isError = toast.type === 'error';
  const bg = isSuccess ? tokens.emeraldBg : isError ? tokens.roseBg : tokens.blueBg;
  const border = isSuccess ? tokens.emeraldBorder : isError ? tokens.roseBorder : tokens.blueBorder;
  const color = isSuccess ? tokens.emeraldText : isError ? tokens.roseText : tokens.blueText;

  return (
    <View style={[styles.toast, { backgroundColor: bg, borderColor: border }]}>
      <ReactIcon
        icon={isSuccess ? LuCircleCheck : isError ? LuCircleAlert : LuInfo}
        size={18}
        color={color}
      />
      <Text style={[styles.toastText, { color }]}>{t(toast.message)}</Text>
      {onDismiss && (
        <TouchableOpacity onPress={onDismiss} style={{ padding: 4 }}>
          <ReactIcon icon={LuX} size={16} color={color} />
        </TouchableOpacity>
      )}
    </View>
  );
}

export function EmptyState({
  icon = 'cube-outline',
  title,
  subtitle,
}: {
  icon?: IconProp;
  title: string;
  subtitle?: string;
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  return (
    <View style={styles.emptyWrap}>
      <ReactIcon icon={icon} size={36} color={tokens.textMuted} />
      <Text style={[styles.emptyTitle, { color: tokens.text }]}>{t(title)}</Text>
      {subtitle ? <Text style={[styles.emptySub, { color: tokens.textMuted }]}>{t(subtitle)}</Text> : null}
    </View>
  );
}

export function PaginationBar({
  currentPage,
  totalItems,
  pageSize = 10,
  onPageChange,
  label = 'items',
}: {
  currentPage: number;
  totalItems: number;
  pageSize?: number;
  onPageChange: (page: number) => void;
  label?: string;
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  if (!totalItems || totalItems <= 0) return null;

  const totalPages = Math.max(1, Math.ceil(totalItems / Math.max(1, pageSize)));
  const safePage = Math.min(Math.max(1, currentPage || 1), totalPages);
  const startIdx = (safePage - 1) * pageSize + 1;
  const endIdx = Math.min(safePage * pageSize, totalItems);

  return (
    <View
      style={[
        styles.paginationWrap,
        { backgroundColor: tokens.cardSecondary, borderColor: tokens.border },
      ]}
    >
      <Text style={[styles.paginationInfo, { color: tokens.textMuted }]}>
        {t('{{start}}-{{end}} of {{total}} {{label}}', {
          start: startIdx,
          end: endIdx,
          total: totalItems,
          label: t(label),
        })}
      </Text>
      <View style={styles.paginationControls}>
        <TouchableOpacity
          disabled={safePage <= 1}
          onPress={() => onPageChange(Math.max(1, safePage - 1))}
          style={[
            styles.pageBtn,
            {
              backgroundColor: tokens.card,
              borderColor: tokens.borderStrong,
              opacity: safePage <= 1 ? 0.4 : 1,
            },
          ]}
        >
          <ReactIcon icon={LuChevronLeft} size={14} color={tokens.text} />
          <Text style={[styles.pageBtnText, { color: tokens.text }]}>{t('Prev')}</Text>
        </TouchableOpacity>
        <Text style={[styles.pageNum, { color: tokens.text }]}>
          {safePage}/{totalPages}
        </Text>
        <TouchableOpacity
          disabled={safePage >= totalPages}
          onPress={() => onPageChange(Math.min(totalPages, safePage + 1))}
          style={[
            styles.pageBtn,
            {
              backgroundColor: tokens.card,
              borderColor: tokens.borderStrong,
              opacity: safePage >= totalPages ? 0.4 : 1,
            },
          ]}
        >
          <Text style={[styles.pageBtnText, { color: tokens.text }]}>{t('Next')}</Text>
          <ReactIcon icon={LuChevronRight} size={14} color={tokens.text} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

export function ModalHeader({
  title,
  subtitle,
  onClose,
  darkBg,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  darkBg?: string;
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  const bg = darkBg || tokens.darkBannerBg;
  return (
    <View style={[styles.modalHeader, { backgroundColor: bg }]}>
      <View style={{ flex: 1, paddingRight: 10 }}>
        <Text style={[styles.modalTitle, { color: '#ffffff' }]} numberOfLines={1}>
          {t(title)}
        </Text>
        {subtitle ? (
          <Text style={[styles.modalSub, { color: '#a1a1aa' }]} numberOfLines={2}>
            {t(subtitle)}
          </Text>
        ) : null}
      </View>
      <TouchableOpacity onPress={onClose} style={styles.modalCloseBtn}>
        <ReactIcon icon={LuX} size={20} color="#e4e4e7" />
      </TouchableOpacity>
    </View>
  );
}

export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  confirmVariant = 'danger',
  loading = false,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  confirmVariant?: 'danger' | 'primary' | 'emerald';
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.dialogOverlay}>
        <View
          style={[
            styles.dialogBox,
            { backgroundColor: tokens.card, borderColor: tokens.border },
          ]}
        >
          <Text style={[styles.dialogTitle, { color: tokens.text }]}>{t(title)}</Text>
          <Text style={[styles.dialogMessage, { color: tokens.textMuted }]}>{t(message)}</Text>
          <View style={styles.dialogActions}>
            <ThemedButton
              title="Cancel"
              variant="secondary"
              compact
              onPress={onCancel}
              disabled={loading}
            />
            <ThemedButton
              title={confirmLabel}
              variant={confirmVariant}
              compact
              loading={loading}
              onPress={onConfirm}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function HorizontalChips({
  options,
  selected,
  onSelect,
  multiple = false,
  selectedValues = [],
  onSelectValues,
  allId = 'all',
}: {
  options: Array<{ id: string; label: string }>;
  selected?: string;
  onSelect?: (id: string) => void;
  multiple?: boolean;
  selectedValues?: string[];
  onSelectValues?: (next: string[]) => void;
  allId?: string;
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  const activeMulti = useMemo(
    () => (multiple ? normalizeMultiFilter(selectedValues) : []),
    [multiple, selectedValues]
  );

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 6, paddingVertical: 2 }}
    >
      {options.map((opt) => {
        const isAllOpt = opt.id.toLowerCase() === 'all' || opt.id === allId;
        const active = multiple
          ? isAllOpt
            ? activeMulti.length === 0
            : activeMulti.includes(opt.id)
          : selected === opt.id;
        return (
          <TouchableOpacity
            key={opt.id}
            onPress={() => {
              if (multiple && onSelectValues) {
                onSelectValues(toggleMultiFilterValue(activeMulti, opt.id, allId));
              } else {
                onSelect?.(opt.id);
              }
            }}
            style={[
              styles.chip,
              {
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                backgroundColor: active ? tokens.palette.accent : tokens.card,
                borderColor: active ? tokens.palette.accent : tokens.border,
              },
            ]}
          >
            {multiple && active && !isAllOpt && (
              <ReactIcon icon={LuCheck} size={12} color={tokens.palette.accentFg} />
            )}
            <Text
              style={[
                styles.chipText,
                { color: active ? tokens.palette.accentFg : tokens.textSecondary },
              ]}
            >
              {t(opt.label)}
            </Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

export function SelectField({
  label,
  required,
  value,
  onChange,
  options,
  placeholder = 'Select option',
  helper,
  searchable,
  searchPlaceholder = 'Search...',
  allowClear = true,
  allowCustom = false,
  containerStyle,
}: {
  label?: string;
  required?: boolean;
  value: string;
  onChange: (nextValue: string) => void;
  options: Array<{ value: string; label: string; raw?: boolean }>;
  placeholder?: string;
  helper?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  allowClear?: boolean;
  allowCustom?: boolean;
  containerStyle?: ViewStyle;
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => {
      const display = opt.raw ? opt.label : t(opt.label);
      return display.toLowerCase().includes(q) || opt.value.toLowerCase().includes(q);
    });
  }, [options, query, t]);

  const trimmedQuery = query.trim();
  const hasExactOption = useMemo(() => {
    if (!trimmedQuery) return true;
    const lower = trimmedQuery.toLowerCase();
    return options.some((opt) => {
      const display = opt.raw ? opt.label : t(opt.label);
      return opt.value.toLowerCase() === lower || display.toLowerCase() === lower;
    });
  }, [trimmedQuery, options, t]);

  const selectedOption = options.find((opt) => opt.value === value);
  const displayValue = selectedOption
    ? selectedOption.raw
      ? selectedOption.label
      : t(selectedOption.label)
    : value
    ? value
    : '';

  return (
    <View style={containerStyle}>
      {label ? (
        <Text style={[styles.label, { color: tokens.textSecondary }]}>
          {t(label)}
          {required ? ' *' : ''}
        </Text>
      ) : null}
      <TouchableOpacity
        activeOpacity={0.78}
        onPress={() => {
          setQuery('');
          setOpen(true);
        }}
        style={[
          styles.inputWrap,
          {
            backgroundColor: tokens.inputBg,
            borderColor: tokens.borderStrong,
            justifyContent: 'space-between',
            gap: 6,
          },
        ]}
      >
        <Text
          numberOfLines={1}
          style={{
            flex: 1,
            fontSize: 13,
            fontWeight: displayValue ? '600' : '400',
            color: displayValue ? tokens.text : tokens.textMuted,
          }}
        >
          {displayValue || t(placeholder)}
        </Text>
        {allowClear && value ? (
          <TouchableOpacity
            hitSlop={8}
            onPress={(e) => {
              e.stopPropagation();
              onChange('');
            }}
          >
            <ReactIcon icon={LuCircleX} size={15} color={tokens.textMuted} />
          </TouchableOpacity>
        ) : (
          <ReactIcon icon={LuChevronDown} size={14} color={tokens.textMuted} />
        )}
      </TouchableOpacity>
      {helper ? <Text style={[styles.helper, { color: tokens.textMuted }]}>{t(helper)}</Text> : null}

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <KeyboardModalOverlay style={styles.dialogOverlay}>
          <ResponsiveModalCard style={{ maxHeight: '80%' }}>
            <ModalHeader title={label || placeholder} onClose={() => setOpen(false)} />
            <View style={{ padding: 14, gap: 10 }}>
              {(searchable !== undefined ? searchable : allowCustom || options.length > 6) && (
                <LabeledInput
                  value={query}
                  onChangeText={setQuery}
                  leftIcon="search-outline"
                  placeholder={allowCustom && searchPlaceholder === 'Search...' ? 'Search or type custom...' : searchPlaceholder}
                  returnKeyType={allowCustom ? 'done' : undefined}
                  onSubmitEditing={() => {
                    if (allowCustom && trimmedQuery) {
                      onChange(trimmedQuery);
                      setOpen(false);
                    }
                  }}
                />
              )}
              <ScrollView style={{ maxHeight: 320 }} contentContainerStyle={{ gap: 6 }}>
                {allowCustom && trimmedQuery && !hasExactOption ? (
                  <TouchableOpacity
                    onPress={() => {
                      onChange(trimmedQuery);
                      setOpen(false);
                    }}
                    style={[
                      styles.multiRow,
                      {
                        backgroundColor: tokens.palette.accentSoft,
                        borderColor: tokens.palette.accentBorder,
                      },
                    ]}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                      <ReactIcon icon={LuPlus} size={15} color={tokens.palette.accent} />
                      <Text
                        numberOfLines={1}
                        style={{
                          flex: 1,
                          fontSize: 13,
                          fontWeight: '700',
                          color: tokens.palette.accent,
                        }}
                      >
                        {t('Use "{{value}}"', { value: trimmedQuery })}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ) : null}

                {filteredOptions.length === 0 ? (
                  !allowCustom || !trimmedQuery ? (
                    <Text style={{ textAlign: 'center', fontSize: 12, color: tokens.textMuted, paddingVertical: 14 }}>
                      {t('No matching options')}
                    </Text>
                  ) : null
                ) : (
                  filteredOptions.map((opt) => {
                    const active = opt.value === value;
                    return (
                      <TouchableOpacity
                        key={opt.value}
                        onPress={() => {
                          onChange(opt.value);
                          setOpen(false);
                        }}
                        style={[
                          styles.multiRow,
                          {
                            backgroundColor: active ? tokens.palette.accentSoft : tokens.card,
                            borderColor: active ? tokens.palette.accentBorder : tokens.border,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            flex: 1,
                            fontSize: 13,
                            fontWeight: active ? '700' : '500',
                            color: active ? tokens.palette.accent : tokens.text,
                          }}
                        >
                          {opt.raw ? opt.label : t(opt.label)}
                        </Text>
                        {active && <ReactIcon icon={LuCheck} size={16} color={tokens.palette.accent} />}
                      </TouchableOpacity>
                    );
                  })
                )}
              </ScrollView>
            </View>
          </ResponsiveModalCard>
        </KeyboardModalOverlay>
      </Modal>
    </View>
  );
}

export function MultiSelectFilterField({
  label,
  allLabel = 'All',
  options,
  selected,
  onChange,
  searchable,
  searchPlaceholder = 'Search...',
  compact = true,
  containerStyle,
}: {
  label?: string;
  allLabel?: string;
  options: Array<{ id: string; label: string; raw?: boolean }>;
  selected: string[];
  onChange: (next: string[]) => void;
  searchable?: boolean;
  searchPlaceholder?: string;
  compact?: boolean;
  containerStyle?: ViewStyle;
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');

  const active = useMemo(() => normalizeMultiFilter(selected), [selected]);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => {
      const display = opt.raw ? opt.label : t(opt.label);
      return display.toLowerCase().includes(q) || opt.id.toLowerCase().includes(q);
    });
  }, [options, query, t]);

  let summary = t(allLabel);
  if (active.length === 1) {
    const match = options.find((o) => o.id === active[0]);
    summary = match ? (match.raw ? match.label : t(match.label)) : active[0];
  } else if (active.length > 1) {
    summary = label
      ? `${t(label)} (${active.length})`
      : t('{{count}} selected', { count: active.length });
  }

  return (
    <View style={containerStyle}>
      {label ? <Text style={[styles.label, { color: tokens.textSecondary }]}>{t(label)}</Text> : null}
      <TouchableOpacity
        activeOpacity={0.78}
        onPress={() => {
          setQuery('');
          setOpen(true);
        }}
        style={[
          styles.inputWrap,
          compact && { minHeight: 38, paddingHorizontal: 10 },
          {
            backgroundColor: active.length > 0 ? tokens.palette.accentSoft : tokens.inputBg,
            borderColor: active.length > 0 ? tokens.palette.accentBorder : tokens.borderStrong,
            justifyContent: 'space-between',
            gap: 6,
          },
        ]}
      >
        <Text
          numberOfLines={1}
          style={{
            flex: 1,
            fontSize: compact ? 12 : 13,
            fontWeight: active.length > 0 ? '700' : '500',
            color: active.length > 0 ? tokens.palette.accent : tokens.text,
          }}
        >
          {summary}
        </Text>
        {active.length > 0 ? (
          <TouchableOpacity
            hitSlop={8}
            onPress={(e) => {
              e.stopPropagation();
              onChange([]);
            }}
          >
            <ReactIcon icon={LuCircleX} size={15} color={tokens.palette.accent} />
          </TouchableOpacity>
        ) : (
          <ReactIcon icon={LuChevronDown} size={14} color={tokens.textMuted} />
        )}
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <KeyboardModalOverlay style={styles.dialogOverlay}>
          <ResponsiveModalCard style={{ maxHeight: '80%' }}>
            <ModalHeader title={label || allLabel} onClose={() => setOpen(false)} />
            <View style={{ padding: 14, gap: 10 }}>
              {(searchable !== undefined ? searchable : options.length > 6) && (
                <LabeledInput
                  value={query}
                  onChangeText={setQuery}
                  leftIcon="search-outline"
                  placeholder={t(searchPlaceholder)}
                />
              )}
              <ScrollView style={{ maxHeight: 320 }} contentContainerStyle={{ gap: 6 }}>
                <TouchableOpacity
                  onPress={() => {
                    onChange([]);
                    setOpen(false);
                  }}
                  style={[
                    styles.multiRow,
                    {
                      backgroundColor: active.length === 0 ? tokens.palette.accentSoft : tokens.cardSecondary,
                      borderColor: active.length === 0 ? tokens.palette.accentBorder : tokens.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: active.length === 0 ? '700' : '500',
                      color: active.length === 0 ? tokens.palette.accent : tokens.text,
                    }}
                  >
                    {t(allLabel)}
                  </Text>
                  {active.length === 0 && (
                    <ReactIcon icon={LuCheck} size={16} color={tokens.palette.accent} />
                  )}
                </TouchableOpacity>

                {filteredOptions.length === 0 ? (
                  <Text style={{ textAlign: 'center', fontSize: 12, color: tokens.textMuted, paddingVertical: 14 }}>
                    {t('No matching options')}
                  </Text>
                ) : (
                  filteredOptions.map((opt) => {
                    const checked = active.includes(opt.id);
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        onPress={() => onChange(toggleMultiFilterValue(active, opt.id))}
                        style={[
                          styles.multiRow,
                          {
                            backgroundColor: checked ? tokens.palette.accentSoft : tokens.card,
                            borderColor: checked ? tokens.palette.accentBorder : tokens.border,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            flex: 1,
                            fontSize: 13,
                            fontWeight: checked ? '700' : '500',
                            color: checked ? tokens.palette.accent : tokens.text,
                          }}
                        >
                          {opt.raw ? opt.label : t(opt.label)}
                        </Text>
                        <View
                          style={[
                            styles.multiCheckBox,
                            {
                              backgroundColor: checked ? tokens.palette.accent : 'transparent',
                              borderColor: checked ? tokens.palette.accent : tokens.borderStrong,
                            },
                          ]}
                        >
                          {checked && <ReactIcon icon={LuCheck} size={12} color={tokens.palette.accentFg} />}
                        </View>
                      </TouchableOpacity>
                    );
                  })
                )}
              </ScrollView>
              <View style={styles.dialogActions}>
                {active.length > 0 && (
                  <ThemedButton
                    title="Clear"
                    variant="ghost"
                    compact
                    onPress={() => onChange([])}
                  />
                )}
                <ThemedButton title="Done" compact onPress={() => setOpen(false)} />
              </View>
            </View>
          </ResponsiveModalCard>
        </KeyboardModalOverlay>
      </Modal>
    </View>
  );
}

export function DateRangeFilterBar({
  range,
  onRangeChange,
  customStartDate = '',
  customEndDate = '',
  onCustomStartChange,
  onCustomEndChange,
  presets = SHORT_DATE_RANGE_PRESETS,
}: {
  range: string;
  onRangeChange: (nextRange: string) => void;
  customStartDate?: string;
  customEndDate?: string;
  onCustomStartChange?: (nextDate: string) => void;
  onCustomEndChange?: (nextDate: string) => void;
  presets?: ReadonlyArray<{ id: string; label: string }>;
}) {
  const { t } = useTranslation();
  const r = useResponsive();
  return (
    <View style={{ gap: 8 }}>
      <HorizontalChips
        options={presets.map((p) => ({ id: p.id, label: t(p.label) }))}
        selected={range}
        onSelect={onRangeChange}
      />
      {range === 'custom' && onCustomStartChange && onCustomEndChange && (
        <View style={{ flexDirection: r.isSmallPhone ? 'column' : 'row', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <DatePickerField
              label={t('From')}
              value={customStartDate}
              onChange={onCustomStartChange}
              allowClear
              compact
            />
          </View>
          <View style={{ flex: 1 }}>
            <DatePickerField
              label={t('To')}
              value={customEndDate}
              onChange={onCustomEndChange}
              allowClear
              compact
            />
          </View>
        </View>
      )}
    </View>
  );
}

const CALENDAR_SWATCHES = [
  '#000000', '#3f3f46', '#71717a', '#ffffff',
  '#ef4444', '#dc2626', '#f97316', '#ea580c',
  '#eab308', '#84cc16', '#10b981', '#059669',
  '#14b8a6', '#06b6d4', '#3b82f6', '#2563eb',
  '#6366f1', '#4f46e5', '#8b5cf6', '#7c3aed',
  '#ec4899', '#e11d48', '#78350f', '#1e3a8a',
];

const MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];
const DAYS_SHORT = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function toYmd(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function DatePickerField({
  label,
  required,
  value,
  onChange,
  placeholder = 'Select date',
  allowClear = false,
  helper,
  containerStyle,
  compact = false,
}: {
  label?: string;
  required?: boolean;
  value: string;
  onChange: (nextYmd: string) => void;
  placeholder?: string;
  allowClear?: boolean;
  helper?: string;
  containerStyle?: ViewStyle;
  compact?: boolean;
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  const [open, setOpen] = React.useState(false);

  const initialCursor = useMemo(() => {
    if (value && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const [y, m, d] = value.split('-').map(Number);
      return new Date(y, m - 1, d);
    }
    return new Date();
  }, [value]);

  const [viewYear, setViewYear] = React.useState(initialCursor.getFullYear());
  const [viewMonth, setViewMonth] = React.useState(initialCursor.getMonth());

  useEffect(() => {
    if (open) {
      setViewYear(initialCursor.getFullYear());
      setViewMonth(initialCursor.getMonth());
    }
  }, [open, initialCursor]);

  const firstDayOffset = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const cells: Array<number | null> = [
    ...Array(firstDayOffset).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const todayYmd = getTodayStr();
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterdayYmd = toYmd(yesterdayDate);

  return (
    <View style={containerStyle}>
      {label ? (
        <Text style={[styles.label, { color: tokens.textSecondary }]}>
          {t(label)}
          {required ? ' *' : ''}
        </Text>
      ) : null}
      <TouchableOpacity
        activeOpacity={0.78}
        onPress={() => setOpen(true)}
        style={[
          styles.inputWrap,
          compact && { minHeight: 38, paddingHorizontal: 9 },
          {
            backgroundColor: tokens.inputBg,
            borderColor: tokens.borderStrong,
            justifyContent: 'space-between',
          },
        ]}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 }}>
          <ReactIcon icon={LuCalendar} size={15} color={tokens.textMuted} />
          <Text
            numberOfLines={1}
            style={{
              fontSize: compact ? 12 : 13,
              color: value ? tokens.text : tokens.textMuted,
              fontWeight: value ? '600' : '400',
            }}
          >
            {value ? formatDisplayDate(value) : t(placeholder)}
          </Text>
        </View>
        {allowClear && value ? (
          <TouchableOpacity
            hitSlop={8}
            onPress={(e) => {
              e.stopPropagation();
              onChange('');
            }}
          >
            <ReactIcon icon={LuCircleX} size={16} color={tokens.textMuted} />
          </TouchableOpacity>
        ) : (
          <ReactIcon icon={LuChevronDown} size={14} color={tokens.textMuted} />
        )}
      </TouchableOpacity>
      {helper ? <Text style={[styles.helper, { color: tokens.textMuted }]}>{t(helper)}</Text> : null}

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.dialogOverlay}>
          <View
            style={[
              styles.calendarCard,
              { backgroundColor: tokens.card, borderColor: tokens.border },
            ]}
          >
            <View style={styles.calendarHead}>
              <TouchableOpacity
                onPress={() => shiftMonth(-1)}
                style={[styles.calNavBtn, { backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}
              >
                <ReactIcon icon={LuChevronLeft} size={16} color={tokens.text} />
              </TouchableOpacity>
              <Text style={[styles.calMonthLabel, { color: tokens.text }]}>
                {t(MONTHS_SHORT[viewMonth])} {viewYear}
              </Text>
              <TouchableOpacity
                onPress={() => shiftMonth(1)}
                style={[styles.calNavBtn, { backgroundColor: tokens.cardSecondary, borderColor: tokens.border }]}
              >
                <ReactIcon icon={LuChevronRight} size={16} color={tokens.text} />
              </TouchableOpacity>
            </View>

            <View style={styles.calWeekRow}>
              {DAYS_SHORT.map((d) => (
                <Text key={d} style={[styles.calWeekCell, { color: tokens.textMuted }]}>
                  {t(d)}
                </Text>
              ))}
            </View>

            <View style={styles.calGrid}>
              {cells.map((dayNum, idx) => {
                if (!dayNum) {
                  return <View key={`empty_${idx}`} style={styles.calDayCell} />;
                }
                const cellYmd = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(
                  dayNum
                ).padStart(2, '0')}`;
                const isSelected = value === cellYmd;
                const isToday = cellYmd === todayYmd;
                return (
                  <TouchableOpacity
                    key={cellYmd}
                    onPress={() => {
                      onChange(cellYmd);
                      setOpen(false);
                    }}
                    style={[
                      styles.calDayCell,
                      isSelected && { backgroundColor: tokens.palette.accent, borderRadius: 8 },
                      !isSelected && isToday && {
                        borderWidth: 1,
                        borderColor: tokens.palette.accent,
                        borderRadius: 8,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        fontSize: 12.5,
                        fontWeight: isSelected || isToday ? '800' : '500',
                        color: isSelected ? tokens.palette.accentFg : tokens.text,
                      }}
                    >
                      {dayNum}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.calQuickRow}>
              <ThemedButton
                title="Today"
                variant="secondary"
                compact
                onPress={() => {
                  onChange(todayYmd);
                  setOpen(false);
                }}
              />
              <ThemedButton
                title="Yesterday"
                variant="secondary"
                compact
                onPress={() => {
                  onChange(yesterdayYmd);
                  setOpen(false);
                }}
              />
              {allowClear && (
                <ThemedButton
                  title="Clear"
                  variant="ghost"
                  compact
                  onPress={() => {
                    onChange('');
                    setOpen(false);
                  }}
                />
              )}
              <ThemedButton
                title="Done"
                compact
                onPress={() => setOpen(false)}
              />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

export function ColorPickerModal({
  visible,
  initialColor = '#2563eb',
  title = 'Pick Color',
  onClose,
  onSelect,
}: {
  visible: boolean;
  initialColor?: string;
  title?: string;
  onClose: () => void;
  onSelect: (hex: string) => void;
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  const [hexDraft, setHexDraft] = React.useState(resolveColorHex(initialColor));

  useEffect(() => {
    if (visible) {
      setHexDraft(resolveColorHex(initialColor).toUpperCase());
    }
  }, [visible, initialColor]);

  const previewColor = isValidHexInput(hexDraft)
    ? sanitizeHexColor(hexDraft).toUpperCase()
    : resolveColorHex(hexDraft);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardModalOverlay style={styles.dialogOverlay}>
        <View
          style={[
            styles.calendarCard,
            { backgroundColor: tokens.card, borderColor: tokens.border, gap: 12 },
          ]}
        >
          <View style={styles.calendarHead}>
            <Text style={[styles.dialogTitle, { color: tokens.text }]}>{t(title)}</Text>
            <TouchableOpacity onPress={onClose}>
              <ReactIcon icon={LuX} size={20} color={tokens.textMuted} />
            </TouchableOpacity>
          </View>

          <View style={styles.colorGrid}>
            {CALENDAR_SWATCHES.map((swatch) => {
              const active = previewColor.toLowerCase() === swatch.toLowerCase();
              return (
                <TouchableOpacity
                  key={swatch}
                  onPress={() => {
                    const upper = swatch.toUpperCase();
                    setHexDraft(upper);
                    onSelect(upper);
                    onClose();
                  }}
                  style={[
                    styles.colorCell,
                    {
                      backgroundColor: swatch,
                      borderColor: active ? tokens.palette.accent : tokens.borderStrong,
                      borderWidth: active ? 2.5 : 1,
                    },
                  ]}
                >
                  {active && (
                    <ReactIcon
                      icon={LuCheck}
                      size={14}
                      color={swatch === '#ffffff' || swatch === '#eab308' ? '#000' : '#fff'}
                    />
                  )}
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end' }}>
            <View
              style={[
                styles.colorPreviewSwatch,
                { backgroundColor: previewColor, borderColor: tokens.borderStrong },
              ]}
            />
            <View style={{ flex: 1, minWidth: 130 }}>
              <LabeledInput
                label="Custom Hex Code"
                value={hexDraft}
                onChangeText={setHexDraft}
                autoCapitalize="characters"
                maxLength={7}
                placeholder="#2563EB"
              />
            </View>
            <ThemedButton
              title="Apply"
              compact
              onPress={() => {
                onSelect(previewColor.toUpperCase());
                onClose();
              }}
            />
          </View>
        </View>
      </KeyboardModalOverlay>
    </Modal>
  );
}

export function VariantStockChips({
  product,
  limit = 4,
  onlyActive = false,
  compact = false,
  interactive = true,
  style,
}: {
  product?: Partial<Product> | null;
  limit?: number;
  onlyActive?: boolean;
  compact?: boolean;
  interactive?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);

  const allEntries = getProductVariantStockEntries(product);
  const entries = onlyActive ? allEntries.filter((e) => e.isActive) : allEntries;
  if (entries.length === 0) return null;

  const hasOverflow = entries.length > limit;
  const visible = expanded || !hasOverflow ? entries : entries.slice(0, limit);

  return (
    <View style={[{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, alignItems: 'center' }, style]}>
      {visible.map((v) => {
        let bg = tokens.emeraldBg;
        let borderColor = tokens.emeraldBorder;
        let textColor = tokens.emeraldText;
        if (!v.isActive) {
          bg = tokens.mutedBg;
          borderColor = tokens.border;
          textColor = tokens.textMuted;
        } else if (!v.trackQuantity) {
          bg = tokens.cardSecondary;
          borderColor = tokens.border;
          textColor = tokens.textMuted;
        } else if (v.isOutOfStock) {
          bg = tokens.roseBg;
          borderColor = tokens.roseBorder;
          textColor = tokens.roseText;
        } else if (v.isLowStock) {
          bg = tokens.amberBg;
          borderColor = tokens.amberBorder;
          textColor = tokens.amberText;
        }

        const valueText = v.trackQuantity
          ? String(v.stock)
          : compact
            ? '—'
            : t('Not Tracked');

        return (
          <View
            key={v.id}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 3,
              paddingHorizontal: compact ? 5 : 7,
              paddingVertical: compact ? 2 : 3,
              borderRadius: 6,
              borderWidth: 1,
              backgroundColor: bg,
              borderColor,
              opacity: v.isActive ? 1 : 0.72,
              maxWidth: '100%',
            }}
          >
            <Text
              numberOfLines={1}
              style={{
                fontSize: compact ? 9.5 : 10.5,
                fontWeight: '600',
                color: textColor,
                flexShrink: 1,
              }}
            >
              {v.title}:
            </Text>
            <Text
              style={{
                fontSize: compact ? 9.5 : 10.5,
                fontWeight: '800',
                color: textColor,
                fontVariant: ['tabular-nums'],
              }}
            >
              {valueText}
            </Text>
          </View>
        );
      })}
      {hasOverflow &&
        (interactive ? (
          <TouchableOpacity
            onPress={() => setExpanded((prev) => !prev)}
            style={{
              paddingHorizontal: 7,
              paddingVertical: 3,
              borderRadius: 6,
              borderWidth: 1,
              backgroundColor: tokens.purpleBg,
              borderColor: tokens.purpleBorder,
            }}
          >
            <Text style={{ fontSize: 10, fontWeight: '700', color: tokens.purpleText }}>
              {expanded ? t('Show less') : t('+{{count}} more', { count: entries.length - limit })}
            </Text>
          </TouchableOpacity>
        ) : (
          <View
            style={{
              paddingHorizontal: 5,
              paddingVertical: 2,
              borderRadius: 6,
              borderWidth: 1,
              backgroundColor: tokens.purpleBg,
              borderColor: tokens.purpleBorder,
            }}
          >
            <Text style={{ fontSize: 9.5, fontWeight: '700', color: tokens.purpleText }}>
              {t('+{{count}} more', { count: entries.length - limit })}
            </Text>
          </View>
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
  },
  buttonCompact: {
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 8,
  },
  buttonText: {
    fontSize: 13,
    fontWeight: '600',
  },
  buttonTextCompact: {
    fontSize: 12,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 5,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 11,
    minHeight: 42,
  },
  input: {
    flex: 1,
    fontSize: 13,
    paddingVertical: Platform.OS === 'ios' ? 10 : 8,
  },
  helper: {
    fontSize: 11,
    marginTop: 4,
  },
  phoneCountryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingRight: 8,
    marginRight: 8,
    borderRightWidth: 1,
    paddingVertical: 4,
  },
  phoneIsoBadge: {
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 5,
  },
  phoneIsoText: {
    fontSize: 10,
    fontWeight: '700',
  },
  phoneDialText: {
    fontSize: 12.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  badge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 11,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 10,
  },
  toastText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 36,
    paddingHorizontal: 20,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '600',
    marginTop: 8,
  },
  emptySub: {
    fontSize: 12,
    marginTop: 4,
    textAlign: 'center',
  },
  paginationWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderTopWidth: 1,
    borderBottomLeftRadius: 14,
    borderBottomRightRadius: 14,
  },
  paginationInfo: {
    fontSize: 11,
    fontWeight: '500',
  },
  paginationControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pageBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 7,
    borderWidth: 1,
  },
  pageBtnText: {
    fontSize: 11,
    fontWeight: '600',
  },
  pageNum: {
    fontSize: 12,
    fontWeight: '700',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  modalSub: {
    fontSize: 11,
    marginTop: 2,
  },
  modalCloseBtn: {
    padding: 4,
  },
  dialogOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  dialogBox: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  dialogTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  dialogMessage: {
    fontSize: 13,
    lineHeight: 19,
  },
  dialogActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 6,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  multiRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  multiCheckBox: {
    width: 18,
    height: 18,
    borderRadius: 5,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendarCard: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  calendarHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  calNavBtn: {
    padding: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  calMonthLabel: {
    fontSize: 14,
    fontWeight: '800',
  },
  calWeekRow: {
    flexDirection: 'row',
  },
  calWeekCell: {
    flex: 1,
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '700',
  },
  calGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  calDayCell: {
    width: `${100 / 7}%`,
    aspectRatio: 1.15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calQuickRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    justifyContent: 'flex-end',
    paddingTop: 4,
  },
  colorGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  colorCell: {
    width: 34,
    height: 34,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colorPreviewSwatch: {
    width: 38,
    height: 38,
    borderRadius: 9,
    borderWidth: 1,
    marginBottom: 2,
  },
});
