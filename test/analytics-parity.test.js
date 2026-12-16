import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  buildSelectedItemLedgerExport,
  computeItemLedgerReport,
  formatCsvBarcodeCell,
} from '../shared/itemLedger.js';
import { computeRojgarAttendanceReport } from '../shared/rojgarAutomation.js';
import { buildTableXlsxBlob } from '../src/utils/spreadsheet.js';
import {
  applyExcelColumnFormats,
  buildSelectedItemLedgerExport as mobileBuildSelectedItemLedgerExport,
  computeDashboardMetrics,
  computeReportData,
  formatCsvBarcodeCell as mobileFormatCsvBarcodeCell,
  getProductUnitCost,
  getVariantUnitCost,
  isLowStockProduct,
} from '../mobile/src/utils/analytics.ts';
import { computeRojgarAttendanceReport as mobileComputeRojgarAttendanceReport } from '../mobile/src/utils/rojgarAutomation.ts';

test('mobile analytics matches desktop Dashboard profit, low stock, khata due, valuation & payment split', () => {
  const products = [
    {
      id: 'p1',
      name: 'Cotton Bedsheet',
      category: 'Bedding',
      sellingPrice: 1200,
      costPrice: 0,
      wholesalePrice: 700,
      stock: 8,
      minStockAlert: 10,
      trackQuantity: true,
    },
    {
      id: 'p2',
      name: 'Pillow Cover Set',
      category: 'Bedding',
      sellingPrice: 500,
      costPrice: 300,
      wholesalePrice: 0,
      stock: 4,
      trackQuantity: false, // Untracked items should NOT trigger low stock alert
    },
    {
      id: 'p3',
      name: 'Kurta',
      category: 'Apparel',
      sellingPrice: 1500,
      costPrice: 900,
      stock: 20,
      hasVariants: true,
      variants: [
        { id: 'v1', title: 'M', sellingPrice: 1500, stock: 10, costPrice: 950 },
        { id: 'v2', title: 'L', sellingPrice: 1500, stock: 10, costPrice: 0 },
      ],
    },
  ];

  const invoices = [
    // Item sold with costPrice: 0 on invoice -> must fall back to product.wholesalePrice (700)
    {
      id: 'inv1',
      invoiceNumber: 'INV-1001',
      date: '2026-11-28T09:00:00.000Z',
      customer: { id: 'c1', name: 'Vikas', phone: '8866789879' },
      items: [{ id: 'p1', name: 'Cotton Bedsheet', quantity: 2, price: 1200, costPrice: 0, total: 2400 }],
      grandTotal: 2400,
      paymentMode: 'Udhaar',
      paidAmount: 0,
      dueAmount: 2400,
    },
    // Custom item with costPrice: 0 (no product cost) -> full revenue contributes to totalSales - totalCost
    {
      id: 'inv2',
      invoiceNumber: 'INV-1002',
      date: '2026-11-27T09:00:00.000Z',
      customer: { id: '', name: '' },
      items: [{ id: '', name: 'Tailoring Service', quantity: 1, price: 500, costPrice: 0, total: 500 }],
      grandTotal: 500,
      paymentMode: 'Cash',
      paidAmount: 500,
      dueAmount: 0,
    },
    // Variant item with missing item.costPrice -> falls back to variant cost (950) and parent cost (900)
    {
      id: 'inv3',
      invoiceNumber: 'INV-1003',
      date: '2026-11-26T09:00:00.000Z',
      customer: { id: 'c1', name: 'Vikas', phone: '8866789879' },
      items: [
        { id: 'p3', variantId: 'v1', name: 'Kurta (M)', quantity: 1, price: 1500, costPrice: 0, total: 1500 },
        { id: 'p3', variantId: 'v2', name: 'Kurta (L)', quantity: 1, price: 1500, costPrice: 0, total: 1500 },
      ],
      grandTotal: 2800, // Includes ₹200 invoice-level discount
      discount: 200,
      paymentMode: 'Partial',
      paidAmount: 1000,
      dueAmount: 1800,
    },
  ];

  const customers = [
    { id: 'c1', name: 'Vikas', phone: '8866789879', balance: 4200 },
  ];

  assert.equal(getProductUnitCost(products[0]), 700);
  assert.equal(getVariantUnitCost(products[2].variants[0], products[2]), 950);
  assert.equal(getVariantUnitCost(products[2].variants[1], products[2]), 900);
  assert.equal(isLowStockProduct(products[0]), true);
  assert.equal(isLowStockProduct(products[1]), false);
  assert.equal(isLowStockProduct(products[2]), false);

  const metrics = computeDashboardMetrics({
    products,
    invoices,
    customers,
    range: 'all',
    now: new Date('2026-11-28T10:00:00.000Z'),
  });

  // Total sales = 2400 + 500 + 2800 = 5700
  assert.equal(metrics.sales, 5700);
  // Total cost = (2 * 700) + 0 + 950 + 900 = 3250
  assert.equal(metrics.totalCost, 3250);
  // Net profit = 5700 - 3250 = 2450
  assert.equal(metrics.profit, 2450);
  assert.equal(metrics.count, 3);
  assert.equal(metrics.lowStock.length, 1);
  assert.equal(metrics.pendingUdhaar, 4200);
  // Valuation = (8 * 700) + (4 * 300) + (20 * 900) = 5600 + 1200 + 18000 = 24800
  assert.equal(metrics.stockValuation, 24800);
  // Payment split: Cash = 500 + 1000 = 1500, Udhaar = 2400 + 1800 = 4200
  assert.equal(metrics.split.Cash, 1500);
  assert.equal(metrics.split.Udhaar, 4200);
});

