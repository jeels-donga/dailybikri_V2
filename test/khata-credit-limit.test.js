import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import Customer from '../server/models/Customer.js';
import Invoice from '../server/models/Invoice.js';
import { evaluateCustomerCreditLimit } from '../shared/invoiceAutomation.js';
import { evaluateCustomerCreditLimit as mobileEvaluateCustomerCreditLimit } from '../mobile/src/utils/invoiceAutomation.ts';

test('Customer and Invoice Mongoose schemas define creditLimit and override audit metadata', () => {
  const creditLimitPath = Customer.schema.path('creditLimit');
  assert.ok(creditLimitPath, 'Customer schema must define creditLimit');
  assert.equal(creditLimitPath.instance, 'Number');
  assert.equal(creditLimitPath.defaultValue, 0);

  const overrideFlagPath = Invoice.schema.path('creditLimitOverride');
  const approvedByPath = Invoice.schema.path('creditLimitApprovedBy');
  assert.ok(overrideFlagPath, 'Invoice schema must define creditLimitOverride');
  assert.equal(overrideFlagPath.instance, 'Boolean');
  assert.equal(overrideFlagPath.defaultValue, false);
  assert.ok(approvedByPath, 'Invoice schema must define creditLimitApprovedBy');
  assert.equal(approvedByPath.instance, 'String');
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
  const serverCode = fs.readFileSync(path.resolve('server/index.js'), 'utf8');

  // validateCustomerPayload + POST/PUT customers support creditLimit
  assert.match(serverCode, /Customer\.create\(\{[\s\S]*?creditLimit:\s*validated\.creditLimit/);
  assert.match(serverCode, /if \(req\.body\?\.creditLimit !== undefined\) customer\.creditLimit = validated\.creditLimit;/);

  // createFinalInvoiceForUser runs assertCustomerCreditLimitOrOverride BEFORE allocateUnitsForSale and adjustStockForItems
  const fnStart = serverCode.indexOf('async function createFinalInvoiceForUser');
  const fnEnd = serverCode.indexOf("app.post('/api/invoices'", fnStart);
  assert.ok(fnStart > -1 && fnEnd > fnStart);
  const createFnSlice = serverCode.slice(fnStart, fnEnd);
  const creditCheckIdx = createFnSlice.indexOf('assertCustomerCreditLimitOrOverride');
  const allocUnitsIdx = createFnSlice.indexOf('allocateUnitsForSale');
  const adjustStockIdx = createFnSlice.indexOf('adjustStockForItems');
  assert.ok(creditCheckIdx > -1, 'createFinalInvoiceForUser must call assertCustomerCreditLimitOrOverride');
  assert.ok(creditCheckIdx < allocUnitsIdx, 'Credit limit check must run before allocateUnitsForSale');
  assert.ok(creditCheckIdx < adjustStockIdx, 'Credit limit check must run before adjustStockForItems');

  // PUT /api/invoices/:id runs assertCustomerCreditLimitOrOverride BEFORE releaseUnitsFromSale / Customer $inc rollback
  const putStart = serverCode.indexOf("app.put('/api/invoices/:id'");
  const putEnd = serverCode.indexOf("app.post('/api/invoices/:id/payment'", putStart);
  assert.ok(putStart > -1 && putEnd > putStart);
  const putSlice = serverCode.slice(putStart, putEnd);
  const putCheckIdx = putSlice.indexOf('assertCustomerCreditLimitOrOverride');
  const putReleaseIdx = putSlice.indexOf('releaseUnitsFromSale');
  const putIncIdx = putSlice.indexOf('$inc: { balance: -oldRollback }');
  assert.ok(putCheckIdx > -1, 'PUT /api/invoices/:id must call assertCustomerCreditLimitOrOverride');
  assert.ok(putCheckIdx < putReleaseIdx, 'PUT credit limit check must run before releaseUnitsFromSale');
  assert.ok(putCheckIdx < putIncIdx, 'PUT credit limit check must run before Customer balance rollback');

  // Admin override verification requires STAFF_MANAGER_ROLES & matching store
  assert.match(serverCode, /app\.post\('\/api\/auth\/verify-admin-override'/);
  assert.match(serverCode, /verifyAdminCreditOverride/);
  assert.match(serverCode, /STAFF_MANAGER_ROLES\.includes\(actorUser\.role\)/);
  assert.match(serverCode, /STAFF_MANAGER_ROLES\.includes\(adminUser\.role\)/);
  assert.match(serverCode, /purpose:\s*'credit_limit_override'/);
  assert.match(serverCode, /code:\s*'CREDIT_LIMIT_EXCEEDED'/);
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
