import { exec, query, queryOne, withTransaction } from '../config/db.js';
import { ensureId, isValidId } from '../lib/ids.js';
import { SETTINGS_CACHE_NAMESPACES, invalidateStoreCache } from '../lib/cache.js';
import {
  addTimestamps,
  buildInClause,
  str,
  toBool,
  toInt,
  toMysqlDate,
  toTinyInt,
  trimmedStr
} from '../lib/sql.js';

const COUNTER_MAP = {
  invoiceCounter: { counterCol: 'invoice_counter', prefixCol: 'invoice_prefix', defaultPrefix: 'INV' },
  purchaseCounter: { counterCol: 'purchase_counter', prefixCol: 'purchase_prefix', defaultPrefix: 'PUR' },
  expenseCounter: { counterCol: 'expense_counter', prefixCol: 'expense_prefix', defaultPrefix: 'EXP' },
  cashBankCounter: { counterCol: 'cash_bank_counter', prefixCol: 'cash_bank_prefix', defaultPrefix: 'CBT' },
  journalCounter: { counterCol: 'journal_counter', prefixCol: 'journal_prefix', defaultPrefix: 'JV' },
  noteCounter: { counterCol: 'note_counter', prefixCol: 'note_prefix', defaultPrefix: 'ACN' },
  rojgarCounter: { counterCol: 'rojgar_counter', prefixCol: 'rojgar_prefix', defaultPrefix: 'ROJ' },
  employeeCounter: { counterCol: 'employee_counter', prefixCol: 'employee_prefix', defaultPrefix: 'EMP' }
};

export function mapSettings(row) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    storeName: str(row.store_name),
    tagline: str(row.tagline),
    businessType: str(row.business_type),
    businessCategory: str(row.business_category),
    logoUrl: str(row.logo_url),
    email: str(row.email),
    gstin: str(row.gstin),
    pan: str(row.pan),
    website: str(row.website),
    phone: str(row.phone),
    address: str(row.address),
    upiVpa: str(row.upi_vpa),
    invoiceTerms: str(row.invoice_terms),
    currency: str(row.currency, '₹'),
    printerPaperWidth: str(row.printer_paper_width, '58mm'),
    invoicePrefix: str(row.invoice_prefix, 'INV'),
    invoiceCounter: toInt(row.invoice_counter, 1000),
    purchasePrefix: str(row.purchase_prefix, 'PUR'),
    purchaseCounter: toInt(row.purchase_counter, 1000),
    expensePrefix: str(row.expense_prefix, 'EXP'),
    expenseCounter: toInt(row.expense_counter, 1000),
    cashBankPrefix: str(row.cash_bank_prefix, 'CBT'),
    cashBankCounter: toInt(row.cash_bank_counter, 1000),
    journalPrefix: str(row.journal_prefix, 'JV'),
    journalCounter: toInt(row.journal_counter, 1000),
    notePrefix: str(row.note_prefix, 'ACN'),
    noteCounter: toInt(row.note_counter, 1000),
    rojgarPrefix: str(row.rojgar_prefix, 'ROJ'),
    rojgarCounter: toInt(row.rojgar_counter, 1000),
    employeePrefix: str(row.employee_prefix, 'EMP'),
    employeeCounter: toInt(row.employee_counter, 1000),
    autoReminderEnabled: toBool(row.auto_reminder_enabled, true),
    autoReminderDaysAfterDue: toInt(row.auto_reminder_days_after_due, 3),
    autoReminderCooldownDays: toInt(row.auto_reminder_cooldown_days, 7),
    enableSerialTracking: toBool(row.enable_serial_tracking, false),
    themeColor: str(row.theme_color, '#022159'),
    themeVersion: row.theme_version === null || row.theme_version === undefined ? undefined : toInt(row.theme_version),
    themeMode: str(row.theme_mode, 'light'),
    language: str(row.language, 'en'),
    ...addTimestamps(row)
  };
}

export async function findSettingsByUserId(userId) {
  if (!isValidId(userId)) return null;
  return mapSettings(await queryOne('SELECT * FROM settings WHERE user_id = ?', [String(userId)]));
}

