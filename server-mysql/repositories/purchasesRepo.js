import { exec, query, queryOne, withTransaction } from '../config/db.js';
import { ensureId, isValidId, newId } from '../lib/ids.js';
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
  toTinyInt,
  trimmedStr
} from '../lib/sql.js';

// --- Suppliers ---

export function mapSupplier(row) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    name: str(row.name),
    companyName: str(row.company_name),
    contactPerson: str(row.contact_person),
    phone: str(row.phone),
    altPhone: str(row.alt_phone),
    email: str(row.email),
    gstin: str(row.gstin),
    pan: str(row.pan),
    address: str(row.address),
    city: str(row.city),
    state: str(row.state),
    pincode: str(row.pincode),
    paymentTerms: str(row.payment_terms, 'Due on Receipt'),
    creditLimit: toNum(row.credit_limit, 0),
    bankName: str(row.bank_name),
    accountNumber: str(row.account_number),
    ifscCode: str(row.ifsc_code),
    upiId: str(row.upi_id),
    status: str(row.status, 'ACTIVE'),
    notes: str(row.notes),
    openingBalance: toNum(row.opening_balance, 0),
    balance: toNum(row.balance, 0),
    lastTransactionDate: fromMysqlDate(row.last_transaction_date),
    ...addTimestamps(row)
  };
}

export async function listSuppliersByUser(userId) {
  const rows = await query('SELECT * FROM suppliers WHERE user_id = ? ORDER BY name ASC', [String(userId)]);
  return rows.map(mapSupplier);
}

export async function findSupplierById(id, userId = null, conn = null) {
  if (!isValidId(id)) return null;
  const sql = userId ? 'SELECT * FROM suppliers WHERE id = ? AND user_id = ?' : 'SELECT * FROM suppliers WHERE id = ?';
  const params = userId ? [String(id), String(userId)] : [String(id)];
  return mapSupplier(await queryOne(sql, params, conn));
}

export async function createSupplier(data, conn = null) {
  const id = ensureId(data.id);
  const now = new Date();
  await exec(
    `INSERT INTO suppliers
      (id, user_id, name, company_name, contact_person, phone, alt_phone, email, gstin, pan,
       address, city, state, pincode, payment_terms, credit_limit, bank_name, account_number,
       ifsc_code, upi_id, status, notes, opening_balance, balance, last_transaction_date, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, String(data.userId), trimmedStr(data.name), trimmedStr(data.companyName), trimmedStr(data.contactPerson),
      trimmedStr(data.phone), trimmedStr(data.altPhone), trimmedStr(data.email), trimmedStr(data.gstin), trimmedStr(data.pan),
      trimmedStr(data.address), trimmedStr(data.city), trimmedStr(data.state), trimmedStr(data.pincode),
      trimmedStr(data.paymentTerms, 'Due on Receipt'), toNum(data.creditLimit, 0),
      trimmedStr(data.bankName), trimmedStr(data.accountNumber), trimmedStr(data.ifscCode), trimmedStr(data.upiId),
      str(data.status, 'ACTIVE'), trimmedStr(data.notes),
      toNum(data.openingBalance, 0), toNum(data.balance, 0),
      toMysqlDate(data.lastTransactionDate || now), toMysqlDate(data.createdAt || now), toMysqlDate(data.updatedAt || now)
    ],
    conn
  );
  return findSupplierById(id, data.userId, conn);
}

export async function updateSupplier(id, userId, patch = {}, conn = null) {
  if (!isValidId(id)) return null;
  const map = {
    name: ['name', trimmedStr], companyName: ['company_name', trimmedStr], contactPerson: ['contact_person', trimmedStr],
    phone: ['phone', trimmedStr], altPhone: ['alt_phone', trimmedStr], email: ['email', trimmedStr],
    gstin: ['gstin', trimmedStr], pan: ['pan', trimmedStr], address: ['address', trimmedStr],
    city: ['city', trimmedStr], state: ['state', trimmedStr], pincode: ['pincode', trimmedStr],
    paymentTerms: ['payment_terms', trimmedStr], creditLimit: ['credit_limit', (v) => toNum(v, 0)],
    bankName: ['bank_name', trimmedStr], accountNumber: ['account_number', trimmedStr], ifscCode: ['ifsc_code', trimmedStr],
    upiId: ['upi_id', trimmedStr], status: ['status', str], notes: ['notes', trimmedStr],
    openingBalance: ['opening_balance', (v) => toNum(v, 0)], balance: ['balance', (v) => toNum(v, 0)],
    lastTransactionDate: ['last_transaction_date', toMysqlDate]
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
    await exec(`UPDATE suppliers SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, params, conn);
  }
  return findSupplierById(id, userId, conn);
}

export async function deleteSupplierById(id, userId, conn = null) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM suppliers WHERE id = ? AND user_id = ?', [String(id), String(userId)], conn);
  return Number(result?.affectedRows || 0) > 0;
}

// --- Supplier Ledger Entries ---

export function mapSupplierLedgerEntry(row) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    supplierId: str(row.supplier_id),
    date: fromMysqlDate(row.entry_date),
    type: str(row.type),
    entryKind: str(row.entry_kind, 'ADJUSTMENT'),
    amount: toNum(row.amount, 0),
    referenceNumber: str(row.reference_number),
    purchaseId: str(row.purchase_id),
    paymentMethod: str(row.payment_method),
    accountId: str(row.account_id),
    accountName: str(row.account_name),
    utr: str(row.utr),
    note: str(row.note),
    ...addTimestamps(row)
  };
}

