import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';
import axios from 'axios';
import { S3Client } from '@aws-sdk/client-s3';

import {
  assertStoreKeyOwnership,
  buildStoreObjectKey,
  canonicalizeStoreMediaRef,
  createPresignedUpload,
  extractS3KeyFromRef,
  getS3Config,
  isS3Configured,
  parseDataUrlToBuffer
} from '../server/utils/s3Storage.js';
import Attachment from '../server/models/Attachment.js';
import Purchase from '../server/models/Purchase.js';
import RojgarWorker from '../server/models/RojgarWorker.js';
import RojgarWorkerDocument from '../server/models/RojgarWorkerDocument.js';
import Product from '../server/models/Product.js';
import Settings from '../server/models/Settings.js';
import Expense from '../server/models/Expense.js';
import User from '../server/models/User.js';
import Subscription from '../server/models/Subscription.js';
import {
  addAttachmentForUser,
  deleteAttachmentForUser,
  deleteAttachmentsForParent,
  resolveAttachmentAccessPayload
} from '../server/utils/attachmentService.js';
import {
  addRojgarWorkerDocument,
  deleteRojgarWorkerForUser,
  resolveWorkerDocumentAccessPayload
} from '../server/utils/rojgarService.js';
import { resolveLatestApkInfo } from '../server/utils/apkRelease.js';
import { parseMigrationArgs, runMediaMigration } from '../scripts/migrate-media-to-s3.mjs';
import { dataUrlToBlob, uploadToS3IfEnabled } from '../src/utils/s3Upload.js';
import { apiClient } from '../src/utils/apiClient.js';

const TEST_S3_ENV = {
  S3_BUCKET: 'dailybikri-test-bucket',
  S3_REGION: 'ap-south-1',
  S3_ACCESS_KEY_ID: 'AKIATESTACCESSKEY123',
  S3_SECRET_ACCESS_KEY: 'testSecretAccessKey1234567890abcdef',
  S3_KEY_PREFIX: 'env-test'
};

function withS3Env(t, envOverrides = TEST_S3_ENV) {
  const prev = {};
  const keys = [
    'S3_ENABLED',
    'S3_BUCKET',
    'S3_REGION',
    'S3_ACCESS_KEY_ID',
    'S3_SECRET_ACCESS_KEY',
    'S3_SESSION_TOKEN',
    'S3_ENDPOINT',
    'S3_FORCE_PATH_STYLE',
    'S3_PUBLIC_BASE_URL',
    'S3_KEY_PREFIX',
    'S3_APK_PREFIX',
    'S3_PRESIGN_TTL_SECONDS',
    'S3_MEDIA_PRESIGN_TTL_SECONDS'
  ];
  for (const k of keys) {
    prev[k] = process.env[k];
    if (envOverrides[k] === undefined) delete process.env[k];
    else process.env[k] = envOverrides[k];
  }
  t.after(() => {
    for (const k of keys) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  });
}

test('getS3Config detects configured AWS S3 and S3-compatible R2/MinIO endpoints', () => {
  assert.equal(isS3Configured({}), false);

  const awsCfg = getS3Config(TEST_S3_ENV);
  assert.equal(awsCfg.enabled, true);
  assert.equal(awsCfg.bucket, 'dailybikri-test-bucket');
  assert.equal(awsCfg.region, 'ap-south-1');
  assert.equal(awsCfg.forcePathStyle, false);
  assert.equal(awsCfg.keyPrefix, 'env-test');

  const r2Cfg = getS3Config({
    ...TEST_S3_ENV,
    S3_ENDPOINT: 'https://abc123.r2.cloudflarestorage.com/',
    S3_PUBLIC_BASE_URL: 'https://cdn.dailybikri.com/'
  });
  assert.equal(r2Cfg.enabled, true);
  assert.equal(r2Cfg.forcePathStyle, true);
  assert.equal(r2Cfg.endpoint, 'https://abc123.r2.cloudflarestorage.com');
  assert.equal(r2Cfg.publicBaseUrl, 'https://cdn.dailybikri.com');
});

