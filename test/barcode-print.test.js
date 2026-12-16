import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  BARCODE_SYMBOLOGIES as WEB_SYMBOLOGIES,
  DEFAULT_PRINT_OPTIONS as WEB_DEFAULT_OPTIONS,
  LABEL_FORMATS as WEB_FORMATS,
  QR_QUIET_ZONE as WEB_QR_QUIET_ZONE,
  buildBarcodePrintHtml as buildWebBarcodeHtml,
  buildBarcodeSvgMarkup as buildWebSvg,
  buildQrSvgMarkup as buildWebQrSvg,
  buildTrackedUnitQueueItems as buildWebTrackedUnitItems,
  encodeBarcodeData as encodeWebBarcode,
  expandPrintItems as expandWebItems,
  mapInventoryUnitsToBarcodeRecords as mapWebUnitsToRecords,
  mergeTrackedUnitRecords as mergeWebTrackedUnitRecords,
  replaceProductsWithTrackedUnitItems as replaceWebProductsWithUnitItems,
  resolveAdaptiveLabelMetrics as resolveWebAdaptiveMetrics,
  resolveBarcodeLabelDisplay as resolveWebBarcodeLabelDisplay,
  resolveLabelLayout as resolveWebLayout,
  resolveQrSizeMm as resolveWebQrSizeMm,
} from '../src/utils/barcodePrint.js';

import {
  BARCODE_SYMBOLOGIES as MOBILE_SYMBOLOGIES,
  encodeBarcodeData as encodeMobileBarcode,
  buildBarcodeSvgMarkup as buildMobileSvg,
  buildQrSvgMarkup as buildMobileQrSvg,
} from '../mobile/src/utils/barcodeEncoder.ts';