export async function listSupplierLedgerEntries(userId, supplierId = null, conn = null) {
  if (supplierId) {
    const rows = await query(
      'SELECT * FROM supplier_ledger_entries WHERE user_id = ? AND supplier_id = ? ORDER BY entry_date DESC, created_at DESC',
      [String(userId), String(supplierId)],
      conn
    );
    return rows.map(mapSupplierLedgerEntry);
  }
  const rows = await query(
    'SELECT * FROM supplier_ledger_entries WHERE user_id = ? ORDER BY entry_date DESC, created_at DESC',
    [String(userId)],
    conn
  );
  return rows.map(mapSupplierLedgerEntry);
}

export async function findSupplierLedgerEntryById(id, userId, supplierId = null, conn = null) {
  if (!isValidId(id)) return null;
  const conds = ['id = ?', 'user_id = ?'];
  const params = [String(id), String(userId)];
  if (supplierId) { conds.push('supplier_id = ?'); params.push(String(supplierId)); }
  return mapSupplierLedgerEntry(await queryOne(`SELECT * FROM supplier_ledger_entries WHERE ${conds.join(' AND ')}`, params, conn));
}

export async function findSupplierLedgerByPurchaseKind(userId, purchaseId, entryKind, conn = null) {
  return mapSupplierLedgerEntry(
    await queryOne(
      'SELECT * FROM supplier_ledger_entries WHERE user_id = ? AND purchase_id = ? AND entry_kind = ? LIMIT 1',
      [String(userId), String(purchaseId), String(entryKind)],
      conn
    )
  );
}

export async function findSupplierLedgerByRefKind(userId, referenceNumber, entryKind, conn = null) {
  return mapSupplierLedgerEntry(
    await queryOne(
      'SELECT * FROM supplier_ledger_entries WHERE user_id = ? AND reference_number = ? AND entry_kind = ? LIMIT 1',
      [String(userId), String(referenceNumber), String(entryKind)],
      conn
    )
  );
}

export async function createSupplierLedgerEntry(data, conn = null) {
  const id = ensureId(data.id);
  const now = new Date();
  await exec(
    `INSERT INTO supplier_ledger_entries
      (id, user_id, supplier_id, entry_date, type, entry_kind, amount, reference_number, purchase_id,
       payment_method, account_id, account_name, utr, note, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, String(data.userId), str(data.supplierId), toMysqlDate(data.date || now),
      str(data.type), str(data.entryKind, 'ADJUSTMENT'), toNum(data.amount, 0),
      str(data.referenceNumber), str(data.purchaseId), str(data.paymentMethod),
      str(data.accountId), str(data.accountName), str(data.utr), str(data.note),
      toMysqlDate(data.createdAt || now), toMysqlDate(data.updatedAt || now)
    ],
    conn
  );
  return findSupplierLedgerEntryById(id, data.userId, null, conn);
}

export async function updateSupplierLedgerEntry(id, userId, patch = {}, conn = null) {
  if (!isValidId(id)) return null;
  const sets = [];
  const params = [];
  const add = (col, val) => { sets.push(`${col} = ?`); params.push(val); };
  if (patch.date !== undefined) add('entry_date', toMysqlDate(patch.date));
  if (patch.type !== undefined) add('type', str(patch.type));
  if (patch.entryKind !== undefined) add('entry_kind', str(patch.entryKind));
  if (patch.amount !== undefined) add('amount', toNum(patch.amount, 0));
  if (patch.referenceNumber !== undefined) add('reference_number', str(patch.referenceNumber));
  if (patch.purchaseId !== undefined) add('purchase_id', str(patch.purchaseId));
  if (patch.paymentMethod !== undefined) add('payment_method', str(patch.paymentMethod));
  if (patch.accountId !== undefined) add('account_id', str(patch.accountId));
  if (patch.accountName !== undefined) add('account_name', str(patch.accountName));
  if (patch.utr !== undefined) add('utr', str(patch.utr));
  if (patch.note !== undefined) add('note', str(patch.note));
  if (sets.length > 0) {
    sets.push('updated_at = ?');
    params.push(toMysqlDate(new Date()));
    params.push(String(id), String(userId));
    await exec(`UPDATE supplier_ledger_entries SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, params, conn);
  }
  return findSupplierLedgerEntryById(id, userId, null, conn);
}

export async function deleteSupplierLedgerEntryById(id, userId, conn = null) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM supplier_ledger_entries WHERE id = ? AND user_id = ?', [String(id), String(userId)], conn);
  return Number(result?.affectedRows || 0) > 0;
}

export async function deleteSupplierLedgerByPurchase(userId, purchaseId, entryKind = null, conn = null) {
  if (!purchaseId) return 0;
  const conds = ['user_id = ?', 'purchase_id = ?'];
  const params = [String(userId), String(purchaseId)];
  if (entryKind) { conds.push('entry_kind = ?'); params.push(String(entryKind)); }
  const result = await exec(`DELETE FROM supplier_ledger_entries WHERE ${conds.join(' AND ')}`, params, conn);
  return Number(result?.affectedRows || 0);
}

