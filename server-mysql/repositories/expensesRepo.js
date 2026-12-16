import { exec, query, queryOne } from '../config/db.js';
import { ensureId, isValidId } from '../lib/ids.js';
import {
  addTimestamps,
  fromMysqlDate,
  parseJson,
  str,
  toBool,
  toInt,
  toJson,
  toMysqlDate,
  toNum,
  toTinyInt,
  trimmedStr
} from '../lib/sql.js';

// --- Expense Categories ---

export function mapExpenseCategory(row) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    name: str(row.name),
    color: str(row.color, '#4f46e5'),
    icon: str(row.icon, 'Receipt'),
    description: str(row.description),
    monthlyBudget: toNum(row.monthly_budget, 0),
    isTaxDeductible: toBool(row.is_tax_deductible, true),
    status: str(row.status, 'ACTIVE'),
    isDefault: toBool(row.is_default, false),
    ...addTimestamps(row)
  };
}

export async function listExpenseCategoriesByUser(userId) {
  const rows = await query('SELECT * FROM expense_categories WHERE user_id = ? ORDER BY name ASC', [String(userId)]);
  return rows.map(mapExpenseCategory);
}

export async function countExpenseCategories(userId) {
  const row = await queryOne('SELECT COUNT(*) AS cnt FROM expense_categories WHERE user_id = ?', [String(userId)]);
  return toInt(row?.cnt, 0);
}

export async function findExpenseCategoryById(id, userId = null) {
  if (!isValidId(id)) return null;
  const sql = userId
    ? 'SELECT * FROM expense_categories WHERE id = ? AND user_id = ?'
    : 'SELECT * FROM expense_categories WHERE id = ?';
  const params = userId ? [String(id), String(userId)] : [String(id)];
  return mapExpenseCategory(await queryOne(sql, params));
}

export async function findExpenseCategoryByName(userId, name, { excludeId = null } = {}) {
  const clean = trimmedStr(name);
  if (!clean) return null;
  const params = [String(userId), clean];
  let excludeSql = '';
  if (excludeId && isValidId(excludeId)) { excludeSql = ' AND id <> ?'; params.push(String(excludeId)); }
  return mapExpenseCategory(
    await queryOne(
      `SELECT * FROM expense_categories WHERE user_id = ? AND LOWER(name) = LOWER(?)${excludeSql} LIMIT 1`,
      params
    )
  );
}

export async function createExpenseCategory(data) {
  const id = ensureId(data.id);
  const now = new Date();
  await exec(
    `INSERT INTO expense_categories
      (id, user_id, name, color, icon, description, monthly_budget, is_tax_deductible, status, is_default, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, String(data.userId), trimmedStr(data.name), trimmedStr(data.color, '#4f46e5'),
      trimmedStr(data.icon, 'Receipt'), trimmedStr(data.description), toNum(data.monthlyBudget, 0),
      toTinyInt(data.isTaxDeductible, 1), str(data.status, 'ACTIVE'), toTinyInt(data.isDefault, 0),
      toMysqlDate(data.createdAt || now), toMysqlDate(data.updatedAt || now)
    ]
  );
  return findExpenseCategoryById(id, data.userId);
}

export async function updateExpenseCategory(id, userId, patch = {}) {
  if (!isValidId(id)) return null;
  const sets = [];
  const params = [];
  const add = (col, val) => { sets.push(`${col} = ?`); params.push(val); };
  if (patch.name !== undefined) add('name', trimmedStr(patch.name));
  if (patch.color !== undefined) add('color', trimmedStr(patch.color));
  if (patch.icon !== undefined) add('icon', trimmedStr(patch.icon));
  if (patch.description !== undefined) add('description', trimmedStr(patch.description));
  if (patch.monthlyBudget !== undefined) add('monthly_budget', toNum(patch.monthlyBudget, 0));
  if (patch.isTaxDeductible !== undefined) add('is_tax_deductible', toTinyInt(patch.isTaxDeductible, 1));
  if (patch.status !== undefined) add('status', str(patch.status));
  if (patch.isDefault !== undefined) add('is_default', toTinyInt(patch.isDefault, 0));
  if (sets.length === 0) return findExpenseCategoryById(id, userId);
  sets.push('updated_at = ?');
  params.push(toMysqlDate(new Date()));
  params.push(String(id), String(userId));
  await exec(`UPDATE expense_categories SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, params);
  return findExpenseCategoryById(id, userId);
}