test('buildStoreObjectKey, assertStoreKeyOwnership, and extractS3KeyFromRef enforce tenant isolation and canonicalization', () => {
  const storeA = '507f1f77bcf86cd799439011';
  const storeB = '507f1f77bcf86cd799439022';

  const key = buildStoreObjectKey(
    {
      storeUserId: storeA,
      scope: 'attachment',
      parentType: 'PURCHASE',
      parentId: '507f1f77bcf86cd799439099',
      fileName: '../supplier bill?.pdf',
      mimeType: 'application/pdf'
    },
    TEST_S3_ENV
  );
  assert.ok(key.startsWith(`env-test/stores/${storeA}/attachments/purchase/507f1f77bcf86cd799439099/`));
  assert.ok(key.endsWith('.pdf'));

  assert.equal(
    assertStoreKeyOwnership(key, storeA, { expectedFolder: 'attachments' }, TEST_S3_ENV),
    key
  );
  assert.throws(
    () => assertStoreKeyOwnership(key, storeB, { expectedFolder: 'attachments' }, TEST_S3_ENV),
    /does not belong to your store/i
  );
  assert.throws(
    () => assertStoreKeyOwnership(key, storeA, { expectedFolder: 'worker-docs' }, TEST_S3_ENV),
    /Invalid S3 object folder/i
  );
  assert.throws(
    () => assertStoreKeyOwnership(`env-test/stores/${storeA}/../secret.pdf`, storeA, {}, TEST_S3_ENV),
    /Invalid S3 object key/i
  );

  // Extract keys from AWS virtual-host, AWS path-style, R2/MinIO path-style, and CDN URLs
  const awsPresigned = `https://dailybikri-test-bucket.s3.ap-south-1.amazonaws.com/${key}?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=deadbeef`;
  assert.equal(extractS3KeyFromRef(awsPresigned, TEST_S3_ENV), key);

  const pathStyle = `https://s3.ap-south-1.amazonaws.com/dailybikri-test-bucket/${key}?X-Amz-Expires=900`;
  assert.equal(extractS3KeyFromRef(pathStyle, TEST_S3_ENV), key);

  const r2Env = {
    ...TEST_S3_ENV,
    S3_ENDPOINT: 'https://r2.example.com',
    S3_PUBLIC_BASE_URL: 'https://media.dailybikri.com'
  };
  assert.equal(extractS3KeyFromRef(`https://r2.example.com/dailybikri-test-bucket/${key}`, r2Env), key);
  assert.equal(extractS3KeyFromRef(`https://media.dailybikri.com/${key}`, r2Env), key);

  // Canonicalization strips ephemeral query signatures back to s3:// (or public CDN when enabled)
  const canonPrivate = canonicalizeStoreMediaRef(
    awsPresigned,
    storeA,
    { expectedFolder: 'attachments' },
    TEST_S3_ENV
  );
  assert.equal(canonPrivate.handled, true);
  assert.equal(canonPrivate.value, `s3://${key}`);

  const prodKey = buildStoreObjectKey(
    { storeUserId: storeA, scope: 'product_photo', fileName: 'item.webp', mimeType: 'image/webp' },
    r2Env
  );
  const canonPublic = canonicalizeStoreMediaRef(
    `s3://${prodKey}`,
    storeA,
    { expectedFolder: 'products' },
    r2Env
  );
  assert.equal(canonPublic.handled, true);
  assert.equal(canonPublic.value, `https://media.dailybikri.com/${prodKey}`);

  // Cross-store presigned URL must be rejected
  assert.throws(
    () => canonicalizeStoreMediaRef(awsPresigned, storeB, { expectedFolder: 'attachments' }, TEST_S3_ENV),
    /does not belong to your store/i
  );
});

