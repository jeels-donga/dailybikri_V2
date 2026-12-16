import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { evaluateCustomerCreditLimit } from '../shared/invoiceAutomation.js';
import { evaluateCustomerCreditLimit as mobileEvaluateCustomerCreditLimit } from '../mobile/src/utils/invoiceAutomation.ts';

test('Customer and Invoice MySQL schema define credit_limit and override audit metadata', () => {
  const sql = fs.readFileSync(path.resolve('server-mysql/migrations/001_initial_schema.sql'), 'utf8');
  const customersSql = sql.match(/CREATE TABLE IF NOT EXISTS customers \(([\s\S]*?)\) ENGINE=InnoDB/i)?.[1] || '';
  const invoicesSql = sql.match(/CREATE TABLE IF NOT EXISTS invoices \(([\s\S]*?)\) ENGINE=InnoDB/i)?.[1] || '';

  assert.match(customersSql, /\bcredit_limit\s+DECIMAL\(14,2\)\s+NOT NULL\s+DEFAULT\s+0\.00/);
  assert.match(invoicesSql, /\bcredit_limit_override\s+TINYINT\(1\)\s+NOT NULL\s+DEFAULT\s+0/);
  assert.match(invoicesSql, /\bcredit_limit_approved_by\s+VARCHAR\(160\)\s+NOT NULL\s+DEFAULT\s+''/);
});

test('evaluateCustomerCreditLimit enforces exact threshold, floating-point rounding, and edit adjustments across web and mobile', () => {
  // Exact boundary (5000 / 5000) is allowed without override
  const exact = evaluateCustomerCreditLimit({
    customer: { balance: 3200.45, creditLimit: 5000 },
    newDueAmount: 1799.55
  });
  assert.equal(exact.projectedCredit, 5000);
  assert.equal(exact.exceeded, false);
  assert.equal(exact.exceededBy, 0);
  assert.deepEqual(
    mobileEvaluateCustomerCreditLimit({ customer: { balance: 3200.45, creditLimit: 5000 }, newDueAmount: 1799.55 }),
    exact
  );

  // Exceeding by 1 rupee triggers block with full previous credit + new due total
  const overByOne = evaluateCustomerCreditLimit({
    customer: { balance: 3200, creditLimit: 5000 },
    newDueAmount: 1801
  });
  assert.equal(overByOne.exceeded, true);
  assert.equal(overByOne.previousCredit, 3200);
  assert.equal(overByOne.newDueAmount, 1801);
  assert.equal(overByOne.projectedCredit, 5001);
  assert.equal(overByOne.exceededBy, 1);

  // Edit reducing or maintaining within limit when prior due is excluded
  const editOver = evaluateCustomerCreditLimit({
    customer: { balance: 4500, creditLimit: 5000 },
    newDueAmount: 2600,
    previousInvoiceDueAmount: 1500
  });
  assert.equal(editOver.previousCredit, 3000);
  assert.equal(editOver.projectedCredit, 5600);
  assert.equal(editOver.exceeded, true);
  assert.equal(editOver.exceededBy, 600);
});

