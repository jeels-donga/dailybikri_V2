import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { mock } from 'node:test';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

import User from '../server/models/User.js';
import Settings from '../server/models/Settings.js';
import Subscription from '../server/models/Subscription.js';
import Supplier from '../server/models/Supplier.js';
import SupplierLedgerEntry from '../server/models/SupplierLedgerEntry.js';
import Purchase from '../server/models/Purchase.js';
import PurchasePayment from '../server/models/PurchasePayment.js';
import PurchaseReturn from '../server/models/PurchaseReturn.js';
import FinancialAccount from '../server/models/FinancialAccount.js';
import CashBankTransaction from '../server/models/CashBankTransaction.js';
import DailyClosing from '../server/models/DailyClosing.js';
import Invoice from '../server/models/Invoice.js';
import SellReturn from '../server/models/SellReturn.js';
import Expense from '../server/models/Expense.js';
import KhataEntry from '../server/models/KhataEntry.js';

function createStoreHelpers() {
  const matchScalar = (val, cond) => {
    if (cond && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof mongoose.Types.ObjectId)) {
      if ('$in' in cond) return cond.$in.some((item) => String(item) === String(val));
      if ('$gt' in cond) return Number(val) > Number(cond.$gt);
      if ('$gte' in cond) return Number(val) >= Number(cond.$gte);
      if ('$lt' in cond) return Number(val) < Number(cond.$lt);
      if ('$lte' in cond) return Number(val) <= Number(cond.$lte);
      if ('$ne' in cond) return String(val) !== String(cond.$ne);
      if ('$regex' in cond) {
        const re = new RegExp(cond.$regex, cond.$options || '');
        return re.test(String(val ?? ''));
      }
    }
    if (val instanceof Date || cond instanceof Date) {
      return new Date(val).getTime() === new Date(cond).getTime();
    }
    return String(val) === String(cond);
  };

  const getNested = (obj, dotted) =>
    dotted.split('.').reduce((acc, part) => (acc == null ? undefined : acc[part]), obj);

  const matchQuery = (doc, query = {}) => {
    for (const [k, v] of Object.entries(query || {})) {
      if (k === '$or') {
        if (!v.some((sub) => matchQuery(doc, sub))) return false;
        continue;
      }
      if (k === '$and') {
        if (!v.every((sub) => matchQuery(doc, sub))) return false;
        continue;
      }
      const val = k.includes('.') ? getNested(doc, k) : doc[k];
      if (!matchScalar(val, v)) return false;
    }
    return true;
  };

  const wrapDoc = (store, raw) => {
    const obj = {
      ...raw,
      id: String(raw._id),
      toJSON() {
        const copy = { ...this };
        copy.id = String(raw._id);
        delete copy._id;
        delete copy.__v;
        delete copy.toJSON;
        delete copy.save;
        return copy;
      },
      async save() {
        const idx = store.findIndex((item) => String(item._id) === String(raw._id));
        const saved = { ...this };
        delete saved.toJSON;
        delete saved.save;
        delete saved.id;
        saved._id = raw._id;
        saved.updatedAt = new Date();
        if (idx >= 0) store[idx] = saved;
        else store.push(saved);
        Object.assign(raw, saved);
        return this;
      }
    };
    return obj;
  };

  const makeQuery = (rows) => {
    let list = [...rows];
    const q = {
      sort(spec = {}) {
        const entries = Object.entries(spec);
        list.sort((a, b) => {
          for (const [field, dir] of entries) {
            const av = a[field] instanceof Date ? a[field].getTime() : new Date(a[field] || 0).getTime() || a[field];
            const bv = b[field] instanceof Date ? b[field].getTime() : new Date(b[field] || 0).getTime() || b[field];
            if (av !== bv) return (av > bv ? 1 : -1) * dir;
          }
          return 0;
        });
        return q;
      },
      limit(n) {
        list = list.slice(0, n);
        return q;
      },
      select() {
        return q;
      },
      lean() {
        return Promise.resolve(list.map((d) => ({ ...d, id: String(d._id) })));
      },
      then(resolve, reject) {
        return Promise.resolve(list).then(resolve, reject);
      }
    };
    return q;
  };

  return { matchQuery, wrapDoc, makeQuery };
}