test('mobile reports align stock cost valuation, item net sales after returns, and customer matching', () => {
  const products = [
    {
      id: 'p1',
      name: 'Cotton Bedsheet',
      category: 'Bedding',
      sellingPrice: 1200,
      costPrice: 0,
      wholesalePrice: 700,
      stock: 8,
      minStockAlert: 10,
      trackQuantity: true,
    },
  ];
  const invoices = [
    {
      id: 'inv1',
      invoiceNumber: 'INV-1001',
      date: '2026-11-28T09:00:00.000Z',
      customer: { id: '', name: 'Vikas', phone: '+91 88667-89879' },
      items: [
        {
          id: 'p1',
          name: 'Cotton Bedsheet',
          quantity: 3,
          price: 1200,
          costPrice: 0,
          isTaxInclusive: false,
          taxAmount: 180,
          total: 3600,
        },
      ],
      grandTotal: 3780,
      paymentMode: 'Udhaar',
      paidAmount: 0,
      dueAmount: 3780,
    },
  ];
  const sellReturns = [
    {
      id: 'sr1',
      returnNumber: 'SR-00001',
      date: '2026-11-28T10:00:00.000Z',
      originalInvoiceNumber: 'INV-1001',
      customer: { id: 'c1', name: 'Vikas', phone: '8866789879' },
      items: [{ id: 'p1', name: 'Cotton Bedsheet', quantity: 1, price: 1200, costPrice: 700, total: 1260 }],
      grandTotal: 1260,
      refundMode: 'Adjust Khata',
    },
  ];
  const customers = [{ id: 'c1', name: 'Vikas', phone: '8866789879', balance: 2520 }];

  const report = computeReportData({
    products,
    invoices,
    sellReturns,
    customers,
    range: 'all',
  });

  assert.equal(report.stockRows[0].costPrice, 700);
  assert.equal(report.stockRows[0].stockValueCost, 5600);
  assert.equal(report.stockRows[0].lowStock, true);
  assert.equal(report.stockSummary.totalItems, 1);
  assert.equal(report.stockSummary.totalStock, 8);
  assert.equal(report.stockSummary.totalCostValuation, 5600);
  assert.equal(report.stockSummary.totalRetailValuation, 9600);
  assert.equal(report.stockSummary.lowStockCount, 1);
  assert.equal(report.stockSummary.outOfStockCount, 0);

  assert.equal(report.itemLedgerRows.length, 1);
  assert.equal(report.itemLedgerRows[0].qtySold, 2); // 3 sold - 1 returned
  assert.equal(report.itemLedgerRows[0].revenue, 2520); // (3600 + 180) - 1260
  assert.equal(report.itemLedgerRows[0].profit, 1120); // 2520 - (3*700 - 1*700)
  assert.equal(report.itemLedgerSummary.totalSoldUnits, 3);
  assert.equal(report.itemLedgerSummary.totalReturnedUnits, 1);
  assert.equal(report.itemLedgerSummary.totalItemRevenue, 2520);
  assert.equal(report.itemLedgerSummary.totalItemProfit, 1120);

  assert.equal(report.sellReturnSummary.totalReturnsCount, 1);
  assert.equal(report.sellReturnSummary.totalReturnedUnits, 1);
  assert.equal(report.sellReturnSummary.totalRefundAmount, 1260);

  assert.equal(report.customerRows[0].invoicesCount, 1); // Matched by normalized phone!
  assert.equal(report.customerRows[0].totalBilled, 3780);
  assert.equal(report.customerRows[0].dueInvoicesCount, 1);
  assert.equal(report.itemLedgerRows[0].matchedBills.length, 2); // 1 SALE + 1 RETURN
  assert.equal(report.itemLedgerRows[0].matchedBills[0].entryType, 'RETURN');
  assert.equal(report.customerLedgerSummary.totalCustomers, 1);
  assert.equal(report.customerLedgerSummary.totalOutstandingBalance, 2520);
  assert.equal(report.customerLedgerSummary.customersWithDue, 1);
  assert.equal(report.customerLedgerSummary.periodActiveCustomers, 1);

  const customMetrics = computeDashboardMetrics({
    products,
    invoices,
    customers,
    range: 'custom',
    customStartDate: '2026-11-28',
    customEndDate: '2026-11-28',
  });
  assert.equal(customMetrics.count, 1);
  assert.equal(customMetrics.sales, 3780);
  assert.equal(customMetrics.ledgerReportList[0].periodBillsCount, 1);
  assert.equal(customMetrics.ledgerReportList[0].periodSales, 3780);
});

test('Item Ledger includes purchases (excluding drafts) and purchase returns without double-counting duplicate names', () => {
  const products = [
    {
      id: 'p_bed_1',
      name: 'Double Bed Pure Cotton Bedsheet',
      barcode: '6984598222389',
      category: 'Bedding',
      sellingPrice: 799,
      costPrice: 550,
      stock: 13,
      unit: 'pcs',
    },
    {
      id: 'p_bed_2',
      name: 'Double Bed Pure Cotton Bedsheet',
      barcode: '7326993645017',
      category: 'Bedding',
      sellingPrice: 799,
      costPrice: 550,
      stock: 0,
      unit: 'pcs',
    },
    {
      id: 'p_almonds',
      name: 'Almonds 1kg',
      barcode: '8900001112223',
      category: 'Grocery',
      sellingPrice: 900,
      costPrice: 600,
      stock: 8,
      unit: 'kg',
    },
  ];

  const invoices = [
    {
      id: 'inv1',
      invoiceNumber: 'INV-1011',
      date: '2026-11-29T10:00:00.000Z',
      customer: { id: '', name: '' },
      items: [{ id: 'p_bed_1', name: 'Double Bed Pure Cotton Bedsheet', quantity: 3, price: 799, costPrice: 550, total: 2397 }],
      grandTotal: 2397,
      paymentMode: 'Cash',
      paidAmount: 2397,
      dueAmount: 0,
    },
  ];

  const sellReturns = [
    {
      id: 'sr1',
      returnNumber: 'SR-00001',
      date: '2026-11-29T12:00:00.000Z',
      originalInvoiceNumber: 'INV-1011',
      customer: { id: '', name: '' },
      items: [{ id: 'p_bed_1', name: 'Double Bed Pure Cotton Bedsheet', quantity: 1, price: 799, costPrice: 550, total: 799 }],
      subTotal: 799,
      taxTotal: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
      grandTotal: 799,
      refundMode: 'Cash',
    },
  ];

  const purchases = [
    {
      id: 'pur1',
      purchaseNumber: 'PUR-1001',
      supplierInvoiceNumber: 'SUP-42',
      date: '2026-11-28T09:00:00.000Z',
      supplier: { id: 'sup1', name: 'Surat Textile Mills' },
      items: [
        { id: 'p_bed_1', name: 'Double Bed Pure Cotton Bedsheet', quantity: 10, price: 500, total: 5000 },
        { id: 'p_almonds', name: 'Almonds 1kg', quantity: 10, price: 600, total: 6000 },
      ],
      subTotal: 11000,
      taxTotal: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
      discount: 0,
      grandTotal: 11000,
      paymentMode: 'Credit',
      paidAmount: 0,
      dueAmount: 11000,
      status: 'UNPAID',
    },
    {
      id: 'pur_draft',
      purchaseNumber: 'PUR-1002',
      date: '2026-11-30T09:00:00.000Z',
      supplier: { id: 'sup1', name: 'Surat Textile Mills' },
      items: [{ id: 'p_bed_2', name: 'Double Bed Pure Cotton Bedsheet', quantity: 50, price: 500, total: 25000 }],
      subTotal: 25000,
      taxTotal: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
      discount: 0,
      grandTotal: 25000,
      paymentMode: 'Credit',
      paidAmount: 0,
      dueAmount: 0,
      status: 'DRAFT',
    },
  ];

  const purchaseReturns = [
    {
      id: 'pr1',
      returnNumber: 'PR-00001',
      date: '2026-11-30T11:00:00.000Z',
      originalPurchaseNumber: 'PUR-1001',
      supplier: { id: 'sup1', name: 'Surat Textile Mills' },
      items: [{ id: 'p_almonds', name: 'Almonds 1kg', quantity: 2, price: 600, total: 1200 }],
      subTotal: 1200,
      taxTotal: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
      grandTotal: 1200,
      refundMode: 'Adjust Payable',
    },
  ];

  const webReport = computeItemLedgerReport({
    products,
    invoices,
    sellReturns,
    purchases,
    purchaseReturns,
    includeInactive: true,
  });

  // Duplicate-named product p_bed_2 must NOT inherit p_bed_1's sales/purchases, and DRAFT pur_draft is excluded
  const bed1 = webReport.rows.find((r) => r.id === 'p_bed_1');
  const bed2 = webReport.rows.find((r) => r.id === 'p_bed_2');
  const almonds = webReport.rows.find((r) => r.id === 'p_almonds');

  assert.ok(bed1 && bed2 && almonds);
  assert.equal(bed1.qtySold, 3);
  assert.equal(bed1.qtyReturned, 1);
  assert.equal(bed1.netQtySold, 2);
  assert.equal(bed1.qtyPurchased, 10);
  assert.equal(bed1.netPurchaseSpend, 5000);
  assert.equal(bed1.matchedBills.length, 3); // 1 SALE + 1 RETURN + 1 PURCHASE

  assert.equal(bed2.hasActivity, false);
  assert.equal(bed2.qtySold, 0);
  assert.equal(bed2.qtyPurchased, 0);
  assert.equal(bed2.matchedBills.length, 0);

  // Purchase-only + purchase-return item still shows as active with netQtyPurchased = 8 and netSpend = 4800
  assert.equal(almonds.hasActivity, true);
  assert.equal(almonds.qtyPurchased, 10);
  assert.equal(almonds.qtyPurchaseReturned, 2);
  assert.equal(almonds.netQtyPurchased, 8);
  assert.equal(almonds.netPurchaseSpend, 4800);
  assert.equal(almonds.matchedBills.length, 2);
  assert.equal(almonds.matchedBills[0].entryType, 'PURCHASE_RETURN');
  assert.equal(almonds.matchedBills[0].docObj._docKind, 'return');
  assert.equal(almonds.matchedBills[1].entryType, 'PURCHASE');
  assert.equal(almonds.matchedBills[1].docObj._docKind, 'purchase');

  assert.equal(webReport.summary.totalPurchasedUnits, 20);
  assert.equal(webReport.summary.totalPurchaseReturnedUnits, 2);
  assert.equal(webReport.summary.totalPurchaseSpend, 9800);
  assert.equal(webReport.summary.activeSoldItemsCount, 2);
  assert.equal(webReport.summary.purchasesCount, 1);
  assert.equal(webReport.summary.purchaseReturnsCount, 1);

  // Entry type filter
  const purReturnOnly = computeItemLedgerReport({
    products,
    invoices,
    sellReturns,
    purchases,
    purchaseReturns,
    entryTypeFilter: 'PURCHASE_RETURN',
    includeInactive: true,
  });
  assert.equal(purReturnOnly.rows.length, 1);
  assert.equal(purReturnOnly.rows[0].id, 'p_almonds');

  // Verify exact Web vs Mobile parity
  const mobileReport = computeReportData({
    products,
    invoices,
    sellReturns,
    purchases,
    purchaseReturns,
    customers: [],
    range: 'all',
  });
  assert.equal(mobileReport.itemLedgerRows.length, 2); // Only active items on mobile
  assert.equal(mobileReport.itemLedgerSummary.totalPurchasedUnits, webReport.summary.totalPurchasedUnits);
  assert.equal(mobileReport.itemLedgerSummary.totalPurchaseReturnedUnits, webReport.summary.totalPurchaseReturnedUnits);
  assert.equal(mobileReport.itemLedgerSummary.totalPurchaseSpend, webReport.summary.totalPurchaseSpend);
  assert.equal(mobileReport.itemLedgerSummary.totalItemRevenue, webReport.summary.totalItemRevenue);
  assert.equal(mobileReport.itemLedgerSummary.totalItemProfit, webReport.summary.totalItemProfit);
  assert.equal(mobileReport.itemLedgerSummary.purchasesCount, webReport.summary.purchasesCount);
  assert.equal(mobileReport.itemLedgerSummary.purchaseReturnsCount, webReport.summary.purchaseReturnsCount);
});

