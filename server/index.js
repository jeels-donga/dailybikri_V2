import express from 'express';
import cors from 'cors';
import compression from 'compression';
import zlib from 'zlib';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { clerkMiddleware } from '@clerk/express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distPath = path.join(__dirname, '../dist');

import Product from './models/Product.js';
import InventoryUnit from './models/InventoryUnit.js';
import Customer from './models/Customer.js';
import Invoice from './models/Invoice.js';
import SellReturn from './models/SellReturn.js';
import KhataEntry from './models/KhataEntry.js';
import Settings from './models/Settings.js';
import User from './models/User.js';
import PendingRegistration from './models/PendingRegistration.js';
import PasswordReset from './models/PasswordReset.js';
import BankSettlement from './models/BankSettlement.js';
import RecurringInvoice from './models/RecurringInvoice.js';
import Supplier from './models/Supplier.js';
import SupplierLedgerEntry from './models/SupplierLedgerEntry.js';
import Purchase from './models/Purchase.js';
import PurchaseReturn from './models/PurchaseReturn.js';
import PurchasePayment from './models/PurchasePayment.js';
import ExpenseCategory from './models/ExpenseCategory.js';
import Expense from './models/Expense.js';
import RecurringExpense from './models/RecurringExpense.js';
import FinancialAccount from './models/FinancialAccount.js';
import CashBankTransaction from './models/CashBankTransaction.js';
import DailyClosing from './models/DailyClosing.js';
import LedgerAccount from './models/LedgerAccount.js';
import JournalEntry from './models/JournalEntry.js';
import AccountNote from './models/AccountNote.js';
import RojgarWorker from './models/RojgarWorker.js';
import RojgarEntry from './models/RojgarEntry.js';
import RojgarWorkerDocument from './models/RojgarWorkerDocument.js';
import Subscription from './models/Subscription.js';
import SubscriptionRequest from './models/SubscriptionRequest.js';
import SupportRequest from './models/SupportRequest.js';
import {
  SHOW_PUBLIC_PRICING_PAGE,
  SUBSCRIPTION_PLANS,
  TRIAL_DAYS,
  TRIAL_PLAN_DEFINITION,
  MODULE_LABELS,
  getPlanDefinition,
  getPlanDurationOption,
  getRequiredPlanForModule,
  getModuleForSetting,
  isModuleUnlockedForSubscription,
  isSettingAllowedForSubscription,
  normalizePlanTier,
  normalizeBillingCycle
} from '../shared/subscriptionPlans.js';
import {
  initializeTrialSubscriptionForUser,
  getOrCreateStoreSubscription,
  activateStoreSubscription,
  extendTrialSubscription,
  updateStoreSubscriptionStatus,
  countStoreSubUsers,
  getStoreStaffCounts,
  getStoreSubscriptionsForUsers
} from './utils/subscriptionService.js';
import { enableQueryLogging } from './utils/queryLogger.js';
import {
  computeDueDate,
  computeAgingSummary,
  computeGstr1Report,
  evaluateCustomerCreditLimit,
  isRegisteredCustomerId,
  sanitizeCustomerName,
  buildInvoiceReminderMessage
} from '../shared/invoiceAutomation.js';
import {
  computePurchaseAgingSummary,
  computePurchaseHistoryReport
} from '../shared/purchaseAutomation.js';
import {
  computeSupplierLedgerStatement,
  computeSupplierOutstandingSummary,
  computeSupplierPaymentHistory,
  computeSupplierPurchaseHistory
} from '../shared/supplierAutomation.js';
import {
  computeExpenseBreakdown,
  computeDailyMonthlyExpenses,
  computeExpenseCategorySummary,
  computeExpenseReport
} from '../shared/expenseAutomation.js';
import {
  computeDailyClosingSummary,
  mapModeToBookChannel
} from '../shared/cashBankAutomation.js';
import {
  ensureDefaultAccountsForUser,
  loadUserCashBankSnapshot,
  resolveKhataPaymentAccountForUser,
  syncStoredAccountBalances,
  createCashBankTransactionForUser,
  closeDailyRegisterForUser
} from './utils/cashBankService.js';
import {
  ACCOUNT_TYPES,
  computeGeneralLedger,
  computeTrialBalance,
  computeProfitAndLoss,
  computeBalanceSheet
} from '../shared/accountingAutomation.js';
import {
  ensureDefaultChartOfAccountsForUser,
  createJournalEntryForUser,
  updateJournalEntryForUser,
  createAccountNoteForUser,
  deleteAccountNoteForUser,
  loadUserAccountingSnapshot
} from './utils/accountingService.js';
import {
  ensureDefaultExpenseCategoriesForUser,
  createExpenseForUser,
  updateExpenseForUser,
  generateExpenseFromRecurring,
  resolveExpenseMediaUrls,
  runDueRecurringExpensesForUser
} from './utils/expenseService.js';
import {
  createRojgarWorkerForUser,
  updateRojgarWorkerForUser,
  deleteRojgarWorkerForUser,
  markAttendanceForUser,
  createRojgarTransactionForUser,
  updateRojgarEntryForUser,
  deleteRojgarEntryForUser,
  listRojgarWorkerDocuments,
  addRojgarWorkerDocument,
  deleteRojgarWorkerDocument,
  resolveWorkerDocumentAccessPayload,
  resolveWorkerMediaUrls
} from './utils/rojgarService.js';
import {
  createPurchaseForUser,
  updatePurchaseForUser,
  deletePurchaseForUser,
  recordPurchasePaymentForUser,
  updatePurchasePaymentForUser,
  deletePurchasePaymentForUser,
  createPurchaseReturnForUser,
  deletePurchaseReturnForUser,
  recalculateSupplierBalance,
  parseDateOrNow
} from './utils/purchaseService.js';
import {
  addUnitCostForUser,
  allocateUnitsForSale,
  createOpeningUnitsForUser,
  deleteUnitCostForUser,
  deleteUnitForUser,
  releaseUnitsFromSale,
  restockUnitsFromSellReturn,
  revertUnitsFromSellReturn,
  stampInvoiceRefOnSoldUnits,
  updateUnitDetailsForUser
} from './utils/unitService.js';
import {
  MAX_ATTACHMENTS_PER_PARENT,
  assertAttachmentParent,
  addAttachmentForUser,
  deleteAttachmentForUser,
  deleteAttachmentsForParent,
  getAttachmentForUser,
  listAttachmentsForParent,
  resolveAttachmentAccessPayload,
  sanitizeParentId,
  sanitizeParentType
} from './utils/attachmentService.js';
import {
  createPresignedUpload,
  deleteS3Object,
  deleteS3Objects,
  extractS3KeyFromRef,
  isS3Configured,
  resolveMediaReadUrl
} from './utils/s3Storage.js';
import { normalizeTrackingType, TRACKING_TYPES } from '../shared/unitTracking.js';
import {
  NON_STOCK_PRODUCT_TYPES,
  isStockTrackedProduct,
  isValidProductTypeInput,
  normalizeProductType,
  productTypeRequiresStock
} from '../shared/productTypes.js';
import { resolveDefaultBankAccount } from '../shared/a4InvoiceTemplate.js';
import {
  applyInvoicePaymentRecord,
  dispatchInvoiceReminder,
  runAutoRemindersForUser,
  importAndReconcileSettlements,
  reconcileSettlementToInvoice,
  rescorePendingSettlements,
  generateInvoiceFromRecurring,
  runDueRecurringForUser
} from './utils/invoiceAutomationService.js';
import {
  OTP_TTL_MS,
  RESEND_COOLDOWN_MS,
  normalizeEmail,
  isValidEmail,
  normalizePhone,
  isValidPhone,
  getPhoneLookupVariants,
  generateOtp,
  hashOtp,
  sendEmailOtp,
  sendMobileOtp
} from './utils/otpDelivery.js';
import { isRetryableExternalError } from './utils/externalRequest.js';
import {
  cacheGet,
  cacheSet,
  invalidateStoreCache,
  storeCacheKey
} from './utils/cacheService.js';
import {
  enqueueBackgroundJob,
  executeJobAttempt,
  getBackgroundJob,
  getExpectedWorkerSecret,
  listFailedBackgroundJobs,
  registerJobHandlers,
  serializeBackgroundJob
} from './utils/backgroundJobs.js';
import {
  ALL_ROLES,
  SUB_USER_ROLES,
  STAFF_MANAGER_ROLES,
  normalizeRole,
  getStoreUserId,
  buildUserPayload,
  issueAuthToken,
  verifyOtpRecord,
  issuePasswordResetToken,
  verifyPasswordResetToken,
  buildPasswordResetState
} from './utils/authHelpers.js';
import {
  getClerkConfig,
  clerkAuthService,
  resolveClerkUserId,
  resolveClerkSessionAuth,
  extractClerkUserProfile,
  sanitizeUsernameCandidate,
  deleteLinkedClerkUser,
  isClerkInvalidPasswordError,
  isClerkNoPasswordError
} from './utils/clerkAuth.js';
import { importBulkProducts } from './utils/bulkProductImport.js';
import { resolveLatestApkInfo } from './utils/apkRelease.js';
import {
  getPublicSupportConfig,
  validateSupportSubmission,
  generateSupportTicketNumber,
  notifySupportDesk
} from './utils/supportService.js';
import {
  resolveJwtSecret,
  escapeRegex,
  validateImageLogoUrl,
  validateProductPhotoUrl,
  resolveProductPhotoPayload,
  pickAllowedFields,
  sendSafeError,
  sanitizeRequestInputs,
  securityHeaders,
  buildCorsOptions,
  createRateLimiter
} from './utils/security.js';
import { paginateListResponses, paginateRows } from './utils/listPagination.js';
import { acquireSchedulerLock, releaseSchedulerLock } from './utils/schedulerLock.js';

function loadLocalEnvIfPresent() {
  if (process.env.VERCEL || process.env.NODE_ENV === 'test') return;
  const envPath = path.join(__dirname, '../.env');
  if (!fs.existsSync(envPath)) return;
  try {
    const content = fs.readFileSync(envPath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch {
    // Ignore .env read failures when environment variables are injected by the host
  }
}

loadLocalEnvIfPresent();

const app = express();
app.disable('x-powered-by');
enableQueryLogging(app);
const shouldTrustProxy =
  Boolean(process.env.VERCEL) ||
  process.env.NODE_ENV === 'test' ||
  process.env.TRUST_PROXY === '1' ||
  process.env.TRUST_PROXY === 'true';
app.set('trust proxy', shouldTrustProxy ? 1 : false);
const PORT = process.env.PORT || 5001;
const MONGODB_URI = process.env.MONGODB_URI;
const JWT_SECRET = resolveJwtSecret();

function normalizeLeanDoc(doc) {
  if (!doc || typeof doc !== 'object') return doc;
  if (typeof doc.toJSON === 'function') return doc.toJSON();
  const { _id, __v, ...rest } = doc;
  return _id !== undefined ? { ...rest, id: rest.id || String(_id) } : rest;
}

async function execLean(query) {
  if (!query) return query;
  const res = typeof query.lean === 'function' ? await query.lean() : await query;
  return Array.isArray(res) ? res.map(normalizeLeanDoc) : normalizeLeanDoc(res);
}

async function resolveProductMediaUrls(product) {
  const obj = normalizeLeanDoc(product);
  if (!obj || !isS3Configured()) return obj;
  const list = Array.isArray(obj.photoUrls) ? obj.photoUrls : [];
  const needsSingle = Boolean(obj.photoUrl && String(obj.photoUrl).startsWith('s3://'));
  const needsList = list.some((u) => String(u || '').startsWith('s3://'));
  if (!needsSingle && !needsList) return obj;
  const resolvedList = await Promise.all(
    list.map((u) => (String(u || '').startsWith('s3://') ? resolveMediaReadUrl(u) : u))
  );
  const resolvedSingle = needsSingle
    ? await resolveMediaReadUrl(obj.photoUrl)
    : (obj.photoUrl || resolvedList[0] || '');
  return {
    ...obj,
    photoUrl: resolvedSingle,
    photoUrls: resolvedList.length > 0 ? resolvedList : (resolvedSingle ? [resolvedSingle] : [])
  };
}

async function resolveSettingsMediaUrls(settings) {
  const obj = normalizeLeanDoc(settings);
  if (!obj || !isS3Configured()) return obj;
  if (obj.logoUrl && String(obj.logoUrl).startsWith('s3://')) {
    return { ...obj, logoUrl: await resolveMediaReadUrl(obj.logoUrl) };
  }
  return obj;
}

function collectProductS3Keys(product) {
  if (!product || !isS3Configured()) return [];
  const rawList = [
    product.photoUrl,
    ...(Array.isArray(product.photoUrls) ? product.photoUrls : [])
  ].filter(Boolean);
  const keys = new Set();
  for (const raw of rawList) {
    const key = extractS3KeyFromRef(raw);
    if (key) keys.add(key);
  }
  return [...keys];
}

app.use(securityHeaders);
app.use(compression({
  threshold: 1024,
  brotli: { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } }
}));
app.use(cors(buildCorsOptions()));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(sanitizeRequestInputs);

const apiRateLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 300,
  keyPrefix: 'api',
  message: 'Too many requests. Please slow down and try again shortly.'
});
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
const supportSubmitLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyPrefix: 'support_submit',
  message: 'Too many support requests submitted. Please wait a few minutes and try again.'
});

app.use('/api', apiRateLimiter);
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
  const origJson = res.json.bind(res);
  res.json = (body) => {
    const isProd = process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
    if (isProd && res.statusCode >= 500 && body && typeof body === 'object' && body.success === false) {
      if (body.message) {
        console.error(`[API ${res.statusCode}] ${req.method} ${req.originalUrl}:`, body.message);
      }
      return origJson({
        success: false,
        message: res.statusCode === 503 ? 'Service temporarily unavailable.' : 'Internal server error.'
      });
    }
    return origJson(body);
  };
  next();
});

// Public catalog responses are the same for every visitor. Allow a short
// browser and CDN cache; user data keeps the private, no-store default above.
function cachePublicResponse(res, seconds = 300) {
  res.set('Cache-Control', `public, max-age=${seconds}, s-maxage=${seconds}, stale-while-revalidate=60`);
  res.removeHeader('Pragma');
  res.removeHeader('Expires');
}

app.use('/api', paginateListResponses);
app.use((req, res, next) => {
  const clerkCfg = getClerkConfig();
  if (!clerkCfg.enabled) return next();
  return clerkMiddleware({
    publishableKey: clerkCfg.publishableKey,
    secretKey: clerkCfg.secretKey
  })(req, res, next);
});

const parsePositiveInt = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
};

const isServerlessRuntime = Boolean(
  process.env.VERCEL ||
  process.env.AWS_LAMBDA_FUNCTION_NAME ||
  process.env.FUNCTION_TARGET
);
const MONGO_MAX_POOL_SIZE = parsePositiveInt(
  process.env.MONGODB_MAX_POOL_SIZE,
  isServerlessRuntime ? 5 : 20
);
const MONGO_MIN_POOL_SIZE = Math.min(
  parsePositiveInt(process.env.MONGODB_MIN_POOL_SIZE, 0),
  MONGO_MAX_POOL_SIZE
);
const MONGO_MAX_IDLE_TIME_MS = parsePositiveInt(
  process.env.MONGODB_MAX_IDLE_TIME_MS,
  isServerlessRuntime ? 10000 : 30000
);

let cached = global.mongoose;
if (!cached) {
  cached = global.mongoose = { conn: null, promise: null };
}

const connectDB = async () => {
  if (cached.conn) {
    return cached.conn;
  }

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGODB_URI is not set in environment variables');
  }

  if (!cached.promise) {
    cached.promise = mongoose.connect(uri, {
      serverSelectionTimeoutMS: 5000,
      bufferCommands: false,
      maxPoolSize: MONGO_MAX_POOL_SIZE,
      minPoolSize: MONGO_MIN_POOL_SIZE,
      maxIdleTimeMS: MONGO_MAX_IDLE_TIME_MS
    }).then((m) => {
      console.log(
        `✅ [MongoDB Atlas Connected] Database connected successfully! (maxPoolSize=${MONGO_MAX_POOL_SIZE})`
      );
      return m;
    });
  }

  try {
    cached.conn = await cached.promise;
    return cached.conn;
  } catch (err) {
    cached.promise = null;
    throw err;
  }
};

// Immediate connect attempt for local dev
if (!process.env.VERCEL && process.env.NODE_ENV !== 'test') {
  connectDB().catch(e => console.warn('Local DB connect warning:', e.message));
}

// Ensure DB is connected for every incoming request (with fast fail & clear error response)
let adminSeeded = false;
const ensureDefaultAdmin = async () => {
  if (adminSeeded) return;
  try {
    const seedSuperPassword = String(process.env.DEFAULT_SUPERADMIN_PASSWORD || '').trim();
    const seedAdminPassword = String(process.env.DEFAULT_ADMIN_PASSWORD || '').trim();

    if (process.env.NODE_ENV !== 'test' && seedSuperPassword.length >= 6) {
      const superAdminExists = await User.findOne({ role: 'superAdmin' });
      if (!superAdminExists) {
        const superUsername = String(process.env.DEFAULT_SUPERADMIN_USERNAME || 'superadmin').trim().toLowerCase();
        const existingSuperUsername = await User.findOne({ username: superUsername });
        if (!existingSuperUsername) {
          await User.create({
            name: 'Super Admin',
            username: superUsername,
            password: seedSuperPassword,
            role: 'superAdmin',
            phone: '',
            isVerified: true,
            isActive: true
          });
          console.log(`⚡ [Auth Initialized] Seeded Super Admin: ${superUsername}`);
        }
      }
    }

    if (process.env.NODE_ENV !== 'test' && seedAdminPassword.length >= 6) {
      const userCount = await User.countDocuments();
      if (userCount === 0) {
        const adminUsername = String(process.env.DEFAULT_ADMIN_USERNAME || 'admin').trim().toLowerCase();
        const defaultAdmin = await User.create({
          name: 'Store Admin',
          username: adminUsername,
          password: seedAdminPassword,
          role: 'admin',
          phone: '',
          isVerified: true,
          isActive: true
        });
        await initializeTrialSubscriptionForUser(defaultAdmin._id, {
          note: '15-day free trial initialized for default store'
        });
        console.log(`⚡ [Auth Initialized] Seeded Store Admin: ${adminUsername}`);
      }
    }
    adminSeeded = true;
  } catch (err) {
    console.warn('⚠️ Admin seed check warning:', err.message);
  }
};

let legacyIndexesCleaned = false;
const cleanupLegacyIndexes = async () => {
  if (legacyIndexesCleaned) return;
  if (process.env.NODE_ENV === 'test' || mongoose.connection.readyState !== 1) {
    legacyIndexesCleaned = true;
    return;
  }
  try {
    const invColl = mongoose.connection.collection('invoices');
    const indexes = await invColl.indexes();
    const legacyUnique = indexes.find(i => i.name === 'invoiceNumber_1');
    if (legacyUnique) {
      await invColl.dropIndex('invoiceNumber_1');
      console.log('✅ [DB Index Migration] Dropped legacy global unique index invoiceNumber_1 from invoices collection');
    }
    legacyIndexesCleaned = true;
  } catch {
    legacyIndexesCleaned = true;
  }
};

function getRequestHostname(req) {
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  return rawHost.split(':')[0].toLowerCase();
}

// Public Android APK metadata & download endpoints (work without database connection)
app.get('/api/apk/latest', async (req, res) => {
  try {
    const info = await resolveLatestApkInfo({ requestHost: getRequestHostname(req) });
    const { localPath: _localPath, ...publicInfo } = info;
    cachePublicResponse(res);
    res.json({ success: true, apk: publicInfo });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Unable to load Android app release metadata.');
  }
});

app.get('/api/apk/download', async (req, res) => {
  try {
    const info = await resolveLatestApkInfo({ requestHost: getRequestHostname(req) });
    if (info.source === 'local' && info.localPath && fs.existsSync(info.localPath)) {
      const safeName = String(info.fileName || 'dailybikri.apk').replace(/[^a-zA-Z0-9._-]/g, '_');
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      if (info.sizeBytes) {
        res.setHeader('Content-Length', String(info.sizeBytes));
      }
      const stream = fs.createReadStream(info.localPath);
      stream.on('error', (streamErr) => {
        if (!res.headersSent) {
          sendSafeError(res, streamErr, 500, 'Unable to stream APK download.');
        } else {
          res.destroy(streamErr);
        }
      });
      stream.pipe(res);
      return;
    }

    if (info.hasDirectApk && info.directUrl && info.directUrl !== '/api/apk/download') {
      return res.redirect(302, info.directUrl);
    }

    return res.status(404).json({
      success: false,
      message: 'Direct APK file is not hosted on this server yet. Place an .apk in mobile/releases/ or set APK_DOWNLOAD_URL.',
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Unable to process APK download request.');
  }
});

// Public Pricing & Plan Catalog (works without database connection)
app.get(['/api/pricing', '/api/subscription/plans'], (_req, res) => {
  cachePublicResponse(res);
  res.json({
    success: true,
    trialDays: TRIAL_DAYS,
    trialPlan: TRIAL_PLAN_DEFINITION,
    plans: SUBSCRIPTION_PLANS,
    moduleLabels: MODULE_LABELS
  });
});

// Public Support contact configuration & topics (works without database connection)
app.get('/api/support', (_req, res) => {
  cachePublicResponse(res);
  res.json({ success: true, support: getPublicSupportConfig() });
});

// Load balancer health checks
app.get('/api/health', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({
    success: true,
    status: 'ok',
    uptimeSeconds: Math.round(process.uptime()),
    region: process.env.VERCEL_REGION || process.env.FLY_REGION || process.env.REGION || '',
    instance: process.env.HOSTNAME || ''
  });
});

app.get('/api/ready', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    await connectDB();
    if (mongoose.connection.readyState !== 1) {
      return res.status(503).json({ success: false, status: 'not_ready', database: 'disconnected' });
    }
    await Promise.race([
      mongoose.connection.db.command({ ping: 1 }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Database ping timeout')), 2000))
    ]);
    return res.json({ success: true, status: 'ready', database: 'connected' });
  } catch {
    return res.status(503).json({ success: false, status: 'not_ready', database: 'disconnected' });
  }
});

if (!SHOW_PUBLIC_PRICING_PAGE) {
  app.get(['/pricing', '/plans'], (_req, res) => {
    res.redirect(302, '/');
  });
}

app.use(async (req, res, next) => {
  try {
    await connectDB();
    await ensureDefaultAdmin();
    await cleanupLegacyIndexes();
    next();
  } catch (err) {
    console.error('❌ [Database Connection Error]:', err.message);
    return sendSafeError(
      res,
      err,
      503,
      'Database service temporarily unavailable. Please try again shortly.'
    );
  }
});

// --- AUTHENTICATION & ACCESS CONTROL MIDDLEWARES ---
async function resolveAuthenticatedUserFromRequest(req) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (token) {
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      const user = await User.findById(decoded.id);
      return { user, hasCredentials: true, viaClerk: false };
    } catch {
      // Fall through to Clerk session verification when bearer token is a Clerk JWT
    }
  }

  const clerkCfg = getClerkConfig();
  if (clerkCfg.enabled) {
    const clerkUserId = await resolveClerkUserId(req, clerkCfg);
    if (clerkUserId) {
      const user = await User.findOne({ clerkUserId });
      return { user, hasCredentials: true, viaClerk: true, clerkUserId };
    }
  }

  return { user: null, hasCredentials: Boolean(token), viaClerk: false };
}

async function resolveRequestSubscription(user) {
  if (!user) return null;
  if (user.role === 'superAdmin') {
    const { subscription } = await getOrCreateStoreSubscription(user._id, { storeOwner: user });
    return subscription;
  }
  const storeUserId = getStoreUserId(user);
  const storeOwner = String(storeUserId) === String(user._id) ? user : null;
  const { subscription } = await getOrCreateStoreSubscription(storeUserId, { storeOwner });
  return subscription;
}

function resolveApiModuleForPath(reqPath = '') {
  const pathStr = String(reqPath || '').toLowerCase();
  if (
    pathStr.startsWith('/api/reports/gstr1') ||
    pathStr.startsWith('/api/dashboard/stats')
  ) {
    return 'analytics';
  }
  if (
    pathStr.startsWith('/api/purchases') ||
    pathStr.startsWith('/api/purchase-returns') ||
    pathStr.startsWith('/api/purchase-payments') ||
    pathStr.startsWith('/api/reports/purchases')
  ) {
    return 'purchases';
  }
  if (pathStr.startsWith('/api/suppliers')) {
    return 'suppliers';
  }
  if (pathStr.startsWith('/api/rojgar')) {
    return 'rojgar';
  }
  if (
    pathStr.startsWith('/api/expenses') ||
    pathStr.startsWith('/api/expense-categories') ||
    pathStr.startsWith('/api/recurring-expenses') ||
    pathStr.startsWith('/api/reports/expenses')
  ) {
    return 'expenses';
  }
  if (
    pathStr.startsWith('/api/financial-accounts') ||
    pathStr.startsWith('/api/cash-bank-transactions') ||
    pathStr.startsWith('/api/cash-bank-book') ||
    pathStr.startsWith('/api/daily-closings')
  ) {
    return 'cashBank';
  }
  if (
    pathStr.startsWith('/api/chart-of-accounts') ||
    pathStr.startsWith('/api/journal-entries') ||
    pathStr.startsWith('/api/debit-credit-notes') ||
    pathStr.startsWith('/api/accounting')
  ) {
    return 'accounting';
  }
  return null;
}

async function enforceSubscriptionGuards(req, res) {
  if (!req.user) return true;
  const subscription = await resolveRequestSubscription(req.user);
  req.subscription = subscription;

  if (!subscription || subscription.isPlatformAdmin) {
    return true;
  }

  const reqPath = String(req.path || '').toLowerCase();
  const isExempt =
    reqPath.startsWith('/api/auth/') ||
    reqPath.startsWith('/api/subscription');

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

const authenticateToken = async (req, res, next) => {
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

const requireRole = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ success: false, message: 'Access denied: Insufficient permissions.' });
    }
    next();
  };
};

const validateObjectIdParam = (...paramNames) => {
  const names = paramNames.length > 0 ? paramNames : ['id'];
  return (req, res, next) => {
    for (const paramName of names) {
      if (!mongoose.Types.ObjectId.isValid(req.params?.[paramName])) {
        return res.status(404).json({ success: false, message: 'Resource not found or invalid ID.' });
      }
    }
    next();
  };
};

const scopeKhataFilter = (storeUserId, extraFilter = {}) => ({
  ...extraFilter,
  $or: [
    { userId: storeUserId },
    { userId: { $exists: false } },
    { userId: null }
  ]
});

const BILLING_WRITE_ROLES = ['superAdmin', 'admin', 'manager', 'cashier'];
const MANAGEMENT_ROLES = ['superAdmin', 'admin', 'manager'];
const RECONCILIATION_ROLES = ['superAdmin', 'admin', 'manager', 'accountant'];

const PRODUCT_ALLOWED_UPDATE_FIELDS = [
  'name', 'productType', 'photoUrl', 'photoUrls', 'barcode', 'sku', 'category', 'hsnCode', 'description', 'keyHighlights',
  'hasVariants', 'options', 'variants', 'excludedVariantKeys', 'trackingType',
  'defaultWarrantyMonths', 'warrantyStartsOn', 'originalPrice', 'discount', 'discountType',
  'sellingPrice', 'costPrice', 'wholesalePrice', 'gstRate', 'isTaxInclusive', 'taxType',
  'stock', 'trackQuantity', 'minStockAlert', 'unit', 'badge', 'manufactureDate',
  'expiryDate', 'processingTime', 'weight', 'length', 'breadth', 'height'
];

const SETTINGS_ALLOWED_FIELDS = [
  'storeName', 'tagline', 'businessType', 'businessCategory', 'logoUrl', 'email', 'gstin', 'pan', 'website', 'phone', 'address', 'upiVpa',
  'invoiceTerms', 'currency', 'printerPaperWidth', 'invoicePrefix', 'purchasePrefix', 'expensePrefix',
  'cashBankPrefix', 'journalPrefix', 'notePrefix', 'rojgarPrefix', 'autoReminderEnabled',
  'autoReminderDaysAfterDue', 'autoReminderCooldownDays', 'enableSerialTracking',
  'themeColor', 'themeMode', 'language'
];

const optionalAuth = async (req, res, next) => {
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

// Background job worker endpoint (called by QStash or the inline fallback)
app.post('/api/jobs/run', async (req, res) => {
  try {
    const expectedSecret = getExpectedWorkerSecret();
    const providedSecret = String(req.headers['x-job-secret'] || '').trim();
    if (!expectedSecret || !providedSecret || providedSecret !== expectedSecret) {
      return res.status(401).json({ success: false, message: 'Unauthorized background job request.' });
    }
    const jobId = String(req.body?.jobId || '').trim();
    if (!jobId) {
      return res.status(400).json({ success: false, message: 'jobId is required.' });
    }
    const existing = await getBackgroundJob(jobId);
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Background job not found.' });
    }
    if (existing.status === 'completed') {
      return res.json({ success: true, job: serializeBackgroundJob(existing) });
    }
    if ((Number(existing.attempts) || 0) >= (Number(existing.maxAttempts) || 3)) {
      return res.json({ success: true, job: serializeBackgroundJob(existing) });
    }
    try {
      const { job } = await executeJobAttempt(jobId);
      return res.json({ success: true, job: serializeBackgroundJob(job) });
    } catch (err) {
      return res.status(500).json({
        success: false,
        message: String(err?.message || 'Background job failed').slice(0, 500),
        job: serializeBackgroundJob(await getBackgroundJob(jobId))
      });
    }
  } catch (err) {
    return sendSafeError(res, err, 500, 'Unable to run background job.');
  }
});

