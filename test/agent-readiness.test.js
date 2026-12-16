import fs from 'fs';
import path from 'path';
import assert from 'assert';

console.log('=== RUNNING AGENT READINESS & HTML VALIDATION TESTS ===\n');

// 1. Read index.html
const indexPath = path.resolve('index.html');
assert(fs.existsSync(indexPath), 'index.html must exist');
const htmlContent = fs.readFileSync(indexPath, 'utf-8');

// Helper to extract text content between tags
function extractRawText(html) {
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Helper to extract content within root
const rootMatch = htmlContent.match(/<div id="root">([\s\S]*?)<\/div>/i);
assert(rootMatch, 'HTML must contain a <div id="root"> element');
const rootHtml = rootMatch[1];
const rootRawText = extractRawText(rootHtml);

// TEST 1: Raw text length >= 500 characters
console.log(`[TEST 1] Root content text length: ${rootRawText.length} characters (Requirement: >= 500)`);
assert(rootRawText.length >= 500, `Raw text content in root is ${rootRawText.length}, expected >= 500`);
console.log('  -> PASSED: Exceeds 500 characters requirement.\n');

// TEST 2: Clear H1 tag
const h1Match = htmlContent.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
assert(h1Match, 'Page must contain an <h1> tag');
const h1Text = extractRawText(h1Match[1]);
console.log(`[TEST 2] Main H1 Heading: "${h1Text}"`);
assert(h1Text.length > 5, 'H1 heading must be meaningful');
console.log('  -> PASSED: Clear and meaningful H1 present.\n');

// TEST 3: Sequential heading levels
const headingRegex = /<(h[1-6])[^>]*>([\s\S]*?)<\/\1>/gi;
const headings = [];
let match;
while ((match = headingRegex.exec(rootHtml)) !== null) {
  headings.push({ level: parseInt(match[1][1], 10), text: extractRawText(match[2]) });
}

console.log(`[TEST 3] Found ${headings.length} headings in root. Checking sequence...`);
let prevLevel = 0;
for (const h of headings) {
  console.log(`  - <h${h.level}>: ${h.text}`);
  if (prevLevel > 0) {
    assert(h.level <= prevLevel + 1, `Invalid heading jump from h${prevLevel} to h${h.level}`);
  } else {
    assert(h.level === 1, `First heading must be h1, got h${h.level}`);
  }
  prevLevel = h.level;
}
console.log('  -> PASSED: All heading levels are strictly sequential (h1 -> h2 -> h3).\n');

// TEST 4: Inner modules / pages main text in raw HTML
const requiredModules = ['pos', 'inventory', 'khata', 'invoices', 'dashboard', 'settings', 'api'];
console.log(`[TEST 4] Verifying inner page module sections...`);
for (const mod of requiredModules) {
  const sectionExists = rootHtml.includes(`id="${mod}"`);
  assert(sectionExists, `Module #${mod} must have corresponding section or article in raw HTML`);
  console.log(`  - #${mod}: Found in raw HTML`);
}
console.log('  -> PASSED: All inner modules have semantic raw HTML representation.\n');

// TEST 5: Meta tags and open-graph validation
console.log(`[TEST 5] Checking SEO and agent meta tags...`);
assert(/<meta name="description" content="[^"]{20,}"/i.test(htmlContent), 'Meta description must be present and descriptive');
assert(/<meta property="og:title"/i.test(htmlContent), 'og:title must be present');
assert(/<meta property="og:description"/i.test(htmlContent), 'og:description must be present');
assert(/<link rel="canonical"/i.test(htmlContent), 'Canonical URL must be present');
console.log('  -> PASSED: Meta description, OpenGraph, and canonical link present.\n');

// TEST 6: Machine-readable files
console.log(`[TEST 6] Checking machine-readable files...`);
const robotsPath = path.resolve('public/robots.txt');
const sitemapPath = path.resolve('public/sitemap.xml');
const llmsPath = path.resolve('public/llms.txt');

assert(fs.existsSync(robotsPath), 'public/robots.txt must exist');
assert(fs.existsSync(sitemapPath), 'public/sitemap.xml must exist');
assert(fs.existsSync(llmsPath), 'public/llms.txt must exist');

const robotsTxt = fs.readFileSync(robotsPath, 'utf-8');
assert(robotsTxt.includes('Sitemap:'), 'robots.txt must declare sitemap location');

const sitemapXml = fs.readFileSync(sitemapPath, 'utf-8');
assert(sitemapXml.includes('<loc>https://dailybikri.com/</loc>'), 'sitemap.xml must include home URL');

const llmsTxt = fs.readFileSync(llmsPath, 'utf-8');
assert(llmsTxt.includes('# DailyBikri'), 'llms.txt must describe the system');

console.log('  - public/robots.txt: VALID');
console.log('  - public/sitemap.xml: VALID');
console.log('  - public/llms.txt: VALID');
console.log('  -> PASSED: All agentic/machine-readable files exist and conform to standards.\n');

console.log('====================================================');
console.log('🎉 ALL AGENT READINESS & HTML AUDIT TESTS PASSED 100%!');
console.log('====================================================\n');
