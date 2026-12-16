import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-mysql-parity-check';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

import { listMigrationFiles, loadMigrationStatements } from '../migrations/run.js';
import { setTestPool, withTransaction, pingDB } from '../config/db.js';
import { isValidId, newId, normalizeId } from '../lib/ids.js';
import { isDuplicateKeyError } from '../lib/errors.js';
import { buildInClause, escapeLike, fromMysqlDate, toMysqlDate, toRound2 } from '../lib/sql.js';
import * as settingsRepo from '../repositories/settingsRepo.js';
import * as usersRepo from '../repositories/usersRepo.js';
import * as catalogRepo from '../repositories/catalogRepo.js';
import * as salesRepo from '../repositories/salesRepo.js';

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  PASS  ${name}`);
}

function extractMongoRoutes() {
  const src = fs.readFileSync(path.join(ROOT, 'server/index.js'), 'utf8');
  const routes = new Set();
  const re = /app\.(get|post|put|patch|delete)\(\s*(\[[^\]]+\]|['"][^'"]+['"])/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const method = m[1].toUpperCase();
    const rawTarget = m[2];
    const paths = rawTarget.startsWith('[')
      ? [...rawTarget.matchAll(/['"]([^'"]+)['"]/g)].map((x) => x[1])
      : [rawTarget.slice(1, -1)];
    for (const p of paths) {
      if (p.startsWith('/api/')) {
        routes.add(`${method} ${p}`);
      }
    }
  }
  return routes;
}

function collectExpressRoutes(stack, prefix = '', out = new Set()) {
  for (const layer of stack || []) {
    if (layer.route && layer.route.path) {
      const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
      const methods = Object.keys(layer.route.methods || {}).filter((k) => layer.route.methods[k]);
      for (const p of paths) {
        const full = `${prefix}${p}`.replace(/\/+/g, '/');
        if (!full.startsWith('/api/')) continue;
        for (const method of methods) {
          out.add(`${method.toUpperCase()} ${full}`);
        }
      }
    } else if (layer.name === 'router' && layer.handle?.stack) {
      collectExpressRoutes(layer.handle.stack, prefix, out);
    }
  }
  return out;
}

function httpGet(port, urlPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: urlPath, method: 'GET', headers }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, json: JSON.parse(body), raw: body });
        } catch {
          resolve({ status: res.statusCode, json: null, raw: body });
        }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function run() {
  console.log('\n[server-mysql verification suite]');

  await test('SQL migration splits cleanly into 48 InnoDB utf8mb4_unicode_ci CREATE TABLE statements', () => {
    const files = listMigrationFiles();
    assert.deepEqual(files, ['001_initial_schema.sql']);
    const stmts = loadMigrationStatements(files[0]);
    assert.equal(stmts.length, 48, `Expected 48 CREATE TABLE statements, got ${stmts.length}`);
    const tableNames = [];
    for (const stmt of stmts) {
      const m = stmt.match(/^CREATE TABLE IF NOT EXISTS\s+([a-z0-9_]+)\s*\(/i);
      assert.ok(m, `Unexpected statement start: ${stmt.slice(0, 60)}`);
      tableNames.push(m[1]);
      assert.match(stmt, /ENGINE=InnoDB/i, `${m[1]} missing InnoDB`);
      assert.match(stmt, /utf8mb4_unicode_ci/i, `${m[1]} missing utf8mb4_unicode_ci`);
      assert.doesNotMatch(stmt, /\b(TEXT|LONGTEXT|JSON)\s+(NOT NULL\s+|NULL\s+)?DEFAULT\s+/i, `${m[1]} has illegal DEFAULT on TEXT/LONGTEXT/JSON`);
    }
    for (const required of ['users', 'settings', 'products', 'product_variants', 'inventory_units', 'invoices', 'invoice_items', 'invoice_payments', 'purchases', 'suppliers', 'expenses', 'financial_accounts', 'ledger_accounts', 'journal_entries', 'journal_entry_lines', 'rojgar_workers', 'rojgar_entries', 'subscriptions', 'rate_limits', 'scheduler_locks', 'background_jobs']) {
      assert.ok(tableNames.includes(required), `Missing table ${required}`);
    }
  });

  await test('Core lib helpers (ids, errors, sql)', () => {
    const id = newId();
    assert.equal(id.length, 24);
    assert.equal(isValidId(id), true);
    assert.equal(isValidId('not-an-id'), false);
    assert.equal(normalizeId(id.toUpperCase()), id);
    assert.equal(isDuplicateKeyError({ code: 'ER_DUP_ENTRY' }), true);
    assert.equal(isDuplicateKeyError({ errno: 1062 }), true);
    assert.equal(isDuplicateKeyError({ code: 'ER_BAD_FIELD_ERROR' }), false);
    assert.equal(toRound2(12.345), 12.35);
    const mysqlDt = toMysqlDate('2026-05-01T10:20:30.456Z');
    assert.ok(mysqlDt instanceof Date);
    assert.equal(mysqlDt.toISOString(), '2026-05-01T10:20:30.456Z');
    assert.equal(fromMysqlDate('2026-05-01 10:20:30.456').toISOString(), '2026-05-01T10:20:30.456Z');
    assert.deepEqual(buildInClause(['a', 'b']), { sql: '(?, ?)', params: ['a', 'b'], empty: false });
    assert.equal(escapeLike('100%_off\\x'), '100\\%\\_off\\\\x');
  });

  await test('withTransaction reuses connection for nested calls and commits once / rolls back on error', async () => {
    const events = [];
    const fakeConn = {
      async beginTransaction() { events.push('begin'); },
      async commit() { events.push('commit'); },
      async rollback() { events.push('rollback'); },
      release() { events.push('release'); },
      async execute() { events.push('exec'); return [{ affectedRows: 1 }, []]; },
      async query() { events.push('query'); return [[], []]; }
    };
    setTestPool({
      async getConnection() { return fakeConn; },
      async execute() { return [[], []]; },
      async query() { return [[{ ok: 1 }], []]; }
    });

    await withTransaction(async (outer) => {
      await withTransaction(async (inner) => {
        assert.strictEqual(inner, outer);
      });
    });
    assert.deepEqual(events, ['begin', 'commit', 'release']);

    events.length = 0;
    await assert.rejects(
      () => withTransaction(async () => { throw new Error('boom'); }),
      /boom/
    );
    assert.deepEqual(events, ['begin', 'rollback', 'release']);
  });

  await test('Repository contracts (settingsRepo.nextCounter, usersRepo password hashing, catalogRepo sr_no, salesRepo null user_id)', async () => {
    const sqlLog = [];
    const uid = newId();
    const fakeConn = {
      async beginTransaction() {},
      async commit() {},
      async rollback() {},
      release() {},
      async execute(sql, params) {
        sqlLog.push({ sql, params });
        if (/SELECT \* FROM settings WHERE user_id/i.test(sql)) {
          return [[{ id: newId(), user_id: uid, invoice_counter: 1005, invoice_prefix: 'DBK' }], []];
        }
        if (/SELECT invoice_counter AS counter_val/i.test(sql)) {
          return [[{ counter_val: 1005, prefix_val: 'DBK' }], []];
        }
        if (/SELECT \* FROM users WHERE id/i.test(sql)) {
          const insert = sqlLog.find((x) => /INSERT INTO users/i.test(x.sql));
          return [[{ id: insert.params[0], name: 'Alice', username: 'alice', password_hash: insert.params[5], role: 'admin', is_active: 1, is_verified: 1 }], []];
        }
        if (/SELECT \* FROM customers WHERE id/i.test(sql)) {
          return [[{ id: params[0], user_id: null, name: 'Legacy Walk', phone: '9999999999', balance: 0 }], []];
        }
        if (/SELECT id, serial_number, imei2, sr_no, product_name, status FROM inventory_units/i.test(sql)) {
          return [[{ id: newId(), product_name: 'Phone', serial_number: 'S1', imei2: 'I2', sr_no: 'SR1', status: 'in_stock' }], []];
        }
        return [{ affectedRows: 1 }, []];
      },
      async query(sql, params) {
        return this.execute(sql, params);
      }
    };
    setTestPool({
      async getConnection() { return fakeConn; },
      async execute(sql, params) { return fakeConn.execute(sql, params); },
      async query(sql, params) { return fakeConn.query(sql, params); }
    });

    const seq = await settingsRepo.nextCounter(uid, 'invoiceCounter');
    assert.deepEqual(seq, { counter: 1006, prefix: 'DBK' });
    assert.ok(sqlLog.some((x) => /FOR UPDATE/i.test(x.sql)), 'nextCounter must lock row with FOR UPDATE');

    const user = await usersRepo.createUser({
      name: 'Alice',
      username: 'alice',
      password: 'secretPassword1',
      role: 'admin'
    });
    assert.notEqual(user.password, 'secretPassword1');
    assert.match(user.password, /^\$2[aby]\$/);
    assert.equal(await usersRepo.compareUserPassword(user, 'secretPassword1'), true);

    const cust = await salesRepo.findCustomerById(newId(), uid);
    assert.equal(cust.name, 'Legacy Walk');
    assert.ok(sqlLog.some((x) => /OR user_id IS NULL/i.test(x.sql)), 'findCustomerById must include OR user_id IS NULL');

    const hits = await catalogRepo.findExistingIdentifiers(uid, ['S1'], ['I2'], ['SR1']);
    assert.equal(hits.length, 1);
    const idSql = sqlLog.find((x) => /FROM inventory_units/i.test(x.sql));
    assert.match(idSql.sql, /sr_no IN/i, 'findExistingIdentifiers must check sr_no');
  });

  const { default: app } = await import('../index.js');

  await test('100% API route parity between server/index.js and server-mysql/index.js', () => {
    const mongoRoutes = extractMongoRoutes();
    const mysqlStack = app._router?.stack || app.router?.stack || [];
    const mysqlRoutes = collectExpressRoutes(mysqlStack);
    const missing = [...mongoRoutes].filter((r) => !mysqlRoutes.has(r)).sort();
    const extra = [...mysqlRoutes].filter((r) => !mongoRoutes.has(r)).sort();
    assert.equal(missing.length, 0, `Missing MySQL routes (${missing.length}):\n  - ${missing.join('\n  - ')}`);
    console.log(`        (${mongoRoutes.size} Mongo API routes matched; ${extra.length} extra MySQL route(s)${extra.length ? `: ${extra.join(', ')}` : ''})`);
  });

  await test('HTTP smoke test on ephemeral port (health, pricing, support, auth config, ready, 401 guards)', async () => {
    setTestPool({
      async getConnection() { throw new Error('unexpected connection in smoke test'); },
      async execute() { return [[], []]; },
      async query(sql) {
        if (/SELECT 1/i.test(sql)) return [[{ ok: 1 }], []];
        return [[], []];
      }
    });

    const server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address();

    try {
      const health = await httpGet(port, '/api/health');
      assert.equal(health.status, 200);
      assert.equal(health.json.databaseEngine, 'mysql');

      const ready = await httpGet(port, '/api/ready');
      assert.equal(ready.status, 200);
      assert.equal(ready.json.engine, 'mysql');

      const pricing = await httpGet(port, '/api/pricing');
      assert.equal(pricing.status, 200);
      assert.equal(pricing.json.success, true);

      const plans = await httpGet(port, '/api/subscription/plans');
      assert.equal(plans.status, 200);
      assert.equal(plans.json.success, true);

      const support = await httpGet(port, '/api/support');
      assert.equal(support.status, 200);
      assert.equal(support.json.success, true);

      const authCfg = await httpGet(port, '/api/auth/config');
      assert.equal(authCfg.status, 200);
      assert.equal(authCfg.json.success, true);

      for (const protectedPath of [
        '/api/invoices',
        '/api/products',
        '/api/suppliers',
        '/api/expenses',
        '/api/chart-of-accounts',
        '/api/rojgar/workers',
        '/api/subscription'
      ]) {
        const res = await httpGet(port, protectedPath);
        assert.equal(res.status, 401, `Expected 401 for ${protectedPath}, got ${res.status}`);
      }

      // Verify pingDB fails cleanly if pool throws
      setTestPool({
        async query() { throw new Error('db down'); },
        async execute() { throw new Error('db down'); }
      });
      await assert.rejects(() => pingDB(500), /db down/);
      const notReady = await httpGet(port, '/api/ready');
      assert.equal(notReady.status, 503);
    } finally {
      setTestPool(null);
      await new Promise((resolve) => server.close(resolve));
    }
  });

  console.log(`\nAll ${passed} server-mysql verification checks passed.\n`);
}

run().catch((err) => {
  console.error('\nFAIL:', err);
  process.exit(1);
});
