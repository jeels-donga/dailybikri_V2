import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  FEATURES_ROUTE,
  isFeaturesPath,
  isPublicWebsitePath,
  resolvePublicViewFromLocation
} from '../src/utils/authRouting.js';

test('features route resolves as a public website view with clean path variations', () => {
  assert.equal(FEATURES_ROUTE, '/features');
  assert.equal(isFeaturesPath('/features'), true);
  assert.equal(isFeaturesPath('/features/'), true);
  assert.equal(isFeaturesPath('/feature'), false);
  assert.equal(isFeaturesPath('/'), false);
  assert.equal(isPublicWebsitePath('/features'), true);

  assert.deepEqual(resolvePublicViewFromLocation('/features', '', ''), {
    view: 'features',
    initialMode: 'signin',
    section: null
  });
  assert.deepEqual(resolvePublicViewFromLocation('/features/', '', ''), {
    view: 'features',
    initialMode: 'signin',
    section: null
  });
});

test('public features landing page, router, navigation, sitemap, and SPA rewrite stay wired consistently', () => {
  const vercelJson = JSON.parse(fs.readFileSync(path.resolve('vercel.json'), 'utf8'));
  assert.ok(
    vercelJson.rewrites?.some((r) => r.destination === '/index.html'),
    'vercel.json must rewrite /features to /index.html'
  );

  const appJsx = fs.readFileSync(path.resolve('src/App.jsx'), 'utf8');
  assert.match(appJsx, /FeaturesLanding/);
  assert.match(appJsx, /FEATURES_ROUTE/);
  assert.match(appJsx, /openFeaturesPage/);
  assert.match(appJsx, /isViewingFeaturesPage/);

  const featuresLanding = fs.readFileSync(path.resolve('src/components/FeaturesLanding.jsx'), 'utf8');
  assert.match(featuresLanding, /WebsiteChrome/);
  assert.match(featuresLanding, /Browse features by module/);
  assert.match(featuresLanding, /Core workflows/);
  assert.match(featuresLanding, /\/pricing/);
  assert.match(featuresLanding, /\/support/);

  const chrome = fs.readFileSync(path.resolve('src/components/common/WebsiteChrome.jsx'), 'utf8');
  assert.match(chrome, /href="\/features"/);
  assert.match(chrome, /activePage === 'features'/);
  assert.match(chrome, /FEATURE_SUBMENU_ITEMS/);
  assert.match(chrome, /Toggle features sub-menu/);

  const catalogSrc = fs.readFileSync(path.resolve('src/utils/websiteFeatureCatalog.js'), 'utf8');
  assert.match(catalogSrc, /POS Billing/);
  assert.match(catalogSrc, /A4 Tax Invoice/);
  assert.match(catalogSrc, /Customer Khata/);
  assert.match(catalogSrc, /Rojgar & Payroll/);
  assert.match(catalogSrc, /GST Compliance/);
  assert.match(catalogSrc, /Real-Time Sync/);
  assert.match(catalogSrc, /SUPPORTED_INDUSTRIES/);
  assert.match(catalogSrc, /Diamond & Jewelry/);
  assert.match(featuresLanding, /id="submenu"/);
  assert.match(featuresLanding, /FEATURE_SUBMENU_ITEMS/);
  assert.match(featuresLanding, /SupportedIndustriesSection/);

  const sitemapXml = fs.readFileSync(path.resolve('public/sitemap.xml'), 'utf8');
  assert.match(sitemapXml, /https:\/\/dailybikri\.com\/features/);

  const llmsTxt = fs.readFileSync(path.resolve('public/llms.txt'), 'utf8');
  assert.match(llmsTxt, /https:\/\/dailybikri\.com\/features/);
});
