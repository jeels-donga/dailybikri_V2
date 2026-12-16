import React, { ComponentRef, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TextStyle,
  TouchableOpacity,
  useWindowDimensions,
  View,
  ViewStyle,
} from 'react-native';
import { LuEye, LuEyeOff, LuPen, LuRefreshCw } from 'react-icons/lu';
import { IconProp, ReactIcon } from '../ReactIcon';
import { useSignIn } from '@clerk/expo';
import { useTheme } from '../../context/ThemeContext';
import { useTranslation } from '../../context/LanguageContext';
import { resolveInputAutofillStyle } from '../../utils/webAutofill';
import { useKeyboardScrollOnFocus } from '../UIPrimitives';

export type ClerkSignInInstance = ReturnType<typeof useSignIn>['signIn'];

export interface OtpChallengeState {
  targetKind: 'first' | 'second';
  strategy: 'email_code' | 'phone_code' | 'totp';
  cooldown: number;
  message?: string;
}

export function useAuthResponsive() {
  const { width, height } = useWindowDimensions();
  const safeWidth = width > 0 ? width : 390;
  const safeHeight = height > 0 ? height : 844;
  const bodyFontSize = safeWidth >= 1536 ? 16 : safeWidth >= 1024 ? 14 : 12;
  const isSmOrWider = safeWidth >= 640;

  return {
    width: safeWidth,
    height: safeHeight,
    bodyFontSize,
    isSmOrWider,
    shellWidthStyle: {
      width: '100%' as const,
      maxWidth: 351,
      minWidth: Math.min(296, Math.max(0, safeWidth - 24)),
    },
  };
}

export function getClerkErrorMessage(errOrWrapper: unknown, fallback: string): string {
  const wrapper = errOrWrapper as { error?: unknown } | null | undefined;
  const err = (wrapper?.error || wrapper) as {
    errors?: Array<{ longMessage?: string; message?: string }>;
    longMessage?: string;
    message?: string;
  } | null;
  if (!err) return fallback;
  return (
    err?.errors?.[0]?.longMessage ||
    err?.errors?.[0]?.message ||
    err?.longMessage ||
    err?.message ||
    fallback
  );
}

export function getClerkErrorCode(errOrWrapper: unknown): string {
  const wrapper = errOrWrapper as { error?: unknown } | null | undefined;
  const err = (wrapper?.error || wrapper) as {
    errors?: Array<{ code?: string }>;
    code?: string;
  } | null;
  return err?.errors?.[0]?.code || err?.code || '';
}

export function getClerkErrorParam(errOrWrapper: unknown): string {
  const wrapper = errOrWrapper as { error?: unknown } | null | undefined;
  const err = (wrapper?.error || wrapper) as {
    errors?: Array<{ meta?: { paramName?: string } }>;
    meta?: { paramName?: string };
  } | null;
  return err?.errors?.[0]?.meta?.paramName || err?.meta?.paramName || '';
}