app.get('/api/jobs/failed', authenticateToken, requireRole('superAdmin'), async (req, res) => {
  try {
    const jobs = await listFailedBackgroundJobs({ limit: req.query.limit });
    res.json({
      success: true,
      count: jobs.length,
      jobs: jobs.map(serializeBackgroundJob)
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Unable to list failed background jobs.');
  }
});

app.get('/api/jobs/:id', authenticateToken, async (req, res) => {
  try {
    const job = await getBackgroundJob(req.params.id);
    if (!job) {
      return res.status(404).json({ success: false, message: 'Background job not found.' });
    }
    const isOwner = job.userId && String(job.userId) === String(getStoreUserId(req.user));
    if (req.user.role !== 'superAdmin' && !isOwner) {
      return res.status(404).json({ success: false, message: 'Background job not found.' });
    }
    res.json({ success: true, job: serializeBackgroundJob(job) });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Unable to load background job status.');
  }
});

// Public Support ticket submission endpoint (optionally associates logged-in store user)
app.post('/api/support', supportSubmitLimiter, optionalAuth, async (req, res) => {
  try {
    const validated = validateSupportSubmission(req.body || {});
    if (validated.error) {
      return res.status(400).json({ success: false, message: validated.error });
    }

    const ticketNumber = generateSupportTicketNumber();
    const storeUserId = req.user ? getStoreUserId(req.user) : null;
    const saved = await SupportRequest.create({
      ticketNumber,
      userId: storeUserId,
      ...validated.value,
      status: 'OPEN'
    });

    let notificationJob = null;
    try {
      notificationJob = await enqueueBackgroundJob({
        type: 'support.notify',
        userId: storeUserId,
        payload: { ticketId: String(saved.id || saved._id) },
        maxAttempts: 3
      });
    } catch (queueErr) {
      console.warn('[Support Desk Queue Warning]:', queueErr?.message || queueErr);
    }

    res.status(201).json({
      success: true,
      message: 'Support request submitted. Our team will respond shortly.',
      ticket: {
        id: saved.id || String(saved._id),
        ticketNumber: saved.ticketNumber,
        topic: saved.topic,
        status: saved.status,
        createdAt: saved.createdAt || new Date()
      },
      notification: notificationJob
        ? {
            status: notificationJob.job.status || 'queued',
            jobId: String(notificationJob.job.id || notificationJob.job._id || ''),
            delivery: notificationJob.delivery
          }
        : { status: 'not_queued' }
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Unable to submit support request right now.');
  }
});

// --- 1. PRODUCTS MANAGEMENT (ISOLATED PER USER) ---

// Get all products (scoped to store owner: admin/superAdmin or their sub-users)
const CACHE_TTL = {
  settingsSeconds: 300,
  productsSeconds: 60,
  dashboardSeconds: 120
};

app.get('/api/products', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const { search, category } = req.query;
    const hasSearch = Boolean(search && String(search).trim());
    const hasCategory = Boolean(category && category !== 'All');
    const cacheableCatalog = !hasSearch && !hasCategory;
    const productsCacheKey = cacheableCatalog ? storeCacheKey(storeUserId, 'products') : '';
    if (cacheableCatalog) {
      const cachedProducts = await cacheGet(productsCacheKey);
      if (Array.isArray(cachedProducts)) {
        return res.json({ success: true, count: cachedProducts.length, products: cachedProducts });
      }
    }
    let query = { userId: storeUserId };

    if (category && category !== 'All') {
      query.category = { $regex: new RegExp(`^${escapeRegex(category)}$`, 'i') };
    }

    if (search && String(search).trim()) {
      const sanitized = escapeRegex(String(search).trim());
      const searchRegex = { $regex: sanitized, $options: 'i' };
      query.$and = [
        { userId: storeUserId },
        {
          $or: [
            { name: searchRegex },
            { barcode: searchRegex },
            { sku: searchRegex },
            { category: searchRegex },
            { hsnCode: searchRegex },
            { badge: searchRegex },
            { "variants.title": searchRegex },
            { "variants.barcode": searchRegex },
            { "variants.sku": searchRegex }
          ]
        }
      ];
    }

    const products = await execLean(Product.find(query).sort({ createdAt: -1 }));
    const hydrationPromise = isS3Configured()
      ? Promise.all(products.map(resolveProductMediaUrls))
      : Promise.resolve(products);
    let trackedSummaryApplied = false;
    if (
      Array.isArray(products) &&
      products.some((p) => p.trackingType && p.trackingType !== 'none') &&
      (mongoose.connection.readyState === 1 || InventoryUnit.aggregate?.mock)
    ) {
      const trackedIds = products
        .filter((p) => p.trackingType && p.trackingType !== 'none')
        .map((p) => p.id || p._id)
        .filter((id) => mongoose.Types.ObjectId.isValid(id))
        .map((id) => new mongoose.Types.ObjectId(String(id)));
      if (trackedIds.length > 0 && mongoose.Types.ObjectId.isValid(storeUserId)) {
        const agg = await InventoryUnit.aggregate([
          {
            $match: {
              userId: new mongoose.Types.ObjectId(String(storeUserId)),
              productId: { $in: trackedIds },
              status: 'in_stock'
            }
          },
          {
            $group: {
              _id: {
                productId: '$productId',
                variantId: { $ifNull: ['$variantId', ''] }
              },
              totalValuation: { $sum: { $ifNull: ['$totalCost', '$purchaseCost'] } },
              unitCount: { $sum: 1 }
            }
          }
        ]);
        const trackedSummary = new Map();
        (agg || []).forEach((r) => {
          const isGroupedByVariant = r?._id && typeof r._id === 'object' && r._id.productId !== undefined;
          const pid = String(isGroupedByVariant ? r._id.productId : r?._id || '');
          if (!pid) return;
          if (!trackedSummary.has(pid)) {
            trackedSummary.set(pid, {
              totalValuation: 0,
              unitCount: 0,
              hasVariantCounts: false,
              variantCounts: new Map()
            });
          }
          const entry = trackedSummary.get(pid);
          entry.totalValuation += Number(r.totalValuation) || 0;
          entry.unitCount += Number(r.unitCount) || 0;
          if (isGroupedByVariant) {
            entry.hasVariantCounts = true;
            const vid = String(r._id.variantId || '');
            entry.variantCounts.set(vid, (entry.variantCounts.get(vid) || 0) + (Number(r.unitCount) || 0));
          }
        });
        trackedSummaryApplied = true;
        products.forEach((p) => {
          if (p.trackingType && p.trackingType !== 'none') {
            const hit = trackedSummary.get(String(p.id || p._id));
            p.trackedValuationTotal = hit ? Math.round(hit.totalValuation * 100) / 100 : 0;
            // Reconcile live in_stock counts so tracked products & variants never render stale stock caches
            if (hit) {
              p.stock = hit.unitCount;
              if (hit.hasVariantCounts && p.hasVariants && Array.isArray(p.variants)) {
                p.variants = p.variants.map((v) => ({
                  ...v,
                  stock: hit.variantCounts.get(String(v.id || '')) || 0
                }));
              }
            } else {
              p.stock = 0;
              if (p.hasVariants && Array.isArray(p.variants)) {
                p.variants = p.variants.map((v) => ({ ...v, stock: 0 }));
              }
            }
          }
        });
      }
    }
    const hydratedProducts = await hydrationPromise;
    if (trackedSummaryApplied && hydratedProducts !== products) {
      hydratedProducts.forEach((hydrated, index) => {
        const source = products[index];
        if (!source || !hydrated || hydrated === source) return;
        if (!source.trackingType || source.trackingType === 'none') return;
        hydrated.trackedValuationTotal = source.trackedValuationTotal;
        hydrated.stock = source.stock;
        if (Array.isArray(source.variants) && Array.isArray(hydrated.variants)) {
          const variantsById = new Map(source.variants.map((v) => [String(v.id || ''), v]));
          hydrated.variants = hydrated.variants.map((v) => {
            const updated = variantsById.get(String(v.id || ''));
            return updated ? { ...v, stock: updated.stock } : v;
          });
        }
      });
    }
    if (cacheableCatalog) {
      await cacheSet(productsCacheKey, hydratedProducts, CACHE_TTL.productsSeconds);
    }
    res.json({ success: true, count: hydratedProducts.length, products: hydratedProducts });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Add a new product (Super Admin, Admin, Manager)
app.post('/api/products', authenticateToken, requireRole('superAdmin', 'admin', 'manager'), async (req, res) => {
  try {
    const {
      name,
      productType: rawProductType,
      barcode,
      sku,
      category,
      hsnCode,
      costPrice,
      sellingPrice,
      originalPrice,
      discount,
      discountType,
      description,
      keyHighlights,
      gstRate,
      stock,
      trackQuantity,
      minStockAlert,
      unit,
      badge,
      manufactureDate,
      expiryDate
    } = req.body;

    if (rawProductType !== undefined && rawProductType !== '' && !isValidProductTypeInput(rawProductType)) {
      return res.status(400).json({ success: false, message: 'productType must be physical, service, license, or digital.' });
    }
    const cleanProductType = normalizeProductType(rawProductType);
    const requiresStock = productTypeRequiresStock(cleanProductType);

    const storeUserId = getStoreUserId(req.user);

    const photoCheck = resolveProductPhotoPayload(req.body, {
      fallbackWhenUndefined: true,
      storeUserId,
      expectedFolder: 'products'
    });
    if (!photoCheck.ok) {
      return res.status(400).json({ success: false, message: photoCheck.message });
    }

    const cleanMfgDate = manufactureDate ? String(manufactureDate).trim().slice(0, 10) : '';
    const cleanExpDate = expiryDate ? String(expiryDate).trim().slice(0, 10) : '';
    if (cleanMfgDate && cleanExpDate && cleanExpDate < cleanMfgDate) {
      return res.status(400).json({ success: false, message: 'Expiry Date cannot be earlier than Manufacture Date.' });
    }

    const finalPrice = sellingPrice !== undefined && sellingPrice !== ''
      ? Number(sellingPrice)
      : (originalPrice !== undefined && originalPrice !== '' ? Number(originalPrice) : undefined);

    if (!name || !String(name).trim() || String(name).trim().length > 200 || finalPrice === undefined || !Number.isFinite(finalPrice) || finalPrice < 0) {
      return res.status(400).json({ success: false, message: "Product Title (max 200 chars) and valid non-negative Price are required" });
    }
    if ((stock !== undefined && stock !== '' && (!Number.isFinite(Number(stock)) || Number(stock) < 0)) ||
        (costPrice !== undefined && costPrice !== '' && (!Number.isFinite(Number(costPrice)) || Number(costPrice) < 0))) {
      return res.status(400).json({ success: false, message: 'Stock and Cost Price must be non-negative numbers' });
    }

    const finalBarcode = barcode?.trim() || `${Math.floor(1000000000000 + Math.random() * 9000000000000)}`;

    // Check if barcode already exists for this store
    const existingForUser = await Product.findOne({ userId: storeUserId, barcode: finalBarcode });
    if (existingForUser) {
      return res.status(400).json({ success: false, message: `Barcode "${finalBarcode}" already exists in your inventory.` });
    }

    // Format key highlights into array of strings if passed as string
    let parsedHighlights = [];
    if (Array.isArray(keyHighlights)) {
      parsedHighlights = keyHighlights.map(h => String(h).trim()).filter(Boolean);
    } else if (typeof keyHighlights === 'string') {
      parsedHighlights = keyHighlights.split('\n').map(h => h.trim().replace(/^[•\-\*]\s*/, '')).filter(Boolean);
    }

    const hasVariants = Boolean(req.body.hasVariants);
    let options = Array.isArray(req.body.options) ? req.body.options : [];
    let variants = Array.isArray(req.body.variants) ? req.body.variants : [];
    const trackingType = requiresStock ? normalizeTrackingType(req.body.trackingType) : 'none';
    const defaultWarrantyMonths = Math.max(0, Math.floor(Number(req.body.defaultWarrantyMonths) || 0));
    const warrantyStartsOn = req.body.warrantyStartsOn === 'purchase_date' ? 'purchase_date' : 'sale_date';
    const excludedVariantKeys = Array.isArray(req.body.excludedVariantKeys)
      ? req.body.excludedVariantKeys.map((k) => String(k || '').trim()).filter(Boolean)
      : [];

    const isTrackQty = requiresStock && (trackQuantity !== undefined ? Boolean(trackQuantity) : true);

    if (!requiresStock && variants.length > 0) {
      variants = variants.map((v) => ({
        ...v,
        stock: 0,
        openingStock: 0,
        trackQuantity: false,
        isActive: v.isActive !== false
      }));
    } else if (trackingType !== 'none' && hasVariants && variants.length > 0) {
      variants = variants.map((v) => ({
        ...v,
        stock: 0,
        openingStock: 0,
        trackQuantity: true,
        isActive: v.isActive !== false,
        warrantyMonths: v.warrantyMonths !== undefined ? Math.max(0, Math.floor(Number(v.warrantyMonths) || 0)) : defaultWarrantyMonths
      }));
    } else if (hasVariants && variants.length > 0) {
      variants = variants.map((v) => {
        const vTrackQty = isTrackQty && v.trackQuantity !== false;
        const vStock = vTrackQty ? Math.max(0, Number(v.stock) || 0) : 0;
        return {
          ...v,
          stock: vStock,
          trackQuantity: vTrackQty,
          openingStock: vTrackQty ? vStock : 0
        };
      });
    }

    let computedStock = !isTrackQty || trackingType !== 'none' ? 0 : (Number(stock) || 0);
    let computedOpeningStock = !isTrackQty || trackingType !== 'none' ? 0 : Math.max(0, Number(stock) || 0);
    let computedSellingPrice = finalPrice;
    let computedOriginalPrice = originalPrice ? Number(originalPrice) : finalPrice;

    if (hasVariants && variants.length > 0) {
      computedStock = !isTrackQty || trackingType !== 'none'
        ? 0
        : variants.reduce((acc, v) => acc + (Number(v.stock) || 0), 0);
      computedOpeningStock = !isTrackQty || trackingType !== 'none'
        ? 0
        : variants.reduce((acc, v) => acc + (Number(v.openingStock) || 0), 0);
      const minVariantPrice = Math.min(...variants.map(v => Number(v.sellingPrice) || 0));
      if (!isNaN(minVariantPrice) && minVariantPrice > 0) {
        computedSellingPrice = minVariantPrice;
        const matchingVar = variants.find(v => Number(v.sellingPrice) === minVariantPrice);
        if (matchingVar && matchingVar.originalPrice) {
          computedOriginalPrice = Number(matchingVar.originalPrice);
        }
      }
    }

    const resolvedOpeningDate = computedOpeningStock > 0
      ? (req.body.openingStockDate ? parseDateOrNow(req.body.openingStockDate) : new Date())
      : null;

    const newProduct = await Product.create({
      userId: storeUserId,
      barcode: finalBarcode,
      sku: sku?.trim() || '',
      name: name.trim(),
      productType: cleanProductType,
      photoUrl: photoCheck.photoUrl,
      photoUrls: photoCheck.photoUrls,
      description: description?.trim() || '',
      keyHighlights: parsedHighlights,
      hasVariants,
      options,
      variants,
      excludedVariantKeys,
      trackingType,
      defaultWarrantyMonths,
      warrantyStartsOn,
      originalPrice: computedOriginalPrice,
      discount: discount ? Number(discount) : 0,
      discountType: discountType || 'flat',
      sellingPrice: computedSellingPrice,
      costPrice: Number(req.body.wholesalePrice || costPrice) || 0,
      wholesalePrice: Number(req.body.wholesalePrice || costPrice) || 0,
      gstRate: Number(gstRate) || 0,
      isTaxInclusive: req.body.isTaxInclusive !== undefined ? Boolean(req.body.isTaxInclusive) : (req.body.taxType !== undefined ? req.body.taxType === 'inclusive' : true),
      taxType: (req.body.isTaxInclusive !== undefined ? Boolean(req.body.isTaxInclusive) : (req.body.taxType !== undefined ? req.body.taxType === 'inclusive' : true)) ? 'inclusive' : 'exclusive',
      stock: computedStock,
      openingStock: computedOpeningStock,
      openingStockDate: resolvedOpeningDate,
      trackQuantity: isTrackQty,
      minStockAlert: requiresStock && minStockAlert !== undefined ? Number(minStockAlert) : (requiresStock ? 10 : 0),
      unit: unit || "pcs",
      category: category?.trim() || "General",
      hsnCode: hsnCode?.trim() || "9999",
      badge: badge?.trim() || "",
      manufactureDate: cleanMfgDate,
      expiryDate: cleanExpDate,
      processingTime: requiresStock ? (Number(req.body.processingTime) || 0) : 0,
      weight: requiresStock ? (Number(req.body.weight) || 0) : 0,
      length: requiresStock ? (Number(req.body.length) || 0) : 0,
      breadth: requiresStock ? (Number(req.body.breadth) || 0) : 0,
      height: requiresStock ? (Number(req.body.height) || 0) : 0
    });

    res.status(201).json({ success: true, product: await resolveProductMediaUrls(newProduct) });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Bulk create/update products from Excel / CSV sheet (Super Admin, Admin, Manager)
app.post('/api/products/bulk', authenticateToken, requireRole('superAdmin', 'admin', 'manager'), async (req, res) => {
  try {
    const { products: rawProducts, updateIfExists = true } = req.body;
    if (!Array.isArray(rawProducts) || rawProducts.length === 0) {
      return res.status(400).json({ success: false, message: "Products list cannot be empty" });
    }
    if (rawProducts.length > 2000) {
      return res.status(400).json({ success: false, message: "Bulk import cannot exceed 2000 products per request" });
    }

    const targetUserId = getStoreUserId(req.user);
    const { createdCount, updatedCount, total, errors } = await importBulkProducts({
      ProductModel: Product,
      targetUserId,
      rawProducts,
      updateIfExists
    });

    res.status(200).json({
      success: true,
      count: createdCount,
      updated: updatedCount,
      total,
      errors: errors.length > 0 ? errors : undefined,
      message: `Successfully processed ${total} products (${createdCount} added, ${updatedCount} updated).`
    });
  } catch (err) {
    console.error('Bulk product import error:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// Update a product (Super Admin, Admin, Manager)
app.put('/api/products/:id', authenticateToken, requireRole('superAdmin', 'admin', 'manager'), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const updateData = pickAllowedFields(req.body, PRODUCT_ALLOWED_UPDATE_FIELDS);

    if (updateData.name !== undefined) {
      if (typeof updateData.name !== 'string' || !updateData.name.trim() || updateData.name.trim().length > 200) {
        return res.status(400).json({ success: false, message: 'Product name must be between 1 and 200 characters.' });
      }
      updateData.name = updateData.name.trim();
    }
    for (const [textField, maxLen] of [['sku', 100], ['barcode', 100], ['hsnCode', 30], ['category', 100], ['unit', 50]]) {
      if (updateData[textField] !== undefined) {
        const cleanVal = String(updateData[textField] ?? '').trim();
        if (cleanVal.length > maxLen) {
          return res.status(400).json({ success: false, message: `${textField} cannot exceed ${maxLen} characters.` });
        }
        updateData[textField] = cleanVal;
      }
    }

    for (const numField of ['sellingPrice', 'originalPrice', 'costPrice', 'wholesalePrice', 'discount', 'stock', 'minStockAlert', 'gstRate', 'defaultWarrantyMonths']) {
      if (updateData[numField] !== undefined) {
        const numVal = Number(updateData[numField]);
        if (!Number.isFinite(numVal) || numVal < 0) {
          return res.status(400).json({ success: false, message: `${numField} must be a valid non-negative number.` });
        }
        if (numField === 'gstRate' && numVal > 100) {
          return res.status(400).json({ success: false, message: 'gstRate cannot exceed 100%.' });
        }
      }
    }

    const photoCheck = resolveProductPhotoPayload({
      ...updateData,
      ...(req.body?.imageUrl !== undefined ? { imageUrl: req.body.imageUrl } : {}),
      ...(req.body?.imageUrls !== undefined ? { imageUrls: req.body.imageUrls } : {}),
      ...(req.body?.images !== undefined ? { images: req.body.images } : {})
    }, {
      storeUserId,
      expectedFolder: 'products'
    });
    if (!photoCheck.ok) {
      return res.status(400).json({ success: false, message: photoCheck.message });
    }
    if (photoCheck.provided) {
      updateData.photoUrl = photoCheck.photoUrl;
      updateData.photoUrls = photoCheck.photoUrls;
    }

    if (updateData.productType !== undefined) {
      if (!isValidProductTypeInput(updateData.productType)) {
        return res.status(400).json({ success: false, message: 'productType must be physical, service, license, or digital.' });
      }
      updateData.productType = normalizeProductType(updateData.productType);
    }

    if (updateData.trackingType !== undefined) {
      const cleanTrackRaw = String(updateData.trackingType || '').trim().toLowerCase();
      const normalizedTrack = normalizeTrackingType(cleanTrackRaw);
      if (normalizedTrack === 'none' && cleanTrackRaw !== 'none') {
        return res.status(400).json({ success: false, message: 'trackingType must be none, serial, dual_serial, or imei.' });
      }
      updateData.trackingType = normalizedTrack;
    }
    if (updateData.warrantyStartsOn !== undefined) {
      updateData.warrantyStartsOn = updateData.warrantyStartsOn === 'purchase_date' ? 'purchase_date' : 'sale_date';
    }
    if (Array.isArray(updateData.excludedVariantKeys)) {
      updateData.excludedVariantKeys = updateData.excludedVariantKeys.map((k) => String(k || '').trim()).filter(Boolean);
    }

    // Reconcile serialized stock & block breaking productType/trackingType/variant changes when units exist
    let loadedExistingProd = null;
    if (
      (updateData.productType !== undefined || updateData.trackingType !== undefined || updateData.variants !== undefined) &&
      (mongoose.connection.readyState === 1 || InventoryUnit.find?.mock)
    ) {
      const existingProd = await Product.findOne({ _id: req.params.id, userId: storeUserId }).lean();
      if (!existingProd) {
        return res.status(404).json({ success: false, message: 'Product not found or access denied' });
      }
      loadedExistingProd = existingProd;
      const existingUnits = await InventoryUnit.find({ userId: storeUserId, productId: req.params.id }).lean();
      const prevProductType = normalizeProductType(existingProd.productType);
      const nextProductType = updateData.productType !== undefined ? updateData.productType : prevProductType;
      const prevTracking = normalizeTrackingType(existingProd.trackingType);
      const nextTracking = !productTypeRequiresStock(nextProductType)
        ? 'none'
        : (updateData.trackingType !== undefined ? updateData.trackingType : prevTracking);

      if (existingUnits.length > 0 && !productTypeRequiresStock(nextProductType)) {
        return res.status(400).json({
          success: false,
          message: `Cannot change product type while ${existingUnits.length} IMEI/Serial unit record(s) exist for this product.`
        });
      }

      if (existingUnits.length > 0 && nextTracking !== prevTracking) {
        return res.status(400).json({
          success: false,
          message: `Cannot change tracking type while ${existingUnits.length} IMEI/Serial unit record(s) exist for this product.`
        });
      }

      if (Array.isArray(updateData.variants) && existingUnits.length > 0) {
        const nextVarIds = new Set(updateData.variants.map((v) => String(v.id || '')));
        const orphanUnit = existingUnits.find((u) => u.variantId && !nextVarIds.has(String(u.variantId)));
        if (orphanUnit) {
          return res.status(400).json({
            success: false,
            message: `Cannot delete variant "${orphanUnit.variantTitle || orphanUnit.variantId}" because IMEI/Serial units exist for it. Disable the variant instead.`
          });
        }
      }

      if (nextTracking !== 'none') {
        const inStockUnits = existingUnits.filter((u) => u.status === 'in_stock');
        if (Array.isArray(updateData.variants) && updateData.variants.length > 0) {
          const counts = new Map();
          inStockUnits.forEach((u) => {
            const vid = String(u.variantId || '');
            counts.set(vid, (counts.get(vid) || 0) + 1);
          });
          updateData.variants = updateData.variants.map((v) => ({
            ...v,
            stock: counts.get(String(v.id || '')) || 0,
            trackQuantity: true
          }));
        }
        updateData.stock = inStockUnits.length;
      }
    }

    const resolvedProductType = updateData.productType !== undefined
      ? updateData.productType
      : (loadedExistingProd ? normalizeProductType(loadedExistingProd.productType) : 'physical');
    const isNonStockType = !productTypeRequiresStock(resolvedProductType);
    if (isNonStockType) {
      updateData.trackQuantity = false;
      updateData.trackingType = 'none';
      updateData.stock = 0;
      updateData.processingTime = 0;
      updateData.weight = 0;
      updateData.length = 0;
      updateData.breadth = 0;
      updateData.height = 0;
      if (updateData.variants === undefined && Array.isArray(loadedExistingProd?.variants) && loadedExistingProd.variants.length > 0) {
        updateData.variants = loadedExistingProd.variants.map((v) => ({
          ...v,
          stock: 0,
          openingStock: 0,
          trackQuantity: false
        }));
      }
    }

    if (updateData.manufactureDate !== undefined) {
      updateData.manufactureDate = updateData.manufactureDate
        ? String(updateData.manufactureDate).trim().slice(0, 10)
        : '';
    }
    if (updateData.expiryDate !== undefined) {
      updateData.expiryDate = updateData.expiryDate
        ? String(updateData.expiryDate).trim().slice(0, 10)
        : '';
    }
    if (
      updateData.manufactureDate &&
      updateData.expiryDate &&
      updateData.expiryDate < updateData.manufactureDate
    ) {
      return res.status(400).json({
        success: false,
        message: 'Expiry Date cannot be earlier than Manufacture Date.'
      });
    }

    if (typeof updateData.keyHighlights === 'string') {
      updateData.keyHighlights = updateData.keyHighlights
        .split('\n')
        .map(h => h.trim().replace(/^[•\-\*]\s*/, ''))
        .filter(Boolean);
    }
    if (updateData.wholesalePrice !== undefined || updateData.costPrice !== undefined) {
      const priceVal = Number(updateData.wholesalePrice ?? updateData.costPrice) || 0;
      updateData.wholesalePrice = priceVal;
      updateData.costPrice = priceVal;
    }

    if (Array.isArray(updateData.variants) && updateData.variants.length > 0 && (updateData.hasVariants || isNonStockType)) {
      let currentProd = loadedExistingProd;
      if (!currentProd && (mongoose.connection.readyState === 1 || Product.findOne?.mock)) {
        currentProd = await Product.findOne({ _id: req.params.id, userId: storeUserId }).lean();
      }
      const nextProdType = updateData.productType !== undefined
        ? updateData.productType
        : normalizeProductType(currentProd?.productType);
      const isStockProd = productTypeRequiresStock(nextProdType);
      const nextTracking = !isStockProd
        ? 'none'
        : (updateData.trackingType !== undefined
            ? updateData.trackingType
            : normalizeTrackingType(currentProd?.trackingType));
      const isUnitTracked = isStockProd && nextTracking !== 'none';
      const prevVariants = Array.isArray(currentProd?.variants) ? currentProd.variants : [];
      const prevOpeningByVarId = new Map(
        prevVariants.map((pv) => [String(pv.id || ''), Math.max(0, Number(pv.openingStock) || 0)])
      );
      const prevVarIdSet = new Set(prevVariants.map((pv) => String(pv.id || '')));

      updateData.variants = updateData.variants.map((v) => {
        if (!isStockProd) {
          return {
            ...v,
            stock: 0,
            openingStock: 0,
            trackQuantity: false
          };
        }
        const vid = String(v.id || '');
        const vTrackQty = v.trackQuantity !== false;
        const vStock = Math.max(0, Number(v.stock) || 0);
        if (prevVarIdSet.has(vid)) {
          return {
            ...v,
            openingStock: prevOpeningByVarId.get(vid) ?? 0
          };
        }
        return {
          ...v,
          openingStock: !isUnitTracked && vTrackQty ? vStock : 0
        };
      });

      if (!isStockProd) {
        updateData.trackQuantity = false;
        updateData.trackingType = 'none';
        updateData.stock = 0;
      } else {
        const computedVarOpening = updateData.variants.reduce((acc, v) => acc + (Number(v.openingStock) || 0), 0);
        const prevProdOpening = Math.max(0, Number(currentProd?.openingStock) || 0);
        if (computedVarOpening > prevProdOpening || (prevProdOpening === 0 && computedVarOpening > 0)) {
          updateData.openingStock = computedVarOpening;
          if (!currentProd?.openingStockDate) {
            updateData.openingStockDate = new Date();
          }
        }
        updateData.stock = updateData.variants.reduce((acc, v) => acc + (Number(v.stock) || 0), 0);
      }
      const minVariantPrice = Math.min(...updateData.variants.map(v => Number(v.sellingPrice) || 0));
      if (!isNaN(minVariantPrice) && minVariantPrice > 0) {
        updateData.sellingPrice = minVariantPrice;
      }
    }

    if (updateData.isTaxInclusive !== undefined || updateData.taxType !== undefined) {
      const isInc = updateData.isTaxInclusive !== undefined
        ? Boolean(updateData.isTaxInclusive)
        : (updateData.taxType !== undefined ? updateData.taxType === 'inclusive' : true);
      updateData.isTaxInclusive = isInc;
      updateData.taxType = isInc ? 'inclusive' : 'exclusive';
    }

    let prevProductS3Keys = [];
    if (isS3Configured() && photoCheck.provided) {
      let sourceForOldPhotos = loadedExistingProd;
      if (!sourceForOldPhotos) {
        try {
          sourceForOldPhotos = await Product.findOne(
            { _id: req.params.id, userId: storeUserId },
            'photoUrl photoUrls'
          ).lean();
        } catch {
          sourceForOldPhotos = null;
        }
      }
      prevProductS3Keys = collectProductS3Keys(sourceForOldPhotos);
    }

    const product = await Product.findOneAndUpdate(
      { _id: req.params.id, userId: storeUserId },
      updateData,
      { new: true }
    );
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found or access denied" });
    }
    if (prevProductS3Keys.length > 0) {
      const nextKeys = new Set(collectProductS3Keys(product));
      const removedKeys = prevProductS3Keys.filter((k) => !nextKeys.has(k));
      if (removedKeys.length > 0) {
        await deleteS3Objects(removedKeys);
      }
    }
    res.json({ success: true, product: await resolveProductMediaUrls(product) });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Failed to update product.');
  }
});

// Delete a product (Super Admin, Admin, Manager)
app.delete('/api/products/:id', authenticateToken, requireRole('superAdmin', 'admin', 'manager'), validateObjectIdParam(), async (req, res) => {
  try {
    if (mongoose.connection.readyState === 1 || InventoryUnit.countDocuments?.mock) {
      const unitCount = await InventoryUnit.countDocuments({
        userId: getStoreUserId(req.user),
        productId: req.params.id
      });
      if (unitCount > 0) {
        return res.status(400).json({
          success: false,
          message: `Cannot delete product while ${unitCount} IMEI/Serial unit record(s) exist.`
        });
      }
    }
    const product = await Product.findOneAndDelete({ _id: req.params.id, userId: getStoreUserId(req.user) });
    if (!product) {
      return res.status(404).json({ success: false, message: "Product not found or access denied" });
    }
    const productS3Keys = collectProductS3Keys(product);
    if (productS3Keys.length > 0) {
      await deleteS3Objects(productS3Keys);
    }
    res.json({ success: true, message: "Product deleted successfully" });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// --- 1B. SERIAL / IMEI INVENTORY UNITS & REPAIR COSTS ---

app.get('/api/inventory-units', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const query = { userId: storeUserId };
    if (req.query.productIds !== undefined && req.query.productIds !== '') {
      const rawProductIds = Array.isArray(req.query.productIds)
        ? req.query.productIds.join(',')
        : String(req.query.productIds);
      const productIds = Array.from(
        new Set(rawProductIds.split(',').map((id) => id.trim()).filter(Boolean))
      );
      if (productIds.length === 0 || productIds.some((id) => !mongoose.Types.ObjectId.isValid(id))) {
        return res.status(400).json({ success: false, message: 'Invalid productIds parameter.' });
      }
      query.productId = productIds.length === 1 ? productIds[0] : { $in: productIds };
    } else if (req.query.productId) {
      if (!mongoose.Types.ObjectId.isValid(req.query.productId)) {
        return res.status(400).json({ success: false, message: 'Invalid productId parameter.' });
      }
      query.productId = req.query.productId;
    }
    if (req.query.variantId !== undefined && req.query.variantId !== '') {
      query.variantId = String(req.query.variantId);
    }
    if (req.query.status && req.query.status !== 'all') {
      query.status = String(req.query.status);
    }
    if (req.query.condition && req.query.condition !== 'all') {
      query.condition = String(req.query.condition);
    }
    if (req.query.search && String(req.query.search).trim()) {
      const sanitized = escapeRegex(String(req.query.search).trim());
      const rx = { $regex: sanitized, $options: 'i' };
      query.$or = [
        { serialNumber: rx },
        { imei2: rx },
        { srNo: rx },
        { productName: rx },
        { variantTitle: rx },
        { 'seller.name': rx },
        { 'seller.phone': rx },
        { customerName: rx },
        { purchaseNumber: rx },
        { soldInvoiceNumber: rx }
      ];
    }

    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(500, Math.floor(rawLimit)) : 250;
    const units = await execLean(InventoryUnit.find(query).sort({ createdAt: -1 }).limit(limit));
    res.json({ success: true, count: units.length, units });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Failed to fetch inventory units.');
  }
});

app.get('/api/inventory-units/:id', authenticateToken, requireRole(...ALL_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const unit = await execLean(InventoryUnit.findOne({ _id: req.params.id, userId: storeUserId }));
    if (!unit) {
      return res.status(404).json({ success: false, message: 'Inventory unit not found or access denied.' });
    }
    res.json({ success: true, unit });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Failed to fetch inventory unit.');
  }
});

app.post('/api/inventory-units', authenticateToken, requireRole('superAdmin', 'admin', 'manager'), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const createdUnits = await createOpeningUnitsForUser({
      userId: storeUserId,
      productId: req.body?.productId,
      variantId: req.body?.variantId || '',
      condition: req.body?.condition || 'new',
      units: req.body?.units,
      purchaseCost: req.body?.purchaseCost,
      warrantyMonths: req.body?.warrantyMonths,
      notes: req.body?.notes || ''
    });
    res.status(201).json({ success: true, count: createdUnits.length, units: createdUnits });
  } catch (err) {
    if (err?.status && err.status < 500) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    return sendSafeError(res, err, 400, err?.message || 'Unable to add IMEI/Serial units.');
  }
});

app.put('/api/inventory-units/:id', authenticateToken, requireRole('superAdmin', 'admin', 'manager'), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const unit = await updateUnitDetailsForUser({
      userId: storeUserId,
      unitId: req.params.id,
      body: req.body || {}
    });
    res.json({ success: true, unit });
  } catch (err) {
    if (err?.status && err.status < 500) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    return sendSafeError(res, err, 400, err?.message || 'Unable to update inventory unit.');
  }
});

app.delete('/api/inventory-units/:id', authenticateToken, requireRole('superAdmin', 'admin', 'manager'), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const deleted = await deleteUnitForUser({
      userId: storeUserId,
      unitId: req.params.id
    });
    res.json({ success: true, message: `Unit "${deleted.serialNumber}" removed.` });
  } catch (err) {
    if (err?.status && err.status < 500) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    return sendSafeError(res, err, 400, err?.message || 'Unable to delete inventory unit.');
  }
});

app.post('/api/inventory-units/:id/costs', authenticateToken, requireRole('superAdmin', 'admin', 'manager'), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const unit = await addUnitCostForUser({
      userId: storeUserId,
      unitId: req.params.id,
      category: req.body?.category || 'repair',
      title: req.body?.title,
      amount: req.body?.amount,
      date: req.body?.date,
      paymentMode: req.body?.paymentMode || 'Cash',
      note: req.body?.note || ''
    });
    res.status(201).json({ success: true, unit });
  } catch (err) {
    if (err?.status && err.status < 500) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    return sendSafeError(res, err, 400, err?.message || 'Unable to add unit cost.');
  }
});

app.delete('/api/inventory-units/:id/costs/:costId', authenticateToken, requireRole('superAdmin', 'admin', 'manager'), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const unit = await deleteUnitCostForUser({
      userId: storeUserId,
      unitId: req.params.id,
      costId: req.params.costId
    });
    res.json({ success: true, unit });
  } catch (err) {
    if (err?.status && err.status < 500) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    return sendSafeError(res, err, 400, err?.message || 'Unable to remove unit cost.');
  }
});

// --- 2. INVOICES & BILLING (ISOLATED PER USER) ---

