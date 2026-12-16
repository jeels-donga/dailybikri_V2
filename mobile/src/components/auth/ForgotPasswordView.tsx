import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useClerk, useSignIn } from '@clerk/expo';
import { ClerkPendingInfo } from '../../types';
import { useTheme } from '../../context/ThemeContext';
import { useTranslation } from '../../context/LanguageContext';
import { apiFetch } from '../../services/api';
import AuthScreenShell from './AuthScreenShell';
import {
  AuthButton,
  AuthDestinationBar,
  AuthInput,
  AuthModeSwitchTabs,
  AuthOtpInput,
  ClerkSignInInstance,
  ClerkSignInOtpView,
  OtpChallengeState,
  OtpResendRow,
  dismissAuthToasts,
  finalizeClerkSignInIfComplete,
  getClerkErrorMessage,
  runClerkWithSessionRecovery,
  sendClerkSecondFactorChallenge,
  showAuthToast,
  useAuthResponsive,
} from './authShared';

interface ClerkBridge {
  ready: boolean;
  fetching: boolean;
  signIn: ClerkSignInInstance | null;
  signOut: ReturnType<typeof useClerk>['signOut'] | null;
}

interface ResetSessionState {
  resetToken: string;
  reset?: {
    username?: string;
    channel?: 'email' | 'mobile';
    maskedDestination?: string;
    hasEmail?: boolean;
    hasPhone?: boolean;
    resendCooldownSeconds?: number;
  };
}

function ClerkForgotPasswordWrapper(props: {
  clerkEnabled: boolean;
  onClerkSignOut?: () => Promise<void>;
  onCheckClerkApproval?: () => Promise<void>;
  onSwitchToLogin?: () => void;
  onResetSuccess?: (info: { identifier: string; message: string }) => void;
}) {
  const { signIn, fetchStatus } = useSignIn();
  const { signOut } = useClerk();

  return (
    <ForgotPasswordForm
      {...props}
      clerkBridge={{
        ready: Boolean(signIn),
        fetching: fetchStatus === 'fetching',
        signIn,
        signOut,
      }}
    />
  );
}

