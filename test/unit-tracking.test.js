import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';

import {
  buildCanonicalOptionKey,
  computeUnitTotalCost,
  computeWarrantyEndDate,
  formatUnitPrintLines,
  formatVariantStockSummary,
  formatWarrantyLabel,
  getProductVariantStockEntries,
  isValidLuhn15,
  mergeGeneratedVariants,
  parseBulkIdentifierInput,
  resolveVariantDisplayTitle,
  validateUnitIdentifiers
} from '../shared/unitTracking.js';
import {
  formatVariantStockSummary as mobileFormatVariantStockSummary,
  getProductVariantStockEntries as mobileGetProductVariantStockEntries
} from '../mobile/src/utils/unitTracking.ts';
import { buildA4InvoiceData } from '../shared/a4InvoiceTemplate.js';
import { computePurchaseBreakdown } from '../shared/purchaseAutomation.js';
import Product from '../server/models/Product.js';
import InventoryUnit from '../server/models/InventoryUnit.js';
import {
  addUnitCostForUser,
  allocateUnitsForSale,
  createUnitsFromPurchasePlans,
  prepareLockedPurchaseUnitEdit,
  restockUnitsFromSellReturn,
  returnUnitsToSupplier,
  rollbackUnitsForPurchase,
  validatePurchaseUnitsBeforeSave
} from '../server/utils/unitService.js';

test('GSMA 15-digit Luhn IMEI and serial identifier validation works accurately', () => {
  assert.equal(isValidLuhn15('356938035643809'), true);
  assert.equal(isValidLuhn15('3569-3803-5643-817'), true);
  assert.equal(isValidLuhn15('356938035643800'), false); // bad check digit
  assert.equal(isValidLuhn15('35693803564380'), false); // 14 digits
  assert.equal(isValidLuhn15('35693803564380A'), false); // non-digit

  const imeiOk = validateUnitIdentifiers({
    trackingType: 'imei',
    srNo: 'C02X1234ABCD',
    serialNumber: '356938035643809',
    imei2: '356938035643817'
  });
  assert.equal(imeiOk.ok, true);
  assert.equal(imeiOk.srNo, 'C02X1234ABCD');
  assert.equal(imeiOk.serialNumber, '356938035643809');
  assert.equal(imeiOk.imei2, '356938035643817');

  // Mobile units require the Sr. No. along with IMEI 1 / IMEI 2
  const imeiNoSrNo = validateUnitIdentifiers({
    trackingType: 'imei',
    serialNumber: '356938035643809',
    imei2: '356938035643817'
  });
  assert.equal(imeiNoSrNo.ok, false);
  assert.match(imeiNoSrNo.error, /SR No\. is required/);

  const imeiSame = validateUnitIdentifiers({
    trackingType: 'imei',
    srNo: 'C02X1234ABCD',
    serialNumber: '356938035643809',
    imei2: '356938035643809'
  });
  assert.equal(imeiSame.ok, false);

  const serialOk = validateUnitIdentifiers({
    trackingType: 'serial',
    serialNumber: ' sn001-lg43 '
  });
  assert.equal(serialOk.ok, true);
  assert.equal(serialOk.serialNumber, 'SN001-LG43');
});

test('parseBulkIdentifierInput parses bulk IMEI/Serial lists with required Sr. No. and catches duplicates', () => {
  const input = [
    'C02X001|356938035643809|356938035643817',
    'C02X002|352099001761481',
    '356938035643809|356938035643817', // missing Sr. No.
    'C02X003|356938035643800', // invalid Luhn
    'C02X004|352099001761481'  // duplicate IMEI
  ].join('\n');

  const parsed = parseBulkIdentifierInput(input, 'imei');
  assert.equal(parsed.entries.length, 5);
  assert.equal(parsed.validEntries.length, 2);
  assert.equal(parsed.invalidEntries.length, 3);
  assert.equal(parsed.validEntries[0].srNo, 'C02X001');
  assert.equal(parsed.validEntries[0].serialNumber, '356938035643809');
  assert.equal(parsed.validEntries[0].imei2, '356938035643817');
  assert.equal(parsed.validEntries[1].srNo, 'C02X002');
  assert.match(parsed.invalidEntries[0].error, /SR No\. is required/);
  assert.deepEqual(parsed.duplicates, ['352099001761481']);
});