test('createPresignedUpload falls back to inline when unconfigured and signs valid URLs when configured', async () => {
  const inlineRes = await createPresignedUpload(
    {
      storeUserId: '507f1f77bcf86cd799439011',
      scope: 'attachment',
      fileName: 'bill.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 1024
    },
    { env: {} }
  );
  assert.deepEqual(inlineRes, { directUpload: false, mode: 'inline' });

  await assert.rejects(
    () =>
      createPresignedUpload(
        {
          storeUserId: '507f1f77bcf86cd799439011',
          scope: 'store_logo',
          fileName: 'evil.svg',
          mimeType: 'image/svg+xml',
          sizeBytes: 100
        },
        { env: TEST_S3_ENV }
      ),
    /PNG, JPG, WebP or GIF/i
  );

  await assert.rejects(
    () =>
      createPresignedUpload(
        {
          storeUserId: '507f1f77bcf86cd799439011',
          scope: 'worker_photo',
          fileName: 'big.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 900 * 1024
        },
        { env: TEST_S3_ENV }
      ),
    /512 KB/i
  );

  const presigned = await createPresignedUpload(
    {
      storeUserId: '507f1f77bcf86cd799439011',
      scope: 'attachment',
      parentType: 'EXPENSE',
      parentId: '507f1f77bcf86cd799439055',
      fileName: 'bill.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 250000
    },
    { env: TEST_S3_ENV }
  );
  assert.equal(presigned.directUpload, true);
  assert.equal(presigned.method, 'PUT');
  assert.ok(presigned.uploadUrl.includes('X-Amz-Signature='));
  assert.ok(presigned.previewUrl.includes('X-Amz-Signature='));
  assert.ok(presigned.key.includes('attachments/expense/507f1f77bcf86cd799439055/'));
  assert.equal(presigned.assetRef, `s3://${presigned.key}`);
});

test('attachmentService and rojgarService support S3 keys, presigned read URLs, and S3 cleanup on delete', async (t) => {
  withS3Env(t);
  const storeUserId = new mongoose.Types.ObjectId();
  const parentId = new mongoose.Types.ObjectId();
  const workerId = new mongoose.Types.ObjectId();

  const sentCommands = [];
  t.mock.method(S3Client.prototype, 'send', async (cmd) => {
    sentCommands.push(cmd.constructor.name);
    return {};
  });

  t.mock.method(Purchase, 'exists', async () => ({ _id: parentId }));
  t.mock.method(Attachment, 'countDocuments', async () => 0);

  const attachmentRows = [];
  t.mock.method(Attachment, 'create', async (doc) => {
    const saved = {
      ...doc,
      _id: new mongoose.Types.ObjectId(),
      toJSON() {
        return { ...this, id: String(this._id) };
      }
    };
    attachmentRows.push(saved);
    return saved;
  });
  t.mock.method(Attachment, 'find', () => ({
    lean: async () => attachmentRows
  }));
  t.mock.method(Attachment, 'deleteOne', async () => ({ deletedCount: 1 }));
  t.mock.method(Attachment, 'deleteMany', async () => ({ deletedCount: attachmentRows.length }));

  const attKey = buildStoreObjectKey({
    storeUserId,
    scope: 'attachment',
    parentType: 'PURCHASE',
    parentId,
    fileName: 'gst-bill.pdf',
    mimeType: 'application/pdf'
  });

  const savedAtt = await addAttachmentForUser({
    userId: storeUserId,
    data: {
      parentType: 'PURCHASE',
      parentId: String(parentId),
      fileName: 'gst-bill.pdf',
      mimeType: 'application/pdf',
      size: 12345,
      s3Key: attKey
    }
  });
  assert.equal(savedAtt.storageProvider, 's3');
  assert.equal(savedAtt.s3Key, attKey);
  assert.equal(savedAtt.dataUrl, '');

  const readPayload = await resolveAttachmentAccessPayload(savedAtt);
  assert.equal(readPayload.s3Key, undefined);
  assert.ok(readPayload.url.includes('X-Amz-Signature='));

  await deleteAttachmentForUser({ attachment: savedAtt, userId: storeUserId });
  assert.ok(sentCommands.includes('DeleteObjectCommand'));

  await deleteAttachmentsForParent({
    userId: storeUserId,
    parentType: 'PURCHASE',
    parentId: String(parentId)
  });
  assert.equal(sentCommands.filter((n) => n === 'DeleteObjectCommand').length, 2);

  // Worker KYC docs + photo cleanup on worker deletion
  const workerPhotoKey = buildStoreObjectKey({
    storeUserId,
    scope: 'worker_photo',
    fileName: 'avatar.jpg',
    mimeType: 'image/jpeg'
  });
  const docKey = buildStoreObjectKey({
    storeUserId,
    scope: 'worker_document',
    workerId,
    fileName: 'aadhaar.pdf',
    mimeType: 'application/pdf'
  });

  t.mock.method(RojgarWorkerDocument, 'create', async (doc) => ({
    ...doc,
    _id: new mongoose.Types.ObjectId(),
    toJSON() {
      return { ...this, id: String(this._id) };
    }
  }));
  const savedDoc = await addRojgarWorkerDocument({
    userId: storeUserId,
    workerId: String(workerId),
    data: {
      kind: 'AADHAAR',
      fileName: 'aadhaar.pdf',
      mimeType: 'application/pdf',
      size: 4096,
      s3Key: docKey
    }
  });
  assert.equal(savedDoc.storageProvider, 's3');
  const resolvedDoc = await resolveWorkerDocumentAccessPayload(savedDoc);
  assert.equal(resolvedDoc.s3Key, undefined);
  assert.ok(resolvedDoc.url.includes('X-Amz-Signature='));

  t.mock.method(RojgarWorkerDocument, 'find', async () => [savedDoc]);
  t.mock.method(RojgarWorkerDocument, 'deleteMany', async () => ({ deletedCount: 1 }));
  t.mock.method(RojgarWorker, 'deleteOne', async () => ({ deletedCount: 1 }));
  const { default: RojgarEntry } = await import('../server/models/RojgarEntry.js');
  t.mock.method(RojgarEntry, 'find', async () => []);

  await deleteRojgarWorkerForUser({
    worker: { _id: workerId, name: 'Raju', photoUrl: `s3://${workerPhotoKey}` },
    targetUserId: storeUserId
  });
  assert.ok(sentCommands.includes('DeleteObjectsCommand'));
});