export async function deleteSupplierLedgerByReference(userId, referenceNumber, entryKind = null, conn = null) {
  if (!referenceNumber) return 0;
  const conds = ['user_id = ?', 'reference_number = ?'];
  const params = [String(userId), String(referenceNumber)];
  if (entryKind) { conds.push('entry_kind = ?'); params.push(String(entryKind)); }
  const result = await exec(`DELETE FROM supplier_ledger_entries WHERE ${conds.join(' AND ')}`, params, conn);
  return Number(result?.affectedRows || 0);
}

export async function deleteSupplierLedgerBySupplier(userId, supplierId, conn = null) {
  const result = await exec('DELETE FROM supplier_ledger_entries WHERE user_id = ? AND supplier_id = ?', [String(userId), String(supplierId)], conn);
  return Number(result?.affectedRows || 0);
}

// --- Purchases ---

function mapPurchaseItem(row) {
  return {
    id: str(row.product_id),
    variantId: str(row.variant_id),
    variantTitle: str(row.variant_title),
    name: str(row.name),
    hsnCode: str(row.hsn_code),
    sku: str(row.sku),
    barcode: str(row.barcode),
    unit: str(row.unit, 'pcs'),
    quantity: toNum(row.quantity, 1),
    price: toNum(row.price, 0),
    mrp: toNum(row.mrp, 0),
    sellingPrice: toNum(row.selling_price, 0),
    discount: toNum(row.discount, 0),
    gstRate: toNum(row.gst_rate, 0),
    isTaxInclusive: toBool(row.is_tax_inclusive, false),
    taxAmount: toNum(row.tax_amount, 0),
    total: toNum(row.total, 0),
    batchNumber: str(row.batch_number),
    expiryDate: str(row.expiry_date),
    trackingType: str(row.tracking_type, 'none'),
    condition: str(row.item_condition, 'new'),
    warrantyMonths: toInt(row.warranty_months, 0),
    units: parseJson(row.units_json, []) || [],
    updateCostPrice: toBool(row.update_cost_price, true),
    updateSellingPrice: toBool(row.update_selling_price, false)
  };
}

function mapPurchaseEmbeddedPayment(row) {
  return {
    paymentId: str(row.payment_id),
    paymentNumber: str(row.payment_number),
    method: str(row.method, 'Cash'),
    accountId: str(row.account_id),
    accountName: str(row.account_name),
    amount: toNum(row.amount, 0),
    date: fromMysqlDate(row.payment_date),
    note: str(row.note),
    utr: str(row.utr)
  };
}

function mapPurchaseRow(row, items = [], payments = []) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    purchaseNumber: str(row.purchase_number),
    supplierInvoiceNumber: str(row.supplier_invoice_number),
    date: fromMysqlDate(row.purchase_date),
    dueDate: fromMysqlDate(row.due_date),
    supplier: {
      id: str(row.supplier_id, 'walk-in'),
      name: str(row.supplier_name, 'Walk-in Supplier'),
      phone: str(row.supplier_phone),
      email: str(row.supplier_email),
      gstin: str(row.supplier_gstin),
      address: str(row.supplier_address)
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
    shippingDetails: str(row.shipping_details),
    paymentTerm: str(row.payment_term, 'Due on Receipt'),
    grandTotal: toNum(row.grand_total, 0),
    paymentMode: str(row.payment_mode, 'Cash'),
    paymentAccountId: str(row.payment_account_id),
    paymentAccountName: str(row.payment_account_name),
    paidAmount: toNum(row.paid_amount, 0),
    dueAmount: toNum(row.due_amount, 0),
    returnedCreditApplied: toNum(row.returned_credit_applied, 0),
    payments,
    returnedAmount: toNum(row.returned_amount, 0),
    returnStatus: str(row.return_status),
    updateProductCost: toBool(row.update_product_cost, true),
    status: str(row.status, 'COMPLETED'),
    notes: str(row.notes),
    ...addTimestamps(row)
  };
}

async function attachPurchaseChildren(rows = [], conn = null) {
  if (!rows.length) return [];
  const inClause = buildInClause(rows.map((r) => str(r.id)));
  const [itemRows, payRows] = await Promise.all([
    query(`SELECT * FROM purchase_items WHERE purchase_id IN ${inClause.sql} ORDER BY sort_order ASC`, inClause.params, conn),
    query(`SELECT * FROM purchase_embedded_payments WHERE purchase_id IN ${inClause.sql} ORDER BY sort_order ASC`, inClause.params, conn)
  ]);
  const itemMap = new Map();
  const payMap = new Map();
  for (const ir of itemRows) {
    const pid = str(ir.purchase_id);
    if (!itemMap.has(pid)) itemMap.set(pid, []);
    itemMap.get(pid).push(mapPurchaseItem(ir));
  }
  for (const pr of payRows) {
    const pid = str(pr.purchase_id);
    if (!payMap.has(pid)) payMap.set(pid, []);
    payMap.get(pid).push(mapPurchaseEmbeddedPayment(pr));
  }
  return rows.map((r) => mapPurchaseRow(r, itemMap.get(str(r.id)) || [], payMap.get(str(r.id)) || []));
}