test('parseBulkIdentifierInput keeps SR No. in its own column even when IMEI 1 fails Luhn', async () => {
  const mobile = await import('../mobile/src/utils/unitTracking.ts');
  const sample = [
    'C02X9988 | 356938035643809 | 356938035643817',
    'C02X9989 | 352099001761481 | 352099001761499'
  ].join('\n');

  const expected = [
    { srNo: 'C02X9988', serialNumber: '356938035643809', imei2: '356938035643817' },
    { srNo: 'C02X9989', serialNumber: '352099001761481', imei2: '352099001761499' }
  ];
  const pick = (entries) => entries.map((e) => ({
    srNo: e.srNo,
    serialNumber: e.serialNumber,
    imei2: e.imei2
  }));

  const parsed = parseBulkIdentifierInput(sample, 'imei');
  assert.deepEqual(pick(parsed.entries), expected);
  assert.equal(parsed.validEntries.length, 2);
  assert.deepEqual(pick(mobile.parseBulkIdentifierInput(sample, 'imei').entries), expected);

  // A bad checksum in IMEI 1 must keep SR No. in its own column.
  const badLuhn = 'C02X9990 | 356938035643800 | 356938035643817';
  const badParsed = parseBulkIdentifierInput(badLuhn, 'imei');
  assert.equal(badParsed.entries[0].srNo, 'C02X9990');
  assert.equal(badParsed.entries[0].serialNumber, '356938035643800');
  assert.equal(badParsed.entries[0].imei2, '356938035643817');
  assert.equal(badParsed.entries[0].valid, false);
  assert.match(badParsed.entries[0].error, /Invalid IMEI 1/);
  assert.deepEqual(
    pick(mobile.parseBulkIdentifierInput(badLuhn, 'imei').entries),
    pick(badParsed.entries)
  );

  // A lone non-numeric value belongs to SR No.; a lone numeric value is IMEI 1.
  const loneSr = parseBulkIdentifierInput('assasss', 'imei');
  assert.equal(loneSr.entries[0].srNo, 'ASSASSS');
  assert.equal(loneSr.entries[0].serialNumber, '');
  assert.match(loneSr.entries[0].error, /IMEI 1 is required/);
  assert.deepEqual(
    pick(mobile.parseBulkIdentifierInput('assasss', 'imei').entries),
    pick(loneSr.entries)
  );

  const loneImei = parseBulkIdentifierInput('356938035643809', 'imei');
  assert.equal(loneImei.entries[0].srNo, '');
  assert.equal(loneImei.entries[0].serialNumber, '356938035643809');
  assert.match(loneImei.entries[0].error, /SR No\. is required/);
  assert.deepEqual(
    pick(mobile.parseBulkIdentifierInput('356938035643809', 'imei').entries),
    pick(loneImei.entries)
  );
});

test('mergeGeneratedVariants preserves existing pricing/stock/disabled state and respects excluded keys', () => {
  const options = [
    { name: 'Color', type: 'color', choices: ['Red', 'Blue'] },
    { name: 'Size', type: 'text', choices: ['S', 'M'] }
  ];
  const initial = mergeGeneratedVariants(options, [], [], {
    originalPrice: '1000',
    sellingPrice: '900',
    stock: '5',
    warrantyMonths: 12
  });
  assert.equal(initial.length, 4);

  // User edits one variant, disables another, and deletes Red / S
  const redSKey = buildCanonicalOptionKey({ Color: 'Red', Size: 'S' });
  const edited = initial
    .filter((v) => v.optionKey !== redSKey)
    .map((v) => {
      if (v.title === 'Red / M') {
        return { ...v, sellingPrice: '1150', sku: 'CUSTOM-RM', stock: '19' };
      }
      if (v.title === 'Blue / S') {
        return { ...v, isActive: false };
      }
      return v;
    });

  // Add new Size "L" -> Red / S stays excluded, Red / M keeps custom price/SKU/stock, Blue / S stays disabled, 2 new L variants added
  const updatedOptions = [
    { name: 'Color', type: 'color', choices: ['Red', 'Blue'] },
    { name: 'Size', type: 'text', choices: ['S', 'M', 'L'] }
  ];
  const merged = mergeGeneratedVariants(updatedOptions, edited, [redSKey], {
    originalPrice: '1000',
    sellingPrice: '900',
    stock: '5',
    warrantyMonths: 12
  });

  assert.equal(merged.length, 5); // (2 * 3) - 1 excluded = 5
  assert.equal(merged.some((v) => v.optionKey === redSKey), false);
  const redM = merged.find((v) => v.title === 'Red / M');
  assert.equal(redM.sellingPrice, '1150');
  assert.equal(redM.sku, 'CUSTOM-RM');
  assert.equal(redM.stock, '19');
  const blueS = merged.find((v) => v.title === 'Blue / S');
  assert.equal(blueS.isActive, false);
  const redL = merged.find((v) => v.title === 'Red / L');
  assert.equal(redL.warrantyMonths, 12);
});

