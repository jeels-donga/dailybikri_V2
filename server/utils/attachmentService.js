import mongoose from 'mongoose';
import Attachment, { ATTACHMENT_KINDS, ATTACHMENT_PARENT_TYPES } from '../models/Attachment.js';
import Purchase from '../models/Purchase.js';
import Expense from '../models/Expense.js';
import { MAX_ATTACHMENT_BYTES, validateAttachmentDataUrl } from './security.js';
import {
  assertStoreKeyOwnership,
  createPresignedGetUrl,
  deleteS3Object,
  deleteS3Objects,
  isS3Configured,
  normalizeUploadMimeType
} from './s3Storage.js';

export const MAX_ATTACHMENTS_PER_PARENT = 5;

const PARENT_MODELS = {
  PURCHASE: Purchase,
  EXPENSE: Expense
};

const PARENT_LABELS = {
  PURCHASE: 'purchase',
  EXPENSE: 'expense'
};

export function sanitizeParentType(raw) {
  const parentType = String(raw || '').trim().toUpperCase();
  if (!ATTACHMENT_PARENT_TYPES.includes(parentType)) {
    throw new Error('Attachments must belong to a purchase or an expense.');
  }
  return parentType;
}

export function sanitizeParentId(raw) {
  const parentId = String(raw || '').trim();
  if (!mongoose.Types.ObjectId.isValid(parentId)) {
    throw new Error('A valid purchase or expense id is required for attachments.');
  }
  return parentId;
}

export async function assertAttachmentParent({ userId, parentType, parentId }) {
  const Model = PARENT_MODELS[parentType];
  const exists = await Model.exists({ _id: parentId, userId });
  if (!exists) {
    throw new Error(`The ${PARENT_LABELS[parentType]} for this attachment was not found in your store.`);
  }
  return true;
}

function sanitizeKind(raw) {
  const kind = String(raw || '').trim().toUpperCase();
  return ATTACHMENT_KINDS.includes(kind) ? kind : 'BILL';
}

function textField(raw, maxLength) {
  return String(raw ?? '').trim().slice(0, maxLength);
}

export async function listAttachmentsForParent({ userId, parentType, parentId }) {
  return Attachment.find({ userId, parentType, parentId }, '-dataUrl -s3Key').sort({ createdAt: 1 });
}

export async function getAttachmentForUser({ id, userId }) {
  return Attachment.findOne({ _id: id, userId });
}

export async function addAttachmentForUser({ userId, data = {} }) {
  const parentType = sanitizeParentType(data.parentType);
  const parentId = sanitizeParentId(data.parentId);
  await assertAttachmentParent({ userId, parentType, parentId });

  const existingCount = await Attachment.countDocuments({ userId, parentType, parentId });
  if (existingCount >= MAX_ATTACHMENTS_PER_PARENT) {
    throw new Error(`You can attach at most ${MAX_ATTACHMENTS_PER_PARENT} bill documents to one ${PARENT_LABELS[parentType]}.`);
  }

  const s3KeyRaw = String(data.s3Key || '').trim();
  if (s3KeyRaw) {
    const verifiedKey = assertStoreKeyOwnership(s3KeyRaw, userId, { expectedFolder: 'attachments' });
    const mimeType = normalizeUploadMimeType(data.mimeType, { allowPdf: true });
    if (!mimeType) {
      throw new Error('Attachment must be a PNG, JPG, WebP, GIF image or PDF file.');
    }
    const size = Number(data.size);
    if (!Number.isFinite(size) || size <= 0) {
      throw new Error('Attachment size must be a positive number.');
    }
    if (size > MAX_ATTACHMENT_BYTES) {
      const limitMb = Math.round((MAX_ATTACHMENT_BYTES / (1024 * 1024)) * 10) / 10;
      throw new Error(`Attachment exceeds the maximum allowed size of ${limitMb} MB.`);
    }

    return Attachment.create({
      userId,
      parentType,
      parentId,
      kind: sanitizeKind(data.kind),
      name: textField(data.name, 100) || 'Bill document',
      fileName: textField(data.fileName, 160),
      mimeType,
      dataUrl: '',
      s3Key: verifiedKey,
      storageProvider: 's3',
      size
    });
  }

  const check = validateAttachmentDataUrl(data.dataUrl, { label: 'Attachment' });
  if (!check.ok) throw new Error(check.message);

  return Attachment.create({
    userId,
    parentType,
    parentId,
    kind: sanitizeKind(data.kind),
    name: textField(data.name, 100) || 'Bill document',
    fileName: textField(data.fileName, 160),
    mimeType: check.mimeType,
    dataUrl: check.value,
    s3Key: '',
    storageProvider: 'inline',
    size: check.size
  });
}

export async function resolveAttachmentAccessPayload(attachment) {
  const obj = attachment?.toJSON ? attachment.toJSON() : { ...attachment };
  const s3Key = String(obj.s3Key || '').trim();
  delete obj.s3Key;

  if (s3Key && isS3Configured()) {
    obj.url = await createPresignedGetUrl(s3Key, {
      inlineFileName: obj.fileName || obj.name || 'bill-document',
      contentType: obj.mimeType || ''
    });
  }
  return obj;
}

export async function deleteAttachmentForUser({ attachment, userId }) {
  await Attachment.deleteOne({ _id: attachment._id, userId });
  if (attachment?.s3Key) {
    await deleteS3Object(attachment.s3Key);
  }
  return { deletedId: String(attachment._id) };
}

export async function deleteAttachmentsForParent({ userId, parentType, parentId }) {
  let s3Keys = [];
  if (isS3Configured() && typeof Attachment.find === 'function') {
    try {
      const q = Attachment.find({ userId, parentType, parentId }, 's3Key');
      const docs = typeof q?.lean === 'function' ? await q.lean() : await q;
      if (Array.isArray(docs)) {
        s3Keys = docs.map((d) => d?.s3Key).filter(Boolean);
      }
    } catch {
      // Proceed with DB deletion even if S3 key pre-scan fails
    }
  }
  const result = await Attachment.deleteMany({ userId, parentType, parentId });
  if (s3Keys.length > 0) {
    await deleteS3Objects(s3Keys);
  }
  return result?.deletedCount || 0;
}
