import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

import {
  OTP_TTL_MS,
  MAX_OTP_ATTEMPTS,
  normalizeEmail,
  isValidEmail,
  normalizePhone,
  isValidPhone,
  toE164Phone,
  maskEmail,
  maskPhone,
  generateOtp,
  hashOtp,
  verifyOtpHash,
  isDevFallbackAllowed,
  resolveSmtpConfig,
  hasSmtpConfig,
  hasSmsConfig,
  sendEmailOtp,
  sendMobileOtp
} from '../server/utils/otpDelivery.js';
import {
  ALL_ROLES,
  SUB_USER_ROLES,
  normalizeRole
} from '../server/utils/authHelpers.js';
import User from '../server/models/User.js';
import PendingRegistration from '../server/models/PendingRegistration.js';
import PasswordReset from '../server/models/PasswordReset.js';
import Settings from '../server/models/Settings.js';
import { clerkAuthService } from '../server/utils/clerkAuth.js';
import { getVisiblePolicyRoles } from '../src/utils/roles.js';

// --- 1. Unit tests for OTP & normalization utilities ---

test('email and phone normalization + masking', () => {
  assert.equal(normalizeEmail('  Rahul.Sharma@Example.COM '), 'rahul.sharma@example.com');
  assert.equal(isValidEmail('rahul@example.com'), true);
  assert.equal(isValidEmail('invalid-email'), false);

  assert.equal(normalizePhone(' 098765-43210 '), '9876543210');
  assert.equal(normalizePhone('+91 (987) 654-3210'), '+919876543210');
  assert.equal(isValidPhone('9876543210'), true);
  assert.equal(isValidPhone('12345'), false);

  assert.equal(toE164Phone('9876543210'), '+919876543210');
  assert.equal(toE164Phone('+14155552671'), '+14155552671');

  assert.equal(maskEmail('rahul@example.com'), 'ra***@example.com');
  assert.equal(maskPhone('9876543210'), '••••••3210');
});

test('OTP generation, HMAC hashing, and timing-safe verification', () => {
  const secret = 'test-secret-key';
  const otp = generateOtp();
  assert.match(otp, /^\d{6}$/);

  const digest = hashOtp(otp, secret);
  assert.equal(verifyOtpHash(otp, digest, secret), true);
  assert.equal(verifyOtpHash('000000', digest, secret), otp === '000000');
  assert.equal(verifyOtpHash('123', digest, secret), false);
  assert.equal(verifyOtpHash('abcdef', digest, secret), false);
});

