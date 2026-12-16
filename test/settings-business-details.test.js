import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

import Settings from '../server/models/Settings.js';
import {
  BUSINESS_TYPE_OPTIONS,
  BUSINESS_CATEGORY_OPTIONS,
  resolveBusinessOptions,
} from '../shared/businessOptions.js';
import {
  DEFAULT_PHONE_COUNTRY_ISO,
  PHONE_COUNTRIES,
  applyPhoneInputChange,
  formatPhoneValue,
  parsePhoneValue,
  validatePhoneNumber,
} from '../shared/phoneCountries.js';
import { GU_TRANSLATIONS } from '../shared/i18n/gu.js';
import { HI_TRANSLATIONS } from '../shared/i18n/hi.js';

const require = createRequire(import.meta.url);

test('Settings Mongoose schema and server /api/settings support businessType and businessCategory', () => {
  const typePath = Settings.schema.path('businessType');
  const categoryPath = Settings.schema.path('businessCategory');

  assert.ok(typePath, 'Settings schema must define businessType');
  assert.ok(categoryPath, 'Settings schema must define businessCategory');
  assert.equal(typePath.instance, 'String');
  assert.equal(categoryPath.instance, 'String');
  assert.equal(typePath.defaultValue, '');
  assert.equal(categoryPath.defaultValue, '');

  const serverIndex = fs.readFileSync(path.resolve('server/index.js'), 'utf8');
  assert.match(serverIndex, /SETTINGS_ALLOWED_FIELDS\s*=\s*\[[\s\S]*?'businessType'[\s\S]*?'businessCategory'[\s\S]*?\]/);
  assert.match(serverIndex, /updateData\.businessType\s*!==\s*undefined/);
  assert.match(serverIndex, /updateData\.businessCategory\s*!==\s*undefined/);
});

