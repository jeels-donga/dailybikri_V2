import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { mock } from 'node:test';
import mongoose from 'mongoose';

import SupportRequest from '../server/models/SupportRequest.js';
import {
  SUPPORT_TOPICS,
  generateSupportTicketNumber,
  getPublicSupportConfig,
  validateSupportSubmission
} from '../server/utils/supportService.js';

test('getPublicSupportConfig, generateSupportTicketNumber, and validateSupportSubmission behave consistently', () => {
  const defaultCfg = getPublicSupportConfig({});
  assert.equal(defaultCfg.supportEmail, 'support@dailybikri.com');
  assert.equal(defaultCfg.routes.support, '/support');
  assert.equal(defaultCfg.routes.api, '/api/support');
  assert.deepEqual(defaultCfg.topics, SUPPORT_TOPICS);
  assert.ok(SUPPORT_TOPICS.includes('Book a Demo'));

  const customCfg = getPublicSupportConfig({
    SUPPORT_EMAIL: 'help@myshop.in',
    SUPPORT_PHONE: '+919876543210'
  });
  assert.equal(customCfg.supportEmail, 'help@myshop.in');
  assert.equal(customCfg.supportPhone, '+919876543210');

  const ticketNo = generateSupportTicketNumber(new Date('2026-12-03T10:00:00Z'));
  assert.match(ticketNo, /^SUP-261203-[A-F0-9]{4}$/);

  assert.match(validateSupportSubmission({ name: 'A' }).error, /name/i);
  assert.match(
    validateSupportSubmission({ name: 'Rahul Sharma', message: 'Need help with thermal printer setup' }).error,
    /email address or phone/i
  );
  assert.match(
    validateSupportSubmission({
      name: 'Rahul Sharma',
      email: 'not-an-email',
      message: 'Need help with thermal printer setup'
    }).error,
    /valid email/i
  );
  assert.match(
    validateSupportSubmission({
      name: 'Rahul Sharma',
      phone: '123',
      message: 'Need help with thermal printer setup'
    }).error,
    /valid phone/i
  );
  assert.match(
    validateSupportSubmission({
      name: 'Rahul Sharma',
      phone: '9876543210',
      message: 'short'
    }).error,
    /10 characters/i
  );

  const valid = validateSupportSubmission({
    name: '  Rahul Sharma ',
    email: 'RAHUL@EXAMPLE.COM',
    phone: '09876543210',
    storeName: 'Ganesh Kirana',
    topic: 'Unknown Custom Topic',
    message: 'Unable to print 58mm thermal bill from Android app.',
    language: 'gu',
    source: 'mobile'
  });
  assert.equal(valid.error, undefined);
  assert.deepEqual(valid.value, {
    name: 'Rahul Sharma',
    email: 'rahul@example.com',
    phone: '9876543210',
    storeName: 'Ganesh Kirana',
    topic: 'General Support',
    message: 'Unable to print 58mm thermal bill from Android app.',
    language: 'gu',
    source: 'mobile'
  });

  const demoRequest = validateSupportSubmission({
    name: 'Demo User',
    phone: '9876543210',
    topic: 'Book a Demo',
    message: 'I would like a free demo of DailyBikri for my retail store.'
  });
  assert.equal(demoRequest.error, undefined);
  assert.equal(demoRequest.value.topic, 'Book a Demo');
});

