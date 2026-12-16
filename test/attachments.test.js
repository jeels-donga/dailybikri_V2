import assert from 'node:assert/strict';
import fs from 'node:fs';
import test, { mock } from 'node:test';

import Attachment from '../server/models/Attachment.js';
import Purchase from '../server/models/Purchase.js';
import Expense from '../server/models/Expense.js';
import {
  MAX_ATTACHMENTS_PER_PARENT,
  addAttachmentForUser,
  assertAttachmentParent,
  deleteAttachmentsForParent,
  listAttachmentsForParent,
  sanitizeParentId,
  sanitizeParentType
} from '../server/utils/attachmentService.js';
import {
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_RECORD,
  fileToPendingAttachment,
  formatAttachmentSize
} from '../src/utils/attachments.js';

const PDF_DATA_URL = 'data:application/pdf;base64,JVBERi0xLjQK';
const PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==';
const VALID_PARENT_ID = '507f1f77bcf86cd799439011';

function withMocks(t, { parentFound = true, existingCount = 0 } = {}) {
  t.mock.method(Purchase, 'exists', async () => (parentFound ? { _id: VALID_PARENT_ID } : null));
  t.mock.method(Expense, 'exists', async () => (parentFound ? { _id: VALID_PARENT_ID } : null));
  t.mock.method(Attachment, 'countDocuments', async () => existingCount);
  t.mock.method(Attachment, 'create', async (doc) => ({ ...doc, _id: 'att-1', toJSON: () => ({ ...doc, id: 'att-1' }) }));
}

test('attachment parent type and id validation rejects anything that is not a saved purchase or expense', () => {
  assert.equal(sanitizeParentType('purchase'), 'PURCHASE');
  assert.equal(sanitizeParentType(' Expense '), 'EXPENSE');
  assert.throws(() => sanitizeParentType('invoice'), /purchase or an expense/i);
  assert.throws(() => sanitizeParentType(''), /purchase or an expense/i);

  assert.equal(sanitizeParentId(VALID_PARENT_ID), VALID_PARENT_ID);
  assert.throws(() => sanitizeParentId('PO-1001'), /valid purchase or expense id/i);
  assert.throws(() => sanitizeParentId(''), /valid purchase or expense id/i);
});

test('attachments require the parent record to belong to the calling store', async (t) => {
  withMocks(t, { parentFound: false });
  await assert.rejects(
    () => assertAttachmentParent({ userId: 'user-1', parentType: 'PURCHASE', parentId: VALID_PARENT_ID }),
    /was not found in your store/i
  );
});

test('uploading an attachment validates type, size and the per-record cap', async (t) => {
  withMocks(t);

  await assert.rejects(
    () =>
      addAttachmentForUser({
        userId: 'user-1',
        data: { parentType: 'PURCHASE', parentId: VALID_PARENT_ID, dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' }
      }),
    /PNG, JPG, WebP, GIF image or PDF/i
  );

  await assert.rejects(
    () =>
      addAttachmentForUser({
        userId: 'user-1',
        data: {
          parentType: 'PURCHASE',
          parentId: VALID_PARENT_ID,
          dataUrl: `data:application/pdf;base64,${'A'.repeat(6 * 1024 * 1024)}`
        }
      }),
    /4 MB/i
  );

  const saved = await addAttachmentForUser({
    userId: 'user-1',
    data: {
      parentType: 'PURCHASE',
      parentId: VALID_PARENT_ID,
      dataUrl: PDF_DATA_URL,
      fileName: 'supplier-bill.pdf'
    }
  });
  assert.equal(saved.parentType, 'PURCHASE');
  assert.equal(saved.kind, 'BILL');
  assert.equal(saved.mimeType, 'application/pdf');
  assert.equal(saved.name, 'Bill document');
  assert.equal(saved.fileName, 'supplier-bill.pdf');
  assert.ok(saved.size > 0);

  withMocks(t, { existingCount: MAX_ATTACHMENTS_PER_PARENT });
  await assert.rejects(
    () =>
      addAttachmentForUser({
        userId: 'user-1',
        data: { parentType: 'EXPENSE', parentId: VALID_PARENT_ID, dataUrl: PNG_DATA_URL }
      }),
    /at most 5 bill documents/i
  );
});

test('listing and cascade deletion stay scoped to the store and parent record', async (t) => {
  const listFilter = { userId: 'u1', parentType: 'PURCHASE', parentId: VALID_PARENT_ID };
  const listMock = t.mock.method(Attachment, 'find', () => ({
    sort: async () => [{ id: 'a1' }]
  }));
  const deleted = await listAttachmentsForParent(listFilter);
  assert.deepEqual(deleted, [{ id: 'a1' }]);
  assert.deepEqual(listMock.mock.calls[0].arguments[0], listFilter);

  const deleteMock = t.mock.method(Attachment, 'deleteMany', async () => ({ deletedCount: 2 }));
  const count = await deleteAttachmentsForParent({ ...listFilter, userId: 'u1' });
  assert.equal(count, 2);
  assert.deepEqual(deleteMock.mock.calls[0].arguments[0], listFilter);
});

test('web and mobile attachment clients share the same limits and file rules', async () => {
  const mobileSource = fs.readFileSync('mobile/src/utils/attachments.ts', 'utf8');
  assert.match(mobileSource, /MAX_ATTACHMENT_BYTES = 4 \* 1024 \* 1024/);
  assert.match(mobileSource, /MAX_ATTACHMENTS_PER_RECORD = 5/);
  assert.match(mobileSource, /application\/pdf/);

  assert.equal(MAX_ATTACHMENT_BYTES, 4 * 1024 * 1024);
  assert.equal(MAX_ATTACHMENTS_PER_RECORD, 5);
  assert.equal(MAX_ATTACHMENTS_PER_RECORD, MAX_ATTACHMENTS_PER_PARENT);
  assert.equal(formatAttachmentSize(2048), '2 KB');
  assert.equal(formatAttachmentSize(4 * 1024 * 1024), '4.0 MB');

  await assert.rejects(
    () => fileToPendingAttachment({ name: 'bill.exe', type: 'application/x-msdownload', size: 10 }),
    /PNG, JPG, WebP, GIF image or PDF/i
  );
  await assert.rejects(
    () => fileToPendingAttachment({ name: 'bill.png', type: 'image/png', size: MAX_ATTACHMENT_BYTES + 1 }),
    /4 MB/i
  );
});
