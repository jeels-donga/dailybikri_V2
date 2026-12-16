import express from 'express';
import cors from 'cors';
import compression from 'compression';
import zlib from 'zlib';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { clerkMiddleware } from '@clerk/express';

import { getPort, isMysqlConfigured, loadLocalEnvIfPresent } from './config/env.js';
import { connectDB, disconnectDB, isDbConnected, queryOne } from './config/db.js';
import { ensureDefaultAdmin } from './migrations/seed.js';
import * as usersRepo from './repositories/usersRepo.js';
import * as salesRepo from './repositories/salesRepo.js';
import * as expensesRepo from './repositories/expensesRepo.js';
import * as settingsRepo from './repositories/settingsRepo.js';
import {
  dispatchInvoiceReminder,
  runAutoRemindersForUser,
  runDueRecurringForUser
} from './services/invoiceAutomationService.js';
import { runDueRecurringExpensesForUser } from './services/expenseService.js';
import { registerJobHandlers } from './lib/backgroundJobs.js';
import { isValidId } from './lib/ids.js';
import { enableQueryLogging } from './lib/queryLogger.js';
import { pruneExpiredRateLimits } from './lib/rateLimit.js';
import { acquireSchedulerLock, releaseSchedulerLock } from './lib/schedulerLock.js';
import {
  buildCorsOptions,
  createRateLimiter,
  sanitizeRequestInputs,
  securityHeaders,
  sendSafeError
} from './lib/security.js';
import { getClerkConfig } from '../server/utils/clerkAuth.js';
import { paginateListResponses } from '../server/utils/listPagination.js';
import { notifySupportDesk } from '../server/utils/supportService.js';

import publicRoutes from './routes/public.js';
import catalogRoutes from './routes/catalog.js';
import settingsRoutes from './routes/settings.js';
import authAndUsersRoutes from './routes/authAndUsers.js';
import salesRoutes, { adjustStockForItems, createFinalInvoiceForUser } from './routes/sales.js';
import purchasesRoutes from './routes/purchases.js';
import expensesAndCashBankRoutes from './routes/expensesAndCashBank.js';
import accountingRoutes from './routes/accounting.js';
import rojgarRoutes from './routes/rojgar.js';
import subscriptionsRoutes from './routes/subscriptions.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distPath = path.join(__dirname, '../dist');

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

app.use('/api', paginateListResponses);
app.use((req, res, next) => {
  const clerkCfg = getClerkConfig();
  if (!clerkCfg.enabled) return next();
  return clerkMiddleware({
    publishableKey: clerkCfg.publishableKey,
    secretKey: clerkCfg.secretKey
  })(req, res, next);
});

const DB_EXEMPT_PREFIXES = [
  '/api/health',
  '/api/ready',
  '/api/pricing',
  '/api/subscription/plans',
  '/api/support',
  '/api/auth/config',
  '/api/apk/'
];

let adminSeeded = false;
app.use('/api', async (req, res, next) => {
  const fullPath = String(req.originalUrl || req.path || '').split('?')[0];
  if (
    DB_EXEMPT_PREFIXES.some((prefix) => fullPath === prefix || fullPath.startsWith(prefix)) &&
    !(fullPath === '/api/support' && req.method === 'POST')
  ) {
    return next();
  }
  if (isDbConnected()) return next();
  if (process.env.NODE_ENV === 'test' && !isMysqlConfigured()) {
    return res.status(503).json({ success: false, message: 'Database unavailable in test environment without pool.' });
  }
  try {
    await connectDB();
    if (!adminSeeded && process.env.NODE_ENV !== 'test') {
      adminSeeded = true;
      ensureDefaultAdmin().catch((err) => {
        adminSeeded = false;
        console.warn('[MySQL Default Admin Seed Warning]:', err?.message || err);
      });
    }
    return next();
  } catch (err) {
    return sendSafeError(res, err, 503, 'Database connection unavailable.');
  }
});

// Background Job Handlers (MySQL-backed queue)
registerJobHandlers({
  'support.notify': async (payload) => {
    const row = isValidId(payload?.ticketId)
      ? await queryOne('SELECT * FROM support_requests WHERE id = ?', [String(payload.ticketId)])
      : null;
    const ticket = usersRepo.mapSupportRequest(row);
    if (!ticket) throw new Error('Support ticket not found');
    return notifySupportDesk(ticket);
  },
  'invoice.reminder': async (payload, job) => {
    const invoice = await salesRepo.findInvoiceById(payload.invoiceId, job.userId);
    if (!invoice) throw new Error('Invoice not found');
    const [settings, cust] = await Promise.all([
      settingsRepo.findSettingsByUserId(invoice.userId),
      invoice.customer?.id && isValidId(invoice.customer.id)
        ? salesRepo.findCustomerById(invoice.customer.id, invoice.userId)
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

// Mount API routers
app.use(publicRoutes);
app.use(catalogRoutes);
app.use(settingsRoutes);
app.use(authAndUsersRoutes);
app.use(salesRoutes);
app.use(purchasesRoutes);
app.use(expensesAndCashBankRoutes);
app.use(accountingRoutes);
app.use(rojgarRoutes);
app.use(subscriptionsRoutes);

// API error handler
app.use('/api', (err, _req, res, _next) => sendSafeError(res, err, err?.status || 500));

// Serve static client build if dist exists (SPA routing)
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
    res.sendFile(shellFile, { headers: { 'Cache-Control': 'no-cache' } });
  });
}

if (!process.env.VERCEL && process.env.NODE_ENV !== 'test') {
  const PORT = getPort();
  const server = app.listen(PORT, () => {
    console.log(`[DailyBikri MySQL API Server] running on http://localhost:${PORT}`);
  });

  const shutdown = () => {
    server.close(() => {
      disconnectDB().catch(() => {}).finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);

  const runAutomationSweep = async () => {
    if (!isDbConnected()) return;
    const lockOwner = await acquireSchedulerLock('automation-sweep', 10 * 60 * 1000);
    if (!lockOwner) return;
    try {
      const now = new Date();
      const dueInvoiceUserIds = await salesRepo.listDueRecurringInvoiceUserIds(now);
      for (const uid of dueInvoiceUserIds) {
        await runDueRecurringForUser({ userId: uid, createFinalInvoiceForUser, now });
      }
      const dueExpenseUserIds = await expensesRepo.listDueRecurringExpenseUserIds(now);
      for (const uid of dueExpenseUserIds) {
        await runDueRecurringExpensesForUser({ userId: uid, now });
      }
      const reminderUserIds = await settingsRepo.listReminderEnabledUserIds();
      for (const uid of reminderUserIds) {
        await runAutoRemindersForUser({ userId: uid, now });
      }
      await Promise.all([
        pruneExpiredRateLimits(now).catch(() => {}),
        usersRepo.pruneExpiredPasswordResets(now).catch(() => {}),
        usersRepo.pruneExpiredPendingRegistrations(now).catch(() => {})
      ]);
    } catch (err) {
      console.warn('[DailyBikri MySQL Automation Sweep] Warning:', err?.message || err);
    } finally {
      await releaseSchedulerLock('automation-sweep', lockOwner).catch(() => {});
    }
  };

  setTimeout(runAutomationSweep, 20000).unref?.();
  setInterval(runAutomationSweep, 6 * 60 * 60 * 1000).unref?.();
}

export { adjustStockForItems, createFinalInvoiceForUser };
export default app;
