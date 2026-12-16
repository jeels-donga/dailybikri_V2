import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { resolveJwtSecret } from '../../server/utils/security.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const PROJECT_ROOT = path.resolve(__dirname, '../..');

let envLoaded = false;

export function loadLocalEnvIfPresent() {
  if (envLoaded) return;
  envLoaded = true;
  if (process.env.VERCEL || process.env.NODE_ENV === 'test') return;
  const envPath = path.join(PROJECT_ROOT, '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    const content = fs.readFileSync(envPath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  } catch {
    // Host-injected environment variables take precedence
  }
}

export function isServerlessRuntime(env = process.env) {
  return Boolean(
    env.VERCEL ||
    env.AWS_LAMBDA_FUNCTION_NAME ||
    env.FUNCTION_TARGET
  );
}

function parsePositiveInt(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

function parseBoolean(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback;
  const s = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on', 'require'].includes(s)) return true;
  if (['0', 'false', 'no', 'off', 'disable'].includes(s)) return false;
  return fallback;
}

export function resolveMysqlConfig(env = process.env) {
  const url = String(env.MYSQL_URL || env.DATABASE_URL_MYSQL || '').trim();
  const maxPool = parsePositiveInt(
    env.MYSQL_MAX_POOL_SIZE,
    isServerlessRuntime(env) ? 5 : 15
  );
  const idleTimeoutMs = parsePositiveInt(
    env.MYSQL_IDLE_TIMEOUT_MS,
    isServerlessRuntime(env) ? 10000 : 30000
  );
  const connectTimeoutMs = parsePositiveInt(env.MYSQL_CONNECT_TIMEOUT_MS, 8000);
  const sslExplicit = env.MYSQL_SSL;

  const base = {
    waitForConnections: true,
    connectionLimit: maxPool,
    maxIdle: Math.min(maxPool, isServerlessRuntime(env) ? 2 : 5),
    idleTimeout: idleTimeoutMs,
    connectTimeout: connectTimeoutMs,
    queueLimit: 0,
    charset: 'utf8mb4',
    timezone: 'Z',
    decimalNumbers: true,
    supportBigNumbers: true,
    bigNumberStrings: false,
    dateStrings: false,
    namedPlaceholders: false,
    multipleStatements: false
  };

  if (url) {
    const parsed = new URL(url);
    const sslFromUrl = parsed.searchParams.get('ssl') || parsed.searchParams.get('ssl-mode') || parsed.searchParams.get('sslmode');
    const useSsl = parseBoolean(
      sslExplicit,
      Boolean(sslFromUrl && !['false', '0', 'disabled', 'disable', 'off'].includes(sslFromUrl.toLowerCase()))
    );
    const rejectUnauthorized = parseBoolean(env.MYSQL_SSL_REJECT_UNAUTHORIZED, true);
    return {
      ...base,
      host: parsed.hostname || '127.0.0.1',
      port: Number(parsed.port || 3306),
      user: decodeURIComponent(parsed.username || 'root'),
      password: decodeURIComponent(parsed.password || ''),
      database: decodeURIComponent((parsed.pathname || '/dailybikri').replace(/^\/+/, '') || 'dailybikri'),
      ...(useSsl ? { ssl: { rejectUnauthorized } } : {})
    };
  }

  const host = String(env.MYSQL_HOST || '').trim();
  const database = String(env.MYSQL_DATABASE || '').trim();
  const useSsl = parseBoolean(sslExplicit, false);
  const rejectUnauthorized = parseBoolean(env.MYSQL_SSL_REJECT_UNAUTHORIZED, true);

  return {
    ...base,
    host,
    port: parsePositiveInt(env.MYSQL_PORT, 3306),
    user: String(env.MYSQL_USER || 'root').trim(),
    password: String(env.MYSQL_PASSWORD || ''),
    database,
    ...(useSsl ? { ssl: { rejectUnauthorized } } : {})
  };
}

export function isMysqlConfigured(env = process.env) {
  const cfg = resolveMysqlConfig(env);
  return Boolean(cfg.host && cfg.database);
}

export function getPort() {
  return parsePositiveInt(process.env.MYSQL_SERVER_PORT || process.env.PORT, 5002);
}

export function getJwtSecret() {
  loadLocalEnvIfPresent();
  return resolveJwtSecret();
}