test('POST /api/storage/presign and PUT /api/settings / /api/products enforce auth, roles, and S3 canonicalization', async (t) => {
  withS3Env(t);
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  const prevConn = global.mongoose?.conn ?? null;
  global.mongoose = { conn: mongoose, promise: Promise.resolve(mongoose) };

  const adminId = new mongoose.Types.ObjectId();
  const cashierId = new mongoose.Types.ObjectId();
  const otherAdminId = new mongoose.Types.ObjectId();

  const users = [
    { _id: adminId, username: 's3_admin', password: 'hashed-test-password', role: 'admin', isActive: true, isVerified: true, comparePassword: async () => true, save: async function s() { return this; } },
    { _id: cashierId, username: 's3_cashier', password: 'hashed-test-password', role: 'cashier', ownerId: adminId, isActive: true, isVerified: true, comparePassword: async () => true, save: async function s() { return this; } },
    { _id: otherAdminId, username: 's3_other', password: 'hashed-test-password', role: 'admin', isActive: true, isVerified: true, comparePassword: async () => true, save: async function s() { return this; } }
  ];
  const subs = [
    { _id: new mongoose.Types.ObjectId(), userId: adminId, planTier: 'enterprise', status: 'active', endDate: new Date(Date.now() + 86400000) },
    { _id: new mongoose.Types.ObjectId(), userId: otherAdminId, planTier: 'base', status: 'active', endDate: new Date(Date.now() + 86400000) }
  ];
  const settingsDocs = [{ _id: new mongoose.Types.ObjectId(), userId: adminId, logoUrl: '' }];

  const s3Deletes = [];
  t.mock.method(S3Client.prototype, 'send', async (cmd) => {
    s3Deletes.push(cmd.input?.Key);
    return {};
  });
  t.mock.method(User, 'findOne', async (q) => users.find((u) => u.username === q?.username) || null);
  t.mock.method(User, 'findById', async (id) => users.find((u) => String(u._id) === String(id)) || null);
  t.mock.method(Subscription, 'findOne', async (q) => subs.find((s) => String(s.userId) === String(q.userId)) || null);
  t.mock.method(Settings, 'findOne', (q) => {
    const doc = settingsDocs.find((s) => String(s.userId) === String(q.userId)) || null;
    return {
      lean: async () => doc,
      then: (res, rej) => Promise.resolve(doc).then(res, rej)
    };
  });
  t.mock.method(Settings, 'findOneAndUpdate', async (q, update) => {
    let doc = settingsDocs.find((s) => String(s.userId) === String(q.userId));
    if (!doc) {
      doc = { _id: new mongoose.Types.ObjectId(), userId: q.userId };
      settingsDocs.push(doc);
    }
    Object.assign(doc, update);
    return { ...doc };
  });
  t.mock.method(Product, 'findOne', async () => null);
  t.mock.method(Product, 'create', async (doc) => ({ _id: new mongoose.Types.ObjectId(), ...doc }));

  const { default: app } = await import('../server/index.js');
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  async function signToken(baseUrl, username) {
    const r = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '198.51.100.9' },
      body: JSON.stringify({ identifier: username, password: 'TestPassword!9' })
    });
    const d = await r.json();
    assert.equal(r.status, 200, `Login failed for ${username}: ${d?.message}`);
    return d.token;
  }

  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const adminToken = await signToken(baseUrl, 's3_admin');
    const cashierToken = await signToken(baseUrl, 's3_cashier');
    const otherToken = await signToken(baseUrl, 's3_other');

    // Unauthenticated rejected
    const rUnauth = await fetch(`${baseUrl}/api/storage/presign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'store_logo', fileName: 'a.png', mimeType: 'image/png', sizeBytes: 100 })
    });
    assert.equal(rUnauth.status, 401);

    // Cashier cannot presign store logo
    const rCashier = await fetch(`${baseUrl}/api/storage/presign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cashierToken}` },
      body: JSON.stringify({ scope: 'store_logo', fileName: 'a.png', mimeType: 'image/png', sizeBytes: 100 })
    });
    assert.equal(rCashier.status, 403);

    // Base plan cannot presign Rojgar worker documents
    const rBaseRojgar = await fetch(`${baseUrl}/api/storage/presign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${otherToken}` },
      body: JSON.stringify({ scope: 'worker_document', fileName: 'id.pdf', mimeType: 'application/pdf', sizeBytes: 500 })
    });
    assert.equal(rBaseRojgar.status, 403);

    // Admin presigns store_logo -> gets uploadUrl + previewUrl -> PUT /api/settings canonicalizes to s3://
    const rPresignLogo = await fetch(`${baseUrl}/api/storage/presign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ scope: 'store_logo', fileName: 'logo.webp', mimeType: 'image/webp', sizeBytes: 2048 })
    });
    assert.equal(rPresignLogo.status, 200);
    const logoPresign = await rPresignLogo.json();
    assert.equal(logoPresign.directUpload, true);
    assert.ok(logoPresign.uploadUrl.includes('X-Amz-Signature='));

    const rSaveSettings = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ logoUrl: logoPresign.previewUrl })
    });
    assert.equal(rSaveSettings.status, 200);
    const savedSettingsData = await rSaveSettings.json();
    assert.equal(settingsDocs[0].logoUrl, `s3://${logoPresign.key}`);
    assert.ok(savedSettingsData.settings.logoUrl.includes('X-Amz-Signature='));

    // Cross-store S3 logo reference is rejected
    const rCrossStoreLogo = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${otherToken}` },
      body: JSON.stringify({ logoUrl: logoPresign.previewUrl })
    });
    assert.equal(rCrossStoreLogo.status, 400);

    // Removing logo triggers S3 delete of old key
    const rClearLogo = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ logoUrl: '' })
    });
    assert.equal(rClearLogo.status, 200);
    assert.ok(s3Deletes.includes(logoPresign.key));

    // Presigning & creating product with S3 photo canonicalizes and hydrates response
    const rPresignProd = await fetch(`${baseUrl}/api/storage/presign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ scope: 'product_photo', fileName: 'tea.webp', mimeType: 'image/webp', sizeBytes: 1500 })
    });
    const prodPresign = await rPresignProd.json();
    const rProdCreate = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Assam Tea',
        sellingPrice: 250,
        photoUrl: prodPresign.previewUrl,
        photoUrls: [prodPresign.previewUrl]
      })
    });
    assert.equal(rProdCreate.status, 201);
    const prodData = await rProdCreate.json();
    assert.ok(prodData.product.photoUrl.includes('X-Amz-Signature='));
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    if (global.mongoose) global.mongoose.conn = prevConn;
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
  }
});

