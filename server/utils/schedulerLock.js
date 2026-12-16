import crypto from 'crypto';
import mongoose from 'mongoose';

const INSTANCE_ID = `${process.env.HOSTNAME || 'node'}-${process.pid}-${crypto.randomUUID()}`;

/**
 * Acquire a short-lived lock in MongoDB so only one instance runs a scheduled task.
 * The lock expires automatically if the owning process crashes.
 */
export async function acquireSchedulerLock(name, ttlMs = 10 * 60 * 1000) {
  if (!name || mongoose.connection.readyState !== 1) return null;
  const collection = mongoose.connection.collection('scheduler_locks');
  const now = new Date();
  const lockedUntil = new Date(now.getTime() + Math.max(1000, Number(ttlMs) || 0));

  try {
    const result = await collection.findOneAndUpdate(
      {
        _id: name,
        $or: [
          { lockedUntil: { $lte: now } },
          { lockedUntil: null },
          { lockedUntil: { $exists: false } }
        ]
      },
      {
        $set: {
          lockedUntil,
          owner: INSTANCE_ID,
          updatedAt: now
        }
      },
      { upsert: true, returnDocument: 'after' }
    );
    const doc = result?.value || result;
    return doc?.owner === INSTANCE_ID ? INSTANCE_ID : null;
  } catch (err) {
    if (err?.code === 11000) return null;
    throw err;
  }
}

export async function releaseSchedulerLock(name, owner) {
  if (!name || !owner || mongoose.connection.readyState !== 1) return false;
  const collection = mongoose.connection.collection('scheduler_locks');
  const result = await collection.deleteOne({ _id: name, owner });
  return Number(result?.deletedCount) > 0;
}
