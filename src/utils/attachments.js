import { uploadToS3IfEnabled } from './s3Upload.js';
import { fetchAllPages } from './fetchAllPages.js';
import { apiClient, getApiData } from './apiClient.js';

export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_RECORD = 5;

export const ATTACHMENT_ACCEPT =
  'image/png,image/jpeg,image/webp,image/gif,application/pdf';

const ALLOWED_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'application/pdf'
];

export function formatAttachmentSize(bytes) {
  const size = Number(bytes) || 0;
  if (size <= 0) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function authHeaders(token) {
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  };
}

export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

export async function fileToPendingAttachment(file) {
  if (!file) throw new Error('Choose a bill image or PDF to attach.');
  const mimeType = String(file.type || '').toLowerCase();
  if (!ALLOWED_MIME_TYPES.includes(mimeType)) {
    throw new Error('Attach a PNG, JPG, WebP, GIF image or PDF file.');
  }
  if (Number(file.size) > MAX_ATTACHMENT_BYTES) {
    throw new Error('Each bill document must be 4 MB or smaller.');
  }
  const dataUrl = await readFileAsDataUrl(file);
  return {
    name: String(file.name || 'Bill document').replace(/\.[^.]+$/, '').slice(0, 100),
    fileName: String(file.name || '').slice(0, 160),
    mimeType,
    file,
    dataUrl,
    size: Number(file.size) || 0
  };
}

export async function listAttachments({ parentType, parentId, token }) {
  const params = new URLSearchParams({ parentType, parentId });
  const { ok, data } = await fetchAllPages(`/api/attachments?${params.toString()}`, 'attachments', {
    headers: authHeaders(token)
  });
  if (!ok || data.success === false) {
    throw new Error(data.message || 'Could not load bill attachments.');
  }
  return Array.isArray(data.attachments) ? data.attachments : [];
}

export async function fetchAttachmentFile({ id, token }) {
  const res = await apiClient.get(`/api/attachments/${id}`, { headers: authHeaders(token) });
  const data = getApiData(res);
  if (!res.ok || !data.attachment) {
    throw new Error(data.message || 'Could not open this attachment.');
  }
  return data.attachment;
}

export async function uploadAttachment({ parentType, parentId, token, item, kind = 'BILL' }) {
  const uploaded = await uploadToS3IfEnabled({
    scope: 'attachment',
    file: item?.file || null,
    dataUrl: item?.dataUrl || '',
    fileName: item?.fileName || item?.name || 'bill-document',
    mimeType: item?.mimeType || '',
    sizeBytes: item?.size || 0,
    parentType,
    parentId,
    token
  });

  const payload = uploaded.directUpload
    ? {
        parentType,
        parentId,
        kind,
        name: item?.name || '',
        fileName: item?.fileName || '',
        mimeType: uploaded.mimeType || item?.mimeType || '',
        size: uploaded.size || item?.size || 0,
        s3Key: uploaded.key
      }
    : {
        parentType,
        parentId,
        kind,
        name: item?.name || '',
        fileName: item?.fileName || '',
        dataUrl: item?.dataUrl || ''
      };

  const res = await apiClient.post('/api/attachments', payload, {
    headers: authHeaders(token)
  });
  const data = getApiData(res);
  if (!res.ok || data.success === false) {
    throw new Error(data.message || 'Could not upload this attachment.');
  }
  return data.attachment;
}

export async function deleteAttachment({ id, token }) {
  const res = await apiClient.delete(`/api/attachments/${id}`, {
    headers: authHeaders(token)
  });
  const data = getApiData(res);
  if (!res.ok || data.success === false) {
    throw new Error(data.message || 'Could not delete this attachment.');
  }
  return data;
}

export async function uploadPendingAttachments({ parentType, parentId, token, items }) {
  const pending = Array.isArray(items) ? items : [];
  if (!parentId || pending.length === 0) return [];
  const results = await Promise.allSettled(
    pending.map((item) => uploadAttachment({ parentType, parentId, token, item }))
  );
  // Keep saving the record even if one bill upload fails; the user can re-attach.
  return results
    .filter((result) => result.status === 'fulfilled' && result.value)
    .map((result) => result.value);
}
