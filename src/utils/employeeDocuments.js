export const MAX_WORKER_DOCUMENT_BYTES = 4 * 1024 * 1024;
export const MAX_WORKER_PHOTO_BYTES = 512 * 1024;

// Passport size photo: 35mm x 45mm at 300 DPI.
const PASSPORT_PHOTO_WIDTH = 413;
const PASSPORT_PHOTO_HEIGHT = 531;
const DOCUMENT_MAX_DIMENSION = 1600;

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not process the selected image.'));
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

async function compressImageFile(file, { maxDimension, quality }) {
  const original = await readFileAsDataUrl(file);
  const image = await loadImage(original);
  const scale = Math.min(1, maxDimension / Math.max(image.width || 1, image.height || 1));
  const width = Math.max(1, Math.round((image.width || 1) * scale));
  const height = Math.max(1, Math.round((image.height || 1) * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not process the selected image.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}

export function formatFileSize(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${Math.round((value / 1024) * 10) / 10} KB`;
  return `${Math.round((value / (1024 * 1024)) * 10) / 10} MB`;
}

async function cropImageToPassportPhoto(file) {
  const original = await readFileAsDataUrl(file);
  const image = await loadImage(original);
  const imageWidth = image.width || 1;
  const imageHeight = image.height || 1;

  // Center-crop the source to the 35:45 passport ratio, then scale it to the
  // passport pixel size so the saved profile photo prints at 35mm x 45mm.
  const targetRatio = PASSPORT_PHOTO_WIDTH / PASSPORT_PHOTO_HEIGHT;
  let sourceWidth = imageWidth;
  let sourceHeight = imageHeight;
  if (imageWidth / imageHeight > targetRatio) {
    sourceWidth = Math.round(imageHeight * targetRatio);
  } else {
    sourceHeight = Math.round(imageWidth / targetRatio);
  }
  const sourceX = Math.max(0, Math.round((imageWidth - sourceWidth) / 2));
  const sourceY = Math.max(0, Math.round((imageHeight - sourceHeight) / 2));

  const canvas = document.createElement('canvas');
  canvas.width = PASSPORT_PHOTO_WIDTH;
  canvas.height = PASSPORT_PHOTO_HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not process the selected image.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, PASSPORT_PHOTO_WIDTH, PASSPORT_PHOTO_HEIGHT);
  context.drawImage(
    image,
    sourceX,
    sourceY,
    sourceWidth,
    sourceHeight,
    0,
    0,
    PASSPORT_PHOTO_WIDTH,
    PASSPORT_PHOTO_HEIGHT
  );
  return canvas.toDataURL('image/jpeg', 0.9);
}

export async function prepareWorkerPhoto(file) {
  if (!file?.type?.startsWith('image/')) {
    throw new Error('Photo must be a PNG, JPG, WebP or GIF image.');
  }
  const dataUrl = await cropImageToPassportPhoto(file);
  const size = estimateDataUrlBytes(dataUrl);
  if (size > MAX_WORKER_PHOTO_BYTES) {
    throw new Error('Photo is too large. Please use an image under 500 KB.');
  }
  return dataUrl;
}

export async function prepareWorkerDocument(file) {
  const isPdf = file?.type === 'application/pdf' || /\.pdf$/i.test(file?.name || '');
  if (isPdf) {
    if (file.size > MAX_WORKER_DOCUMENT_BYTES) {
      throw new Error('Each document must be 4 MB or smaller.');
    }
    const dataUrl = await readFileAsDataUrl(file);
    return {
      dataUrl,
      mimeType: 'application/pdf',
      size: file.size,
      fileName: file.name
    };
  }

  if (!file?.type?.startsWith('image/')) {
    throw new Error('Only image or PDF documents are allowed.');
  }

  const dataUrl = await compressImageFile(file, {
    maxDimension: DOCUMENT_MAX_DIMENSION,
    quality: 0.82
  });
  const size = estimateDataUrlBytes(dataUrl);
  if (size > MAX_WORKER_DOCUMENT_BYTES) {
    throw new Error('Each document must be 4 MB or smaller.');
  }
  return {
    dataUrl,
    mimeType: 'image/jpeg',
    size,
    fileName: `${file.name.replace(/\.[^.]+$/, '') || 'document'}.jpg`
  };
}
