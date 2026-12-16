import assert from 'node:assert/strict';
import test from 'node:test';

import {
  cleanPhone,
  formatWhatsAppPhone,
  formatDateDDMMYYYY,
  formatTimeAMPM,
  formatWhatsAppAmount,
  buildWhatsAppInvoiceMessage,
  buildWhatsAppUrl
} from '../src/utils/whatsapp.js';

test('buildWhatsAppInvoiceMessage matches the standard receipt share template', () => {
  const invoice = {
    invoiceNumber: 'ORD3368',
    date: new Date(2026, 10, 8, 10, 24, 0),
    grandTotal: 4880,
    customer: {
      name: 'VIKASHBHAI',
      phone: '9876543210'
    }
  };
  const settings = {
    storeName: 'AMBYNUTS MOTA VARACHA',
    phone: '7984001628'
  };

  const actual = buildWhatsAppInvoiceMessage(invoice, settings);
  const expected = [
    'Hi VIKASHBHAI, Thank you for your purchase at AMBYNUTS MOTA VARACHA on 08/11/2026 10:24 AM. Your Invoice id is ORD3368 & your total amount is 4880.0.',
    '',
    'We welcome you again.',
    '',
    'Regards',
    'AMBYNUTS MOTA VARACHA,',
    '7984001628'
  ].join('\n');

  assert.equal(actual, expected);
});

test('formatWhatsAppAmount preserves integer .0 and fractional paise', () => {
  assert.equal(formatWhatsAppAmount(4880), '4880.0');
  assert.equal(formatWhatsAppAmount(0), '0.0');
  assert.equal(formatWhatsAppAmount(4880.5), '4880.5');
  assert.equal(formatWhatsAppAmount(4880.75), '4880.75');
  assert.equal(formatWhatsAppAmount(4880.001), '4880.0');
});

test('buildWhatsAppInvoiceMessage handles unnamed customer, missing store phone, and non-sale docs', () => {
  const baseDate = new Date(2026, 10, 8, 14, 5, 0);

  const counterMsg = buildWhatsAppInvoiceMessage(
    {
      invoiceNumber: 'INV-1001',
      date: baseDate,
      grandTotal: 250.5,
      customer: { name: '' }
    },
    { storeName: 'My Shop', phone: '' }
  );
  assert.match(counterMsg, /^Hi Customer, Thank you for your purchase at My Shop on 08\/11\/2026 02:05 PM\. Your Invoice id is INV-1001 & your total amount is 250\.5\./);
  assert.ok(counterMsg.endsWith('Regards\nMy Shop'));

  const returnMsg = buildWhatsAppInvoiceMessage(
    {
      isReturn: true,
      invoiceNumber: 'SR-00001',
      date: baseDate,
      grandTotal: 100,
      customer: { name: 'Ramesh' }
    },
    { storeName: 'My Shop', phone: '+91 9876543210' }
  );
  assert.match(returnMsg, /^Hi Ramesh, Your sales return at My Shop on 08\/11\/2026 02:05 PM is processed\. Your Return id is SR-00001 & your total refund amount is 100\.0\./);
  assert.ok(returnMsg.endsWith('Regards\nMy Shop,\n9876543210'));

  const noStoreMsg = buildWhatsAppInvoiceMessage(
    {
      invoiceNumber: 'INV-1002',
      date: baseDate,
      grandTotal: 500,
      customer: { name: '' }
    },
    { storeName: '', phone: '' }
  );
  assert.equal(
    noStoreMsg,
    'Hi Customer, Thank you for your purchase on 08/11/2026 02:05 PM. Your Invoice id is INV-1002 & your total amount is 500.0.\n\nWe welcome you again.'
  );
});

test('phone cleaning and wa.me URL generation handle different Indian formats', () => {
  assert.equal(cleanPhone('+91 79840-01628'), '917984001628');
  assert.equal(formatWhatsAppPhone('9876543210'), '919876543210');
  assert.equal(formatWhatsAppPhone('09876543210'), '919876543210');
  assert.equal(formatWhatsAppPhone('+91 98765 43210'), '919876543210');
  assert.equal(formatWhatsAppPhone(''), '');

  assert.equal(
    buildWhatsAppUrl('+91 98765-43210', 'Hi test'),
    'https://wa.me/919876543210?text=Hi%20test'
  );
  assert.equal(
    buildWhatsAppUrl('', 'Hi test'),
    'https://wa.me/?text=Hi%20test'
  );
});

test('date and time helpers safely handle invalid inputs', () => {
  assert.match(formatDateDDMMYYYY('invalid-date'), /^\d{2}\/\d{2}\/\d{4}$/);
  assert.match(formatTimeAMPM('invalid-date'), /^\d{2}:\d{2} (AM|PM)$/);
});