export async function deleteExpenseCategoryById(id, userId) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM expense_categories WHERE id = ? AND user_id = ?', [String(id), String(userId)]);
  return Number(result?.affectedRows || 0) > 0;
}

// --- Expenses ---

export function mapExpense(row) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    expenseNumber: str(row.expense_number),
    title: str(row.title),
    categoryId: str(row.category_id),
    categoryName: str(row.category_name, 'General'),
    vendorName: str(row.vendor_name),
    supplierId: str(row.supplier_id),
    date: fromMysqlDate(row.expense_date),
    amount: toNum(row.amount, 0),
    baseAmount: toNum(row.base_amount, 0),
    gstRate: toNum(row.gst_rate, 0),
    gstAmount: toNum(row.gst_amount, 0),
    isTaxInclusive: toBool(row.is_tax_inclusive, false),
    totalAmount: toNum(row.total_amount, 0),
    paymentMode: str(row.payment_mode, 'Cash'),
    accountId: str(row.account_id),
    accountName: str(row.account_name),
    paymentStatus: str(row.payment_status, 'PAID'),
    paidAmount: toNum(row.paid_amount, 0),
    dueAmount: toNum(row.due_amount, 0),
    referenceNumber: str(row.reference_number),
    receiptUrl: str(row.receipt_url),
    isRecurringGenerated: toBool(row.is_recurring_generated, false),
    recurringExpenseId: str(row.recurring_expense_id),
    tags: parseJson(row.tags_json, []) || [],
    notes: str(row.notes),
    createdByName: str(row.created_by_name),
    ...addTimestamps(row)
  };
}

export async function listExpensesByUser(userId, conn = null) {
  const rows = await query(
    'SELECT * FROM expenses WHERE user_id = ? ORDER BY expense_date DESC, created_at DESC',
    [String(userId)],
    conn
  );
  return rows.map(mapExpense);
}

export async function findExpenseById(id, userId = null, conn = null) {
  if (!isValidId(id)) return null;
  const sql = userId ? 'SELECT * FROM expenses WHERE id = ? AND user_id = ?' : 'SELECT * FROM expenses WHERE id = ?';
  const params = userId ? [String(id), String(userId)] : [String(id)];
  return mapExpense(await queryOne(sql, params, conn));
}

export async function createExpense(data, conn = null) {
  const id = ensureId(data.id);
  const now = new Date();
  await exec(
    `INSERT INTO expenses
      (id, user_id, expense_number, title, category_id, category_name, vendor_name, supplier_id,
       expense_date, amount, base_amount, gst_rate, gst_amount, is_tax_inclusive, total_amount,
       payment_mode, account_id, account_name, payment_status, paid_amount, due_amount,
       reference_number, receipt_url, is_recurring_generated, recurring_expense_id,
       tags_json, notes, created_by_name, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, String(data.userId), str(data.expenseNumber), trimmedStr(data.title),
      str(data.categoryId), trimmedStr(data.categoryName, 'General'),
      trimmedStr(data.vendorName), str(data.supplierId),
      toMysqlDate(data.date || now), toNum(data.amount, 0), toNum(data.baseAmount, 0),
      toNum(data.gstRate, 0), toNum(data.gstAmount, 0), toTinyInt(data.isTaxInclusive, 0),
      toNum(data.totalAmount, 0), str(data.paymentMode, 'Cash'),
      str(data.accountId), trimmedStr(data.accountName), str(data.paymentStatus, 'PAID'),
      toNum(data.paidAmount, 0), toNum(data.dueAmount, 0),
      trimmedStr(data.referenceNumber), trimmedStr(data.receiptUrl),
      toTinyInt(data.isRecurringGenerated, 0), str(data.recurringExpenseId),
      toJson(Array.isArray(data.tags) ? data.tags : []),
      trimmedStr(data.notes), str(data.createdByName),
      toMysqlDate(data.createdAt || now), toMysqlDate(data.updatedAt || now)
    ],
    conn
  );
  return findExpenseById(id, data.userId, conn);
}

export async function updateExpense(id, userId, patch = {}, conn = null) {
  if (!isValidId(id)) return null;
  const map = {
    expenseNumber: ['expense_number', str], title: ['title', trimmedStr],
    categoryId: ['category_id', str], categoryName: ['category_name', trimmedStr],
    vendorName: ['vendor_name', trimmedStr], supplierId: ['supplier_id', str],
    date: ['expense_date', toMysqlDate], amount: ['amount', (v) => toNum(v, 0)],
    baseAmount: ['base_amount', (v) => toNum(v, 0)], gstRate: ['gst_rate', (v) => toNum(v, 0)],
    gstAmount: ['gst_amount', (v) => toNum(v, 0)], isTaxInclusive: ['is_tax_inclusive', (v) => toTinyInt(v, 0)],
    totalAmount: ['total_amount', (v) => toNum(v, 0)], paymentMode: ['payment_mode', str],
    accountId: ['account_id', str], accountName: ['account_name', trimmedStr],
    paymentStatus: ['payment_status', str], paidAmount: ['paid_amount', (v) => toNum(v, 0)],
    dueAmount: ['due_amount', (v) => toNum(v, 0)], referenceNumber: ['reference_number', trimmedStr],
    receiptUrl: ['receipt_url', trimmedStr], tags: ['tags_json', (v) => toJson(Array.isArray(v) ? v : [])],
    notes: ['notes', trimmedStr]
  };
  const sets = [];
  const params = [];
  for (const [k, [col, fn]] of Object.entries(map)) {
    if (patch[k] !== undefined) { sets.push(`${col} = ?`); params.push(fn(patch[k])); }
  }
  if (sets.length > 0) {
    sets.push('updated_at = ?');
    params.push(toMysqlDate(new Date()));
    params.push(String(id), String(userId));
    await exec(`UPDATE expenses SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, params, conn);
  }
  return findExpenseById(id, userId, conn);
}

