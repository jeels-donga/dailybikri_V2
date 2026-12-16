import { exec, query, queryOne } from '../config/db.js';
import { ensureId, isValidId } from '../lib/ids.js';
import {
  addTimestamps,
  buildInClause,
  fromMysqlDate,
  parseJson,
  str,
  toInt,
  toJson,
  toMysqlDate,
  toNum,
  trimmedStr
} from '../lib/sql.js';

export function mapSubscription(row) {
  if (!row) return null;
  return {
    id: str(row.id),
    _id: str(row.id),
    userId: str(row.user_id),
    planTier: str(row.plan_tier, 'trial'),
    billingCycle: str(row.billing_cycle, 'trial_15d'),
    priceInr: toNum(row.price_inr, 0),
    status: str(row.status, 'trial'),
    trialDays: toInt(row.trial_days, 15),
    trialStartsAt: fromMysqlDate(row.trial_starts_at),
    trialEndsAt: fromMysqlDate(row.trial_ends_at),
    startsAt: fromMysqlDate(row.starts_at),
    endsAt: fromMysqlDate(row.ends_at),
    activatedBy: row.activated_by || null,
    activatedAt: fromMysqlDate(row.activated_at),
    paymentReference: str(row.payment_reference),
    notes: str(row.notes),
    history: parseJson(row.history_json, []) || [],
    ...addTimestamps(row)
  };
}

export async function findSubscriptionByUserId(userId) {
  if (!isValidId(userId)) return null;
  return mapSubscription(await queryOne('SELECT * FROM subscriptions WHERE user_id = ?', [String(userId)]));
}

export async function findSubscriptionsByUserIds(userIds = []) {
  const inClause = buildInClause(userIds.map(String));
  if (inClause.empty) return [];
  const rows = await query(`SELECT * FROM subscriptions WHERE user_id IN ${inClause.sql}`, inClause.params);
  return rows.map(mapSubscription);
}

