import express from 'express';
import fs from 'fs';
import { connectDB, isDbConnected, pingDB } from '../config/db.js';
import * as usersRepo from '../repositories/usersRepo.js';
import { createRateLimiter, sendSafeError } from '../lib/security.js';
import {
  enqueueBackgroundJob,
  executeJobAttempt,
  getBackgroundJob,
  getExpectedWorkerSecret,
  listFailedBackgroundJobs,
  serializeBackgroundJob
} from '../lib/backgroundJobs.js';
import { authenticateToken, optionalAuth, requireRole } from '../middleware/auth.js';
import { getStoreUserId } from '../../server/utils/authHelpers.js';
import { resolveLatestApkInfo } from '../../server/utils/apkRelease.js';
import {
  getPublicSupportConfig,
  validateSupportSubmission,
  generateSupportTicketNumber
} from '../../server/utils/supportService.js';
import {
  SHOW_PUBLIC_PRICING_PAGE,
  SUBSCRIPTION_PLANS,
  TRIAL_DAYS,
  TRIAL_PLAN_DEFINITION,
  MODULE_LABELS
} from '../../shared/subscriptionPlans.js';

const router = express.Router();

const supportSubmitLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyPrefix: 'support_submit',
  message: 'Too many support requests submitted. Please wait a few minutes and try again.'
});

function cachePublicResponse(res, seconds = 300) {
  res.set('Cache-Control', `public, max-age=${seconds}, s-maxage=${seconds}, stale-while-revalidate=60`);
  res.removeHeader('Pragma');
  res.removeHeader('Expires');
}

function getRequestHostname(req) {
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  return rawHost.split(':')[0].toLowerCase();
}

router.get('/api/apk/latest', async (req, res) => {
  try {
    const info = await resolveLatestApkInfo({ requestHost: getRequestHostname(req) });
    const { localPath: _localPath, ...publicInfo } = info;
    cachePublicResponse(res);
    res.json({ success: true, apk: publicInfo });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Unable to load Android app release metadata.');
  }
});

router.get('/api/apk/download', async (req, res) => {
  try {
    const info = await resolveLatestApkInfo({ requestHost: getRequestHostname(req) });
    if (info.source === 'local' && info.localPath && fs.existsSync(info.localPath)) {
      const safeName = String(info.fileName || 'dailybikri.apk').replace(/[^a-zA-Z0-9._-]/g, '_');
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      if (info.sizeBytes) res.setHeader('Content-Length', String(info.sizeBytes));
      const stream = fs.createReadStream(info.localPath);
      stream.on('error', (streamErr) => {
        if (!res.headersSent) sendSafeError(res, streamErr, 500, 'Unable to stream APK download.');
        else res.destroy(streamErr);
      });
      stream.pipe(res);
      return;
    }
    if (info.hasDirectApk && info.directUrl && info.directUrl !== '/api/apk/download') {
      return res.redirect(302, info.directUrl);
    }
    return res.status(404).json({
      success: false,
      message: 'Direct APK file is not hosted on this server yet. Place an .apk in mobile/releases/ or set APK_DOWNLOAD_URL.'
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Unable to process APK download request.');
  }
});

router.get(['/api/pricing', '/api/subscription/plans'], (_req, res) => {
  cachePublicResponse(res);
  res.json({
    success: true,
    trialDays: TRIAL_DAYS,
    trialPlan: TRIAL_PLAN_DEFINITION,
    plans: SUBSCRIPTION_PLANS,
    moduleLabels: MODULE_LABELS
  });
});

router.get('/api/support', (_req, res) => {
  cachePublicResponse(res);
  res.json({ success: true, support: getPublicSupportConfig() });
});

router.get('/api/health', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({
    success: true,
    status: 'ok',
    databaseEngine: 'mysql',
    uptimeSeconds: Math.round(process.uptime()),
    region: process.env.VERCEL_REGION || process.env.FLY_REGION || process.env.REGION || '',
    instance: process.env.HOSTNAME || ''
  });
});

router.get('/api/ready', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    await connectDB();
    if (!isDbConnected()) {
      return res.status(503).json({ success: false, status: 'not_ready', database: 'disconnected' });
    }
    await pingDB(2000);
    return res.json({ success: true, status: 'ready', database: 'connected', engine: 'mysql' });
  } catch {
    return res.status(503).json({ success: false, status: 'not_ready', database: 'disconnected' });
  }
});

if (!SHOW_PUBLIC_PRICING_PAGE) {
  router.get(['/pricing', '/plans'], (_req, res) => res.redirect(302, '/'));
}

router.post('/api/jobs/run', async (req, res) => {
  try {
    const expectedSecret = getExpectedWorkerSecret();
    const providedSecret = String(req.headers['x-job-secret'] || '').trim();
    if (!expectedSecret || !providedSecret || providedSecret !== expectedSecret) {
      return res.status(401).json({ success: false, message: 'Unauthorized background job request.' });
    }
    const jobId = String(req.body?.jobId || '').trim();
    if (!jobId) return res.status(400).json({ success: false, message: 'jobId is required.' });
    const existing = await getBackgroundJob(jobId);
    if (!existing) return res.status(404).json({ success: false, message: 'Background job not found.' });
    if (existing.status === 'completed' || (Number(existing.attempts) || 0) >= (Number(existing.maxAttempts) || 3)) {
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

router.get('/api/jobs/failed', authenticateToken, requireRole('superAdmin'), async (req, res) => {
  try {
    const jobs = await listFailedBackgroundJobs({ limit: req.query.limit });
    res.json({ success: true, count: jobs.length, jobs: jobs.map(serializeBackgroundJob) });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Unable to list failed background jobs.');
  }
});

router.get('/api/jobs/:id', authenticateToken, async (req, res) => {
  try {
    const job = await getBackgroundJob(req.params.id);
    if (!job) return res.status(404).json({ success: false, message: 'Background job not found.' });
    const isOwner = job.userId && String(job.userId) === String(getStoreUserId(req.user));
    if (req.user.role !== 'superAdmin' && !isOwner) {
      return res.status(404).json({ success: false, message: 'Background job not found.' });
    }
    res.json({ success: true, job: serializeBackgroundJob(job) });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Unable to load background job status.');
  }
});

router.post('/api/support', supportSubmitLimiter, optionalAuth, async (req, res) => {
  try {
    const validated = validateSupportSubmission(req.body || {});
    if (validated.error) return res.status(400).json({ success: false, message: validated.error });
    const ticketNumber = generateSupportTicketNumber();
    const storeUserId = req.user ? getStoreUserId(req.user) : null;
    const saved = await usersRepo.createSupportRequest({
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
        payload: { ticketId: String(saved.id) },
        maxAttempts: 3
      });
    } catch (queueErr) {
      console.warn('[Support Desk Queue Warning]:', queueErr?.message || queueErr);
    }
    res.status(201).json({
      success: true,
      message: 'Support request submitted. Our team will respond shortly.',
      ticket: {
        id: saved.id,
        ticketNumber: saved.ticketNumber,
        topic: saved.topic,
        status: saved.status,
        createdAt: saved.createdAt || new Date()
      },
      notification: notificationJob
        ? { status: notificationJob.job.status || 'queued', jobId: String(notificationJob.job.id || ''), delivery: notificationJob.delivery }
        : { status: 'not_queued' }
    });
  } catch (err) {
    return sendSafeError(res, err, 500, 'Unable to submit support request right now.');
  }
});

export default router;
