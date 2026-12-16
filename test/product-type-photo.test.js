import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

import {
  NON_STOCK_PRODUCT_TYPES,
  PRODUCT_TYPES,
  getProductTypeMeta,
  isStockTrackedProduct,
  isValidProductTypeInput,
  normalizeProductType,
  productTypeRequiresStock
} from '../shared/productTypes.js';
import {
  getProductTypeMeta as mobileGetProductTypeMeta,
  isStockTrackedProduct as mobileIsStockTrackedProduct,
  normalizeProductType as mobileNormalizeProductType,
  productTypeRequiresStock as mobileProductTypeRequiresStock
} from '../mobile/src/utils/productTypes.js';
import {
  MAX_PRODUCT_PHOTOS,
  resolveProductPhotoPayload,
  validateProductPhotoUrl,
  validateProductPhotoUrls
} from '../server/utils/security.js';
import {
  MAX_PRODUCT_PHOTOS as WEB_MAX_PRODUCT_PHOTOS,
  normalizeProductPhotos as webNormalizeProductPhotos,
  prepareProductPhotos as webPrepareProductPhotos
} from '../src/utils/productPhoto.js';
import { adjustPurchaseStockAndCost } from '../server/utils/purchaseService.js';
import { importBulkProducts } from '../server/utils/bulkProductImport.js';
import { parseBulkProductRows as webParseBulkProductRows } from '../src/utils/bulkProductParser.js';
import { parseBulkProductRows as mobileParseBulkProductRows } from '../mobile/src/utils/bulkProductParser.ts';
import { applyOptimisticStockDelta as webApplyOptimisticStockDelta } from '../src/utils/liveSync.js';
import { applyOptimisticStockDelta as mobileApplyOptimisticStockDelta } from '../mobile/src/utils/liveSync.ts';
import {
  computeDashboardMetrics as mobileComputeDashboardMetrics,
  computeReportData as mobileComputeReportData,
  isLowStockProduct as mobileIsLowStockProduct
} from '../mobile/src/utils/analytics.ts';
import Product from '../server/models/Product.js';
import InventoryUnit from '../server/models/InventoryUnit.js';
import User from '../server/models/User.js';

function makeQueryResult(value) {
  return {
    lean: async () => value,
    select: () => makeQueryResult(value),
    limit: () => makeQueryResult(value),
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject)
  };
}

async function withTestServer(fn) {
  const prevEnv = process.env.NODE_ENV;
  const prevSecret = process.env.JWT_SECRET;
  const prevConn = global.mongoose?.conn ?? null;
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'product-type-photo-test-secret';
  global.mongoose = global.mongoose || {};
  if (!global.mongoose.conn) {
    global.mongoose.conn = {};
  }

  const { default: app, adjustStockForItems } = await import('../server/index.js');
  const srv = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = srv.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn({ baseUrl, adjustStockForItems });
  } finally {
    await new Promise((resolve) => srv.close(resolve));
    if (global.mongoose) {
      global.mongoose.conn = prevConn;
    }
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
    if (prevSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = prevSecret;
  }
}

async function signAdminToken(baseUrl, adminUser) {
  const prevFindOne = User.findOne;
  User.findOne = async () => ({
    ...adminUser,
    password: 'hashed-password',
    isActive: true,
    isVerified: true,
    failedLoginAttempts: 0,
    lockUntil: null,
    comparePassword: async () => true,
    save: async function saveSelf() {
      return this;
    }
  });
  try {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: adminUser.username, password: 'secret' })
    });
    const data = await res.json();
    assert.ok(data?.token, 'Expected JWT token from test login');
    return data.token;
  } finally {
    User.findOne = prevFindOne;
  }
}