export function splitFullName(fullName: string) {
  const parts = String(fullName || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return { firstName: '', lastName: '' };
  if (parts.length === 1) return { firstName: parts[0], lastName: '' };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

export async function runClerkWithSessionRecovery<T extends { error?: unknown }>({
  signIn,
  onClerkSignOut,
  clerkSignOut,
  action,
}: {
  signIn: ClerkSignInInstance | null;
  onClerkSignOut?: () => Promise<void>;
  clerkSignOut?: (() => Promise<void>) | null;
  action: () => Promise<T>;
}): Promise<T & { recoveredSession: boolean }> {
  let result = await action();
  if (result?.error && getClerkErrorCode(result.error) === 'session_exists') {
    if (onClerkSignOut) {
      await onClerkSignOut();
    } else if (clerkSignOut) {
      await clerkSignOut();
    }
    await signIn?.reset?.();
    result = await action();
    return { ...result, recoveredSession: true };
  }
  return { ...result, recoveredSession: false };
}

export async function finalizeClerkSignInIfComplete({
  signIn,
  setError,
  forceSync = false,
  onCheckClerkApproval,
}: {
  signIn: ClerkSignInInstance | null;
  setError: (msg: string) => void;
  forceSync?: boolean;
  onCheckClerkApproval?: () => Promise<void>;
}): Promise<boolean> {
  if (signIn?.status === 'complete') {
    const { error: finErr } = await signIn.finalize();
    if (finErr) {
      setError(getClerkErrorMessage(finErr, 'Could not activate Clerk session.'));
      return false;
    }
    if (forceSync && onCheckClerkApproval) {
      await onCheckClerkApproval();
    }
    return true;
  }
  return false;
}

export async function sendClerkSecondFactorChallenge({
  signIn,
  setError,
}: {
  signIn: ClerkSignInInstance | null;
  setError: (msg: string) => void;
}): Promise<OtpChallengeState | null> {
  if (!signIn) return null;
  const secondFactors = signIn.supportedSecondFactors || [];
  const hasEmail = secondFactors.some((f) => f.strategy === 'email_code');
  const hasPhone = secondFactors.some((f) => f.strategy === 'phone_code');
  const hasTotp = secondFactors.some((f) => f.strategy === 'totp');

  if (hasEmail || signIn.status === 'needs_client_trust') {
    const { error: sendErr } = await signIn.mfa.sendEmailCode();
    if (sendErr) {
      setError(getClerkErrorMessage(sendErr, 'Could not send second-factor email code.'));
      return null;
    }
    return {
      targetKind: 'second',
      strategy: 'email_code',
      cooldown: 30,
      message: 'A 6-digit verification code has been sent to your email.',
    };
  }

  if (hasPhone) {
    const { error: sendErr } = await signIn.mfa.sendPhoneCode();
    if (sendErr) {
      setError(getClerkErrorMessage(sendErr, 'Could not send second-factor SMS code.'));
      return null;
    }
    return {
      targetKind: 'second',
      strategy: 'phone_code',
      cooldown: 30,
      message: 'A 6-digit verification code has been sent to your phone.',
    };
  }

  if (hasTotp) {
    return {
      targetKind: 'second',
      strategy: 'totp',
      cooldown: 0,
      message: 'Enter the 6-digit code from your authenticator app.',
    };
  }

  return null;
}

export type AuthToastType = 'error' | 'success';

export interface AuthToastPayload {
  id: number;
  type: AuthToastType;
  message: string;
}

type AuthToastListener = (payload: AuthToastPayload | null) => void;
const authToastListeners = new Set<AuthToastListener>();
let authToastSeq = 0;

export function showAuthToast(type: AuthToastType, message: string) {
  if (!message) return;
  const payload: AuthToastPayload = {
    id: ++authToastSeq,
    type,
    message,
  };
  authToastListeners.forEach((fn) => fn(payload));
}

export function dismissAuthToasts() {
  authToastListeners.forEach((fn) => fn(null));
}

export function subscribeAuthToast(listener: AuthToastListener): () => void {
  authToastListeners.add(listener);
  return () => {
    authToastListeners.delete(listener);
  };
}

export interface AuthInputProps extends TextInputProps {
  label?: string;
  labelAction?: React.ReactNode;
  isRequired?: boolean;
  isInvalid?: boolean;
  errorMessage?: string;
  description?: string;
  descriptionColor?: string;
  showPassword?: boolean;
  onTogglePassword?: () => void;
  containerStyle?: StyleProp<ViewStyle>;
  inputWrapperStyle?: StyleProp<ViewStyle>;
  inputStyle?: StyleProp<TextStyle>;
  monospace?: boolean;
}

export const AuthInput = React.forwardRef<ComponentRef<typeof TextInput>, AuthInputProps>(
  function AuthInput(
  {
    label,
    labelAction = null,
    isRequired = false,
    isInvalid = false,
    errorMessage,
    description,
    descriptionColor,
    placeholder,
    showPassword = false,
    onTogglePassword,
    secureTextEntry,
    containerStyle,
    inputWrapperStyle,
    inputStyle,
    monospace = false,
    onFocus,
    onBlur,
    ...rest
  },
  ref
) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  const { bodyFontSize } = useAuthResponsive();
  const keyboardScroll = useKeyboardScrollOnFocus();
  const focusTokenRef = useRef<object>({});
  const [focused, setFocused] = useState(false);

  const surfaceBg = tokens.isDark ? tokens.inputBg : '#f8fafc';
  const labelColor = isInvalid
    ? '#f31260'
    : tokens.isDark
    ? '#d4d4d8'
    : '#3f3f46';
  const textColor = isInvalid
    ? '#f31260'
    : tokens.isDark
    ? '#f4f4f5'
    : '#18181b';
  const borderColor = isInvalid
    ? '#f31260'
    : focused
    ? tokens.palette.accent
    : tokens.isDark
    ? tokens.borderStrong
    : '#e4e4e7';

  const helperText = isInvalid && errorMessage ? errorMessage : description;
  const helperColor = isInvalid
    ? '#f31260'
    : descriptionColor || (tokens.isDark ? '#a1a1aa' : '#a1a1aa');

  const resolvedSecure = onTogglePassword ? !showPassword : secureTextEntry;
  const translatedLabel = label ? t(label) : label;
  const translatedPlaceholder = typeof placeholder === 'string' ? t(placeholder) : placeholder;
  const translatedHelper = helperText ? t(helperText) : helperText;

  return (
    <View style={[{ width: '100%' }, containerStyle]}>
      {translatedLabel ? (
        <View style={labelAction ? styles.labelActionRow : styles.labelRow}>
          <Text
            style={[
              styles.inputLabel,
              { fontSize: bodyFontSize, color: labelColor },
            ]}
          >
            {translatedLabel}
            {isRequired ? <Text style={styles.requiredMark}> *</Text> : null}
          </Text>
          {labelAction}
        </View>
      ) : null}

      <View
        style={[
          styles.inputWrapper,
          {
            borderColor,
            backgroundColor: surfaceBg,
          },
          inputWrapperStyle,
        ]}
      >
        <TextInput
          ref={ref}
          placeholderTextColor="#a1a1aa"
          placeholder={translatedPlaceholder}
          secureTextEntry={resolvedSecure}
          style={[
            styles.inputField,
            {
              fontSize: bodyFontSize,
              color: textColor,
              fontFamily: Platform.OS === 'web' ? "'Roboto', sans-serif" : undefined,
              fontVariant: monospace ? ['tabular-nums'] : undefined,
            },
            Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : undefined,
            inputStyle,
            resolveInputAutofillStyle(inputStyle, surfaceBg, textColor),
          ]}
          {...rest}
          onFocus={(e) => {
            setFocused(true);
            keyboardScroll?.onInputFocus(focusTokenRef.current);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            keyboardScroll?.onInputBlur(focusTokenRef.current);
            onBlur?.(e);
          }}
        />
        {onTogglePassword ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t(showPassword ? 'Hide password' : 'Show password')}
            onPress={onTogglePassword}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={styles.eyeButton}
          >
            <ReactIcon
              icon={showPassword ? LuEyeOff : LuEye}
              size={20}
              color="#a1a1aa"
            />
          </TouchableOpacity>
        ) : null}
      </View>

      {translatedHelper ? (
        <Text style={[styles.helperText, { color: helperColor }]}>
          {translatedHelper}
        </Text>
      ) : null}
    </View>
  );
  }
);

