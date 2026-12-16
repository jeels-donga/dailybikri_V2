import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  ACCOUNT_TYPES,
  DEFAULT_CHART_OF_ACCOUNTS,
  computeAccountNoteTotals,
  buildAccountingLedger,
  computeGeneralLedger,
  computeTrialBalance,
  computeProfitAndLoss,
  computeBalanceSheet
} from '../shared/accountingAutomation.js';

import {
  ACCOUNT_TYPES as MOBILE_ACCOUNT_TYPES,
  DEFAULT_CHART_OF_ACCOUNTS as MOBILE_DEFAULT_CHART_OF_ACCOUNTS,
  computeAccountNoteTotals as mobileComputeAccountNoteTotals,
  buildAccountingLedger as mobileBuildAccountingLedger,
  computeGeneralLedger as mobileComputeGeneralLedger,
  computeTrialBalance as mobileComputeTrialBalance,
  computeProfitAndLoss as mobileComputeProfitAndLoss,
  computeBalanceSheet as mobileComputeBalanceSheet
} from '../mobile/src/utils/accountingAutomation.ts';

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

const ACCOUNTING_TABS = [
  'chart-of-accounts',
  'journal-entries',
  'general-ledger',
  'trial-balance',
  'profit-and-loss',
  'balance-sheet',
  'debit-credit-notes'
];

