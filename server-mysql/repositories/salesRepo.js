import { exec, query, queryOne, withTransaction } from '../config/db.js';
import { ensureId, isValidId, newId } from '../lib/ids.js';
import {
  CUSTOMER_CACHE_NAMESPACES,
  INVOICE_CACHE_NAMESPACES,
  invalidateStoreCache
} from '../lib/cache.js';
import {
  addTimestamps,
  buildInClause,
  fromMysqlDate,
  parseJson,
  str,
  toBool,
  toInt,
  toJson,
  toMysqlDate,
  toNum,
  toRound2,
  toTinyInt,
  trimmedStr
} from '../lib/sql.js';

// --- Customers ---

export function mapCustomer(row) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: row.user_id || null,
    name: str(row.name),
    phone: str(row.phone),
    email: str(row.email),
    gstin: str(row.gstin),
    pan: str(row.pan),
    address: str(row.address),
    balance: toNum(row.balance, 0),
    creditLimit: toNum(row.credit_limit, 0),
    lastTransactionDate: fromMysqlDate(row.last_transaction_date),
    ...addTimestamps(row)
  };
}

export async function listCustomersByUser(userId) {
  const rows = await query(
    'SELECT * FROM customers WHERE (user_id = ? OR user_id IS NULL) ORDER BY updated_at DESC',
    [String(userId)]
  );
  return rows.map(mapCustomer);
}

export async function findCustomerById(id, userId = null, conn = null) {
  if (!isValidId(id)) return null;
  const sql = userId
    ? 'SELECT * FROM customers WHERE id = ? AND (user_id = ? OR user_id IS NULL)'
    : 'SELECT * FROM customers WHERE id = ?';
  const params = userId ? [String(id), String(userId)] : [String(id)];
  return mapCustomer(await queryOne(sql, params, conn));
}

export async function countCustomers(userId) {
  const row = await queryOne('SELECT COUNT(*) AS cnt FROM customers WHERE user_id = ?', [String(userId)]);
  return toInt(row?.cnt, 0);
}

export async function sumCustomerBalance(userId) {
  const row = await queryOne('SELECT COALESCE(SUM(balance), 0) AS total FROM customers WHERE user_id = ?', [String(userId)]);
  return toRound2(row?.total, 0);
}

export async function createCustomer(data, conn = null) {
  const id = ensureId(data.id);
  const now = new Date();
  await exec(
    `INSERT INTO customers
      (id, user_id, name, phone, email, gstin, pan, address, balance, credit_limit, last_transaction_date, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      data.userId || null,
      trimmedStr(data.name),
      trimmedStr(data.phone),
      trimmedStr(data.email),
      trimmedStr(data.gstin),
      trimmedStr(data.pan),
      trimmedStr(data.address),
      toNum(data.balance, 0),
      Math.max(0, toNum(data.creditLimit, 0)),
      toMysqlDate(data.lastTransactionDate || now),
      toMysqlDate(data.createdAt || now),
      toMysqlDate(data.updatedAt || now)
    ],
    conn
  );
  await invalidateStoreCache(data.userId, CUSTOMER_CACHE_NAMESPACES);
  return findCustomerById(id, null, conn);
}

export async function updateCustomer(id, userId, patch = {}, conn = null) {
  if (!isValidId(id)) return null;
  const sets = [];
  const params = [];
  const add = (col, val) => { sets.push(`${col} = ?`); params.push(val); };
  if (patch.name !== undefined) add('name', trimmedStr(patch.name));
  if (patch.phone !== undefined) add('phone', trimmedStr(patch.phone));
  if (patch.email !== undefined) add('email', trimmedStr(patch.email));
  if (patch.gstin !== undefined) add('gstin', trimmedStr(patch.gstin));
  if (patch.pan !== undefined) add('pan', trimmedStr(patch.pan));
  if (patch.address !== undefined) add('address', trimmedStr(patch.address));
  if (patch.balance !== undefined) add('balance', toNum(patch.balance, 0));
  if (patch.creditLimit !== undefined) add('credit_limit', Math.max(0, toNum(patch.creditLimit, 0)));
  if (patch.lastTransactionDate !== undefined) add('last_transaction_date', toMysqlDate(patch.lastTransactionDate));
  if (sets.length === 0) return findCustomerById(id, userId, conn);
  sets.push('updated_at = ?');
  params.push(toMysqlDate(new Date()));
  params.push(String(id), String(userId));
  await exec(`UPDATE customers SET ${sets.join(', ')} WHERE id = ? AND (user_id = ? OR user_id IS NULL)`, params, conn);
  await invalidateStoreCache(userId, CUSTOMER_CACHE_NAMESPACES);
  return findCustomerById(id, userId, conn);
}

export async function adjustCustomerBalance(id, userId, delta, lastTransactionDate = new Date(), conn = null) {
  if (!isValidId(id)) return null;
  await exec(
    `UPDATE customers
     SET balance = balance + ?, last_transaction_date = ?, updated_at = ?
     WHERE id = ? AND (user_id = ? OR user_id IS NULL)`,
    [toNum(delta, 0), toMysqlDate(lastTransactionDate), toMysqlDate(new Date()), String(id), String(userId)],
    conn
  );
  await invalidateStoreCache(userId, CUSTOMER_CACHE_NAMESPACES);
  return findCustomerById(id, userId, conn);
}

export async function deleteCustomerById(id, userId, conn = null) {
  if (!isValidId(id)) return false;
  const result = await exec(
    'DELETE FROM customers WHERE id = ? AND (user_id = ? OR user_id IS NULL)',
    [String(id), String(userId)],
    conn
  );
  await invalidateStoreCache(userId, CUSTOMER_CACHE_NAMESPACES);
  return Number(result?.affectedRows || 0) > 0;
}

// --- Khata Entries ---

export function mapKhataEntry(row) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: row.user_id || null,
    customerId: str(row.customer_id),
    date: fromMysqlDate(row.entry_date),
    type: str(row.type),
    amount: toNum(row.amount, 0),
    referenceInvoice: str(row.reference_invoice),
    note: str(row.note),
    paymentMode: str(row.payment_mode),
    accountId: str(row.account_id),
    accountName: str(row.account_name),
    customerName: str(row.customer_name),
    ...addTimestamps(row)
  };
}

export async function listKhataEntriesByCustomer(userId, customerId) {
  const rows = await query(
    `SELECT * FROM khata_entries
     WHERE customer_id = ? AND (user_id = ? OR user_id IS NULL)
     ORDER BY entry_date DESC, created_at DESC`,
    [String(customerId), String(userId)]
  );
  return rows.map(mapKhataEntry);
}

export async function listKhataEntriesByUser(userId, { type = '' } = {}) {
  const conds = ['(user_id = ? OR user_id IS NULL)'];
  const params = [String(userId)];
  if (type) {
    conds.push('type = ?');
    params.push(String(type));
  }
  const rows = await query(
    `SELECT * FROM khata_entries WHERE ${conds.join(' AND ')} ORDER BY entry_date DESC, created_at DESC`,
    params
  );
  return rows.map(mapKhataEntry);
}

export async function findKhataEntryById(id, userId = null, customerId = null, conn = null) {
  if (!isValidId(id)) return null;
  const conds = ['id = ?'];
  const params = [String(id)];
  if (userId) { conds.push('(user_id = ? OR user_id IS NULL)'); params.push(String(userId)); }
  if (customerId) { conds.push('customer_id = ?'); params.push(String(customerId)); }
  return mapKhataEntry(await queryOne(`SELECT * FROM khata_entries WHERE ${conds.join(' AND ')}`, params, conn));
}

export async function createKhataEntry(data, conn = null) {
  const id = ensureId(data.id);
  const now = new Date();
  await exec(
    `INSERT INTO khata_entries
      (id, user_id, customer_id, entry_date, type, amount, reference_invoice, note,
       payment_mode, account_id, account_name, customer_name, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      data.userId || null,
      str(data.customerId),
      toMysqlDate(data.date || now),
      str(data.type),
      toNum(data.amount, 0),
      str(data.referenceInvoice),
      str(data.note),
      str(data.paymentMode),
      str(data.accountId),
      str(data.accountName),
      str(data.customerName),
      toMysqlDate(data.createdAt || now),
      toMysqlDate(data.updatedAt || now)
    ],
    conn
  );
  return findKhataEntryById(id, null, null, conn);
}

