import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

import {
  resolveJwtSecret,
  escapeRegex,
  sanitizeInputObject,
  buildCorsOptions
} from '../server/utils/security.js';
import User from '../server/models/User.js';
import PendingRegistration from '../server/models/PendingRegistration.js';
import Invoice from '../server/models/Invoice.js';
import Customer from '../server/models/Customer.js';
import KhataEntry from '../server/models/KhataEntry.js';
import Settings from '../server/models/Settings.js';
import Subscription from '../server/models/Subscription.js';

test('resolveJwtSecret fails fast in production for missing or weak secrets', () => {
  assert.throws(
    () => resolveJwtSecret({ NODE_ENV: 'production', JWT_SECRET: '' }),
    /Strong JWT_SECRET/i
  );
  assert.throws(
    () => resolveJwtSecret({ NODE_ENV: 'production', JWT_SECRET: 'ezo-billing-secret-key-2026' }),
    /Strong JWT_SECRET/i
  );
  assert.throws(
    () => resolveJwtSecret({ VERCEL: '1', JWT_SECRET: 'short' }),
    /Strong JWT_SECRET/i
  );

  const prodSecret = resolveJwtSecret({
    NODE_ENV: 'production',
    JWT_SECRET: 'super-strong-prod-jwt-secret-key-2026'
  });
  assert.equal(prodSecret, 'super-strong-prod-jwt-secret-key-2026');

  const ephemeral = resolveJwtSecret({ NODE_ENV: 'test' });
  assert.match(ephemeral, /^[a-f0-9]{64}$/);
});

test('sanitizeInputObject strips MongoDB operators and prototype keys while preserving dotted CSV keys', () => {
  const payload = JSON.parse(
    '{"username":"admin","filter":{"$ne":"","ok":1},"__proto__":{"polluted":true},"rows":[{"MRP (Rs.)":120,"$where":"evil"}]}'
  );
  const cleaned = sanitizeInputObject(payload);

  assert.equal(cleaned.username, 'admin');
  assert.deepEqual(cleaned.filter, { ok: 1 });
  assert.equal(Object.prototype.hasOwnProperty.call(cleaned, '__proto__'), false);
  assert.equal({}.polluted, undefined);
  assert.equal(cleaned.rows[0]['MRP (Rs.)'], 120);
  assert.equal('$where' in cleaned.rows[0], false);
  assert.equal(escapeRegex('a+b(c)?[1]*'), 'a\\+b\\(c\\)\\?\\[1\\]\\*');
});

test('buildCorsOptions allows trusted domain and rejects untrusted origins in production', () => {
  const corsOpts = buildCorsOptions({ NODE_ENV: 'production' });

  const checkOrigin = (origin) =>
    new Promise((resolve, reject) => {
      corsOpts.origin(origin, (err, allowed) => (err ? reject(err) : resolve(allowed)));
    });

  return Promise.all([
    checkOrigin(undefined).then((v) => assert.equal(v, true)),
    checkOrigin('https://dailybikri.com').then((v) => assert.equal(v, true)),
    checkOrigin('https://www.dailybikri.com').then((v) => assert.equal(v, true)),
    checkOrigin('https://evil-attacker.example').then((v) => assert.equal(v, false)),
    checkOrigin('http://localhost:5173').then((v) => assert.equal(v, false))
  ]);
});

