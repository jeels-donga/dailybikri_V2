import jwt from 'jsonwebtoken';
import { getJwtSecret } from '../config/env.js';
import * as usersRepo from '../repositories/usersRepo.js';
import { getOrCreateStoreSubscription } from '../services/subscriptionService.js';
import { isValidId } from '../lib/ids.js';
import { getStoreUserId } from '../../server/utils/authHelpers.js';
import { getClerkConfig, resolveClerkUserId } from '../../server/utils/clerkAuth.js';
import {
  MODULE_LABELS,
  getPlanDefinition,
  getRequiredPlanForModule,
  isModuleUnlockedForSubscription
} from '../../shared/subscriptionPlans.js';

export const BILLING_WRITE_ROLES = ['superAdmin', 'admin', 'manager', 'cashier'];
export const MANAGEMENT_ROLES = ['superAdmin', 'admin', 'manager'];
export const RECONCILIATION_ROLES = ['superAdmin', 'admin', 'manager', 'accountant'];
export const PURCHASE_READ_ROLES = ['superAdmin', 'admin', 'manager', 'accountant'];
export const PURCHASE_ENTRY_ROLES = ['superAdmin', 'admin', 'manager'];
export const EXPENSE_ROLES = ['superAdmin', 'admin', 'manager', 'accountant'];
export const ATTACHMENT_ROLES = ['superAdmin', 'admin', 'manager', 'accountant'];
export const CASH_BANK_ROLES = ['superAdmin', 'admin', 'manager', 'accountant'];
export const ACCOUNTING_ROLES = ['superAdmin', 'admin', 'manager', 'accountant'];
export const ROJGAR_ROLES = ['superAdmin', 'admin', 'manager', 'accountant'];

export async function resolveAuthenticatedUserFromRequest(req) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (token) {
    try {
      const decoded = jwt.verify(token, getJwtSecret());
      const user = await usersRepo.findUserById(decoded.id);
      return { user, hasCredentials: true, viaClerk: false };
    } catch {
      // Fall through to Clerk session verification when bearer token is a Clerk JWT
    }
  }

  const clerkCfg = getClerkConfig();
  if (clerkCfg.enabled) {
    const clerkUserId = await resolveClerkUserId(req, clerkCfg);
    if (clerkUserId) {
      const user = await usersRepo.findUserByClerkId(clerkUserId);
      return { user, hasCredentials: true, viaClerk: true, clerkUserId };
    }
  }

  return { user: null, hasCredentials: Boolean(token), viaClerk: false };
}

export async function resolveRequestSubscription(user) {
  if (!user) return null;
  if (user.role === 'superAdmin') {
    const { subscription } = await getOrCreateStoreSubscription(user.id, { storeOwner: user });
    return subscription;
  }
  const storeUserId = getStoreUserId(user);
  const storeOwner = String(storeUserId) === String(user.id) ? user : null;
  const { subscription } = await getOrCreateStoreSubscription(storeUserId, { storeOwner });
  return subscription;
}

function resolveApiModuleForPath(reqPath = '') {
  const pathStr = String(reqPath || '').toLowerCase();
  if (pathStr.startsWith('/api/reports/gstr1') || pathStr.startsWith('/api/dashboard/stats')) return 'analytics';
  if (
    pathStr.startsWith('/api/purchases') ||
    pathStr.startsWith('/api/purchase-returns') ||
    pathStr.startsWith('/api/purchase-payments') ||
    pathStr.startsWith('/api/reports/purchases')
  ) return 'purchases';
  if (pathStr.startsWith('/api/suppliers')) return 'suppliers';
  if (pathStr.startsWith('/api/rojgar')) return 'rojgar';
  if (
    pathStr.startsWith('/api/expenses') ||
    pathStr.startsWith('/api/expense-categories') ||
    pathStr.startsWith('/api/recurring-expenses') ||
    pathStr.startsWith('/api/reports/expenses')
  ) return 'expenses';
  if (
    pathStr.startsWith('/api/financial-accounts') ||
    pathStr.startsWith('/api/cash-bank-transactions') ||
    pathStr.startsWith('/api/cash-bank-book') ||
    pathStr.startsWith('/api/daily-closings')
  ) return 'cashBank';
  if (
    pathStr.startsWith('/api/chart-of-accounts') ||
    pathStr.startsWith('/api/journal-entries') ||
    pathStr.startsWith('/api/debit-credit-notes') ||
    pathStr.startsWith('/api/accounting')
  ) return 'accounting';
  return null;
}

