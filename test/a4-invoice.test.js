import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test, { mock } from 'node:test';
import mongoose from 'mongoose';

import {
  DEFAULT_INVOICE_TERMS,
  amountToIndianRupeesWords,
  buildA4InvoiceData,
  extractPanFromGstin,
  resolveDefaultBankAccount,
  resolveDefaultReceiptFormat
} from '../shared/a4InvoiceTemplate.js';
import User from '../server/models/User.js';
import Subscription from '../server/models/Subscription.js';
import Settings from '../server/models/Settings.js';
import FinancialAccount from '../server/models/FinancialAccount.js';
import CashBankTransaction from '../server/models/CashBankTransaction.js';
import DailyClosing from '../server/models/DailyClosing.js';
import Invoice from '../server/models/Invoice.js';
import SellReturn from '../server/models/SellReturn.js';
import PurchasePayment from '../server/models/PurchasePayment.js';
import PurchaseReturn from '../server/models/PurchaseReturn.js';
import Expense from '../server/models/Expense.js';
import KhataEntry from '../server/models/KhataEntry.js';

const require = createRequire(import.meta.url);
const root = process.cwd();

test('resolveDefaultReceiptFormat defaults POS to thermal and Add Sale / Quotations to A4', () => {
  assert.equal(resolveDefaultReceiptFormat({ source: 'pos' }), 'thermal');
  assert.equal(resolveDefaultReceiptFormat({ source: 'add_sale' }), 'a4');
  assert.equal(resolveDefaultReceiptFormat({ source: 'converted_quotation' }), 'a4');
  assert.equal(resolveDefaultReceiptFormat({ source: 'converted_draft' }), 'a4');
  assert.equal(resolveDefaultReceiptFormat({ documentTitle: 'Quotation Estimate' }), 'a4');
  assert.equal(resolveDefaultReceiptFormat({ source: 'add_sale', printFormat: 'thermal' }), 'thermal');
  assert.equal(resolveDefaultReceiptFormat({ source: 'pos', printFormat: 'a4' }), 'a4');
});

test('extractPanFromGstin derives 10-char PAN from valid Indian GSTIN', () => {
  assert.equal(extractPanFromGstin('24BJSPM4636A1Z9'), 'BJSPM4636A');
  assert.equal(extractPanFromGstin(' 24aajcb3896r1zt '), 'AAJCB3896R');
  assert.equal(extractPanFromGstin('invalid'), '');
});

test('amountToIndianRupeesWords converts Lakh/Thousand amounts accurately', () => {
  assert.equal(
    amountToIndianRupeesWords(110920),
    'One Lakh Ten Thousand Nine Hundred Twenty Rupees Only'
  );
  assert.equal(
    amountToIndianRupeesWords(16920),
    'Sixteen Thousand Nine Hundred Twenty Rupees Only'
  );
  assert.equal(amountToIndianRupeesWords(0), 'Zero Rupees Only');
});

