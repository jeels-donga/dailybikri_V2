import mysql from 'mysql2/promise';
import { AsyncLocalStorage } from 'node:async_hooks';
import { isMysqlConfigured, resolveMysqlConfig } from './env.js';

const txStorage = new AsyncLocalStorage();
const queryLogStorage = new AsyncLocalStorage();

let state = global.__dailybikriMysql;
if (!state) {
  state = global.__dailybikriMysql = {
    pool: null,
    connected: false,
    connectPromise: null
  };
}

let customPoolOverride = null;

function isQueryLoggingEnabled(env = process.env) {
  const flag = String(env.MYSQL_DEBUG || env.QUERY_LOG || '').trim().toLowerCase();
  return ['1', 'true', 'yes', 'on'].includes(flag);
}

export function runWithQueryLogContext(fn) {
  return queryLogStorage.run({ count: 0 }, fn);
}

export function getQueryLogCount() {
  return queryLogStorage.getStore()?.count || 0;
}

export function setTestPool(pool) {
  customPoolOverride = pool;
  if (pool) {
    state.connected = true;
  }
}

export function getPool() {
  if (customPoolOverride) return customPoolOverride;
  return state.pool;
}

export function isDbConnected() {
  if (customPoolOverride) return true;
  return Boolean(state.pool && state.connected);
}

export async function connectDB() {
  if (customPoolOverride) return customPoolOverride;
  if (state.pool && state.connected) return state.pool;

  if (!isMysqlConfigured()) {
    throw new Error('MySQL is not configured. Set MYSQL_URL or MYSQL_HOST + MYSQL_DATABASE.');
  }

  if (!state.connectPromise) {
    const config = resolveMysqlConfig();
    state.connectPromise = (async () => {
      const pool = mysql.createPool(config);
      await pool.query('SELECT 1');
      state.pool = pool;
      state.connected = true;
      console.log(
        `✅ [MySQL Connected] ${config.host}:${config.port}/${config.database} (pool=${config.connectionLimit})`
      );
      return pool;
    })();
  }

  try {
    return await state.connectPromise;
  } catch (err) {
    state.connectPromise = null;
    state.connected = false;
    throw err;
  }
}

export async function disconnectDB() {
  const pool = state.pool;
  state.pool = null;
  state.connected = false;
  state.connectPromise = null;
  if (pool) {
    await pool.end();
  }
}

export async function pingDB(timeoutMs = 2000) {
  const pool = getPool();
  if (!pool) return false;
  await Promise.race([
    pool.query('SELECT 1 AS ok'),
    new Promise((_, reject) => setTimeout(() => reject(new Error('Database ping timeout')), timeoutMs))
  ]);
  return true;
}

function getExecutor(conn) {
  if (conn) return conn;
  const activeTx = txStorage.getStore();
  if (activeTx) return activeTx;
  const pool = getPool();
  if (!pool) {
    const err = new Error('MySQL database is not connected.');
    err.status = 503;
    throw err;
  }
  return pool;
}

function logQuery(sql, params) {
  const ctx = queryLogStorage.getStore();
  if (ctx) ctx.count += 1;
  if (!isQueryLoggingEnabled()) return;
  const compact = String(sql).replace(/\s+/g, ' ').trim();
  let paramPreview = '';
  try {
    const raw = JSON.stringify(params);
    paramPreview = raw && raw.length > 240 ? `${raw.slice(0, 240)}...` : raw;
  } catch {
    paramPreview = '';
  }
  console.log(`[mysql] ${compact}${paramPreview ? ` ${paramPreview}` : ''}`);
}

export async function query(sql, params = [], conn = null) {
  const executor = getExecutor(conn);
  logQuery(sql, params);
  const [rows] = await executor.execute(sql, params);
  return rows;
}

export async function queryOne(sql, params = [], conn = null) {
  const rows = await query(sql, params, conn);
  return Array.isArray(rows) ? (rows[0] || null) : null;
}

export async function exec(sql, params = [], conn = null) {
  const executor = getExecutor(conn);
  logQuery(sql, params);
  const [result] = await executor.execute(sql, params);
  return result;
}

export async function rawQuery(sql, params = [], conn = null) {
  const executor = getExecutor(conn);
  logQuery(sql, params);
  const [rows] = await executor.query(sql, params);
  return rows;
}

export async function withTransaction(fn) {
  const existing = txStorage.getStore();
  if (existing) {
    return fn(existing);
  }
  const pool = getPool();
  if (!pool) {
    const err = new Error('MySQL database is not connected.');
    err.status = 503;
    throw err;
  }
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await txStorage.run(conn, () => fn(conn));
    await conn.commit();
    return result;
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      // Ignore rollback error if connection already dropped
    }
    throw err;
  } finally {
    conn.release();
  }
}

export function getActiveConnection() {
  return txStorage.getStore() || null;
}
