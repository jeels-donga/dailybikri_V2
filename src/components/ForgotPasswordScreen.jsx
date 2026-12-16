import React, { useState, useEffect } from 'react';
import { useSignIn, useClerk } from '@clerk/react';
import {
  LuShieldCheck,
  LuMail,
  LuSmartphone
} from 'react-icons/lu';
import AuthScreenShell, {
  AuthDestinationBar,
  ClerkSignInOtpForm,
  OtpResendRow,
  dismissAuthToasts,
  showAuthToast
} from './AuthScreenShell';
import AppInput from './common/AppInput';
import AppButton from './common/AppButton';
import ModeSwitchTabs from './common/ModeSwitchTabs';
import OtpCodeInput from './common/OtpCodeInput';
import { useTranslation } from '../context/LanguageContext';
import {
  getClerkErrorMessage,
  parseJsonResponse,
  runClerkWithSessionRecovery,
  finalizeClerkSignInIfComplete,
  sendClerkSecondFactorChallenge
} from '../utils/authClient';
import { apiClient } from '../utils/apiClient';

function ClerkForgotPasswordWrapper(props) {
  const { signIn, fetchStatus } = useSignIn();
  const { signOut } = useClerk();

  return (
    <ForgotPasswordForm
      {...props}
      clerkBridge={{
        ready: Boolean(signIn),
        fetching: fetchStatus === 'fetching',
        signIn,
        signOut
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
  onResetSuccess
}) {
  const { t } = useTranslation();
  const [step, setStep] = useState('request'); // 'request' | 'verify' | 'mfa-otp'
  const [identifier, setIdentifier] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [forgotProvider, setForgotProvider] = useState('local'); // 'local' | 'clerk'
  const [resetChannel, setResetChannel] = useState('auto'); // 'auto' | 'email' | 'mobile'
  const [resetSession, setResetSession] = useState(null);
  const [otpChallenge, setOtpChallenge] = useState({
    targetKind: 'second',
    strategy: 'email_code',
    cooldown: 30
  });

  const [cooldown, setCooldown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);

  const clerkReady = Boolean(clerkEnabled && clerkBridge?.ready && clerkBridge?.signIn);
  const signIn = clerkBridge?.signIn || null;
  const isBusy = loading || Boolean(clerkBridge?.fetching);
  const setError = (msg) => showAuthToast('error', msg);
  const setSuccessMsg = (msg) => showAuthToast('success', msg);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleForgotRequest = async (e) => {
    e.preventDefault();

    const cleanId = identifier.trim();
    if (!cleanId) {
      setError(t('Please enter your username, email, or mobile number.'));
      return;
    }

    setLoading(true);
    try {
      const res = await apiClient.post('/api/auth/forgot-password', {
        identifier: cleanId,
        channel: resetChannel
      });
      const data = await parseJsonResponse(res);

      if (res.ok && data.success) {
        setForgotProvider('local');
        setResetSession({
          resetToken: data.resetToken,
          reset: data.reset
        });
        setOtpCode('');
        setNewPassword('');
        setConfirmNewPassword('');
        setCooldown(data.reset?.resendCooldownSeconds || 30);
        setStep('verify');
        setSuccessMsg(t(data.message || 'Reset OTP sent.'));
        return;
      }

      if (res.status === 403) {
        setError(t(data.message || 'Password reset is unavailable for this account.'));
        return;
      }

      const shouldTryClerk = data.authProvider === 'clerk' || res.status === 404;
      if (!shouldTryClerk || !clerkReady) {
        setError(t(data.message || 'Unable to initiate password reset.'));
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
        action: () => signIn.create({ identifier: cleanId })
      });
      if (createErr) {
        setError(t(getClerkErrorMessage(createErr, 'No account found matching those details.')));
        return;
      }

      const { error: sendErr } = await signIn.resetPasswordEmailCode.sendCode();
      if (sendErr) {
        setError(t(getClerkErrorMessage(sendErr, 'Could not send password reset email.')));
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
      setError(t(getClerkErrorMessage(err, 'Could not send password reset OTP.')));
    } finally {
      setLoading(false);
    }
  };

  const handleResendForgotOtp = async (overrideChannel) => {
    if (forgotProvider === 'local') {
      if (!resetSession?.resetToken) return;
      setResending(true);
      try {
        const res = await apiClient.post('/api/auth/forgot-password/resend', {
          resetToken: resetSession.resetToken,
          ...(overrideChannel ? { channel: overrideChannel } : {})
        });
        const data = await parseJsonResponse(res);
        if (res.status === 429 && data.retryAfterSeconds) {
          setCooldown(data.retryAfterSeconds);
        }
        if (!res.ok || !data.success) {
          throw new Error(data.message || 'Could not resend reset OTP.');
        }

        setOtpCode('');
        setResetSession({
          resetToken: resetSession.resetToken,
          reset: data.reset
        });
        setCooldown(data.reset?.resendCooldownSeconds || 30);
        setSuccessMsg(t(data.message || 'New reset OTP sent.'));
      } catch (err) {
        setError(t(err.message || 'Failed to resend reset OTP.'));
      } finally {
        setResending(false);
      }
      return;
    }

    if (!clerkReady || cooldown > 0) return;
    setResending(true);
    try {
      const { error: sendErr } = await signIn.resetPasswordEmailCode.sendCode();
      if (sendErr) {
        setError(t(getClerkErrorMessage(sendErr, 'Could not resend reset OTP.')));
        return;
      }
      setCooldown(30);
      setSuccessMsg(t('A new password reset OTP has been sent to your email.'));
    } catch (err) {
      setError(t(getClerkErrorMessage(err, 'Could not resend reset OTP.')));
    } finally {
      setResending(false);
    }
  };

  const handleForgotResetSubmit = async (e) => {
    e.preventDefault();

    const cleanOtp = otpCode.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError(t('Please enter the 6-digit reset OTP.'));
      return;
    }

    const minLen = forgotProvider === 'clerk' ? 8 : 6;
    if (newPassword.length < minLen) {
      setError(t('New password must be at least {{count}} characters long.', { count: minLen }));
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
        const res = await apiClient.post('/api/auth/reset-password', {
          resetToken: resetSession.resetToken,
          otp: cleanOtp,
          newPassword
        });
        const data = await parseJsonResponse(res);
        if (!res.ok || !data.success) {
          throw new Error(data.message || 'Could not reset password.');
        }

        const resolvedIdentifier = data.username || identifier.trim();
        setResetSession(null);
        setOtpCode('');
        setNewPassword('');
        setConfirmNewPassword('');
        onResetSuccess?.({
          identifier: resolvedIdentifier,
          message: t(data.message || 'Password reset successfully! Please sign in.')
        });
        return;
      }

      if (!clerkReady) return;
      const { error: codeErr } = await signIn.resetPasswordEmailCode.verifyCode({
        code: cleanOtp
      });
      if (codeErr) {
        setError(t(getClerkErrorMessage(codeErr, 'Invalid or expired reset OTP.')));
        return;
      }

      const { error: pwErr } = await signIn.resetPasswordEmailCode.submitPassword({
        password: newPassword
      });
      if (pwErr) {
        setError(t(getClerkErrorMessage(pwErr, 'Could not update password.')));
        return;
      }

      if (
        await finalizeClerkSignInIfComplete({
          signIn,
          setError,
          forceSync: true,
          onCheckClerkApproval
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
          setSuccessMsg(t(challenge.message));
        }
        return;
      }

      setOtpCode('');
      setNewPassword('');
      setConfirmNewPassword('');
      onResetSuccess?.({
        identifier: identifier.trim(),
        message: t('Password updated! Please sign in with your new password.')
      });
    } catch (err) {
      setError(t(getClerkErrorMessage(err, 'Could not reset password. Please check the OTP and try again.')));
    } finally {
      setLoading(false);
    }
  };

  if (step === 'mfa-otp') {
    return (
      <ClerkSignInOtpForm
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
    <div className="space-y-[12px]">
      {step === 'request' && (
        <form onSubmit={handleForgotRequest} className="space-y-[12px]">
          <AppInput
            type="text"
            label="Username, email, or mobile"
            required
            autoFocus
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="Username, email, or mobile number"
          />

          <div>
            <label className="block text-[12px] lg:text-[14px] 2xl:text-[16px] font-medium text-gray-700 mb-1.5">
              {t('Send OTP via')}
            </label>
            <ModeSwitchTabs
              activeId={resetChannel}
              onChange={setResetChannel}
              tabs={[
                { id: 'auto', label: t('Auto') },
                { id: 'email', label: t('Email OTP') },
                { id: 'mobile', label: t('Mobile OTP') }
              ]}
            />
          </div>

          <AppButton
            type="submit"
            fullWidth
            isLoading={isBusy}
          >
            {isBusy ? t('Sending reset OTP...') : t('Send Reset OTP')}
          </AppButton>

          <p className="text-[12px] lg:text-[14px] 2xl:text-[16px] text-center text-gray-500 pt-1">
            {t('Remembered your password?')}{' '}
            <button
              type="button"
              onClick={async () => {
                dismissAuthToasts();
                await signIn?.reset?.();
                onSwitchToLogin?.();
              }}
              className="text-gray-900 font-medium hover:underline cursor-pointer"
            >
              {t('Back to Sign in')}
            </button>
          </p>
        </form>
      )}

      {step === 'verify' && (
        <form onSubmit={handleForgotResetSubmit} className="space-y-3.5">
          <div className="text-center space-y-1">
            <h2 className="text-[15px] lg:text-[17px] font-semibold text-gray-900">
              {t('Set new password')}
            </h2>
            <p className="text-[12px] text-gray-500">
              {t('Enter the 6-digit code and choose a new password')}
            </p>
          </div>

          <AuthDestinationBar
            icon={
              forgotProvider === 'local' && resetSession?.reset?.channel === 'mobile'
                ? LuSmartphone
                : LuMail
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
                ? (resetSession.reset?.channel === 'email' ? t('Use Mobile') : t('Use Email'))
                : ''
            }
            secondaryDisabled={cooldown > 0 || resending}
            onSecondaryAction={() =>
              handleResendForgotOtp(resetSession?.reset?.channel === 'email' ? 'mobile' : 'email')
            }
            actionLabel="Change"
            onAction={async () => {
              dismissAuthToasts();
              await signIn?.reset?.();
              setResetSession(null);
              setStep('request');
            }}
          />

          <OtpCodeInput
            autoFocus
            label={t('6-digit Reset OTP')}
            value={otpCode}
            onChange={setOtpCode}
            disabled={isBusy}
            ariaLabel={t('Password reset OTP')}
          />

          <AppInput
            type="password"
            label={t('New password (Min {{count}} chars)', { count: forgotProvider === 'clerk' ? 8 : 5 })}
            isRequired
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="Enter new password"
            showPassword={showPassword}
            onTogglePassword={() => setShowPassword((prev) => !prev)}
          />

          <AppInput
            type={showPassword ? 'text' : 'password'}
            label="Confirm new password"
            isRequired
            value={confirmNewPassword}
            onChange={(e) => setConfirmNewPassword(e.target.value)}
            placeholder="Re-enter new password"
          />

          <AppButton
            type="submit"
            fullWidth
            isLoading={isBusy}
            startContent={<LuShieldCheck className="w-[18px] h-[18px]" />}
          >
            {isBusy ? t('Updating password...') : t('Reset Password')}
          </AppButton>

          <OtpResendRow
            cooldown={cooldown}
            resending={resending}
            onResend={() => handleResendForgotOtp()}
          />
        </form>
      )}
    </div>
  );
}

export default function ForgotPasswordScreen({
  clerkEnabled = false,
  clerkPendingInfo = null,
  onCheckClerkApproval,
  onClerkSignOut,
  onSwitchToLogin,
  onResetSuccess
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
