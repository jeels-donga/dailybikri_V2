import bcrypt from 'bcryptjs';
import { exec, query, queryOne } from '../config/db.js';
import { ensureId, isValidId } from '../lib/ids.js';
import {
  addTimestamps,
  buildInClause,
  fromMysqlDate,
  nullableStr,
  str,
  toBool,
  toInt,
  toMysqlDate,
  toTinyInt,
  trimmedStr
} from '../lib/sql.js';

export function mapUser(row) {
  if (!row) return null;
  return {
    id: str(row.id),
    _id: str(row.id),
    name: str(row.name),
    username: str(row.username),
    email: str(row.email),
    clerkUserId: str(row.clerk_user_id),
    password: str(row.password_hash),
    role: str(row.role, 'cashier'),
    ownerId: row.owner_id || null,
    createdBy: row.created_by || null,
    approvedBy: row.approved_by || null,
    approvedAt: fromMysqlDate(row.approved_at),
    phone: str(row.phone),
    emailVerified: toBool(row.email_verified, false),
    phoneVerified: toBool(row.phone_verified, false),
    isVerified: toBool(row.is_verified, true),
    verifiedAt: fromMysqlDate(row.verified_at),
    isActive: toBool(row.is_active, true),
    failedLoginAttempts: toInt(row.failed_login_attempts, 0),
    lockUntil: fromMysqlDate(row.lock_until),
    ...addTimestamps(row)
  };
}

export function sanitizeUser(user) {
  if (!user) return null;
  const { password, _id, failedLoginAttempts, lockUntil, ...rest } = user;
  return { ...rest, id: str(user.id || _id) };
}

export async function compareUserPassword(user, candidatePassword) {
  if (!user?.password || !candidatePassword) return false;
  return bcrypt.compare(String(candidatePassword), String(user.password));
}

export async function findUserById(id) {
  if (!isValidId(id)) return null;
  return mapUser(await queryOne('SELECT * FROM users WHERE id = ?', [String(id)]));
}

export async function findUserByUsername(username) {
  const clean = trimmedStr(username).toLowerCase();
  if (!clean) return null;
  return mapUser(await queryOne('SELECT * FROM users WHERE username = ?', [clean]));
}

export async function findUserByEmail(email) {
  const clean = trimmedStr(email).toLowerCase();
  if (!clean) return null;
  return mapUser(await queryOne('SELECT * FROM users WHERE email = ?', [clean]));
}

export async function findUserByClerkId(clerkUserId) {
  const clean = trimmedStr(clerkUserId);
  if (!clean) return null;
  return mapUser(await queryOne('SELECT * FROM users WHERE clerk_user_id = ?', [clean]));
}

export async function findUserByLoginIdentifier(identifier) {
  const clean = trimmedStr(identifier).toLowerCase();
  if (!clean) return null;
  return mapUser(
    await queryOne(
      'SELECT * FROM users WHERE username = ? OR email = ? LIMIT 1',
      [clean, clean]
    )
  );
}

export async function findUsersByPhones(variants = []) {
  const inClause = buildInClause(variants);
  if (inClause.empty) return [];
  const rows = await query(`SELECT * FROM users WHERE phone IN ${inClause.sql}`, inClause.params);
  return rows.map(mapUser);
}

export async function findFirstByRole(role) {
  return mapUser(await queryOne('SELECT * FROM users WHERE role = ? LIMIT 1', [String(role)]));
}

export async function listUsersByRoles(roles = []) {
  const inClause = buildInClause(roles);
  if (inClause.empty) return [];
  const rows = await query(
    `SELECT * FROM users WHERE role IN ${inClause.sql} ORDER BY created_at DESC`,
    inClause.params
  );
  return rows.map(mapUser);
}

export async function listStoreUsers(storeUserId) {
  const rows = await query(
    'SELECT * FROM users WHERE id = ? OR owner_id = ? OR created_by = ? ORDER BY created_at DESC',
    [String(storeUserId), String(storeUserId), String(storeUserId)]
  );
  return rows.map(mapUser);
}

