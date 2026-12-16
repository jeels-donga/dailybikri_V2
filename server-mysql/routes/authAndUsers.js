import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { queryOne } from '../config/db.js';
import { getJwtSecret } from '../config/env.js';
import * as usersRepo from '../repositories/usersRepo.js';
import { countStoreSubUsers, initializeTrialSubscriptionForUser } from '../services/subscriptionService.js';
import { isDuplicateKeyError } from '../lib/errors.js';
import { createRateLimiter, sendSafeError } from '../lib/security.js';
import { buildInClause } from '../lib/sql.js';
import {
  authenticateToken,
  requireRole,
  resolveRequestSubscription,
  validateIdParam
} from '../middleware/auth.js';
import {
  ALL_ROLES,
  STAFF_MANAGER_ROLES,
  SUB_USER_ROLES,
  buildUserPayload,
  buildPasswordResetState,
  getStoreUserId,
  issueAuthToken,
  issuePasswordResetToken,
  normalizeRole,
  verifyOtpRecord,
  verifyPasswordResetToken
} from '../../server/utils/authHelpers.js';
import {
  clerkAuthService,
  deleteLinkedClerkUser,
  extractClerkUserProfile,
  getClerkConfig,
  isClerkInvalidPasswordError,
  isClerkNoPasswordError,
  resolveClerkSessionAuth,
  sanitizeUsernameCandidate
} from '../../server/utils/clerkAuth.js';
import {
  OTP_TTL_MS,
  RESEND_COOLDOWN_MS,
  generateOtp,
  getPhoneLookupVariants,
  hashOtp,
  isValidEmail,
  isValidPhone,
  normalizeEmail,
  normalizePhone,
  sendEmailOtp,
  sendMobileOtp
} from '../../server/utils/otpDelivery.js';
import { isRetryableExternalError } from '../../server/utils/externalRequest.js';
import { TRIAL_DAYS } from '../../shared/subscriptionPlans.js';

const router = express.Router();

const authLoginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  keyPrefix: 'auth_login',
  skipSuccessful: true,
  message: 'Too many failed login attempts. Please wait 15 minutes and try again.'
});
const authOtpLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyPrefix: 'auth_otp',
  message: 'Too many verification or password reset requests. Please try again later.'
});
const authCheckLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 30,
  keyPrefix: 'auth_check',
  message: 'Too many username availability checks. Please wait a minute.'
});

const MAX_FAILED_LOGIN_ATTEMPTS = 10;
const ACCOUNT_LOCK_MS = 15 * 60 * 1000;

function cachePublicResponse(res, seconds = 300) {
  res.set('Cache-Control', `public, max-age=${seconds}, s-maxage=${seconds}, stale-while-revalidate=60`);
  res.removeHeader('Pragma');
  res.removeHeader('Expires');
}

function handleDuplicateKeyError(err, res) {
  if (err?.isExternalTimeout) {
    return res.status(504).json({ success: false, message: err.message });
  }
  if (isDuplicateKeyError(err)) {
    const msg = `${err?.message || ''} ${err?.sqlMessage || ''}`;
    const isEmail = /email/i.test(msg);
    return res.status(409).json({
      success: false,
      message: isEmail
        ? 'An account with this email already exists.'
        : 'Username is already taken. Username must be unique.'
    });
  }
  return sendSafeError(res, err, 500, err?.message || 'Internal server error');
}

async function findUsernameReservation(cleanUsername) {
  const existingUser = await usersRepo.findUserByUsername(cleanUsername);
  if (existingUser) {
    return { taken: true, reason: 'taken', user: existingUser, pending: null };
  }
  const pending = await usersRepo.findActivePendingByUsername(cleanUsername);
  if (pending && (pending.approvalStatus || 'pending') !== 'rejected') {
    return { taken: true, reason: 'pending', user: null, pending };
  }
  return { taken: false, reason: null, user: null, pending: null };
}

async function findPendingByPhoneVariants(variants = []) {
  const inClause = buildInClause(variants);
  if (inClause.empty) return null;
  const row = await queryOne(
    `SELECT * FROM pending_registrations WHERE phone IN ${inClause.sql} LIMIT 1`,
    inClause.params
  );
  return usersRepo.mapPendingRegistration(row);
}

async function resolveAccountByIdentifier(rawIdentifier) {
  if (
    rawIdentifier !== undefined &&
    rawIdentifier !== null &&
    typeof rawIdentifier !== 'string' &&
    typeof rawIdentifier !== 'number'
  ) {
    return { error: 'Username, email, or mobile number must be text.', status: 400 };
  }
  const trimmed = String(rawIdentifier || '').trim();
  if (!trimmed) {
    return { error: 'Username, email, or mobile number is required.', status: 400 };
  }

  let user = null;
  if (trimmed.includes('@') && isValidEmail(trimmed)) {
    user = await usersRepo.findUserByEmail(normalizeEmail(trimmed));
  } else {
    user = await usersRepo.findUserByUsername(trimmed.toLowerCase());
    if (!user && isValidPhone(trimmed)) {
      const phoneVariants = getPhoneLookupVariants(trimmed);
      const phoneMatches = await usersRepo.findUsersByPhones(phoneVariants);
      if (phoneMatches.length > 1) {
        return {
          error: 'Multiple accounts share this mobile number. Please sign in using your username or email.',
          status: 400
        };
      }
      user = phoneMatches[0] || null;
    }
  }

  if (user) {
    return { user, pending: null };
  }

  let pending = null;
  if (trimmed.includes('@') && isValidEmail(trimmed)) {
    pending = await usersRepo.findPendingRegistrationByClerkOrEmail({ email: normalizeEmail(trimmed) });
  } else {
    pending = await usersRepo.findPendingRegistrationByClerkOrEmail({ username: trimmed.toLowerCase() });
    if (!pending && isValidPhone(trimmed)) {
      pending = await findPendingByPhoneVariants(getPhoneLookupVariants(trimmed));
    }
  }

  return { user: null, pending };
}

async function recordFailedLoginAttempt(user) {
  if (!user?.id) return;
  const attempts = (Number(user.failedLoginAttempts) || 0) + 1;
  if (attempts >= MAX_FAILED_LOGIN_ATTEMPTS) {
    await usersRepo.updateUser(user.id, {
      failedLoginAttempts: 0,
      lockUntil: new Date(Date.now() + ACCOUNT_LOCK_MS)
    });
  } else {
    await usersRepo.updateUser(user.id, { failedLoginAttempts: attempts });
  }
}

