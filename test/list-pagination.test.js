import assert from 'node:assert/strict';
import test from 'node:test';

import {
  decodeCursor,
  encodeCursor,
  paginateRows,
  paginateListResponses
} from '../server/utils/listPagination.js';

const rows = Array.from({ length: 25 }, (_, i) => ({ id: `row-${i}`, name: `Row ${i}` }));

test('paginateRows returns a page and a cursor to the next page', () => {
  const first = paginateRows(rows, '', 20);
  assert.equal(first.rows.length, 20);
  assert.equal(first.total, 25);
  assert.equal(first.hasMore, true);
  assert.ok(first.nextCursor);

  const second = paginateRows(rows, first.nextCursor, 20);
  assert.equal(second.rows.length, 5);
  assert.equal(second.rows[0].id, 'row-20');
  assert.equal(second.hasMore, false);
  assert.equal(second.nextCursor, null);
});

test('cursor decodes and survives a row deleted before it', () => {
  const decoded = decodeCursor(encodeCursor(10, rows[9]));
  assert.deepEqual(decoded, { offset: 10, id: 'row-9' });

  const changed = rows.filter((r) => r.id !== 'row-9');
  const page = paginateRows(changed, encodeCursor(10, rows[9]), 5);
  assert.equal(page.rows[0].id, 'row-11');
  assert.equal(decodeCursor('not-a-cursor'), null);
});

test('default page size is 50 and the limit is capped at 100', () => {
  const many = Array.from({ length: 300 }, (_, i) => ({ id: `r${i}` }));
  assert.equal(paginateRows(many, '', undefined).rows.length, 50);
  assert.equal(paginateRows(many, '', 5000).rows.length, 100);
});

test('offset works for small admin tables', () => {
  const page = paginateRows(rows, '', 10, 10);
  assert.equal(page.rows[0].id, 'row-10');
  assert.equal(page.hasMore, true);
});

test('middleware paginates list responses without query params by default', () => {
  const req = { method: 'GET', query: {} };
  let payload = null;
  const res = { json: (body) => { payload = body; return body; } };
  paginateListResponses(req, res, () => {});
  res.json({ success: true, count: 25, invoices: rows });

  assert.equal(payload.invoices.length, 25);
  assert.equal(payload.total, 25);
  assert.equal(payload.pagination.hasMore, false);
  assert.equal(payload.pagination.nextCursor, null);
});

test('middleware paginates the first list in the body', () => {
  const many = Array.from({ length: 120 }, (_, i) => ({ id: `inv-${i}` }));
  const req = { method: 'GET', query: { limit: '20' } };
  let payload = null;
  const res = { json: (body) => { payload = body; return body; } };
  paginateListResponses(req, res, () => {});
  res.json({ success: true, count: 120, invoices: many });

  assert.equal(payload.invoices.length, 20);
  assert.equal(payload.count, 20);
  assert.equal(payload.total, 120);
  assert.equal(payload.hasMore, true);
  assert.ok(payload.nextCursor);
  assert.equal(payload.pagination.hasMore, true);
  assert.ok(payload.pagination.nextCursor);
});

test('middleware caps the limit at 100 when the caller asks for more', () => {
  const many = Array.from({ length: 250 }, (_, i) => ({ id: `inv-${i}` }));
  const req = { method: 'GET', query: { limit: '500' } };
  let payload = null;
  const res = { json: (body) => { payload = body; return body; } };
  paginateListResponses(req, res, () => {});
  res.json({ success: true, invoices: many });

  assert.equal(payload.invoices.length, 100);
  assert.equal(payload.pagination.limit, 100);
  assert.equal(payload.pagination.hasMore, true);
});

test('middleware returns the second page with cursor', () => {
  const many = Array.from({ length: 60 }, (_, i) => ({ id: `inv-${i}` }));
  const req = { method: 'GET', query: { limit: '50' } };
  let first = null;
  const res = { json: (body) => { first = body; return body; } };
  paginateListResponses(req, res, () => {});
  res.json({ success: true, invoices: many });

  const req2 = { method: 'GET', query: { limit: '50', cursor: first.pagination.nextCursor } };
  let second = null;
  const res2 = { json: (body) => { second = body; return body; } };
  paginateListResponses(req2, res2, () => {});
  res2.json({ success: true, invoices: many });

  assert.equal(second.invoices.length, 10);
  assert.equal(second.invoices[0].id, 'inv-50');
  assert.equal(second.hasMore, false);
  assert.equal(second.nextCursor, null);
});
