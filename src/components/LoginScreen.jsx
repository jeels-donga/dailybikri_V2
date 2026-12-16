import React, { useState, useEffect } from 'react';
import { useSignIn, useClerk } from '@clerk/react';
import {
  LuLogIn
} from 'react-icons/lu';
import AuthScreenShell, {
  ClerkSignInOtpForm,
  dismissAuthToasts,
  showAuthToast
} from './AuthScreenShell';
import AppInput from './common/AppInput';
import AppButton from './common/AppButton';
import { useTranslation } from '../context/LanguageContext';
import {
  getClerkErrorMessage,
  parseJsonResponse,
  runClerkWithSessionRecovery,
  finalizeClerkSignInIfComplete,
  sendClerkSecondFactorChallenge
} from '../utils/authClient';
import { apiClient } from '../utils/apiClient';

function ClerkSignInWrapper(props) {
  const { signIn, fetchStatus } = useSignIn();
  const { signOut } = useClerk();

  return (
    <SignInForm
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

function SignInForm({
  clerkBridge = null,
  clerkEnabled = false,
  onLoginSuccess,
  onPendingApproval,
  onSwitchToRegister,
  onSwitchToForgotPassword,
  onClerkSignOut,
  onCheckClerkApproval,
  initialIdentifier = '',
  initialSuccessMsg = ''
}) {
  const { t } = useTranslation();
  const [step, setStep] = useState('credentials'); // 'credentials' | 'otp'
  const [otpChallenge, setOtpChallenge] = useState({
    targetKind: 'first',
    strategy: 'email_code',
    cooldown: 30
  });

  const [identifier, setIdentifier] = useState(initialIdentifier);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);

  const clerkReady = Boolean(clerkEnabled && clerkBridge?.ready && clerkBridge?.signIn);
  const signIn = clerkBridge?.signIn || null;
  const isBusy = loading || Boolean(clerkBridge?.fetching);
  const setError = (msg) => showAuthToast('error', msg);
  const setSuccessMsg = (msg) => showAuthToast('success', msg);

  useEffect(() => {
    if (initialIdentifier) {
      setIdentifier(initialIdentifier);
    }
  }, [initialIdentifier]);

  useEffect(() => {
    if (initialSuccessMsg) {
      showAuthToast('success', t(initialSuccessMsg));
    }
  }, [initialSuccessMsg, t]);

  const handleSignInSubmit = async (e) => {
    e.preventDefault();

    const cleanIdentifier = identifier.trim();
    if (!cleanIdentifier) {
      setError(t('Please enter your username, email, or mobile number.'));
      return;
    }
    if (!password) {
      setError(t('Please enter your password.'));
      return;
    }

    setLoading(true);
    try {
      // 1. Try local / staff / local Super Admin authentication first
      const res = await apiClient.post('/api/auth/login', {
        identifier: cleanIdentifier,
        password
      });
      const data = await parseJsonResponse(res);

      if (res.ok && data.success && data.token && data.user) {
        dismissAuthToasts();
        localStorage.setItem('ezo_token', data.token);
        onLoginSuccess(data.user, data.token, data.subscription || null);
        return;
      }

      if (res.status === 403 && (data.pendingApproval || data.approvalStatus === 'rejected')) {
        dismissAuthToasts();
        onPendingApproval?.({
          status: data.approvalStatus || 'pending',
          username: cleanIdentifier,
          message:
            data.message ||
            t('Your Admin registration is awaiting Super Admin approval.')
        });
        return;
      }

      if (res.status === 403) {
        setError(t(data.message || 'Access denied.'));
        return;
      }

      if (data.authProvider === 'local' || data.passwordVerified === false) {
        setError(t(data.message || 'Invalid login credentials or password.'));
        return;
      }

      // 2. Account is Clerk-managed or not yet in local DB -> authenticate via Clerk if enabled
      if (!clerkReady) {
        setError(
          data.authProvider === 'clerk'
            ? t('This account signs in with Clerk, which is not configured on this server.')
            : t(data.message || 'Invalid login credentials or password.')
        );
        return;
      }

      const { error: pwErr, recoveredSession } = await runClerkWithSessionRecovery({
        signIn,
        onClerkSignOut,
        clerkSignOut: clerkBridge?.signOut,
        action: () =>
          signIn.password({
            identifier: cleanIdentifier,
            password
          })
      });
      if (pwErr) {
        setError(t(getClerkErrorMessage(pwErr, 'Invalid login credentials or password.')));
        return;
      }

      if (
        await finalizeClerkSignInIfComplete({
          signIn,
          setError,
          forceSync: recoveredSession,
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
          setStep('otp');
          setSuccessMsg(t(challenge.message));
        }
        return;
      }

      if (signIn.status === 'needs_first_factor') {
        const emailFactor = (signIn.supportedFirstFactors || []).find((f) => f.strategy === 'email_code');
        if (emailFactor) {
          const { error: sendErr } = await signIn.emailCode.sendCode(
            emailFactor.emailAddressId ? { emailAddressId: emailFactor.emailAddressId } : undefined
          );
          if (sendErr) {
            setError(t(getClerkErrorMessage(sendErr, 'Could not send email sign-in code.')));
            return;
          }
          setOtpChallenge({
            targetKind: 'first',
            strategy: 'email_code',
            cooldown: 30
          });
          setStep('otp');
          setSuccessMsg(t('We sent a 6-digit sign-in OTP to your email.'));
          return;
        }
      }

      setError(t('Additional verification is required to complete sign in.'));
    } catch (err) {
      setError(t(getClerkErrorMessage(err, 'Unable to sign in right now.')));
    } finally {
      setLoading(false);
    }
  };

  if (step === 'otp') {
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
          setStep('credentials');
        }}
      />
    );
  }

  return (
    <div className="space-y-[12px]">
      <form onSubmit={handleSignInSubmit} className="space-y-[12px]">
        <AppInput
          type="text"
          label="Username, email, or mobile"
          required
          autoFocus
          value={identifier}
          onChange={(e) => setIdentifier(e.target.value)}
          placeholder="Username, email, or mobile number"
        />

        <AppInput
          type="password"
          label="Password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Enter password"
          showPassword={showPassword}
          onTogglePassword={() => setShowPassword((prev) => !prev)}
        />

        <AppButton
          type="submit"
          fullWidth
          isLoading={isBusy}
          startContent={<LuLogIn className="w-[18px] h-[18px]" />}
        >
          {isBusy ? t('Signing in...') : t('Sign in')}
        </AppButton>
      </form>

      <div className="pt-1 space-y-1.5 text-center text-[12px] lg:text-[14px] 2xl:text-[16px]">
        <div>
          <button
            type="button"
            onClick={() => {
              dismissAuthToasts();
              onSwitchToForgotPassword?.();
            }}
            className="font-medium text-gray-600 hover:text-gray-900 hover:underline cursor-pointer"
          >
            {t('Forgot password?')}
          </button>
        </div>

        {clerkEnabled && (
          <p className="text-gray-500">
            {t('New Admin?')}{' '}
            <button
              type="button"
              onClick={() => {
                dismissAuthToasts();
                onSwitchToRegister?.();
              }}
              className="text-gray-900 font-medium hover:underline cursor-pointer"
            >
              {t('Register with Email OTP')}
            </button>
          </p>
        )}
      </div>
    </div>
  );
}

