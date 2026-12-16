import assert from 'node:assert/strict';
import test from 'node:test';

import {
  computePurchaseAging,
  computePurchaseAgingSummary,
  computePurchaseBreakdown,
  computePurchaseHistoryReport,
  computePurchaseReturnBreakdown,
  resolvePurchaseDueDateOnEdit,
  resolvePurchaseDueDateUpdate
} from '../shared/purchaseAutomation.js';
import { formatIsoDate } from '../shared/invoiceAutomation.js';

import {
  computePurchaseAgingSummary as mobileComputePurchaseAgingSummary,
  computePurchaseBreakdown as mobileComputePurchaseBreakdown,
  computePurchaseHistoryReport as mobileComputePurchaseHistoryReport,
  computePurchaseReturnBreakdown as mobileComputePurchaseReturnBreakdown,
  resolvePurchaseDueDateOnEdit as mobileResolvePurchaseDueDateOnEdit
} from '../mobile/src/utils/purchaseAutomation.ts';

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

import Supplier from '../server/models/Supplier.js';
import SupplierLedgerEntry from '../server/models/SupplierLedgerEntry.js';
import Purchase from '../server/models/Purchase.js';
import PurchaseReturn from '../server/models/PurchaseReturn.js';
import PurchasePayment from '../server/models/PurchasePayment.js';
import Settings from '../server/models/Settings.js';
import {
  createPurchaseForUser,
  updatePurchaseForUser,
  deletePurchaseForUser,
  recordPurchasePaymentForUser,
  deletePurchasePaymentForUser,
  createPurchaseReturnForUser,
  deletePurchaseReturnForUser
} from '../server/utils/purchaseService.js';

test('computePurchaseBreakdown computes exclusive/inclusive GST, discounts, freight & matches mobile', () => {
  const input = {
    items: [
      {
        id: 'p1',
        name: 'Almonds 1kg',
        hsnCode: '0802',
        quantity: 10,
        price: 500, // 5000 gross
        discount: 200, // 4800 net
        gstRate: 12,
        isTaxInclusive: false
      },
      {
        id: 'p2',
        name: 'Cashews 500g',
        hsnCode: '0801',
        quantity: 4,
        price: 560, // 2240 inclusive of 12% GST -> 2000 taxable + 240 tax
        discount: 0,
        gstRate: 12,
        isTaxInclusive: true
      }
    ],
    discountType: 'percentage',
    discountValue: 10, // 10% bill discount
    isInterState: false,
    shippingCharges: 150
  };

  const web = computePurchaseBreakdown(input);
  const mobile = mobileComputePurchaseBreakdown(input);

  // Gross item totals: 4800 + 2240 = 7040; 10% bill discount = 704
  assert.equal(web.grossAmount, 7040);
  assert.equal(web.discountAmount, 704);
  // Pre-discount taxable = 4800 + 2000 = 6800; * 0.9 = 6120
  assert.equal(web.subTotal, 6120);
  // Pre-discount tax = (4800*0.12 = 576) + 240 = 816; * 0.9 = 734.4
  assert.equal(web.taxTotal, 734.4);
  assert.equal(web.cgst, 367.2);
  assert.equal(web.sgst, 367.2);
  assert.equal(web.igst, 0);
  // Grand total = 6120 + 734.4 + 150 = 7004.4
  assert.equal(web.grandTotal, 7004.4);

  assert.deepEqual(mobile, web);

  // Inter-state IGST test
  const igstRes = computePurchaseBreakdown({
    items: [{ name: 'Bulk Oil', quantity: 2, price: 1000, gstRate: 18, isTaxInclusive: false }],
    isInterState: true
  });
  assert.equal(igstRes.cgst, 0);
  assert.equal(igstRes.sgst, 0);
  assert.equal(igstRes.igst, 360);
  assert.equal(igstRes.grandTotal, 2360);
});