async function replacePurchaseItems(purchaseId, items = [], conn = null) {
  await exec('DELETE FROM purchase_items WHERE purchase_id = ?', [String(purchaseId)], conn);
  for (let i = 0; i < (items || []).length; i++) {
    const it = items[i] || {};
    await exec(
      `INSERT INTO purchase_items
        (id, purchase_id, sort_order, product_id, variant_id, variant_title, name, hsn_code, sku, barcode, unit,
         quantity, price, mrp, selling_price, discount, gst_rate, is_tax_inclusive, tax_amount, total,
         batch_number, expiry_date, tracking_type, item_condition, warranty_months, units_json, update_cost_price, update_selling_price)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newId(), String(purchaseId), i, str(it.id), str(it.variantId), str(it.variantTitle), str(it.name),
        str(it.hsnCode), str(it.sku), str(it.barcode), str(it.unit, 'pcs'),
        toNum(it.quantity, 1), toNum(it.price, 0), toNum(it.mrp, 0), toNum(it.sellingPrice, 0),
        toNum(it.discount, 0), toNum(it.gstRate, 0), toTinyInt(it.isTaxInclusive, 0),
        toNum(it.taxAmount, 0), toNum(it.total, 0), str(it.batchNumber), str(it.expiryDate),
        str(it.trackingType, 'none'), str(it.condition, 'new'), toInt(it.warrantyMonths, 0),
        toJson(Array.isArray(it.units) ? it.units : []), toTinyInt(it.updateCostPrice, 1), toTinyInt(it.updateSellingPrice, 0)
      ],
      conn
    );
  }
}

async function replacePurchaseEmbeddedPayments(purchaseId, payments = [], conn = null) {
  await exec('DELETE FROM purchase_embedded_payments WHERE purchase_id = ?', [String(purchaseId)], conn);
  for (let i = 0; i < (payments || []).length; i++) {
    const p = payments[i] || {};
    await exec(
      `INSERT INTO purchase_embedded_payments
        (id, purchase_id, sort_order, payment_id, payment_number, method, account_id, account_name, amount, payment_date, note, utr)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newId(), String(purchaseId), i, str(p.paymentId), str(p.paymentNumber), str(p.method, 'Cash'),
        str(p.accountId), str(p.accountName), toNum(p.amount, 0), toMysqlDate(p.date, { defaultNow: true }),
        str(p.note), str(p.utr)
      ],
      conn
    );
  }
}

export async function listPurchasesByUser(userId, { supplierId = '', status = '', openOnly = false } = {}, conn = null) {
  const conds = ['user_id = ?'];
  const params = [String(userId)];
  if (supplierId) { conds.push('supplier_id = ?'); params.push(String(supplierId)); }
  if (status) { conds.push('status = ?'); params.push(String(status)); }
  if (openOnly) { conds.push("status <> 'DRAFT' AND due_amount > 0.01"); }
  const rows = await query(
    `SELECT * FROM purchases WHERE ${conds.join(' AND ')} ORDER BY purchase_date DESC, created_at DESC`,
    params,
    conn
  );
  return attachPurchaseChildren(rows, conn);
}

export async function findPurchaseById(id, userId = null, conn = null) {
  if (!isValidId(id)) return null;
  const sql = userId ? 'SELECT * FROM purchases WHERE id = ? AND user_id = ?' : 'SELECT * FROM purchases WHERE id = ?';
  const params = userId ? [String(id), String(userId)] : [String(id)];
  const row = await queryOne(sql, params, conn);
  if (!row) return null;
  const [mapped] = await attachPurchaseChildren([row], conn);
  return mapped;
}

export async function findPurchaseByNumber(userId, purchaseNumber, conn = null) {
  const row = await queryOne(
    'SELECT * FROM purchases WHERE user_id = ? AND purchase_number = ? LIMIT 1',
    [String(userId), String(purchaseNumber)],
    conn
  );
  if (!row) return null;
  const [mapped] = await attachPurchaseChildren([row], conn);
  return mapped;
}