test('resolveLatestApkInfo resolves S3 manifest and signed APK URL when S3 is configured', async (t) => {
  t.mock.method(S3Client.prototype, 'send', async (cmd) => {
    if (cmd.constructor.name === 'GetObjectCommand') {
      return {
        Body: {
          transformToString: async () =>
            JSON.stringify({
              appName: 'DailyBikri',
              version: '1.0.9',
              versionCode: 9,
              packageName: 'com.dailybikri.app',
              fileName: 'dailybikri_V_15_12_26_08.apk',
              key: 'env-test/releases/android/dailybikri_V_15_12_26_08.apk',
              sizeBytes: 98_500_000,
              updatedAt: '2026-12-15T08:00:00.000Z'
            })
        }
      };
    }
    return {};
  });

  const info = await resolveLatestApkInfo({
    env: {
      ...TEST_S3_ENV,
      VERCEL: '1'
    },
    bypassCache: true
  });
  assert.equal(info.available, true);
  assert.equal(info.hasDirectApk, true);
  assert.equal(info.source, 's3');
  assert.equal(info.version, '1.0.9');
  assert.equal(info.fileName, 'dailybikri_V_15_12_26_08.apk');
  assert.ok(info.directUrl.includes('X-Amz-Signature='));
});

test('migrate-media-to-s3 supports dry-run and apply migration across all inline media collections', async () => {
  const parsed = parseMigrationArgs(['--apply', '--limit=50', '--collection=products']);
  assert.deepEqual(parsed, { apply: true, dryRun: false, limit: 50, collection: 'products' });
  assert.equal(parseMigrationArgs([]).dryRun, true);

  const pngDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';
  assert.equal(parseDataUrlToBuffer(pngDataUrl).mimeType, 'image/png');

  const storeId = new mongoose.Types.ObjectId();
  const attDoc = {
    _id: new mongoose.Types.ObjectId(),
    userId: storeId,
    parentType: 'PURCHASE',
    parentId: 'p1',
    fileName: 'bill.png',
    dataUrl: pngDataUrl,
    s3Key: '',
    saveCalls: 0,
    async save() {
      this.saveCalls += 1;
    }
  };
  const workerDoc = {
    _id: new mongoose.Types.ObjectId(),
    userId: storeId,
    workerId: 'w1',
    fileName: 'pan.png',
    dataUrl: pngDataUrl,
    s3Key: '',
    async save() {}
  };
  const worker = {
    _id: new mongoose.Types.ObjectId(),
    userId: storeId,
    photoUrl: pngDataUrl,
    async save() {}
  };
  const product = {
    _id: new mongoose.Types.ObjectId(),
    userId: storeId,
    photoUrl: pngDataUrl,
    photoUrls: [pngDataUrl],
    async save() {}
  };
  const settings = {
    _id: new mongoose.Types.ObjectId(),
    userId: storeId,
    logoUrl: pngDataUrl,
    async save() {}
  };
  const expense = {
    _id: new mongoose.Types.ObjectId(),
    userId: storeId,
    receiptUrl: pngDataUrl,
    async save() {}
  };

  const mockModels = {
    Attachment: { find: async () => [attDoc] },
    RojgarWorkerDocument: { find: async () => [workerDoc] },
    RojgarWorker: { find: async () => [worker] },
    Product: { find: async () => [product] },
    Settings: { find: async () => [settings] },
    Expense: { find: async () => [expense] }
  };

  const uploadedKeys = [];
  const drySummary = await runMediaMigration({
    apply: false,
    models: mockModels,
    uploadFn: async ({ key }) => {
      uploadedKeys.push(key);
    }
  });
  assert.equal(drySummary.mode, 'dry-run');
  assert.equal(uploadedKeys.length, 0);
  assert.equal(attDoc.saveCalls, 0);
  assert.equal(drySummary.attachments.migrated, 1);

  const prevEnv = { ...process.env };
  Object.assign(process.env, TEST_S3_ENV);
  try {
    const applySummary = await runMediaMigration({
      apply: true,
      models: mockModels,
      uploadFn: async ({ key }) => {
        uploadedKeys.push(key);
      }
    });
    assert.equal(applySummary.mode, 'apply');
    assert.equal(uploadedKeys.length, 6);
    assert.equal(attDoc.storageProvider, 's3');
    assert.equal(attDoc.dataUrl, '');
    assert.ok(attDoc.s3Key.includes('attachments/purchase/p1/'));
    assert.equal(workerDoc.storageProvider, 's3');
    assert.ok(worker.photoUrl.startsWith('s3://'));
    assert.ok(product.photoUrl.startsWith('s3://'));
    assert.equal(product.photoUrls[0], product.photoUrl);
    assert.ok(settings.logoUrl.startsWith('s3://'));
    assert.ok(expense.receiptUrl.startsWith('s3://'));
  } finally {
    process.env = prevEnv;
  }
});