test('shared and mobile productType helpers enforce non-stock rules uniformly', () => {
  assert.deepEqual(PRODUCT_TYPES, ['physical', 'service', 'license', 'digital']);
  assert.deepEqual(NON_STOCK_PRODUCT_TYPES, ['service', 'license', 'digital']);

  assert.equal(normalizeProductType('Service'), 'service');
  assert.equal(normalizeProductType('licence'), 'license');
  assert.equal(normalizeProductType('Digital Product'), 'digital');
  assert.equal(normalizeProductType('unexpected'), 'physical');
  assert.equal(normalizeProductType(''), 'physical');

  assert.equal(isValidProductTypeInput('service'), true);
  assert.equal(isValidProductTypeInput('LICENCE'), true);
  assert.equal(isValidProductTypeInput('digital product'), true);
  assert.equal(isValidProductTypeInput('crypto_token'), false);

  for (const type of ['physical', 'service', 'license', 'digital']) {
    assert.equal(mobileNormalizeProductType(type), type);
    assert.equal(productTypeRequiresStock(type), type === 'physical');
    assert.equal(mobileProductTypeRequiresStock(type), type === 'physical');
    assert.equal(getProductTypeMeta(type).maintainsStock, mobileGetProductTypeMeta(type).maintainsStock);
  }

  assert.equal(isStockTrackedProduct({ productType: 'physical', trackQuantity: true }), true);
  assert.equal(isStockTrackedProduct({ productType: 'physical', trackQuantity: false }), false);
  assert.equal(isStockTrackedProduct({ productType: 'service', trackQuantity: true }), false);
  assert.equal(isStockTrackedProduct({ productType: 'license', trackQuantity: true }), false);
  assert.equal(isStockTrackedProduct({ productType: 'digital', trackQuantity: true }), false);
  assert.equal(mobileIsStockTrackedProduct({ productType: 'digital', trackQuantity: true }), false);
});

