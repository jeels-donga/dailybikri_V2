import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { mock } from 'node:test';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

import {
  SHOW_PUBLIC_PRICING_PAGE,
  SHOW_STORE_PLAN_PAGE,
  TRIAL_DAYS,
  TRIAL_MAX_STAFF,
  SUBSCRIPTION_PLANS,
  SETTINGS_FIELD_MODULES,
  addDays,
  addDurationMonths,
  evaluateSubscriptionState,
  getModuleForSetting,
  getPlanDefinition,
  getPlanDurationOption,
  getRequiredPlanForModule,
  getRequiredPlanForTab,
  isModuleUnlockedForSubscription,
  isSettingAllowedForSubscription,
  isSubscriptionUiVisibleForRole,
  isTabUnlockedForSubscription,
  normalizeBillingCycle,
  normalizePlanTier
} from '../shared/subscriptionPlans.js';

import {
  SHOW_PUBLIC_PRICING_PAGE as MOBILE_SHOW_PUBLIC_PRICING_PAGE,
  SHOW_STORE_PLAN_PAGE as MOBILE_SHOW_STORE_PLAN_PAGE,
  TRIAL_DAYS as MOBILE_TRIAL_DAYS,
  TRIAL_MAX_STAFF as MOBILE_TRIAL_MAX_STAFF,
  SUBSCRIPTION_PLANS as MOBILE_SUBSCRIPTION_PLANS,
  SETTINGS_FIELD_MODULES as MOBILE_SETTINGS_FIELD_MODULES,
  getModuleForSetting as mobileGetModuleForSetting,
  getPlanDefinition as mobileGetPlanDefinition,
  getPlanDurationOption as mobileGetPlanDurationOption,
  getRequiredPlanForModule as mobileGetRequiredPlanForModule,
  getRequiredPlanForTab as mobileGetRequiredPlanForTab,
  isModuleUnlockedForSubscription as mobileIsModuleUnlocked,
  isSettingAllowedForSubscription as mobileIsSettingAllowed,
  isSubscriptionUiVisibleForRole as mobileIsSubscriptionUiVisibleForRole,
  isTabUnlockedForSubscription as mobileIsTabUnlocked,
  normalizeBillingCycle as mobileNormalizeBillingCycle,
  normalizePlanTier as mobileNormalizePlanTier
} from '../mobile/src/utils/subscriptionPlans.ts';

import { VALID_ROUTES, resolveAllowedTab } from '../src/utils/authRouting.js';
import { isTabAllowedForRole } from '../src/utils/roles.js';
import { isTabAllowedForRole as mobileIsTabAllowedForRole } from '../mobile/src/utils/roles.ts';
import {
  ALL_SYNC_DOMAINS,
  resolveSyncDomainsForScope,
  resolveSyncDomainsForTab
} from '../src/utils/liveSync.js';

import User from '../server/models/User.js';
import PendingRegistration from '../server/models/PendingRegistration.js';
import Settings from '../server/models/Settings.js';
import Subscription from '../server/models/Subscription.js';
import SubscriptionRequest from '../server/models/SubscriptionRequest.js';
import Product from '../server/models/Product.js';
import Customer from '../server/models/Customer.js';
import Supplier from '../server/models/Supplier.js';
import Purchase from '../server/models/Purchase.js';
import LedgerAccount from '../server/models/LedgerAccount.js';
import JournalEntry from '../server/models/JournalEntry.js';
import AccountNote from '../server/models/AccountNote.js';
import FinancialAccount from '../server/models/FinancialAccount.js';
import CashBankTransaction from '../server/models/CashBankTransaction.js';
import DailyClosing from '../server/models/DailyClosing.js';
import Invoice from '../server/models/Invoice.js';
import SellReturn from '../server/models/SellReturn.js';
import PurchaseReturn from '../server/models/PurchaseReturn.js';
import PurchasePayment from '../server/models/PurchasePayment.js';
import Expense from '../server/models/Expense.js';
import KhataEntry from '../server/models/KhataEntry.js';

test('Subscription plan catalog, 15-day trial, and pricing matrix match exactly across Web and Mobile', () => {
  assert.equal(TRIAL_DAYS, 15);
  assert.equal(MOBILE_TRIAL_DAYS, 15);
  assert.equal(TRIAL_MAX_STAFF, 5);
  assert.equal(MOBILE_TRIAL_MAX_STAFF, 5);

  const expectedPrices = {
    base: { '3m': 999, '6m': 1799, '12m': 2699 },
    standard: { '3m': 1499, '6m': 2599, '12m': 4099 },
    enterprise: { '3m': 2499, '6m': 4099, '12m': 5999 }
  };

  assert.equal(SUBSCRIPTION_PLANS.length, 3);
  assert.equal(MOBILE_SUBSCRIPTION_PLANS.length, 3);

  for (const [tier, cycles] of Object.entries(expectedPrices)) {
    for (const [cycle, price] of Object.entries(cycles)) {
      const opt = getPlanDurationOption(tier, cycle);
      const mobOpt = mobileGetPlanDurationOption(tier, cycle);
      assert.ok(opt);
      assert.ok(mobOpt);
      assert.equal(opt.priceInr, price);
      assert.equal(mobOpt.priceInr, price);
    }
  }

  assert.equal(normalizePlanTier('Enterprice'), 'enterprise');
  assert.equal(mobileNormalizePlanTier('Enterprice'), 'enterprise');
  assert.equal(normalizeBillingCycle('1 year'), '12m');
  assert.equal(mobileNormalizeBillingCycle('12 months'), '12m');
  assert.equal(getPlanDefinition('base').maxStaff, 0);
  assert.equal(mobileGetPlanDefinition('base').maxStaff, 0);
  assert.equal(getPlanDefinition('standard').maxStaff, 1);
  assert.equal(mobileGetPlanDefinition('standard').maxStaff, 1);
  assert.equal(getPlanDefinition('enterprise').maxStaff, null);
  assert.equal(mobileGetPlanDefinition('enterprise').maxStaff, null);
});