export async function createPurchase(data, conn = null) {
  const id = ensureId(data.id);
  const now = new Date();
  const s = data.supplier || {};
  const run = async (txConn) => {
    await exec(
      `INSERT INTO purchases
        (id, user_id, purchase_number, supplier_invoice_number, purchase_date, due_date,
         supplier_id, supplier_name, supplier_phone, supplier_email, supplier_gstin, supplier_address,
         sub_total, tax_total, cgst, sgst, igst, is_inter_state, discount_type, discount_value, discount,
         shipping_charges, shipping_details, payment_term, grand_total, payment_mode, payment_account_id,
         payment_account_name, paid_amount, due_amount, returned_credit_applied, returned_amount, return_status,
         update_product_cost, status, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, String(data.userId), str(data.purchaseNumber), trimmedStr(data.supplierInvoiceNumber),
        toMysqlDate(data.date || now), toMysqlDate(data.dueDate),
        str(s.id, 'walk-in'), str(s.name, 'Walk-in Supplier'), str(s.phone), str(s.email), str(s.gstin), str(s.address),
        toNum(data.subTotal, 0), toNum(data.taxTotal, 0), toNum(data.cgst, 0), toNum(data.sgst, 0), toNum(data.igst, 0),
        toTinyInt(data.isInterState, 0), str(data.discountType, 'flat'), toNum(data.discountValue, 0),
        toNum(data.discount, 0), toNum(data.shippingCharges, 0), str(data.shippingDetails),
        str(data.paymentTerm, 'Due on Receipt'), toNum(data.grandTotal, 0), str(data.paymentMode, 'Cash'),
        str(data.paymentAccountId), str(data.paymentAccountName), toNum(data.paidAmount, 0),
        toNum(data.dueAmount, 0), toNum(data.returnedCreditApplied, 0), toNum(data.returnedAmount, 0),
        str(data.returnStatus), toTinyInt(data.updateProductCost, 1), str(data.status, 'COMPLETED'),
        str(data.notes), toMysqlDate(data.createdAt || now), toMysqlDate(data.updatedAt || now)
      ],
      txConn
    );
    await replacePurchaseItems(id, data.items || [], txConn);
    await replacePurchaseEmbeddedPayments(id, data.payments || [], txConn);
    return findPurchaseById(id, data.userId, txConn);
  };
  return conn ? run(conn) : withTransaction(run);
}

export async function updatePurchase(id, userId, patch = {}, conn = null) {
  if (!isValidId(id)) return null;
  const run = async (txConn) => {
    const sets = [];
    const params = [];
    const add = (col, val) => { sets.push(`${col} = ?`); params.push(val); };
    if (patch.purchaseNumber !== undefined) add('purchase_number', str(patch.purchaseNumber));
    if (patch.supplierInvoiceNumber !== undefined) add('supplier_invoice_number', trimmedStr(patch.supplierInvoiceNumber));
    if (patch.date !== undefined) add('purchase_date', toMysqlDate(patch.date));
    if (patch.dueDate !== undefined) add('due_date', toMysqlDate(patch.dueDate));
    if (patch.supplier !== undefined && patch.supplier) {
      add('supplier_id', str(patch.supplier.id, 'walk-in'));
      add('supplier_name', str(patch.supplier.name, 'Walk-in Supplier'));
      add('supplier_phone', str(patch.supplier.phone));
      add('supplier_email', str(patch.supplier.email));
      add('supplier_gstin', str(patch.supplier.gstin));
      add('supplier_address', str(patch.supplier.address));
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
    if (patch.shippingDetails !== undefined) add('shipping_details', str(patch.shippingDetails));
    if (patch.paymentTerm !== undefined) add('payment_term', str(patch.paymentTerm));
    if (patch.grandTotal !== undefined) add('grand_total', toNum(patch.grandTotal, 0));
    if (patch.paymentMode !== undefined) add('payment_mode', str(patch.paymentMode));
    if (patch.paymentAccountId !== undefined) add('payment_account_id', str(patch.paymentAccountId));
    if (patch.paymentAccountName !== undefined) add('payment_account_name', str(patch.paymentAccountName));
    if (patch.paidAmount !== undefined) add('paid_amount', toNum(patch.paidAmount, 0));
    if (patch.dueAmount !== undefined) add('due_amount', toNum(patch.dueAmount, 0));
    if (patch.returnedCreditApplied !== undefined) add('returned_credit_applied', toNum(patch.returnedCreditApplied, 0));
    if (patch.returnedAmount !== undefined) add('returned_amount', toNum(patch.returnedAmount, 0));
    if (patch.returnStatus !== undefined) add('return_status', str(patch.returnStatus));
    if (patch.updateProductCost !== undefined) add('update_product_cost', toTinyInt(patch.updateProductCost, 1));
    if (patch.status !== undefined) add('status', str(patch.status));
    if (patch.notes !== undefined) add('notes', str(patch.notes));
    if (sets.length > 0) {
      sets.push('updated_at = ?');
      params.push(toMysqlDate(new Date()));
      params.push(String(id), String(userId));
      await exec(`UPDATE purchases SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, params, txConn);
    }
    if (patch.items !== undefined) await replacePurchaseItems(id, patch.items, txConn);
    if (patch.payments !== undefined) await replacePurchaseEmbeddedPayments(id, patch.payments, txConn);
    return findPurchaseById(id, userId, txConn);
  };
  return conn ? run(conn) : withTransaction(run);
}

export async function deletePurchaseById(id, userId, conn = null) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM purchases WHERE id = ? AND user_id = ?', [String(id), String(userId)], conn);
  return Number(result?.affectedRows || 0) > 0;
}

// --- Purchase Payments ---

function mapAllocation(row) {
  return {
    purchaseId: str(row.purchase_id),
    purchaseNumber: str(row.purchase_number),
    amount: toNum(row.amount, 0)
  };
}

function mapPurchasePaymentRow(row, allocations = []) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    paymentNumber: str(row.payment_number),
    date: fromMysqlDate(row.payment_date),
    supplierId: str(row.supplier_id, 'walk-in'),
    supplierName: str(row.supplier_name, 'Walk-in Supplier'),
    supplierPhone: str(row.supplier_phone),
    purchaseId: str(row.purchase_id),
    purchaseNumber: str(row.purchase_number),
    amount: toNum(row.amount, 0),
    method: str(row.method, 'Cash'),
    accountId: str(row.account_id),
    accountName: str(row.account_name),
    utr: str(row.utr),
    reference: str(row.reference),
    note: str(row.note),
    source: str(row.source, 'payment'),
    allocations,
    ...addTimestamps(row)
  };
}