function loadMobileBarcodePrintHtml() {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const root = path.resolve(__dirname, '..');
  const req = createRequire(import.meta.url);
  const ts = req(path.resolve(root, 'mobile/node_modules/typescript/lib/typescript.js'));
  const encSrc = fs.readFileSync(path.join(root, 'mobile/src/utils/barcodeEncoder.ts'), 'utf8');
  const htmlSrc = fs.readFileSync(path.join(root, 'mobile/src/utils/barcodePrintHtml.ts'), 'utf8');
  const encMod = { exports: {} };
  new Function(
    'exports',
    'module',
    'require',
    ts.transpileModule(encSrc, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText
  )(encMod.exports, encMod, req);
  const mod = { exports: {} };
  new Function(
    'exports',
    'module',
    'require',
    ts.transpileModule(htmlSrc, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText
  )(mod.exports, mod, (id) => (id === './barcodeEncoder' ? encMod.exports : req(id)));
  return mod.exports;
}

test('mobile barcode encoder matches web JsBarcode bit-for-bit across all symbologies', () => {
  const cases = [
    ['CODE128', '8901234567801'],
    ['CODE128', 'SKU-SHIRT-001'],
    ['CODE128', 'Abc12345XyZ99'],
    ['CODE128', '1234'],
    ['CODE128', 'A1B2C3'],
    ['EAN13', '8901234567890'],
    ['EAN13', '890123456789'], // 12-digit auto checksum
    ['EAN8', '12345670'],
    ['EAN8', '1234567'], // 7-digit auto checksum
    ['UPC', '012345678905'],
    ['UPC', '01234567890'], // 11-digit auto checksum
    ['CODE39', 'SKU-101'],
    ['CODE39', 'DB ITEM 42'],
    ['ITF', '12345678'],
    ['CODABAR', 'A1234B'],
    ['CODABAR', '123456'],
    ['AUTO', '8901234567890'], // valid EAN-13 -> EAN13
    ['AUTO', '5482910384729'], // random 13-digit -> CODE128
    ['AUTO', 'KURTA-M-BLK'],
  ];

  for (const [format, value] of cases) {
    const web = encodeWebBarcode(value, format);
    const mobile = encodeMobileBarcode(value, format);

    assert.equal(
      mobile.formatUsed,
      web.formatUsed,
      `formatUsed mismatch for (${format}, ${value})`
    );
    assert.equal(
      mobile.binary,
      web.binary,
      `binary bitstring mismatch for (${format}, ${value})`
    );
    assert.equal(
      mobile.displayCode,
      web.displayCode,
      `displayCode mismatch for (${format}, ${value})`
    );
    assert.equal(mobile.fallbackUsed, web.fallbackUsed);
    assert.ok(mobile.runs.length > 0, `expected non-empty runs for (${format}, ${value})`);
  }
});

test('incompatible symbology inputs safely fall back to Code 128 without throwing', () => {
  const invalidEan = encodeWebBarcode('ABC-1234', 'EAN13');
  const mobileInvalidEan = encodeMobileBarcode('ABC-1234', 'EAN13');
  assert.equal(invalidEan.formatUsed, 'CODE128');
  assert.equal(invalidEan.fallbackUsed, true);
  assert.equal(mobileInvalidEan.formatUsed, 'CODE128');
  assert.equal(mobileInvalidEan.binary, invalidEan.binary);

  const oddItf = encodeWebBarcode('12345', 'ITF');
  const mobileOddItf = encodeMobileBarcode('12345', 'ITF');
  assert.equal(oddItf.formatUsed, 'CODE128');
  assert.equal(oddItf.fallbackUsed, true);
  assert.equal(mobileOddItf.binary, oddItf.binary);

  const empty = encodeWebBarcode('', 'CODE128');
  assert.equal(empty.formatUsed, 'NONE');
  assert.equal(empty.runs.length, 0);
});

test('all web and mobile symbology catalogs match and every A4 sheet layout fits within 210x297mm', () => {
  assert.deepEqual(
    MOBILE_SYMBOLOGIES.map((s) => s.id),
    WEB_SYMBOLOGIES.map((s) => s.id)
  );

  for (const fmt of WEB_FORMATS) {
    const layout = resolveWebLayout(fmt.id);
    if (layout.pageType === 'sheet') {
      const totalW =
        layout.marginXMm * 2 +
        layout.cols * layout.labelWidthMm +
        Math.max(0, layout.cols - 1) * layout.gapXMm;
      const totalH =
        layout.marginYMm * 2 +
        layout.rows * layout.labelHeightMm +
        Math.max(0, layout.rows - 1) * layout.gapYMm;
      assert.ok(totalW <= 210.05, `${fmt.id} width ${totalW} exceeds 210mm`);
      assert.ok(totalH <= 297.05, `${fmt.id} height ${totalH} exceeds 297mm`);
    }
  }

  const customA4 = resolveWebLayout('custom', {
    labelWidthMm: 60,
    labelHeightMm: 35,
    cols: 3,
    gapXMm: 2,
    gapYMm: 2,
    pageTarget: 'a4',
  });
  assert.equal(customA4.pageType, 'sheet');
  assert.equal(customA4.cols, 3);
  assert.ok(customA4.rows >= 6);

  const customRoll = resolveWebLayout('custom', {
    labelWidthMm: 45,
    labelHeightMm: 25,
    cols: 2,
    gapXMm: 3,
    pageTarget: 'label',
  });
  assert.equal(customRoll.pageType, 'label-row');
  assert.equal(customRoll.pageWidthMm, 2 + 90 + 3);
});

test('expandPrintItems and buildBarcodePrintHtml produce valid SVG and page breaks across formats', () => {
  const queue = [
    {
      key: 'p1',
      name: 'Amul Pure Ghee 1L',
      variantTitle: '1L Tin',
      barcode: '8901234567890',
      sku: 'GHEE-1L',
      sellingPrice: 640,
      originalPrice: 690,
      gstRate: 12,
      isTaxInclusive: true,
      manufactureDate: '2026-11-01',
      expiryDate: '2027-11-01',
      quantity: 3,
    },
    {
      key: 'p2',
      name: 'Masala Chai',
      variantTitle: '',
      barcode: 'CHAI-250G',
      sku: 'CHAI-250',
      sellingPrice: 120,
      originalPrice: 120,
      gstRate: 5,
      isTaxInclusive: false,
      quantity: 2,
    },
  ];

  const expanded = expandWebItems(queue);
  assert.equal(expanded.length, 5);

  const enc = encodeWebBarcode('8901234567890', 'AUTO');
  const svg = buildWebSvg(enc);
  assert.ok(svg.startsWith('<svg ') && svg.includes('<rect '));
  assert.equal(svg, buildMobileSvg(encodeMobileBarcode('8901234567890', 'AUTO')));

  const htmlSheet = buildWebBarcodeHtml(queue, {
    formatId: 'a4_24',
    symbology: 'AUTO',
    showStoreName: true,
    showProductName: true,
    showVariant: true,
    showSellingPrice: true,
    showMrp: true,
    showSku: true,
    showGst: true,
    showDates: true,
    showBarcodeText: true,
    showBorder: true,
    storeNameOverride: 'TEST STORE',
  });
  assert.ok(htmlSheet.includes('TEST STORE'));
  assert.ok(htmlSheet.includes('Amul Pure Ghee 1L'));
  assert.ok(htmlSheet.includes('class="variant-name"') && htmlSheet.includes('1L Tin'));
  assert.ok(htmlSheet.includes('flex-shrink: 0'));
  assert.ok(htmlSheet.includes('MRP ₹690'));
  assert.ok(htmlSheet.includes('₹640'));
  assert.ok(htmlSheet.includes('SKU: GHEE-1L'));
  assert.ok(htmlSheet.includes('MFG: 01/11/26') && htmlSheet.includes('EXP: 01/11/27'));
  assert.ok(htmlSheet.includes('size: 210mm 297mm'));

  const htmlRoll = buildWebBarcodeHtml(queue, {
    formatId: 'thermal_58',
    symbology: 'CODE128',
    showStoreName: true,
    showProductName: true,
    showSellingPrice: true,
    showMrp: false,
    showSku: false,
    showGst: false,
    showBarcodeText: true,
    showBorder: true,
    storeNameOverride: '',
  }, undefined, 'MY SHOP');
  assert.ok(htmlRoll.includes('size: 58mm auto'));
  assert.ok(htmlRoll.includes('MY SHOP'));
});

test('adaptive label metrics preserve barcode bar height on dense multi-field labels across compact formats', () => {
  const denseLabel = {
    key: 'shirt-blk-m',
    name: 'Cotton Casual Shirt',
    variantTitle: 'Black / M',
    barcode: '8901234567801',
    sku: 'SHT-BLK-M',
    sellingPrice: 1299,
    originalPrice: 1499,
    gstRate: 5,
    isTaxInclusive: true,
    manufactureDate: '2026-10-01',
    expiryDate: '2028-10-01',
    quantity: 3,
  };

  const fullOptions = {
    formatId: 'label_50x25',
    symbology: 'AUTO',
    showStoreName: true,
    showProductName: true,
    showVariant: true,
    showSellingPrice: true,
    showMrp: true,
    showSku: true,
    showGst: true,
    showDates: true,
    showBarcodeText: true,
    showBorder: true,
    storeNameOverride: 'CRYSTAL INFOTECH',
  };

  for (const formatId of ['label_50x25', 'a4_24', 'a4_40', 'a4_65']) {
    const layout = resolveWebLayout(formatId);
    const adaptive = resolveWebAdaptiveMetrics(
      layout,
      denseLabel,
      { ...fullOptions, formatId },
      'CRYSTAL INFOTECH'
    );
    assert.ok(
      adaptive.minBarMm >= 5.5,
      `${formatId} minBarMm (${adaptive.minBarMm}) should stay >= 5.5mm`
    );

    const html = buildWebBarcodeHtml([denseLabel], { ...fullOptions, formatId }, undefined, 'CRYSTAL INFOTECH');
    assert.ok(html.includes('.barcode-svg > svg'));
    assert.ok(html.includes(`min-height:${adaptive.minBarMm}mm;`));
    assert.ok(html.includes('Cotton Casual Shirt'));
    assert.ok(html.includes('Black / M'));
  }
});

test('QR code symbology encodes the exact barcode value identically on web and mobile', () => {
  assert.ok(
    WEB_SYMBOLOGIES.some((s) => s.id === 'QRCODE'),
    'web symbology catalog must expose QRCODE'
  );
  assert.ok(
    MOBILE_SYMBOLOGIES.some((s) => s.id === 'QRCODE'),
    'mobile symbology catalog must expose QRCODE'
  );

  for (const value of ['8901234567890', 'SKU-SHIRT-001', '1234567890123']) {
    const web = encodeWebBarcode(value, 'QRCODE');
    const mobile = encodeMobileBarcode(value, 'QRCODE');

    assert.equal(web.kind, '2d', `web QR kind for ${value}`);
    assert.equal(mobile.kind, '2d', `mobile QR kind for ${value}`);
    assert.equal(web.formatUsed, 'QRCODE');
    assert.equal(mobile.formatUsed, 'QRCODE');
    assert.equal(web.displayCode, value);
    assert.equal(mobile.displayCode, value);
    assert.equal(web.runs.length, 0);
    assert.equal(web.totalModules, 0);
    assert.deepEqual(web.qr, mobile.qr, `QR matrix mismatch for ${value}`);

    assert.ok(web.qr.size >= 21, 'QR matrix should be at least version 1');
    assert.equal(web.qr.data.length, web.qr.size * web.qr.size);
    assert.ok(web.qr.data.includes(1), 'QR matrix should contain dark modules');
    assert.equal(web.qr.quietZone, WEB_QR_QUIET_ZONE);
    assert.equal(web.qr.errorCorrectionLevel, 'M');

    const webSvg = buildWebQrSvg(web);
    assert.equal(webSvg, buildMobileQrSvg(mobile), `QR SVG mismatch for ${value}`);
    const span = web.qr.size + WEB_QR_QUIET_ZONE * 2;
    assert.ok(webSvg.startsWith('<svg '));
    assert.ok(webSvg.includes(`viewBox="0 0 ${span} ${span}"`));
    assert.ok(webSvg.includes('preserveAspectRatio="xMidYMid meet"'));
    assert.ok(webSvg.includes('shape-rendering:crispEdges'));
    assert.ok(webSvg.includes('fill="#ffffff"'));
    assert.ok(webSvg.includes('<rect x="'));
  }
});

test('AUTO never switches to QR and QR failures surface a clear notice instead of a broken code', () => {
  const autoEan = encodeWebBarcode('8901234567890', 'AUTO');
  assert.equal(autoEan.kind, '1d');
  assert.equal(autoEan.formatUsed, 'EAN13');
  assert.equal(autoEan.qr, null);

  const autoText = encodeWebBarcode('SKU-SHIRT-001', 'AUTO');
  assert.equal(autoText.kind, '1d');
  assert.equal(autoText.formatUsed, 'CODE128');
  assert.equal(autoText.qr, null);

  const tooLong = encodeWebBarcode('A'.repeat(4000), 'QRCODE');
  assert.equal(tooLong.kind, 'none');
  assert.equal(tooLong.formatUsed, 'ERROR');
  assert.equal(tooLong.fallbackUsed, true);
  assert.equal(tooLong.qr, null);
  assert.equal(tooLong.runs.length, 0);
  assert.match(tooLong.fallbackReason, /^QR Code rejected/);
  assert.equal(buildWebQrSvg(tooLong), '');
  assert.equal(buildWebQrSvg(encodeWebBarcode('', 'QRCODE')), '');
});

test('QR print HTML renders a square, non-stretched code and auto-fits larger labels', () => {
  const label = {
    key: 'qr-shirt',
    name: 'Cotton Casual Shirt',
    variantTitle: 'Black / M',
    barcode: '8901234567801',
    sku: 'SHT-BLK-M',
    sellingPrice: 1299,
    originalPrice: 1499,
    gstRate: 5,
    isTaxInclusive: true,
    manufactureDate: '2026-10-01',
    expiryDate: '2028-10-01',
    quantity: 1,
  };

  const baseOptions = {
    symbology: 'QRCODE',
    showStoreName: true,
    showProductName: true,
    showVariant: true,
    showSellingPrice: true,
    showMrp: true,
    showSku: true,
    showGst: true,
    showDates: true,
    showBarcodeText: true,
    showBorder: true,
    storeNameOverride: 'TEST STORE',
  };

  const compactLayout = resolveWebLayout('label_50x25');
  const compactMetrics = resolveWebAdaptiveMetrics(
    compactLayout,
    label,
    { ...baseOptions, formatId: 'label_50x25' },
    'TEST STORE'
  );
  const compactQr = resolveWebQrSizeMm(compactLayout, compactMetrics);
  assert.ok(compactQr > 0 && compactQr < 12);
  assert.ok(compactQr <= compactLayout.labelWidthMm);
  assert.ok(compactQr <= compactLayout.labelHeightMm);

  const roomyLayout = resolveWebLayout('label_100x50');
  const roomyMetrics = resolveWebAdaptiveMetrics(
    roomyLayout,
    label,
    { ...baseOptions, formatId: 'label_100x50' },
    'TEST STORE'
  );
  const roomyQr = resolveWebQrSizeMm(roomyLayout, roomyMetrics);
  assert.ok(roomyQr > compactQr, 'larger labels must give QR more room');

  const html = buildWebBarcodeHtml(
    [label],
    { ...baseOptions, formatId: 'label_100x50' },
    undefined,
    'TEST STORE'
  );
  assert.ok(html.includes('class="qr-svg"'));
  assert.ok(html.includes(`class="qr-svg" style="width:${roomyQr}mm;height:${roomyQr}mm;"`));
  assert.ok(html.includes('.qr-svg > svg'));
  assert.ok(html.includes('TEST STORE'));
  assert.ok(html.includes('Cotton Casual Shirt'));
  assert.ok(html.includes('Black / M'));
  assert.ok(html.includes('MRP ₹1499'));
  assert.ok(html.includes('SKU: SHT-BLK-M'));
  assert.ok(!html.includes('class="barcode-svg" style="min-height'));
});

test('tracked unit barcode printing supports both combined and separate modes for SR No, IMEI 1, IMEI 2, and AC Indoor/Outdoor', () => {
  const {
    DEFAULT_PRINT_OPTIONS: MOBILE_DEFAULT_OPTIONS,
    buildTrackedUnitQueueItems: buildMobileTrackedUnitItems,
    resolveBarcodeLabelDisplay: resolveMobileBarcodeLabelDisplay,
  } = loadMobileBarcodePrintHtml();
  const unitRecords = [
    {
      unitId: 'u_mob_1',
      productId: 'p_mob',
      variantId: 'v1',
      productName: 'Phone Pro 256',
      variantTitle: 'Black / 256GB',
      trackingType: 'imei',
      serialNumber: '356938035643809',
      imei2: '356938035643817',
      srNo: 'C02X9988',
      sellingPrice: 79999,
      originalPrice: 84999,
      gstRate: 18,
      isTaxInclusive: true,
    },
    {
      unitId: 'u_ac_1',
      productId: 'p_ac',
      variantId: '',
      productName: 'Split AC 1.5T',
      trackingType: 'dual_serial',
      serialNumber: 'IND-101',
      imei2: 'OUT-101',
      srNo: '',
      sellingPrice: 38000,
      originalPrice: 42000,
      gstRate: 28,
      isTaxInclusive: true,
    },
  ];

  // Option 1: Combined (1 sticker per unit with primary barcode + SR/IMEI2/Outdoor metadata)
  const combinedOpts = {
    ...WEB_DEFAULT_OPTIONS,
    unitBarcodeMode: 'combined',
    showSrNo: true,
    showImei1: true,
    showImei2: true,
  };
  const webCombined = buildWebTrackedUnitItems(unitRecords, combinedOpts);
  const mobileCombined = buildMobileTrackedUnitItems(unitRecords, {
    ...MOBILE_DEFAULT_OPTIONS,
    unitBarcodeMode: 'combined',
    showSrNo: true,
    showImei1: true,
    showImei2: true,
  });
  assert.deepEqual(mobileCombined, webCombined);
  assert.equal(webCombined.length, 2);
  assert.equal(webCombined[0].barcode, '356938035643809');
  assert.equal(webCombined[1].barcode, 'IND-101');

  const combinedDisp0 = resolveWebBarcodeLabelDisplay(webCombined[0], combinedOpts);
  assert.equal(combinedDisp0.effectiveBarcode, '356938035643809');
  assert.equal(combinedDisp0.unitInfoText, 'SR: C02X9988 • IMEI2: 356938035643817');
  assert.deepEqual(
    resolveMobileBarcodeLabelDisplay(mobileCombined[0], MOBILE_DEFAULT_OPTIONS),
    combinedDisp0
  );

  const combinedHtml = buildWebBarcodeHtml(webCombined, combinedOpts, undefined, 'TECH STORE');
  assert.ok(combinedHtml.includes('356938035643809'));
  assert.ok(combinedHtml.includes('SR: C02X9988'));
  assert.ok(combinedHtml.includes('IMEI2: 356938035643817'));
  assert.ok(combinedHtml.includes('Outdoor: OUT-101'));

  // Disabling IMEI 1 in combined mode switches primary barcode to SR No. / Outdoor cleanly
  const srPrimaryOpts = {
    ...combinedOpts,
    showImei1: false,
    showSrNo: true,
    showImei2: true,
  };
  const switchedDisp = resolveWebBarcodeLabelDisplay(webCombined[0], srPrimaryOpts);
  assert.equal(switchedDisp.effectiveBarcode, 'C02X9988');
  assert.equal(switchedDisp.unitInfoText, 'IMEI2: 356938035643817');

  // Option 2: Separate barcodes (different sticker per SRNo, IMEI 1, IMEI 2 / Indoor, Outdoor)
  const separateOpts = {
    ...WEB_DEFAULT_OPTIONS,
    unitBarcodeMode: 'separate',
    showSrNo: true,
    showImei1: true,
    showImei2: true,
  };
  const webSeparate = buildWebTrackedUnitItems(unitRecords, separateOpts);
  const mobileSeparate = buildMobileTrackedUnitItems(unitRecords, {
    ...MOBILE_DEFAULT_OPTIONS,
    unitBarcodeMode: 'separate',
    showSrNo: true,
    showImei1: true,
    showImei2: true,
  });
  assert.deepEqual(mobileSeparate, webSeparate);
  assert.equal(webSeparate.length, 5);
  assert.deepEqual(
    webSeparate.map((x) => [x.unitIdentifierLabel, x.barcode]),
    [
      ['SR No.', 'C02X9988'],
      ['IMEI 1', '356938035643809'],
      ['IMEI 2', '356938035643817'],
      ['Srno-Indoor', 'IND-101'],
      ['Srno-Outdoor', 'OUT-101'],
    ]
  );

  // Selective separate checkboxes (only SR No. + IMEI 2, omit IMEI 1 / Indoor)
  const filteredSeparate = buildWebTrackedUnitItems([unitRecords[0]], {
    ...separateOpts,
    showImei1: false,
  });
  assert.deepEqual(
    filteredSeparate.map((x) => [x.unitIdentifierLabel, x.barcode]),
    [
      ['SR No.', 'C02X9988'],
      ['IMEI 2', '356938035643817'],
    ]
  );
});

test('auto-loading tracked unit stickers replaces product placeholders without manual button across web and mobile', () => {
  const {
    DEFAULT_PRINT_OPTIONS: MOBILE_DEFAULT_OPTIONS,
    buildTrackedUnitQueueItems: buildMobileTrackedUnitItems,
    mapInventoryUnitsToBarcodeRecords: mapMobileUnitsToRecords,
    mergeTrackedUnitRecords: mergeMobileTrackedUnitRecords,
    replaceProductsWithTrackedUnitItems: replaceMobileProductsWithUnitItems,
  } = loadMobileBarcodePrintHtml();

  const phoneProduct = {
    id: 'prod_phone',
    name: 'Phone Pro',
    trackingType: 'imei',
    sku: 'PHN-BASE',
    sellingPrice: 70000,
    originalPrice: 75000,
    gstRate: 18,
    isTaxInclusive: true,
    hasVariants: true,
    variants: [
      { id: 'v_128', title: '128GB', sku: 'PHN-128', sellingPrice: 72000, originalPrice: 77000 },
      { id: 'v_256', title: '256GB', sku: 'PHN-256', sellingPrice: 82000, originalPrice: 87000 },
    ],
  };

  const apiUnits = [
    {
      id: 'u1',
      variantId: 'v_128',
      variantTitle: '128GB',
      trackingType: 'imei',
      serialNumber: '356938035643809',
      imei2: '356938035643817',
      srNo: 'SR-001',
      condition: 'used',
      grade: 'A',
    },
    {
      id: 'u2',
      variantId: 'v_256',
      variantTitle: '256GB',
      trackingType: 'imei',
      serialNumber: '352099001761481',
      imei2: '',
      srNo: 'SR-002',
      condition: 'new',
    },
  ];

  const webRecords = mapWebUnitsToRecords(phoneProduct, apiUnits, 'Used');
  const mobileRecords = mapMobileUnitsToRecords(phoneProduct, apiUnits, 'Used');
  assert.deepEqual(mobileRecords, webRecords);
  assert.equal(webRecords.length, 2);
  assert.equal(webRecords[0].conditionTag, 'Used A');
  assert.equal(webRecords[0].sellingPrice, 72000);
  assert.equal(webRecords[1].conditionTag, '');
  assert.equal(webRecords[1].sellingPrice, 82000);

  const webUnitItems = buildWebTrackedUnitItems(webRecords, WEB_DEFAULT_OPTIONS);
  const mobileUnitItems = buildMobileTrackedUnitItems(mobileRecords, MOBILE_DEFAULT_OPTIONS);
  assert.deepEqual(mobileUnitItems, webUnitItems);

  // Mixed queue: unrelated regular product stays intact, both variant placeholders get replaced in-place
  const initialQueue = [
    { key: 'prod_cable', productId: 'prod_cable', name: 'USB Cable', barcode: 'CABLE-1', quantity: 2 },
    { key: 'prod_phone::v_128', productId: 'prod_phone', name: 'Phone Pro', barcode: '', quantity: 1 },
    { key: 'prod_phone::v_256', productId: 'prod_phone', name: 'Phone Pro', barcode: '', quantity: 1 },
    { key: 'prod_case', productId: 'prod_case', name: 'Phone Case', barcode: 'CASE-1', quantity: 1 },
  ];

  const webMergedQueue = replaceWebProductsWithUnitItems(initialQueue, ['prod_phone'], webUnitItems);
  const mobileMergedQueue = replaceMobileProductsWithUnitItems(initialQueue, ['prod_phone'], mobileUnitItems);
  assert.deepEqual(mobileMergedQueue, webMergedQueue);
  assert.deepEqual(
    webMergedQueue.map((it) => it.key),
    ['prod_cable', 'unit_u1_combined', 'unit_u2_combined', 'prod_case']
  );

  // Merging second product's records deduplicates and preserves edited unit quantities
  const acProduct = {
    id: 'prod_ac',
    name: 'Split AC 1.5T',
    trackingType: 'dual_serial',
    sellingPrice: 38000,
    originalPrice: 42000,
    gstRate: 28,
  };
  const acRecords = mapWebUnitsToRecords(acProduct, [
    { id: 'u_ac_1', trackingType: 'dual_serial', serialNumber: 'IND-1', imei2: 'OUT-1' },
  ]);
  const combinedRecordsWeb = mergeWebTrackedUnitRecords(webRecords, [...webRecords, ...acRecords]);
  const combinedRecordsMobile = mergeMobileTrackedUnitRecords(mobileRecords, [...mobileRecords, ...acRecords]);
  assert.deepEqual(combinedRecordsMobile, combinedRecordsWeb);
  assert.equal(combinedRecordsWeb.length, 3);

  const editedQueue = webMergedQueue.map((it) =>
    it.key === 'unit_u1_combined' ? { ...it, quantity: 4 } : it
  );
  const acUnitItems = buildWebTrackedUnitItems(acRecords, WEB_DEFAULT_OPTIONS);
  const withAcQueue = replaceWebProductsWithUnitItems(
    [...editedQueue, { key: 'prod_ac', productId: 'prod_ac', name: 'Split AC 1.5T', barcode: '', quantity: 1 }],
    ['prod_ac'],
    acUnitItems
  );
  assert.equal(withAcQueue.find((it) => it.key === 'unit_u1_combined')?.quantity, 4);
  assert.equal(withAcQueue.some((it) => it.key === 'unit_u_ac_1_combined'), true);
  assert.equal(withAcQueue.some((it) => it.key === 'prod_ac'), false);

  // Verify the manual Load IMEI / Serial Stickers button was removed from both modals
  const webModalSrc = fs.readFileSync(path.resolve('src/components/BarcodePrintModal.jsx'), 'utf8');
  const mobileModalSrc = fs.readFileSync(path.resolve('mobile/src/components/BarcodePrintModal.tsx'), 'utf8');
  assert.equal(webModalSrc.includes('Load IMEI / Serial Stickers'), false);
  assert.equal(mobileModalSrc.includes('Load IMEI / Serial Stickers'), false);
  assert.equal(webModalSrc.includes('handleLoadTrackedUnitLabels'), false);
  assert.equal(mobileModalSrc.includes('handleLoadTrackedUnitLabels'), false);
});
