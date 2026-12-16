import { exec, isDbConnected, queryOne } from '../config/db.js';
import { fromMysqlDate, toMysqlDate } from './sql.js';

export function createRateLimiter({
  windowMs = 15 * 60 * 1000,
  max = 20,
  keyPrefix = 'api',
  message = 'Too many requests. Please try again later.',
  skipSuccessful = false,
  isStoreConnected = () => isDbConnected()
} = {}) {
  const hits = new Map();

  function pruneExpired(now) {
    if (hits.size < 2000) return;
    for (const [k, entry] of hits.entries()) {
      if (now >= entry.resetAt) hits.delete(k);
    }
    if (hits.size >= 5000) {
      const oldestKey = hits.keys().next().value;
      if (oldestKey) hits.delete(oldestKey);
    }
  }

  function rejectTooMany(res, resetAtMs, now) {
    const retryAfterSeconds = Math.max(1, Math.ceil((resetAtMs - now) / 1000));
    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', '0');
    res.setHeader('Retry-After', String(retryAfterSeconds));
    return res.status(429).json({
      success: false,
      retryAfterSeconds,
      message
    });
  }

  function applyInMemoryLimiter(req, res, next, key, now) {
    pruneExpired(now);
    let entry = hits.get(key);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    if (entry.count >= max) {
      return rejectTooMany(res, entry.resetAt, now);
    }
    if (skipSuccessful) {
      res.on('finish', () => {
        if (res.statusCode >= 400) {
          const current = hits.get(key);
          if (current && Date.now() < current.resetAt) current.count += 1;
        }
      });
    } else {
      entry.count += 1;
    }
    res.setHeader('RateLimit-Limit', String(max));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, max - entry.count)));
    return next();
  }

  async function incrementPersistentCounter(key, nowDate, nextResetDate) {
    await exec(
      `INSERT INTO rate_limits (rate_key, hit_count, reset_at)
       VALUES (?, 1, ?)
       ON DUPLICATE KEY UPDATE
         hit_count = IF(reset_at <= ?, 1, hit_count + 1),
         reset_at = IF(reset_at <= ?, ?, reset_at)`,
      [key, toMysqlDate(nextResetDate), toMysqlDate(nowDate), toMysqlDate(nowDate), toMysqlDate(nextResetDate)]
    );
    return queryOne(
      'SELECT rate_key, hit_count, reset_at FROM rate_limits WHERE rate_key = ?',
      [key]
    );
  }

  return async function rateLimitMiddleware(req, res, next) {
    if (process.env.NODE_ENV === 'test' && process.env.ENFORCE_RATE_LIMIT_IN_TEST !== 'true') {
      return next();
    }

    const now = Date.now();
    const clientIp = String(req.ip || req.socket?.remoteAddress || 'unknown').trim();
    const key = `${keyPrefix}:${clientIp}`.slice(0, 191);

    if (typeof isStoreConnected === 'function' && isStoreConnected()) {
      try {
        const nowDate = new Date(now);
        const nextResetDate = new Date(now + windowMs);

        if (skipSuccessful) {
          await exec(
            'UPDATE rate_limits SET hit_count = 0, reset_at = ? WHERE rate_key = ? AND reset_at <= ?',
            [toMysqlDate(nextResetDate), key, toMysqlDate(nowDate)]
          );
          const current = await queryOne(
            'SELECT hit_count, reset_at FROM rate_limits WHERE rate_key = ?',
            [key]
          );
          const resetAtDate = fromMysqlDate(current?.reset_at);
          const resetAtMs = resetAtDate ? resetAtDate.getTime() : now + windowMs;
          const currentCount = current && resetAtMs > now ? Number(current.hit_count || 0) : 0;

          if (currentCount >= max) {
            return rejectTooMany(res, resetAtMs, now);
          }

          res.on('finish', () => {
            if (res.statusCode >= 400) {
              const finishNow = new Date();
              const finishReset = new Date(finishNow.getTime() + windowMs);
              incrementPersistentCounter(key, finishNow, finishReset).catch(() => {});
            }
          });

          res.setHeader('RateLimit-Limit', String(max));
          res.setHeader('RateLimit-Remaining', String(Math.max(0, max - currentCount)));
          return next();
        }

        const doc = await incrementPersistentCounter(key, nowDate, nextResetDate);
        const count = Number(doc?.hit_count || 0);
        const resetAtDate = fromMysqlDate(doc?.reset_at);
        const resetAtMs = resetAtDate ? resetAtDate.getTime() : now + windowMs;

        if (count > max) {
          return rejectTooMany(res, resetAtMs, now);
        }

        res.setHeader('RateLimit-Limit', String(max));
        res.setHeader('RateLimit-Remaining', String(Math.max(0, max - count)));
        return next();
      } catch (err) {
        console.warn('[mysql-rate-limit] persistent store fallback:', err?.message || err);
      }
    }

    return applyInMemoryLimiter(req, res, next, key, now);
  };
}

export async function pruneExpiredRateLimits(now = new Date()) {
  if (!isDbConnected()) return 0;
  const result = await exec('DELETE FROM rate_limits WHERE reset_at <= ?', [toMysqlDate(now)]);
  return Number(result?.affectedRows || 0);
}
