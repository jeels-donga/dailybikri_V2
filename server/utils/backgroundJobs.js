import crypto from 'crypto';
import mongoose from 'mongoose';
import BackgroundJob from '../models/BackgroundJob.js';

const jobHandlers = new Map();
const memoryJobs = new Map();
const QSTASH_TIMEOUT_MS = 5000;

export function registerJobHandlers(handlers = {}) {
  jobHandlers.clear();
  Object.entries(handlers || {}).forEach(([type, handler]) => {
    if (type && typeof handler === 'function') jobHandlers.set(type, handler);
  });
}

function useMemoryStore() {
  return mongoose.connection.readyState !== 1;
}

function getQStashConfig() {
  const token = String(process.env.QSTASH_TOKEN || '').trim();
  const secret = String(process.env.JOB_WORKER_SECRET || '').trim();
  const qstashBase = String(process.env.QSTASH_URL || 'https://qstash.upstash.io').trim().replace(/\/+$/, '');
  let workerUrl = String(process.env.JOB_WORKER_URL || '').trim();
  if (!workerUrl) {
    const origin = String(
      process.env.APP_BASE_URL ||
      process.env.PUBLIC_APP_URL ||
      (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '')
    ).trim().replace(/\/+$/, '');
    if (origin) workerUrl = `${origin}/api/jobs/run`;
  }
  if (!token || !secret || !workerUrl || !qstashBase) return null;
  return { token, secret, workerUrl, qstashBase };
}

export function serializeBackgroundJob(job) {
  if (!job) return null;
  const source = typeof job.toJSON === 'function' ? job.toJSON() : job;
  return {
    id: String(source.id || source._id || ''),
    type: source.type || '',
    status: source.status || 'queued',
    attempts: Number(source.attempts) || 0,
    maxAttempts: Number(source.maxAttempts) || 3,
    lastError: source.lastError || '',
    result: source.result ?? null,
    startedAt: source.startedAt || null,
    completedAt: source.completedAt || null,
    createdAt: source.createdAt || null
  };
}

function cloneJob(job) {
  if (!job) return null;
  return {
    ...job,
    id: String(job.id || job._id || ''),
    payload: job.payload && typeof job.payload === 'object' ? { ...job.payload } : job.payload
  };
}

async function createJobRecord(data) {
  if (useMemoryStore()) {
    const now = new Date();
    const id = `mem_${crypto.randomUUID()}`;
    const record = {
      ...data,
      id,
      _id: id,
      status: 'queued',
      attempts: 0,
      lastError: '',
      result: null,
      startedAt: null,
      completedAt: null,
      createdAt: now,
      updatedAt: now
    };
    memoryJobs.set(id, record);
    return record;
  }
  return BackgroundJob.create(data);
}

export async function getBackgroundJob(jobId) {
  const id = String(jobId || '').trim();
  if (!id) return null;
  if (useMemoryStore()) return cloneJob(memoryJobs.get(id));
  if (!mongoose.Types.ObjectId.isValid(id)) return null;
  return BackgroundJob.findById(id);
}

async function persistJobRecord(job) {
  if (!job) return null;
  if (useMemoryStore() || String(job.id || '').startsWith('mem_')) {
    const id = String(job.id || job._id || '');
    const existing = memoryJobs.get(id) || {};
    const next = { ...existing, ...cloneJob(job), id, _id: id, updatedAt: new Date() };
    memoryJobs.set(id, next);
    return next;
  }
  if (typeof job.save === 'function') {
    await job.save();
    return job;
  }
  return job;
}