async function clearFailedLoginAttempts(user) {
  if (!user?.id) return;
  if ((Number(user.failedLoginAttempts) || 0) > 0 || user.lockUntil) {
    await usersRepo.updateUser(user.id, { failedLoginAttempts: 0, lockUntil: null });
  }
}

async function resolveUniquePendingUsername(preferredUsername) {
  const base = sanitizeUsernameCandidate(preferredUsername, 'admin');
  for (let i = 0; i < 10; i++) {
    const candidate = i === 0 ? base : `${base.slice(0, 26)}_${i + 1}`;
    const reservation = await findUsernameReservation(candidate);
    if (!reservation.taken) return candidate;
  }
  return `${base.slice(0, 22)}_${Date.now().toString(36).slice(-6)}`;
}

function serializePendingAdminRequest(pending) {
  return {
    id: pending.id,
    name: pending.name,
    username: pending.username,
    email: pending.email,
    phone: pending.phone,
    clerkUserId: pending.clerkUserId || '',
    authProvider: pending.clerkUserId ? 'clerk' : 'local',
    requestedRole: pending.requestedRole || 'admin',
    emailVerified: Boolean(pending.emailVerified),
    mobileVerified: Boolean(pending.mobileVerified),
    otpVerified: Boolean(pending.emailVerified),
    otpVerifiedAt: pending.otpVerifiedAt || null,
    approvalStatus: pending.approvalStatus || 'pending',
    rejectionReason: pending.rejectionReason || '',
    reviewedAt: pending.reviewedAt || null,
    createdAt: pending.createdAt || null
  };
}

async function findUserForPasswordReset(rawIdentifier) {
  const resolved = await resolveAccountByIdentifier(rawIdentifier);
  if (resolved.error) {
    return { error: resolved.error.replace('sign in using', 'enter'), status: resolved.status };
  }
  const { user, pending } = resolved;
  if (!user) {
    if (pending) {
      if (pending.approvalStatus === 'rejected') {
        return { error: 'Your Admin registration request was rejected by a Super Admin.', status: 403 };
      }
      return { error: 'Your Admin account is awaiting Super Admin approval and has not been created yet.', status: 403 };
    }
    return { error: 'No account found matching those details.', status: 404 };
  }
  if (!user.isActive) {
    return { error: 'Your account is deactivated. Contact store admin.', status: 403 };
  }
  return { user };
}

function resolveResetChannel(user, requestedChannel) {
  const hasEmail = Boolean(user.email && isValidEmail(user.email));
  const hasPhone = Boolean(user.phone && isValidPhone(user.phone));
  if (!hasEmail && !hasPhone) {
    return {
      error: 'No email or mobile number is linked to this account. Ask your Store Admin to reset your password in Staff & Roles.',
      status: 400
    };
  }
  if (requestedChannel === 'email') {
    if (!hasEmail) return { error: 'No email address is linked to this account. Please choose Mobile OTP instead.', status: 400 };
    return { channel: 'email', destination: user.email };
  }
  if (requestedChannel === 'mobile') {
    if (!hasPhone) return { error: 'No mobile number is linked to this account. Please choose Email OTP instead.', status: 400 };
    return { channel: 'mobile', destination: user.phone };
  }
  return hasEmail ? { channel: 'email', destination: user.email } : { channel: 'mobile', destination: user.phone };
}

async function deleteClerkAccountBeforeDbRemoval(record, res) {
  if (!record?.clerkUserId) return { ok: true, deleted: false };
  try {
    const result = await deleteLinkedClerkUser(record.clerkUserId);
    return { ok: true, deleted: Boolean(result.deleted) };
  } catch (clerkErr) {
    res.status(502).json({
      success: false,
      message: `Failed to delete linked Clerk user: ${clerkErr.message}`
    });
    return { ok: false };
  }
}

router.get('/api/auth/check-username', authCheckLimiter, async (req, res) => {
  try {
    const cleanUsername = String(req.query.username || '').toLowerCase().trim();
    if (cleanUsername.length < 3 || /\s/.test(cleanUsername)) {
      return res.json({
        success: true,
        available: false,
        reason: 'invalid',
        username: cleanUsername,
        message: 'Username must be at least 3 characters with no spaces.'
      });
    }
    const reservation = await findUsernameReservation(cleanUsername);
    if (reservation.taken) {
      return res.json({
        success: true,
        available: false,
        reason: reservation.reason,
        username: cleanUsername,
        message: reservation.reason === 'pending'
          ? 'This username is already reserved by a pending registration.'
          : 'Username is already taken. Please choose a unique username.'
      });
    }
    return res.json({
      success: true,
      available: true,
      username: cleanUsername,
      message: 'Username is available.'
    });
  } catch {
    res.status(500).json({ success: false, message: 'Could not verify username availability.' });
  }
});