export async function deleteKhataEntryById(id, userId, conn = null) {
  if (!isValidId(id)) return false;
  const result = await exec(
    'DELETE FROM khata_entries WHERE id = ? AND (user_id = ? OR user_id IS NULL)',
    [String(id), String(userId)],
    conn
  );
  return Number(result?.affectedRows || 0) > 0;
}

export async function deleteKhataEntriesByReference(userId, referenceInvoice, customerId = null, conn = null) {
  if (!referenceInvoice) return 0;
  const conds = ['reference_invoice = ?', '(user_id = ? OR user_id IS NULL)'];
  const params = [String(referenceInvoice), String(userId)];
  if (customerId) {
    conds.push('customer_id = ?');
    params.push(String(customerId));
  }
  const result = await exec(`DELETE FROM khata_entries WHERE ${conds.join(' AND ')}`, params, conn);
  return Number(result?.affectedRows || 0);
}

export async function deleteKhataEntriesByCustomer(userId, customerId, conn = null) {
  const result = await exec(
    'DELETE FROM khata_entries WHERE customer_id = ? AND (user_id = ? OR user_id IS NULL)',
    [String(customerId), String(userId)],
    conn
  );
  return Number(result?.affectedRows || 0);
}

// --- Invoices ---

function mapInvoiceItem(row) {
  return {
    id: str(row.product_id),
    variantId: str(row.variant_id),
    variantTitle: str(row.variant_title),
    name: str(row.name),
    category: str(row.category),
    itemCode: str(row.item_code),
    hsnCode: str(row.hsn_code),
    unit: str(row.unit),
    description: str(row.description),
    quantity: toNum(row.quantity, 1),
    price: toNum(row.price, 0),
    originalPrice: row.original_price === null || row.original_price === undefined ? undefined : toNum(row.original_price),
    costPrice: toNum(row.cost_price, 0),
    gstRate: toNum(row.gst_rate, 0),
    isTaxInclusive: toBool(row.is_tax_inclusive, false),
    taxAmount: toNum(row.tax_amount, 0),
    discount: toNum(row.discount, 0),
    total: toNum(row.total, 0),
    trackingType: str(row.tracking_type, 'none'),
    unitIds: parseJson(row.unit_ids_json, []) || [],
    unitSnapshots: parseJson(row.unit_snapshots_json, []) || []
  };
}

function mapInvoicePayment(row) {
  return {
    method: str(row.method, 'Cash'),
    amount: toNum(row.amount, 0),
    accountId: str(row.account_id),
    accountName: str(row.account_name),
    date: fromMysqlDate(row.payment_date),
    note: str(row.note),
    utr: str(row.utr)
  };
}

function mapInvoiceRow(row, items = [], payments = []) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    invoiceNumber: str(row.invoice_number),
    source: str(row.source, 'pos'),
    printFormat: str(row.print_format),
    recurringId: str(row.recurring_id),
    date: fromMysqlDate(row.invoice_date),
    dueDate: fromMysqlDate(row.due_date),
    customer: {
      id: str(row.customer_id),
      name: str(row.customer_name),
      phone: str(row.customer_phone),
      email: str(row.customer_email),
      gstin: str(row.customer_gstin),
      pan: str(row.customer_pan),
      address: str(row.customer_address)
    },
    items,
    subTotal: toNum(row.sub_total, 0),
    taxTotal: toNum(row.tax_total, 0),
    cgst: toNum(row.cgst, 0),
    sgst: toNum(row.sgst, 0),
    igst: toNum(row.igst, 0),
    discountType: str(row.discount_type, 'flat'),
    discountValue: toNum(row.discount_value, 0),
    discount: toNum(row.discount, 0),
    shippingCharges: toNum(row.shipping_charges, 0),
    shippingDetails: str(row.shipping_details),
    shippingAddress: str(row.shipping_address),
    shippingStatus: str(row.shipping_status),
    deliveredTo: str(row.delivered_to),
    paymentTerm: str(row.payment_term),
    grandTotal: toNum(row.grand_total, 0),
    paymentMode: str(row.payment_mode, 'Cash'),
    paidAmount: toNum(row.paid_amount, 0),
    dueAmount: toNum(row.due_amount, 0),
    creditLimitOverride: toBool(row.credit_limit_override, false),
    creditLimitApprovedBy: str(row.credit_limit_approved_by),
    payments,
    returnedAmount: toNum(row.returned_amount, 0),
    returnStatus: str(row.return_status),
    status: str(row.status, 'COMPLETED'),
    lastReminderAt: fromMysqlDate(row.last_reminder_at),
    reminderCount: toInt(row.reminder_count, 0),
    reminderStatus: str(row.reminder_status),
    reminderLogs: parseJson(row.reminder_logs_json, []) || [],
    notes: str(row.notes),
    ...addTimestamps(row)
  };
}