test('web s3Upload helper handles presigned PUT uploads, inline fallback, and PUT error surfacing', async (t) => {
  const sampleDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const parsed = dataUrlToBlob(sampleDataUrl);
  assert.equal(parsed.mimeType, 'image/png');
  assert.ok(parsed.size > 0);
  assert.throws(() => dataUrlToBlob('not-a-data-url'), /Invalid file data/);

  const calls = [];
  let mode = 's3';
  const mockAdapter = async (config) => {
    const hdrs = config.headers?.toJSON ? config.headers.toJSON() : { ...(config.headers || {}) };
    calls.push({ url: String(config.url), method: String(config.method || 'GET').toUpperCase(), headers: hdrs });
    if (String(config.url) === '/api/storage/presign') {
      if (mode === 'disabled') {
        return {
          status: 200,
          statusText: 'OK',
          headers: { 'content-type': 'application/json' },
          data: { success: true, directUpload: false },
          config
        };
      }
      return {
        status: 200,
        statusText: 'OK',
        headers: { 'content-type': 'application/json' },
        data: {
          success: true,
          directUpload: true,
          method: 'PUT',
          uploadUrl: 'https://bucket.s3.ap-south-1.amazonaws.com/signed-put',
          headers: { 'Content-Type': 'image/png' },
          key: 'env-test/stores/store1/logos/1-logo.png',
          assetRef: 's3://env-test/stores/store1/logos/1-logo.png',
          previewUrl: 'https://cdn.example.com/env-test/stores/store1/logos/1-logo.png'
        },
        config
      };
    }
    if (mode === 'put-fail') {
      return {
        status: 403,
        statusText: 'Forbidden',
        headers: { 'content-type': 'text/plain' },
        data: 'AccessDenied',
        config
      };
    }
    return {
      status: 200,
      statusText: 'OK',
      headers: {},
      data: '',
      config
    };
  };
  const prevApiAdapter = apiClient.defaults.adapter;
  const prevAxiosAdapter = axios.defaults.adapter;
  apiClient.defaults.adapter = mockAdapter;
  axios.defaults.adapter = mockAdapter;
  t.after(() => {
    apiClient.defaults.adapter = prevApiAdapter;
    axios.defaults.adapter = prevAxiosAdapter;
  });

  const okRes = await uploadToS3IfEnabled({
    scope: 'store_logo',
    dataUrl: sampleDataUrl,
    fileName: 'logo.png',
    token: 'jwt-abc'
  });
  assert.equal(okRes.directUpload, true);
  assert.equal(okRes.assetRef, 's3://env-test/stores/store1/logos/1-logo.png');
  assert.equal(okRes.previewUrl, 'https://cdn.example.com/env-test/stores/store1/logos/1-logo.png');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, '/api/storage/presign');
  assert.equal(calls[0].headers.Authorization, 'Bearer jwt-abc');
  assert.equal(calls[1].method, 'PUT');

  mode = 'disabled';
  const fallbackRes = await uploadToS3IfEnabled({
    scope: 'store_logo',
    dataUrl: sampleDataUrl,
    fileName: 'logo.png'
  });
  assert.deepEqual(fallbackRes, { directUpload: false });

  mode = 'put-fail';
  await assert.rejects(
    () =>
      uploadToS3IfEnabled({
        scope: 'store_logo',
        dataUrl: sampleDataUrl,
        fileName: 'logo.png'
      }),
    /Could not upload file to cloud storage/
  );
});
