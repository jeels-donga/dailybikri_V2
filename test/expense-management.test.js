import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  DEFAULT_EXPENSE_CATEGORIES,
  advanceExpenseRecurringDate,
  computeDailyMonthlyExpenses,
  computeExpenseBreakdown,
  computeExpenseCategorySummary,
  computeExpenseReport,
  estimateMonthlyRecurringExpense
} from '../shared/expenseAutomation.js';

import {
  advanceExpenseRecurringDate as mobileAdvanceExpenseRecurringDate,
  computeDailyMonthlyExpenses as mobileComputeDailyMonthlyExpenses,
  computeExpenseBreakdown as mobileComputeExpenseBreakdown,
  computeExpenseCategorySummary as mobileComputeExpenseCategorySummary,
  computeExpenseReport as mobileComputeExpenseReport,
  estimateMonthlyRecurringExpense as mobileEstimateMonthlyRecurringExpense
} from '../mobile/src/utils/expenseAutomation.ts';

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

const EXPENSE_TABS = [
  'expenses',
  'expense-categories',
  'expense-period',
  'recurring-expenses',
  'expense-reports'
];

test('computeExpenseBreakdown calculates exclusive/inclusive GST and payment splits with mobile parity', () => {
  const exclWeb = computeExpenseBreakdown({ amount: 1000, gstRate: 18, isTaxInclusive: false, paymentStatus: 'PAID' });
  const exclMob = mobileComputeExpenseBreakdown({ amount: 1000, gstRate: 18, isTaxInclusive: false, paymentStatus: 'PAID' });
  assert.deepEqual(exclWeb, exclMob);
  assert.equal(exclWeb.baseAmount, 1000);
  assert.equal(exclWeb.gstAmount, 180);
  assert.equal(exclWeb.totalAmount, 1180);
  assert.equal(exclWeb.paidAmount, 1180);
  assert.equal(exclWeb.dueAmount, 0);

  const inclWeb = computeExpenseBreakdown({ amount: 1180, gstRate: 18, isTaxInclusive: true, paidAmount: 500, paymentStatus: 'PARTIAL' });
  const inclMob = mobileComputeExpenseBreakdown({ amount: 1180, gstRate: 18, isTaxInclusive: true, paidAmount: 500, paymentStatus: 'PARTIAL' });
  assert.deepEqual(inclWeb, inclMob);
  assert.equal(inclWeb.baseAmount, 1000);
  assert.equal(inclWeb.gstAmount, 180);
  assert.equal(inclWeb.totalAmount, 1180);
  assert.equal(inclWeb.paidAmount, 500);
  assert.equal(inclWeb.dueAmount, 680);
  assert.equal(inclWeb.paymentStatus, 'PARTIAL');

  const pending = computeExpenseBreakdown({ amount: 500, gstRate: 0, paymentStatus: 'PENDING' });
  assert.equal(pending.paidAmount, 0);
  assert.equal(pending.dueAmount, 500);
  assert.equal(pending.paymentStatus, 'PENDING');
});

test('advanceExpenseRecurringDate clamps month-end dates and estimateMonthlyRecurringExpense matches mobile', () => {
  const jan31 = new Date('2026-01-31T09:00:00');
  const nextMonthWeb = advanceExpenseRecurringDate(jan31, 'monthly', 1);
  const nextMonthMob = mobileAdvanceExpenseRecurringDate(jan31, 'monthly', 1);
  assert.equal(nextMonthWeb.toISOString(), nextMonthMob.toISOString());
  assert.equal(nextMonthWeb.getMonth(), 1); // Feb
  assert.equal(nextMonthWeb.getDate(), 28);

  const nextDayWeb = advanceExpenseRecurringDate(jan31, 'daily', 3);
  const nextDayMob = mobileAdvanceExpenseRecurringDate(jan31, 'daily', 3);
  assert.equal(nextDayWeb.toISOString(), nextDayMob.toISOString());
  assert.equal(nextDayWeb.getDate(), 3);

  const now = new Date('2026-11-20T12:00:00Z');
  const schedules = [
    { id: 'r1', status: 'ACTIVE', frequency: 'monthly', intervalCount: 1, totalAmount: 15000, nextRunDate: '2026-11-18T09:00:00Z' },
    { id: 'r2', status: 'ACTIVE', frequency: 'yearly', intervalCount: 1, totalAmount: 12000, nextRunDate: '2026-12-01T09:00:00Z' },
    { id: 'r3', status: 'PAUSED', frequency: 'monthly', intervalCount: 1, totalAmount: 5000, nextRunDate: '2026-11-10T09:00:00Z' }
  ];

  const estWeb = estimateMonthlyRecurringExpense(schedules, now);
  const estMob = mobileEstimateMonthlyRecurringExpense(schedules, now);
  assert.deepEqual(estWeb, estMob);
  assert.equal(estWeb.activeCount, 2);
  assert.equal(estWeb.pausedCount, 1);
  assert.equal(estWeb.dueNowCount, 1);
  assert.equal(estWeb.monthlyCommitment, 16000);
  assert.equal(estWeb.yearlyProjection, 192000);
});