test('mobile stockRows include variant stock metadata and match variant search queries', () => {
  const products = [
    {
      id: 'p_var',
      name: 'Polo T-Shirt',
      category: 'Apparel',
      barcode: '111000',
      sellingPrice: 699,
      costPrice: 350,
      stock: 15,
      hasVariants: true,
      variants: [
        { id: 'v1', title: 'Navy / M', barcode: '111001', sku: 'POLO-NM', sellingPrice: 699, stock: 10 },
        { id: 'v2', title: 'Olive / L', barcode: '111002', sku: 'POLO-OL', sellingPrice: 699, stock: 5 }
      ]
    }
  ];

  const byVariantTitle = computeReportData({ products, query: 'olive' });
  assert.equal(byVariantTitle.stockRows.length, 1);
  assert.equal(byVariantTitle.stockRows[0].hasVariants, true);
  assert.equal(byVariantTitle.stockRows[0].variants.length, 2);
  assert.equal(byVariantTitle.stockRows[0].variants[1].stock, 5);

  const byVariantSku = computeReportData({ products, query: 'POLO-NM' });
  assert.equal(byVariantSku.stockRows.length, 1);
});

test('Opening stock from ItemMaster appears in Item Ledger, carries forward across date windows, and exports cleanly for selected items', () => {
  const products = [
    {
      id: 'p_open_1',
      name: 'Basmati Rice 5kg',
      category: 'Grocery',
      barcode: '8901112223334',
      unit: 'pkt',
      sellingPrice: 550,
      costPrice: 400,
      wholesalePrice: 400,
      stock: 22,
      openingStock: 25,
      openingStockDate: '2026-12-01T10:00:00.000Z',
    },
    {
      id: 'p_open_var',
      name: 'Cotton Kurta',
      category: 'Apparel',
      barcode: '8902223334445',
      unit: 'pcs',
      sellingPrice: 999,
      costPrice: 600,
      stock: 15,
      openingStock: 15,
      openingStockDate: '2026-12-05T10:00:00.000Z',
      hasVariants: true,
      variants: [
        { id: 'v1', title: 'Red / M', sellingPrice: 999, costPrice: 580, stock: 10, openingStock: 10 },
        { id: 'v2', title: 'Blue / L', sellingPrice: 999, costPrice: 620, stock: 5, openingStock: 5 },
      ],
    },
    {
      id: 'p_zero',
      name: 'Zero Stock Item',
      category: 'General',
      barcode: '8909999999999',
      unit: 'pcs',
      sellingPrice: 100,
      costPrice: 50,
      stock: 0,
      openingStock: 0,
    },
  ];

  const purchases = [
    {
      id: 'pur_dec3',
      purchaseNumber: 'PUR-301',
      date: '2026-12-03T09:00:00.000Z',
      supplier: { id: 'sup1', name: 'Grain Traders' },
      items: [{ id: 'p_open_1', name: 'Basmati Rice 5kg', quantity: 5, price: 410, total: 2050 }],
      grandTotal: 2050,
      paymentMode: 'Cash',
      status: 'COMPLETED',
    },
  ];

  const invoices = [
    {
      id: 'inv_dec7',
      invoiceNumber: 'INV-701',
      date: '2026-12-07T11:00:00.000Z',
      customer: { id: 'c1', name: 'Asha' },
      items: [{ id: 'p_open_1', name: 'Basmati Rice 5kg', quantity: 8, price: 550, costPrice: 400, total: 4400 }],
      grandTotal: 4400,
      paymentMode: 'Cash',
    },
  ];

  // 1. Full All-Time Item Ledger across Web & Mobile
  const webAll = computeItemLedgerReport({
    products,
    invoices,
    purchases,
    includeInactive: true,
  });
  const mobileAll = computeReportData({
    products,
    invoices,
    purchases,
    range: 'all',
    now: new Date('2026-12-07T12:00:00.000Z'),
  });

  const riceWeb = webAll.rows.find((r) => r.id === 'p_open_1');
  const riceMob = mobileAll.itemLedgerRows.find((r) => r.id === 'p_open_1');
  assert.ok(riceWeb && riceMob);
  assert.equal(riceWeb.openingQty, 25);
  assert.equal(riceWeb.openingCount, 1);
  assert.equal(riceWeb.netStockMovement, 22); // 25 + 5 - 8 = 22
  assert.equal(riceWeb.hasActivity, true);
  assert.equal(riceWeb.matchedBills.length, 3); // SALE (Dec 7), PURCHASE (Dec 3), OPENING (Dec 1)
  assert.equal(riceWeb.matchedBills[2].entryType, 'OPENING');
  assert.equal(riceWeb.matchedBills[2].quantity, 25);
  assert.equal(riceWeb.matchedBills[2].total, 10000);

  assert.equal(riceMob.openingQty, 25);
  assert.equal(riceMob.netStockMovement, 22);
  assert.equal(mobileAll.itemLedgerSummary.totalOpeningUnits, webAll.summary.totalOpeningUnits);
  assert.equal(mobileAll.itemLedgerSummary.totalOpeningUnits, 40); // 25 + 15

  // Variant product with only Opening Stock (no sales/purchases yet) appears on Mobile and Web with 2 OPENING entries
  const kurtaMob = mobileAll.itemLedgerRows.find((r) => r.id === 'p_open_var');
  assert.ok(kurtaMob);
  assert.equal(kurtaMob.openingQty, 15);
  assert.equal(kurtaMob.openingCount, 2);
  assert.equal(kurtaMob.matchedBills[0].variantTitle, 'Red / M');
  assert.equal(kurtaMob.matchedBills[1].variantTitle, 'Blue / L');

  // Filter by OPENING entry type
  const openingOnly = computeItemLedgerReport({
    products,
    invoices,
    purchases,
    entryTypeFilter: ['OPENING'],
    includeInactive: true,
  });
  assert.equal(openingOnly.rows.length, 2);

  // 2. Selected Item Ledger Export (All Time) -> chronological running stock matches 25 -> 30 -> 22
  const singleExportWeb = buildSelectedItemLedgerExport({
    items: [riceWeb],
    rangeLabel: 'All Time',
    now: new Date('2026-12-07T12:00:00.000Z'),
  });
  const singleExportMob = mobileBuildSelectedItemLedgerExport({
    items: [riceMob],
    rangeLabel: 'All Time',
    now: new Date('2026-12-07T12:00:00.000Z'),
  });
  assert.equal(singleExportWeb.filename, 'Item_Ledger_Basmati_Rice_5kg_2026-12-07.csv');
  assert.equal(singleExportWeb.csv, singleExportMob.csv);
  assert.equal(singleExportWeb.rows.length, 3);
  assert.equal(singleExportWeb.rows[0][5], 'Opening Stock');
  assert.equal(singleExportWeb.rows[0][10], 25); // In Qty
  assert.equal(singleExportWeb.rows[0][12], 25); // Running Stock
  assert.equal(singleExportWeb.rows[1][5], 'Purchase');
  assert.equal(singleExportWeb.rows[1][10], 5);
  assert.equal(singleExportWeb.rows[1][12], 30);
  assert.equal(singleExportWeb.rows[2][5], 'Sale');
  assert.equal(singleExportWeb.rows[2][11], 8); // Out Qty
  assert.equal(singleExportWeb.rows[2][12], 22);

  // 3. Date-filtered Today (2026-12-07) carries prior Opening (25) + Purchase (5) = B/F 30
  const todayStart = new Date(2026, 11, 7, 0, 0, 0, 0);
  const todayEnd = new Date(2026, 11, 7, 23, 59, 59, 999);
  const webToday = computeItemLedgerReport({
    products,
    invoices: invoices.filter((inv) => new Date(inv.date) >= todayStart),
    purchases: [],
    allInvoices: invoices,
    allPurchases: purchases,
    dateStart: todayStart,
    dateEnd: todayEnd,
    includeInactive: true,
  });
  const riceToday = webToday.rows.find((r) => r.id === 'p_open_1');
  assert.equal(riceToday.priorOpeningStock, 30);
  assert.equal(riceToday.openingQty, 0);
  const todayExport = buildSelectedItemLedgerExport({
    items: [riceToday, webAll.rows.find((r) => r.id === 'p_zero')],
    rangeLabel: 'Today',
    now: new Date('2026-12-07T12:00:00.000Z'),
  });
  assert.equal(todayExport.filename, 'Selected_Item_Ledger_2_Items_2026-12-07.csv');
  assert.equal(todayExport.rows[0][5], 'Opening B/F');
  assert.equal(todayExport.rows[0][10], 30);
  assert.equal(todayExport.rows[0][12], 30);
  assert.equal(todayExport.rows[1][5], 'Sale');
  assert.equal(todayExport.rows[1][12], 22);
  assert.equal(todayExport.rows[2][5], 'No Activity');
});

