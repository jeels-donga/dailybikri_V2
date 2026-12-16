import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  MODULE_LABELS,
  SHOW_PUBLIC_PRICING_PAGE,
  SHOW_STORE_PLAN_PAGE,
  SUBSCRIPTION_PLANS,
  TRIAL_DAYS,
  TRIAL_PLAN_DEFINITION
} from '../shared/subscriptionPlans.js';

test('GET /api/pricing returns public plan catalog, trial metadata, and module labels without DB dependency', async () => {
  process.env.NODE_ENV = 'test';
  const { default: app } = await import('../server-mysql/index.js');
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const res = await fetch(`${baseUrl}/api/pricing`);
    const data = await res.json();

    assert.equal(res.status, 200);
    assert.equal(data.success, true);
    assert.equal(data.trialDays, TRIAL_DAYS);
    assert.deepEqual(data.trialPlan, TRIAL_PLAN_DEFINITION);
    assert.deepEqual(data.plans, SUBSCRIPTION_PLANS);
    assert.deepEqual(data.moduleLabels, MODULE_LABELS);

    const aliasRes = await fetch(`${baseUrl}/api/subscription/plans`);
    const aliasData = await aliasRes.json();
    assert.equal(aliasRes.status, 200);
    assert.deepEqual(aliasData, data);

    if (!SHOW_PUBLIC_PRICING_PAGE) {
      for (const hiddenPath of ['/pricing', '/plans']) {
        const redirectRes = await fetch(`${baseUrl}${hiddenPath}`, { redirect: 'manual' });
        assert.equal(redirectRes.status, 302);
        assert.equal(redirectRes.headers.get('location'), '/');
      }
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('public pricing landing page, router, navigation, sitemap, and SPA rewrite stay wired consistently', () => {
  const vercelJson = JSON.parse(fs.readFileSync(path.resolve('vercel.json'), 'utf8'));
  assert.ok(
    vercelJson.rewrites?.some((r) => r.destination === '/index.html'),
    'vercel.json must rewrite non-API routes to /index.html'
  );
  if (!SHOW_PUBLIC_PRICING_PAGE) {
    assert.ok(
      vercelJson.redirects?.some((r) => r.source === '/pricing' && r.destination === '/'),
      'vercel.json must redirect /pricing to / while pricing page is hidden'
    );
    assert.ok(
      vercelJson.redirects?.some((r) => r.source === '/plans' && r.destination === '/'),
      'vercel.json must redirect /plans to / while pricing page is hidden'
    );
  }

  const appJsx = fs.readFileSync(path.resolve('src/App.jsx'), 'utf8');
  assert.match(appJsx, /PricingLanding/);
  assert.match(appJsx, /PRICING_ROUTE/);
  assert.match(appJsx, /openPricingPage/);
  assert.match(appJsx, /SHOW_PUBLIC_PRICING_PAGE/);

  const pricingLanding = fs.readFileSync(path.resolve('src/components/PricingLanding.jsx'), 'utf8');
  assert.match(pricingLanding, /WebsiteChrome/);
  assert.match(pricingLanding, /PricingPlansGrid/);
  assert.match(pricingLanding, /\/api\/pricing/);

  const chrome = fs.readFileSync(path.resolve('src/components/common/WebsiteChrome.jsx'), 'utf8');
  assert.match(chrome, /href="\/pricing"/);
  assert.match(chrome, /SHOW_PUBLIC_PRICING_PAGE/);

  const landing = fs.readFileSync(path.resolve('src/components/WebsiteLanding.jsx'), 'utf8');
  assert.match(landing, /id="pricing"/);
  assert.match(landing, /SHOW_PUBLIC_PRICING_PAGE/);

  const sitemapXml = fs.readFileSync(path.resolve('public/sitemap.xml'), 'utf8');
  assert.match(sitemapXml, /https:\/\/dailybikri\.com\/pricing/);

  const llmsTxt = fs.readFileSync(path.resolve('public/llms.txt'), 'utf8');
  assert.match(llmsTxt, /https:\/\/dailybikri\.com\/pricing/);
  assert.match(llmsTxt, /\/api\/pricing/);

  assert.equal(SHOW_PUBLIC_PRICING_PAGE, false);
  assert.equal(SHOW_STORE_PLAN_PAGE, false);
});
