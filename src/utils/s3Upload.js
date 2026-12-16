import axios from 'axios';
import { apiClient, getApiData } from './apiClient.js';

const S3_UPLOAD_TIMEOUT_MS = 30000;
const S3_UPLOAD_RETRY_DELAY_MS = 500;

function isRetryableUploadError(err) {
  if (!err) return false;
  if (err.name === 'TimeoutError' || err.name === 'AbortError') return true;
  const code = String(err.code || '').toUpperCase();
  return ['ECONNABORTED', 'ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'].includes(code);
}

async function putToS3WithRetry(config) {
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

function getStoredToken(explicitToken) {
  if (explicitToken) return explicitToken;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem('ezo_token') || '';
    }
  } catch {
    // Ignore storage access errors
  }
  return '';
}

export function dataUrlToBlob(dataUrl) {
  const raw = String(dataUrl || '').trim();
  const match = /^data:([^;,]+);base64,(.+)$/i.exec(raw);
  if (!match) {
    throw new Error('Invalid file data.');
  }
  const mimeType = match[1].toLowerCase();
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return {
    blob: new Blob([bytes], { type: mimeType }),
    mimeType,
    size: bytes.byteLength
  };
}

/**
 * Requests a presigned S3 upload URL when S3 is configured on the server and uploads
 * the binary directly from the browser. Returns `{ directUpload: false }` when S3 is off
 * so callers seamlessly fall back to inline data URLs.
 */
export async function uploadToS3IfEnabled({
  scope,
  file = null,
  blob = null,
  dataUrl = '',
  fileName = 'file',
  mimeType = '',
  sizeBytes = 0,
  parentType = '',
  parentId = '',
  workerId = '',
  token = ''
}) {
  let bodyBlob = blob || file;
  let resolvedMime = String(mimeType || bodyBlob?.type || '').toLowerCase();
  let resolvedSize = Number(sizeBytes || bodyBlob?.size || 0);

  if (!bodyBlob && dataUrl) {
    const parsed = dataUrlToBlob(dataUrl);
    bodyBlob = parsed.blob;
    if (!resolvedMime) resolvedMime = parsed.mimeType;
    if (!resolvedSize) resolvedSize = parsed.size;
  }

  if (!bodyBlob || !resolvedMime || resolvedSize <= 0) {
    return { directUpload: false };
  }

  const authToken = getStoredToken(token);
  const presignRes = await apiClient.post(
    '/api/storage/presign',
    {
      scope,
      fileName: fileName || file?.name || 'file',
      mimeType: resolvedMime,
      sizeBytes: resolvedSize,
      ...(parentType ? { parentType } : {}),
      ...(parentId ? { parentId } : {}),
      ...(workerId ? { workerId } : {})
    },
    {
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {})
      },
      silent: true
    }
  );

  const presignData = getApiData(presignRes);
  if (!presignRes.ok || presignData?.success === false) {
    throw new Error(presignData?.message || 'Could not start file upload.');
  }

  if (!presignData?.directUpload || !presignData?.uploadUrl) {
    return { directUpload: false };
  }

  const uploadRes = await putToS3WithRetry({
    url: presignData.uploadUrl,
    method: presignData.method || 'PUT',
    headers: presignData.headers || { 'Content-Type': resolvedMime },
    data: bodyBlob,
    transformRequest: [(d) => d],
    validateStatus: () => true
  });

  if (uploadRes.status < 200 || uploadRes.status >= 300) {
    throw new Error('Could not upload file to cloud storage. Check S3 bucket CORS and try again.');
  }

  return {
    directUpload: true,
    key: presignData.key,
    assetRef: presignData.assetRef,
    previewUrl: presignData.previewUrl || presignData.publicUrl || presignData.assetRef,
    mimeType: resolvedMime,
    size: resolvedSize
  };
}
