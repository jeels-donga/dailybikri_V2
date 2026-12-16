import React, { ComponentRef, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useClerk, useSignIn } from '@clerk/expo';
import { AuthUser, ClerkPendingInfo } from '../types';
import type { StoreSubscription } from '../utils/subscriptionPlans';
import { useTheme } from '../context/ThemeContext';
import { useTranslation } from '../context/LanguageContext';
import { apiFetch } from '../services/api';
import { setAuthToken } from '../services/storage';
import AuthScreenShell from '../components/auth/AuthScreenShell';
import RegisterView from '../components/auth/RegisterView';
import ForgotPasswordView from '../components/auth/ForgotPasswordView';
import {
  AuthButton,
  AuthInput,
  ClerkSignInInstance,
  ClerkSignInOtpView,
  OtpChallengeState,
  dismissAuthToasts,
  finalizeClerkSignInIfComplete,
  getClerkErrorMessage,
  runClerkWithSessionRecovery,
  sendClerkSecondFactorChallenge,
  showAuthToast,
  useAuthResponsive,
} from '../components/auth/authShared';

interface ClerkBridge {
  ready: boolean;
  fetching: boolean;
  signIn: ClerkSignInInstance | null;
  signOut: ReturnType<typeof useClerk>['signOut'] | null;
}

export interface LoginScreenProps {
  clerkEnabled: boolean;
  clerkPendingInfo?: ClerkPendingInfo | null;
  onLoginSuccess: (user: AuthUser, token: string, subscription?: StoreSubscription | null) => void;
  onClerkSignOut?: () => Promise<void>;
  onCheckClerkApproval?: () => Promise<void>;
}