test('Accounting Engine produces balanced double-entry vouchers, Trial Balance (Dr = Cr), P&L, Balance Sheet (A = L + E) with exact Web/Mobile parity', () => {
  const now = new Date('2026-11-25T12:00:00Z');
  const accounts = DEFAULT_CHART_OF_ACCOUNTS.map((a) => ({
    ...a,
    id: `acc_${a.code}`,
    openingBalance: a.code === '3010' ? 50000 : a.code === '1010' ? 50000 : 0,
    createdAt: '2026-11-01T00:00:00Z'
  }));

  const financialAccounts = [
    { id: 'fa_bank', accountType: 'BANK', name: 'SBI Current', openingBalance: 25000, createdAt: '2026-11-02T00:00:00Z' }
  ];

  const journalEntries = [
    {
      id: 'je1',
      entryNumber: 'JV-1001',
      date: '2026-11-10T10:00:00Z',
      narration: 'Purchase display counter racks by Bank',
      status: 'POSTED',
      lines: [
        { accountCode: '1500', accountName: 'Store Fixtures & Equipment', debit: 12000, credit: 0 },
        { accountCode: '1020', accountName: 'Bank Accounts', debit: 0, credit: 12000 }
      ]
    },
    {
      id: 'je_void',
      entryNumber: 'JV-1002',
      date: '2026-11-11T10:00:00Z',
      narration: 'Voided duplicate entry',
      status: 'VOID',
      lines: [
        { accountCode: '5030', debit: 9999, credit: 0 },
        { accountCode: '1010', debit: 0, credit: 9999 }
      ]
    }
  ];

  const purchases = [
    {
      id: 'pur1',
      purchaseNumber: 'PUR-1001',
      status: 'COMPLETED',
      date: '2026-11-05T10:00:00Z',
      taxTotal: 1800,
      shippingCharges: 200,
      grandTotal: 12000,
      supplier: { name: 'Alpha Wholesale' }
    }
  ];

  const purchasePayments = [
    {
      id: 'pp1',
      paymentNumber: 'PPAY-1001',
      date: '2026-11-06T10:00:00Z',
      method: 'Bank Transfer',
      amount: 7000,
      supplierName: 'Alpha Wholesale'
    }
  ];

  const purchaseReturns = [
    {
      id: 'pret1',
      returnNumber: 'PRET-1001',
      date: '2026-11-07T10:00:00Z',
      refundMode: 'Adjust Payable',
      taxTotal: 180,
      grandTotal: 1180,
      supplier: { name: 'Alpha Wholesale' }
    }
  ];

  const invoices = [
    {
      id: 'inv1',
      invoiceNumber: 'INV-1001',
      status: 'FINAL',
      date: '2026-11-15T12:00:00Z',
      taxTotal: 1800,
      shippingCharges: 100,
      grandTotal: 11900,
      payments: [
        { method: 'Cash', amount: 6000 },
        { method: 'UPI', amount: 2900 },
        { method: 'Udhaar', amount: 3000 }
      ],
      customer: { name: 'Priya Sharma' }
    }
  ];

  const sellReturns = [
    {
      id: 'sr1',
      returnNumber: 'SRET-1001',
      date: '2026-11-16T12:00:00Z',
      refundMode: 'Cash',
      taxTotal: 90,
      grandTotal: 590,
      customer: { name: 'Priya Sharma' }
    }
  ];

  const expenses = [
    {
      id: 'exp1',
      expenseNumber: 'EXP-1001',
      title: 'Shop Rent',
      date: '2026-11-18T10:00:00Z',
      paymentMode: 'Bank',
      paymentStatus: 'PAID',
      gstAmount: 0,
      paidAmount: 4000,
      totalAmount: 4000
    },
    {
      id: 'exp2',
      expenseNumber: 'EXP-1002',
      title: 'Electricity Bill Accrued',
      date: '2026-11-19T10:00:00Z',
      paymentMode: 'Cash',
      paymentStatus: 'PENDING',
      gstAmount: 0,
      paidAmount: 0,
      totalAmount: 800
    }
  ];

  const cashBankTxns = [
    {
      id: 'cbt1',
      entryNumber: 'CBT-1001',
      txnType: 'BANK_DEPOSIT',
      date: '2026-11-20T09:00:00Z',
      amount: 5000,
      accountName: 'Main Cash',
      targetAccountName: 'SBI Current'
    }
  ];

  const accountNotes = [
    {
      id: 'note1',
      noteNumber: 'DN-1001',
      noteType: 'DEBIT_NOTE',
      partyType: 'SUPPLIER',
      partyName: 'Alpha Wholesale',
      date: '2026-11-21T10:00:00Z',
      subTotal: 500,
      gstRate: 18,
      taxAmount: 90,
      totalAmount: 590,
      reason: 'Rate / Price Difference',
      status: 'ACTIVE'
    },
    {
      id: 'note2',
      noteNumber: 'CN-1002',
      noteType: 'CREDIT_NOTE',
      partyType: 'CUSTOMER',
      partyName: 'Priya Sharma',
      date: '2026-11-22T10:00:00Z',
      subTotal: 400,
      gstRate: 18,
      taxAmount: 72,
      totalAmount: 472,
      reason: 'Trade Discount / Scheme Rebate',
      status: 'ACTIVE'
    },
    {
      id: 'note_cancelled',
      noteNumber: 'CN-9999',
      noteType: 'CREDIT_NOTE',
      partyType: 'CUSTOMER',
      partyName: 'Cancelled',
      date: '2026-11-22T10:00:00Z',
      subTotal: 1000,
      gstRate: 0,
      taxAmount: 0,
      totalAmount: 1000,
      status: 'CANCELLED'
    }
  ];

  const input = {
    accounts,
    journalEntries,
    accountNotes,
    financialAccounts,
    cashBankTxns,
    invoices,
    sellReturns,
    purchases,
    purchaseReturns,
    purchasePayments,
    expenses
  };

  const webBuilt = buildAccountingLedger(input);
  const mobBuilt = mobileBuildAccountingLedger(input);

  assert.equal(webBuilt.vouchers.length, mobBuilt.vouchers.length);
  // Void JV & Cancelled Note must be excluded
  assert.equal(webBuilt.vouchers.some((v) => v.voucherNumber === 'JV-1002'), false);
  assert.equal(webBuilt.vouchers.some((v) => v.voucherNumber === 'CN-9999'), false);

  for (const v of webBuilt.vouchers) {
    assert.ok(Math.abs(v.totalDebit - v.totalCredit) <= 0.01, `Unbalanced voucher ${v.voucherNumber}`);
  }

  // Trial Balance Check
  const webTb = computeTrialBalance({ ...webBuilt, range: 'all', now });
  const mobTb = mobileComputeTrialBalance({ ...mobBuilt, range: 'all', now });
  assert.equal(webTb.summary.isBalanced, true);
  assert.equal(webTb.summary.difference, 0);
  assert.equal(webTb.summary.grandTotalDebit, webTb.summary.grandTotalCredit);
  assert.deepEqual(webTb.summary, mobTb.summary);

  // General Ledger Check (Cash 1010 = OB 50000 + Sale 6000 - SRet 590 - Deposit 5000 = 50410 Dr)
  const webGlCash = computeGeneralLedger({ ...webBuilt, accountCode: '1010', range: 'all', now });
  const mobGlCash = mobileComputeGeneralLedger({ ...mobBuilt, accountCode: '1010', range: 'all', now });
  assert.equal(webGlCash.summary.closingBalance, 50410);
  assert.equal(webGlCash.summary.balanceSide, 'Dr');
  assert.deepEqual(webGlCash.summary, mobGlCash.summary);

  // Profit & Loss Check (Net Sales = 10000 - (500 + 400) = 9100; Other Income = 100;
  // Direct Cost = Net Purchases (10000 - (1000 + 500) = 8500) + Freight 200 = 8700; Gross Profit = 400;
  // Indirect Expenses = 4000 + 800 = 4800; Net Profit = (9100 + 100) - (8700 + 4800) = -4300)
  const webPnl = computeProfitAndLoss({ ...webBuilt, range: 'this_month', now });
  const mobPnl = mobileComputeProfitAndLoss({ ...mobBuilt, range: 'this_month', now });
  assert.equal(webPnl.summary.salesRevenue, 10000);
  assert.equal(webPnl.summary.salesReturns, 900);
  assert.equal(webPnl.summary.netSales, 9100);
  assert.equal(webPnl.summary.grossProfit, 400);
  assert.equal(webPnl.summary.netProfit, -4300);
  assert.deepEqual(webPnl.summary, mobPnl.summary);

  // Balance Sheet Fundamental Accounting Equation: Assets === Liabilities + Equity + Retained Profit
  const webBs = computeBalanceSheet({ ...webBuilt, asOfDate: '2026-11-30', now });
  const mobBs = mobileComputeBalanceSheet({ ...mobBuilt, asOfDate: '2026-11-30', now });
  assert.equal(webBs.summary.isBalanced, true);
  assert.equal(webBs.summary.difference, 0);
  assert.equal(webBs.summary.totalAssets, webBs.summary.totalLiabilitiesAndEquity);
  assert.equal(webBs.summary.retainedNetProfit, -4300);
  assert.deepEqual(webBs.summary, mobBs.summary);
});