test('buildA4InvoiceData reproduces sample GST B2B calculation and HSN summary accurately', () => {
  const sampleInvoice = {
    invoiceNumber: 'CSS-2026-27-126',
    source: 'add_sale',
    date: '2026-10-22T10:30:00.000Z',
    customer: {
      name: 'BORANA WEAVES LIMITED',
      address: 'PLOT NO. B-5/3, S/4, Sachin Udhyognagar, Surat, Gujarat',
      gstin: '24AAJCB3896R1ZT'
    },
    items: [
      {
        id: 'p1',
        name: 'HIKVISION ACCESS CONTROL DS-K1T341AM',
        description: 'WITH INSTALLATION AND CONFIGURATION',
        hsnCode: '85437099',
        unit: 'Pcs',
        quantity: 4,
        price: 23500,
        originalPrice: 23500,
        gstRate: 18,
        isTaxInclusive: false,
        taxAmount: 16920,
        total: 94000
      }
    ],
    subTotal: 94000,
    taxTotal: 16920,
    cgst: 8460,
    sgst: 8460,
    igst: 0,
    discount: 0,
    shippingCharges: 0,
    grandTotal: 110920,
    paidAmount: 110920,
    dueAmount: 0
  };

  const settings = {
    storeName: 'COMET SECURITY SOLUTIONS',
    address: '109, SAI SHARDHHA RAW HOUSE, PASODRA KAMREJ, Surat, Gujarat',
    phone: '09909920299',
    email: 'cometseco@gmail.com',
    website: 'http://www.cometseco.com',
    gstin: '24BJSPM4636A1Z9',
    upiVpa: 'comet@upi'
  };

  const accounts = [
    {
      accountType: 'BANK',
      status: 'ACTIVE',
      isDefault: true,
      name: 'IDBI Main',
      bankName: 'IDBI BANK',
      accountNumber: '1851102000002424',
      ifscCode: 'IBKL0001851'
    }
  ];

  const a4 = buildA4InvoiceData(sampleInvoice, settings, accounts);

  assert.equal(a4.documentTitle, 'TAX INVOICE');
  assert.equal(a4.seller.pan, 'BJSPM4636A');
  assert.equal(a4.buyer.pan, 'AAJCB3896R');
  assert.equal(a4.totalQtyDisplay, '4(Pcs)');
  assert.equal(a4.items.length, 1);
  assert.equal(a4.items[0].hsn, '85437099');
  assert.equal(a4.items[0].taxableAmount, 94000);
  assert.equal(a4.items[0].taxAmount, 16920);
  assert.equal(a4.items[0].total, 110920);
  assert.equal(a4.hsnRows.length, 1);
  assert.equal(a4.hsnRows[0].cgstRate, 9);
  assert.equal(a4.hsnRows[0].cgstAmount, 8460);
  assert.equal(a4.hsnRows[0].sgstRate, 9);
  assert.equal(a4.hsnRows[0].sgstAmount, 8460);
  assert.equal(a4.totals.basicAmount, 94000);
  assert.equal(a4.totals.netPayable, 110920);
  assert.equal(a4.bankDetail.bankName, 'IDBI BANK');
  assert.equal(a4.bankDetail.ifscCode, 'IBKL0001851');
  assert.deepEqual(a4.termsList, DEFAULT_INVOICE_TERMS);
  assert.equal(a4.upi.showQr, true);
});

test('buildA4InvoiceData handles tax-inclusive items, invoice discounts, and inter-state IGST cleanly', () => {
  const interInvoice = {
    invoiceNumber: 'INV-2050',
    source: 'add_sale',
    date: '2026-11-01T12:00:00Z',
    customer: { name: 'Pune Buyer', gstin: '27ABCDE1234F1Z2' },
    items: [
      {
        name: 'Router',
        hsnCode: '8517',
        unit: 'Nos',
        quantity: 2,
        originalPrice: 1180,
        price: 1180,
        gstRate: 18,
        isTaxInclusive: true,
        total: 2360
      }
    ],
    subTotal: 1800,
    taxTotal: 324,
    cgst: 0,
    sgst: 0,
    igst: 324,
    discount: 236, // 10% invoice discount on 2360
    shippingCharges: 50,
    grandTotal: 2174
  };

  const a4 = buildA4InvoiceData(interInvoice, { storeName: 'My Store', gstin: '24AAAAA0000A1Z5' });
  assert.equal(a4.totals.isInterState, true);
  assert.equal(a4.items[0].rate, 1000);
  assert.equal(a4.items[0].invDiscount, 200);
  assert.equal(a4.items[0].taxableAmount, 1800);
  assert.equal(a4.items[0].taxAmount, 324);
  assert.equal(a4.hsnRows[0].igstRate, 18);
  assert.equal(a4.hsnRows[0].igstAmount, 324);
  assert.equal(a4.totals.shippingCharges, 50);
  assert.equal(a4.totals.netPayable, 2174);
  assert.equal(resolveDefaultBankAccount([]), null);

  const blankStoreA4 = buildA4InvoiceData(interInvoice, {});
  assert.equal(blankStoreA4.seller.storeName, '');
  assert.equal(blankStoreA4.upi.upiId, '');
  assert.equal(blankStoreA4.upi.upiUrl, '');
  assert.equal(blankStoreA4.upi.showQr, false);
});

