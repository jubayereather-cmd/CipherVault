import jsQR from 'jsqr';

const MAX_QR_FILE_BYTES = 8 * 1024 * 1024;
const ALLOWED_MIME_PREFIXES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

export async function decodeQrFromImageFile(file: File): Promise<string> {
  if (!ALLOWED_MIME_PREFIXES.includes(file.type)) {
    throw new Error('Please choose a PNG, JPEG, WebP, or GIF image.');
  }
  if (file.size > MAX_QR_FILE_BYTES) {
    throw new Error('Image size must be under 8 MB.');
  }

  const bitmap = await createImageBitmap(file);
  try {
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Could not start image decoder.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);

    const imageData = ctx.getImageData(0, 0, width, height);
    const decoded = jsQR(imageData.data, width, height, {
      inversionAttempts: 'attemptBoth',
    });

    if (!decoded || !decoded.data) {
      throw new Error('No QR code found in this image. Try cropping closer to the QR square.');
    }

    return decoded.data;
  } finally {
    bitmap.close();
  }
}