export default function LoginScreen({
  onLoginSuccess,
  clerkEnabled = false,
  clerkPendingInfo = null,
  onCheckClerkApproval,
  onClerkSignOut,
  onSwitchToRegister,
  onSwitchToForgotPassword,
  initialIdentifier = '',
  initialSuccessMsg = ''
}) {
  const [pendingApprovalInfo, setPendingApprovalInfo] = useState(null);

  return (
    <AuthScreenShell
      clerkPendingInfo={clerkPendingInfo}
      localPendingInfo={pendingApprovalInfo}
      onClearLocalPending={() => setPendingApprovalInfo(null)}
      onCheckClerkApproval={onCheckClerkApproval}
      onClerkSignOut={onClerkSignOut}
      onSwitchToLogin={() => setPendingApprovalInfo(null)}
    >
      {clerkEnabled ? (
        <ClerkSignInWrapper
          clerkEnabled={true}
          onLoginSuccess={onLoginSuccess}
          onPendingApproval={setPendingApprovalInfo}
          onSwitchToRegister={onSwitchToRegister}
          onSwitchToForgotPassword={onSwitchToForgotPassword}
          onClerkSignOut={onClerkSignOut}
          onCheckClerkApproval={onCheckClerkApproval}
          initialIdentifier={initialIdentifier}
          initialSuccessMsg={initialSuccessMsg}
        />
      ) : (
        <SignInForm
          clerkBridge={null}
          clerkEnabled={false}
          onLoginSuccess={onLoginSuccess}
          onPendingApproval={setPendingApprovalInfo}
          onSwitchToRegister={onSwitchToRegister}
          onSwitchToForgotPassword={onSwitchToForgotPassword}
          onClerkSignOut={onClerkSignOut}
          onCheckClerkApproval={onCheckClerkApproval}
          initialIdentifier={initialIdentifier}
          initialSuccessMsg={initialSuccessMsg}
        />
      )}
    </AuthScreenShell>
  );
}