async function attachInvoiceChildren(rows = [], conn = null) {
  if (!rows.length) return [];
  const ids = rows.map((r) => str(r.id));
  const inClause = buildInClause(ids);
  const [itemRows, payRows] = await Promise.all([
    query(`SELECT * FROM invoice_items WHERE invoice_id IN ${inClause.sql} ORDER BY sort_order ASC`, inClause.params, conn),
    query(`SELECT * FROM invoice_payments WHERE invoice_id IN ${inClause.sql} ORDER BY sort_order ASC`, inClause.params, conn)
  ]);
  const itemsMap = new Map();
  const payMap = new Map();
  for (const ir of itemRows) {
    const iid = str(ir.invoice_id);
    if (!itemsMap.has(iid)) itemsMap.set(iid, []);
    itemsMap.get(iid).push(mapInvoiceItem(ir));
  }
  for (const pr of payRows) {
    const iid = str(pr.invoice_id);
    if (!payMap.has(iid)) payMap.set(iid, []);
    payMap.get(iid).push(mapInvoicePayment(pr));
  }
  return rows.map((r) => mapInvoiceRow(r, itemsMap.get(str(r.id)) || [], payMap.get(str(r.id)) || []));
}

async function replaceInvoiceItems(invoiceId, items = [], conn = null) {
  await exec('DELETE FROM invoice_items WHERE invoice_id = ?', [String(invoiceId)], conn);
  for (let i = 0; i < (items || []).length; i++) {
    const it = items[i] || {};
    await exec(
      `INSERT INTO invoice_items
        (id, invoice_id, sort_order, product_id, variant_id, variant_title, name, category, item_code,
         hsn_code, unit, description, quantity, price, original_price, cost_price, gst_rate,
         is_tax_inclusive, tax_amount, discount, total, tracking_type, unit_ids_json, unit_snapshots_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newId(), String(invoiceId), i, str(it.id), str(it.variantId), str(it.variantTitle),
        str(it.name), str(it.category), str(it.itemCode), str(it.hsnCode), str(it.unit),
        str(it.description), toNum(it.quantity, 1), toNum(it.price, 0),
        it.originalPrice === undefined || it.originalPrice === null ? null : toNum(it.originalPrice),
        toNum(it.costPrice, 0), toNum(it.gstRate, 0), toTinyInt(it.isTaxInclusive, 0),
        toNum(it.taxAmount, 0), toNum(it.discount, 0), toNum(it.total, 0),
        str(it.trackingType, 'none'),
        toJson(Array.isArray(it.unitIds) ? it.unitIds : []),
        toJson(Array.isArray(it.unitSnapshots) ? it.unitSnapshots : [])
      ],
      conn
    );
  }
}

async function replaceInvoicePayments(invoiceId, payments = [], conn = null) {
  await exec('DELETE FROM invoice_payments WHERE invoice_id = ?', [String(invoiceId)], conn);
  for (let i = 0; i < (payments || []).length; i++) {
    const p = payments[i] || {};
    await exec(
      `INSERT INTO invoice_payments
        (id, invoice_id, sort_order, method, amount, account_id, account_name, payment_date, note, utr)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newId(), String(invoiceId), i, str(p.method, 'Cash'), toNum(p.amount, 0),
        str(p.accountId), str(p.accountName), toMysqlDate(p.date, { defaultNow: true }),
        str(p.note), str(p.utr)
      ],
      conn
    );
  }
}

export async function listInvoicesByUser(userId, { openOnly = false, customerId = '', startDate = null, endDate = null, orderBy = 'date' } = {}) {
  const conds = ['user_id = ?'];
  const params = [String(userId)];
  if (openOnly) {
    conds.push('due_amount > 0.01');
  }
  if (customerId) {
    conds.push('customer_id = ?');
    params.push(String(customerId));
  }
  if (startDate) {
    conds.push('invoice_date >= ?');
    params.push(toMysqlDate(startDate));
  }
  if (endDate) {
    conds.push('invoice_date <= ?');
    params.push(toMysqlDate(endDate));
  }
  const orderSql = orderBy === 'date_asc'
    ? 'invoice_date ASC'
    : orderBy === 'created'
      ? 'created_at DESC'
      : 'invoice_date DESC, created_at DESC';
  const rows = await query(`SELECT * FROM invoices WHERE ${conds.join(' AND ')} ORDER BY ${orderSql}`, params);
  return attachInvoiceChildren(rows);
}

export async function findInvoiceById(id, userId = null, conn = null) {
  if (!isValidId(id)) return null;
  const sql = userId
    ? 'SELECT * FROM invoices WHERE id = ? AND user_id = ?'
    : 'SELECT * FROM invoices WHERE id = ?';
  const params = userId ? [String(id), String(userId)] : [String(id)];
  const row = await queryOne(sql, params, conn);
  if (!row) return null;
  const [mapped] = await attachInvoiceChildren([row], conn);
  return mapped;
}

export async function findInvoiceByNumber(userId, invoiceNumber, conn = null) {
  const row = await queryOne(
    'SELECT * FROM invoices WHERE user_id = ? AND invoice_number = ? LIMIT 1',
    [String(userId), String(invoiceNumber)],
    conn
  );
  if (!row) return null;
  const [mapped] = await attachInvoiceChildren([row], conn);
  return mapped;
}

export async function countInvoices(userId) {
  const row = await queryOne('SELECT COUNT(*) AS cnt FROM invoices WHERE user_id = ?', [String(userId)]);
  return toInt(row?.cnt, 0);
}

export async function sumInvoiceGrandTotal(userId) {
  const row = await queryOne('SELECT COALESCE(SUM(grand_total), 0) AS total FROM invoices WHERE user_id = ?', [String(userId)]);
  return toRound2(row?.total, 0);
}