test('CSV and Excel (.xlsx) ledger & stock exports preserve leading-zero and long numeric barcodes without General scientific notation', async () => {
  // 1. Direct barcode formatter parity (Web & Mobile)
  const samples = [
    ['0123456789012', '="0123456789012"'],
    ['8901234567890', '="8901234567890"'],
    ['890123456789012345', '="890123456789012345"'],
    ['00042', '="00042"'],
    ['SKU-ABC-01', 'SKU-ABC-01'],
    ['', ''],
    [null, ''],
  ];
  for (const [input, expected] of samples) {
    assert.equal(formatCsvBarcodeCell(input), expected);
    assert.equal(mobileFormatCsvBarcodeCell(input), expected);
  }

  // 2. Selected Item Ledger Export (Web & Mobile parity)
  const items = [
    {
      id: 'item_lead_zero',
      name: 'Barcode Zero Pack',
      category: 'Grocery',
      barcode: '0123456789012',
      unit: 'pcs',
      currentStock: 10,
      priorOpeningStock: 0,
      matchedBills: [
        {
          entryType: 'SALE',
          stockDirection: 'OUT',
          docNumber: '00091',
          docId: 'inv_1',
          date: '2026-12-07T10:00:00.000Z',
          customerName: 'Asha',
          partyName: 'Asha',
          quantity: 2,
          price: 125.5,
          total: 251,
          mode: 'Cash',
        },
      ],
    },
    {
      id: 'item_long',
      name: 'Long Barcode Box',
      category: 'FMCG',
      barcode: '890123456789012345',
      unit: 'pcs',
      currentStock: 5,
      priorOpeningStock: 0,
      matchedBills: [],
    },
    {
      id: 'item_alpha',
      name: 'Alpha SKU Item',
      category: 'General',
      barcode: 'SKU-007',
      unit: 'pcs',
      currentStock: 0,
      priorOpeningStock: 0,
      matchedBills: [],
    },
  ];

  const webExport = buildSelectedItemLedgerExport({
    items,
    rangeLabel: 'All Time',
    now: new Date('2026-12-07T12:00:00.000Z'),
  });
  const mobExport = mobileBuildSelectedItemLedgerExport({
    items,
    rangeLabel: 'All Time',
    now: new Date('2026-12-07T12:00:00.000Z'),
  });

  assert.equal(webExport.csv, mobExport.csv);
  assert.equal(webExport.xlsxFilename, 'Selected_Item_Ledger_3_Items_2026-12-07.xlsx');
  assert.equal(mobExport.xlsxFilename, webExport.xlsxFilename);
  assert.equal(webExport.barcodeColumnIndex, 2);

  // Raw rows keep unescaped barcode strings while CSV wraps numeric barcodes with ="..."
  assert.equal(webExport.rows[0][2], '0123456789012');
  assert.equal(webExport.rows[1][2], '890123456789012345');
  assert.equal(webExport.rows[2][2], 'SKU-007');
  assert.ok(webExport.csv.includes('"=""0123456789012"""'));
  assert.ok(webExport.csv.includes('"=""890123456789012345"""'));
  assert.ok(webExport.csv.includes('"SKU-007"'));
  assert.ok(!webExport.csv.includes('"=""SKU-007"""'));

  // 3. Verify Web .xlsx workbook sets Text format (@) on Barcode column (not General)
  const XLSXMod = await import('../mobile/node_modules/xlsx/xlsx.mjs');
  const XLSX = XLSXMod.default || XLSXMod;

  const webBlob = await buildTableXlsxBlob({
    headers: webExport.headers,
    rows: webExport.rows,
    sheetName: 'Item Ledger',
    columnWidths: [26, 16, 20, 10, 13, 15, 16, 18, 24, 16, 12, 12, 14, 12, 14, 12],
    textColumnIndexes: [webExport.barcodeColumnIndex, 6],
    numberFormatMap: { 13: '0.00', 14: '0.00' },
  });
  const webBuf = Buffer.from(await webBlob.arrayBuffer());
  const webWb = XLSX.read(webBuf, { type: 'buffer', cellNF: true });
  const webSheet = webWb.Sheets['Item Ledger'];

  assert.equal(webSheet.C2.t, 's');
  assert.equal(webSheet.C2.v, '0123456789012');
  assert.equal(webSheet.C2.z, '@');
  assert.equal(webSheet.C3.t, 's');
  assert.equal(webSheet.C3.v, '890123456789012345');
  assert.equal(webSheet.C3.z, '@');
  assert.equal(webSheet.G2.t, 's');
  assert.equal(webSheet.G2.v, '00091');
  assert.equal(webSheet.G2.z, '@');
  assert.equal(webSheet.N2.t, 'n');
  assert.equal(webSheet.N2.v, 125.5);
  assert.equal(webSheet.N2.z, '0.00');

  // 4. Verify Mobile SheetJS helper applies identical Text (@) format on Barcode column
  const mobWs = XLSX.utils.aoa_to_sheet([mobExport.headers, ...mobExport.rows]);
  applyExcelColumnFormats(mobWs, {
    rowCount: mobExport.rows.length,
    columnWidths: [26, 16, 20, 10, 13, 15, 16, 18, 24, 16, 12, 12, 14, 12, 14, 12],
    textColumnIndexes: [mobExport.barcodeColumnIndex, 6],
    numberFormatMap: { 13: '0.00', 14: '0.00' },
  });
  const mobWb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(mobWb, mobWs, 'Item Ledger');
  const mobBuf = XLSX.write(mobWb, { type: 'buffer', bookType: 'xlsx' });
  const mobWbRead = XLSX.read(mobBuf, { type: 'buffer', cellNF: true });
  const mobSheet = mobWbRead.Sheets['Item Ledger'];

  assert.equal(mobSheet.C2.t, 's');
  assert.equal(mobSheet.C2.v, '0123456789012');
  assert.equal(mobSheet.C2.z, '@');
  assert.equal(mobSheet.C3.t, 's');
  assert.equal(mobSheet.C3.v, '890123456789012345');
  assert.equal(mobSheet.C3.z, '@');
  assert.equal(mobSheet.G2.t, 's');
  assert.equal(mobSheet.G2.v, '00091');
  assert.equal(mobSheet.G2.z, '@');
  assert.equal(mobSheet.N2.t, 'n');
  assert.equal(mobSheet.N2.v, 125.5);
  assert.equal(mobSheet.N2.z, '0.00');

  // 5. Structural check: Web and Mobile ReportsScreen both wire CSV & Excel exports for Stock & Item Ledger
  const webReportsSrc = fs.readFileSync(path.resolve('src/components/ReportsScreen.jsx'), 'utf8');
  const mobReportsSrc = fs.readFileSync(path.resolve('mobile/src/screens/ReportsScreen.tsx'), 'utf8');
  assert.match(webReportsSrc, /formatCsvBarcodeCell/);
  assert.match(webReportsSrc, /buildTableXlsxBlob/);
  assert.match(webReportsSrc, /handleExportStockXlsx/);
  assert.match(webReportsSrc, /handleExportItemLedgerXlsx/);
  assert.match(webReportsSrc, /handleExportSelectedItemLedgerXlsx/);

  assert.match(mobReportsSrc, /formatCsvBarcodeCell/);
  assert.match(mobReportsSrc, /applyExcelColumnFormats/);
  assert.match(mobReportsSrc, /handleExportXlsx/);
  assert.match(mobReportsSrc, /handleExportSelectedItemLedgerXlsx/);
  assert.match(mobReportsSrc, /'Item',\s*\n\s*'Category',\s*\n\s*'Barcode'/);
});