test('computePurchaseBreakdown preserves mobile SR numbers for server unit validation', () => {
  const input = {
    items: [{
      name: 'Samsung Galaxy S25',
      quantity: 1,
      price: 50000,
      trackingType: 'imei',
      units: [{
        srNo: 'SR1202533666',
        serialNumber: '354356420564120',
        imei2: '353778083667307'
      }]
    }]
  };

  const web = computePurchaseBreakdown(input);
  const mobile = mobileComputePurchaseBreakdown(input);

  assert.equal(web.calculatedItems[0].units[0].srNo, 'SR1202533666');
  assert.deepEqual(web, mobile);
});

test('purchase due date follows purchase date/term edits unless a custom due date was set', () => {
  const autoMeta = resolvePurchaseDueDateOnEdit({
    date: '2026-12-10',
    paymentTerm: 'Net 30 Days',
    dueDate: '2027-01-09'
  });
  assert.deepEqual(autoMeta, { dueDate: '2027-01-09', isManual: false });
  assert.deepEqual(
    mobileResolvePurchaseDueDateOnEdit({
      date: '2026-12-10',
      paymentTerm: 'Net 30 Days',
      dueDate: '2027-01-09'
    }),
    autoMeta
  );

  const manualMeta = resolvePurchaseDueDateOnEdit({
    date: '2026-12-10',
    paymentTerm: 'Net 30 Days',
    dueDate: '2026-12-31'
  });
  assert.deepEqual(manualMeta, { dueDate: '2026-12-31', isManual: true });

  assert.deepEqual(
    resolvePurchaseDueDateOnEdit({ date: '2026-12-10', paymentTerm: 'Net 30 Days' }),
    { dueDate: '2027-01-09', isManual: false }
  );

  const autoUpdated = resolvePurchaseDueDateUpdate({
    currentDate: '2026-12-10',
    currentPaymentTerm: 'Net 30 Days',
    currentDueDate: '2027-01-09T23:59:59',
    nextDate: '2026-12-20',
    nextPaymentTerm: 'Net 30 Days',
    submittedDueDate: '2027-01-09'
  });
  assert.equal(formatIsoDate(autoUpdated.dueDate), '2027-01-19');
  assert.equal(autoUpdated.isManual, false);

  const termUpdated = resolvePurchaseDueDateUpdate({
    currentDate: '2026-12-10',
    currentPaymentTerm: 'Net 30 Days',
    currentDueDate: '2027-01-09',
    nextDate: '2026-12-10',
    nextPaymentTerm: 'Net 7 Days',
    submittedDueDate: '2027-01-09'
  });
  assert.equal(formatIsoDate(termUpdated.dueDate), '2026-12-17');
  assert.equal(termUpdated.isManual, false);

  const manualKept = resolvePurchaseDueDateUpdate({
    currentDate: '2026-12-10',
    currentPaymentTerm: 'Net 30 Days',
    currentDueDate: '2026-12-31',
    nextDate: '2026-12-20',
    nextPaymentTerm: 'Net 30 Days',
    submittedDueDate: '2026-12-31'
  });
  assert.equal(formatIsoDate(manualKept.dueDate), '2026-12-31');
  assert.equal(manualKept.isManual, true);

  const manualChanged = resolvePurchaseDueDateUpdate({
    currentDate: '2026-12-10',
    currentPaymentTerm: 'Net 30 Days',
    currentDueDate: '2026-12-31',
    nextDate: '2026-12-20',
    nextPaymentTerm: 'Net 30 Days',
    submittedDueDate: '2027-01-05'
  });
  assert.equal(formatIsoDate(manualChanged.dueDate), '2027-01-05');
  assert.equal(manualChanged.isManual, true);
});

