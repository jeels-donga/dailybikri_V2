import axios from 'axios';
import { Platform } from 'react-native';
import { apiFetch } from '../services/api';

const S3_UPLOAD_TIMEOUT_MS = 30000;
const S3_UPLOAD_RETRY_DELAY_MS = 500;

function isRetryableUploadError(err: unknown): boolean {
  const error = err as { name?: string; code?: string } | null;
  if (!error) return false;
  if (error.name === 'TimeoutError' || error.name === 'AbortError') return true;
  const code = String(error.code || '').toUpperCase();
  return ['ECONNABORTED', 'ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'].includes(code);
}

async function putToS3WithRetry(config: Record<string, unknown>) {
  let attempt = 0;
  while (true) {
    attempt += 1;
    try {
      const response = await axios.request({ ...config, timeout: S3_UPLOAD_TIMEOUT_MS });
      const status = Number(response?.status) || 0;
      if (status >= 200 && status < 300) return response;
      const retryableStatus = status === 408 || status === 429 || status >= 500;
      if (attempt < 2 && retryableStatus) {
        await new Promise((resolve) => setTimeout(resolve, S3_UPLOAD_RETRY_DELAY_MS));
        continue;
      }
      return response;
    } catch (err) {
      if (attempt < 2 && isRetryableUploadError(err)) {
        await new Promise((resolve) => setTimeout(resolve, S3_UPLOAD_RETRY_DELAY_MS));
        continue;
      }
      throw new Error(
        'Could not upload file to cloud storage. The request timed out or the network failed. Please try again.'
      );
    }
  }
}

export type S3UploadScope =
  | 'attachment'
  | 'worker_document'
  | 'worker_photo'
  | 'product_photo'
  | 'store_logo'
  | 'expense_receipt';

interface PresignResponse {
  success?: boolean;
  directUpload?: boolean;
  mode?: string;
  method?: string;
  uploadUrl?: string;
  headers?: Record<string, string>;
  key?: string;
  assetRef?: string;
  previewUrl?: string;
  publicUrl?: string;
  message?: string;
}

export function base64ToBytes(base64: string): Uint8Array {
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

function parseDataUrlParts(dataUrl: string): { mimeType: string; bytes: Uint8Array } | null {
  const match = /^data:([^;,]+);base64,(.+)$/i.exec(String(dataUrl || '').trim());
  if (!match) return null;
  const bytes = base64ToBytes(match[2]);
  return {
    mimeType: match[1].toLowerCase(),
    bytes,
  };
}

/**
 * Requests an S3 presigned URL from `/api/storage/presign` and uploads the file
 * directly from the app when S3 is configured on the server.
 */
export async function uploadFileToS3IfEnabled({
  scope,
  uri = '',
  file = null,
  base64 = '',
  dataUrl = '',
  fileName = 'file',
  mimeType = '',
  sizeBytes = 0,
  parentType = '',
  parentId = '',
  workerId = '',
}: {
  scope: S3UploadScope;
  uri?: string;
  file?: Blob | null;
  base64?: string;
  dataUrl?: string;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  parentType?: string;
  parentId?: string;
  workerId?: string;
}): Promise<{
  directUpload: boolean;
  key?: string;
  assetRef?: string;
  previewUrl?: string;
  mimeType?: string;
  size?: number;
}> {
  let resolvedMime = String(mimeType || file?.type || '').toLowerCase();
  let resolvedSize = Number(sizeBytes || file?.size || 0);
  let byteArray: Uint8Array | null = null;
  let uploadBlob: Blob | null = file || null;

  if (!uploadBlob && dataUrl) {
    const parsed = parseDataUrlParts(dataUrl);
    if (parsed) {
      byteArray = parsed.bytes;
      if (!resolvedMime) resolvedMime = parsed.mimeType;
      if (!resolvedSize) resolvedSize = parsed.bytes.byteLength;
    }
  } else if (!uploadBlob && base64) {
    byteArray = base64ToBytes(base64);
    if (!resolvedSize) resolvedSize = byteArray.byteLength;
  }

  if (!uploadBlob && !byteArray && uri) {
    const fetched = await fetch(uri);
    uploadBlob = await fetched.blob();
    if (!resolvedMime && uploadBlob.type) resolvedMime = uploadBlob.type.toLowerCase();
    if (!resolvedSize && uploadBlob.size) resolvedSize = uploadBlob.size;
  }

  if ((!uploadBlob && !byteArray) || !resolvedMime || resolvedSize <= 0) {
    return { directUpload: false };
  }

  const { res, data } = await apiFetch<PresignResponse>('/api/storage/presign', {
    method: 'POST',
    silent: true,
    body: JSON.stringify({
      scope,
      fileName: fileName || 'file',
      mimeType: resolvedMime,
      sizeBytes: resolvedSize,
      ...(parentType ? { parentType } : {}),
      ...(parentId ? { parentId } : {}),
      ...(workerId ? { workerId } : {}),
    }),
  });

  if (!res.ok || data?.success === false) {
    throw new Error(data?.message || 'Could not start file upload.');
  }

  if (!data?.directUpload || !data?.uploadUrl) {
    return { directUpload: false };
  }

  let body: BodyInit;
  if (uploadBlob) {
    body = uploadBlob;
  } else if (byteArray) {
    body = Platform.OS === 'web'
      ? new Blob([byteArray.buffer as ArrayBuffer], { type: resolvedMime })
      : (byteArray as unknown as BodyInit);
  } else {
    return { directUpload: false };
  }

  const uploadRes = await putToS3WithRetry({
    url: data.uploadUrl,
    method: data.method || 'PUT',
    headers: data.headers || { 'Content-Type': resolvedMime },
    data: body,
    transformRequest: [(d: unknown) => d],
    validateStatus: () => true,
  });

  if (uploadRes.status < 200 || uploadRes.status >= 300) {
    throw new Error('Could not upload file to cloud storage. Please try again.');
  }

  return {
    directUpload: true,
    key: data.key,
    assetRef: data.assetRef,
    previewUrl: data.previewUrl || data.publicUrl || data.assetRef,
    mimeType: resolvedMime,
    size: resolvedSize,
  };
}