function ClerkSignInWrapper(props: {
  clerkEnabled: boolean;
  onLoginSuccess: (user: AuthUser, token: string, subscription?: StoreSubscription | null) => void;
  onPendingApproval: (info: ClerkPendingInfo) => void;
  onSwitchToRegister: () => void;
  onSwitchToForgotPassword: () => void;
  onClerkSignOut?: () => Promise<void>;
  onCheckClerkApproval?: () => Promise<void>;
  initialIdentifier?: string;
  initialSuccessMsg?: string;
}) {
  const { signIn, fetchStatus } = useSignIn();
  const { signOut } = useClerk();

  return (
    <SignInForm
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
  initialSuccessMsg = '',
}: {
  clerkBridge: ClerkBridge | null;
  clerkEnabled: boolean;
  onLoginSuccess: (user: AuthUser, token: string, subscription?: StoreSubscription | null) => void;
  onPendingApproval: (info: ClerkPendingInfo) => void;
  onSwitchToRegister: () => void;
  onSwitchToForgotPassword: () => void;
  onClerkSignOut?: () => Promise<void>;
  onCheckClerkApproval?: () => Promise<void>;
  initialIdentifier?: string;
  initialSuccessMsg?: string;
}) {
  const { tokens } = useTheme();
  const { t } = useTranslation();
  const { bodyFontSize } = useAuthResponsive();
  const passwordInputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const [step, setStep] = useState<'credentials' | 'otp'>('credentials');
  const [otpChallenge, setOtpChallenge] = useState<OtpChallengeState>({
    targetKind: 'first',
    strategy: 'email_code',
    cooldown: 30,
  });

  const [identifier, setIdentifier] = useState(initialIdentifier);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);

  const clerkReady = Boolean(clerkEnabled && clerkBridge?.ready && clerkBridge?.signIn);
  const signIn = clerkBridge?.signIn || null;
  const isBusy = loading || Boolean(clerkBridge?.fetching);
  const setError = (msg: string) => showAuthToast('error', msg);
  const setSuccessMsg = (msg: string) => showAuthToast('success', msg);

  useEffect(() => {
    if (initialIdentifier) {
      setIdentifier(initialIdentifier);
    }
  }, [initialIdentifier]);

  useEffect(() => {
    if (initialSuccessMsg) {
      showAuthToast('success', initialSuccessMsg);
    }
  }, [initialSuccessMsg]);

  const handleSignInSubmit = async () => {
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
      const { res, data } = await apiFetch<{
        success?: boolean;
        token?: string;
        user?: AuthUser;
        subscription?: StoreSubscription;
        pendingApproval?: boolean;
        approvalStatus?: 'pending' | 'rejected';
        authProvider?: 'clerk' | 'local';
        passwordVerified?: boolean;
        message?: string;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: cleanIdentifier, password }),
      });

      if (res.ok && data.success && data.token && data.user) {
        dismissAuthToasts();
        await setAuthToken(data.token);
        onLoginSuccess(data.user, data.token, data.subscription || null);
        return;
      }

      if (res.status === 403 && (data.pendingApproval || data.approvalStatus === 'rejected')) {
        dismissAuthToasts();
        onPendingApproval({
          status: data.approvalStatus || 'pending',
          username: cleanIdentifier,
          message:
            data.message ||
            t('Your Admin registration is awaiting Super Admin approval.'),
        });
        return;
      }

      if (res.status === 403) {
        setError(data.message ? t(data.message) : t('Access denied.'));
        return;
      }

      if (data.authProvider === 'local' || data.passwordVerified === false) {
        setError(data.message ? t(data.message) : t('Invalid login credentials or password.'));
        return;
      }

      // 2. Account is Clerk-managed or not yet in local DB -> authenticate via Clerk if enabled
      if (!clerkReady || !signIn) {
        setError(
          data.authProvider === 'clerk'
            ? t('This account signs in with Clerk, which is not configured on this server.')
            : data.message ? t(data.message) : t('Invalid login credentials or password.')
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
            password,
          }),
      });
      if (pwErr) {
        setError(getClerkErrorMessage(pwErr, t('Invalid login credentials or password.')));
        return;
      }

      if (
        await finalizeClerkSignInIfComplete({
          signIn,
          setError,
          forceSync: recoveredSession,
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
          setStep('otp');
          if (challenge.message) setSuccessMsg(t(challenge.message));
        }
        return;
      }

      if (signIn.status === 'needs_first_factor') {
        const emailFactor = (signIn.supportedFirstFactors || []).find(
          (f) => f.strategy === 'email_code'
        );
        if (emailFactor) {
          const emailId = (emailFactor as { emailAddressId?: string }).emailAddressId;
          const { error: sendErr } = await signIn.emailCode.sendCode(
            emailId ? { emailAddressId: emailId } : undefined
          );
          if (sendErr) {
            setError(getClerkErrorMessage(sendErr, t('Could not send email sign-in code.')));
            return;
          }
          setOtpChallenge({
            targetKind: 'first',
            strategy: 'email_code',
            cooldown: 30,
          });
          setStep('otp');
          setSuccessMsg(t('We sent a 6-digit sign-in OTP to your email.'));
          return;
        }
      }

      setError(t('Additional verification is required to complete sign in.'));
    } catch (err) {
      setError(getClerkErrorMessage(err, t('Unable to sign in right now.')));
    } finally {
      setLoading(false);
    }
  };

  if (step === 'otp') {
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
          setStep('credentials');
        }}
      />
    );
  }

  return (
    <View style={styles.formStack}>
      <View style={styles.formStack}>
        <AuthInput
          label="Username, email, or mobile"
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          value={identifier}
          onChangeText={setIdentifier}
          placeholder="Username, email, or mobile number"
          returnKeyType="next"
          onSubmitEditing={() => passwordInputRef.current?.focus()}
        />

        <AuthInput
          ref={passwordInputRef}
          label="Password"
          value={password}
          onChangeText={setPassword}
          placeholder="Enter password"
          showPassword={showPassword}
          onTogglePassword={() => setShowPassword((prev) => !prev)}
          returnKeyType="done"
          onSubmitEditing={handleSignInSubmit}
        />

        <AuthButton
          title={isBusy ? t('Signing in...') : t('Sign in')}
          fullWidth
          isLoading={isBusy}
          startIcon="log-in"
          onPress={handleSignInSubmit}
        />
      </View>

      <View style={styles.footerLinks}>
        <TouchableOpacity
          onPress={() => {
            dismissAuthToasts();
            onSwitchToForgotPassword();
          }}
          activeOpacity={0.7}
        >
          <Text
            style={[
              styles.forgotLink,
              {
                fontSize: bodyFontSize,
                color: tokens.isDark ? '#a1a1aa' : '#52525b',
              },
            ]}
          >
            {t('Forgot password?')}
          </Text>
        </TouchableOpacity>

        {clerkEnabled && (
          <Text
            style={[
              styles.registerPrompt,
              {
                fontSize: bodyFontSize,
                color: tokens.isDark ? '#a1a1aa' : '#71717a',
              },
            ]}
          >
            {t('New Admin?')}{' '}
            <Text
              onPress={() => {
                dismissAuthToasts();
                onSwitchToRegister();
              }}
              style={[
                styles.registerAction,
                { color: tokens.isDark ? '#f4f4f5' : '#18181b' },
              ]}
            >
              {t('Register with Email OTP')}
            </Text>
          </Text>
        )}
      </View>
    </View>
  );
}

