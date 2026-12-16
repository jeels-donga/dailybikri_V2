import { uploadToS3IfEnabled } from './s3Upload.js';

export const MAX_PRODUCT_PHOTOS = 5;
export const MAX_PRODUCT_PHOTO_BYTES = 750 * 1024;
// The largest product photo on screen is 64 px (inventory form). 256 px covers
// high-density screens with headroom and cuts the stored payload about 4x.
export const MAX_PRODUCT_PHOTO_DIMENSION = 256;
const WEBP_BUDGET_BYTES = 240 * 1024;

function canEncodeWebp() {
  try {
    return document.createElement('canvas').toDataURL('image/webp').startsWith('data:image/webp');
  } catch {
    return false;
  }
}
const ALLOWED_IMAGE_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif'
]);

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Unable to process the selected image. Please try another file.'));
    image.src = dataUrl;
  });
}

function estimateDataUrlBytes(dataUrl) {
  const base64 = String(dataUrl || '').split(',')[1] || '';
  if (!base64) return 0;
  let padding = 0;
  if (base64.endsWith('==')) padding = 2;
  else if (base64.endsWith('=')) padding = 1;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

/**
 * Resize and compress a product image into a bounded raster data URI (<= 750 KB).
 * WebP is used when the browser can encode it; JPEG is the fallback.
 */
export async function prepareProductPhoto(file) {
  if (!file) throw new Error('No image file selected.');
  const fileType = String(file.type || '').toLowerCase();
  const isAllowedByExt = /\.(png|jpe?g|webp|gif)$/i.test(file.name || '');
  if (!ALLOWED_IMAGE_MIME.has(fileType) && !(fileType === '' && isAllowedByExt)) {
    throw new Error('Please upload a PNG, JPG, WebP, or GIF image.');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const image = await loadImage(rawDataUrl);

  const origW = Math.max(1, image.width || 1);
  const origH = Math.max(1, image.height || 1);
  const scale = Math.min(1, MAX_PRODUCT_PHOTO_DIMENSION / Math.max(origW, origH));
  const width = Math.max(1, Math.round(origW * scale));
  const height = Math.max(1, Math.round(origH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to process the selected image.');

  let outputDataUrl = '';
  ctx.drawImage(image, 0, 0, width, height);

  // WebP keeps transparency and is smaller than both PNG and JPEG.
  if (canEncodeWebp()) {
    const webpDataUrl = canvas.toDataURL('image/webp', 0.8);
    if (webpDataUrl.startsWith('data:image/webp')) {
      if (estimateDataUrlBytes(webpDataUrl) <= WEBP_BUDGET_BYTES) {
        outputDataUrl = webpDataUrl;
      } else {
        const smaller = canvas.toDataURL('image/webp', 0.6);
        if (smaller.startsWith('data:image/webp')) outputDataUrl = smaller;
      }
    }
  }

  if (!outputDataUrl && fileType === 'image/png') {
    const pngDataUrl = canvas.toDataURL('image/png');
    if (estimateDataUrlBytes(pngDataUrl) <= 280 * 1024) {
      outputDataUrl = pngDataUrl;
    }
  }

  if (!outputDataUrl) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0, width, height);
    outputDataUrl = canvas.toDataURL('image/jpeg', 0.82);
    if (estimateDataUrlBytes(outputDataUrl) > MAX_PRODUCT_PHOTO_BYTES) {
      outputDataUrl = canvas.toDataURL('image/jpeg', 0.62);
    }
  }

  if (estimateDataUrlBytes(outputDataUrl) > MAX_PRODUCT_PHOTO_BYTES) {
    throw new Error('Product photo is too large. Please choose a smaller image.');
  }

  return outputDataUrl;
}

export function normalizeProductPhotos(product) {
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

export async function prepareProductPhotos(files, currentCount = 0, maxCount = MAX_PRODUCT_PHOTOS, options = {}) {
  const list = Array.from(files || []).filter(Boolean);
  const room = Math.max(0, maxCount - Math.max(0, Number(currentCount) || 0));
  if (room <= 0) {
    return { photos: [], skippedExtra: list.length, error: '' };
  }
  const selected = list.slice(0, room);
  const skippedExtra = Math.max(0, list.length - room);
  const photos = [];
  let error = '';
  for (const file of selected) {
    try {
      const preparedDataUrl = await prepareProductPhoto(file);
      const uploaded = await uploadToS3IfEnabled({
        scope: 'product_photo',
        dataUrl: preparedDataUrl,
        fileName: file?.name || 'product.webp',
        token: options?.token || ''
      });
      photos.push(uploaded.directUpload ? uploaded.previewUrl : preparedDataUrl);
    } catch (err) {
      if (!error) error = err?.message || 'Unable to process the selected image. Please try another file.';
    }
  }
  return { photos, skippedExtra, error };
}