test('warranty calculations, repair total cost, and A4/receipt print formatting work end to end', () => {
  const endFeb = computeWarrantyEndDate('2025-01-31T10:00:00Z', 1);
  assert.equal(endFeb.getUTCFullYear(), 2025);
  assert.equal(endFeb.getUTCMonth(), 1); // Feb

  assert.equal(formatWarrantyLabel(12), '1 Year');
  assert.equal(formatWarrantyLabel(6), '6 Months');
  assert.equal(formatWarrantyLabel(0), '');

  const cost = computeUnitTotalCost({
    purchaseCost: 12000,
    costs: [
      { amount: 1500 },
      { amount: 450 }
    ]
  });
  assert.deepEqual(cost, { purchaseCost: 12000, repairCostTotal: 1950, totalCost: 13950 });

  const printLine = formatUnitPrintLines(
    [
      {
        serialNumber: '356938035643809',
        imei2: '356938035643817',
        condition: 'used',
        grade: 'A',
        warrantyMonths: 6
      }
    ],
    'imei'
  );
  assert.equal(printLine, 'IMEI: 356938035643809 / 356938035643817 [Used A] (6 Months Warranty)');

  const a4 = buildA4InvoiceData(
    {
      invoiceNumber: 'INV-501',
      date: '2026-04-01T10:00:00Z',
      customer: { name: 'Ramesh' },
      items: [
        {
          name: 'Samsung A15',
          variantTitle: '6GB/128GB / Blue',
          quantity: 1,
          price: 15500,
          gstRate: 18,
          isTaxInclusive: true,
          trackingType: 'imei',
          unitSnapshots: [
            {
              unitId: 'u1',
              serialNumber: '356938035643809',
              warrantyMonths: 12
            }
          ]
        }
      ],
      grandTotal: 15500
    },
    { storeName: 'Jani Mobiles' }
  );
  assert.ok(a4.items[0].subText.includes('IMEI: 356938035643809 (1 Year Warranty)'));

  const breakdown = computePurchaseBreakdown({
    items: [
      {
        name: 'Samsung A15',
        quantity: 1,
        price: 12000,
        trackingType: 'imei',
        condition: 'used',
        warrantyMonths: 3,
        units: [{ serialNumber: '356938035643809', batteryHealth: 88, grade: 'A' }]
      }
    ]
  });
  assert.equal(breakdown.calculatedItems[0].trackingType, 'imei');
  assert.equal(breakdown.calculatedItems[0].condition, 'used');
  assert.equal(breakdown.calculatedItems[0].units[0].batteryHealth, 88);
});

