import { getResponseHeader } from './apiClient.js';

export function getClerkErrorMessage(errOrWrapper, fallback) {
  const err = errOrWrapper?.error || errOrWrapper;
  if (!err) return fallback;
  return (
    err?.errors?.[0]?.longMessage ||
    err?.errors?.[0]?.message ||
    err?.longMessage ||
    err?.message ||
    fallback
  );
}

export function getClerkErrorCode(errOrWrapper) {
  const err = errOrWrapper?.error || errOrWrapper;
  return err?.errors?.[0]?.code || err?.code || '';
}

export function getClerkErrorParam(errOrWrapper) {
  const err = errOrWrapper?.error || errOrWrapper;
  return err?.errors?.[0]?.meta?.paramName || err?.meta?.paramName || '';
}

export function splitFullName(fullName) {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: '', lastName: '' };
  if (parts.length === 1) return { firstName: parts[0], lastName: '' };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

export async function parseJsonResponse(res, fallbackPrefix = 'Server error') {
  const contentType = getResponseHeader(res?.headers, 'content-type');
  if (contentType.includes('application/json')) {
    if (res && typeof res.json === 'function') {
      try {
        return await res.json();
      } catch {
        throw new Error(
          `${fallbackPrefix} (${res.status}). The server returned an empty response. Please try again.`
        );
      }
    }
    if (res?._jsonParseFailed || res?.data == null || typeof res.data !== 'object') {
      throw new Error(
        `${fallbackPrefix} (${res?.status ?? ''}). The server returned an empty response. Please try again.`
      );
    }
    return res.data;
  }
  throw new Error(
    res?.status === 404
      ? 'Backend API route not found (404). Please restart your dev server.'
      : `${fallbackPrefix} (${res?.status ?? ''}). Please check your backend server.`
  );
}

/**
 * Execute a Clerk sign-in step, automatically clearing an existing Clerk session if Clerk rejects with session_exists.
 */
export async function runClerkWithSessionRecovery({
  signIn,
  onClerkSignOut,
  clerkSignOut,
  action
}) {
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

/**
 * Finalize a completed Clerk signIn session and sync approval state with the backend when requested.
 */
export async function finalizeClerkSignInIfComplete({
  signIn,
  setError,
  forceSync = false,
  onCheckClerkApproval
}) {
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

/**
 * Trigger the appropriate Clerk MFA / client-trust challenge and return its metadata for UI state.
 */
export async function sendClerkSecondFactorChallenge({ signIn, setError }) {
  const secondFactors = signIn?.supportedSecondFactors || [];
  const hasEmail = secondFactors.some((f) => f.strategy === 'email_code');
  const hasPhone = secondFactors.some((f) => f.strategy === 'phone_code');
  const hasTotp = secondFactors.some((f) => f.strategy === 'totp');

  if (hasEmail || signIn?.status === 'needs_client_trust') {
    const { error: sendErr } = await signIn.mfa.sendEmailCode();
    if (sendErr) {
      setError(getClerkErrorMessage(sendErr, 'Could not send second-factor email code.'));
      return null;
    }
    return {
      targetKind: 'second',
      strategy: 'email_code',
      cooldown: 30,
      message: 'A 6-digit verification code has been sent to your email.'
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
      message: 'A 6-digit verification code has been sent to your phone.'
    };
  }

  if (hasTotp) {
    return {
      targetKind: 'second',
      strategy: 'totp',
      cooldown: 0,
      message: 'Enter the 6-digit code from your authenticator app.'
    };
  }

  return null;
}