export async function createInvoice(data, conn = null) {
  const id = ensureId(data.id);
  const now = new Date();
  const c = data.customer || {};
  const run = async (txConn) => {
    await exec(
      `INSERT INTO invoices
        (id, user_id, invoice_number, source, print_format, recurring_id, invoice_date, due_date,
         customer_id, customer_name, customer_phone, customer_email, customer_gstin, customer_pan, customer_address,
         sub_total, tax_total, cgst, sgst, igst, discount_type, discount_value, discount,
         shipping_charges, shipping_details, shipping_address, shipping_status, delivered_to, payment_term,
         grand_total, payment_mode, paid_amount, due_amount, credit_limit_override, credit_limit_approved_by,
         returned_amount, return_status, status, last_reminder_at, reminder_count, reminder_status,
         reminder_logs_json, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, String(data.userId), str(data.invoiceNumber), str(data.source, 'pos'), str(data.printFormat),
        str(data.recurringId), toMysqlDate(data.date || now), toMysqlDate(data.dueDate),
        str(c.id), str(c.name), str(c.phone), str(c.email), str(c.gstin), str(c.pan), str(c.address),
        toNum(data.subTotal, 0), toNum(data.taxTotal, 0), toNum(data.cgst, 0), toNum(data.sgst, 0), toNum(data.igst, 0),
        str(data.discountType, 'flat'), toNum(data.discountValue, 0), toNum(data.discount, 0),
        toNum(data.shippingCharges, 0), str(data.shippingDetails), str(data.shippingAddress),
        str(data.shippingStatus), str(data.deliveredTo), str(data.paymentTerm),
        toNum(data.grandTotal, 0), str(data.paymentMode, 'Cash'), toNum(data.paidAmount, 0), toNum(data.dueAmount, 0),
        toTinyInt(data.creditLimitOverride, 0), str(data.creditLimitApprovedBy),
        toNum(data.returnedAmount, 0), str(data.returnStatus), str(data.status, 'COMPLETED'),
        toMysqlDate(data.lastReminderAt), toInt(data.reminderCount, 0), str(data.reminderStatus),
        toJson(Array.isArray(data.reminderLogs) ? data.reminderLogs : []), str(data.notes),
        toMysqlDate(data.createdAt || now), toMysqlDate(data.updatedAt || now)
      ],
      txConn
    );
    await replaceInvoiceItems(id, data.items || [], txConn);
    await replaceInvoicePayments(id, data.payments || [], txConn);
    return findInvoiceById(id, data.userId, txConn);
  };
  const created = conn ? await run(conn) : await withTransaction(run);
  await invalidateStoreCache(data.userId, INVOICE_CACHE_NAMESPACES);
  return created;
}

export async function updateInvoice(id, userId, patch = {}, conn = null) {
  if (!isValidId(id)) return null;
  const run = async (txConn) => {
    const sets = [];
    const params = [];
    const add = (col, val) => { sets.push(`${col} = ?`); params.push(val); };

    if (patch.invoiceNumber !== undefined) add('invoice_number', str(patch.invoiceNumber));
    if (patch.source !== undefined) add('source', str(patch.source));
    if (patch.printFormat !== undefined) add('print_format', str(patch.printFormat));
    if (patch.recurringId !== undefined) add('recurring_id', str(patch.recurringId));
    if (patch.date !== undefined) add('invoice_date', toMysqlDate(patch.date));
    if (patch.dueDate !== undefined) add('due_date', toMysqlDate(patch.dueDate));
    if (patch.customer !== undefined && patch.customer) {
      add('customer_id', str(patch.customer.id));
      add('customer_name', str(patch.customer.name));
      add('customer_phone', str(patch.customer.phone));
      add('customer_email', str(patch.customer.email));
      add('customer_gstin', str(patch.customer.gstin));
      add('customer_pan', str(patch.customer.pan));
      add('customer_address', str(patch.customer.address));
    }
    if (patch.subTotal !== undefined) add('sub_total', toNum(patch.subTotal, 0));
    if (patch.taxTotal !== undefined) add('tax_total', toNum(patch.taxTotal, 0));
    if (patch.cgst !== undefined) add('cgst', toNum(patch.cgst, 0));
    if (patch.sgst !== undefined) add('sgst', toNum(patch.sgst, 0));
    if (patch.igst !== undefined) add('igst', toNum(patch.igst, 0));
    if (patch.discountType !== undefined) add('discount_type', str(patch.discountType));
    if (patch.discountValue !== undefined) add('discount_value', toNum(patch.discountValue, 0));
    if (patch.discount !== undefined) add('discount', toNum(patch.discount, 0));
    if (patch.shippingCharges !== undefined) add('shipping_charges', toNum(patch.shippingCharges, 0));
    if (patch.shippingDetails !== undefined) add('shipping_details', str(patch.shippingDetails));
    if (patch.shippingAddress !== undefined) add('shipping_address', str(patch.shippingAddress));
    if (patch.shippingStatus !== undefined) add('shipping_status', str(patch.shippingStatus));
    if (patch.deliveredTo !== undefined) add('delivered_to', str(patch.deliveredTo));
    if (patch.paymentTerm !== undefined) add('payment_term', str(patch.paymentTerm));
    if (patch.grandTotal !== undefined) add('grand_total', toNum(patch.grandTotal, 0));
    if (patch.paymentMode !== undefined) add('payment_mode', str(patch.paymentMode));
    if (patch.paidAmount !== undefined) add('paid_amount', toNum(patch.paidAmount, 0));
    if (patch.dueAmount !== undefined) add('due_amount', toNum(patch.dueAmount, 0));
    if (patch.creditLimitOverride !== undefined) add('credit_limit_override', toTinyInt(patch.creditLimitOverride, 0));
    if (patch.creditLimitApprovedBy !== undefined) add('credit_limit_approved_by', str(patch.creditLimitApprovedBy));
    if (patch.returnedAmount !== undefined) add('returned_amount', toNum(patch.returnedAmount, 0));
    if (patch.returnStatus !== undefined) add('return_status', str(patch.returnStatus));
    if (patch.status !== undefined) add('status', str(patch.status));
    if (patch.lastReminderAt !== undefined) add('last_reminder_at', toMysqlDate(patch.lastReminderAt));
    if (patch.reminderCount !== undefined) add('reminder_count', toInt(patch.reminderCount, 0));
    if (patch.reminderStatus !== undefined) add('reminder_status', str(patch.reminderStatus));
    if (patch.reminderLogs !== undefined) add('reminder_logs_json', toJson(Array.isArray(patch.reminderLogs) ? patch.reminderLogs : []));
    if (patch.notes !== undefined) add('notes', str(patch.notes));

    if (sets.length > 0) {
      sets.push('updated_at = ?');
      params.push(toMysqlDate(new Date()));
      params.push(String(id), String(userId));
      await exec(`UPDATE invoices SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, params, txConn);
    }
    if (patch.items !== undefined) await replaceInvoiceItems(id, patch.items, txConn);
    if (patch.payments !== undefined) await replaceInvoicePayments(id, patch.payments, txConn);
    return findInvoiceById(id, userId, txConn);
  };
  const updated = conn ? await run(conn) : await withTransaction(run);
  await invalidateStoreCache(userId, INVOICE_CACHE_NAMESPACES);
  return updated;
}