async function attachPaymentAllocations(rows = [], conn = null) {
  if (!rows.length) return [];
  const inClause = buildInClause(rows.map((r) => str(r.id)));
  const allocRows = await query(
    `SELECT * FROM purchase_payment_allocations WHERE purchase_payment_id IN ${inClause.sql} ORDER BY sort_order ASC`,
    inClause.params,
    conn
  );
  const map = new Map();
  for (const ar of allocRows) {
    const pid = str(ar.purchase_payment_id);
    if (!map.has(pid)) map.set(pid, []);
    map.get(pid).push(mapAllocation(ar));
  }
  return rows.map((r) => mapPurchasePaymentRow(r, map.get(str(r.id)) || []));
}

async function replacePaymentAllocations(paymentId, allocations = [], conn = null) {
  await exec('DELETE FROM purchase_payment_allocations WHERE purchase_payment_id = ?', [String(paymentId)], conn);
  for (let i = 0; i < (allocations || []).length; i++) {
    const a = allocations[i] || {};
    await exec(
      `INSERT INTO purchase_payment_allocations (id, purchase_payment_id, sort_order, purchase_id, purchase_number, amount)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [newId(), String(paymentId), i, str(a.purchaseId), str(a.purchaseNumber), toNum(a.amount, 0)],
      conn
    );
  }
}

export async function listPurchasePaymentsByUser(userId, { supplierId = '', purchaseId = '', source = '' } = {}, conn = null) {
  const conds = ['user_id = ?'];
  const params = [String(userId)];
  if (supplierId) { conds.push('supplier_id = ?'); params.push(String(supplierId)); }
  if (purchaseId) { conds.push('purchase_id = ?'); params.push(String(purchaseId)); }
  if (source) { conds.push('source = ?'); params.push(String(source)); }
  const rows = await query(
    `SELECT * FROM purchase_payments WHERE ${conds.join(' AND ')} ORDER BY payment_date DESC, created_at DESC`,
    params,
    conn
  );
  return attachPaymentAllocations(rows, conn);
}

export async function findPurchasePaymentById(id, userId = null, conn = null) {
  if (!isValidId(id)) return null;
  const sql = userId ? 'SELECT * FROM purchase_payments WHERE id = ? AND user_id = ?' : 'SELECT * FROM purchase_payments WHERE id = ?';
  const params = userId ? [String(id), String(userId)] : [String(id)];
  const row = await queryOne(sql, params, conn);
  if (!row) return null;
  const [mapped] = await attachPaymentAllocations([row], conn);
  return mapped;
}

export async function findPurchasePaymentByNumber(userId, paymentNumber, conn = null) {
  const row = await queryOne(
    'SELECT * FROM purchase_payments WHERE user_id = ? AND payment_number = ? LIMIT 1',
    [String(userId), String(paymentNumber)],
    conn
  );
  if (!row) return null;
  const [mapped] = await attachPaymentAllocations([row], conn);
  return mapped;
}

export async function createPurchasePayment(data, conn = null) {
  const id = ensureId(data.id);
  const now = new Date();
  const run = async (txConn) => {
    await exec(
      `INSERT INTO purchase_payments
        (id, user_id, payment_number, payment_date, supplier_id, supplier_name, supplier_phone,
         purchase_id, purchase_number, amount, method, account_id, account_name, utr, reference, note, source, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, String(data.userId), str(data.paymentNumber), toMysqlDate(data.date || now),
        str(data.supplierId, 'walk-in'), str(data.supplierName, 'Walk-in Supplier'), str(data.supplierPhone),
        str(data.purchaseId), str(data.purchaseNumber), toNum(data.amount, 0), str(data.method, 'Cash'),
        str(data.accountId), str(data.accountName), str(data.utr), str(data.reference), str(data.note),
        str(data.source, 'payment'), toMysqlDate(data.createdAt || now), toMysqlDate(data.updatedAt || now)
      ],
      txConn
    );
    await replacePaymentAllocations(id, data.allocations || [], txConn);
    return findPurchasePaymentById(id, data.userId, txConn);
  };
  return conn ? run(conn) : withTransaction(run);
}

export async function updatePurchasePayment(id, userId, patch = {}, conn = null) {
  if (!isValidId(id)) return null;
  const run = async (txConn) => {
    const sets = [];
    const params = [];
    const add = (col, val) => { sets.push(`${col} = ?`); params.push(val); };
    if (patch.date !== undefined) add('payment_date', toMysqlDate(patch.date));
    if (patch.supplierId !== undefined) add('supplier_id', str(patch.supplierId, 'walk-in'));
    if (patch.supplierName !== undefined) add('supplier_name', str(patch.supplierName));
    if (patch.supplierPhone !== undefined) add('supplier_phone', str(patch.supplierPhone));
    if (patch.purchaseId !== undefined) add('purchase_id', str(patch.purchaseId));
    if (patch.purchaseNumber !== undefined) add('purchase_number', str(patch.purchaseNumber));
    if (patch.amount !== undefined) add('amount', toNum(patch.amount, 0));
    if (patch.method !== undefined) add('method', str(patch.method));
    if (patch.accountId !== undefined) add('account_id', str(patch.accountId));
    if (patch.accountName !== undefined) add('account_name', str(patch.accountName));
    if (patch.utr !== undefined) add('utr', str(patch.utr));
    if (patch.reference !== undefined) add('reference', str(patch.reference));
    if (patch.note !== undefined) add('note', str(patch.note));
    if (patch.source !== undefined) add('source', str(patch.source));
    if (sets.length > 0) {
      sets.push('updated_at = ?');
      params.push(toMysqlDate(new Date()));
      params.push(String(id), String(userId));
      await exec(`UPDATE purchase_payments SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`, params, txConn);
    }
    if (patch.allocations !== undefined) await replacePaymentAllocations(id, patch.allocations, txConn);
    return findPurchasePaymentById(id, userId, txConn);
  };
  return conn ? run(conn) : withTransaction(run);
}

