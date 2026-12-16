import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  buildKhataCsvFilename,
  buildKhataLedgerCsv,
  computeKhataLedgerStatement
} from '../shared/khataAutomation.js';
import {
  buildKhataCsvFilename as mobileBuildKhataCsvFilename,
  buildKhataLedgerCsv as mobileBuildKhataLedgerCsv,
  computeKhataLedgerStatement as mobileComputeKhataLedgerStatement
} from '../mobile/src/utils/khataAutomation.ts';
import {
  buildWhatsAppKhataStatementMessage,
  buildWhatsAppUrl
} from '../src/utils/whatsapp.js';

test('computeKhataLedgerStatement calculates running balance, date window opening, and matches mobile', () => {
  const entries = [
    {
      id: 'k1',
      date: '2026-10-15T10:00:00.000Z',
      type: 'DEBIT',
      amount: 2000,
      note: 'Opening Udhaar / Purana Baki',
      createdAt: '2026-10-15T10:00:00.000Z'
    },
    {
      id: 'k2',
      date: '2026-11-05T11:00:00.000Z',
      type: 'DEBIT',
      amount: 1500,
      referenceInvoice: 'INV-1001',
      note: 'POS Checkout Bill Credit',
      createdAt: '2026-11-05T11:00:00.000Z'
    },
    {
      id: 'k3',
      date: '2026-11-10',
      type: 'CREDIT',
      amount: 1000,
      note: 'Payment received via UPI',
      createdAt: '2026-11-10T14:00:00.000Z'
    },
    {
      id: 'k4',
      date: '2026-11-12T15:00:00.000Z',
      type: 'CREDIT',
      amount: 3000,
      referenceInvoice: 'SR-0001',
      note: 'Sales Return (INV-1001)',
      createdAt: '2026-11-12T15:00:00.000Z'
    }
  ];
  const now = new Date(2026, 10, 20, 12, 0, 0);

  const fullWeb = computeKhataLedgerStatement({ entries, range: 'all', now });
  const fullMob = mobileComputeKhataLedgerStatement({ entries, range: 'all', now });
  assert.deepEqual(fullWeb, fullMob);
  assert.equal(fullWeb.summary.openingBalanceBeforeRange, 0);
  assert.equal(fullWeb.summary.totalDebit, 3500);
  assert.equal(fullWeb.summary.totalCredit, 4000);
  assert.equal(fullWeb.summary.closingBalance, -500);
  assert.equal(fullWeb.rows[0].id, 'k4');
  assert.equal(fullWeb.rows[0].runningBalance, -500);
  assert.equal(fullWeb.rows[1].runningBalance, 2500);
  assert.equal(fullWeb.rows[2].runningBalance, 3500);
  assert.equal(fullWeb.rows[3].runningBalance, 2000);

  const monthWeb = computeKhataLedgerStatement({ entries, range: 'this_month', now });
  const monthMob = mobileComputeKhataLedgerStatement({ entries, range: 'this_month', now });
  assert.deepEqual(monthWeb, monthMob);
  assert.equal(monthWeb.summary.openingBalanceBeforeRange, 2000);
  assert.equal(monthWeb.summary.totalDebit, 1500);
  assert.equal(monthWeb.summary.totalCredit, 4000);
  assert.equal(monthWeb.summary.closingBalance, -500);
  assert.equal(monthWeb.rows.length, 3);

  const filtered = computeKhataLedgerStatement({
    entries,
    range: 'all',
    typeFilter: ['CREDIT'],
    search: 'SR-0001',
    now
  });
  assert.equal(filtered.rows.length, 1);
  assert.equal(filtered.rows[0].id, 'k4');
  assert.equal(filtered.rows[0].runningBalance, -500);
  assert.equal(filtered.summary.totalDebit, 3500);
  assert.equal(filtered.summary.totalCredit, 4000);
});