function ForgotPasswordForm({
  clerkBridge = null,
  clerkEnabled = false,
  onClerkSignOut,
  onCheckClerkApproval,
  onSwitchToLogin,
  onResetSuccess,
}: {
  clerkBridge?: ClerkBridge | null;
  clerkEnabled?: boolean;
  onClerkSignOut?: () => Promise<void>;
  onCheckClerkApproval?: () => Promise<void>;
  onSwitchToLogin?: () => void;
  onResetSuccess?: (info: { identifier: string; message: string }) => void;
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  const { bodyFontSize } = useAuthResponsive();

  const [step, setStep] = useState<'request' | 'verify' | 'mfa-otp'>('request');
  const [identifier, setIdentifier] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [forgotProvider, setForgotProvider] = useState<'local' | 'clerk'>('local');
  const [resetChannel, setResetChannel] = useState<'auto' | 'email' | 'mobile'>('auto');
  const [resetSession, setResetSession] = useState<ResetSessionState | null>(null);
  const [otpChallenge, setOtpChallenge] = useState<OtpChallengeState>({
    targetKind: 'second',
    strategy: 'email_code',
    cooldown: 30,
  });

  const [cooldown, setCooldown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);

  const clerkReady = Boolean(clerkEnabled && clerkBridge?.ready && clerkBridge?.signIn);
  const signIn = clerkBridge?.signIn || null;
  const isBusy = loading || Boolean(clerkBridge?.fetching);
  const setError = (msg: string) => showAuthToast('error', msg);
  const setSuccessMsg = (msg: string) => showAuthToast('success', msg);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleForgotRequest = async () => {
    const cleanId = identifier.trim();
    if (!cleanId) {
      setError(t('Please enter your username, email, or mobile number.'));
      return;
    }

    setLoading(true);
    try {
      const { res, data } = await apiFetch<{
        success?: boolean;
        authProvider?: 'clerk' | 'local';
        resetToken?: string;
        reset?: ResetSessionState['reset'];
        message?: string;
      }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({
          identifier: cleanId,
          channel: resetChannel,
        }),
      });

      if (res.ok && data.success && data.resetToken) {
        setForgotProvider('local');
        setResetSession({
          resetToken: data.resetToken,
          reset: data.reset,
        });
        setOtpCode('');
        setNewPassword('');
        setConfirmNewPassword('');
        setCooldown(data.reset?.resendCooldownSeconds || 30);
        setStep('verify');
        setSuccessMsg(data.message ? t(data.message) : t('Reset OTP sent.'));
        return;
      }

      if (res.status === 403) {
        setError(data.message ? t(data.message) : t('Password reset is unavailable for this account.'));
        return;
      }

      const shouldTryClerk = data.authProvider === 'clerk' || res.status === 404;
      if (!shouldTryClerk || !clerkReady || !signIn) {
        setError(data.message ? t(data.message) : t('Unable to initiate password reset.'));
        return;
      }

      if (data.authProvider === 'clerk' && resetChannel === 'mobile') {
        setError(t('Clerk accounts reset passwords via Email OTP. Please select Auto or Email OTP.'));
        return;
      }

      const { error: createErr } = await runClerkWithSessionRecovery({
        signIn,
        onClerkSignOut,
        clerkSignOut: clerkBridge?.signOut,
        action: () => signIn.create({ identifier: cleanId }),
      });
      if (createErr) {
        setError(getClerkErrorMessage(createErr, t('No account found matching those details.')));
        return;
      }

      const { error: sendErr } = await signIn.resetPasswordEmailCode.sendCode();
      if (sendErr) {
        setError(getClerkErrorMessage(sendErr, t('Could not send password reset email.')));
        return;
      }

      setForgotProvider('clerk');
      setResetSession(null);
      setOtpCode('');
      setNewPassword('');
      setConfirmNewPassword('');
      setCooldown(30);
      setStep('verify');
      setSuccessMsg(t('Password reset OTP sent to your email address.'));
    } catch (err) {
      setError(getClerkErrorMessage(err, t('Could not send password reset OTP.')));
    } finally {
      setLoading(false);
    }
  };

  const handleResendForgotOtp = async (overrideChannel?: 'email' | 'mobile') => {
    if (forgotProvider === 'local') {
      if (!resetSession?.resetToken) return;
      setResending(true);
      try {
        const { res, data } = await apiFetch<{
          success?: boolean;
          retryAfterSeconds?: number;
          reset?: ResetSessionState['reset'];
          message?: string;
        }>('/api/auth/forgot-password/resend', {
          method: 'POST',
          body: JSON.stringify({
            resetToken: resetSession.resetToken,
            ...(overrideChannel ? { channel: overrideChannel } : {}),
          }),
        });
        if (res.status === 429 && data.retryAfterSeconds) {
          setCooldown(data.retryAfterSeconds);
        }
        if (!res.ok || !data.success) {
          throw new Error(data.message || t('Could not resend reset OTP.'));
        }

        setOtpCode('');
        setResetSession({
          resetToken: resetSession.resetToken,
          reset: data.reset,
        });
        setCooldown(data.reset?.resendCooldownSeconds || 30);
        setSuccessMsg(data.message ? t(data.message) : t('New reset OTP sent.'));
      } catch (err) {
        const msg = (err as Error)?.message;
        setError(msg ? t(msg) : t('Failed to resend reset OTP.'));
      } finally {
        setResending(false);
      }
      return;
    }

    if (!clerkReady || !signIn || cooldown > 0) return;
    setResending(true);
    try {
      const { error: sendErr } = await signIn.resetPasswordEmailCode.sendCode();
      if (sendErr) {
        setError(getClerkErrorMessage(sendErr, t('Could not resend reset OTP.')));
        return;
      }
      setCooldown(30);
      setSuccessMsg(t('A new password reset OTP has been sent to your email.'));
    } catch (err) {
      setError(getClerkErrorMessage(err, t('Could not resend reset OTP.')));
    } finally {
      setResending(false);
    }
  };

  const handleForgotResetSubmit = async () => {
    const cleanOtp = otpCode.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError(t('Please enter the 6-digit reset OTP.'));
      return;
    }

    const minLen = forgotProvider === 'clerk' ? 8 : 6;
    if (newPassword.length < minLen) {
      setError(t('New password must be at least {{min}} characters long.', { min: minLen }));
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError(t('Passwords do not match.'));
      return;
    }

    setLoading(true);
    try {
      if (forgotProvider === 'local') {
        if (!resetSession?.resetToken) return;
        const { res, data } = await apiFetch<{
          success?: boolean;
          username?: string;
          message?: string;
        }>('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({
            resetToken: resetSession.resetToken,
            otp: cleanOtp,
            newPassword,
          }),
        });
        if (!res.ok || !data.success) {
          throw new Error(data.message || t('Could not reset password.'));
        }

        const resolvedIdentifier = data.username || identifier.trim();
        setResetSession(null);
        setOtpCode('');
        setNewPassword('');
        setConfirmNewPassword('');
        onResetSuccess?.({
          identifier: resolvedIdentifier,
          message: data.message ? t(data.message) : t('Password reset successfully! Please sign in.'),
        });
        return;
      }

      if (!clerkReady || !signIn) return;
      const { error: codeErr } = await signIn.resetPasswordEmailCode.verifyCode({
        code: cleanOtp,
      });
      if (codeErr) {
        setError(getClerkErrorMessage(codeErr, t('Invalid or expired reset OTP.')));
        return;
      }

      const { error: pwErr } = await signIn.resetPasswordEmailCode.submitPassword({
        password: newPassword,
      });
      if (pwErr) {
        setError(getClerkErrorMessage(pwErr, t('Could not update password.')));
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
        const challenge = await sendClerkSecondFactorChallenge({ signIn, setError });
        if (challenge) {
          setOtpChallenge(challenge);
          setStep('mfa-otp');
          if (challenge.message) setSuccessMsg(t(challenge.message));
        }
        return;
      }

      setOtpCode('');
      setNewPassword('');
      setConfirmNewPassword('');
      onResetSuccess?.({
        identifier: identifier.trim(),
        message: t('Password updated! Please sign in with your new password.'),
      });
    } catch (err) {
      setError(
        getClerkErrorMessage(
          err,
          t('Could not reset password. Please check the OTP and try again.')
        )
      );
    } finally {
      setLoading(false);
    }
  };

  if (step === 'mfa-otp') {
    return (
      <ClerkSignInOtpView
        signIn={signIn}
        clerkReady={clerkReady}
        clerkFetching={Boolean(clerkBridge?.fetching)}
        identifier={identifier}
        challenge={otpChallenge}
        onChallengeChange={setOtpChallenge}
        onCheckClerkApproval={onCheckClerkApproval}
        onBack={() => {
          dismissAuthToasts();
          setStep('request');
        }}
      />
    );
  }

  return (
    <View style={{ gap: 12 }}>
      {step === 'request' && (
        <View style={{ gap: 12 }}>
          <AuthInput
            label="Username, email, or mobile"
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
            value={identifier}
            onChangeText={setIdentifier}
            placeholder="Username, email, or mobile number"
            returnKeyType="done"
            onSubmitEditing={handleForgotRequest}
          />

          <View>
            <Text
              style={[
                styles.channelLabel,
                {
                  fontSize: bodyFontSize,
                  color: tokens.isDark ? '#d4d4d8' : '#3f3f46',
                },
              ]}
            >
              {t('Send OTP via')}
            </Text>
            <AuthModeSwitchTabs
              activeId={resetChannel}
              onChange={setResetChannel}
              tabs={[
                { id: 'auto', label: t('Auto') },
                { id: 'email', label: t('Email OTP') },
                { id: 'mobile', label: t('Mobile OTP') },
              ]}
            />
          </View>

          <AuthButton
            title={isBusy ? t('Sending reset OTP...') : t('Send Reset OTP')}
            fullWidth
            isLoading={isBusy}
            onPress={handleForgotRequest}
          />

          <View style={styles.footerRow}>
            <Text
              style={[
                styles.footerText,
                { fontSize: bodyFontSize, color: tokens.isDark ? '#a1a1aa' : '#71717a' },
              ]}
            >
              {t('Remembered your password?')}{' '}
              <Text
                onPress={async () => {
                  dismissAuthToasts();
                  await signIn?.reset?.();
                  onSwitchToLogin?.();
                }}
                style={[
                  styles.footerLinkStrong,
                  { color: tokens.isDark ? '#f4f4f5' : '#18181b' },
                ]}
              >
                {t('Back to Sign in')}
              </Text>
            </Text>
          </View>
        </View>
      )}

      {step === 'verify' && (
        <View style={{ gap: 14 }}>
          <View style={styles.centeredHeader}>
            <Text
              style={[
                styles.centeredTitle,
                { color: tokens.isDark ? '#f4f4f5' : '#18181b' },
              ]}
            >
              {t('Set new password')}
            </Text>
            <Text
              style={[
                styles.centeredSub,
                { color: tokens.isDark ? '#a1a1aa' : '#71717a' },
              ]}
            >
              {t('Enter the 6-digit code and choose a new password')}
            </Text>
          </View>

          <AuthDestinationBar
            icon={
              forgotProvider === 'local' && resetSession?.reset?.channel === 'mobile'
                ? 'smartphone'
                : 'mail'
            }
            value={
              forgotProvider === 'local' && resetSession?.reset?.maskedDestination
                ? resetSession.reset.maskedDestination
                : identifier
            }
            secondaryActionLabel={
              forgotProvider === 'local' &&
              resetSession?.reset?.hasEmail &&
              resetSession?.reset?.hasPhone
                ? resetSession.reset?.channel === 'email'
                  ? 'Use Mobile'
                  : 'Use Email'
                : ''
            }
            secondaryDisabled={cooldown > 0 || resending}
            onSecondaryAction={() =>
              handleResendForgotOtp(
                resetSession?.reset?.channel === 'email' ? 'mobile' : 'email'
              )
            }
            actionLabel="Change"
            onAction={async () => {
              dismissAuthToasts();
              await signIn?.reset?.();
              setResetSession(null);
              setStep('request');
            }}
          />

          <AuthOtpInput
            autoFocus
            label="6-digit Reset OTP"
            value={otpCode}
            onChangeText={setOtpCode}
            disabled={isBusy}
          />

          <AuthInput
            label={t('New password (Min {{min}} chars)', { min: forgotProvider === 'clerk' ? 8 : 5 })}
            isRequired
            value={newPassword}
            onChangeText={setNewPassword}
            placeholder="Enter new password"
            showPassword={showPassword}
            onTogglePassword={() => setShowPassword((prev) => !prev)}
          />

          <AuthInput
            label="Confirm new password"
            isRequired
            secureTextEntry={!showPassword}
            value={confirmNewPassword}
            onChangeText={setConfirmNewPassword}
            placeholder="Re-enter new password"
            returnKeyType="done"
            onSubmitEditing={handleForgotResetSubmit}
          />

          <AuthButton
            title={isBusy ? t('Updating password...') : t('Reset Password')}
            fullWidth
            isLoading={isBusy}
            startIcon="shield"
            onPress={handleForgotResetSubmit}
          />

          <OtpResendRow
            cooldown={cooldown}
            resending={resending}
            onResend={() => handleResendForgotOtp()}
          />
        </View>
      )}
    </View>
  );
}