test('validateProductPhotoUrl accepts safe raster images / https URLs and blocks unsafe inputs', () => {
  assert.equal(validateProductPhotoUrl('').ok, true);
  assert.equal(validateProductPhotoUrl('https://cdn.example.com/items/tea.webp').ok, true);
  assert.equal(validateProductPhotoUrl('data:image/png;base64,iVBORw0KGgo=').ok, true);
  assert.equal(validateProductPhotoUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg==').ok, true);

  assert.equal(validateProductPhotoUrl('http://insecure.example.com/item.jpg').ok, false);
  assert.equal(validateProductPhotoUrl('javascript:alert(1)').ok, false);
  assert.equal(validateProductPhotoUrl('data:image/svg+xml;base64,PHN2Zz4=').ok, false);
  assert.equal(validateProductPhotoUrl(`data:image/jpeg;base64,${'A'.repeat(1_200_000)}`).ok, false);
});

test('validateProductPhotoUrls and resolveProductPhotoPayload enforce max 5 images and keep primary photoUrl synced', () => {
  assert.equal(MAX_PRODUCT_PHOTOS, 5);
  assert.equal(WEB_MAX_PRODUCT_PHOTOS, 5);

  const img1 = 'https://cdn.example.com/items/1.png';
  const img2 = 'https://cdn.example.com/items/2.png';
  const img3 = 'https://cdn.example.com/items/3.png';
  const img4 = 'https://cdn.example.com/items/4.png';
  const img5 = 'data:image/png;base64,iVBORw0KGgo=';
  const img6 = 'https://cdn.example.com/items/6.png';

  assert.equal(validateProductPhotoUrls('not-an-array').ok, false);
  assert.equal(validateProductPhotoUrls([img1, img2, img3, img4, img5]).ok, true);
  const sixRes = validateProductPhotoUrls([img1, img2, img3, img4, img5, img6]);
  assert.equal(sixRes.ok, false);
  assert.match(sixRes.message, /at most 5/i);

  // Sync primary photoUrl from photoUrls
  const resolvedMulti = resolveProductPhotoPayload({ photoUrls: [img2, img3] });
  assert.equal(resolvedMulti.ok, true);
  assert.equal(resolvedMulti.photoUrl, img2);
  assert.deepEqual(resolvedMulti.photoUrls, [img2, img3]);

  // Backwards-compatible single photoUrl populates photoUrls
  const resolvedSingle = resolveProductPhotoPayload({ photoUrl: img1 });
  assert.equal(resolvedSingle.ok, true);
  assert.equal(resolvedSingle.photoUrl, img1);
  assert.deepEqual(resolvedSingle.photoUrls, [img1]);

  // Web & mobile client helpers share the 5-image cap
  assert.deepEqual(webNormalizeProductPhotos({ photoUrl: img1 }), [img1]);
  assert.deepEqual(
    webNormalizeProductPhotos({ photoUrls: [img1, img2, img3, img4, img5, img6] }),
    [img1, img2, img3, img4, img5]
  );
  const mobilePhotoSource = fs.readFileSync('mobile/src/utils/productPhoto.ts', 'utf8');
  assert.match(mobilePhotoSource, /MAX_PRODUCT_PHOTOS = 5/);
  assert.match(mobilePhotoSource, /selectionLimit:\s*limit/);
});

test('prepareProductPhotos caps selection at 5 images', async () => {
  const full = await webPrepareProductPhotos([{ name: 'a.png', type: 'image/png' }], MAX_PRODUCT_PHOTOS);
  assert.deepEqual(full.photos, []);
  assert.equal(full.skippedExtra, 1);
});

test('POST & PUT /api/products enforce productType non-stock rules, photo validation, and unit guards', async (t) => {
  const storeUserId = new mongoose.Types.ObjectId();
  const adminUser = {
    _id: storeUserId,
    username: 'ptype_admin',
    name: 'Admin',
    role: 'admin',
    isActive: true,
    isVerified: true
  };
  t.mock.method(User, 'findById', async (id) => (String(id) === String(storeUserId) ? adminUser : null));

  let savedDoc = null;
  t.mock.method(Product, 'findOne', () => makeQueryResult(null));
  t.mock.method(Product, 'create', async (doc) => {
    const created = {
      _id: new mongoose.Types.ObjectId(),
      ...doc,
      toObject() {
        return this;
      }
    };
    savedDoc = created;
    return created;
  });

  await withTestServer(async ({ baseUrl }) => {
    const token = await signAdminToken(baseUrl, adminUser);

    // 1. Reject invalid productType
    const badTypeRes = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: 'Consulting', productType: 'invalid_type', sellingPrice: 500 })
    });
    assert.equal(badTypeRes.status, 400);

    // 2. Reject SVG photoUri XSS payload
    const badPhotoRes = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        name: 'Installation',
        productType: 'service',
        photoUrl: 'data:image/svg+xml;base64,PHN2Zz4=',
        sellingPrice: 500
      })
    });
    assert.equal(badPhotoRes.status, 400);

    // 3. Create License product with valid photo + forged stock/trackQuantity/dimensions -> coerced to non-stock
    const goodRes = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        name: 'Annual Antivirus Key',
        productType: 'licence',
        photoUrl: 'data:image/png;base64,iVBORw0KGgo=',
        sellingPrice: 1200,
        stock: 99,
        trackQuantity: true,
        trackingType: 'serial',
        weight: 250,
        processingTime: 3,
        variants: [{ id: 'v1', title: '1 Year', sellingPrice: 1200, stock: 50, trackQuantity: true }]
      })
    });
    assert.equal(goodRes.status, 201);
    const created = await goodRes.json();
    assert.equal(created.product.productType, 'license');
    assert.equal(created.product.photoUrl, 'data:image/png;base64,iVBORw0KGgo=');
    assert.deepEqual(created.product.photoUrls, ['data:image/png;base64,iVBORw0KGgo=']);
    assert.equal(created.product.trackQuantity, false);
    assert.equal(created.product.stock, 0);
    assert.equal(created.product.trackingType, 'none');
    assert.equal(created.product.weight, 0);
    assert.equal(created.product.processingTime, 0);
    assert.equal(created.product.variants[0].trackQuantity, false);
    assert.equal(created.product.variants[0].stock, 0);
    assert.equal(savedDoc.productType, 'license');

    // 3b. Reject POST /api/products when > 5 product images are uploaded, accept 5
    const fiveImgs = [
      'https://cdn.example.com/p1.png',
      'https://cdn.example.com/p2.png',
      'https://cdn.example.com/p3.png',
      'https://cdn.example.com/p4.png',
      'https://cdn.example.com/p5.png'
    ];
    const sixPhotoRes = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        name: 'Six Photo Product',
        sellingPrice: 500,
        photoUrls: [...fiveImgs, 'https://cdn.example.com/p6.png']
      })
    });
    assert.equal(sixPhotoRes.status, 400);

    const fivePhotoRes = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        name: 'Five Photo Product',
        sellingPrice: 500,
        photoUrls: fiveImgs
      })
    });
    assert.equal(fivePhotoRes.status, 201);
    const fiveCreated = await fivePhotoRes.json();
    assert.equal(fiveCreated.product.photoUrl, fiveImgs[0]);
    assert.deepEqual(fiveCreated.product.photoUrls, fiveImgs);

    // 4. PUT /api/products/:id blocks switching physical -> service if InventoryUnit rows exist
    const existingProdId = new mongoose.Types.ObjectId();
    t.mock.method(InventoryUnit, 'find', () =>
      makeQueryResult([{ _id: new mongoose.Types.ObjectId(), productId: existingProdId }])
    );
    t.mock.method(Product, 'findOne', () =>
      makeQueryResult({
        _id: existingProdId,
        userId: storeUserId,
        productType: 'physical',
        trackingType: 'imei',
        stock: 1
      })
    );

    const blockedPut = await fetch(`${baseUrl}/api/products/${existingProdId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: 'Phone', productType: 'service', sellingPrice: 15000 })
    });
    assert.equal(blockedPut.status, 400);

    // 5. PUT /api/products/:id clears photo & converts unitless physical -> digital cleanly
    t.mock.method(InventoryUnit, 'find', () => makeQueryResult([]));
    let capturedUpdate = null;
    t.mock.method(Product, 'findOneAndUpdate', async (_q, update) => {
      capturedUpdate = update;
      return { _id: existingProdId, userId: storeUserId, ...update };
    });

    const blockedPutPhotos = await fetch(`${baseUrl}/api/products/${existingProdId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        name: 'Too Many Photos',
        sellingPrice: 299,
        photoUrls: [
          'https://cdn.example.com/1.png',
          'https://cdn.example.com/2.png',
          'https://cdn.example.com/3.png',
          'https://cdn.example.com/4.png',
          'https://cdn.example.com/5.png',
          'https://cdn.example.com/6.png'
        ]
      })
    });
    assert.equal(blockedPutPhotos.status, 400);

    const allowedPut = await fetch(`${baseUrl}/api/products/${existingProdId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        name: 'PDF E-Book',
        productType: 'digital',
        photoUrl: '',
        sellingPrice: 299,
        stock: 12,
        trackQuantity: true
      })
    });
    assert.equal(allowedPut.status, 200);
    assert.equal(capturedUpdate.productType, 'digital');
    assert.equal(capturedUpdate.photoUrl, '');
    assert.deepEqual(capturedUpdate.photoUrls, []);
    assert.equal(capturedUpdate.trackQuantity, false);
    assert.equal(capturedUpdate.stock, 0);
  });
});

test('server stock adjustment & purchase cost helpers skip stock mutations for service/license/digital items', async (t) => {
  await withTestServer(async ({ adjustStockForItems }) => {
    const prodId = new mongoose.Types.ObjectId();
    const userId = new mongoose.Types.ObjectId();

    const bulkOps = [];
    t.mock.method(Product, 'bulkWrite', async (ops) => {
      bulkOps.push(...ops);
      return { modifiedCount: 0 };
    });
    const singleFilters = [];
    t.mock.method(Product, 'findOneAndUpdate', async (filter, update) => {
      singleFilters.push({ filter, update });
      return null;
    });

    // Multi-item path in adjustStockForItems
    await adjustStockForItems(
      [
        { id: String(prodId), quantity: 2 },
        { id: String(prodId), variantId: 'v1', quantity: 1 },
        { id: String(prodId), variantId: 'v2', quantity: 4 },
        { id: String(prodId), quantity: 1 }
      ],
      userId,
      -1
    );
    const multiFilters = [
      ...bulkOps.map((op) => op.updateOne.filter),
      ...singleFilters.map((entry) => entry.filter)
    ];
    assert.equal(multiFilters.length, 4);
    for (const filter of multiFilters) {
      assert.deepEqual(filter.productType, { $nin: NON_STOCK_PRODUCT_TYPES });
      assert.deepEqual(filter.trackQuantity, { $ne: false });
    }

    // Single-item path in adjustStockForItems
    singleFilters.length = 0;
    bulkOps.length = 0;
    await adjustStockForItems([{ id: String(prodId), quantity: 3 }], userId, 1);
    const singlePathFilters = [
      ...bulkOps.map((op) => op.updateOne.filter),
      ...singleFilters.map((entry) => entry.filter)
    ];
    assert.equal(singlePathFilters.length, 1);
    assert.deepEqual(singlePathFilters[0].productType, { $nin: NON_STOCK_PRODUCT_TYPES });

    // Purchase stock adjustment skips stock $inc for non-stock types, while updating cost price cleanly
    singleFilters.length = 0;
    await adjustPurchaseStockAndCost({
      items: [{ id: String(prodId), quantity: 5, rate: 450, unitCost: 450, price: 450, updateCostPrice: true }],
      userId,
      direction: 1,
      updateCost: true
    });
    const stockIncCall = singleFilters.find((entry) => entry.update?.$inc?.stock !== undefined);
    const costSetCall = singleFilters.find((entry) => entry.update?.$set?.costPrice !== undefined);
    assert.ok(stockIncCall, 'Expected stock adjustment filter call');
    assert.deepEqual(stockIncCall.filter.productType, { $nin: NON_STOCK_PRODUCT_TYPES });
    assert.deepEqual(stockIncCall.filter.trackQuantity, { $ne: false });
    assert.equal(stockIncCall.update.$inc.stock, 5);
    assert.ok(costSetCall, 'Expected purchase cost update call');
    assert.equal(costSetCall.update.$set.costPrice, 450);
  });
});

test('bulk import, parsers, liveSync, and analytics exclude non-stock product types from alerts and stock mutations', async () => {
  // 1. Web & Mobile bulk parser
  const sheetRows = [
    {
      'Product Name': 'AC Installation',
      'Product Type': 'Service',
      'Selling Price': '1500',
      Stock: '20'
    },
    {
      'Product Name': 'Tally Renewal',
      'Product Type': 'Licence',
      'Selling Price': '4500',
      Stock: '10'
    },
    {
      'Product Name': 'Design Pack',
      'Product Type': 'Digital Product',
      'Selling Price': '799',
      Stock: '5'
    }
  ];
  const webParsed = webParseBulkProductRows(sheetRows);
  const mobileParsed = mobileParseBulkProductRows(sheetRows);
  assert.equal(webParsed.parsedProducts.length, 3);
  assert.equal(mobileParsed.parsedProducts.length, 3);
  for (const parsed of [webParsed.parsedProducts, mobileParsed.parsedProducts]) {
    assert.equal(parsed[0].productType, 'service');
    assert.equal(parsed[0].trackQuantity, false);
    assert.equal(parsed[0].stock, 0);
    assert.equal(parsed[1].productType, 'license');
    assert.equal(parsed[2].productType, 'digital');
  }

  // 2. Server bulk importer
  let insertedDocs = [];
  const fakeProductModel = {
    find: () => makeQueryResult([]),
    create: async (doc) => {
      const created = { _id: new mongoose.Types.ObjectId(), ...doc };
      insertedDocs.push(created);
      return created;
    }
  };
  const fakeCounterModel = {
    findOneAndUpdate: async () => ({ seq: 1 })
  };
  const importRes = await importBulkProducts({
    ProductModel: fakeProductModel,
    CounterModel: fakeCounterModel,
    userId: new mongoose.Types.ObjectId(),
    rawProducts: [
      {
        name: 'Cloud Backup',
        productType: 'digital',
        photoUrl: 'https://cdn.example.com/cloud.png',
        sellingPrice: 999,
        stock: 50,
        trackQuantity: true
      }
    ]
  });
  assert.equal(importRes.createdCount, 1);
  assert.equal(insertedDocs[0].productType, 'digital');
  assert.equal(insertedDocs[0].trackQuantity, false);
  assert.equal(insertedDocs[0].stock, 0);
  assert.equal(insertedDocs[0].photoUrl, 'https://cdn.example.com/cloud.png');

  // Record error when photoUrl in bulk import is invalid (e.g. non-HTTPS http://)
  const badBulkRes = await importBulkProducts({
    ProductModel: fakeProductModel,
    CounterModel: fakeCounterModel,
    userId: new mongoose.Types.ObjectId(),
    rawProducts: [
      {
        name: 'Bad Photo Item',
        productType: 'service',
        photoUrl: 'http://bad.example/x.png',
        sellingPrice: 100
      }
    ]
  });
  assert.equal(badBulkRes.createdCount, 0);
  assert.equal(badBulkRes.errors.length, 1);
  assert.match(badBulkRes.errors[0], /photo|https/i);

  const tooManyBulkPhotosRes = await importBulkProducts({
    ProductModel: fakeProductModel,
    CounterModel: fakeCounterModel,
    userId: new mongoose.Types.ObjectId(),
    rawProducts: [
      {
        name: 'Too Many Photos Item',
        productType: 'physical',
        photoUrls: [
          'https://cdn.example.com/1.png',
          'https://cdn.example.com/2.png',
          'https://cdn.example.com/3.png',
          'https://cdn.example.com/4.png',
          'https://cdn.example.com/5.png',
          'https://cdn.example.com/6.png'
        ],
        sellingPrice: 100
      }
    ]
  });
  assert.equal(tooManyBulkPhotosRes.createdCount, 0);
  assert.equal(tooManyBulkPhotosRes.errors.length, 1);
  assert.match(tooManyBulkPhotosRes.errors[0], /at most 5/i);

  // 3. Optimistic stock sync (web & mobile)
  const initialProducts = [
    { id: 'p_phys', productType: 'physical', stock: 10, trackQuantity: true },
    { id: 'p_srv', productType: 'service', stock: 0, trackQuantity: true },
    { id: 'p_dig', productType: 'digital', stock: 0, trackQuantity: false }
  ];
  const soldLines = [
    { id: 'p_phys', quantity: 2 },
    { id: 'p_srv', quantity: 3 },
    { id: 'p_dig', quantity: 4 }
  ];
  const nextWeb = webApplyOptimisticStockDelta(initialProducts, soldLines, -1);
  const nextMob = mobileApplyOptimisticStockDelta(initialProducts, soldLines, -1);
  assert.equal(nextWeb[0].stock, 8);
  assert.equal(nextWeb[1].stock, 0);
  assert.equal(nextWeb[2].stock, 0);
  assert.equal(nextMob[0].stock, 8);
  assert.equal(nextMob[1].stock, 0);
  assert.equal(nextMob[2].stock, 0);

  // 4. Mobile dashboard & report analytics exclude non-stock types from low-stock / out-of-stock counts
  const analyticsProducts = [
    { id: '1', name: 'Physical Low', productType: 'physical', stock: 2, minStockAlert: 5, sellingPrice: 100, costPrice: 60 },
    { id: '2', name: 'Service 0', productType: 'service', stock: 0, minStockAlert: 10, sellingPrice: 500, costPrice: 0 },
    { id: '3', name: 'License 0', productType: 'license', stock: 0, minStockAlert: 10, sellingPrice: 1200, costPrice: 0 }
  ];
  assert.equal(mobileIsLowStockProduct(analyticsProducts[0]), true);
  assert.equal(mobileIsLowStockProduct(analyticsProducts[1]), false);
  assert.equal(mobileIsLowStockProduct(analyticsProducts[2]), false);

  const dash = mobileComputeDashboardMetrics({
    products: analyticsProducts,
    invoices: [],
    range: 'all'
  });
  assert.equal(dash.lowStock.length, 1);

  const rep = mobileComputeReportData({
    products: analyticsProducts,
    invoices: [],
    range: 'all'
  });
  assert.equal(rep.stockSummary.lowStockCount, 1);
  assert.equal(rep.stockSummary.outOfStockCount, 0);
  const srvRow = rep.stockRows.find((r) => r.id === '2');
  assert.equal(srvRow.trackQuantity, false);
  assert.equal(srvRow.isOutOfStock, false);
});