test('computePurchaseReturnBreakdown calculates debit note taxable & tax splits accurately', () => {
  const input = {
    items: [
      { id: 'p1', name: 'Almonds 1kg', quantity: 2, price: 500, discount: 100, gstRate: 12, isTaxInclusive: false },
      { id: 'p2', name: 'Raisins', quantity: 1, price: 210, discount: 0, gstRate: 5, isTaxInclusive: true }
    ],
    isInterState: true
  };

  const web = computePurchaseReturnBreakdown(input);
  const mobile = mobileComputePurchaseReturnBreakdown(input);

  // p1: (1000 - 100) = 900 taxable + 108 tax = 1008
  // p2: 210 inclusive of 5% = 200 taxable + 10 tax = 210
  assert.equal(web.subTotal, 1100);
  assert.equal(web.taxTotal, 118);
  assert.equal(web.igst, 118);
  assert.equal(web.cgst, 0);
  assert.equal(web.sgst, 0);
  assert.equal(web.grandTotal, 1218);
  assert.deepEqual(mobile, web);
});

test('computePurchaseAging and aging summary exclude drafts and bucket overdue bills', () => {
  const now = new Date('2026-11-30T10:00:00.000Z');
  const purchases = [
    { id: '1', purchaseNumber: 'PUR-1001', date: '2026-11-29', paymentTerm: 'Net 7 Days', dueAmount: 1000, grandTotal: 1000, status: 'UNPAID' }, // Current
    { id: '2', purchaseNumber: 'PUR-1002', date: '2026-11-18', paymentTerm: 'Net 7 Days', dueAmount: 2500, grandTotal: 2500, status: 'UNPAID' }, // due Nov 25 -> 5d overdue (1-7)
    { id: '3', purchaseNumber: 'PUR-1003', date: '2026-10-01', paymentTerm: 'Net 15 Days', dueAmount: 4000, grandTotal: 4000, status: 'PAID_PARTIAL' }, // due Oct 16 -> 45d (30+)
    { id: '4', purchaseNumber: 'PUR-1004', date: '2026-11-01', paymentTerm: 'Due on Receipt', dueAmount: 0, grandTotal: 5000, status: 'DRAFT' } // Draft PO excluded
  ];

  assert.equal(computePurchaseAging(purchases[3], now).bucket, 'Draft');
  assert.equal(computePurchaseAging(purchases[1], now).bucket, '1-7 Days');

  const summary = computePurchaseAgingSummary(purchases, now);
  const mobileSummary = mobileComputePurchaseAgingSummary(purchases, now);
  assert.equal(summary.totalDueCount, 3);
  assert.equal(summary.totalDueAmount, 7500);
  assert.equal(summary.overdueCount, 2);
  assert.equal(summary.overdueAmount, 6500);
  assert.deepEqual(mobileSummary, summary);
});