export function AuthButton({
  title,
  onPress,
  variant = 'solid',
  size = 'md',
  fullWidth = false,
  isLoading = false,
  isDisabled = false,
  startIcon,
  textColor,
  style,
}: {
  title: string;
  onPress?: () => void;
  variant?: 'solid' | 'bordered';
  size?: 'md' | 'sm';
  fullWidth?: boolean;
  isLoading?: boolean;
  isDisabled?: boolean;
  startIcon?: IconProp;
  textColor?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  const { bodyFontSize } = useAuthResponsive();

  const isSmall = size === 'sm';
  const disabledState = isDisabled || isLoading;

  const bg =
    variant === 'bordered'
      ? tokens.isDark
        ? tokens.card
        : '#ffffff'
      : tokens.palette.accent;
  const fg =
    textColor ??
    (variant === 'bordered'
      ? tokens.isDark
        ? tokens.textSecondary
        : '#27272a'
      : tokens.palette.accentFg);
  const borderColor =
    variant === 'bordered'
      ? tokens.isDark
        ? tokens.border
        : '#e4e4e7'
      : 'transparent';

  return (
    <TouchableOpacity
      activeOpacity={0.82}
      onPress={onPress}
      disabled={disabledState}
      style={[
        isSmall ? styles.btnSm : styles.btnMd,
        fullWidth && { width: '100%' },
        {
          backgroundColor: bg,
          borderColor,
          borderWidth: variant === 'bordered' ? 1 : 0,
          opacity: disabledState ? 0.55 : 1,
        },
        style,
      ]}
    >
      {isLoading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : startIcon ? (
        <ReactIcon icon={startIcon} size={isSmall ? 12 : 16} color={fg} />
      ) : null}
      <Text
        numberOfLines={1}
        style={[
          styles.btnText,
          {
            fontSize: isSmall ? 11 : bodyFontSize,
            color: fg,
          },
        ]}
      >
        {t(title)}
      </Text>
    </TouchableOpacity>
  );
}

export function AuthModeSwitchTabs<T extends string>({
  tabs,
  activeId,
  onChange,
}: {
  tabs: Array<{ id: T; label: string }>;
  activeId: T;
  onChange: (id: T) => void;
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  const { bodyFontSize } = useAuthResponsive();

  return (
    <View
      style={[
        styles.modeTrack,
        {
          backgroundColor: tokens.isDark ? tokens.mutedBg : '#f4f4f5',
          borderColor: tokens.isDark ? tokens.border : '#e5e7eb',
        },
      ]}
    >
      {tabs.map((tab) => {
        const active = tab.id === activeId;
        return (
          <TouchableOpacity
            key={tab.id}
            activeOpacity={0.85}
            onPress={() => {
              if (!active) onChange(tab.id);
            }}
            style={[
              styles.modePill,
              active
                ? {
                    backgroundColor: tokens.isDark ? '#24242d' : '#ffffff',
                    borderColor: tokens.isDark ? tokens.borderStrong : '#d1d5db',
                  }
                : {
                    backgroundColor: 'transparent',
                    borderColor: 'transparent',
                  },
            ]}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.modePillText,
                {
                  fontSize: bodyFontSize,
                  color: active
                    ? tokens.isDark
                      ? '#ffffff'
                      : '#000000'
                    : tokens.isDark
                    ? '#a1a1aa'
                    : '#6b7280',
                },
              ]}
            >
              {t(tab.label)}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export function AuthOtpInput({
  value = '',
  onChangeText,
  length = 6,
  autoFocus = false,
  disabled = false,
  label = '',
  onSubmitEditing,
}: {
  value?: string;
  onChangeText?: (val: string) => void;
  length?: number;
  autoFocus?: boolean;
  disabled?: boolean;
  label?: string;
  onSubmitEditing?: () => void;
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  const { bodyFontSize } = useAuthResponsive();
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [focused, setFocused] = useState(false);

  const cleanValue = String(value || '').replace(/\D/g, '').slice(0, length);
  const activeIdx = Math.min(cleanValue.length, length - 1);

  return (
    <View style={{ width: '100%', gap: 8 }}>
      {label ? (
        <Text
          style={[
            styles.inputLabel,
            {
              fontSize: bodyFontSize,
              color: tokens.isDark ? '#d4d4d8' : '#3f3f46',
            },
          ]}
        >
          {t(label)}
        </Text>
      ) : null}

      <Pressable
        onPress={() => {
          if (!disabled) inputRef.current?.focus();
        }}
        style={styles.otpContainer}
      >
        <View style={styles.otpGrid}>
          {Array.from({ length }).map((_, idx) => {
            const digit = cleanValue[idx] || '';
            const isActiveCell = focused && !disabled && activeIdx === idx;
            return (
              <View
                key={idx}
                style={[
                  styles.otpCell,
                  {
                    backgroundColor: tokens.isDark ? tokens.inputBg : '#ffffff',
                    borderColor: isActiveCell
                      ? tokens.palette.accent
                      : digit
                      ? tokens.isDark
                        ? tokens.borderStrong
                        : '#d4d4d8'
                      : tokens.isDark
                      ? tokens.border
                      : '#e4e4e7',
                    borderWidth: isActiveCell ? 1.5 : 1,
                    opacity: disabled ? 0.55 : 1,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.otpDigit,
                    { color: tokens.isDark ? '#f4f4f5' : '#18181b' },
                  ]}
                >
                  {digit}
                </Text>
              </View>
            );
          })}
        </View>

        <TextInput
          ref={inputRef}
          value={cleanValue}
          onChangeText={(next) => onChangeText?.(next.replace(/\D/g, '').slice(0, length))}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          maxLength={length}
          autoFocus={autoFocus}
          editable={!disabled}
          caretHidden
          returnKeyType="done"
          onSubmitEditing={onSubmitEditing}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={styles.otpHiddenInput}
          accessibilityLabel={t('6-digit verification code')}
        />
      </Pressable>
    </View>
  );
}

export function AuthDestinationBar({
  icon = 'mail',
  value,
  actionLabel = 'Change',
  onAction,
  secondaryActionLabel = '',
  onSecondaryAction,
  secondaryDisabled = false,
}: {
  icon?: IconProp;
  value: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
  secondaryDisabled?: boolean;
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();

  return (
    <View
      style={[
        styles.destinationBar,
        {
          backgroundColor: tokens.isDark ? tokens.card : '#ffffff',
          borderColor: tokens.isDark ? tokens.border : '#e4e4e7',
        },
      ]}
    >
      <View style={styles.destinationLeft}>
        <ReactIcon
          icon={icon}
          size={15}
          color={tokens.isDark ? '#a1a1aa' : '#a1a1aa'}
        />
        <Text
          numberOfLines={1}
          ellipsizeMode="middle"
          style={[
            styles.destinationValue,
            { color: tokens.isDark ? '#e4e4e7' : '#27272a' },
          ]}
        >
          {value}
        </Text>
      </View>

      <View style={styles.destinationActions}>
        {secondaryActionLabel && onSecondaryAction ? (
          <TouchableOpacity
            disabled={secondaryDisabled}
            onPress={onSecondaryAction}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          >
            <Text
              style={[
                styles.secondaryActionText,
                {
                  color: secondaryDisabled
                    ? '#a1a1aa'
                    : tokens.isDark
                    ? '#d4d4d8'
                    : '#52525b',
                },
              ]}
            >
              {t(secondaryActionLabel)}
            </Text>
          </TouchableOpacity>
        ) : null}

        {actionLabel && onAction ? (
          <TouchableOpacity
            onPress={onAction}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            style={styles.destinationEditBtn}
          >
            <ReactIcon icon={LuPen} size={12} color={tokens.palette.accent} />
            <Text style={[styles.destinationEditText, { color: tokens.palette.accent }]}>
              {t(actionLabel)}
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

export function OtpResendRow({
  cooldown = 0,
  resending = false,
  onResend,
}: {
  cooldown?: number;
  resending?: boolean;
  onResend?: () => void;
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  const { bodyFontSize } = useAuthResponsive();

  return (
    <View style={styles.resendRow}>
      <Text
        style={{
          fontSize: bodyFontSize,
          color: tokens.isDark ? '#a1a1aa' : '#71717a',
        }}
      >
        {t("Didn't receive the code?")}{' '}
      </Text>
      {cooldown > 0 ? (
        <Text
          style={[
            styles.resendCountdown,
            {
              fontSize: bodyFontSize,
              color: tokens.isDark ? '#d4d4d8' : '#52525b',
            },
          ]}
        >
          {t('Resend in {{count}}s', { count: cooldown })}
        </Text>
      ) : (
        <TouchableOpacity
          disabled={resending}
          onPress={onResend}
          style={styles.resendBtn}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        >
          <ReactIcon
            icon={LuRefreshCw}
            size={12}
            color={resending ? '#a1a1aa' : tokens.isDark ? '#f4f4f5' : '#18181b'}
          />
          <Text
            style={[
              styles.resendActionText,
              {
                fontSize: bodyFontSize,
                color: resending ? '#a1a1aa' : tokens.isDark ? '#f4f4f5' : '#18181b',
              },
            ]}
          >
            {resending ? t('Sending...') : t('Resend OTP')}
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

export function ClerkSignInOtpView({
  signIn,
  clerkReady,
  clerkFetching = false,
  identifier,
  challenge,
  onChallengeChange,
  onCheckClerkApproval,
  onBack,
}: {
  signIn: ClerkSignInInstance | null;
  clerkReady: boolean;
  clerkFetching?: boolean;
  identifier: string;
  challenge: OtpChallengeState;
  onChallengeChange?: (next: OtpChallengeState) => void;
  onCheckClerkApproval?: () => Promise<void>;
  onBack?: () => void;
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  const [otpCode, setOtpCode] = useState('');
  const [cooldown, setCooldown] = useState(challenge?.cooldown || 0);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);

  const otpTargetKind = challenge?.targetKind || 'first';
  const secondFactorStrategy = challenge?.strategy || 'email_code';
  const isBusy = loading || clerkFetching;
  const setError = (msg: string) => showAuthToast('error', msg);
  const setSuccessMsg = (msg: string) => showAuthToast('success', msg);

  useEffect(() => {
    setOtpCode('');
    setCooldown(challenge?.cooldown || 0);
  }, [challenge?.targetKind, challenge?.strategy, challenge?.cooldown]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleVerify = async () => {
    if (!clerkReady || !signIn) return;

    const cleanCode = otpCode.trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      setError(t('Please enter the 6-digit verification code.'));
      return;
    }

    setLoading(true);
    try {
      let verifyRes;
      if (otpTargetKind === 'second') {
        if (secondFactorStrategy === 'phone_code') {
          verifyRes = await signIn.mfa.verifyPhoneCode({ code: cleanCode });
        } else if (secondFactorStrategy === 'totp') {
          verifyRes = await signIn.mfa.verifyTOTP({ code: cleanCode });
        } else {
          verifyRes = await signIn.mfa.verifyEmailCode({ code: cleanCode });
        }
      } else {
        verifyRes = await signIn.emailCode.verifyCode({ code: cleanCode });
      }

      if (verifyRes?.error) {
        setError(getClerkErrorMessage(verifyRes.error, t('Invalid or expired verification code.')));
        return;
      }

      if (
        await finalizeClerkSignInIfComplete({
          signIn,
          setError,
          forceSync: true,
          onCheckClerkApproval,
        })
      ) {
        dismissAuthToasts();
        return;
      }

      if (signIn.status === 'needs_second_factor' || signIn.status === 'needs_client_trust') {
        const nextChallenge = await sendClerkSecondFactorChallenge({ signIn, setError });
        if (nextChallenge) {
          onChallengeChange?.(nextChallenge);
          if (nextChallenge.message) setSuccessMsg(t(nextChallenge.message));
        }
        return;
      }

      setError(t('Could not complete sign in. Please verify the code and try again.'));
    } catch (err) {
      setError(getClerkErrorMessage(err, t('Invalid or expired verification code.')));
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (!clerkReady || !signIn || cooldown > 0) return;
    setResending(true);
    try {
      const res =
        otpTargetKind === 'second'
          ? secondFactorStrategy === 'phone_code'
            ? await signIn.mfa.sendPhoneCode()
            : await signIn.mfa.sendEmailCode()
          : await signIn.emailCode.sendCode();

      if (res?.error) {
        setError(getClerkErrorMessage(res.error, t('Could not resend code right now.')));
        return;
      }
      setCooldown(30);
      setSuccessMsg(t('A new 6-digit OTP has been sent.'));
    } catch (err) {
      setError(getClerkErrorMessage(err, t('Could not resend code right now.')));
    } finally {
      setResending(false);
    }
  };

  return (
    <View style={{ gap: 16 }}>
      <View style={styles.centeredHeader}>
        <Text
          style={[
            styles.centeredTitle,
            { color: tokens.isDark ? '#f4f4f5' : '#18181b' },
          ]}
        >
          {t(
            secondFactorStrategy === 'totp'
              ? 'Two-factor authentication'
              : 'Verify sign-in code'
          )}
        </Text>
        <Text
          style={[
            styles.centeredSub,
            { color: tokens.isDark ? '#a1a1aa' : '#71717a' },
          ]}
        >
          {t(
            secondFactorStrategy === 'totp'
              ? 'Enter the 6-digit code from your authenticator app'
              : 'Enter the 6-digit code sent to your account'
          )}
        </Text>
      </View>

      <AuthDestinationBar
        icon="mail"
        value={identifier}
        actionLabel="Change"
        onAction={async () => {
          dismissAuthToasts();
          await signIn?.reset?.();
          onBack?.();
        }}
      />

      <AuthOtpInput
        autoFocus
        value={otpCode}
        onChangeText={setOtpCode}
        disabled={isBusy}
        onSubmitEditing={handleVerify}
      />

      <AuthButton
        title={isBusy ? t('Verifying...') : t('Verify & Sign in')}
        fullWidth
        isLoading={isBusy}
        startIcon="shield"
        onPress={handleVerify}
      />

      {secondFactorStrategy !== 'totp' && (
        <OtpResendRow
          cooldown={cooldown}
          resending={resending}
          onResend={handleResend}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  labelRow: {
    marginBottom: 6,
  },
  labelActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 6,
  },
  inputLabel: {
    fontWeight: '500',
  },
  requiredMark: {
    color: '#f31260',
  },
  inputWrapper: {
    height: 40,
    minHeight: 40,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inputField: {
    flex: 1,
    paddingVertical: 0,
    height: '100%',
  },
  eyeButton: {
    padding: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  helperText: {
    fontSize: 10,
    marginTop: 4,
    paddingHorizontal: 4,
  },
  btnMd: {
    height: 40,
    minHeight: 40,
    paddingHorizontal: 16,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  btnSm: {
    height: 28,
    minHeight: 28,
    paddingHorizontal: 10,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  btnText: {
    fontWeight: '500',
  },
  modeTrack: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    maxWidth: '100%',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    padding: 2,
    borderRadius: 20,
    borderWidth: 1,
  },
  modePill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modePillText: {
    fontWeight: '500',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  sectionSub: {
    fontSize: 11,
    marginTop: 2,
    lineHeight: 16,
  },
  monoInline: {
    fontFamily: Platform.OS === 'web' ? "'Roboto', sans-serif" : undefined,
    fontVariant: ['tabular-nums'],
  },
  inlineActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  inlineActionText: {
    fontSize: 11,
    fontWeight: '500',
  },
  centeredHeader: {
    alignItems: 'center',
    gap: 4,
  },
  centeredTitle: {
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'center',
  },
  centeredSub: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 17,
  },
  otpContainer: {
    position: 'relative',
    width: '100%',
  },
  otpGrid: {
    flexDirection: 'row',
    gap: 8,
    width: '100%',
  },
  otpCell: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  otpDigit: {
    fontSize: 18,
    fontWeight: '600',
    fontFamily: Platform.OS === 'web' ? "'Roboto', sans-serif" : undefined,
    fontVariant: ['tabular-nums'],
  },
  otpHiddenInput: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    opacity: Platform.OS === 'web' ? 0 : 0.015,
    color: 'transparent',
    backgroundColor: 'transparent',
    fontSize: 18,
  },
  destinationBar: {
    width: '100%',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  destinationLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  destinationValue: {
    flex: 1,
    fontSize: 12,
    fontFamily: Platform.OS === 'web' ? "'Roboto', sans-serif" : undefined,
    fontVariant: ['tabular-nums'],
  },
  destinationActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexShrink: 0,
  },
  secondaryActionText: {
    fontSize: 12,
    fontWeight: '500',
  },
  destinationEditBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  destinationEditText: {
    fontSize: 12,
    fontWeight: '500',
  },
  resendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
  },
  resendCountdown: {
    fontFamily: Platform.OS === 'web' ? "'Roboto', sans-serif" : undefined,
    fontVariant: ['tabular-nums'],
  },
  resendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  resendActionText: {
    fontWeight: '500',
  },
});