export async function deletePurchasePaymentById(id, userId, conn = null) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM purchase_payments WHERE id = ? AND user_id = ?', [String(id), String(userId)], conn);
  return Number(result?.affectedRows || 0) > 0;
}

// --- Purchase Returns ---

function mapPurchaseReturnItem(row) {
  return {
    id: str(row.product_id),
    variantId: str(row.variant_id),
    variantTitle: str(row.variant_title),
    name: str(row.name),
    hsnCode: str(row.hsn_code),
    purchasedQty: toNum(row.purchased_qty, 0),
    previousReturn: toNum(row.previous_return, 0),
    quantity: toNum(row.quantity, 1),
    price: toNum(row.price, 0),
    discount: toNum(row.discount, 0),
    gstRate: toNum(row.gst_rate, 0),
    isTaxInclusive: toBool(row.is_tax_inclusive, false),
    taxAmount: toNum(row.tax_amount, 0),
    total: toNum(row.total, 0),
    unitIds: parseJson(row.unit_ids_json, []) || [],
    unitSnapshots: parseJson(row.unit_snapshots_json, []) || []
  };
}

function mapPurchaseReturnRow(row, items = []) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    returnNumber: str(row.return_number),
    date: fromMysqlDate(row.return_date),
    purchaseDate: fromMysqlDate(row.purchase_date),
    originalPurchaseId: str(row.original_purchase_id),
    originalPurchaseNumber: str(row.original_purchase_number),
    supplierInvoiceNumber: str(row.supplier_invoice_number),
    supplier: {
      id: str(row.supplier_id, 'walk-in'),
      name: str(row.supplier_name, 'Walk-in Supplier'),
      phone: str(row.supplier_phone),
      gstin: str(row.supplier_gstin),
      address: str(row.supplier_address)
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
    refundMode: str(row.refund_mode, 'Adjust Payable'),
    adjustLedger: toBool(row.adjust_ledger, true),
    appliedToPurchaseDue: toNum(row.applied_to_purchase_due, 0),
    reason: str(row.reason),
    notes: str(row.notes),
    ...addTimestamps(row)
  };
}

async function attachPurchaseReturnItems(rows = [], conn = null) {
  if (!rows.length) return [];
  const inClause = buildInClause(rows.map((r) => str(r.id)));
  const itemRows = await query(
    `SELECT * FROM purchase_return_items WHERE purchase_return_id IN ${inClause.sql} ORDER BY sort_order ASC`,
    inClause.params,
    conn
  );
  const map = new Map();
  for (const ir of itemRows) {
    const rid = str(ir.purchase_return_id);
    if (!map.has(rid)) map.set(rid, []);
    map.get(rid).push(mapPurchaseReturnItem(ir));
  }
  return rows.map((r) => mapPurchaseReturnRow(r, map.get(str(r.id)) || []));
}

export async function listPurchaseReturnsByUser(userId, conn = null) {
  const rows = await query(
    'SELECT * FROM purchase_returns WHERE user_id = ? ORDER BY return_date DESC, created_at DESC',
    [String(userId)],
    conn
  );
  return attachPurchaseReturnItems(rows, conn);
}

export async function findPurchaseReturnById(id, userId = null, conn = null) {
  if (!isValidId(id)) return null;
  const sql = userId ? 'SELECT * FROM purchase_returns WHERE id = ? AND user_id = ?' : 'SELECT * FROM purchase_returns WHERE id = ?';
  const params = userId ? [String(id), String(userId)] : [String(id)];
  const row = await queryOne(sql, params, conn);
  if (!row) return null;
  const [mapped] = await attachPurchaseReturnItems([row], conn);
  return mapped;
}