export async function deleteInvoiceById(id, userId, conn = null) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM invoices WHERE id = ? AND user_id = ?', [String(id), String(userId)], conn);
  await invalidateStoreCache(userId, INVOICE_CACHE_NAMESPACES);
  return Number(result?.affectedRows || 0) > 0;
}

// --- Sell Returns ---

function mapSellReturnItem(row) {
  return {
    id: str(row.product_id),
    variantId: str(row.variant_id),
    variantTitle: str(row.variant_title),
    name: str(row.name),
    hsnCode: str(row.hsn_code),
    soldQty: toNum(row.sold_qty, 0),
    previousReturn: toNum(row.previous_return, 0),
    quantity: toNum(row.quantity, 1),
    price: toNum(row.price, 0),
    discount: toNum(row.discount, 0),
    costPrice: toNum(row.cost_price, 0),
    gstRate: toNum(row.gst_rate, 0),
    isTaxInclusive: toBool(row.is_tax_inclusive, false),
    taxAmount: toNum(row.tax_amount, 0),
    total: toNum(row.total, 0),
    unitIds: parseJson(row.unit_ids_json, []) || [],
    unitSnapshots: parseJson(row.unit_snapshots_json, []) || []
  };
}

function mapSellReturnRow(row, items = []) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    returnNumber: str(row.return_number),
    date: fromMysqlDate(row.return_date),
    invoiceDate: fromMysqlDate(row.invoice_date),
    originalInvoiceId: str(row.original_invoice_id),
    originalInvoiceNumber: str(row.original_invoice_number),
    customer: {
      id: str(row.customer_id),
      name: str(row.customer_name),
      phone: str(row.customer_phone)
    },
    items,
    subtotalGross: toNum(row.subtotal_gross, 0),
    discount: toNum(row.discount, 0),
    subTotal: toNum(row.sub_total, 0),
    taxTotal: toNum(row.tax_total, 0),
    cgst: toNum(row.cgst, 0),
    sgst: toNum(row.sgst, 0),
    igst: toNum(row.igst, 0),
    isInterState: toBool(row.is_inter_state, false),
    grandTotal: toNum(row.grand_total, 0),
    refundMode: str(row.refund_mode, 'Cash'),
    adjustKhata: toBool(row.adjust_khata, false),
    reason: str(row.reason),
    notes: str(row.notes),
    ...addTimestamps(row)
  };
}

async function attachSellReturnItems(rows = [], conn = null) {
  if (!rows.length) return [];
  const inClause = buildInClause(rows.map((r) => str(r.id)));
  const itemRows = await query(
    `SELECT * FROM sell_return_items WHERE sell_return_id IN ${inClause.sql} ORDER BY sort_order ASC`,
    inClause.params,
    conn
  );
  const map = new Map();
  for (const ir of itemRows) {
    const rid = str(ir.sell_return_id);
    if (!map.has(rid)) map.set(rid, []);
    map.get(rid).push(mapSellReturnItem(ir));
  }
  return rows.map((r) => mapSellReturnRow(r, map.get(str(r.id)) || []));
}

export async function listSellReturnsByUser(userId, { startDate = null, endDate = null, orderBy = 'created' } = {}) {
  const conds = ['user_id = ?'];
  const params = [String(userId)];
  if (startDate) { conds.push('return_date >= ?'); params.push(toMysqlDate(startDate)); }
  if (endDate) { conds.push('return_date <= ?'); params.push(toMysqlDate(endDate)); }
  const orderSql = orderBy === 'date' ? 'return_date DESC' : 'created_at DESC';
  const rows = await query(`SELECT * FROM sell_returns WHERE ${conds.join(' AND ')} ORDER BY ${orderSql}`, params);
  return attachSellReturnItems(rows);
}

export async function findSellReturnById(id, userId = null, conn = null) {
  if (!isValidId(id)) return null;
  const sql = userId ? 'SELECT * FROM sell_returns WHERE id = ? AND user_id = ?' : 'SELECT * FROM sell_returns WHERE id = ?';
  const params = userId ? [String(id), String(userId)] : [String(id)];
  const row = await queryOne(sql, params, conn);
  if (!row) return null;
  const [mapped] = await attachSellReturnItems([row], conn);
  return mapped;
}

