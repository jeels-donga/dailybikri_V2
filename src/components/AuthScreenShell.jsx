import React, { useState, useEffect } from 'react';
import { toast } from 'react-toastify';
import {
  LuCircleCheck,
  LuShieldCheck,
  LuArrowLeft,
  LuRefreshCw,
  LuClock,
  LuCircleX,
  LuMail,
  LuPencil
} from 'react-icons/lu';
import {
  getClerkErrorMessage,
  finalizeClerkSignInIfComplete,
  sendClerkSecondFactorChallenge
} from '../utils/authClient';
import AppButton from './common/AppButton';
import OtpCodeInput from './common/OtpCodeInput';
import LanguageSwitcher from './common/LanguageSwitcher';
import { useTranslation } from '../context/LanguageContext';

const AUTH_ERROR_TOAST_ID = 'auth-status-error';
const AUTH_SUCCESS_TOAST_ID = 'auth-status-success';

/**
 * Show an auth feedback notification via react-toastify, updating any active toast in-place.
 */
export function showAuthToast(type, message) {
  if (!message) return;
  const isError = type === 'error';
  const toastId = isError ? AUTH_ERROR_TOAST_ID : AUTH_SUCCESS_TOAST_ID;
  const oppositeId = isError ? AUTH_SUCCESS_TOAST_ID : AUTH_ERROR_TOAST_ID;

  toast.dismiss(oppositeId);

  if (toast.isActive(toastId)) {
    toast.update(toastId, {
      render: message,
      type: isError ? 'error' : 'success',
      autoClose: 5000
    });
  } else if (isError) {
    toast.error(message, { toastId, autoClose: 5000 });
  } else {
    toast.success(message, { toastId, autoClose: 5000 });
  }
}

export function dismissAuthToasts() {
  toast.dismiss(AUTH_ERROR_TOAST_ID);
  toast.dismiss(AUTH_SUCCESS_TOAST_ID);
}

/**
 * Compact surface card displaying the OTP recipient address with inline edit/switch actions.
 */