export async function createPurchaseReturn(data, conn = null) {
  const id = ensureId(data.id);
  const now = new Date();
  const s = data.supplier || {};
  const run = async (txConn) => {
    await exec(
      `INSERT INTO purchase_returns
        (id, user_id, return_number, return_date, purchase_date, original_purchase_id, original_purchase_number,
         supplier_invoice_number, supplier_id, supplier_name, supplier_phone, supplier_gstin, supplier_address,
         subtotal_gross, discount, sub_total, tax_total, cgst, sgst, igst, is_inter_state, grand_total,
         refund_mode, adjust_ledger, applied_to_purchase_due, reason, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, String(data.userId), str(data.returnNumber), toMysqlDate(data.date || now), toMysqlDate(data.purchaseDate),
        str(data.originalPurchaseId), str(data.originalPurchaseNumber), str(data.supplierInvoiceNumber),
        str(s.id, 'walk-in'), str(s.name, 'Walk-in Supplier'), str(s.phone), str(s.gstin), str(s.address),
        toNum(data.subtotalGross, 0), toNum(data.discount, 0), toNum(data.subTotal, 0), toNum(data.taxTotal, 0),
        toNum(data.cgst, 0), toNum(data.sgst, 0), toNum(data.igst, 0), toTinyInt(data.isInterState, 0),
        toNum(data.grandTotal, 0), str(data.refundMode, 'Adjust Payable'), toTinyInt(data.adjustLedger, 1),
        toNum(data.appliedToPurchaseDue, 0), str(data.reason), str(data.notes),
        toMysqlDate(data.createdAt || now), toMysqlDate(data.updatedAt || now)
      ],
      txConn
    );
    for (let i = 0; i < (data.items || []).length; i++) {
      const it = data.items[i] || {};
      await exec(
        `INSERT INTO purchase_return_items
          (id, purchase_return_id, sort_order, product_id, variant_id, variant_title, name, hsn_code,
           purchased_qty, previous_return, quantity, price, discount, gst_rate, is_tax_inclusive,
           tax_amount, total, unit_ids_json, unit_snapshots_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          newId(), id, i, str(it.id), str(it.variantId), str(it.variantTitle), str(it.name), str(it.hsnCode),
          toNum(it.purchasedQty, 0), toNum(it.previousReturn, 0), toNum(it.quantity, 1), toNum(it.price, 0),
          toNum(it.discount, 0), toNum(it.gstRate, 0), toTinyInt(it.isTaxInclusive, 0),
          toNum(it.taxAmount, 0), toNum(it.total, 0),
          toJson(Array.isArray(it.unitIds) ? it.unitIds : []),
          toJson(Array.isArray(it.unitSnapshots) ? it.unitSnapshots : [])
        ],
        txConn
      );
    }
    return findPurchaseReturnById(id, data.userId, txConn);
  };
  return conn ? run(conn) : withTransaction(run);
}

export async function deletePurchaseReturnById(id, userId, conn = null) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM purchase_returns WHERE id = ? AND user_id = ?', [String(id), String(userId)], conn);
  return Number(result?.affectedRows || 0) > 0;
}

// --- Attachments ---

export function mapAttachment(row) {
  if (!row) return null;
  return {
    id: str(row.id),
    userId: str(row.user_id),
    parentType: str(row.parent_type),
    parentId: str(row.parent_id),
    kind: str(row.kind, 'BILL'),
    name: str(row.name),
    fileName: str(row.file_name),
    mimeType: str(row.mime_type),
    dataUrl: str(row.data_url),
    s3Key: str(row.s3_key),
    storageProvider: str(row.storage_provider, 'inline'),
    size: toInt(row.size, 0),
    ...addTimestamps(row)
  };
}

export async function listAttachmentsByParent(userId, parentType, parentId) {
  const rows = await query(
    `SELECT * FROM attachments
     WHERE user_id = ? AND parent_type = ? AND parent_id = ?
     ORDER BY created_at ASC`,
    [String(userId), String(parentType), String(parentId)]
  );
  return rows.map(mapAttachment);
}

export async function countAttachmentsByParent(userId, parentType, parentId) {
  const row = await queryOne(
    'SELECT COUNT(*) AS cnt FROM attachments WHERE user_id = ? AND parent_type = ? AND parent_id = ?',
    [String(userId), String(parentType), String(parentId)]
  );
  return toInt(row?.cnt, 0);
}

export async function findAttachmentById(id, userId = null) {
  if (!isValidId(id)) return null;
  const sql = userId ? 'SELECT * FROM attachments WHERE id = ? AND user_id = ?' : 'SELECT * FROM attachments WHERE id = ?';
  const params = userId ? [String(id), String(userId)] : [String(id)];
  return mapAttachment(await queryOne(sql, params));
}

export async function createAttachment(data) {
  const id = ensureId(data.id);
  const now = new Date();
  await exec(
    `INSERT INTO attachments
      (id, user_id, parent_type, parent_id, kind, name, file_name, mime_type, data_url, s3_key, storage_provider, size, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, String(data.userId), str(data.parentType), str(data.parentId), str(data.kind, 'BILL'),
      trimmedStr(data.name), trimmedStr(data.fileName), trimmedStr(data.mimeType),
      str(data.dataUrl), trimmedStr(data.s3Key), str(data.storageProvider, 'inline'),
      Math.max(0, toInt(data.size, 0)), toMysqlDate(data.createdAt || now), toMysqlDate(data.updatedAt || now)
    ]
  );
  return findAttachmentById(id, data.userId);
}

export async function deleteAttachmentById(id, userId) {
  if (!isValidId(id)) return false;
  const result = await exec('DELETE FROM attachments WHERE id = ? AND user_id = ?', [String(id), String(userId)]);
  return Number(result?.affectedRows || 0) > 0;
}

export async function deleteAttachmentsByParent(userId, parentType, parentId) {
  const existing = await listAttachmentsByParent(userId, parentType, parentId);
  await exec(
    'DELETE FROM attachments WHERE user_id = ? AND parent_type = ? AND parent_id = ?',
    [String(userId), String(parentType), String(parentId)]
  );
  return existing;
}