export async function deleteExpenseById(id, userId, conn = null) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM expenses WHERE id = ? AND user_id = ?', [String(id), String(userId)], conn);
  return Number(result?.affectedRows || 0) > 0;
}

// --- Recurring Expenses ---

export function mapRecurringExpense(row) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    templateName: str(row.template_name),
    title: str(row.title),
    categoryId: str(row.category_id),
    categoryName: str(row.category_name, 'General'),
    vendorName: str(row.vendor_name),
    supplierId: str(row.supplier_id),
    amount: toNum(row.amount, 0),
    baseAmount: toNum(row.base_amount, 0),
    gstRate: toNum(row.gst_rate, 0),
    gstAmount: toNum(row.gst_amount, 0),
    isTaxInclusive: toBool(row.is_tax_inclusive, false),
    totalAmount: toNum(row.total_amount, 0),
    paymentMode: str(row.payment_mode, 'Bank Transfer'),
    autoMarkPaid: toBool(row.auto_mark_paid, true),
    frequency: str(row.frequency, 'monthly'),
    intervalCount: toInt(row.interval_count, 1),
    startDate: fromMysqlDate(row.start_date),
    nextRunDate: fromMysqlDate(row.next_run_date),
    endDate: fromMysqlDate(row.end_date),
    maxOccurrences: row.max_occurrences === null || row.max_occurrences === undefined ? undefined : toInt(row.max_occurrences),
    generatedCount: toInt(row.generated_count, 0),
    lastRunAt: fromMysqlDate(row.last_run_at),
    lastExpenseId: str(row.last_expense_id),
    lastExpenseNumber: str(row.last_expense_number),
    status: str(row.status, 'ACTIVE'),
    notes: str(row.notes),
    ...addTimestamps(row)
  };
}

export async function listRecurringExpensesByUser(userId, { dueBefore = null } = {}) {
  const conds = ['user_id = ?'];
  const params = [String(userId)];
  if (dueBefore) {
    conds.push("status = 'ACTIVE' AND next_run_date <= ?");
    params.push(toMysqlDate(dueBefore));
  }
  const rows = await query(
    `SELECT * FROM recurring_expenses WHERE ${conds.join(' AND ')} ORDER BY created_at DESC`,
    params
  );
  return rows.map(mapRecurringExpense);
}

export async function listDueRecurringExpenseUserIds(now = new Date()) {
  const rows = await query(
    "SELECT DISTINCT user_id FROM recurring_expenses WHERE status = 'ACTIVE' AND next_run_date <= ?",
    [toMysqlDate(now)]
  );
  return rows.map((r) => str(r.user_id)).filter(Boolean);
}

