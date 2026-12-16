import assert from 'node:assert/strict';
import test from 'node:test';

import {
  advanceRecurringDate,
  buildInvoiceReminderMessage,
  computeAgingSummary,
  computeDueDate,
  computeGstr1Report,
  computeInvoiceAging,
  estimateMonthlyRecurringRevenue,
  evaluateCustomerCreditLimit,
  findBestInvoiceMatches,
  isInvoiceEligibleForAutoReminder,
  parseBankStatementRows,
  parsePaymentTermDays
} from '../shared/invoiceAutomation.js';

import {
  computeAgingSummary as mobileComputeAgingSummary,
  computeGstr1Report as mobileComputeGstr1Report,
  estimateMonthlyRecurringRevenue as mobileEstimateMrr,
  evaluateCustomerCreditLimit as mobileEvaluateCustomerCreditLimit
} from '../mobile/src/utils/invoiceAutomation.ts';

test('due date calculation, aging buckets, and auto-reminder cooldown rules work accurately', () => {
  assert.equal(parsePaymentTermDays('Due on Receipt'), 0);
  assert.equal(parsePaymentTermDays('Net 15 Days'), 15);
  assert.equal(parsePaymentTermDays('Net 30 Days'), 30);

  const saleDate = new Date('2026-11-01T10:00:00.000Z');
  const due15 = computeDueDate(saleDate, 'Net 15 Days');
  assert.equal(due15.toISOString().slice(0, 10), '2026-11-16');

  const now = new Date('2026-11-30T10:00:00.000Z');
  const invoices = [
    { id: '1', invoiceNumber: 'INV-1', date: '2026-11-28', paymentTerm: 'Net 7 Days', dueAmount: 500, grandTotal: 500 }, // Current
    { id: '2', invoiceNumber: 'INV-2', date: '2026-11-20', paymentTerm: 'Net 7 Days', dueAmount: 1000, grandTotal: 1000 }, // due 27th -> 3d overdue (1-7)
    { id: '3', invoiceNumber: 'INV-3', date: '2026-11-05', paymentTerm: 'Net 15 Days', dueAmount: 2000, grandTotal: 2000 }, // due 20th -> 10d overdue (8-15)
    { id: '4', invoiceNumber: 'INV-4', date: '2026-10-25', paymentTerm: 'Net 15 Days', dueAmount: 3000, grandTotal: 3000 }, // due Nov 9 -> 21d overdue (16-30)
    { id: '5', invoiceNumber: 'INV-5', date: '2026-10-01', paymentTerm: 'Net 15 Days', dueAmount: 4000, grandTotal: 4000 }, // due Oct 16 -> 45d overdue (30+)
    { id: '6', invoiceNumber: 'INV-6', date: '2026-11-01', paymentTerm: 'Net 7 Days', dueAmount: 0, grandTotal: 900 } // Paid
  ];

  const inv2Aging = computeInvoiceAging(invoices[1], now);
  assert.equal(inv2Aging.isOverdue, true);
  assert.equal(inv2Aging.daysOverdue, 3);
  assert.equal(inv2Aging.bucket, '1-7 Days');

  const summary = computeAgingSummary(invoices, now);
  assert.equal(summary.totalDueCount, 5);
  assert.equal(summary.totalDueAmount, 10500);
  assert.equal(summary.overdueCount, 4);
  assert.equal(summary.overdueAmount, 10000);
  assert.equal(summary.buckets.current.amount, 500);
  assert.equal(summary.buckets.d1_7.amount, 1000);
  assert.equal(summary.buckets.d8_15.amount, 2000);
  assert.equal(summary.buckets.d16_30.amount, 3000);
  assert.equal(summary.buckets.d30Plus.amount, 4000);

  // Cooldown & reminder eligibility
  const settings = {
    storeName: 'Ambynuts Store',
    upiVpa: 'amby@okicici',
    autoReminderEnabled: true,
    autoReminderDaysAfterDue: 3,
    autoReminderCooldownDays: 7
  };
  assert.equal(isInvoiceEligibleForAutoReminder(invoices[0], settings, now), false); // Not overdue
  assert.equal(isInvoiceEligibleForAutoReminder(invoices[1], settings, now), true); // 3d >= 3d
  assert.equal(
    isInvoiceEligibleForAutoReminder(
      { ...invoices[1], lastReminderAt: '2026-11-28T10:00:00.000Z' },
      settings,
      now
    ),
    false // Within 7-day cooldown
  );

  const msg = buildInvoiceReminderMessage(
    { ...invoices[1], customer: { name: 'Sharma Traders' } },
    settings,
    now
  );
  assert.ok(msg.text.includes('INV-2'));
  assert.ok(msg.upiLink.includes('am=1000.00'));

  // Mobile parity
  const mobileSummary = mobileComputeAgingSummary(invoices, now);
  assert.deepEqual(mobileSummary, summary);
});