export async function findSettingsByUserIds(userIds = []) {
  const inClause = buildInClause(userIds.map(String));
  if (inClause.empty) return [];
  const rows = await query(`SELECT * FROM settings WHERE user_id IN ${inClause.sql}`, inClause.params);
  return rows.map(mapSettings);
}

export async function listReminderEnabledUserIds() {
  const rows = await query('SELECT user_id FROM settings WHERE auto_reminder_enabled <> 0');
  return rows.map((r) => str(r.user_id)).filter(Boolean);
}

export async function ensureSettingsRow(userId, defaults = {}, conn = null) {
  const uid = String(userId);
  const existing = await queryOne('SELECT * FROM settings WHERE user_id = ?', [uid], conn);
  if (existing) return mapSettings(existing);
  const id = ensureId(defaults.id);
  const now = new Date();
  await exec(
    `INSERT INTO settings
      (id, user_id, store_name, tagline, business_type, business_category, logo_url, email, gstin, pan,
       website, phone, address, upi_vpa, invoice_terms, currency, printer_paper_width,
       invoice_prefix, invoice_counter, purchase_prefix, purchase_counter, expense_prefix, expense_counter,
       cash_bank_prefix, cash_bank_counter, journal_prefix, journal_counter, note_prefix, note_counter,
       rojgar_prefix, rojgar_counter, employee_prefix, employee_counter,
       auto_reminder_enabled, auto_reminder_days_after_due, auto_reminder_cooldown_days, enable_serial_tracking,
       theme_color, theme_version, theme_mode, language, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE updated_at = updated_at`,
    [
      id,
      uid,
      str(defaults.storeName),
      str(defaults.tagline),
      trimmedStr(defaults.businessType),
      trimmedStr(defaults.businessCategory),
      str(defaults.logoUrl),
      str(defaults.email),
      str(defaults.gstin),
      str(defaults.pan),
      str(defaults.website),
      str(defaults.phone),
      str(defaults.address),
      str(defaults.upiVpa),
      str(defaults.invoiceTerms),
      str(defaults.currency, '₹'),
      str(defaults.printerPaperWidth, '58mm'),
      str(defaults.invoicePrefix, 'INV'),
      toInt(defaults.invoiceCounter, 1000),
      str(defaults.purchasePrefix, 'PUR'),
      toInt(defaults.purchaseCounter, 1000),
      str(defaults.expensePrefix, 'EXP'),
      toInt(defaults.expenseCounter, 1000),
      str(defaults.cashBankPrefix, 'CBT'),
      toInt(defaults.cashBankCounter, 1000),
      str(defaults.journalPrefix, 'JV'),
      toInt(defaults.journalCounter, 1000),
      str(defaults.notePrefix, 'ACN'),
      toInt(defaults.noteCounter, 1000),
      str(defaults.rojgarPrefix, 'ROJ'),
      toInt(defaults.rojgarCounter, 1000),
      str(defaults.employeePrefix, 'EMP'),
      toInt(defaults.employeeCounter, 1000),
      toTinyInt(defaults.autoReminderEnabled, 1),
      toInt(defaults.autoReminderDaysAfterDue, 3),
      toInt(defaults.autoReminderCooldownDays, 7),
      toTinyInt(defaults.enableSerialTracking, 0),
      str(defaults.themeColor, '#022159'),
      defaults.themeVersion === undefined || defaults.themeVersion === null ? null : toInt(defaults.themeVersion),
      str(defaults.themeMode, 'light'),
      str(defaults.language, 'en'),
      toMysqlDate(now),
      toMysqlDate(now)
    ],
    conn
  );
  return mapSettings(await queryOne('SELECT * FROM settings WHERE user_id = ?', [uid], conn));
}

