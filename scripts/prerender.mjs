// Renders the public marketing pages to HTML at build time and writes them
// into dist/. The files are served for /pricing, /features, /support and
// /download, so crawlers and no-JS visitors get full content.

import fs from 'node:fs/promises';
import path from 'node:path';
import { renderPage, renderAppShell, renderAuthShell } from '../dist-ssr/entry-server.js';
import { SHOW_PUBLIC_PRICING_PAGE } from '../shared/subscriptionPlans.js';

const SITE_URL = 'https://dailybikri.com';

const PAGES = [
  {
    route: 'website',
    file: 'home.html',
    url: `${SITE_URL}/`,
    title: 'DailyBikri Billing & POS System - Retail Point of Sale, Inventory & Digital Khata',
    description:
      'DailyBikri is a fast retail point-of-sale (POS) and inventory management system with automated GST calculations, thermal receipt printing, digital customer khata (credit ledger), and WhatsApp payment reminders.'
  },
  {
    route: 'pricing',
    file: 'pricing.html',
    url: `${SITE_URL}/pricing`,
    title: 'DailyBikri Pricing & Plans - POS, Inventory & Khata',
    description:
      'Compare DailyBikri Base, Standard and Enterprise plans. Every store starts with a 15-day full-featured free trial for POS billing, inventory, Khata and GST invoicing.'
  },
  {
    route: 'features',
    file: 'features.html',
    url: `${SITE_URL}/features`,
    title: 'DailyBikri Features - POS, Inventory, Khata & Accounting',
    description:
      'See every DailyBikri module: barcode POS billing, thermal receipts, inventory, customer Khata, purchases, expenses, cash and bank books, accounting and reports.'
  },
  {
    route: 'support',
    file: 'support.html',
    url: `${SITE_URL}/support`,
    title: 'DailyBikri Support & Help Center',
    description:
      'Get help with DailyBikri POS billing, thermal printers, Android APK, customer Khata, UPI reminders, GST setup and subscription plans.'
  },
  {
    route: 'download',
    file: 'download.html',
    url: `${SITE_URL}/download`,
    title: 'Download DailyBikri Android App - POS & Billing',
    description:
      'Download the DailyBikri Android APK for mobile POS billing, barcode scanning, inventory and customer Khata that syncs with your web store.'
  }
];

// Put a static shell inside #root so client-only routes paint before JS loads.
function withShell(html, shell) {
  const rootOpen = '<div id="root">';
  const start = html.indexOf(rootOpen);
  if (start === -1) throw new Error('[prerender] Could not find #root in dist/index.html');
  const endMarker = '<!--app-html-end-->';
  const endAt = html.indexOf(endMarker, start);
  if (endAt === -1) throw new Error('[prerender] Could not find the app html end marker');
  const rootClose = html.indexOf('</div>', endAt + endMarker.length);
  if (rootClose === -1) throw new Error('[prerender] Could not find the closing #root tag');
  return html.slice(0, start + rootOpen.length) + shell + html.slice(rootClose);
}

function replaceFirst(source, pattern, replacement, label) {
  if (!pattern.test(source)) {
    throw new Error(`[prerender] Could not find ${label} in dist/index.html`);
  }
  return source.replace(pattern, replacement);
}

async function main() {
  const templatePath = path.resolve('dist/index.html');
  const template = await fs.readFile(templatePath, 'utf8');

  for (const page of PAGES) {
    if (page.route === 'pricing' && !SHOW_PUBLIC_PRICING_PAGE) {
      continue;
    }
    const appHtml = renderPage(page.route);
    if (!appHtml || appHtml.length < 500) {
      throw new Error(`[prerender] ${page.route} rendered almost no markup`);
    }

    let html = replaceFirst(
      template,
      /<!--app-html-start-->[\s\S]*<!--app-html-end-->/,
      appHtml,
      'the app html markers'
    );
    html = replaceFirst(html, /<title>[\s\S]*?<\/title>/, `<title>${page.title}</title>`, 'the title');
    html = replaceFirst(
      html,
      /<meta name="description" content="[^"]*" \/>/,
      `<meta name="description" content="${page.description}" />`,
      'the description'
    );
    html = replaceFirst(
      html,
      /<link rel="canonical" href="[^"]*" \/>/,
      `<link rel="canonical" href="${page.url}" />`,
      'the canonical link'
    );
    html = replaceFirst(
      html,
      /<meta property="og:url" content="[^"]*" \/>/,
      `<meta property="og:url" content="${page.url}" />`,
      'the og:url tag'
    );
    html = replaceFirst(
      html,
      /<meta property="og:title" content="[^"]*" \/>/,
      `<meta property="og:title" content="${page.title}" />`,
      'the og:title tag'
    );
    html = replaceFirst(
      html,
      /<meta property="og:description" content="[^"]*" \/>/,
      `<meta property="og:description" content="${page.description}" />`,
      'the og:description tag'
    );

    await fs.writeFile(path.resolve('dist', page.file), html, 'utf8');
    console.log(`[prerender] Wrote dist/${page.file} (${appHtml.length} bytes of app markup)`);
  }

  // Static shells for the client-only routes. Vercel and Express send these
  // before the app bundle runs. The bundle then replaces the shell.
  await fs.writeFile(path.resolve('dist/app.html'), withShell(template, renderAppShell()), 'utf8');
  await fs.writeFile(path.resolve('dist/auth.html'), withShell(template, renderAuthShell()), 'utf8');
  console.log('[prerender] Wrote dist/app.html and dist/auth.html shells');

  // The SSR bundle is only needed for this build step.
  await fs.rm(path.resolve('dist-ssr'), { recursive: true, force: true });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