export async function listAllUsers() {
  const rows = await query('SELECT * FROM users ORDER BY created_at DESC');
  return rows.map(mapUser);
}

export async function countUsers() {
  const row = await queryOne('SELECT COUNT(*) AS cnt FROM users');
  return toInt(row?.cnt, 0);
}

export async function createUser(data) {
  const id = ensureId(data.id);
  const now = new Date();
  let passwordHash = str(data.passwordHash ?? data.password ?? '');
  if (passwordHash && !data.skipPasswordHash && !data.passwordHash) {
    const salt = await bcrypt.genSalt(10);
    passwordHash = await bcrypt.hash(passwordHash, salt);
  }
  await exec(
    `INSERT INTO users
      (id, name, username, email, clerk_user_id, password_hash, role, owner_id, created_by, approved_by, approved_at,
       phone, email_verified, phone_verified, is_verified, verified_at, is_active, failed_login_attempts, lock_until,
       created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      trimmedStr(data.name),
      trimmedStr(data.username).toLowerCase(),
      nullableStr(trimmedStr(data.email).toLowerCase()),
      nullableStr(data.clerkUserId),
      passwordHash,
      str(data.role, 'cashier'),
      data.ownerId || null,
      data.createdBy || null,
      data.approvedBy || null,
      toMysqlDate(data.approvedAt),
      trimmedStr(data.phone),
      toTinyInt(data.emailVerified, 0),
      toTinyInt(data.phoneVerified, 0),
      toTinyInt(data.isVerified, 1),
      toMysqlDate(data.verifiedAt),
      toTinyInt(data.isActive, 1),
      toInt(data.failedLoginAttempts, 0),
      toMysqlDate(data.lockUntil),
      toMysqlDate(data.createdAt || now),
      toMysqlDate(data.updatedAt || now)
    ]
  );
  return findUserById(id);
}

export async function updateUser(id, patch = {}, { skipPasswordHash = false } = {}) {
  if (!isValidId(id)) return null;
  const sets = [];
  const params = [];
  const add = (col, val) => {
    sets.push(`${col} = ?`);
    params.push(val);
  };

  if (patch.name !== undefined) add('name', trimmedStr(patch.name));
  if (patch.username !== undefined) add('username', trimmedStr(patch.username).toLowerCase());
  if (patch.email !== undefined) add('email', nullableStr(trimmedStr(patch.email).toLowerCase()));
  if (patch.clerkUserId !== undefined) add('clerk_user_id', nullableStr(patch.clerkUserId));
  if (patch.passwordHash !== undefined) {
    add('password_hash', str(patch.passwordHash));
  } else if (patch.password !== undefined) {
    if (!patch.password) {
      add('password_hash', '');
    } else if (skipPasswordHash) {
      add('password_hash', str(patch.password));
    } else {
      const salt = await bcrypt.genSalt(10);
      add('password_hash', await bcrypt.hash(String(patch.password), salt));
    }
  }
  if (patch.role !== undefined) add('role', str(patch.role));
  if (patch.ownerId !== undefined) add('owner_id', patch.ownerId || null);
  if (patch.createdBy !== undefined) add('created_by', patch.createdBy || null);
  if (patch.approvedBy !== undefined) add('approved_by', patch.approvedBy || null);
  if (patch.approvedAt !== undefined) add('approved_at', toMysqlDate(patch.approvedAt));
  if (patch.phone !== undefined) add('phone', trimmedStr(patch.phone));
  if (patch.emailVerified !== undefined) add('email_verified', toTinyInt(patch.emailVerified));
  if (patch.phoneVerified !== undefined) add('phone_verified', toTinyInt(patch.phoneVerified));
  if (patch.isVerified !== undefined) add('is_verified', toTinyInt(patch.isVerified));
  if (patch.verifiedAt !== undefined) add('verified_at', toMysqlDate(patch.verifiedAt));
  if (patch.isActive !== undefined) add('is_active', toTinyInt(patch.isActive));
  if (patch.failedLoginAttempts !== undefined) add('failed_login_attempts', toInt(patch.failedLoginAttempts, 0));
  if (patch.lockUntil !== undefined) add('lock_until', toMysqlDate(patch.lockUntil));

  if (sets.length === 0) return findUserById(id);
  sets.push('updated_at = ?');
  params.push(toMysqlDate(new Date()));
  params.push(String(id));

  await exec(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, params);
  return findUserById(id);
}

export async function deleteUserById(id) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM users WHERE id = ?', [String(id)]);
  return Number(result?.affectedRows || 0) > 0;
}

// --- Pending Registrations ---

export function mapPendingRegistration(row) {
  if (!row) return null;
  return {
    id: str(row.id),
    _id: str(row.id),
    name: str(row.name),
    username: str(row.username),
    email: str(row.email),
    clerkUserId: str(row.clerk_user_id),
    phone: str(row.phone),
    passwordHash: str(row.password_hash),
    emailVerified: toBool(row.email_verified, false),
    mobileVerified: toBool(row.mobile_verified, false),
    requestedRole: str(row.requested_role, 'admin'),
    approvalStatus: str(row.approval_status, 'pending'),
    otpVerifiedAt: fromMysqlDate(row.otp_verified_at),
    reviewedBy: row.reviewed_by || null,
    reviewedAt: fromMysqlDate(row.reviewed_at),
    rejectionReason: str(row.rejection_reason),
    expiresAt: fromMysqlDate(row.expires_at),
    ...addTimestamps(row)
  };
}

export async function findPendingRegistrationById(id) {
  if (!isValidId(id)) return null;
  return mapPendingRegistration(await queryOne('SELECT * FROM pending_registrations WHERE id = ?', [String(id)]));
}

export async function findPendingRegistrationByClerkOrEmail({ clerkUserId = '', email = '', username = '' } = {}) {
  const conds = [];
  const params = [];
  if (clerkUserId) {
    conds.push('clerk_user_id = ?');
    params.push(trimmedStr(clerkUserId));
  }
  if (email) {
    conds.push('email = ?');
    params.push(trimmedStr(email).toLowerCase());
  }
  if (username) {
    conds.push('username = ?');
    params.push(trimmedStr(username).toLowerCase());
  }
  if (conds.length === 0) return null;
  const row = await queryOne(
    `SELECT * FROM pending_registrations WHERE (${conds.join(' OR ')}) ORDER BY created_at DESC LIMIT 1`,
    params
  );
  return mapPendingRegistration(row);
}

export async function findActivePendingByUsername(username) {
  const clean = trimmedStr(username).toLowerCase();
  if (!clean) return null;
  return mapPendingRegistration(
    await queryOne(
      "SELECT * FROM pending_registrations WHERE username = ? AND approval_status = 'pending' LIMIT 1",
      [clean]
    )
  );
}

export async function listPendingRegistrations(status = null) {
  if (status) {
    const rows = await query(
      'SELECT * FROM pending_registrations WHERE approval_status = ? ORDER BY created_at DESC',
      [String(status)]
    );
    return rows.map(mapPendingRegistration);
  }
  const rows = await query('SELECT * FROM pending_registrations ORDER BY created_at DESC');
  return rows.map(mapPendingRegistration);
}

export async function createPendingRegistration(data) {
  const id = ensureId(data.id);
  const now = new Date();
  await exec(
    `INSERT INTO pending_registrations
      (id, name, username, email, clerk_user_id, phone, password_hash, email_verified, mobile_verified,
       requested_role, approval_status, otp_verified_at, reviewed_by, reviewed_at, rejection_reason,
       expires_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'admin', ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      trimmedStr(data.name),
      trimmedStr(data.username).toLowerCase(),
      trimmedStr(data.email).toLowerCase(),
      trimmedStr(data.clerkUserId),
      trimmedStr(data.phone),
      str(data.passwordHash),
      toTinyInt(data.emailVerified, 0),
      toTinyInt(data.mobileVerified, 0),
      str(data.approvalStatus, 'pending'),
      toMysqlDate(data.otpVerifiedAt),
      data.reviewedBy || null,
      toMysqlDate(data.reviewedAt),
      trimmedStr(data.rejectionReason),
      toMysqlDate(data.expiresAt),
      toMysqlDate(data.createdAt || now),
      toMysqlDate(data.updatedAt || now)
    ]
  );
  return findPendingRegistrationById(id);
}

