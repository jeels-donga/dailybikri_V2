/**
 * Minimal MongoDB migration runner.
 *
 * Usage:
 *   node scripts/run-migrations.mjs                 # dry run (default)
 *   node scripts/run-migrations.mjs --apply         # apply pending migrations
 *   node scripts/run-migrations.mjs --apply --down  # rollback applied migrations
 *   node scripts/run-migrations.mjs --only=001-query-indexes
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import mongoose from 'mongoose';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

function loadEnvIfPresent() {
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
    // Ignore .env read errors
  }
}

export function parseArgs(argv = []) {
  const reverted = argv.includes('--down') || argv.includes('--rollback');
  const apply = argv.includes('--apply') && !argv.includes('--dry-run');
  const onlyArg = argv.find((arg) => arg.startsWith('--only='));
  const only = onlyArg ? String(onlyArg.split('=')[1] || '').trim() : '';
  return { apply, reverted, only, dryRun: !apply };
}

async function loadMigrations(only = '') {
  if (!fs.existsSync(MIGRATIONS_DIR)) return [];
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith('.mjs'))
    .sort();

  const migrations = [];
  for (const file of files) {
    const mod = await import(pathToFileURL(path.join(MIGRATIONS_DIR, file)).href);
    const migration = mod.default || mod;
    const migrationId = mod.id || migration.id || file.replace(/\.mjs$/, '');
    if (only && migrationId !== only) continue;
    if (typeof migration.up !== 'function') {
      throw new Error(`Migration ${file} does not export up(db).`);
    }
    migrations.push({ ...migration, id: migrationId, file });
  }
  return migrations;
}

function describeMigration(migration) {
  const list = Array.isArray(migration.indexes) ? migration.indexes : [];
  return list.map((idx) => ({
    collection: idx.collection,
    name: idx.name,
    key: idx.key,
    options: idx.options || null,
    reason: idx.reason || ''
  }));
}

async function main() {
  loadEnvIfPresent();
  const args = parseArgs(process.argv.slice(2));
  const migrations = await loadMigrations(args.only);
  const mode = args.dryRun ? 'dry-run' : args.reverted ? 'rollback' : 'apply';

  if (migrations.length === 0) {
    console.log(`[migrate] No migrations found${args.only ? ` for ${args.only}` : ''}.`);
    return;
  }

  if (args.dryRun) {
    console.log(`[migrate] Dry run (${mode}). No database changes made.`);
    for (const migration of migrations) {
      const list = describeMigration(migration);
      console.log(`[migrate] ${migration.id}: ${args.reverted ? 'would rollback' : 'pending'}`);
      for (const idx of list) {
        console.log(
          `  - ${idx.collection}.${idx.name} ${JSON.stringify(idx.key)}${idx.options ? ` ${JSON.stringify(idx.options)}` : ''}`
        );
        if (idx.reason) console.log(`    why: ${idx.reason}`);
      }
    }
    console.log('[migrate] Re-run with --apply to execute.');
    return;
  }

  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!uri) {
    throw new Error('MONGODB_URI (or MONGO_URI) is required to apply migrations.');
  }

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  const db = mongoose.connection.db;
  const appliedCollection = db.collection('_migrations');

  try {
    if (args.reverted) {
      for (const migration of [...migrations].reverse()) {
        const record = await appliedCollection.findOne({ _id: migration.id });
        if (!record) {
          console.log(`[migrate] ${migration.id}: not applied, skipping.`);
          continue;
        }
        if (typeof migration.down !== 'function') {
          throw new Error(`Migration ${migration.id} does not export down(db).`);
        }
        await migration.down(db);
        await appliedCollection.deleteOne({ _id: migration.id });
        console.log(`[migrate] ${migration.id}: rolled back.`);
      }
      return;
    }

    for (const migration of migrations) {
      const record = await appliedCollection.findOne({ _id: migration.id });
      if (record) {
        console.log(`[migrate] ${migration.id}: already applied at ${record.appliedAt?.toISOString?.() || record.appliedAt}.`);
        continue;
      }
      await migration.up(db);
      await appliedCollection.insertOne({ _id: migration.id, appliedAt: new Date() });
      console.log(`[migrate] ${migration.id}: applied.`);
    }
  } finally {
    await mongoose.disconnect();
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  main().catch((err) => {
    console.error('[migrate] Failed:', err?.message || err);
    process.exitCode = 1;
  });
}
