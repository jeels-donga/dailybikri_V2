import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LuCircleAlert } from 'react-icons/lu';
import { ReactIcon } from '../ReactIcon';
import { useSignUp } from '@clerk/expo';
import { ClerkPendingInfo } from '../../types';
import { useTheme } from '../../context/ThemeContext';
import { useTranslation } from '../../context/LanguageContext';
import { apiFetch } from '../../services/api';
import { cacheUsernameStatus, getCachedUsernameStatus } from '../../utils/usernameAvailability';
import AuthScreenShell from './AuthScreenShell';
import {
  AuthButton,
  AuthDestinationBar,
  AuthInput,
  AuthOtpInput,
  OtpResendRow,
  dismissAuthToasts,
  getClerkErrorCode,
  getClerkErrorMessage,
  getClerkErrorParam,
  showAuthToast,
  splitFullName,
  useAuthResponsive,
} from './authShared';

function ClerkSignUpForm({ onSwitchToLogin }: { onSwitchToLogin?: () => void }) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  const { bodyFontSize } = useAuthResponsive();
  const { signUp, fetchStatus } = useSignUp();

  const [step, setStep] = useState<'details' | 'verify-email'>('details');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [needsUsernameField, setNeedsUsernameField] = useState(true);
  const [needsPasswordField, setNeedsPasswordField] = useState(true);
  const [showPassword, setShowPassword] = useState(false);

  const [otpCode, setOtpCode] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [usernameStatus, setUsernameStatus] = useState<{
    checking: boolean;
    available: boolean | null;
    message: string;
  }>({ checking: false, available: null, message: '' });

  const isReady = Boolean(signUp);
  const isBusy = loading || fetchStatus === 'fetching';
  const setError = (msg: string) => showAuthToast('error', msg);
  const setSuccessMsg = (msg: string) => showAuthToast('success', msg);

  useEffect(() => {
    if (!signUp) return;
    const req = signUp.requiredFields || [];
    const opt = signUp.optionalFields || [];
    if (req.length > 0 && !req.includes('username') && !opt.includes('username')) {
      setNeedsUsernameField(false);
    }
    if (req.length > 0 && !req.includes('password') && !opt.includes('password')) {
      setNeedsPasswordField(false);
    }
  }, [signUp]);

  useEffect(() => {
    if (!needsUsernameField || step !== 'details') {
      setUsernameStatus({ checking: false, available: null, message: '' });
      return;
    }

    const clean = username.trim().toLowerCase();
    if (!clean) {
      setUsernameStatus({ checking: false, available: null, message: '' });
      return;
    }
    if (clean.length < 3 || /\s/.test(clean)) {
      setUsernameStatus({
        checking: false,
        available: false,
        message: t('Username must be at least 3 characters with no spaces.'),
      });
      return;
    }

    const cached = getCachedUsernameStatus(clean);
    if (cached) {
      setUsernameStatus(cached);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setUsernameStatus({ checking: true, available: null, message: t('Checking availability...') });
    const timer = setTimeout(async () => {
      try {
        const { res, data } = await apiFetch<{
          success?: boolean;
          available?: boolean;
          message?: string;
        }>(`/api/auth/check-username?username=${encodeURIComponent(clean)}`, {
          silent: true,
          signal: controller.signal,
        });
        if (!cancelled && !controller.signal.aborted && res.ok && data.success) {
          const nextStatus = {
            checking: false,
            available: Boolean(data.available),
            message: data.message ? t(data.message) : '',
          };
          cacheUsernameStatus(clean, nextStatus);
          setUsernameStatus(nextStatus);
        }
      } catch {
        if (!cancelled && !controller.signal.aborted) {
          setUsernameStatus({ checking: false, available: null, message: '' });
        }
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [username, needsUsernameField, step, t]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleSignupSubmit = async () => {
    if (!isReady || !signUp) return;

    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanUsername = username.trim().toLowerCase();

    if (!cleanName) {
      setError(t('Full Name is required.'));
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError(t('Please enter a valid email address.'));
      return;
    }
    if (needsUsernameField && (cleanUsername.length < 3 || /\s/.test(cleanUsername))) {
      setError(t('Username must be at least 3 characters with no spaces.'));
      return;
    }
    if (cleanUsername && usernameStatus.available === false) {
      setError(usernameStatus.message || t('Username is already taken. Username must be unique.'));
      return;
    }
    if (needsPasswordField) {
      if (password.length < 8) {
        setError(t('Password must be at least 8 characters long.'));
        return;
      }
      if (password !== confirmPassword) {
        setError(t('Passwords do not match.'));
        return;
      }
    }

    setLoading(true);
    try {
      if (cleanUsername && usernameStatus.available !== true) {
        const { res: checkRes, data: checkData } = await apiFetch<{
          success?: boolean;
          available?: boolean;
          message?: string;
        }>(`/api/auth/check-username?username=${encodeURIComponent(cleanUsername)}`, {
          silent: true,
        });
        if (checkRes.ok && checkData.success && !checkData.available) {
          const msg = checkData.message
            ? t(checkData.message)
            : t('Username is already taken. Username must be unique.');
          setUsernameStatus({
            checking: false,
            available: false,
            message: msg,
          });
          setError(msg);
          return;
        }
      }

      if (
        signUp.id &&
        signUp.missingFields?.includes('username') &&
        !signUp.unverifiedFields?.includes('email_address')
      ) {
        const { error: updErr } = await signUp.update({ username: cleanUsername });
        if (updErr) {
          setError(getClerkErrorMessage(updErr, t('Could not update username.')));
          return;
        }
        if (signUp.status === 'complete') {
          const { error: finErr } = await signUp.finalize();
          if (finErr) {
            setError(getClerkErrorMessage(finErr, t('Could not complete registration.')));
          }
          return;
        }
      }

      const { firstName, lastName } = splitFullName(cleanName);
      let activeParams: Record<string, string> = {
        emailAddress: cleanEmail,
        ...(firstName ? { firstName } : {}),
        ...(lastName ? { lastName } : {}),
        ...(needsUsernameField && cleanUsername ? { username: cleanUsername } : {}),
      };
      let usePassword = needsPasswordField;

      let submitRes: { error?: unknown } | undefined;
      for (let attempt = 0; attempt < 4; attempt++) {
        submitRes = usePassword
          ? await signUp.password({ ...activeParams, password } as Parameters<
              typeof signUp.password
            >[0])
          : await signUp.create(activeParams as Parameters<typeof signUp.create>[0]);

        if (!submitRes?.error) break;
        const code = getClerkErrorCode(submitRes.error);
        const param = getClerkErrorParam(submitRes.error);
        if (code !== 'form_param_unknown') break;

        if (param === 'password' && usePassword) {
          usePassword = false;
          setNeedsPasswordField(false);
        } else if (param === 'username' && 'username' in activeParams) {
          const { username: _u, ...rest } = activeParams;
          activeParams = rest;
          setNeedsUsernameField(false);
        } else if (
          (param === 'first_name' || param === 'last_name') &&
          ('firstName' in activeParams || 'lastName' in activeParams)
        ) {
          const { firstName: _f, lastName: _l, ...rest } = activeParams;
          activeParams = rest;
        } else {
          break;
        }
      }

      if (submitRes?.error) {
        setError(
          getClerkErrorMessage(
            submitRes.error,
            t('Could not start registration. Please check your details.')
          )
        );
        return;
      }

      if (signUp.status === 'complete') {
        dismissAuthToasts();
        const { error: finErr } = await signUp.finalize();
        if (finErr) {
          setError(getClerkErrorMessage(finErr, t('Could not activate Clerk session.')));
        }
        return;
      }

      if (signUp.missingFields?.includes('username') && !cleanUsername) {
        setNeedsUsernameField(true);
        setError(t('Please choose a username to continue registration.'));
        return;
      }

      const { error: sendErr } = await signUp.verifications.sendEmailCode();
      if (sendErr) {
        setError(
          getClerkErrorMessage(
            sendErr,
            t('Could not send Email OTP. Please check your email and try again.')
          )
        );
        return;
      }

      setOtpCode('');
      setCooldown(30);
      setStep('verify-email');
      setSuccessMsg(t('Verification OTP sent to {{email}}.', { email: cleanEmail }));
    } catch (err) {
      setError(
        getClerkErrorMessage(err, t('Could not start registration. Please check your details.'))
      );
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyEmailOtp = async () => {
    if (!isReady || !signUp) return;

    const cleanCode = otpCode.trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      setError(t('Please enter the 6-digit Email OTP.'));
      return;
    }

    setLoading(true);
    try {
      const { error: verifyErr } = await signUp.verifications.verifyEmailCode({
        code: cleanCode,
      });
      if (verifyErr) {
        setError(getClerkErrorMessage(verifyErr, t('Invalid or expired Email OTP.')));
        return;
      }

      if (signUp.status === 'complete') {
        dismissAuthToasts();
        const { error: finErr } = await signUp.finalize();
        if (finErr) {
          setError(getClerkErrorMessage(finErr, t('Could not activate Clerk session.')));
        }
        return;
      }

      if (signUp.missingFields?.includes('username')) {
        setNeedsUsernameField(true);
        setStep('details');
        setError(t('Email verified! Please enter a username to finish.'));
        return;
      }

      setError(
        signUp.missingFields?.length
          ? t('Additional details required: {{fields}}', { fields: signUp.missingFields.join(', ') })
          : t('Verification incomplete. Please check the code and try again.')
      );
    } catch (err) {
      setError(getClerkErrorMessage(err, t('Invalid or expired Email OTP.')));
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (!isReady || !signUp || cooldown > 0) return;
    setResending(true);
    try {
      const { error: sendErr } = await signUp.verifications.sendEmailCode();
      if (sendErr) {
        setError(getClerkErrorMessage(sendErr, t('Could not resend OTP right now.')));
        return;
      }
      setCooldown(30);
      setSuccessMsg(t('A new 6-digit OTP has been sent to {{email}}.', { email: email.trim().toLowerCase() }));
    } catch (err) {
      setError(getClerkErrorMessage(err, t('Could not resend OTP right now.')));
    } finally {
      setResending(false);
    }
  };

  return (
    <View style={{ gap: 12 }}>
      {step === 'details' && (
        <View style={{ gap: 12 }}>
          <AuthInput
            label="Full name"
            isRequired
            autoFocus
            value={fullName}
            onChangeText={setFullName}
            placeholder="e.g. Rahul Sharma"
          />

          <AuthInput
            label="Email address"
            isRequired
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
          />

          {needsUsernameField && (
            <AuthInput
              label="Username"
              isRequired
              monospace
              autoCapitalize="none"
              autoCorrect={false}
              value={username}
              onChangeText={(v) => setUsername(v.toLowerCase().replace(/\s+/g, ''))}
              placeholder="e.g. rahul_store"
              isInvalid={usernameStatus.available === false}
              errorMessage={usernameStatus.available === false ? usernameStatus.message : undefined}
              description={
                usernameStatus.available !== false
                  ? usernameStatus.message || t('Must be unique (min 3 characters, no spaces).')
                  : undefined
              }
              descriptionColor={
                usernameStatus.checking
                  ? '#a1a1aa'
                  : usernameStatus.available
                  ? '#059669'
                  : '#a1a1aa'
              }
            />
          )}

          {needsPasswordField && (
            <View style={{ gap: 12 }}>
              <AuthInput
                label="Password (Min 8)"
                isRequired
                value={password}
                onChangeText={setPassword}
                placeholder="••••••••"
                showPassword={showPassword}
                onTogglePassword={() => setShowPassword((prev) => !prev)}
              />

              <AuthInput
                label="Confirm password"
                isRequired
                secureTextEntry={!showPassword}
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                placeholder="••••••••"
              />
            </View>
          )}

          <AuthButton
            title={isBusy ? t('Sending Email OTP...') : t('Send Email OTP & Register')}
            fullWidth
            isDisabled={!isReady}
            isLoading={isBusy}
            onPress={handleSignupSubmit}
          />
        </View>
      )}

      {step === 'verify-email' && (
        <View style={{ gap: 16 }}>
          <View style={styles.centeredHeader}>
            <Text style={[styles.centeredTitle, { color: tokens.isDark ? '#f4f4f5' : '#18181b' }]}>
              {t('Verify your email')}
            </Text>
            <Text style={[styles.centeredSub, { color: tokens.isDark ? '#a1a1aa' : '#71717a' }]}>
              {t('Enter the 6-digit code sent to your inbox')}
            </Text>
          </View>

          <AuthDestinationBar
            icon="mail"
            value={email.trim().toLowerCase()}
            actionLabel="Edit"
            onAction={async () => {
              dismissAuthToasts();
              await signUp?.reset?.();
              setStep('details');
            }}
          />

          <AuthOtpInput
            autoFocus
            value={otpCode}
            onChangeText={setOtpCode}
            disabled={isBusy}
            onSubmitEditing={handleVerifyEmailOtp}
          />

          <AuthButton
            title={isBusy ? t('Verifying Email OTP...') : t('Verify Email & Submit')}
            fullWidth
            isLoading={isBusy}
            startIcon="shield"
            onPress={handleVerifyEmailOtp}
          />

          <OtpResendRow
            cooldown={cooldown}
            resending={resending}
            onResend={handleResendOtp}
          />
        </View>
      )}

      <View style={styles.footerRow}>
        <Text
          style={[
            styles.footerText,
            { fontSize: bodyFontSize, color: tokens.isDark ? '#a1a1aa' : '#71717a' },
          ]}
        >
          {t('Already registered?')}{' '}
          <Text
            onPress={async () => {
              dismissAuthToasts();
              if (step === 'verify-email') {
                await signUp?.reset?.();
              }
              onSwitchToLogin?.();
            }}
            style={[
              styles.footerLinkStrong,
              { color: tokens.isDark ? '#f4f4f5' : '#18181b' },
            ]}
          >
            {t('Sign in')}
          </Text>
        </Text>
      </View>
    </View>
  );
}

export default function RegisterView({
  clerkEnabled = false,
  clerkPendingInfo = null,
  onCheckClerkApproval,
  onClerkSignOut,
  onSwitchToLogin,
}: {
  clerkEnabled?: boolean;
  clerkPendingInfo?: ClerkPendingInfo | null;
  onCheckClerkApproval?: () => Promise<void>;
  onClerkSignOut?: () => Promise<void>;
  onSwitchToLogin?: () => void;
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();

  return (
    <AuthScreenShell
      clerkPendingInfo={clerkPendingInfo}
      onCheckClerkApproval={onCheckClerkApproval}
      onClerkSignOut={onClerkSignOut}
      onSwitchToLogin={onSwitchToLogin}
    >
      {clerkEnabled ? (
        <ClerkSignUpForm onSwitchToLogin={onSwitchToLogin} />
      ) : (
        <View style={{ gap: 12 }}>
          <View
            style={[
              styles.amberBox,
              {
                backgroundColor: tokens.isDark ? 'rgba(245, 158, 11, 0.14)' : 'rgba(255, 251, 235, 0.8)',
                borderColor: tokens.isDark ? 'rgba(245, 158, 11, 0.35)' : '#fde68a',
              },
            ]}
          >
            <View style={styles.amberTitleRow}>
              <ReactIcon
                icon={LuCircleAlert}
                size={16}
                color={tokens.isDark ? '#fcd34d' : '#d97706'}
              />
              <Text
                style={[
                  styles.amberTitle,
                  { color: tokens.isDark ? '#fef3c7' : '#451a03' },
                ]}
              >
                {t('Clerk keys required for registration')}
              </Text>
            </View>
            <Text
              style={[
                styles.amberDesc,
                { color: tokens.isDark ? '#fcd34d' : '#92400e' },
              ]}
            >
              {t('Configure Clerk API keys in {{file}} to enable Admin self-registration with Email OTP.', { file: '.env' })}
            </Text>
          </View>
          <AuthButton
            title="Back to Sign in"
            fullWidth
            startIcon="arrow-left"
            onPress={onSwitchToLogin}
          />
        </View>
      )}
    </AuthScreenShell>
  );
}

const styles = StyleSheet.create({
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
  footerRow: {
    paddingTop: 4,
    alignItems: 'center',
  },
  footerText: {
    textAlign: 'center',
  },
  footerLinkStrong: {
    fontWeight: '500',
  },
  amberBox: {
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    gap: 6,
  },
  amberTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  amberTitle: {
    fontSize: 12,
    fontWeight: '600',
  },
  amberDesc: {
    fontSize: 11,
    lineHeight: 17,
  },
});