test('Selected Item Ledger Export includes Opening Stock for legacy and edited variant products without double-counting purchases', () => {
  const products = [
    // Legacy variant item created before openingStock existed (openingStock=0, variants[].openingStock=0)
    // Started with S=10, M=20; sold 3 of S (S.stock=7) and purchased 5 of M (M.stock=25) -> total current=32
    {
      id: 'p_legacy_var',
      name: 'Denim Jacket',
      category: 'Apparel',
      barcode: '8905556667771',
      unit: 'pcs',
      sellingPrice: 1499,
      costPrice: 800,
      wholesalePrice: 800,
      stock: 32,
      openingStock: 0,
      createdAt: '2026-12-01T10:00:00.000Z',
      hasVariants: true,
      variants: [
        { id: 'var_s', title: 'Blue / S', sellingPrice: 1499, costPrice: 780, stock: 7, openingStock: 0 },
        { id: 'var_m', title: 'Blue / M', sellingPrice: 1499, costPrice: 820, stock: 25, openingStock: 0 },
      ],
    },
    // Variant item with no sales/purchases yet and legacy openingStock=0
    {
      id: 'p_legacy_idle',
      name: 'Silk Dupatta',
      category: 'Apparel',
      barcode: '8905556667772',
      unit: 'pcs',
      sellingPrice: 699,
      costPrice: 350,
      stock: 12,
      openingStock: 0,
      createdAt: '2026-12-02T09:00:00.000Z',
      hasVariants: true,
      variants: [
        { id: 'var_red', title: 'Red', sellingPrice: 699, costPrice: 350, stock: 8, openingStock: 0 },
        { id: 'var_gold', title: 'Gold', sellingPrice: 699, costPrice: 350, stock: 4, openingStock: 0 },
      ],
    },
    // Variant item started with 0 qty and stocked purely via Purchase (must NOT emit Opening Stock)
    {
      id: 'p_var_purchased_only',
      name: 'Canvas Belt',
      category: 'Accessories',
      barcode: '8905556667773',
      unit: 'pcs',
      sellingPrice: 399,
      costPrice: 180,
      stock: 10,
      openingStock: 0,
      createdAt: '2026-12-02T09:00:00.000Z',
      hasVariants: true,
      variants: [
        { id: 'var_blk', title: 'Black', sellingPrice: 399, costPrice: 180, stock: 10, openingStock: 0 },
      ],
    },
  ];

  const purchases = [
    {
      id: 'pur_v1',
      purchaseNumber: 'PUR-401',
      date: '2026-12-03T10:00:00.000Z',
      supplier: { id: 'sup1', name: 'Surat Wholesaler' },
      items: [
        { id: 'p_legacy_var', variantId: 'var_m', variantTitle: 'Blue / M', name: 'Denim Jacket (Blue / M)', quantity: 5, price: 820, total: 4100 },
        { id: 'p_var_purchased_only', variantId: 'var_blk', variantTitle: 'Black', name: 'Canvas Belt (Black)', quantity: 10, price: 180, total: 1800 },
      ],
      grandTotal: 5900,
      paymentMode: 'Cash',
      status: 'COMPLETED',
    },
  ];

  const invoices = [
    {
      id: 'inv_v1',
      invoiceNumber: 'INV-401',
      date: '2026-12-05T11:00:00.000Z',
      customer: { id: 'c1', name: 'Kiran' },
      items: [
        { id: 'p_legacy_var', variantId: 'var_s', variantTitle: 'Blue / S', name: 'Denim Jacket (Blue / S)', quantity: 3, price: 1499, costPrice: 780, total: 4497 },
      ],
      grandTotal: 4497,
      paymentMode: 'Cash',
    },
  ];

  const webReport = computeItemLedgerReport({
    products,
    invoices,
    purchases,
    includeInactive: true,
  });
  const mobReport = computeReportData({
    products,
    invoices,
    purchases,
    range: 'all',
  });

  // 1. Legacy variant item with sales + purchases recovers exact per-variant opening (10 and 20)
  const webJacket = webReport.rows.find((r) => r.id === 'p_legacy_var');
  const mobJacket = mobReport.itemLedgerRows.find((r) => r.id === 'p_legacy_var');
  assert.ok(webJacket && mobJacket);
  assert.equal(webJacket.openingQty, 30);
  assert.equal(mobJacket.openingQty, 30);

  const jacketExportWeb = buildSelectedItemLedgerExport({
    items: [webJacket],
    rangeLabel: 'All Time',
    now: new Date('2026-12-07T12:00:00.000Z'),
  });
  const jacketExportMob = mobileBuildSelectedItemLedgerExport({
    items: [mobJacket],
    rangeLabel: 'All Time',
    now: new Date('2026-12-07T12:00:00.000Z'),
  });
  assert.equal(jacketExportWeb.csv, jacketExportMob.csv);
  assert.equal(jacketExportWeb.rows.length, 4); // 2 Openings + 1 Purchase + 1 Sale
  assert.equal(jacketExportWeb.rows[0][5], 'Opening Stock');
  assert.equal(jacketExportWeb.rows[0][9], 'Blue / S');
  assert.equal(jacketExportWeb.rows[0][10], 10);
  assert.equal(jacketExportWeb.rows[0][12], 10);
  assert.equal(jacketExportWeb.rows[1][5], 'Opening Stock');
  assert.equal(jacketExportWeb.rows[1][9], 'Blue / M');
  assert.equal(jacketExportWeb.rows[1][10], 20);
  assert.equal(jacketExportWeb.rows[1][12], 30);
  assert.equal(jacketExportWeb.rows[2][5], 'Purchase');
  assert.equal(jacketExportWeb.rows[2][12], 35);
  assert.equal(jacketExportWeb.rows[3][5], 'Sale');
  assert.equal(jacketExportWeb.rows[3][12], 32);

  // 2. Idle legacy variant item appears as active on mobile too and exports per-variant Opening rows
  const webDupatta = webReport.rows.find((r) => r.id === 'p_legacy_idle');
  const mobDupatta = mobReport.itemLedgerRows.find((r) => r.id === 'p_legacy_idle');
  assert.ok(webDupatta && mobDupatta);
  assert.equal(webDupatta.openingQty, 12);
  assert.equal(mobDupatta.openingQty, 12);
  const dupattaExport = buildSelectedItemLedgerExport({
    items: [webDupatta],
    rangeLabel: 'All Time',
    now: new Date('2026-12-07T12:00:00.000Z'),
  });
  assert.equal(dupattaExport.rows.length, 2);
  assert.equal(dupattaExport.rows[0][9], 'Red');
  assert.equal(dupattaExport.rows[0][10], 8);
  assert.equal(dupattaExport.rows[1][9], 'Gold');
  assert.equal(dupattaExport.rows[1][10], 4);
  assert.equal(dupattaExport.rows[1][12], 12);

  // 3. Purchased-only variant item (started at 0 qty) emits ZERO fake Opening Stock rows
  const webBelt = webReport.rows.find((r) => r.id === 'p_var_purchased_only');
  const mobBelt = mobReport.itemLedgerRows.find((r) => r.id === 'p_var_purchased_only');
  assert.ok(webBelt && mobBelt);
  assert.equal(webBelt.openingQty, 0);
  assert.equal(mobBelt.openingQty, 0);
  const beltExport = buildSelectedItemLedgerExport({
    items: [webBelt],
    rangeLabel: 'All Time',
    now: new Date('2026-12-07T12:00:00.000Z'),
  });
  assert.equal(beltExport.rows.length, 1);
  assert.equal(beltExport.rows[0][5], 'Purchase');
  assert.equal(beltExport.rows[0][12], 10);
});