// Get all invoices (scoped to store owner)
app.get('/api/invoices', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const invoices = await execLean(Invoice.find({ userId: getStoreUserId(req.user) }).sort({ createdAt: -1 }));
    res.json({ success: true, count: invoices.length, invoices });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Get overdue aging summary & bucketed invoices
app.get('/api/invoices/aging', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const invoices = await Invoice.find({ userId: getStoreUserId(req.user) }).sort({ date: -1 });
    const summary = computeAgingSummary(invoices, new Date());
    res.json({ success: true, summary });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Get single invoice by ID or invoiceNumber (scoped to store owner)
app.get('/api/invoices/:id', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const query = { userId: getStoreUserId(req.user) };
    if (mongoose.Types.ObjectId.isValid(req.params.id)) {
      query._id = req.params.id;
    } else {
      query.invoiceNumber = req.params.id;
    }

    const invoice = await Invoice.findOne(query);
    if (!invoice) {
      return res.status(404).json({ success: false, message: "Invoice not found or access denied" });
    }
    res.json({ success: true, invoice });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Helper: Compute line items, taxes, discount, and shipping consistently across POS, Add Sale & Imports
async function computeSaleBreakdown({ items, discount = 0, discountType = 'flat', discountValue = 0, isInterState = false, shippingCharges = 0 }) {
  let grossAmount = 0;
  let totalTax = 0;
  let totalTaxable = 0;
  const calculatedItems = [];

  for (const item of items) {
    const qty = item.quantity !== undefined ? Number(item.quantity) : 1;
    const price = Number(item.price);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw Object.assign(new Error('Item quantity must be greater than zero.'), { status: 400 });
    }
    if (!Number.isFinite(price) || price < 0) {
      throw Object.assign(new Error('Item price must be a non-negative number.'), { status: 400 });
    }
    const rawLineTotal = parseFloat((price * qty).toFixed(2));
    const itemDisc = Math.min(rawLineTotal, Math.max(0, parseFloat((Number(item.discount) || 0).toFixed(2))));
    const lineTotal = Math.max(0, parseFloat((rawLineTotal - itemDisc).toFixed(2)));
    grossAmount += lineTotal;

    const gstRate = Number(item.gstRate) || 0;
    if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) {
      throw Object.assign(new Error('Item GST rate must be between 0 and 100.'), { status: 400 });
    }
    const isInclusive = item.isTaxInclusive !== undefined
      ? Boolean(item.isTaxInclusive)
      : (item.taxType !== undefined ? item.taxType === 'inclusive' : true);

    let taxAmt = 0;
    let taxableAmt = lineTotal;

    if (isInclusive && gstRate > 0) {
      taxAmt = (lineTotal * gstRate) / (100 + gstRate);
      taxableAmt = lineTotal - taxAmt;
    } else {
      taxAmt = lineTotal * (gstRate / 100);
      taxableAmt = lineTotal;
    }

    totalTax += taxAmt;
    totalTaxable += taxableAmt;

    calculatedItems.push({
      id: item.id || '',
      variantId: item.variantId || '',
      variantTitle: item.variantTitle || '',
      name: item.name,
      category: String(item.category || '').trim(),
      itemCode: String(item.itemCode || item.sku || '').trim(),
      hsnCode: item.hsnCode || item.hsn || '',
      unit: item.unit || '',
      description: String(item.description || '').trim(),
      quantity: qty,
      price: price,
      originalPrice: item.originalPrice ? Number(item.originalPrice) : price,
      costPrice: Number(item.costPrice) || 0,
      gstRate: gstRate,
      isTaxInclusive: isInclusive,
      taxAmount: parseFloat(taxAmt.toFixed(2)),
      discount: itemDisc,
      total: lineTotal,
      trackingType: normalizeTrackingType(item.trackingType),
      unitIds: Array.isArray(item.unitIds)
        ? item.unitIds.map((u) => String(u || '').trim()).filter(Boolean)
        : [],
      unitSnapshots: Array.isArray(item.unitSnapshots)
        ? item.unitSnapshots.map((s) => ({
            unitId: String(s?.unitId || '').trim(),
            serialNumber: String(s?.serialNumber || '').trim(),
            imei2: String(s?.imei2 || '').trim(),
            srNo: String(s?.srNo || '').trim(),
            condition: s?.condition === 'used' ? 'used' : 'new',
            grade: String(s?.grade || '').trim(),
            warrantyMonths: Math.max(0, Math.floor(Number(s?.warrantyMonths) || 0)),
            warrantyEndDate: s?.warrantyEndDate || null,
            costPrice: Number(s?.costPrice) || 0
          }))
        : []
    });
  }

  let discountAmount = Math.max(0, Number(discount) || 0);
  const rawDiscountVal = Number(discountValue) || 0;
  if (discountType === 'percentage' && rawDiscountVal > 0 && grossAmount > 0) {
    discountAmount = parseFloat(((grossAmount * Math.min(100, rawDiscountVal)) / 100).toFixed(2));
  }

  const taxableRatio = grossAmount > 0 && discountAmount > 0
    ? Math.max(0, (grossAmount - discountAmount) / grossAmount)
    : 1;

  const effectiveTaxable = Math.max(0, totalTaxable * taxableRatio);
  const effectiveTax = totalTax * taxableRatio;
  const shippingFee = Math.max(0, Number(shippingCharges) || 0);

  const subTotal = parseFloat(effectiveTaxable.toFixed(2));
  const taxTotal = parseFloat(effectiveTax.toFixed(2));
  const grandTotal = Math.max(0, parseFloat((effectiveTaxable + effectiveTax + shippingFee).toFixed(2)));

  let cgst = 0, sgst = 0, igst = 0;
  if (isInterState) {
    igst = taxTotal;
  } else {
    cgst = parseFloat((taxTotal / 2).toFixed(2));
    sgst = parseFloat((taxTotal / 2).toFixed(2));
  }

  return {
    calculatedItems,
    subTotal,
    taxTotal,
    cgst,
    sgst,
    igst,
    discountAmount,
    discountType: discountType || 'flat',
    discountValue: discountType === 'percentage' ? rawDiscountVal : discountAmount,
    shippingFee,
    grandTotal
  };
}

// Helper: Deduct or restore inventory stock for invoice items (batched in single DB round trip when possible)
async function adjustStockForItems(items, userId, direction = -1, skipStockProductIds = new Set()) {
  if (!Array.isArray(items) || items.length === 0) return;

  const canBulkWrite =
    typeof Product.bulkWrite === 'function' &&
    !Product.findOneAndUpdate?.mock &&
    mongoose.connection.readyState === 1;

  if (canBulkWrite) {
    const ops = [];
    for (const item of items) {
      if (skipStockProductIds.has(String(item.id || '')) || (Array.isArray(item.unitIds) && item.unitIds.length > 0)) {
        continue;
      }
      const qty = (Number(item.quantity) || 0) * direction;
      if (item.id && mongoose.Types.ObjectId.isValid(item.id) && qty !== 0) {
        if (item.variantId) {
          ops.push({
            updateOne: {
              filter: {
                _id: item.id,
                userId,
                trackQuantity: { $ne: false },
                productType: { $nin: NON_STOCK_PRODUCT_TYPES },
                variants: { $elemMatch: { id: item.variantId, trackQuantity: { $ne: false } } }
              },
              update: { $inc: { "variants.$.stock": qty, stock: qty } }
            }
          });
        } else {
          ops.push({
            updateOne: {
              filter: {
                _id: item.id,
                userId,
                trackQuantity: { $ne: false },
                productType: { $nin: NON_STOCK_PRODUCT_TYPES }
              },
              update: { $inc: { stock: qty } }
            }
          });
        }
      }
    }
    if (ops.length > 0) {
      await Product.bulkWrite(ops, { ordered: false });
    }
    return;
  }

  const updates = [];
  for (const item of items) {
    if (skipStockProductIds.has(String(item.id || '')) || (Array.isArray(item.unitIds) && item.unitIds.length > 0)) {
      continue;
    }
    const qty = (Number(item.quantity) || 0) * direction;
    if (item.id && mongoose.Types.ObjectId.isValid(item.id) && qty !== 0) {
      if (item.variantId) {
        updates.push(
          Product.findOneAndUpdate(
            {
              _id: item.id,
              userId,
              trackQuantity: { $ne: false },
              productType: { $nin: NON_STOCK_PRODUCT_TYPES },
              variants: { $elemMatch: { id: item.variantId, trackQuantity: { $ne: false } } }
            },
            {
              $inc: {
                "variants.$.stock": qty,
                stock: qty
              }
            }
          )
        );
      } else {
        updates.push(
          Product.findOneAndUpdate(
            {
              _id: item.id,
              userId,
              trackQuantity: { $ne: false },
              productType: { $nin: NON_STOCK_PRODUCT_TYPES }
            },
            { $inc: { stock: qty } }
          )
        );
      }
    }
  }
  if (updates.length > 0) {
    await Promise.all(updates);
  }
}

const INITIAL_PAID_METHOD_ALLOWLIST = ['Cash', 'UPI', 'Card', 'Bank Transfer'];

function normalizeServerCustomer(customer) {
  const src = customer && typeof customer === 'object' ? customer : {};
  const id = isRegisteredCustomerId(src.id) ? String(src.id).trim() : '';
  return {
    ...src,
    id,
    name: sanitizeCustomerName(src.name),
    phone: String(src.phone || '').trim(),
    email: String(src.email || '').trim(),
    gstin: String(src.gstin || '').trim(),
    pan: String(src.pan || '').trim(),
    address: String(src.address || '').trim()
  };
}

function resolveInitialPaymentMethod(paymentMode, paidPaymentMode) {
  const modeLower = String(paymentMode || 'Cash').toLowerCase();
  const isCreditMode = modeLower === 'udhaar' || modeLower === 'credit';
  if (!isCreditMode) return paymentMode || 'Cash';
  const cleanPaidMode = String(paidPaymentMode || '').trim();
  return INITIAL_PAID_METHOD_ALLOWLIST.includes(cleanPaidMode) ? cleanPaidMode : 'Cash';
}

async function resolveAuthorizedPaymentAccount(targetUserId, paymentAccountId, paymentAccountName, method) {
  const expectedType = mapModeToBookChannel(method);
  const cleanId = String(paymentAccountId || '').trim();
  const cleanName = String(paymentAccountName || '').trim();
  if (!expectedType || expectedType === 'CASH') {
    return { accountId: '', accountName: '' };
  }
  if (cleanId && mongoose.Types.ObjectId.isValid(cleanId)) {
    const acc = await FinancialAccount.findOne({ _id: cleanId, userId: targetUserId }).lean();
    if (acc && acc.accountType === expectedType) {
      return { accountId: String(acc._id), accountName: acc.name || cleanName };
    }
  }
  return { accountId: '', accountName: cleanName };
}

async function verifyAdminCreditOverride({ actorUser, storeUserId, customerId, body }) {
  const rawToken = String(body?.adminOverrideToken || '').trim();
  if (rawToken) {
    try {
      const decoded = jwt.verify(rawToken, JWT_SECRET);
      if (
        decoded &&
        decoded.purpose === 'credit_limit_override' &&
        String(decoded.storeUserId) === String(storeUserId) &&
        (!decoded.customerId || String(decoded.customerId) === String(customerId || ''))
      ) {
        const approver = await User.findById(decoded.approvedById);
        if (
          approver &&
          approver.isActive &&
          approver.isVerified !== false &&
          STAFF_MANAGER_ROLES.includes(approver.role) &&
          String(getStoreUserId(approver)) === String(storeUserId)
        ) {
          return {
            approved: true,
            approvedByName: approver.name || approver.username || decoded.approvedByName || 'Admin'
          };
        }
      }
    } catch {
      // Invalid or expired override token; reject below
    }
  }

  if (body?.adminCreditOverride === true && actorUser && STAFF_MANAGER_ROLES.includes(actorUser.role)) {
    return {
      approved: true,
      approvedByName: actorUser.name || actorUser.username || 'Admin'
    };
  }

  return { approved: false, approvedByName: '' };
}

async function assertCustomerCreditLimitOrOverride({
  customerDoc,
  newDueAmount,
  previousInvoiceDueAmount = 0,
  storeUserId,
  actorUser = null,
  body = {}
}) {
  if (!customerDoc) {
    return { creditLimitOverride: false, creditLimitApprovedBy: '' };
  }
  const evaluation = evaluateCustomerCreditLimit({
    customer: customerDoc,
    newDueAmount,
    previousInvoiceDueAmount
  });
  if (!evaluation.exceeded) {
    return { creditLimitOverride: false, creditLimitApprovedBy: '' };
  }

  const verification = await verifyAdminCreditOverride({
    actorUser,
    storeUserId,
    customerId: String(customerDoc._id || customerDoc.id || ''),
    body
  });
  if (verification.approved) {
    return {
      creditLimitOverride: true,
      creditLimitApprovedBy: verification.approvedByName
    };
  }

  const err = new Error(
    `Credit limit exceeded for ${customerDoc.name || 'Customer'}: Previous balance ₹${evaluation.previousCredit} + Bill credit ₹${evaluation.newDueAmount} = ₹${evaluation.projectedCredit} exceeds limit ₹${evaluation.creditLimit}. Admin confirmation required.`
  );
  err.status = 409;
  err.payload = {
    code: 'CREDIT_LIMIT_EXCEEDED',
    requiresAdminOverride: true,
    canSelfOverride: Boolean(actorUser && STAFF_MANAGER_ROLES.includes(actorUser.role)),
    customerId: String(customerDoc._id || customerDoc.id || ''),
    customerName: customerDoc.name || '',
    ...evaluation
  };
  throw err;
}

// Helper: Create finalized sale invoice, update stock, counter, and customer Khata balance
async function createFinalInvoiceForUser({ targetUserId, body, actorUser = null, skipCreditLimitCheck = false }) {
  const {
    items,
    customer,
    paymentMode = 'Cash',
    paidPaymentMode = '',
    paymentAccountId = '',
    paymentAccountName = '',
    discount = 0,
    discountType = 'flat',
    discountValue = 0,
    shippingCharges = 0,
    shippingDetails = '',
    shippingAddress = '',
    shippingStatus = '',
    deliveredTo = '',
    paymentTerm = '',
    dueDate: inputDueDate = null,
    recurringId = '',
    isInterState = false,
    notes = '',
    paidAmount: inputPaidAmount,
    paymentNote = '',
    date: inputDate,
    source = 'pos',
    printFormat = ''
  } = body;

  if (!items || !items.length) {
    throw new Error("Invoice must contain at least one item");
  }

  const breakdown = await computeSaleBreakdown({
    items,
    discount,
    discountType,
    discountValue,
    isInterState,
    shippingCharges
  });

  const modeLower = String(paymentMode || 'Cash').toLowerCase();
  const isCreditMode = modeLower === 'udhaar' || modeLower === 'credit';

  let paidAmount = breakdown.grandTotal;
  if (inputPaidAmount !== undefined && inputPaidAmount !== '' && !isNaN(Number(inputPaidAmount))) {
    paidAmount = Math.max(0, Math.min(breakdown.grandTotal, parseFloat(Number(inputPaidAmount).toFixed(2))));
  } else if (isCreditMode) {
    paidAmount = 0;
  }

  const dueAmount = Math.max(0, parseFloat((breakdown.grandTotal - paidAmount).toFixed(2)));
  const status = dueAmount === 0
    ? "COMPLETED"
    : (paidAmount > 0 ? "PAID_PARTIAL" : "UNPAID");

  let resolvedCustomer = normalizeServerCustomer(customer);
  const canLookupCustomer =
    isRegisteredCustomerId(resolvedCustomer?.id) &&
    mongoose.Types.ObjectId.isValid(resolvedCustomer.id);

  const [dbCust, initialSettings] = await Promise.all([
    canLookupCustomer
      ? Customer.findOne({ _id: resolvedCustomer.id, userId: targetUserId }).lean()
      : Promise.resolve(null),
    Settings.findOne({ userId: targetUserId })
  ]);

  let creditLimitAudit = { creditLimitOverride: false, creditLimitApprovedBy: '' };
  if (!skipCreditLimitCheck && dueAmount > 0 && dbCust) {
    creditLimitAudit = await assertCustomerCreditLimitOrOverride({
      customerDoc: dbCust,
      newDueAmount: dueAmount,
      previousInvoiceDueAmount: 0,
      storeUserId: targetUserId,
      actorUser,
      body
    });
  }

  const saleDatePreview = inputDate
    ? new Date(String(inputDate).includes('T') ? inputDate : `${inputDate}T12:00:00`)
    : new Date();
  const validSaleDatePreview = isNaN(saleDatePreview.getTime()) ? new Date() : saleDatePreview;

  await allocateUnitsForSale({
    userId: targetUserId,
    items: breakdown.calculatedItems,
    invoiceId: '',
    invoiceNumber: '',
    saleDate: validSaleDatePreview,
    customer: resolvedCustomer
  });

  const skipStockProductIds = new Set(
    breakdown.calculatedItems
      .filter((it) => it.trackingType && it.trackingType !== 'none' && it.id)
      .map((it) => String(it.id))
  );

  await adjustStockForItems(breakdown.calculatedItems, targetUserId, -1, skipStockProductIds);

  // Determine next collision-free invoice number
  let userSettings = initialSettings;
  if (!userSettings) {
    userSettings = await Settings.create({
      userId: targetUserId,
      invoiceCounter: 1000,
      themeColor: BRAND_DEFAULT_THEME_COLOR,
      themeVersion: CURRENT_THEME_VERSION
    });
  }

  const prefix = userSettings.invoicePrefix || 'INV';
  const cleanPrefix = prefix.endsWith('-') ? prefix : `${prefix}-`;
  let nextCounter = (userSettings.invoiceCounter || 1000) + 1;
  let invoiceNumber = `${cleanPrefix}${nextCounter}`;

  while (await Invoice.findOne({ userId: targetUserId, invoiceNumber })) {
    nextCounter++;
    invoiceNumber = `${cleanPrefix}${nextCounter}`;
  }

  await Settings.findOneAndUpdate(
    { userId: targetUserId },
    { invoiceCounter: nextCounter }
  );

  const saleDate = inputDate
    ? new Date(String(inputDate).includes('T') ? inputDate : `${inputDate}T12:00:00`)
    : new Date();
  const validSaleDate = isNaN(saleDate.getTime()) ? new Date() : saleDate;
  const computedDueDate = computeDueDate(validSaleDate, paymentTerm, inputDueDate);

  if (dbCust) {
    resolvedCustomer = {
      ...resolvedCustomer,
      email: resolvedCustomer.email || dbCust.email || '',
      gstin: (resolvedCustomer.gstin || dbCust.gstin || '').toUpperCase(),
      pan: (resolvedCustomer.pan || dbCust.pan || '').toUpperCase(),
      phone: resolvedCustomer.phone || dbCust.phone || '',
      address: resolvedCustomer.address || dbCust.address || ''
    };
  }

  const normalizedPrintFormat = ['a4', 'thermal'].includes(String(printFormat || '').toLowerCase())
    ? String(printFormat).toLowerCase()
    : '';

  const initialMethod = resolveInitialPaymentMethod(paymentMode, paidPaymentMode);
  const resolvedPayAccount = paidAmount > 0
    ? await resolveAuthorizedPaymentAccount(targetUserId, paymentAccountId, paymentAccountName, initialMethod)
    : { accountId: '', accountName: '' };
  const initialPayments = paidAmount > 0
    ? [{
      method: initialMethod,
      amount: paidAmount,
      accountId: resolvedPayAccount.accountId,
      accountName: resolvedPayAccount.accountName,
      date: validSaleDate,
      note: paymentNote || (source === 'add_sale' ? 'Initial Payment' : '')
    }]
    : [];

  let newInvoice;
  let attempts = 0;
  while (attempts < 5) {
    try {
      newInvoice = await Invoice.create({
        userId: targetUserId,
        invoiceNumber,
        source,
        printFormat: normalizedPrintFormat,
        recurringId: recurringId || '',
        date: validSaleDate,
        dueDate: computedDueDate,
        customer: resolvedCustomer,
        items: breakdown.calculatedItems,
        subTotal: breakdown.subTotal,
        taxTotal: breakdown.taxTotal,
        cgst: breakdown.cgst,
        sgst: breakdown.sgst,
        igst: breakdown.igst,
        discountType: breakdown.discountType,
        discountValue: breakdown.discountValue,
        discount: breakdown.discountAmount,
        shippingCharges: breakdown.shippingFee,
        shippingDetails: shippingDetails || '',
        shippingAddress: shippingAddress || '',
        shippingStatus: shippingStatus || '',
        deliveredTo: deliveredTo || '',
        paymentTerm: paymentTerm || '',
        grandTotal: breakdown.grandTotal,
        paymentMode: paymentMode || "Cash",
        paidAmount,
        dueAmount,
        creditLimitOverride: creditLimitAudit.creditLimitOverride,
        creditLimitApprovedBy: creditLimitAudit.creditLimitApprovedBy,
        payments: initialPayments,
        status,
        notes: notes || ''
      });
      break;
    } catch (createErr) {
      if (createErr.code === 11000 && attempts < 4) {
        attempts++;
        nextCounter++;
        invoiceNumber = `${cleanPrefix}${nextCounter}`;
        await Settings.findOneAndUpdate(
          { userId: targetUserId },
          { invoiceCounter: nextCounter }
        );
      } else {
        await releaseUnitsFromSale({
          userId: targetUserId,
          items: breakdown.calculatedItems,
          reason: 'INVOICE_CREATE_FAILED'
        }).catch(() => {});
        throw createErr;
      }
    }
  }

  if (newInvoice && breakdown.calculatedItems.some((it) => Array.isArray(it.unitIds) && it.unitIds.length > 0)) {
    await stampInvoiceRefOnSoldUnits({
      userId: targetUserId,
      items: breakdown.calculatedItems,
      invoiceId: newInvoice.id || newInvoice._id,
      invoiceNumber: newInvoice.invoiceNumber
    });
  }

  // Sync Customer Khata if any dueAmount remains for a registered customer
  if (dueAmount > 0 && isRegisteredCustomerId(resolvedCustomer?.id)) {
    if (mongoose.Types.ObjectId.isValid(resolvedCustomer.id)) {
      const cust = await Customer.findOneAndUpdate(
        { _id: resolvedCustomer.id, userId: targetUserId },
        {
          $inc: { balance: dueAmount },
          lastTransactionDate: validSaleDate
        },
        { new: true }
      );

      if (cust) {
        await KhataEntry.create({
          userId: targetUserId,
          customerId: cust.id,
          date: validSaleDate,
          type: "DEBIT",
          amount: dueAmount,
          referenceInvoice: newInvoice.invoiceNumber,
          note: source === 'add_sale'
            ? (paidAmount > 0 ? `Sales Invoice Due (Paid ₹${paidAmount})` : 'Sales Invoice Credit')
            : (source === 'import' ? 'Imported Sale Credit' : 'POS Checkout Bill Credit')
        });
      }
    }
  }

  return newInvoice;
}

registerJobHandlers({
  'support.notify': async (payload) => {
    const ticket = await SupportRequest.findById(payload.ticketId);
    if (!ticket) throw new Error('Support ticket not found');
    return notifySupportDesk(ticket);
  },
  'invoice.reminder': async (payload, job) => {
    const invoice = await Invoice.findOne({ _id: payload.invoiceId, userId: job.userId });
    if (!invoice) throw new Error('Invoice not found');
    const [settings, cust] = await Promise.all([
      Settings.findOne({ userId: invoice.userId }),
      invoice.customer?.id && mongoose.Types.ObjectId.isValid(invoice.customer.id)
        ? Customer.findOne({ _id: invoice.customer.id, userId: invoice.userId })
        : null
    ]);
    const result = await dispatchInvoiceReminder({
      invoice,
      settings: settings || {},
      customerRecord: cust || null,
      channel: payload.channel || 'auto',
      note: payload.note || '',
      now: payload.now ? new Date(payload.now) : new Date()
    });
    return {
      invoiceNumber: invoice.invoiceNumber,
      emailSent: Boolean(result.emailResult?.sent),
      emailMode: result.emailResult?.mode || null
    };
  },
  'invoice.reminders.run': async (payload, job) => {
    const summary = await runAutoRemindersForUser({
      userId: job.userId,
      force: Boolean(payload.force),
      now: payload.now ? new Date(payload.now) : new Date()
    });
    return {
      processed: summary.processed || 0,
      emailsSent: summary.emailsSent || 0,
      whatsappQueued: summary.whatsappQueued || 0,
      reason: summary.reason || ''
    };
  },
  'recurring.invoices.runDue': async (payload, job) => {
    return runDueRecurringForUser({
      userId: job.userId,
      createFinalInvoiceForUser,
      now: payload.now ? new Date(payload.now) : new Date()
    });
  }
});

// Create a new invoice (saved under logged-in user)
app.post('/api/invoices', authenticateToken, requireRole(...BILLING_WRITE_ROLES), async (req, res) => {
  try {
    if (!req.body?.items || !req.body.items.length) {
      return res.status(400).json({ success: false, message: "Invoice must contain at least one item" });
    }

    const targetUserId = getStoreUserId(req.user);
    const newInvoice = await createFinalInvoiceForUser({ targetUserId, body: req.body, actorUser: req.user });
    res.status(201).json({ success: true, invoice: newInvoice });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, message: err.message, ...(err.payload || {}) });
  }
});

// Update an existing invoice (isolated to owner, adjusts inventory stock & Khata ledger)
app.put('/api/invoices/:id', authenticateToken, requireRole(...BILLING_WRITE_ROLES), async (req, res) => {
  try {
    const query = { userId: getStoreUserId(req.user) };
    if (mongoose.Types.ObjectId.isValid(req.params.id)) {
      query._id = req.params.id;
    } else {
      query.invoiceNumber = req.params.id;
    }

    const existingInvoice = await Invoice.findOne(query);
    if (!existingInvoice) {
      return res.status(404).json({ success: false, message: "Invoice not found or access denied" });
    }

    const ownerUserId = existingInvoice.userId;
    const {
      customer,
      items,
      paymentMode,
      paidPaymentMode,
      discount,
      discountType,
      discountValue,
      shippingCharges,
      shippingDetails,
      shippingAddress,
      shippingStatus,
      deliveredTo,
      paymentTerm,
      dueDate: inputDueDate,
      isInterState,
      notes,
      status,
      paidAmount: inputPaidAmount,
      paymentNote,
      paymentAccountId,
      paymentAccountName,
      date: inputDate,
      printFormat
    } = req.body;

    let calculatedItems = existingInvoice.items;
    let subTotal = existingInvoice.subTotal;
    let taxTotal = existingInvoice.taxTotal;
    let cgst = existingInvoice.cgst;
    let sgst = existingInvoice.sgst;
    let igst = existingInvoice.igst;
    let grandTotal = existingInvoice.grandTotal;
    let discountAmount = discount !== undefined ? Math.max(0, Number(discount) || 0) : (existingInvoice.discount || 0);
    let finalDiscountType = discountType || existingInvoice.discountType || 'flat';
    let finalDiscountValue = discountValue !== undefined ? Number(discountValue) : (existingInvoice.discountValue || discountAmount);
    let shippingFee = shippingCharges !== undefined ? Math.max(0, Number(shippingCharges) || 0) : (existingInvoice.shippingCharges || 0);

    // Pre-calculate breakdown & enforce Khata Credit Limit BEFORE mutating stock, units, or balances
    let computedUpdateBreakdown = null;
    let previewGrandTotal = grandTotal;
    if (items && Array.isArray(items) && items.length > 0) {
      computedUpdateBreakdown = await computeSaleBreakdown({
        items,
        discount: discountAmount,
        discountType: finalDiscountType,
        discountValue: finalDiscountValue,
        isInterState: isInterState !== undefined ? Boolean(isInterState) : (existingInvoice.igst > 0),
        shippingCharges: shippingFee
      });
      previewGrandTotal = computedUpdateBreakdown.grandTotal;
    } else if (discount !== undefined || shippingCharges !== undefined) {
      const baseNet = Math.max(0, (existingInvoice.subTotal || 0) + (existingInvoice.taxTotal || 0));
      previewGrandTotal = Math.max(0, parseFloat((baseNet + shippingFee).toFixed(2)));
      if (discount !== undefined && discount !== existingInvoice.discount) {
        const grossAmount = (existingInvoice.subTotal || 0) + (existingInvoice.discount || 0);
        const taxableRatio = grossAmount > 0 ? Math.max(0, (grossAmount - discountAmount) / grossAmount) : 1;
        const effectiveTax = existingInvoice.taxTotal * taxableRatio;
        previewGrandTotal = Math.max(0, parseFloat(((grossAmount - discountAmount) + effectiveTax + shippingFee).toFixed(2)));
      }
    }

    const oldPaymentMode = existingInvoice.paymentMode;
    const newPaymentMode = paymentMode || existingInvoice.paymentMode;
    const oldCustomerId = existingInvoice.customer?.id;
    const newCustomerObj = normalizeServerCustomer(customer || existingInvoice.customer);
    const newCustomerId = newCustomerObj?.id;
    const hadPreviousDue = (existingInvoice.dueAmount || 0) > 0 || oldPaymentMode === 'Udhaar' || oldPaymentMode === 'Credit';
    const oldRollback = hadPreviousDue
      ? (existingInvoice.dueAmount !== undefined && existingInvoice.dueAmount !== null
          ? Number(existingInvoice.dueAmount)
          : Number(existingInvoice.grandTotal))
      : 0;

    const previewIsCreditMode = newPaymentMode === 'Udhaar' || newPaymentMode === 'Credit';
    let previewPaidAmount = previewGrandTotal;
    if (inputPaidAmount !== undefined && inputPaidAmount !== '' && !isNaN(Number(inputPaidAmount))) {
      previewPaidAmount = Math.max(0, Math.min(previewGrandTotal, parseFloat(Number(inputPaidAmount).toFixed(2))));
    } else if (previewIsCreditMode) {
      previewPaidAmount = 0;
    }
    const previewDueAmount = Math.max(0, parseFloat((previewGrandTotal - previewPaidAmount).toFixed(2)));

    let creditLimitAudit = { creditLimitOverride: false, creditLimitApprovedBy: '' };
    if (previewDueAmount > 0 && isRegisteredCustomerId(newCustomerId) && mongoose.Types.ObjectId.isValid(newCustomerId)) {
      const dbTargetCust = await Customer.findOne({ _id: newCustomerId, userId: ownerUserId }).lean();
      if (dbTargetCust) {
        const sameRegisteredCustomer =
          isRegisteredCustomerId(oldCustomerId) && String(oldCustomerId) === String(newCustomerId);
        creditLimitAudit = await assertCustomerCreditLimitOrOverride({
          customerDoc: dbTargetCust,
          newDueAmount: previewDueAmount,
          previousInvoiceDueAmount: sameRegisteredCustomer ? oldRollback : 0,
          storeUserId: ownerUserId,
          actorUser: req.user,
          body: req.body
        });
      }
    }

    // 1. If items are being updated, reconcile stock & serial/IMEI units
    if (computedUpdateBreakdown) {
      const oldTrackedIds = new Set(
        (existingInvoice.items || [])
          .filter((it) => (it.trackingType && it.trackingType !== 'none') || (Array.isArray(it.unitIds) && it.unitIds.length > 0))
          .map((it) => String(it.id || ''))
          .filter(Boolean)
      );
      await releaseUnitsFromSale({
        userId: ownerUserId,
        items: existingInvoice.items,
        invoiceId: existingInvoice.id || existingInvoice._id,
        invoiceNumber: existingInvoice.invoiceNumber,
        reason: 'INVOICE_EDITED'
      });
      await adjustStockForItems(existingInvoice.items, ownerUserId, 1, oldTrackedIds);

      const breakdown = computedUpdateBreakdown;

      calculatedItems = breakdown.calculatedItems;
      await allocateUnitsForSale({
        userId: ownerUserId,
        items: calculatedItems,
        invoiceId: existingInvoice.id || existingInvoice._id,
        invoiceNumber: existingInvoice.invoiceNumber,
        saleDate: inputDate ? new Date(String(inputDate).includes('T') ? inputDate : `${inputDate}T12:00:00`) : existingInvoice.date,
        customer: customer || existingInvoice.customer
      });
      const newTrackedIds = new Set(
        calculatedItems
          .filter((it) => it.trackingType && it.trackingType !== 'none' && it.id)
          .map((it) => String(it.id))
      );
      await adjustStockForItems(calculatedItems, ownerUserId, -1, newTrackedIds);

      subTotal = breakdown.subTotal;
      taxTotal = breakdown.taxTotal;
      cgst = breakdown.cgst;
      sgst = breakdown.sgst;
      igst = breakdown.igst;
      discountAmount = breakdown.discountAmount;
      finalDiscountType = breakdown.discountType;
      finalDiscountValue = breakdown.discountValue;
      shippingFee = breakdown.shippingFee;
      grandTotal = breakdown.grandTotal;
    } else if (discount !== undefined || shippingCharges !== undefined) {
      const oldShipping = existingInvoice.shippingCharges || 0;
      const baseNet = Math.max(0, (existingInvoice.subTotal || 0) + (existingInvoice.taxTotal || 0));
      grandTotal = Math.max(0, parseFloat((baseNet + shippingFee).toFixed(2)));
      if (discount !== undefined && discount !== existingInvoice.discount) {
        const grossAmount = (existingInvoice.subTotal || 0) + (existingInvoice.discount || 0);
        const taxableRatio = grossAmount > 0 ? Math.max(0, (grossAmount - discountAmount) / grossAmount) : 1;
        const effectiveTax = existingInvoice.taxTotal * taxableRatio;
        grandTotal = Math.max(0, parseFloat(((grossAmount - discountAmount) + effectiveTax + shippingFee).toFixed(2)));
        const isInter = isInterState !== undefined ? Boolean(isInterState) : (existingInvoice.igst > 0);
        if (isInter) {
          igst = parseFloat(effectiveTax.toFixed(2));
          cgst = 0;
          sgst = 0;
        } else {
          cgst = parseFloat((effectiveTax / 2).toFixed(2));
          sgst = parseFloat((effectiveTax / 2).toFixed(2));
          igst = 0;
        }
      }
    }

    // 2. Reconcile Khata / Udhaar (Credit) adjustments
    if (hadPreviousDue && isRegisteredCustomerId(oldCustomerId) && mongoose.Types.ObjectId.isValid(oldCustomerId)) {
      if (oldRollback > 0) {
        await Customer.findOneAndUpdate(
          { _id: oldCustomerId, userId: ownerUserId },
          { $inc: { balance: -oldRollback } }
        );
      }
      await KhataEntry.deleteMany(
        scopeKhataFilter(ownerUserId, {
          customerId: String(oldCustomerId),
          referenceInvoice: existingInvoice.invoiceNumber
        })
      );
    }

    // Calculate new paidAmount, dueAmount and status
    const isCreditMode = newPaymentMode === 'Udhaar' || newPaymentMode === 'Credit';
    let paidAmount = grandTotal;
    if (inputPaidAmount !== undefined && inputPaidAmount !== '' && !isNaN(Number(inputPaidAmount))) {
      paidAmount = Math.max(0, Math.min(grandTotal, parseFloat(Number(inputPaidAmount).toFixed(2))));
    } else if (isCreditMode) {
      paidAmount = 0;
    }

    const dueAmount = Math.max(0, parseFloat((grandTotal - paidAmount).toFixed(2)));
    const finalStatus = status || (dueAmount === 0 ? "COMPLETED" : (paidAmount > 0 ? "PAID_PARTIAL" : "UNPAID"));

    if (dueAmount > 0 && isRegisteredCustomerId(newCustomerId) && mongoose.Types.ObjectId.isValid(newCustomerId)) {
      const updatedCust = await Customer.findOneAndUpdate(
        { _id: newCustomerId, userId: ownerUserId },
        {
          $inc: { balance: dueAmount },
          lastTransactionDate: new Date()
        },
        { new: true }
      );
      if (updatedCust) {
        await KhataEntry.create({
          userId: ownerUserId,
          customerId: updatedCust.id || newCustomerId,
          date: inputDate ? new Date(inputDate) : new Date(),
          type: "DEBIT",
          amount: dueAmount,
          referenceInvoice: existingInvoice.invoiceNumber,
          note: "Updated Invoice Bill Credit"
        });
      }
    }

    // 3. Update Invoice document
    let finalCustomer = newCustomerObj;
    if (isRegisteredCustomerId(finalCustomer?.id) && mongoose.Types.ObjectId.isValid(finalCustomer.id)) {
      const dbCust = await Customer.findOne({ _id: finalCustomer.id, userId: ownerUserId }).lean();
      if (dbCust) {
        finalCustomer = {
          ...finalCustomer,
          email: finalCustomer.email || dbCust.email || '',
          gstin: (finalCustomer.gstin || dbCust.gstin || '').toUpperCase()
        };
      }
    }

    existingInvoice.customer = finalCustomer;
    existingInvoice.items = calculatedItems;
    existingInvoice.subTotal = subTotal;
    existingInvoice.taxTotal = taxTotal;
    existingInvoice.cgst = cgst;
    existingInvoice.sgst = sgst;
    existingInvoice.igst = igst;
    existingInvoice.discountType = finalDiscountType;
    existingInvoice.discountValue = finalDiscountValue;
    existingInvoice.discount = discountAmount;
    existingInvoice.shippingCharges = shippingFee;
    if (shippingDetails !== undefined) existingInvoice.shippingDetails = shippingDetails;
    if (shippingAddress !== undefined) existingInvoice.shippingAddress = shippingAddress;
    if (shippingStatus !== undefined) existingInvoice.shippingStatus = shippingStatus;
    if (deliveredTo !== undefined) existingInvoice.deliveredTo = deliveredTo;
    if (paymentTerm !== undefined) existingInvoice.paymentTerm = paymentTerm;
    existingInvoice.grandTotal = grandTotal;
    existingInvoice.paymentMode = newPaymentMode;
    existingInvoice.paidAmount = paidAmount;
    existingInvoice.dueAmount = dueAmount;
    if (creditLimitAudit.creditLimitOverride) {
      existingInvoice.creditLimitOverride = true;
      existingInvoice.creditLimitApprovedBy = creditLimitAudit.creditLimitApprovedBy;
    } else if (dueAmount === 0) {
      existingInvoice.creditLimitOverride = false;
      existingInvoice.creditLimitApprovedBy = '';
    }
    existingInvoice.status = finalStatus;
    if (
      (!Array.isArray(existingInvoice.payments) || existingInvoice.payments.length <= 1) &&
      (inputPaidAmount !== undefined || paymentMode !== undefined || paidPaymentMode !== undefined || paymentNote !== undefined || paymentAccountId !== undefined || paymentAccountName !== undefined)
    ) {
      if (paidAmount > 0) {
        const prevFirst = existingInvoice.payments?.[0] || {};
        const fallbackPrevMethod =
          prevFirst.method && !['udhaar', 'credit'].includes(String(prevFirst.method).toLowerCase())
            ? prevFirst.method
            : resolveInitialPaymentMethod(newPaymentMode, paidPaymentMode);
        const nextMethod = (paidPaymentMode !== undefined || paymentMode !== undefined)
          ? resolveInitialPaymentMethod(newPaymentMode, paidPaymentMode)
          : fallbackPrevMethod;
        const nextAcc = (paymentAccountId !== undefined || paymentAccountName !== undefined)
          ? await resolveAuthorizedPaymentAccount(ownerUserId, paymentAccountId, paymentAccountName, nextMethod)
          : (prevFirst.accountId || prevFirst.accountName
              ? await resolveAuthorizedPaymentAccount(ownerUserId, prevFirst.accountId, prevFirst.accountName, nextMethod)
              : { accountId: '', accountName: '' });
        existingInvoice.payments = [{
          method: nextMethod,
          amount: paidAmount,
          accountId: nextAcc.accountId,
          accountName: nextAcc.accountName,
          date: prevFirst.date || existingInvoice.date || new Date(),
          note: paymentNote !== undefined ? paymentNote : (prevFirst.note || ''),
          utr: prevFirst.utr || ''
        }];
      } else {
        existingInvoice.payments = [];
      }
    }
    if (notes !== undefined) existingInvoice.notes = notes;
    if (printFormat !== undefined && ['a4', 'thermal', ''].includes(String(printFormat || '').toLowerCase())) {
      existingInvoice.printFormat = String(printFormat || '').toLowerCase();
    }
    if (inputDate) existingInvoice.date = new Date(String(inputDate).includes('T') ? inputDate : `${inputDate}T12:00:00`);
    if (inputDueDate !== undefined || paymentTerm !== undefined || inputDate !== undefined) {
      existingInvoice.dueDate = computeDueDate(
        existingInvoice.date,
        existingInvoice.paymentTerm,
        inputDueDate !== undefined ? inputDueDate : existingInvoice.dueDate
      );
    }

    await existingInvoice.save();
    res.json({ success: true, invoice: existingInvoice, message: "Invoice updated successfully" });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, message: err.message, ...(err.payload || {}) });
  }
});