test('API endpoints enforce authentication, cross-store IDOR isolation, RBAC, headers, CORS, and rate limiting', async () => {
  process.env.NODE_ENV = 'test';
  global.mongoose = { conn: mongoose, promise: Promise.resolve(mongoose) };

  const storeAId = new mongoose.Types.ObjectId();
  const storeBId = new mongoose.Types.ObjectId();
  const cashierAId = new mongoose.Types.ObjectId();

  const invAId = new mongoose.Types.ObjectId();
  const custAId = new mongoose.Types.ObjectId();
  const khataAId = new mongoose.Types.ObjectId();

  const usersStore = [
    {
      _id: storeAId,
      name: 'Store A Admin',
      username: 'storea',
      email: 'storea@example.com',
      password: await bcrypt.hash('secret123', 10),
      role: 'admin',
      ownerId: null,
      isVerified: true,
      isActive: true
    },
    {
      _id: storeBId,
      name: 'Store B Admin',
      username: 'storeb',
      email: 'storeb@example.com',
      password: await bcrypt.hash('secret123', 10),
      role: 'admin',
      ownerId: null,
      isVerified: true,
      isActive: true
    },
    {
      _id: cashierAId,
      name: 'Store A Cashier',
      username: 'cashiera',
      email: '',
      password: await bcrypt.hash('secret123', 10),
      role: 'cashier',
      ownerId: storeAId,
      isVerified: true,
      isActive: true
    }
  ];

  const invoicesStore = [
    {
      _id: invAId,
      userId: storeAId,
      invoiceNumber: 'INV-1001',
      date: new Date(),
      customer: { id: String(custAId), name: 'Ramesh', phone: '9876500001' },
      items: [{ name: 'Rice', quantity: 1, price: 100, total: 100 }],
      subTotal: 100,
      taxTotal: 0,
      grandTotal: 100,
      paidAmount: 0,
      dueAmount: 100,
      paymentMode: 'Udhaar',
      status: 'UNPAID',
      payments: []
    }
  ];

  const customersStore = [
    {
      _id: custAId,
      userId: storeAId,
      name: 'Ramesh',
      phone: '9876500001',
      balance: 200
    }
  ];

  const khataStore = [
    {
      _id: khataAId,
      customerId: String(custAId),
      date: new Date(),
      type: 'DEBIT',
      amount: 200,
      referenceInvoice: '',
      note: 'Manual debit'
    }
  ];

  const settingsStore = [
    {
      _id: new mongoose.Types.ObjectId(),
      userId: storeAId,
      storeName: 'Store A Private Name',
      upiVpa: 'storea@upi',
      themeColor: '#022159',
      themeVersion: 2
    }
  ];

  const subscriptionsStore = [
    {
      _id: new mongoose.Types.ObjectId(),
      userId: storeAId,
      planTier: 'enterprise',
      status: 'active',
      endDate: new Date(Date.now() + 86400000 * 30),
      history: []
    },
    {
      _id: new mongoose.Types.ObjectId(),
      userId: storeBId,
      planTier: 'enterprise',
      status: 'active',
      endDate: new Date(Date.now() + 86400000 * 30),
      history: []
    }
  ];

  const matchQuery = (doc, query) => {
    if (!query || Object.keys(query).length === 0) return true;
    return Object.entries(query).every(([k, v]) => {
      if (k === '$or') return v.some((sub) => matchQuery(doc, sub));
      if (k === '$and') return v.every((sub) => matchQuery(doc, sub));
      return String(doc[k] || '') === String(v || '');
    });
  };

  const wrapDoc = (raw, store, onSave) => ({
    ...raw,
    get id() {
      return String(this._id);
    },
    toJSON() {
      const { _id, ...rest } = this;
      return { ...rest, id: String(_id) };
    },
    async comparePassword(candidate) {
      return bcrypt.compare(candidate, this.password || '');
    },
    async save() {
      if (onSave) onSave(this);
      const idx = store.findIndex((d) => String(d._id) === String(this._id));
      if (idx >= 0) store[idx] = { ...this };
      return this;
    }
  });

  const makeSortableQuery = (items) => ({
    sort() {
      return this;
    },
    lean() {
      return Promise.resolve(items);
    },
    then(resolve, reject) {
      return Promise.resolve(items).then(resolve, reject);
    }
  });

  const mocks = [
    mock.method(User, 'findOne', async (q) => {
      const found = usersStore.find((u) => matchQuery(u, q));
      return found ? wrapDoc(found, usersStore) : null;
    }),
    mock.method(User, 'findById', async (id) => {
      const found = usersStore.find((u) => String(u._id) === String(id));
      return found ? wrapDoc(found, usersStore) : null;
    }),
    mock.method(User, 'countDocuments', async () => usersStore.length),
    mock.method(PendingRegistration, 'findOne', async () => null),
    mock.method(Subscription, 'findOne', async (q) => {
      const found = subscriptionsStore.find((s) => matchQuery(s, q));
      return found ? wrapDoc(found, subscriptionsStore) : null;
    }),
    mock.method(Settings, 'findOne', async (q) => {
      const found = settingsStore.find((s) => matchQuery(s, q));
      return found ? wrapDoc(found, settingsStore) : null;
    }),
    mock.method(Settings, 'findOneAndUpdate', async (q, update) => {
      const found = settingsStore.find((s) => matchQuery(s, q));
      if (found) Object.assign(found, update);
      return found ? wrapDoc(found, settingsStore) : null;
    }),
    mock.method(Invoice, 'find', (q) =>
      makeSortableQuery(invoicesStore.filter((inv) => matchQuery(inv, q)).map((d) => wrapDoc(d, invoicesStore)))
    ),
    mock.method(Invoice, 'findOne', async (q) => {
      const found = invoicesStore.find((inv) => matchQuery(inv, q));
      return found ? wrapDoc(found, invoicesStore) : null;
    }),
    mock.method(Invoice, 'deleteOne', async (q) => {
      const idx = invoicesStore.findIndex((inv) => matchQuery(inv, q));
      if (idx >= 0) invoicesStore.splice(idx, 1);
      return { deletedCount: idx >= 0 ? 1 : 0 };
    }),
    mock.method(Customer, 'find', (q) =>
      makeSortableQuery(customersStore.filter((c) => matchQuery(c, q)).map((d) => wrapDoc(d, customersStore)))
    ),
    mock.method(Customer, 'findOne', async (q) => {
      const found = customersStore.find((c) => matchQuery(c, q));
      return found ? wrapDoc(found, customersStore) : null;
    }),
    mock.method(Customer, 'deleteOne', async (q) => {
      const idx = customersStore.findIndex((c) => matchQuery(c, q));
      if (idx >= 0) customersStore.splice(idx, 1);
      return { deletedCount: idx >= 0 ? 1 : 0 };
    }),
    mock.method(KhataEntry, 'find', (q) =>
      makeSortableQuery(khataStore.filter((k) => matchQuery(k, q)).map((d) => wrapDoc(d, khataStore)))
    ),
    mock.method(KhataEntry, 'findById', async (id) => {
      const found = khataStore.find((k) => String(k._id) === String(id));
      return found ? wrapDoc(found, khataStore) : null;
    }),
    mock.method(KhataEntry, 'findByIdAndDelete', async (id) => {
      const idx = khataStore.findIndex((k) => String(k._id) === String(id));
      if (idx < 0) return null;
      const [removed] = khataStore.splice(idx, 1);
      return wrapDoc(removed, khataStore);
    })
  ];

  const { default: app } = await import('../server/index.js');
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    // 1. All protected endpoints MUST return 401 when unauthenticated
    const unauthChecks = [
      ['GET', '/api/products'],
      ['GET', '/api/invoices'],
      ['GET', '/api/invoices/aging'],
      ['GET', `/api/invoices/${invAId}`],
      ['POST', '/api/invoices', { items: [{ name: 'X', price: 10, quantity: 1 }] }],
      ['PUT', `/api/invoices/${invAId}`, { notes: 'hacked' }],
      ['POST', `/api/invoices/${invAId}/payment`, { amount: 10 }],
      ['DELETE', `/api/invoices/${invAId}`],
      ['GET', '/api/sell-returns'],
      ['GET', '/api/customers'],
      ['POST', '/api/customers', { name: 'Fake', phone: '9999999999' }],
      ['GET', `/api/customers/${custAId}/khata`],
      ['POST', `/api/customers/${custAId}/payment`, { amount: 10 }],
      ['POST', `/api/customers/${custAId}/debit`, { amount: 10 }],
      ['DELETE', `/api/customers/${custAId}/khata/${khataAId}`],
      ['DELETE', `/api/khata/${khataAId}`],
      ['DELETE', `/api/customers/${custAId}`],
      ['GET', '/api/dashboard/stats'],
      ['GET', '/api/reports/gstr1'],
      ['PUT', '/api/settings', { upiVpa: 'attacker@upi' }]
    ];

    for (const [method, path, body] of unauthChecks) {
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined
      });
      assert.equal(res.status, 401, `Expected 401 for unauthenticated ${method} ${path}, got ${res.status}`);
    }

    // Store A settings and khata entry must remain untouched
    assert.equal(settingsStore[0].upiVpa, 'storea@upi');
    assert.equal(khataStore.length, 1);

    // 2. Public GET /api/settings returns empty store branding and security headers
    const anonSettingsRes = await fetch(`${baseUrl}/api/settings`, {
      headers: { Origin: 'https://dailybikri.com' }
    });
    const anonSettingsData = await anonSettingsRes.json();
    assert.equal(anonSettingsRes.status, 200);
    assert.equal(anonSettingsData.settings.storeName, '');
    assert.equal(anonSettingsRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(anonSettingsRes.headers.get('x-frame-options'), 'DENY');
    assert.equal(anonSettingsRes.headers.get('x-powered-by'), null);
    assert.equal(anonSettingsRes.headers.get('access-control-allow-origin'), 'https://dailybikri.com');

    // Untrusted origin is not echoed in CORS header
    const evilCorsRes = await fetch(`${baseUrl}/api/settings`, {
      headers: { Origin: 'https://evil-attacker.example' }
    });
    assert.equal(evilCorsRes.headers.get('access-control-allow-origin'), null);

    // 3. Login Store B & Cashier A
    const loginBRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'storeb', password: 'secret123' })
    });
    const tokenB = (await loginBRes.json()).token;
    assert.ok(tokenB);

    const loginCashierRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'cashiera', password: 'secret123' })
    });
    const tokenCashierA = (await loginCashierRes.json()).token;
    assert.ok(tokenCashierA);

    // 4. Cross-store IDOR isolation checks (Store B CANNOT access or delete Store A records)
    const idorGetInv = await fetch(`${baseUrl}/api/invoices/${invAId}`, {
      headers: { Authorization: `Bearer ${tokenB}` }
    });
    assert.equal(idorGetInv.status, 404);

    const idorDelInv = await fetch(`${baseUrl}/api/invoices/${invAId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` }
    });
    assert.equal(idorDelInv.status, 404);
    assert.equal(invoicesStore.length, 1);

    const idorGetKhata = await fetch(`${baseUrl}/api/customers/${custAId}/khata`, {
      headers: { Authorization: `Bearer ${tokenB}` }
    });
    assert.equal(idorGetKhata.status, 404);

    // Regression test: Store B must NOT delete Store A's khata entry via /api/khata/:entryId
    const idorDelKhata = await fetch(`${baseUrl}/api/khata/${khataAId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` }
    });
    assert.equal(idorDelKhata.status, 404);
    assert.equal(khataStore.length, 1);

    // 5. Role-based enforcement for Cashier
    const cashierGstr1 = await fetch(`${baseUrl}/api/reports/gstr1`, {
      headers: { Authorization: `Bearer ${tokenCashierA}` }
    });
    assert.equal(cashierGstr1.status, 403);

    const cashierStats = await fetch(`${baseUrl}/api/dashboard/stats`, {
      headers: { Authorization: `Bearer ${tokenCashierA}` }
    });
    assert.equal(cashierStats.status, 403);

    const cashierSettingsPut = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenCashierA}`
      },
      body: JSON.stringify({ upiVpa: 'cashier-fraud@upi' })
    });
    assert.equal(cashierSettingsPut.status, 403);
    assert.equal(settingsStore[0].upiVpa, 'storea@upi');

    // 6. NoSQL operator payload in login is stripped safely
    const nosqlLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: { $ne: '' }, password: 'secret123' })
    });
    assert.equal(nosqlLogin.status, 400);

    // 7. Rate limiter enforces 429 on excessive failed logins when enabled
    process.env.ENFORCE_RATE_LIMIT_IN_TEST = 'true';
    try {
      let lastStatus = 0;
      for (let i = 0; i < 16; i += 1) {
        const res = await fetch(`${baseUrl}/api/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'storeb', password: 'wrongpassword' })
        });
        lastStatus = res.status;
      }
      assert.equal(lastStatus, 429);
    } finally {
      delete process.env.ENFORCE_RATE_LIMIT_IN_TEST;
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    mocks.forEach((m) => m.mock.restore());
    delete global.mongoose;
  }
});