test('computeExpenseCategorySummary & computeDailyMonthlyExpenses match mobile', () => {
  const now = new Date('2026-11-20T12:00:00Z');
  const categories = [
    { id: 'c1', name: 'Rent & Lease', color: '#4f46e5', monthlyBudget: 12000, isTaxDeductible: true, status: 'ACTIVE' },
    { id: 'c2', name: 'Electricity & Utilities', color: '#f59e0b', monthlyBudget: 5000, isTaxDeductible: true, status: 'ACTIVE' }
  ];
  const expenses = [
    { id: 'e1', expenseNumber: 'EXP-1001', title: 'Nov Rent', categoryId: 'c1', categoryName: 'Rent & Lease', date: '2026-11-05T10:00:00Z', totalAmount: 15000, baseAmount: 15000, gstAmount: 0, paymentMode: 'Bank Transfer', paymentStatus: 'PAID', paidAmount: 15000, dueAmount: 0 },
    { id: 'e2', expenseNumber: 'EXP-1002', title: 'Power Bill', categoryId: 'c2', categoryName: 'Electricity & Utilities', date: '2026-11-10T10:00:00Z', totalAmount: 2360, baseAmount: 2000, gstAmount: 360, paymentMode: 'UPI', paymentStatus: 'PENDING', paidAmount: 0, dueAmount: 2360 },
    { id: 'e3', expenseNumber: 'EXP-1003', title: 'Oct Power Bill', categoryId: 'c2', categoryName: 'Electricity & Utilities', date: '2026-10-10T10:00:00Z', totalAmount: 2000, baseAmount: 2000, gstAmount: 0, paymentMode: 'Cash', paymentStatus: 'PAID', paidAmount: 2000, dueAmount: 0 }
  ];

  const catWeb = computeExpenseCategorySummary({ expenses, categories, now });
  const catMob = mobileComputeExpenseCategorySummary({ expenses, categories, now });
  assert.deepEqual(catWeb, catMob);
  assert.equal(catWeb.summary.totalBudget, 17000);
  assert.equal(catWeb.summary.currentMonthSpend, 17360);
  assert.equal(catWeb.summary.overBudgetCount, 1);
  assert.equal(catWeb.rows[0].name, 'Rent & Lease');
  assert.equal(catWeb.rows[0].isOverBudget, true);

  const dailyWeb = computeDailyMonthlyExpenses({ expenses, mode: 'daily', monthKey: '2026-11', now });
  const dailyMob = mobileComputeDailyMonthlyExpenses({ expenses, mode: 'daily', monthKey: '2026-11', now });
  assert.deepEqual(dailyWeb, dailyMob);
  assert.equal(dailyWeb.rows.length, 2);
  assert.equal(dailyWeb.summary.totalSpend, 17360);
  assert.equal(dailyWeb.summary.pendingSpend, 2360);
  assert.equal(dailyWeb.summary.totalGst, 360);

  const monthlyWeb = computeDailyMonthlyExpenses({ expenses, mode: 'monthly', year: '2026', now });
  const monthlyMob = mobileComputeDailyMonthlyExpenses({ expenses, mode: 'monthly', year: '2026', now });
  assert.deepEqual(monthlyWeb, monthlyMob);
  assert.equal(monthlyWeb.rows.length, 2);
});

