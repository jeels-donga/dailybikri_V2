import crypto from 'crypto';
import { exec, isDbConnected, query, queryOne } from '../config/db.js';
import { isValidId, newId } from './ids.js';
import { fromMysqlDate, parseJson, toJson, toMysqlDate } from './sql.js';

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
  return !isDbConnected();
}

function mapJobRow(row) {
  if (!row) return null;
  return {
    id: String(row.id),
    type: row.type || '',
    status: row.status || 'queued',
    userId: row.user_id || null,
    payload: parseJson(row.payload_json, {}) || {},
    attempts: Number(row.attempts) || 0,
    maxAttempts: Number(row.max_attempts) || 3,
    lastError: row.last_error || '',
    result: parseJson(row.result_json, null),
    startedAt: fromMysqlDate(row.started_at),
    completedAt: fromMysqlDate(row.completed_at),
    qstashMessageId: row.qstash_message_id || '',
    createdAt: fromMysqlDate(row.created_at),
    updatedAt: fromMysqlDate(row.updated_at)
  };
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
  return {
    id: String(job.id || ''),
    type: job.type || '',
    status: job.status || 'queued',
    attempts: Number(job.attempts) || 0,
    maxAttempts: Number(job.maxAttempts) || 3,
    lastError: job.lastError || '',
    result: job.result ?? null,
    startedAt: job.startedAt || null,
    completedAt: job.completedAt || null,
    createdAt: job.createdAt || null
  };
}

function cloneJob(job) {
  if (!job) return null;
  return {
    ...job,
    id: String(job.id || ''),
    payload: job.payload && typeof job.payload === 'object' ? { ...job.payload } : job.payload
  };
}

async function createJobRecord(data) {
  const now = new Date();
  if (useMemoryStore()) {
    const id = `mem_${crypto.randomUUID()}`;
    const record = {
      id,
      type: data.type,
      status: 'queued',
      userId: data.userId || null,
      payload: data.payload || {},
      attempts: 0,
      maxAttempts: data.maxAttempts || 3,
      lastError: '',
      result: null,
      startedAt: null,
      completedAt: null,
      qstashMessageId: '',
      createdAt: now,
      updatedAt: now
    };
    memoryJobs.set(id, record);
    return record;
  }
  const id = newId();
  await exec(
    `INSERT INTO background_jobs
       (id, type, status, user_id, payload_json, attempts, max_attempts, last_error, result_json, started_at, completed_at, qstash_message_id, created_at, updated_at)
     VALUES (?, ?, 'queued', ?, ?, 0, ?, '', NULL, NULL, NULL, '', ?, ?)`,
    [
      id,
      data.type,
      data.userId || null,
      toJson(data.payload || {}),
      Math.max(1, Number(data.maxAttempts) || 3),
      toMysqlDate(now),
      toMysqlDate(now)
    ]
  );
  return getBackgroundJob(id);
}

export async function getBackgroundJob(jobId) {
  const id = String(jobId || '').trim();
  if (!id) return null;
  if (useMemoryStore() || id.startsWith('mem_')) return cloneJob(memoryJobs.get(id));
  if (!isValidId(id)) return null;
  const row = await queryOne('SELECT * FROM background_jobs WHERE id = ?', [id]);
  return mapJobRow(row);
}

async function persistJobRecord(job) {
  if (!job) return null;
  const now = new Date();
  if (useMemoryStore() || String(job.id || '').startsWith('mem_')) {
    const id = String(job.id || '');
    const existing = memoryJobs.get(id) || {};
    const next = { ...existing, ...cloneJob(job), id, updatedAt: now };
    memoryJobs.set(id, next);
    return next;
  }
  await exec(
    `UPDATE background_jobs
     SET status = ?, attempts = ?, max_attempts = ?, last_error = ?, result_json = ?,
         started_at = ?, completed_at = ?, qstash_message_id = ?, updated_at = ?
     WHERE id = ?`,
    [
      job.status,
      Number(job.attempts) || 0,
      Math.max(1, Number(job.maxAttempts) || 3),
      String(job.lastError || ''),
      job.result === null || job.result === undefined ? null : toJson(job.result),
      toMysqlDate(job.startedAt),
      toMysqlDate(job.completedAt),
      String(job.qstashMessageId || ''),
      toMysqlDate(now),
      job.id
    ]
  );
  job.updatedAt = now;
  return job;
}

async function publishJobToQStash(job, config) {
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
      body: JSON.stringify({ jobId: String(job.id) }),
      signal: controller.signal
    });
    if (!response.ok) {
      throw new Error(`QStash publish failed (${response.status})`);
    }
    try {
      const payload = await response.json();
      return String(payload?.messageId || payload?.message_id || '');
    } catch {
      return '';
    }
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

export async function enqueueBackgroundJob({ type, userId = null, payload = {}, maxAttempts = 3 }) {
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

  if (isDbConnected()) {
    scheduleInlineJob(job.id);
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
  const rows = await query(
    `SELECT * FROM background_jobs WHERE status = 'failed' ORDER BY created_at DESC LIMIT ${safeLimit}`
  );
  return rows.map(mapJobRow);
}

export function getExpectedWorkerSecret() {
  return String(process.env.JOB_WORKER_SECRET || '').trim();
}