export async function updatePendingRegistration(id, patch = {}) {
  if (!isValidId(id)) return null;
  const sets = [];
  const params = [];
  const add = (col, val) => {
    sets.push(`${col} = ?`);
    params.push(val);
  };
  if (patch.name !== undefined) add('name', trimmedStr(patch.name));
  if (patch.username !== undefined) add('username', trimmedStr(patch.username).toLowerCase());
  if (patch.email !== undefined) add('email', trimmedStr(patch.email).toLowerCase());
  if (patch.clerkUserId !== undefined) add('clerk_user_id', trimmedStr(patch.clerkUserId));
  if (patch.phone !== undefined) add('phone', trimmedStr(patch.phone));
  if (patch.passwordHash !== undefined) add('password_hash', str(patch.passwordHash));
  if (patch.emailVerified !== undefined) add('email_verified', toTinyInt(patch.emailVerified));
  if (patch.mobileVerified !== undefined) add('mobile_verified', toTinyInt(patch.mobileVerified));
  if (patch.approvalStatus !== undefined) add('approval_status', str(patch.approvalStatus));
  if (patch.otpVerifiedAt !== undefined) add('otp_verified_at', toMysqlDate(patch.otpVerifiedAt));
  if (patch.reviewedBy !== undefined) add('reviewed_by', patch.reviewedBy || null);
  if (patch.reviewedAt !== undefined) add('reviewed_at', toMysqlDate(patch.reviewedAt));
  if (patch.rejectionReason !== undefined) add('rejection_reason', trimmedStr(patch.rejectionReason));
  if (patch.expiresAt !== undefined) add('expires_at', toMysqlDate(patch.expiresAt));
  if (sets.length === 0) return findPendingRegistrationById(id);
  sets.push('updated_at = ?');
  params.push(toMysqlDate(new Date()));
  params.push(String(id));
  await exec(`UPDATE pending_registrations SET ${sets.join(', ')} WHERE id = ?`, params);
  return findPendingRegistrationById(id);
}

