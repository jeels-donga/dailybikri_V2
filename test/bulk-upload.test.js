import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BULK_PRODUCT_TEMPLATE_HEADERS,
  BULK_SAMPLE_PRODUCTS,
  parseBulkProductRows
} from '../src/utils/bulkProductParser.js';
import { buildXlsxBlob, parseSpreadsheetBuffer } from '../src/utils/spreadsheet.js';
import { importBulkProducts } from '../server/utils/bulkProductImport.js';

const TEST_BULK_PRODUCTS = [
  {
    'Product Name': 'Cotton Casual Shirt',
    'Variant Name': 'Black / M',
    Category: 'Shirts',
    'Selling Price': 1299,
    MRP: 1499,
    Discount: 200,
    Stock: 20,
    'Cost Price': 800,
    'GST Rate (%)': 5,
    'Tax Type': 'Inclusive',
    Unit: 'Pieces (pcs)',
    Barcode: '8901234567801',
    'HSN Code': '6205',
    'Min Stock Alert': 5,
    SKU: 'SHT-BLK-M'
  },
  {
    'Product Name': 'Cotton Casual Shirt',
    'Variant Name': 'Black / L',
    Category: 'Shirts',
    'Selling Price': 1299,
    MRP: 1499,
    Discount: 200,
    Stock: 25,
    'Cost Price': 800,
    'GST Rate (%)': 5,
    'Tax Type': 'Inclusive',
    Unit: 'Pieces (pcs)',
    Barcode: '8901234567802',
    'HSN Code': '6205',
    'Min Stock Alert': 5,
    SKU: 'SHT-BLK-L'
  },
  {
    'Product Name': 'Cotton Casual Shirt',
    'Variant Name': 'White / XL',
    Category: 'Shirts',
    'Selling Price': 1399,
    MRP: 1599,
    Discount: 200,
    Stock: 15,
    'Cost Price': 850,
    'GST Rate (%)': 5,
    'Tax Type': 'Inclusive',
    Unit: 'Pieces (pcs)',
    Barcode: '8901234567803',
    'HSN Code': '6205',
    'Min Stock Alert': 5,
    SKU: 'SHT-WHT-XL'
  },
  {
    'Product Name': 'Denim Slim Fit Jeans',
    'Variant Name': 'Blue / 32',
    Category: 'Pants',
    'Selling Price': 899,
    MRP: 1200,
    Discount: 301,
    Stock: 30,
    'Cost Price': 600,
    'GST Rate (%)': 5,
    'Tax Type': 'Inclusive',
    Unit: 'Pieces (pcs)',
    Barcode: '',
    'HSN Code': '6203',
    'Min Stock Alert': 5,
    SKU: 'JNS-BLU-32'
  },
  {
    'Product Name': 'Denim Slim Fit Jeans',
    'Variant Name': 'Dark Blue / 34',
    Category: 'Pants',
    'Selling Price': 949,
    MRP: 1299,
    Discount: 350,
    Stock: 20,
    'Cost Price': 620,
    'GST Rate (%)': 5,
    'Tax Type': 'Inclusive',
    Unit: 'Pieces (pcs)',
    Barcode: '',
    'HSN Code': '6203',
    'Min Stock Alert': 5,
    SKU: 'JNS-DKB-34'
  },
  {
    'Product Name': 'Double Bed Pure Cotton Bedsheet',
    'Variant Name': '',
    Category: 'Home & Living',
    'Selling Price': 799,
    MRP: 999,
    Discount: 200,
    Stock: 15,
    'Cost Price': 550,
    'GST Rate (%)': 12,
    'Tax Type': 'Inclusive',
    Unit: 'Pieces (pcs)',
    Barcode: '',
    'HSN Code': '6302',
    'Min Stock Alert': 5,
    SKU: 'BDS-FLR-01'
  }
];

function createInMemoryProductModel(initialDocs = []) {
  const store = initialDocs.map((doc, idx) => ({
    ...doc,
    _id: doc._id || `prod_${idx + 1}`
  }));
  let seq = store.length;

  return {
    store,
    find(query) {
      const matches = store.filter(doc => String(doc.userId) === String(query.userId));
      return {
        lean: async () => matches.map(d => structuredClone(d))
      };
    },
    async create(doc) {
      seq += 1;
      const created = {
        ...structuredClone(doc),
        _id: `prod_${seq}`
      };
      store.push(created);
      return structuredClone(created);
    },
    async updateOne(filter, update) {
      assert.ok(filter._id, 'Product.updateOne must never be called with null/missing _id');
      const idx = store.findIndex(
        doc => String(doc._id) === String(filter._id) && String(doc.userId) === String(filter.userId)
      );
      if (idx === -1) {
        return { matchedCount: 0, modifiedCount: 0 };
      }
      store[idx] = {
        ...store[idx],
        ...structuredClone(update.$set || {})
      };
      return { matchedCount: 1, modifiedCount: 1 };
    }
  };
}