export async function upsertSettings(userId, patch = {}) {
  const uid = String(userId);
  await ensureSettingsRow(uid);
  const fieldToCol = {
    storeName: ['store_name', (v) => str(v)],
    tagline: ['tagline', (v) => str(v)],
    businessType: ['business_type', (v) => trimmedStr(v)],
    businessCategory: ['business_category', (v) => trimmedStr(v)],
    logoUrl: ['logo_url', (v) => str(v)],
    email: ['email', (v) => str(v)],
    gstin: ['gstin', (v) => str(v)],
    pan: ['pan', (v) => str(v)],
    website: ['website', (v) => str(v)],
    phone: ['phone', (v) => str(v)],
    address: ['address', (v) => str(v)],
    upiVpa: ['upi_vpa', (v) => str(v)],
    invoiceTerms: ['invoice_terms', (v) => str(v)],
    currency: ['currency', (v) => str(v, '₹')],
    printerPaperWidth: ['printer_paper_width', (v) => str(v, '58mm')],
    invoicePrefix: ['invoice_prefix', (v) => str(v, 'INV')],
    invoiceCounter: ['invoice_counter', (v) => toInt(v, 1000)],
    purchasePrefix: ['purchase_prefix', (v) => str(v, 'PUR')],
    purchaseCounter: ['purchase_counter', (v) => toInt(v, 1000)],
    expensePrefix: ['expense_prefix', (v) => str(v, 'EXP')],
    expenseCounter: ['expense_counter', (v) => toInt(v, 1000)],
    cashBankPrefix: ['cash_bank_prefix', (v) => str(v, 'CBT')],
    cashBankCounter: ['cash_bank_counter', (v) => toInt(v, 1000)],
    journalPrefix: ['journal_prefix', (v) => str(v, 'JV')],
    journalCounter: ['journal_counter', (v) => toInt(v, 1000)],
    notePrefix: ['note_prefix', (v) => str(v, 'ACN')],
    noteCounter: ['note_counter', (v) => toInt(v, 1000)],
    rojgarPrefix: ['rojgar_prefix', (v) => str(v, 'ROJ')],
    rojgarCounter: ['rojgar_counter', (v) => toInt(v, 1000)],
    employeePrefix: ['employee_prefix', (v) => str(v, 'EMP')],
    employeeCounter: ['employee_counter', (v) => toInt(v, 1000)],
    autoReminderEnabled: ['auto_reminder_enabled', (v) => toTinyInt(v, 1)],
    autoReminderDaysAfterDue: ['auto_reminder_days_after_due', (v) => toInt(v, 3)],
    autoReminderCooldownDays: ['auto_reminder_cooldown_days', (v) => toInt(v, 7)],
    enableSerialTracking: ['enable_serial_tracking', (v) => toTinyInt(v, 0)],
    themeColor: ['theme_color', (v) => str(v, '#022159')],
    themeVersion: ['theme_version', (v) => (v === null || v === undefined ? null : toInt(v))],
    themeMode: ['theme_mode', (v) => str(v, 'light')],
    language: ['language', (v) => str(v, 'en')]
  };

  const sets = [];
  const params = [];
  for (const [k, [col, fn]] of Object.entries(fieldToCol)) {
    if (patch[k] !== undefined) {
      sets.push(`${col} = ?`);
      params.push(fn(patch[k]));
    }
  }

  if (sets.length > 0) {
    sets.push('updated_at = ?');
    params.push(toMysqlDate(new Date()));
    params.push(uid);
    await exec(`UPDATE settings SET ${sets.join(', ')} WHERE user_id = ?`, params);
    await invalidateStoreCache(uid, SETTINGS_CACHE_NAMESPACES);
  }
  return findSettingsByUserId(uid);
}

/**
 * Atomically increment a Settings sequence counter inside a transaction.
 */
export async function nextCounter(userId, counterKey) {
  const meta = COUNTER_MAP[counterKey];
  if (!meta) throw new Error(`Unknown settings counter: ${counterKey}`);
  const uid = String(userId);

  const result = await withTransaction(async (conn) => {
    await ensureSettingsRow(uid, {}, conn);
    const locked = await queryOne(
      `SELECT ${meta.counterCol} AS counter_val, ${meta.prefixCol} AS prefix_val FROM settings WHERE user_id = ? FOR UPDATE`,
      [uid],
      conn
    );
    const nextVal = Math.max(1000, toInt(locked?.counter_val, 1000)) + 1;
    await exec(
      `UPDATE settings SET ${meta.counterCol} = ?, updated_at = ? WHERE user_id = ?`,
      [nextVal, toMysqlDate(new Date()), uid],
      conn
    );
    return {
      counter: nextVal,
      prefix: trimmedStr(locked?.prefix_val) || meta.defaultPrefix
    };
  });

  await invalidateStoreCache(uid, SETTINGS_CACHE_NAMESPACES);
  return result;
}