test('buildKhataLedgerCsv formats UTF-8 BOM CSV with escaped values and matches mobile', () => {
  const entries = [
    {
      id: 'k1',
      date: '2026-11-05T11:00:00.000Z',
      type: 'DEBIT',
      amount: 1250.5,
      referenceInvoice: 'INV-2001',
      note: 'Bill "Special", Rice & Dal'
    },
    {
      id: 'k2',
      date: '2026-11-06T12:00:00.000Z',
      type: 'CREDIT',
      amount: 500,
      note: 'Cash Jama'
    }
  ];

  const webStatement = computeKhataLedgerStatement({ entries });
  const mobStatement = mobileComputeKhataLedgerStatement({ entries });
  const webCsv = buildKhataLedgerCsv(webStatement.rows);
  const mobCsv = mobileBuildKhataLedgerCsv(mobStatement.rows);

  assert.equal(webCsv, mobCsv);
  assert.ok(webCsv.startsWith('\uFEFF"Date","Type","Reference","Particulars","Udhaar / Debit (+)","Payment / Credit (-)","Running Balance"\n'));
  assert.ok(webCsv.includes('"Jama (Payment)","","Cash Jama","","500.00","750.50"'));
  assert.ok(webCsv.includes('"Naame (Udhaar)","INV-2001","Bill ""Special"", Rice & Dal","1250.50","","1250.50"'));

  const fileDate = new Date(2026, 11, 8, 9, 0, 0);
  const webFilename = buildKhataCsvFilename('Ramesh Patel / Shop', fileDate);
  const mobFilename = mobileBuildKhataCsvFilename('Ramesh Patel / Shop', fileDate);
  assert.equal(webFilename, 'Khata_Ledger_Ramesh_Patel_Shop_2026-12-08.csv');
  assert.equal(mobFilename, webFilename);
});

test('buildWhatsAppKhataStatementMessage handles pending, advance, settled, and period-filtered summaries', () => {
  const settings = {
    storeName: 'Shree Ganesh Mart',
    phone: '+91 9876543210',
    upiVpa: 'ganesh@upi'
  };

  const pendingMsg = buildWhatsAppKhataStatementMessage(
    { name: 'Maheshbhai', phone: '9988776655', balance: 1500 },
    { range: 'all', totalDebit: 2500, totalCredit: 1000, closingBalance: 1500 },
    settings
  );
  assert.equal(
    pendingMsg,
    [
      'Hello Maheshbhai,',
      'Khata Account Statement Summary from Shree Ganesh Mart:',
      'Total Udhaar / Debit: ₹2,500',
      'Total Paid / Credit: ₹1,000',
      'Current Pending Balance: ₹1,500',
      'Pay via UPI: ganesh@upi',
      'Regards, Shree Ganesh Mart | 9876543210'
    ].join('\n')
  );
  assert.ok(buildWhatsAppUrl('9988776655', pendingMsg).startsWith('https://wa.me/919988776655?text='));

  const periodAdvanceMsg = buildWhatsAppKhataStatementMessage(
    { name: 'Maheshbhai', balance: -200 },
    {
      range: 'this_month',
      periodLabel: 'This Month',
      openingBalanceBeforeRange: 500,
      totalDebit: 300,
      totalCredit: 1000,
      closingBalance: -200
    },
    { storeName: 'Shree Ganesh Mart', upiVpa: 'ganesh@upi' }
  );
  assert.ok(periodAdvanceMsg.includes('(This Month):'));
  assert.ok(periodAdvanceMsg.includes('Opening Balance: ₹500'));
  assert.ok(periodAdvanceMsg.includes('Current Advance Balance: ₹200'));
  assert.ok(!periodAdvanceMsg.includes('Pay via UPI'));

  const settledMsg = buildWhatsAppKhataStatementMessage(
    { name: 'Suresh', balance: 0 },
    { range: 'all', totalDebit: 500, totalCredit: 500, closingBalance: 0 },
    {}
  );
  assert.ok(settledMsg.includes('Current Balance: ₹0 (Settled)'));
});

test('Web and Mobile Khata screens wire WhatsApp Statement and CSV Export actions', () => {
  const webKhata = fs.readFileSync(path.resolve('src/components/KhataScreen.jsx'), 'utf8');
  assert.match(webKhata, /computeKhataLedgerStatement/);
  assert.match(webKhata, /buildKhataLedgerCsv/);
  assert.match(webKhata, /buildWhatsAppKhataStatementMessage/);
  assert.match(webKhata, /t\('WhatsApp Statement'\)/);
  assert.match(webKhata, /t\('Export CSV'\)/);

  const mobileKhata = fs.readFileSync(path.resolve('mobile/src/screens/KhataScreen.tsx'), 'utf8');
  assert.match(mobileKhata, /computeKhataLedgerStatement/);
  assert.match(mobileKhata, /buildKhataLedgerCsv/);
  assert.match(mobileKhata, /buildWhatsAppKhataStatementMessage/);
  assert.match(mobileKhata, /t\('WhatsApp Statement'\)/);
  assert.match(mobileKhata, /t\('Export CSV'\)/);

  const mobileApp = fs.readFileSync(path.resolve('mobile/App.tsx'), 'utf8');
  assert.match(mobileApp, /<KhataScreen[\s\S]*?settings=\{settings\}/);
});