export function AuthDestinationBar({
  icon: Icon = LuMail,
  value,
  actionLabel = 'Change',
  onAction,
  secondaryActionLabel = '',
  onSecondaryAction,
  secondaryDisabled = false
}) {
  const { t } = useTranslation();
  return (
    <div className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 flex items-center justify-between gap-2">
      <div className="flex items-center gap-2 min-w-0">
        {Icon && <Icon className="w-[18px] h-[18px] text-gray-400 shrink-0" />}
        <span className="font-mono text-[12px] lg:text-[13px] text-gray-800 truncate">
          {value}
        </span>
      </div>
      <div className="flex items-center gap-2.5 shrink-0">
        {secondaryActionLabel && (
          <button
            type="button"
            disabled={secondaryDisabled}
            onClick={onSecondaryAction}
            className="text-[12px] font-medium text-gray-600 hover:text-gray-900 disabled:text-gray-400 cursor-pointer disabled:cursor-not-allowed"
          >
            {t(secondaryActionLabel)}
          </button>
        )}
        {actionLabel && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="inline-flex items-center gap-1 text-[12px] font-medium theme-text hover:underline cursor-pointer"
          >
            <LuPencil className="w-[18px] h-[18px]" />
            <span>{t(actionLabel)}</span>
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Centered resend countdown / trigger row shared across OTP verification screens.
 */
export function OtpResendRow({ cooldown = 0, resending = false, onResend }) {
  const { t } = useTranslation();
  return (
    <p className="text-center text-[12px] lg:text-[14px] 2xl:text-[16px] text-gray-500">
      {t("Didn't receive the code?")}{' '}
      {cooldown > 0 ? (
        <span className="font-mono text-gray-600 tabular-nums">
          {t('Resend in {{seconds}}s', { seconds: cooldown })}
        </span>
      ) : (
        <button
          type="button"
          onClick={onResend}
          disabled={resending}
          className="inline-flex items-center gap-1 text-gray-900 font-medium hover:underline disabled:text-gray-400 cursor-pointer disabled:cursor-not-allowed"
        >
          <LuRefreshCw className={`w-[18px] h-[18px] ${resending ? 'animate-spin' : ''}`} />
          <span>{resending ? t('Sending...') : t('Resend OTP')}</span>
        </button>
      )}
    </p>
  );
}

/**
 * Shared 6-digit Clerk OTP verification form used for Email OTP sign-in and 2FA / client-trust challenges.
 */
export function ClerkSignInOtpForm({
  signIn,
  clerkReady,
  clerkFetching = false,
  identifier,
  challenge,
  onChallengeChange,
  onCheckClerkApproval,
  onBack
}) {
  const { t } = useTranslation();
  const [otpCode, setOtpCode] = useState('');
  const [cooldown, setCooldown] = useState(challenge?.cooldown || 0);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);

  const otpTargetKind = challenge?.targetKind || 'first';
  const secondFactorStrategy = challenge?.strategy || 'email_code';
  const isBusy = loading || clerkFetching;
  const setError = (msg) => showAuthToast('error', msg);
  const setSuccessMsg = (msg) => showAuthToast('success', msg);

  useEffect(() => {
    setOtpCode('');
    setCooldown(challenge?.cooldown || 0);
  }, [challenge?.targetKind, challenge?.strategy, challenge?.cooldown]);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleVerify = async (e) => {
    e.preventDefault();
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
        setError(t(getClerkErrorMessage(verifyRes.error, 'Invalid or expired verification code.')));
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
        const nextChallenge = await sendClerkSecondFactorChallenge({ signIn, setError });
        if (nextChallenge) {
          onChallengeChange?.(nextChallenge);
          setSuccessMsg(t(nextChallenge.message));
        }
        return;
      }

      setError(t('Could not complete sign in. Please verify the code and try again.'));
    } catch (err) {
      setError(t(getClerkErrorMessage(err, 'Invalid or expired verification code.')));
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
        setError(t(getClerkErrorMessage(res.error, 'Could not resend code right now.')));
        return;
      }
      setCooldown(30);
      setSuccessMsg(t('A new 6-digit OTP has been sent.'));
    } catch (err) {
      setError(t(getClerkErrorMessage(err, 'Could not resend code right now.')));
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleVerify} className="space-y-4">
        <div className="text-center space-y-1">
          <h2 className="text-[15px] lg:text-[17px] font-semibold text-gray-900">
            {secondFactorStrategy === 'totp' ? t('Two-factor authentication') : t('Verify sign-in code')}
          </h2>
          <p className="text-[12px] text-gray-500">
            {secondFactorStrategy === 'totp'
              ? t('Enter the 6-digit code from your authenticator app')
              : t('Enter the 6-digit code sent to your account')}
          </p>
        </div>

        <AuthDestinationBar
          value={identifier}
          actionLabel="Change"
          onAction={async () => {
            dismissAuthToasts();
            await signIn?.reset?.();
            onBack?.();
          }}
        />

        <OtpCodeInput
          autoFocus
          value={otpCode}
          onChange={setOtpCode}
          disabled={isBusy}
          ariaLabel={t('Sign-in verification code')}
        />

        <AppButton
          type="submit"
          fullWidth
          isLoading={isBusy}
          startContent={<LuShieldCheck className="w-[18px] h-[18px]" />}
        >
          {isBusy ? t('Verifying...') : t('Verify & Sign in')}
        </AppButton>

        {secondFactorStrategy !== 'totp' && (
          <OtpResendRow
            cooldown={cooldown}
            resending={resending}
            onResend={handleResend}
          />
        )}
      </form>
    </div>
  );
}

/**
 * Shared public auth page wrapper (DailyBikri branding and Super Admin approval state).
 */
