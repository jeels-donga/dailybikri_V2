/**
 * MySQL migration runner for server-mysql/.
 *
 * Usage:
 *   node server-mysql/migrations/run.js            # dry run (default)
 *   node server-mysql/migrations/run.js --apply    # apply pending SQL migrations
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mysql from 'mysql2/promise';
import { loadLocalEnvIfPresent, resolveMysqlConfig } from '../config/env.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function splitSqlStatements(sql) {
  const statements = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 1;
      }
      continue;
    }
    if (!inSingle && !inDouble && !inBacktick) {
      if (ch === '-' && next === '-' && (sql[i + 2] === ' ' || sql[i + 2] === '\t' || sql[i + 2] === '\r' || sql[i + 2] === '\n')) {
        inLineComment = true;
        i += 1;
        continue;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        i += 1;
        continue;
      }
    }
    if (ch === "'" && !inDouble && !inBacktick && sql[i - 1] !== '\\') {
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle && !inBacktick && sql[i - 1] !== '\\') {
      inDouble = !inDouble;
    } else if (ch === '`' && !inSingle && !inDouble) {
      inBacktick = !inBacktick;
    }

    if (ch === ';' && !inSingle && !inDouble && !inBacktick) {
      const trimmed = current.trim();
      if (trimmed) statements.push(trimmed);
      current = '';
    } else {
      current += ch;
    }
  }

  const tail = current.trim();
  if (tail) statements.push(tail);
  return statements;
}

export function listMigrationFiles() {
  return fs
    .readdirSync(__dirname)
    .filter((f) => f.endsWith('.sql'))
    .sort();
}

export function loadMigrationStatements(fileName) {
  const fullPath = path.join(__dirname, fileName);
  const sql = fs.readFileSync(fullPath, 'utf8');
  return splitSqlStatements(sql);
}

async function run() {
  loadLocalEnvIfPresent();
  const apply = process.argv.includes('--apply') && !process.argv.includes('--dry-run');
  const files = listMigrationFiles();

  if (!apply) {
    console.log('[mysql-migrate] Dry run. Pass --apply to execute.');
    for (const file of files) {
      const stmts = loadMigrationStatements(file);
      console.log(`  - ${file} (${stmts.length} SQL statements)`);
    }
    return;
  }

  const cfg = resolveMysqlConfig();
  if (!cfg.host || !cfg.database) {
    throw new Error('Set MYSQL_URL or MYSQL_HOST + MYSQL_DATABASE before running --apply.');
  }

  const conn = await mysql.createConnection({ ...cfg, multipleStatements: false });
  try {
    await conn.query(
      `CREATE TABLE IF NOT EXISTS _mysql_migrations (
        id VARCHAR(191) NOT NULL,
        applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
    );

    const [appliedRows] = await conn.query('SELECT id FROM _mysql_migrations');
    const applied = new Set(appliedRows.map((r) => String(r.id)));

    for (const file of files) {
      if (applied.has(file)) {
        console.log(`[mysql-migrate] ${file}: already applied.`);
        continue;
      }
      const stmts = loadMigrationStatements(file);
      for (const stmt of stmts) {
        await conn.query(stmt);
      }
      await conn.execute('INSERT INTO _mysql_migrations (id) VALUES (?)', [file]);
      console.log(`[mysql-migrate] ${file}: applied (${stmts.length} statements).`);
    }
  } finally {
    await conn.end();
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  run().catch((err) => {
    console.error('[mysql-migrate] Failed:', err?.message || err);
    process.exitCode = 1;
  });
}