import('node:test');

async function secWithServer(t, fn) {
  const prevConn = global.mongoose?.conn ?? null;
  global.mongoose = global.mongoose || {};
  if (!global.mongoose.conn) {
    global.mongoose.conn = {};
  }
  const { default: expressApp } = await import('../server/index.js');
  const srv = await new Promise((resolve) => {
    const s = expressApp.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = srv.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => srv.close(resolve));
    if (global.mongoose) {
      global.mongoose.conn = prevConn;
    }
  }
}

async function secSignUserToken(baseUrl, userDoc) {
  const { default: UserModel } = await import('../server/models/User.js');
  const prevFindOne = UserModel.findOne;
  const loginUser = {
    _id: userDoc._id,
    name: userDoc.name || userDoc.username,
    username: userDoc.username,
    role: userDoc.role,
    parentAdminId: userDoc.parentAdminId || null,
    password: 'hashed-test-password',
    isActive: true,
    isVerified: true,
    failedLoginAttempts: 0,
    lockUntil: null,
    comparePassword: async () => true,
    save: async function saveSelf() { return this; }
  };
  UserModel.findOne = async () => loginUser;
  try {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '198.51.100.1'
      },
      body: JSON.stringify({ identifier: userDoc.username, password: 'SecTestPassword!9' })
    });
    const data = await res.json();
    if (!res.ok || !data?.token) {
      throw new Error(`Failed to mint test token (${res.status}): ${data?.message || 'unknown'}`);
    }
    return data.token;
  } finally {
    UserModel.findOne = prevFindOne;
  }
}