export async function findRecurringExpenseById(id, userId = null) {
  if (!isValidId(id)) return null;
  const sql = userId
    ? 'SELECT * FROM recurring_expenses WHERE id = ? AND user_id = ?'
    : 'SELECT * FROM recurring_expenses WHERE id = ?';
  const params = userId ? [String(id), String(userId)] : [String(id)];
  return mapRecurringExpense(await queryOne(sql, params));
}

export async function createRecurringExpense(data) {
  const id = ensureId(data.id);
  const now = new Date();
  await exec(
    `INSERT INTO recurring_expenses
      (id, user_id, template_name, title, category_id, category_name, vendor_name, supplier_id,
       amount, base_amount, gst_rate, gst_amount, is_tax_inclusive, total_amount, payment_mode,
       auto_mark_paid, frequency, interval_count, start_date, next_run_date, end_date, max_occurrences,
       generated_count, last_run_at, last_expense_id, last_expense_number, status, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, String(data.userId), trimmedStr(data.templateName), trimmedStr(data.title),
      str(data.categoryId), trimmedStr(data.categoryName, 'General'), trimmedStr(data.vendorName), str(data.supplierId),
      toNum(data.amount, 0), toNum(data.baseAmount, 0), toNum(data.gstRate, 0), toNum(data.gstAmount, 0),
      toTinyInt(data.isTaxInclusive, 0), toNum(data.totalAmount, 0), str(data.paymentMode, 'Bank Transfer'),
      toTinyInt(data.autoMarkPaid, 1), str(data.frequency, 'monthly'), Math.max(1, toInt(data.intervalCount, 1)),
      toMysqlDate(data.startDate || now), toMysqlDate(data.nextRunDate || now), toMysqlDate(data.endDate),
      data.maxOccurrences === undefined || data.maxOccurrences === null ? null : toInt(data.maxOccurrences),
      toInt(data.generatedCount, 0), toMysqlDate(data.lastRunAt), str(data.lastExpenseId), str(data.lastExpenseNumber),
      str(data.status, 'ACTIVE'), trimmedStr(data.notes), toMysqlDate(data.createdAt || now), toMysqlDate(data.updatedAt || now)
    ]
  );
  return findRecurringExpenseById(id, data.userId);
}

export async function updateRecurringExpense(id, userId, patch = {}) {
  if (!isValidId(id)) return null;
  const map = {
    templateName: ['template_name', trimmedStr], title: ['title', trimmedStr],
    categoryId: ['category_id', str], categoryName: ['category_name', trimmedStr],
    vendorName: ['vendor_name', trimmedStr], supplierId: ['supplier_id', str],
    amount: ['amount', (v) => toNum(v, 0)], baseAmount: ['base_amount', (v) => toNum(v, 0)],
    gstRate: ['gst_rate', (v) => toNum(v, 0)], gstAmount: ['gst_amount', (v) => toNum(v, 0)],
    isTaxInclusive: ['is_tax_inclusive', (v) => toTinyInt(v, 0)], totalAmount: ['total_amount', (v) => toNum(v, 0)],
    paymentMode: ['payment_mode', str], autoMarkPaid: ['auto_mark_paid', (v) => toTinyInt(v, 1)],
    frequency: ['frequency', str], intervalCount: ['interval_count', (v) => Math.max(1, toInt(v, 1))],
    startDate: ['start_date', toMysqlDate], nextRunDate: ['next_run_date', toMysqlDate],
    endDate: ['end_date', toMysqlDate],
    maxOccurrences: ['max_occurrences', (v) => (v === null ? null : toInt(v))],
    generatedCount: ['generated_count', (v) => toInt(v, 0)],
    lastRunAt: ['last_run_at', toMysqlDate], lastExpenseId: ['last_expense_id', str],
    lastExpenseNumber: ['last_expense_number', str], status: ['status', str], notes: ['notes', trimmedStr]
  };
  const sets = [];
  const params = [];
  for (const [k, [col, fn]] of Object.entries(map)) {
    if (patch[k] !== undefined) { sets.push(`${col} = ?`); params.push(fn(patch[k])); }
  }
  if (sets.length > 0) {
    sets.push('updated_at = ?');
    params.push(toMysqlDate(new Date()));
    params.push(String(id), String(userId));
    await exec(`UPDATE recurring_expenses SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, params);
  }
  return findRecurringExpenseById(id, userId);
}

export async function deleteRecurringExpenseById(id, userId) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM recurring_expenses WHERE id = ? AND user_id = ?', [String(id), String(userId)]);
  return Number(result?.affectedRows || 0) > 0;
}
