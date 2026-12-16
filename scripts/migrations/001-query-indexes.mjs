/**
 * Query-performance indexes for frequent / slow MongoDB queries.
 *
 * These indexes are additive. Existing indexes stay untouched.
 * Run with:
 *   node scripts/run-migrations.mjs            (dry run)
 *   node scripts/run-migrations.mjs --apply    (create indexes)
 *   node scripts/run-migrations.mjs --apply --down (remove these indexes)
 */

export const id = '001-query-indexes';

export const indexes = [
  {
    collection: 'khataentries',
    name: 'idx_khata_customer_date',
    key: { customerId: 1, date: -1 },
    reason:
      'Customer passbook/khata routes filter by customerId and sort by date desc. Existing userId index cannot serve customerId or the sort, especially with legacy rows matched through scopeKhataFilter.'
  },
  {
    collection: 'khataentries',
    name: 'idx_khata_user_type_date_created',
    key: { userId: 1, type: 1, date: -1, createdAt: -1 },
    reason:
      '/api/khata-entries filters store + type CREDIT and sorts date/createdAt desc. Equality columns come first, then sort columns.'
  },
  {
    collection: 'khataentries',
    name: 'idx_khata_reference_invoice_customer',
    key: { referenceInvoice: 1, customerId: 1 },
    options: { partialFilterExpression: { referenceInvoice: { $gt: '' } } },
    reason:
      'Invoice edit/delete and sell-return delete remove linked khata entries by referenceInvoice + customerId. Partial filter excludes normal khata entries with an empty reference, keeping the index small and writes cheap.'
  },
  {
    collection: 'invoices',
    name: 'idx_invoice_open_user_date',
    key: { userId: 1, date: 1 },
    options: { partialFilterExpression: { dueAmount: { $gt: 0.01 } } },
    reason:
      'Auto-reminders and bank-settlement import/rescore load open invoices for a store sorted by date. Existing userId+date index scans all invoices; this partial index holds only unpaid invoices and orders by userId then date.'
  },
  {
    collection: 'banksettlements',
    name: 'idx_banksettlement_user_txndate',
    key: { userId: 1, txnDate: -1, createdAt: -1 },
    reason:
      'Reconciliation list loads a store settlements sorted by txnDate/createdAt desc. Existing userId+utr cannot provide the order.'
  },
  {
    collection: 'banksettlements',
    name: 'idx_banksettlement_user_status_txn',
    key: { userId: 1, status: 1, txnDate: -1 },
    reason:
      'Pending reconciliation rescore filters userId + UNMATCHED/SUGGESTED and sorts txnDate desc. Equality prefix first, sort next.'
  },
  {
    collection: 'purchases',
    name: 'idx_purchase_user_date_created',
    key: { userId: 1, date: -1, createdAt: -1 },
    reason:
      'Purchase list and purchase history report load a store purchases sorted date/createdAt desc. Existing userId/purchaseNumber indexes do not cover the sort.'
  },
  {
    collection: 'purchases',
    name: 'idx_purchase_user_supplier_date_created',
    key: { userId: 1, 'supplier.id': 1, date: -1, createdAt: -1 },
    reason:
      'Supplier-filtered purchase list, supplier history and open-bill lookup filter userId + supplier.id and sort by date/createdAt. Equality keys first, sort keys next.'
  },
  {
    collection: 'purchasepayments',
    name: 'idx_purchasepayment_user_date_created',
    key: { userId: 1, date: -1, createdAt: -1 },
    reason:
      'Purchase payment register, reports and history load a store payments sorted date/createdAt desc. Existing userId/paymentNumber indexes do not cover the sort.'
  },
  {
    collection: 'purchasepayments',
    name: 'idx_purchasepayment_user_purchase_source',
    key: { userId: 1, purchaseId: 1, source: 1 },
    reason:
      'Purchase edit/delete finds entry-sourced payments by userId + purchaseId + source. Existing indexes do not include purchaseId, so this lookup scans the store payments.'
  },
  {
    collection: 'purchasereturns',
    name: 'idx_purchasereturn_user_date_created',
    key: { userId: 1, date: -1, createdAt: -1 },
    reason:
      'Purchase returns list and report load a store returns sorted date/createdAt desc. Existing userId/returnNumber index does not cover the order.'
  },
  {
    collection: 'sellreturns',
    name: 'idx_sellreturn_user_created',
    key: { userId: 1, createdAt: -1 },
    reason:
      'Sales returns list loads a store returns newest first by createdAt. Existing userId/returnNumber index cannot sort.'
  },
  {
    collection: 'sellreturns',
    name: 'idx_sellreturn_user_date',
    key: { userId: 1, date: -1 },
    reason:
      'GSTR-1 report filters sales returns by store + date range and sorts by date desc. Equality key first, range/sort key next.'
  },
  {
    collection: 'supplierledgerentries',
    name: 'idx_supplierledger_user_purchase_kind',
    key: { userId: 1, purchaseId: 1, entryKind: 1 },
    options: { partialFilterExpression: { purchaseId: { $gt: '' } } },
    reason:
      'Purchase edit/delete removes a bill ledger entry by userId + purchaseId + entryKind. Partial filter skips opening/payment rows, so only purchase-linked rows pay index write cost.'
  },
  {
    collection: 'rojgarentries',
    name: 'idx_rojgarentry_user_date_created',
    key: { userId: 1, date: -1, createdAt: -1 },
    reason:
      'Rojgar entries register loads a store entries sorted date/createdAt desc. Existing workerId/dateKey indexes do not serve the unfiltered store sort.'
  },
  {
    collection: 'inventoryunits',
    name: 'idx_inventoryunit_user_created',
    key: { userId: 1, createdAt: -1 },
    reason:
      'Inventory units list loads a store units sorted createdAt desc with limit 250. Existing product-first compound index cannot serve this order.'
  },
  {
    collection: 'inventoryunits',
    name: 'idx_inventoryunit_user_status_product_created',
    key: { userId: 1, status: 1, productId: 1, createdAt: -1 },
    reason:
      'In-stock scans and barcode batch/product listings filter userId + status (and productId list) and sort createdAt desc. Existing index places variantId before status, so status equality cannot use it.'
  }
];

export async function up(db) {
  for (const index of indexes) {
    await db
      .collection(index.collection)
      .createIndex(index.key, { ...(index.options || {}), name: index.name });
  }
}

export async function down(db) {
  for (const index of [...indexes].reverse()) {
    try {
      await db.collection(index.collection).dropIndex(index.name);
    } catch (err) {
      const code = err?.code;
      const codeName = err?.codeName;
      if (code !== 27 && code !== 26 && codeName !== 'IndexNotFound' && codeName !== 'NamespaceNotFound') {
        throw err;
      }
    }
  }
}

export default { id, indexes, up, down };
