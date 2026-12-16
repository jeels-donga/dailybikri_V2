import crypto from 'crypto';
import { exec, isDbConnected, queryOne } from '../config/db.js';
import { toMysqlDate } from './sql.js';
import { isDuplicateKeyError } from './errors.js';

const INSTANCE_ID = `${process.env.HOSTNAME || 'node'}-${process.pid}-${crypto.randomUUID()}`;

export async function acquireSchedulerLock(name, ttlMs = 10 * 60 * 1000) {
  if (!name || !isDbConnected()) return null;
  const now = new Date();
  const lockedUntil = new Date(now.getTime() + Math.max(1000, Number(ttlMs) || 0));

  try {
    await exec(
      `INSERT INTO scheduler_locks (lock_name, owner, locked_until, updated_at)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         owner = IF(locked_until IS NULL OR locked_until <= ?, VALUES(owner), owner),
         updated_at = IF(locked_until IS NULL OR locked_until <= ?, VALUES(updated_at), updated_at),
         locked_until = IF(locked_until IS NULL OR locked_until <= ?, VALUES(locked_until), locked_until)`,
      [
        name,
        INSTANCE_ID,
        toMysqlDate(lockedUntil),
        toMysqlDate(now),
        toMysqlDate(now),
        toMysqlDate(now),
        toMysqlDate(now)
      ]
    );
    const row = await queryOne(
      'SELECT owner FROM scheduler_locks WHERE lock_name = ?',
      [name]
    );
    return row?.owner === INSTANCE_ID ? INSTANCE_ID : null;
  } catch (err) {
    if (isDuplicateKeyError(err)) return null;
    throw err;
  }
}

export async function releaseSchedulerLock(name, owner) {
  if (!name || !owner || !isDbConnected()) return false;
  const result = await exec(
    'DELETE FROM scheduler_locks WHERE lock_name = ? AND owner = ?',
    [name, owner]
  );
  return Number(result?.affectedRows || 0) > 0;
}
