// Hashes the static files that Vite copies from public/ into dist/ and rewrites
// the references to them. Vite already hashes JS and CSS bundles in dist/assets.
// Run automatically after `vite build` (see package.json).
//
// Images, fonts, and the two remaining public files (theme-init.js and
// fonts/fonts.css) get a content hash in the file name, so they can be served
// with a one-year immutable cache header.
//
// Files are hashed in two passes: binary assets first, then text assets that
// reference them. This keeps every hash in sync with the final file content.

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const DIST_DIR = path.resolve('dist');
const BINARY_EXTENSIONS = new Set(['.svg', '.png', '.ico', '.webp', '.jpg', '.jpeg', '.woff2']);
const TEXT_ASSET_EXTENSIONS = new Set(['.css', '.js']);
const TEXT_EXTENSIONS = new Set(['.html', '.js', '.css', '.json', '.webmanifest', '.xml', '.txt']);
const SKIPPED_DIRS = new Set(['assets']);
const HASH_LENGTH = 10;

async function walk(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walk(fullPath)));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }
  return files;
}

function hashContent(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex').slice(0, HASH_LENGTH);
}

function toUrlPath(relativePath) {
  return '/' + relativePath.split(path.sep).join('/');
}

async function hashFiles(extensions) {
  const allFiles = await walk(DIST_DIR);
  const renames = [];

  for (const filePath of allFiles) {
    const relativePath = path.relative(DIST_DIR, filePath);
    const topDir = relativePath.split(path.sep)[0];
    if (SKIPPED_DIRS.has(topDir)) continue;

    const extension = path.extname(filePath).toLowerCase();
    if (!extensions.has(extension)) continue;

    const baseName = path.basename(filePath, extension);
    if (new RegExp(`-[0-9a-f]{${HASH_LENGTH}}$`).test(baseName)) continue;

    const content = await fs.readFile(filePath);
    const hash = hashContent(content);
    const newName = `${baseName}-${hash}${extension}`;
    const newPath = path.join(path.dirname(filePath), newName);

    await fs.rename(filePath, newPath);
    renames.push({
      from: toUrlPath(relativePath),
      to: toUrlPath(path.join(path.dirname(relativePath), newName))
    });
  }

  return renames;
}

async function rewriteReferences(renames) {
  if (renames.length === 0) return 0;

  // Longest first, so one URL cannot partially replace another.
  renames.sort((a, b) => b.from.length - a.from.length);

  // Walk again, because hashed files have new paths.
  const files = await walk(DIST_DIR);
  let updatedFiles = 0;
  for (const filePath of files) {
    const extension = path.extname(filePath).toLowerCase();
    if (!TEXT_EXTENSIONS.has(extension)) continue;

    const original = await fs.readFile(filePath, 'utf8');
    let updated = original;
    for (const { from, to } of renames) {
      updated = updated.split(from).join(to);
    }

    if (updated !== original) {
      await fs.writeFile(filePath, updated, 'utf8');
      updatedFiles += 1;
    }
  }
  return updatedFiles;
}

async function main() {
  try {
    await fs.access(DIST_DIR);
  } catch {
    console.log('[hash-static-assets] dist/ does not exist yet, skipping.');
    return;
  }

  const binaryRenames = await hashFiles(BINARY_EXTENSIONS);
  const updatedAfterBinary = await rewriteReferences(binaryRenames);

  const textRenames = await hashFiles(TEXT_ASSET_EXTENSIONS);
  const updatedAfterText = await rewriteReferences(textRenames);

  const total = binaryRenames.length + textRenames.length;
  if (total === 0) {
    console.log('[hash-static-assets] No public assets to hash.');
    return;
  }

  console.log(
    `[hash-static-assets] Hashed ${total} file(s) and updated ${updatedAfterBinary + updatedAfterText} reference file(s).`
  );
}

main().catch((error) => {
  console.error('[hash-static-assets] Failed:', error);
  process.exit(1);
});