export default function AuthScreenShell({
  subtitle = 'Retail register & counter login',
  clerkPendingInfo = null,
  localPendingInfo = null,
  onClearLocalPending,
  onCheckClerkApproval,
  onClerkSignOut,
  onSwitchToLogin,
  children
}) {
  const { t } = useTranslation();
  const [checkingApproval, setCheckingApproval] = useState(false);

  const activePendingInfo = clerkPendingInfo || localPendingInfo;
  const isRejectedView = activePendingInfo?.status === 'rejected';
  const isApprovalPendingView = Boolean(activePendingInfo);

  const handleCheckApprovalClick = async () => {
    if (!onCheckClerkApproval) return;
    setCheckingApproval(true);
    try {
      await onCheckClerkApproval();
    } finally {
      setCheckingApproval(false);
    }
  };

  return (
    <div className="min-h-dvh  flex flex-col justify-center items-center px-[12px] py-4">
      <div className="w-full min-w-[296px] max-w-[351px]">
        <div className="flex justify-center mb-4">
          <LanguageSwitcher variant="segmented" />
        </div>

        {/* Logo & Heading (always show DailyBikri branding when logged out) */}
        <div className="text-center mb-[12px]">
          <img
            src="/dailybikri-logo.svg"
            alt="DailyBikri"
            width={187}
            height={56}
            className="h-14 w-auto mx-auto object-contain"
            decoding="async"
            fetchpriority="high"
          />
          <p className="text-[12px] lg:text-[14px] 2xl:text-[16px] text-gray-500">{t(subtitle)}</p>
        </div>

        {/* Auth Box */}
        <div className=" rounded-[20px]">
          {/* Pending / Rejected Super Admin Approval View */}
          {isApprovalPendingView ? (
            <div className="space-y-4">
              <div
                className={`p-4 rounded-xl space-y-2.5 border ${isRejectedView
                  ? 'bg-rose-50/80 border-rose-200 text-rose-950'
                  : 'bg-amber-50/80 border-amber-200 text-amber-950'
                  }`}
              >
                <div className="flex items-start gap-2.5">
                  <div
                    className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${isRejectedView
                      ? 'bg-rose-100 border-rose-200 text-rose-700'
                      : 'bg-amber-100 border-amber-200 text-amber-700'
                      }`}
                  >
                    {isRejectedView ? <LuCircleX className="w-[18px] h-[18px]" /> : <LuClock className="w-[18px] h-[18px]" />}
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold">
                      {isRejectedView ? t('Admin Registration Rejected') : t('Super Admin Approval Pending')}
                    </h2>
                    <p
                      className={`text-xs mt-1 leading-relaxed ${isRejectedView ? 'text-rose-800' : 'text-amber-800'
                        }`}
                    >
                      {t(activePendingInfo.message)}
                    </p>
                  </div>
                </div>

                {(activePendingInfo.username || activePendingInfo.email) && (
                  <div
                    className={`pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] ${isRejectedView ? 'border-rose-200/70 text-rose-900' : 'border-amber-200/70 text-amber-900'
                      }`}
                  >
                    <div className="flex flex-col gap-0.5">
                      {activePendingInfo.username && (
                        <span>
                          {t('Account')}: <b className="font-mono">@{activePendingInfo.username}</b>
                        </span>
                      )}
                      {activePendingInfo.email && (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium break-all">
                          <LuCircleCheck className="w-[18px] h-[18px] shrink-0" />
                          {activePendingInfo.email} ({t('Verified')})
                        </span>
                      )}
                    </div>
                    {!isRejectedView && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-amber-200 font-medium text-amber-800">
                        <LuShieldCheck className="w-[18px] h-[18px]" />
                        {t('Awaiting Super Admin')}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2">
                {clerkPendingInfo && !isRejectedView && onCheckClerkApproval && (
                  <AppButton
                    fullWidth
                    isLoading={checkingApproval}
                    startContent={<LuRefreshCw className="w-[18px] h-[18px]" />}
                    onClick={handleCheckApprovalClick}
                  >
                    {checkingApproval ? t('Checking approval...') : t('Check Approval Status')}
                  </AppButton>
                )}

                <AppButton
                  variant="bordered"
                  fullWidth
                  startContent={<LuArrowLeft className="w-[18px] h-[18px]" />}
                  onClick={async () => {
                    if (clerkPendingInfo && onClerkSignOut) {
                      await onClerkSignOut();
                    }
                    onClearLocalPending?.();
                    onSwitchToLogin?.();
                  }}
                >
                  {clerkPendingInfo ? t('Sign out & Switch Account') : t('Back to Sign In')}
                </AppButton>
              </div>
            </div>
          ) : (
            children
          )}
        </div>
      </div>
    </div>
  );
}
