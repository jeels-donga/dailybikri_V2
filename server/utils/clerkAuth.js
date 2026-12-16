import { createClerkClient, getAuth, verifyToken } from '@clerk/express';
import { normalizeEmail, normalizePhone, isValidPhone } from './otpDelivery.js';
import { EXTERNAL_TIMEOUTS, retryExternalCall, withTimeout } from './externalRequest.js';

function cleanEnvValue(value) {
  return String(value || '')
    .trim()
    .replace(/^(['"])(.*)\1$/, '$2')
    .trim();
}

export function getClerkConfig() {
  const publishableKey = cleanEnvValue(
    process.env.CLERK_PUBLISHABLE_KEY ||
    process.env.VITE_CLERK_PUBLISHABLE_KEY ||
    ''
  );
  const secretKey = cleanEnvValue(process.env.CLERK_SECRET_KEY || '');
  return {
    enabled: Boolean(publishableKey && secretKey),
    publishableKey,
    secretKey
  };
}

export const clerkAuthService = {
  async verifySessionToken(token, config = getClerkConfig()) {
    if (!token || !config.secretKey) {
      throw new Error('Clerk secret key or session token is missing');
    }
    return retryExternalCall(
      () =>
        verifyToken(token, {
          secretKey: config.secretKey,
          clockSkewInMs: 60000
        }),
      {
        timeoutMs: EXTERNAL_TIMEOUTS.clerk,
        label: 'Clerk session verification',
        maxAttempts: 2
      }
    );
  },

  async getUser(clerkUserId, config = getClerkConfig()) {
    if (!clerkUserId || !config.secretKey) {
      throw new Error('Clerk secret key or user ID is missing');
    }
    const client = createClerkClient({
      publishableKey: config.publishableKey,
      secretKey: config.secretKey
    });
    return retryExternalCall(() => client.users.getUser(clerkUserId), {
      timeoutMs: EXTERNAL_TIMEOUTS.clerk,
      label: 'Clerk user lookup',
      maxAttempts: 2
    });
  },

  async verifyPassword(clerkUserId, password, config = getClerkConfig()) {
    if (!clerkUserId || !password || !config.secretKey) {
      throw new Error('Clerk secret key, user ID, or password is missing');
    }
    const client = createClerkClient({
      ...(config.publishableKey ? { publishableKey: config.publishableKey } : {}),
      secretKey: config.secretKey
    });
    return retryExternalCall(
      () =>
        client.users.verifyPassword({
          userId: clerkUserId,
          password: String(password)
        }),
      {
        timeoutMs: EXTERNAL_TIMEOUTS.clerk,
        label: 'Clerk password verification',
        maxAttempts: 2
      }
    );
  },

  async deleteUser(clerkUserId, config = getClerkConfig()) {
    if (!clerkUserId || !config.secretKey) {
      throw new Error('Clerk secret key or user ID is missing');
    }
    const client = createClerkClient({
      ...(config.publishableKey ? { publishableKey: config.publishableKey } : {}),
      secretKey: config.secretKey
    });
    return withTimeout(
      () => client.users.deleteUser(clerkUserId),
      EXTERNAL_TIMEOUTS.clerk,
      'Clerk account deletion'
    );
  }
};

export function getClerkApiErrorCodes(err) {
  if (!err) return [];
  const codes = [];
  if (err.code) codes.push(String(err.code));
  if (Array.isArray(err.errors)) {
    for (const item of err.errors) {
      if (item?.code) codes.push(String(item.code));
    }
  }
  return codes.map((c) => c.toLowerCase());
}

export function isClerkNoPasswordError(err) {
  if (!err) return false;
  const codes = getClerkApiErrorCodes(err);
  if (
    codes.some(
      (c) =>
        c.includes('does_not_have_password') ||
        c === 'no_password' ||
        c === 'password_not_set'
    )
  ) {
    return true;
  }
  const msg = String(
    err?.errors?.[0]?.longMessage || err?.errors?.[0]?.message || err?.message || ''
  );
  return /does not have a password|no password/i.test(msg);
}

export function isClerkInvalidPasswordError(err) {
  if (!err || isClerkNoPasswordError(err)) return false;
  const codes = getClerkApiErrorCodes(err);
  if (
    codes.some(
      (c) =>
        c === 'form_password_incorrect' ||
        c === 'incorrect_password' ||
        c === 'invalid_password' ||
        c === 'password_incorrect'
    )
  ) {
    return true;
  }
  const status = err.status || err.statusCode;
  if (status === 422) {
    const msg = String(
      err?.errors?.[0]?.longMessage || err?.errors?.[0]?.message || err?.message || ''
    );
    if (/password/i.test(msg)) return true;
  }
  return false;
}

export function isClerkNotFoundError(err) {
  if (!err) return false;
  if (err.status === 404 || err.statusCode === 404) return true;
  const code = err?.errors?.[0]?.code || err?.code || '';
  return code === 'resource_not_found';
}

export async function deleteLinkedClerkUser(clerkUserId, config = getClerkConfig()) {
  const cleanId = String(clerkUserId || '').trim();
  if (!cleanId) {
    return { deleted: false, skipped: true, reason: 'no_clerk_user_id' };
  }
  if (!config.secretKey) {
    return { deleted: false, skipped: true, reason: 'clerk_not_configured' };
  }

  try {
    await clerkAuthService.deleteUser(cleanId, config);
    return { deleted: true, skipped: false };
  } catch (err) {
    if (isClerkNotFoundError(err)) {
      return { deleted: false, skipped: false, alreadyMissing: true };
    }
    throw err;
  }
}

export function extractBearerToken(req) {
  const authHeader = req.headers?.authorization || '';
  const match = String(authHeader).match(/^bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

export async function resolveClerkSessionAuth(req, config = getClerkConfig()) {
  if (!config.enabled) {
    return {
      userId: null,
      status: 503,
      reason: 'clerk_disabled',
      message: 'Clerk authentication is not configured on the server.'
    };
  }

  try {
    const auth = getAuth(req);
    if (auth?.userId) {
      return { userId: auth.userId, status: 200, reason: null, message: '' };
    }
  } catch {
    // clerkMiddleware may not be active (e.g., unit tests or pre-config)
  }

  const bearerToken = extractBearerToken(req);
  if (!bearerToken) {
    return {
      userId: null,
      status: 401,
      reason: 'missing_token',
      message: 'Invalid or missing Clerk session token.'
    };
  }

  try {
    const verified = await clerkAuthService.verifySessionToken(bearerToken, config);
    const userId = verified?.sub || verified?.userId || null;
    if (!userId) {
      return {
        userId: null,
        status: 401,
        reason: 'missing_subject',
        message: 'Invalid or missing Clerk session token.'
      };
    }
    return { userId, status: 200, reason: null, message: '' };
  } catch (err) {
    const reason = String(err?.reason || '').trim();
    const errMsg = String(err?.message || '');

    if (reason === 'secret-key-invalid' || /secret key is invalid/i.test(errMsg)) {
      console.error('Clerk verification failed due to invalid CLERK_SECRET_KEY:', errMsg);
      return {
        userId: null,
        status: 500,
        reason: 'secret-key-invalid',
        message: 'Server Clerk configuration error: CLERK_SECRET_KEY is invalid. Check your Vercel environment variables.'
      };
    }

    if (reason === 'jwk-kid-mismatch') {
      console.error('Clerk verification failed due to JWK kid mismatch:', errMsg);
      return {
        userId: null,
        status: 500,
        reason: 'jwk-kid-mismatch',
        message: 'Server Clerk configuration error: CLERK_SECRET_KEY does not match VITE_CLERK_PUBLISHABLE_KEY.'
      };
    }

    if (reason === 'jwk-remote-failed-to-load' || reason === 'jwk-failed-to-load') {
      console.error('Clerk JWKS fetch failed:', errMsg);
      return {
        userId: null,
        status: 502,
        reason,
        message: 'Could not verify Clerk session with Clerk JWKS endpoint.'
      };
    }

    if (reason === 'token-expired') {
      return {
        userId: null,
        status: 401,
        reason,
        message: 'Your Clerk session expired. Please sign in again.'
      };
    }

    return {
      userId: null,
      status: 401,
      reason: reason || 'token_invalid',
      message: 'Invalid or missing Clerk session token.'
    };
  }
}

export async function resolveClerkUserId(req, config = getClerkConfig()) {
  const result = await resolveClerkSessionAuth(req, config);
  return result.userId;
}

export function sanitizeUsernameCandidate(rawValue, fallback = 'admin') {
  const cleaned = String(rawValue || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '');

  if (cleaned.length >= 3) {
    return cleaned.slice(0, 32);
  }
  return `${fallback}_${cleaned || 'user'}`.slice(0, 32);
}

export function extractClerkUserProfile(clerkUser) {
  if (!clerkUser) {
    return {
      clerkUserId: '',
      email: '',
      emailVerified: false,
      phone: '',
      name: '',
      explicitUsername: '',
      hasExplicitUsername: false,
      preferredUsername: 'admin'
    };
  }

  const emailAddresses = Array.isArray(clerkUser.emailAddresses) ? clerkUser.emailAddresses : [];
  const primaryEmailObj =
    emailAddresses.find((e) => e.id === clerkUser.primaryEmailAddressId) || emailAddresses[0] || null;
  const email = normalizeEmail(primaryEmailObj?.emailAddress || clerkUser.email || '');
  const emailVerified = Boolean(
    primaryEmailObj?.verification?.status === 'verified' || clerkUser.emailVerified === true
  );

  const phoneNumbers = Array.isArray(clerkUser.phoneNumbers) ? clerkUser.phoneNumbers : [];
  const primaryPhoneObj =
    phoneNumbers.find((p) => p.id === clerkUser.primaryPhoneNumberId) || phoneNumbers[0] || null;
  const rawPhone = primaryPhoneObj?.phoneNumber || clerkUser.phone || '';
  const cleanPhone = rawPhone && isValidPhone(rawPhone) ? normalizePhone(rawPhone) : '';

  const fullName = [clerkUser.firstName, clerkUser.lastName]
    .filter(Boolean)
    .join(' ')
    .trim();
  const emailLocal = email.includes('@') ? email.split('@')[0] : '';
  const name =
    fullName ||
    String(clerkUser.fullName || clerkUser.name || clerkUser.username || emailLocal || 'Store Admin').trim();

  const rawClerkUsername = String(clerkUser.username || '').trim().toLowerCase();
  const hasExplicitUsername = Boolean(rawClerkUsername);
  const explicitUsername = hasExplicitUsername
    ? sanitizeUsernameCandidate(rawClerkUsername, 'admin')
    : '';
  const preferredUsername =
    explicitUsername ||
    sanitizeUsernameCandidate(emailLocal || fullName || 'admin', 'admin');

  return {
    clerkUserId: String(clerkUser.id || '').trim(),
    email,
    emailVerified,
    phone: cleanPhone,
    name,
    explicitUsername,
    hasExplicitUsername,
    preferredUsername
  };
}