import('node:test').then(({ default: secTest }) => {
  secTest('CSP, HSTS, and security headers enforce frame-ancestors none and strip unsafe-inline in prod', async () => {
    const { default: assertMod } = await import('node:assert/strict');
    const { buildCspHeader, securityHeaders } = await import('../server/utils/security.js');

    const prodCsp = buildCspHeader(true);
    assertMod.ok(prodCsp.includes("frame-ancestors 'none'"));
    assertMod.ok(prodCsp.includes("object-src 'none'"));
    const scriptSrcProd = prodCsp.split(';').find((d) => d.trim().startsWith('script-src')) || '';
    assertMod.ok(!scriptSrcProd.includes("'unsafe-inline'"), 'prod script-src must omit unsafe-inline');

    const devCsp = buildCspHeader(false);
    const scriptSrcDev = devCsp.split(';').find((d) => d.trim().startsWith('script-src')) || '';
    assertMod.ok(scriptSrcDev.includes("'unsafe-inline'"));

    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const headers = {};
      let nextCalled = false;
      securityHeaders(
        {},
        {
          setHeader: (k, v) => {
            headers[k] = v;
          }
        },
        () => {
          nextCalled = true;
        }
      );
      assertMod.equal(nextCalled, true);
      assertMod.equal(headers['Strict-Transport-Security'], 'max-age=31536000; includeSubDomains');
      assertMod.ok(headers['Content-Security-Policy'].includes("frame-ancestors 'none'"));
      assertMod.equal(headers['X-Content-Type-Options'], 'nosniff');
      assertMod.equal(headers['X-Frame-Options'], 'DENY');
    } finally {
      if (prevEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevEnv;
    }
  });

  secTest('validateImageLogoUrl and PUT /api/settings block XSS logos, mass assignment, and unauthorized roles', async (t) => {
    const { default: assertMod } = await import('node:assert/strict');
    const { default: mongooseMod } = await import('mongoose');
    const { default: UserModel } = await import('../server/models/User.js');
    const { default: SettingsModel } = await import('../server/models/Settings.js');
    const { validateImageLogoUrl } = await import('../server/utils/security.js');

    assertMod.equal(validateImageLogoUrl('').ok, true);
    assertMod.equal(validateImageLogoUrl('https://cdn.example.com/logo.png').ok, true);
    assertMod.equal(validateImageLogoUrl('data:image/png;base64,iVBORw0KGgo=').ok, true);
    assertMod.equal(validateImageLogoUrl('data:image/svg+xml;base64,PHN2Zz4=').ok, false);
    assertMod.equal(validateImageLogoUrl('javascript:alert(1)').ok, false);
    assertMod.equal(validateImageLogoUrl('http://insecure.example.com/logo.png').ok, false);
    assertMod.equal(validateImageLogoUrl(`data:image/png;base64,${'A'.repeat(1_600_000)}`).ok, false);

    const adminUser = {
      _id: new mongooseMod.Types.ObjectId(),
      username: 'sec_admin',
      role: 'admin',
      isActive: true,
      isVerified: true
    };
    const cashierUser = {
      _id: new mongooseMod.Types.ObjectId(),
      parentAdminId: adminUser._id,
      username: 'sec_cashier',
      role: 'cashier',
      isActive: true,
      isVerified: true
    };
    t.mock.method(UserModel, 'findById', async (id) => {
      if (String(id) === String(adminUser._id)) return adminUser;
      if (String(id) === String(cashierUser._id)) return cashierUser;
      return null;
    });

    let capturedUpdate = null;
    t.mock.method(SettingsModel, 'findOneAndUpdate', async (_q, update) => {
      capturedUpdate = update;
      return { userId: adminUser._id, ...update };
    });

    await secWithServer(t, async (baseUrl) => {
      const adminToken = await secSignUserToken(baseUrl, adminUser);
      const cashierToken = await secSignUserToken(baseUrl, cashierUser);

      const rCashier = await fetch(`${baseUrl}/api/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cashierToken}` },
        body: JSON.stringify({ storeName: 'Hacked' })
      });
      assertMod.equal(rCashier.status, 403);

      const rSvg = await fetch(`${baseUrl}/api/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ logoUrl: 'data:image/svg+xml;base64,PHN2Zz4=' })
      });
      assertMod.equal(rSvg.status, 400);

      const rSafe = await fetch(`${baseUrl}/api/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          storeName: 'Clean Store',
          invoiceCounter: 99999,
          userId: 'attacker-id'
        })
      });
      assertMod.equal(rSafe.status, 200);
      assertMod.equal(capturedUpdate.storeName, 'Clean Store');
      assertMod.equal(capturedUpdate.invoiceCounter, undefined);
      assertMod.equal(capturedUpdate.userId, undefined);
    });
  });

  secTest('Product endpoints enforce ObjectId param check, bounds, and mass-assignment filtering', async (t) => {
    const { default: assertMod } = await import('node:assert/strict');
    const { default: mongooseMod } = await import('mongoose');
    const { default: UserModel } = await import('../server/models/User.js');
    const { default: ProductModel } = await import('../server/models/Product.js');

    const adminUser = {
      _id: new mongooseMod.Types.ObjectId(),
      username: 'prod_admin',
      role: 'admin',
      isActive: true,
      isVerified: true
    };
    t.mock.method(UserModel, 'findById', async (id) => (String(id) === String(adminUser._id) ? adminUser : null));

    let capturedProductUpdate = null;
    const createdProducts = [];
    const validProdId = new mongooseMod.Types.ObjectId();
    t.mock.method(ProductModel, 'findOne', async () => null);
    t.mock.method(ProductModel, 'create', async (doc) => {
      const created = { _id: new mongooseMod.Types.ObjectId(), ...doc };
      createdProducts.push(created);
      return created;
    });
    t.mock.method(ProductModel, 'findOneAndUpdate', async (_q, update) => {
      capturedProductUpdate = update;
      return { _id: validProdId, ...update };
    });

    await secWithServer(t, async (baseUrl) => {
      const token = await secSignUserToken(baseUrl, adminUser);

      const rBadId = await fetch(`${baseUrl}/api/products/not-an-objectid`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: 'Test' })
      });
      assertMod.equal(rBadId.status, 404);

      const rNegPrice = await fetch(`${baseUrl}/api/products/${validProdId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ sellingPrice: -10 })
      });
      assertMod.equal(rNegPrice.status, 400);

      const rNegStock = await fetch(`${baseUrl}/api/products`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: 'Sugar', sellingPrice: 40, stock: -5 })
      });
      assertMod.equal(rNegStock.status, 400);

      const rCreateWithQty = await fetch(`${baseUrl}/api/products`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: 'Opening Tea 500g', sellingPrice: 120, wholesalePrice: 90, stock: 18 })
      });
      assertMod.equal(rCreateWithQty.status, 201);
      const createData = await rCreateWithQty.json();
      assertMod.equal(createData.product.stock, 18);
      assertMod.equal(createData.product.openingStock, 18);
      assertMod.ok(createData.product.openingStockDate);

      const rCreateUntracked = await fetch(`${baseUrl}/api/products`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: 'Service Item', sellingPrice: 200, stock: 25, trackQuantity: false })
      });
      assertMod.equal(rCreateUntracked.status, 201);
      const untrackedData = await rCreateUntracked.json();
      assertMod.equal(untrackedData.product.openingStock, 0);
      assertMod.equal(untrackedData.product.openingStockDate, null);

      const rValid = await fetch(`${baseUrl}/api/products/${validProdId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: 'Sugar 1kg', sellingPrice: 45, openingStock: 999, userId: 'evil', extraField: 'drop' })
      });
      assertMod.equal(rValid.status, 200);
      assertMod.equal(capturedProductUpdate.name, 'Sugar 1kg');
      assertMod.equal(capturedProductUpdate.openingStock, undefined);
      assertMod.equal(capturedProductUpdate.userId, undefined);
      assertMod.equal(capturedProductUpdate.extraField, undefined);
    });
  });

  secTest('PUT /api/products/:id preserves existing variant openingStock and initializes openingStock on newly added variants', async (t) => {
    const { default: assertMod } = await import('node:assert/strict');
    const { default: mongooseMod } = await import('mongoose');
    const { default: UserModel } = await import('../server/models/User.js');
    const { default: ProductModel } = await import('../server/models/Product.js');
    const { default: InventoryUnitModel } = await import('../server/models/InventoryUnit.js');

    const adminUser = {
      _id: new mongooseMod.Types.ObjectId(),
      username: 'var_opening_admin',
      role: 'admin',
      isActive: true,
      isVerified: true
    };
    t.mock.method(UserModel, 'findById', async (id) => (String(id) === String(adminUser._id) ? adminUser : null));

    const prodId = new mongooseMod.Types.ObjectId();
    const existingProd = {
      _id: prodId,
      userId: adminUser._id,
      name: 'Cotton Polo',
      trackingType: 'none',
      hasVariants: true,
      openingStock: 10,
      openingStockDate: null,
      variants: [
        { id: 'v_m', title: 'M', sellingPrice: 599, stock: 7, openingStock: 10, trackQuantity: true }
      ]
    };

    let capturedUpdate = null;
    t.mock.method(ProductModel, 'findOne', () => ({
      lean: async () => existingProd
    }));
    t.mock.method(InventoryUnitModel, 'find', () => ({
      lean: async () => []
    }));
    t.mock.method(ProductModel, 'findOneAndUpdate', async (_q, update) => {
      capturedUpdate = update;
      return { _id: prodId, ...update };
    });

    await secWithServer(t, async (baseUrl) => {
      const token = await secSignUserToken(baseUrl, adminUser);
      const res = await fetch(`${baseUrl}/api/products/${prodId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          hasVariants: true,
          variants: [
            { id: 'v_m', title: 'M', sellingPrice: 599, stock: 7, openingStock: 999, trackQuantity: true },
            { id: 'v_l', title: 'L', sellingPrice: 599, stock: 15, trackQuantity: true }
          ]
        })
      });
      assertMod.equal(res.status, 200);
      assertMod.equal(capturedUpdate.variants[0].openingStock, 10);
      assertMod.equal(capturedUpdate.variants[1].openingStock, 15);
      assertMod.equal(capturedUpdate.openingStock, 25);
      assertMod.equal(capturedUpdate.stock, 22);
      assertMod.ok(capturedUpdate.openingStockDate);
    });
  });

  secTest('GET /api/products reconciles live per-variant and total stock for tracked products', async (t) => {
    const { default: assertMod } = await import('node:assert/strict');
    const { default: mongooseMod } = await import('mongoose');
    const { default: UserModel } = await import('../server/models/User.js');
    const { default: ProductModel } = await import('../server/models/Product.js');
    const { default: InventoryUnitModel } = await import('../server/models/InventoryUnit.js');

    const adminUser = {
      _id: new mongooseMod.Types.ObjectId(),
      username: 'tracked_prod_admin',
      role: 'admin',
      isActive: true,
      isVerified: true
    };
    t.mock.method(UserModel, 'findById', async (id) => (String(id) === String(adminUser._id) ? adminUser : null));

    const prodId = new mongooseMod.Types.ObjectId();
    const staleTrackedProd = {
      _id: prodId,
      userId: adminUser._id,
      name: 'iPhone 15',
      hasVariants: true,
      trackingType: 'imei',
      stock: 0,
      variants: [
        { id: 'v_128_blk', title: '128GB / Black', sellingPrice: 70000, stock: 0 },
        { id: 'v_256_blu', title: '256GB / Blue', sellingPrice: 80000, stock: 99 }
      ]
    };

    t.mock.method(ProductModel, 'find', () => ({
      sort: () => ({
        lean: async () => [{
          ...staleTrackedProd,
          variants: staleTrackedProd.variants.map((v) => ({ ...v }))
        }]
      })
    }));
    t.mock.method(InventoryUnitModel, 'aggregate', async () => [
      { _id: { productId: prodId, variantId: 'v_128_blk' }, totalValuation: 120000, unitCount: 2 },
      { _id: { productId: prodId, variantId: 'v_256_blu' }, totalValuation: 70000, unitCount: 1 }
    ]);

    await secWithServer(t, async (baseUrl) => {
      const token = await secSignUserToken(baseUrl, adminUser);
      const res = await fetch(`${baseUrl}/api/products`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assertMod.equal(res.status, 200);
      const data = await res.json();
      assertMod.equal(data.products.length, 1);
      assertMod.equal(data.products[0].stock, 3);
      assertMod.equal(data.products[0].trackedValuationTotal, 190000);
      assertMod.equal(data.products[0].variants[0].stock, 2);
      assertMod.equal(data.products[0].variants[1].stock, 1);
    });
  });

  secTest('Invoices and bank reconciliation enforce role boundaries and positive sale amounts', async (t) => {
    const { default: assertMod } = await import('node:assert/strict');
    const { default: mongooseMod } = await import('mongoose');
    const { default: UserModel } = await import('../server/models/User.js');

    const storeId = new mongooseMod.Types.ObjectId();
    const accountantUser = {
      _id: new mongooseMod.Types.ObjectId(),
      parentAdminId: storeId,
      username: 'sec_acc',
      role: 'accountant',
      isActive: true,
      isVerified: true
    };
    const cashierUser = {
      _id: new mongooseMod.Types.ObjectId(),
      parentAdminId: storeId,
      username: 'sec_cashier2',
      role: 'cashier',
      isActive: true,
      isVerified: true
    };
    t.mock.method(UserModel, 'findById', async (id) => {
      if (String(id) === String(accountantUser._id)) return accountantUser;
      if (String(id) === String(cashierUser._id)) return cashierUser;
      return null;
    });

    await secWithServer(t, async (baseUrl) => {
      const accToken = await secSignUserToken(baseUrl, accountantUser);
      const cashierToken = await secSignUserToken(baseUrl, cashierUser);

      const rAccCreate = await fetch(`${baseUrl}/api/invoices`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accToken}` },
        body: JSON.stringify({ items: [{ name: 'Tea', quantity: 1, price: 20 }] })
      });
      assertMod.equal(rAccCreate.status, 403);

      const rNegItem = await fetch(`${baseUrl}/api/invoices`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cashierToken}` },
        body: JSON.stringify({ items: [{ name: 'Tea', quantity: 1, price: -5 }] })
      });
      assertMod.equal(rNegItem.status, 400);

      const rZeroQty = await fetch(`${baseUrl}/api/invoices`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cashierToken}` },
        body: JSON.stringify({ items: [{ name: 'Tea', quantity: 0, price: 25 }] })
      });
      assertMod.equal(rZeroQty.status, 400);

      const rCashierDelete = await fetch(`${baseUrl}/api/invoices/INV-001`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${cashierToken}` }
      });
      assertMod.equal(rCashierDelete.status, 403);

      const rCashierRecon = await fetch(`${baseUrl}/api/reconciliation/settlements`, {
        headers: { Authorization: `Bearer ${cashierToken}` }
      });
      assertMod.equal(rCashierRecon.status, 403);
    });
  });

  secTest('PUT /api/invoices/:id and POST /api/sell-returns block cross-store KhataEntry writes', async (t) => {
    const { default: assertMod } = await import('node:assert/strict');
    const { default: mongooseMod } = await import('mongoose');
    const { default: UserModel } = await import('../server/models/User.js');
    const { default: InvoiceModel } = await import('../server/models/Invoice.js');
    const { default: CustomerModel } = await import('../server/models/Customer.js');
    const { default: KhataEntryModel } = await import('../server/models/KhataEntry.js');
    const { default: SellReturnModel } = await import('../server/models/SellReturn.js');

    const storeAId = new mongooseMod.Types.ObjectId();
    const foreignCustomerId = new mongooseMod.Types.ObjectId();
    const invoiceId = new mongooseMod.Types.ObjectId();

    const storeAUser = {
      _id: storeAId,
      username: 'store_a_admin',
      role: 'admin',
      isActive: true,
      isVerified: true
    };
    t.mock.method(UserModel, 'findById', async (id) => (String(id) === String(storeAId) ? storeAUser : null));

    const mockInvoice = {
      _id: invoiceId,
      userId: storeAId,
      invoiceNumber: 'INV-1001',
      paymentMode: 'Cash',
      customer: { id: '', name: '' },
      items: [{ name: 'Oil', quantity: 1, price: 100 }],
      subTotal: 100,
      taxTotal: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
      discount: 0,
      discountType: 'flat',
      discountValue: 0,
      shippingCharges: 0,
      grandTotal: 100,
      dueAmount: 0,
      paidAmount: 100,
      save: async () => mockInvoice
    };
    t.mock.method(InvoiceModel, 'findOne', async () => mockInvoice);
    t.mock.method(CustomerModel, 'findOneAndUpdate', async () => null);
    t.mock.method(CustomerModel, 'findOne', () => ({ lean: async () => null }));
    t.mock.method(SellReturnModel, 'countDocuments', async () => 0);
    t.mock.method(SellReturnModel, 'findOne', async () => null);
    t.mock.method(SellReturnModel, 'create', async (doc) => ({ _id: new mongooseMod.Types.ObjectId(), ...doc }));
    const khataSpy = t.mock.method(KhataEntryModel, 'create', async (doc) => doc);

    await secWithServer(t, async (baseUrl) => {
      const token = await secSignUserToken(baseUrl, storeAUser);

      const rInvPut = await fetch(`${baseUrl}/api/invoices/${invoiceId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          customer: { id: String(foreignCustomerId), name: 'Foreign Cust' },
          paymentMode: 'Udhaar',
          paidAmount: 0
        })
      });
      assertMod.equal(rInvPut.status, 200);

      const rRetPost = await fetch(`${baseUrl}/api/sell-returns`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          customer: { id: String(foreignCustomerId), name: 'Foreign Cust' },
          refundMode: 'Adjust Khata',
          items: [{ name: 'Oil', quantity: 1, price: 100 }]
        })
      });
      assertMod.equal(rRetPost.status, 201);
      assertMod.equal(khataSpy.mock.calls.length, 0);
    });
  });

  secTest('POST /api/auth/login enforces persistent DB lockout after 10 failed attempts across IPs', async (t) => {
    const { default: assertMod } = await import('node:assert/strict');
    const { default: mongooseMod } = await import('mongoose');
    const { default: UserModel } = await import('../server/models/User.js');

    const lockUser = {
      _id: new mongooseMod.Types.ObjectId(),
      name: 'Locked Admin',
      username: 'lock_test_user',
      role: 'admin',
      password: 'hashed-password',
      isActive: true,
      isVerified: true,
      failedLoginAttempts: 0,
      lockUntil: null,
      comparePassword: async (pw) => pw === 'CorrectPass!9',
      save: async () => lockUser
    };
    t.mock.method(UserModel, 'findOne', async (q) => (q?.username === 'lock_test_user' ? lockUser : null));

    await secWithServer(t, async (baseUrl) => {
      for (let i = 0; i < 10; i++) {
        const resFail = await fetch(`${baseUrl}/api/auth/login`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-forwarded-for': '198.51.100.50'
          },
          body: JSON.stringify({ identifier: 'lock_test_user', password: 'WrongPassword!' })
        });
        assertMod.equal(resFail.status, 401);
      }

      assertMod.ok(lockUser.lockUntil instanceof Date);
      assertMod.ok(lockUser.lockUntil.getTime() > Date.now());
      assertMod.equal(lockUser.failedLoginAttempts, 0);

      // Even from a different IP with the correct password, DB lock must hold
      const resLocked = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-forwarded-for': '198.51.100.51'
        },
        body: JSON.stringify({ identifier: 'lock_test_user', password: 'CorrectPass!9' })
      });
      assertMod.equal(resLocked.status, 429);
      assertMod.ok(resLocked.headers.get('retry-after'));
      const lockedData = await resLocked.json();
      assertMod.equal(lockedData.token, undefined);

      // Expired lock clears cleanly on next successful login
      lockUser.lockUntil = new Date(Date.now() - 1000);
      lockUser.failedLoginAttempts = 4;
      const resOk = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-forwarded-for': '198.51.100.52'
        },
        body: JSON.stringify({ identifier: 'lock_test_user', password: 'CorrectPass!9' })
      });
      assertMod.equal(resOk.status, 200);
      const okData = await resOk.json();
      assertMod.ok(okData.token);
      assertMod.equal(lockUser.failedLoginAttempts, 0);
      assertMod.equal(lockUser.lockUntil, null);
    });
  });

  secTest('sendSafeError masks internal errors in prod and email/HTML helpers escape XSS', async (t) => {
    const { default: assertMod } = await import('node:assert/strict');
    const { default: nodemailerMod } = await import('nodemailer');
    const { escapeHtml, sendSafeError } = await import('../server/utils/security.js');
    const { sendStoreEmail } = await import('../server/utils/otpDelivery.js');
    const { dispatchInvoiceReminder } = await import('../server/utils/invoiceAutomationService.js');

    assertMod.equal(
      escapeHtml(`<script>alert("xss") & 'test'</script>`),
      '&lt;script&gt;alert(&quot;xss&quot;) &amp; &#39;test&#39;&lt;/script&gt;'
    );

    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      let sentPayload = null;
      let sentStatus = 0;
      const mockRes = {
        status(code) {
          sentStatus = code;
          return this;
        },
        json(payload) {
          sentPayload = payload;
          return this;
        }
      };
      sendSafeError(mockRes, new Error('MongoNetworkError: secret internal host'), 500);
      assertMod.equal(sentStatus, 500);
      assertMod.equal(sentPayload.message, 'Internal server error');
    } finally {
      if (prevEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevEnv;
    }

    const sentMails = [];
    t.mock.method(nodemailerMod, 'createTransport', () => ({
      sendMail: async (mail) => {
        sentMails.push(mail);
        return { messageId: 'test-msg' };
      }
    }));

    const prevUser = process.env.SMTP_USER;
    const prevPass = process.env.SMTP_PASS;
    const prevHost = process.env.SMTP_HOST;
    process.env.SMTP_USER = 'mailer@dailybikri.com';
    process.env.SMTP_PASS = 'test-smtp-pass';
    process.env.SMTP_HOST = 'smtp.example.com';

    try {
      await sendStoreEmail({
        to: 'cust@example.com',
        storeName: 'SafeStore',
        subject: 'Invoice Alert',
        text: 'Total <script>alert(1)</script>\nLine 2'
      });
      assertMod.equal(sentMails.length, 1);
      assertMod.ok(!sentMails[0].html.includes('<script>'), 'raw script tag must be escaped');
      assertMod.ok(sentMails[0].html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));

      const fakeInv = {
        invoiceNumber: 'INV-<script>1</script>',
        dueAmount: 250,
        grandTotal: 250,
        customer: { name: '<b>Alice</b>', email: 'alice@example.com' },
        reminders: [],
        save: async () => fakeInv
      };
      await dispatchInvoiceReminder({
        invoice: fakeInv,
        settings: { storeName: '<b>MyShop</b>', upiVpa: 'shop@upi' },
        channel: 'email'
      });
      assertMod.equal(sentMails.length, 2);
      assertMod.ok(!sentMails[1].html.includes('<b>Alice</b>'));
      assertMod.ok(!sentMails[1].html.includes('<script>1</script>'));
      assertMod.ok(sentMails[1].html.includes('&lt;b&gt;Alice&lt;/b&gt;'));
    } finally {
      if (prevUser === undefined) delete process.env.SMTP_USER;
      else process.env.SMTP_USER = prevUser;
      if (prevPass === undefined) delete process.env.SMTP_PASS;
      else process.env.SMTP_PASS = prevPass;
      if (prevHost === undefined) delete process.env.SMTP_HOST;
      else process.env.SMTP_HOST = prevHost;
    }
  });

  secTest('Locks 4, 5, 12, 15: scoped DB queries, purchase ObjectId checks, bulk/customer bounds, and OTP prod lock', async (t) => {
    const { default: assertMod } = await import('node:assert/strict');
    const { default: mongooseMod } = await import('mongoose');
    const { default: UserModel } = await import('../server/models/User.js');
    const { default: CustomerModel } = await import('../server/models/Customer.js');
    const { default: KhataEntryModel } = await import('../server/models/KhataEntry.js');
    const { default: ProductModel } = await import('../server/models/Product.js');
    const { isDevFallbackAllowed } = await import('../server/utils/otpDelivery.js');
    const { importBulkProducts } = await import('../server/utils/bulkProductImport.js');

    // Lock 12: OTP_DEV_FALLBACK=true must stay disabled in production / Vercel prod
    const prevNodeEnv = process.env.NODE_ENV;
    const prevVercelEnv = process.env.VERCEL_ENV;
    const prevFallback = process.env.OTP_DEV_FALLBACK;
    try {
      process.env.OTP_DEV_FALLBACK = 'true';
      process.env.NODE_ENV = 'production';
      delete process.env.VERCEL_ENV;
      assertMod.equal(isDevFallbackAllowed(), false);

      process.env.NODE_ENV = 'development';
      process.env.VERCEL_ENV = 'production';
      assertMod.equal(isDevFallbackAllowed(), false);
    } finally {
      if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevNodeEnv;
      if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
      else process.env.VERCEL_ENV = prevVercelEnv;
      if (prevFallback === undefined) delete process.env.OTP_DEV_FALLBACK;
      else process.env.OTP_DEV_FALLBACK = prevFallback;
    }

    // Lock 15: bulk product importer validates negative stock/cost/GST and long names
    t.mock.method(ProductModel, 'find', () => ({ lean: async () => [] }));
    const bulkResult = await importBulkProducts({
      ProductModel,
      targetUserId: new mongooseMod.Types.ObjectId(),
      rawProducts: [
        { name: 'NegStock', sellingPrice: 50, stock: -2 },
        { name: 'BadGst', sellingPrice: 50, gstRate: 150 },
        { name: 'NegCost', sellingPrice: 50, costPrice: -1 },
        { name: 'A'.repeat(201), sellingPrice: 50 }
      ]
    });
    assertMod.equal(bulkResult.total, 0);
    assertMod.equal(bulkResult.errors.length, 4);

    const adminUser = {
      _id: new mongooseMod.Types.ObjectId(),
      username: 'lock_fix_admin',
      role: 'admin',
      isActive: true,
      isVerified: true
    };
    const custId = new mongooseMod.Types.ObjectId();

    t.mock.method(UserModel, 'findById', async (id) => (String(id) === String(adminUser._id) ? adminUser : null));

    let capturedUserFindQuery = null;
    t.mock.method(UserModel, 'find', async (q) => {
      capturedUserFindQuery = q;
      return [adminUser];
    });

    t.mock.method(CustomerModel, 'findOne', async () => ({ _id: custId, id: String(custId), userId: adminUser._id }));

    let capturedKhataQuery = null;
    t.mock.method(KhataEntryModel, 'find', (q) => {
      capturedKhataQuery = q;
      return { sort: async () => [] };
    });

    await secWithServer(t, async (baseUrl) => {
      const token = await secSignUserToken(baseUrl, adminUser);

      // Lock 5: malformed purchase return/payment ObjectIds return 404, not 500
      const rBadPurRet = await fetch(`${baseUrl}/api/purchase-returns/not-an-id`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      assertMod.equal(rBadPurRet.status, 404);

      const rBadPurPay = await fetch(`${baseUrl}/api/purchase-payments/not-an-id`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      assertMod.equal(rBadPurPay.status, 404);

      // Lock 15: POST /api/products/bulk rejects > 2000 rows
      const oversized = Array.from({ length: 2001 }, () => ({ name: 'Item', sellingPrice: 10 }));
      const rBulkCap = await fetch(`${baseUrl}/api/products/bulk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ products: oversized })
      });
      assertMod.equal(rBulkCap.status, 400);

      // Lock 5: Customer validation rejects bad email, overlong name, bad phone, negative opening balance
      const rBadCustEmail = await fetch(`${baseUrl}/api/customers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: 'Test', phone: '9876543210', email: 'not-an-email' })
      });
      assertMod.equal(rBadCustEmail.status, 400);

      const rBadCustBal = await fetch(`${baseUrl}/api/customers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: 'Test', phone: '9876543210', openingBalance: -50 })
      });
      assertMod.equal(rBadCustBal.status, 400);

      const rLongCustName = await fetch(`${baseUrl}/api/customers/${custId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: 'B'.repeat(121), phone: '9876543210' })
      });
      assertMod.equal(rLongCustName.status, 400);

      // Lock 4: GET /api/users passes DB filter scoped to admin, and GET /api/customers/:id/khata scopes KhataEntry
      const rUsers = await fetch(`${baseUrl}/api/users`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assertMod.equal(rUsers.status, 200);
      assertMod.ok(Array.isArray(capturedUserFindQuery?.$or));
      assertMod.equal(capturedUserFindQuery.$or.length, 3);

      const rKhata = await fetch(`${baseUrl}/api/customers/${custId}/khata`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assertMod.equal(rKhata.status, 200);
      assertMod.equal(capturedKhataQuery?.customerId, String(custId));
      assertMod.ok(Array.isArray(capturedKhataQuery?.$or));
      assertMod.equal(String(capturedKhataQuery.$or[0].userId), String(adminUser._id));
    });
  });

  secTest('Audit round 3 fixes: persistent rate limiter, finite bounds, purchase ObjectId, suppliers, cross-store oracle, and receiptUrl', async (t) => {
    const { default: assertMod } = await import('node:assert/strict');
    const { default: mongooseMod } = await import('mongoose');
    const { createRateLimiter } = await import('../server/utils/security.js');
    const { createExpenseForUser, updateExpenseForUser } = await import('../server/utils/expenseService.js');
    const UserModel = (await import('../server/models/User.js')).default;
    const CustomerModel = (await import('../server/models/Customer.js')).default;
    const InvoiceModel = (await import('../server/models/Invoice.js')).default;
    const ExpenseModel = (await import('../server/models/Expense.js')).default;
    const ExpenseCategoryModel = (await import('../server/models/ExpenseCategory.js')).default;

    // 1. Lock 8: createRateLimiter persists counts across independent middleware instances when Mongo store is connected
    const backingDocs = new Map();
    const fakeRateLimitModel = {
      async findOneAndUpdate(filter, update, options = {}) {
        const doc = backingDocs.get(filter.key);
        if (filter.resetAt?.$lte) {
          if (doc && doc.resetAt <= filter.resetAt.$lte) {
            const next = { key: filter.key, ...update.$set };
            backingDocs.set(filter.key, next);
            return next;
          }
          return null;
        }
        let target = doc;
        if (!target && options.upsert) {
          target = {
            key: filter.key,
            count: 0,
            resetAt: update.$setOnInsert?.resetAt || new Date(Date.now() + 60000)
          };
        }
        if (!target) return null;
        if (update.$inc?.count) {
          target.count = Number(target.count || 0) + update.$inc.count;
        }
        backingDocs.set(filter.key, target);
        return { ...target };
      },
      async findOne(filter) {
        const doc = backingDocs.get(filter.key);
        return doc ? { ...doc } : null;
      }
    };

    const prevEnforce = process.env.ENFORCE_RATE_LIMIT_IN_TEST;
    process.env.ENFORCE_RATE_LIMIT_IN_TEST = 'true';
    try {
      const limiterLambda1 = createRateLimiter({
        windowMs: 60 * 1000,
        max: 2,
        keyPrefix: 'rl_persist',
        storeModel: fakeRateLimitModel,
        isStoreConnected: () => true
      });
      const limiterLambda2 = createRateLimiter({
        windowMs: 60 * 1000,
        max: 2,
        keyPrefix: 'rl_persist',
        storeModel: fakeRateLimitModel,
        isStoreConnected: () => true
      });

      const makeReq = () => ({ ip: '203.0.113.9', socket: {} });
      const runMw = (mw) => new Promise((resolve) => {
        const headers = {};
        let statusCode = 200;
        const res = {
          status(code) { statusCode = code; return this; },
          json(body) { resolve({ status: statusCode, headers, body, nextCalled: false }); return this; },
          setHeader(k, v) { headers[k] = v; },
          on() {}
        };
        mw(makeReq(), res, () => resolve({ status: 200, headers, nextCalled: true }));
      });

      const first = await runMw(limiterLambda1);
      const second = await runMw(limiterLambda2); // new instance shares DB count!
      const third = await runMw(limiterLambda1);
      assertMod.equal(first.nextCalled, true);
      assertMod.equal(second.nextCalled, true);
      assertMod.equal(third.nextCalled, false);
      assertMod.equal(third.status, 429);
      assertMod.ok(Number(third.headers['Retry-After']) >= 1);
    } finally {
      if (prevEnforce === undefined) delete process.env.ENFORCE_RATE_LIMIT_IN_TEST;
      else process.env.ENFORCE_RATE_LIMIT_IN_TEST = prevEnforce;
    }

    // 2. Lock 7/15: Expense receiptUrl rejects javascript:/SVG data URIs and allows HTTPS
    const SettingsModel = (await import('../server/models/Settings.js')).default;
    const catId = new mongooseMod.Types.ObjectId();
    t.mock.method(SettingsModel, 'findOneAndUpdate', async () => ({ lastExpenseSeq: 1 }));
    t.mock.method(ExpenseCategoryModel, 'findOne', async () => ({ _id: catId, name: 'General' }));
    t.mock.method(ExpenseModel, 'countDocuments', async () => 0);
    t.mock.method(ExpenseModel, 'findOne', () => ({ sort: () => ({ select: async () => null }) }));
    t.mock.method(ExpenseModel, 'create', async (doc) => ({ _id: new mongooseMod.Types.ObjectId(), ...doc }));

    await assertMod.rejects(
      () => createExpenseForUser({
        targetUserId: new mongooseMod.Types.ObjectId(),
        data: { title: 'Snack', amount: 100, receiptUrl: 'javascript:alert(1)' }
      }),
      /Invalid receipt attachment/i
    );
    await assertMod.rejects(
      () => createExpenseForUser({
        targetUserId: new mongooseMod.Types.ObjectId(),
        data: { title: 'Snack', amount: 100, receiptUrl: 'data:image/svg+xml;base64,PHN2Zz4=' }
      }),
      /Invalid receipt attachment/i
    );
    const validExpense = await createExpenseForUser({
      targetUserId: new mongooseMod.Types.ObjectId(),
      data: { title: 'Paper', amount: 250, receiptUrl: 'https://cdn.example.com/bill.png' }
    });
    assertMod.equal(validExpense.receiptUrl, 'https://cdn.example.com/bill.png');
    await assertMod.rejects(
      () => updateExpenseForUser({
        expense: { title: 'Paper', amount: 250, gstRate: 0, isTaxInclusive: true, paidAmount: 250, paymentStatus: 'PAID' },
        targetUserId: new mongooseMod.Types.ObjectId(),
        data: { receiptUrl: 'javascript:evil()' }
      }),
      /Invalid receipt attachment/i
    );

    // 3. HTTP route hardening
    const adminAId = new mongooseMod.Types.ObjectId();
    const adminBId = new mongooseMod.Types.ObjectId();
    const subBId = new mongooseMod.Types.ObjectId();
    const custId = new mongooseMod.Types.ObjectId();
    const invId = new mongooseMod.Types.ObjectId();

    const adminA = { _id: adminAId, username: 'admin_a', role: 'admin', isActive: true, isVerified: true };
    const subUserB = {
      _id: subBId,
      username: 'sub_b_secret',
      name: 'Sub B',
      role: 'cashier',
      ownerId: adminBId,
      createdBy: adminBId,
      isActive: true,
      isVerified: true
    };

    t.mock.method(UserModel, 'findById', async (id) => {
      if (String(id) === String(adminAId)) return adminA;
      if (String(id) === String(subBId)) return subUserB;
      return null;
    });
    t.mock.method(CustomerModel, 'create', async (doc) => ({ _id: custId, id: String(custId), ...doc }));
    t.mock.method(CustomerModel, 'findOne', async () => ({
      _id: custId,
      id: String(custId),
      userId: adminAId,
      balance: 100,
      async save() {}
    }));
    t.mock.method(InvoiceModel, 'findOne', async () => ({
      _id: invId,
      userId: adminAId,
      invoiceNumber: 'INV-FINITE-1',
      grandTotal: 100,
      paidAmount: 0,
      dueAmount: 100
    }));

    await secWithServer(t, async (baseUrl) => {
      const tokenA = await secSignUserToken(baseUrl, adminA);

      // PUT /api/users/:id returns 403 ownership denial BEFORE checking username mismatch (closes cross-store username oracle)
      const rCrossStoreOracle = await fetch(`${baseUrl}/api/users/${subBId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ username: 'sub_b_guess' })
      });
      assertMod.equal(rCrossStoreOracle.status, 403);

      // Lock 5: non-finite payment/debit rejected & non-string customer date does not throw .includes TypeError
      const rInfCustPay = await fetch(`${baseUrl}/api/customers/${custId}/payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ amount: 'Infinity' })
      });
      assertMod.equal(rInfCustPay.status, 400);

      const rInfCustDebit = await fetch(`${baseUrl}/api/customers/${custId}/debit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ amount: 'Infinity' })
      });
      assertMod.equal(rInfCustDebit.status, 400);

      const rInfInvPay = await fetch(`${baseUrl}/api/invoices/${invId}/payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ amount: 'Infinity' })
      });
      assertMod.equal(rInfInvPay.status, 400);

      const rNumericDateCust = await fetch(`${baseUrl}/api/customers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ name: 'Safe Date Customer', phone: '9876543210', date: 12345 })
      });
      assertMod.equal(rNumericDateCust.status, 201);

      // Lock 15: POST /api/reconciliation/import rejects > 2000 rows
      const oversizedBankRows = Array.from({ length: 2001 }, () => ({ 'Txn Date': '2026-11-01', Amount: 100 }));
      const rReconCap = await fetch(`${baseUrl}/api/reconciliation/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ rows: oversizedBankRows })
      });
      assertMod.equal(rReconCap.status, 400);

      // Lock 5/12: POST /api/purchases/:id/convert rejects invalid ObjectId with 404 (not raw CastError)
      const rBadConvert = await fetch(`${baseUrl}/api/purchases/not-an-objectid/convert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({})
      });
      assertMod.equal(rBadConvert.status, 404);

      // Lock 5: POST /api/suppliers rejects bad email and oversized name
      const rBadSupEmail = await fetch(`${baseUrl}/api/suppliers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ name: 'Good Co', email: 'not-an-email' })
      });
      assertMod.equal(rBadSupEmail.status, 400);

      const rLongSupName = await fetch(`${baseUrl}/api/suppliers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ name: 'S'.repeat(161) })
      });
      assertMod.equal(rLongSupName.status, 400);
    });
  });
});
