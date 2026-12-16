import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  computeSupplierLedgerStatement,
  computeSupplierOutstandingSummary,
  computeSupplierPaymentHistory,
  computeSupplierPurchaseHistory
} from '../shared/supplierAutomation.js';

import {
  computeSupplierLedgerStatement as mobileComputeSupplierLedgerStatement,
  computeSupplierOutstandingSummary as mobileComputeSupplierOutstandingSummary,
  computeSupplierPaymentHistory as mobileComputeSupplierPaymentHistory,
  computeSupplierPurchaseHistory as mobileComputeSupplierPurchaseHistory
} from '../mobile/src/utils/supplierAutomation.ts';

import {
  VALID_ROUTES,
  getRequestedRouteFromLocation,
  resolveAllowedTab,
  resolvePostLoginRoute
} from '../src/utils/authRouting.js';
import { isTabAllowedForRole } from '../src/utils/roles.js';
import { isTabAllowedForRole as mobileIsTabAllowedForRole } from '../mobile/src/utils/roles.ts';
import { resolveSyncDomainsForTab } from '../src/utils/liveSync.js';

const SUPPLIER_TABS = [
  'suppliers',
  'supplier-ledger',
  'supplier-outstanding',
  'supplier-payments',
  'supplier-purchases'
];

test('computeSupplierLedgerStatement calculates running balance, date window opening, and matches mobile', () => {
  const entries = [
    { id: 'e1', date: '2026-10-01T10:00:00Z', type: 'CREDIT', entryKind: 'OPENING', amount: 5000, note: 'Opening Balance' },
    { id: 'e2', date: '2026-11-05T10:00:00Z', type: 'CREDIT', entryKind: 'PURCHASE', amount: 10000, note: 'PUR-001' },
    { id: 'e3', date: '2026-11-10T10:00:00Z', type: 'DEBIT', entryKind: 'PAYMENT', amount: 4000, note: 'PPAY-001' },
    { id: 'e4', date: '2026-11-12T10:00:00Z', type: 'DEBIT', entryKind: 'RETURN', amount: 1500, note: 'PRET-001' },
    { id: 'e5', date: '2026-11-15T10:00:00Z', type: 'DEBIT', entryKind: 'ADJUSTMENT', amount: 500, note: 'Rebate' }
  ];
  const now = new Date('2026-11-20T12:00:00Z');

  const fullWeb = computeSupplierLedgerStatement({ entries, range: 'all', now });
  const fullMob = mobileComputeSupplierLedgerStatement({ entries, range: 'all', now });
  assert.deepEqual(fullWeb, fullMob);
  assert.equal(fullWeb.summary.openingBalanceBeforeRange, 0);
  assert.equal(fullWeb.summary.totalCreditPayable, 15000);
  assert.equal(fullWeb.summary.totalDebitSettled, 6000);
  assert.equal(fullWeb.summary.closingBalance, 9000);
  assert.equal(fullWeb.rows[0].runningBalance, 9000);
  assert.equal(fullWeb.rows[fullWeb.rows.length - 1].runningBalance, 5000);

  const monthWeb = computeSupplierLedgerStatement({ entries, range: 'this_month', now });
  const monthMob = mobileComputeSupplierLedgerStatement({ entries, range: 'this_month', now });
  assert.deepEqual(monthWeb, monthMob);
  assert.equal(monthWeb.summary.openingBalanceBeforeRange, 5000);
  assert.equal(monthWeb.summary.totalCreditPayable, 10000);
  assert.equal(monthWeb.summary.totalDebitSettled, 6000);
  assert.equal(monthWeb.summary.closingBalance, 9000);
  assert.equal(monthWeb.summary.entryCount, 4);

  const payOnly = computeSupplierLedgerStatement({ entries, range: 'all', entryKindFilter: 'PAYMENT', now });
  assert.equal(payOnly.rows.length, 1);
  assert.equal(payOnly.rows[0].runningBalance, 11000);
  assert.equal(payOnly.summary.closingBalance, 9000);
});