test('Dashboard Attendance Summary supports All Employees and multi-employee selection filter across Web and Mobile', () => {
  const now = new Date('2026-12-13T10:00:00.000Z');
  const workers = [
    { id: 'w1', name: 'Ramesh', employeeCode: 'EMP-01', roleTitle: 'Karigar', wageType: 'DAILY', wageRate: 600, status: 'ACTIVE' },
    { id: 'w2', name: 'Suresh', employeeCode: 'EMP-02', roleTitle: 'Helper', wageType: 'DAILY', wageRate: 450, status: 'ACTIVE' },
    { id: 'w3', name: 'Mahesh', employeeCode: 'EMP-03', roleTitle: 'Supervisor', wageType: 'MONTHLY', wageRate: 18000, status: 'ACTIVE' }
  ];
  const entries = [
    { id: 'e1', workerId: 'w1', dateKey: '2026-12-10', entryKind: 'ATTENDANCE', attendanceStatus: 'PRESENT', workedHours: 9, amount: 600 },
    { id: 'e2', workerId: 'w2', dateKey: '2026-12-10', entryKind: 'ATTENDANCE', attendanceStatus: 'HALF_DAY', workedHours: 4.5, amount: 225 },
    { id: 'e3', workerId: 'w3', dateKey: '2026-12-11', entryKind: 'ATTENDANCE', attendanceStatus: 'ABSENT', workedHours: 0, amount: 0 },
    { id: 'e4', workerId: 'w1', dateKey: '2026-12-12', entryKind: 'ATTENDANCE', attendanceStatus: 'LEAVE', workedHours: 0, amount: 0 }
  ];

  const allWeb = computeRojgarAttendanceReport({ workers, entries, range: 'all', workerId: [], now });
  const allMob = mobileComputeRojgarAttendanceReport({ workers, entries, range: 'all', workerId: [], now });
  assert.deepEqual(allWeb, allMob);
  assert.equal(allWeb.workerSummaries.length, 3);

  const allTokenWeb = computeRojgarAttendanceReport({ workers, entries, range: 'all', workerId: 'all', now });
  assert.deepEqual(allTokenWeb, allWeb);

  const multiWeb = computeRojgarAttendanceReport({ workers, entries, range: 'all', workerId: ['w1', 'w3'], now });
  const multiMob = mobileComputeRojgarAttendanceReport({ workers, entries, range: 'all', workerId: ['w1', 'w3'], now });
  assert.deepEqual(multiWeb, multiMob);
  assert.deepEqual(multiWeb.workerSummaries.map((s) => s.workerId), ['w3', 'w1']);
  assert.equal(multiWeb.summary.presentCount, 1);
  assert.equal(multiWeb.summary.absentCount, 1);
  assert.equal(multiWeb.summary.leaveCount, 1);
  assert.equal(multiWeb.summary.totalWage, 600);

  const webDashSrc = fs.readFileSync(path.resolve('src/components/DashboardScreen.jsx'), 'utf8');
  const mobDashSrc = fs.readFileSync(path.resolve('mobile/src/screens/DashboardScreen.tsx'), 'utf8');
  const mobAppSrc = fs.readFileSync(path.resolve('mobile/App.tsx'), 'utf8');
  const mobSyncSrc = fs.readFileSync(path.resolve('mobile/src/utils/liveSync.ts'), 'utf8');

  assert.match(webDashSrc, /computeRojgarAttendanceReport/);
  assert.match(webDashSrc, /All Employees/);
  assert.match(webDashSrc, /Attendance Summary/);
  assert.match(webDashSrc, /Worker Summary/);
  assert.match(webDashSrc, /MultiSelectFilter/);

  assert.match(mobDashSrc, /computeRojgarAttendanceReport/);
  assert.match(mobDashSrc, /All Employees/);
  assert.match(mobDashSrc, /Attendance Summary/);
  assert.match(mobDashSrc, /Worker Summary/);
  assert.match(mobDashSrc, /MultiSelectFilterField/);

  assert.match(mobAppSrc, /rojgarWorkers=\{rojgarWorkers\}[\s\S]*?rojgarEntries=\{rojgarEntries\}/);
  assert.match(mobSyncSrc, /dashboard:\s*\[[^\]]*'rojgarWorkers'[^\]]*'rojgarEntries'/);
});

