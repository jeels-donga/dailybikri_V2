import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { apiFetch } from '../services/api';
import { fetchAllPages } from './fetchAllPages';
import { uploadFileToS3IfEnabled } from './s3Upload';

export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_RECORD = 5;

export type AttachmentParentType = 'PURCHASE' | 'EXPENSE';

export interface AttachmentRecord {
  id?: string;
  kind?: string;
  name?: string;
  fileName?: string;
  mimeType?: string;
  size?: number;
  dataUrl?: string;
  url?: string;
  uri?: string;
  storageProvider?: 'inline' | 's3';
  createdAt?: string;
}

export interface PendingAttachment {
  name: string;
  fileName: string;
  mimeType: string;
  dataUrl?: string;
  uri?: string;
  file?: Blob;
  size: number;
}

const ALLOWED_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'application/pdf',
];

export function formatAttachmentSize(bytes?: number): string {
  const size = Number(bytes) || 0;
  if (size <= 0) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function inferMimeType(fileName: string): string {
  const ext = String(fileName || '').split('.').pop()?.toLowerCase() || '';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'pdf') return 'application/pdf';
  return 'image/jpeg';
}

function base64Size(base64: string): number {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(blob);
  });
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = String(base64 || '').replace(/[^A-Za-z0-9+/=]/g, '');
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of clean) {
    if (char === '=') break;
    const value = alphabet.indexOf(char);
    if (value < 0) continue;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return Uint8Array.from(bytes);
}

/** Opens the system picker and returns a validated, base64-encoded attachment. */
export async function pickAttachmentFile(): Promise<PendingAttachment | null> {
  const picked = await DocumentPicker.getDocumentAsync({
    type: ['image/*', 'application/pdf'],
    copyToCacheDirectory: Platform.OS === 'ios',
    multiple: false,
  });
  if (picked.canceled || !picked.assets?.[0]) return null;
  const asset = picked.assets[0] as DocumentPicker.DocumentPickerAsset & { file?: Blob };

  const fileName = String(asset.name || 'bill-document');
  const mimeType = String(asset.mimeType || inferMimeType(fileName)).toLowerCase();
  if (!ALLOWED_MIME_TYPES.includes(mimeType)) {
    throw new Error('Attach a PNG, JPG, WebP, GIF image or PDF file.');
  }

  let size = Number(asset.size) || 0;
  let pickedFile: Blob | undefined;
  let dataUrl = '';
  if (Platform.OS === 'web') {
    const blob = asset.file || (await (await fetch(asset.uri)).blob());
    if (blob.size > MAX_ATTACHMENT_BYTES) {
      throw new Error('Each bill document must be 4 MB or smaller.');
    }
    pickedFile = blob;
    size = blob.size;
  } else {
    if (!size) {
      const info = new File(asset.uri);
      size = Number(info.size) || 0;
    }
    if (size > MAX_ATTACHMENT_BYTES) {
      throw new Error('Each bill document must be 4 MB or smaller.');
    }
  }

  return {
    name: fileName.replace(/\.[^.]+$/, '').slice(0, 100),
    fileName: fileName.slice(0, 160),
    mimeType,
    ...(dataUrl ? { dataUrl } : {}),
    ...(asset.uri ? { uri: asset.uri } : {}),
    ...(pickedFile ? { file: pickedFile } : {}),
    size,
  };
}

export async function listAttachments({
  parentType,
  parentId,
}: {
  parentType: AttachmentParentType;
  parentId: string;
}): Promise<AttachmentRecord[]> {
  const query = `parentType=${encodeURIComponent(parentType)}&parentId=${encodeURIComponent(parentId)}`;
  const { res, data } = await fetchAllPages<{ success?: boolean; attachments?: AttachmentRecord[]; message?: string }>(
    `/api/attachments?${query}`,
    'attachments',
    { silent: true }
  );
  if (!res.ok || data?.success === false) {
    throw new Error(data?.message || 'Could not load bill attachments.');
  }
  return Array.isArray(data?.attachments) ? data.attachments : [];
}

export async function fetchAttachmentFile(id: string): Promise<AttachmentRecord> {
  const { res, data } = await apiFetch<{ success?: boolean; attachment?: AttachmentRecord; message?: string }>(
    `/api/attachments/${id}`,
    { silent: true }
  );
  if (!res.ok || !data?.attachment) {
    throw new Error(data?.message || 'Could not open this attachment.');
  }
  return data.attachment;
}

async function ensurePendingDataUrl(item: PendingAttachment): Promise<string> {
  if (item.dataUrl) return item.dataUrl;
  if (item.file) {
    return readBlobAsDataUrl(item.file);
  }
  if (item.uri) {
    if (Platform.OS === 'web') {
      const blob = await (await fetch(item.uri)).blob();
      return readBlobAsDataUrl(blob);
    }
    const base64 = await new File(item.uri).base64();
    if (base64Size(base64) > MAX_ATTACHMENT_BYTES) {
      throw new Error('Each bill document must be 4 MB or smaller.');
    }
    return `data:${item.mimeType};base64,${base64}`;
  }
  return '';
}

export async function uploadAttachment({
  parentType,
  parentId,
  item,
  kind = 'BILL',
}: {
  parentType: AttachmentParentType;
  parentId: string;
  item: PendingAttachment;
  kind?: string;
}): Promise<AttachmentRecord | null> {
  const uploaded = await uploadFileToS3IfEnabled({
    scope: 'attachment',
    uri: item.uri || '',
    file: item.file || null,
    dataUrl: item.dataUrl || '',
    fileName: item.fileName || item.name || 'bill-document',
    mimeType: item.mimeType || '',
    sizeBytes: item.size || 0,
    parentType,
    parentId,
  });

  const payload = uploaded.directUpload
    ? {
        parentType,
        parentId,
        kind,
        name: item.name,
        fileName: item.fileName,
        mimeType: uploaded.mimeType || item.mimeType,
        size: uploaded.size || item.size,
        s3Key: uploaded.key,
      }
    : {
        parentType,
        parentId,
        kind,
        name: item.name,
        fileName: item.fileName,
        dataUrl: await ensurePendingDataUrl(item),
      };

  const { res, data } = await apiFetch<{ success?: boolean; attachment?: AttachmentRecord; message?: string }>(
    '/api/attachments',
    {
      method: 'POST',
      silent: true,
      body: JSON.stringify(payload),
    }
  );
  if (!res.ok || data?.success === false) {
    throw new Error(data?.message || 'Could not upload this attachment.');
  }
  return data?.attachment || null;
}

export async function deleteAttachment(id: string): Promise<void> {
  const { res, data } = await apiFetch<{ success?: boolean; message?: string }>(`/api/attachments/${id}`, {
    method: 'DELETE',
    silent: true,
  });
  if (!res.ok || data?.success === false) {
    throw new Error(data?.message || 'Could not delete this attachment.');
  }
}

export async function uploadPendingAttachments({
  parentType,
  parentId,
  items,
}: {
  parentType: AttachmentParentType;
  parentId: string;
  items: PendingAttachment[];
}): Promise<AttachmentRecord[]> {
  const pending = Array.isArray(items) ? items : [];
  if (!parentId || pending.length === 0) return [];
  const results = await Promise.allSettled(
    pending.map((item) => uploadAttachment({ parentType, parentId, item }))
  );
  // Saving the record must not fail because one bill upload failed.
  return results
    .filter(
      (result): result is PromiseFulfilledResult<AttachmentRecord> =>
        result.status === 'fulfilled' && Boolean(result.value)
    )
    .map((result) => result.value);
}