router.post('/api/auth/login', authLoginLimiter, async (req, res) => {
  try {
    const rawIdentifier = req.body.identifier ?? req.body.username;
    const { password } = req.body;
    if (
      (rawIdentifier !== undefined && rawIdentifier !== null && typeof rawIdentifier !== 'string' && typeof rawIdentifier !== 'number') ||
      typeof password !== 'string' ||
      !String(rawIdentifier || '').trim() ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        message: 'Username, email, or mobile number and password are required'
      });
    }

    const resolved = await resolveAccountByIdentifier(rawIdentifier);
    if (resolved.error) {
      return res.status(resolved.status).json({ success: false, message: resolved.error });
    }

    const { user, pending } = resolved;
    if (!user) {
      if (pending) {
        const matchesPending = Boolean(pending.passwordHash) && (await bcrypt.compare(password, pending.passwordHash));
        if (matchesPending) {
          if (pending.approvalStatus === 'rejected') {
            return res.status(403).json({
              success: false,
              pendingApproval: false,
              approvalStatus: 'rejected',
              message: pending.rejectionReason
                ? `Your Admin registration request was rejected by a Super Admin: ${pending.rejectionReason}`
                : 'Your Admin registration request was rejected by a Super Admin.'
            });
          }
          return res.status(403).json({
            success: false,
            pendingApproval: true,
            approvalStatus: 'pending',
            message: 'Your Admin registration is awaiting Super Admin approval. You can sign in once a Super Admin approves your account.'
          });
        }
        if (!pending.passwordHash && pending.clerkUserId) {
          return res.status(403).json({
            success: false,
            authProvider: 'clerk',
            pendingApproval: pending.approvalStatus !== 'rejected',
            approvalStatus: pending.approvalStatus || 'pending',
            message: pending.approvalStatus === 'rejected'
              ? (pending.rejectionReason
                  ? `Your Admin registration request was rejected by a Super Admin: ${pending.rejectionReason}`
                  : 'Your Admin registration request was rejected by a Super Admin.')
              : 'Your Admin registration is awaiting Super Admin approval. You can sign in once a Super Admin approves your account.'
          });
        }
      }
      return res.status(401).json({
        success: false,
        authProvider: null,
        message: 'Invalid login credentials or password'
      });
    }

    if (user.isVerified === false) {
      return res.status(403).json({
        success: false,
        message: 'Your account is not verified yet. Contact store admin or register again.'
      });
    }
    if (!user.isActive) {
      return res.status(403).json({ success: false, message: 'Your account is deactivated. Contact store admin.' });
    }

    const lockUntilMs = user.lockUntil ? new Date(user.lockUntil).getTime() : 0;
    if (lockUntilMs > Date.now()) {
      const retryAfterSeconds = Math.max(1, Math.ceil((lockUntilMs - Date.now()) / 1000));
      const retryMinutes = Math.ceil(retryAfterSeconds / 60);
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        success: false,
        retryAfterSeconds,
        message: `Account temporarily locked due to too many failed login attempts. Try again in ${retryMinutes} minute${retryMinutes === 1 ? '' : 's'}.`
      });
    }

    let isMatch = false;
    if (user.password) {
      isMatch = await usersRepo.compareUserPassword(user, password);
    }

    if (!isMatch && user.clerkUserId) {
      const clerkCfg = getClerkConfig();
      if (clerkCfg.enabled) {
        try {
          const pwCheck = await clerkAuthService.verifyPassword(user.clerkUserId, password, clerkCfg);
          if (pwCheck?.verified) {
            isMatch = true;
          } else {
            await recordFailedLoginAttempt(user);
            return res.status(401).json({
              success: false,
              authProvider: 'clerk',
              passwordVerified: false,
              message: 'Invalid login credentials or password'
            });
          }
        } catch (clerkPwErr) {
          if (isClerkInvalidPasswordError(clerkPwErr)) {
            await recordFailedLoginAttempt(user);
            return res.status(401).json({
              success: false,
              authProvider: 'clerk',
              passwordVerified: false,
              message: 'Invalid login credentials or password'
            });
          }
          if (isRetryableExternalError(clerkPwErr)) {
            console.warn('Clerk verifyPassword unavailable:', clerkPwErr?.message || clerkPwErr);
            return res.status(503).json({
              success: false,
              authProvider: 'clerk',
              message: 'Clerk sign-in is temporarily unavailable. Please try again.'
            });
          }
          if (!isClerkNoPasswordError(clerkPwErr)) {
            console.warn('Clerk verifyPassword fallback:', clerkPwErr?.message || clerkPwErr);
          }
        }
      }

      if (!isMatch && !user.password) {
        await recordFailedLoginAttempt(user);
        return res.status(401).json({
          success: false,
          authProvider: 'clerk',
          message: 'This Admin account signs in with Clerk.'
        });
      }
    }

    if (!isMatch) {
      await recordFailedLoginAttempt(user);
      return res.status(401).json({
        success: false,
        authProvider: 'local',
        message: 'Invalid login credentials or password'
      });
    }

    await clearFailedLoginAttempts(user);

    const token = issueAuthToken(user, getJwtSecret());
    const subscription = await resolveRequestSubscription(user);
    res.json({
      success: true,
      token,
      user: buildUserPayload(user),
      subscription
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/auth/verify-admin-override', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const rawIdentifier = req.body?.identifier ?? req.body?.username;
    const password = req.body?.password;
    const customerId = String(req.body?.customerId || '').trim();

    if (
      (rawIdentifier !== undefined && rawIdentifier !== null && typeof rawIdentifier !== 'string' && typeof rawIdentifier !== 'number') ||
      typeof password !== 'string' ||
      !String(rawIdentifier || '').trim() ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        message: 'Admin username, email, or mobile number and password are required'
      });
    }

    const resolved = await resolveAccountByIdentifier(rawIdentifier);
    if (resolved.error) {
      return res.status(resolved.status).json({ success: false, message: resolved.error });
    }

    const adminUser = resolved.user;
    if (!adminUser) {
      return res.status(401).json({ success: false, message: 'Invalid Admin credentials or password' });
    }
    if (!adminUser.isActive || adminUser.isVerified === false) {
      return res.status(403).json({ success: false, message: 'Admin account is inactive or unverified.' });
    }
    if (!STAFF_MANAGER_ROLES.includes(adminUser.role)) {
      return res.status(403).json({
        success: false,
        message: 'Only a Store Admin or Super Admin can approve bills exceeding credit limit.'
      });
    }

    const requestStoreId = String(getStoreUserId(req.user));
    const approverStoreId = String(getStoreUserId(adminUser));
    if (approverStoreId !== requestStoreId) {
      return res.status(403).json({ success: false, message: 'Approving Admin must belong to this store.' });
    }

    const lockUntilMs = adminUser.lockUntil ? new Date(adminUser.lockUntil).getTime() : 0;
    if (lockUntilMs > Date.now()) {
      const retryAfterSeconds = Math.max(1, Math.ceil((lockUntilMs - Date.now()) / 1000));
      const retryMinutes = Math.ceil(retryAfterSeconds / 60);
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({
        success: false,
        retryAfterSeconds,
        message: `Account temporarily locked due to too many failed attempts. Try again in ${retryMinutes} minute${retryMinutes === 1 ? '' : 's'}.`
      });
    }

    let isMatch = false;
    if (adminUser.password) {
      isMatch = await usersRepo.compareUserPassword(adminUser, password);
    }
    if (!isMatch && adminUser.clerkUserId) {
      const clerkCfg = getClerkConfig();
      if (clerkCfg.enabled) {
        try {
          const pwCheck = await clerkAuthService.verifyPassword(adminUser.clerkUserId, password, clerkCfg);
          if (pwCheck?.verified) {
            isMatch = true;
          } else {
            await recordFailedLoginAttempt(adminUser);
            return res.status(401).json({ success: false, message: 'Invalid Admin credentials or password' });
          }
        } catch (clerkPwErr) {
          if (isClerkInvalidPasswordError(clerkPwErr)) {
            await recordFailedLoginAttempt(adminUser);
            return res.status(401).json({ success: false, message: 'Invalid Admin credentials or password' });
          }
          if (isRetryableExternalError(clerkPwErr)) {
            console.warn('Clerk verifyPassword unavailable:', clerkPwErr?.message || clerkPwErr);
            return res.status(503).json({ success: false, message: 'Clerk sign-in is temporarily unavailable. Please try again.' });
          }
          if (!isClerkNoPasswordError(clerkPwErr)) {
            console.warn('Clerk verifyPassword fallback:', clerkPwErr?.message || clerkPwErr);
          }
        }
      }
      if (!isMatch && !adminUser.password) {
        return res.status(401).json({
          success: false,
          message: 'This Admin account signs in with Clerk and has no password configured.'
        });
      }
    }

    if (!isMatch) {
      await recordFailedLoginAttempt(adminUser);
      return res.status(401).json({ success: false, message: 'Invalid Admin credentials or password' });
    }

    await clearFailedLoginAttempts(adminUser);

    const overrideToken = jwt.sign(
      {
        purpose: 'credit_limit_override',
        storeUserId: requestStoreId,
        customerId,
        approvedById: String(adminUser.id),
        approvedByName: adminUser.name || adminUser.username || 'Admin',
        approvedByRole: adminUser.role
      },
      getJwtSecret(),
      { expiresIn: '10m' }
    );

    res.json({
      success: true,
      overrideToken,
      approvedBy: {
        id: adminUser.id,
        name: adminUser.name,
        username: adminUser.username,
        role: adminUser.role
      }
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.get('/api/auth/config', (req, res) => {
  const clerkCfg = getClerkConfig();
  cachePublicResponse(res);
  res.json({
    success: true,
    clerkEnabled: clerkCfg.enabled,
    publishableKey: clerkCfg.enabled ? clerkCfg.publishableKey : ''
  });
});

router.post('/api/auth/clerk/session', authOtpLimiter, async (req, res) => {
  try {
    const clerkCfg = getClerkConfig();
    if (!clerkCfg.enabled) {
      return res.status(503).json({
        success: false,
        message: 'Clerk authentication is not configured on the server.'
      });
    }

    const clerkAuthResult = await resolveClerkSessionAuth(req, clerkCfg);
    if (!clerkAuthResult.userId) {
      return res.status(clerkAuthResult.status || 401).json({
        success: false,
        message: clerkAuthResult.message || 'Invalid or missing Clerk session token.'
      });
    }

    const clerkUser = await clerkAuthService.getUser(clerkAuthResult.userId, clerkCfg);
    const profile = extractClerkUserProfile(clerkUser);

    if (!profile.email) {
      return res.status(400).json({ success: false, message: 'Your Clerk account must have an email address.' });
    }
    if (!profile.emailVerified) {
      return res.status(403).json({
        success: false,
        emailVerificationRequired: true,
        message: 'Please complete Email OTP verification in Clerk before continuing.'
      });
    }

    let user = await usersRepo.findUserByClerkId(profile.clerkUserId);
    if (!user) {
      const existingByEmail = await usersRepo.findUserByEmail(profile.email);
      if (existingByEmail) {
        if (existingByEmail.clerkUserId && existingByEmail.clerkUserId !== profile.clerkUserId) {
          return res.status(409).json({
            success: false,
            message: 'This email is already linked to another Clerk account.'
          });
        }
        user = await usersRepo.updateUser(existingByEmail.id, {
          clerkUserId: profile.clerkUserId,
          emailVerified: true,
          ...(!existingByEmail.phone && profile.phone ? { phone: profile.phone } : {})
        });
      }
    }

    if (user) {
      if (user.isVerified === false) {
        return res.status(403).json({ success: false, message: 'Your account is not verified yet. Contact store admin.' });
      }
      if (!user.isActive) {
        return res.status(403).json({ success: false, message: 'Your account is deactivated. Contact store admin.' });
      }
      const token = issueAuthToken(user, getJwtSecret());
      const subscription = await resolveRequestSubscription(user);
      return res.json({
        success: true,
        authenticated: true,
        token,
        user: buildUserPayload(user),
        subscription
      });
    }

    let pending = await usersRepo.findPendingRegistrationByClerkOrEmail({
      clerkUserId: profile.clerkUserId,
      email: profile.email
    });

    if (pending) {
      if (pending.approvalStatus === 'rejected') {
        return res.status(403).json({
          success: false,
          authenticated: false,
          pendingApproval: false,
          approvalStatus: 'rejected',
          username: pending.username,
          email: pending.email,
          message: pending.rejectionReason
            ? `Your Admin registration request was rejected by a Super Admin: ${pending.rejectionReason}`
            : 'Your Admin registration request was rejected by a Super Admin.'
        });
      }
      const patch = {};
      if (pending.clerkUserId !== profile.clerkUserId) patch.clerkUserId = profile.clerkUserId;
      if (!pending.emailVerified) patch.emailVerified = true;
      if (!pending.otpVerifiedAt) patch.otpVerifiedAt = new Date();
      if (pending.expiresAt !== null) patch.expiresAt = null;
      if (!pending.phone && profile.phone) patch.phone = profile.phone;
      if (Object.keys(patch).length > 0) {
        pending = await usersRepo.updatePendingRegistration(pending.id, patch);
      }
      return res.json({
        success: true,
        authenticated: false,
        completed: false,
        pendingApproval: true,
        approvalStatus: 'pending',
        pending: serializePendingAdminRequest(pending),
        message: 'Email verified via Clerk! Your Admin registration is awaiting Super Admin approval before your Admin account can be created.'
      });
    }

    let uniqueUsername;
    if (profile.hasExplicitUsername) {
      const reservation = await findUsernameReservation(profile.explicitUsername);
      if (reservation.taken) {
        return res.status(409).json({
          success: false,
          message: `Username "@${profile.explicitUsername}" is already taken. Username must be unique.`
        });
      }
      uniqueUsername = profile.explicitUsername;
    } else {
      uniqueUsername = await resolveUniquePendingUsername(profile.preferredUsername);
    }

    const allPending = await usersRepo.listPendingRegistrations('rejected');
    for (const stale of allPending) {
      if (stale.username === uniqueUsername || stale.email === profile.email) {
        await usersRepo.deletePendingRegistrationById(stale.id);
      }
    }

    const createdPending = await usersRepo.createPendingRegistration({
      name: profile.name,
      username: uniqueUsername,
      email: profile.email,
      clerkUserId: profile.clerkUserId,
      phone: profile.phone || '',
      passwordHash: '',
      requestedRole: 'admin',
      approvalStatus: 'pending',
      emailVerified: true,
      mobileVerified: false,
      otpVerifiedAt: new Date(),
      expiresAt: null
    });

    return res.status(201).json({
      success: true,
      authenticated: false,
      completed: false,
      pendingApproval: true,
      approvalStatus: 'pending',
      pending: serializePendingAdminRequest(createdPending),
      message: 'Email verified via Clerk! Your Admin registration has been submitted for Super Admin approval.'
    });
  } catch (err) {
    return handleDuplicateKeyError(err, res);
  }
});

router.post('/api/auth/forgot-password', authOtpLimiter, async (req, res) => {
  try {
    const { identifier, channel } = req.body;
    if (channel && !['auto', 'email', 'mobile'].includes(channel)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid verification channel. Expected auto, email, or mobile.'
      });
    }
    const lookup = await findUserForPasswordReset(identifier);
    if (lookup.error) {
      return res.status(lookup.status).json({ success: false, message: lookup.error });
    }
    const { user } = lookup;
    if (!user.password && user.clerkUserId) {
      return res.status(400).json({
        success: false,
        authProvider: 'clerk',
        message: 'This Admin account uses Clerk authentication. Please reset your password via Email OTP.'
      });
    }
    const resolved = resolveResetChannel(user, channel || 'auto');
    if (resolved.error) {
      return res.status(resolved.status).json({ success: false, message: resolved.error });
    }

    const secret = getJwtSecret();
    const otp = generateOtp();
    const now = Date.now();
    await usersRepo.deletePasswordResetsByUserId(user.id);
    const resetDoc = await usersRepo.createPasswordReset({
      userId: user.id,
      username: user.username,
      channel: resolved.channel,
      destination: resolved.destination,
      otpHash: hashOtp(otp, secret),
      otpExpiresAt: new Date(now + OTP_TTL_MS),
      attempts: 0,
      lastSentAt: new Date(now)
    });

    let delivery;
    try {
      delivery = resolved.channel === 'email'
        ? await sendEmailOtp({ to: resolved.destination, name: user.name, otp, expiresMinutes: 10, purpose: 'reset' })
        : await sendMobileOtp({ to: resolved.destination, name: user.name, otp, expiresMinutes: 10, purpose: 'reset' });
    } catch (sendErr) {
      await usersRepo.deletePasswordResetById(resetDoc.id);
      return res.status(502).json({ success: false, message: `Could not send reset OTP: ${sendErr.message}` });
    }

    const resetToken = issuePasswordResetToken(resetDoc, secret);
    res.json({
      success: true,
      message: `Password reset OTP sent to your ${resolved.channel === 'email' ? 'email address' : 'mobile number'}.`,
      resetToken,
      reset: {
        ...buildPasswordResetState(resetDoc, user),
        delivery: {
          mode: delivery.mode,
          provider: delivery.provider,
          ...(process.env.NODE_ENV === 'test' && delivery.devOtp ? { devOtp: delivery.devOtp } : {})
        }
      }
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/auth/forgot-password/resend', authOtpLimiter, async (req, res) => {
  try {
    const { resetToken, channel } = req.body;
    if (!resetToken) {
      return res.status(400).json({
        success: false,
        message: 'Password reset session token is missing. Please start again.'
      });
    }
    const secret = getJwtSecret();
    let decoded;
    try {
      decoded = verifyPasswordResetToken(resetToken, secret);
    } catch {
      return res.status(401).json({
        success: false,
        message: 'Password reset session expired or invalid. Please request a new code.'
      });
    }

    const resetDoc = await usersRepo.findPasswordResetById(decoded.resetId);
    const user = resetDoc ? await usersRepo.findUserById(decoded.userId) : null;
    if (!resetDoc || !user || !user.isActive) {
      return res.status(404).json({
        success: false,
        message: 'Password reset request not found or expired. Please request a new code.'
      });
    }

    const now = Date.now();
    const elapsed = now - (resetDoc.lastSentAt ? new Date(resetDoc.lastSentAt).getTime() : 0);
    if (elapsed < RESEND_COOLDOWN_MS) {
      const retryAfterSeconds = Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000);
      return res.status(429).json({
        success: false,
        retryAfterSeconds,
        message: `Please wait ${retryAfterSeconds}s before requesting another OTP.`
      });
    }

    const nextChannel = channel && ['email', 'mobile'].includes(channel) ? channel : resetDoc.channel;
    const resolved = resolveResetChannel(user, nextChannel);
    if (resolved.error) {
      return res.status(resolved.status).json({ success: false, message: resolved.error });
    }

    const otp = generateOtp();
    let delivery;
    try {
      delivery = resolved.channel === 'email'
        ? await sendEmailOtp({ to: resolved.destination, name: user.name, otp, expiresMinutes: 10, purpose: 'reset' })
        : await sendMobileOtp({ to: resolved.destination, name: user.name, otp, expiresMinutes: 10, purpose: 'reset' });
    } catch (sendErr) {
      return res.status(502).json({ success: false, message: `Could not resend reset OTP: ${sendErr.message}` });
    }

    const updatedReset = await usersRepo.updatePasswordReset(resetDoc.id, {
      channel: resolved.channel,
      destination: resolved.destination,
      otpHash: hashOtp(otp, secret),
      otpExpiresAt: new Date(now + OTP_TTL_MS),
      attempts: 0,
      lastSentAt: new Date(now)
    });

    res.json({
      success: true,
      message: `New reset code sent to your ${resolved.channel === 'email' ? 'email address' : 'mobile number'}.`,
      reset: {
        ...buildPasswordResetState(updatedReset, user),
        delivery: {
          mode: delivery.mode,
          provider: delivery.provider,
          ...(process.env.NODE_ENV === 'test' && delivery.devOtp ? { devOtp: delivery.devOtp } : {})
        }
      }
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/auth/reset-password', authOtpLimiter, async (req, res) => {
  try {
    const { resetToken, otp, newPassword } = req.body;
    if (!resetToken || !otp || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Reset token, 6-digit OTP, and new password are required.'
      });
    }
    if (typeof newPassword !== 'string' || newPassword.length < 6 || newPassword.length > 128) {
      return res.status(400).json({
        success: false,
        message: 'New password must be between 6 and 128 characters long.'
      });
    }
    const secret = getJwtSecret();
    let decoded;
    try {
      decoded = verifyPasswordResetToken(resetToken, secret);
    } catch {
      return res.status(401).json({
        success: false,
        message: 'Password reset session expired or invalid. Please request a new code.'
      });
    }

    const resetDoc = await usersRepo.findPasswordResetById(decoded.resetId);
    const user = resetDoc ? await usersRepo.findUserById(decoded.userId) : null;
    if (!resetDoc || !user || !user.isActive) {
      return res.status(404).json({
        success: false,
        message: 'Password reset request not found or expired. Please request a new code.'
      });
    }

    const otpCheck = verifyOtpRecord({
      otp,
      hash: resetDoc.otpHash,
      expiresAt: resetDoc.otpExpiresAt,
      attempts: resetDoc.attempts || 0,
      secret,
      label: resetDoc.channel === 'email' ? 'Email' : 'Mobile'
    });

    if (!otpCheck.ok) {
      const updated = otpCheck.nextAttempts !== undefined
        ? await usersRepo.updatePasswordReset(resetDoc.id, { attempts: otpCheck.nextAttempts })
        : resetDoc;
      return res.status(otpCheck.status).json({
        success: false,
        message: otpCheck.message,
        reset: buildPasswordResetState(updated, user)
      });
    }

    const patch = { password: String(newPassword) };
    if (resetDoc.channel === 'email' && !user.emailVerified) patch.emailVerified = true;
    else if (resetDoc.channel === 'mobile' && !user.phoneVerified) patch.phoneVerified = true;
    await usersRepo.updateUser(user.id, patch);
    await usersRepo.deletePasswordResetsByUserId(user.id);

    res.json({
      success: true,
      username: user.username,
      message: 'Password reset successfully! Please sign in with your new password.'
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.get('/api/auth/me', authenticateToken, async (req, res) => {
  res.json({
    success: true,
    user: buildUserPayload(req.user),
    subscription: req.subscription || (await resolveRequestSubscription(req.user))
  });
});

// Pending Admin Registrations (Super Admin only)
router.get('/api/users/pending-admins', authenticateToken, requireRole('superAdmin'), async (req, res) => {
  try {
    const pendingList = await usersRepo.listPendingRegistrations();
    pendingList.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    const requests = pendingList.map(serializePendingAdminRequest);
    const pendingCount = requests.filter((r) => r.approvalStatus === 'pending').length;
    res.json({ success: true, pendingCount, count: requests.length, requests });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/users/pending-admins/:id/approve', authenticateToken, requireRole('superAdmin'), validateIdParam(), async (req, res) => {
  try {
    const pending = await usersRepo.findPendingRegistrationById(req.params.id);
    if (!pending) {
      return res.status(404).json({ success: false, message: 'Pending Admin registration request not found.' });
    }
    const existingByUsername = await usersRepo.findUserByUsername(pending.username);
    const existingByEmail = pending.email ? await usersRepo.findUserByEmail(pending.email) : null;
    const existingByClerk = pending.clerkUserId ? await usersRepo.findUserByClerkId(pending.clerkUserId) : null;
    if (existingByUsername || existingByEmail || existingByClerk) {
      await usersRepo.deletePendingRegistrationById(pending.id);
      return res.status(409).json({
        success: false,
        message: 'An account with this username or email already exists.'
      });
    }

    const newAdmin = await usersRepo.createUser({
      name: pending.name,
      username: pending.username,
      email: pending.email,
      clerkUserId: pending.clerkUserId || '',
      passwordHash: pending.passwordHash || '',
      skipPasswordHash: true,
      role: 'admin',
      phone: pending.phone || '',
      ownerId: null,
      createdBy: req.user.id,
      approvedBy: req.user.id,
      approvedAt: new Date(),
      emailVerified: Boolean(pending.emailVerified),
      phoneVerified: Boolean(pending.mobileVerified),
      isVerified: true,
      verifiedAt: pending.otpVerifiedAt || new Date(),
      isActive: true
    });

    await usersRepo.deletePendingRegistrationById(pending.id);

    const trialResult = await initializeTrialSubscriptionForUser(newAdmin.id, {
      actorUser: req.user,
      note: '15-day free trial started upon Admin approval'
    });

    res.status(201).json({
      success: true,
      message: `Admin account "${newAdmin.name}" (@${newAdmin.username}) approved and created successfully with a ${TRIAL_DAYS}-day free trial.`,
      user: buildUserPayload(newAdmin),
      subscription: trialResult?.subscription || null
    });
  } catch (err) {
    return handleDuplicateKeyError(err, res);
  }
});

router.post('/api/users/pending-admins/:id/reject', authenticateToken, requireRole('superAdmin'), validateIdParam(), async (req, res) => {
  try {
    const pending = await usersRepo.findPendingRegistrationById(req.params.id);
    if (!pending) {
      return res.status(404).json({ success: false, message: 'Pending Admin registration request not found.' });
    }
    const updated = await usersRepo.updatePendingRegistration(pending.id, {
      approvalStatus: 'rejected',
      rejectionReason: String(req.body?.reason || '').trim(),
      reviewedBy: req.user.id,
      reviewedAt: new Date(),
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    });
    res.json({
      success: true,
      message: `Admin registration for @${updated.username} rejected.`,
      request: serializePendingAdminRequest(updated)
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.delete('/api/users/pending-admins/:id', authenticateToken, requireRole('superAdmin'), validateIdParam(), async (req, res) => {
  try {
    const pending = await usersRepo.findPendingRegistrationById(req.params.id);
    if (!pending) {
      return res.status(404).json({ success: false, message: 'Pending Admin registration request not found.' });
    }
    const clerkRemoval = await deleteClerkAccountBeforeDbRemoval(pending, res);
    if (!clerkRemoval.ok) return;

    await usersRepo.deletePendingRegistrationById(pending.id);
    res.json({
      success: true,
      clerkDeleted: clerkRemoval.deleted,
      message: clerkRemoval.deleted
        ? 'Pending Admin registration and linked Clerk account removed.'
        : 'Pending Admin registration request removed.'
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Users / Staff CRUD
router.get('/api/users', authenticateToken, requireRole('superAdmin', 'admin'), async (req, res) => {
  try {
    let users;
    if (req.user.role === 'superAdmin') {
      users = await usersRepo.listAllUsers();
    } else {
      const myId = String(req.user.id);
      const storeCandidates = await usersRepo.listStoreUsers(myId);
      users = storeCandidates.filter((u) => {
        if (String(u.id) === myId) return true;
        if (!SUB_USER_ROLES.includes(u.role)) return false;
        const owner = u.ownerId ? String(u.ownerId) : (u.createdBy ? String(u.createdBy) : '');
        return owner === myId;
      });
    }
    users.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    res.json({ success: true, count: users.length, users: users.map(buildUserPayload) });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

router.post('/api/users', authenticateToken, requireRole('superAdmin', 'admin'), async (req, res) => {
  try {
    const { name, username, email, password, role, phone, isActive, ownerId } = req.body;
    if (typeof name !== 'string' || !name.trim() || typeof username !== 'string' || !username.trim() || typeof password !== 'string') {
      return res.status(400).json({ success: false, message: 'Name, username, and password are required' });
    }
    if (name.trim().length > 120) {
      return res.status(400).json({ success: false, message: 'Name cannot exceed 120 characters' });
    }
    if (password.length < 6 || password.length > 128) {
      return res.status(400).json({ success: false, message: 'Password must be between 6 and 128 characters long' });
    }

    const targetRole = normalizeRole(role || 'cashier');
    if (!targetRole || !ALL_ROLES.includes(targetRole)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid role. Allowed roles: superAdmin, admin, manager, cashier, accountant.'
      });
    }
    if (req.user.role === 'admin' && !SUB_USER_ROLES.includes(targetRole)) {
      return res.status(403).json({
        success: false,
        message: 'Admins can only add Manager, Cashier, or Accountant sub-users. Only Super Admin can create or approve Admin accounts.'
      });
    }

    const cleanUsername = username.toLowerCase().trim();
    if (cleanUsername.length < 3 || /\s/.test(cleanUsername)) {
      return res.status(400).json({ success: false, message: 'Username must be at least 3 characters with no spaces' });
    }
    const usernameReservation = await findUsernameReservation(cleanUsername);
    if (usernameReservation.taken) {
      return res.status(409).json({
        success: false,
        message: usernameReservation.reason === 'pending'
          ? 'This username is reserved by a pending Admin registration. Please choose a unique username.'
          : 'Username is already taken. Username must be unique.'
      });
    }

    const cleanEmail = email ? normalizeEmail(email) : '';
    if (cleanEmail) {
      if (!isValidEmail(cleanEmail)) {
        return res.status(400).json({ success: false, message: 'Please enter a valid email address' });
      }
      const existingEmail = await usersRepo.findUserByEmail(cleanEmail);
      if (existingEmail) {
        return res.status(409).json({ success: false, message: 'Email is already registered to another user' });
      }
      const pendingEmailConflict = await usersRepo.findPendingRegistrationByClerkOrEmail({ email: cleanEmail });
      if (pendingEmailConflict && (pendingEmailConflict.approvalStatus || 'pending') === 'pending') {
        return res.status(409).json({
          success: false,
          message: 'This email is reserved by a pending Admin registration awaiting Super Admin approval.'
        });
      }
    }

    let resolvedOwnerId = null;
    if (SUB_USER_ROLES.includes(targetRole)) {
      if (req.user.role === 'admin') {
        resolvedOwnerId = req.user.id;
      } else if (ownerId) {
        const ownerUser = await usersRepo.findUserById(ownerId);
        if (!ownerUser || !STAFF_MANAGER_ROLES.includes(ownerUser.role)) {
          return res.status(400).json({ success: false, message: 'Assigned store owner must be an Admin or Super Admin.' });
        }
        resolvedOwnerId = ownerUser.id;
      } else {
        resolvedOwnerId = req.user.id;
      }
    }

    const nextIsActive = isActive !== undefined ? Boolean(isActive) : true;
    if (req.user.role === 'admin' && SUB_USER_ROLES.includes(targetRole) && nextIsActive) {
      const storeSub = req.subscription || (await resolveRequestSubscription(req.user));
      if (storeSub && storeSub.maxStaff !== null && storeSub.maxStaff !== undefined) {
        const currentSubUsers = await countStoreSubUsers(req.user.id, { activeOnly: true });
        if (currentSubUsers >= storeSub.maxStaff) {
          return res.status(403).json({
            success: false,
            code: 'STAFF_LIMIT_REACHED',
            limit: storeSub.maxStaff,
            currentCount: currentSubUsers,
            message: storeSub.maxStaff === 0
              ? `Sub-user creation is not allowed on ${storeSub.planName} (0 sub-users). Upgrade to Standard or Enterprise to add staff.`
              : `Staff limit reached (${currentSubUsers}/${storeSub.maxStaff} active ${storeSub.maxStaff === 1 ? 'sub-user' : 'sub-users'} on ${storeSub.planName}). Upgrade your plan to add more staff.`
          });
        }
      }
    }

    const cleanPhone = phone ? normalizePhone(phone) : '';
    const newUser = await usersRepo.createUser({
      name: name.trim(),
      username: cleanUsername,
      email: cleanEmail,
      password,
      role: targetRole,
      ownerId: resolvedOwnerId,
      createdBy: req.user.id,
      approvedBy: targetRole === 'admin' ? req.user.id : null,
      approvedAt: targetRole === 'admin' ? new Date() : null,
      phone: cleanPhone,
      emailVerified: false,
      phoneVerified: false,
      isVerified: true,
      verifiedAt: new Date(),
      isActive: nextIsActive
    });

    if (targetRole === 'admin') {
      await initializeTrialSubscriptionForUser(newUser.id, {
        actorUser: req.user,
        note: '15-day free trial started upon Admin creation'
      });
    }

    res.status(201).json({
      success: true,
      message: 'User added successfully',
      user: buildUserPayload(newUser)
    });
  } catch (err) {
    return handleDuplicateKeyError(err, res);
  }
});

router.put('/api/users/:id', authenticateToken, requireRole('superAdmin', 'admin'), validateIdParam(), async (req, res) => {
  try {
    const { name, username, email, role, phone, isActive, password, ownerId } = req.body;
    const user = await usersRepo.findUserById(req.params.id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const isSelf = String(user.id) === String(req.user.id);
    if (req.user.role === 'admin' && !isSelf) {
      const owner = user.ownerId ? String(user.ownerId) : (user.createdBy ? String(user.createdBy) : '');
      if (!SUB_USER_ROLES.includes(user.role) || owner !== String(req.user.id)) {
        return res.status(403).json({
          success: false,
          message: 'Access denied: Admins can only manage their own Manager, Cashier, and Accountant sub-users.'
        });
      }
    }

    if (username !== undefined && String(username).toLowerCase().trim() !== user.username) {
      return res.status(400).json({
        success: false,
        message: 'Username cannot be changed after creation and must remain unique.'
      });
    }

    const normalizedNextRole = role !== undefined && role !== '' ? normalizeRole(role) : null;
    if (role !== undefined && role !== '' && (!normalizedNextRole || !ALL_ROLES.includes(normalizedNextRole))) {
      return res.status(400).json({
        success: false,
        message: 'Invalid role. Allowed roles: superAdmin, admin, manager, cashier, accountant.'
      });
    }

    if (req.user.role === 'admin') {
      if (isSelf) {
        if (normalizedNextRole && normalizedNextRole !== user.role) {
          return res.status(403).json({ success: false, message: 'You cannot change your own role.' });
        }
        if (isActive === false) {
          return res.status(400).json({ success: false, message: 'You cannot deactivate your own logged-in account.' });
        }
      } else if (normalizedNextRole && !SUB_USER_ROLES.includes(normalizedNextRole)) {
        return res.status(403).json({
          success: false,
          message: 'Admins can only assign Manager, Cashier, or Accountant roles.'
        });
      }
    }

    if (req.user.role === 'superAdmin') {
      if (isSelf && isActive === false) {
        return res.status(400).json({
          success: false,
          message: 'You cannot deactivate your own logged-in Super Admin account.'
        });
      }
      if (user.role === 'superAdmin' && (isActive === false || (normalizedNextRole && normalizedNextRole !== 'superAdmin'))) {
        const superAdmins = await usersRepo.listUsersByRoles(['superAdmin']);
        const activeCount = superAdmins.filter((u) => u.isActive).length;
        if (activeCount <= 1) {
          return res.status(400).json({
            success: false,
            message: 'Cannot deactivate or demote the last active Super Admin account'
          });
        }
      }
    }

    const patch = {};
    if (email !== undefined) {
      const cleanEmail = normalizeEmail(email);
      if (cleanEmail) {
        if (!isValidEmail(cleanEmail)) {
          return res.status(400).json({ success: false, message: 'Please enter a valid email address' });
        }
        const conflict = await usersRepo.findUserByEmail(cleanEmail);
        if (conflict && String(conflict.id) !== String(user.id)) {
          return res.status(400).json({ success: false, message: 'Email is already in use by another user' });
        }
      }
      if (cleanEmail !== (user.email || '')) {
        patch.email = cleanEmail;
        patch.emailVerified = false;
      }
    }

    if (name !== undefined) {
      if (typeof name !== 'string' || !name.trim() || name.trim().length > 120) {
        return res.status(400).json({ success: false, message: 'Name must be between 1 and 120 characters.' });
      }
      patch.name = name.trim();
    }

    const effectiveRole = normalizedNextRole || user.role;
    if (normalizedNextRole) {
      patch.role = normalizedNextRole;
      if (!SUB_USER_ROLES.includes(normalizedNextRole)) {
        patch.ownerId = null;
      } else if (!user.ownerId) {
        patch.ownerId = req.user.id;
      }
    }
    if (req.user.role === 'superAdmin' && ownerId !== undefined && SUB_USER_ROLES.includes(effectiveRole)) {
      if (ownerId) {
        const ownerUser = await usersRepo.findUserById(ownerId);
        if (!ownerUser || !STAFF_MANAGER_ROLES.includes(ownerUser.role)) {
          return res.status(400).json({ success: false, message: 'Assigned store owner must be an Admin or Super Admin.' });
        }
        patch.ownerId = ownerUser.id;
      } else {
        patch.ownerId = req.user.id;
      }
    }
    if (phone !== undefined) {
      if (typeof phone !== 'string' && typeof phone !== 'number') {
        return res.status(400).json({ success: false, message: 'Invalid phone number format.' });
      }
      const rawPhone = String(phone).trim();
      const cleanPhone = rawPhone ? normalizePhone(rawPhone) : '';
      if (cleanPhone && !isValidPhone(cleanPhone)) {
        return res.status(400).json({ success: false, message: 'Please enter a valid mobile number (10 to 15 digits).' });
      }
      if (cleanPhone !== (user.phone || '')) {
        patch.phone = cleanPhone;
        patch.phoneVerified = false;
      }
    }
    if (isActive !== undefined) {
      const nextActive = Boolean(isActive);
      if (req.user.role === 'admin' && !isSelf && nextActive && !user.isActive && SUB_USER_ROLES.includes(effectiveRole)) {
        const storeSub = req.subscription || (await resolveRequestSubscription(req.user));
        if (storeSub && storeSub.maxStaff !== null && storeSub.maxStaff !== undefined) {
          const currentSubUsers = await countStoreSubUsers(req.user.id, {
            excludeUserId: user.id,
            activeOnly: true
          });
          if (currentSubUsers >= storeSub.maxStaff) {
            return res.status(403).json({
              success: false,
              code: 'STAFF_LIMIT_REACHED',
              limit: storeSub.maxStaff,
              currentCount: currentSubUsers,
              message: storeSub.maxStaff === 0
                ? `Sub-user accounts are not allowed on ${storeSub.planName} (0 sub-users). Upgrade to Standard or Enterprise to activate staff.`
                : `Staff limit reached (${currentSubUsers}/${storeSub.maxStaff} active ${storeSub.maxStaff === 1 ? 'sub-user' : 'sub-users'} on ${storeSub.planName}). Upgrade your plan to reactivate this staff user.`
            });
          }
        }
      }
      patch.isActive = nextActive;
    }
    if (password !== undefined && password !== null && String(password).trim().length > 0) {
      if (typeof password !== 'string') {
        return res.status(400).json({ success: false, message: 'Password must be a text string.' });
      }
      const trimmedPass = password.trim();
      if (trimmedPass.length < 6 || trimmedPass.length > 128) {
        return res.status(400).json({ success: false, message: 'Password must be between 6 and 128 characters long' });
      }
      patch.password = trimmedPass;
    }

    const updated = await usersRepo.updateUser(user.id, patch);
    res.json({ success: true, message: 'User updated successfully', user: buildUserPayload(updated) });
  } catch (err) {
    return handleDuplicateKeyError(err, res);
  }
});

router.delete('/api/users/:id', authenticateToken, requireRole('superAdmin', 'admin'), validateIdParam(), async (req, res) => {
  try {
    if (String(req.user.id) === String(req.params.id)) {
      return res.status(400).json({ success: false, message: 'You cannot delete your own logged-in account' });
    }
    const user = await usersRepo.findUserById(req.params.id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    if (req.user.role === 'admin') {
      const owner = user.ownerId ? String(user.ownerId) : (user.createdBy ? String(user.createdBy) : '');
      if (!SUB_USER_ROLES.includes(user.role) || owner !== String(req.user.id)) {
        return res.status(403).json({
          success: false,
          message: 'Access denied: Admins can only delete their own Manager, Cashier, and Accountant sub-users.'
        });
      }
    }
    if (user.role === 'superAdmin') {
      const superAdmins = await usersRepo.listUsersByRoles(['superAdmin']);
      if (superAdmins.length <= 1) {
        return res.status(400).json({ success: false, message: 'Cannot delete the only Super Admin account' });
      }
    }
    const clerkRemoval = await deleteClerkAccountBeforeDbRemoval(user, res);
    if (!clerkRemoval.ok) return;

    await usersRepo.deleteUserById(user.id);
    res.json({
      success: true,
      clerkDeleted: clerkRemoval.deleted,
      message: clerkRemoval.deleted
        ? 'User removed from database and Clerk successfully'
        : 'Staff member removed successfully'
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

export default router;