export async function createSubscription(data) {
  const id = ensureId(data.id);
  const now = new Date();
  await exec(
    `INSERT INTO subscriptions
      (id, user_id, plan_tier, billing_cycle, price_inr, status, trial_days, trial_starts_at, trial_ends_at,
       starts_at, ends_at, activated_by, activated_at, payment_reference, notes, history_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      String(data.userId),
      str(data.planTier, 'trial'),
      str(data.billingCycle, 'trial_15d'),
      toNum(data.priceInr, 0),
      str(data.status, 'trial'),
      toInt(data.trialDays, 15),
      toMysqlDate(data.trialStartsAt || now),
      toMysqlDate(data.trialEndsAt || now),
      toMysqlDate(data.startsAt || now),
      toMysqlDate(data.endsAt || now),
      data.activatedBy || null,
      toMysqlDate(data.activatedAt),
      trimmedStr(data.paymentReference),
      trimmedStr(data.notes),
      toJson(Array.isArray(data.history) ? data.history : []),
      toMysqlDate(data.createdAt || now),
      toMysqlDate(data.updatedAt || now)
    ]
  );
  return findSubscriptionByUserId(data.userId);
}

export async function updateSubscription(id, patch = {}) {
  if (!isValidId(id)) return null;
  const sets = [];
  const params = [];
  const add = (col, val) => { sets.push(`${col} = ?`); params.push(val); };
  if (patch.planTier !== undefined) add('plan_tier', str(patch.planTier));
  if (patch.billingCycle !== undefined) add('billing_cycle', str(patch.billingCycle));
  if (patch.priceInr !== undefined) add('price_inr', toNum(patch.priceInr, 0));
  if (patch.status !== undefined) add('status', str(patch.status));
  if (patch.trialDays !== undefined) add('trial_days', toInt(patch.trialDays, 15));
  if (patch.trialStartsAt !== undefined) add('trial_starts_at', toMysqlDate(patch.trialStartsAt));
  if (patch.trialEndsAt !== undefined) add('trial_ends_at', toMysqlDate(patch.trialEndsAt));
  if (patch.startsAt !== undefined) add('starts_at', toMysqlDate(patch.startsAt));
  if (patch.endsAt !== undefined) add('ends_at', toMysqlDate(patch.endsAt));
  if (patch.activatedBy !== undefined) add('activated_by', patch.activatedBy || null);
  if (patch.activatedAt !== undefined) add('activated_at', toMysqlDate(patch.activatedAt));
  if (patch.paymentReference !== undefined) add('payment_reference', trimmedStr(patch.paymentReference));
  if (patch.notes !== undefined) add('notes', trimmedStr(patch.notes));
  if (patch.history !== undefined) add('history_json', toJson(Array.isArray(patch.history) ? patch.history : []));
  if (sets.length === 0) {
    return mapSubscription(await queryOne('SELECT * FROM subscriptions WHERE id = ?', [String(id)]));
  }
  sets.push('updated_at = ?');
  params.push(toMysqlDate(new Date()));
  params.push(String(id));
  await exec(`UPDATE subscriptions SET ${sets.join(', ')} WHERE id = ?`, params);
  return mapSubscription(await queryOne('SELECT * FROM subscriptions WHERE id = ?', [String(id)]));
}

// --- Subscription Requests ---

export function mapSubscriptionRequest(row) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    requestedBy: str(row.requested_by),
    storeName: str(row.store_name),
    ownerName: str(row.owner_name),
    ownerUsername: str(row.owner_username),
    ownerEmail: str(row.owner_email),
    ownerPhone: str(row.owner_phone),
    planTier: str(row.plan_tier),
    billingCycle: str(row.billing_cycle),
    priceInr: toNum(row.price_inr, 0),
    durationMonths: toInt(row.duration_months, 0),
    durationDays: toInt(row.duration_days, 0),
    paymentReference: str(row.payment_reference),
    note: str(row.note),
    status: str(row.status, 'pending'),
    reviewedBy: row.reviewed_by || null,
    reviewedAt: fromMysqlDate(row.reviewed_at),
    rejectionReason: str(row.rejection_reason),
    ...addTimestamps(row)
  };
}

export async function findSubscriptionRequestById(id) {
  if (!isValidId(id)) return null;
  return mapSubscriptionRequest(
    await queryOne('SELECT * FROM subscription_requests WHERE id = ?', [String(id)])
  );
}

export async function listSubscriptionRequestsByUser(userId) {
  const rows = await query(
    'SELECT * FROM subscription_requests WHERE user_id = ? ORDER BY created_at DESC',
    [String(userId)]
  );
  return rows.map(mapSubscriptionRequest);
}

export async function listAllSubscriptionRequests({ status = '' } = {}) {
  if (status) {
    const rows = await query(
      'SELECT * FROM subscription_requests WHERE status = ? ORDER BY created_at DESC',
      [String(status)]
    );
    return rows.map(mapSubscriptionRequest);
  }
  const rows = await query('SELECT * FROM subscription_requests ORDER BY created_at DESC');
  return rows.map(mapSubscriptionRequest);
}

export async function findPendingRequestForUser(userId) {
  return mapSubscriptionRequest(
    await queryOne(
      "SELECT * FROM subscription_requests WHERE user_id = ? AND status = 'pending' LIMIT 1",
      [String(userId)]
    )
  );
}

export async function createSubscriptionRequest(data) {
  const id = ensureId(data.id);
  const now = new Date();
  await exec(
    `INSERT INTO subscription_requests
      (id, user_id, requested_by, store_name, owner_name, owner_username, owner_email, owner_phone,
       plan_tier, billing_cycle, price_inr, duration_months, duration_days, payment_reference, note,
       status, reviewed_by, reviewed_at, rejection_reason, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      String(data.userId),
      String(data.requestedBy || data.userId),
      trimmedStr(data.storeName),
      trimmedStr(data.ownerName),
      trimmedStr(data.ownerUsername),
      trimmedStr(data.ownerEmail),
      trimmedStr(data.ownerPhone),
      str(data.planTier),
      str(data.billingCycle),
      toNum(data.priceInr, 0),
      toInt(data.durationMonths, 0),
      toInt(data.durationDays, 0),
      trimmedStr(data.paymentReference),
      trimmedStr(data.note),
      str(data.status, 'pending'),
      data.reviewedBy || null,
      toMysqlDate(data.reviewedAt),
      trimmedStr(data.rejectionReason),
      toMysqlDate(data.createdAt || now),
      toMysqlDate(data.updatedAt || now)
    ]
  );
  return findSubscriptionRequestById(id);
}

export async function updateSubscriptionRequest(id, patch = {}) {
  if (!isValidId(id)) return null;
  const sets = [];
  const params = [];
  const add = (col, val) => { sets.push(`${col} = ?`); params.push(val); };
  if (patch.status !== undefined) add('status', str(patch.status));
  if (patch.reviewedBy !== undefined) add('reviewed_by', patch.reviewedBy || null);
  if (patch.reviewedAt !== undefined) add('reviewed_at', toMysqlDate(patch.reviewedAt));
  if (patch.rejectionReason !== undefined) add('rejection_reason', trimmedStr(patch.rejectionReason));
  if (patch.paymentReference !== undefined) add('payment_reference', trimmedStr(patch.paymentReference));
  if (patch.note !== undefined) add('note', trimmedStr(patch.note));
  if (sets.length === 0) return findSubscriptionRequestById(id);
  sets.push('updated_at = ?');
  params.push(toMysqlDate(new Date()));
  params.push(String(id));
  await exec(`UPDATE subscription_requests SET ${sets.join(', ')} WHERE id = ?`, params);
  return findSubscriptionRequestById(id);
}

export async function deleteSubscriptionRequestById(id, userId = null) {
  if (!isValidId(id)) return false;
  const sql = userId
    ? 'DELETE FROM subscription_requests WHERE id = ? AND user_id = ?'
    : 'DELETE FROM subscription_requests WHERE id = ?';
  const params = userId ? [String(id), String(userId)] : [String(id)];
  const result = await exec(sql, params);
  return Number(result?.affectedRows || 0) > 0;
}