test('dev fallback rules and live Email/SMS delivery adapters (Gmail SMTP, Twilio, MSG91, Fast2SMS, Webhook)', async () => {
  const savedEnv = { ...process.env };
  const origFetch = globalThis.fetch;

  try {
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_URL;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    delete process.env.SMTP_PORT;
    delete process.env.SMTP_SECURE;
    delete process.env.TWILIO_ACCOUNT_SID;
    delete process.env.TWILIO_AUTH_TOKEN;
    delete process.env.TWILIO_FROM_NUMBER;
    delete process.env.TWILIO_MESSAGING_SERVICE_SID;
    delete process.env.MSG91_AUTH_KEY;
    delete process.env.MSG91_TEMPLATE_ID;
    delete process.env.FAST2SMS_API_KEY;
    delete process.env.FAST2SMS_SENDER_ID;
    delete process.env.FAST2SMS_MESSAGE_ID;
    delete process.env.FAST2SMS_ROUTE;
    delete process.env.SMS_WEBHOOK_URL;
    delete process.env.OTP_DEV_FALLBACK;
    process.env.NODE_ENV = 'development';

    assert.equal(isDevFallbackAllowed(), true);
    assert.equal(hasSmtpConfig(), false);
    assert.equal(hasSmsConfig(), false);

    // Gmail SMTP auto-detection & 16-char App Password whitespace stripping
    process.env.SMTP_USER = 'myshop@gmail.com';
    process.env.SMTP_PASS = 'abcd efgh ijkl mnop';
    assert.equal(hasSmtpConfig(), true);
    const gmailCfg = resolveSmtpConfig();
    assert.equal(gmailCfg.host, 'smtp.gmail.com');
    assert.equal(gmailCfg.port, 465);
    assert.equal(gmailCfg.secure, true);
    assert.equal(gmailCfg.auth.pass, 'abcdefghijklmnop');
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;

    const emailDev = await sendEmailOtp({ to: 'user@example.com', name: 'Test', otp: '123456' });
    assert.equal(emailDev.mode, 'dev');
    assert.equal(emailDev.devOtp, '123456');

    const mobileDev = await sendMobileOtp({ to: '9876543210', name: 'Test', otp: '654321' });
    assert.equal(mobileDev.mode, 'dev');
    assert.equal(mobileDev.devOtp, '654321');

    // Production mode without providers should reject rather than exposing devOtp
    process.env.NODE_ENV = 'production';
    assert.equal(isDevFallbackAllowed(), false);
    await assert.rejects(() => sendEmailOtp({ to: 'user@example.com', name: 'Test', otp: '123456' }));
    await assert.rejects(() => sendMobileOtp({ to: '9876543210', name: 'Test', otp: '654321' }));

    // Twilio adapter test via mocked fetch
    process.env.TWILIO_ACCOUNT_SID = 'AC123';
    process.env.TWILIO_AUTH_TOKEN = 'tok456';
    process.env.TWILIO_FROM_NUMBER = '+15005550006';

    let capturedTwilio = null;
    globalThis.fetch = async (url, init) => {
      capturedTwilio = { url, init };
      return new Response(JSON.stringify({ sid: 'SM123' }), { status: 201 });
    };

    const twilioRes = await sendMobileOtp({ to: '9876543210', name: 'Test', otp: '112233' });
    assert.equal(twilioRes.provider, 'twilio');
    assert.equal(twilioRes.mode, 'live');
    assert.equal(twilioRes.devOtp, undefined);
    assert.match(capturedTwilio.url, /Accounts\/AC123\/Messages\.json$/);
    assert.match(capturedTwilio.init.body, /To=%2B919876543210/);
    assert.match(capturedTwilio.init.body, /112233/);

    // MSG91 adapter test via mocked fetch
    delete process.env.TWILIO_ACCOUNT_SID;
    process.env.MSG91_AUTH_KEY = 'msg91-key-123';
    process.env.MSG91_TEMPLATE_ID = 'tmpl_abc';
    assert.equal(hasSmsConfig(), true);

    let capturedMsg91 = null;
    globalThis.fetch = async (url, init) => {
      capturedMsg91 = { url, init };
      return new Response(JSON.stringify({ type: 'success', request_id: 'req1' }), { status: 200 });
    };

    const msg91Res = await sendMobileOtp({ to: '9876543210', name: 'Test', otp: '223344' });
    assert.equal(msg91Res.provider, 'msg91');
    assert.equal(msg91Res.mode, 'live');
    assert.match(capturedMsg91.url, /^https:\/\/control\.msg91\.com\/api\/v5\/otp\?/);
    assert.match(capturedMsg91.url, /template_id=tmpl_abc/);
    assert.match(capturedMsg91.url, /mobile=919876543210/);
    assert.match(capturedMsg91.url, /otp=223344/);
    assert.equal(capturedMsg91.init.headers.authkey, 'msg91-key-123');

    // Fast2SMS DLT adapter test via mocked fetch
    delete process.env.MSG91_AUTH_KEY;
    delete process.env.MSG91_TEMPLATE_ID;
    process.env.FAST2SMS_API_KEY = 'fast2sms-key-xyz';
    process.env.FAST2SMS_SENDER_ID = 'DLBKRI';
    process.env.FAST2SMS_MESSAGE_ID = '998877';
    assert.equal(hasSmsConfig(), true);

    let capturedFast2Sms = null;
    globalThis.fetch = async (url, init) => {
      capturedFast2Sms = { url, init };
      return new Response(JSON.stringify({ return: true, request_id: 'f2s1' }), { status: 200 });
    };

    const fast2smsRes = await sendMobileOtp({ to: '9876543210', name: 'Test', otp: '334455' });
    assert.equal(fast2smsRes.provider, 'fast2sms');
    assert.equal(fast2smsRes.mode, 'live');
    assert.equal(capturedFast2Sms.url, 'https://www.fast2sms.com/dev/bulkV2');
    assert.equal(capturedFast2Sms.init.headers.authorization, 'fast2sms-key-xyz');
    const f2sBody = JSON.parse(capturedFast2Sms.init.body);
    assert.equal(f2sBody.route, 'dlt');
    assert.equal(f2sBody.sender_id, 'DLBKRI');
    assert.equal(f2sBody.message, '998877');
    assert.equal(f2sBody.variables_values, '334455');
    assert.equal(f2sBody.numbers, '9876543210');

    // Webhook adapter test via mocked fetch
    delete process.env.FAST2SMS_API_KEY;
    delete process.env.FAST2SMS_SENDER_ID;
    delete process.env.FAST2SMS_MESSAGE_ID;
    process.env.SMS_WEBHOOK_URL = 'https://sms.example.test/send';
    process.env.SMS_WEBHOOK_BEARER_TOKEN = 'secret-hook-token';

    let capturedWebhook = null;
    globalThis.fetch = async (url, init) => {
      capturedWebhook = { url, init };
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    const webhookRes = await sendMobileOtp({ to: '9876543210', name: 'Test', otp: '445566' });
    assert.equal(webhookRes.provider, 'webhook');
    assert.equal(webhookRes.mode, 'live');
    assert.equal(capturedWebhook.url, 'https://sms.example.test/send');
    assert.equal(capturedWebhook.init.headers.Authorization, 'Bearer secret-hook-token');
    const bodyJson = JSON.parse(capturedWebhook.init.body);
    assert.equal(bodyJson.to, '+919876543210');
    assert.equal(bodyJson.otp, '445566');
  } finally {
    globalThis.fetch = origFetch;
    Object.keys(process.env).forEach((k) => {
      if (!(k in savedEnv)) delete process.env[k];
    });
    Object.assign(process.env, savedEnv);
  }
});

test('role normalization supports all 5 roles cleanly', () => {
  assert.deepEqual(ALL_ROLES, ['superAdmin', 'admin', 'manager', 'cashier', 'accountant']);
  assert.deepEqual(SUB_USER_ROLES, ['manager', 'cashier', 'accountant']);
  assert.equal(normalizeRole('superAdmin'), 'superAdmin');
  assert.equal(normalizeRole('superadmin'), 'superAdmin');
  assert.equal(normalizeRole('Super_Admin'), 'superAdmin');
  assert.equal(normalizeRole('Admin'), 'admin');
  assert.equal(normalizeRole('Manager'), 'manager');
  assert.equal(normalizeRole('Cashier'), 'cashier');
  assert.equal(normalizeRole('Accountant'), 'accountant');
  assert.equal(normalizeRole('guest'), null);

  assert.deepEqual(getVisiblePolicyRoles('superAdmin'), ['superAdmin', 'admin', 'manager', 'cashier', 'accountant']);
  assert.deepEqual(getVisiblePolicyRoles('admin'), ['admin', 'manager', 'cashier', 'accountant']);
  assert.equal(getVisiblePolicyRoles('admin').includes('superAdmin'), false);
  assert.deepEqual(getVisiblePolicyRoles('cashier'), ['cashier']);
});

// --- 2. End-to-end Express auth, role management & Super Admin approval tests ---

test('end-to-end Admin registration requires OTP + Super Admin approval, and sub-user creation is restricted to Admin/SuperAdmin', async () => {
  process.env.NODE_ENV = 'test';
  process.env.OTP_DEV_FALLBACK = 'true';
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_URL;
  delete process.env.TWILIO_ACCOUNT_SID;
  delete process.env.SMS_WEBHOOK_URL;

  const usersStore = [];
  const pendingStore = [];
  const resetStore = [];

  // Short-circuit DB connection check cleanly in test mode
  global.mongoose = { conn: mongoose, promise: Promise.resolve(mongoose) };

  const matchQuery = (doc, query) => {
    if (!query || Object.keys(query).length === 0) return true;
    return Object.entries(query).every(([k, v]) => {
      if (k === '$or') {
        return v.some((sub) => matchQuery(doc, sub));
      }
      if (k === '$and') {
        return v.every((sub) => matchQuery(doc, sub));
      }
      if (v && typeof v === 'object' && Array.isArray(v.$in)) {
        return v.$in.map(String).includes(String(doc[k] || ''));
      }
      if (v && typeof v === 'object' && '$ne' in v) {
        return String(doc[k] || '') !== String(v.$ne || '');
      }
      return String(doc[k] || '') === String(v || '');
    });
  };

  const wrapUserDoc = (raw) => ({
    ...raw,
    get id() {
      return String(this._id);
    },
    async comparePassword(candidate) {
      if (!this.password) return false;
      return bcrypt.compare(candidate, this.password);
    },
    async save() {
      const idx = usersStore.findIndex((u) => String(u._id) === String(this._id));
      const nextPassword =
        !this.password || /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(this.password)
          ? this.password || ''
          : await bcrypt.hash(this.password, 10);
      const updated = { ...this, password: nextPassword };
      if (idx >= 0) usersStore[idx] = updated;
      return wrapUserDoc(updated);
    }
  });

  const wrapPendingDoc = (raw) => ({
    ...raw,
    get id() {
      return String(this._id);
    },
    async save() {
      const idx = pendingStore.findIndex((p) => String(p._id) === String(this._id));
      if (idx >= 0) pendingStore[idx] = { ...this };
      return this;
    }
  });

  const wrapResetDoc = (raw) => ({
    ...raw,
    async save() {
      const idx = resetStore.findIndex((r) => String(r._id) === String(this._id));
      if (idx >= 0) resetStore[idx] = { ...this };
      return this;
    }
  });

  const mocks = [
    mock.method(User, 'countDocuments', async (q) => usersStore.filter((u) => matchQuery(u, q)).length),
    mock.method(User, 'find', async (q) => usersStore.filter((u) => matchQuery(u, q)).map(wrapUserDoc)),
    mock.method(User, 'findOne', async (q) => {
      const found = usersStore.find((u) => matchQuery(u, q));
      return found ? wrapUserDoc(found) : null;
    }),
    mock.method(User, 'findById', async (id) => {
      const found = usersStore.find((u) => String(u._id) === String(id));
      return found ? wrapUserDoc(found) : null;
    }),
    mock.method(User, 'findByIdAndDelete', async (id) => {
      const idx = usersStore.findIndex((u) => String(u._id) === String(id));
      if (idx < 0) return null;
      const [removed] = usersStore.splice(idx, 1);
      return wrapUserDoc(removed);
    }),
    mock.method(User, 'create', async (data) => {
      const instance = new User(data);
      return instance.save();
    }),
    mock.method(User.prototype, 'save', async function saveMock() {
      const hashedPassword =
        !this.password ||
        this.$locals?.skipPasswordHash ||
        /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(this.password)
          ? this.password || ''
          : await bcrypt.hash(this.password, 10);
      const doc = {
        _id: this._id || new mongoose.Types.ObjectId(),
        name: this.name,
        username: this.username,
        email: this.email || '',
        clerkUserId: this.clerkUserId || '',
        password: hashedPassword,
        role: this.role || 'cashier',
        ownerId: this.ownerId || null,
        createdBy: this.createdBy || null,
        approvedBy: this.approvedBy || null,
        approvedAt: this.approvedAt || null,
        phone: this.phone || '',
        emailVerified: Boolean(this.emailVerified),
        phoneVerified: Boolean(this.phoneVerified),
        isVerified: this.isVerified !== false,
        verifiedAt: this.verifiedAt || null,
        isActive: this.isActive !== false,
        createdAt: this.createdAt || new Date()
      };
      usersStore.push(doc);
      this._id = doc._id;
      return wrapUserDoc(doc);
    }),
    mock.method(PendingRegistration, 'deleteMany', async (q) => {
      for (let i = pendingStore.length - 1; i >= 0; i--) {
        if (matchQuery(pendingStore[i], q)) pendingStore.splice(i, 1);
      }
      return { deletedCount: 1 };
    }),
    mock.method(PendingRegistration, 'create', async (data) => {
      const doc = { ...data, _id: new mongoose.Types.ObjectId(), createdAt: new Date() };
      pendingStore.push(doc);
      return wrapPendingDoc(doc);
    }),
    mock.method(PendingRegistration, 'find', async (q) =>
      pendingStore.filter((p) => matchQuery(p, q)).map(wrapPendingDoc)
    ),
    mock.method(PendingRegistration, 'findById', async (id) => {
      const found = pendingStore.find((p) => String(p._id) === String(id));
      return found ? wrapPendingDoc(found) : null;
    }),
    mock.method(PendingRegistration, 'findOne', async (q) => {
      const found = pendingStore.find((p) => matchQuery(p, q));
      return found ? wrapPendingDoc(found) : null;
    }),
    mock.method(PendingRegistration, 'deleteOne', async (q) => {
      const idx = pendingStore.findIndex((p) => matchQuery(p, q));
      if (idx >= 0) pendingStore.splice(idx, 1);
      return { deletedCount: idx >= 0 ? 1 : 0 };
    }),
    mock.method(PasswordReset, 'deleteMany', async (q) => {
      for (let i = resetStore.length - 1; i >= 0; i--) {
        if (matchQuery(resetStore[i], q)) resetStore.splice(i, 1);
      }
      return { deletedCount: 1 };
    }),
    mock.method(PasswordReset, 'create', async (data) => {
      const doc = { ...data, _id: new mongoose.Types.ObjectId() };
      resetStore.push(doc);
      return wrapResetDoc(doc);
    }),
    mock.method(PasswordReset, 'findById', async (id) => {
      const found = resetStore.find((r) => String(r._id) === String(id));
      return found ? wrapResetDoc(found) : null;
    }),
    mock.method(PasswordReset, 'deleteOne', async (q) => {
      const idx = resetStore.findIndex((r) => matchQuery(r, q));
      if (idx >= 0) resetStore.splice(idx, 1);
      return { deletedCount: idx >= 0 ? 1 : 0 };
    }),
    mock.method(Settings, 'findOne', async (q) => {
      if (!q || !q.userId) {
        return { storeName: 'Crystal Infotech', logoUrl: 'https://example.com/ci.png' };
      }
      return { userId: q.userId, storeName: 'Crystal Infotech', logoUrl: 'https://example.com/ci.png' };
    })
  ];

  // Seed one Super Admin and one Admin
  usersStore.push(
    {
      _id: new mongoose.Types.ObjectId(),
      name: 'Platform Super Admin',
      username: 'superadmin',
      email: 'super@example.com',
      password: await bcrypt.hash('password123', 10),
      role: 'superAdmin',
      phone: '9999999999',
      emailVerified: true,
      phoneVerified: true,
      isVerified: true,
      isActive: true,
      createdAt: new Date()
    },
    {
      _id: new mongoose.Types.ObjectId(),
      name: 'Store Admin',
      username: 'admin',
      email: '',
      password: await bcrypt.hash('password123', 10),
      role: 'admin',
      phone: '9876543210',
      emailVerified: false,
      phoneVerified: false,
      isVerified: true,
      isActive: true,
      createdAt: new Date()
    }
  );

  const { default: app } = await import('../server/index.js');
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    // Unauthenticated /api/settings must return empty public store branding, never another store's name/logo
    const anonSettingsRes = await fetch(`${baseUrl}/api/settings`);
    const anonSettingsData = await anonSettingsRes.json();
    assert.equal(anonSettingsRes.status, 200);
    assert.equal(anonSettingsData.settings.storeName, '');
    assert.equal(anonSettingsData.settings.logoUrl, '');

    // 0. Legacy direct registration endpoint (/api/auth/register) is disabled (404); sign-up goes via Clerk/Super Admin approval
    const legacyRegRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Blocked User',
        username: 'blocked_legacy',
        email: 'blocked_legacy@example.com',
        phone: '9876543299',
        password: 'secret',
        role: 'admin'
      })
    });
    assert.equal(legacyRegRes.status, 404);

    // A. Seed pending Admin registration (as created via Clerk sign-up flow) awaiting Super Admin approval
    await PendingRegistration.create({
      name: 'Rahul Sharma',
      username: 'rahul',
      email: 'rahul@example.com',
      phone: '9876543211',
      passwordHash: await bcrypt.hash('secret', 10),
      requestedRole: 'admin',
      approvalStatus: 'pending',
      emailVerified: true,
      mobileVerified: false,
      expiresAt: null
    });
    assert.equal(usersStore.length, 2); // Admin CANNOT be created before Super Admin approval!
    assert.equal(pendingStore.length, 1);

    // F1. Username uniqueness check for pending and existing usernames
    const checkPendingUsernameRes = await fetch(`${baseUrl}/api/auth/check-username?username=Rahul`);
    const checkPendingUsernameData = await checkPendingUsernameRes.json();
    assert.equal(checkPendingUsernameRes.status, 200);
    assert.equal(checkPendingUsernameData.available, false);

    const checkFreeUsernameRes = await fetch(`${baseUrl}/api/auth/check-username?username=fresh_user_99`);
    const checkFreeUsernameData = await checkFreeUsernameRes.json();
    assert.equal(checkFreeUsernameRes.status, 200);
    assert.equal(checkFreeUsernameData.available, true);

    // F2. Login attempt before Super Admin approval is blocked with pendingApproval: true
    const beforeApproveLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'rahul', password: 'secret' })
    });
    const beforeApproveData = await beforeApproveLogin.json();
    assert.equal(beforeApproveLogin.status, 403);
    assert.equal(beforeApproveData.pendingApproval, true);

    // F3. Regular Admin CANNOT list or approve pending Admin registrations
    const adminLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'password123' })
    });
    const adminToken = (await adminLoginRes.json()).token;

    const adminPendingListRes = await fetch(`${baseUrl}/api/users/pending-admins`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(adminPendingListRes.status, 403);

    const pendingId = String(pendingStore[0]._id);
    const adminApproveRes = await fetch(`${baseUrl}/api/users/pending-admins/${pendingId}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(adminApproveRes.status, 403);
    assert.equal(usersStore.length, 2);

    // F4. Super Admin logs in, lists pending Admins, and approves Rahul -> Admin account is NOW created!
    const superLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'superadmin', password: 'password123' })
    });
    const superLoginData = await superLoginRes.json();
    assert.equal(superLoginRes.status, 200);
    assert.equal(superLoginData.user.role, 'superAdmin');
    const superToken = superLoginData.token;

    const superPendingRes = await fetch(`${baseUrl}/api/users/pending-admins`, {
      headers: { Authorization: `Bearer ${superToken}` }
    });
    const superPendingData = await superPendingRes.json();
    assert.equal(superPendingRes.status, 200);
    assert.equal(superPendingData.pendingCount, 1);
    assert.equal(superPendingData.requests[0].username, 'rahul');

    const approveRes = await fetch(`${baseUrl}/api/users/pending-admins/${pendingId}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${superToken}` }
    });
    const approveData = await approveRes.json();
    assert.equal(approveRes.status, 201);
    assert.equal(approveData.success, true);
    assert.equal(approveData.user.username, 'rahul');
    assert.equal(approveData.user.role, 'admin');
    assert.equal(approveData.user.isVerified, true);
    assert.equal(usersStore.length, 3);
    assert.equal(pendingStore.length, 0);

    // G. Newly approved Admin can now log in via username, email, or mobile number & fetch /api/auth/me
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'rahul', password: 'secret' })
    });
    const loginData = await loginRes.json();
    assert.equal(loginRes.status, 200);
    assert.ok(loginData.token);
    const rahulToken = loginData.token;

    const emailLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'Rahul@Example.com', password: 'secret' })
    });
    const emailLoginData = await emailLoginRes.json();
    assert.equal(emailLoginRes.status, 200);
    assert.equal(emailLoginData.user.username, 'rahul');

    const phoneLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: '+91 98765-43211', password: 'secret' })
    });
    const phoneLoginData = await phoneLoginRes.json();
    assert.equal(phoneLoginRes.status, 200);
    assert.equal(phoneLoginData.user.username, 'rahul');

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${rahulToken}` }
    });
    const meData = await meRes.json();
    assert.equal(meRes.status, 200);
    assert.equal(meData.user.isVerified, true);

    // G2. Admin can create Manager, Cashier, and Accountant sub-users, but CANNOT create Admin or Super Admin
    for (const allowedSubRole of ['manager', 'cashier', 'accountant']) {
      const createSubRes = await fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${rahulToken}`
        },
        body: JSON.stringify({
          name: `Rahul ${allowedSubRole}`,
          username: `rahul_${allowedSubRole}`,
          password: 'subpass123',
          role: allowedSubRole
        })
      });
      const createSubData = await createSubRes.json();
      assert.equal(createSubRes.status, 201);
      assert.equal(createSubData.user.role, allowedSubRole);
      assert.equal(createSubData.user.ownerId, loginData.user.id);
    }

    for (const forbiddenAdminRole of ['admin', 'superAdmin']) {
      const createAdminRes = await fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${rahulToken}`
        },
        body: JSON.stringify({
          name: `Blocked ${forbiddenAdminRole}`,
          username: `blocked_by_admin_${forbiddenAdminRole.toLowerCase()}`,
          password: 'subpass123',
          role: forbiddenAdminRole
        })
      });
      assert.equal(createAdminRes.status, 403);
    }

    // G2b. Admin can list and update/delete own sub-user, but CANNOT promote sub-user to admin/superAdmin or edit superAdmin
    const adminUsersListRes = await fetch(`${baseUrl}/api/users`, {
      headers: { Authorization: `Bearer ${rahulToken}` }
    });
    const adminUsersListData = await adminUsersListRes.json();
    assert.equal(adminUsersListRes.status, 200);
    // Rahul sees self + 3 sub-users (manager, cashier, accountant), NOT superadmin or other admins
    assert.equal(adminUsersListData.users.length, 4);

    // Duplicate username in POST /api/users (case-insensitive) is rejected with 409
    const dupStaffRes = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${rahulToken}`
      },
      body: JSON.stringify({
        name: 'Duplicate Cashier',
        username: 'Rahul_Cashier',
        password: 'subpass123',
        role: 'cashier'
      })
    });
    assert.equal(dupStaffRes.status, 409);

    const dupExistingAdminRes = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${rahulToken}`
      },
      body: JSON.stringify({
        name: 'Steal SuperAdmin',
        username: 'SuperAdmin',
        password: 'subpass123',
        role: 'cashier'
      })
    });
    assert.equal(dupExistingAdminRes.status, 409);

    const rahulCashier = adminUsersListData.users.find((u) => u.username === 'rahul_cashier');
    assert.ok(rahulCashier);

    // Authenticated /api/settings returns the user's configured store settings
    const authSettingsRes = await fetch(`${baseUrl}/api/settings`, {
      headers: { Authorization: `Bearer ${rahulToken}` }
    });
    const authSettingsData = await authSettingsRes.json();
    assert.equal(authSettingsRes.status, 200);
    assert.equal(authSettingsData.settings.storeName, 'Crystal Infotech');
    assert.equal(authSettingsData.settings.logoUrl, 'https://example.com/ci.png');

    // Changing username via PUT /api/users/:id is rejected
    const changeUsernameRes = await fetch(`${baseUrl}/api/users/${rahulCashier.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${rahulToken}`
      },
      body: JSON.stringify({ username: 'superadmin' })
    });
    assert.equal(changeUsernameRes.status, 400);

    const promoteFailRes = await fetch(`${baseUrl}/api/users/${rahulCashier.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${rahulToken}`
      },
      body: JSON.stringify({ role: 'admin' })
    });
    assert.equal(promoteFailRes.status, 403);

    const updateSubRes = await fetch(`${baseUrl}/api/users/${rahulCashier.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${rahulToken}`
      },
      body: JSON.stringify({ name: 'Rahul Cashier Updated', role: 'accountant' })
    });
    const updateSubData = await updateSubRes.json();
    assert.equal(updateSubRes.status, 200);
    assert.equal(updateSubData.user.role, 'accountant');

    // Revert role back to cashier for sub-user role loop checks
    const revertSubRes = await fetch(`${baseUrl}/api/users/${rahulCashier.id}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${rahulToken}`
      },
      body: JSON.stringify({ role: 'cashier' })
    });
    assert.equal(revertSubRes.status, 200);

    // Admin cannot edit or delete Super Admin
    const superUserId = String(usersStore.find((u) => u.role === 'superAdmin')._id);
    const editSuperFail = await fetch(`${baseUrl}/api/users/${superUserId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${rahulToken}`
      },
      body: JSON.stringify({ name: 'Hacked' })
    });
    assert.equal(editSuperFail.status, 403);

    // Super Admin can directly create a sub-user or an Admin and list all users
    const superUsersListRes = await fetch(`${baseUrl}/api/users`, {
      headers: { Authorization: `Bearer ${superToken}` }
    });
    const superUsersListData = await superUsersListRes.json();
    assert.equal(superUsersListRes.status, 200);
    assert.equal(superUsersListData.users.length, 6);

    const superCreateAdminRes = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superToken}`
      },
      body: JSON.stringify({
        name: 'Direct Admin',
        username: 'directadmin',
        password: 'password123',
        role: 'admin'
      })
    });
    const superCreateAdminData = await superCreateAdminRes.json();
    assert.equal(superCreateAdminRes.status, 201);
    assert.equal(superCreateAdminData.user.role, 'admin');

    const superDeleteDirectAdmin = await fetch(`${baseUrl}/api/users/${superCreateAdminData.user.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${superToken}` }
    });
    assert.equal(superDeleteDirectAdmin.status, 200);

    // G3. Sub-users (manager, cashier, accountant) CANNOT access /api/users to create/list users
    for (const subRole of ['manager', 'cashier', 'accountant']) {
      const subLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: `rahul_${subRole}`, password: 'subpass123' })
      });
      const subLoginData = await subLoginRes.json();
      assert.equal(subLoginRes.status, 200);
      assert.equal(subLoginData.user.role, subRole);

      const subListRes = await fetch(`${baseUrl}/api/users`, {
        headers: { Authorization: `Bearer ${subLoginData.token}` }
      });
      assert.equal(subListRes.status, 403);

      const subCreateRes = await fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${subLoginData.token}`
        },
        body: JSON.stringify({
          name: 'Unauthorized Sub',
          username: `unauth_${subRole}`,
          password: 'password123',
          role: 'cashier'
        })
      });
      assert.equal(subCreateRes.status, 403);
    }

    // G4. Super Admin rejection flow prevents Admin creation
    await PendingRegistration.create({
      name: 'Rejected Applicant',
      username: 'rejectedadmin',
      email: 'rejected@example.com',
      phone: '9876543255',
      passwordHash: await bcrypt.hash('secret', 10),
      requestedRole: 'admin',
      approvalStatus: 'pending',
      emailVerified: true,
      mobileVerified: false,
      expiresAt: null
    });
    const rejPendingId = String(pendingStore[0]._id);

    const rejectRes = await fetch(`${baseUrl}/api/users/pending-admins/${rejPendingId}/reject`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${superToken}`
      },
      body: JSON.stringify({ reason: 'Incomplete store KYC' })
    });
    assert.equal(rejectRes.status, 200);

    const rejectedLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'rejectedadmin', password: 'secret' })
    });
    const rejectedLoginData = await rejectedLoginRes.json();
    assert.equal(rejectedLoginRes.status, 403);
    assert.equal(rejectedLoginData.approvalStatus, 'rejected');

    // H. Forgot password rejects unavailable channel (e.g. admin has no email)
    const missingChannelRes = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'admin', channel: 'email' })
    });
    assert.equal(missingChannelRes.status, 400);

    // I. Forgot password via Mobile OTP on approved verified user
    const forgotRes = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'rahul@example.com', channel: 'mobile' })
    });
    const forgotData = await forgotRes.json();
    assert.equal(forgotRes.status, 200);
    assert.equal(forgotData.success, true);
    assert.equal(forgotData.reset.channel, 'mobile');
    assert.ok(forgotData.resetToken);
    const resetOtp = forgotData.reset.delivery.devOtp;
    assert.match(resetOtp, /^\d{6}$/);

    // J. Resend enforces cooldown immediately
    const resetResendRes = await fetch(`${baseUrl}/api/auth/forgot-password/resend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resetToken: forgotData.resetToken })
    });
    assert.equal(resetResendRes.status, 429);

    // K. Wrong reset OTP rejected
    const badResetRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        resetToken: forgotData.resetToken,
        otp: resetOtp === '000000' ? '111111' : '000000',
        newPassword: 'newpassword123'
      })
    });
    assert.equal(badResetRes.status, 400);

    // L. Valid reset OTP updates password and clears reset session
    const validResetRes = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        resetToken: forgotData.resetToken,
        otp: resetOtp,
        newPassword: 'newpassword123'
      })
    });
    const validResetData = await validResetRes.json();
    assert.equal(validResetRes.status, 200);
    assert.equal(validResetData.success, true);
    assert.equal(validResetData.username, 'rahul');
    assert.equal(resetStore.length, 0);

    // M. Old password rejected, new password succeeds
    const oldPassLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'rahul', password: 'secret' })
    });
    assert.equal(oldPassLogin.status, 401);

    const newPassLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'rahul', password: 'newpassword123' })
    });
    assert.equal(newPassLogin.status, 200);

    // N. Clerk Hybrid Auth (Option B): Clerk Sign-Up -> Super Admin Approval -> Admin + Local Staff Login
    const prevClerkPk = process.env.CLERK_PUBLISHABLE_KEY;
    const prevClerkSk = process.env.CLERK_SECRET_KEY;
    // Valid base64-encoded dev domain format: example.clerk.accounts.dev$
    process.env.CLERK_PUBLISHABLE_KEY = 'pk_test_ZXhhbXBsZS5jbGVyay5hY2NvdW50cy5kZXYk';
    process.env.CLERK_SECRET_KEY = 'sk_test_mock_secret_key';

    const clerkProfiles = new Map([
      [
        'tok_unverified',
        {
          sub: 'user_clerk_unverified',
          profile: {
            id: 'user_clerk_unverified',
            firstName: 'Unverified',
            lastName: 'User',
            primaryEmailAddressId: 'em_u1',
            emailAddresses: [{ id: 'em_u1', emailAddress: 'unverified@example.com', verification: { status: 'unverified' } }]
          }
        }
      ],
      [
        'tok_priya',
        {
          sub: 'user_clerk_priya',
          profile: {
            id: 'user_clerk_priya',
            firstName: 'Priya',
            lastName: 'Patel',
            username: 'priyapatel',
            primaryEmailAddressId: 'em_p1',
            emailAddresses: [{ id: 'em_p1', emailAddress: 'priya@example.com', verification: { status: 'verified' } }],
            primaryPhoneNumberId: 'ph_p1',
            phoneNumbers: [{ id: 'ph_p1', phoneNumber: '+919876501234' }]
          }
        }
      ],
      [
        'tok_rejected_clerk',
        {
          sub: 'user_clerk_rej',
          profile: {
            id: 'user_clerk_rej',
            firstName: 'Rejected',
            lastName: 'Clerk',
            primaryEmailAddressId: 'em_r1',
            emailAddresses: [{ id: 'em_r1', emailAddress: 'rejclerk@example.com', verification: { status: 'verified' } }]
          }
        }
      ],
      [
        'tok_dup_username_clerk',
        {
          sub: 'user_clerk_dup_un',
          profile: {
            id: 'user_clerk_dup_un',
            firstName: 'Dup',
            lastName: 'User',
            username: 'SuperAdmin',
            primaryEmailAddressId: 'em_d1',
            emailAddresses: [{ id: 'em_d1', emailAddress: 'dupuser@example.com', verification: { status: 'verified' } }]
          }
        }
      ],
      [
        'tok_auto_un_1',
        {
          sub: 'user_clerk_auto_1',
          profile: {
            id: 'user_clerk_auto_1',
            firstName: 'Alex',
            lastName: 'One',
            primaryEmailAddressId: 'em_a1',
            emailAddresses: [{ id: 'em_a1', emailAddress: 'alex@storeone.com', verification: { status: 'verified' } }]
          }
        }
      ],
      [
        'tok_auto_un_2',
        {
          sub: 'user_clerk_auto_2',
          profile: {
            id: 'user_clerk_auto_2',
            firstName: 'Alex',
            lastName: 'Two',
            primaryEmailAddressId: 'em_a2',
            emailAddresses: [{ id: 'em_a2', emailAddress: 'alex@storetwo.com', verification: { status: 'verified' } }]
          }
        }
      ]
    ]);

    const deletedClerkUserIds = [];
    let clerkDeleteBehavior = null;
    const clerkPasswords = new Map([['user_clerk_priya', 'priyapass123']]);

    const clerkMocks = [
      mock.method(clerkAuthService, 'verifySessionToken', async (token) => {
        const entry = clerkProfiles.get(token);
        if (!entry) throw new Error('Invalid mock Clerk token');
        return { sub: entry.sub };
      }),
      mock.method(clerkAuthService, 'getUser', async (clerkUserId) => {
        for (const entry of clerkProfiles.values()) {
          if (entry.sub === clerkUserId) return entry.profile;
        }
        throw new Error('Clerk user not found');
      }),
      mock.method(clerkAuthService, 'verifyPassword', async (clerkUserId, password) => {
        if (!clerkPasswords.has(clerkUserId)) {
          const err = new Error('User does not have a password set.');
          err.status = 400;
          err.errors = [{ code: 'user_does_not_have_password', message: err.message }];
          throw err;
        }
        if (clerkPasswords.get(clerkUserId) !== password) {
          const err = new Error('Incorrect password');
          err.status = 422;
          err.errors = [{ code: 'form_password_incorrect', message: 'Incorrect password' }];
          throw err;
        }
        return { verified: true };
      }),
      mock.method(clerkAuthService, 'deleteUser', async (clerkUserId) => {
        if (clerkDeleteBehavior) {
          return clerkDeleteBehavior(clerkUserId);
        }
        deletedClerkUserIds.push(clerkUserId);
        return { id: clerkUserId, deleted: true };
      })
    ];

    try {
      // N1. Config endpoint reports Clerk enabled without leaking secret key
      const cfgRes = await fetch(`${baseUrl}/api/auth/config`);
      const cfgData = await cfgRes.json();
      assert.equal(cfgRes.status, 200);
      assert.equal(cfgData.clerkEnabled, true);
      assert.equal(cfgData.publishableKey, process.env.CLERK_PUBLISHABLE_KEY);
      assert.equal(cfgData.secretKey, undefined);

      // N2. Missing / invalid Clerk token rejected
      const badClerkRes = await fetch(`${baseUrl}/api/auth/clerk/session`, {
        method: 'POST',
        headers: { Authorization: 'Bearer invalid_clerk_tok' }
      });
      assert.equal(badClerkRes.status, 401);

      // N3. Unverified Clerk email rejected
      const unverifiedClerkRes = await fetch(`${baseUrl}/api/auth/clerk/session`, {
        method: 'POST',
        headers: { Authorization: 'Bearer tok_unverified' }
      });
      const unverifiedClerkData = await unverifiedClerkRes.json();
      assert.equal(unverifiedClerkRes.status, 403);
      assert.equal(unverifiedClerkData.emailVerificationRequired, true);

      // N4. Verified Clerk Sign-Up submits PendingRegistration (emailVerified: true) for Super Admin approval
      const clerkSignupRes = await fetch(`${baseUrl}/api/auth/clerk/session`, {
        method: 'POST',
        headers: { Authorization: 'Bearer tok_priya' }
      });
      const clerkSignupData = await clerkSignupRes.json();
      assert.equal(clerkSignupRes.status, 201);
      assert.equal(clerkSignupData.authenticated, false);
      assert.equal(clerkSignupData.pendingApproval, true);
      assert.equal(clerkSignupData.approvalStatus, 'pending');
      assert.equal(clerkSignupData.pending.email, 'priya@example.com');
      assert.equal(clerkSignupData.pending.authProvider, 'clerk');
      assert.equal(clerkSignupData.pending.emailVerified, true);
      assert.equal(clerkSignupData.pending.otpVerified, true);

      // Direct protected API access with Clerk token before Super Admin approval is blocked
      const preApproveMe = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: 'Bearer tok_priya' }
      });
      assert.equal(preApproveMe.status, 403);

      // Super Admin sees Clerk-verified request in pending list & approves it
      const superPendingRes2 = await fetch(`${baseUrl}/api/users/pending-admins`, {
        headers: { Authorization: `Bearer ${superToken}` }
      });
      const superPendingData2 = await superPendingRes2.json();
      const priyaReq = superPendingData2.requests.find((r) => r.email === 'priya@example.com');
      assert.ok(priyaReq);
      assert.equal(priyaReq.authProvider, 'clerk');
      assert.equal(priyaReq.otpVerified, true);

      const approvePriyaRes = await fetch(`${baseUrl}/api/users/pending-admins/${priyaReq.id}/approve`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${superToken}` }
      });
      const approvePriyaData = await approvePriyaRes.json();
      assert.equal(approvePriyaRes.status, 201);
      assert.equal(approvePriyaData.user.role, 'admin');
      assert.equal(approvePriyaData.user.clerkUserId, 'user_clerk_priya');
      assert.equal(approvePriyaData.user.authProvider, 'clerk');

      // N5. Approved Clerk Admin exchanges Clerk token for DailyBikri session JWT & can also use Clerk token directly
      const clerkApprovedRes = await fetch(`${baseUrl}/api/auth/clerk/session`, {
        method: 'POST',
        headers: { Authorization: 'Bearer tok_priya' }
      });
      const clerkApprovedData = await clerkApprovedRes.json();
      assert.equal(clerkApprovedRes.status, 200);
      assert.equal(clerkApprovedData.authenticated, true);
      assert.ok(clerkApprovedData.token);
      assert.equal(clerkApprovedData.user.username, 'priyapatel');

      const clerkDirectMe = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: 'Bearer tok_priya' }
      });
      assert.equal(clerkDirectMe.status, 200);

      // N6. Option B: Clerk-approved Admin creates local Staff sub-user who logs in via /api/auth/login
      const createClerkStaffRes = await fetch(`${baseUrl}/api/users`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${clerkApprovedData.token}`
        },
        body: JSON.stringify({
          name: 'Priya Store Cashier',
          username: 'priya_cashier',
          password: 'cashierpass',
          role: 'cashier'
        })
      });
      assert.equal(createClerkStaffRes.status, 201);

      const staffLocalLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'priya_cashier', password: 'cashierpass' })
      });
      const staffLocalLoginData = await staffLocalLoginRes.json();
      assert.equal(staffLocalLoginRes.status, 200);
      assert.equal(staffLocalLoginData.user.role, 'cashier');

      // Clerk-only Admin trying wrong password returns 401 with authProvider: 'clerk' and passwordVerified: false
      const clerkOnStaffTabRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'priya@example.com', password: 'anypassword' })
      });
      const clerkOnStaffTabData = await clerkOnStaffTabRes.json();
      assert.equal(clerkOnStaffTabRes.status, 401);
      assert.equal(clerkOnStaffTabData.authProvider, 'clerk');
      assert.equal(clerkOnStaffTabData.passwordVerified, false);

      // Clerk-only Admin logging in with valid password verifies server-side and returns JWT directly without OTP
      const clerkPasswordLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'priyapatel', password: 'priyapass123' })
      });
      const clerkPasswordLoginData = await clerkPasswordLoginRes.json();
      assert.equal(clerkPasswordLoginRes.status, 200);
      assert.equal(clerkPasswordLoginData.success, true);
      assert.ok(clerkPasswordLoginData.token);
      assert.equal(clerkPasswordLoginData.user.username, 'priyapatel');

      // Passwordless Clerk user falls back to Clerk authProvider without passwordVerified: false
      clerkPasswords.delete('user_clerk_priya');
      const clerkNoPwRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'priya@example.com', password: 'anypassword' })
      });
      const clerkNoPwData = await clerkNoPwRes.json();
      assert.equal(clerkNoPwRes.status, 401);
      assert.equal(clerkNoPwData.authProvider, 'clerk');
      assert.equal(clerkNoPwData.passwordVerified, undefined);
      clerkPasswords.set('user_clerk_priya', 'priyapass123');

      // Local user with wrong password returns 401 with authProvider: 'local'
      const wrongLocalPassRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'superadmin', password: 'wrongpassword' })
      });
      const wrongLocalPassData = await wrongLocalPassRes.json();
      assert.equal(wrongLocalPassRes.status, 401);
      assert.equal(wrongLocalPassData.authProvider, 'local');

      // Clerk-only Admin calling local forgot-password returns authProvider: 'clerk' so UI routes to Clerk Email OTP reset
      const clerkForgotRes = await fetch(`${baseUrl}/api/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'priya@example.com', channel: 'auto' })
      });
      const clerkForgotData = await clerkForgotRes.json();
      assert.equal(clerkForgotRes.status, 400);
      assert.equal(clerkForgotData.authProvider, 'clerk');

      // N7. Rejected Clerk registration returns rejected status on /api/auth/clerk/session
      const rejClerkRes = await fetch(`${baseUrl}/api/auth/clerk/session`, {
        method: 'POST',
        headers: { Authorization: 'Bearer tok_rejected_clerk' }
      });
      assert.equal(rejClerkRes.status, 201);
      const rejClerkData = await rejClerkRes.json();
      const rejectClerkRes = await fetch(`${baseUrl}/api/users/pending-admins/${rejClerkData.pending.id}/reject`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${superToken}`
        },
        body: JSON.stringify({ reason: 'Invalid GST details' })
      });
      assert.equal(rejectClerkRes.status, 200);

      const rejClerkAfter = await fetch(`${baseUrl}/api/auth/clerk/session`, {
        method: 'POST',
        headers: { Authorization: 'Bearer tok_rejected_clerk' }
      });
      const rejClerkAfterData = await rejClerkAfter.json();
      assert.equal(rejClerkAfter.status, 403);
      assert.equal(rejClerkAfterData.approvalStatus, 'rejected');

      // N8. Approving or rejecting does NOT delete Clerk account; deleting DB records DOES delete from Clerk
      assert.deepEqual(deletedClerkUserIds, []);

      // Deleting pending Clerk registration removes both PendingRegistration and linked Clerk user
      const delPendingClerkRes = await fetch(`${baseUrl}/api/users/pending-admins/${rejClerkData.pending.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${superToken}` }
      });
      const delPendingClerkData = await delPendingClerkRes.json();
      assert.equal(delPendingClerkRes.status, 200);
      assert.equal(delPendingClerkData.clerkDeleted, true);
      assert.deepEqual(deletedClerkUserIds, ['user_clerk_rej']);
      assert.equal(pendingStore.find((p) => String(p._id) === rejClerkData.pending.id), undefined);

      // If Clerk API fails (non-404), DB user is preserved and 502 is returned
      clerkDeleteBehavior = async () => {
        const err = new Error('Clerk upstream error');
        err.status = 500;
        throw err;
      };
      const delClerkFailRes = await fetch(`${baseUrl}/api/users/${approvePriyaData.user.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${superToken}` }
      });
      assert.equal(delClerkFailRes.status, 502);
      assert.ok(usersStore.find((u) => String(u._id) === approvePriyaData.user.id));

      // Deleting Clerk-linked User removes both MongoDB user and Clerk account
      clerkDeleteBehavior = null;
      const delClerkUserRes = await fetch(`${baseUrl}/api/users/${approvePriyaData.user.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${superToken}` }
      });
      const delClerkUserData = await delClerkUserRes.json();
      assert.equal(delClerkUserRes.status, 200);
      assert.equal(delClerkUserData.clerkDeleted, true);
      assert.deepEqual(deletedClerkUserIds, ['user_clerk_rej', 'user_clerk_priya']);
      assert.equal(usersStore.find((u) => String(u._id) === approvePriyaData.user.id), undefined);

      // If linked Clerk user is already missing (404 resource_not_found), DB deletion still succeeds
      const missingClerkUser = await User.create({
        name: 'Already Gone In Clerk',
        username: 'gone_clerk_user',
        email: 'gone@example.com',
        clerkUserId: 'user_clerk_already_deleted',
        role: 'admin',
        isVerified: true,
        isActive: true
      });
      clerkDeleteBehavior = async () => {
        const err = new Error('Not found');
        err.status = 404;
        throw err;
      };
      const delMissingClerkRes = await fetch(`${baseUrl}/api/users/${missingClerkUser.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${superToken}` }
      });
      const delMissingClerkData = await delMissingClerkRes.json();
      assert.equal(delMissingClerkRes.status, 200);
      assert.equal(delMissingClerkData.clerkDeleted, false);
      assert.equal(usersStore.find((u) => String(u._id) === missingClerkUser.id), undefined);

      // N9. Clerk explicit duplicate username is rejected with 409, while missing username auto-generates unique username
      const dupClerkUsernameRes = await fetch(`${baseUrl}/api/auth/clerk/session`, {
        method: 'POST',
        headers: { Authorization: 'Bearer tok_dup_username_clerk' }
      });
      const dupClerkUsernameData = await dupClerkUsernameRes.json();
      assert.equal(dupClerkUsernameRes.status, 409);
      assert.match(dupClerkUsernameData.message, /unique|already taken/i);

      const autoUn1Res = await fetch(`${baseUrl}/api/auth/clerk/session`, {
        method: 'POST',
        headers: { Authorization: 'Bearer tok_auto_un_1' }
      });
      const autoUn1Data = await autoUn1Res.json();
      assert.equal(autoUn1Res.status, 201);
      assert.equal(autoUn1Data.pending.username, 'alex');

      const autoUn2Res = await fetch(`${baseUrl}/api/auth/clerk/session`, {
        method: 'POST',
        headers: { Authorization: 'Bearer tok_auto_un_2' }
      });
      const autoUn2Data = await autoUn2Res.json();
      assert.equal(autoUn2Res.status, 201);
      assert.equal(autoUn2Data.pending.username, 'alex_2');
      assert.notEqual(autoUn1Data.pending.username, autoUn2Data.pending.username);

      // N10. Quoted Clerk env values are normalized and secret-key-invalid surfaces a clear 500 config error
      const { getClerkConfig } = await import('../server/utils/clerkAuth.js');
      process.env.CLERK_PUBLISHABLE_KEY = `"${prevClerkPk || 'pk_test_ZXhhbXBsZS5jbGVyay5hY2NvdW50cy5kZXYk'}"`;
      process.env.CLERK_SECRET_KEY = ' "sk_test_quoted_secret" ';
      const cleanedCfg = getClerkConfig();
      assert.equal(cleanedCfg.secretKey, 'sk_test_quoted_secret');
      assert.doesNotMatch(cleanedCfg.publishableKey, /^["']|["']$/);
      process.env.CLERK_PUBLISHABLE_KEY = 'pk_test_ZXhhbXBsZS5jbGVyay5hY2NvdW50cy5kZXYk';
      process.env.CLERK_SECRET_KEY = 'sk_test_mock_secret_key';

      const prevVerifyMock = clerkMocks[0];
      prevVerifyMock.mock.restore();
      clerkMocks[0] = mock.method(clerkAuthService, 'verifySessionToken', async () => {
        const err = new Error('The provided Clerk Secret Key is invalid.');
        err.reason = 'secret-key-invalid';
        throw err;
      });
      const invalidSecretRes = await fetch(`${baseUrl}/api/auth/clerk/session`, {
        method: 'POST',
        headers: { Authorization: 'Bearer tok_priya' }
      });
      const invalidSecretData = await invalidSecretRes.json();
      assert.equal(invalidSecretRes.status, 500);
      assert.match(invalidSecretData.message, /CLERK_SECRET_KEY is invalid/i);
    } finally {
      clerkMocks.forEach((m) => m.mock.restore());
      if (prevClerkPk === undefined) delete process.env.CLERK_PUBLISHABLE_KEY;
      else process.env.CLERK_PUBLISHABLE_KEY = prevClerkPk;
      if (prevClerkSk === undefined) delete process.env.CLERK_SECRET_KEY;
      else process.env.CLERK_SECRET_KEY = prevClerkSk;
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    mocks.forEach((m) => m.mock.restore());
    delete global.mongoose;
  }
});