export async function createSellReturn(data, conn = null) {
  const id = ensureId(data.id);
  const now = new Date();
  const c = data.customer || {};
  const run = async (txConn) => {
    await exec(
      `INSERT INTO sell_returns
        (id, user_id, return_number, return_date, invoice_date, original_invoice_id, original_invoice_number,
         customer_id, customer_name, customer_phone, subtotal_gross, discount, sub_total, tax_total,
         cgst, sgst, igst, is_inter_state, grand_total, refund_mode, adjust_khata, reason, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, String(data.userId), str(data.returnNumber), toMysqlDate(data.date || now), toMysqlDate(data.invoiceDate),
        str(data.originalInvoiceId), str(data.originalInvoiceNumber), str(c.id), str(c.name), str(c.phone),
        toNum(data.subtotalGross, 0), toNum(data.discount, 0), toNum(data.subTotal, 0), toNum(data.taxTotal, 0),
        toNum(data.cgst, 0), toNum(data.sgst, 0), toNum(data.igst, 0), toTinyInt(data.isInterState, 0),
        toNum(data.grandTotal, 0), str(data.refundMode, 'Cash'), toTinyInt(data.adjustKhata, 0),
        str(data.reason), str(data.notes), toMysqlDate(data.createdAt || now), toMysqlDate(data.updatedAt || now)
      ],
      txConn
    );
    for (let i = 0; i < (data.items || []).length; i++) {
      const it = data.items[i] || {};
      await exec(
        `INSERT INTO sell_return_items
          (id, sell_return_id, sort_order, product_id, variant_id, variant_title, name, hsn_code,
           sold_qty, previous_return, quantity, price, discount, cost_price, gst_rate, is_tax_inclusive,
           tax_amount, total, unit_ids_json, unit_snapshots_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          newId(), id, i, str(it.id), str(it.variantId), str(it.variantTitle), str(it.name), str(it.hsnCode),
          toNum(it.soldQty, 0), toNum(it.previousReturn, 0), toNum(it.quantity, 1), toNum(it.price, 0),
          toNum(it.discount, 0), toNum(it.costPrice, 0), toNum(it.gstRate, 0), toTinyInt(it.isTaxInclusive, 0),
          toNum(it.taxAmount, 0), toNum(it.total, 0),
          toJson(Array.isArray(it.unitIds) ? it.unitIds : []),
          toJson(Array.isArray(it.unitSnapshots) ? it.unitSnapshots : [])
        ],
        txConn
      );
    }
    return findSellReturnById(id, data.userId, txConn);
  };
  return conn ? run(conn) : withTransaction(run);
}

export async function deleteSellReturnById(id, userId, conn = null) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM sell_returns WHERE id = ? AND user_id = ?', [String(id), String(userId)], conn);
  return Number(result?.affectedRows || 0) > 0;
}

// --- Bank Settlements ---

export function mapBankSettlement(row) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    batchId: str(row.batch_id),
    source: str(row.source, 'csv'),
    txnDate: fromMysqlDate(row.txn_date),
    utr: str(row.utr),
    description: str(row.description),
    payerName: str(row.payer_name),
    payerPhone: str(row.payer_phone),
    upiId: str(row.upi_id),
    amount: toNum(row.amount, 0),
    status: str(row.status, 'UNMATCHED'),
    matchedInvoiceId: str(row.matched_invoice_id),
    matchedInvoiceNumber: str(row.matched_invoice_number),
    matchConfidence: toNum(row.match_confidence, 0),
    matchReasons: parseJson(row.match_reasons_json, []) || [],
    candidates: parseJson(row.candidates_json, []) || [],
    reconciledAt: fromMysqlDate(row.reconciled_at),
    ...addTimestamps(row)
  };
}

export async function listBankSettlementsByUser(userId, { status = '', pendingOnly = false } = {}) {
  const conds = ['user_id = ?'];
  const params = [String(userId)];
  if (pendingOnly) {
    conds.push("status IN ('UNMATCHED','SUGGESTED')");
  } else if (status && status !== 'ALL') {
    conds.push('status = ?');
    params.push(String(status));
  }
  const rows = await query(
    `SELECT * FROM bank_settlements WHERE ${conds.join(' AND ')} ORDER BY txn_date DESC, created_at DESC`,
    params
  );
  return rows.map(mapBankSettlement);
}

export async function findBankSettlementById(id, userId = null) {
  if (!isValidId(id)) return null;
  const sql = userId
    ? 'SELECT * FROM bank_settlements WHERE id = ? AND user_id = ?'
    : 'SELECT * FROM bank_settlements WHERE id = ?';
  const params = userId ? [String(id), String(userId)] : [String(id)];
  return mapBankSettlement(await queryOne(sql, params));
}

export async function findBankSettlementByUtr(userId, utr) {
  const clean = trimmedStr(utr);
  if (!clean) return null;
  return mapBankSettlement(
    await queryOne('SELECT * FROM bank_settlements WHERE user_id = ? AND utr = ? LIMIT 1', [String(userId), clean])
  );
}

export async function createBankSettlement(data) {
  const id = ensureId(data.id);
  const now = new Date();
  await exec(
    `INSERT INTO bank_settlements
      (id, user_id, batch_id, source, txn_date, utr, description, payer_name, payer_phone, upi_id,
       amount, status, matched_invoice_id, matched_invoice_number, match_confidence,
       match_reasons_json, candidates_json, reconciled_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, String(data.userId), str(data.batchId), str(data.source, 'csv'),
      toMysqlDate(data.txnDate || now), trimmedStr(data.utr), trimmedStr(data.description),
      trimmedStr(data.payerName), trimmedStr(data.payerPhone), trimmedStr(data.upiId),
      toNum(data.amount, 0), str(data.status, 'UNMATCHED'), str(data.matchedInvoiceId),
      str(data.matchedInvoiceNumber), toNum(data.matchConfidence, 0),
      toJson(Array.isArray(data.matchReasons) ? data.matchReasons : []),
      toJson(Array.isArray(data.candidates) ? data.candidates : []),
      toMysqlDate(data.reconciledAt), toMysqlDate(data.createdAt || now), toMysqlDate(data.updatedAt || now)
    ]
  );
  return findBankSettlementById(id, data.userId);
}

export async function updateBankSettlement(id, userId, patch = {}) {
  if (!isValidId(id)) return null;
  const sets = [];
  const params = [];
  const add = (col, val) => { sets.push(`${col} = ?`); params.push(val); };
  if (patch.status !== undefined) add('status', str(patch.status));
  if (patch.matchedInvoiceId !== undefined) add('matched_invoice_id', str(patch.matchedInvoiceId));
  if (patch.matchedInvoiceNumber !== undefined) add('matched_invoice_number', str(patch.matchedInvoiceNumber));
  if (patch.matchConfidence !== undefined) add('match_confidence', toNum(patch.matchConfidence, 0));
  if (patch.matchReasons !== undefined) add('match_reasons_json', toJson(Array.isArray(patch.matchReasons) ? patch.matchReasons : []));
  if (patch.candidates !== undefined) add('candidates_json', toJson(Array.isArray(patch.candidates) ? patch.candidates : []));
  if (patch.reconciledAt !== undefined) add('reconciled_at', toMysqlDate(patch.reconciledAt));
  if (sets.length === 0) return findBankSettlementById(id, userId);
  sets.push('updated_at = ?');
  params.push(toMysqlDate(new Date()));
  params.push(String(id), String(userId));
  await exec(`UPDATE bank_settlements SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, params);
  return findBankSettlementById(id, userId);
}