export default function ForgotPasswordView({
  clerkEnabled = false,
  clerkPendingInfo = null,
  onCheckClerkApproval,
  onClerkSignOut,
  onSwitchToLogin,
  onResetSuccess,
}: {
  clerkEnabled?: boolean;
  clerkPendingInfo?: ClerkPendingInfo | null;
  onCheckClerkApproval?: () => Promise<void>;
  onClerkSignOut?: () => Promise<void>;
  onSwitchToLogin?: () => void;
  onResetSuccess?: (info: { identifier: string; message: string }) => void;
}) {
  return (
    <AuthScreenShell
      subtitle="Account recovery & password reset"
      clerkPendingInfo={clerkPendingInfo}
      onCheckClerkApproval={onCheckClerkApproval}
      onClerkSignOut={onClerkSignOut}
      onSwitchToLogin={onSwitchToLogin}
    >
      {clerkEnabled ? (
        <ClerkForgotPasswordWrapper
          clerkEnabled={true}
          onClerkSignOut={onClerkSignOut}
          onCheckClerkApproval={onCheckClerkApproval}
          onSwitchToLogin={onSwitchToLogin}
          onResetSuccess={onResetSuccess}
        />
      ) : (
        <ForgotPasswordForm
          clerkBridge={null}
          clerkEnabled={false}
          onClerkSignOut={onClerkSignOut}
          onCheckClerkApproval={onCheckClerkApproval}
          onSwitchToLogin={onSwitchToLogin}
          onResetSuccess={onResetSuccess}
        />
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
  channelLabel: {
    fontWeight: '500',
    marginBottom: 6,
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
});
