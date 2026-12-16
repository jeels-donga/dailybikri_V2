/**
 * One-time / idempotent migration script to move legacy Base64 data URLs
 * stored in MongoDB (Attachments, Rojgar worker KYC docs & photos, Product photos,
 * Store logos, and Expense receipts) into AWS S3 / S3-compatible object storage.
 *
 * Usage:
 *   node scripts/migrate-media-to-s3.mjs --dry-run
 *   node scripts/migrate-media-to-s3.mjs --apply
 *   node scripts/migrate-media-to-s3.mjs --apply --collection=products --limit=100
 */

import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import { fileURLToPath } from 'url';

import Attachment from '../server/models/Attachment.js';
import RojgarWorkerDocument from '../server/models/RojgarWorkerDocument.js';
import RojgarWorker from '../server/models/RojgarWorker.js';
import Product from '../server/models/Product.js';
import Settings from '../server/models/Settings.js';
import Expense from '../server/models/Expense.js';
import {
  buildPublicAssetUrl,
  buildStoreObjectKey,
  getS3Config,
  isS3Configured,
  parseDataUrlToBuffer,
  toS3Ref,
  uploadBufferToS3
} from '../server/utils/s3Storage.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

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

export function parseMigrationArgs(argv = []) {
  const apply = argv.includes('--apply');
  const dryRun = !apply || argv.includes('--dry-run');
  const limitArg = argv.find((a) => a.startsWith('--limit='));
  const colArg = argv.find((a) => a.startsWith('--collection='));
  const parsedLimit = limitArg ? Number(limitArg.split('=')[1]) : 0;
  const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.floor(parsedLimit) : 0;
  const collection = colArg ? String(colArg.split('=')[1] || '').trim().toLowerCase() : 'all';
  return { apply: !dryRun, dryRun, limit, collection };
}

function resolveStoredRef(key, allowPublicCdn, env = process.env) {
  const cfg = getS3Config(env);
  if (allowPublicCdn && cfg.publicBaseUrl) {
    return buildPublicAssetUrl(key, env);
  }
  return toS3Ref(key);
}

async function migrateInlineDataUrl({
  storeUserId,
  scope,
  dataUrl,
  fileName,
  parentType = '',
  parentId = '',
  workerId = '',
  allowPublicCdn = false,
  apply = false,
  uploadFn = uploadBufferToS3
}) {
  const parsed = parseDataUrlToBuffer(dataUrl);
  if (!parsed || parsed.size <= 0) return null;

  const key = buildStoreObjectKey({
    storeUserId,
    scope,
    fileName,
    mimeType: parsed.mimeType,
    parentType,
    parentId,
    workerId
  });

  if (apply) {
    await uploadFn({
      key,
      body: parsed.buffer,
      contentType: parsed.mimeType,
      cacheControl: allowPublicCdn ? 'public, max-age=31536000, immutable' : undefined
    });
  }

  return {
    key,
    ref: resolveStoredRef(key, allowPublicCdn),
    mimeType: parsed.mimeType,
    size: parsed.size
  };
}