test('computeSupplierOutstandingSummary computes aging buckets, credit alerts & matches mobile', () => {
  const now = new Date('2026-11-20T12:00:00Z');
  const suppliers = [
    {
      id: 'sup1',
      name: 'Alpha Wholesalers',
      phone: '9876543210',
      gstin: '24AAAAA0000A1Z5',
      paymentTerms: 'Net 7',
      creditLimit: 10000,
      balance: 14000
    },
    {
      id: 'sup2',
      name: 'Beta Traders',
      phone: '9123456789',
      creditLimit: 50000,
      balance: 0
    }
  ];
  const purchases = [
    {
      id: 'p1',
      purchaseNumber: 'PUR-101',
      date: '2026-10-01T10:00:00Z', // Due Oct 8 -> 43 days overdue
      paymentTerm: 'Net 7',
      status: 'UNPAID',
      grandTotal: 10000,
      paidAmount: 0,
      dueAmount: 10000,
      supplier: { id: 'sup1', name: 'Alpha Wholesalers', phone: '9876543210' }
    },
    {
      id: 'p2',
      purchaseNumber: 'PUR-102',
      date: '2026-11-18T10:00:00Z', // Due Nov 25 -> Current
      paymentTerm: 'Net 7',
      status: 'PAID_PARTIAL',
      grandTotal: 6000,
      paidAmount: 2000,
      dueAmount: 4000,
      supplier: { id: 'sup1', name: 'Alpha Wholesalers', phone: '9876543210' }
    },
    {
      id: 'p3',
      purchaseNumber: 'PUR-103',
      date: '2026-11-05T10:00:00Z',
      status: 'DRAFT',
      grandTotal: 8000,
      paidAmount: 0,
      dueAmount: 8000,
      supplier: { id: 'sup2', name: 'Beta Traders' }
    }
  ];

  const web = computeSupplierOutstandingSummary({ suppliers, purchases, now });
  const mob = mobileComputeSupplierOutstandingSummary({ suppliers, purchases, now });
  assert.deepEqual(web, mob);

  assert.equal(web.summary.totalPayableOutstanding, 14000);
  assert.equal(web.summary.totalOverdueAmount, 10000);
  assert.equal(web.summary.overCreditLimitCount, 1);
  assert.equal(web.summary.totalSuppliersWithDue, 1);

  const alpha = web.dueRows[0];
  assert.equal(alpha.id, 'sup1');
  assert.equal(alpha.isOverCreditLimit, true);
  assert.equal(alpha.creditUtilizationPct, 140);
  assert.equal(alpha.buckets.d30Plus, 10000);
  assert.equal(alpha.buckets.current, 4000);
  assert.equal(alpha.openBills.length, 2);
});

test('computeSupplierPaymentHistory & computeSupplierPurchaseHistory filter accurately & match mobile', () => {
  const now = new Date('2026-11-20T12:00:00Z');
  const suppliers = [
    { id: 'sup1', name: 'Alpha Wholesalers', phone: '9876543210', balance: 5000 },
    { id: 'sup2', name: 'Beta Traders', phone: '9988776655', balance: 0 }
  ];
  const payments = [
    { id: 'pm1', paymentNumber: 'PPAY-01', date: '2026-11-10', supplierId: 'sup1', supplierName: 'Alpha Wholesalers', method: 'UPI', utr: 'UTR123', amount: 3000 },
    { id: 'pm2', paymentNumber: 'PPAY-02', date: '2026-11-12', supplierId: 'sup1', supplierName: 'Alpha Wholesalers', method: 'Cash', amount: 2000 },
    { id: 'pm3', paymentNumber: 'PPAY-03', date: '2026-11-14', supplierId: 'sup2', supplierName: 'Beta Traders', method: 'Bank Transfer', amount: 5000 }
  ];

  const payWeb = computeSupplierPaymentHistory({ payments, suppliers, supplierId: 'sup1', now });
  const payMob = mobileComputeSupplierPaymentHistory({ payments, suppliers, supplierId: 'sup1', now });
  assert.deepEqual(payWeb, payMob);
  assert.equal(payWeb.summary.totalCount, 2);
  assert.equal(payWeb.summary.totalAmount, 5000);
  assert.equal(payWeb.summary.upiAmount, 3000);
  assert.equal(payWeb.summary.cashAmount, 2000);

  const purchases = [
    {
      id: 'b1',
      purchaseNumber: 'PUR-01',
      date: '2026-11-08',
      status: 'PAID_PARTIAL',
      grandTotal: 11200,
      paidAmount: 5000,
      dueAmount: 6200,
      taxTotal: 1200,
      supplier: { id: 'sup1', name: 'Alpha Wholesalers' },
      items: [{ name: 'Rice Bag', quantity: 10, total: 11200 }]
    },
    {
      id: 'b2',
      purchaseNumber: 'PUR-02',
      date: '2026-11-09',
      status: 'DRAFT',
      grandTotal: 4000,
      paidAmount: 0,
      dueAmount: 4000,
      taxTotal: 0,
      supplier: { id: 'sup1', name: 'Alpha Wholesalers' },
      items: [{ name: 'Wheat Bag', quantity: 5, total: 4000 }]
    }
  ];
  const purchaseReturns = [
    {
      id: 'r1',
      returnNumber: 'PRET-01',
      date: '2026-11-15',
      grandTotal: 1200,
      supplier: { id: 'sup1', name: 'Alpha Wholesalers' },
      items: [{ name: 'Rice Bag', quantity: 1, total: 1200 }]
    }
  ];

  const histWeb = computeSupplierPurchaseHistory({ purchases, purchaseReturns, suppliers, supplierId: 'sup1', now });
  const histMob = mobileComputeSupplierPurchaseHistory({ purchases, purchaseReturns, suppliers, supplierId: 'sup1', now });
  assert.deepEqual(histWeb, histMob);
  assert.equal(histWeb.summary.billCount, 1);
  assert.equal(histWeb.summary.draftCount, 1);
  assert.equal(histWeb.summary.returnCount, 1);
  assert.equal(histWeb.summary.grossAmount, 11200);
  assert.equal(histWeb.summary.returnsAmount, 1200);
  assert.equal(histWeb.summary.netAmount, 10000);
  assert.equal(histWeb.summary.dueAmount, 6200);
  assert.equal(histWeb.summary.inputTaxTotal, 1200);
  assert.equal(histWeb.summary.totalUnits, 10);
});

