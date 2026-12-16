import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  buildUnifiedCashBankLedger,
  computeCashBankAccountBalances,
  computeDailyClosingSummary,
  computeDenominationTotal,
  mapModeToBookChannel
} from '../shared/cashBankAutomation.js';

import {
  buildUnifiedCashBankLedger as mobileBuildUnifiedCashBankLedger,
  computeCashBankAccountBalances as mobileComputeCashBankAccountBalances,
  computeDailyClosingSummary as mobileComputeDailyClosingSummary,
  computeDenominationTotal as mobileComputeDenominationTotal,
  mapModeToBookChannel as mobileMapModeToBookChannel
} from '../mobile/src/utils/cashBankAutomation.ts';

import {
  VALID_ROUTES,
  getRequestedRouteFromLocation,
  resolveAllowedTab,
  resolvePostLoginRoute
} from '../src/utils/authRouting.js';
import { isTabAllowedForRole } from '../src/utils/roles.js';
import { isTabAllowedForRole as mobileIsTabAllowedForRole } from '../mobile/src/utils/roles.ts';
import {
  ALL_SYNC_DOMAINS,
  resolveSyncDomainsForScope,
  resolveSyncDomainsForTab
} from '../src/utils/liveSync.js';

const CASH_BANK_TABS = [
  'cash-transactions',
  'bank-accounts',
  'upi-accounts',
  'bank-transfers',
  'cash-bank-book',
  'daily-closing'
];

test('buildUnifiedCashBankLedger & computeCashBankAccountBalances track Cash/Bank/UPI & match mobile', () => {
  const now = new Date('2026-11-20T12:00:00Z');
  const accounts = [
    { id: 'acc_cash', accountType: 'CASH', name: 'Main Cash', openingBalance: 5000, isDefault: true, status: 'ACTIVE', createdAt: '2026-11-01T00:00:00Z' },
    { id: 'acc_bank', accountType: 'BANK', name: 'HDFC Current', openingBalance: 20000, isDefault: true, status: 'ACTIVE', createdAt: '2026-11-01T00:00:00Z' },
    { id: 'acc_upi', accountType: 'UPI', name: 'PhonePe QR', openingBalance: 1000, isDefault: true, status: 'ACTIVE', createdAt: '2026-11-01T00:00:00Z' }
  ];

  const cashBankTxns = [
    { id: 'tx1', entryNumber: 'CBT-1001', txnType: 'CASH_IN', direction: 'IN', date: '2026-11-18T10:00:00Z', amount: 1000, accountId: 'acc_cash', paymentMode: 'Cash', category: 'Counter Float' },
    { id: 'tx2', entryNumber: 'CBT-1002', txnType: 'CASH_OUT', direction: 'OUT', date: '2026-11-18T11:00:00Z', amount: 500, accountId: 'acc_cash', paymentMode: 'Cash', category: 'Owner Drawings' },
    { id: 'tx3', entryNumber: 'CBT-1003', txnType: 'BANK_DEPOSIT', direction: 'TRANSFER', date: '2026-11-19T10:00:00Z', amount: 3000, accountId: 'acc_cash', targetAccountId: 'acc_bank' },
    { id: 'tx4', entryNumber: 'CBT-1004', txnType: 'BANK_WITHDRAWAL', direction: 'TRANSFER', date: '2026-11-20T09:00:00Z', amount: 2000, accountId: 'acc_bank', targetAccountId: 'acc_cash' },
    { id: 'tx5', entryNumber: 'CBT-1005', txnType: 'UPI_SETTLEMENT', direction: 'TRANSFER', date: '2026-11-20T09:30:00Z', amount: 2000, accountId: 'acc_upi', targetAccountId: 'acc_bank' }
  ];

  const invoices = [
    {
      id: 'inv1',
      invoiceNumber: 'INV-101',
      status: 'FINAL',
      date: '2026-11-20T10:00:00Z',
      grandTotal: 4300,
      payments: [
        { method: 'Cash', amount: 2000, date: '2026-11-20T10:00:00Z' },
        { method: 'UPI', amount: 1500, date: '2026-11-20T10:00:00Z' },
        { method: 'Udhaar', amount: 800, date: '2026-11-20T10:00:00Z' }
      ],
      customer: { name: 'Ramesh' }
    }
  ];

  const sellReturns = [
    { id: 'sr1', returnNumber: 'RET-1', date: '2026-11-20T11:00:00Z', refundMode: 'Cash', grandTotal: 500, customer: { name: 'Ramesh' } }
  ];

  const purchasePayments = [
    { id: 'pp1', paymentNumber: 'PPAY-1', date: '2026-11-20T11:30:00Z', method: 'Bank Transfer', amount: 4000, supplierName: 'Alpha Traders' }
  ];

  const expenses = [
    { id: 'ex1', expenseNumber: 'EXP-1', title: 'Tea', date: '2026-11-20T12:00:00Z', paymentMode: 'Cash', paymentStatus: 'PAID', paidAmount: 300, totalAmount: 300 },
    { id: 'ex2', expenseNumber: 'EXP-2', title: 'Unpaid Bill', date: '2026-11-20T12:30:00Z', paymentMode: 'Cash', paymentStatus: 'PENDING', paidAmount: 0, totalAmount: 900 }
  ];

  const webLedger = buildUnifiedCashBankLedger({
    accounts, cashBankTxns, invoices, sellReturns, purchasePayments, expenses, now
  });
  const mobLedger = mobileBuildUnifiedCashBankLedger({
    accounts, cashBankTxns, invoices, sellReturns, purchasePayments, expenses, now
  });
  assert.deepEqual(webLedger, mobLedger);

  const webBal = computeCashBankAccountBalances({ accounts, chronological: webLedger.allChronological });
  const mobBal = mobileComputeCashBankAccountBalances({ accounts, chronological: mobLedger.allChronological });
  assert.deepEqual(webBal, mobBal);

  // Cash: 5000 + 1000 - 500 - 3000 + 2000 + 2000 - 500 - 300 = 5700
  // Bank: 20000 + 3000 - 2000 + 2000 - 4000 = 19000
  // UPI: 1000 - 2000 + 1500 = 500
  assert.equal(webBal.summary.cashInHand, 5700);
  assert.equal(webBal.summary.bankBalance, 19000);
  assert.equal(webBal.summary.upiBalance, 500);
  assert.equal(webBal.summary.totalLiquidity, 25200);

  const cashBookWeb = buildUnifiedCashBankLedger({
    accounts, cashBankTxns, invoices, sellReturns, purchasePayments, expenses, bookType: 'CASH', now
  });
  const cashBookMob = mobileBuildUnifiedCashBankLedger({
    accounts, cashBankTxns, invoices, sellReturns, purchasePayments, expenses, bookType: 'CASH', now
  });
  assert.deepEqual(cashBookWeb, cashBookMob);
  assert.equal(cashBookWeb.summary.closingBalance, 5700);

  assert.equal(mapModeToBookChannel('Udhaar'), null);
  assert.equal(mobileMapModeToBookChannel('UPI'), 'UPI');
});