test('Dashboard Payable Balance mirrors Khata Balance across Web and Mobile', async () => {
  const { computeDashboardMetrics } = await import('../mobile/src/utils/analytics.ts');
  const { computeSupplierOutstandingSummary } = await import('../shared/supplierAutomation.js');
  const { computeSupplierOutstandingSummary: computeMobileSupplierOutstandingSummary } = await import(
    '../mobile/src/utils/supplierAutomation.ts'
  );

  const suppliers = [
    { id: 'sup1', name: 'A1 Fabrics', balance: 4500 },
    { id: 'sup2', name: 'Advance Mill', balance: -300 },
  ];
  const purchases = [
    {
      id: 'pur1',
      date: '2026-04-10',
      supplier: { id: 'sup1', name: 'A1 Fabrics' },
      grandTotal: 3000,
      paidAmount: 1000,
      dueAmount: 2000,
      status: 'PARTIAL',
    },
    {
      id: 'pur2',
      date: '2026-04-12',
      supplier: { id: '', name: 'Walk-in Mill' },
      grandTotal: 1500,
      paidAmount: 500,
      dueAmount: 1000,
      status: 'PARTIAL',
    },
    {
      id: 'pur3',
      date: '2026-03-15',
      supplier: { id: '', name: 'Old Walk-in' },
      grandTotal: 800,
      paidAmount: 0,
      dueAmount: 800,
      status: 'UNPAID',
    },
    {
      id: 'pur4',
      date: '2026-04-14',
      supplier: { id: '', name: 'Draft Walk-in' },
      grandTotal: 999,
      paidAmount: 0,
      dueAmount: 999,
      status: 'DRAFT',
    },
  ];
  const now = new Date('2026-04-15T12:00:00Z');
  const webOutstanding = computeSupplierOutstandingSummary({ suppliers, purchases, now });
  const mobOutstanding = computeMobileSupplierOutstandingSummary({ suppliers, purchases, now });
  assert.equal(mobOutstanding.summary.totalPayableOutstanding, webOutstanding.summary.totalPayableOutstanding);
  assert.equal(webOutstanding.summary.totalPayableOutstanding, 6300);

  const allStats = computeDashboardMetrics({
    products: [],
    invoices: [],
    customers: [],
    suppliers,
    purchases,
    supplierPayable: mobOutstanding.summary.totalPayableOutstanding,
    range: 'all',
    now,
  });
  assert.equal(allStats.supplierPayable, 6300);
  assert.equal(allStats.pendingPayable, 6300);

  const periodStats = computeDashboardMetrics({
    products: [],
    invoices: [],
    customers: [],
    suppliers,
    purchases,
    supplierPayable: mobOutstanding.summary.totalPayableOutstanding,
    range: 'custom',
    customStartDate: '2026-04-01',
    customEndDate: '2026-04-30',
    now,
  });
  assert.equal(periodStats.supplierPayable, 6300);
  assert.equal(periodStats.pendingPayable, 3000);

  const fallbackStats = computeDashboardMetrics({
    products: [],
    invoices: [],
    customers: [],
    suppliers,
    purchases,
    range: 'all',
    now,
  });
  assert.equal(fallbackStats.supplierPayable, 4500);

  const webSyncSrc = fs.readFileSync(path.resolve('src/utils/liveSync.js'), 'utf8');
  const webAppSrc = fs.readFileSync(path.resolve('src/App.jsx'), 'utf8');
  const webDashSrc = fs.readFileSync(path.resolve('src/components/DashboardScreen.jsx'), 'utf8');
  const mobSyncSrc = fs.readFileSync(path.resolve('mobile/src/utils/liveSync.ts'), 'utf8');
  const mobAppSrc = fs.readFileSync(path.resolve('mobile/App.tsx'), 'utf8');
  const mobDashSrc = fs.readFileSync(path.resolve('mobile/src/screens/DashboardScreen.tsx'), 'utf8');

  assert.match(webSyncSrc, /dashboard:\s*\[[^\]]*'suppliers'/);
  assert.match(webAppSrc, /<DashboardScreen[\s\S]*?suppliers=\{suppliers\}/);
  assert.match(webDashSrc, /computeSupplierOutstandingSummary/);
  assert.match(webDashSrc, /Payable Balance/);
  assert.match(webDashSrc, /Payable in period/);
  assert.match(webDashSrc, /Supplier Outstanding/);
  assert.match(webDashSrc, /Total payable/);
  assert.match(webDashSrc, /supplier-outstanding/);

  assert.match(mobSyncSrc, /dashboard:\s*\[[^\]]*'suppliers'[^\]]*'purchases'/);
  assert.match(mobAppSrc, /<DashboardScreen[\s\S]*?suppliers=\{suppliers\}[\s\S]*?purchases=\{purchases\}/);
  assert.match(mobDashSrc, /computeSupplierOutstandingSummary/);
  assert.match(mobDashSrc, /Payable Balance/);
  assert.match(mobDashSrc, /Payable in period/);
  assert.match(mobDashSrc, /Supplier Outstanding →/);
  assert.match(mobDashSrc, /supplier-outstanding/);
});