test('computePurchaseHistoryReport aggregates timeline, supplier ledger, item ledger & GSTR-2 ITC', () => {
  const settings = { storeName: 'DailyBikri', gstin: '24AAAAA0000A1Z5' };
  const suppliers = [
    { id: 's1', name: 'Surat Dryfruits Co', phone: '9876543210', gstin: '24BBBBB1111B1Z2', balance: 4000 }
  ];
  const products = [
    { id: 'p1', name: 'Premium Almonds', hsnCode: '0802', unit: 'kg', costPrice: 500 }
  ];
  const purchases = [
    {
      id: 'pur1',
      purchaseNumber: 'PUR-1001',
      supplierInvoiceNumber: 'SUP-88',
      date: '2026-11-25T10:00:00.000Z',
      supplier: { id: 's1', name: 'Surat Dryfruits Co', phone: '9876543210', gstin: '24BBBBB1111B1Z2' },
      items: [
        { id: 'p1', name: 'Premium Almonds', hsnCode: '0802', quantity: 10, price: 500, gstRate: 12, isTaxInclusive: false, taxAmount: 600, total: 5600 }
      ],
      subTotal: 5000,
      taxTotal: 600,
      cgst: 300,
      sgst: 300,
      igst: 0,
      grandTotal: 5600,
      paymentMode: 'Credit',
      paidAmount: 1000,
      dueAmount: 4000,
      status: 'PAID_PARTIAL'
    },
    {
      id: 'pur2',
      purchaseNumber: 'PUR-1002',
      date: '2026-11-26T10:00:00.000Z',
      supplier: { id: 'walk-in', name: 'Walk-in Supplier' },
      items: [{ id: 'p1', name: 'Premium Almonds', quantity: 2, price: 480, gstRate: 0, isTaxInclusive: false, taxAmount: 0, total: 960 }],
      subTotal: 960,
      taxTotal: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
      grandTotal: 960,
      paymentMode: 'Cash',
      paidAmount: 960,
      dueAmount: 0,
      status: 'COMPLETED'
    },
    {
      id: 'pur_draft',
      purchaseNumber: 'PUR-1003',
      date: '2026-11-27T10:00:00.000Z',
      supplier: { id: 's1', name: 'Surat Dryfruits Co' },
      items: [{ id: 'p1', name: 'Premium Almonds', quantity: 5, price: 500, total: 2500 }],
      subTotal: 2500,
      taxTotal: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
      grandTotal: 2500,
      paymentMode: 'Credit',
      paidAmount: 0,
      dueAmount: 0,
      status: 'DRAFT'
    }
  ];
  const purchaseReturns = [
    {
      id: 'pr1',
      returnNumber: 'PR-00001',
      date: '2026-11-28T10:00:00.000Z',
      originalPurchaseNumber: 'PUR-1001',
      supplier: { id: 's1', name: 'Surat Dryfruits Co', phone: '9876543210', gstin: '24BBBBB1111B1Z2' },
      items: [{ id: 'p1', name: 'Premium Almonds', quantity: 1, price: 500, gstRate: 12, isTaxInclusive: false, taxAmount: 60, total: 560 }],
      subTotal: 500,
      taxTotal: 60,
      cgst: 30,
      sgst: 30,
      igst: 0,
      grandTotal: 560,
      refundMode: 'Adjust Payable'
    }
  ];
  const purchasePayments = [
    {
      id: 'pp1',
      paymentNumber: 'PPAY-00001',
      date: '2026-11-25T10:00:00.000Z',
      supplierId: 's1',
      supplierName: 'Surat Dryfruits Co',
      purchaseNumber: 'PUR-1001',
      amount: 1000,
      method: 'UPI'
    },
    {
      id: 'pp2',
      paymentNumber: 'PPAY-00002',
      date: '2026-11-26T10:00:00.000Z',
      supplierId: 'walk-in',
      supplierName: 'Walk-in Supplier',
      purchaseNumber: 'PUR-1002',
      amount: 960,
      method: 'Cash'
    }
  ];

  const report = computePurchaseHistoryReport({
    purchases,
    purchaseReturns,
    purchasePayments,
    suppliers,
    products,
    settings,
    range: 'all'
  });

  assert.equal(report.summary.purchaseCount, 2);
  assert.equal(report.summary.draftCount, 1);
  assert.equal(report.summary.grossPurchases, 6560);
  assert.equal(report.summary.totalReturns, 560);
  assert.equal(report.summary.netPurchases, 6000);
  assert.equal(report.summary.totalPaymentsRecorded, 1960);
  assert.equal(report.summary.totalPayableDue, 4000);
  assert.equal(report.summary.totalUnitsPurchased, 12);
  assert.equal(report.summary.totalUnitsReturned, 1);

  assert.equal(report.gstr2Itc.summary.b2bCount, 1);
  assert.equal(report.gstr2Itc.summary.unregisteredCount, 1);
  assert.equal(report.gstr2Itc.summary.eligibleTotalItc, 600);
  assert.equal(report.gstr2Itc.summary.reversalItc, 60);
  assert.equal(report.gstr2Itc.summary.netEligibleItc, 540);

  assert.equal(report.itemRows.length, 1);
  assert.equal(report.itemRows[0].qtyPurchased, 12);
  assert.equal(report.itemRows[0].qtyReturned, 1);
  assert.equal(report.itemRows[0].netQty, 11);
  assert.equal(report.timelineRows.length, 5); // 2 purchases + 1 return + 2 payments

  // Verify Mobile parity
  const mobileReport = mobileComputePurchaseHistoryReport({
    purchases,
    purchaseReturns,
    purchasePayments,
    suppliers,
    products,
    settings,
    range: 'all'
  });
  assert.deepEqual(mobileReport.summary, report.summary);
  assert.deepEqual(mobileReport.gstr2Itc.summary, report.gstr2Itc.summary);
});