test('InventoryUnit lifecycle: purchase create, repair COGS, atomic sale & conflict protection, purchase lock, sell return, supplier return', async (t) => {
  const storeUserId = new mongoose.Types.ObjectId();
  const prodId = new mongoose.Types.ObjectId();
  const unitStore = new Map();

  const catalogProduct = {
    _id: prodId,
    userId: storeUserId,
    name: 'Samsung Galaxy A15',
    hasVariants: true,
    trackingType: 'imei',
    defaultWarrantyMonths: 12,
    warrantyStartsOn: 'sale_date',
    stock: 0,
    variants: [
      { id: 'var_a15_blue', title: '6GB/128GB / Blue', stock: 0, warrantyMonths: 12, isActive: true }
    ],
    async save() {
      return this;
    }
  };

  function makeChain(rowsPromise) {
    const chain = {
      select() { return chain; },
      lean() { return rowsPromise; }
    };
    return chain;
  }

  t.mock.method(Product, 'findOne', async ({ _id, userId }) => {
    if (String(_id) === String(prodId) && String(userId) === String(storeUserId)) {
      return catalogProduct;
    }
    return null;
  });

  t.mock.method(Product, 'find', (query) => {
    const ids = (query?._id?.$in || []).map(String);
    const list = ids.includes(String(prodId)) ? [catalogProduct] : [];
    return makeChain(Promise.resolve(list));
  });

  t.mock.method(InventoryUnit, 'find', (query = {}) => {
    const match = (u) => {
      if (query.userId && String(u.userId) !== String(query.userId)) return false;
      if (query.productId && String(u.productId) !== String(query.productId)) return false;
      if (query.status && u.status !== query.status) return false;
      if (query.purchaseId && String(u.purchaseId) !== String(query.purchaseId)) return false;
      if (query._id?.$in && !query._id.$in.map(String).includes(String(u._id))) return false;
      if (query.$or) {
        const hit = query.$or.some((cond) => {
          if (cond.serialNumber?.$in) return cond.serialNumber.$in.includes(u.serialNumber);
          if (cond.imei2?.$in) return cond.imei2.$in.includes(u.imei2);
          return false;
        });
        if (!hit) return false;
      }
      return true;
    };
    const results = Array.from(unitStore.values()).filter(match).map((u) => ({ ...u }));
    return makeChain(Promise.resolve(results));
  });

  t.mock.method(InventoryUnit, 'create', async (doc) => {
    const _id = new mongoose.Types.ObjectId();
    const stored = {
      ...doc,
      _id,
      async save() {
        unitStore.set(String(_id), stored);
        return stored;
      }
    };
    unitStore.set(String(_id), stored);
    return stored;
  });

  t.mock.method(InventoryUnit, 'findOne', (query = {}) => {
    const found = Array.from(unitStore.values()).find((u) => {
      if (query._id && String(u._id) !== String(query._id)) return false;
      if (query.userId && String(u.userId) !== String(query.userId)) return false;
      return true;
    });
    if (!found) {
      return {
        lean: async () => null,
        then: (resolve) => resolve(null)
      };
    }
    found.save = async () => {
      unitStore.set(String(found._id), found);
      return found;
    };
    return {
      lean: async () => ({ ...found }),
      then: (resolve) => resolve(found)
    };
  });

  t.mock.method(InventoryUnit, 'findOneAndUpdate', async (filter, update) => {
    const u = unitStore.get(String(filter._id));
    if (!u || String(u.userId) !== String(filter.userId)) return null;
    if (filter.status && u.status !== filter.status) return null;
    Object.assign(u, update.$set || {});
    if (update.$push?.history) {
      u.history = [...(u.history || []), update.$push.history];
    }
    unitStore.set(String(u._id), u);
    return { ...u };
  });

  t.mock.method(InventoryUnit, 'deleteMany', async (filter) => {
    const ids = (filter._id?.$in || []).map(String);
    ids.forEach((id) => unitStore.delete(id));
    return { deletedCount: ids.length };
  });

  // 1. Validate mismatch & invalid count
  const productsById = new Map([[String(prodId), catalogProduct]]);
  await assert.rejects(
    () =>
      validatePurchaseUnitsBeforeSave({
        userId: storeUserId,
        productsById,
        items: [
          {
            id: String(prodId),
            variantId: 'var_a15_blue',
            name: 'Samsung Galaxy A15',
            quantity: 2,
            condition: 'new',
            units: [{ serialNumber: '356938035643809' }]
          }
        ]
      }),
    /Count mismatch/
  );

  await assert.rejects(
    () =>
      validatePurchaseUnitsBeforeSave({
        userId: storeUserId,
        productsById,
        items: [
          {
            id: String(prodId),
            variantId: 'var_a15_blue',
            name: 'Samsung Galaxy A15',
            quantity: 2,
            condition: 'used',
            units: [
              { serialNumber: '356938035643809' },
              { serialNumber: '356938035643817' }
            ]
          }
        ]
      }),
    /must be entered as 1 row per unit/
  );

  // 2. Valid purchase with 2 phones -> creates 2 in_stock units & updates variant+product stock = 2
  const purchaseItems = [
    {
      id: String(prodId),
      variantId: 'var_a15_blue',
      name: 'Samsung Galaxy A15',
      quantity: 2,
      price: 12000,
      discount: 0,
      condition: 'new',
      warrantyMonths: 12,
      units: [
        { serialNumber: '356938035643809', imei2: '356938035643817', srNo: 'c02x-mob-1' },
        { serialNumber: '352099001761481', srNo: 'c02x-mob-2' }
      ]
    }
  ];
  const plans = await validatePurchaseUnitsBeforeSave({
    userId: storeUserId,
    productsById,
    items: purchaseItems
  });
  const purchaseId = new mongoose.Types.ObjectId();
  await createUnitsFromPurchasePlans({
    userId: storeUserId,
    purchase: { _id: purchaseId, purchaseNumber: 'PUR-101' },
    plans,
    purchaseDate: '2026-04-01'
  });

  assert.equal(unitStore.size, 2);
  assert.equal(catalogProduct.stock, 2);
  assert.equal(catalogProduct.variants[0].stock, 2);

  const unitIds = Array.from(unitStore.keys());
  const firstUnitId = unitIds[0];
  const secondUnitId = unitIds[1];

  const lockedPurchase = { _id: purchaseId, purchaseNumber: 'PUR-101', items: purchaseItems };

  // No locked units yet -> the normal unit rewrite path stays available.
  assert.equal(
    await prepareLockedPurchaseUnitEdit({
      userId: storeUserId,
      purchase: lockedPurchase,
      items: purchaseItems
    }),
    null
  );

  // 3. Add repair cost ₹1,800 to first unit -> purchase cannot be deleted/rolled back anymore & totalCost = 13,800
  const repaired = await addUnitCostForUser({
    userId: storeUserId,
    unitId: firstUnitId,
    category: 'repair',
    title: 'Charging IC Replacement',
    amount: 1800
  });
  assert.equal(repaired.repairCostTotal, 1800);
  assert.equal(repaired.totalCost, 13800);

  await assert.rejects(
    () =>
      rollbackUnitsForPurchase({
        userId: storeUserId,
        purchase: { _id: purchaseId, purchaseNumber: 'PUR-101', items: purchaseItems }
      }),
    /has recorded repair costs/
  );

  // 3a. A saved purchase with locked units can still be edited as a bill while
  // its tracked IMEI/serial list stays unchanged.
  const lockedEdit = await prepareLockedPurchaseUnitEdit({
    userId: storeUserId,
    purchase: lockedPurchase,
    items: purchaseItems
  });
  assert.ok(lockedEdit);
  assert.equal(lockedEdit.existingUnits.length, 2);
  assert.equal(lockedEdit.lockedUnits.length, 1);
  assert.ok(purchaseItems[0].units.every((u) => Boolean(u.unitId)));

  await assert.rejects(
    () =>
      prepareLockedPurchaseUnitEdit({
        userId: storeUserId,
        purchase: lockedPurchase,
        items: [
          {
            ...purchaseItems[0],
            units: purchaseItems[0].units.filter((u) => u.unitId === firstUnitId)
          }
        ]
      }),
    (err) =>
      err.status === 400 &&
      /Cannot change IMEI\/serial units on PUR-101/.test(err.message) &&
      /has recorded repair costs/.test(err.message)
  );

  // 4. Allocate first unit for sale -> sets invoice item costPrice = 13800, stock becomes 1
  const saleItems = [
    {
      id: String(prodId),
      variantId: 'var_a15_blue',
      name: 'Samsung Galaxy A15',
      quantity: 1,
      price: 16500,
      costPrice: 12000,
      trackingType: 'imei',
      unitIds: [firstUnitId]
    }
  ];
  await allocateUnitsForSale({
    userId: storeUserId,
    items: saleItems,
    invoiceId: 'inv_1',
    invoiceNumber: 'INV-9001',
    saleDate: '2026-04-10',
    customer: { id: 'c1', name: 'Karan' }
  });

  assert.equal(saleItems[0].costPrice, 13800);
  assert.equal(saleItems[0].unitSnapshots[0].serialNumber, '356938035643809');
  assert.equal(saleItems[0].unitSnapshots[0].imei2, '356938035643817');
  assert.equal(saleItems[0].unitSnapshots[0].srNo, 'C02X-MOB-1');
  assert.equal(catalogProduct.stock, 1);

  // Concurrent sale attempt on same already-sold unit fails with 409 Conflict
  await assert.rejects(
    () =>
      allocateUnitsForSale({
        userId: storeUserId,
        items: [
          {
            id: String(prodId),
            variantId: 'var_a15_blue',
            name: 'Samsung Galaxy A15',
            quantity: 1,
            price: 16500,
            trackingType: 'imei',
            unitIds: [firstUnitId]
          }
        ],
        invoiceId: 'inv_2',
        invoiceNumber: 'INV-9002'
      }),
    (err) => err.status === 409 && /no longer in stock/.test(err.message)
  );

  // 5. Sell return restocks first unit -> stock back to 2
  await restockUnitsFromSellReturn({
    userId: storeUserId,
    items: [{ id: String(prodId), variantId: 'var_a15_blue', name: 'Samsung Galaxy A15', quantity: 1, unitIds: [firstUnitId] }],
    returnId: 'sr_1',
    returnNumber: 'SR-1'
  });
  assert.equal(catalogProduct.stock, 2);
  assert.equal(unitStore.get(firstUnitId).status, 'in_stock');

  // 6. Supplier purchase return moves second unit -> returned_to_supplier & stock becomes 1
  const prItems = [
    {
      id: String(prodId),
      variantId: 'var_a15_blue',
      name: 'Samsung Galaxy A15',
      quantity: 1,
      unitIds: [secondUnitId]
    }
  ];
  await returnUnitsToSupplier({
    userId: storeUserId,
    items: prItems,
    purchaseReturnId: 'pr_1',
    returnNumber: 'PR-1'
  });
  assert.equal(unitStore.get(secondUnitId).status, 'returned_to_supplier');
  assert.equal(prItems[0].unitSnapshots[0].serialNumber, '352099001761481');
  assert.equal(catalogProduct.stock, 1);
});