test('Excel .xlsx round-trip creates both variant products and standalone product in Inventory', async () => {
  assert.equal(BULK_SAMPLE_PRODUCTS.length, 0);
  assert.equal(BULK_PRODUCT_TEMPLATE_HEADERS.length, 15);

  const templateBlob = await buildXlsxBlob([], 'Product Template', [], BULK_PRODUCT_TEMPLATE_HEADERS);
  const templateRows = await parseSpreadsheetBuffer(Buffer.from(await templateBlob.arrayBuffer()), 'Product_Import_Template.xlsx');
  assert.equal(templateRows.length, 0);

  // 1. Simulate uploading an .xlsx file with product rows
  const blob = await buildXlsxBlob(TEST_BULK_PRODUCTS, 'Product Import');
  const xlsxBuffer = Buffer.from(await blob.arrayBuffer());

  // 2. Simulate parsing the uploaded .xlsx file back
  const rawRows = await parseSpreadsheetBuffer(xlsxBuffer, 'Product_Import.xlsx');

  const { parsedProducts, invalidRows } = parseBulkProductRows(rawRows);
  assert.equal(invalidRows.length, 0);
  assert.equal(parsedProducts.length, 3);

  // 3. Import into backend with default updateIfExists=true
  const ProductModel = createInMemoryProductModel([]);
  const result = await importBulkProducts({
    ProductModel,
    targetUserId: 'user_1',
    rawProducts: parsedProducts,
    updateIfExists: true
  });

  assert.equal(result.createdCount, 3);
  assert.equal(result.updatedCount, 0);
  assert.equal(result.errors.length, 0);
  assert.equal(ProductModel.store.length, 3);

  const shirt = ProductModel.store.find(p => p.name === 'Cotton Casual Shirt');
  assert.ok(shirt, 'Variant product Cotton Casual Shirt must exist in store');
  assert.equal(shirt.hasVariants, true);
  assert.equal(shirt.variants.length, 3);
  assert.equal(shirt.stock, 60);
  assert.equal(shirt.openingStock, 60);
  assert.ok(shirt.openingStockDate, 'openingStockDate must be recorded when qty > 0');
  assert.deepEqual(shirt.variants.map(v => v.openingStock), [20, 25, 15]);
  assert.equal(shirt.sellingPrice, 1299);
  assert.deepEqual(shirt.variants.map(v => v.title), ['Black / M', 'Black / L', 'White / XL']);

  const jeans = ProductModel.store.find(p => p.name === 'Denim Slim Fit Jeans');
  assert.ok(jeans, 'Variant product Denim Slim Fit Jeans (blank barcodes) must exist in store');
  assert.equal(jeans.hasVariants, true);
  assert.equal(jeans.variants.length, 2);
  assert.equal(jeans.stock, 50);
  assert.equal(jeans.sellingPrice, 899);
  assert.ok(jeans.variants.every(v => /^\d{13}$/.test(v.barcode)), 'Blank variant barcodes auto-generate');
  assert.notEqual(jeans.variants[0].barcode, jeans.variants[1].barcode);

  const bedsheet = ProductModel.store.find(p => p.name === 'Double Bed Pure Cotton Bedsheet');
  assert.ok(bedsheet, 'Standalone product must exist in store');
  assert.equal(bedsheet.hasVariants, false);
  assert.equal(bedsheet.stock, 15);
  assert.equal(bedsheet.openingStock, 15);
});

test('Re-uploading variant product updates existing doc by parent or variant barcode when updateIfExists=true', async () => {
  const ProductModel = createInMemoryProductModel([]);
  const { parsedProducts } = parseBulkProductRows(TEST_BULK_PRODUCTS);

  await importBulkProducts({
    ProductModel,
    targetUserId: 'user_1',
    rawProducts: parsedProducts,
    updateIfExists: true
  });

  // Modify Cotton Casual Shirt (even changing first variant barcode while keeping 2nd variant barcode) and add a 4th variant
  const modifiedShirt = structuredClone(parsedProducts.find(p => p.name === 'Cotton Casual Shirt'));
  modifiedShirt.barcode = '';
  modifiedShirt.variants[0].barcode = '';
  modifiedShirt.variants[0].stock = 99;
  modifiedShirt.variants.push({
    title: 'Blue / XXL',
    options: { Variant: 'Blue / XXL' },
    barcode: '8901234567899',
    sku: '',
    originalPrice: 1499,
    discount: 0,
    sellingPrice: 1299,
    stock: 12,
    trackQuantity: true,
    costPrice: 700
  });

  const updateRes = await importBulkProducts({
    ProductModel,
    targetUserId: 'user_1',
    rawProducts: [modifiedShirt],
    updateIfExists: true
  });

  assert.equal(updateRes.createdCount, 0);
  assert.equal(updateRes.updatedCount, 1);

  const updatedShirt = ProductModel.store.find(p => p.name === 'Cotton Casual Shirt');
  assert.equal(updatedShirt.stock, 99 + 25 + 15 + 12);
  assert.equal(updatedShirt.openingStock, 60 + 12);
  assert.equal(updatedShirt.variants[0].openingStock, 20);
  assert.equal(updatedShirt.variants[3].openingStock, 12);
  assert.equal(updatedShirt.variants[0].barcode, '8901234567801');
});