test('Supplier payment edit & delete routes update bills, ledger entries, and supplier balances accurately', async () => {
  process.env.NODE_ENV = 'test';
  global.mongoose = { conn: mongoose, promise: Promise.resolve(mongoose) };

  const storeAId = new mongoose.Types.ObjectId();
  const storeBId = new mongoose.Types.ObjectId();
  const supAId = new mongoose.Types.ObjectId();
  const pur1Id = new mongoose.Types.ObjectId();
  const pur2Id = new mongoose.Types.ObjectId();

  const passHash = await bcrypt.hash('pass1234', 10);
  const usersStore = [
    {
      _id: storeAId,
      name: 'Store A',
      username: 'storea_suppay',
      email: 'a@suppay.test',
      password: passHash,
      role: 'admin',
      ownerId: null,
      isVerified: true,
      isActive: true
    },
    {
      _id: storeBId,
      name: 'Store B',
      username: 'storeb_suppay',
      email: 'b@suppay.test',
      password: passHash,
      role: 'admin',
      ownerId: null,
      isVerified: true,
      isActive: true
    }
  ];

  const settingsStore = [
    { _id: new mongoose.Types.ObjectId(), userId: storeAId, storeName: 'Store A' },
    { _id: new mongoose.Types.ObjectId(), userId: storeBId, storeName: 'Store B' }
  ];

  const subscriptionsStore = [
    {
      _id: new mongoose.Types.ObjectId(),
      userId: storeAId,
      planTier: 'enterprise',
      status: 'active',
      billingCycle: 'monthly',
      trialStartsAt: new Date(Date.now() - 86400000),
      trialEndsAt: new Date(Date.now() + 30 * 86400000),
      activePeriodStartsAt: new Date(),
      activePeriodEndsAt: new Date(Date.now() + 30 * 86400000)
    },
    {
      _id: new mongoose.Types.ObjectId(),
      userId: storeBId,
      planTier: 'enterprise',
      status: 'active',
      billingCycle: 'monthly',
      trialStartsAt: new Date(Date.now() - 86400000),
      trialEndsAt: new Date(Date.now() + 30 * 86400000),
      activePeriodStartsAt: new Date(),
      activePeriodEndsAt: new Date(Date.now() + 30 * 86400000)
    }
  ];

  const suppliersStore = [
    {
      _id: supAId,
      userId: storeAId,
      name: 'Mahavir Traders',
      phone: '9876543210',
      balance: 5000,
      lastTransactionDate: new Date('2026-11-01T10:00:00Z')
    }
  ];

  const purchasesStore = [
    {
      _id: pur1Id,
      userId: storeAId,
      purchaseNumber: 'PUR-00001',
      date: new Date('2026-11-01T10:00:00Z'),
      supplier: { id: String(supAId), name: 'Mahavir Traders', phone: '9876543210' },
      grandTotal: 3000,
      paidAmount: 0,
      dueAmount: 3000,
      returnedCreditApplied: 0,
      status: 'UNPAID',
      payments: [],
      createdAt: new Date('2026-11-01T10:00:00Z')
    },
    {
      _id: pur2Id,
      userId: storeAId,
      purchaseNumber: 'PUR-00002',
      date: new Date('2026-11-02T10:00:00Z'),
      supplier: { id: String(supAId), name: 'Mahavir Traders', phone: '9876543210' },
      grandTotal: 2000,
      paidAmount: 0,
      dueAmount: 2000,
      returnedCreditApplied: 0,
      status: 'UNPAID',
      payments: [],
      createdAt: new Date('2026-11-02T10:00:00Z')
    }
  ];

  const cashAId = new mongoose.Types.ObjectId();
  const hdfcAId = new mongoose.Types.ObjectId();
  const sbiAId = new mongoose.Types.ObjectId();
  const upiAId = new mongoose.Types.ObjectId();
  const financialAccountsStore = [
    {
      _id: cashAId,
      userId: storeAId,
      accountType: 'CASH',
      name: 'Main Cash Counter',
      openingBalance: 10000,
      currentBalance: 10000,
      isDefault: true,
      status: 'ACTIVE',
      createdAt: new Date('2026-10-01T00:00:00Z')
    },
    {
      _id: hdfcAId,
      userId: storeAId,
      accountType: 'BANK',
      name: 'HDFC Current',
      bankName: 'HDFC Bank',
      accountNumber: '11112222',
      openingBalance: 25000,
      currentBalance: 25000,
      isDefault: true,
      status: 'ACTIVE',
      createdAt: new Date('2026-10-01T00:00:00Z')
    },
    {
      _id: sbiAId,
      userId: storeAId,
      accountType: 'BANK',
      name: 'SBI Savings',
      bankName: 'State Bank',
      accountNumber: '33334444',
      openingBalance: 8000,
      currentBalance: 8000,
      isDefault: false,
      status: 'ACTIVE',
      createdAt: new Date('2026-10-01T00:00:00Z')
    },
    {
      _id: upiAId,
      userId: storeAId,
      accountType: 'UPI',
      name: 'PhonePe QR',
      upiId: 'store@ybl',
      openingBalance: 2000,
      currentBalance: 2000,
      isDefault: true,
      status: 'ACTIVE',
      createdAt: new Date('2026-10-01T00:00:00Z')
    }
  ];

  const ledgerStore = [
    {
      _id: new mongoose.Types.ObjectId(),
      userId: storeAId,
      supplierId: String(supAId),
      date: new Date('2026-11-01T10:00:00Z'),
      type: 'CREDIT',
      entryKind: 'PURCHASE',
      amount: 3000,
      referenceNumber: 'PUR-00001',
      purchaseId: String(pur1Id),
      note: 'Purchase Invoice PUR-00001',
      createdAt: new Date('2026-11-01T10:00:00Z')
    },
    {
      _id: new mongoose.Types.ObjectId(),
      userId: storeAId,
      supplierId: String(supAId),
      date: new Date('2026-11-02T10:00:00Z'),
      type: 'CREDIT',
      entryKind: 'PURCHASE',
      amount: 2000,
      referenceNumber: 'PUR-00002',
      purchaseId: String(pur2Id),
      note: 'Purchase Invoice PUR-00002',
      createdAt: new Date('2026-11-02T10:00:00Z')
    }
  ];

  const paymentsStore = [];
  const { matchQuery, wrapDoc, makeQuery } = createStoreHelpers();

  const wrapUserDoc = (raw) => ({
    ...wrapDoc(usersStore, raw),
    async comparePassword(candidate) {
      return Boolean(this.password) && bcrypt.compare(candidate, this.password);
    }
  });

  const mocks = [
    mock.method(User, 'findOne', async (q) => {
      const found = usersStore.find((u) => matchQuery(u, q));
      return found ? wrapUserDoc(found) : null;
    }),
    mock.method(User, 'findById', async (id) => {
      const found = usersStore.find((u) => String(u._id) === String(id));
      return found ? wrapUserDoc(found) : null;
    }),
    mock.method(Settings, 'findOne', (q) => {
      const found = settingsStore.find((s) => matchQuery(s, q));
      const doc = found ? wrapDoc(settingsStore, found) : null;
      return {
        lean: async () => (found ? { ...found, id: String(found._id) } : null),
        then: (resolve, reject) => Promise.resolve(doc).then(resolve, reject)
      };
    }),
    mock.method(Subscription, 'findOne', async (q) => {
      const found = subscriptionsStore.find((s) => matchQuery(s, q));
      return found ? wrapDoc(subscriptionsStore, found) : null;
    }),
    mock.method(Supplier, 'findOne', (q) => {
      const found = suppliersStore.find((s) => matchQuery(s, q));
      const doc = found ? wrapDoc(suppliersStore, found) : null;
      return {
        lean: async () => (found ? { ...found, id: String(found._id) } : null),
        then: (resolve, reject) => Promise.resolve(doc).then(resolve, reject)
      };
    }),
    mock.method(Supplier, 'findOneAndUpdate', async (q, update) => {
      const idx = suppliersStore.findIndex((s) => matchQuery(s, q));
      if (idx < 0) return null;
      suppliersStore[idx] = { ...suppliersStore[idx], ...(update?.$set || update), updatedAt: new Date() };
      return wrapDoc(suppliersStore, suppliersStore[idx]);
    }),
    mock.method(Purchase, 'find', (q) =>
      makeQuery(purchasesStore.filter((p) => matchQuery(p, q)).map((p) => wrapDoc(purchasesStore, p)))
    ),
    mock.method(Purchase, 'findOne', async (q) => {
      const found = purchasesStore.find((p) => matchQuery(p, q));
      return found ? wrapDoc(purchasesStore, found) : null;
    }),
    mock.method(Purchase, 'findById', async (id) => {
      const found = purchasesStore.find((p) => String(p._id) === String(id));
      return found ? wrapDoc(purchasesStore, found) : null;
    }),
    mock.method(Purchase, 'updateOne', async (q, update) => {
      const found = purchasesStore.find((p) => {
        if (q._id && String(p._id) !== String(q._id)) return false;
        if (q['payments.paymentNumber']) {
          return (p.payments || []).some((pm) => pm.paymentNumber === q['payments.paymentNumber']);
        }
        return true;
      });
      if (found && update?.$set?.['payments.$.paymentId']) {
        const target = (found.payments || []).find((pm) => pm.paymentNumber === q['payments.paymentNumber']);
        if (target) target.paymentId = update.$set['payments.$.paymentId'];
      }
      return { modifiedCount: found ? 1 : 0 };
    }),
    mock.method(PurchasePayment, 'find', (q) =>
      makeQuery(paymentsStore.filter((p) => matchQuery(p, q)).map((p) => wrapDoc(paymentsStore, p)))
    ),
    mock.method(PurchasePayment, 'countDocuments', async (q) =>
      paymentsStore.filter((p) => matchQuery(p, q)).length
    ),
    mock.method(PurchasePayment, 'findOne', (q) => {
      const found = paymentsStore.find((p) => matchQuery(p, q));
      const query = {
        sort() {
          return query;
        },
        select() {
          return query;
        },
        then(resolve, reject) {
          return Promise.resolve(found ? wrapDoc(paymentsStore, found) : null).then(resolve, reject);
        }
      };
      return query;
    }),
    mock.method(PurchasePayment, 'create', async (data) => {
      const doc = { ...data, _id: new mongoose.Types.ObjectId(), createdAt: new Date(), updatedAt: new Date() };
      paymentsStore.push(doc);
      return wrapDoc(paymentsStore, doc);
    }),
    mock.method(PurchasePayment, 'deleteOne', async (q) => {
      const idx = paymentsStore.findIndex((p) => matchQuery(p, q));
      if (idx >= 0) paymentsStore.splice(idx, 1);
      return { deletedCount: idx >= 0 ? 1 : 0 };
    }),
    mock.method(SupplierLedgerEntry, 'find', (q) =>
      makeQuery(ledgerStore.filter((e) => matchQuery(e, q)).map((e) => wrapDoc(ledgerStore, e)))
    ),
    mock.method(SupplierLedgerEntry, 'findOne', async (q) => {
      const found = ledgerStore.find((e) => matchQuery(e, q));
      return found ? wrapDoc(ledgerStore, found) : null;
    }),
    mock.method(SupplierLedgerEntry, 'create', async (data) => {
      const doc = { ...data, _id: new mongoose.Types.ObjectId(), createdAt: new Date(), updatedAt: new Date() };
      ledgerStore.push(doc);
      return wrapDoc(ledgerStore, doc);
    }),
    mock.method(SupplierLedgerEntry, 'deleteOne', async (q) => {
      const idx = ledgerStore.findIndex((e) => matchQuery(e, q));
      if (idx >= 0) ledgerStore.splice(idx, 1);
      return { deletedCount: idx >= 0 ? 1 : 0 };
    }),
    mock.method(SupplierLedgerEntry, 'deleteMany', async (q) => {
      let count = 0;
      for (let i = ledgerStore.length - 1; i >= 0; i--) {
        if (matchQuery(ledgerStore[i], q)) {
          ledgerStore.splice(i, 1);
          count += 1;
        }
      }
      return { deletedCount: count };
    }),
    mock.method(PurchaseReturn, 'find', () => makeQuery([])),
    mock.method(FinancialAccount, 'find', (q) =>
      makeQuery(financialAccountsStore.filter((a) => matchQuery(a, q)).map((a) => wrapDoc(financialAccountsStore, a)))
    ),
    mock.method(FinancialAccount, 'create', async (data) => {
      const doc = { ...data, _id: new mongoose.Types.ObjectId(), createdAt: new Date(), updatedAt: new Date() };
      financialAccountsStore.push(doc);
      return wrapDoc(financialAccountsStore, doc);
    }),
    mock.method(FinancialAccount, 'updateOne', async (q, update) => {
      const patch = update?.$set || update || {};
      const found = financialAccountsStore.find((a) => matchQuery(a, q));
      if (found) Object.assign(found, patch);
      return { modifiedCount: found ? 1 : 0 };
    }),
    mock.method(CashBankTransaction, 'find', () => makeQuery([])),
    mock.method(DailyClosing, 'find', () => makeQuery([])),
    mock.method(Invoice, 'find', () => makeQuery([])),
    mock.method(SellReturn, 'find', () => makeQuery([])),
    mock.method(Expense, 'find', () => makeQuery([])),
    mock.method(KhataEntry, 'find', () => makeQuery([]))
  ];

  const { default: app } = await import('../server/index.js');
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const login = async (username) => {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password: 'pass1234' })
      });
      const data = await res.json();
      assert.equal(res.status, 200);
      return data.token;
    };

    const tokenA = await login('storea_suppay');
    const tokenB = await login('storeb_suppay');

    // 1. Record FIFO payment of 3500 -> covers PUR-00001 (3000) + PUR-00002 (500)
    const createRes = await fetch(`${baseUrl}/api/purchase-payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        supplierId: String(supAId),
        amount: 3500,
        method: 'Cash',
        date: '2026-11-05',
        note: 'First installment'
      })
    });
    const created = await createRes.json();
    assert.equal(createRes.status, 201);
    const paymentId = created.payment.id;
    const paymentNumber = created.payment.paymentNumber;
    assert.equal(created.supplier.balance, 1500);
    assert.equal(purchasesStore[0].dueAmount, 0);
    assert.equal(purchasesStore[0].status, 'COMPLETED');
    assert.equal(purchasesStore[1].paidAmount, 500);
    assert.equal(purchasesStore[1].dueAmount, 1500);
    assert.equal(purchasesStore[1].status, 'PAID_PARTIAL');

    // 2. Edit payment via PUT /api/purchase-payments/:id -> increase to 4500, change method to UPI & add UTR
    const editRes = await fetch(`${baseUrl}/api/purchase-payments/${paymentId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        supplierId: String(supAId),
        amount: 4500,
        method: 'UPI',
        utr: 'UTR-SUP-99',
        date: '2026-11-06',
        note: 'Updated UPI settlement'
      })
    });
    const edited = await editRes.json();
    assert.equal(editRes.status, 200);
    assert.equal(edited.payment.paymentNumber, paymentNumber);
    assert.equal(edited.payment.amount, 4500);
    assert.equal(edited.payment.method, 'UPI');
    assert.equal(edited.payment.utr, 'UTR-SUP-99');
    assert.equal(edited.supplier.balance, 500);
    assert.equal(purchasesStore[0].paidAmount, 3000);
    assert.equal(purchasesStore[1].paidAmount, 1500);
    assert.equal(purchasesStore[1].dueAmount, 500);
    const syncedPayEntry = ledgerStore.find((e) => e.entryKind === 'PAYMENT' && e.referenceNumber === paymentNumber);
    assert.ok(syncedPayEntry);
    assert.equal(syncedPayEntry.amount, 4500);
    assert.equal(syncedPayEntry.paymentMethod, 'UPI');

    // 3. Cross-store IDOR guard on PUT /api/purchase-payments/:id
    const idorEdit = await fetch(`${baseUrl}/api/purchase-payments/${paymentId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({ amount: 100 })
    });
    assert.equal(idorEdit.status, 404);

    // 4. Edit the PAYMENT entry via Supplier Ledger route (PUT /api/suppliers/:supplierId/ledger/:entryId)
    const ledgerEditRes = await fetch(`${baseUrl}/api/suppliers/${supAId}/ledger/${syncedPayEntry._id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        amount: 2000,
        method: 'Bank Transfer',
        utr: 'NEFT-22',
        date: '2026-11-07',
        note: 'Reduced to 2000 via ledger'
      })
    });
    const ledgerEdited = await ledgerEditRes.json();
    assert.equal(ledgerEditRes.status, 200);
    assert.equal(ledgerEdited.supplier.balance, 3000);
    assert.equal(paymentsStore[0].amount, 2000);
    assert.equal(paymentsStore[0].method, 'Bank Transfer');
    assert.equal(paymentsStore[0].accountId, String(hdfcAId));
    assert.equal(paymentsStore[0].accountName, 'HDFC Current');
    assert.equal(financialAccountsStore.find((a) => String(a._id) === String(hdfcAId)).currentBalance, 23000);
    assert.equal(financialAccountsStore.find((a) => String(a._id) === String(cashAId)).currentBalance, 10000);

    // 4b. Edit payment to use non-default bank SBI explicitly -> HDFC restores, SBI deducts
    const sbiEditRes = await fetch(`${baseUrl}/api/purchase-payments/${paymentId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        supplierId: String(supAId),
        amount: 2000,
        method: 'Bank Transfer',
        paymentAccountId: String(sbiAId),
        utr: 'NEFT-22',
        date: '2026-11-07',
        note: 'Paid via SBI'
      })
    });
    assert.equal(sbiEditRes.status, 200);
    assert.equal(paymentsStore[0].accountId, String(sbiAId));
    assert.equal(paymentsStore[0].accountName, 'SBI Savings');
    assert.equal(financialAccountsStore.find((a) => String(a._id) === String(hdfcAId)).currentBalance, 25000);
    assert.equal(financialAccountsStore.find((a) => String(a._id) === String(sbiAId)).currentBalance, 6000);
    assert.equal(purchasesStore[0].paidAmount, 2000);
    assert.equal(purchasesStore[0].dueAmount, 1000);
    assert.equal(purchasesStore[0].status, 'PAID_PARTIAL');
    assert.equal(purchasesStore[1].paidAmount, 0);
    assert.equal(purchasesStore[1].dueAmount, 2000);
    assert.equal(purchasesStore[1].status, 'UNPAID');

    // 5. Attempting to edit or delete a PURCHASE entry directly from ledger returns 400
    const purchaseLedgerEntry = ledgerStore.find((e) => e.entryKind === 'PURCHASE');
    const badPurEdit = await fetch(`${baseUrl}/api/suppliers/${supAId}/ledger/${purchaseLedgerEntry._id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ amount: 999 })
    });
    assert.equal(badPurEdit.status, 400);

    // 6. Add a manual CREDIT adjustment, edit it, then delete it
    const adjCreateRes = await fetch(`${baseUrl}/api/suppliers/${supAId}/credit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ amount: 400, date: '2026-11-08', note: 'Freight charge' })
    });
    const adjCreated = await adjCreateRes.json();
    assert.equal(adjCreateRes.status, 201);
    assert.equal(adjCreated.supplier.balance, 3400);

    const adjEditRes = await fetch(`${baseUrl}/api/suppliers/${supAId}/ledger/${adjCreated.entry.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ amount: 650, date: '2026-11-08', note: 'Freight + loading' })
    });
    const adjEdited = await adjEditRes.json();
    assert.equal(adjEditRes.status, 200);
    assert.equal(adjEdited.supplier.balance, 3650);

    const adjDelRes = await fetch(`${baseUrl}/api/suppliers/${supAId}/ledger/${adjCreated.entry.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    const adjDeleted = await adjDelRes.json();
    assert.equal(adjDelRes.status, 200);
    assert.equal(adjDeleted.supplier.balance, 3000);

    // 7. Delete the PAYMENT entry via Supplier Ledger route -> reverses PurchasePayment, restores PUR-00001, updates balance
    const latestPayEntry = ledgerStore.find((e) => e.entryKind === 'PAYMENT' && e.referenceNumber === paymentNumber);
    const ledgerPayDelRes = await fetch(`${baseUrl}/api/suppliers/${supAId}/ledger/${latestPayEntry._id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    const ledgerPayDelData = await ledgerPayDelRes.json();
    assert.equal(ledgerPayDelRes.status, 200);
    assert.equal(ledgerPayDelData.supplier.balance, 5000);
    assert.equal(paymentsStore.length, 0);
    assert.equal(purchasesStore[0].paidAmount, 0);
    assert.equal(purchasesStore[0].dueAmount, 3000);
    assert.equal(purchasesStore[0].status, 'UNPAID');
    assert.equal(ledgerStore.filter((e) => e.entryKind === 'PAYMENT').length, 0);

    // 8. Create another payment and delete via DELETE /api/purchase-payments/:id
    const secondPayRes = await fetch(`${baseUrl}/api/purchase-payments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ supplierId: String(supAId), amount: 1200, method: 'Cash', date: '2026-11-09' })
    });
    const secondPayData = await secondPayRes.json();
    assert.equal(secondPayRes.status, 201);
    assert.equal(secondPayData.supplier.balance, 3800);

    const delPayRes = await fetch(`${baseUrl}/api/purchase-payments/${secondPayData.payment.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    const delPayData = await delPayRes.json();
    assert.equal(delPayRes.status, 200);
    assert.equal(delPayData.supplier.balance, 5000);
    assert.equal(paymentsStore.length, 0);
    assert.equal(purchasesStore[0].dueAmount, 3000);
    assert.equal(financialAccountsStore.find((a) => String(a._id) === String(cashAId)).currentBalance, 10000);
    assert.equal(financialAccountsStore.find((a) => String(a._id) === String(sbiAId)).currentBalance, 8000);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    for (const m of mocks) m.mock.restore();
  }
});

test('Web and Mobile Supplier Payment & Supplier Ledger screens wire Edit and Delete actions', () => {
  for (const rel of [
    'src/components/SupplierPaymentHistoryScreen.jsx',
    'src/components/PurchasePaymentScreen.jsx',
    'mobile/src/screens/SupplierPaymentHistoryScreen.tsx',
    'mobile/src/screens/PurchasePaymentScreen.tsx'
  ]) {
    const content = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.match(content, /\/api\/purchase-payments\//, `${rel} must call /api/purchase-payments/:id`);
    assert.match(content, /method:\s*'PUT'/, `${rel} must support PUT edit payment`);
    assert.match(content, /method:\s*'DELETE'/, `${rel} must support DELETE reverse payment`);
  }

  for (const rel of [
    'src/components/SupplierLedgerScreen.jsx',
    'mobile/src/screens/SupplierLedgerScreen.tsx'
  ]) {
    const content = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.match(content, /\/ledger\//, `${rel} must call /api/suppliers/:id/ledger/:entryId`);
    assert.match(content, /method:\s*'PUT'/, `${rel} must support PUT edit ledger/payment entry`);
    assert.match(content, /method:\s*'DELETE'/, `${rel} must support DELETE ledger/payment entry`);
    assert.match(content, /entryKind === 'PAYMENT'/, `${rel} must enable actions on PAYMENT entries`);
  }
});