test('shared and mobile businessOptions stay aligned and resolveBusinessOptions preserves custom values', () => {
  assert.ok(BUSINESS_TYPE_OPTIONS.length >= 6);
  assert.ok(BUSINESS_CATEGORY_OPTIONS.length >= 20);

  assert.deepEqual(
    resolveBusinessOptions(BUSINESS_TYPE_OPTIONS, 'Retail'),
    BUSINESS_TYPE_OPTIONS
  );
  const withCustom = resolveBusinessOptions(BUSINESS_TYPE_OPTIONS, 'Custom B2B');
  assert.equal(withCustom.length, BUSINESS_TYPE_OPTIONS.length + 1);
  assert.deepEqual(withCustom[withCustom.length - 1], {
    value: 'Custom B2B',
    label: 'Custom B2B',
    raw: true,
  });

  // Load mobile TypeScript businessOptions and compare preset lists
  const tsPath = path.resolve('mobile/node_modules/typescript/lib/typescript.js');
  const ts = require(tsPath);
  const mobileSource = fs.readFileSync(path.resolve('mobile/src/utils/businessOptions.ts'), 'utf8');
  const transpiled = ts.transpileModule(mobileSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  new Function('exports', 'module', transpiled)(mod.exports, mod);

  assert.deepEqual(mod.exports.BUSINESS_TYPE_OPTIONS, BUSINESS_TYPE_OPTIONS);
  assert.deepEqual(mod.exports.BUSINESS_CATEGORY_OPTIONS, BUSINESS_CATEGORY_OPTIONS);
});

test('web and mobile Settings screens expose all 9 Business Details fields and Tax, UPI & Invoice card', () => {
  const expectedBusinessLabels = [
    'Business details',
    'Upload logo',
    'Business name',
    'Business description or caption',
    'Business phone number',
    'Business email',
    'Business type',
    'Business category',
    'Business GSTIN',
    'Business address',
  ];
  const expectedTaxLabels = [
    'Tax, UPI & invoice details',
    'PAN number (optional)',
    'Store website (optional)',
    'Merchant UPI VPA ID',
    'A4 Invoice Terms & Conditions (one per line)',
  ];

  for (const rel of [
    'src/components/SettingsScreen.jsx',
    'mobile/src/screens/SettingsScreen.tsx',
  ]) {
    const content = fs.readFileSync(path.resolve(rel), 'utf8');
    for (const label of [...expectedBusinessLabels, ...expectedTaxLabels]) {
      assert.ok(content.includes(label), `${rel} should include "${label}"`);
      assert.ok(GU_TRANSLATIONS[label], `GU_TRANSLATIONS missing "${label}"`);
      assert.ok(HI_TRANSLATIONS[label], `HI_TRANSLATIONS missing "${label}"`);
    }
  }

  for (const opt of [...BUSINESS_TYPE_OPTIONS, ...BUSINESS_CATEGORY_OPTIONS]) {
    assert.ok(GU_TRANSLATIONS[opt.label], `GU_TRANSLATIONS missing option "${opt.label}"`);
    assert.ok(HI_TRANSLATIONS[opt.label], `HI_TRANSLATIONS missing option "${opt.label}"`);
  }

  // Verify custom typing support on both Web (AppComboInput) and Mobile (SelectField allowCustom)
  const webSettings = fs.readFileSync(path.resolve('src/components/SettingsScreen.jsx'), 'utf8');
  assert.doesNotMatch(webSettings, /Business logo/);
  assert.doesNotMatch(webSettings, /No logo uploaded/);
  assert.doesNotMatch(webSettings, /Compressed automatically for thermal receipt printing/);
  assert.doesNotMatch(webSettings, /<AppButton/);
  assert.match(webSettings, /LuX/);
  assert.match(webSettings, /handleRemoveLogo/);
  assert.match(webSettings, /accept="\.png,\.jpg,\.jpeg,image\/png,image\/jpeg"/);
  assert.doesNotMatch(webSettings, /ALLOWED_LOGO_MIME_TYPES[^;]*webp/);
  assert.doesNotMatch(webSettings, /ALLOWED_LOGO_MIME_TYPES[^;]*gif/);
  assert.ok(
    webSettings.includes('Supports PNG, JPG, JPEG.'),
    'src/components/SettingsScreen.jsx should show PNG/JPG supported formats hint in logo placeholder caption'
  );
  const webCombo = fs.readFileSync(path.resolve('src/components/common/AppComboInput.jsx'), 'utf8');
  assert.match(webSettings, /<AppComboInput[\s\S]*label="Business type"/);
  assert.match(webSettings, /<AppComboInput[\s\S]*label="Business category"/);
  assert.match(webCombo, /onChange\?\.\(e\.target\.value\)/);

  const mobileSettings = fs.readFileSync(path.resolve('mobile/src/screens/SettingsScreen.tsx'), 'utf8');
  const mobilePrimitives = fs.readFileSync(path.resolve('mobile/src/components/UIPrimitives.tsx'), 'utf8');
  assert.doesNotMatch(mobileSettings, /Business logo/);
  assert.doesNotMatch(mobileSettings, /No logo uploaded/);
  assert.match(mobileSettings, /LuX/);
  assert.match(mobileSettings, /ALLOWED_LOGO_MIME_TYPES/);
  assert.ok(
    mobileSettings.includes('Supports PNG, JPG, JPEG.'),
    'mobile/src/screens/SettingsScreen.tsx should show PNG/JPG supported formats hint in logo caption'
  );
  assert.ok(
    mobileSettings.includes('Please upload a PNG or JPG image file only.'),
    'mobile/src/screens/SettingsScreen.tsx should validate PNG/JPG logo files'
  );
  assert.match(mobileSettings, /<SelectField[\s\S]*label="Business type"[\s\S]*allowCustom/);
  assert.match(mobileSettings, /<SelectField[\s\S]*label="Business category"[\s\S]*allowCustom/);
  assert.match(mobileSettings, /58mm \(2-inch standard portable roll\)/);
  assert.match(mobileSettings, /80mm \(3-inch high-speed desktop roll\)/);
  assert.match(mobilePrimitives, /allowCustom\?: boolean/);
  assert.match(mobilePrimitives, /Use "\{\{value\}\}"/);

  for (const customKey of [
    'Search or type custom...',
    'Select or type business type',
    'Select or type business category',
    'Show options',
    'Use "{{value}}"',
    'Select country code',
    'Search country or code...',
    'Phone number is required.',
    'Enter a {{digits}}-digit phone number for {{country}} (+{{code}}).',
    'Enter a {{min}}-{{max}} digit phone number for {{country}} (+{{code}}).',
    'Please upload a PNG or JPG image file only.',
    'Supports PNG, JPG, JPEG.',
  ]) {
    assert.ok(GU_TRANSLATIONS[customKey], `GU_TRANSLATIONS missing "${customKey}"`);
    assert.ok(HI_TRANSLATIONS[customKey], `HI_TRANSLATIONS missing "${customKey}"`);
  }
});

test('country phone validation enforces +91 10-digit India rule and country-specific lengths', () => {
  assert.equal(DEFAULT_PHONE_COUNTRY_ISO, 'IN');
  assert.ok(PHONE_COUNTRIES.length >= 40);

  // Legacy unprefixed Indian 10-digit value parses under default +91 and passes
  const legacyParsed = parsePhoneValue('9999999999');
  assert.equal(legacyParsed.country.iso, 'IN');
  assert.equal(legacyParsed.country.dialCode, '91');
  assert.equal(legacyParsed.nationalNumber, '9999999999');
  assert.equal(validatePhoneNumber('9999999999', { required: true }).valid, true);

  // India (+91) requires exact 10 digits
  assert.equal(validatePhoneNumber('+919876543210', { required: true }).valid, true);
  const shortIndia = validatePhoneNumber('+9198765', { required: true });
  assert.equal(shortIndia.valid, false);
  assert.equal(shortIndia.reason, 'length');
  assert.equal(shortIndia.country.iso, 'IN');

  // Empty required fails, optional empty passes
  assert.deepEqual(
    { valid: validatePhoneNumber('', { required: true }).valid, reason: validatePhoneNumber('', { required: true }).reason },
    { valid: false, reason: 'required' }
  );
  assert.equal(validatePhoneNumber('', { required: false }).valid, true);

  // Typing caps at country maxLength and strips non-digits
  const typedIndia = applyPhoneInputChange('98765-43210999', 'IN');
  assert.equal(typedIndia.nextCountry.iso, 'IN');
  assert.equal(typedIndia.nextDigits, '9876543210');
  assert.equal(typedIndia.nextValue, '+919876543210');

  // Pasting international +971 switches country and enforces UAE 9-digit rule
  const pastedUae = applyPhoneInputChange('+971 50 123 4567', 'IN');
  assert.equal(pastedUae.nextCountry.iso, 'AE');
  assert.equal(pastedUae.nextDigits, '501234567');
  assert.equal(pastedUae.nextValue, '+971501234567');
  assert.equal(validatePhoneNumber(pastedUae.nextValue, { required: true }).valid, true);
  assert.equal(validatePhoneNumber(formatPhoneValue('AE', '5012345678'), { required: true }).valid, false);

  // Shared dial code (+1) preserves selected country (US vs CA)
  assert.equal(parsePhoneValue('+14165550199', 'CA').country.iso, 'CA');

  // Variable-length country (UK +44: 9-10 digits)
  assert.equal(validatePhoneNumber('+447911123456', { required: true }).valid, true);
  assert.equal(validatePhoneNumber('+44791112', { required: true }).valid, false);

  // SettingsScreen wires AppPhoneInput for Business phone number and guards invalid phone/email auto-save
  const webSettings = fs.readFileSync(path.resolve('src/components/SettingsScreen.jsx'), 'utf8');
  assert.match(webSettings, /<AppPhoneInput[\s\S]*label="Business phone number"/);
  assert.match(webSettings, /if \(key === 'phone' && !validatePhoneNumber\(nextVal/);
  assert.match(webSettings, /if \(key === 'email' && !isValidOptionalEmail\(nextVal/);
  assert.match(webSettings, /label="Business email"[\s\S]*isInvalid=\{hasInvalidBusinessEmail\}/);
  assert.match(webSettings, /if \(key === 'pan' && !isValidOptionalPan\(nextVal/);
  assert.match(webSettings, /label="PAN number \(optional\)"[\s\S]*isInvalid=\{hasInvalidPan\}/);
  assert.match(webSettings, /REQUIRED_CONFIG_FIELDS = new Set\(\['storeName', 'phone', 'address'\]\)/);
  assert.doesNotMatch(webSettings, /label="Merchant UPI VPA ID"\s+isRequired/);
  assert.ok(GU_TRANSLATIONS['Please enter a valid email address.']);
  assert.ok(HI_TRANSLATIONS['Please enter a valid email address.']);
  assert.ok(GU_TRANSLATIONS['PAN must be 10 characters (e.g. ABCDE1234F).']);
  assert.ok(HI_TRANSLATIONS['PAN must be 10 characters (e.g. ABCDE1234F).']);

  const serverIndex = fs.readFileSync(path.resolve('server/index.js'), 'utf8');
  assert.match(serverIndex, /if \(updateData\.email !== undefined\)[\s\S]*isValidEmail\(cleanEmail\)/);
  assert.match(serverIndex, /if \(updateData\.pan !== undefined\)[\s\S]*\[A-Z\]\{5\}\[0-9\]\{4\}\[A-Z\]/);

  // Mobile phoneCountries.ts stays aligned with shared/phoneCountries.js and mobile SettingsScreen wires PhoneInputField + guards
  const tsPath = path.resolve('mobile/node_modules/typescript/lib/typescript.js');
  const ts = require(tsPath);
  const mobilePhoneSource = fs.readFileSync(path.resolve('mobile/src/utils/phoneCountries.ts'), 'utf8');
  const transpiledPhone = ts.transpileModule(mobilePhoneSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const phoneMod = { exports: {} };
  new Function('exports', 'module', transpiledPhone)(phoneMod.exports, phoneMod);
  assert.equal(phoneMod.exports.DEFAULT_PHONE_COUNTRY_ISO, DEFAULT_PHONE_COUNTRY_ISO);
  assert.deepEqual(phoneMod.exports.PHONE_COUNTRIES, PHONE_COUNTRIES);
  assert.equal(phoneMod.exports.validatePhoneNumber('+919876543210', { required: true }).valid, true);
  assert.equal(phoneMod.exports.validatePhoneNumber('+9198765', { required: true }).valid, false);

  const mobileSettings = fs.readFileSync(path.resolve('mobile/src/screens/SettingsScreen.tsx'), 'utf8');
  const mobilePrimitives = fs.readFileSync(path.resolve('mobile/src/components/UIPrimitives.tsx'), 'utf8');
  assert.match(mobilePrimitives, /export function PhoneInputField/);
  assert.match(mobileSettings, /<PhoneInputField[\s\S]*label="Business phone number"/);
  assert.match(mobileSettings, /if \(key === 'phone' && !validatePhoneNumber\(nextVal/);
  assert.match(mobileSettings, /if \(key === 'email' && !isValidOptionalEmail\(nextVal/);
  assert.match(mobileSettings, /label="Business email"[\s\S]*isInvalid=\{hasInvalidBusinessEmail\}/);
  assert.match(mobileSettings, /if \(key === 'pan' && !isValidOptionalPan\(nextVal/);
  assert.match(mobileSettings, /label="PAN number \(optional\)"[\s\S]*isInvalid=\{hasInvalidPan\}/);
  assert.match(mobileSettings, /REQUIRED_CONFIG_FIELDS = new Set<keyof ConfigFormState>\(\[\s*'storeName',\s*'phone',\s*'address',\s*\]\)/);
  assert.doesNotMatch(mobileSettings, /label="Merchant UPI VPA ID"[\s\S]{0,80}\brequired\b/);
});

test('web and mobile Settings screens separate printer, prefixes, reminders, and serial tracking into distinct cards', () => {
  const expectedSectionStrings = [
    'Thermal printer',
    'Select the roll paper width used for POS receipts and PDF prints.',
    'Document & voucher prefixes',
    'Set starting prefixes for auto-generated invoice and voucher numbers.',
    'Automated overdue reminders',
    'Configure automatic WhatsApp link queueing and Email reminders for overdue invoices.',
    'Inventory & barcode tracking',
    'Control item-level serial number and IMEI tracking across inventory and billing.',
  ];

  for (const rel of [
    'src/components/SettingsScreen.jsx',
    'mobile/src/screens/SettingsScreen.tsx',
  ]) {
    const content = fs.readFileSync(path.resolve(rel), 'utf8');
    for (const label of expectedSectionStrings) {
      assert.ok(content.includes(label), `${rel} should include "${label}"`);
      assert.ok(GU_TRANSLATIONS[label], `GU_TRANSLATIONS missing "${label}"`);
      assert.ok(HI_TRANSLATIONS[label], `HI_TRANSLATIONS missing "${label}"`);
    }

    const printerIdx = content.indexOf('Thermal printer');
    const prefixIdx = content.indexOf('Document & voucher prefixes');
    const reminderIdx = content.indexOf('Automated overdue reminders');
    const enableReminderIdx = content.indexOf('Enable automated overdue reminders');
    const daysAfterIdx = content.indexOf('Days after due date to start reminding');
    const cooldownIdx = content.indexOf('Minimum days between repeat reminders');
    const trackingIdx = content.indexOf('Inventory & barcode tracking');
    const serialIdx = content.indexOf('Track Serial / IMEI');

    assert.ok(printerIdx !== -1 && prefixIdx > printerIdx, `${rel}: prefixes section should follow Thermal printer`);
    assert.ok(reminderIdx > prefixIdx, `${rel}: reminders section should follow prefixes`);
    assert.ok(enableReminderIdx > reminderIdx && daysAfterIdx > enableReminderIdx && cooldownIdx > daysAfterIdx, `${rel}: Enable automated overdue reminders toggle should precede reminder timing inputs`);
    assert.ok(trackingIdx > cooldownIdx && serialIdx > trackingIdx, `${rel}: Inventory & barcode tracking section should follow reminders`);
  }
});