// Record payment against an unpaid or partially paid invoice
app.post('/api/invoices/:id/payment', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const query = { userId: getStoreUserId(req.user) };
    if (mongoose.Types.ObjectId.isValid(req.params.id)) {
      query._id = req.params.id;
    } else {
      query.invoiceNumber = req.params.id;
    }

    const invoice = await Invoice.findOne(query);
    if (!invoice) {
      return res.status(404).json({ success: false, message: "Invoice not found or access denied" });
    }

    const amount = Number(req.body.amount);
    const method = req.body.method || 'Cash';
    const note = req.body.note || 'Invoice Payment Collected';
    const payDate = req.body.date ? new Date(req.body.date) : new Date();
    const utr = req.body.utr || '';

    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ success: false, message: "Valid positive payment amount is required" });
    }

    const { appliedAmount } = await applyInvoicePaymentRecord({
      invoice,
      amount,
      method,
      note,
      payDate,
      utr
    });

    res.json({ success: true, invoice, message: `Payment of ₹${appliedAmount} recorded.` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Delete an invoice (isolated to owner, restores inventory stock & reconciles Khata ledger)
app.delete('/api/invoices/:id', authenticateToken, requireRole(...MANAGEMENT_ROLES), async (req, res) => {
  try {
    const query = { userId: getStoreUserId(req.user) };
    if (mongoose.Types.ObjectId.isValid(req.params.id)) {
      query._id = req.params.id;
    } else {
      query.invoiceNumber = req.params.id;
    }

    const invoice = await Invoice.findOne(query);
    if (!invoice) {
      return res.status(404).json({ success: false, message: "Invoice not found or access denied" });
    }

    const ownerUserId = invoice.userId;

    // 1. Restore product inventory stock & IMEI/Serial units for each item in the invoice
    const delTrackedIds = new Set(
      (invoice.items || [])
        .filter((it) => (it.trackingType && it.trackingType !== 'none') || (Array.isArray(it.unitIds) && it.unitIds.length > 0))
        .map((it) => String(it.id || ''))
        .filter(Boolean)
    );
    await releaseUnitsFromSale({
      userId: ownerUserId,
      items: invoice.items,
      invoiceId: invoice.id || invoice._id,
      invoiceNumber: invoice.invoiceNumber,
      reason: 'INVOICE_DELETED'
    });
    await adjustStockForItems(invoice.items, ownerUserId, 1, delTrackedIds);

    // 2. Adjust Customer Khata balance if Udhaar / Partial / Due transaction
    const hadDue = (invoice.dueAmount || 0) > 0 || invoice.paymentMode === 'Udhaar' || invoice.paymentMode === 'Credit';
    if (hadDue && isRegisteredCustomerId(invoice.customer?.id)) {
      if (mongoose.Types.ObjectId.isValid(invoice.customer.id)) {
        const rollbackAmount = invoice.dueAmount !== undefined && invoice.dueAmount !== null ? invoice.dueAmount : invoice.grandTotal;
        if (rollbackAmount > 0) {
          await Customer.findOneAndUpdate(
            { _id: invoice.customer.id, userId: ownerUserId },
            {
              $inc: { balance: -rollbackAmount },
              lastTransactionDate: new Date()
            }
          );
        }
        await KhataEntry.deleteMany(
          scopeKhataFilter(ownerUserId, {
            customerId: String(invoice.customer.id),
            referenceInvoice: invoice.invoiceNumber
          })
        );
      }
    }

    // 3. Delete invoice from database
    await Invoice.deleteOne({ _id: invoice._id });

    res.json({ success: true, message: `Invoice ${invoice.invoiceNumber} deleted successfully` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// --- 2C. SELL RETURNS / CREDIT NOTES (ISOLATED PER USER) ---

app.get('/api/sell-returns', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const returns = await SellReturn.find({ userId: getStoreUserId(req.user) }).sort({ createdAt: -1 });
    res.json({ success: true, count: returns.length, returns });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.post('/api/sell-returns', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const {
      originalInvoiceId = '',
      originalInvoiceNumber = '',
      invoiceDate: inputInvoiceDate,
      customer,
      items,
      refundMode = 'Cash',
      adjustKhata = false,
      isInterState = false,
      reason = '',
      notes = '',
      date: inputDate
    } = req.body;

    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: "Return must include at least one item" });
    }

    const validItems = items.filter(it => Number(it.quantity) > 0);
    if (validItems.length === 0) {
      return res.status(400).json({ success: false, message: "Return quantities must be greater than zero" });
    }

    let subtotalGross = 0;
    let totalItemDiscount = 0;
    let totalTaxable = 0;
    let totalTax = 0;
    const calculatedItems = [];

    for (const item of validItems) {
      const qty = Number(item.quantity) || 1;
      const rate = Math.max(0, Number(item.price) || 0);
      const rawLineGross = rate * qty;
      const itemDisc = Math.min(rawLineGross, Math.max(0, Number(item.discount) || 0));
      const netLine = Math.max(0, rawLineGross - itemDisc);
      const gstRate = Math.max(0, Number(item.gstRate) || 0);
      const isInc = Boolean(item.isTaxInclusive);

      let taxAmt = 0;
      let taxableAmt = netLine;
      let lineReturnTotal = netLine;

      if (gstRate > 0) {
        if (isInc) {
          taxAmt = (netLine * gstRate) / (100 + gstRate);
          taxableAmt = netLine - taxAmt;
          lineReturnTotal = netLine;
        } else {
          taxAmt = netLine * (gstRate / 100);
          taxableAmt = netLine;
          lineReturnTotal = netLine + taxAmt;
        }
      }

      subtotalGross += rawLineGross;
      totalItemDiscount += itemDisc;
      totalTaxable += taxableAmt;
      totalTax += taxAmt;

      calculatedItems.push({
        id: item.id || '',
        variantId: item.variantId || '',
        variantTitle: item.variantTitle || '',
        name: item.name,
        hsnCode: item.hsnCode || '',
        soldQty: Number(item.soldQty) || 0,
        previousReturn: Number(item.previousReturn) || 0,
        quantity: qty,
        price: rate,
        discount: parseFloat(itemDisc.toFixed(2)),
        costPrice: Number(item.costPrice) || 0,
        gstRate,
        isTaxInclusive: isInc,
        taxAmount: parseFloat(taxAmt.toFixed(2)),
        total: parseFloat(lineReturnTotal.toFixed(2)),
        unitIds: Array.isArray(item.unitIds)
          ? item.unitIds.map((id) => String(id || '').trim()).filter(Boolean)
          : [],
        unitSnapshots: Array.isArray(item.unitSnapshots) ? item.unitSnapshots : []
      });
    }

    const taxTotal = parseFloat(totalTax.toFixed(2));
    const subTotal = parseFloat(totalTaxable.toFixed(2));
    const grandTotal = parseFloat((totalTaxable + totalTax).toFixed(2));
    const cgst = isInterState ? 0 : parseFloat((taxTotal / 2).toFixed(2));
    const sgst = isInterState ? 0 : parseFloat((taxTotal / 2).toFixed(2));
    const igst = isInterState ? taxTotal : 0;

    // Generate SR-00001 padded sequence
    const existingCount = await SellReturn.countDocuments({ userId: storeUserId });
    let seq = existingCount + 1;
    let returnNumber = `SR-${String(seq).padStart(5, '0')}`;
    while (await SellReturn.findOne({ userId: storeUserId, returnNumber })) {
      seq++;
      returnNumber = `SR-${String(seq).padStart(5, '0')}`;
    }

    const retDate = inputDate
      ? new Date(String(inputDate).includes('T') ? inputDate : `${inputDate}T12:00:00`)
      : new Date();
    const validRetDate = isNaN(retDate.getTime()) ? new Date() : retDate;

    let validInvoiceDate;
    if (inputInvoiceDate) {
      const parsedInvD = new Date(String(inputInvoiceDate).includes('T') ? inputInvoiceDate : `${inputInvoiceDate}T12:00:00`);
      if (!isNaN(parsedInvD.getTime())) validInvoiceDate = parsedInvD;
    }

    // 1. Restore returned IMEI/Serial units & untracked quantities to Product / Variant inventory
    const sellRetTrackedIds = new Set(
      calculatedItems
        .filter((it) => Array.isArray(it.unitIds) && it.unitIds.length > 0 && it.id)
        .map((it) => String(it.id))
    );
    if (sellRetTrackedIds.size > 0) {
      await restockUnitsFromSellReturn({
        userId: storeUserId,
        items: calculatedItems,
        returnId: '',
        returnNumber,
        returnDate: validRetDate
      });
    }
    await adjustStockForItems(calculatedItems, storeUserId, 1, sellRetTrackedIds);

    // 2. Update Original Invoice returnedAmount if linked
    let targetCustomer = normalizeServerCustomer(customer);
    if (originalInvoiceId || originalInvoiceNumber) {
      const invQuery = { userId: storeUserId };
      if (originalInvoiceId && mongoose.Types.ObjectId.isValid(originalInvoiceId)) {
        invQuery._id = originalInvoiceId;
      } else {
        invQuery.invoiceNumber = originalInvoiceNumber;
      }
      const origInv = await Invoice.findOne(invQuery);
      if (origInv) {
        if (!customer && origInv.customer) targetCustomer = normalizeServerCustomer(origInv.customer);
        if (!validInvoiceDate && origInv.date) validInvoiceDate = origInv.date;
        origInv.returnedAmount = parseFloat(((Number(origInv.returnedAmount) || 0) + grandTotal).toFixed(2));
        origInv.returnStatus = origInv.returnedAmount >= origInv.grandTotal ? 'FULL_RETURN' : 'PARTIAL_RETURN';
        await origInv.save();
      }
    }

    const shouldAdjustKhata = Boolean(
      (refundMode === 'Adjust Khata' || (refundMode === 'Credit Note' && adjustKhata)) &&
      isRegisteredCustomerId(targetCustomer?.id) &&
      mongoose.Types.ObjectId.isValid(targetCustomer.id)
    );

    // 3. Create Sell Return record
    const newReturn = await SellReturn.create({
      userId: storeUserId,
      returnNumber,
      date: validRetDate,
      invoiceDate: validInvoiceDate,
      originalInvoiceId: originalInvoiceId || '',
      originalInvoiceNumber: originalInvoiceNumber || '',
      customer: targetCustomer,
      items: calculatedItems,
      subtotalGross: parseFloat(subtotalGross.toFixed(2)),
      discount: parseFloat(totalItemDiscount.toFixed(2)),
      subTotal,
      taxTotal,
      cgst,
      sgst,
      igst,
      isInterState: Boolean(isInterState),
      grandTotal,
      refundMode,
      adjustKhata: shouldAdjustKhata,
      reason,
      notes
    });

    // 4. Adjust Customer Khata if requested
    if (shouldAdjustKhata) {
      const updatedCust = await Customer.findOneAndUpdate(
        { _id: targetCustomer.id, userId: storeUserId },
        {
          $inc: { balance: -grandTotal },
          lastTransactionDate: validRetDate
        },
        { new: true }
      );
      if (updatedCust) {
        await KhataEntry.create({
          userId: storeUserId,
          customerId: updatedCust.id || targetCustomer.id,
          date: validRetDate,
          type: 'CREDIT',
          amount: grandTotal,
          referenceInvoice: returnNumber,
          note: originalInvoiceNumber ? `Sales Return (${originalInvoiceNumber})` : 'Sales Return Credit Note'
        });
      }
    }

    res.status(201).json({ success: true, sellReturn: newReturn });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.delete('/api/sell-returns/:id', authenticateToken, requireRole(...MANAGEMENT_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const ret = await SellReturn.findOne({ _id: req.params.id, userId: storeUserId });
    if (!ret) {
      return res.status(404).json({ success: false, message: "Sell return record not found" });
    }

    // Revert the stock & unit restoration
    const revTrackedIds = new Set(
      (ret.items || [])
        .filter((it) => Array.isArray(it.unitIds) && it.unitIds.length > 0 && it.id)
        .map((it) => String(it.id))
    );
    if (revTrackedIds.size > 0) {
      await revertUnitsFromSellReturn({
        userId: storeUserId,
        items: ret.items,
        returnId: String(ret._id || ret.id || ''),
        returnNumber: ret.returnNumber,
        originalInvoiceId: ret.originalInvoiceId || '',
        originalInvoiceNumber: ret.originalInvoiceNumber || ''
      });
    }
    await adjustStockForItems(ret.items, storeUserId, -1, revTrackedIds);

    // Revert original invoice returnedAmount
    if (ret.originalInvoiceId || ret.originalInvoiceNumber) {
      const invQuery = { userId: storeUserId };
      if (ret.originalInvoiceId && mongoose.Types.ObjectId.isValid(ret.originalInvoiceId)) {
        invQuery._id = ret.originalInvoiceId;
      } else {
        invQuery.invoiceNumber = ret.originalInvoiceNumber;
      }
      const origInv = await Invoice.findOne(invQuery);
      if (origInv) {
        origInv.returnedAmount = Math.max(0, parseFloat(((Number(origInv.returnedAmount) || 0) - ret.grandTotal).toFixed(2)));
        origInv.returnStatus = origInv.returnedAmount === 0 ? '' : (origInv.returnedAmount >= origInv.grandTotal ? 'FULL_RETURN' : 'PARTIAL_RETURN');
        await origInv.save();
      }
    }

    // Revert Khata adjustment if applicable
    if ((ret.adjustKhata || ret.refundMode === 'Adjust Khata') && isRegisteredCustomerId(ret.customer?.id) && mongoose.Types.ObjectId.isValid(ret.customer.id)) {
      await Customer.findOneAndUpdate(
        { _id: ret.customer.id, userId: storeUserId },
        { $inc: { balance: ret.grandTotal } }
      );
      await KhataEntry.deleteMany(
        scopeKhataFilter(storeUserId, {
          customerId: String(ret.customer.id),
          referenceInvoice: ret.returnNumber
        })
      );
    }

    await SellReturn.deleteOne({ _id: ret._id });
    res.json({ success: true, message: `Sell Return ${ret.returnNumber} deleted` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// --- 3. CUSTOMERS & KHATA (UDHAAR) (ISOLATED PER USER) ---

// Get all customers (scoped to store owner)
app.get('/api/customers', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const customers = await execLean(Customer.find({ userId: getStoreUserId(req.user) }).sort({ updatedAt: -1 }));
    res.json({ success: true, count: customers.length, customers });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

const validateCustomerPayload = (body) => {
  const cleanName = String(body?.name ?? '').trim();
  const cleanPhone = String(body?.phone ?? '').trim();
  const cleanEmail = String(body?.email ?? '').trim().toLowerCase();
  const cleanGstin = String(body?.gstin ?? '').trim().toUpperCase();
  const cleanAddress = String(body?.address ?? '').trim();

  if (!cleanName || !cleanPhone) {
    return { ok: false, message: 'Name and Phone number are required' };
  }
  if (cleanName.length > 120) {
    return { ok: false, message: 'Customer name cannot exceed 120 characters' };
  }
  if (cleanPhone.length > 25 || !/^[\d+\s\-().]{6,25}$/.test(cleanPhone)) {
    return { ok: false, message: 'Please provide a valid phone number' };
  }
  if (cleanEmail && (cleanEmail.length > 120 || !isValidEmail(cleanEmail))) {
    return { ok: false, message: 'Please provide a valid email address' };
  }
  if (cleanGstin.length > 20) {
    return { ok: false, message: 'GSTIN cannot exceed 20 characters' };
  }
  if (cleanAddress.length > 300) {
    return { ok: false, message: 'Address cannot exceed 300 characters' };
  }
  let cleanCreditLimit = 0;
  const rawLimit = body?.creditLimit;
  if (rawLimit !== undefined && rawLimit !== null && rawLimit !== '') {
    const parsedLimit = Number(rawLimit);
    if (!Number.isFinite(parsedLimit) || parsedLimit < 0) {
      return { ok: false, message: 'Credit limit must be a non-negative number' };
    }
    cleanCreditLimit = parseFloat(parsedLimit.toFixed(2));
  }
  return {
    ok: true,
    cleanName,
    cleanPhone,
    cleanEmail,
    cleanGstin,
    cleanAddress,
    creditLimit: cleanCreditLimit
  };
};

// Add a new customer (owned by logged-in user)
app.post('/api/customers', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const validated = validateCustomerPayload(req.body);
    if (!validated.ok) {
      return res.status(400).json({ success: false, message: validated.message });
    }
    const { openingBalance, balance, date } = req.body;

    const rawBal = openingBalance ?? balance;
    if (rawBal !== undefined && rawBal !== '' && (!Number.isFinite(Number(rawBal)) || Number(rawBal) < 0)) {
      return res.status(400).json({ success: false, message: 'Opening balance must be a non-negative number' });
    }

    const targetUserId = getStoreUserId(req.user);

    const initialBalance = rawBal !== undefined && rawBal !== '' ? Number(rawBal) : 0;
    const entryDate = parseDateOrNow(date);

    const newCustomer = await Customer.create({
      userId: targetUserId,
      name: validated.cleanName,
      phone: validated.cleanPhone,
      email: validated.cleanEmail,
      gstin: validated.cleanGstin,
      address: validated.cleanAddress,
      balance: initialBalance,
      creditLimit: validated.creditLimit,
      lastTransactionDate: entryDate
    });

    if (initialBalance > 0) {
      await KhataEntry.create({
        userId: targetUserId,
        customerId: newCustomer.id,
        date: entryDate,
        type: "DEBIT",
        amount: initialBalance,
        referenceInvoice: "",
        note: "Opening Udhaar / Purana Baki"
      });
    }

    res.status(201).json({ success: true, customer: newCustomer });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Get customer passbook & ledger history (scoped to logged-in user)
app.get('/api/customers/:id/khata', authenticateToken, requireRole(...ALL_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ success: false, message: "Customer not found or access denied" });
    }
    const storeUserId = getStoreUserId(req.user);
    const [customer, history] = await Promise.all([
      Customer.findOne({ _id: req.params.id, userId: storeUserId }),
      KhataEntry.find(
        scopeKhataFilter(storeUserId, { customerId: req.params.id })
      ).sort({ date: -1 })
    ]);
    if (!customer) {
      return res.status(404).json({ success: false, message: "Customer not found or access denied" });
    }
    res.json({ success: true, customer, history, entries: history });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// List store Khata payment receipts for Cash & Bank and Accounting ledgers
app.get('/api/khata-entries', authenticateToken, requireRole(...RECONCILIATION_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const [rawEntries, customers] = await Promise.all([
      KhataEntry.find(
        scopeKhataFilter(storeUserId, {
          type: 'CREDIT',
          referenceInvoice: { $in: ['', null] },
          paymentMode: { $exists: true, $ne: '' }
        })
      )
        .sort({ date: -1, createdAt: -1 })
        .lean(),
      Customer.find({ userId: storeUserId }).select('name').lean()
    ]);

    const custNameById = new Map(customers.map((c) => [String(c._id), c.name || '']));
    const entries = rawEntries.map((row) => {
      const { _id, __v, ...rest } = row;
      return {
        ...rest,
        id: String(_id),
        customerName: rest.customerName || custNameById.get(String(rest.customerId || '')) || ''
      };
    });

    res.json({ success: true, entries });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Record customer payment (Jama)
app.post('/api/customers/:id/payment', authenticateToken, requireRole(...ALL_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const {
      amount,
      note,
      paymentMode,
      date,
      accountId,
      accountName,
      paymentAccountId,
      paymentAccountName
    } = req.body;
    const payAmt = Number(amount);
    if (!Number.isFinite(payAmt) || payAmt <= 0) {
      return res.status(400).json({ success: false, message: "Invalid payment amount" });
    }
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ success: false, message: "Customer not found or access denied" });
    }

    const storeUserId = getStoreUserId(req.user);
    const customer = await Customer.findOne({ _id: req.params.id, userId: storeUserId });
    if (!customer) {
      return res.status(404).json({ success: false, message: "Customer not found or access denied" });
    }

    const entryDate = parseDateOrNow(date);
    const resolvedAcc = await resolveKhataPaymentAccountForUser({
      userId: storeUserId,
      paymentMode: paymentMode || 'Cash',
      paymentAccountId: accountId || paymentAccountId || '',
      paymentAccountName: accountName || paymentAccountName || ''
    });

    customer.balance = Math.max(0, customer.balance - payAmt);
    customer.lastTransactionDate = entryDate;
    await customer.save();

    const defaultNote = resolvedAcc.accountName
      ? `Payment received via ${resolvedAcc.paymentMode} (${resolvedAcc.accountName})`
      : `Payment received via ${resolvedAcc.paymentMode}`;

    const entry = await KhataEntry.create({
      userId: storeUserId,
      customerId: customer.id,
      customerName: customer.name || '',
      date: entryDate,
      type: "CREDIT",
      amount: payAmt,
      referenceInvoice: "",
      paymentMode: resolvedAcc.paymentMode,
      accountId: resolvedAcc.accountId,
      accountName: resolvedAcc.accountName,
      note: String(note || '').trim() || defaultNote
    });

    await syncStoredAccountBalances(storeUserId);

    res.json({ success: true, customer, entry });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Record customer udhaar (Debit / Naame - amount dalne ka option)
app.post('/api/customers/:id/debit', authenticateToken, requireRole(...ALL_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const { amount, note, date, paymentMode, accountId, accountName } = req.body;
    const debitAmt = Number(amount);
    if (!Number.isFinite(debitAmt) || debitAmt <= 0) {
      return res.status(400).json({ success: false, message: "Invalid udhaar amount" });
    }
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ success: false, message: "Customer not found or access denied" });
    }

    const storeUserId = getStoreUserId(req.user);
    const customer = await Customer.findOne({ _id: req.params.id, userId: storeUserId });
    if (!customer) {
      return res.status(404).json({ success: false, message: "Customer not found or access denied" });
    }

    const entryDate = parseDateOrNow(date);
    const resolvedAcc = await resolveKhataPaymentAccountForUser({
      userId: storeUserId,
      paymentMode: paymentMode || 'Cash',
      paymentAccountId: accountId || '',
      paymentAccountName: accountName || ''
    });

    customer.balance = (customer.balance || 0) + debitAmt;
    customer.lastTransactionDate = entryDate;
    await customer.save();

    const entry = await KhataEntry.create({
      userId: storeUserId,
      customerId: customer.id,
      date: entryDate,
      type: "DEBIT",
      amount: debitAmt,
      referenceInvoice: "",
      paymentMode: resolvedAcc.paymentMode,
      accountId: resolvedAcc.accountId,
      accountName: resolvedAcc.accountName,
      note: String(note || '').trim() || "Udhaar Diya (Naame Entry)"
    });

    res.json({ success: true, customer, entry });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Delete a specific khata entry (Naame / Jama) and recalculate customer balance
app.delete('/api/customers/:customerId/khata/:entryId', authenticateToken, requireRole(...RECONCILIATION_ROLES), validateObjectIdParam('customerId', 'entryId'), async (req, res) => {
  try {
    const { customerId, entryId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(customerId) || !mongoose.Types.ObjectId.isValid(entryId)) {
      return res.status(404).json({ success: false, message: "Customer or ledger entry not found" });
    }
    const customer = await Customer.findOne({ _id: customerId, userId: getStoreUserId(req.user) });
    if (!customer) {
      return res.status(404).json({ success: false, message: "Customer not found or access denied" });
    }

    const entry = await KhataEntry.findOne({
      _id: entryId,
      $or: [{ customerId: customer.id }, { customerId: customerId }]
    });
    if (!entry) {
      return res.status(404).json({ success: false, message: "Ledger entry not found" });
    }

    // If entry was created from an Invoice in sales register, protect it from direct khata deletion
    if (entry.referenceInvoice) {
      return res.status(400).json({
        success: false,
        message: `Yeh entry Invoices & sales register ke bill (${entry.referenceInvoice}) ki hai. Ise delete karne ke liye Invoices screen se bill ko edit ya delete karein.`
      });
    }

    const entryAmount = Number(entry.amount) || 0;
    if (entry.type === 'DEBIT') {
      // Deleting a debit (Naame) means customer owes less
      customer.balance = Math.max(0, (customer.balance || 0) - entryAmount);
    } else if (entry.type === 'CREDIT') {
      // Deleting a credit (Jama) means payment is undone, customer owes more
      customer.balance = (customer.balance || 0) + entryAmount;
    }

    await customer.save();
    await KhataEntry.findByIdAndDelete(entry._id);

    if (entry.type === 'CREDIT' && !entry.referenceInvoice && entry.paymentMode) {
      await syncStoredAccountBalances(getStoreUserId(req.user));
    }

    const history = await KhataEntry.find({
      $or: [{ customerId: customer.id }, { customerId: customerId }]
    }).sort({ date: -1 });

    res.json({
      success: true,
      message: "Passbook entry deleted successfully",
      customer,
      history
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Direct khata entry delete route (strictly isolated to owning store)
app.delete('/api/khata/:entryId', authenticateToken, requireRole(...RECONCILIATION_ROLES), validateObjectIdParam('entryId'), async (req, res) => {
  try {
    const { entryId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(entryId)) {
      return res.status(404).json({ success: false, message: "Ledger entry not found" });
    }
    const entry = await KhataEntry.findById(entryId);
    if (!entry) {
      return res.status(404).json({ success: false, message: "Ledger entry not found" });
    }

    if (!mongoose.Types.ObjectId.isValid(entry.customerId)) {
      return res.status(404).json({ success: false, message: "Ledger entry not found or access denied" });
    }
    const customer = await Customer.findOne({ _id: entry.customerId, userId: getStoreUserId(req.user) });
    if (!customer) {
      return res.status(404).json({ success: false, message: "Ledger entry not found or access denied" });
    }

    // If entry was created from an Invoice in sales register, protect it from direct khata deletion
    if (entry.referenceInvoice) {
      return res.status(400).json({
        success: false,
        message: `Yeh entry Invoices & sales register ke bill (${entry.referenceInvoice}) ki hai. Ise delete karne ke liye Invoices screen se bill ko edit ya delete karein.`
      });
    }

    const entryAmount = Number(entry.amount) || 0;
    if (entry.type === 'DEBIT') {
      customer.balance = Math.max(0, (customer.balance || 0) - entryAmount);
    } else if (entry.type === 'CREDIT') {
      customer.balance = (customer.balance || 0) + entryAmount;
    }
    await customer.save();
    await KhataEntry.findByIdAndDelete(entry._id);

    if (entry.type === 'CREDIT' && !entry.referenceInvoice && entry.paymentMode) {
      await syncStoredAccountBalances(getStoreUserId(req.user));
    }

    const history = await KhataEntry.find({ customerId: customer.id }).sort({ date: -1 });

    res.json({
      success: true,
      message: "Passbook entry deleted successfully",
      customer,
      history
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Update customer details (name, phone, email, gstin, address)
app.put('/api/customers/:id', authenticateToken, requireRole(...ALL_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const validated = validateCustomerPayload(req.body);
    if (!validated.ok) {
      return res.status(400).json({
        success: false,
        message: validated.message
      });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ success: false, message: "Customer not found or access denied" });
    }

    const customer = await Customer.findOne({
      _id: req.params.id,
      userId: getStoreUserId(req.user)
    });
    if (!customer) {
      return res.status(404).json({ success: false, message: "Customer not found or access denied" });
    }

    customer.name = validated.cleanName;
    customer.phone = validated.cleanPhone;
    if (req.body?.email !== undefined) customer.email = validated.cleanEmail;
    customer.gstin = validated.cleanGstin;
    customer.address = validated.cleanAddress;
    if (req.body?.creditLimit !== undefined) customer.creditLimit = validated.creditLimit;
    await customer.save();

    res.json({
      success: true,
      message: "Customer details updated successfully",
      customer
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Delete a customer and their passbook ledger (delete option)
app.delete('/api/customers/:id', authenticateToken, requireRole(...MANAGEMENT_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(404).json({ success: false, message: "Customer not found or access denied" });
    }
    const ownerUserId = getStoreUserId(req.user);
    const customer = await Customer.findOne({ _id: req.params.id, userId: ownerUserId });
    if (!customer) {
      return res.status(404).json({ success: false, message: "Customer not found or access denied" });
    }

    // Check if customer has any Udhaar / Credit invoice in Invoices & sales register
    const invQuery = {
      userId: ownerUserId,
      paymentMode: { $in: ['Udhaar', 'Credit'] },
      $or: [
        { "customer.id": customer.id },
        { "customer.id": req.params.id },
        { "customer.name": customer.name, "customer.phone": customer.phone }
      ]
    };
    const udhaarInvoice = await Invoice.findOne(invQuery);
    if (udhaarInvoice) {
      return res.status(400).json({
        success: false,
        message: `Invoices & sales register me is customer ka Udhaar bill (${udhaarInvoice.invoiceNumber}) maujood hai. Pura passbook ledger delete nahi kiya ja sakta.`
      });
    }

    // Also check if customer has pending udhaar balance
    if (customer.balance > 0) {
      return res.status(400).json({
        success: false,
        message: `Customer ka ₹${customer.balance} pending udhaar baki hai. Pura passbook ledger delete nahi kiya ja sakta. Pehle balance clear karein.`
      });
    }

    await Customer.deleteOne({ _id: customer._id });
    const delRes = await KhataEntry.deleteMany(scopeKhataFilter(ownerUserId, { customerId: req.params.id }));
    if (delRes?.deletedCount > 0) {
      await syncStoredAccountBalances(ownerUserId);
    }
    res.json({ success: true, message: "Customer and passbook ledger deleted successfully" });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// --- 4. ANALYTICS & DASHBOARD SUMMARY (ISOLATED PER USER) ---
app.get('/api/dashboard/stats', authenticateToken, requireRole('superAdmin', 'admin', 'manager', 'accountant'), async (req, res) => {
  try {
    const userId = getStoreUserId(req.user);
    const statsCacheKey = storeCacheKey(userId, 'dashboard');
    const cachedStats = await cacheGet(statsCacheKey);
    if (cachedStats && typeof cachedStats === 'object') {
      return res.json({ success: true, stats: cachedStats });
    }

    const [salesAgg, totalInvoices, udhaarAgg, products, totalCustomers, allInvoices] = await Promise.all([
      Invoice.aggregate([
        { $match: { userId } },
        { $group: { _id: null, total: { $sum: "$grandTotal" } } }
      ]),
      Invoice.countDocuments({ userId }),
      Customer.aggregate([
        { $match: { userId } },
        { $group: { _id: null, total: { $sum: "$balance" } } }
      ]),
      execLean(
        Product.find(
          { userId },
          'productType trackQuantity stock minStockAlert wholesalePrice costPrice variants.id variants.costPrice'
        )
      ),
      Customer.countDocuments({ userId }),
      execLean(Invoice.find({ userId }, 'items.id items.variantId items.quantity items.costPrice'))
    ]);

    const totalSales = salesAgg[0]?.total ? parseFloat(salesAgg[0].total.toFixed(2)) : 0;
    const pendingUdhaar = udhaarAgg[0]?.total ? parseFloat(udhaarAgg[0].total.toFixed(2)) : 0;
    const lowStockProducts = products.filter(
      (p) => isStockTrackedProduct(p) && Math.max(0, Number(p.stock) || 0) <= (p.minStockAlert ?? 10)
    );

    // Compute total profit across all invoices
    const productCostMap = new Map();
    products.forEach(p => {
      const pId = String(p.id || p._id || '');
      const pCost = Number(p.wholesalePrice) > 0 ? Number(p.wholesalePrice) : (Number(p.costPrice) || 0);
      productCostMap.set(pId, pCost);
      if (p.variants && p.variants.length) {
        p.variants.forEach(v => {
          const vCost = Number(v.costPrice) > 0 ? Number(v.costPrice) : pCost;
          productCostMap.set(`${pId}_${v.id}`, vCost);
        });
      }
    });

    let totalCost = 0;
    allInvoices.forEach(inv => {
      (inv.items || []).forEach(itm => {
        let cp = Number(itm.costPrice);
        if (!cp) {
          const vKey = itm.variantId ? `${itm.id}_${itm.variantId}` : null;
          if (vKey && productCostMap.has(vKey)) {
            cp = productCostMap.get(vKey);
          } else if (itm.id && productCostMap.has(String(itm.id))) {
            cp = productCostMap.get(String(itm.id));
          } else {
            cp = 0;
          }
        }
        totalCost += (Number(cp) || 0) * (Number(itm.quantity) || 1);
      });
    });

    const totalProfit = Math.max(0, parseFloat((totalSales - totalCost).toFixed(2)));

    const stats = {
      totalSales,
      totalProfit,
      totalInvoices,
      pendingUdhaar,
      lowStockCount: lowStockProducts.length,
      totalProducts: products.length,
      totalCustomers
    };
    await cacheSet(statsCacheKey, stats, CACHE_TTL.dashboardSeconds);
    res.json({ success: true, stats });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// --- 5. STORE SETTINGS (SCOPED TO STORE OWNER) ---
const BRAND_DEFAULT_THEME_COLOR = '#022159';
const LEGACY_DEFAULT_THEME_COLOR = '#18181b';
const CURRENT_THEME_VERSION = 2;

async function ensureMigratedStoreSettings(settingsDoc) {
  if (!settingsDoc || Number(settingsDoc.themeVersion || 1) >= CURRENT_THEME_VERSION) {
    return settingsDoc;
  }
  const currentColor = String(settingsDoc.themeColor || '').trim().toLowerCase();
  if (!currentColor || currentColor === LEGACY_DEFAULT_THEME_COLOR) {
    settingsDoc.themeColor = BRAND_DEFAULT_THEME_COLOR;
  }
  settingsDoc.themeVersion = CURRENT_THEME_VERSION;
  if (typeof settingsDoc.save === 'function') {
    await settingsDoc.save();
  }
  return settingsDoc;
}

app.get('/api/settings', optionalAuth, async (req, res) => {
  try {
    let settings = null;
    if (req.user) {
      const storeUserId = getStoreUserId(req.user);
      const settingsCacheKey = storeCacheKey(storeUserId, 'settings');
      const cachedSettings = await cacheGet(settingsCacheKey);
      if (cachedSettings && typeof cachedSettings === 'object') {
        return res.json({ success: true, settings: cachedSettings });
      }
      settings = await ensureMigratedStoreSettings(
        await Settings.findOne({ userId: storeUserId })
      );
      if (!settings) {
        const storeOwner = String(storeUserId) === String(req.user._id)
          ? req.user
          : await User.findById(storeUserId);
        settings = await Settings.create({
          userId: storeUserId,
          storeName: '',
          tagline: '',
          businessType: '',
          businessCategory: '',
          logoUrl: '',
          phone: storeOwner?.phone || req.user.phone || '',
          address: '',
          printerPaperWidth: '58mm',
          invoicePrefix: 'INV',
          invoiceCounter: 1000,
          purchasePrefix: 'PUR',
          purchaseCounter: 1000,
          enableSerialTracking: false,
          themeColor: BRAND_DEFAULT_THEME_COLOR,
          themeVersion: CURRENT_THEME_VERSION,
          themeMode: 'light',
          language: 'en'
        });
      }
    } else {
      settings = {
        storeName: "",
        tagline: "",
        businessType: "",
        businessCategory: "",
        logoUrl: "",
        gstin: "",
        phone: "",
        address: "",
        upiVpa: "",
        currency: "₹",
        printerPaperWidth: "58mm",
        invoicePrefix: "INV",
        invoiceCounter: 1000,
        purchasePrefix: "PUR",
        purchaseCounter: 1000,
        enableSerialTracking: false,
        expensePrefix: "EXP",
        expenseCounter: 1000,
        cashBankPrefix: "CBT",
        cashBankCounter: 1000,
        journalPrefix: "JV",
        journalCounter: 1000,
        notePrefix: "ACN",
        noteCounter: 1000,
        rojgarPrefix: "ROJ",
        rojgarCounter: 1000,
        themeColor: BRAND_DEFAULT_THEME_COLOR,
        themeVersion: CURRENT_THEME_VERSION,
        themeMode: "light",
        language: "en"
      };
    }
    if (req.user) {
      const resolvedSettings = await resolveSettingsMediaUrls(settings);
      await cacheSet(storeCacheKey(getStoreUserId(req.user), 'settings'), resolvedSettings, CACHE_TTL.settingsSeconds);
      return res.json({ success: true, settings: resolvedSettings });
    }
    res.json({ success: true, settings });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.put('/api/settings', authenticateToken, requireRole(...STAFF_MANAGER_ROLES), async (req, res) => {
  try {
    const targetUserId = getStoreUserId(req.user);

    const updateData = pickAllowedFields(req.body, SETTINGS_ALLOWED_FIELDS);

    const disallowedSettingField = Object.keys(updateData).find(
      (field) => !isSettingAllowedForSubscription(field, req.subscription)
    );
    if (disallowedSettingField) {
      const mod = getModuleForSetting(disallowedSettingField);
      const requiredPlan = mod ? getRequiredPlanForModule(mod) : 'enterprise';
      const requiredPlanDef = getPlanDefinition(requiredPlan);
      return res.status(403).json({
        success: false,
        code: 'PLAN_UPGRADE_REQUIRED',
        module: mod,
        setting: disallowedSettingField,
        requiredPlan,
        message: `${MODULE_LABELS[mod] || 'This feature'} requires the ${requiredPlanDef.name} or higher.`,
        subscription: req.subscription
      });
    }

    if (updateData.logoUrl !== undefined) {
      const logoCheck = validateImageLogoUrl(updateData.logoUrl, {
        storeUserId: targetUserId,
        expectedFolder: 'logo'
      });
      if (!logoCheck.ok) {
        return res.status(400).json({ success: false, message: logoCheck.message });
      }
      updateData.logoUrl = logoCheck.value;
    }

    if (updateData.businessType !== undefined) {
      updateData.businessType = String(updateData.businessType || '').trim().slice(0, 120);
    }
    if (updateData.businessCategory !== undefined) {
      updateData.businessCategory = String(updateData.businessCategory || '').trim().slice(0, 120);
    }
    if (updateData.email !== undefined) {
      const cleanEmail = String(updateData.email || '').trim();
      if (cleanEmail && (cleanEmail.length > 120 || !isValidEmail(cleanEmail))) {
        return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
      }
      updateData.email = cleanEmail;
    }
    if (updateData.pan !== undefined) {
      const cleanPan = String(updateData.pan || '').trim().toUpperCase();
      if (cleanPan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(cleanPan)) {
        return res.status(400).json({ success: false, message: 'PAN must be 10 characters (e.g. ABCDE1234F).' });
      }
      updateData.pan = cleanPan;
    }

    if (updateData.themeMode !== undefined && !['light', 'dark', 'system'].includes(updateData.themeMode)) {
      updateData.themeMode = 'light';
    }
    if (updateData.language !== undefined) {
      const normalizedLang = String(updateData.language || '').trim().toLowerCase();
      updateData.language = ['en', 'gu', 'hi'].includes(normalizedLang) ? normalizedLang : 'en';
    }
    if (updateData.themeColor !== undefined) {
      const trimmedColor = String(updateData.themeColor).trim().toLowerCase();
      if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(trimmedColor)) {
        delete updateData.themeColor;
      } else {
        updateData.themeColor = trimmedColor;
      }
    }
    updateData.themeVersion = CURRENT_THEME_VERSION;

    let prevLogoS3Key = '';
    if (isS3Configured() && updateData.logoUrl !== undefined) {
      try {
        const existingSettings = await Settings.findOne({ userId: targetUserId }, 'logoUrl').lean();
        if (existingSettings?.logoUrl && existingSettings.logoUrl !== updateData.logoUrl) {
          prevLogoS3Key = extractS3KeyFromRef(existingSettings.logoUrl);
        }
      } catch {
        prevLogoS3Key = '';
      }
    }

    const settings = await Settings.findOneAndUpdate(
      { userId: targetUserId },
      updateData,
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    if (prevLogoS3Key) {
      await deleteS3Object(prevLogoS3Key);
    }
    await invalidateStoreCache(targetUserId, ['settings']);
    res.json({ success: true, settings: await resolveSettingsMediaUrls(settings) });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// --- 6. AUTHENTICATION & USER MANAGEMENT ---

function isPendingReservingUsername(pending) {
  if (!pending) return false;
  return (pending.approvalStatus || 'pending') !== 'rejected';
}

async function findUsernameReservation(cleanUsername) {
  const existingUser = await User.findOne({ username: cleanUsername });
  if (existingUser) {
    return { taken: true, reason: 'taken', user: existingUser, pending: null };
  }
  const pending = await PendingRegistration.findOne({
    username: cleanUsername,
    approvalStatus: { $ne: 'rejected' }
  });
  if (isPendingReservingUsername(pending)) {
    return { taken: true, reason: 'pending', user: null, pending };
  }
  return { taken: false, reason: null, user: null, pending: null };
}

function handleDuplicateKeyError(err, res) {
  if (err?.isExternalTimeout) {
    return res.status(504).json({ success: false, message: err.message });
  }
  if (err?.code === 11000) {
    const isEmail = Boolean(err.keyPattern?.email) || (!err.keyPattern?.username && /email/i.test(String(err.message || '')));
    return res.status(409).json({
      success: false,
      message: isEmail
        ? 'An account with this email already exists.'
        : 'Username is already taken. Username must be unique.'
    });
  }
  return res.status(500).json({ success: false, message: err.message });
}

// Check whether a username is unique and available
app.get('/api/auth/check-username', authCheckLimiter, async (req, res) => {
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
        message:
          reservation.reason === 'pending'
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
  } catch (err) {
    res.status(500).json({ success: false, message: 'Could not verify username availability.' });
  }
});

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
    user = await User.findOne({ email: normalizeEmail(trimmed) });
  } else {
    user = await User.findOne({ username: trimmed.toLowerCase() });
    if (!user && isValidPhone(trimmed)) {
      const phoneVariants = getPhoneLookupVariants(trimmed);
      const phoneMatches = await User.find({ phone: { $in: phoneVariants } });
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
    pending = await PendingRegistration.findOne({ email: normalizeEmail(trimmed) });
  } else {
    pending = await PendingRegistration.findOne({ username: trimmed.toLowerCase() });
    if (!pending && isValidPhone(trimmed)) {
      const phoneVariants = getPhoneLookupVariants(trimmed);
      pending = await PendingRegistration.findOne({ phone: { $in: phoneVariants } });
    }
  }

  return { user: null, pending };
}

const MAX_FAILED_LOGIN_ATTEMPTS = 10;
const ACCOUNT_LOCK_MS = 15 * 60 * 1000;

async function recordFailedLoginAttempt(user) {
  if (!user || typeof user.save !== 'function') return;
  const attempts = (Number(user.failedLoginAttempts) || 0) + 1;
  if (attempts >= MAX_FAILED_LOGIN_ATTEMPTS) {
    user.failedLoginAttempts = 0;
    user.lockUntil = new Date(Date.now() + ACCOUNT_LOCK_MS);
  } else {
    user.failedLoginAttempts = attempts;
  }
  await user.save();
}

async function clearFailedLoginAttempts(user) {
  if (!user || typeof user.save !== 'function') return;
  if ((Number(user.failedLoginAttempts) || 0) > 0 || user.lockUntil) {
    user.failedLoginAttempts = 0;
    user.lockUntil = null;
    await user.save();
  }
}

// Login (supports username, email, or mobile number)
app.post('/api/auth/login', authLoginLimiter, async (req, res) => {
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
            message:
              pending.approvalStatus === 'rejected'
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
      isMatch = await user.comparePassword(password);
    }

    if (!isMatch && user.clerkUserId) {
      const clerkCfg = getClerkConfig();
      if (clerkCfg.enabled) {
        try {
          const pwCheck = await clerkAuthService.verifyPassword(
            user.clerkUserId,
            password,
            clerkCfg
          );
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

    const token = issueAuthToken(user, JWT_SECRET);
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

// Verify Store Admin / Super Admin credentials for over-limit credit bill confirmation
app.post('/api/auth/verify-admin-override', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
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
      return res.status(401).json({
        success: false,
        message: 'Invalid Admin credentials or password'
      });
    }

    if (!adminUser.isActive || adminUser.isVerified === false) {
      return res.status(403).json({
        success: false,
        message: 'Admin account is inactive or unverified.'
      });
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
      return res.status(403).json({
        success: false,
        message: 'Approving Admin must belong to this store.'
      });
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
      isMatch = await adminUser.comparePassword(password);
    }
    if (!isMatch && adminUser.clerkUserId) {
      const clerkCfg = getClerkConfig();
      if (clerkCfg.enabled) {
        try {
          const pwCheck = await clerkAuthService.verifyPassword(
            adminUser.clerkUserId,
            password,
            clerkCfg
          );
          if (pwCheck?.verified) {
            isMatch = true;
          } else {
            await recordFailedLoginAttempt(adminUser);
            return res.status(401).json({
              success: false,
              message: 'Invalid Admin credentials or password'
            });
          }
        } catch (clerkPwErr) {
          if (isClerkInvalidPasswordError(clerkPwErr)) {
            await recordFailedLoginAttempt(adminUser);
            return res.status(401).json({
              success: false,
              message: 'Invalid Admin credentials or password'
            });
          }
          if (isRetryableExternalError(clerkPwErr)) {
            console.warn('Clerk verifyPassword unavailable:', clerkPwErr?.message || clerkPwErr);
            return res.status(503).json({
              success: false,
              message: 'Clerk sign-in is temporarily unavailable. Please try again.'
            });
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
      return res.status(401).json({
        success: false,
        message: 'Invalid Admin credentials or password'
      });
    }

    await clearFailedLoginAttempts(adminUser);

    const overrideToken = jwt.sign(
      {
        purpose: 'credit_limit_override',
        storeUserId: requestStoreId,
        customerId,
        approvedById: String(adminUser._id),
        approvedByName: adminUser.name || adminUser.username || 'Admin',
        approvedByRole: adminUser.role
      },
      JWT_SECRET,
      { expiresIn: '10m' }
    );

    res.json({
      success: true,
      overrideToken,
      approvedBy: {
        id: adminUser.id || String(adminUser._id),
        name: adminUser.name,
        username: adminUser.username,
        role: adminUser.role
      }
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Public auth configuration status (never exposes secret keys)
app.get('/api/auth/config', (req, res) => {
  const clerkCfg = getClerkConfig();
  cachePublicResponse(res);
  res.json({
    success: true,
    clerkEnabled: clerkCfg.enabled,
    publishableKey: clerkCfg.enabled ? clerkCfg.publishableKey : ''
  });
});

async function resolveUniquePendingUsername(preferredUsername) {
  const base = sanitizeUsernameCandidate(preferredUsername, 'admin');
  for (let i = 0; i < 10; i++) {
    const candidate = i === 0 ? base : `${base.slice(0, 26)}_${i + 1}`;
    const reservation = await findUsernameReservation(candidate);
    if (!reservation.taken) {
      return candidate;
    }
  }
  return `${base.slice(0, 22)}_${Date.now().toString(36).slice(-6)}`;
}

// Clerk Hybrid Auth Session Exchange:
// 1. Verifies Clerk session JWT via @clerk/express and reads verified Clerk profile
// 2. If User exists in MongoDB -> issues app JWT for store/role access
// 3. If new Clerk sign-up -> creates/syncs PendingRegistration (emailVerified: true) for Super Admin approval
app.post('/api/auth/clerk/session', authOtpLimiter, async (req, res) => {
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
    const clerkUserId = clerkAuthResult.userId;

    const clerkUser = await clerkAuthService.getUser(clerkUserId, clerkCfg);
    const profile = extractClerkUserProfile(clerkUser);

    if (!profile.email) {
      return res.status(400).json({
        success: false,
        message: 'Your Clerk account must have an email address.'
      });
    }

    if (!profile.emailVerified) {
      return res.status(403).json({
        success: false,
        emailVerificationRequired: true,
        message: 'Please complete Email OTP verification in Clerk before continuing.'
      });
    }

    let user = await User.findOne({ clerkUserId: profile.clerkUserId });
    if (!user) {
      const existingByEmail = await User.findOne({ email: profile.email });
      if (existingByEmail) {
        if (existingByEmail.clerkUserId && existingByEmail.clerkUserId !== profile.clerkUserId) {
          return res.status(409).json({
            success: false,
            message: 'This email is already linked to another Clerk account.'
          });
        }
        existingByEmail.clerkUserId = profile.clerkUserId;
        existingByEmail.emailVerified = true;
        if (!existingByEmail.phone && profile.phone) {
          existingByEmail.phone = profile.phone;
        }
        await existingByEmail.save();
        user = existingByEmail;
      }
    }

    if (user) {
      if (user.isVerified === false) {
        return res.status(403).json({
          success: false,
          message: 'Your account is not verified yet. Contact store admin.'
        });
      }
      if (!user.isActive) {
        return res.status(403).json({
          success: false,
          message: 'Your account is deactivated. Contact store admin.'
        });
      }

      const token = issueAuthToken(user, JWT_SECRET);
      const subscription = await resolveRequestSubscription(user);
      return res.json({
        success: true,
        authenticated: true,
        token,
        user: buildUserPayload(user),
        subscription
      });
    }

    let pending = await PendingRegistration.findOne({ clerkUserId: profile.clerkUserId });
    if (!pending) {
      pending = await PendingRegistration.findOne({ email: profile.email });
    }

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

      let changed = false;
      if (pending.clerkUserId !== profile.clerkUserId) {
        pending.clerkUserId = profile.clerkUserId;
        changed = true;
      }
      if (!pending.emailVerified) {
        pending.emailVerified = true;
        changed = true;
      }
      if (!pending.otpVerifiedAt) {
        pending.otpVerifiedAt = new Date();
        changed = true;
      }
      if (pending.expiresAt !== null) {
        pending.expiresAt = null;
        changed = true;
      }
      if (!pending.phone && profile.phone) {
        pending.phone = profile.phone;
        changed = true;
      }
      if (changed) {
        await pending.save();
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

    // Clear any stale rejected request holding this username or email before creating
    await PendingRegistration.deleteMany({
      approvalStatus: 'rejected',
      $or: [{ username: uniqueUsername }, { email: profile.email }]
    });

    const createdPending = await PendingRegistration.create({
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

async function findUserForPasswordReset(rawIdentifier) {
  const resolved = await resolveAccountByIdentifier(rawIdentifier);
  if (resolved.error) {
    return {
      error: resolved.error.replace('sign in using', 'enter'),
      status: resolved.status
    };
  }

  const { user, pending } = resolved;
  if (!user) {
    if (pending) {
      if (pending.approvalStatus === 'rejected') {
        return {
          error: 'Your Admin registration request was rejected by a Super Admin.',
          status: 403
        };
      }
      return {
        error: 'Your Admin account is awaiting Super Admin approval and has not been created yet.',
        status: 403
      };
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
    if (!hasEmail) {
      return {
        error: 'No email address is linked to this account. Please choose Mobile OTP instead.',
        status: 400
      };
    }
    return { channel: 'email', destination: user.email };
  }

  if (requestedChannel === 'mobile') {
    if (!hasPhone) {
      return {
        error: 'No mobile number is linked to this account. Please choose Email OTP instead.',
        status: 400
      };
    }
    return { channel: 'mobile', destination: user.phone };
  }

  return hasEmail
    ? { channel: 'email', destination: user.email }
    : { channel: 'mobile', destination: user.phone };
}

// Forgot Password - Step 1: Send Reset OTP to registered Email or Mobile
app.post('/api/auth/forgot-password', authOtpLimiter, async (req, res) => {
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

    const otp = generateOtp();
    const now = Date.now();
    const expiresAt = new Date(now + OTP_TTL_MS);

    await PasswordReset.deleteMany({ userId: user._id });

    const resetDoc = await PasswordReset.create({
      userId: user._id,
      username: user.username,
      channel: resolved.channel,
      destination: resolved.destination,
      otpHash: hashOtp(otp, JWT_SECRET),
      otpExpiresAt: expiresAt,
      attempts: 0,
      lastSentAt: new Date(now)
    });

    let delivery;
    try {
      delivery =
        resolved.channel === 'email'
          ? await sendEmailOtp({ to: resolved.destination, name: user.name, otp, expiresMinutes: 10, purpose: 'reset' })
          : await sendMobileOtp({ to: resolved.destination, name: user.name, otp, expiresMinutes: 10, purpose: 'reset' });
    } catch (sendErr) {
      await PasswordReset.deleteOne({ _id: resetDoc._id });
      return res.status(502).json({
        success: false,
        message: `Could not send reset OTP: ${sendErr.message}`
      });
    }

    const resetToken = issuePasswordResetToken(resetDoc, JWT_SECRET);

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

// Forgot Password - Resend or switch channel OTP
app.post('/api/auth/forgot-password/resend', authOtpLimiter, async (req, res) => {
  try {
    const { resetToken, channel } = req.body;
    if (!resetToken) {
      return res.status(400).json({
        success: false,
        message: 'Password reset session token is missing. Please start again.'
      });
    }

    let decoded;
    try {
      decoded = verifyPasswordResetToken(resetToken, JWT_SECRET);
    } catch {
      return res.status(401).json({
        success: false,
        message: 'Password reset session expired or invalid. Please request a new code.'
      });
    }

    const resetDoc = await PasswordReset.findById(decoded.resetId);
    const user = resetDoc ? await User.findById(decoded.userId) : null;
    if (!resetDoc || !user || !user.isActive) {
      return res.status(404).json({
        success: false,
        message: 'Password reset request not found or expired. Please request a new code.'
      });
    }

    const now = Date.now();
    const lastSent = resetDoc.lastSentAt ? new Date(resetDoc.lastSentAt).getTime() : 0;
    const elapsed = now - lastSent;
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
      delivery =
        resolved.channel === 'email'
          ? await sendEmailOtp({ to: resolved.destination, name: user.name, otp, expiresMinutes: 10, purpose: 'reset' })
          : await sendMobileOtp({ to: resolved.destination, name: user.name, otp, expiresMinutes: 10, purpose: 'reset' });
    } catch (sendErr) {
      return res.status(502).json({
        success: false,
        message: `Could not resend reset OTP: ${sendErr.message}`
      });
    }

    resetDoc.channel = resolved.channel;
    resetDoc.destination = resolved.destination;
    resetDoc.otpHash = hashOtp(otp, JWT_SECRET);
    resetDoc.otpExpiresAt = new Date(now + OTP_TTL_MS);
    resetDoc.attempts = 0;
    resetDoc.lastSentAt = new Date(now);
    await resetDoc.save();

    res.json({
      success: true,
      message: `New reset code sent to your ${resolved.channel === 'email' ? 'email address' : 'mobile number'}.`,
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

// Forgot Password - Step 2: Verify OTP & set new password
app.post('/api/auth/reset-password', authOtpLimiter, async (req, res) => {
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

    let decoded;
    try {
      decoded = verifyPasswordResetToken(resetToken, JWT_SECRET);
    } catch {
      return res.status(401).json({
        success: false,
        message: 'Password reset session expired or invalid. Please request a new code.'
      });
    }

    const resetDoc = await PasswordReset.findById(decoded.resetId);
    const user = resetDoc ? await User.findById(decoded.userId) : null;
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
      secret: JWT_SECRET,
      label: resetDoc.channel === 'email' ? 'Email' : 'Mobile'
    });

    if (!otpCheck.ok) {
      if (otpCheck.nextAttempts !== undefined) {
        resetDoc.attempts = otpCheck.nextAttempts;
        await resetDoc.save();
      }
      return res.status(otpCheck.status).json({
        success: false,
        message: otpCheck.message,
        reset: buildPasswordResetState(resetDoc, user)
      });
    }

    user.password = String(newPassword);
    if (resetDoc.channel === 'email' && !user.emailVerified) {
      user.emailVerified = true;
    } else if (resetDoc.channel === 'mobile' && !user.phoneVerified) {
      user.phoneVerified = true;
    }
    await user.save();

    await PasswordReset.deleteMany({ userId: user._id });

    res.json({
      success: true,
      username: user.username,
      message: 'Password reset successfully! Please sign in with your new password.'
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Verify & get current logged-in user details
app.get('/api/auth/me', authenticateToken, async (req, res) => {
  res.json({
    success: true,
    user: buildUserPayload(req.user),
    subscription: req.subscription || (await resolveRequestSubscription(req.user))
  });
});

const PENDING_ADMIN_LIST_FIELDS =
  'name username email phone clerkUserId requestedRole emailVerified mobileVerified otpVerifiedAt approvalStatus rejectionReason reviewedBy reviewedAt createdAt';

function serializePendingAdminRequest(pending) {
  return {
    id: pending.id || pending._id?.toString(),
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

// List pending Admin registrations awaiting Super Admin approval (Super Admin only)
app.get('/api/users/pending-admins', authenticateToken, requireRole('superAdmin'), async (req, res) => {
  try {
    const pendingList = await PendingRegistration.find({}, PENDING_ADMIN_LIST_FIELDS);
    pendingList.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    const requests = pendingList.map(serializePendingAdminRequest);
    const pendingCount = requests.filter(
      (r) => r.approvalStatus === 'pending'
    ).length;

    res.json({ success: true, pendingCount, count: requests.length, requests });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Approve a pending Admin registration and create the Admin account (Super Admin only)
app.post('/api/users/pending-admins/:id/approve', authenticateToken, requireRole('superAdmin'), validateObjectIdParam(), async (req, res) => {
  try {
    const pending = await PendingRegistration.findById(req.params.id);
    if (!pending) {
      return res.status(404).json({ success: false, message: 'Pending Admin registration request not found.' });
    }

    const existingUser = await User.findOne({
      $or: [
        { username: pending.username },
        { email: pending.email },
        ...(pending.clerkUserId ? [{ clerkUserId: pending.clerkUserId }] : [])
      ]
    });
    if (existingUser) {
      await PendingRegistration.deleteOne({ _id: pending._id });
      return res.status(409).json({
        success: false,
        message: 'An account with this username or email already exists.'
      });
    }

    const newAdmin = new User({
      name: pending.name,
      username: pending.username,
      email: pending.email,
      clerkUserId: pending.clerkUserId || '',
      password: pending.passwordHash || '',
      role: 'admin',
      phone: pending.phone || '',
      ownerId: null,
      createdBy: req.user._id,
      approvedBy: req.user._id,
      approvedAt: new Date(),
      emailVerified: Boolean(pending.emailVerified),
      phoneVerified: Boolean(pending.mobileVerified),
      isVerified: true,
      verifiedAt: pending.otpVerifiedAt || new Date(),
      isActive: true
    });
    newAdmin.$locals.skipPasswordHash = true;
    await newAdmin.save();

    await PendingRegistration.deleteOne({ _id: pending._id });

    const trialResult = await initializeTrialSubscriptionForUser(newAdmin._id, {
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

// Reject a pending Admin registration without creating an Admin account (Super Admin only)
app.post('/api/users/pending-admins/:id/reject', authenticateToken, requireRole('superAdmin'), validateObjectIdParam(), async (req, res) => {
  try {
    const pending = await PendingRegistration.findById(req.params.id);
    if (!pending) {
      return res.status(404).json({ success: false, message: 'Pending Admin registration request not found.' });
    }

    pending.approvalStatus = 'rejected';
    pending.rejectionReason = String(req.body?.reason || '').trim();
    pending.reviewedBy = req.user._id;
    pending.reviewedAt = new Date();
    pending.expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await pending.save();

    res.json({
      success: true,
      message: `Admin registration for @${pending.username} rejected.`,
      request: serializePendingAdminRequest(pending)
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

async function deleteClerkAccountBeforeDbRemoval(record, res) {
  if (!record?.clerkUserId) {
    return { ok: true, deleted: false };
  }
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

// Delete / dismiss a pending or rejected Admin registration request (Super Admin only)
app.delete('/api/users/pending-admins/:id', authenticateToken, requireRole('superAdmin'), validateObjectIdParam(), async (req, res) => {
  try {
    const pending = await PendingRegistration.findById(req.params.id);
    if (!pending) {
      return res.status(404).json({ success: false, message: 'Pending Admin registration request not found.' });
    }

    const clerkRemoval = await deleteClerkAccountBeforeDbRemoval(pending, res);
    if (!clerkRemoval.ok) return;

    await PendingRegistration.deleteOne({ _id: pending._id });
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

// List users / staff members (Super Admin sees all; Admin sees self + their sub-users)
const USER_LIST_FIELDS =
  'name username email clerkUserId role ownerId createdBy approvedBy approvedAt phone emailVerified phoneVerified isVerified isActive createdAt';

app.get('/api/users', authenticateToken, requireRole('superAdmin', 'admin'), async (req, res) => {
  try {
    let users;
    if (req.user.role === 'superAdmin') {
      users = await User.find({}, USER_LIST_FIELDS);
    } else {
      const myId = String(req.user._id);
      const storeCandidates = await User.find(
        {
          $or: [
            { _id: req.user._id },
            { ownerId: req.user._id },
            { createdBy: req.user._id }
          ]
        },
        USER_LIST_FIELDS
      );
      users = storeCandidates.filter((u) => {
        const uid = String(u._id);
        if (uid === myId) return true;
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

// Create a new user / sub-user
// - Admin: can ONLY create sub-users (manager, cashier, accountant)
// - Super Admin: can create superAdmin, admin, manager, cashier, accountant
app.post('/api/users', authenticateToken, requireRole('superAdmin', 'admin'), async (req, res) => {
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
        message:
          usernameReservation.reason === 'pending'
            ? 'This username is reserved by a pending Admin registration. Please choose a unique username.'
            : 'Username is already taken. Username must be unique.'
      });
    }

    const cleanEmail = email ? normalizeEmail(email) : '';
    if (cleanEmail) {
      if (!isValidEmail(cleanEmail)) {
        return res.status(400).json({ success: false, message: 'Please enter a valid email address' });
      }
      const existingEmail = await User.findOne({ email: cleanEmail });
      if (existingEmail) {
        return res.status(409).json({ success: false, message: 'Email is already registered to another user' });
      }
    }

    const pendingEmailConflict = cleanEmail ? await PendingRegistration.findOne({ email: cleanEmail }) : null;
    if (
      pendingEmailConflict &&
      (pendingEmailConflict.approvalStatus || 'pending') === 'pending'
    ) {
      return res.status(409).json({
        success: false,
        message: 'This email is reserved by a pending Admin registration awaiting Super Admin approval.'
      });
    }

    let resolvedOwnerId = null;
    if (SUB_USER_ROLES.includes(targetRole)) {
      if (req.user.role === 'admin') {
        resolvedOwnerId = req.user._id;
      } else if (ownerId) {
        const ownerUser = await User.findById(ownerId);
        if (!ownerUser || !STAFF_MANAGER_ROLES.includes(ownerUser.role)) {
          return res.status(400).json({ success: false, message: 'Assigned store owner must be an Admin or Super Admin.' });
        }
        resolvedOwnerId = ownerUser._id;
      } else {
        resolvedOwnerId = req.user._id;
      }
    }

    const nextIsActive = isActive !== undefined ? Boolean(isActive) : true;
    if (req.user.role === 'admin' && SUB_USER_ROLES.includes(targetRole) && nextIsActive) {
      const storeSub = req.subscription || (await resolveRequestSubscription(req.user));
      if (storeSub && storeSub.maxStaff !== null && storeSub.maxStaff !== undefined) {
        const currentSubUsers = await countStoreSubUsers(req.user._id, { activeOnly: true });
        if (currentSubUsers >= storeSub.maxStaff) {
          return res.status(403).json({
            success: false,
            code: 'STAFF_LIMIT_REACHED',
            limit: storeSub.maxStaff,
            currentCount: currentSubUsers,
            message:
              storeSub.maxStaff === 0
                ? `Sub-user creation is not allowed on ${storeSub.planName} (0 sub-users). Upgrade to Standard or Enterprise to add staff.`
                : `Staff limit reached (${currentSubUsers}/${storeSub.maxStaff} active ${storeSub.maxStaff === 1 ? 'sub-user' : 'sub-users'} on ${storeSub.planName}). Upgrade your plan to add more staff.`
          });
        }
      }
    }

    const cleanPhone = phone ? normalizePhone(phone) : '';

    const newUser = new User({
      name: name.trim(),
      username: cleanUsername,
      email: cleanEmail,
      password,
      role: targetRole,
      ownerId: resolvedOwnerId,
      createdBy: req.user._id,
      approvedBy: targetRole === 'admin' ? req.user._id : null,
      approvedAt: targetRole === 'admin' ? new Date() : null,
      phone: cleanPhone,
      emailVerified: false,
      phoneVerified: false,
      isVerified: true,
      verifiedAt: new Date(),
      isActive: nextIsActive
    });
    await newUser.save();

    if (targetRole === 'admin') {
      await initializeTrialSubscriptionForUser(newUser._id, {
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

// Update a user / sub-user
app.put('/api/users/:id', authenticateToken, requireRole('superAdmin', 'admin'), validateObjectIdParam(), async (req, res) => {
  try {
    const { name, username, email, role, phone, isActive, password, ownerId } = req.body;
    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const isSelf = String(user._id) === String(req.user._id);
    if (req.user.role === 'admin' && !isSelf) {
      const owner = user.ownerId ? String(user.ownerId) : (user.createdBy ? String(user.createdBy) : '');
      if (!SUB_USER_ROLES.includes(user.role) || owner !== String(req.user._id)) {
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
          return res.status(403).json({
            success: false,
            message: 'You cannot change your own role.'
          });
        }
        if (isActive === false) {
          return res.status(400).json({
            success: false,
            message: 'You cannot deactivate your own logged-in account.'
          });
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
        const superAdminCount = await User.countDocuments({ role: 'superAdmin', isActive: true });
        if (superAdminCount <= 1) {
          return res.status(400).json({
            success: false,
            message: 'Cannot deactivate or demote the last active Super Admin account'
          });
        }
      }
    }

    if (email !== undefined) {
      const cleanEmail = normalizeEmail(email);
      if (cleanEmail) {
        if (!isValidEmail(cleanEmail)) {
          return res.status(400).json({ success: false, message: 'Please enter a valid email address' });
        }
        const conflict = await User.findOne({ email: cleanEmail, _id: { $ne: user._id } });
        if (conflict) {
          return res.status(400).json({ success: false, message: 'Email is already in use by another user' });
        }
      }
      if (cleanEmail !== (user.email || '')) {
        user.email = cleanEmail;
        user.emailVerified = false;
      }
    }

    if (name !== undefined) {
      if (typeof name !== 'string' || !name.trim() || name.trim().length > 120) {
        return res.status(400).json({ success: false, message: 'Name must be between 1 and 120 characters.' });
      }
      user.name = name.trim();
    }
    if (normalizedNextRole) {
      user.role = normalizedNextRole;
      if (!SUB_USER_ROLES.includes(normalizedNextRole)) {
        user.ownerId = null;
      } else if (!user.ownerId) {
        user.ownerId = req.user._id;
      }
    }
    if (req.user.role === 'superAdmin' && ownerId !== undefined && SUB_USER_ROLES.includes(user.role)) {
      if (ownerId) {
        const ownerUser = await User.findById(ownerId);
        if (!ownerUser || !STAFF_MANAGER_ROLES.includes(ownerUser.role)) {
          return res.status(400).json({ success: false, message: 'Assigned store owner must be an Admin or Super Admin.' });
        }
        user.ownerId = ownerUser._id;
      } else {
        user.ownerId = req.user._id;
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
        user.phone = cleanPhone;
        user.phoneVerified = false;
      }
    }
    if (isActive !== undefined) {
      const nextActive = Boolean(isActive);
      if (req.user.role === 'admin' && !isSelf && nextActive && !user.isActive && SUB_USER_ROLES.includes(user.role)) {
        const storeSub = req.subscription || (await resolveRequestSubscription(req.user));
        if (storeSub && storeSub.maxStaff !== null && storeSub.maxStaff !== undefined) {
          const currentSubUsers = await countStoreSubUsers(req.user._id, {
            excludeUserId: user._id,
            activeOnly: true
          });
          if (currentSubUsers >= storeSub.maxStaff) {
            return res.status(403).json({
              success: false,
              code: 'STAFF_LIMIT_REACHED',
              limit: storeSub.maxStaff,
              currentCount: currentSubUsers,
              message:
                storeSub.maxStaff === 0
                  ? `Sub-user accounts are not allowed on ${storeSub.planName} (0 sub-users). Upgrade to Standard or Enterprise to activate staff.`
                  : `Staff limit reached (${currentSubUsers}/${storeSub.maxStaff} active ${storeSub.maxStaff === 1 ? 'sub-user' : 'sub-users'} on ${storeSub.planName}). Upgrade your plan to reactivate this staff user.`
            });
          }
        }
      }
      user.isActive = nextActive;
    }
    if (password !== undefined && password !== null && String(password).trim().length > 0) {
      if (typeof password !== 'string') {
        return res.status(400).json({ success: false, message: 'Password must be a text string.' });
      }
      const trimmedPass = password.trim();
      if (trimmedPass.length < 6 || trimmedPass.length > 128) {
        return res.status(400).json({ success: false, message: 'Password must be between 6 and 128 characters long' });
      }
      user.password = trimmedPass;
    }

    await user.save();
    res.json({ success: true, message: 'User updated successfully', user: buildUserPayload(user) });
  } catch (err) {
    return handleDuplicateKeyError(err, res);
  }
});

// Delete a user / sub-user
app.delete('/api/users/:id', authenticateToken, requireRole('superAdmin', 'admin'), validateObjectIdParam(), async (req, res) => {
  try {
    if (String(req.user._id || req.user.id) === String(req.params.id)) {
      return res.status(400).json({ success: false, message: 'You cannot delete your own logged-in account' });
    }

    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    if (req.user.role === 'admin') {
      const owner = user.ownerId ? String(user.ownerId) : (user.createdBy ? String(user.createdBy) : '');
      if (!SUB_USER_ROLES.includes(user.role) || owner !== String(req.user._id)) {
        return res.status(403).json({
          success: false,
          message: 'Access denied: Admins can only delete their own Manager, Cashier, and Accountant sub-users.'
        });
      }
    }

    if (user.role === 'superAdmin') {
      const superAdminCount = await User.countDocuments({ role: 'superAdmin' });
      if (superAdminCount <= 1) {
        return res.status(400).json({ success: false, message: 'Cannot delete the only Super Admin account' });
      }
    }

    const clerkRemoval = await deleteClerkAccountBeforeDbRemoval(user, res);
    if (!clerkRemoval.ok) return;

    await User.findByIdAndDelete(req.params.id);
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

// --- 7. INVOICE AUTOMATION: REMINDERS, BANK/UPI RECONCILIATION, GSTR-1 & RECURRING BILLING ---

// Send reminder for a specific invoice (Email + WhatsApp link + log)
app.post('/api/invoices/:id/remind', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const query = mongoose.Types.ObjectId.isValid(req.params.id)
      ? { _id: req.params.id, userId: storeUserId }
      : { invoiceNumber: req.params.id, userId: storeUserId };
    const invoice = await Invoice.findOne(query);
    if (!invoice) {
      return res.status(404).json({ success: false, message: 'Invoice not found or access denied' });
    }

    const [settings, cust] = await Promise.all([
      Settings.findOne({ userId: storeUserId }),
      invoice.customer?.id && mongoose.Types.ObjectId.isValid(invoice.customer.id)
        ? Customer.findOne({ _id: invoice.customer.id, userId: storeUserId })
        : null
    ]);

    const channel = req.body?.channel || 'auto';
    const now = new Date();
    const msg = buildInvoiceReminderMessage(invoice, settings || {}, now);
    const cleanPhone = String(invoice.customer?.phone || cust?.phone || '').replace(/[^0-9]/g, '');
    const waPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
    const whatsappUrl = waPhone
      ? `https://wa.me/${waPhone}?text=${encodeURIComponent(msg.text)}`
      : `https://wa.me/?text=${encodeURIComponent(msg.text)}`;
    const targetEmail = String(invoice.customer?.email || cust?.email || '').trim();
    const willTryEmail = (channel === 'email' || channel === 'auto') && isValidEmail(targetEmail);
    const queued = await enqueueBackgroundJob({
      type: 'invoice.reminder',
      userId: storeUserId,
      payload: {
        invoiceId: String(invoice._id || invoice.id),
        channel,
        note: req.body?.note || '',
        now: now.toISOString()
      },
      maxAttempts: 3
    });

    res.json({
      success: true,
      status: queued.job.status || 'queued',
      jobId: String(queued.job.id || queued.job._id || ''),
      delivery: queued.delivery,
      invoice,
      whatsappUrl,
      emailResult: { sent: willTryEmail, queued: true, mode: 'queued' },
      message: `Reminder queued for ${invoice.invoiceNumber}`
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Run automated overdue reminders across eligible store invoices
app.post('/api/reminders/run', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const queued = await enqueueBackgroundJob({
      type: 'invoice.reminders.run',
      userId: storeUserId,
      payload: {
        force: Boolean(req.body?.force),
        now: new Date().toISOString()
      },
      maxAttempts: 3
    });
    res.json({
      success: true,
      queued: true,
      status: queued.job.status || 'queued',
      jobId: String(queued.job.id || queued.job._id || ''),
      delivery: queued.delivery,
      processed: 0,
      emailsSent: 0,
      whatsappQueued: 0,
      items: [],
      reason: 'Auto-reminder run started in the background.'
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// List Bank / UPI settlements for store
app.get('/api/reconciliation/settlements', authenticateToken, requireRole(...RECONCILIATION_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const settlements = await BankSettlement.find({ userId: storeUserId })
      .sort({ txnDate: -1, createdAt: -1 });

    const stats = {
      total: settlements.length,
      reconciledCount: 0,
      suggestedCount: 0,
      unmatchedCount: 0,
      ignoredCount: 0,
      reconciledAmount: 0,
      unmatchedAmount: 0
    };
    settlements.forEach((s) => {
      const amt = Number(s.amount) || 0;
      if (s.status === 'RECONCILED') {
        stats.reconciledCount += 1;
        stats.reconciledAmount += amt;
      } else if (s.status === 'SUGGESTED') {
        stats.suggestedCount += 1;
        stats.unmatchedAmount += amt;
      } else if (s.status === 'IGNORED') {
        stats.ignoredCount += 1;
      } else {
        stats.unmatchedCount += 1;
        stats.unmatchedAmount += amt;
      }
    });
    stats.reconciledAmount = parseFloat(stats.reconciledAmount.toFixed(2));
    stats.unmatchedAmount = parseFloat(stats.unmatchedAmount.toFixed(2));

    res.json({ success: true, settlements, stats });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Import Bank / UPI statement rows & run auto-reconciliation
app.post('/api/reconciliation/import', authenticateToken, requireRole(...RECONCILIATION_ROLES), async (req, res) => {
  try {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (!rows.length) {
      return res.status(400).json({ success: false, message: 'Provide at least one statement row to import.' });
    }
    if (rows.length > 2000) {
      return res.status(400).json({ success: false, message: 'Cannot import more than 2000 rows per upload.' });
    }
    const storeUserId = getStoreUserId(req.user);
    const result = await importAndReconcileSettlements({
      userId: storeUserId,
      rawRows: rows,
      autoApply: req.body?.autoApply !== false,
      source: req.body?.source || 'csv'
    });
    res.status(201).json({ success: true, ...result });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Re-run matching across pending settlements
app.post('/api/reconciliation/auto-match', authenticateToken, requireRole(...RECONCILIATION_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const result = await rescorePendingSettlements({
      userId: storeUserId,
      autoApply: req.body?.autoApply !== false
    });
    res.json({ success: true, ...result });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Manually approve or match a settlement to a specific invoice
app.post('/api/reconciliation/settlements/:id/match', authenticateToken, requireRole(...RECONCILIATION_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const { invoiceId, note } = req.body || {};
    if (!invoiceId) {
      return res.status(400).json({ success: false, message: 'invoiceId is required' });
    }
    const result = await reconcileSettlementToInvoice({
      userId: storeUserId,
      settlementId: req.params.id,
      invoiceId,
      note
    });
    res.json({
      success: true,
      settlement: result.settlement,
      invoice: result.invoice,
      appliedAmount: result.appliedAmount,
      message: `Settlement matched to ${result.invoice.invoiceNumber} (₹${result.appliedAmount})`
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// Ignore or reopen a settlement row
app.post('/api/reconciliation/settlements/:id/ignore', authenticateToken, requireRole(...RECONCILIATION_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const settlement = await BankSettlement.findOne({ _id: req.params.id, userId: storeUserId });
    if (!settlement) {
      return res.status(404).json({ success: false, message: 'Settlement record not found' });
    }
    if (settlement.status === 'RECONCILED') {
      return res.status(400).json({ success: false, message: 'Cannot ignore an already reconciled settlement' });
    }
    settlement.status = req.body?.reopen ? 'UNMATCHED' : 'IGNORED';
    await settlement.save();
    res.json({ success: true, settlement });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.delete('/api/reconciliation/settlements/:id', authenticateToken, requireRole(...RECONCILIATION_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const deleted = await BankSettlement.findOneAndDelete({ _id: req.params.id, userId: storeUserId });
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Settlement record not found' });
    }
    res.json({ success: true, message: 'Settlement entry removed' });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// GSTR-1 & CA-ready Invoice Register API
app.get('/api/reports/gstr1', authenticateToken, requireRole('superAdmin', 'admin', 'manager', 'accountant'), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const { startDate, endDate } = req.query;
    const dateFilter = {};
    if (startDate) {
      const s = new Date(`${startDate}T00:00:00`);
      if (!Number.isNaN(s.getTime())) dateFilter.$gte = s;
    }
    if (endDate) {
      const e = new Date(`${endDate}T23:59:59.999`);
      if (!Number.isNaN(e.getTime())) dateFilter.$lte = e;
    }

    const invQuery = { userId: storeUserId, ...(Object.keys(dateFilter).length ? { date: dateFilter } : {}) };
    const retQuery = { userId: storeUserId, ...(Object.keys(dateFilter).length ? { date: dateFilter } : {}) };

    const [invoices, sellReturns, customers, settings] = await Promise.all([
      Invoice.find(invQuery).sort({ date: -1 }),
      SellReturn.find(retQuery).sort({ date: -1 }),
      Customer.find({ userId: storeUserId }),
      Settings.findOne({ userId: storeUserId })
    ]);

    const report = computeGstr1Report({
      invoices,
      sellReturns,
      customers,
      settings: settings || {}
    });

    res.json({ success: true, ...report });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Recurring Invoices CRUD + Runner
app.get('/api/recurring-invoices', authenticateToken, requireRole(...RECONCILIATION_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const schedules = await RecurringInvoice.find({ userId: storeUserId }).sort({ nextRunDate: 1, createdAt: -1 });
    res.json({ success: true, schedules });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.post('/api/recurring-invoices', authenticateToken, requireRole(...RECONCILIATION_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const {
      templateName,
      customer,
      items,
      discount = 0,
      discountType = 'flat',
      discountValue = 0,
      shippingCharges = 0,
      isInterState = false,
      paymentTerm = 'Net 15 Days',
      defaultPaymentMode = 'Udhaar',
      autoMarkPaid = false,
      frequency = 'monthly',
      intervalCount = 1,
      startDate,
      nextRunDate,
      endDate,
      maxOccurrences,
      autoSendReminder = true,
      notes = ''
    } = req.body || {};

    if (!templateName || !String(templateName).trim()) {
      return res.status(400).json({ success: false, message: 'Template name is required' });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'At least one item is required for recurring schedule' });
    }

    const breakdown = await computeSaleBreakdown({
      items,
      discount,
      discountType,
      discountValue,
      isInterState,
      shippingCharges
    });

    let resolvedCustomer = normalizeServerCustomer(customer);
    if (isRegisteredCustomerId(resolvedCustomer?.id) && mongoose.Types.ObjectId.isValid(resolvedCustomer.id)) {
      const dbCust = await Customer.findOne({ _id: resolvedCustomer.id, userId: storeUserId }).lean();
      if (dbCust) {
        resolvedCustomer = {
          ...resolvedCustomer,
          email: resolvedCustomer.email || dbCust.email || '',
          gstin: (resolvedCustomer.gstin || dbCust.gstin || '').toUpperCase(),
          phone: resolvedCustomer.phone || dbCust.phone || '',
          address: resolvedCustomer.address || dbCust.address || ''
        };
      }
    }

    const start = startDate ? new Date(`${String(startDate).slice(0, 10)}T09:00:00`) : new Date();
    const nextRun = nextRunDate ? new Date(`${String(nextRunDate).slice(0, 10)}T09:00:00`) : start;

    const schedule = await RecurringInvoice.create({
      userId: storeUserId,
      templateName: String(templateName).trim(),
      customer: resolvedCustomer,
      items: breakdown.calculatedItems,
      subTotal: breakdown.subTotal,
      taxTotal: breakdown.taxTotal,
      cgst: breakdown.cgst,
      sgst: breakdown.sgst,
      igst: breakdown.igst,
      isInterState: Boolean(isInterState),
      discountType: breakdown.discountType,
      discountValue: breakdown.discountValue,
      discount: breakdown.discountAmount,
      shippingCharges: breakdown.shippingFee,
      grandTotal: breakdown.grandTotal,
      paymentTerm,
      defaultPaymentMode,
      autoMarkPaid: Boolean(autoMarkPaid),
      frequency,
      intervalCount: Math.max(1, Number(intervalCount) || 1),
      startDate: Number.isNaN(start.getTime()) ? new Date() : start,
      nextRunDate: Number.isNaN(nextRun.getTime()) ? new Date() : nextRun,
      endDate: endDate ? new Date(`${String(endDate).slice(0, 10)}T23:59:59`) : undefined,
      maxOccurrences: maxOccurrences ? Math.max(1, Number(maxOccurrences)) : undefined,
      autoSendReminder: Boolean(autoSendReminder),
      notes: String(notes || '').trim(),
      status: 'ACTIVE'
    });

    res.status(201).json({ success: true, schedule });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, message: err.message });
  }
});

app.put('/api/recurring-invoices/:id', authenticateToken, requireRole(...RECONCILIATION_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const schedule = await RecurringInvoice.findOne({ _id: req.params.id, userId: storeUserId });
    if (!schedule) {
      return res.status(404).json({ success: false, message: 'Recurring schedule not found' });
    }

    const {
      templateName,
      customer,
      items,
      discount,
      discountType,
      discountValue,
      shippingCharges,
      isInterState,
      paymentTerm,
      defaultPaymentMode,
      autoMarkPaid,
      frequency,
      intervalCount,
      nextRunDate,
      endDate,
      maxOccurrences,
      status,
      autoSendReminder,
      notes
    } = req.body || {};

    if (Array.isArray(items) && items.length > 0) {
      const breakdown = await computeSaleBreakdown({
        items,
        discount: discount !== undefined ? discount : schedule.discount,
        discountType: discountType || schedule.discountType,
        discountValue: discountValue !== undefined ? discountValue : schedule.discountValue,
        isInterState: isInterState !== undefined ? isInterState : schedule.isInterState,
        shippingCharges: shippingCharges !== undefined ? shippingCharges : schedule.shippingCharges
      });
      schedule.items = breakdown.calculatedItems;
      schedule.subTotal = breakdown.subTotal;
      schedule.taxTotal = breakdown.taxTotal;
      schedule.cgst = breakdown.cgst;
      schedule.sgst = breakdown.sgst;
      schedule.igst = breakdown.igst;
      schedule.discountType = breakdown.discountType;
      schedule.discountValue = breakdown.discountValue;
      schedule.discount = breakdown.discountAmount;
      schedule.shippingCharges = breakdown.shippingFee;
      schedule.grandTotal = breakdown.grandTotal;
    }

    if (templateName !== undefined) schedule.templateName = String(templateName).trim();
    if (customer !== undefined) schedule.customer = customer;
    if (isInterState !== undefined) schedule.isInterState = Boolean(isInterState);
    if (paymentTerm !== undefined) schedule.paymentTerm = paymentTerm;
    if (defaultPaymentMode !== undefined) schedule.defaultPaymentMode = defaultPaymentMode;
    if (autoMarkPaid !== undefined) schedule.autoMarkPaid = Boolean(autoMarkPaid);
    if (frequency !== undefined) schedule.frequency = frequency;
    if (intervalCount !== undefined) schedule.intervalCount = Math.max(1, Number(intervalCount) || 1);
    if (nextRunDate) schedule.nextRunDate = new Date(`${String(nextRunDate).slice(0, 10)}T09:00:00`);
    if (endDate !== undefined) schedule.endDate = endDate ? new Date(`${String(endDate).slice(0, 10)}T23:59:59`) : undefined;
    if (maxOccurrences !== undefined) schedule.maxOccurrences = maxOccurrences ? Number(maxOccurrences) : undefined;
    if (status && ['ACTIVE', 'PAUSED', 'COMPLETED'].includes(status)) schedule.status = status;
    if (autoSendReminder !== undefined) schedule.autoSendReminder = Boolean(autoSendReminder);
    if (notes !== undefined) schedule.notes = String(notes).trim();

    await schedule.save();
    res.json({ success: true, schedule });
  } catch (err) {
    res.status(err.status || 500).json({ success: false, message: err.message });
  }
});

app.delete('/api/recurring-invoices/:id', authenticateToken, requireRole(...RECONCILIATION_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const deleted = await RecurringInvoice.findOneAndDelete({ _id: req.params.id, userId: storeUserId });
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Recurring schedule not found' });
    }
    res.json({ success: true, message: 'Recurring schedule deleted' });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.post('/api/recurring-invoices/run-due', authenticateToken, requireRole(...RECONCILIATION_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const queued = await enqueueBackgroundJob({
      type: 'recurring.invoices.runDue',
      userId: storeUserId,
      payload: { now: new Date().toISOString() },
      maxAttempts: 3
    });
    res.json({
      success: true,
      queued: true,
      status: queued.job.status || 'queued',
      jobId: String(queued.job.id || queued.job._id || ''),
      delivery: queued.delivery,
      processed: 0,
      generated: [],
      message: 'Recurring invoice run started in the background.'
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.post('/api/recurring-invoices/:id/generate', authenticateToken, requireRole(...RECONCILIATION_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const schedule = await RecurringInvoice.findOne({ _id: req.params.id, userId: storeUserId });
    if (!schedule) {
      return res.status(404).json({ success: false, message: 'Recurring schedule not found' });
    }
    const { invoice, recurring } = await generateInvoiceFromRecurring({
      recurring: schedule,
      targetUserId: storeUserId,
      createFinalInvoiceForUser,
      advanceSchedule: req.body?.advanceSchedule !== false
    });
    res.status(201).json({
      success: true,
      invoice,
      schedule: recurring,
      message: `Generated Invoice ${invoice.invoiceNumber}`
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// ============================================================
// --- 7. PURCHASE MANAGEMENT (SUPPLIERS, PURCHASES, RETURNS, PAYMENTS, HISTORY) ---
// ============================================================

const PURCHASE_READ_ROLES = ['superAdmin', 'admin', 'manager', 'accountant'];
const PURCHASE_ENTRY_ROLES = ['superAdmin', 'admin', 'manager'];

// Suppliers CRUD & Payable Ledger
app.get('/api/suppliers', authenticateToken, requireRole(...PURCHASE_READ_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const suppliers = await Supplier.find({ userId: storeUserId }).sort({ updatedAt: -1 });
    res.json({ success: true, count: suppliers.length, suppliers });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.get('/api/suppliers/outstanding', authenticateToken, requireRole(...PURCHASE_READ_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const [suppliers, purchases] = await Promise.all([
      Supplier.find({ userId: storeUserId }),
      Purchase.find({ userId: storeUserId })
    ]);
    const report = computeSupplierOutstandingSummary({ suppliers, purchases });
    res.json({ success: true, ...report });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

const validateSupplierPayload = (body, { requireName = false } = {}) => {
  const cleanName = body?.name !== undefined ? String(body.name ?? '').trim() : undefined;
  if (requireName && !cleanName) {
    return { ok: false, message: 'Supplier name is required' };
  }
  if (cleanName !== undefined && (!cleanName || cleanName.length > 160)) {
    return { ok: false, message: 'Supplier name must be between 1 and 160 characters' };
  }
  const cleanEmail = body?.email !== undefined ? String(body.email ?? '').trim().toLowerCase() : undefined;
  if (cleanEmail && (cleanEmail.length > 120 || !isValidEmail(cleanEmail))) {
    return { ok: false, message: 'Please provide a valid supplier email address' };
  }
  for (const [phoneField, label] of [['phone', 'phone'], ['altPhone', 'alternate phone']]) {
    if (body?.[phoneField] !== undefined) {
      const val = String(body[phoneField] ?? '').trim();
      if (val && (val.length > 25 || !/^[\d+\s\-().]{6,25}$/.test(val))) {
        return { ok: false, message: `Please provide a valid supplier ${label} number` };
      }
    }
  }
  if (body?.gstin !== undefined) {
    const val = String(body.gstin ?? '').trim().toUpperCase();
    if (val && !/^[A-Z0-9]{1,20}$/.test(val)) {
      return { ok: false, message: 'Supplier GSTIN must be alphanumeric and at most 20 characters' };
    }
  }
  if (body?.pan !== undefined) {
    const val = String(body.pan ?? '').trim().toUpperCase();
    if (val && !/^[A-Z0-9]{1,16}$/.test(val)) {
      return { ok: false, message: 'Supplier PAN must be alphanumeric and at most 16 characters' };
    }
  }
  if (body?.pincode !== undefined) {
    const val = String(body.pincode ?? '').trim();
    if (val && !/^[A-Za-z0-9\-\s]{1,12}$/.test(val)) {
      return { ok: false, message: 'Supplier pincode cannot exceed 12 characters' };
    }
  }
  if (body?.ifscCode !== undefined) {
    const val = String(body.ifscCode ?? '').trim().toUpperCase();
    if (val && !/^[A-Z0-9]{1,16}$/.test(val)) {
      return { ok: false, message: 'Supplier IFSC code must be alphanumeric and at most 16 characters' };
    }
  }
  for (const [numKey, label] of [['openingBalance', 'Opening balance'], ['creditLimit', 'Credit limit']]) {
    const raw = body?.[numKey];
    if (raw !== undefined && raw !== null && raw !== '') {
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed < 0) {
        return { ok: false, message: `${label} must be a non-negative number` };
      }
    }
  }
  for (const [textKey, maxLen] of [['companyName', 160], ['contactPerson', 160], ['address', 500], ['notes', 500], ['city', 100], ['state', 100]]) {
    if (body?.[textKey] !== undefined && String(body[textKey] ?? '').trim().length > maxLen) {
      return { ok: false, message: `Supplier ${textKey} cannot exceed ${maxLen} characters` };
    }
  }
  return { ok: true };
};

app.post('/api/suppliers', authenticateToken, requireRole(...PURCHASE_READ_ROLES), async (req, res) => {
  try {
    const validation = validateSupplierPayload(req.body, { requireName: true });
    if (!validation.ok) {
      return res.status(400).json({ success: false, message: validation.message });
    }
    const storeUserId = getStoreUserId(req.user);
    const {
      name,
      companyName = '',
      contactPerson = '',
      phone = '',
      altPhone = '',
      email = '',
      gstin = '',
      pan = '',
      address = '',
      city = '',
      state = '',
      pincode = '',
      paymentTerms = 'Due on Receipt',
      creditLimit = 0,
      bankName = '',
      accountNumber = '',
      ifscCode = '',
      upiId = '',
      status = 'ACTIVE',
      notes = '',
      openingBalance = 0,
      date
    } = req.body;
    const initBal = Math.max(0, Number(openingBalance) || 0);
    const entryDate = parseDateOrNow(date);

    const supplier = await Supplier.create({
      userId: storeUserId,
      name: String(name).trim(),
      companyName: String(companyName || '').trim(),
      contactPerson: String(contactPerson || '').trim(),
      phone: String(phone || '').trim(),
      altPhone: String(altPhone || '').trim(),
      email: String(email || '').trim().toLowerCase(),
      gstin: String(gstin || '').trim().toUpperCase(),
      pan: String(pan || '').trim().toUpperCase(),
      address: String(address || '').trim(),
      city: String(city || '').trim(),
      state: String(state || '').trim(),
      pincode: String(pincode || '').trim(),
      paymentTerms: String(paymentTerms || 'Due on Receipt').trim(),
      creditLimit: Math.max(0, Number(creditLimit) || 0),
      bankName: String(bankName || '').trim(),
      accountNumber: String(accountNumber || '').trim(),
      ifscCode: String(ifscCode || '').trim().toUpperCase(),
      upiId: String(upiId || '').trim(),
      status: status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      notes: String(notes || '').trim(),
      openingBalance: initBal,
      balance: initBal,
      lastTransactionDate: entryDate
    });

    if (initBal > 0) {
      await SupplierLedgerEntry.create({
        userId: storeUserId,
        supplierId: supplier.id,
        date: entryDate,
        type: 'CREDIT',
        entryKind: 'OPENING',
        amount: initBal,
        referenceNumber: '',
        note: 'Opening Payable Balance'
      });
    }

    res.status(201).json({ success: true, supplier });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.put('/api/suppliers/:id', authenticateToken, requireRole(...PURCHASE_READ_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const validation = validateSupplierPayload(req.body, { requireName: false });
    if (!validation.ok) {
      return res.status(400).json({ success: false, message: validation.message });
    }
    const storeUserId = getStoreUserId(req.user);
    const {
      name,
      companyName,
      contactPerson,
      phone,
      altPhone,
      email,
      gstin,
      pan,
      address,
      city,
      state,
      pincode,
      paymentTerms,
      creditLimit,
      bankName,
      accountNumber,
      ifscCode,
      upiId,
      status,
      notes,
      openingBalance
    } = req.body;
    const supplier = await Supplier.findOne({ _id: req.params.id, userId: storeUserId });
    if (!supplier) {
      return res.status(404).json({ success: false, message: 'Supplier not found' });
    }
    if (name !== undefined && String(name).trim()) supplier.name = String(name).trim();
    if (companyName !== undefined) supplier.companyName = String(companyName).trim();
    if (contactPerson !== undefined) supplier.contactPerson = String(contactPerson).trim();
    if (phone !== undefined) supplier.phone = String(phone).trim();
    if (altPhone !== undefined) supplier.altPhone = String(altPhone).trim();
    if (email !== undefined) supplier.email = String(email).trim().toLowerCase();
    if (gstin !== undefined) supplier.gstin = String(gstin).trim().toUpperCase();
    if (pan !== undefined) supplier.pan = String(pan).trim().toUpperCase();
    if (address !== undefined) supplier.address = String(address).trim();
    if (city !== undefined) supplier.city = String(city).trim();
    if (state !== undefined) supplier.state = String(state).trim();
    if (pincode !== undefined) supplier.pincode = String(pincode).trim();
    if (paymentTerms !== undefined) supplier.paymentTerms = String(paymentTerms).trim();
    if (creditLimit !== undefined) supplier.creditLimit = Math.max(0, Number(creditLimit) || 0);
    if (bankName !== undefined) supplier.bankName = String(bankName).trim();
    if (accountNumber !== undefined) supplier.accountNumber = String(accountNumber).trim();
    if (ifscCode !== undefined) supplier.ifscCode = String(ifscCode).trim().toUpperCase();
    if (upiId !== undefined) supplier.upiId = String(upiId).trim();
    if (status !== undefined) supplier.status = status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
    if (notes !== undefined) supplier.notes = String(notes).trim();

    if (openingBalance !== undefined && openingBalance !== '' && !Number.isNaN(Number(openingBalance))) {
      const nextOpening = Math.max(0, Number(openingBalance) || 0);
      supplier.openingBalance = nextOpening;
      const existingOpening = await SupplierLedgerEntry.findOne({
        userId: storeUserId,
        supplierId: supplier.id,
        entryKind: 'OPENING'
      });
      if (existingOpening) {
        if (nextOpening > 0) {
          existingOpening.amount = nextOpening;
          await existingOpening.save();
        } else {
          await SupplierLedgerEntry.deleteOne({ _id: existingOpening._id });
        }
      } else if (nextOpening > 0) {
        await SupplierLedgerEntry.create({
          userId: storeUserId,
          supplierId: supplier.id,
          date: supplier.createdAt || new Date(),
          type: 'CREDIT',
          entryKind: 'OPENING',
          amount: nextOpening,
          referenceNumber: '',
          note: 'Opening Payable Balance'
        });
      }
      await supplier.save();
      const updated = await recalculateSupplierBalance(supplier.id, storeUserId);
      return res.json({ success: true, supplier: updated || supplier });
    }

    await supplier.save();
    res.json({ success: true, supplier });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.delete('/api/suppliers/:id', authenticateToken, requireRole(...PURCHASE_ENTRY_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const supplier = await Supplier.findOne({ _id: req.params.id, userId: storeUserId });
    if (!supplier) {
      return res.status(404).json({ success: false, message: 'Supplier not found' });
    }
    await SupplierLedgerEntry.deleteMany({ userId: storeUserId, supplierId: supplier.id });
    await Supplier.deleteOne({ _id: supplier._id });
    res.json({ success: true, message: 'Supplier and ledger entries deleted' });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.get('/api/suppliers/:id/ledger', authenticateToken, requireRole(...PURCHASE_READ_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const [supplier, rawEntries, openPurchases] = await Promise.all([
      Supplier.findOne({ _id: req.params.id, userId: storeUserId }),
      SupplierLedgerEntry.find({ userId: storeUserId, supplierId: req.params.id }).sort({ date: -1, createdAt: -1 }),
      Purchase.find({
        userId: storeUserId,
        'supplier.id': req.params.id,
        status: { $in: ['UNPAID', 'PAID_PARTIAL'] },
        dueAmount: { $gt: 0 }
      }).sort({ date: 1, createdAt: 1 })
    ]);
    if (!supplier) {
      return res.status(404).json({ success: false, message: 'Supplier not found' });
    }
    const statement = computeSupplierLedgerStatement({
      entries: rawEntries.map((e) => e.toJSON()),
      range: req.query.range || 'all',
      customStartDate: req.query.startDate || '',
      customEndDate: req.query.endDate || '',
      entryKindFilter: req.query.entryKind || 'ALL'
    });
    res.json({
      success: true,
      supplier,
      entries: statement.rows,
      history: statement.rows,
      summary: statement.summary,
      openPurchases
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.get('/api/suppliers/:id/purchases', authenticateToken, requireRole(...PURCHASE_READ_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const [supplier, purchases, purchaseReturns] = await Promise.all([
      Supplier.findOne({ _id: req.params.id, userId: storeUserId }),
      Purchase.find({ userId: storeUserId }),
      PurchaseReturn.find({ userId: storeUserId })
    ]);
    if (!supplier) {
      return res.status(404).json({ success: false, message: 'Supplier not found' });
    }
    const result = computeSupplierPurchaseHistory({
      purchases: purchases.map((p) => p.toJSON()),
      purchaseReturns: purchaseReturns.map((r) => r.toJSON()),
      suppliers: [supplier.toJSON()],
      supplierId: supplier.id,
      status: req.query.status || 'all',
      range: req.query.range || 'all',
      customStartDate: req.query.startDate || '',
      customEndDate: req.query.endDate || '',
      search: req.query.search || ''
    });
    res.json({ success: true, supplier, ...result });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.get('/api/suppliers/:id/payments', authenticateToken, requireRole(...PURCHASE_READ_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const [supplier, payments] = await Promise.all([
      Supplier.findOne({ _id: req.params.id, userId: storeUserId }),
      PurchasePayment.find({ userId: storeUserId })
    ]);
    if (!supplier) {
      return res.status(404).json({ success: false, message: 'Supplier not found' });
    }
    const result = computeSupplierPaymentHistory({
      payments: payments.map((p) => p.toJSON()),
      suppliers: [supplier.toJSON()],
      supplierId: supplier.id,
      method: req.query.method || 'all',
      range: req.query.range || 'all',
      customStartDate: req.query.startDate || '',
      customEndDate: req.query.endDate || '',
      search: req.query.search || ''
    });
    res.json({ success: true, supplier, ...result });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.post('/api/suppliers/:id/debit', authenticateToken, requireRole(...PURCHASE_READ_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const amount = Number(req.body.amount);
    if (!amount || amount <= 0) {
      return res.status(400).json({ success: false, message: 'Valid positive adjustment amount is required' });
    }
    const supplier = await Supplier.findOne({ _id: req.params.id, userId: storeUserId });
    if (!supplier) {
      return res.status(404).json({ success: false, message: 'Supplier not found' });
    }
    const entryDate = parseDateOrNow(req.body.date);
    const entry = await SupplierLedgerEntry.create({
      userId: storeUserId,
      supplierId: supplier.id,
      date: entryDate,
      type: 'DEBIT',
      entryKind: 'ADJUSTMENT',
      amount,
      referenceNumber: req.body.referenceNumber || '',
      note: req.body.note || 'Payable Rebate / Discount Adjustment'
    });
    const updatedSupplier = await recalculateSupplierBalance(supplier.id, storeUserId);
    res.status(201).json({ success: true, supplier: updatedSupplier, entry });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.post('/api/suppliers/:id/payment', authenticateToken, requireRole(...PURCHASE_READ_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const supplier = await Supplier.findOne({ _id: req.params.id, userId: storeUserId });
    if (!supplier) {
      return res.status(404).json({ success: false, message: 'Supplier not found' });
    }
    const result = await recordPurchasePaymentForUser({
      targetUserId: storeUserId,
      supplierId: supplier.id,
      purchaseId: req.body.purchaseId || '',
      amount: req.body.amount,
      method: req.body.method || req.body.paymentMode || 'Cash',
      paymentAccountId: req.body.paymentAccountId || req.body.accountId || '',
      paymentAccountName: req.body.paymentAccountName || req.body.accountName || '',
      date: req.body.date,
      utr: req.body.utr || '',
      reference: req.body.reference || '',
      note: req.body.note || '',
      allocationMode: req.body.allocationMode || 'fifo'
    });
    res.status(201).json({
      success: true,
      ...result,
      message: `Payment ${result.payment.paymentNumber} of ₹${result.payment.amount} recorded.`
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.post('/api/suppliers/:id/credit', authenticateToken, requireRole(...PURCHASE_READ_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const amount = Number(req.body.amount);
    if (!amount || amount <= 0) {
      return res.status(400).json({ success: false, message: 'Valid positive payable amount is required' });
    }
    const supplier = await Supplier.findOne({ _id: req.params.id, userId: storeUserId });
    if (!supplier) {
      return res.status(404).json({ success: false, message: 'Supplier not found' });
    }
    const entryDate = parseDateOrNow(req.body.date);
    const resolvedAcc = await resolveKhataPaymentAccountForUser({
      userId: storeUserId,
      paymentMode: req.body.method || req.body.paymentMethod || req.body.paymentMode || 'Cash',
      paymentAccountId: req.body.paymentAccountId || req.body.accountId || '',
      paymentAccountName: req.body.paymentAccountName || req.body.accountName || ''
    });
    const entry = await SupplierLedgerEntry.create({
      userId: storeUserId,
      supplierId: supplier.id,
      date: entryDate,
      type: 'CREDIT',
      entryKind: 'ADJUSTMENT',
      amount,
      referenceNumber: req.body.referenceNumber || '',
      paymentMethod: resolvedAcc.paymentMode,
      accountId: resolvedAcc.accountId,
      accountName: resolvedAcc.accountName,
      note: req.body.note || 'Payable Added (Supplier Credit)'
    });
    const updatedSupplier = await recalculateSupplierBalance(supplier.id, storeUserId);
    res.status(201).json({ success: true, supplier: updatedSupplier, entry });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.put('/api/suppliers/:supplierId/ledger/:entryId', authenticateToken, requireRole(...PURCHASE_READ_ROLES), validateObjectIdParam('supplierId', 'entryId'), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const { supplierId, entryId } = req.params;
    const entry = await SupplierLedgerEntry.findOne({ _id: entryId, userId: storeUserId, supplierId });
    if (!entry) {
      return res.status(404).json({ success: false, message: 'Ledger entry not found' });
    }
    if (entry.entryKind === 'PURCHASE' || entry.entryKind === 'RETURN') {
      return res.status(400).json({
        success: false,
        message: `Cannot edit ${entry.entryKind.toLowerCase()} entry (${entry.referenceNumber || ''}) directly from ledger. Edit it from Purchase Invoices or Purchase Return.`
      });
    }

    if (entry.entryKind === 'PAYMENT' && entry.referenceNumber) {
      const payment = await PurchasePayment.findOne({
        userId: storeUserId,
        paymentNumber: entry.referenceNumber
      });
      if (payment) {
        const result = await updatePurchasePaymentForUser({ payment, body: req.body });
        const syncedEntry = await SupplierLedgerEntry.findOne({
          userId: storeUserId,
          supplierId: result.payment.supplierId,
          referenceNumber: result.payment.paymentNumber
        });
        return res.json({
          success: true,
          ...result,
          entry: syncedEntry || entry,
          message: `Payment ${result.payment.paymentNumber} updated.`
        });
      }
    }

    const amt = req.body.amount !== undefined ? Number(req.body.amount) : Number(entry.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      return res.status(400).json({ success: false, message: 'Valid positive adjustment amount is required' });
    }
    entry.amount = Math.round(amt * 100) / 100;
    if (req.body.date !== undefined) entry.date = parseDateOrNow(req.body.date);
    if (req.body.note !== undefined) entry.note = String(req.body.note || '').trim();
    if (req.body.paymentMethod !== undefined || req.body.method !== undefined) {
      entry.paymentMethod = String(req.body.paymentMethod ?? req.body.method ?? '').trim();
    }
    if (
      req.body.paymentAccountId !== undefined ||
      req.body.accountId !== undefined ||
      req.body.paymentAccountName !== undefined ||
      req.body.accountName !== undefined
    ) {
      const resolvedAcc = await resolveKhataPaymentAccountForUser({
        userId: storeUserId,
        paymentMode: entry.paymentMethod || 'Cash',
        paymentAccountId: req.body.paymentAccountId || req.body.accountId || '',
        paymentAccountName: req.body.paymentAccountName || req.body.accountName || ''
      });
      entry.paymentMethod = resolvedAcc.paymentMode;
      entry.accountId = resolvedAcc.accountId;
      entry.accountName = resolvedAcc.accountName;
    }
    if (req.body.utr !== undefined) entry.utr = String(req.body.utr || '').trim();
    if (req.body.type === 'CREDIT' || req.body.type === 'DEBIT') {
      entry.type = req.body.type;
    }
    await entry.save();
    const supplier = await recalculateSupplierBalance(supplierId, storeUserId);
    res.json({ success: true, supplier, entry, message: 'Ledger entry updated' });
  } catch (err) {
    return sendPurchaseError(res, err, 'Unable to update ledger entry.');
  }
});

app.delete('/api/suppliers/:supplierId/ledger/:entryId', authenticateToken, requireRole(...PURCHASE_READ_ROLES), validateObjectIdParam('supplierId', 'entryId'), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const { supplierId, entryId } = req.params;
    const entry = await SupplierLedgerEntry.findOne({ _id: entryId, userId: storeUserId, supplierId });
    if (!entry) {
      return res.status(404).json({ success: false, message: 'Ledger entry not found' });
    }
    if (entry.entryKind === 'PURCHASE' || entry.entryKind === 'RETURN') {
      return res.status(400).json({
        success: false,
        message: `Cannot delete ${entry.entryKind.toLowerCase()} entry (${entry.referenceNumber || ''}) directly from ledger. Delete it from Purchase Invoices or Purchase Return.`
      });
    }
    if (entry.entryKind === 'PAYMENT' && entry.referenceNumber) {
      const payment = await PurchasePayment.findOne({
        userId: storeUserId,
        paymentNumber: entry.referenceNumber
      });
      if (payment) {
        const { supplier } = await deletePurchasePaymentForUser({ payment });
        return res.json({
          success: true,
          supplier,
          reversedPaymentNumber: payment.paymentNumber,
          message: `Purchase Payment ${payment.paymentNumber} reversed and removed`
        });
      }
    }
    await SupplierLedgerEntry.deleteOne({ _id: entry._id });
    const supplier = await recalculateSupplierBalance(supplierId, storeUserId);
    res.json({ success: true, supplier, message: 'Ledger entry removed' });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Purchase Entries & Purchase Invoices
app.get('/api/purchases', authenticateToken, requireRole(...PURCHASE_READ_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const query = { userId: storeUserId };
    if (req.query.status) query.status = String(req.query.status);
    if (req.query.supplierId) query['supplier.id'] = String(req.query.supplierId);
    const purchases = await Purchase.find(query).sort({ date: -1, createdAt: -1 });
    res.json({ success: true, count: purchases.length, purchases });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.get('/api/purchases/aging', authenticateToken, requireRole(...PURCHASE_READ_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const purchases = await Purchase.find({ userId: storeUserId });
    const summary = computePurchaseAgingSummary(purchases);
    res.json({ success: true, summary });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.get('/api/purchases/:id', authenticateToken, requireRole(...PURCHASE_READ_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const query = mongoose.Types.ObjectId.isValid(req.params.id)
      ? { _id: req.params.id, userId: storeUserId }
      : { purchaseNumber: req.params.id, userId: storeUserId };
    const purchase = await Purchase.findOne(query);
    if (!purchase) {
      return res.status(404).json({ success: false, message: 'Purchase invoice not found' });
    }
    res.json({ success: true, purchase });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

function sendPurchaseError(res, err, fallbackMessage = 'Invalid purchase request.') {
  if (
    !err ||
    err.name === 'CastError' ||
    err.name === 'ValidationError' ||
    String(err.name || '').startsWith('Mongo') ||
    err instanceof TypeError ||
    err instanceof ReferenceError ||
    err instanceof SyntaxError
  ) {
    return sendSafeError(res, err, 400, fallbackMessage);
  }
  return res.status(400).json({ success: false, message: err.message || fallbackMessage });
}

app.post('/api/purchases', authenticateToken, requireRole(...PURCHASE_ENTRY_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const purchase = await createPurchaseForUser({ targetUserId: storeUserId, body: req.body });
    res.status(201).json({ success: true, purchase });
  } catch (err) {
    return sendPurchaseError(res, err, 'Unable to create purchase entry.');
  }
});

app.put('/api/purchases/:id', authenticateToken, requireRole(...PURCHASE_ENTRY_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const query = mongoose.Types.ObjectId.isValid(req.params.id)
      ? { _id: req.params.id, userId: storeUserId }
      : { purchaseNumber: req.params.id, userId: storeUserId };
    const existingPurchase = await Purchase.findOne(query);
    if (!existingPurchase) {
      return res.status(404).json({ success: false, message: 'Purchase invoice not found' });
    }
    const purchase = await updatePurchaseForUser({ existingPurchase, body: req.body });
    res.json({ success: true, purchase, message: 'Purchase updated successfully' });
  } catch (err) {
    return sendPurchaseError(res, err, 'Unable to update purchase entry.');
  }
});

app.post('/api/purchases/:id/convert', authenticateToken, requireRole(...PURCHASE_ENTRY_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const existingPurchase = await Purchase.findOne({ _id: req.params.id, userId: storeUserId });
    if (!existingPurchase) {
      return res.status(404).json({ success: false, message: 'Purchase draft not found' });
    }
    const purchase = await updatePurchaseForUser({
      existingPurchase,
      body: { ...req.body, status: 'COMPLETED' }
    });
    res.json({ success: true, purchase, message: `Draft converted to Purchase Invoice ${purchase.purchaseNumber}` });
  } catch (err) {
    return sendPurchaseError(res, err, 'Unable to convert purchase draft.');
  }
});

app.post('/api/purchases/:id/payment', authenticateToken, requireRole(...PURCHASE_READ_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const result = await recordPurchasePaymentForUser({
      targetUserId: storeUserId,
      purchaseId: req.params.id,
      amount: req.body.amount,
      method: req.body.method || 'Cash',
      paymentAccountId: req.body.paymentAccountId || req.body.accountId || '',
      paymentAccountName: req.body.paymentAccountName || req.body.accountName || '',
      date: req.body.date,
      utr: req.body.utr || '',
      reference: req.body.reference || '',
      note: req.body.note || '',
      allocationMode: 'specific'
    });
    res.status(201).json({
      success: true,
      ...result,
      message: `Payment ${result.payment.paymentNumber} of ₹${result.payment.amount} recorded.`
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.delete('/api/purchases/:id', authenticateToken, requireRole(...PURCHASE_ENTRY_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const query = mongoose.Types.ObjectId.isValid(req.params.id)
      ? { _id: req.params.id, userId: storeUserId }
      : { purchaseNumber: req.params.id, userId: storeUserId };
    const purchase = await Purchase.findOne(query);
    if (!purchase) {
      return res.status(404).json({ success: false, message: 'Purchase invoice not found' });
    }
    await deletePurchaseForUser({ purchase });
    await deleteAttachmentsForParent({
      userId: storeUserId,
      parentType: 'PURCHASE',
      parentId: String(purchase._id)
    });
    res.json({ success: true, message: `Purchase ${purchase.purchaseNumber} deleted` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Purchase Returns (Debit Notes)
app.get('/api/purchase-returns', authenticateToken, requireRole(...PURCHASE_READ_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const returns = await PurchaseReturn.find({ userId: storeUserId }).sort({ date: -1, createdAt: -1 });
    res.json({ success: true, count: returns.length, returns });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.post('/api/purchase-returns', authenticateToken, requireRole(...PURCHASE_READ_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const purchaseReturn = await createPurchaseReturnForUser({ targetUserId: storeUserId, body: req.body });
    res.status(201).json({ success: true, purchaseReturn });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.delete('/api/purchase-returns/:id', authenticateToken, requireRole(...PURCHASE_READ_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const ret = await PurchaseReturn.findOne({ _id: req.params.id, userId: storeUserId });
    if (!ret) {
      return res.status(404).json({ success: false, message: 'Purchase return not found' });
    }
    await deletePurchaseReturnForUser({ purchaseReturn: ret });
    res.json({ success: true, message: `Purchase Return ${ret.returnNumber} deleted` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Purchase Payments Register
app.get('/api/purchase-payments', authenticateToken, requireRole(...PURCHASE_READ_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const payments = await PurchasePayment.find({ userId: storeUserId }).sort({ date: -1, createdAt: -1 });
    res.json({ success: true, count: payments.length, payments });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.post('/api/purchase-payments', authenticateToken, requireRole(...PURCHASE_READ_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const result = await recordPurchasePaymentForUser({
      targetUserId: storeUserId,
      supplierId: req.body.supplierId || 'walk-in',
      purchaseId: req.body.purchaseId || '',
      amount: req.body.amount,
      method: req.body.method || 'Cash',
      paymentAccountId: req.body.paymentAccountId || req.body.accountId || '',
      paymentAccountName: req.body.paymentAccountName || req.body.accountName || '',
      date: req.body.date,
      utr: req.body.utr || '',
      reference: req.body.reference || '',
      note: req.body.note || '',
      allocationMode: req.body.allocationMode || (req.body.purchaseId ? 'specific' : 'fifo')
    });
    res.status(201).json({
      success: true,
      ...result,
      message: `Payment ${result.payment.paymentNumber} of ₹${result.payment.amount} recorded.`
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.put('/api/purchase-payments/:id', authenticateToken, requireRole(...PURCHASE_READ_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const payment = await PurchasePayment.findOne({ _id: req.params.id, userId: storeUserId });
    if (!payment) {
      return res.status(404).json({ success: false, message: 'Purchase payment not found' });
    }
    const result = await updatePurchasePaymentForUser({ payment, body: req.body });
    res.json({
      success: true,
      ...result,
      message: `Payment ${result.payment.paymentNumber} of ₹${result.payment.amount} updated.`
    });
  } catch (err) {
    return sendPurchaseError(res, err, 'Unable to update purchase payment.');
  }
});

app.delete('/api/purchase-payments/:id', authenticateToken, requireRole(...PURCHASE_READ_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const payment = await PurchasePayment.findOne({ _id: req.params.id, userId: storeUserId });
    if (!payment) {
      return res.status(404).json({ success: false, message: 'Purchase payment not found' });
    }
    const { supplier } = await deletePurchasePaymentForUser({ payment });
    res.json({ success: true, supplier, message: `Purchase Payment ${payment.paymentNumber} deleted` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Purchase History & ITC Report
app.get('/api/reports/purchases', authenticateToken, requireRole(...PURCHASE_READ_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const [purchases, purchaseReturns, purchasePayments, suppliers, products, settings] = await Promise.all([
      Purchase.find({ userId: storeUserId }).sort({ date: -1 }),
      PurchaseReturn.find({ userId: storeUserId }).sort({ date: -1 }),
      PurchasePayment.find({ userId: storeUserId }).sort({ date: -1 }),
      Supplier.find({ userId: storeUserId }),
      Product.find({ userId: storeUserId }),
      Settings.findOne({ userId: storeUserId })
    ]);

    const report = computePurchaseHistoryReport({
      purchases,
      purchaseReturns,
      purchasePayments,
      suppliers,
      products,
      settings: settings || {},
      range: req.query.range || 'all',
      customStartDate: req.query.startDate || '',
      customEndDate: req.query.endDate || ''
    });

    res.json({ success: true, ...report });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// ============================================================
// --- 8. EXPENSE MANAGEMENT (CATEGORIES, EXPENSES, RECURRING, REPORTS) ---
// ============================================================

const EXPENSE_ROLES = ['superAdmin', 'admin', 'manager', 'accountant'];

// Expense Categories
app.get('/api/expense-categories', authenticateToken, requireRole(...EXPENSE_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const categories = await ensureDefaultExpenseCategoriesForUser(storeUserId);
    res.json({ success: true, categories });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.post('/api/expense-categories', authenticateToken, requireRole(...EXPENSE_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const name = String(req.body.name || '').trim();
    if (!name) {
      return res.status(400).json({ success: false, message: 'Category name is required' });
    }
    const existing = await ExpenseCategory.findOne({
      userId: storeUserId,
      name: { $regex: `^${escapeRegex(name)}$`, $options: 'i' }
    });
    if (existing) {
      return res.status(400).json({ success: false, message: `Category "${existing.name}" already exists` });
    }
    const category = await ExpenseCategory.create({
      userId: storeUserId,
      name,
      color: String(req.body.color || '#4f46e5').trim(),
      icon: String(req.body.icon || 'Receipt').trim(),
      description: String(req.body.description || '').trim(),
      monthlyBudget: Math.max(0, Number(req.body.monthlyBudget) || 0),
      isTaxDeductible: req.body.isTaxDeductible !== false,
      status: req.body.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      isDefault: false
    });
    res.status(201).json({ success: true, category });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.put('/api/expense-categories/:id', authenticateToken, requireRole(...EXPENSE_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const category = await ExpenseCategory.findOne({ _id: req.params.id, userId: storeUserId });
    if (!category) {
      return res.status(404).json({ success: false, message: 'Expense category not found' });
    }
    const prevName = category.name;
    if (req.body.name !== undefined && String(req.body.name).trim()) {
      category.name = String(req.body.name).trim();
    }
    if (req.body.color !== undefined) category.color = String(req.body.color || '#4f46e5').trim();
    if (req.body.icon !== undefined) category.icon = String(req.body.icon || 'Receipt').trim();
    if (req.body.description !== undefined) category.description = String(req.body.description).trim();
    if (req.body.monthlyBudget !== undefined) category.monthlyBudget = Math.max(0, Number(req.body.monthlyBudget) || 0);
    if (req.body.isTaxDeductible !== undefined) category.isTaxDeductible = Boolean(req.body.isTaxDeductible);
    if (req.body.status !== undefined) category.status = req.body.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';

    await category.save();
    if (category.name !== prevName) {
      await Promise.all([
        Expense.updateMany({ userId: storeUserId, categoryId: category.id }, { $set: { categoryName: category.name } }),
        RecurringExpense.updateMany({ userId: storeUserId, categoryId: category.id }, { $set: { categoryName: category.name } })
      ]);
    }
    res.json({ success: true, category });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.delete('/api/expense-categories/:id', authenticateToken, requireRole(...EXPENSE_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const deleted = await ExpenseCategory.findOneAndDelete({ _id: req.params.id, userId: storeUserId });
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Expense category not found' });
    }
    res.json({ success: true, message: `Category "${deleted.name}" removed` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Expenses CRUD
app.get('/api/expenses', authenticateToken, requireRole(...EXPENSE_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const expenses = await Expense.find({ userId: storeUserId }, '-receiptUrl').sort({ date: -1, createdAt: -1 });
    res.json({ success: true, expenses });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.post('/api/expenses', authenticateToken, requireRole(...EXPENSE_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const expense = await createExpenseForUser({
      targetUserId: storeUserId,
      data: req.body,
      createdByName: req.user?.name || req.user?.username || ''
    });
    res.status(201).json({
      success: true,
      expense: isS3Configured() ? await resolveExpenseMediaUrls(expense) : expense
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.put('/api/expenses/:id', authenticateToken, requireRole(...EXPENSE_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const expense = await Expense.findOne({ _id: req.params.id, userId: storeUserId });
    if (!expense) {
      return res.status(404).json({ success: false, message: 'Expense not found' });
    }
    const updated = await updateExpenseForUser({
      expense,
      targetUserId: storeUserId,
      data: req.body
    });
    res.json({
      success: true,
      expense: isS3Configured() ? await resolveExpenseMediaUrls(updated) : updated
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.delete('/api/expenses/:id', authenticateToken, requireRole(...EXPENSE_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const deleted = await Expense.findOneAndDelete({ _id: req.params.id, userId: storeUserId });
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Expense not found' });
    }
    await deleteAttachmentsForParent({
      userId: storeUserId,
      parentType: 'EXPENSE',
      parentId: String(deleted._id)
    });
    if (isS3Configured() && deleted.receiptUrl) {
      const receiptKey = extractS3KeyFromRef(deleted.receiptUrl);
      if (receiptKey) await deleteS3Object(receiptKey);
    }
    res.json({ success: true, message: `Expense ${deleted.expenseNumber} deleted` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Bill Attachments (purchases & expenses)
const ATTACHMENT_ROLES = [...new Set([...PURCHASE_READ_ROLES, ...EXPENSE_ROLES])];

function stripAttachmentPayload(attachment) {
  const obj = attachment?.toJSON ? attachment.toJSON() : { ...attachment };
  delete obj.dataUrl;
  delete obj.s3Key;
  return obj;
}

app.get('/api/attachments', authenticateToken, requireRole(...ATTACHMENT_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const parentType = sanitizeParentType(req.query.parentType);
    const parentId = sanitizeParentId(req.query.parentId);
    await assertAttachmentParent({ userId: storeUserId, parentType, parentId });
    const attachments = await listAttachmentsForParent({
      userId: storeUserId,
      parentType,
      parentId
    });
    res.json({
      success: true,
      count: attachments.length,
      attachments: attachments.map(stripAttachmentPayload)
    });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

app.get('/api/attachments/:id', authenticateToken, requireRole(...ATTACHMENT_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const attachment = await getAttachmentForUser({ id: req.params.id, userId: storeUserId });
    if (!attachment) {
      return res.status(404).json({ success: false, message: 'Attachment not found' });
    }
    res.json({ success: true, attachment: await resolveAttachmentAccessPayload(attachment) });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.post('/api/attachments', authenticateToken, requireRole(...ATTACHMENT_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const attachment = await addAttachmentForUser({ userId: storeUserId, data: req.body });
    res.status(201).json({ success: true, attachment: stripAttachmentPayload(attachment) });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

app.delete('/api/attachments/:id', authenticateToken, requireRole(...ATTACHMENT_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const attachment = await getAttachmentForUser({ id: req.params.id, userId: storeUserId });
    if (!attachment) {
      return res.status(404).json({ success: false, message: 'Attachment not found' });
    }
    const result = await deleteAttachmentForUser({ attachment, userId: storeUserId });
    res.json({ success: true, ...result, message: 'Attachment deleted' });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Recurring Expenses CRUD + Manual/Auto Runner
app.get('/api/recurring-expenses', authenticateToken, requireRole(...EXPENSE_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const recurringExpenses = await RecurringExpense.find({ userId: storeUserId }).sort({ nextRunDate: 1, createdAt: -1 });
    res.json({ success: true, recurringExpenses });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.post('/api/recurring-expenses', authenticateToken, requireRole(...EXPENSE_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const templateName = String(req.body.templateName || req.body.title || '').trim();
    const title = String(req.body.title || req.body.templateName || '').trim();
    if (!templateName || !title) {
      return res.status(400).json({ success: false, message: 'Template name and expense title are required' });
    }
    const breakdown = computeExpenseBreakdown({
      amount: req.body.amount,
      gstRate: req.body.gstRate,
      isTaxInclusive: req.body.isTaxInclusive
    });
    if (breakdown.totalAmount <= 0) {
      return res.status(400).json({ success: false, message: 'Recurring expense amount must be greater than 0' });
    }
    const schedule = await RecurringExpense.create({
      userId: storeUserId,
      templateName,
      title,
      categoryId: String(req.body.categoryId || '').trim(),
      categoryName: String(req.body.categoryName || 'General').trim(),
      vendorName: String(req.body.vendorName || '').trim(),
      supplierId: String(req.body.supplierId || '').trim(),
      amount: Number(req.body.amount) || breakdown.totalAmount,
      baseAmount: breakdown.baseAmount,
      gstRate: breakdown.gstRate,
      gstAmount: breakdown.gstAmount,
      isTaxInclusive: breakdown.isTaxInclusive,
      totalAmount: breakdown.totalAmount,
      paymentMode: req.body.paymentMode || 'Bank Transfer',
      autoMarkPaid: req.body.autoMarkPaid !== false,
      frequency: req.body.frequency || 'monthly',
      intervalCount: Math.max(1, Number(req.body.intervalCount) || 1),
      startDate: req.body.startDate ? new Date(`${String(req.body.startDate).slice(0, 10)}T09:00:00`) : new Date(),
      nextRunDate: req.body.nextRunDate
        ? new Date(`${String(req.body.nextRunDate).slice(0, 10)}T09:00:00`)
        : req.body.startDate
        ? new Date(`${String(req.body.startDate).slice(0, 10)}T09:00:00`)
        : new Date(),
      endDate: req.body.endDate ? new Date(`${String(req.body.endDate).slice(0, 10)}T23:59:59`) : undefined,
      maxOccurrences: req.body.maxOccurrences ? Number(req.body.maxOccurrences) : undefined,
      status: ['ACTIVE', 'PAUSED', 'COMPLETED'].includes(req.body.status) ? req.body.status : 'ACTIVE',
      notes: String(req.body.notes || '').trim()
    });
    res.status(201).json({ success: true, schedule });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.put('/api/recurring-expenses/:id', authenticateToken, requireRole(...EXPENSE_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const schedule = await RecurringExpense.findOne({ _id: req.params.id, userId: storeUserId });
    if (!schedule) {
      return res.status(404).json({ success: false, message: 'Recurring expense schedule not found' });
    }
    if (req.body.templateName !== undefined && String(req.body.templateName).trim()) {
      schedule.templateName = String(req.body.templateName).trim();
    }
    if (req.body.title !== undefined && String(req.body.title).trim()) {
      schedule.title = String(req.body.title).trim();
    }
    if (req.body.categoryId !== undefined) schedule.categoryId = String(req.body.categoryId || '').trim();
    if (req.body.categoryName !== undefined) schedule.categoryName = String(req.body.categoryName || 'General').trim();
    if (req.body.vendorName !== undefined) schedule.vendorName = String(req.body.vendorName || '').trim();
    if (req.body.supplierId !== undefined) schedule.supplierId = String(req.body.supplierId || '').trim();
    if (req.body.paymentMode !== undefined) schedule.paymentMode = req.body.paymentMode || 'Bank Transfer';
    if (req.body.autoMarkPaid !== undefined) schedule.autoMarkPaid = Boolean(req.body.autoMarkPaid);
    if (req.body.frequency !== undefined) schedule.frequency = req.body.frequency;
    if (req.body.intervalCount !== undefined) schedule.intervalCount = Math.max(1, Number(req.body.intervalCount) || 1);
    if (req.body.nextRunDate) schedule.nextRunDate = new Date(`${String(req.body.nextRunDate).slice(0, 10)}T09:00:00`);
    if (req.body.endDate !== undefined) {
      schedule.endDate = req.body.endDate ? new Date(`${String(req.body.endDate).slice(0, 10)}T23:59:59`) : undefined;
    }
    if (req.body.maxOccurrences !== undefined) {
      schedule.maxOccurrences = req.body.maxOccurrences ? Number(req.body.maxOccurrences) : undefined;
    }
    if (req.body.status && ['ACTIVE', 'PAUSED', 'COMPLETED'].includes(req.body.status)) {
      schedule.status = req.body.status;
    }
    if (req.body.notes !== undefined) schedule.notes = String(req.body.notes || '').trim();

    if (req.body.amount !== undefined || req.body.gstRate !== undefined || req.body.isTaxInclusive !== undefined) {
      const breakdown = computeExpenseBreakdown({
        amount: req.body.amount !== undefined ? req.body.amount : schedule.amount,
        gstRate: req.body.gstRate !== undefined ? req.body.gstRate : schedule.gstRate,
        isTaxInclusive: req.body.isTaxInclusive !== undefined ? req.body.isTaxInclusive : schedule.isTaxInclusive
      });
      if (breakdown.totalAmount <= 0) {
        return res.status(400).json({ success: false, message: 'Amount must be greater than 0' });
      }
      schedule.amount = Number(req.body.amount !== undefined ? req.body.amount : schedule.amount) || breakdown.totalAmount;
      schedule.baseAmount = breakdown.baseAmount;
      schedule.gstRate = breakdown.gstRate;
      schedule.gstAmount = breakdown.gstAmount;
      schedule.isTaxInclusive = breakdown.isTaxInclusive;
      schedule.totalAmount = breakdown.totalAmount;
    }

    await schedule.save();
    res.json({ success: true, schedule });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.delete('/api/recurring-expenses/:id', authenticateToken, requireRole(...EXPENSE_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const deleted = await RecurringExpense.findOneAndDelete({ _id: req.params.id, userId: storeUserId });
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Recurring expense schedule not found' });
    }
    res.json({ success: true, message: 'Recurring expense schedule deleted' });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.post('/api/recurring-expenses/run-due', authenticateToken, requireRole(...EXPENSE_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const result = await runDueRecurringExpensesForUser({ userId: storeUserId });
    res.json({ success: true, ...result });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.post('/api/recurring-expenses/:id/generate', authenticateToken, requireRole(...EXPENSE_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const schedule = await RecurringExpense.findOne({ _id: req.params.id, userId: storeUserId });
    if (!schedule) {
      return res.status(404).json({ success: false, message: 'Recurring expense schedule not found' });
    }
    const { expense, recurring } = await generateExpenseFromRecurring({
      recurring: schedule,
      targetUserId: storeUserId,
      advanceSchedule: req.body?.advanceSchedule !== false,
      createdByName: req.user?.name || req.user?.username || 'Manual Trigger'
    });
    res.status(201).json({
      success: true,
      expense,
      schedule: recurring,
      message: `Generated Expense ${expense.expenseNumber}`
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Expense Analytics & Daily/Monthly Reports
app.get('/api/reports/expenses', authenticateToken, requireRole(...EXPENSE_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const [expenses, categories, recurringExpenses] = await Promise.all([
      Expense.find({ userId: storeUserId }, '-receiptUrl').sort({ date: -1 }),
      ExpenseCategory.find({ userId: storeUserId }).sort({ name: 1 }),
      RecurringExpense.find({ userId: storeUserId })
    ]);
    const report = computeExpenseReport({
      expenses: expenses.map((e) => e.toJSON()),
      categories: categories.map((c) => c.toJSON()),
      recurringExpenses: recurringExpenses.map((r) => r.toJSON()),
      range: req.query.range || 'this_month',
      customStartDate: req.query.startDate || '',
      customEndDate: req.query.endDate || '',
      categoryFilter: req.query.category || 'all',
      paymentMode: req.query.paymentMode || 'all',
      paymentStatus: req.query.paymentStatus || 'all',
      search: req.query.search || ''
    });
    const categorySummary = computeExpenseCategorySummary({
      expenses: expenses.map((e) => e.toJSON()),
      categories: categories.map((c) => c.toJSON())
    });
    const dailySummary = computeDailyMonthlyExpenses({
      expenses: expenses.map((e) => e.toJSON()),
      mode: req.query.periodMode === 'monthly' ? 'monthly' : 'daily',
      monthKey: req.query.monthKey || '',
      year: req.query.year || ''
    });
    res.json({ success: true, ...report, categorySummary, dailySummary });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// ============================================================
// --- 9. CASH & BANK MANAGEMENT (ACCOUNTS, CONTRA TRANSFERS, BOOKS, DAILY CLOSING) ---
// ============================================================

const CASH_BANK_ROLES = ['superAdmin', 'admin', 'manager', 'accountant'];

// Lightweight default company bank detail for A4 invoice printing (all store billing roles, no balance exposure)
app.get('/api/billing/default-bank', authenticateToken, requireRole(...ALL_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const bankAccounts = await FinancialAccount.find({
      userId: storeUserId,
      accountType: 'BANK',
      status: { $ne: 'INACTIVE' }
    })
      .sort({ isDefault: -1, createdAt: 1 })
      .lean();
    res.json({ success: true, bankDetail: resolveDefaultBankAccount(bankAccounts) });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Financial Accounts (Cash Counter, Bank Accounts, UPI Accounts)
app.get('/api/financial-accounts', authenticateToken, requireRole(...CASH_BANK_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const snapshot = await syncStoredAccountBalances(storeUserId);
    res.json({
      success: true,
      accounts: snapshot.accounts,
      summary: snapshot.balances.summary
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.post('/api/financial-accounts', authenticateToken, requireRole(...CASH_BANK_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const accountType = ['CASH', 'BANK', 'UPI'].includes(req.body.accountType)
      ? req.body.accountType
      : 'BANK';
    const name = String(req.body.name || req.body.bankName || req.body.upiId || '').trim();
    if (!name) {
      return res.status(400).json({ success: false, message: 'Account name is required' });
    }
    const status = req.body.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
    let isDefault = Boolean(req.body.isDefault);
    if (accountType === 'BANK' && status !== 'INACTIVE' && req.body.isDefault === undefined) {
      const existingDefaultBank = await FinancialAccount.findOne({
        userId: storeUserId,
        accountType: 'BANK',
        isDefault: true,
        status: { $ne: 'INACTIVE' }
      });
      if (!existingDefaultBank) {
        isDefault = true;
      }
    }
    if (isDefault) {
      await FinancialAccount.updateMany({ userId: storeUserId, accountType }, { $set: { isDefault: false } });
    }
    const openingBalance = Number(req.body.openingBalance) || 0;
    const account = await FinancialAccount.create({
      userId: storeUserId,
      accountType,
      name,
      bankName: String(req.body.bankName || '').trim(),
      accountNumber: String(req.body.accountNumber || '').trim(),
      ifscCode: String(req.body.ifscCode || '').trim().toUpperCase(),
      branchName: String(req.body.branchName || '').trim(),
      bankAccountType: req.body.bankAccountType || (accountType === 'BANK' ? 'CURRENT' : ''),
      upiId: String(req.body.upiId || '').trim(),
      upiProvider: String(req.body.upiProvider || '').trim(),
      linkedBankAccountId: String(req.body.linkedBankAccountId || '').trim(),
      openingBalance,
      currentBalance: openingBalance,
      isDefault,
      status,
      notes: String(req.body.notes || '').trim()
    });
    const snapshot = await syncStoredAccountBalances(storeUserId);
    const hydrated = snapshot.accounts.find((a) => String(a.id) === String(account.id)) || account;
    res.status(201).json({ success: true, account: hydrated });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.put('/api/financial-accounts/:id', authenticateToken, requireRole(...CASH_BANK_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const account = await FinancialAccount.findOne({ _id: req.params.id, userId: storeUserId });
    if (!account) {
      return res.status(404).json({ success: false, message: 'Financial account not found' });
    }
    if (req.body.isDefault) {
      await FinancialAccount.updateMany(
        { userId: storeUserId, accountType: account.accountType },
        { $set: { isDefault: false } }
      );
      account.isDefault = true;
    } else if (req.body.isDefault === false) {
      account.isDefault = false;
    }
    if (req.body.name !== undefined && String(req.body.name).trim()) account.name = String(req.body.name).trim();
    if (req.body.bankName !== undefined) account.bankName = String(req.body.bankName).trim();
    if (req.body.accountNumber !== undefined) account.accountNumber = String(req.body.accountNumber).trim();
    if (req.body.ifscCode !== undefined) account.ifscCode = String(req.body.ifscCode).trim().toUpperCase();
    if (req.body.branchName !== undefined) account.branchName = String(req.body.branchName).trim();
    if (req.body.bankAccountType !== undefined) account.bankAccountType = req.body.bankAccountType;
    if (req.body.upiId !== undefined) account.upiId = String(req.body.upiId).trim();
    if (req.body.upiProvider !== undefined) account.upiProvider = String(req.body.upiProvider).trim();
    if (req.body.linkedBankAccountId !== undefined) account.linkedBankAccountId = String(req.body.linkedBankAccountId).trim();
    if (req.body.openingBalance !== undefined && !Number.isNaN(Number(req.body.openingBalance))) {
      account.openingBalance = Number(req.body.openingBalance) || 0;
    }
    if (req.body.status !== undefined) account.status = req.body.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
    if (req.body.notes !== undefined) account.notes = String(req.body.notes).trim();

    await account.save();
    const snapshot = await syncStoredAccountBalances(storeUserId);
    const hydrated = snapshot.accounts.find((a) => String(a.id) === String(account.id)) || account;
    res.json({ success: true, account: hydrated });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.delete('/api/financial-accounts/:id', authenticateToken, requireRole(...CASH_BANK_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const deleted = await FinancialAccount.findOneAndDelete({ _id: req.params.id, userId: storeUserId });
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Account not found' });
    }
    if (deleted.accountType === 'BANK' && deleted.isDefault) {
      const nextBank = await FinancialAccount.findOne({
        userId: storeUserId,
        accountType: 'BANK',
        status: { $ne: 'INACTIVE' }
      }).sort({ createdAt: 1 });
      if (nextBank && !nextBank.isDefault) {
        nextBank.isDefault = true;
        await nextBank.save();
      }
    }
    await ensureDefaultAccountsForUser(storeUserId);
    res.json({ success: true, message: `Account "${deleted.name}" removed` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Cash In/Out & Bank Deposits / Withdrawals / Contra Transfers
app.get('/api/cash-bank-transactions', authenticateToken, requireRole(...CASH_BANK_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const [, cashBankTxns] = await Promise.all([
      ensureDefaultAccountsForUser(storeUserId),
      CashBankTransaction.find({ userId: storeUserId }).sort({ date: -1, createdAt: -1 })
    ]);
    res.json({ success: true, transactions: cashBankTxns });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.post('/api/cash-bank-transactions', authenticateToken, requireRole(...CASH_BANK_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const tx = await createCashBankTransactionForUser({
      targetUserId: storeUserId,
      data: req.body,
      createdByName: req.user?.name || req.user?.username || ''
    });
    res.status(201).json({ success: true, transaction: tx });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.put('/api/cash-bank-transactions/:id', authenticateToken, requireRole(...CASH_BANK_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const tx = await CashBankTransaction.findOne({ _id: req.params.id, userId: storeUserId });
    if (!tx) {
      return res.status(404).json({ success: false, message: 'Transaction not found' });
    }
    if (req.body.amount !== undefined) {
      const amt = Math.round((Number(req.body.amount) || 0) * 100) / 100;
      if (amt <= 0) return res.status(400).json({ success: false, message: 'Amount must be > 0' });
      tx.amount = amt;
    }
    if (req.body.date !== undefined) tx.date = parseDateOrNow(req.body.date);
    if (req.body.paymentMode !== undefined) tx.paymentMode = req.body.paymentMode;
    if (req.body.partyName !== undefined) tx.partyName = String(req.body.partyName).trim();
    if (req.body.category !== undefined) tx.category = String(req.body.category).trim();
    if (req.body.referenceNumber !== undefined) tx.referenceNumber = String(req.body.referenceNumber).trim();
    if (req.body.notes !== undefined) tx.notes = String(req.body.notes).trim();

    await tx.save();
    await syncStoredAccountBalances(storeUserId);
    res.json({ success: true, transaction: tx });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.delete('/api/cash-bank-transactions/:id', authenticateToken, requireRole(...CASH_BANK_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const deleted = await CashBankTransaction.findOneAndDelete({ _id: req.params.id, userId: storeUserId });
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Transaction not found' });
    }
    await syncStoredAccountBalances(storeUserId);
    res.json({ success: true, message: `Entry ${deleted.entryNumber} removed` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Unified Cash Book / Bank Book Ledger
app.get('/api/cash-bank-book', authenticateToken, requireRole(...CASH_BANK_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const snapshot = await loadUserCashBankSnapshot(storeUserId, {
      bookType: req.query.bookType || 'ALL',
      accountId: req.query.accountId || 'all',
      sourceFilter: req.query.sourceFilter || 'ALL',
      range: req.query.range || 'all',
      customStartDate: req.query.startDate || '',
      customEndDate: req.query.endDate || '',
      search: req.query.search || ''
    });
    res.json({
      success: true,
      rows: snapshot.ledger.rows,
      summary: snapshot.ledger.summary,
      balances: snapshot.balances.summary,
      accounts: snapshot.accounts
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Daily Closing Balance Register
app.get('/api/daily-closings', authenticateToken, requireRole(...CASH_BANK_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    if (req.query.summary === '0') {
      const dailyClosings = await execLean(DailyClosing.find({ userId: storeUserId }).sort({ dateKey: -1 }));
      return res.json({ success: true, dailyClosings });
    }
    const snapshot = await loadUserCashBankSnapshot(storeUserId);
    const daySummary = computeDailyClosingSummary({
      chronological: snapshot.ledger.allChronological,
      dailyClosings: snapshot.dailyClosings,
      targetDateKey: req.query.date || ''
    });
    res.json({
      success: true,
      dailyClosings: snapshot.dailyClosings,
      daySummary
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.post('/api/daily-closings', authenticateToken, requireRole(...CASH_BANK_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const closing = await closeDailyRegisterForUser({
      userId: storeUserId,
      data: req.body,
      closedByName: req.user?.name || req.user?.username || ''
    });
    res.status(201).json({ success: true, closing });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.delete('/api/daily-closings/:id', authenticateToken, requireRole(...CASH_BANK_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const deleted = await DailyClosing.findOneAndDelete({ _id: req.params.id, userId: storeUserId });
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Daily closing record not found' });
    }
    res.json({ success: true, message: `Reopened closing record for ${deleted.dateKey}` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// --- 10. ACCOUNTING MANAGEMENT (CHART OF ACCOUNTS, JOURNAL ENTRIES, GL, TB, P&L, BALANCE SHEET, NOTES) ---
const ACCOUNTING_ROLES = ['superAdmin', 'admin', 'manager', 'accountant'];

// Chart of Accounts
app.get('/api/chart-of-accounts', authenticateToken, requireRole(...ACCOUNTING_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    if (req.query.includeBalances === '0') {
      const rawAccounts = await ensureDefaultChartOfAccountsForUser(storeUserId);
      const accounts = rawAccounts.map(normalizeLeanDoc);
      return res.json({ success: true, ledgerAccounts: accounts, accounts });
    }
    const snapshot = await loadUserAccountingSnapshot(storeUserId);
    res.json({ success: true, ledgerAccounts: snapshot.accounts, accounts: snapshot.accounts });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.post('/api/chart-of-accounts', authenticateToken, requireRole(...ACCOUNTING_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    await ensureDefaultChartOfAccountsForUser(storeUserId);

    const code = String(req.body.code || '').trim().toUpperCase();
    const name = String(req.body.name || '').trim();
    const accountType = String(req.body.accountType || '').toUpperCase();
    const subGroup = String(req.body.subGroup || 'General').trim() || 'General';
    const normalBalance = ['DEBIT', 'CREDIT'].includes(String(req.body.normalBalance || '').toUpperCase())
      ? String(req.body.normalBalance).toUpperCase()
      : (['ASSET', 'EXPENSE'].includes(accountType) ? 'DEBIT' : 'CREDIT');
    const openingBalance = parseFloat(Number(req.body.openingBalance || 0).toFixed(2)) || 0;
    const description = String(req.body.description || '').trim();

    if (!code) return res.status(400).json({ success: false, message: 'Account code is required' });
    if (!name) return res.status(400).json({ success: false, message: 'Account name is required' });
    if (!ACCOUNT_TYPES.includes(accountType)) {
      return res.status(400).json({ success: false, message: `Invalid accountType. Allowed: ${ACCOUNT_TYPES.join(', ')}` });
    }

    const exists = await LedgerAccount.findOne({ userId: storeUserId, code });
    if (exists) {
      return res.status(400).json({ success: false, message: `Account code ${code} already exists` });
    }

    const created = await LedgerAccount.create({
      userId: storeUserId,
      code,
      name,
      accountType,
      subGroup,
      normalBalance,
      openingBalance,
      description,
      isSystem: false,
      status: 'ACTIVE'
    });

    res.status(201).json({ success: true, account: created, ledgerAccount: created });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.put('/api/chart-of-accounts/:id', authenticateToken, requireRole(...ACCOUNTING_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const acc = await LedgerAccount.findOne({ _id: req.params.id, userId: storeUserId });
    if (!acc) {
      return res.status(404).json({ success: false, message: 'Ledger account not found' });
    }

    const { name, subGroup, normalBalance, openingBalance, description, status } = req.body || {};
    if (name !== undefined && String(name).trim()) acc.name = String(name).trim();
    if (subGroup !== undefined) acc.subGroup = String(subGroup || 'General').trim() || 'General';
    if (!acc.isSystem && ['DEBIT', 'CREDIT'].includes(String(normalBalance || '').toUpperCase())) {
      acc.normalBalance = String(normalBalance).toUpperCase();
    }
    if (openingBalance !== undefined && !Number.isNaN(Number(openingBalance))) {
      acc.openingBalance = parseFloat(Number(openingBalance).toFixed(2));
    }
    if (description !== undefined) acc.description = String(description || '').trim();
    if (['ACTIVE', 'INACTIVE'].includes(status)) acc.status = status;

    await acc.save();
    res.json({ success: true, account: acc, ledgerAccount: acc });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.delete('/api/chart-of-accounts/:id', authenticateToken, requireRole(...ACCOUNTING_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const acc = await LedgerAccount.findOne({ _id: req.params.id, userId: storeUserId });
    if (!acc) {
      return res.status(404).json({ success: false, message: 'Ledger account not found' });
    }
    if (acc.isSystem) {
      return res.status(400).json({ success: false, message: 'System default accounts cannot be deleted' });
    }
    const referenced = await JournalEntry.exists({
      userId: storeUserId,
      'lines.accountCode': acc.code
    });
    if (referenced) {
      return res.status(400).json({
        success: false,
        message: 'Account has posted Journal Entries and cannot be deleted (mark INACTIVE instead)'
      });
    }

    await LedgerAccount.deleteOne({ _id: acc._id });
    res.json({ success: true, message: `Account ${acc.code} (${acc.name}) deleted` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Journal Entries (Double-Entry Journal Vouchers)
app.get('/api/journal-entries', authenticateToken, requireRole(...ACCOUNTING_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const [accounts, journalEntries] = await Promise.all([
      ensureDefaultChartOfAccountsForUser(storeUserId),
      JournalEntry.find({ userId: storeUserId }).sort({ date: -1, createdAt: -1 })
    ]);
    res.json({ success: true, journalEntries, accounts });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.post('/api/journal-entries', authenticateToken, requireRole(...ACCOUNTING_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const journalEntry = await createJournalEntryForUser({
      targetUserId: storeUserId,
      body: req.body,
      createdByName: req.user?.name || req.user?.username || ''
    });
    res.status(201).json({ success: true, journalEntry });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.put('/api/journal-entries/:id', authenticateToken, requireRole(...ACCOUNTING_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const journalEntry = await updateJournalEntryForUser({
      targetUserId: storeUserId,
      entryId: req.params.id,
      body: req.body
    });
    res.json({ success: true, journalEntry });
  } catch (err) {
    const status = /not found/i.test(err.message) ? 404 : 400;
    res.status(status).json({ success: false, message: err.message });
  }
});

app.post('/api/journal-entries/:id/void', authenticateToken, requireRole(...ACCOUNTING_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const entry = await JournalEntry.findOne({ _id: req.params.id, userId: storeUserId });
    if (!entry) {
      return res.status(404).json({ success: false, message: 'Journal entry not found' });
    }
    entry.status = entry.status === 'VOID' ? 'POSTED' : 'VOID';
    await entry.save();
    res.json({ success: true, journalEntry: entry });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.delete('/api/journal-entries/:id', authenticateToken, requireRole(...ACCOUNTING_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const deleted = await JournalEntry.findOneAndDelete({ _id: req.params.id, userId: storeUserId });
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Journal entry not found' });
    }
    res.json({ success: true, message: `Journal Entry ${deleted.entryNumber} deleted` });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Debit Notes & Credit Notes
app.get('/api/debit-credit-notes', authenticateToken, requireRole(...ACCOUNTING_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const accountNotes = await AccountNote.find({ userId: storeUserId }).sort({ date: -1, createdAt: -1 });
    res.json({ success: true, accountNotes });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.post('/api/debit-credit-notes', authenticateToken, requireRole(...ACCOUNTING_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const accountNote = await createAccountNoteForUser({
      targetUserId: storeUserId,
      body: req.body,
      createdByName: req.user?.name || req.user?.username || ''
    });
    res.status(201).json({ success: true, accountNote });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.delete('/api/debit-credit-notes/:id', authenticateToken, requireRole(...ACCOUNTING_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const deleted = await deleteAccountNoteForUser({
      targetUserId: storeUserId,
      noteId: req.params.id
    });
    res.json({ success: true, message: `Note ${deleted.noteNumber} deleted and party ledger reversed` });
  } catch (err) {
    const status = /not found/i.test(err.message) ? 404 : 500;
    res.status(status).json({ success: false, message: err.message });
  }
});

// General Ledger, Trial Balance, Profit & Loss, Balance Sheet Financial Statements
app.get('/api/accounting/general-ledger', authenticateToken, requireRole(...ACCOUNTING_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const snapshot = await loadUserAccountingSnapshot(storeUserId);
    const report = computeGeneralLedger({
      accounts: snapshot.accounts,
      vouchers: snapshot.vouchers,
      accountCode: String(req.query.accountCode || '1010'),
      range: String(req.query.range || 'all'),
      customStartDate: String(req.query.startDate || ''),
      customEndDate: String(req.query.endDate || ''),
      search: String(req.query.search || '')
    });
    res.json({ success: true, accounts: snapshot.accounts, ...report });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.get('/api/accounting/trial-balance', authenticateToken, requireRole(...ACCOUNTING_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const snapshot = await loadUserAccountingSnapshot(storeUserId);
    const report = computeTrialBalance({
      accounts: snapshot.accounts,
      vouchers: snapshot.vouchers,
      range: String(req.query.range || 'all'),
      customStartDate: String(req.query.startDate || ''),
      customEndDate: String(req.query.endDate || '')
    });
    res.json({ success: true, ...report });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.get('/api/accounting/profit-and-loss', authenticateToken, requireRole(...ACCOUNTING_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const snapshot = await loadUserAccountingSnapshot(storeUserId);
    const report = computeProfitAndLoss({
      accounts: snapshot.accounts,
      vouchers: snapshot.vouchers,
      range: String(req.query.range || 'this_month'),
      customStartDate: String(req.query.startDate || ''),
      customEndDate: String(req.query.endDate || '')
    });
    res.json({ success: true, ...report });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.get('/api/accounting/balance-sheet', authenticateToken, requireRole(...ACCOUNTING_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const snapshot = await loadUserAccountingSnapshot(storeUserId);
    const report = computeBalanceSheet({
      accounts: snapshot.accounts,
      vouchers: snapshot.vouchers,
      asOfDate: String(req.query.asOfDate || '')
    });
    res.json({ success: true, ...report });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// ============================================================
// --- 11. ROJGAR & PAYROLL MANAGEMENT (WORKERS, ATTENDANCE, UPAD, PAYOUTS) ---
// ============================================================

const ROJGAR_ROLES = ['superAdmin', 'admin', 'manager', 'accountant'];

app.get('/api/rojgar/workers', authenticateToken, requireRole(...ROJGAR_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const workers = await RojgarWorker.find({ userId: storeUserId }).sort({ updatedAt: -1, name: 1 });
    const hydrated = isS3Configured()
      ? await Promise.all(workers.map(resolveWorkerMediaUrls))
      : workers;
    res.json({ success: true, count: hydrated.length, workers: hydrated });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.post('/api/rojgar/workers', authenticateToken, requireRole(...ROJGAR_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const worker = await createRojgarWorkerForUser({
      targetUserId: storeUserId,
      data: req.body
    });
    res.status(201).json({
      success: true,
      worker: isS3Configured() ? await resolveWorkerMediaUrls(worker) : worker
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.put('/api/rojgar/workers/:id', authenticateToken, requireRole(...ROJGAR_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const worker = await RojgarWorker.findOne({ _id: req.params.id, userId: storeUserId });
    if (!worker) {
      return res.status(404).json({ success: false, message: 'Worker not found' });
    }
    const updated = await updateRojgarWorkerForUser({
      worker,
      targetUserId: storeUserId,
      data: req.body
    });
    res.json({
      success: true,
      worker: isS3Configured() ? await resolveWorkerMediaUrls(updated) : updated
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.delete('/api/rojgar/workers/:id', authenticateToken, requireRole(...ROJGAR_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const worker = await RojgarWorker.findOne({ _id: req.params.id, userId: storeUserId }, '_id name photoUrl');
    if (!worker) {
      return res.status(404).json({ success: false, message: 'Worker not found' });
    }
    const result = await deleteRojgarWorkerForUser({ worker, targetUserId: storeUserId });
    res.json({ success: true, message: `Worker "${worker.name}" deleted`, ...result });
  } catch (err) {
    return res.status(409).json({ success: false, message: err.message });
  }
});

app.get('/api/rojgar/workers/:id/documents', authenticateToken, requireRole(...ROJGAR_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const [worker, documents] = await Promise.all([
      RojgarWorker.findOne({ _id: req.params.id, userId: storeUserId }, '_id'),
      listRojgarWorkerDocuments({
        userId: storeUserId,
        workerId: req.params.id
      })
    ]);
    if (!worker) {
      return res.status(404).json({ success: false, message: 'Worker not found' });
    }
    res.json({
      success: true,
      count: documents.length,
      documents: documents.map((doc) => {
        const obj = doc?.toJSON ? doc.toJSON() : { ...doc };
        delete obj.dataUrl;
        delete obj.s3Key;
        return obj;
      })
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.get('/api/rojgar/workers/:id/documents/:docId', authenticateToken, requireRole(...ROJGAR_ROLES), validateObjectIdParam('id', 'docId'), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const document = await RojgarWorkerDocument.findOne({
      _id: req.params.docId,
      userId: storeUserId,
      workerId: String(req.params.id)
    });
    if (!document) {
      return res.status(404).json({ success: false, message: 'Document not found' });
    }
    res.json({ success: true, document: await resolveWorkerDocumentAccessPayload(document) });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.post('/api/rojgar/workers/:id/documents', authenticateToken, requireRole(...ROJGAR_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const worker = await RojgarWorker.findOne({ _id: req.params.id, userId: storeUserId }, '_id');
    if (!worker) {
      return res.status(404).json({ success: false, message: 'Worker not found' });
    }
    const document = await addRojgarWorkerDocument({
      userId: storeUserId,
      workerId: req.params.id,
      data: req.body
    });
    const obj = document?.toJSON ? document.toJSON() : { ...document };
    delete obj.s3Key;
    res.status(201).json({ success: true, document: obj });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

const STORAGE_SCOPE_ACCESS = {
  attachment: { roles: ATTACHMENT_ROLES },
  worker_document: { roles: ROJGAR_ROLES, moduleKey: 'rojgar' },
  worker_photo: { roles: ROJGAR_ROLES, moduleKey: 'rojgar' },
  product_photo: { roles: ['superAdmin', 'admin', 'manager'] },
  store_logo: { roles: STAFF_MANAGER_ROLES },
  expense_receipt: { roles: EXPENSE_ROLES, moduleKey: 'expenses' }
};

app.post('/api/storage/presign', authenticateToken, async (req, res) => {
  try {
    const scope = String(req.body?.scope || '').trim();
    const access = STORAGE_SCOPE_ACCESS[scope];
    if (!access) {
      return res.status(400).json({ success: false, message: 'Unsupported upload scope.' });
    }
    if (!access.roles.includes(req.user?.role)) {
      return res.status(403).json({ success: false, message: 'Access denied: Insufficient permissions.' });
    }

    let moduleKey = access.moduleKey || null;
    const storeUserId = getStoreUserId(req.user);
    let cleanParentType = '';
    let cleanParentId = '';
    let cleanWorkerId = '';

    if (scope === 'attachment') {
      cleanParentType = sanitizeParentType(req.body?.parentType);
      moduleKey = cleanParentType === 'PURCHASE' ? 'purchases' : 'expenses';
      if (req.body?.parentId) {
        cleanParentId = sanitizeParentId(req.body.parentId);
        await assertAttachmentParent({
          userId: storeUserId,
          parentType: cleanParentType,
          parentId: cleanParentId
        });
        const existing = await listAttachmentsForParent({
          userId: storeUserId,
          parentType: cleanParentType,
          parentId: cleanParentId
        });
        if (existing.length >= MAX_ATTACHMENTS_PER_PARENT) {
          return res.status(400).json({
            success: false,
            message: `You can attach at most ${MAX_ATTACHMENTS_PER_PARENT} bill documents.`
          });
        }
      }
    }

    if (
      moduleKey &&
      req.subscription &&
      !req.subscription.isPlatformAdmin &&
      !isModuleUnlockedForSubscription(moduleKey, req.subscription)
    ) {
      const requiredPlan = getRequiredPlanForModule(moduleKey);
      const requiredPlanDef = getPlanDefinition(requiredPlan);
      return res.status(403).json({
        success: false,
        code: 'PLAN_UPGRADE_REQUIRED',
        module: moduleKey,
        requiredPlan,
        message: `${MODULE_LABELS[moduleKey] || 'This feature'} requires the ${requiredPlanDef.name} or higher.`,
        subscription: req.subscription
      });
    }

    if (scope === 'worker_document' && req.body?.workerId) {
      if (!mongoose.Types.ObjectId.isValid(req.body.workerId)) {
        return res.status(404).json({ success: false, message: 'Worker not found' });
      }
      cleanWorkerId = String(req.body.workerId);
      const workerExists = await RojgarWorker.exists({ _id: cleanWorkerId, userId: storeUserId });
      if (!workerExists) {
        return res.status(404).json({ success: false, message: 'Worker not found' });
      }
    }

    const result = await createPresignedUpload({
      storeUserId,
      scope,
      fileName: req.body?.fileName || 'file',
      mimeType: req.body?.mimeType || '',
      sizeBytes: req.body?.sizeBytes,
      parentType: cleanParentType,
      parentId: cleanParentId,
      workerId: cleanWorkerId
    });

    return res.json({ success: true, ...result });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

app.delete('/api/rojgar/workers/:id/documents/:docId', authenticateToken, requireRole(...ROJGAR_ROLES), validateObjectIdParam('id', 'docId'), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const worker = await RojgarWorker.findOne({ _id: req.params.id, userId: storeUserId }, '_id');
    if (!worker) {
      return res.status(404).json({ success: false, message: 'Worker not found' });
    }
    const document = await RojgarWorkerDocument.findOne({
      _id: req.params.docId,
      userId: storeUserId,
      workerId: String(req.params.id)
    });
    if (!document) {
      return res.status(404).json({ success: false, message: 'Document not found' });
    }
    const result = await deleteRojgarWorkerDocument({ document, userId: storeUserId });
    res.json({ success: true, ...result });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
});

app.get('/api/rojgar/workers/:id/ledger', authenticateToken, requireRole(...ROJGAR_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const [worker, entries] = await Promise.all([
      RojgarWorker.findOne({ _id: req.params.id, userId: storeUserId }),
      RojgarEntry.find({
        userId: storeUserId,
        workerId: req.params.id
      }).sort({ date: -1, createdAt: -1 })
    ]);
    if (!worker) {
      return res.status(404).json({ success: false, message: 'Worker not found' });
    }
    res.json({ success: true, worker, entries });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.get('/api/rojgar/entries', authenticateToken, requireRole(...ROJGAR_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const filter = { userId: storeUserId };
    if (req.query.workerId) filter.workerId = String(req.query.workerId).trim();
    if (req.query.dateKey) filter.dateKey = String(req.query.dateKey).trim();
    if (req.query.entryKind) filter.entryKind = String(req.query.entryKind).trim().toUpperCase();
    const entries = await RojgarEntry.find(filter).sort({ date: -1, createdAt: -1 });
    res.json({ success: true, count: entries.length, entries });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

app.post('/api/rojgar/attendance', authenticateToken, requireRole(...ROJGAR_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const records = Array.isArray(req.body?.records)
      ? req.body.records
      : req.body?.workerId
        ? [req.body]
        : [];
    const result = await markAttendanceForUser({
      targetUserId: storeUserId,
      dateInput: req.body?.dateKey || req.body?.date,
      records,
      createdByName: req.user?.name || req.user?.username || ''
    });
    res.status(201).json({ success: true, ...result });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.post('/api/rojgar/entries', authenticateToken, requireRole(...ROJGAR_ROLES), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const result = await createRojgarTransactionForUser({
      targetUserId: storeUserId,
      data: req.body,
      createdByName: req.user?.name || req.user?.username || ''
    });
    res.status(201).json({ success: true, ...result });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.put('/api/rojgar/entries/:id', authenticateToken, requireRole(...ROJGAR_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const entry = await RojgarEntry.findOne({ _id: req.params.id, userId: storeUserId });
    if (!entry) {
      return res.status(404).json({ success: false, message: 'Rojgar entry not found' });
    }
    const result = await updateRojgarEntryForUser({
      entry,
      targetUserId: storeUserId,
      data: req.body,
      createdByName: req.user?.name || req.user?.username || ''
    });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

app.delete('/api/rojgar/entries/:id', authenticateToken, requireRole(...ROJGAR_ROLES), validateObjectIdParam(), async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const entry = await RojgarEntry.findOne({ _id: req.params.id, userId: storeUserId });
    if (!entry) {
      return res.status(404).json({ success: false, message: 'Rojgar entry not found' });
    }
    const result = await deleteRojgarEntryForUser({ entry, targetUserId: storeUserId });
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// ============================================================
// --- 12. SUBSCRIPTION, 15-DAY FREE TRIAL & PLAN MANAGEMENT ---
// ============================================================

const SUBSCRIPTION_REQUEST_LIST_FIELDS =
  'userId requestedBy storeName ownerName ownerUsername ownerEmail ownerPhone planTier billingCycle priceInr durationMonths durationDays paymentReference note status reviewedBy reviewedAt rejectionReason createdAt';

function serializeSubscriptionRequest(reqDoc) {
  return {
    id: reqDoc.id || reqDoc._id?.toString(),
    userId: reqDoc.userId ? String(reqDoc.userId) : '',
    requestedBy: reqDoc.requestedBy ? String(reqDoc.requestedBy) : '',
    storeName: reqDoc.storeName || '',
    ownerName: reqDoc.ownerName || '',
    ownerUsername: reqDoc.ownerUsername || '',
    ownerEmail: reqDoc.ownerEmail || '',
    ownerPhone: reqDoc.ownerPhone || '',
    planTier: reqDoc.planTier,
    billingCycle: reqDoc.billingCycle,
    priceInr: reqDoc.priceInr,
    durationMonths: reqDoc.durationMonths,
    durationDays: reqDoc.durationDays,
    paymentReference: reqDoc.paymentReference || '',
    note: reqDoc.note || '',
    status: reqDoc.status || 'pending',
    reviewedBy: reqDoc.reviewedBy ? String(reqDoc.reviewedBy) : null,
    reviewedAt: reqDoc.reviewedAt || null,
    rejectionReason: reqDoc.rejectionReason || '',
    createdAt: reqDoc.createdAt || null
  };
}

// Current store's subscription status, staff usage & upgrade requests
app.get('/api/subscription', authenticateToken, async (req, res) => {
  try {
    const storeUserId = getStoreUserId(req.user);
    const storeOwner =
      req.user.role === 'superAdmin' || String(storeUserId) === String(req.user._id)
        ? req.user
        : await User.findById(storeUserId);
    const reqQuery = req.user.role === 'superAdmin' ? {} : { userId: storeUserId };
    const [{ doc, subscription }, reqDocs, staffCount] = await Promise.all([
      getOrCreateStoreSubscription(storeUserId, { storeOwner }),
      (mongoose.connection.readyState === 1 || Boolean(SubscriptionRequest.find?.mock))
        ? SubscriptionRequest.find(reqQuery, SUBSCRIPTION_REQUEST_LIST_FIELDS)
        : Promise.resolve(null),
      countStoreSubUsers(storeUserId, { activeOnly: true })
    ]);

    let requests = [];
    if (Array.isArray(reqDocs)) {
      reqDocs.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
      requests = reqDocs.map(serializeSubscriptionRequest);
    }
    const activeStaffCount = subscription.isPlatformAdmin ? 0 : staffCount;

    const pendingUpgradeRequestCount = requests.filter((r) => r.status === 'pending').length;
    const allHistory = Array.isArray(doc?.history) ? [...doc.history].reverse() : [];
    const requestsResult = paginateRows(requests, req.query.cursor, req.query.limit);
    const historyResult = paginateRows(allHistory, req.query.historyCursor, req.query.limit);
    const primaryResult = req.query.paginate === 'history' ? historyResult : requestsResult;
    res.locals.skipListPagination = true;

    res.json({
      success: true,
      trialDays: TRIAL_DAYS,
      trialPlan: TRIAL_PLAN_DEFINITION,
      plans: SUBSCRIPTION_PLANS,
      moduleLabels: MODULE_LABELS,
      subscription,
      history: historyResult.rows,
      staffUsage: {
        currentCount: activeStaffCount,
        maxStaff: subscription.maxStaff
      },
      requests: requestsResult.rows,
      pendingUpgradeRequestCount,
      totalRequests: requestsResult.total,
      totalHistory: historyResult.total,
      hasMore: primaryResult.hasMore,
      nextCursor: primaryResult.nextCursor,
      pagination: {
        limit: primaryResult.limit,
        hasMore: primaryResult.hasMore,
        nextCursor: primaryResult.nextCursor
      },
      requestsPagination: {
        limit: requestsResult.limit,
        hasMore: requestsResult.hasMore,
        nextCursor: requestsResult.nextCursor
      },
      historyPagination: {
        limit: historyResult.limit,
        hasMore: historyResult.hasMore,
        nextCursor: historyResult.nextCursor
      }
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Store Admin submits an upgrade / renewal request to Super Admin
app.post('/api/subscription/requests', authenticateToken, requireRole('superAdmin', 'admin'), async (req, res) => {
  try {
    const tier = normalizePlanTier(req.body?.planTier);
    const cycle = normalizeBillingCycle(req.body?.billingCycle);
    if (!tier || tier === 'trial') {
      return res.status(400).json({
        success: false,
        message: 'Please select a valid paid plan: Base, Standard, or Enterprise.'
      });
    }
    const durationOpt = getPlanDurationOption(tier, cycle);
    if (!durationOpt) {
      return res.status(400).json({
        success: false,
        message: 'Please select a valid billing duration: 3 Months, 6 Months, or 1 Year.'
      });
    }

    const storeUserId = getStoreUserId(req.user);
    const existingPending = await SubscriptionRequest.findOne({ userId: storeUserId, status: 'pending' });
    if (existingPending) {
      return res.status(409).json({
        success: false,
        message: 'You already have a pending plan upgrade request awaiting Super Admin approval. Cancel it first to submit a different plan.'
      });
    }

    const storeSettings = await Settings.findOne({ userId: storeUserId });
    const createdReq = await SubscriptionRequest.create({
      userId: storeUserId,
      requestedBy: req.user._id,
      storeName: storeSettings?.storeName || '',
      ownerName: req.user.name,
      ownerUsername: req.user.username,
      ownerEmail: req.user.email || '',
      ownerPhone: req.user.phone || '',
      planTier: tier,
      billingCycle: cycle,
      priceInr: durationOpt.priceInr,
      durationMonths: durationOpt.months,
      durationDays: durationOpt.days,
      paymentReference: String(req.body?.paymentReference || '').trim(),
      note: String(req.body?.note || '').trim(),
      status: 'pending'
    });

    res.status(201).json({
      success: true,
      message: `Upgrade request for ${getPlanDefinition(tier).name} (${durationOpt.label} • ₹${durationOpt.priceInr}) submitted to Super Admin.`,
      request: serializeSubscriptionRequest(createdReq)
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Store Admin cancels own pending request, or Super Admin removes a request
app.delete('/api/subscription/requests/:id', authenticateToken, requireRole('superAdmin', 'admin'), validateObjectIdParam(), async (req, res) => {
  try {
    const reqDoc = await SubscriptionRequest.findById(req.params.id);
    if (!reqDoc) {
      return res.status(404).json({ success: false, message: 'Upgrade request not found.' });
    }
    const storeUserId = getStoreUserId(req.user);
    if (req.user.role !== 'superAdmin' && String(reqDoc.userId) !== String(storeUserId)) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }
    if (req.user.role !== 'superAdmin' && reqDoc.status !== 'pending') {
      return res.status(400).json({ success: false, message: 'Only pending requests can be cancelled.' });
    }
    await SubscriptionRequest.deleteOne({ _id: reqDoc._id });
    res.json({ success: true, message: 'Subscription request removed.' });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Super Admin: List all Admin stores with subscription status, staff count & all upgrade requests
app.get('/api/subscription/admin/stores', authenticateToken, requireRole('superAdmin'), async (req, res) => {
  try {
    const [adminUsers, allSettings, allRequests] = await Promise.all([
      User.find({ role: 'admin' }, 'name username email phone isActive role createdAt'),
      Settings.find({}, 'userId storeName'),
      SubscriptionRequest.find({}, SUBSCRIPTION_REQUEST_LIST_FIELDS)
    ]);

    const settingsByUser = new Map(
      (allSettings || []).map((s) => [String(s.userId), s])
    );

    const adminList = adminUsers || [];
    const [subscriptionsByUser, staffCountsByUser] = await Promise.all([
      getStoreSubscriptionsForUsers(adminList),
      getStoreStaffCounts(adminList.map((adminUser) => String(adminUser._id || adminUser.id)))
    ]);
    const stores = adminList.map((adminUser) => {
      const uid = String(adminUser._id || adminUser.id);
      const subscriptionEntry = subscriptionsByUser.get(uid) || {};
      const counts = staffCountsByUser.get(uid) || { active: 0, total: 0 };
      const storeSetting = settingsByUser.get(uid);
      return {
        userId: uid,
        name: adminUser.name,
        username: adminUser.username,
        email: adminUser.email || '',
        phone: adminUser.phone || '',
        isActive: adminUser.isActive !== false,
        storeName: storeSetting?.storeName || '',
        staffCount: counts.active,
        totalStaffCount: counts.total,
        subscription: subscriptionEntry.subscription,
        createdAt: adminUser.createdAt || null
      };
    });

    stores.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    const requests = (allRequests || [])
      .slice()
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
      .map(serializeSubscriptionRequest);
    const pendingRequestCount = requests.filter((r) => r.status === 'pending').length;
    const storesResult = paginateRows(stores, req.query.cursor, req.query.limit, req.query.offset);
    const requestsResult = paginateRows(requests, req.query.requestsCursor, req.query.limit);
    const primaryResult = req.query.paginate === 'requests' ? requestsResult : storesResult;
    res.locals.skipListPagination = true;

    res.json({
      success: true,
      stores: storesResult.rows,
      requests: requestsResult.rows,
      pendingRequestCount,
      totalStores: storesResult.total,
      totalRequests: requestsResult.total,
      hasMore: primaryResult.hasMore,
      nextCursor: primaryResult.nextCursor,
      pagination: {
        limit: primaryResult.limit,
        hasMore: primaryResult.hasMore,
        nextCursor: primaryResult.nextCursor
      },
      storesPagination: {
        limit: storesResult.limit,
        hasMore: storesResult.hasMore,
        nextCursor: storesResult.nextCursor
      },
      requestsPagination: {
        limit: requestsResult.limit,
        hasMore: requestsResult.hasMore,
        nextCursor: requestsResult.nextCursor
      }
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Internal server error');
  }
});

// Super Admin: Directly activate or upgrade a store's paid plan
app.post('/api/subscription/admin/stores/:storeUserId/activate', authenticateToken, requireRole('superAdmin'), validateObjectIdParam('storeUserId'), async (req, res) => {
  try {
    const targetAdmin = await User.findById(req.params.storeUserId);
    if (!targetAdmin || targetAdmin.role !== 'admin') {
      return res.status(404).json({ success: false, message: 'Store Admin account not found.' });
    }

    const tier = normalizePlanTier(req.body?.planTier);
    const cycle = normalizeBillingCycle(req.body?.billingCycle);
    const durationOpt = getPlanDurationOption(tier, cycle);
    if (!tier || tier === 'trial' || !durationOpt) {
      return res.status(400).json({
        success: false,
        message: 'Valid paid planTier (base, standard, enterprise) and billingCycle (3m, 6m, 12m) are required.'
      });
    }

    const { subscription } = await activateStoreSubscription({
      storeUserId: targetAdmin._id,
      planTier: tier,
      billingCycle: cycle,
      actorUser: req.user,
      paymentReference: req.body?.paymentReference || '',
      note: req.body?.note || '',
      extendCurrent: Boolean(req.body?.extendCurrent)
    });

    // Resolve any pending upgrade request for this store
    if (mongoose.connection.readyState === 1 || Boolean(SubscriptionRequest.find?.mock)) {
      const pendingReqs = await SubscriptionRequest.find({ userId: targetAdmin._id, status: 'pending' });
      for (const pr of pendingReqs || []) {
        pr.status = 'approved';
        pr.reviewedBy = req.user._id;
        pr.reviewedAt = new Date();
        if (typeof pr.save === 'function') await pr.save();
      }
    }

    res.json({
      success: true,
      message: `Activated ${getPlanDefinition(tier).name} (${durationOpt.label} • ₹${durationOpt.priceInr}) for ${targetAdmin.name}.`,
      subscription
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// Super Admin: Extend or grant 15-day (or custom days) trial
app.post('/api/subscription/admin/stores/:storeUserId/extend-trial', authenticateToken, requireRole('superAdmin'), validateObjectIdParam('storeUserId'), async (req, res) => {
  try {
    const targetAdmin = await User.findById(req.params.storeUserId);
    if (!targetAdmin || targetAdmin.role !== 'admin') {
      return res.status(404).json({ success: false, message: 'Store Admin account not found.' });
    }

    const days = Math.max(1, Math.min(365, Number(req.body?.days) || TRIAL_DAYS));
    const { subscription } = await extendTrialSubscription({
      storeUserId: targetAdmin._id,
      extraDays: days,
      actorUser: req.user,
      note: req.body?.note || ''
    });

    res.json({
      success: true,
      message: `Extended trial by ${days} day(s) for ${targetAdmin.name}.`,
      subscription
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// Super Admin: Mark a store's subscription expired or cancelled
app.post('/api/subscription/admin/stores/:storeUserId/status', authenticateToken, requireRole('superAdmin'), validateObjectIdParam('storeUserId'), async (req, res) => {
  try {
    const targetAdmin = await User.findById(req.params.storeUserId);
    if (!targetAdmin || targetAdmin.role !== 'admin') {
      return res.status(404).json({ success: false, message: 'Store Admin account not found.' });
    }

    const status = String(req.body?.status || '').trim().toLowerCase();
    const { subscription } = await updateStoreSubscriptionStatus({
      storeUserId: targetAdmin._id,
      status,
      actorUser: req.user,
      note: req.body?.note || ''
    });

    res.json({
      success: true,
      message: `Updated subscription status to ${status} for ${targetAdmin.name}.`,
      subscription
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// Super Admin: Approve a store's upgrade request and activate plan
app.post('/api/subscription/admin/requests/:id/approve', authenticateToken, requireRole('superAdmin'), validateObjectIdParam(), async (req, res) => {
  try {
    const reqDoc = await SubscriptionRequest.findById(req.params.id);
    if (!reqDoc) {
      return res.status(404).json({ success: false, message: 'Subscription request not found.' });
    }
    if (reqDoc.status !== 'pending') {
      return res.status(400).json({ success: false, message: `Request is already ${reqDoc.status}.` });
    }

    const { subscription } = await activateStoreSubscription({
      storeUserId: reqDoc.userId,
      planTier: reqDoc.planTier,
      billingCycle: reqDoc.billingCycle,
      actorUser: req.user,
      paymentReference: req.body?.paymentReference || reqDoc.paymentReference || '',
      note: req.body?.note || reqDoc.note || '',
      extendCurrent: Boolean(req.body?.extendCurrent)
    });

    reqDoc.status = 'approved';
    reqDoc.reviewedBy = req.user._id;
    reqDoc.reviewedAt = new Date();
    await reqDoc.save();

    res.json({
      success: true,
      message: `Approved ${getPlanDefinition(reqDoc.planTier).name} (${reqDoc.billingCycle}) for ${reqDoc.storeName || reqDoc.ownerName}.`,
      subscription,
      request: serializeSubscriptionRequest(reqDoc)
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// Super Admin: Reject a store's upgrade request
app.post('/api/subscription/admin/requests/:id/reject', authenticateToken, requireRole('superAdmin'), validateObjectIdParam(), async (req, res) => {
  try {
    const reqDoc = await SubscriptionRequest.findById(req.params.id);
    if (!reqDoc) {
      return res.status(404).json({ success: false, message: 'Subscription request not found.' });
    }
    if (reqDoc.status !== 'pending') {
      return res.status(400).json({ success: false, message: `Request is already ${reqDoc.status}.` });
    }

    reqDoc.status = 'rejected';
    reqDoc.rejectionReason = String(req.body?.reason || '').trim();
    reqDoc.reviewedBy = req.user._id;
    reqDoc.reviewedAt = new Date();
    await reqDoc.save();

    res.json({
      success: true,
      message: `Rejected upgrade request for ${reqDoc.storeName || reqDoc.ownerName}.`,
      request: serializeSubscriptionRequest(reqDoc)
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
});

// Serve static client build if dist exists (production SPA routing for all 7 page routes)
app.use('/api', (err, req, res, _next) => sendSafeError(res, err, err?.status || 500));

if (fs.existsSync(distPath)) {
  const immutableCache = 'public, max-age=31536000, immutable';
  const revalidateCache = 'public, max-age=300, must-revalidate';
  const homeFile = path.join(distPath, 'home.html');
  const authFile = path.join(distPath, 'auth.html');
  const appFile = path.join(distPath, 'app.html');
  if (fs.existsSync(homeFile)) {
    app.get(['/', '/website'], (_req, res) => {
      res.sendFile(homeFile, { headers: { 'Cache-Control': 'no-cache' } });
    });
  }
  if (fs.existsSync(authFile)) {
    app.get(['/login', '/register', '/signup', '/forgot-password', '/reset-password'], (_req, res) => {
      res.sendFile(authFile, { headers: { 'Cache-Control': 'no-cache' } });
    });
  }
  app.use(express.static(distPath, {
    extensions: ['html'],
    setHeaders(res, filePath) {
      const normalized = filePath.split(path.sep).join('/');
      if (normalized.endsWith('.html')) {
        res.setHeader('Cache-Control', 'no-cache');
      } else if (
        normalized.includes('/assets/') ||
        /\/fonts\/.*\.woff2$/.test(normalized) ||
        /-[0-9a-f]{10}\.(?:svg|png|ico|webp|jpe?g|css|js)$/.test(normalized)
      ) {
        res.setHeader('Cache-Control', immutableCache);
      } else {
        res.setHeader('Cache-Control', revalidateCache);
      }
    }
  }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    const shellFile = fs.existsSync(appFile) ? appFile : path.join(distPath, 'index.html');
    res.sendFile(shellFile, {
      headers: { 'Cache-Control': 'no-cache' }
    });
  });
}

if (!process.env.VERCEL && process.env.NODE_ENV !== 'test') {
  const server = app.listen(PORT, () => {
    console.log(`[DailyBikri API Server] running on http://localhost:${PORT}`);
  });

  // Graceful shutdown for rolling deploys behind a load balancer.
  const shutdown = () => {
    server.close(() => {
      mongoose.disconnect().catch(() => {}).finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);

  // Background automation sweep (recurring invoices + recurring expenses + auto overdue reminders every 6 hours)
  const runAutomationSweep = async () => {
    if (mongoose.connection.readyState !== 1) return;
    const lockOwner = await acquireSchedulerLock('automation-sweep', 10 * 60 * 1000);
    if (!lockOwner) return;
    try {
      const now = new Date();
      const dueUserIds = await RecurringInvoice.distinct('userId', {
        status: 'ACTIVE',
        nextRunDate: { $lte: now }
      });
      for (const uid of dueUserIds) {
        await runDueRecurringForUser({ userId: uid, createFinalInvoiceForUser, now });
      }
      const dueExpenseUserIds = await RecurringExpense.distinct('userId', {
        status: 'ACTIVE',
        nextRunDate: { $lte: now }
      });
      for (const uid of dueExpenseUserIds) {
        await runDueRecurringExpensesForUser({ userId: uid, now });
      }
      const reminderStores = await Settings.find({ autoReminderEnabled: { $ne: false } }).select('userId').lean();
      for (const st of reminderStores) {
        if (st?.userId) {
          await runAutoRemindersForUser({ userId: st.userId, now });
        }
      }
    } catch (err) {
      console.warn('[DailyBikri Automation Sweep] Warning:', err.message);
    } finally {
      await releaseSchedulerLock('automation-sweep', lockOwner).catch(() => {});
    }
  };

  setTimeout(runAutomationSweep, 20000);
  setInterval(runAutomationSweep, 6 * 60 * 60 * 1000);
}

export { adjustStockForItems };
export default app;