test('bank/UPI statement parser skips debits and auto-reconciler scores matches reliably', () => {
  const rawRows = [
    {
      'Txn Date': '28/11/2026',
      'UTR': 'UTR99887766',
      'Narration': 'UPI/CR/99887766/INV-1001/SHARMA TRADERS',
      'Payer Name': 'Sharma Traders',
      'Credit Amount': '₹2,450.00',
      'Debit Amount': ''
    },
    {
      'Txn Date': '28/11/2026',
      'UTR': 'UTR11112222',
      'Narration': 'ATM CASH WITHDRAWAL',
      'Credit Amount': '',
      'Debit Amount': '5000'
    },
    {
      'Txn Date': '29/11/2026',
      'UTR': 'UTR55556666',
      'Narration': 'NEFT CR PATEL ENTERPRISES',
      'Payer Name': 'Patel Enterprises',
      'Credit Amount': '3000'
    }
  ];

  const { validRows, skippedRows } = parseBankStatementRows(rawRows, 'csv');
  assert.equal(validRows.length, 2);
  assert.equal(skippedRows.length, 1);
  assert.equal(validRows[0].amount, 2450);
  assert.equal(validRows[0].utr, 'UTR99887766');

  const openInvoices = [
    {
      id: 'inv_a',
      invoiceNumber: 'INV-1001',
      date: '2026-11-25T10:00:00.000Z',
      customer: { id: 'c1', name: 'Sharma Traders', phone: '9876543210' },
      grandTotal: 2450,
      dueAmount: 2450
    },
    {
      id: 'inv_b',
      invoiceNumber: 'INV-1002',
      date: '2026-11-26T10:00:00.000Z',
      customer: { id: 'c2', name: 'Patel Enterprises', phone: '9988776655' },
      grandTotal: 4500,
      dueAmount: 4500
    }
  ];

  const match1 = findBestInvoiceMatches(validRows[0], openInvoices);
  assert.equal(match1.decision, 'AUTO_RECONCILE');
  assert.equal(match1.best.invoiceNumber, 'INV-1001');
  assert.ok(match1.best.score >= 75);

  // Second row matches customer name + partial amount (< 75, >= 40) -> SUGGESTED
  const match2 = findBestInvoiceMatches(validRows[1], openInvoices);
  assert.equal(match2.decision, 'SUGGESTED');
  assert.equal(match2.best.invoiceNumber, 'INV-1002');
});

test('GSTR-1 and CA-ready workbook aggregator splits B2B, B2CS, HSN, and Credit Notes accurately', () => {
  const settings = { storeName: 'Ambynuts', gstin: '24AAAAA0000A1Z5' };
  const customers = [
    { id: 'c1', name: 'Mumbai Distributors', phone: '9876500001', gstin: '27BBBBB1111B1Z2' }
  ];
  const invoices = [
    {
      id: 'i1',
      invoiceNumber: 'INV-101',
      date: '2026-11-10T10:00:00.000Z',
      customer: { id: 'c1', name: 'Mumbai Distributors', phone: '9876500001', gstin: '27BBBBB1111B1Z2' },
      items: [
        { name: 'Cotton Bedsheet', hsnCode: '6304', quantity: 2, price: 1000, gstRate: 12, isTaxInclusive: false }
      ],
      subTotal: 2000,
      taxTotal: 240,
      cgst: 0,
      sgst: 0,
      igst: 240,
      discount: 0,
      grandTotal: 2240,
      paidAmount: 2240,
      dueAmount: 0,
      paymentMode: 'Bank Transfer',
      status: 'COMPLETED'
    },
    {
      id: 'i2',
      invoiceNumber: 'INV-102',
      date: '2026-11-11T10:00:00.000Z',
      customer: { id: '', name: '', phone: '' },
      items: [
        { name: 'Cotton Bedsheet', hsnCode: '6304', quantity: 1, price: 1120, gstRate: 12, isTaxInclusive: true }
      ],
      subTotal: 1000,
      taxTotal: 120,
      cgst: 60,
      sgst: 60,
      igst: 0,
      discount: 0,
      grandTotal: 1120,
      paidAmount: 1120,
      dueAmount: 0,
      paymentMode: 'Cash',
      status: 'COMPLETED'
    }
  ];
  const sellReturns = [
    {
      id: 'sr1',
      returnNumber: 'SR-00001',
      date: '2026-11-15T10:00:00.000Z',
      originalInvoiceNumber: 'INV-101',
      customer: { id: 'c1', name: 'Mumbai Distributors', phone: '9876500001' },
      subTotal: 500,
      taxTotal: 60,
      cgst: 0,
      sgst: 0,
      igst: 60,
      grandTotal: 560,
      reason: 'Damaged'
    }
  ];

  const report = computeGstr1Report({ invoices, sellReturns, customers, settings });
  assert.equal(report.summary.totalInvoices, 2);
  assert.equal(report.summary.b2bCount, 1);
  assert.equal(report.summary.b2cCount, 1);
  assert.equal(report.summary.totalTaxableValue, 3000);
  assert.equal(report.summary.totalTax, 360);
  assert.equal(report.summary.netTaxPayable, 300);

  assert.equal(report.b2bRows.length, 1);
  assert.equal(report.b2bRows[0].gstin, '27BBBBB1111B1Z2');
  assert.equal(report.b2bRows[0].placeOfSupply, '27-Maharashtra');
  assert.equal(report.b2csRows.length, 1);
  assert.equal(report.b2csRows[0].placeOfSupply, '24-Gujarat');
  assert.equal(report.hsnRows.length, 1);
  assert.equal(report.hsnRows[0].totalQty, 3);
  assert.equal(report.cdnrRows.length, 1);
  assert.equal(report.cdnrRows[0].supplyType, 'CDNR (B2B)');
  assert.equal(report.gstr1Json.b2b.length, 1);

  // Mobile parity
  const mobileReport = mobileComputeGstr1Report({ invoices, sellReturns, customers, settings });
  assert.deepEqual(mobileReport.summary, report.summary);
  assert.deepEqual(mobileReport.b2bRows, report.b2bRows);
  assert.deepEqual(mobileReport.hsnRows, report.hsnRows);
});