test('supplier routes, role permissions, liveSync & Supplier MySQL schema are aligned', () => {
  for (const tab of SUPPLIER_TABS) {
    assert.equal(VALID_ROUTES.includes(tab), true, `VALID_ROUTES missing ${tab}`);
    assert.equal(getRequestedRouteFromLocation(`/${tab}`, ''), tab);
    assert.equal(resolvePostLoginRoute(tab, 'admin'), tab);
    assert.equal(resolveAllowedTab(tab, 'manager'), tab);
    assert.equal(resolveAllowedTab(tab, 'cashier') !== tab, true);

    for (const role of ['superAdmin', 'admin', 'manager', 'accountant']) {
      assert.equal(isTabAllowedForRole(tab, role), true, `Web role ${role} missing ${tab}`);
      assert.equal(mobileIsTabAllowedForRole(tab, role), true, `Mobile role ${role} missing ${tab}`);
    }
    assert.equal(isTabAllowedForRole(tab, 'cashier'), false);
    assert.equal(mobileIsTabAllowedForRole(tab, 'cashier'), false);

    const domains = resolveSyncDomainsForTab(tab);
    assert.equal(domains.includes('suppliers'), true, `liveSync ${tab} missing suppliers`);
    assert.equal(domains.includes('purchases'), true, `liveSync ${tab} missing purchases`);
  }

  const sql = fs.readFileSync(path.resolve('server-mysql/migrations/001_initial_schema.sql'), 'utf8');
  const suppliersSql = sql.match(/CREATE TABLE IF NOT EXISTS suppliers \(([\s\S]*?)\) ENGINE=InnoDB/i)?.[1] || '';
  for (const col of [
    'contact_person',
    'alt_phone',
    'pan',
    'city',
    'state',
    'pincode',
    'payment_terms',
    'credit_limit',
    'bank_name',
    'account_number',
    'ifsc_code',
    'upi_id',
    'status',
    'opening_balance',
    'balance'
  ]) {
    assert.match(suppliersSql, new RegExp(`\\b${col}\\b`), `suppliers table missing ${col}`);
  }
});

test('Web and Mobile SupplierDirectoryScreen quick-navigation handlers avoid undefined helpers and preserve sync', () => {
  const webAppSrc = fs.readFileSync(path.resolve('src/App.jsx'), 'utf8');
  const mobileAppSrc = fs.readFileSync(path.resolve('mobile/App.tsx'), 'utf8');

  assert.equal(/\bgetSafeTabForRole\b/.test(webAppSrc), false, 'src/App.jsx must not call undefined getSafeTabForRole');
  assert.match(webAppSrc, /const handleOpenSupplierTab\s*=\s*\(tab,\s*supplierObj\)\s*=>\s*\{[\s\S]*?resolveAllowedTab\(tab,\s*currentUser\?\.role\)[\s\S]*?navigateToTab\(validTab\)/);
  assert.match(webAppSrc, /onOpenLedger=\{\(sup\)\s*=>\s*handleOpenSupplierTab\('supplier-ledger',\s*sup\)\}/);
  assert.match(webAppSrc, /onOpenOutstanding=\{\(sup\)\s*=>\s*handleOpenSupplierTab\('supplier-outstanding',\s*sup\)\}/);
  assert.match(webAppSrc, /onOpenPayments=\{\(sup\)\s*=>\s*handleOpenSupplierTab\('supplier-payments',\s*sup\)\}/);
  assert.match(webAppSrc, /onOpenPurchases=\{\(sup\)\s*=>\s*handleOpenSupplierTab\('supplier-purchases',\s*sup\)\}/);

  assert.match(mobileAppSrc, /const handleOpenSupplierTab\s*=\s*\([\s\S]*?setSupplierTarget\(supplierObj \|\| null\);[\s\S]*?handleSelectTab\(tab\);/);
  assert.match(mobileAppSrc, /onOpenLedger=\{\(sup\)\s*=>\s*handleOpenSupplierTab\('supplier-ledger',\s*sup\)\}/);
  assert.match(mobileAppSrc, /onOpenOutstanding=\{\(sup\)\s*=>\s*handleOpenSupplierTab\('supplier-outstanding',\s*sup\)\}/);
  assert.match(mobileAppSrc, /onOpenPayments=\{\(sup\)\s*=>\s*handleOpenSupplierTab\('supplier-payments',\s*sup\)\}/);
  assert.match(mobileAppSrc, /onOpenPurchases=\{\(sup\)\s*=>\s*handleOpenSupplierTab\('supplier-purchases',\s*sup\)\}/);
  assert.match(mobileAppSrc, /useEffect\(\(\)\s*=>\s*\{[\s\S]*?resolveSyncDomainsForTab\(activeTab\)[\s\S]*?\},\s*\[activeTab,\s*authUser\?\.id/);
});