async function enforceSubscriptionGuards(req, res) {
  if (!req.user) return true;
  const subscription = await resolveRequestSubscription(req.user);
  req.subscription = subscription;
  if (!subscription || subscription.isPlatformAdmin) return true;

  const reqPath = String(req.originalUrl || req.path || '').split('?')[0].toLowerCase();
  const isExempt = reqPath.startsWith('/api/auth/') || reqPath.startsWith('/api/subscription');

  if (!isExempt && subscription.isExpired && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    res.status(402).json({
      success: false,
      code: 'SUBSCRIPTION_EXPIRED',
      message: subscription.isTrial
        ? 'Your 15-day free trial has expired. Please upgrade to a paid plan to continue billing and editing.'
        : 'Your subscription plan has expired. Please renew or upgrade your plan to continue billing and editing.',
      subscription
    });
    return false;
  }

  const moduleKey = resolveApiModuleForPath(reqPath);
  if (moduleKey && !isModuleUnlockedForSubscription(moduleKey, subscription)) {
    const requiredPlan = getRequiredPlanForModule(moduleKey);
    const requiredPlanDef = getPlanDefinition(requiredPlan);
    res.status(403).json({
      success: false,
      code: 'PLAN_UPGRADE_REQUIRED',
      module: moduleKey,
      requiredPlan,
      message: `${MODULE_LABELS[moduleKey] || 'This feature'} requires the ${requiredPlanDef.name} or higher.`,
      subscription
    });
    return false;
  }
  return true;
}

export const authenticateToken = async (req, res, next) => {
  try {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    const resolved = await resolveAuthenticatedUserFromRequest(req);
    if (!resolved.hasCredentials && !token) {
      return res.status(401).json({ success: false, message: 'Authentication required. No token provided.' });
    }
    const { user, viaClerk } = resolved;
    if (!user) {
      return res.status(403).json({
        success: false,
        message: viaClerk
          ? 'Your Admin account is awaiting Super Admin approval.'
          : 'Invalid or expired token.'
      });
    }
    if (!user.isActive || user.isVerified === false) {
      return res.status(403).json({
        success: false,
        message: user.isVerified === false
          ? 'Account verification is required before accessing the register.'
          : 'User account is inactive or no longer exists.'
      });
    }
    req.user = user;
    const allowed = await enforceSubscriptionGuards(req, res);
    if (!allowed) return;
    next();
  } catch {
    return res.status(403).json({ success: false, message: 'Invalid or expired token.' });
  }
};

export const optionalAuth = async (req, res, next) => {
  try {
    const resolved = await resolveAuthenticatedUserFromRequest(req);
    const user = resolved.user;
    req.user = user && user.isActive && user.isVerified !== false ? user : null;
  } catch {
    req.user = null;
  }
  if (req.user) {
    try {
      const allowed = await enforceSubscriptionGuards(req, res);
      if (!allowed) return;
    } catch {
      // Allow fallback if subscription lookup hits transient issue on optionalAuth
    }
  }
  next();
};

export const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return res.status(403).json({ success: false, message: 'Access denied: Insufficient permissions.' });
  }
  next();
};

export const validateIdParam = (...paramNames) => {
  const names = paramNames.length > 0 ? paramNames : ['id'];
  return (req, res, next) => {
    for (const paramName of names) {
      if (!isValidId(req.params?.[paramName])) {
        return res.status(404).json({ success: false, message: 'Resource not found or invalid ID.' });
      }
    }
    next();
  };
};