export async function runMediaMigration({
  apply = false,
  limit = 0,
  collection = 'all',
  uploadFn = uploadBufferToS3,
  models = {
    Attachment,
    RojgarWorkerDocument,
    RojgarWorker,
    Product,
    Settings,
    Expense
  }
} = {}) {
  const stats = {
    mode: apply ? 'apply' : 'dry-run',
    attachments: { scanned: 0, migrated: 0, skipped: 0, errors: 0 },
    workerDocuments: { scanned: 0, migrated: 0, skipped: 0, errors: 0 },
    workerPhotos: { scanned: 0, migrated: 0, skipped: 0, errors: 0 },
    products: { scanned: 0, migrated: 0, skipped: 0, errors: 0 },
    settings: { scanned: 0, migrated: 0, skipped: 0, errors: 0 },
    expenses: { scanned: 0, migrated: 0, skipped: 0, errors: 0 }
  };

  const shouldRun = (name) => collection === 'all' || collection === name;
  const applyLimit = (q) => (limit > 0 && typeof q?.limit === 'function' ? q.limit(limit) : q);

  if (shouldRun('attachments')) {
    const docs = await applyLimit(
      models.Attachment.find({
        $or: [{ s3Key: '' }, { s3Key: { $exists: false } }],
        dataUrl: /^data:/i
      })
    );
    for (const doc of docs) {
      stats.attachments.scanned += 1;
      try {
        const res = await migrateInlineDataUrl({
          storeUserId: doc.userId,
          scope: 'attachment',
          dataUrl: doc.dataUrl,
          fileName: doc.fileName || doc.name || 'bill-document',
          parentType: doc.parentType,
          parentId: doc.parentId,
          allowPublicCdn: false,
          apply,
          uploadFn
        });
        if (!res) {
          stats.attachments.skipped += 1;
          continue;
        }
        if (apply) {
          doc.s3Key = res.key;
          doc.storageProvider = 's3';
          doc.dataUrl = '';
          doc.mimeType = doc.mimeType || res.mimeType;
          doc.size = doc.size || res.size;
          await doc.save();
        }
        stats.attachments.migrated += 1;
      } catch (err) {
        stats.attachments.errors += 1;
        console.error(`[migrate:s3] Attachment ${doc._id} failed:`, err?.message || err);
      }
    }
  }

  if (shouldRun('worker-docs')) {
    const docs = await applyLimit(
      models.RojgarWorkerDocument.find({
        $or: [{ s3Key: '' }, { s3Key: { $exists: false } }],
        dataUrl: /^data:/i
      })
    );
    for (const doc of docs) {
      stats.workerDocuments.scanned += 1;
      try {
        const res = await migrateInlineDataUrl({
          storeUserId: doc.userId,
          scope: 'worker_document',
          dataUrl: doc.dataUrl,
          fileName: doc.fileName || doc.name || 'worker-doc',
          workerId: doc.workerId,
          allowPublicCdn: false,
          apply,
          uploadFn
        });
        if (!res) {
          stats.workerDocuments.skipped += 1;
          continue;
        }
        if (apply) {
          doc.s3Key = res.key;
          doc.storageProvider = 's3';
          doc.dataUrl = '';
          doc.mimeType = doc.mimeType || res.mimeType;
          doc.size = doc.size || res.size;
          await doc.save();
        }
        stats.workerDocuments.migrated += 1;
      } catch (err) {
        stats.workerDocuments.errors += 1;
        console.error(`[migrate:s3] RojgarWorkerDocument ${doc._id} failed:`, err?.message || err);
      }
    }
  }

  if (shouldRun('worker-photos')) {
    const workers = await applyLimit(
      models.RojgarWorker.find({ photoUrl: /^data:image\//i })
    );
    for (const worker of workers) {
      stats.workerPhotos.scanned += 1;
      try {
        const res = await migrateInlineDataUrl({
          storeUserId: worker.userId,
          scope: 'worker_photo',
          dataUrl: worker.photoUrl,
          fileName: `worker-${worker._id}.jpg`,
          allowPublicCdn: false,
          apply,
          uploadFn
        });
        if (!res) {
          stats.workerPhotos.skipped += 1;
          continue;
        }
        if (apply) {
          worker.photoUrl = res.ref;
          await worker.save();
        }
        stats.workerPhotos.migrated += 1;
      } catch (err) {
        stats.workerPhotos.errors += 1;
        console.error(`[migrate:s3] RojgarWorker ${worker._id} failed:`, err?.message || err);
      }
    }
  }

  if (shouldRun('products')) {
    const products = await applyLimit(
      models.Product.find({
        $or: [
          { photoUrl: /^data:image\//i },
          { photoUrls: { $elemMatch: { $regex: /^data:image\//i } } }
        ]
      })
    );
    for (const product of products) {
      stats.products.scanned += 1;
      try {
        const cacheByDataUrl = new Map();
        const convertValue = async (raw, idxLabel) => {
          const val = String(raw || '').trim();
          if (!/^data:image\//i.test(val)) return val;
          if (cacheByDataUrl.has(val)) return cacheByDataUrl.get(val);
          const res = await migrateInlineDataUrl({
            storeUserId: product.userId,
            scope: 'product_photo',
            dataUrl: val,
            fileName: `product-${product._id}-${idxLabel}.webp`,
            allowPublicCdn: true,
            apply,
            uploadFn
          });
          if (!res) return val;
          cacheByDataUrl.set(val, res.ref);
          return res.ref;
        };

        const rawList = Array.isArray(product.photoUrls) ? product.photoUrls : [];
        const nextList = [];
        for (let i = 0; i < rawList.length; i += 1) {
          const converted = await convertValue(rawList[i], i);
          if (converted) nextList.push(converted);
        }
        const nextSingle = product.photoUrl
          ? await convertValue(product.photoUrl, 'main')
          : (nextList[0] || '');

        if (cacheByDataUrl.size === 0) {
          stats.products.skipped += 1;
          continue;
        }
        if (apply) {
          product.photoUrl = nextSingle;
          product.photoUrls = nextList.length > 0 ? nextList : (nextSingle ? [nextSingle] : []);
          await product.save();
        }
        stats.products.migrated += 1;
      } catch (err) {
        stats.products.errors += 1;
        console.error(`[migrate:s3] Product ${product._id} failed:`, err?.message || err);
      }
    }
  }

  if (shouldRun('settings')) {
    const settingsDocs = await applyLimit(
      models.Settings.find({ logoUrl: /^data:image\//i })
    );
    for (const doc of settingsDocs) {
      stats.settings.scanned += 1;
      try {
        const res = await migrateInlineDataUrl({
          storeUserId: doc.userId,
          scope: 'store_logo',
          dataUrl: doc.logoUrl,
          fileName: `store-logo-${doc.userId}.webp`,
          allowPublicCdn: true,
          apply,
          uploadFn
        });
        if (!res) {
          stats.settings.skipped += 1;
          continue;
        }
        if (apply) {
          doc.logoUrl = res.ref;
          await doc.save();
        }
        stats.settings.migrated += 1;
      } catch (err) {
        stats.settings.errors += 1;
        console.error(`[migrate:s3] Settings ${doc._id} failed:`, err?.message || err);
      }
    }
  }

  if (shouldRun('expenses')) {
    const expenses = await applyLimit(
      models.Expense.find({ receiptUrl: /^data:image\//i })
    );
    for (const doc of expenses) {
      stats.expenses.scanned += 1;
      try {
        const res = await migrateInlineDataUrl({
          storeUserId: doc.userId,
          scope: 'expense_receipt',
          dataUrl: doc.receiptUrl,
          fileName: `expense-receipt-${doc._id}.jpg`,
          allowPublicCdn: false,
          apply,
          uploadFn
        });
        if (!res) {
          stats.expenses.skipped += 1;
          continue;
        }
        if (apply) {
          doc.receiptUrl = res.ref;
          await doc.save();
        }
        stats.expenses.migrated += 1;
      } catch (err) {
        stats.expenses.errors += 1;
        console.error(`[migrate:s3] Expense ${doc._id} failed:`, err?.message || err);
      }
    }
  }

  return stats;
}

async function main() {
  loadEnvIfPresent();
  const options = parseMigrationArgs(process.argv.slice(2));

  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI environment variable is required.');
  }
  if (!isS3Configured()) {
    throw new Error('S3 is not configured. Set S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY.');
  }

  await mongoose.connect(process.env.MONGODB_URI);
  try {
    console.log(`[migrate:s3] Starting migration in ${options.apply ? 'APPLY' : 'DRY-RUN'} mode...`);
    const summary = await runMediaMigration(options);
    console.log('[migrate:s3] Summary:\n' + JSON.stringify(summary, null, 2));
    if (!options.apply) {
      console.log('[migrate:s3] Dry-run complete. Re-run with --apply to upload files and update MongoDB.');
    }
  } finally {
    await mongoose.disconnect();
  }
}

const isCliEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isCliEntry) {
  main().catch((err) => {
    console.error('[migrate:s3] Fatal error:', err?.message || err);
    process.exit(1);
  });
}
