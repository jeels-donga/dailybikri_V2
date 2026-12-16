import React, { useState, useEffect } from 'react';
import { useSignUp } from '@clerk/react';
import {
  LuUserPlus,
  LuCircleAlert,
  LuShieldCheck,
  LuArrowLeft,
  LuMail
} from 'react-icons/lu';
import AuthScreenShell, {
  AuthDestinationBar,
  OtpResendRow,
  dismissAuthToasts,
  showAuthToast
} from './AuthScreenShell';
import AppInput from './common/AppInput';
import AppButton from './common/AppButton';
import OtpCodeInput from './common/OtpCodeInput';
import { useTranslation } from '../context/LanguageContext';
import {
  getClerkErrorMessage,
  getClerkErrorCode,
  getClerkErrorParam,
  splitFullName,
  parseJsonResponse
} from '../utils/authClient';
import useUsernameAvailability from '../utils/useUsernameAvailability';
import { apiClient } from '../utils/apiClient';

function ClerkSignUpForm({ onSwitchToLogin }) {
  const { t } = useTranslation();
  const { signUp, fetchStatus } = useSignUp();

  const [step, setStep] = useState('details'); // 'details' | 'verify-email'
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

  const isReady = Boolean(signUp);
  const isBusy = loading || fetchStatus === 'fetching';
  const setError = (msg) => showAuthToast('error', msg);
  const setSuccessMsg = (msg) => showAuthToast('success', msg);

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

  const [usernameStatus, setUsernameStatus] = useUsernameAvailability({
    username,
    enabled: needsUsernameField && step === 'details',
    t,
    minLength: 3
  });

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleSignupSubmit = async (e) => {
    e.preventDefault();
    if (!isReady) return;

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
      setError(t(usernameStatus.message || 'Username is already taken. Username must be unique.'));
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
        const checkRes = await apiClient.get(
          `/api/auth/check-username?username=${encodeURIComponent(cleanUsername)}`
        );
        const checkData = await parseJsonResponse(checkRes);
        if (checkRes.ok && checkData.success && !checkData.available) {
          setUsernameStatus({
            checking: false,
            available: false,
            message: t(checkData.message || 'Username is already taken. Username must be unique.')
          });
          setError(t(checkData.message || 'Username is already taken. Username must be unique.'));
          return;
        }
      }

      // If email was already verified in a prior step and only username was missing
      if (signUp.id && signUp.missingFields?.includes('username') && !signUp.unverifiedFields?.includes('email_address')) {
        const { error: updErr } = await signUp.update({ username: cleanUsername });
        if (updErr) {
          setError(t(getClerkErrorMessage(updErr, 'Could not update username.')));
          return;
        }
        if (signUp.status === 'complete') {
          const { error: finErr } = await signUp.finalize();
          if (finErr) {
            setError(t(getClerkErrorMessage(finErr, 'Could not complete registration.')));
          }
          return;
        }
      }

      const { firstName, lastName } = splitFullName(cleanName);
      let activeParams = {
        emailAddress: cleanEmail,
        ...(firstName ? { firstName } : {}),
        ...(lastName ? { lastName } : {}),
        ...(needsUsernameField && cleanUsername ? { username: cleanUsername } : {})
      };
      let usePassword = needsPasswordField;

      let submitRes;
      for (let attempt = 0; attempt < 4; attempt++) {
        submitRes = usePassword
          ? await signUp.password({ ...activeParams, password })
          : await signUp.create(activeParams);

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
        } else if ((param === 'first_name' || param === 'last_name') && ('firstName' in activeParams || 'lastName' in activeParams)) {
          const { firstName: _f, lastName: _l, ...rest } = activeParams;
          activeParams = rest;
        } else {
          break;
        }
      }

      if (submitRes?.error) {
        setError(t(getClerkErrorMessage(submitRes.error, 'Could not start registration. Please check your details.')));
        return;
      }

      if (signUp.status === 'complete') {
        dismissAuthToasts();
        const { error: finErr } = await signUp.finalize();
        if (finErr) {
          setError(t(getClerkErrorMessage(finErr, 'Could not activate Clerk session.')));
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
        setError(t(getClerkErrorMessage(sendErr, 'Could not send Email OTP. Please check your email and try again.')));
        return;
      }

      setOtpCode('');
      setCooldown(30);
      setStep('verify-email');
      setSuccessMsg(t('Verification OTP sent to {{email}}.', { email: cleanEmail }));
    } catch (err) {
      setError(t(getClerkErrorMessage(err, 'Could not start registration. Please check your details.')));
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyEmailOtp = async (e) => {
    e.preventDefault();
    if (!isReady) return;

    const cleanCode = otpCode.trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      setError(t('Please enter the 6-digit Email OTP.'));
      return;
    }

    setLoading(true);
    try {
      const { error: verifyErr } = await signUp.verifications.verifyEmailCode({
        code: cleanCode
      });
      if (verifyErr) {
        setError(t(getClerkErrorMessage(verifyErr, 'Invalid or expired Email OTP.')));
        return;
      }

      if (signUp.status === 'complete') {
        dismissAuthToasts();
        const { error: finErr } = await signUp.finalize();
        if (finErr) {
          setError(t(getClerkErrorMessage(finErr, 'Could not activate Clerk session.')));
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
      setError(t(getClerkErrorMessage(err, 'Invalid or expired Email OTP.')));
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (!isReady || cooldown > 0) return;
    setResending(true);
    try {
      const { error: sendErr } = await signUp.verifications.sendEmailCode();
      if (sendErr) {
        setError(t(getClerkErrorMessage(sendErr, 'Could not resend OTP right now.')));
        return;
      }
      setCooldown(30);
      setSuccessMsg(t('A new 6-digit OTP has been sent to {{email}}.', { email: email.trim().toLowerCase() }));
    } catch (err) {
      setError(t(getClerkErrorMessage(err, 'Could not resend OTP right now.')));
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="space-y-[12px]">
      {step === 'details' && (
        <form onSubmit={handleSignupSubmit} className="space-y-[12px]">
          <AppInput
            type="text"
            label="Full name"
            isRequired
            autoFocus
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="e.g. Rahul Sharma"
          />

          <AppInput
            type="email"
            label="Email address"
            autoComplete="email"
            isRequired
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
          />

          {needsUsernameField && (
            <AppInput
              type="text"
              label="Username"
              autoComplete="username"
              isRequired
              value={username}
              onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s+/g, ''))}
              placeholder="e.g. rahul_store"
              isInvalid={usernameStatus.available === false}
              errorMessage={usernameStatus.available === false ? usernameStatus.message : undefined}
              description={
                usernameStatus.available !== false
                  ? (usernameStatus.message || 'Must be unique (min 3 characters, no spaces).')
                  : undefined
              }
              classNames={{
                input: 'font-mono',
                description: usernameStatus.checking
                  ? 'text-gray-400 font-medium'
                  : usernameStatus.available
                    ? 'text-emerald-600 font-medium'
                    : 'text-gray-400'
              }}
            />
          )}

          {needsPasswordField && (
            <div className="space-y-[12px]">
              <AppInput
                type="password"
                label="Password (Min 8)"
                autoComplete="new-password"
                isRequired
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                showPassword={showPassword}
                onTogglePassword={() => setShowPassword((prev) => !prev)}
              />

              <AppInput
                type={showPassword ? 'text' : 'password'}
                label="Confirm password"
                autoComplete="new-password"
                isRequired
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
              />
            </div>
          )}

          {/* Mount container for Clerk bot protection if enabled on the Clerk instance */}
          <div id="clerk-captcha" />

          <AppButton
            type="submit"
            fullWidth
            isDisabled={!isReady}
            isLoading={isBusy}
            // startContent={<UserPlus className="w-4 h-4" />}
            className=""
          >
            {isBusy ? t('Sending Email OTP...') : t('Send Email OTP & Register')}
          </AppButton>
        </form>
      )}

      {step === 'verify-email' && (
        <form onSubmit={handleVerifyEmailOtp} className="space-y-4">
          <div className="text-center space-y-1">
            <h2 className="text-[15px] lg:text-[17px] font-semibold text-gray-900">
              {t('Verify your email')}
            </h2>
            <p className="text-[12px] text-gray-500">
              {t('Enter the 6-digit code sent to your inbox')}
            </p>
          </div>

          <AuthDestinationBar
            icon={LuMail}
            value={email.trim().toLowerCase()}
            actionLabel="Edit"
            onAction={async () => {
              dismissAuthToasts();
              await signUp?.reset();
              setStep('details');
            }}
          />

          <OtpCodeInput
            autoFocus
            value={otpCode}
            onChange={setOtpCode}
            disabled={isBusy}
            ariaLabel={t('Email verification code')}
          />

          <AppButton
            type="submit"
            fullWidth
            isLoading={isBusy}
            startContent={<LuShieldCheck className="w-[18px] h-[18px]" />}
          >
            {isBusy ? t('Verifying Email OTP...') : t('Verify Email & Submit')}
          </AppButton>

          <OtpResendRow
            cooldown={cooldown}
            resending={resending}
            onResend={handleResendOtp}
          />
        </form>
      )}

      <p className="pt-1 text-center text-[12px] lg:text-[14px] 2xl:text-[16px] text-gray-500">
        {t('Already registered?')}{' '}
        <button
          type="button"
          onClick={async () => {
            dismissAuthToasts();
            if (step === 'verify-email') {
              await signUp?.reset?.();
            }
            onSwitchToLogin?.();
          }}
          className="text-gray-900 font-medium hover:underline cursor-pointer"
        >
          {t('Sign in')}
        </button>
      </p>
    </div>
  );
}

export default function RegisterScreen({
  clerkEnabled = false,
  clerkPendingInfo = null,
  onCheckClerkApproval,
  onClerkSignOut,
  onSwitchToLogin
}) {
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
        <div className="space-y-3">
          <div className="p-3.5 bg-amber-50/80 border border-amber-200 rounded-xl text-xs text-amber-950 space-y-1.5">
            <p className="font-semibold flex items-center gap-1.5">
              <LuCircleAlert className="w-[18px] h-[18px] text-amber-600 shrink-0" />
              {t('Clerk keys required for registration')}
            </p>
            <p className="text-[11px] text-amber-800 leading-relaxed">
              {t('Configure Clerk API keys in .env to enable Admin self-registration with Email OTP.')}
            </p>
          </div>
          <AppButton
            fullWidth
            startContent={<LuArrowLeft className="w-[18px] h-[18px]" />}
            onClick={onSwitchToLogin}
          >
            {t('Back to Sign in')}
          </AppButton>
        </div>
      )}
    </AuthScreenShell>
  );
}