test('Dashboard Supplier Ledger Reports mirrors Customer Ledger Reports across Web and Mobile', async () => {
  const { computeDashboardMetrics } = await import('../mobile/src/utils/analytics.ts');

  const suppliers = [
    { id: 'sup1', name: 'A1 Fabrics', phone: '9876543210', balance: 4500 },
    { id: 'sup2', name: 'Surat Dyeing', phone: '9123456789', balance: 0 },
    { id: 'sup3', name: 'Advance Yarn Co', phone: '', balance: -500 },
  ];
  const purchases = [
    {
      id: 'pur1',
      date: '2026-04-10',
      supplier: { id: 'sup1', name: 'A1 Fabrics' },
      grandTotal: 3000,
      paidAmount: 1000,
      dueAmount: 2000,
      status: 'PARTIAL',
    },
    {
      id: 'pur2',
      date: '2026-04-12',
      supplier: { id: '', phone: '+91 9876543210', name: 'Old Alias' },
      grandTotal: 1500,
      paidAmount: 500,
      dueAmount: 1000,
      status: 'PARTIAL',
    },
    {
      id: 'pur3',
      date: '2026-03-10',
      supplier: { id: '', name: 'advance yarn co' },
      grandTotal: 2500,
      paidAmount: 2500,
      dueAmount: 0,
      status: 'PAID',
    },
    {
      id: 'pur4',
      date: '2026-04-14',
      supplier: { id: 'sup2', name: 'Surat Dyeing' },
      grandTotal: 900,
      paidAmount: 0,
      dueAmount: 900,
      status: 'DRAFT',
    },
  ];
  const purchasePayments = [
    {
      id: 'pay1',
      date: '2026-04-13',
      supplierId: 'sup2',
      supplierName: 'Surat Dyeing',
      amount: 1200,
      method: 'Cash',
    },
  ];

  const now = new Date('2026-04-15T12:00:00Z');
  const allStats = computeDashboardMetrics({
    products: [],
    invoices: [],
    customers: [],
    suppliers,
    purchases,
    purchasePayments,
    range: 'all',
    now,
  });

  assert.deepEqual(
    allStats.supplierLedgerReportList.map((row) => row.id),
    ['sup1', 'sup2', 'sup3']
  );
  assert.equal(allStats.supplierLedgerReportList[0].periodBillsCount, 2);
  assert.equal(allStats.supplierLedgerReportList[0].periodPurchases, 4500);
  assert.equal(allStats.supplierLedgerReportList[0].periodPayable, 3000);
  assert.equal(allStats.supplierLedgerReportList[0].currentBalance, 4500);
  assert.equal(allStats.supplierLedgerReportList[0].hasActivity, true);

  assert.equal(allStats.supplierLedgerReportList[1].periodBillsCount, 0);
  assert.equal(allStats.supplierLedgerReportList[1].periodPurchases, 0);
  assert.equal(allStats.supplierLedgerReportList[1].hasActivity, true);

  assert.equal(allStats.supplierLedgerReportList[2].periodBillsCount, 1);
  assert.equal(allStats.supplierLedgerReportList[2].periodPurchases, 2500);
  assert.equal(allStats.supplierLedgerReportList[2].currentBalance, -500);

  const periodStats = computeDashboardMetrics({
    products: [],
    invoices: [],
    customers: [],
    suppliers,
    purchases,
    purchasePayments,
    range: 'custom',
    customStartDate: '2026-04-01',
    customEndDate: '2026-04-30',
    now,
  });

  const sup3Period = periodStats.supplierLedgerReportList.find((row) => row.id === 'sup3');
  assert.equal(sup3Period.periodBillsCount, 0);
  assert.equal(sup3Period.periodPurchases, 0);
  assert.equal(sup3Period.hasActivity, false);

  const webSyncSrc = fs.readFileSync(path.resolve('src/utils/liveSync.js'), 'utf8');
  const webAppSrc = fs.readFileSync(path.resolve('src/App.jsx'), 'utf8');
  const webDashSrc = fs.readFileSync(path.resolve('src/components/DashboardScreen.jsx'), 'utf8');
  const mobSyncSrc = fs.readFileSync(path.resolve('mobile/src/utils/liveSync.ts'), 'utf8');
  const mobAppSrc = fs.readFileSync(path.resolve('mobile/App.tsx'), 'utf8');
  const mobDashSrc = fs.readFileSync(path.resolve('mobile/src/screens/DashboardScreen.tsx'), 'utf8');

  assert.match(webSyncSrc, /dashboard:\s*\[[^\]]*'suppliers'[^\]]*'purchases'[^\]]*'purchasePayments'/);
  assert.match(webAppSrc, /<DashboardScreen[\s\S]*?onOpenSupplierLedger=/);
  assert.match(webDashSrc, /Supplier Ledger Reports/);
  assert.match(webDashSrc, /Payable Due \(\{\{count\}\}\)/);
  assert.match(webDashSrc, /Period Payable/);
  assert.match(webDashSrc, /supplierLedgerReportList/);
  assert.match(webDashSrc, /supplier-ledger/);

  assert.match(mobSyncSrc, /dashboard:\s*\[[^\]]*'suppliers'[^\]]*'purchases'[^\]]*'purchasePayments'/);
  assert.match(
    mobAppSrc,
    /<DashboardScreen[\s\S]*?purchasePayments=\{purchasePayments\}[\s\S]*?onOpenSupplierLedger=/
  );
  assert.match(mobDashSrc, /Supplier Ledger Reports/);
  assert.match(mobDashSrc, /Payable Due \(\{\{count\}\}\)/);
  assert.match(mobDashSrc, /supplierLedgerReportList/);
  assert.match(mobDashSrc, /supplier-ledger/);
});
