import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { uploadFileToS3IfEnabled } from './s3Upload';

export const MAX_WORKER_DOCUMENT_BYTES = 4 * 1024 * 1024; // 4 MB
export const MAX_WORKER_PHOTO_BYTES = 512 * 1024; // 512 KB for inline dataUrl fallback

export interface PendingWorkerDocument {
  tempId: string;
  kind: string;
  name: string;
  fileName: string;
  mimeType: string;
  size: number;
  uri?: string;
  file?: Blob | null;
  base64?: string;
  dataUrl?: string;
}

export interface ExistingWorkerDocument {
  id: string;
  workerId?: string;
  kind: string;
  name: string;
  fileName: string;
  mimeType: string;
  size: number;
  s3Key?: string;
  url?: string;
  dataUrl?: string;
  createdAt?: string;
}

export interface PickedWorkerPhotoResult {
  canceled?: boolean;
  photoUrl?: string;
  previewUrl?: string;
  s3Key?: string;
  isS3?: boolean;
  error?: string;
}

export function formatFileSize(bytes: number | string | undefined | null): string {
  const num = Number(bytes) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

export function guessDocumentKind(fileName = ''): string {
  const lower = String(fileName || '').toLowerCase();
  if (lower.includes('aadhaar') || lower.includes('aadhar') || lower.includes('uid')) return 'AADHAAR';
  if (lower.includes('pan')) return 'PAN';
  if (lower.includes('passbook') || lower.includes('bank') || lower.includes('cheque')) return 'BANK_PASSBOOK';
  if (lower.includes('joining') || lower.includes('form') || lower.includes('contract')) return 'JOINING_FORM';
  if (lower.includes('photo') || lower.includes('id')) return 'PHOTO_ID';
  return 'OTHER';
}

export function isImageDocument(doc: { mimeType?: string; fileName?: string }): boolean {
  const mime = String(doc?.mimeType || '').toLowerCase();
  if (mime.startsWith('image/')) return true;
  const name = String(doc?.fileName || '').toLowerCase();
  return /\.(jpg|jpeg|png|webp|gif|heic)$/i.test(name);
}

export function isAllowedDocumentAsset(mimeType?: string, fileName?: string): boolean {
  const mime = String(mimeType || '').toLowerCase();
  if (mime.startsWith('image/') || mime === 'application/pdf') return true;
  const name = String(fileName || '').toLowerCase();
  return /\.(jpg|jpeg|png|webp|gif|heic|pdf)$/i.test(name);
}

export async function uriToBase64(uri: string): Promise<string> {
  if (!uri) return '';
  if (Platform.OS === 'web') {
    const resp = await fetch(uri);
    const blob = await resp.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        const commaIdx = result.indexOf(',');
        resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
      };
      reader.onerror = () => reject(new Error('Failed to read selected file.'));
      reader.readAsDataURL(blob);
    });
  }
  const fsFile = new File(uri);
  return await fsFile.base64();
}

export async function ensurePendingDocumentDataUrl(doc: PendingWorkerDocument): Promise<string> {
  if (doc.dataUrl) return doc.dataUrl;
  const mime = doc.mimeType || 'application/octet-stream';
  if (doc.base64) {
    return `data:${mime};base64,${doc.base64}`;
  }
  if (doc.uri) {
    const base64 = await uriToBase64(doc.uri);
    if (!base64) throw new Error(`Could not read document "${doc.fileName || doc.name}".`);
    return `data:${mime};base64,${base64}`;
  }
  throw new Error(`Missing document content for "${doc.fileName || doc.name}".`);
}

export async function pickAndUploadWorkerPhoto(
  source: 'camera' | 'library',
  workerId?: string
): Promise<PickedWorkerPhotoResult> {
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      return { error: 'Camera permission is required to take a photo.' };
    }
  } else if (Platform.OS !== 'web') {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      return { error: 'Gallery permission is required to pick a photo.' };
    }
  }

  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [7, 9],
    quality: 0.72,
    base64: true,
  };

  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return { canceled: true };
  }

  const asset = result.assets[0];
  const mimeType = asset.mimeType || 'image/jpeg';
  const ext = mimeType.includes('png') ? 'png' : 'jpg';
  const fileName = asset.fileName || `worker-photo-${Date.now()}.${ext}`;
  let base64 = asset.base64 || '';
  if (!base64 && asset.uri) {
    try {
      base64 = await uriToBase64(asset.uri);
    } catch {
      base64 = '';
    }
  }
  const approxBytes =
    typeof asset.fileSize === 'number' && asset.fileSize > 0
      ? asset.fileSize
      : base64
      ? Math.round((base64.length * 3) / 4)
      : 0;

  if (approxBytes > MAX_WORKER_DOCUMENT_BYTES) {
    return { error: 'Photo exceeds 4 MB limit. Please choose a smaller image.' };
  }

  const s3Result = await uploadFileToS3IfEnabled({
    scope: 'worker_photo',
    uri: asset.uri,
    file: (asset as { file?: Blob | null }).file || null,
    base64: base64 || undefined,
    fileName,
    mimeType,
    sizeBytes: approxBytes,
    workerId: workerId || '',
  });

  if (s3Result.directUpload && s3Result.assetRef) {
    return {
      photoUrl: s3Result.assetRef,
      previewUrl: s3Result.previewUrl || asset.uri || s3Result.assetRef,
      s3Key: s3Result.key,
      isS3: true,
    };
  }

  if (!base64) {
    return { error: 'Failed to read selected photo.' };
  }
  if (approxBytes > MAX_WORKER_PHOTO_BYTES * 1.5) {
    return { error: 'Photo is too large for inline save. Please crop closer or choose a smaller image.' };
  }
  const dataUrl = `data:${mimeType};base64,${base64}`;
  return {
    photoUrl: dataUrl,
    previewUrl: dataUrl,
    isS3: false,
  };
}

export async function pickWorkerDocuments(): Promise<{
  canceled?: boolean;
  docs: PendingWorkerDocument[];
  errors: string[];
}> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['image/*', 'application/pdf'],
    copyToCacheDirectory: true,
    multiple: true,
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return { canceled: true, docs: [], errors: [] };
  }

  const docs: PendingWorkerDocument[] = [];
  const errors: string[] = [];

  result.assets.forEach((asset, idx) => {
    const fileName = asset.name || `document-${Date.now()}-${idx}`;
    const mimeType = asset.mimeType || (/\.pdf$/i.test(fileName) ? 'application/pdf' : 'image/jpeg');
    const size = Number(asset.size) || 0;

    if (!isAllowedDocumentAsset(mimeType, fileName)) {
      errors.push(`${fileName}: Only PDF or image files (JPG, PNG, WEBP) are allowed.`);
      return;
    }
    if (size > MAX_WORKER_DOCUMENT_BYTES) {
      errors.push(`${fileName}: File exceeds 4 MB limit (${formatFileSize(size)}).`);
      return;
    }

    const baseName = fileName.replace(/\.[^.]+$/, '') || fileName;
    docs.push({
      tempId: `tmp-doc-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      kind: guessDocumentKind(fileName),
      name: baseName,
      fileName,
      mimeType,
      size,
      uri: asset.uri,
      file: (asset as { file?: Blob | null }).file || null,
    });
  });

  return { docs, errors };
}
