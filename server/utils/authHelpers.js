import jwt from 'jsonwebtoken';
import {
  maskEmail,
  maskPhone,
  OTP_TTL_MS,
  RESEND_COOLDOWN_MS,
  MAX_OTP_ATTEMPTS,
  verifyOtpHash
} from './otpDelivery.js';

export const ALL_ROLES = ['superAdmin', 'admin', 'manager', 'cashier', 'accountant'];
export const SUB_USER_ROLES = ['manager', 'cashier', 'accountant'];
export const STAFF_MANAGER_ROLES = ['superAdmin', 'admin'];

const ROLE_ALIASES = {
  superadmin: 'superAdmin',
  super_admin: 'superAdmin',
  'super-admin': 'superAdmin',
  'super admin': 'superAdmin',
  admin: 'admin',
  manager: 'manager',
  cashier: 'cashier',
  accountant: 'accountant'
};

export function normalizeRole(rawRole) {
  if (rawRole === undefined || rawRole === null) return null;
  const key = String(rawRole).trim().toLowerCase();
  return ROLE_ALIASES[key] || null;
}

export function getStoreUserId(user) {
  if (!user) return null;
  return user.ownerId || user._id || user.id || null;
}

export function buildUserPayload(user) {
  return {
    id: user.id || user._id?.toString(),
    name: user.name,
    username: user.username,
    email: user.email || '',
    clerkUserId: user.clerkUserId || '',
    authProvider: user.clerkUserId ? 'clerk' : 'local',
    role: user.role,
    ownerId: user.ownerId ? user.ownerId.toString() : null,
    createdBy: user.createdBy ? user.createdBy.toString() : null,
    approvedBy: user.approvedBy ? user.approvedBy.toString() : null,
    approvedAt: user.approvedAt || null,
    phone: user.phone || '',
    emailVerified: Boolean(user.emailVerified),
    phoneVerified: Boolean(user.phoneVerified),
    isVerified: user.isVerified !== false,
    isActive: user.isActive,
    createdAt: user.createdAt || null
  };
}

export function issueAuthToken(user, secret) {
  return jwt.sign(
    {
      id: user._id,
      username: user.username,
      role: user.role,
      name: user.name
    },
    secret,
    { expiresIn: '7d' }
  );
}

export function verifyOtpRecord({ otp, hash, expiresAt, attempts = 0, secret, label = 'Verification' }) {
  const cleanOtp = String(otp || '').trim();
  if (!/^\d{6}$/.test(cleanOtp)) {
    return { ok: false, status: 400, message: `Please enter the 6-digit ${label} OTP.` };
  }

  if (attempts >= MAX_OTP_ATTEMPTS) {
    return {
      ok: false,
      status: 429,
      message: `Too many failed ${label} OTP attempts. Please click Resend to get a new code.`
    };
  }

  const expiryMs = expiresAt ? new Date(expiresAt).getTime() : 0;
  if (!expiryMs || Date.now() > expiryMs) {
    return {
      ok: false,
      status: 400,
      message: `${label} OTP has expired. Please request a new code.`
    };
  }

  const isMatch = verifyOtpHash(cleanOtp, hash, secret);
  if (!isMatch) {
    const nextAttempts = attempts + 1;
    const remaining = Math.max(0, MAX_OTP_ATTEMPTS - nextAttempts);
    return {
      ok: false,
      status: 400,
      incremented: true,
      nextAttempts,
      message:
        remaining > 0
          ? `Invalid ${label} OTP. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
          : `Invalid ${label} OTP. Maximum attempts reached — please resend a new code.`
    };
  }

  return { ok: true };
}

export function issuePasswordResetToken(resetDoc, secret) {
  return jwt.sign(
    {
      resetId: resetDoc._id.toString(),
      userId: resetDoc.userId.toString(),
      purpose: 'password_reset'
    },
    secret,
    { expiresIn: '1h' }
  );
}

export function verifyPasswordResetToken(token, secret) {
  const decoded = jwt.verify(token, secret);
  if (!decoded || decoded.purpose !== 'password_reset' || !decoded.resetId || !decoded.userId) {
    throw new Error('Invalid password reset token');
  }
  return decoded;
}

export function buildPasswordResetState(resetDoc, user = null) {
  const expiresMs = resetDoc.otpExpiresAt ? new Date(resetDoc.otpExpiresAt).getTime() : 0;
  const maskedDestination =
    resetDoc.channel === 'email'
      ? maskEmail(resetDoc.destination)
      : maskPhone(resetDoc.destination);

  return {
    username: resetDoc.username,
    channel: resetDoc.channel,
    maskedDestination,
    hasEmail: Boolean(user?.email),
    hasPhone: Boolean(user?.phone),
    otpExpired: expiresMs > 0 && Date.now() > expiresMs,
    expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
    resendCooldownSeconds: Math.floor(RESEND_COOLDOWN_MS / 1000)
  };
}