test('variant stock helpers resolve titles, preserve zero/low/untracked/disabled state, and match mobile', () => {
  assert.equal(resolveVariantDisplayTitle({ title: 'Red / M' }), 'Red / M');
  assert.equal(resolveVariantDisplayTitle({ options: { Color: 'Blue', Size: 'L' } }), 'Blue / L');

  const prod = {
    hasVariants: true,
    trackQuantity: true,
    minStockAlert: 5,
    variants: [
      { id: 'v1', title: 'Red / M', stock: 12, trackQuantity: true, isActive: true },
      { id: 'v2', title: 'Blue / L', stock: 3, trackQuantity: true, isActive: true },
      { id: 'v3', title: 'Black / XL', stock: 0, trackQuantity: true, isActive: true },
      { id: 'v4', options: { Color: 'White' }, stock: 0, trackQuantity: false, isActive: false }
    ]
  };

  const webEntries = getProductVariantStockEntries(prod);
  const mobileEntries = mobileGetProductVariantStockEntries(prod);
  assert.deepEqual(webEntries, mobileEntries);
  assert.equal(webEntries.length, 4);
  assert.equal(webEntries[0].isLowStock, false);
  assert.equal(webEntries[1].isLowStock, true);
  assert.equal(webEntries[2].isOutOfStock, true);
  assert.equal(webEntries[3].title, 'White');
  assert.equal(webEntries[3].trackQuantity, false);
  assert.equal(webEntries[3].isOutOfStock, false);
  assert.equal(webEntries[3].isActive, false);

  const summary = formatVariantStockSummary(prod, { separator: ' | ' });
  assert.equal(summary, 'Red / M: 12 | Blue / L: 3 | Black / XL: 0 | White: -');
  assert.equal(mobileFormatVariantStockSummary(prod, { separator: ' | ' }), summary);
  assert.equal(formatVariantStockSummary(prod, { maxItems: 2, separator: ', ' }), 'Red / M: 12, Blue / L: 3, +2');
});