async function publishJobToQStash(job, config) {
  const id = String(job.id || job._id || '');
  const retries = Math.max(0, (Number(job.maxAttempts) || 3) - 1);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), QSTASH_TIMEOUT_MS);
  try {
    const response = await fetch(`${config.qstashBase}/v2/publish/${config.workerUrl}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.token}`,
        'Content-Type': 'application/json',
        'Upstash-Retries': String(retries),
        'Upstash-Forward-x-job-secret': config.secret
      },
      body: JSON.stringify({ jobId: id }),
      signal: controller.signal
    });
    if (!response.ok) {
      throw new Error(`QStash publish failed (${response.status})`);
    }
    let messageId = '';
    try {
      const payload = await response.json();
      messageId = String(payload?.messageId || payload?.message_id || '');
    } catch {
      messageId = '';
    }
    return messageId;
  } finally {
    clearTimeout(timer);
  }
}

function scheduleInlineJob(jobId) {
  const run = async () => {
    const job = await getBackgroundJob(jobId);
    const maxAttempts = Math.max(1, Number(job?.maxAttempts) || 3);
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      try {
        await executeJobAttempt(jobId);
        return;
      } catch {
        const current = await getBackgroundJob(jobId);
        if (!current || Number(current.attempts) >= Number(current.maxAttempts || maxAttempts)) return;
      }
    }
  };
  setImmediate(() => {
    run().catch(() => {});
  });
}

export async function enqueueBackgroundJob({
  type,
  userId = null,
  payload = {},
  maxAttempts = 3
}) {
  const cleanType = String(type || '').trim();
  if (!cleanType) throw new Error('Background job type is required');
  if (!jobHandlers.has(cleanType)) {
    throw new Error(`No background job handler registered for ${cleanType}`);
  }

  const job = await createJobRecord({
    type: cleanType,
    userId: userId || null,
    payload: payload || {},
    maxAttempts: Math.max(1, Number(maxAttempts) || 3)
  });
  const jobId = String(job.id || job._id || '');
  const qstashConfig = getQStashConfig();

  if (qstashConfig) {
    try {
      const messageId = await publishJobToQStash(job, qstashConfig);
      if (messageId) {
        job.qstashMessageId = messageId;
        await persistJobRecord(job);
      }
      return { job, delivery: 'qstash' };
    } catch (err) {
      job.lastError = `Queue delivery failed, running inline: ${err.message}`;
      await persistJobRecord(job);
    }
  }

  if (mongoose.connection.readyState === 1) {
    scheduleInlineJob(jobId);
  }
  return { job, delivery: 'inline' };
}

export async function executeJobAttempt(jobId) {
  const job = await getBackgroundJob(jobId);
  if (!job) throw new Error('Background job not found');
  if (job.status === 'completed') return { job, alreadyCompleted: true };
  const attempts = Number(job.attempts) || 0;
  const maxAttempts = Math.max(1, Number(job.maxAttempts) || 3);
  if (attempts >= maxAttempts) return { job, exhausted: true };

  job.attempts = attempts + 1;
  job.status = 'running';
  job.startedAt = job.startedAt || new Date();
  job.lastError = '';
  await persistJobRecord(job);

  try {
    const handler = jobHandlers.get(job.type);
    if (!handler) throw new Error(`No background job handler registered for ${job.type}`);
    const result = await handler(job.payload || {}, job);
    job.status = 'completed';
    job.result = result ?? null;
    job.completedAt = new Date();
    job.lastError = '';
    await persistJobRecord(job);
    return { job };
  } catch (err) {
    job.status = 'failed';
    job.lastError = String(err?.message || err || 'Background job failed').slice(0, 2000);
    job.completedAt = null;
    await persistJobRecord(job);
    throw err;
  }
}

export async function listFailedBackgroundJobs({ limit = 100 } = {}) {
  const safeLimit = Math.min(500, Math.max(1, Number(limit) || 100));
  if (useMemoryStore()) {
    return Array.from(memoryJobs.values())
      .filter((job) => job.status === 'failed')
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
      .slice(0, safeLimit)
      .map(cloneJob);
  }
  return BackgroundJob.find({ status: 'failed' })
    .sort({ createdAt: -1 })
    .limit(safeLimit);
}

export function getExpectedWorkerSecret() {
  return String(process.env.JOB_WORKER_SECRET || '').trim();
}