test('computeDailyClosingSummary & denomination counter compute variance accurately & match mobile', () => {
  const denom = { n500: 10, n200: 3, n100: 1 };
  assert.equal(computeDenominationTotal(denom), 5700);
  assert.equal(mobileComputeDenominationTotal(denom), 5700);

  const chronological = [
    { id: '1', source: 'OPENING', channel: 'CASH', direction: 'IN', amount: 1000, date: '2026-11-01T00:00:00Z' },
    { id: '2', source: 'SALE', channel: 'CASH', direction: 'IN', amount: 2500, date: '2026-11-20T10:00:00Z' },
    { id: '3', source: 'EXPENSE', channel: 'CASH', direction: 'OUT', amount: 400, date: '2026-11-20T14:00:00Z' },
    { id: '4', source: 'SALE', channel: 'BANK', direction: 'IN', amount: 5000, date: '2026-11-20T15:00:00Z' }
  ];
  const dailyClosings = [
    { id: 'dc1', dateKey: '2026-11-20', countedCash: 3050, status: 'CLOSED' }
  ];

  const webDay = computeDailyClosingSummary({ chronological, dailyClosings, targetDateKey: '2026-11-20' });
  const mobDay = mobileComputeDailyClosingSummary({ chronological, dailyClosings, targetDateKey: '2026-11-20' });
  assert.deepEqual(webDay, mobDay);

  assert.equal(webDay.openingCash, 1000);
  assert.equal(webDay.cashInTotal, 2500);
  assert.equal(webDay.cashOutTotal, 400);
  assert.equal(webDay.expectedClosingCash, 3100);
  assert.equal(webDay.countedCash, 3050);
  assert.equal(webDay.cashVariance, -50);
  assert.equal(webDay.closingBankTotal, 5000);
  assert.equal(webDay.totalClosingLiquidity, 8100);
});

test('cash & bank routes, roles, liveSync & MySQL schema are aligned across web and mobile', () => {
  for (const tab of CASH_BANK_TABS) {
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
    assert.equal(domains.includes('financialAccounts'), true, `liveSync ${tab} missing financialAccounts`);
    assert.equal(domains.includes('cashBankTxns'), true, `liveSync ${tab} missing cashBankTxns`);
  }

  assert.equal(ALL_SYNC_DOMAINS.includes('financialAccounts'), true);
  assert.equal(ALL_SYNC_DOMAINS.includes('cashBankTxns'), true);
  assert.equal(ALL_SYNC_DOMAINS.includes('dailyClosings'), true);
  assert.equal(resolveSyncDomainsForScope('cashBank').includes('financialAccounts'), true);

  const sql = fs.readFileSync(path.resolve('server-mysql/migrations/001_initial_schema.sql'), 'utf8');
  const tableDef = (name) => sql.match(new RegExp(`CREATE TABLE IF NOT EXISTS ${name} \\(([\\s\\S]*?)\\) ENGINE=InnoDB`, 'i'))?.[1] || '';

  const accountsSql = tableDef('financial_accounts');
  for (const col of ['account_type', 'name', 'bank_name', 'account_number', 'ifsc_code', 'upi_id', 'opening_balance', 'current_balance']) {
    assert.match(accountsSql, new RegExp(`\\b${col}\\b`), `financial_accounts missing ${col}`);
  }
  const txSql = tableDef('cash_bank_transactions');
  for (const col of ['entry_number', 'txn_type', 'direction', 'amount', 'account_id', 'target_account_id']) {
    assert.match(txSql, new RegExp(`\\b${col}\\b`), `cash_bank_transactions missing ${col}`);
  }
  const closingSql = tableDef('daily_closings');
  for (const col of ['date_key', 'opening_cash', 'expected_closing_cash', 'counted_cash', 'cash_variance', 'total_closing_liquidity']) {
    assert.match(closingSql, new RegExp(`\\b${col}\\b`), `daily_closings missing ${col}`);
  }
  const settingsSql = tableDef('settings');
  assert.match(settingsSql, /\bcash_bank_prefix\b/);
  assert.match(settingsSql, /\bcash_bank_counter\b/);
});
