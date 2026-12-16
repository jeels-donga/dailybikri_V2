import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { File } from 'expo-file-system';
import { uploadFileToS3IfEnabled } from './s3Upload';

export const MAX_PRODUCT_PHOTOS = 5;
export const MAX_PRODUCT_PHOTO_BYTES = 750 * 1024;
const MAX_WEB_DIMENSION = 256;

function estimateBase64Bytes(base64: string): number {
  if (!base64) return 0;
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

function estimateDataUrlBytes(dataUrl: string): number {
  return estimateBase64Bytes(String(dataUrl || '').split(',')[1] || '');
}

async function compressWebImageUri(uri: string): Promise<string> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return uri;
  }
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not load selected image.'));
    el.src = uri;
  });

  const origW = Math.max(1, img.width || 1);
  const origH = Math.max(1, img.height || 1);
  const scale = Math.min(1, MAX_WEB_DIMENSION / Math.max(origW, origH));
  const width = Math.max(1, Math.round(origW * scale));
  const height = Math.max(1, Math.round(origH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return uri;
  ctx.drawImage(img, 0, 0, width, height);

  // WebP keeps transparency and is smaller; JPEG is the fallback.
  let out = '';
  try {
    const webp = canvas.toDataURL('image/webp', 0.8);
    if (webp.startsWith('data:image/webp')) out = webp;
  } catch {
    out = '';
  }
  if (!out) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    out = canvas.toDataURL('image/jpeg', 0.8);
    if (estimateDataUrlBytes(out) > MAX_PRODUCT_PHOTO_BYTES) {
      out = canvas.toDataURL('image/jpeg', 0.6);
    }
  }
  return out;
}

function normalizeMime(rawMime?: string | null): string {
  const clean = String(rawMime || '').trim().toLowerCase();
  if (clean === 'image/png' || clean === 'image/webp' || clean === 'image/gif' || clean === 'image/jpeg') {
    return clean;
  }
  if (clean === 'image/jpg') return 'image/jpeg';
  return 'image/jpeg';
}

export function normalizeProductPhotos(
  product?: { photoUrl?: string; photoUrls?: string[] } | null
): string[] {
  if (!product || typeof product !== 'object') return [];
  if (Array.isArray(product.photoUrls) && product.photoUrls.length > 0) {
    return product.photoUrls
      .map((url) => String(url || '').trim())
      .filter(Boolean)
      .slice(0, MAX_PRODUCT_PHOTOS);
  }
  const single = String(product.photoUrl || '').trim();
  return single ? [single] : [];
}

async function assetToProductDataUrl(asset: ImagePicker.ImagePickerAsset): Promise<string | null> {
  if (Platform.OS === 'web' && asset.uri) {
    const compressed = await compressWebImageUri(asset.uri);
    if (compressed.startsWith('data:image/') && estimateDataUrlBytes(compressed) <= MAX_PRODUCT_PHOTO_BYTES) {
      return compressed;
    }
  }

  if (asset.base64) {
    const size = estimateBase64Bytes(asset.base64);
    if (size > MAX_PRODUCT_PHOTO_BYTES) {
      throw new Error('Product photo is too large. Please choose a smaller image.');
    }
    return `data:${normalizeMime(asset.mimeType)};base64,${asset.base64}`;
  }

  if (asset.uri) {
    if (asset.uri.startsWith('data:image/')) {
      if (estimateDataUrlBytes(asset.uri) > MAX_PRODUCT_PHOTO_BYTES) {
        throw new Error('Product photo is too large. Please choose a smaller image.');
      }
      return asset.uri;
    }
    const base64 = await new File(asset.uri).base64();
    if (estimateBase64Bytes(base64) > MAX_PRODUCT_PHOTO_BYTES) {
      throw new Error('Product photo is too large. Please choose a smaller image.');
    }
    return `data:${normalizeMime(asset.mimeType)};base64,${base64}`;
  }

  return null;
}

export async function pickProductPhotos(
  source: 'gallery' | 'camera',
  remainingSlots: number = MAX_PRODUCT_PHOTOS
): Promise<{ photos: string[]; skippedExtra: number; errors: string[] }> {
  const limit = Math.max(0, Math.floor(Number(remainingSlots) || 0));
  if (limit <= 0) {
    return { photos: [], skippedExtra: 0, errors: [] };
  }

  if (source === 'camera' && Platform.OS !== 'web') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      throw new Error('Camera permission is required to take a product photo.');
    }
  }

  const isCamera = source === 'camera' && Platform.OS !== 'web';
  const options: ImagePicker.ImagePickerOptions = isCamera
    ? {
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.4,
        base64: true,
      }
    : {
        mediaTypes: ['images'],
        allowsEditing: false,
        allowsMultipleSelection: true,
        selectionLimit: limit,
        orderedSelection: true,
        quality: 0.4,
        base64: true,
      };

  const result = isCamera
    ? await ImagePicker.launchCameraAsync(options)
    : await ImagePicker.launchImageLibraryAsync(options);

  if (result.canceled || !result.assets?.length) {
    return { photos: [], skippedExtra: 0, errors: [] };
  }

  const skippedExtra = Math.max(0, result.assets.length - limit);
  const selectedAssets = result.assets.slice(0, limit);
  const photos: string[] = [];
  const errors: string[] = [];

  for (const asset of selectedAssets) {
    try {
      const dataUrl = await assetToProductDataUrl(asset);
      if (dataUrl) {
        const uploaded = await uploadFileToS3IfEnabled({
          scope: 'product_photo',
          dataUrl,
          fileName: asset.fileName || 'product.jpg',
          mimeType: normalizeMime(asset.mimeType),
        });
        photos.push(uploaded.directUpload && uploaded.previewUrl ? uploaded.previewUrl : dataUrl);
      }
    } catch (err) {
      errors.push(
        err instanceof Error && err.message
          ? err.message
          : 'Unable to process the selected image. Please try another file.'
      );
    }
  }

  return { photos, skippedExtra, errors };
}

export async function pickProductPhoto(source: 'gallery' | 'camera'): Promise<string | null> {
  const { photos, errors } = await pickProductPhotos(source, 1);
  if (photos[0]) return photos[0];
  if (errors[0]) throw new Error(errors[0]);
  return null;
}