export async function deletePendingRegistrationById(id) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM pending_registrations WHERE id = ?', [String(id)]);
  return Number(result?.affectedRows || 0) > 0;
}

export async function pruneExpiredPendingRegistrations(now = new Date()) {
  const result = await exec(
    'DELETE FROM pending_registrations WHERE expires_at IS NOT NULL AND expires_at <= ?',
    [toMysqlDate(now)]
  );
  return Number(result?.affectedRows || 0);
}

// --- Password Resets ---

export function mapPasswordReset(row) {
  if (!row) return null;
  return {
    id: str(row.id),
    _id: str(row.id),
    userId: str(row.user_id),
    username: str(row.username),
    channel: str(row.channel),
    destination: str(row.destination),
    otpHash: str(row.otp_hash),
    otpExpiresAt: fromMysqlDate(row.otp_expires_at),
    attempts: toInt(row.attempts, 0),
    lastSentAt: fromMysqlDate(row.last_sent_at),
    expiresAt: fromMysqlDate(row.expires_at),
    ...addTimestamps(row)
  };
}

export async function createPasswordReset(data) {
  const id = ensureId(data.id);
  const now = new Date();
  const expiresAt = data.expiresAt || new Date(now.getTime() + 60 * 60 * 1000);
  await exec(
    `INSERT INTO password_resets
      (id, user_id, username, channel, destination, otp_hash, otp_expires_at, attempts, last_sent_at, expires_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      String(data.userId),
      trimmedStr(data.username).toLowerCase(),
      str(data.channel),
      trimmedStr(data.destination),
      str(data.otpHash),
      toMysqlDate(data.otpExpiresAt, { defaultNow: true }),
      toInt(data.attempts, 0),
      toMysqlDate(data.lastSentAt || now),
      toMysqlDate(expiresAt),
      toMysqlDate(now),
      toMysqlDate(now)
    ]
  );
  return findPasswordResetById(id);
}

export async function findPasswordResetById(id) {
  if (!isValidId(id)) return null;
  const row = await queryOne(
    'SELECT * FROM password_resets WHERE id = ? AND expires_at > ?',
    [String(id), toMysqlDate(new Date())]
  );
  return mapPasswordReset(row);
}

export async function updatePasswordReset(id, patch = {}) {
  if (!isValidId(id)) return null;
  const sets = [];
  const params = [];
  if (patch.channel !== undefined) { sets.push('channel = ?'); params.push(str(patch.channel)); }
  if (patch.destination !== undefined) { sets.push('destination = ?'); params.push(trimmedStr(patch.destination)); }
  if (patch.otpHash !== undefined) { sets.push('otp_hash = ?'); params.push(str(patch.otpHash)); }
  if (patch.otpExpiresAt !== undefined) { sets.push('otp_expires_at = ?'); params.push(toMysqlDate(patch.otpExpiresAt)); }
  if (patch.attempts !== undefined) { sets.push('attempts = ?'); params.push(toInt(patch.attempts, 0)); }
  if (patch.lastSentAt !== undefined) { sets.push('last_sent_at = ?'); params.push(toMysqlDate(patch.lastSentAt)); }
  if (patch.expiresAt !== undefined) { sets.push('expires_at = ?'); params.push(toMysqlDate(patch.expiresAt)); }
  if (sets.length === 0) return findPasswordResetById(id);
  sets.push('updated_at = ?');
  params.push(toMysqlDate(new Date()));
  params.push(String(id));
  await exec(`UPDATE password_resets SET ${sets.join(', ')} WHERE id = ?`, params);
  return findPasswordResetById(id);
}

export async function deletePasswordResetsByUserId(userId) {
  if (!isValidId(userId)) return 0;
  const result = await exec('DELETE FROM password_resets WHERE user_id = ?', [String(userId)]);
  return Number(result?.affectedRows || 0);
}

export async function deletePasswordResetById(id) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM password_resets WHERE id = ?', [String(id)]);
  return Number(result?.affectedRows || 0) > 0;
}

export async function pruneExpiredPasswordResets(now = new Date()) {
  const result = await exec('DELETE FROM password_resets WHERE expires_at <= ?', [toMysqlDate(now)]);
  return Number(result?.affectedRows || 0);
}

// --- Support Requests ---

export function mapSupportRequest(row) {
  if (!row) return null;
  return {
    id: str(row.id),
    ticketNumber: str(row.ticket_number),
    userId: row.user_id || null,
    name: str(row.name),
    email: str(row.email),
    phone: str(row.phone),
    storeName: str(row.store_name),
    topic: str(row.topic, 'General Support'),
    message: str(row.message),
    language: str(row.language, 'en'),
    source: str(row.source, 'web'),
    status: str(row.status, 'OPEN'),
    ...addTimestamps(row)
  };
}

export async function createSupportRequest(data) {
  const id = ensureId(data.id);
  const now = new Date();
  await exec(
    `INSERT INTO support_requests
      (id, ticket_number, user_id, name, email, phone, store_name, topic, message, language, source, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      trimmedStr(data.ticketNumber),
      data.userId || null,
      trimmedStr(data.name),
      trimmedStr(data.email).toLowerCase(),
      trimmedStr(data.phone),
      trimmedStr(data.storeName),
      trimmedStr(data.topic, 'General Support'),
      trimmedStr(data.message),
      str(data.language, 'en'),
      str(data.source, 'web'),
      str(data.status, 'OPEN'),
      toMysqlDate(data.createdAt || now),
      toMysqlDate(data.updatedAt || now)
    ]
  );
  return mapSupportRequest(await queryOne('SELECT * FROM support_requests WHERE id = ?', [id]));
}