test('resolveDefaultBankAccount picks active default bank across Web & Mobile and handles fallbacks cleanly', () => {
  const tsPath = path.resolve(root, 'mobile/node_modules/typescript/lib/typescript.js');
  const ts = require(tsPath);
  const unitTrackingSource = fs.readFileSync(path.join(root, 'mobile/src/utils/unitTracking.ts'), 'utf8');
  const transpiledUnitTracking = ts.transpileModule(unitTrackingSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  }).outputText;
  const unitMod = { exports: {} };
  new Function('exports', 'module', transpiledUnitTracking)(unitMod.exports, unitMod);
  const customRequire = (id) => (id === './unitTracking' ? unitMod.exports : require(id));

  const mobileSource = fs.readFileSync(path.join(root, 'mobile/src/utils/a4InvoiceTemplate.ts'), 'utf8');
  const transpiled = ts.transpileModule(mobileSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
  }).outputText;
  const mod = { exports: {} };
  new Function('exports', 'module', 'require', transpiled)(mod.exports, mod, customRequire);
  const mobileResolveDefaultBankAccount = mod.exports.resolveDefaultBankAccount;

  const accounts = [
    { accountType: 'CASH', name: 'Main Cash', isDefault: true, status: 'ACTIVE' },
    { accountType: 'BANK', name: 'Old Inactive', bankName: 'AXIS BANK', accountNumber: '0001', ifscCode: 'UTIB0000001', isDefault: true, status: 'INACTIVE' },
    { accountType: 'BANK', name: 'Secondary Bank', bankName: 'SBI', accountNumber: '1111', ifscCode: 'SBIN0001111', branchName: 'Ring Road', isDefault: false, status: 'ACTIVE' },
    { accountType: 'BANK', name: 'Primary Bank', bankName: 'HDFC BANK', accountNumber: '2222', ifscCode: 'hdfc0002222', branchName: 'Varachha', isDefault: true, status: 'ACTIVE' }
  ];

  const resolved = resolveDefaultBankAccount(accounts);
  assert.deepEqual(resolved, {
    name: 'Primary Bank',
    bankName: 'HDFC BANK',
    accountNumber: '2222',
    ifscCode: 'HDFC0002222',
    branchName: 'Varachha'
  });
  assert.deepEqual(mobileResolveDefaultBankAccount(accounts), resolved);

  // When no active bank is marked default, falls back to first active bank with details
  const noDefault = [
    { accountType: 'BANK', name: 'Axis Branch Only', branchName: 'Adajan', isDefault: false, status: 'ACTIVE' },
    { accountType: 'BANK', name: 'ICICI Main', bankName: 'ICICI BANK', accountNumber: '3333', isDefault: false, status: 'ACTIVE' }
  ];
  const fallback = resolveDefaultBankAccount(noDefault);
  assert.deepEqual(fallback, {
    name: 'Axis Branch Only',
    bankName: 'Axis Branch Only',
    accountNumber: '',
    ifscCode: '',
    branchName: 'Adajan'
  });
  assert.deepEqual(mobileResolveDefaultBankAccount(noDefault), fallback);

  assert.equal(resolveDefaultBankAccount([]), null);
  assert.equal(mobileResolveDefaultBankAccount([]), null);
});