test('Uploading with updateIfExists=false clones product with fresh non-colliding barcodes', async () => {
  const ProductModel = createInMemoryProductModel([]);
  const { parsedProducts } = parseBulkProductRows(TEST_BULK_PRODUCTS);
  const shirtOnly = [parsedProducts.find(p => p.name === 'Cotton Casual Shirt')];

  await importBulkProducts({
    ProductModel,
    targetUserId: 'user_1',
    rawProducts: shirtOnly,
    updateIfExists: true
  });

  const duplicateRes = await importBulkProducts({
    ProductModel,
    targetUserId: 'user_1',
    rawProducts: shirtOnly,
    updateIfExists: false
  });

  assert.equal(duplicateRes.createdCount, 1);
  assert.equal(ProductModel.store.length, 2);

  const [firstShirt, secondShirt] = ProductModel.store;
  assert.notEqual(firstShirt.barcode, secondShirt.barcode);
  const firstBarcodes = new Set(firstShirt.variants.map(v => v.barcode));
  secondShirt.variants.forEach(v => {
    assert.equal(firstBarcodes.has(v.barcode), false, 'Duplicated variant must get fresh barcode');
  });
});

test('parseBulkProductRows handles formatted currency/percent strings and preserves valid rows', () => {
  const { parsedProducts, invalidRows } = parseBulkProductRows([
    {
      'Product Name': 'Kurta Set',
      'Variant': 'Red / M',
      'MRP': '₹1,500',
      'Selling Price': '₹1,200',
      'Stock': '10',
      'GST Rate (%)': '12%',
      'Tax Type': 'Exclusive',
      'Mfg Date': '01/11/2026',
      'Exp Date': '2027-11-01'
    }
  ]);

  assert.equal(invalidRows.length, 0);
  assert.equal(parsedProducts.length, 1);
  assert.equal(parsedProducts[0].hasVariants, true);
  assert.equal(parsedProducts[0].sellingPrice, 1200);
  assert.equal(parsedProducts[0].originalPrice, 1500);
  assert.equal(parsedProducts[0].gstRate, 12);
  assert.equal(parsedProducts[0].isTaxInclusive, false);
  assert.equal(parsedProducts[0].manufactureDate, '2026-11-01');
  assert.equal(parsedProducts[0].expiryDate, '2027-11-01');
});

test('CSV round-trip, multi-sheet export, and legacy .xls rejection via safe spreadsheet helpers', async () => {
  const { buildMultiSheetXlsxBlob, objectsToCsv } = await import('../src/utils/spreadsheet.js');

  const csvString = await objectsToCsv([
    { 'Txn Date': '2026-11-28', 'Credit Amount': 1500, Description: 'UPI/9988, Demo' }
  ]);
  const parsedCsv = await parseSpreadsheetBuffer(
    new TextEncoder().encode('\uFEFF' + csvString),
    'statement.csv'
  );
  assert.equal(parsedCsv.length, 1);
  assert.equal(parsedCsv[0]['Txn Date'], '2026-11-28');
  assert.equal(parsedCsv[0].Description, 'UPI/9988, Demo');

  const multiBlob = await buildMultiSheetXlsxBlob([
    { name: 'Summary', rows: [{ Metric: 'Invoices', Value: 3 }] },
    { name: 'EmptyFallback', rows: [], emptyFallback: { Note: 'None' } }
  ]);
  const multiBuf = Buffer.from(await multiBlob.arrayBuffer());
  const sheetRows = await parseSpreadsheetBuffer(multiBuf, 'workbook.xlsx');
  assert.equal(sheetRows.length, 1);
  assert.equal(sheetRows[0].Metric, 'Invoices');
  assert.equal(sheetRows[0].Value, 3);

  await assert.rejects(
    () => parseSpreadsheetBuffer(new Uint8Array([1, 2, 3]), 'legacy.xls'),
    /not supported/i
  );
});