test('mobile store SRNo + IMEI 1 + IMEI 2, AC Indoor/Outdoor dual serial, and TV serial tracking work end-to-end across web and mobile', async () => {
  const fs = await import('node:fs');
  const shared = await import('../shared/unitTracking.js');
  const mobile = await import('../mobile/src/utils/unitTracking.ts');
  const { buildA4InvoiceData } = await import('../shared/a4InvoiceTemplate.js');

  assert.equal(shared.normalizeTrackingType('mobile'), 'imei');
  assert.equal(shared.normalizeTrackingType('ac'), 'dual_serial');
  assert.equal(shared.normalizeTrackingType('dual_serial'), 'dual_serial');
  assert.equal(shared.normalizeTrackingType('tv'), 'serial');
  assert.equal(mobile.normalizeTrackingType('ac'), 'dual_serial');
  assert.equal(mobile.normalizeTrackingType('tv'), 'serial');

  assert.equal(shared.getTrackingTypeMeta('imei').srNoLabel, 'SR No.');
  assert.equal(shared.getTrackingTypeMeta('dual_serial').primaryLabel, 'Srno-Indoor');
  assert.equal(shared.getTrackingTypeMeta('dual_serial').secondaryLabel, 'Srno-Outdoor');
  assert.deepEqual(shared.getTrackingTypeMeta('dual_serial'), mobile.getTrackingTypeMeta('dual_serial'));

  // Mobile Store: SRNo + IMEI 1 + IMEI 2
  const mobCheck = shared.validateUnitIdentifiers({
    trackingType: 'imei',
    srNo: ' c02x-9988 ',
    serialNumber: '356938035643809',
    imei2: '356938035643817'
  });
  assert.equal(mobCheck.ok, true);
  assert.equal(mobCheck.srNo, 'C02X-9988');
  assert.equal(mobCheck.serialNumber, '356938035643809');
  assert.equal(mobCheck.imei2, '356938035643817');
  assert.deepEqual(mobCheck, mobile.validateUnitIdentifiers({
    trackingType: 'imei',
    srNo: ' c02x-9988 ',
    serialNumber: '356938035643809',
    imei2: '356938035643817'
  }));

  const mobCollision = shared.validateUnitIdentifiers({
    trackingType: 'imei',
    srNo: '356938035643809',
    serialNumber: '356938035643809'
  });
  assert.equal(mobCollision.ok, false);
  assert.match(mobCollision.error, /SR No\./);

  const mobBulk = shared.parseBulkIdentifierInput(
    'c02x001 | 356938035643809 | 356938035643817\n352099001761481 | 352099001761499 | SN-MB-02\nSN-MB-03 | 356938035643825',
    'imei'
  );
  assert.equal(mobBulk.validEntries.length, 3);
  assert.equal(mobBulk.validEntries[0].srNo, 'C02X001');
  assert.equal(mobBulk.validEntries[0].serialNumber, '356938035643809');
  assert.equal(mobBulk.validEntries[0].imei2, '356938035643817');
  assert.equal(mobBulk.validEntries[1].srNo, 'SN-MB-02');
  assert.equal(mobBulk.validEntries[1].serialNumber, '352099001761481');
  assert.equal(mobBulk.validEntries[2].srNo, 'SN-MB-03');
  assert.equal(mobBulk.validEntries[2].serialNumber, '356938035643825');
  assert.deepEqual(mobBulk, mobile.parseBulkIdentifierInput(
    'c02x001 | 356938035643809 | 356938035643817\n352099001761481 | 352099001761499 | SN-MB-02\nSN-MB-03 | 356938035643825',
    'imei'
  ));

  // AC Dual Serial: Srno-Indoor + Srno-Outdoor
  const acCheck = shared.validateUnitIdentifiers({
    trackingType: 'dual_serial',
    serialNumber: 'ind-ac-101',
    imei2: 'out-ac-101'
  });
  assert.equal(acCheck.ok, true);
  assert.equal(acCheck.serialNumber, 'IND-AC-101');
  assert.equal(acCheck.imei2, 'OUT-AC-101');
  assert.equal(acCheck.srNo, '');

  const acDupCheck = shared.validateUnitIdentifiers({
    trackingType: 'dual_serial',
    serialNumber: 'AC-999',
    imei2: 'ac-999'
  });
  assert.equal(acDupCheck.ok, false);
  assert.match(acDupCheck.error, /cannot match Indoor/);

  const acBulk = shared.parseBulkIdentifierInput('ind-01 | out-01\nind-02 | out-02', 'dual_serial');
  assert.equal(acBulk.validEntries.length, 2);
  assert.equal(acBulk.validEntries[0].serialNumber, 'IND-01');
  assert.equal(acBulk.validEntries[0].imei2, 'OUT-01');
  assert.deepEqual(acBulk, mobile.parseBulkIdentifierInput('ind-01 | out-01\nind-02 | out-02', 'dual_serial'));

  // Print lines & A4/Mobile print parity
  const mobPrint = shared.formatUnitPrintLines(
    [{ serialNumber: '356938035643809', imei2: '356938035643817', srNo: 'C02X001', warrantyMonths: 12 }],
    'imei'
  );
  assert.equal(mobPrint, 'IMEI: 356938035643809 / 356938035643817 (SR: C02X001) (1 Year Warranty)');
  assert.equal(mobile.formatUnitPrintLines(
    [{ serialNumber: '356938035643809', imei2: '356938035643817', srNo: 'C02X001', warrantyMonths: 12 }],
    'imei'
  ), mobPrint);

  const acPrint = shared.formatUnitPrintLines(
    [{ serialNumber: 'IND-01', imei2: 'OUT-01', warrantyMonths: 12 }],
    'dual_serial'
  );
  assert.equal(acPrint, 'AC S/N: Indoor: IND-01 / Outdoor: OUT-01 (1 Year Warranty)');
  assert.equal(mobile.formatUnitPrintLines(
    [{ serialNumber: 'IND-01', imei2: 'OUT-01', warrantyMonths: 12 }],
    'dual_serial'
  ), acPrint);

  const tvPrint = shared.formatUnitPrintLines(
    [{ serialNumber: 'TV-LG-8899', warrantyMonths: 24 }],
    'serial'
  );
  assert.equal(tvPrint, 'S/N: TV-LG-8899 (2 Years Warranty)');

  const a4 = buildA4InvoiceData({
    invoiceNumber: 'INV-E2E-1',
    date: '2026-04-01',
    customer: { id: 'c1', name: 'Asha' },
    items: [
      {
        name: 'Phone Pro',
        quantity: 1,
        price: 50000,
        total: 50000,
        trackingType: 'imei',
        unitSnapshots: [{ unitId: 'u0', serialNumber: '356938035643809', imei2: '356938035643817', srNo: 'C02X001', warrantyMonths: 12 }]
      },
      {
        name: 'Split AC 1.5T',
        quantity: 1,
        price: 38000,
        total: 38000,
        trackingType: 'dual_serial',
        unitSnapshots: [{ unitId: 'u1', serialNumber: 'IND-01', imei2: 'OUT-01', warrantyMonths: 12 }]
      },
      {
        name: 'Smart TV 55',
        quantity: 1,
        price: 45000,
        total: 45000,
        trackingType: 'serial',
        unitSnapshots: [{ unitId: 'u2', serialNumber: 'TV-LG-8899', warrantyMonths: 24 }]
      }
    ],
    subTotal: 133000,
    taxTotal: 0,
    grandTotal: 133000,
    paymentMode: 'Cash',
    paidAmount: 133000,
    dueAmount: 0
  });
  assert.match(a4.items[0].subText, /IMEI: 356938035643809 \/ 356938035643817 \(SR: C02X001\)/);
  assert.match(a4.items[1].subText, /AC S\/N: Indoor: IND-01 \/ Outdoor: OUT-01/);
  assert.match(a4.items[2].subText, /S\/N: TV-LG-8899/);

  const mobileA4Src = fs.readFileSync('mobile/src/utils/a4InvoiceTemplate.ts', 'utf8');
  const mobileReceiptSrc = fs.readFileSync('mobile/src/utils/receiptHtml.ts', 'utf8');
  assert.match(mobileA4Src, /formatUnitPrintLines\(it\?\.unitSnapshots,\s*it\?\.trackingType\)/);
  assert.match(mobileReceiptSrc, /formatUnitPrintLines\(item\.unitSnapshots,\s*item\.trackingType\)/);
});
