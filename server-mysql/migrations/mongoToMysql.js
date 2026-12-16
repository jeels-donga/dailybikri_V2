/**
 * Read-only MongoDB -> MySQL migration script for DailyBikri.
 *
 * Guarantees:
 * - Reads MongoDB via `.find().lean()` only (never modifies or deletes MongoDB data).
 * - Preserves 24-hex ObjectIds 1:1 into CHAR(24) primary keys.
 * - Normalizes empty strings to NULL on nullable unique columns:
 *   users.email, users.clerk_user_id, rojgar_workers.employee_code.
 * - Expands embedded arrays into normalized MySQL child tables (idempotent upsert).
 * - Defaults to --dry-run (reports document counts without writing to MySQL).
 *
 * Usage:
 *   node server-mysql/migrations/mongoToMysql.js             # dry run (counts only)
 *   node server-mysql/migrations/mongoToMysql.js --apply     # copy data + verify counts
 *   node server-mysql/migrations/mongoToMysql.js --verify    # compare row counts only
 */

import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import mysql from 'mysql2/promise';
import { loadLocalEnvIfPresent, resolveMysqlConfig } from '../config/env.js';
import { newId, normalizeId } from '../lib/ids.js';
import { nullableStr, str, toJson, toMysqlDate, toNum, toInt, toTinyInt } from '../lib/sql.js';

const __filename = fileURLToPath(import.meta.url);

const MODEL_SPECS = [
  { name: 'User', table: 'users', file: '../../server/models/User.js' },
  { name: 'PendingRegistration', table: 'pending_registrations', file: '../../server/models/PendingRegistration.js' },
  { name: 'PasswordReset', table: 'password_resets', file: '../../server/models/PasswordReset.js' },
  { name: 'BackgroundJob', table: 'background_jobs', file: '../../server/models/BackgroundJob.js' },
  { name: 'SupportRequest', table: 'support_requests', file: '../../server/models/SupportRequest.js' },
  { name: 'Settings', table: 'settings', file: '../../server/models/Settings.js' },
  { name: 'Subscription', table: 'subscriptions', file: '../../server/models/Subscription.js' },
  { name: 'SubscriptionRequest', table: 'subscription_requests', file: '../../server/models/SubscriptionRequest.js' },
  { name: 'Product', table: 'products', file: '../../server/models/Product.js', childTable: 'product_variants' },
  { name: 'InventoryUnit', table: 'inventory_units', file: '../../server/models/InventoryUnit.js', childTable: 'inventory_unit_costs + inventory_unit_history' },
  { name: 'Customer', table: 'customers', file: '../../server/models/Customer.js' },
  { name: 'KhataEntry', table: 'khata_entries', file: '../../server/models/KhataEntry.js' },
  { name: 'Invoice', table: 'invoices', file: '../../server/models/Invoice.js', childTable: 'invoice_items + invoice_payments' },
  { name: 'SellReturn', table: 'sell_returns', file: '../../server/models/SellReturn.js', childTable: 'sell_return_items' },
  { name: 'BankSettlement', table: 'bank_settlements', file: '../../server/models/BankSettlement.js' },
  { name: 'RecurringInvoice', table: 'recurring_invoices', file: '../../server/models/RecurringInvoice.js', childTable: 'recurring_invoice_items' },
  { name: 'Supplier', table: 'suppliers', file: '../../server/models/Supplier.js' },
  { name: 'SupplierLedgerEntry', table: 'supplier_ledger_entries', file: '../../server/models/SupplierLedgerEntry.js' },
  { name: 'Purchase', table: 'purchases', file: '../../server/models/Purchase.js', childTable: 'purchase_items + purchase_embedded_payments' },
  { name: 'PurchasePayment', table: 'purchase_payments', file: '../../server/models/PurchasePayment.js', childTable: 'purchase_payment_allocations' },
  { name: 'PurchaseReturn', table: 'purchase_returns', file: '../../server/models/PurchaseReturn.js', childTable: 'purchase_return_items' },
  { name: 'Attachment', table: 'attachments', file: '../../server/models/Attachment.js' },
  { name: 'ExpenseCategory', table: 'expense_categories', file: '../../server/models/ExpenseCategory.js' },
  { name: 'Expense', table: 'expenses', file: '../../server/models/Expense.js' },
  { name: 'RecurringExpense', table: 'recurring_expenses', file: '../../server/models/RecurringExpense.js' },
  { name: 'FinancialAccount', table: 'financial_accounts', file: '../../server/models/FinancialAccount.js' },
  { name: 'CashBankTransaction', table: 'cash_bank_transactions', file: '../../server/models/CashBankTransaction.js' },
  { name: 'DailyClosing', table: 'daily_closings', file: '../../server/models/DailyClosing.js' },
  { name: 'LedgerAccount', table: 'ledger_accounts', file: '../../server/models/LedgerAccount.js' },
  { name: 'JournalEntry', table: 'journal_entries', file: '../../server/models/JournalEntry.js', childTable: 'journal_entry_lines' },
  { name: 'AccountNote', table: 'account_notes', file: '../../server/models/AccountNote.js' },
  { name: 'RojgarWorker', table: 'rojgar_workers', file: '../../server/models/RojgarWorker.js' },
  { name: 'RojgarEntry', table: 'rojgar_entries', file: '../../server/models/RojgarEntry.js' },
  { name: 'RojgarWorkerDocument', table: 'rojgar_worker_documents', file: '../../server/models/RojgarWorkerDocument.js' }
];

function oid(value) {
  return normalizeId(value) || newId();
}

function maybeOid(value) {
  return value ? normalizeId(value) : null;
}

function dt(value, defaultNow = false) {
  return toMysqlDate(value, { defaultNow });
}

function ts(doc) {
  const now = new Date();
  return [dt(doc.createdAt || now, true), dt(doc.updatedAt || now, true)];
}

async function upsertRow(conn, table, cols, values) {
  const placeholders = cols.map(() => '?').join(', ');
  const updates = cols.filter((c) => c !== 'id').map((c) => `${c} = VALUES(${c})`).join(', ');
  await conn.execute(
    `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders}) ON DUPLICATE KEY UPDATE ${updates}`,
    values
  );
}

async function replaceChildRows(conn, table, fkCol, parentId, rows) {
  await conn.execute(`DELETE FROM ${table} WHERE ${fkCol} = ?`, [parentId]);
  for (const row of rows) {
    const placeholders = row.cols.map(() => '?').join(', ');
    await conn.execute(`INSERT INTO ${table} (${row.cols.join(', ')}) VALUES (${placeholders})`, row.values);
  }
}