test('computeExpenseReport breaks down categories, modes, vendors, trend & matches mobile', () => {
  const now = new Date('2026-11-20T12:00:00Z');
  const categories = [
    { id: 'c1', name: 'Rent & Lease', color: '#4f46e5', isTaxDeductible: true },
    { id: 'c2', name: 'Office & Pantry', color: '#64748b', isTaxDeductible: false }
  ];
  const expenses = [
    { id: 'e1', expenseNumber: 'EXP-1', title: 'Shop Rent', categoryId: 'c1', categoryName: 'Rent & Lease', vendorName: 'Patel Complex', date: '2026-11-05T10:00:00Z', totalAmount: 10000, baseAmount: 10000, gstAmount: 0, paymentMode: 'Bank Transfer', paymentStatus: 'PAID', paidAmount: 10000, dueAmount: 0, isRecurringGenerated: true },
    { id: 'e2', expenseNumber: 'EXP-2', title: 'Tea & Biscuits', categoryId: 'c2', categoryName: 'Office & Pantry', vendorName: 'Chai Point', date: '2026-11-12T10:00:00Z', totalAmount: 500, baseAmount: 500, gstAmount: 0, paymentMode: 'Petty Cash', paymentStatus: 'PAID', paidAmount: 500, dueAmount: 0 }
  ];
  const recurringExpenses = [
    { id: 'r1', templateName: 'Rent', title: 'Shop Rent', status: 'ACTIVE', frequency: 'monthly', intervalCount: 1, totalAmount: 10000, nextRunDate: '2026-12-05T09:00:00Z' }
  ];

  const repWeb = computeExpenseReport({ expenses, categories, recurringExpenses, range: 'this_month', now });
  const repMob = mobileComputeExpenseReport({ expenses, categories, recurringExpenses, range: 'this_month', now });
  assert.deepEqual(repWeb, repMob);
  assert.equal(repWeb.summary.totalAmount, 10500);
  assert.equal(repWeb.summary.taxDeductibleAmount, 10000);
  assert.equal(repWeb.summary.recurringGeneratedAmount, 10000);
  assert.equal(repWeb.summary.topCategoryName, 'Rent & Lease');
  assert.equal(repWeb.summary.monthlyRecurringCommitment, 10000);
  assert.equal(DEFAULT_EXPENSE_CATEGORIES.length, 10);
});

test('expense routes, role permissions, liveSync & MySQL schema are aligned across web and mobile', () => {
  for (const tab of EXPENSE_TABS) {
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
    assert.equal(domains.includes('expenses'), true, `liveSync ${tab} missing expenses`);
  }

  assert.equal(ALL_SYNC_DOMAINS.includes('expenses'), true);
  assert.equal(ALL_SYNC_DOMAINS.includes('expenseCategories'), true);
  assert.equal(ALL_SYNC_DOMAINS.includes('recurringExpenses'), true);
  assert.equal(resolveSyncDomainsForScope('expenses').includes('expenseCategories'), true);

  const sql = fs.readFileSync(path.resolve('server-mysql/migrations/001_initial_schema.sql'), 'utf8');
  const tableDef = (name) => sql.match(new RegExp(`CREATE TABLE IF NOT EXISTS ${name} \\(([\\s\\S]*?)\\) ENGINE=InnoDB`, 'i'))?.[1] || '';

  const expSql = tableDef('expenses');
  for (const col of ['expense_number', 'title', 'category_name', 'total_amount', 'payment_mode', 'payment_status', 'is_recurring_generated']) {
    assert.match(expSql, new RegExp(`\\b${col}\\b`), `expenses missing ${col}`);
  }
  const catSql = tableDef('expense_categories');
  for (const col of ['name', 'color', 'monthly_budget', 'is_tax_deductible', 'status']) {
    assert.match(catSql, new RegExp(`\\b${col}\\b`), `expense_categories missing ${col}`);
  }
  const recSql = tableDef('recurring_expenses');
  for (const col of ['template_name', 'title', 'frequency', 'next_run_date', 'status', 'total_amount']) {
    assert.match(recSql, new RegExp(`\\b${col}\\b`), `recurring_expenses missing ${col}`);
  }
  const settingsSql = tableDef('settings');
  assert.match(settingsSql, /\bexpense_prefix\b/);
  assert.match(settingsSql, /\bexpense_counter\b/);
});
