import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

import {
  DEFAULT_LANGUAGE,
  LANGUAGE_OPTIONS,
  LANGUAGE_STORAGE_KEY,
  SUPPORTED_LANGUAGES,
  TRANSLATIONS,
  getLanguageOption,
  interpolate,
  parseStoredLanguagePayload,
  resolveSessionLanguage,
  sanitizeLanguage,
  translate,
} from '../shared/i18n/index.js';
import { GU_TRANSLATIONS } from '../shared/i18n/gu.js';
import { HI_TRANSLATIONS } from '../shared/i18n/hi.js';

const require = createRequire(import.meta.url);

function extractPlaceholders(str) {
  return (String(str).match(/\{\{[^}]+\}\}/g) || []).slice().sort();
}

function walkFiles(dir, extensions) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.expo') continue;
      out.push(...walkFiles(full, extensions));
    } else if (extensions.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

function parseMobileCatalogObject(relPath, exportName) {
  const source = fs.readFileSync(path.resolve(relPath), 'utf8');
  const marker = `export const ${exportName}: Record<string, string> = `;
  assert.ok(source.startsWith(marker), `${relPath} must export ${exportName}`);
  const jsonText = source.slice(marker.length).trim().replace(/;\s*$/, '');
  return JSON.parse(jsonText);
}

test('default language is English and Gujarati + Hindi options are configured cleanly', () => {
  assert.equal(DEFAULT_LANGUAGE, 'en');
  assert.deepEqual(SUPPORTED_LANGUAGES, ['en', 'gu', 'hi']);
  assert.equal(LANGUAGE_OPTIONS.length, 3);

  assert.deepEqual(
    LANGUAGE_OPTIONS.map((opt) => ({
      code: opt.code,
      nativeName: opt.nativeName,
      intlLocale: opt.intlLocale,
    })),
    [
      { code: 'en', nativeName: 'English', intlLocale: 'en-IN' },
      { code: 'gu', nativeName: 'ગુજરાતી', intlLocale: 'gu-IN' },
      { code: 'hi', nativeName: 'हिन्दी', intlLocale: 'hi-IN' },
    ]
  );

  assert.equal(sanitizeLanguage(), 'en');
  assert.equal(sanitizeLanguage('unknown-lang'), 'en');
  assert.equal(sanitizeLanguage('gu'), 'gu');
  assert.equal(sanitizeLanguage('gu-IN'), 'gu');
  assert.equal(sanitizeLanguage('Gujarati'), 'gu');
  assert.equal(sanitizeLanguage('ગુજરાતી'), 'gu');
  assert.equal(sanitizeLanguage('hi'), 'hi');
  assert.equal(sanitizeLanguage('hi-IN'), 'hi');
  assert.equal(sanitizeLanguage('Hindi'), 'hi');
  assert.equal(sanitizeLanguage('हिन्दी'), 'hi');
  assert.equal(getLanguageOption('gu').nativeName, 'ગુજરાતી');
  assert.equal(getLanguageOption('hi').nativeName, 'हिन्दी');
  assert.equal(getLanguageOption('invalid').code, 'en');
});

test('interpolation, whitespace normalization, and fallback translation work accurately', () => {
  assert.equal(interpolate('Bills: {{count}} (₹{{total}})', { count: 4, total: '1,250' }), 'Bills: 4 (₹1,250)');
  assert.equal(interpolate('Missing: {{missing}}', {}), 'Missing: ');

  assert.equal(translate('en', 'Settings'), 'Settings');
  assert.equal(translate('gu', 'Settings'), GU_TRANSLATIONS['Settings']);
  assert.equal(translate('hi', 'Settings'), HI_TRANSLATIONS['Settings']);
  assert.notEqual(GU_TRANSLATIONS['Settings'], 'Settings');
  assert.notEqual(HI_TRANSLATIONS['Settings'], 'Settings');

  // Whitespace normalization matches single-line dictionary entries
  assert.equal(translate('gu', '  Settings  '), GU_TRANSLATIONS['Settings']);
  assert.equal(translate('hi', 'Bill\n  Summary & Payment'), HI_TRANSLATIONS['Bill Summary & Payment']);

  // Interpolation works in Gujarati and Hindi
  assert.equal(
    translate('gu', 'Invoice {{invoiceNumber}} created!', { invoiceNumber: 'INV-1005' }).includes('INV-1005'),
    true
  );
  assert.equal(
    translate('hi', 'Invoice {{invoiceNumber}} created!', { invoiceNumber: 'INV-1005' }).includes('INV-1005'),
    true
  );
});

test('session language resolution keeps English default on fresh/logged-out sessions and syncs authenticated store/user preferences', () => {
  assert.deepEqual(parseStoredLanguagePayload(null), {
    language: 'en',
    source: 'default',
    explicit: false,
  });
  assert.deepEqual(parseStoredLanguagePayload(JSON.stringify({ language: 'gu', source: 'user' })), {
    language: 'gu',
    source: 'user',
    explicit: true,
  });

  // Unauthenticated defaults to English unless user explicitly chose a language
  assert.equal(
    resolveSessionLanguage({
      isAuthenticated: false,
      settingsLanguage: 'gu',
      storedMeta: { language: 'en', source: 'default', explicit: false },
    }),
    'en'
  );
  assert.equal(
    resolveSessionLanguage({
      isAuthenticated: false,
      settingsLanguage: 'hi',
      storedMeta: { language: 'gu', source: 'user', explicit: true },
    }),
    'gu'
  );

  // Authenticated uses store language when user hasn't set an explicit personal override
  assert.equal(
    resolveSessionLanguage({
      isAuthenticated: true,
      settingsLanguage: 'hi',
      storedMeta: { language: 'en', source: 'store', explicit: true },
    }),
    'hi'
  );
  assert.equal(
    resolveSessionLanguage({
      isAuthenticated: true,
      settingsLanguage: 'hi',
      storedMeta: { language: 'gu', source: 'user', explicit: true },
    }),
    'gu'
  );
});

test('backend Settings schema, API allowlist, HTML/CSS fonts, and mobile i18n core stay aligned', () => {
  const schemaSql = fs.readFileSync(path.resolve('server-mysql/migrations/001_initial_schema.sql'), 'utf8');
  assert.match(schemaSql, /CREATE TABLE IF NOT EXISTS settings[\s\S]*?\blanguage\s+ENUM\('en','gu','hi'\)\s+NOT NULL\s+DEFAULT\s+'en'/);

  const settingsRoutes = fs.readFileSync(path.resolve('server-mysql/routes/settings.js'), 'utf8');
  assert.match(settingsRoutes, /SETTINGS_ALLOWED_FIELDS\s*=\s*\[[\s\S]*?'language'[\s\S]*?\]/);

  const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
  assert.match(indexHtml, /Noto\+Sans\+Devanagari/);
  assert.match(indexHtml, /Noto\+Sans\+Gujarati/);

  const indexCss = fs.readFileSync(path.resolve('src/index.css'), 'utf8');
  assert.match(indexCss, /Noto Sans Gujarati/);
  assert.match(indexCss, /Noto Sans Devanagari/);

  const mobileCore = fs.readFileSync(path.resolve('mobile/src/i18n/core.ts'), 'utf8');
  assert.match(mobileCore, /DEFAULT_LANGUAGE:\s*AppLanguage\s*=\s*'en'/);
  assert.match(mobileCore, /SUPPORTED_LANGUAGES:\s*AppLanguage\[\]\s*=\s*\['en',\s*'gu',\s*'hi'\]/);
  assert.match(mobileCore, /LANGUAGE_STORAGE_KEY\s*=\s*'ezo_language'/);
  assert.equal(LANGUAGE_STORAGE_KEY, 'ezo_language');

  // Verify switcher entry points exist across web and mobile surfaces
  for (const rel of [
    'src/components/common/LanguageSwitcher.jsx',
    'src/components/common/WebsiteChrome.jsx',
    'src/components/AppLayout.jsx',
    'src/components/AuthScreenShell.jsx',
    'mobile/src/components/LanguageSwitcher.tsx',
    'mobile/src/components/AppLayout.tsx',
    'mobile/src/components/auth/AuthScreenShell.tsx',
  ]) {
    const content = fs.readFileSync(path.resolve(rel), 'utf8');
    if (!rel.includes('LanguageSwitcher')) {
      assert.match(content, /LanguageSwitcher/, `${rel} should wire LanguageSwitcher`);
    }
  }
  for (const rel of [
    'src/components/WebsiteLanding.jsx',
    'src/components/SupportLanding.jsx',
    'src/components/PricingLanding.jsx',
    'src/components/FeaturesLanding.jsx',
  ]) {
    const content = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.match(content, /WebsiteChrome/, `${rel} should render inside WebsiteChrome`);
  }
  for (const rel of [
    'src/components/SettingsScreen.jsx',
    'mobile/src/screens/SettingsScreen.tsx',
  ]) {
    const content = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.match(content, /LANGUAGE_OPTIONS/, `${rel} should list LANGUAGE_OPTIONS`);
    assert.match(content, /handleSelectLanguage/, `${rel} should handle language selection`);
  }
});

test('Gujarati and Hindi translation catalogs match between web and mobile with zero placeholder mismatches', () => {
  const guKeys = Object.keys(GU_TRANSLATIONS).sort();
  const hiKeys = Object.keys(HI_TRANSLATIONS).sort();

  assert.ok(guKeys.length > 3500, 'Expected full catalog coverage');
  assert.deepEqual(guKeys, hiKeys, 'Web gu.js and hi.js must have identical key sets');
  assert.equal(TRANSLATIONS.gu, GU_TRANSLATIONS);
  assert.equal(TRANSLATIONS.hi, HI_TRANSLATIONS);

  const mobileGu = parseMobileCatalogObject('mobile/src/i18n/gu.ts', 'GU_TRANSLATIONS');
  const mobileHi = parseMobileCatalogObject('mobile/src/i18n/hi.ts', 'HI_TRANSLATIONS');
  assert.deepEqual(mobileGu, GU_TRANSLATIONS, 'Mobile gu.ts must stay in sync with shared/i18n/gu.js');
  assert.deepEqual(mobileHi, HI_TRANSLATIONS, 'Mobile hi.ts must stay in sync with shared/i18n/hi.js');

  const invalidEntries = [];
  for (const key of guKeys) {
    const guVal = GU_TRANSLATIONS[key];
    const hiVal = HI_TRANSLATIONS[key];
    if (typeof guVal !== 'string' || !guVal.trim()) {
      invalidEntries.push(`Empty GU value for ${key}`);
    }
    if (typeof hiVal !== 'string' || !hiVal.trim()) {
      invalidEntries.push(`Empty HI value for ${key}`);
    }
    const keyPlaceholders = JSON.stringify(extractPlaceholders(key));
    if (JSON.stringify(extractPlaceholders(guVal)) !== keyPlaceholders) {
      invalidEntries.push(`GU placeholder mismatch for ${JSON.stringify(key)} -> ${JSON.stringify(guVal)}`);
    }
    if (JSON.stringify(extractPlaceholders(hiVal)) !== keyPlaceholders) {
      invalidEntries.push(`HI placeholder mismatch for ${JSON.stringify(key)} -> ${JSON.stringify(hiVal)}`);
    }
  }
  assert.deepEqual(invalidEntries, []);
});

test('every static t(...) call across web and mobile exists in dictionaries without local t shadowing', () => {
  const tsPath = path.resolve('mobile/node_modules/typescript/lib/typescript.js');
  assert.ok(fs.existsSync(tsPath), 'Expected mobile/node_modules/typescript for AST verification');
  const ts = require(tsPath);

  const files = [
    ...walkFiles(path.resolve('src'), ['.js', '.jsx']),
    ...walkFiles(path.resolve('mobile/src'), ['.ts', '.tsx']),
    path.resolve('mobile/App.tsx'),
  ];

  const missingKeys = [];
  const shadowedCalls = [];

  for (const filePath of files) {
    const content = fs.readFileSync(filePath, 'utf8');
    const rel = path.relative(process.cwd(), filePath).replace(/\\/g, '/');
    const scriptKind = filePath.endsWith('.tsx')
      ? ts.ScriptKind.TSX
      : filePath.endsWith('.ts')
      ? ts.ScriptKind.TS
      : filePath.endsWith('.jsx')
      ? ts.ScriptKind.JSX
      : ts.ScriptKind.JS;

    const sf = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, scriptKind);
    const usesTranslator =
      content.includes('useLanguage') ||
      content.includes('useTranslation') ||
      filePath.endsWith('SettingsScreen.jsx') ||
      filePath.endsWith('SettingsScreen.tsx');

    // Track scope stack of local `t` bindings: 'translator' | 'shadow'
    const scopeStack = [];

    function pushScope(kind) {
      scopeStack.push(kind);
    }
    function popScope() {
      scopeStack.pop();
    }
    function currentTKind() {
      for (let i = scopeStack.length - 1; i >= 0; i--) {
        if (scopeStack[i]) return scopeStack[i];
      }
      return null;
    }

    function bindingKindForVariable(decl) {
      if (ts.isVariableDeclaration(decl)) {
        if (decl.initializer && ts.isCallExpression(decl.initializer)) {
          const calleeText = decl.initializer.expression.getText(sf);
          if (calleeText === 'useLanguage' || calleeText === 'useTranslation') {
            return 'translator';
          }
        }
        if (ts.isIdentifier(decl.name) && decl.name.text === 't') {
          return 'shadow';
        }
        if (ts.isObjectBindingPattern(decl.name)) {
          for (const el of decl.name.elements) {
            const bound = ts.isIdentifier(el.name) ? el.name.text : '';
            if (bound === 't') {
              const initText = decl.initializer?.getText(sf) || '';
              if (initText.includes('useLanguage') || initText.includes('useTranslation')) {
                return 'translator';
              }
              return 'shadow';
            }
          }
        }
      }
      return null;
    }

    function functionHasTParam(node) {
      if (!node.parameters) return null;
      for (const param of node.parameters) {
        if (ts.isIdentifier(param.name) && param.name.text === 't') {
          return 'shadow';
        }
        if (ts.isObjectBindingPattern(param.name)) {
          for (const el of param.name.elements) {
            if (ts.isIdentifier(el.name) && el.name.text === 't') {
              return usesTranslator ? 'translator' : 'shadow';
            }
          }
        }
      }
      return null;
    }

    function visit(node) {
      let pushed = false;

      if (ts.isFunctionLike(node)) {
        const paramKind = functionHasTParam(node);
        pushScope(paramKind);
        pushed = true;
      } else if (ts.isBlock(node) || ts.isSourceFile(node)) {
        pushScope(null);
        pushed = true;
      }

      if (ts.isVariableDeclarationList(node)) {
        for (const decl of node.declarations) {
          const kind = bindingKindForVariable(decl);
          if (kind && scopeStack.length > 0) {
            // Apply to nearest enclosing block/function scope
            scopeStack[scopeStack.length - 1] = kind;
          }
        }
      }

      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 't') {
        const activeKind = currentTKind();
        if (activeKind === 'shadow') {
          const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
          shadowedCalls.push(`${rel}:${line + 1}`);
        }
        const arg0 = node.arguments[0];
        if (arg0 && (ts.isStringLiteral(arg0) || ts.isNoSubstitutionTemplateLiteral(arg0))) {
          const key = arg0.text;
          const normalized = key.replace(/\s+/g, ' ').trim();
          const hasGu =
            Object.prototype.hasOwnProperty.call(GU_TRANSLATIONS, key) ||
            Object.prototype.hasOwnProperty.call(GU_TRANSLATIONS, normalized);
          const hasHi =
            Object.prototype.hasOwnProperty.call(HI_TRANSLATIONS, key) ||
            Object.prototype.hasOwnProperty.call(HI_TRANSLATIONS, normalized);
          if (!hasGu || !hasHi) {
            const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
            missingKeys.push(`${rel}:${line + 1} -> ${JSON.stringify(key)}`);
          }
        }
      }

      ts.forEachChild(node, visit);

      if (pushed) {
        popScope();
      }
    }

    visit(sf);
  }

  assert.deepEqual(shadowedCalls, [], 'Found t(...) call shadowed by local parameter/variable');
  assert.deepEqual(missingKeys, [], 'Found static t(...) key missing from Gujarati/Hindi catalogs');
});