async function copyDoc(conn, name, doc) {
  const id = oid(doc._id || doc.id);
  const [createdAt, updatedAt] = ts(doc);

  switch (name) {
    case 'User':
      return upsertRow(conn, 'users',
        ['id', 'name', 'username', 'email', 'clerk_user_id', 'password_hash', 'role', 'owner_id', 'created_by', 'approved_by', 'approved_at', 'phone', 'email_verified', 'phone_verified', 'is_verified', 'verified_at', 'is_active', 'failed_login_attempts', 'lock_until', 'created_at', 'updated_at'],
        [id, str(doc.name), str(doc.username).toLowerCase(), nullableStr(str(doc.email).toLowerCase()), nullableStr(doc.clerkUserId), str(doc.password), str(doc.role, 'cashier'), maybeOid(doc.ownerId), maybeOid(doc.createdBy), maybeOid(doc.approvedBy), dt(doc.approvedAt), str(doc.phone), toTinyInt(doc.emailVerified, 0), toTinyInt(doc.phoneVerified, 0), toTinyInt(doc.isVerified, 1), dt(doc.verifiedAt), toTinyInt(doc.isActive, 1), toInt(doc.failedLoginAttempts, 0), dt(doc.lockUntil), createdAt, updatedAt]
      );
    case 'PendingRegistration':
      return upsertRow(conn, 'pending_registrations',
        ['id', 'name', 'username', 'email', 'clerk_user_id', 'phone', 'password_hash', 'email_verified', 'mobile_verified', 'requested_role', 'approval_status', 'otp_verified_at', 'reviewed_by', 'reviewed_at', 'rejection_reason', 'expires_at', 'created_at', 'updated_at'],
        [id, str(doc.name), str(doc.username).toLowerCase(), str(doc.email).toLowerCase(), str(doc.clerkUserId), str(doc.phone), str(doc.passwordHash), toTinyInt(doc.emailVerified, 0), toTinyInt(doc.mobileVerified, 0), 'admin', doc.approvalStatus === 'rejected' ? 'rejected' : 'pending', dt(doc.otpVerifiedAt), maybeOid(doc.reviewedBy), dt(doc.reviewedAt), str(doc.rejectionReason), dt(doc.expiresAt), createdAt, updatedAt]
      );
    case 'PasswordReset':
      return upsertRow(conn, 'password_resets',
        ['id', 'user_id', 'username', 'channel', 'destination', 'otp_hash', 'otp_expires_at', 'attempts', 'last_sent_at', 'expires_at', 'created_at', 'updated_at'],
        [id, oid(doc.userId), str(doc.username), doc.channel === 'mobile' ? 'mobile' : 'email', str(doc.destination), str(doc.otpHash), dt(doc.otpExpiresAt, true), toInt(doc.attempts, 0), dt(doc.lastSentAt, true), dt(doc.expiresAt || doc.otpExpiresAt, true), createdAt, updatedAt]
      );
    case 'BackgroundJob':
      return upsertRow(conn, 'background_jobs',
        ['id', 'type', 'status', 'user_id', 'payload_json', 'attempts', 'max_attempts', 'last_error', 'result_json', 'started_at', 'completed_at', 'qstash_message_id', 'created_at', 'updated_at'],
        [id, str(doc.type), str(doc.status, 'queued'), maybeOid(doc.userId), toJson(doc.payload || {}), toInt(doc.attempts, 0), toInt(doc.maxAttempts, 3), doc.lastError || null, toJson(doc.result || null), dt(doc.startedAt), dt(doc.completedAt), str(doc.qstashMessageId), createdAt, updatedAt]
      );
    case 'SupportRequest':
      return upsertRow(conn, 'support_requests',
        ['id', 'ticket_number', 'user_id', 'name', 'email', 'phone', 'store_name', 'topic', 'message', 'language', 'source', 'status', 'created_at', 'updated_at'],
        [id, str(doc.ticketNumber), maybeOid(doc.userId), str(doc.name), str(doc.email), str(doc.phone), str(doc.storeName), str(doc.topic, 'General Support'), str(doc.message), ['en', 'gu', 'hi'].includes(doc.language) ? doc.language : 'en', doc.source === 'mobile' ? 'mobile' : 'web', str(doc.status, 'OPEN'), createdAt, updatedAt]
      );
    case 'Settings':
      return upsertRow(conn, 'settings',
        ['id', 'user_id', 'store_name', 'tagline', 'business_type', 'business_category', 'logo_url', 'email', 'gstin', 'pan', 'website', 'phone', 'address', 'upi_vpa', 'invoice_terms', 'currency', 'printer_paper_width', 'invoice_prefix', 'invoice_counter', 'purchase_prefix', 'purchase_counter', 'expense_prefix', 'expense_counter', 'cash_bank_prefix', 'cash_bank_counter', 'journal_prefix', 'journal_counter', 'note_prefix', 'note_counter', 'rojgar_prefix', 'rojgar_counter', 'employee_prefix', 'employee_counter', 'auto_reminder_enabled', 'auto_reminder_days_after_due', 'auto_reminder_cooldown_days', 'enable_serial_tracking', 'theme_color', 'theme_version', 'theme_mode', 'language', 'created_at', 'updated_at'],
        [id, oid(doc.userId), str(doc.storeName), str(doc.tagline), str(doc.businessType), str(doc.businessCategory), str(doc.logoUrl), str(doc.email), str(doc.gstin), str(doc.pan), str(doc.website), str(doc.phone), str(doc.address), str(doc.upiVpa), str(doc.invoiceTerms), str(doc.currency, '₹'), str(doc.printerPaperWidth, '58mm'), str(doc.invoicePrefix, 'INV'), toInt(doc.invoiceCounter, 1000), str(doc.purchasePrefix, 'PUR'), toInt(doc.purchaseCounter, 1000), str(doc.expensePrefix, 'EXP'), toInt(doc.expenseCounter, 1000), str(doc.cashBankPrefix, 'CBT'), toInt(doc.cashBankCounter, 1000), str(doc.journalPrefix, 'JV'), toInt(doc.journalCounter, 1000), str(doc.notePrefix, 'ACN'), toInt(doc.noteCounter, 1000), str(doc.rojgarPrefix, 'ROJ'), toInt(doc.rojgarCounter, 1000), str(doc.employeePrefix, 'EMP'), toInt(doc.employeeCounter, 1000), toTinyInt(doc.autoReminderEnabled, 1), toInt(doc.autoReminderDaysAfterDue, 3), toInt(doc.autoReminderCooldownDays, 7), toTinyInt(doc.enableSerialTracking, 0), str(doc.themeColor, '#022159'), doc.themeVersion ?? null, str(doc.themeMode, 'light'), str(doc.language, 'en'), createdAt, updatedAt]
      );
    case 'Subscription':
      return upsertRow(conn, 'subscriptions',
        ['id', 'user_id', 'plan_tier', 'billing_cycle', 'price_inr', 'status', 'trial_days', 'trial_starts_at', 'trial_ends_at', 'starts_at', 'ends_at', 'activated_by', 'activated_at', 'payment_reference', 'notes', 'history_json', 'created_at', 'updated_at'],
        [id, oid(doc.userId), str(doc.planTier, 'trial'), str(doc.billingCycle, 'trial_15d'), toNum(doc.priceInr, 0), str(doc.status, 'trial'), toInt(doc.trialDays, 15), dt(doc.trialStartsAt, true), dt(doc.trialEndsAt, true), dt(doc.startsAt, true), dt(doc.endsAt, true), maybeOid(doc.activatedBy), dt(doc.activatedAt), str(doc.paymentReference), str(doc.notes), toJson(Array.isArray(doc.history) ? doc.history : []), createdAt, updatedAt]
      );
    case 'SubscriptionRequest':
      return upsertRow(conn, 'subscription_requests',
        ['id', 'user_id', 'requested_by', 'store_name', 'owner_name', 'owner_username', 'owner_email', 'owner_phone', 'plan_tier', 'billing_cycle', 'price_inr', 'duration_months', 'duration_days', 'payment_reference', 'note', 'status', 'reviewed_by', 'reviewed_at', 'rejection_reason', 'created_at', 'updated_at'],
        [id, oid(doc.userId), oid(doc.requestedBy), str(doc.storeName), str(doc.ownerName), str(doc.ownerUsername), str(doc.ownerEmail), str(doc.ownerPhone), str(doc.planTier, 'base'), str(doc.billingCycle, '3m'), toNum(doc.priceInr, 0), toInt(doc.durationMonths, 3), toInt(doc.durationDays, 90), str(doc.paymentReference), str(doc.note), str(doc.status, 'pending'), maybeOid(doc.reviewedBy), dt(doc.reviewedAt), str(doc.rejectionReason), createdAt, updatedAt]
      );
    case 'Product': {
      await upsertRow(conn, 'products',
        ['id', 'user_id', 'barcode', 'sku', 'name', 'product_type', 'photo_url', 'photo_urls_json', 'description', 'key_highlights_json', 'has_variants', 'options_json', 'excluded_variant_keys_json', 'tracking_type', 'default_warranty_months', 'warranty_starts_on', 'original_price', 'discount', 'discount_type', 'selling_price', 'cost_price', 'wholesale_price', 'stock', 'opening_stock', 'opening_stock_date', 'track_quantity', 'min_stock_alert', 'unit', 'gst_rate', 'is_tax_inclusive', 'tax_type', 'hsn_code', 'category', 'badge', 'manufacture_date', 'expiry_date', 'processing_time', 'weight', 'length', 'breadth', 'height', 'created_at', 'updated_at'],
        [id, oid(doc.userId), str(doc.barcode), str(doc.sku), str(doc.name), str(doc.productType, 'physical'), str(doc.photoUrl), toJson(Array.isArray(doc.photoUrls) ? doc.photoUrls : []), str(doc.description), toJson(Array.isArray(doc.keyHighlights) ? doc.keyHighlights : []), toTinyInt(doc.hasVariants, 0), toJson(Array.isArray(doc.options) ? doc.options : []), toJson(Array.isArray(doc.excludedVariantKeys) ? doc.excludedVariantKeys : []), str(doc.trackingType, 'none'), toInt(doc.defaultWarrantyMonths, 0), str(doc.warrantyStartsOn, 'sale_date'), toNum(doc.originalPrice, 0), toNum(doc.discount, 0), str(doc.discountType, 'flat'), toNum(doc.sellingPrice, 0), toNum(doc.costPrice, 0), toNum(doc.wholesalePrice, 0), toNum(doc.stock, 0), toNum(doc.openingStock, 0), dt(doc.openingStockDate), toTinyInt(doc.trackQuantity, 1), toNum(doc.minStockAlert, 10), str(doc.unit, 'pcs'), toNum(doc.gstRate, 0), toTinyInt(doc.isTaxInclusive, 1), str(doc.taxType, 'inclusive'), str(doc.hsnCode, '9999'), str(doc.category, 'General'), str(doc.badge), str(doc.manufactureDate), str(doc.expiryDate), toInt(doc.processingTime, 0), toNum(doc.weight, 0), toNum(doc.length, 0), toNum(doc.breadth, 0), toNum(doc.height, 0), createdAt, updatedAt]
      );
      const variants = (Array.isArray(doc.variants) ? doc.variants : []).map((v, i) => ({
        cols: ['id', 'product_id', 'variant_id', 'sort_order', 'title', 'options_json', 'option_key', 'barcode', 'sku', 'original_price', 'discount', 'discount_type', 'selling_price', 'stock', 'opening_stock', 'track_quantity', 'cost_price', 'warranty_months', 'is_active'],
        values: [newId(), id, str(v.id || `var_${i}`), i, str(v.title), toJson(v.options || {}), str(v.optionKey), str(v.barcode), str(v.sku), toNum(v.originalPrice, 0), toNum(v.discount, 0), str(v.discountType, 'percent'), toNum(v.sellingPrice, 0), toNum(v.stock, 0), toNum(v.openingStock, 0), toTinyInt(v.trackQuantity, 1), toNum(v.costPrice, 0), toInt(v.warrantyMonths, 0), toTinyInt(v.isActive, 1)]
      }));
      return replaceChildRows(conn, 'product_variants', 'product_id', id, variants);
    }
    case 'InventoryUnit': {
      await upsertRow(conn, 'inventory_units',
        ['id', 'user_id', 'product_id', 'product_name', 'variant_id', 'variant_title', 'tracking_type', 'serial_number', 'imei2', 'sr_no', 'unit_condition', 'battery_health', 'grade', 'seller_name', 'seller_phone', 'seller_id_proof_type', 'seller_id_proof_number', 'purchase_cost', 'repair_cost_total', 'total_cost', 'warranty_months', 'warranty_starts_on', 'warranty_start_date', 'warranty_end_date', 'status', 'purchase_id', 'purchase_number', 'purchase_date', 'supplier_id', 'supplier_name', 'sold_invoice_id', 'sold_invoice_number', 'sold_date', 'sold_price', 'customer_id', 'customer_name', 'purchase_return_id', 'purchase_return_number', 'sell_return_id', 'sell_return_number', 'notes', 'created_at', 'updated_at'],
        [id, oid(doc.userId), oid(doc.productId), str(doc.productName), str(doc.variantId), str(doc.variantTitle), str(doc.trackingType, 'serial'), str(doc.serialNumber), str(doc.imei2), str(doc.srNo), doc.condition === 'used' ? 'used' : 'new', doc.batteryHealth ?? null, str(doc.grade), str(doc.seller?.name), str(doc.seller?.phone), str(doc.seller?.idProofType), str(doc.seller?.idProofNumber), toNum(doc.purchaseCost, 0), toNum(doc.repairCostTotal, 0), toNum(doc.totalCost, 0), toInt(doc.warrantyMonths, 0), str(doc.warrantyStartsOn, 'sale_date'), dt(doc.warrantyStartDate), dt(doc.warrantyEndDate), str(doc.status, 'in_stock'), str(doc.purchaseId), str(doc.purchaseNumber), dt(doc.purchaseDate), str(doc.supplierId), str(doc.supplierName), str(doc.soldInvoiceId), str(doc.soldInvoiceNumber), dt(doc.soldDate), toNum(doc.soldPrice, 0), str(doc.customerId), str(doc.customerName), str(doc.purchaseReturnId), str(doc.purchaseReturnNumber), str(doc.sellReturnId), str(doc.sellReturnNumber), str(doc.notes), createdAt, updatedAt]
      );
      await replaceChildRows(conn, 'inventory_unit_costs', 'unit_id', id, (Array.isArray(doc.costs) ? doc.costs : []).map((c, i) => ({
        cols: ['id', 'unit_id', 'cost_id', 'category', 'title', 'amount', 'cost_date', 'payment_mode', 'note'],
        values: [newId(), id, str(c.id || `cost_${i}`), str(c.category, 'repair'), str(c.title), toNum(c.amount, 0), dt(c.date, true), str(c.paymentMode, 'Cash'), str(c.note)]
      })));
      return replaceChildRows(conn, 'inventory_unit_history', 'unit_id', id, (Array.isArray(doc.history) ? doc.history : []).map((h, i) => ({
        cols: ['id', 'unit_id', 'sort_order', 'event', 'ref_id', 'ref_number', 'event_date', 'note'],
        values: [newId(), id, i, str(h.event), str(h.refId), str(h.refNumber), dt(h.date, true), str(h.note)]
      })));
    }
    case 'Customer':
      return upsertRow(conn, 'customers',
        ['id', 'user_id', 'name', 'phone', 'email', 'gstin', 'pan', 'address', 'balance', 'credit_limit', 'last_transaction_date', 'created_at', 'updated_at'],
        [id, maybeOid(doc.userId), str(doc.name), str(doc.phone), str(doc.email), str(doc.gstin), str(doc.pan), str(doc.address), toNum(doc.balance, 0), toNum(doc.creditLimit, 0), dt(doc.lastTransactionDate || doc.createdAt, true), createdAt, updatedAt]
      );
    case 'KhataEntry':
      return upsertRow(conn, 'khata_entries',
        ['id', 'user_id', 'customer_id', 'entry_date', 'type', 'amount', 'reference_invoice', 'note', 'payment_mode', 'account_id', 'account_name', 'customer_name', 'created_at', 'updated_at'],
        [id, maybeOid(doc.userId), str(doc.customerId), dt(doc.date, true), doc.type === 'CREDIT' ? 'CREDIT' : 'DEBIT', toNum(doc.amount, 0), str(doc.referenceInvoice), str(doc.note), str(doc.paymentMode), str(doc.accountId), str(doc.accountName), str(doc.customerName), createdAt, updatedAt]
      );
    case 'Invoice': {
      await upsertRow(conn, 'invoices',
        ['id', 'user_id', 'invoice_number', 'source', 'print_format', 'recurring_id', 'invoice_date', 'due_date', 'customer_id', 'customer_name', 'customer_phone', 'customer_email', 'customer_gstin', 'customer_pan', 'customer_address', 'sub_total', 'tax_total', 'cgst', 'sgst', 'igst', 'discount_type', 'discount_value', 'discount', 'shipping_charges', 'shipping_details', 'shipping_address', 'shipping_status', 'delivered_to', 'payment_term', 'grand_total', 'payment_mode', 'paid_amount', 'due_amount', 'credit_limit_override', 'credit_limit_approved_by', 'returned_amount', 'return_status', 'status', 'last_reminder_at', 'reminder_count', 'reminder_status', 'reminder_logs_json', 'notes', 'created_at', 'updated_at'],
        [id, oid(doc.userId), str(doc.invoiceNumber), str(doc.source, 'pos'), str(doc.printFormat), str(doc.recurringId), dt(doc.date, true), dt(doc.dueDate), str(doc.customer?.id), str(doc.customer?.name), str(doc.customer?.phone), str(doc.customer?.email), str(doc.customer?.gstin), str(doc.customer?.pan), str(doc.customer?.address), toNum(doc.subTotal, 0), toNum(doc.taxTotal, 0), toNum(doc.cgst, 0), toNum(doc.sgst, 0), toNum(doc.igst, 0), str(doc.discountType, 'flat'), toNum(doc.discountValue, 0), toNum(doc.discount, 0), toNum(doc.shippingCharges, 0), str(doc.shippingDetails), str(doc.shippingAddress), str(doc.shippingStatus), str(doc.deliveredTo), str(doc.paymentTerm), toNum(doc.grandTotal, 0), str(doc.paymentMode, 'Cash'), toNum(doc.paidAmount, 0), toNum(doc.dueAmount, 0), toTinyInt(doc.creditLimitOverride, 0), str(doc.creditLimitApprovedBy), toNum(doc.returnedAmount, 0), str(doc.returnStatus), str(doc.status, 'COMPLETED'), dt(doc.lastReminderAt), toInt(doc.reminderCount, 0), str(doc.reminderStatus), toJson(Array.isArray(doc.reminderLogs) ? doc.reminderLogs : []), str(doc.notes), createdAt, updatedAt]
      );
      await replaceChildRows(conn, 'invoice_items', 'invoice_id', id, (Array.isArray(doc.items) ? doc.items : []).map((it, i) => ({
        cols: ['id', 'invoice_id', 'sort_order', 'product_id', 'variant_id', 'variant_title', 'name', 'category', 'item_code', 'hsn_code', 'unit', 'description', 'quantity', 'price', 'original_price', 'cost_price', 'gst_rate', 'is_tax_inclusive', 'tax_amount', 'discount', 'total', 'tracking_type', 'unit_ids_json', 'unit_snapshots_json'],
        values: [newId(), id, i, str(it.id), str(it.variantId), str(it.variantTitle), str(it.name), str(it.category), str(it.itemCode), str(it.hsnCode), str(it.unit), str(it.description), toNum(it.quantity, 1), toNum(it.price, 0), it.originalPrice ?? null, toNum(it.costPrice, 0), toNum(it.gstRate, 0), toTinyInt(it.isTaxInclusive, 0), toNum(it.taxAmount, 0), toNum(it.discount, 0), toNum(it.total, 0), str(it.trackingType, 'none'), toJson(Array.isArray(it.unitIds) ? it.unitIds : []), toJson(Array.isArray(it.unitSnapshots) ? it.unitSnapshots : [])]
      })));
      return replaceChildRows(conn, 'invoice_payments', 'invoice_id', id, (Array.isArray(doc.payments) ? doc.payments : []).map((p, i) => ({
        cols: ['id', 'invoice_id', 'sort_order', 'method', 'amount', 'account_id', 'account_name', 'payment_date', 'note', 'utr'],
        values: [newId(), id, i, str(p.method, 'Cash'), toNum(p.amount, 0), str(p.accountId), str(p.accountName), dt(p.date, true), str(p.note), str(p.utr)]
      })));
    }
    case 'SellReturn': {
      await upsertRow(conn, 'sell_returns',
        ['id', 'user_id', 'return_number', 'return_date', 'invoice_date', 'original_invoice_id', 'original_invoice_number', 'customer_id', 'customer_name', 'customer_phone', 'subtotal_gross', 'discount', 'sub_total', 'tax_total', 'cgst', 'sgst', 'igst', 'is_inter_state', 'grand_total', 'refund_mode', 'adjust_khata', 'reason', 'notes', 'created_at', 'updated_at'],
        [id, oid(doc.userId), str(doc.returnNumber), dt(doc.date, true), dt(doc.invoiceDate), str(doc.originalInvoiceId), str(doc.originalInvoiceNumber), str(doc.customer?.id), str(doc.customer?.name), str(doc.customer?.phone), toNum(doc.subtotalGross, 0), toNum(doc.discount, 0), toNum(doc.subTotal, 0), toNum(doc.taxTotal, 0), toNum(doc.cgst, 0), toNum(doc.sgst, 0), toNum(doc.igst, 0), toTinyInt(doc.isInterState, 0), toNum(doc.grandTotal, 0), str(doc.refundMode, 'Cash'), toTinyInt(doc.adjustKhata, 0), str(doc.reason), str(doc.notes), createdAt, updatedAt]
      );
      return replaceChildRows(conn, 'sell_return_items', 'sell_return_id', id, (Array.isArray(doc.items) ? doc.items : []).map((it, i) => ({
        cols: ['id', 'sell_return_id', 'sort_order', 'product_id', 'variant_id', 'variant_title', 'name', 'hsn_code', 'sold_qty', 'previous_return', 'quantity', 'price', 'discount', 'cost_price', 'gst_rate', 'is_tax_inclusive', 'tax_amount', 'total', 'unit_ids_json', 'unit_snapshots_json'],
        values: [newId(), id, i, str(it.id), str(it.variantId), str(it.variantTitle), str(it.name), str(it.hsnCode), toNum(it.soldQty, 0), toNum(it.previousReturn, 0), toNum(it.quantity, 1), toNum(it.price, 0), toNum(it.discount, 0), toNum(it.costPrice, 0), toNum(it.gstRate, 0), toTinyInt(it.isTaxInclusive, 0), toNum(it.taxAmount, 0), toNum(it.total, 0), toJson(Array.isArray(it.unitIds) ? it.unitIds : []), toJson(Array.isArray(it.unitSnapshots) ? it.unitSnapshots : [])]
      })));
    }
    case 'BankSettlement':
      return upsertRow(conn, 'bank_settlements',
        ['id', 'user_id', 'batch_id', 'source', 'txn_date', 'utr', 'description', 'payer_name', 'payer_phone', 'upi_id', 'amount', 'status', 'matched_invoice_id', 'matched_invoice_number', 'match_confidence', 'match_reasons_json', 'candidates_json', 'reconciled_at', 'created_at', 'updated_at'],
        [id, oid(doc.userId), str(doc.batchId), str(doc.source, 'csv'), dt(doc.txnDate, true), str(doc.utr), str(doc.description), str(doc.payerName), str(doc.payerPhone), str(doc.upiId), toNum(doc.amount, 0), str(doc.status, 'UNMATCHED'), str(doc.matchedInvoiceId), str(doc.matchedInvoiceNumber), toNum(doc.matchConfidence, 0), toJson(Array.isArray(doc.matchReasons) ? doc.matchReasons : []), toJson(Array.isArray(doc.candidates) ? doc.candidates : []), dt(doc.reconciledAt), createdAt, updatedAt]
      );
    case 'RecurringInvoice': {
      await upsertRow(conn, 'recurring_invoices',
        ['id', 'user_id', 'template_name', 'customer_id', 'customer_name', 'customer_phone', 'customer_email', 'customer_gstin', 'customer_address', 'sub_total', 'tax_total', 'cgst', 'sgst', 'igst', 'is_inter_state', 'discount_type', 'discount_value', 'discount', 'shipping_charges', 'grand_total', 'payment_term', 'default_payment_mode', 'auto_mark_paid', 'frequency', 'interval_count', 'start_date', 'next_run_date', 'end_date', 'max_occurrences', 'generated_count', 'last_run_at', 'last_invoice_id', 'last_invoice_number', 'status', 'auto_send_reminder', 'notes', 'created_at', 'updated_at'],
        [id, oid(doc.userId), str(doc.templateName), str(doc.customer?.id), str(doc.customer?.name), str(doc.customer?.phone), str(doc.customer?.email), str(doc.customer?.gstin), str(doc.customer?.address), toNum(doc.subTotal, 0), toNum(doc.taxTotal, 0), toNum(doc.cgst, 0), toNum(doc.sgst, 0), toNum(doc.igst, 0), toTinyInt(doc.isInterState, 0), str(doc.discountType, 'flat'), toNum(doc.discountValue, 0), toNum(doc.discount, 0), toNum(doc.shippingCharges, 0), toNum(doc.grandTotal, 0), str(doc.paymentTerm, 'Net 15 Days'), str(doc.defaultPaymentMode, 'Udhaar'), toTinyInt(doc.autoMarkPaid, 0), str(doc.frequency, 'monthly'), toInt(doc.intervalCount, 1), dt(doc.startDate, true), dt(doc.nextRunDate, true), dt(doc.endDate), doc.maxOccurrences ?? null, toInt(doc.generatedCount, 0), dt(doc.lastRunAt), str(doc.lastInvoiceId), str(doc.lastInvoiceNumber), str(doc.status, 'ACTIVE'), toTinyInt(doc.autoSendReminder, 1), str(doc.notes), createdAt, updatedAt]
      );
      return replaceChildRows(conn, 'recurring_invoice_items', 'recurring_invoice_id', id, (Array.isArray(doc.items) ? doc.items : []).map((it, i) => ({
        cols: ['id', 'recurring_invoice_id', 'sort_order', 'product_id', 'variant_id', 'variant_title', 'name', 'hsn_code', 'quantity', 'price', 'original_price', 'cost_price', 'gst_rate', 'is_tax_inclusive', 'tax_amount', 'discount', 'total'],
        values: [newId(), id, i, str(it.id), str(it.variantId), str(it.variantTitle), str(it.name), str(it.hsnCode), toNum(it.quantity, 1), toNum(it.price, 0), it.originalPrice ?? null, toNum(it.costPrice, 0), toNum(it.gstRate, 0), toTinyInt(it.isTaxInclusive, 0), toNum(it.taxAmount, 0), toNum(it.discount, 0), toNum(it.total, 0)]
      })));
    }
    case 'Supplier':
      return upsertRow(conn, 'suppliers',
        ['id', 'user_id', 'name', 'company_name', 'contact_person', 'phone', 'alt_phone', 'email', 'gstin', 'pan', 'address', 'city', 'state', 'pincode', 'payment_terms', 'credit_limit', 'bank_name', 'account_number', 'ifsc_code', 'upi_id', 'status', 'notes', 'opening_balance', 'balance', 'last_transaction_date', 'created_at', 'updated_at'],
        [id, oid(doc.userId), str(doc.name), str(doc.companyName), str(doc.contactPerson), str(doc.phone), str(doc.altPhone), str(doc.email), str(doc.gstin), str(doc.pan), str(doc.address), str(doc.city), str(doc.state), str(doc.pincode), str(doc.paymentTerms, 'Due on Receipt'), toNum(doc.creditLimit, 0), str(doc.bankName), str(doc.accountNumber), str(doc.ifscCode), str(doc.upiId), str(doc.status, 'ACTIVE'), str(doc.notes), toNum(doc.openingBalance, 0), toNum(doc.balance, 0), dt(doc.lastTransactionDate, true), createdAt, updatedAt]
      );
    case 'SupplierLedgerEntry':
      return upsertRow(conn, 'supplier_ledger_entries',
        ['id', 'user_id', 'supplier_id', 'entry_date', 'type', 'entry_kind', 'amount', 'reference_number', 'purchase_id', 'payment_method', 'account_id', 'account_name', 'utr', 'note', 'created_at', 'updated_at'],
        [id, oid(doc.userId), str(doc.supplierId), dt(doc.date, true), doc.type === 'DEBIT' ? 'DEBIT' : 'CREDIT', str(doc.entryKind, 'ADJUSTMENT'), toNum(doc.amount, 0), str(doc.referenceNumber), str(doc.purchaseId), str(doc.paymentMethod), str(doc.accountId), str(doc.accountName), str(doc.utr), str(doc.note), createdAt, updatedAt]
      );
    case 'Purchase': {
      await upsertRow(conn, 'purchases',
        ['id', 'user_id', 'purchase_number', 'supplier_invoice_number', 'purchase_date', 'due_date', 'supplier_id', 'supplier_name', 'supplier_phone', 'supplier_email', 'supplier_gstin', 'supplier_address', 'sub_total', 'tax_total', 'cgst', 'sgst', 'igst', 'is_inter_state', 'discount_type', 'discount_value', 'discount', 'shipping_charges', 'shipping_details', 'payment_term', 'grand_total', 'payment_mode', 'payment_account_id', 'payment_account_name', 'paid_amount', 'due_amount', 'returned_credit_applied', 'returned_amount', 'return_status', 'update_product_cost', 'status', 'notes', 'created_at', 'updated_at'],
        [id, oid(doc.userId), str(doc.purchaseNumber), str(doc.supplierInvoiceNumber), dt(doc.date, true), dt(doc.dueDate), str(doc.supplier?.id, 'walk-in'), str(doc.supplier?.name, 'Walk-in Supplier'), str(doc.supplier?.phone), str(doc.supplier?.email), str(doc.supplier?.gstin), str(doc.supplier?.address), toNum(doc.subTotal, 0), toNum(doc.taxTotal, 0), toNum(doc.cgst, 0), toNum(doc.sgst, 0), toNum(doc.igst, 0), toTinyInt(doc.isInterState, 0), str(doc.discountType, 'flat'), toNum(doc.discountValue, 0), toNum(doc.discount, 0), toNum(doc.shippingCharges, 0), str(doc.shippingDetails), str(doc.paymentTerm, 'Due on Receipt'), toNum(doc.grandTotal, 0), str(doc.paymentMode, 'Cash'), str(doc.paymentAccountId), str(doc.paymentAccountName), toNum(doc.paidAmount, 0), toNum(doc.dueAmount, 0), toNum(doc.returnedCreditApplied, 0), toNum(doc.returnedAmount, 0), str(doc.returnStatus), toTinyInt(doc.updateProductCost, 1), str(doc.status, 'COMPLETED'), str(doc.notes), createdAt, updatedAt]
      );
      await replaceChildRows(conn, 'purchase_items', 'purchase_id', id, (Array.isArray(doc.items) ? doc.items : []).map((it, i) => ({
        cols: ['id', 'purchase_id', 'sort_order', 'product_id', 'variant_id', 'variant_title', 'name', 'hsn_code', 'sku', 'barcode', 'unit', 'quantity', 'price', 'mrp', 'selling_price', 'discount', 'gst_rate', 'is_tax_inclusive', 'tax_amount', 'total', 'batch_number', 'expiry_date', 'tracking_type', 'item_condition', 'warranty_months', 'units_json', 'update_cost_price', 'update_selling_price'],
        values: [newId(), id, i, str(it.id), str(it.variantId), str(it.variantTitle), str(it.name), str(it.hsnCode), str(it.sku), str(it.barcode), str(it.unit, 'pcs'), toNum(it.quantity, 1), toNum(it.price, 0), toNum(it.mrp, 0), toNum(it.sellingPrice, 0), toNum(it.discount, 0), toNum(it.gstRate, 0), toTinyInt(it.isTaxInclusive, 0), toNum(it.taxAmount, 0), toNum(it.total, 0), str(it.batchNumber), str(it.expiryDate), str(it.trackingType, 'none'), it.condition === 'used' ? 'used' : 'new', toInt(it.warrantyMonths, 0), toJson(Array.isArray(it.units) ? it.units : []), toTinyInt(it.updateCostPrice, 1), toTinyInt(it.updateSellingPrice, 0)]
      })));
      return replaceChildRows(conn, 'purchase_embedded_payments', 'purchase_id', id, (Array.isArray(doc.payments) ? doc.payments : []).map((p, i) => ({
        cols: ['id', 'purchase_id', 'sort_order', 'payment_id', 'payment_number', 'method', 'account_id', 'account_name', 'amount', 'payment_date', 'note', 'utr'],
        values: [newId(), id, i, str(p.paymentId), str(p.paymentNumber), str(p.method, 'Cash'), str(p.accountId), str(p.accountName), toNum(p.amount, 0), dt(p.date, true), str(p.note), str(p.utr)]
      })));
    }
    case 'PurchasePayment': {
      await upsertRow(conn, 'purchase_payments',
        ['id', 'user_id', 'payment_number', 'payment_date', 'supplier_id', 'supplier_name', 'supplier_phone', 'purchase_id', 'purchase_number', 'amount', 'method', 'account_id', 'account_name', 'utr', 'reference', 'note', 'source', 'created_at', 'updated_at'],
        [id, oid(doc.userId), str(doc.paymentNumber), dt(doc.date, true), str(doc.supplierId, 'walk-in'), str(doc.supplierName, 'Walk-in Supplier'), str(doc.supplierPhone), str(doc.purchaseId), str(doc.purchaseNumber), toNum(doc.amount, 0), str(doc.method, 'Cash'), str(doc.accountId), str(doc.accountName), str(doc.utr), str(doc.reference), str(doc.note), str(doc.source, 'payment'), createdAt, updatedAt]
      );
      return replaceChildRows(conn, 'purchase_payment_allocations', 'purchase_payment_id', id, (Array.isArray(doc.allocations) ? doc.allocations : []).map((a, i) => ({
        cols: ['id', 'purchase_payment_id', 'sort_order', 'purchase_id', 'purchase_number', 'amount'],
        values: [newId(), id, i, str(a.purchaseId), str(a.purchaseNumber), toNum(a.amount, 0)]
      })));
    }
    case 'PurchaseReturn': {
      await upsertRow(conn, 'purchase_returns',
        ['id', 'user_id', 'return_number', 'return_date', 'purchase_date', 'original_purchase_id', 'original_purchase_number', 'supplier_invoice_number', 'supplier_id', 'supplier_name', 'supplier_phone', 'supplier_gstin', 'supplier_address', 'subtotal_gross', 'discount', 'sub_total', 'tax_total', 'cgst', 'sgst', 'igst', 'is_inter_state', 'grand_total', 'refund_mode', 'adjust_ledger', 'applied_to_purchase_due', 'reason', 'notes', 'created_at', 'updated_at'],
        [id, oid(doc.userId), str(doc.returnNumber), dt(doc.date, true), dt(doc.purchaseDate), str(doc.originalPurchaseId), str(doc.originalPurchaseNumber), str(doc.supplierInvoiceNumber), str(doc.supplier?.id, 'walk-in'), str(doc.supplier?.name, 'Walk-in Supplier'), str(doc.supplier?.phone), str(doc.supplier?.gstin), str(doc.supplier?.address), toNum(doc.subtotalGross, 0), toNum(doc.discount, 0), toNum(doc.subTotal, 0), toNum(doc.taxTotal, 0), toNum(doc.cgst, 0), toNum(doc.sgst, 0), toNum(doc.igst, 0), toTinyInt(doc.isInterState, 0), toNum(doc.grandTotal, 0), str(doc.refundMode, 'Adjust Payable'), toTinyInt(doc.adjustLedger, 1), toNum(doc.appliedToPurchaseDue, 0), str(doc.reason), str(doc.notes), createdAt, updatedAt]
      );
      return replaceChildRows(conn, 'purchase_return_items', 'purchase_return_id', id, (Array.isArray(doc.items) ? doc.items : []).map((it, i) => ({
        cols: ['id', 'purchase_return_id', 'sort_order', 'product_id', 'variant_id', 'variant_title', 'name', 'hsn_code', 'purchased_qty', 'previous_return', 'quantity', 'price', 'discount', 'gst_rate', 'is_tax_inclusive', 'tax_amount', 'total', 'unit_ids_json', 'unit_snapshots_json'],
        values: [newId(), id, i, str(it.id), str(it.variantId), str(it.variantTitle), str(it.name), str(it.hsnCode), toNum(it.purchasedQty, 0), toNum(it.previousReturn, 0), toNum(it.quantity, 1), toNum(it.price, 0), toNum(it.discount, 0), toNum(it.gstRate, 0), toTinyInt(it.isTaxInclusive, 0), toNum(it.taxAmount, 0), toNum(it.total, 0), toJson(Array.isArray(it.unitIds) ? it.unitIds : []), toJson(Array.isArray(it.unitSnapshots) ? it.unitSnapshots : [])]
      })));
    }
    case 'Attachment':
      return upsertRow(conn, 'attachments',
        ['id', 'user_id', 'parent_type', 'parent_id', 'kind', 'name', 'file_name', 'mime_type', 'data_url', 's3_key', 'storage_provider', 'size', 'created_at', 'updated_at'],
        [id, oid(doc.userId), doc.parentType === 'EXPENSE' ? 'EXPENSE' : 'PURCHASE', str(doc.parentId), str(doc.kind, 'BILL'), str(doc.name), str(doc.fileName), str(doc.mimeType), str(doc.dataUrl), str(doc.s3Key), doc.storageProvider === 's3' ? 's3' : 'inline', toInt(doc.size, 0), createdAt, updatedAt]
      );
    case 'ExpenseCategory':
      return upsertRow(conn, 'expense_categories',
        ['id', 'user_id', 'name', 'color', 'icon', 'description', 'monthly_budget', 'is_tax_deductible', 'status', 'is_default', 'created_at', 'updated_at'],
        [id, oid(doc.userId), str(doc.name), str(doc.color, '#4f46e5'), str(doc.icon, 'Receipt'), str(doc.description), toNum(doc.monthlyBudget, 0), toTinyInt(doc.isTaxDeductible, 1), doc.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE', toTinyInt(doc.isDefault, 0), createdAt, updatedAt]
      );
    case 'Expense':
      return upsertRow(conn, 'expenses',
        ['id', 'user_id', 'expense_number', 'title', 'category_id', 'category_name', 'vendor_name', 'supplier_id', 'expense_date', 'amount', 'base_amount', 'gst_rate', 'gst_amount', 'is_tax_inclusive', 'total_amount', 'payment_mode', 'account_id', 'account_name', 'payment_status', 'paid_amount', 'due_amount', 'reference_number', 'receipt_url', 'is_recurring_generated', 'recurring_expense_id', 'tags_json', 'notes', 'created_by_name', 'created_at', 'updated_at'],
        [id, oid(doc.userId), str(doc.expenseNumber), str(doc.title), str(doc.categoryId), str(doc.categoryName, 'General'), str(doc.vendorName), str(doc.supplierId), dt(doc.date, true), toNum(doc.amount, 0), toNum(doc.baseAmount, 0), toNum(doc.gstRate, 0), toNum(doc.gstAmount, 0), toTinyInt(doc.isTaxInclusive, 0), toNum(doc.totalAmount, 0), str(doc.paymentMode, 'Cash'), str(doc.accountId), str(doc.accountName), str(doc.paymentStatus, 'PAID'), toNum(doc.paidAmount, 0), toNum(doc.dueAmount, 0), str(doc.referenceNumber), str(doc.receiptUrl), toTinyInt(doc.isRecurringGenerated, 0), str(doc.recurringExpenseId), toJson(Array.isArray(doc.tags) ? doc.tags : []), str(doc.notes), str(doc.createdByName), createdAt, updatedAt]
      );
    case 'RecurringExpense':
      return upsertRow(conn, 'recurring_expenses',
        ['id', 'user_id', 'template_name', 'title', 'category_id', 'category_name', 'vendor_name', 'supplier_id', 'amount', 'base_amount', 'gst_rate', 'gst_amount', 'is_tax_inclusive', 'total_amount', 'payment_mode', 'auto_mark_paid', 'frequency', 'interval_count', 'start_date', 'next_run_date', 'end_date', 'max_occurrences', 'generated_count', 'last_run_at', 'last_expense_id', 'last_expense_number', 'status', 'notes', 'created_at', 'updated_at'],
        [id, oid(doc.userId), str(doc.templateName), str(doc.title), str(doc.categoryId), str(doc.categoryName, 'General'), str(doc.vendorName), str(doc.supplierId), toNum(doc.amount, 0), toNum(doc.baseAmount, 0), toNum(doc.gstRate, 0), toNum(doc.gstAmount, 0), toTinyInt(doc.isTaxInclusive, 0), toNum(doc.totalAmount, 0), str(doc.paymentMode, 'Bank Transfer'), toTinyInt(doc.autoMarkPaid, 1), str(doc.frequency, 'monthly'), toInt(doc.intervalCount, 1), dt(doc.startDate, true), dt(doc.nextRunDate, true), dt(doc.endDate), doc.maxOccurrences ?? null, toInt(doc.generatedCount, 0), dt(doc.lastRunAt), str(doc.lastExpenseId), str(doc.lastExpenseNumber), str(doc.status, 'ACTIVE'), str(doc.notes), createdAt, updatedAt]
      );
    case 'FinancialAccount':
      return upsertRow(conn, 'financial_accounts',
        ['id', 'user_id', 'account_type', 'name', 'bank_name', 'account_number', 'ifsc_code', 'branch_name', 'bank_account_type', 'upi_id', 'upi_provider', 'linked_bank_account_id', 'opening_balance', 'current_balance', 'is_default', 'status', 'notes', 'created_at', 'updated_at'],
        [id, oid(doc.userId), str(doc.accountType, 'BANK'), str(doc.name), str(doc.bankName), str(doc.accountNumber), str(doc.ifscCode), str(doc.branchName), str(doc.bankAccountType), str(doc.upiId), str(doc.upiProvider), str(doc.linkedBankAccountId), toNum(doc.openingBalance, 0), toNum(doc.currentBalance, 0), toTinyInt(doc.isDefault, 0), str(doc.status, 'ACTIVE'), str(doc.notes), createdAt, updatedAt]
      );
    case 'CashBankTransaction':
      return upsertRow(conn, 'cash_bank_transactions',
        ['id', 'user_id', 'entry_number', 'txn_type', 'direction', 'txn_date', 'amount', 'account_id', 'account_name', 'target_account_id', 'target_account_name', 'payment_mode', 'party_name', 'category', 'reference_number', 'notes', 'created_by_name', 'created_at', 'updated_at'],
        [id, oid(doc.userId), str(doc.entryNumber), str(doc.txnType, 'CASH_IN'), str(doc.direction, 'IN'), dt(doc.date, true), toNum(doc.amount, 0), str(doc.accountId), str(doc.accountName), str(doc.targetAccountId), str(doc.targetAccountName), str(doc.paymentMode, 'Cash'), str(doc.partyName), str(doc.category), str(doc.referenceNumber), str(doc.notes), str(doc.createdByName), createdAt, updatedAt]
      );
    case 'DailyClosing':
      return upsertRow(conn, 'daily_closings',
        ['id', 'user_id', 'date_key', 'opening_cash', 'cash_in_total', 'cash_out_total', 'expected_closing_cash', 'counted_cash', 'cash_variance', 'denominations_json', 'opening_bank_total', 'bank_in_total', 'bank_out_total', 'closing_bank_total', 'opening_upi_total', 'upi_in_total', 'upi_out_total', 'closing_upi_total', 'total_closing_liquidity', 'status', 'notes', 'closed_by_name', 'closed_at', 'created_at', 'updated_at'],
        [id, oid(doc.userId), str(doc.dateKey), toNum(doc.openingCash, 0), toNum(doc.cashInTotal, 0), toNum(doc.cashOutTotal, 0), toNum(doc.expectedClosingCash, 0), toNum(doc.countedCash, 0), toNum(doc.cashVariance, 0), toJson(doc.denominations || {}), toNum(doc.openingBankTotal, 0), toNum(doc.bankInTotal, 0), toNum(doc.bankOutTotal, 0), toNum(doc.closingBankTotal, 0), toNum(doc.openingUpiTotal, 0), toNum(doc.upiInTotal, 0), toNum(doc.upiOutTotal, 0), toNum(doc.closingUpiTotal, 0), toNum(doc.totalClosingLiquidity, 0), str(doc.status, 'CLOSED'), str(doc.notes), str(doc.closedByName), dt(doc.closedAt, true), createdAt, updatedAt]
      );
    case 'LedgerAccount':
      return upsertRow(conn, 'ledger_accounts',
        ['id', 'user_id', 'code', 'name', 'account_type', 'sub_group', 'normal_balance', 'opening_balance', 'description', 'is_system', 'status', 'created_at', 'updated_at'],
        [id, oid(doc.userId), str(doc.code), str(doc.name), str(doc.accountType, 'ASSET'), str(doc.subGroup, 'General'), str(doc.normalBalance, 'DEBIT'), toNum(doc.openingBalance, 0), str(doc.description), toTinyInt(doc.isSystem, 0), str(doc.status, 'ACTIVE'), createdAt, updatedAt]
      );
    case 'JournalEntry': {
      await upsertRow(conn, 'journal_entries',
        ['id', 'user_id', 'entry_number', 'entry_date', 'narration', 'reference_number', 'total_debit', 'total_credit', 'status', 'created_by_name', 'created_at', 'updated_at'],
        [id, oid(doc.userId), str(doc.entryNumber), dt(doc.date, true), str(doc.narration), str(doc.referenceNumber), toNum(doc.totalDebit, 0), toNum(doc.totalCredit, 0), doc.status === 'VOID' ? 'VOID' : 'POSTED', str(doc.createdByName), createdAt, updatedAt]
      );
      return replaceChildRows(conn, 'journal_entry_lines', 'journal_entry_id', id, (Array.isArray(doc.lines) ? doc.lines : []).map((l, i) => ({
        cols: ['id', 'journal_entry_id', 'sort_order', 'account_id', 'account_code', 'account_name', 'account_type', 'debit', 'credit', 'description'],
        values: [newId(), id, i, str(l.accountId), str(l.accountCode), str(l.accountName), str(l.accountType, 'EXPENSE'), toNum(l.debit, 0), toNum(l.credit, 0), str(l.description)]
      })));
    }
    case 'AccountNote':
      return upsertRow(conn, 'account_notes',
        ['id', 'user_id', 'note_number', 'note_type', 'party_type', 'party_id', 'party_name', 'note_date', 'reference_doc_number', 'sub_total', 'gst_rate', 'tax_amount', 'total_amount', 'is_tax_inclusive', 'reason', 'notes', 'adjust_party_ledger', 'status', 'created_by_name', 'created_at', 'updated_at'],
        [id, oid(doc.userId), str(doc.noteNumber), str(doc.noteType, 'CREDIT_NOTE'), str(doc.partyType, 'CUSTOMER'), str(doc.partyId), str(doc.partyName), dt(doc.date, true), str(doc.referenceDocNumber), toNum(doc.subTotal, 0), toNum(doc.gstRate, 0), toNum(doc.taxAmount, 0), toNum(doc.totalAmount, 0), toTinyInt(doc.isTaxInclusive, 0), str(doc.reason), str(doc.notes), toTinyInt(doc.adjustPartyLedger, 1), str(doc.status, 'ACTIVE'), str(doc.createdByName), createdAt, updatedAt]
      );
    case 'RojgarWorker':
      return upsertRow(conn, 'rojgar_workers',
        ['id', 'user_id', 'employee_code', 'name', 'phone', 'role_title', 'department', 'gender', 'blood_group', 'birth_date', 'anniversary_date', 'address', 'photo_url', 'is_consultant', 'wage_type', 'wage_rate', 'monthly_working_days', 'salary_payment_mode', 'salary_account_id', 'salary_account_name', 'shift_name', 'shift_in_time', 'shift_out_time', 'no_attendance_check', 'allowed_late_minutes', 'allowed_early_minutes', 'pan_no', 'aadhaar_no', 'uan_no', 'pf_no', 'esic_no', 'pf_joining_date', 'bank_name', 'bank_account_holder', 'bank_account_number', 'bank_ifsc', 'bank_branch', 'pt_enabled', 'pt_amount', 'pf_enabled', 'pf_percent', 'pf_wage_ceiling', 'tds_enabled', 'tds_percent', 'esic_enabled', 'esic_percent', 'esic_wage_ceiling', 'loan_enabled', 'loan_installment', 'joining_date', 'opening_balance', 'balance', 'status', 'notes', 'last_transaction_date', 'created_at', 'updated_at'],
        [id, oid(doc.userId), nullableStr(str(doc.employeeCode)), str(doc.name), str(doc.phone), str(doc.roleTitle, 'Helper'), str(doc.department), str(doc.gender), str(doc.bloodGroup), dt(doc.birthDate), dt(doc.anniversaryDate), str(doc.address), str(doc.photoUrl), toTinyInt(doc.isConsultant, 0), str(doc.wageType, 'DAILY'), toNum(doc.wageRate, 0), toInt(doc.monthlyWorkingDays, 30), str(doc.salaryPaymentMode, 'Cash'), str(doc.salaryAccountId), str(doc.salaryAccountName), str(doc.shiftName, 'General'), str(doc.shiftInTime, '09:00'), str(doc.shiftOutTime, '18:00'), toTinyInt(doc.noAttendanceCheck, 0), toInt(doc.allowedLateMinutes, 0), toInt(doc.allowedEarlyMinutes, 0), str(doc.panNo), str(doc.aadhaarNo), str(doc.uanNo), str(doc.pfNo), str(doc.esicNo), dt(doc.pfJoiningDate), str(doc.bankName), str(doc.bankAccountHolder), str(doc.bankAccountNumber), str(doc.bankIfsc), str(doc.bankBranch), toTinyInt(doc.ptEnabled, 0), toNum(doc.ptAmount, 200), toTinyInt(doc.pfEnabled, 0), toNum(doc.pfPercent, 12), toNum(doc.pfWageCeiling, 15000), toTinyInt(doc.tdsEnabled, 0), toNum(doc.tdsPercent, 0), toTinyInt(doc.esicEnabled, 0), toNum(doc.esicPercent, 0.75), toNum(doc.esicWageCeiling, 21000), toTinyInt(doc.loanEnabled, 0), toNum(doc.loanInstallment, 0), dt(doc.joiningDate, true), toNum(doc.openingBalance, 0), toNum(doc.balance, 0), str(doc.status, 'ACTIVE'), str(doc.notes), dt(doc.lastTransactionDate, true), createdAt, updatedAt]
      );
    case 'RojgarEntry':
      return upsertRow(conn, 'rojgar_entries',
        ['id', 'user_id', 'worker_id', 'worker_name', 'entry_number', 'entry_date', 'date_key', 'entry_kind', 'type', 'attendance_status', 'base_wage', 'in_time', 'out_time', 'worked_hours', 'overtime_hours', 'overtime_amount', 'amount', 'payment_mode', 'account_id', 'account_name', 'reference_number', 'sync_to_books', 'linked_expense_id', 'linked_expense_number', 'note', 'created_by_name', 'created_at', 'updated_at'],
        [id, oid(doc.userId), str(doc.workerId), str(doc.workerName), str(doc.entryNumber), dt(doc.date, true), str(doc.dateKey), str(doc.entryKind, 'ATTENDANCE'), doc.type === 'DEBIT' ? 'DEBIT' : 'CREDIT', str(doc.attendanceStatus), toNum(doc.baseWage, 0), str(doc.inTime), str(doc.outTime), toNum(doc.workedHours, 0), toNum(doc.overtimeHours, 0), toNum(doc.overtimeAmount, 0), toNum(doc.amount, 0), str(doc.paymentMode), str(doc.accountId), str(doc.accountName), str(doc.referenceNumber), toTinyInt(doc.syncToBooks, 0), str(doc.linkedExpenseId), str(doc.linkedExpenseNumber), str(doc.note), str(doc.createdByName), createdAt, updatedAt]
      );
    case 'RojgarWorkerDocument':
      return upsertRow(conn, 'rojgar_worker_documents',
        ['id', 'user_id', 'worker_id', 'kind', 'name', 'file_name', 'mime_type', 'data_url', 's3_key', 'storage_provider', 'size', 'created_at', 'updated_at'],
        [id, oid(doc.userId), str(doc.workerId), str(doc.kind, 'OTHER'), str(doc.name), str(doc.fileName), str(doc.mimeType), str(doc.dataUrl), str(doc.s3Key), doc.storageProvider === 's3' ? 's3' : 'inline', toInt(doc.size, 0), createdAt, updatedAt]
      );
    default:
      throw new Error(`Unhandled migration model: ${name}`);
  }
}

async function run() {
  loadLocalEnvIfPresent();
  const apply = process.argv.includes('--apply') && !process.argv.includes('--dry-run');
  const verifyOnly = process.argv.includes('--verify');

  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error('Set MONGODB_URI in environment before running mongoToMysql.');
  }

  await mongoose.connect(mongoUri, { serverSelectionTimeoutMS: 5000 });
  let mysqlConn = null;

  try {
    if (apply || verifyOnly) {
      const cfg = resolveMysqlConfig();
      if (!cfg.host || !cfg.database) {
        throw new Error('Set MYSQL_URL or MYSQL_HOST + MYSQL_DATABASE before running --apply/--verify.');
      }
      mysqlConn = await mysql.createConnection({ ...cfg, multipleStatements: false });
    }

    let totalDocs = 0;
    let mismatches = 0;
    console.log(`[mongoToMysql] Mode: ${verifyOnly ? 'VERIFY' : apply ? 'APPLY (read-only Mongo)' : 'DRY RUN'}`);

    for (const spec of MODEL_SPECS) {
      const mod = await import(spec.file);
      const Model = mod.default;
      const mongoCount = await Model.countDocuments();
      totalDocs += mongoCount;

      if (verifyOnly) {
        const [rows] = await mysqlConn.query(`SELECT COUNT(*) AS cnt FROM ${spec.table}`);
        const mysqlCount = Number(rows[0]?.cnt || 0);
        const ok = mongoCount === mysqlCount;
        if (!ok) mismatches++;
        console.log(`  [${ok ? 'OK' : 'DIFF'}] ${spec.name} -> ${spec.table}: mongo=${mongoCount}, mysql=${mysqlCount}`);
        continue;
      }

      if (!apply) {
        const extra = spec.childTable ? ` (+ ${spec.childTable})` : '';
        console.log(`  - ${spec.name} -> ${spec.table}${extra}: ${mongoCount} docs`);
        continue;
      }

      const cursor = Model.find({}).lean().cursor();
      let copied = 0;
      await mysqlConn.beginTransaction();
      try {
        for await (const doc of cursor) {
          await copyDoc(mysqlConn, spec.name, doc);
          copied++;
        }
        await mysqlConn.commit();
      } catch (err) {
        await mysqlConn.rollback();
        throw new Error(`${spec.name} failed at row ${copied}: ${err.message}`);
      }
      const [rows] = await mysqlConn.query(`SELECT COUNT(*) AS cnt FROM ${spec.table}`);
      const mysqlCount = Number(rows[0]?.cnt || 0);
      const ok = mongoCount === mysqlCount;
      if (!ok) mismatches++;
      console.log(`  [${ok ? 'OK' : 'DIFF'}] ${spec.name} -> ${spec.table}: copied=${copied}, mongo=${mongoCount}, mysql=${mysqlCount}`);
    }

    console.log(`[mongoToMysql] Total Mongo documents inspected: ${totalDocs}`);
    if ((apply || verifyOnly) && mismatches > 0) {
      console.error(`[mongoToMysql] Found ${mismatches} row-count mismatch(es).`);
      process.exitCode = 1;
    }
  } finally {
    if (mysqlConn) await mysqlConn.end().catch(() => {});
    await mongoose.disconnect().catch(() => {});
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectRun) {
  run().catch((err) => {
    console.error('[mongoToMysql] Failed:', err?.message || err);
    process.exitCode = 1;
  });
}