test('recurring billing date advancement clamps month-end and computes MRR cleanly', () => {
  const jan31 = new Date(2026, 0, 31, 9, 0, 0);
  const feb = advanceRecurringDate(jan31, 'monthly', 1);
  assert.equal(feb.getMonth(), 1);
  assert.equal(feb.getDate(), 28);

  const weeklyNext = advanceRecurringDate(new Date(2026, 10, 1, 9, 0, 0), 'weekly', 1);
  assert.equal(weeklyNext.getDate(), 8);

  const pastDate = new Date(Date.now() - 86400000).toISOString();
  const futureDate = new Date(Date.now() + 86400000 * 10).toISOString();
  const schedules = [
    { status: 'ACTIVE', frequency: 'monthly', intervalCount: 1, grandTotal: 5000, nextRunDate: pastDate },
    { status: 'ACTIVE', frequency: 'quarterly', intervalCount: 1, grandTotal: 9000, nextRunDate: futureDate },
    { status: 'PAUSED', frequency: 'monthly', intervalCount: 1, grandTotal: 10000, nextRunDate: pastDate }
  ];

  const mrr = estimateMonthlyRecurringRevenue(schedules);
  assert.equal(mrr.activeCount, 2);
  assert.equal(mrr.dueNowCount, 1);
  assert.equal(mrr.mrr, 8000);

  const mobileMrr = mobileEstimateMrr(schedules);
  assert.deepEqual(mobileMrr, mrr);
});

test('evaluateCustomerCreditLimit counts previous Khata credit and stays identical on web and mobile', () => {
  const noLimit = evaluateCustomerCreditLimit({
    customer: { balance: 15000, creditLimit: 0 },
    newDueAmount: 4000
  });
  assert.equal(noLimit.hasLimit, false);
  assert.equal(noLimit.exceeded, false);
  assert.equal(noLimit.previousCredit, 15000);
  assert.equal(noLimit.projectedCredit, 19000);
  assert.deepEqual(
    mobileEvaluateCustomerCreditLimit({ customer: { balance: 15000, creditLimit: 0 }, newDueAmount: 4000 }),
    noLimit
  );

  // Previous credit 3500 + new due 2000 = 5500 > 5000 limit
  const exceeded = evaluateCustomerCreditLimit({
    customer: { balance: 3500, creditLimit: 5000 },
    newDueAmount: 2000
  });
  assert.equal(exceeded.hasLimit, true);
  assert.equal(exceeded.exceeded, true);
  assert.equal(exceeded.previousCredit, 3500);
  assert.equal(exceeded.projectedCredit, 5500);
  assert.equal(exceeded.exceededBy, 500);
  assert.equal(exceeded.remainingBeforeBill, 1500);
  assert.deepEqual(
    mobileEvaluateCustomerCreditLimit({ customer: { balance: 3500, creditLimit: 5000 }, newDueAmount: 2000 }),
    exceeded
  );

  // Cash bill (newDueAmount = 0) never blocks even when previous credit >= limit
  const cashSale = evaluateCustomerCreditLimit({
    customer: { balance: 6000, creditLimit: 5000 },
    newDueAmount: 0
  });
  assert.equal(cashSale.exceeded, false);

  // Editing an invoice subtracts prior invoice due belonging to same customer before re-adding
  const editWithin = evaluateCustomerCreditLimit({
    customer: { balance: 5000, creditLimit: 5500 },
    newDueAmount: 2200,
    previousInvoiceDueAmount: 2000
  });
  assert.equal(editWithin.previousCredit, 3000);
  assert.equal(editWithin.projectedCredit, 5200);
  assert.equal(editWithin.exceeded, false);
  assert.deepEqual(
    mobileEvaluateCustomerCreditLimit({
      customer: { balance: 5000, creditLimit: 5500 },
      newDueAmount: 2200,
      previousInvoiceDueAmount: 2000
    }),
    editWithin
  );
});