test('SupportRequest schema enforces enums and GET/POST /api/support work end-to-end', async () => {
  assert.deepEqual(SupportRequest.schema.path('language').enumValues, ['en', 'gu', 'hi']);
  assert.deepEqual(SupportRequest.schema.path('status').enumValues, ['OPEN', 'IN_PROGRESS', 'RESOLVED']);
  assert.equal(SupportRequest.schema.path('status').defaultValue, 'OPEN');

  process.env.NODE_ENV = 'test';
  global.mongoose = { conn: mongoose, promise: Promise.resolve(mongoose) };

  const storedTickets = [];
  const createMock = mock.method(SupportRequest, 'create', async (doc) => {
    const saved = {
      ...doc,
      _id: new mongoose.Types.ObjectId(),
      createdAt: new Date()
    };
    storedTickets.push(saved);
    return {
      ...saved,
      id: String(saved._id)
    };
  });

  const { default: app } = await import('../server/index.js');
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const infoRes = await fetch(`${baseUrl}/api/support`);
    const infoData = await infoRes.json();
    assert.equal(infoRes.status, 200);
    assert.equal(infoData.success, true);
    assert.equal(infoData.support.routes.support, '/support');
    assert.ok(Array.isArray(infoData.support.topics) && infoData.support.topics.length >= 5);
    assert.ok(infoData.support.topics.includes('Book a Demo'));

    const badRes = await fetch(`${baseUrl}/api/support`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'R', phone: '', email: '', message: 'hi' })
    });
    const badData = await badRes.json();
    assert.equal(badRes.status, 400);
    assert.equal(badData.success, false);

    const okRes = await fetch(`${baseUrl}/api/support`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Jeels Store',
        phone: '9876543210',
        email: 'owner@example.com',
        storeName: 'Shree Ganesh Kirana',
        topic: 'POS Billing & GST',
        message: 'Need assistance connecting our 58mm USB thermal printer.',
        language: 'hi'
      })
    });
    const okData = await okRes.json();
    assert.equal(okRes.status, 201);
    assert.equal(okData.success, true);
    assert.match(okData.ticket.ticketNumber, /^SUP-\d{6}-[A-F0-9]{4}$/);
    assert.equal(okData.ticket.topic, 'POS Billing & GST');
    assert.equal(storedTickets.length, 1);
    assert.equal(storedTickets[0].language, 'hi');
    assert.equal(storedTickets[0].status, 'OPEN');

    const demoRes = await fetch(`${baseUrl}/api/support`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Demo User',
        phone: '9876543210',
        email: 'demo@example.com',
        storeName: 'Demo Kirana',
        topic: 'Book a Demo',
        message: 'I would like a free demo of DailyBikri for my store.',
        language: 'gu'
      })
    });
    const demoData = await demoRes.json();
    assert.equal(demoRes.status, 201);
    assert.equal(demoData.success, true);
    assert.equal(demoData.ticket.topic, 'Book a Demo');
    assert.equal(storedTickets.length, 2);
    assert.equal(storedTickets[1].topic, 'Book a Demo');
    assert.equal(storedTickets[1].language, 'gu');
  } finally {
    createMock.mock.restore();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('public support page, routing, sitemap, and SPA rewrite stay wired consistently', () => {
  const vercelJson = JSON.parse(fs.readFileSync(path.resolve('vercel.json'), 'utf8'));
  assert.ok(
    vercelJson.rewrites?.some((r) => r.destination === '/index.html'),
    'vercel.json must rewrite non-API routes such as /support to /index.html'
  );

  const appJsx = fs.readFileSync(path.resolve('src/App.jsx'), 'utf8');
  assert.match(appJsx, /SupportLanding/);
  assert.match(appJsx, /SUPPORT_ROUTE/);
  assert.match(appJsx, /openSupportPage/);
  assert.match(appJsx, /openSupportPage\(\{ demo: true \}\)/);

  const supportLanding = fs.readFileSync(path.resolve('src/components/SupportLanding.jsx'), 'utf8');
  assert.match(supportLanding, /WebsiteChrome/);
  assert.match(supportLanding, /\/api\/support/);
  assert.match(supportLanding, /demoIntent/);
  assert.match(supportLanding, /Book a Demo/);
  assert.match(supportLanding, /support-form/);

  const chrome = fs.readFileSync(path.resolve('src/components/common/WebsiteChrome.jsx'), 'utf8');
  assert.match(chrome, /href="\/support"/);
  assert.match(chrome, /onBookDemo/);
  assert.match(chrome, /Book Demo/);

  const sitemapXml = fs.readFileSync(path.resolve('public/sitemap.xml'), 'utf8');
  assert.match(sitemapXml, /https:\/\/dailybikri\.com\/support/);

  const llmsTxt = fs.readFileSync(path.resolve('public/llms.txt'), 'utf8');
  assert.match(llmsTxt, /https:\/\/dailybikri\.com\/support/);
  assert.match(llmsTxt, /\/api\/support/);
});