test('computeAccountNoteTotals & constants match cleanly across Web and Mobile', () => {
  assert.deepEqual(ACCOUNT_TYPES, MOBILE_ACCOUNT_TYPES);
  assert.equal(DEFAULT_CHART_OF_ACCOUNTS.length, MOBILE_DEFAULT_CHART_OF_ACCOUNTS.length);

  const excl = computeAccountNoteTotals({ amount: 1000, gstRate: 18, isTaxInclusive: false });
  const mExcl = mobileComputeAccountNoteTotals({ amount: 1000, gstRate: 18, isTaxInclusive: false });
  assert.deepEqual(excl, { subTotal: 1000, gstRate: 18, taxAmount: 180, totalAmount: 1180 });
  assert.deepEqual(excl, mExcl);

  const incl = computeAccountNoteTotals({ amount: 1180, gstRate: 18, isTaxInclusive: true });
  const mIncl = mobileComputeAccountNoteTotals({ amount: 1180, gstRate: 18, isTaxInclusive: true });
  assert.deepEqual(incl, { subTotal: 1000, gstRate: 18, taxAmount: 180, totalAmount: 1180 });
  assert.deepEqual(incl, mIncl);
});

test('Accounting routes, role access controls, and liveSync domains are wired consistently', () => {
  for (const tab of ACCOUNTING_TABS) {
    assert.ok(VALID_ROUTES.includes(tab), `Missing ${tab} in VALID_ROUTES`);
    assert.equal(getRequestedRouteFromLocation(`/${tab}`, ''), tab);
    assert.equal(resolvePostLoginRoute(tab, 'admin'), tab);

    for (const allowedRole of ['superAdmin', 'admin', 'manager', 'accountant']) {
      assert.equal(isTabAllowedForRole(tab, allowedRole), true);
      assert.equal(mobileIsTabAllowedForRole(tab, allowedRole), true);
    }

    assert.equal(isTabAllowedForRole(tab, 'cashier'), false);
    assert.equal(mobileIsTabAllowedForRole(tab, 'cashier'), false);
    assert.equal(resolveAllowedTab(tab, 'cashier'), 'pos');

    const domains = resolveSyncDomainsForTab(tab);
    assert.ok(domains.length > 0, `Expected sync domains for ${tab}`);
  }

  for (const d of ['ledgerAccounts', 'journalEntries', 'accountNotes']) {
    assert.ok(ALL_SYNC_DOMAINS.includes(d), `Missing ${d} in ALL_SYNC_DOMAINS`);
  }
  assert.deepEqual(
    resolveSyncDomainsForScope('accounting'),
    ['ledgerAccounts', 'journalEntries', 'accountNotes']
  );
});

test('Accounting MySQL schema includes required double-entry and Settings columns', () => {
  const sql = fs.readFileSync(path.resolve('server-mysql/migrations/001_initial_schema.sql'), 'utf8');
  const tableDef = (name) => sql.match(new RegExp(`CREATE TABLE IF NOT EXISTS ${name} \\(([\\s\\S]*?)\\) ENGINE=InnoDB`, 'i'))?.[1] || '';

  const ledgerSql = tableDef('ledger_accounts');
  for (const col of ['code', 'account_type', 'normal_balance']) assert.match(ledgerSql, new RegExp(`\\b${col}\\b`));

  const journalSql = tableDef('journal_entries');
  for (const col of ['entry_number', 'total_debit', 'total_credit']) assert.match(journalSql, new RegExp(`\\b${col}\\b`));
  assert.ok(tableDef('journal_entry_lines'), 'journal_entry_lines table must exist');

  const noteSql = tableDef('account_notes');
  for (const col of ['note_number', 'note_type', 'party_type', 'adjust_party_ledger']) assert.match(noteSql, new RegExp(`\\b${col}\\b`));

  const settingsSql = tableDef('settings');
  for (const col of ['journal_prefix', 'journal_counter', 'note_prefix', 'note_counter']) assert.match(settingsSql, new RegExp(`\\b${col}\\b`));
});