test('evaluateSubscriptionState, addDurationMonths, and module gating work consistently on Web & Mobile', () => {
  const start = new Date('2026-11-30T10:00:00Z');
  const trialEnds = addDays(start, 15);
  const trialState = evaluateSubscriptionState(
    {
      planTier: 'trial',
      billingCycle: 'trial_15d',
      status: 'trial',
      trialStartsAt: start,
      trialEndsAt: trialEnds,
      startsAt: start,
      endsAt: trialEnds
    },
    new Date('2026-12-05T10:00:00Z')
  );

  assert.equal(trialState.isTrial, true);
  assert.equal(trialState.isExpired, false);
  assert.equal(trialState.canWrite, true);
  assert.equal(trialState.daysRemaining, 10);
  assert.equal(isModuleUnlockedForSubscription('accounting', trialState), true);
  assert.equal(mobileIsModuleUnlocked('accounting', trialState), true);

  // Day 16 -> expired
  const expiredState = evaluateSubscriptionState(
    {
      planTier: 'trial',
      billingCycle: 'trial_15d',
      status: 'trial',
      trialStartsAt: start,
      trialEndsAt: trialEnds,
      startsAt: start,
      endsAt: trialEnds
    },
    new Date('2026-12-16T10:00:00Z')
  );
  assert.equal(expiredState.isExpired, true);
  assert.equal(expiredState.canWrite, false);
  assert.equal(expiredState.status, 'expired');
  assert.equal(expiredState.daysRemaining, 0);

  // Month clamping: Nov 30 + 3 months -> Feb 28 (non-leap year 2027)
  const threeMoEnd = addDurationMonths(start, 3);
  assert.equal(threeMoEnd.getUTCFullYear(), 2027);
  assert.equal(threeMoEnd.getUTCMonth(), 1); // Feb

  // Base plan strictly unlocks Sales + Inventory (no Barcode Print) + Khata,
  // and locks Barcode Print, Staff/Sub-users, Dashboard, Reports, Purchases & Accounting
  const baseState = evaluateSubscriptionState(
    {
      planTier: 'base',
      billingCycle: '3m',
      status: 'active',
      priceInr: 999,
      startsAt: start,
      endsAt: threeMoEnd
    },
    new Date('2026-12-01T10:00:00Z')
  );
  assert.equal(baseState.maxStaff, 0);
  assert.equal(isTabUnlockedForSubscription('pos', baseState), true);
  assert.equal(isTabUnlockedForSubscription('all-sales', baseState), true);
  assert.equal(isTabUnlockedForSubscription('add-sale', baseState), true);
  assert.equal(isTabUnlockedForSubscription('sell-return', baseState), true);
  assert.equal(isTabUnlockedForSubscription('inventory', baseState), true);
  assert.equal(isTabUnlockedForSubscription('khata', baseState), true);
  assert.equal(mobileIsTabUnlocked('inventory', baseState), true);
  assert.equal(mobileIsTabUnlocked('khata', baseState), true);

  assert.equal(isModuleUnlockedForSubscription('barcodePrint', baseState), false);
  assert.equal(mobileIsModuleUnlocked('barcodePrint', baseState), false);
  assert.equal(isModuleUnlockedForSubscription('staff', baseState), false);
  assert.equal(isModuleUnlockedForSubscription('rojgar', baseState), false);
  assert.equal(mobileIsModuleUnlocked('rojgar', baseState), false);
  assert.equal(isModuleUnlockedForSubscription('analytics', baseState), false);
  assert.equal(isTabUnlockedForSubscription('staff', baseState), false);
  assert.equal(isTabUnlockedForSubscription('dashboard', baseState), false);
  assert.equal(isTabUnlockedForSubscription('reports', baseState), false);
  assert.equal(mobileIsTabUnlocked('reports', baseState), false);
  assert.equal(isTabUnlockedForSubscription('purchase-entry', baseState), false);
  assert.equal(mobileIsTabUnlocked('purchase-entry', baseState), false);

  assert.equal(getRequiredPlanForModule('barcodePrint'), 'standard');
  assert.equal(mobileGetRequiredPlanForModule('barcodePrint'), 'standard');
  assert.equal(getRequiredPlanForModule('staff'), 'standard');
  assert.equal(getRequiredPlanForTab('purchase-entry'), 'standard');
  assert.equal(getRequiredPlanForTab('suppliers'), 'standard');
  assert.equal(getRequiredPlanForModule('rojgar'), 'standard');
  assert.equal(mobileGetRequiredPlanForModule('rojgar'), 'standard');
  assert.equal(getRequiredPlanForTab('rojgar'), 'standard');
  assert.equal(getRequiredPlanForTab('reports'), 'enterprise');
  assert.equal(getRequiredPlanForTab('dashboard'), 'enterprise');
  assert.equal(getRequiredPlanForTab('staff'), 'standard');
  assert.equal(getRequiredPlanForModule('expenses'), 'enterprise');
  assert.equal(getRequiredPlanForModule('cashBank'), 'enterprise');
  assert.equal(mobileGetRequiredPlanForTab('chart-of-accounts'), 'enterprise');
  assert.equal(mobileGetRequiredPlanForModule('accounting'), 'enterprise');

  // Standard plan unlocks Sales/Inventory/Khata, Barcode Print, Purchases, Suppliers & 1 sub-user,
  // while keeping Dashboard/Reports, Expenses, Cash & Bank, Accounting locked for Enterprise
  const stdState = evaluateSubscriptionState(
    {
      planTier: 'standard',
      billingCycle: '3m',
      status: 'active',
      priceInr: 1499,
      startsAt: start,
      endsAt: threeMoEnd
    },
    new Date('2026-12-01T10:00:00Z')
  );
  assert.equal(stdState.maxStaff, 1);
  assert.equal(isModuleUnlockedForSubscription('barcodePrint', stdState), true);
  assert.equal(mobileIsModuleUnlocked('barcodePrint', stdState), true);
  assert.equal(isModuleUnlockedForSubscription('purchases', stdState), true);
  assert.equal(isModuleUnlockedForSubscription('suppliers', stdState), true);
  assert.equal(isModuleUnlockedForSubscription('rojgar', stdState), true);
  assert.equal(mobileIsModuleUnlocked('rojgar', stdState), true);
  assert.equal(isModuleUnlockedForSubscription('staff', stdState), true);
  assert.equal(isTabUnlockedForSubscription('pos', stdState), true);
  assert.equal(isTabUnlockedForSubscription('purchase-entry', stdState), true);
  assert.equal(isTabUnlockedForSubscription('suppliers', stdState), true);
  assert.equal(isTabUnlockedForSubscription('rojgar', stdState), true);
  assert.equal(mobileIsTabUnlocked('rojgar', stdState), true);
  assert.equal(isTabUnlockedForSubscription('staff', stdState), true);
  assert.equal(isModuleUnlockedForSubscription('analytics', stdState), false);
  assert.equal(isModuleUnlockedForSubscription('expenses', stdState), false);
  assert.equal(isModuleUnlockedForSubscription('cashBank', stdState), false);
  assert.equal(isModuleUnlockedForSubscription('accounting', stdState), false);
  assert.equal(mobileIsTabUnlocked('reports', stdState), false);
  assert.equal(mobileIsTabUnlocked('expenses', stdState), false);

  // Enterprise plan opens everything + unlimited staff
  const entState = evaluateSubscriptionState(
    {
      planTier: 'enterprise',
      billingCycle: '12m',
      status: 'active',
      priceInr: 5999,
      startsAt: start,
      endsAt: addDurationMonths(start, 12)
    },
    new Date('2026-12-01T10:00:00Z')
  );
  assert.equal(entState.maxStaff, null);
  for (const mod of ['coreBilling', 'barcodePrint', 'analytics', 'staff', 'purchases', 'suppliers', 'rojgar', 'expenses', 'cashBank', 'accounting']) {
    assert.equal(isModuleUnlockedForSubscription(mod, entState), true);
    assert.equal(mobileIsModuleUnlocked(mod, entState), true);
  }

  // Platform Super Admin never expires
  const platformState = evaluateSubscriptionState(null, new Date(), { isPlatformAdmin: true });
  assert.equal(platformState.isPlatformAdmin, true);
  assert.equal(platformState.isExpired, false);
  assert.equal(platformState.canWrite, true);
  assert.equal(platformState.maxStaff, null);

  // Routing, role permissions, UI visibility & liveSync alignment
  assert.equal(SHOW_PUBLIC_PRICING_PAGE, MOBILE_SHOW_PUBLIC_PRICING_PAGE);
  assert.equal(SHOW_STORE_PLAN_PAGE, MOBILE_SHOW_STORE_PLAN_PAGE);
  assert.equal(isSubscriptionUiVisibleForRole('superAdmin'), true);
  assert.equal(mobileIsSubscriptionUiVisibleForRole('superAdmin'), true);
  assert.equal(isSubscriptionUiVisibleForRole('admin'), SHOW_STORE_PLAN_PAGE);
  assert.equal(mobileIsSubscriptionUiVisibleForRole('admin'), MOBILE_SHOW_STORE_PLAN_PAGE);
  assert.equal(VALID_ROUTES.includes('subscription'), true);
  assert.equal(resolveAllowedTab('subscription', 'superAdmin'), 'subscription');
  assert.equal(resolveAllowedTab('subscription', 'admin'), SHOW_STORE_PLAN_PAGE ? 'subscription' : 'pos');
  assert.equal(resolveAllowedTab('subscription', 'cashier'), 'pos');
  assert.equal(isTabAllowedForRole('subscription', 'admin'), true);
  assert.equal(mobileIsTabAllowedForRole('subscription', 'admin'), true);
  assert.equal(isTabAllowedForRole('subscription', 'cashier'), false);
  assert.equal(mobileIsTabAllowedForRole('subscription', 'cashier'), false);
  assert.equal(ALL_SYNC_DOMAINS.includes('subscription'), true);
  assert.deepEqual(resolveSyncDomainsForScope('subscription'), ['subscription']);
  assert.deepEqual(resolveSyncDomainsForTab('subscription'), ['subscription']);

  // Plan-scoped Settings gating matches across Web & Mobile
  assert.deepEqual(SETTINGS_FIELD_MODULES, MOBILE_SETTINGS_FIELD_MODULES);
  assert.equal(getModuleForSetting('purchasePrefix'), 'purchases');
  assert.equal(mobileGetModuleForSetting('purchasePrefix'), 'purchases');
  assert.equal(getModuleForSetting('defaultBankDetails'), 'cashBank');
  assert.equal(mobileGetModuleForSetting('defaultBankDetails'), 'cashBank');

  for (const key of ['storeName', 'invoicePrefix', 'printerPaperWidth', 'autoReminderEnabled', 'enableSerialTracking']) {
    assert.equal(isSettingAllowedForSubscription(key, baseState), true);
    assert.equal(mobileIsSettingAllowed(key, baseState), true);
  }
  for (const key of ['purchasePrefix', 'rojgarPrefix', 'expensePrefix', 'cashBankPrefix', 'journalPrefix', 'notePrefix', 'defaultBankDetails']) {
    assert.equal(isSettingAllowedForSubscription(key, baseState), false);
    assert.equal(mobileIsSettingAllowed(key, baseState), false);
  }
  for (const key of ['purchasePrefix', 'rojgarPrefix']) {
    assert.equal(isSettingAllowedForSubscription(key, stdState), true);
    assert.equal(mobileIsSettingAllowed(key, stdState), true);
  }
  for (const key of ['expensePrefix', 'cashBankPrefix', 'journalPrefix', 'notePrefix', 'defaultBankDetails']) {
    assert.equal(isSettingAllowedForSubscription(key, stdState), false);
    assert.equal(mobileIsSettingAllowed(key, stdState), false);
    assert.equal(isSettingAllowedForSubscription(key, entState), true);
    assert.equal(mobileIsSettingAllowed(key, entState), true);
  }

  const webSettingsSrc = fs.readFileSync(path.resolve('src/components/SettingsScreen.jsx'), 'utf8');
  const mobSettingsSrc = fs.readFileSync(path.resolve('mobile/src/screens/SettingsScreen.tsx'), 'utf8');
  for (const srcText of [webSettingsSrc, mobSettingsSrc]) {
    assert.match(srcText, /isSettingAllowedForSubscription/);
    assert.match(srcText, /SHOW_STORE_PLAN_PAGE/);
    assert.match(srcText, /Showing settings included in \{\{plan\}\}/);
    assert.match(srcText, /\{canUseCashBank &&|\{canUseCashBank \?/);
    assert.match(srcText, /visiblePlanPrefixes/);
    assert.match(srcText, /Single Store Admin account only \(no sub-users\)/);
  }

  // Verify web & mobile shells gate Plan & Billing UI via isSubscriptionUiVisibleForRole / SHOW_STORE_PLAN_PAGE
  for (const rel of [
    'src/components/AppLayout.jsx',
    'src/App.jsx',
    'mobile/src/components/AppLayout.tsx',
    'mobile/App.tsx'
  ]) {
    const srcText = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.match(srcText, /isSubscriptionUiVisibleForRole/, `${rel} must gate visibility by role`);
    assert.match(srcText, /SHOW_STORE_PLAN_PAGE/, `${rel} must respect SHOW_STORE_PLAN_PAGE`);
    assert.match(srcText, /'subscription'/, `${rel} must retain subscription route/tab`);
    if (rel.endsWith('App.jsx') || rel.endsWith('App.tsx')) {
      assert.match(srcText, /SubscriptionScreen/, `${rel} must retain SubscriptionScreen without deleting it`);
    }
  }
});

test('End-to-end subscription lifecycle: 15-day trial start, expiry lock (402), upgrade request, Base/Standard/Enterprise enforcement, and staff limits', async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'test-sub-secret-key';
  global.mongoose = { conn: mongoose, promise: Promise.resolve(mongoose) };

  const usersStore = [];
  const pendingStore = [];
  const settingsStore = [];
  const subscriptionsStore = [];
  const requestsStore = [];
  const productsStore = [];

  const makeQuery = (rows) => {
    const q = {
      sort() {
        return q;
      },
      limit() {
        return q;
      },
      lean() {
        return q;
      },
      select() {
        return q;
      },
      then(resolve, reject) {
        return Promise.resolve(rows).then(resolve, reject);
      }
    };
    return q;
  };

  const matchQuery = (doc, query = {}) => {
    if (!query || Object.keys(query).length === 0) return true;
    for (const [key, val] of Object.entries(query)) {
      if (key === '$or') {
        if (!val.some((clause) => matchQuery(doc, clause))) return false;
        continue;
      }
      if (val && typeof val === 'object' && !Array.isArray(val) && !(val instanceof mongoose.Types.ObjectId)) {
        if ('$in' in val) {
          if (!val.$in.map(String).includes(String(doc[key]))) return false;
          continue;
        }
        if ('$ne' in val) {
          if (String(doc[key]) === String(val.$ne)) return false;
          continue;
        }
      }
      if (String(doc[key] ?? '') !== String(val ?? '')) return false;
    }
    return true;
  };

  const wrapDoc = (store, raw) => ({
    ...raw,
    id: String(raw._id),
    async save() {
      const idx = store.findIndex((item) => String(item._id) === String(this._id));
      if (idx >= 0) store[idx] = { ...this };
      else store.push({ ...this });
      return this;
    },
    toJSON() {
      return { ...this, id: String(this._id) };
    }
  });

  const wrapUserDoc = (raw) => ({
    ...wrapDoc(usersStore, raw),
    async comparePassword(candidate) {
      return Boolean(this.password) && bcrypt.compare(candidate, this.password);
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
    mock.method(User, 'create', async (data) => {
      const inst = new User(data);
      return inst.save();
    }),
    mock.method(User.prototype, 'save', async function saveUserMock() {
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
      const idx = usersStore.findIndex((u) => String(u._id) === String(doc._id));
      if (idx >= 0) usersStore[idx] = doc;
      else usersStore.push(doc);
      this._id = doc._id;
      return wrapUserDoc(doc);
    }),
    mock.method(PendingRegistration, 'findById', async (id) => {
      const found = pendingStore.find((p) => String(p._id) === String(id));
      return found ? wrapDoc(pendingStore, found) : null;
    }),
    mock.method(PendingRegistration, 'findOne', async (q) => {
      const found = pendingStore.find((p) => matchQuery(p, q));
      return found ? wrapDoc(pendingStore, found) : null;
    }),
    mock.method(PendingRegistration, 'deleteOne', async (q) => {
      const idx = pendingStore.findIndex((p) => matchQuery(p, q));
      if (idx >= 0) pendingStore.splice(idx, 1);
      return { deletedCount: idx >= 0 ? 1 : 0 };
    }),
    mock.method(Settings, 'find', async (q) => settingsStore.filter((s) => matchQuery(s, q)).map((s) => wrapDoc(settingsStore, s))),
    mock.method(Settings, 'findOne', (q) => {
      const found = settingsStore.find((s) => matchQuery(s, q));
      const resolved = found ? wrapDoc(settingsStore, found) : null;
      return {
        lean: async () => (found ? { ...found, id: String(found._id) } : null),
        then: (res, rej) => Promise.resolve(resolved).then(res, rej)
      };
    }),
    mock.method(Settings, 'findOneAndUpdate', async (q, update) => {
      let idx = settingsStore.findIndex((s) => matchQuery(s, q));
      if (idx < 0) {
        const created = { _id: new mongoose.Types.ObjectId(), userId: q.userId, storeName: 'Test Store', ...update };
        settingsStore.push(created);
        return wrapDoc(settingsStore, created);
      }
      settingsStore[idx] = { ...settingsStore[idx], ...update };
      return wrapDoc(settingsStore, settingsStore[idx]);
    }),
    mock.method(Subscription, 'findOne', async (q) => {
      const found = subscriptionsStore.find((s) => matchQuery(s, q));
      return found ? wrapDoc(subscriptionsStore, found) : null;
    }),
    mock.method(Subscription, 'create', async (data) => {
      const doc = { ...data, _id: new mongoose.Types.ObjectId(), createdAt: new Date() };
      subscriptionsStore.push(doc);
      return wrapDoc(subscriptionsStore, doc);
    }),
    mock.method(SubscriptionRequest, 'find', async (q) =>
      requestsStore.filter((r) => matchQuery(r, q)).map((r) => wrapDoc(requestsStore, r))
    ),
    mock.method(SubscriptionRequest, 'findOne', async (q) => {
      const found = requestsStore.find((r) => matchQuery(r, q));
      return found ? wrapDoc(requestsStore, found) : null;
    }),
    mock.method(SubscriptionRequest, 'findById', async (id) => {
      const found = requestsStore.find((r) => String(r._id) === String(id));
      return found ? wrapDoc(requestsStore, found) : null;
    }),
    mock.method(SubscriptionRequest, 'create', async (data) => {
      const doc = { ...data, _id: new mongoose.Types.ObjectId(), createdAt: new Date() };
      requestsStore.push(doc);
      return wrapDoc(requestsStore, doc);
    }),
    mock.method(SubscriptionRequest, 'deleteOne', async (q) => {
      const idx = requestsStore.findIndex((r) => matchQuery(r, q));
      if (idx >= 0) requestsStore.splice(idx, 1);
      return { deletedCount: idx >= 0 ? 1 : 0 };
    }),
    mock.method(Product, 'find', (q) => makeQuery(productsStore.filter((p) => matchQuery(p, q)))),
    mock.method(Product, 'findOne', async () => null),
    mock.method(Product, 'create', async (data) => {
      const doc = { ...data, _id: new mongoose.Types.ObjectId(), id: String(new mongoose.Types.ObjectId()) };
      productsStore.push(doc);
      return doc;
    }),
    mock.method(Supplier, 'find', () => makeQuery([])),
    mock.method(Purchase, 'find', () => makeQuery([])),
    mock.method(LedgerAccount, 'find', () =>
      makeQuery([
        {
          _id: new mongoose.Types.ObjectId(),
          id: 'la1',
          code: '1010',
          name: 'Cash in Hand',
          accountType: 'ASSET',
          normalBalance: 'DEBIT',
          openingBalance: 0,
          toJSON() {
            return { ...this };
          }
        }
      ])
    ),
    mock.method(JournalEntry, 'find', () => makeQuery([])),
    mock.method(AccountNote, 'find', () => makeQuery([])),
    mock.method(FinancialAccount, 'find', () =>
      makeQuery([
        {
          _id: new mongoose.Types.ObjectId(),
          id: 'fa1',
          accountType: 'CASH',
          name: 'Main Cash Counter',
          openingBalance: 0,
          currentBalance: 0,
          isDefault: true,
          status: 'ACTIVE',
          toJSON() {
            return { ...this };
          }
        }
      ])
    ),
    mock.method(FinancialAccount, 'create', async (data) => wrapDoc([], { ...data, _id: new mongoose.Types.ObjectId() })),
    mock.method(FinancialAccount, 'updateOne', async () => ({ modifiedCount: 1 })),
    mock.method(CashBankTransaction, 'find', () => makeQuery([])),
    mock.method(DailyClosing, 'find', () => makeQuery([])),
    mock.method(Customer, 'find', () => makeQuery([])),
    mock.method(Customer, 'countDocuments', async () => 0),
    mock.method(Customer, 'aggregate', async () => []),
    mock.method(Invoice, 'find', () => makeQuery([])),
    mock.method(Invoice, 'countDocuments', async () => 0),
    mock.method(Invoice, 'aggregate', async () => []),
    mock.method(SellReturn, 'find', () => makeQuery([])),
    mock.method(PurchaseReturn, 'find', () => makeQuery([])),
    mock.method(PurchasePayment, 'find', () => makeQuery([])),
    mock.method(Expense, 'find', () => makeQuery([])),
    mock.method(KhataEntry, 'find', () => makeQuery([]))
  ];

  const superId = new mongoose.Types.ObjectId();
  usersStore.push({
    _id: superId,
    name: 'Super Admin',
    username: 'superadmin',
    email: 'super@dailybikri.in',
    password: await bcrypt.hash('password123', 10),
    role: 'superAdmin',
    isVerified: true,
    isActive: true,
    createdAt: new Date()
  });

  const pendingAdminId = new mongoose.Types.ObjectId();
  pendingStore.push({
    _id: pendingAdminId,
    name: 'Kirana Store Owner',
    username: 'kiranaowner',
    email: 'kirana@example.com',
    phone: '9876543210',
    passwordHash: await bcrypt.hash('pass1234', 10),
    requestedRole: 'admin',
    approvalStatus: 'pending',
    emailVerified: true,
    mobileVerified: false
  });

  const { default: app } = await import('../server/index.js');
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    // 1. Login as Super Admin
    const superLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'superadmin', password: 'password123' })
    });
    const superLoginData = await superLogin.json();
    assert.equal(superLogin.status, 200);
    assert.equal(superLoginData.subscription.isPlatformAdmin, true);
    const superToken = superLoginData.token;

    // 2. Super Admin approves pending Admin -> 15-day trial starts automatically
    const approveRes = await fetch(`${baseUrl}/api/users/pending-admins/${pendingAdminId}/approve`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${superToken}` }
    });
    const approveData = await approveRes.json();
    assert.equal(approveRes.status, 201);
    assert.equal(approveData.subscription.planTier, 'trial');
    assert.equal(approveData.subscription.isTrial, true);
    assert.equal(approveData.subscription.daysRemaining, 15);
    const storeUserId = approveData.user.id;

    // 3. Store Admin logs in and checks subscription + can create products & access trial modules
    const adminLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'kiranaowner', password: 'pass1234' })
    });
    const adminLoginData = await adminLogin.json();
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLoginData.subscription.planTier, 'trial');
    const adminToken = adminLoginData.token;

    const createProdOk = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ name: 'Sugar 1kg', barcode: '890123456001', sellingPrice: 48, stock: 50 })
    });
    assert.equal(createProdOk.status, 201);

    // 4. Store Admin submits upgrade request for Base Plan (3m = ₹999)
    const reqRes = await fetch(`${baseUrl}/api/subscription/requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ planTier: 'base', billingCycle: '3m', paymentReference: 'UPI-1001' })
    });
    const reqData = await reqRes.json();
    assert.equal(reqRes.status, 201);
    assert.equal(reqData.request.priceInr, 999);

    // Duplicate pending request blocked with 409
    const dupReqRes = await fetch(`${baseUrl}/api/subscription/requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ planTier: 'standard', billingCycle: '6m' })
    });
    assert.equal(dupReqRes.status, 409);

    // 5. Simulate trial expiry (Super Admin marks store expired) -> read works, writes return 402
    const expireRes = await fetch(`${baseUrl}/api/subscription/admin/stores/${storeUserId}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({ status: 'expired' })
    });
    assert.equal(expireRes.status, 200);

    const readWhileExpired = await fetch(`${baseUrl}/api/products`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(readWhileExpired.status, 200);

    const writeWhileExpired = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ name: 'Tea Pack', barcode: '890123456002', sellingPrice: 120, stock: 10 })
    });
    const writeExpiredData = await writeWhileExpired.json();
    assert.equal(writeWhileExpired.status, 402);
    assert.equal(writeExpiredData.code, 'SUBSCRIPTION_EXPIRED');

    // 6. Super Admin approves Base Plan (₹999 / 3m) -> Sales/Inventory/Khata unlocked,
    //    maxStaff=0 (no sub-users), Dashboard/Reports/Purchases/Accounting locked (403)
    const approveUpgradeRes = await fetch(
      `${baseUrl}/api/subscription/admin/requests/${reqData.request.id}/approve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
        body: JSON.stringify({})
      }
    );
    const approveUpgradeData = await approveUpgradeRes.json();
    assert.equal(approveUpgradeRes.status, 200);
    assert.equal(approveUpgradeData.subscription.planTier, 'base');
    assert.equal(approveUpgradeData.subscription.priceInr, 999);
    assert.equal(approveUpgradeData.subscription.maxStaff, 0);
    assert.equal(approveUpgradeData.subscription.canWrite, true);

    // Inventory & Khata work on Base Plan
    const baseInventoryOk = await fetch(`${baseUrl}/api/products`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(baseInventoryOk.status, 200);
    const baseKhataOk = await fetch(`${baseUrl}/api/customers`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(baseKhataOk.status, 200);

    // Purchases & Suppliers require Standard Plan; Reports, Dashboard & Enterprise ERP require Enterprise
    const basePurchaseBlocked = await fetch(`${baseUrl}/api/purchases`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const basePurchaseData = await basePurchaseBlocked.json();
    assert.equal(basePurchaseBlocked.status, 403);
    assert.equal(basePurchaseData.code, 'PLAN_UPGRADE_REQUIRED');
    assert.equal(basePurchaseData.requiredPlan, 'standard');

    const baseSuppliersBlocked = await fetch(`${baseUrl}/api/suppliers`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const baseSuppliersData = await baseSuppliersBlocked.json();
    assert.equal(baseSuppliersBlocked.status, 403);
    assert.equal(baseSuppliersData.requiredPlan, 'standard');

    const baseReportsBlocked = await fetch(`${baseUrl}/api/reports/gstr1`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const baseReportsData = await baseReportsBlocked.json();
    assert.equal(baseReportsBlocked.status, 403);
    assert.equal(baseReportsData.code, 'PLAN_UPGRADE_REQUIRED');
    assert.equal(baseReportsData.requiredPlan, 'enterprise');

    const baseStatsBlocked = await fetch(`${baseUrl}/api/dashboard/stats`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const baseStatsData = await baseStatsBlocked.json();
    assert.equal(baseStatsBlocked.status, 403);
    assert.equal(baseStatsData.code, 'PLAN_UPGRADE_REQUIRED');
    assert.equal(baseStatsData.requiredPlan, 'enterprise');

    // Sub-user creation completely blocked (maxStaff = 0) on Base Plan
    const firstStaffBlocked = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Blocked Staff',
        username: 'kirana_staff_blocked',
        password: 'password123',
        role: 'cashier'
      })
    });
    const firstStaffBlockedData = await firstStaffBlocked.json();
    assert.equal(firstStaffBlocked.status, 403);
    assert.equal(firstStaffBlockedData.code, 'STAFF_LIMIT_REACHED');

    // Settings API enforces active plan: Base allows coreBilling fields, blocks Standard/Enterprise prefixes
    const baseSettingsOk = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ storeName: 'Kirana Base Store', invoicePrefix: 'BIV' })
    });
    assert.equal(baseSettingsOk.status, 200);

    const basePurchasePrefixBlocked = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ purchasePrefix: 'PUR2' })
    });
    const basePurchasePrefixData = await basePurchasePrefixBlocked.json();
    assert.equal(basePurchasePrefixBlocked.status, 403);
    assert.equal(basePurchasePrefixData.code, 'PLAN_UPGRADE_REQUIRED');
    assert.equal(basePurchasePrefixData.requiredPlan, 'standard');

    const baseExpensePrefixBlocked = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ expensePrefix: 'EXP2' })
    });
    const baseExpensePrefixData = await baseExpensePrefixBlocked.json();
    assert.equal(baseExpensePrefixBlocked.status, 403);
    assert.equal(baseExpensePrefixData.requiredPlan, 'enterprise');

    // 7. Super Admin upgrades store to Standard Plan (6m = ₹2,599) ->
    //    Sales, Inventory, Khata, Barcode Print, Purchases, Suppliers & 1 sub-user unlocked;
    //    2nd sub-user blocked; Dashboard/Reports/Expenses/CashBank/Accounting locked for Enterprise
    const stdActivateRes = await fetch(`${baseUrl}/api/subscription/admin/stores/${storeUserId}/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({ planTier: 'standard', billingCycle: '6m' })
    });
    const stdData = await stdActivateRes.json();
    assert.equal(stdActivateRes.status, 200);
    assert.equal(stdData.subscription.priceInr, 2599);
    assert.equal(stdData.subscription.maxStaff, 1);

    const stdPurchaseOk = await fetch(`${baseUrl}/api/purchases`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(stdPurchaseOk.status, 200);

    const stdSuppliersOk = await fetch(`${baseUrl}/api/suppliers`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(stdSuppliersOk.status, 200);

    const stdAddStaffOk = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Standard Staff 1',
        username: 'kirana_staff_1',
        password: 'password123',
        role: 'cashier'
      })
    });
    assert.equal(stdAddStaffOk.status, 201);

    const stdSecondStaffBlocked = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Standard Staff 2',
        username: 'kirana_staff_2',
        password: 'password123',
        role: 'manager'
      })
    });
    const stdSecondStaffData = await stdSecondStaffBlocked.json();
    assert.equal(stdSecondStaffBlocked.status, 403);
    assert.equal(stdSecondStaffData.code, 'STAFF_LIMIT_REACHED');
    assert.equal(stdSecondStaffData.limit, 1);

    for (const entPath of ['/api/reports/gstr1', '/api/dashboard/stats', '/api/expenses', '/api/financial-accounts', '/api/chart-of-accounts']) {
      const blocked = await fetch(`${baseUrl}${entPath}`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      const blockedData = await blocked.json();
      assert.equal(blocked.status, 403, `Expected 403 on ${entPath} in Standard Plan`);
      assert.equal(blockedData.requiredPlan, 'enterprise');
    }

    // Standard Plan allows Purchase & Rojgar prefixes in Settings, blocks Enterprise prefixes
    const stdSettingsOk = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ purchasePrefix: 'SPUR', rojgarPrefix: 'SROJ' })
    });
    assert.equal(stdSettingsOk.status, 200);

    const stdExpenseSettingsBlocked = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ expensePrefix: 'SEXP' })
    });
    const stdExpenseSettingsData = await stdExpenseSettingsBlocked.json();
    assert.equal(stdExpenseSettingsBlocked.status, 403);
    assert.equal(stdExpenseSettingsData.requiredPlan, 'enterprise');

    // 8. Super Admin upgrades store to Enterprise Plan (12m = ₹5,999) -> Everything & unlimited staff unlocked
    const entActivateRes = await fetch(`${baseUrl}/api/subscription/admin/stores/${storeUserId}/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${superToken}` },
      body: JSON.stringify({ planTier: 'enterprise', billingCycle: '12m' })
    });
    const entData = await entActivateRes.json();
    assert.equal(entActivateRes.status, 200);
    assert.equal(entData.subscription.priceInr, 5999);
    assert.equal(entData.subscription.maxStaff, null);

    for (const entPath of ['/api/reports/gstr1', '/api/dashboard/stats', '/api/expenses', '/api/financial-accounts', '/api/chart-of-accounts']) {
      const ok = await fetch(`${baseUrl}${entPath}`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(ok.status, 200, `Expected 200 on ${entPath} in Enterprise Plan`);
    }

    const entSecondStaffOk = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Enterprise Staff 2',
        username: 'kirana_staff_2',
        password: 'password123',
        role: 'manager'
      })
    });
    assert.equal(entSecondStaffOk.status, 201);

    const entSettingsOk = await fetch(`${baseUrl}/api/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        expensePrefix: 'EEXP',
        cashBankPrefix: 'ECBT',
        journalPrefix: 'EJV',
        notePrefix: 'EACN'
      })
    });
    assert.equal(entSettingsOk.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    for (const m of mocks) m.mock.restore();
  }
});