export async function deleteBankSettlementById(id, userId) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM bank_settlements WHERE id = ? AND user_id = ?', [String(id), String(userId)]);
  return Number(result?.affectedRows || 0) > 0;
}

// --- Recurring Invoices ---

function mapRecurringInvoiceItem(row) {
  return {
    id: str(row.product_id),
    variantId: str(row.variant_id),
    variantTitle: str(row.variant_title),
    name: str(row.name),
    hsnCode: str(row.hsn_code),
    quantity: toNum(row.quantity, 1),
    price: toNum(row.price, 0),
    originalPrice: row.original_price === null || row.original_price === undefined ? undefined : toNum(row.original_price),
    costPrice: toNum(row.cost_price, 0),
    gstRate: toNum(row.gst_rate, 0),
    isTaxInclusive: toBool(row.is_tax_inclusive, false),
    taxAmount: toNum(row.tax_amount, 0),
    discount: toNum(row.discount, 0),
    total: toNum(row.total, 0)
  };
}

function mapRecurringInvoiceRow(row, items = []) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    templateName: str(row.template_name),
    customer: {
      id: str(row.customer_id),
      name: str(row.customer_name),
      phone: str(row.customer_phone),
      email: str(row.customer_email),
      gstin: str(row.customer_gstin),
      address: str(row.customer_address)
    },
    items,
    subTotal: toNum(row.sub_total, 0),
    taxTotal: toNum(row.tax_total, 0),
    cgst: toNum(row.cgst, 0),
    sgst: toNum(row.sgst, 0),
    igst: toNum(row.igst, 0),
    isInterState: toBool(row.is_inter_state, false),
    discountType: str(row.discount_type, 'flat'),
    discountValue: toNum(row.discount_value, 0),
    discount: toNum(row.discount, 0),
    shippingCharges: toNum(row.shipping_charges, 0),
    grandTotal: toNum(row.grand_total, 0),
    paymentTerm: str(row.payment_term, 'Net 15 Days'),
    defaultPaymentMode: str(row.default_payment_mode, 'Udhaar'),
    autoMarkPaid: toBool(row.auto_mark_paid, false),
    frequency: str(row.frequency, 'monthly'),
    intervalCount: toInt(row.interval_count, 1),
    startDate: fromMysqlDate(row.start_date),
    nextRunDate: fromMysqlDate(row.next_run_date),
    endDate: fromMysqlDate(row.end_date),
    maxOccurrences: row.max_occurrences === null || row.max_occurrences === undefined ? undefined : toInt(row.max_occurrences),
    generatedCount: toInt(row.generated_count, 0),
    lastRunAt: fromMysqlDate(row.last_run_at),
    lastInvoiceId: str(row.last_invoice_id),
    lastInvoiceNumber: str(row.last_invoice_number),
    status: str(row.status, 'ACTIVE'),
    autoSendReminder: toBool(row.auto_send_reminder, true),
    notes: str(row.notes),
    ...addTimestamps(row)
  };
}

async function attachRecurringInvoiceItems(rows = []) {
  if (!rows.length) return [];
  const inClause = buildInClause(rows.map((r) => str(r.id)));
  const itemRows = await query(
    `SELECT * FROM recurring_invoice_items WHERE recurring_invoice_id IN ${inClause.sql} ORDER BY sort_order ASC`,
    inClause.params
  );
  const map = new Map();
  for (const ir of itemRows) {
    const rid = str(ir.recurring_invoice_id);
    if (!map.has(rid)) map.set(rid, []);
    map.get(rid).push(mapRecurringInvoiceItem(ir));
  }
  return rows.map((r) => mapRecurringInvoiceRow(r, map.get(str(r.id)) || []));
}

async function replaceRecurringInvoiceItems(recId, items = [], conn = null) {
  await exec('DELETE FROM recurring_invoice_items WHERE recurring_invoice_id = ?', [String(recId)], conn);
  for (let i = 0; i < (items || []).length; i++) {
    const it = items[i] || {};
    await exec(
      `INSERT INTO recurring_invoice_items
        (id, recurring_invoice_id, sort_order, product_id, variant_id, variant_title, name, hsn_code,
         quantity, price, original_price, cost_price, gst_rate, is_tax_inclusive, tax_amount, discount, total)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newId(), String(recId), i, str(it.id), str(it.variantId), str(it.variantTitle), str(it.name),
        str(it.hsnCode), toNum(it.quantity, 1), toNum(it.price, 0),
        it.originalPrice === undefined || it.originalPrice === null ? null : toNum(it.originalPrice),
        toNum(it.costPrice, 0), toNum(it.gstRate, 0), toTinyInt(it.isTaxInclusive, 0),
        toNum(it.taxAmount, 0), toNum(it.discount, 0), toNum(it.total, 0)
      ],
      conn
    );
  }
}

export async function listRecurringInvoicesByUser(userId, { dueBefore = null } = {}) {
  const conds = ['user_id = ?'];
  const params = [String(userId)];
  if (dueBefore) {
    conds.push("status = 'ACTIVE' AND next_run_date <= ?");
    params.push(toMysqlDate(dueBefore));
  }
  const rows = await query(
    `SELECT * FROM recurring_invoices WHERE ${conds.join(' AND ')} ORDER BY created_at DESC`,
    params
  );
  return attachRecurringInvoiceItems(rows);
}

export async function listDueRecurringInvoiceUserIds(now = new Date()) {
  const rows = await query(
    "SELECT DISTINCT user_id FROM recurring_invoices WHERE status = 'ACTIVE' AND next_run_date <= ?",
    [toMysqlDate(now)]
  );
  return rows.map((r) => str(r.user_id)).filter(Boolean);
}

export async function findRecurringInvoiceById(id, userId = null) {
  if (!isValidId(id)) return null;
  const sql = userId
    ? 'SELECT * FROM recurring_invoices WHERE id = ? AND user_id = ?'
    : 'SELECT * FROM recurring_invoices WHERE id = ?';
  const params = userId ? [String(id), String(userId)] : [String(id)];
  const row = await queryOne(sql, params);
  if (!row) return null;
  const [mapped] = await attachRecurringInvoiceItems([row]);
  return mapped;
}

export async function createRecurringInvoice(data) {
  const id = ensureId(data.id);
  const now = new Date();
  const c = data.customer || {};
  await withTransaction(async (conn) => {
    await exec(
      `INSERT INTO recurring_invoices
        (id, user_id, template_name, customer_id, customer_name, customer_phone, customer_email, customer_gstin, customer_address,
         sub_total, tax_total, cgst, sgst, igst, is_inter_state, discount_type, discount_value, discount, shipping_charges,
         grand_total, payment_term, default_payment_mode, auto_mark_paid, frequency, interval_count, start_date, next_run_date,
         end_date, max_occurrences, generated_count, last_run_at, last_invoice_id, last_invoice_number, status,
         auto_send_reminder, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, String(data.userId), trimmedStr(data.templateName),
        str(c.id), str(c.name), str(c.phone), str(c.email), str(c.gstin), str(c.address),
        toNum(data.subTotal, 0), toNum(data.taxTotal, 0), toNum(data.cgst, 0), toNum(data.sgst, 0), toNum(data.igst, 0),
        toTinyInt(data.isInterState, 0), str(data.discountType, 'flat'), toNum(data.discountValue, 0),
        toNum(data.discount, 0), toNum(data.shippingCharges, 0), toNum(data.grandTotal, 0),
        str(data.paymentTerm, 'Net 15 Days'), str(data.defaultPaymentMode, 'Udhaar'),
        toTinyInt(data.autoMarkPaid, 0), str(data.frequency, 'monthly'), Math.max(1, toInt(data.intervalCount, 1)),
        toMysqlDate(data.startDate || now), toMysqlDate(data.nextRunDate || now), toMysqlDate(data.endDate),
        data.maxOccurrences === undefined || data.maxOccurrences === null ? null : toInt(data.maxOccurrences),
        toInt(data.generatedCount, 0), toMysqlDate(data.lastRunAt), str(data.lastInvoiceId), str(data.lastInvoiceNumber),
        str(data.status, 'ACTIVE'), toTinyInt(data.autoSendReminder, 1), str(data.notes),
        toMysqlDate(data.createdAt || now), toMysqlDate(data.updatedAt || now)
      ],
      conn
    );
    await replaceRecurringInvoiceItems(id, data.items || [], conn);
  });
  return findRecurringInvoiceById(id, data.userId);
}