test('Purchase Management routes, role permissions, and live-sync scopes are aligned across web and mobile', () => {
  const purchaseRoutes = [
    'purchase-entry',
    'purchase-invoices',
    'purchase-return',
    'purchase-payment',
    'purchase-history'
  ];

  for (const r of purchaseRoutes) {
    assert.ok(VALID_ROUTES.includes(r), `${r} must be in VALID_ROUTES`);
    assert.equal(getRequestedRouteFromLocation(`/${r}`, ''), r);
    assert.equal(isTabAllowedForRole(r, 'admin'), true);
    assert.equal(isTabAllowedForRole(r, 'manager'), true);
    assert.equal(mobileIsTabAllowedForRole(r, 'admin'), true);
    assert.equal(mobileIsTabAllowedForRole(r, 'manager'), true);
    assert.equal(isTabAllowedForRole(r, 'cashier'), false);
    assert.equal(mobileIsTabAllowedForRole(r, 'cashier'), false);
  }

  // Accountant can access invoices, returns, payments & history (not entry)
  assert.equal(isTabAllowedForRole('purchase-entry', 'accountant'), false);
  assert.equal(isTabAllowedForRole('purchase-invoices', 'accountant'), true);
  assert.equal(isTabAllowedForRole('purchase-return', 'accountant'), true);
  assert.equal(isTabAllowedForRole('purchase-payment', 'accountant'), true);
  assert.equal(isTabAllowedForRole('purchase-history', 'accountant'), true);
  assert.equal(resolveAllowedTab('purchase-entry', 'cashier'), 'pos');
  assert.equal(resolvePostLoginRoute('purchase-invoices', 'admin'), 'purchase-invoices');

  // Sync domains
  for (const domain of ['suppliers', 'purchases', 'purchaseReturns', 'purchasePayments']) {
    assert.ok(ALL_SYNC_DOMAINS.includes(domain), `${domain} missing from ALL_SYNC_DOMAINS`);
  }
  assert.ok(resolveSyncDomainsForScope('purchases').includes('products'));
  assert.ok(resolveSyncDomainsForTab('purchase-history').includes('purchaseReturns'));
});

test('Purchase Management Mongoose models and server service exports are valid', () => {
  assert.equal(Supplier.modelName, 'Supplier');
  assert.equal(SupplierLedgerEntry.modelName, 'SupplierLedgerEntry');
  assert.equal(Purchase.modelName, 'Purchase');
  assert.equal(PurchaseReturn.modelName, 'PurchaseReturn');
  assert.equal(PurchasePayment.modelName, 'PurchasePayment');

  assert.equal(Settings.schema.path('purchasePrefix').defaultValue, 'PUR');
  assert.equal(Settings.schema.path('purchaseCounter').defaultValue, 1000);

  assert.equal(typeof createPurchaseForUser, 'function');
  assert.equal(typeof updatePurchaseForUser, 'function');
  assert.equal(typeof deletePurchaseForUser, 'function');
  assert.equal(typeof recordPurchasePaymentForUser, 'function');
  assert.equal(typeof deletePurchasePaymentForUser, 'function');
  assert.equal(typeof createPurchaseReturnForUser, 'function');
  assert.equal(typeof deletePurchaseReturnForUser, 'function');
});