test('Thermal receipt honors Store Settings 58mm/80mm roll width on web and mobile', () => {
  const webReceipt = fs.readFileSync(path.join(root, 'src/components/ThermalReceipt.jsx'), 'utf8');
  const webSettings = fs.readFileSync(path.join(root, 'src/components/SettingsScreen.jsx'), 'utf8');
  const mobileHtml = fs.readFileSync(path.join(root, 'mobile/src/utils/receiptHtml.ts'), 'utf8');
  const mobileSettings = fs.readFileSync(path.join(root, 'mobile/src/screens/SettingsScreen.tsx'), 'utf8');

  assert.match(webReceipt, /resolveThermalPaperWidth/);
  assert.match(webReceipt, /settings\?\.printerPaperWidth/);
  assert.match(webReceipt, /const pdfWidth = paperWidthMm/);
  assert.match(webReceipt, /@page \{ size: \$\{paperWidthMm\}mm auto/);
  assert.match(webReceipt, /maxWidth: paperShellWidth/);
  assert.match(webReceipt, /scalePdfLayoutWidth/);
  assert.match(webSettings, /value: '58mm'/);
  assert.match(webSettings, /value: '80mm'/);

  assert.match(mobileHtml, /settings\?\.printerPaperWidth === '58mm' \? 58 : 80/);
  assert.match(mobileHtml, /@page \{ size: \$\{paperWidthMm\}mm auto/);
  assert.match(mobileSettings, /id: '58mm'/);
  assert.match(mobileSettings, /id: '80mm'/);
});

test('Web and Mobile A4 invoice modules, bank sync, and Bank Accounts default controls are wired', () => {
  const webA4 = fs.readFileSync(path.join(root, 'src/components/A4TaxInvoice.jsx'), 'utf8');
  const webReceipt = fs.readFileSync(path.join(root, 'src/components/ThermalReceipt.jsx'), 'utf8');
  const webApp = fs.readFileSync(path.join(root, 'src/App.jsx'), 'utf8');
  const webBank = fs.readFileSync(path.join(root, 'src/components/BankAccountsScreen.jsx'), 'utf8');
  const webSettings = fs.readFileSync(path.join(root, 'src/components/SettingsScreen.jsx'), 'utf8');
  const mobileA4 = fs.readFileSync(path.join(root, 'mobile/src/components/A4TaxInvoiceView.tsx'), 'utf8');
  const mobileHtml = fs.readFileSync(path.join(root, 'mobile/src/utils/receiptHtml.ts'), 'utf8');
  const mobileModal = fs.readFileSync(path.join(root, 'mobile/src/components/ThermalReceiptModal.tsx'), 'utf8');
  const mobileApp = fs.readFileSync(path.join(root, 'mobile/App.tsx'), 'utf8');
  const mobileBank = fs.readFileSync(path.join(root, 'mobile/src/screens/BankAccountsScreen.tsx'), 'utf8');
  const mobileSettings = fs.readFileSync(path.join(root, 'mobile/src/screens/SettingsScreen.tsx'), 'utf8');
  const serverIndex = fs.readFileSync(path.join(root, 'server/index.js'), 'utf8');

  assert.match(webA4, /id="a4-invoice-print"/);
  assert.match(webA4, /data\.bankDetail\.branchName/);
  assert.match(webReceipt, /size: A4 portrait/);
  assert.match(webReceipt, /resolveDefaultReceiptFormat/);
  assert.match(webApp, /\/api\/billing\/default-bank/);
  assert.match(webApp, /effectiveInvoiceFinancialAccounts/);
  assert.match(webBank, /handleSetDefault/);
  assert.match(webSettings, /A4 invoice bank details/);
  assert.doesNotMatch(webSettings, /label="Bank Name"/);

  assert.match(mobileA4, /data\.bankDetail\.branchName/);
  assert.match(mobileHtml, /export function buildA4InvoiceHtml/);
  assert.match(mobileHtml, /data\.bankDetail\.branchName/);
  assert.match(mobileModal, /A4TaxInvoiceView/);
  assert.match(mobileApp, /\/api\/billing\/default-bank/);
  assert.match(mobileApp, /effectiveInvoiceFinancialAccounts/);
  assert.match(mobileBank, /handleSetDefault/);
  assert.match(mobileBank, /Switch[\s\S]*form\.isDefault/);
  assert.match(mobileSettings, /A4 invoice bank details/);

  assert.match(serverIndex, /'pan',\s*'website'/);
  assert.match(serverIndex, /'invoiceTerms'/);
  assert.match(serverIndex, /app\.get\('\/api\/billing\/default-bank'/);
});

test('GET /api/billing/default-bank serves active default bank to all store roles without balance leaks and Bank CRUD keeps default synced', async (t) => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'test-a4-bank-secret-key';
  const prevConn = global.mongoose?.conn ?? null;
  global.mongoose = { conn: mongoose, promise: Promise.resolve(mongoose) };

  const adminId = new mongoose.Types.ObjectId();
  const cashierId = new mongoose.Types.ObjectId();
  const otherStoreId = new mongoose.Types.ObjectId();

  const usersStore = [
    {
      _id: adminId,
      name: 'Store Admin',
      username: 'a4_admin',
      password: 'hashed-test-password',
      role: 'admin',
      isActive: true,
      isVerified: true
    },
    {
      _id: cashierId,
      name: 'Store Cashier',
      username: 'a4_cashier',
      password: 'hashed-test-password',
      ownerId: adminId,
      role: 'cashier',
      isActive: true,
      isVerified: true
    }
  ];

  const accountsStore = [
    {
      _id: new mongoose.Types.ObjectId(),
      userId: adminId,
      accountType: 'CASH',
      name: 'Main Cash Counter',
      openingBalance: 5000,
      currentBalance: 5000,
      isDefault: true,
      status: 'ACTIVE',
      createdAt: new Date('2026-10-01T00:00:00Z')
    },
    {
      _id: new mongoose.Types.ObjectId(),
      userId: otherStoreId,
      accountType: 'BANK',
      name: 'Other Store Secret Bank',
      bankName: 'SECRET BANK',
      accountNumber: '999999999',
      ifscCode: 'SECR0000001',
      isDefault: true,
      status: 'ACTIVE',
      createdAt: new Date('2026-10-01T00:00:00Z')
    },
    {
      _id: new mongoose.Types.ObjectId(),
      userId: adminId,
      accountType: 'BANK',
      name: 'Secondary Bank',
      bankName: 'STATE BANK OF INDIA',
      accountNumber: '300011112222',
      ifscCode: 'SBIN0001234',
      branchName: 'Adajan',
      openingBalance: 15000,
      currentBalance: 15000,
      isDefault: false,
      status: 'ACTIVE',
      createdAt: new Date('2026-10-02T00:00:00Z')
    },
    {
      _id: new mongoose.Types.ObjectId(),
      userId: adminId,
      accountType: 'BANK',
      name: 'Primary Company Bank',
      bankName: 'IDBI BANK',
      accountNumber: '1851102000002424',
      ifscCode: 'IBKL0001851',
      branchName: 'Kamrej, Surat',
      openingBalance: 90000,
      currentBalance: 90000,
      isDefault: true,
      status: 'ACTIVE',
      createdAt: new Date('2026-10-03T00:00:00Z')
    }
  ];

  const matchQuery = (doc, query = {}) => {
    for (const [key, val] of Object.entries(query)) {
      if (val && typeof val === 'object' && !Array.isArray(val) && !(val instanceof mongoose.Types.ObjectId)) {
        if ('$ne' in val) {
          if (String(doc[key] ?? '') === String(val.$ne ?? '')) return false;
          continue;
        }
      }
      if (String(doc[key] ?? '') !== String(val ?? '')) return false;
    }
    return true;
  };

  const wrapAccount = (raw) => ({
    ...raw,
    id: String(raw._id),
    toJSON() {
      const { _id, ...rest } = this;
      return { ...rest, id: String(_id) };
    },
    async save() {
      const idx = accountsStore.findIndex((a) => String(a._id) === String(this._id));
      if (idx >= 0) accountsStore[idx] = { ...accountsStore[idx], ...this };
      return this;
    }
  });

  const makeFindQuery = (rows) => {
    let list = [...rows];
    const q = {
      sort(spec = {}) {
        list.sort((a, b) => {
          for (const [k, dir] of Object.entries(spec)) {
            const av = a[k] instanceof Date ? a[k].getTime() : Number(a[k] ?? 0);
            const bv = b[k] instanceof Date ? b[k].getTime() : Number(b[k] ?? 0);
            if (av !== bv) return dir < 0 ? bv - av : av - bv;
          }
          return 0;
        });
        return q;
      },
      lean() {
        return Promise.resolve(list.map((d) => ({ ...d, id: String(d._id) })));
      },
      then(resolve, reject) {
        return Promise.resolve(list.map(wrapAccount)).then(resolve, reject);
      }
    };
    return q;
  };

  const emptyQuery = () => makeFindQuery([]);

  const mocks = [
    mock.method(User, 'findById', async (id) => {
      const found = usersStore.find((u) => String(u._id) === String(id));
      return found
        ? { ...found, comparePassword: async () => true, save: async () => found }
        : null;
    }),
    mock.method(User, 'findOne', async (q) => {
      const found = usersStore.find((u) => matchQuery(u, q));
      return found
        ? { ...found, comparePassword: async () => true, save: async () => found }
        : null;
    }),
    mock.method(Subscription, 'findOne', async () => ({
      userId: adminId,
      planTier: 'enterprise',
      status: 'active',
      startsAt: new Date('2026-10-01T00:00:00Z'),
      endsAt: new Date('2027-10-01T00:00:00Z')
    })),
    mock.method(Settings, 'findOne', () => ({ lean: async () => ({ userId: adminId, upiVpa: 'store@upi' }) })),
    mock.method(FinancialAccount, 'find', (q) => makeFindQuery(accountsStore.filter((a) => matchQuery(a, q)))),
    mock.method(FinancialAccount, 'findOne', (q) => {
      let matches = accountsStore.filter((a) => matchQuery(a, q));
      const obj = {
        sort(spec = {}) {
          matches.sort((a, b) => {
            for (const [k, dir] of Object.entries(spec)) {
              const av = a[k] instanceof Date ? a[k].getTime() : Number(a[k] ?? 0);
              const bv = b[k] instanceof Date ? b[k].getTime() : Number(b[k] ?? 0);
              if (av !== bv) return dir < 0 ? bv - av : av - bv;
            }
            return 0;
          });
          return obj;
        },
        then(resolve, reject) {
          return Promise.resolve(matches[0] ? wrapAccount(matches[0]) : null).then(resolve, reject);
        }
      };
      return obj;
    }),
    mock.method(FinancialAccount, 'create', async (doc) => {
      const created = {
        _id: new mongoose.Types.ObjectId(),
        createdAt: new Date(),
        ...doc
      };
      accountsStore.push(created);
      return wrapAccount(created);
    }),
    mock.method(FinancialAccount, 'updateMany', async (q, update) => {
      const patch = update?.$set || update || {};
      accountsStore.forEach((acc, idx) => {
        if (matchQuery(acc, q)) {
          accountsStore[idx] = { ...acc, ...patch };
        }
      });
      return { modifiedCount: 1 };
    }),
    mock.method(FinancialAccount, 'updateOne', async (q, update) => {
      const patch = update?.$set || update || {};
      const idx = accountsStore.findIndex((acc) => matchQuery(acc, q));
      if (idx >= 0) accountsStore[idx] = { ...accountsStore[idx], ...patch };
      return { modifiedCount: idx >= 0 ? 1 : 0 };
    }),
    mock.method(FinancialAccount, 'findOneAndDelete', async (q) => {
      const idx = accountsStore.findIndex((acc) => matchQuery(acc, q));
      if (idx < 0) return null;
      const [removed] = accountsStore.splice(idx, 1);
      return wrapAccount(removed);
    }),
    mock.method(CashBankTransaction, 'find', emptyQuery),
    mock.method(Invoice, 'find', emptyQuery),
    mock.method(SellReturn, 'find', emptyQuery),
    mock.method(PurchasePayment, 'find', emptyQuery),
    mock.method(PurchaseReturn, 'find', emptyQuery),
    mock.method(Expense, 'find', emptyQuery),
    mock.method(KhataEntry, 'find', emptyQuery),
    mock.method(DailyClosing, 'find', emptyQuery)
  ];

  const { default: app } = await import('../server/index.js');
  const srv = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const baseUrl = `http://127.0.0.1:${srv.address().port}`;

    // Unauthenticated rejected
    const unauth = await fetch(`${baseUrl}/api/billing/default-bank`);
    assert.equal(unauth.status, 401);

    const loginRole = async (username) => {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: username, password: 'ok' })
      });
      const data = await res.json();
      assert.equal(res.status, 200);
      return data.token;
    };

    const cashierToken = await loginRole('a4_cashier');
    const adminToken = await loginRole('a4_admin');

    // Cashier can read default bank detail for A4 invoice printing, without balance exposure
    const cashierRes = await fetch(`${baseUrl}/api/billing/default-bank`, {
      headers: { Authorization: `Bearer ${cashierToken}` }
    });
    const cashierData = await cashierRes.json();
    assert.equal(cashierRes.status, 200);
    assert.deepEqual(cashierData.bankDetail, {
      name: 'Primary Company Bank',
      bankName: 'IDBI BANK',
      accountNumber: '1851102000002424',
      ifscCode: 'IBKL0001851',
      branchName: 'Kamrej, Surat'
    });
    assert.equal('openingBalance' in cashierData.bankDetail, false);
    assert.equal('currentBalance' in cashierData.bankDetail, false);

    // Deleting the default bank promotes the remaining active bank account automatically
    const primaryBankId = String(accountsStore.find((a) => a.name === 'Primary Company Bank')._id);
    const delRes = await fetch(`${baseUrl}/api/financial-accounts/${primaryBankId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(delRes.status, 200);

    const promotedRes = await fetch(`${baseUrl}/api/billing/default-bank`, {
      headers: { Authorization: `Bearer ${cashierToken}` }
    });
    const promotedData = await promotedRes.json();
    assert.equal(promotedRes.status, 200);
    assert.deepEqual(promotedData.bankDetail, {
      name: 'Secondary Bank',
      bankName: 'STATE BANK OF INDIA',
      accountNumber: '300011112222',
      ifscCode: 'SBIN0001234',
      branchName: 'Adajan'
    });
    assert.equal(accountsStore.find((a) => a.name === 'Secondary Bank').isDefault, true);

    // Creating a new BANK account with isDefault: true switches the default returned by /api/billing/default-bank
    const createRes = await fetch(`${baseUrl}/api/financial-accounts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        accountType: 'BANK',
        name: 'Kotak Main',
        bankName: 'KOTAK MAHINDRA BANK',
        accountNumber: '7788990011',
        ifscCode: 'kkbk0001234',
        branchName: 'Vesu',
        isDefault: true
      })
    });
    assert.equal(createRes.status, 201);
    const updatedRes = await fetch(`${baseUrl}/api/billing/default-bank`, {
      headers: { Authorization: `Bearer ${cashierToken}` }
    });
    const updatedData = await updatedRes.json();
    assert.equal(updatedRes.status, 200);
    assert.deepEqual(updatedData.bankDetail, {
      name: 'Kotak Main',
      bankName: 'KOTAK MAHINDRA BANK',
      accountNumber: '7788990011',
      ifscCode: 'KKBK0001234',
      branchName: 'Vesu'
    });
  } finally {
    await new Promise((resolve) => srv.close(resolve));
    mocks.forEach((m) => m.mock.restore());
    if (global.mongoose) {
      global.mongoose.conn = prevConn;
    }
  }
});
