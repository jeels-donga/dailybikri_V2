import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ALL_SYNC_DOMAINS,
  applyOptimisticBalanceDelta,
  applyOptimisticCreate,
  applyOptimisticInvoiceCreate,
  applyOptimisticInvoiceUpdate,
  applyOptimisticRemove,
  applyOptimisticReplace,
  applyOptimisticStockDeduction,
  applyOptimisticStockDelta,
  applyOptimisticUpdate,
  createOptimisticId,
  isOptimisticId,
  isOptimisticRecord,
  reconcileOptimisticList,
  resolveSyncDomainsForScope,
  resolveSyncDomainsForTab
} from '../src/utils/liveSync.js';

test('generic optimistic CRUD, balance, stock rollback, and server reconciliation helpers stay race-safe', () => {
  const tempId = createOptimisticId('prod');
  assert.equal(isOptimisticId(tempId), true);
  assert.equal(isOptimisticRecord({ id: tempId }), true);

  const initial = [{ id: 'p1', name: 'Tea', stock: 10, balance: 0 }];
  const withCreated = applyOptimisticCreate(initial, { id: tempId, name: 'Coffee', stock: 5, _optimistic: true });
  assert.equal(withCreated.length, 2);
  assert.equal(withCreated[0].id, tempId);

  // Concurrent edit to p1 while Coffee create is still in-flight
  const withEdited = applyOptimisticUpdate(withCreated, 'p1', { name: 'Green Tea' });
  assert.equal(withEdited[1].name, 'Green Tea');

  // Reconciling a fresh server GET keeps in-flight optimistic ops intact
  const reconciled = reconcileOptimisticList(
    [{ id: 'p1', name: 'Tea', stock: 10 }],
    [
      { type: 'create', tempItem: { id: tempId, name: 'Coffee', stock: 5, _optimistic: true } },
      { type: 'update', targetId: 'p1', patch: { name: 'Green Tea' } }
    ]
  );
  assert.equal(reconciled.length, 2);
  assert.equal(reconciled[0].id, tempId);
  assert.equal(reconciled[1].name, 'Green Tea');

  // Rollback removing tempId preserves concurrent edit on p1
  const afterRollback = applyOptimisticRemove(withEdited, tempId);
  assert.deepEqual(afterRollback, [{ id: 'p1', name: 'Green Tea', stock: 10, balance: 0 }]);

  // Commit replacing tempId deduplicates if server item ID already arrived
  const afterReplace = applyOptimisticReplace(withCreated, tempId, { id: 'p2', name: 'Coffee', stock: 5 });
  assert.equal(afterReplace[0].id, 'p2');
  assert.equal(afterReplace.length, 2);

  // Stock add/rollback & balance delta
  const restocked = applyOptimisticStockDelta(initial, [{ id: 'p1', quantity: 4 }], 1);
  assert.equal(restocked[0].stock, 14);
  const rolledStock = applyOptimisticStockDelta(restocked, [{ id: 'p1', quantity: 4 }], -1);
  assert.equal(rolledStock[0].stock, 10);

  const debited = applyOptimisticBalanceDelta([{ id: 'c1', balance: 100 }], 'c1', 50);
  assert.equal(debited[0].balance, 150);
  const creditedBack = applyOptimisticBalanceDelta(debited, 'c1', -50);
  assert.equal(creditedBack[0].balance, 100);
});

test('applyOptimisticInvoiceCreate prepends new invoice without duplicates', () => {
  const existing = [
    { id: 'inv_1', invoiceNumber: 'INV-1001', grandTotal: 100 },
    { id: 'inv_2', invoiceNumber: 'INV-1002', grandTotal: 200 }
  ];
  const created = { id: 'inv_3', invoiceNumber: 'INV-1003', grandTotal: 350 };
  const next = applyOptimisticInvoiceCreate(existing, created);

  assert.equal(next.length, 3);
  assert.equal(next[0].invoiceNumber, 'INV-1003');

  // Calling again with same invoice id does not duplicate
  const deduped = applyOptimisticInvoiceCreate(next, { ...created, grandTotal: 360 });
  assert.equal(deduped.length, 3);
  assert.equal(deduped[0].grandTotal, 360);
});

test('applyOptimisticInvoiceUpdate replaces matching invoice by id or invoiceNumber', () => {
  const existing = [
    { id: 'inv_1', invoiceNumber: 'INV-1001', grandTotal: 100 },
    { id: 'inv_2', invoiceNumber: 'INV-1002', grandTotal: 200 }
  ];
  const updated = { id: 'inv_2', invoiceNumber: 'INV-1002', grandTotal: 275 };
  const next = applyOptimisticInvoiceUpdate(existing, updated);

  assert.equal(next.length, 2);
  assert.equal(next[1].grandTotal, 275);
});

test('applyOptimisticStockDeduction immediately decrements standalone and variant product stocks', () => {
  const products = [
    {
      id: 'p1',
      name: 'Bedsheet',
      hasVariants: false,
      stock: 15
    },
    {
      id: 'p2',
      name: 'Cotton Shirt',
      hasVariants: true,
      stock: 60,
      variants: [
        { id: 'v1', title: 'Black / M', stock: 20 },
        { id: 'v2', title: 'Black / L', stock: 40 }
      ]
    }
  ];

  const billedItems = [
    { id: 'p1', variantId: '', quantity: 3 },
    { id: 'p2', variantId: 'v1', quantity: 5 }
  ];

  const next = applyOptimisticStockDeduction(products, billedItems);
  assert.equal(next[0].stock, 12);
  assert.equal(next[1].stock, 55);
  assert.equal(next[1].variants[0].stock, 15);
  assert.equal(next[1].variants[1].stock, 40);
});

test('resolveSyncDomainsForScope and resolveSyncDomainsForTab scope refreshes without fetching unrelated endpoints', () => {
  assert.deepEqual(resolveSyncDomainsForScope('products'), ['products', 'stats']);
  assert.deepEqual(resolveSyncDomainsForScope('settings'), ['settings']);
  assert.deepEqual(resolveSyncDomainsForScope('all'), ALL_SYNC_DOMAINS);
  assert.deepEqual(resolveSyncDomainsForScope('unknown'), ALL_SYNC_DOMAINS);

  assert.deepEqual(resolveSyncDomainsForTab('inventory'), ['products']);
  assert.deepEqual(resolveSyncDomainsForTab('khata'), ['customers', 'invoices', 'financialAccounts']);
  assert.deepEqual(resolveSyncDomainsForTab('settings'), ['settings']);
  assert.equal(resolveSyncDomainsForTab('pos').includes('settings'), false);
  assert.ok(resolveSyncDomainsForTab('reports').includes('purchases'));
  assert.ok(resolveSyncDomainsForTab('reports').includes('purchaseReturns'));
});