test('Backend enforces customer credit limit before mutating stock/units and requires Admin confirmation or verified override token', () => {
  const salesCode = fs.readFileSync(path.resolve('server-mysql/routes/sales.js'), 'utf8');
  const authCode = fs.readFileSync(path.resolve('server-mysql/routes/authAndUsers.js'), 'utf8');

  assert.match(salesCode, /salesRepo\.createCustomer\(\{[\s\S]*?creditLimit:\s*validated\.creditLimit/);
  assert.match(salesCode, /if \(req\.body\?\.creditLimit !== undefined\) patch\.creditLimit = validated\.creditLimit;/);

  const fnStart = salesCode.indexOf('export async function createFinalInvoiceForUser');
  const fnEnd = salesCode.indexOf("router.post('/api/invoices'", fnStart);
  assert.ok(fnStart > -1 && fnEnd > fnStart);
  const createFnSlice = salesCode.slice(fnStart, fnEnd);
  const creditCheckIdx = createFnSlice.indexOf('assertCustomerCreditLimitOrOverride');
  const allocUnitsIdx = createFnSlice.indexOf('allocateUnitsForSale');
  const adjustStockIdx = createFnSlice.indexOf('adjustStockForItems');
  assert.ok(creditCheckIdx > -1, 'createFinalInvoiceForUser must call assertCustomerCreditLimitOrOverride');
  assert.ok(creditCheckIdx < allocUnitsIdx, 'Credit limit check must run before allocateUnitsForSale');
  assert.ok(creditCheckIdx < adjustStockIdx, 'Credit limit check must run before adjustStockForItems');

  const putStart = salesCode.indexOf("router.put('/api/invoices/:id'");
  const putEnd = salesCode.indexOf("router.post('/api/invoices/:id/payment'", putStart);
  assert.ok(putStart > -1 && putEnd > putStart);
  const putSlice = salesCode.slice(putStart, putEnd);
  const putCheckIdx = putSlice.indexOf('assertCustomerCreditLimitOrOverride');
  const putReleaseIdx = putSlice.indexOf('releaseUnitsFromSale');
  const putTxIdx = putSlice.indexOf('withTransaction');
  assert.ok(putCheckIdx > -1, 'PUT /api/invoices/:id must call assertCustomerCreditLimitOrOverride');
  assert.ok(putCheckIdx < putReleaseIdx, 'PUT credit limit check must run before releaseUnitsFromSale');
  assert.ok(putCheckIdx < putTxIdx, 'PUT credit limit check must run before opening write transaction');

  assert.match(authCode, /router\.post\('\/api\/auth\/verify-admin-override'/);
  assert.match(authCode, /STAFF_MANAGER_ROLES\.includes\(adminUser\.role\)/);
  assert.match(authCode, /purpose:\s*'credit_limit_override'/);
  assert.match(salesCode, /verifyAdminCreditOverride/);
  assert.match(salesCode, /STAFF_MANAGER_ROLES\.includes\(actorUser\.role\)/);
  assert.match(salesCode, /code:\s*'CREDIT_LIMIT_EXCEEDED'/);
});

test('Web and Mobile Khata, POS, AddSale screens & Admin Approval Modals implement Credit Limit flows', () => {
  const webFiles = [
    'src/App.jsx',
    'src/components/KhataScreen.jsx',
    'src/components/POSScreen.jsx',
    'src/components/AddSaleScreen.jsx',
    'src/components/CreditLimitApprovalModal.jsx'
  ].map((p) => fs.readFileSync(path.resolve(p), 'utf8')).join('\n');

  assert.match(webFiles, /evaluateCustomerCreditLimit/);
  assert.match(webFiles, /CREDIT_LIMIT_EXCEEDED/);
  assert.match(webFiles, /\/api\/auth\/verify-admin-override/);
  assert.match(webFiles, /adminCreditOverride:\s*true/);
  assert.match(webFiles, /Credit Limit \(₹\)/);

  const mobileFiles = [
    'mobile/App.tsx',
    'mobile/src/screens/KhataScreen.tsx',
    'mobile/src/screens/POSScreen.tsx',
    'mobile/src/screens/AddSaleScreen.tsx',
    'mobile/src/components/CreditLimitApprovalModal.tsx'
  ].map((p) => fs.readFileSync(path.resolve(p), 'utf8')).join('\n');

  assert.match(mobileFiles, /evaluateCustomerCreditLimit/);
  assert.match(mobileFiles, /CREDIT_LIMIT_EXCEEDED/);
  assert.match(mobileFiles, /\/api\/auth\/verify-admin-override/);
  assert.match(mobileFiles, /adminCreditOverride:\s*true/);
  assert.match(mobileFiles, /Credit Limit \(₹\)/);
});