export async function updateRecurringInvoice(id, userId, patch = {}) {
  if (!isValidId(id)) return null;
  await withTransaction(async (conn) => {
    const sets = [];
    const params = [];
    const add = (col, val) => { sets.push(`${col} = ?`); params.push(val); };
    if (patch.templateName !== undefined) add('template_name', trimmedStr(patch.templateName));
    if (patch.customer !== undefined && patch.customer) {
      add('customer_id', str(patch.customer.id));
      add('customer_name', str(patch.customer.name));
      add('customer_phone', str(patch.customer.phone));
      add('customer_email', str(patch.customer.email));
      add('customer_gstin', str(patch.customer.gstin));
      add('customer_address', str(patch.customer.address));
    }
    if (patch.subTotal !== undefined) add('sub_total', toNum(patch.subTotal, 0));
    if (patch.taxTotal !== undefined) add('tax_total', toNum(patch.taxTotal, 0));
    if (patch.cgst !== undefined) add('cgst', toNum(patch.cgst, 0));
    if (patch.sgst !== undefined) add('sgst', toNum(patch.sgst, 0));
    if (patch.igst !== undefined) add('igst', toNum(patch.igst, 0));
    if (patch.isInterState !== undefined) add('is_inter_state', toTinyInt(patch.isInterState, 0));
    if (patch.discountType !== undefined) add('discount_type', str(patch.discountType));
    if (patch.discountValue !== undefined) add('discount_value', toNum(patch.discountValue, 0));
    if (patch.discount !== undefined) add('discount', toNum(patch.discount, 0));
    if (patch.shippingCharges !== undefined) add('shipping_charges', toNum(patch.shippingCharges, 0));
    if (patch.grandTotal !== undefined) add('grand_total', toNum(patch.grandTotal, 0));
    if (patch.paymentTerm !== undefined) add('payment_term', str(patch.paymentTerm));
    if (patch.defaultPaymentMode !== undefined) add('default_payment_mode', str(patch.defaultPaymentMode));
    if (patch.autoMarkPaid !== undefined) add('auto_mark_paid', toTinyInt(patch.autoMarkPaid, 0));
    if (patch.frequency !== undefined) add('frequency', str(patch.frequency));
    if (patch.intervalCount !== undefined) add('interval_count', Math.max(1, toInt(patch.intervalCount, 1)));
    if (patch.startDate !== undefined) add('start_date', toMysqlDate(patch.startDate));
    if (patch.nextRunDate !== undefined) add('next_run_date', toMysqlDate(patch.nextRunDate));
    if (patch.endDate !== undefined) add('end_date', toMysqlDate(patch.endDate));
    if (patch.maxOccurrences !== undefined) add('max_occurrences', patch.maxOccurrences === null ? null : toInt(patch.maxOccurrences));
    if (patch.generatedCount !== undefined) add('generated_count', toInt(patch.generatedCount, 0));
    if (patch.lastRunAt !== undefined) add('last_run_at', toMysqlDate(patch.lastRunAt));
    if (patch.lastInvoiceId !== undefined) add('last_invoice_id', str(patch.lastInvoiceId));
    if (patch.lastInvoiceNumber !== undefined) add('last_invoice_number', str(patch.lastInvoiceNumber));
    if (patch.status !== undefined) add('status', str(patch.status));
    if (patch.autoSendReminder !== undefined) add('auto_send_reminder', toTinyInt(patch.autoSendReminder, 1));
    if (patch.notes !== undefined) add('notes', str(patch.notes));
    if (sets.length > 0) {
      sets.push('updated_at = ?');
      params.push(toMysqlDate(new Date()));
      params.push(String(id), String(userId));
      await exec(`UPDATE recurring_invoices SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, params, conn);
    }
    if (patch.items !== undefined) await replaceRecurringInvoiceItems(id, patch.items, conn);
  });
  return findRecurringInvoiceById(id, userId);
}

export async function deleteRecurringInvoiceById(id, userId) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM recurring_invoices WHERE id = ? AND user_id = ?', [String(id), String(userId)]);
  return Number(result?.affectedRows || 0) > 0;
}