export default function LoginScreen({
  clerkEnabled,
  clerkPendingInfo,
  onLoginSuccess,
  onClerkSignOut,
  onCheckClerkApproval,
}: LoginScreenProps) {
  const [authMode, setAuthMode] = useState<'signin' | 'register' | 'forgot-password'>('signin');
  const [pendingApprovalInfo, setPendingApprovalInfo] = useState<ClerkPendingInfo | null>(null);
  const [authNotice, setAuthNotice] = useState<{
    identifier: string;
    message: string;
  } | null>(null);

  if (authMode === 'register') {
    return (
      <RegisterView
        clerkEnabled={clerkEnabled}
        clerkPendingInfo={clerkPendingInfo}
        onCheckClerkApproval={onCheckClerkApproval}
        onClerkSignOut={onClerkSignOut}
        onSwitchToLogin={() => setAuthMode('signin')}
      />
    );
  }

  if (authMode === 'forgot-password') {
    return (
      <ForgotPasswordView
        clerkEnabled={clerkEnabled}
        clerkPendingInfo={clerkPendingInfo}
        onCheckClerkApproval={onCheckClerkApproval}
        onClerkSignOut={onClerkSignOut}
        onSwitchToLogin={() => setAuthMode('signin')}
        onResetSuccess={({ identifier, message }) => {
          setAuthNotice({ identifier: identifier || '', message: message || '' });
          setAuthMode('signin');
        }}
      />
    );
  }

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
          onSwitchToRegister={() => {
            setAuthNotice(null);
            setAuthMode('register');
          }}
          onSwitchToForgotPassword={() => {
            setAuthNotice(null);
            setAuthMode('forgot-password');
          }}
          onClerkSignOut={onClerkSignOut}
          onCheckClerkApproval={onCheckClerkApproval}
          initialIdentifier={authNotice?.identifier || ''}
          initialSuccessMsg={authNotice?.message || ''}
        />
      ) : (
        <SignInForm
          clerkBridge={null}
          clerkEnabled={false}
          onLoginSuccess={onLoginSuccess}
          onPendingApproval={setPendingApprovalInfo}
          onSwitchToRegister={() => {
            setAuthNotice(null);
            setAuthMode('register');
          }}
          onSwitchToForgotPassword={() => {
            setAuthNotice(null);
            setAuthMode('forgot-password');
          }}
          onClerkSignOut={onClerkSignOut}
          onCheckClerkApproval={onCheckClerkApproval}
          initialIdentifier={authNotice?.identifier || ''}
          initialSuccessMsg={authNotice?.message || ''}
        />
      )}
    </AuthScreenShell>
  );
}

const styles = StyleSheet.create({
  formStack: {
    gap: 12,
  },
  footerLinks: {
    paddingTop: 4,
    gap: 6,
    alignItems: 'center',
  },
  forgotLink: {
    fontWeight: '500',
    textAlign: 'center',
  },
  registerPrompt: {
    textAlign: 'center',
  },
  registerAction: {
    fontWeight: '500',
  },
});
