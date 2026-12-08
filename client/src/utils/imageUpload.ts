const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB backend cap
const VERCEL_SAFE_TARGET_BYTES = 3.5 * 1024 * 1024; // Keep well below Vercel's 4.5 MB request cap

/**
 * Validates image type & max size client-side and optimizes large (>3.5 MB) photos
 * using canvas resizing so uploads stay comfortably within serverless payload limits.
 */
export async function prepareImageForUpload(file: File): Promise<File> {
  if (file.type && !ALLOWED_TYPES.has(file.type.toLowerCase())) {
    throw new Error('Unsupported image format. Please choose a JPEG, PNG, or WebP file.');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('Image exceeds the maximum 10 MB upload limit.');
  }
  if (file.size <= VERCEL_SAFE_TARGET_BYTES) {
    return file;
  }

  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
    return file;
  }

  try {
    const bitmap = await createImageBitmap(file);
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const targetWidth = Math.max(1, Math.round(bitmap.width * scale));
    const targetHeight = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return file;
    }

    ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
    bitmap.close();

    const outMime = file.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, outMime, 0.84),
    );
    if (!blob || blob.size >= file.size) {
      return file;
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'upload';
    const ext = outMime === 'image/webp' ? 'webp' : 'jpg';
    return new File([blob], `${baseName}.${ext}`, { type: outMime });
  } catch {
    return file;
  }
}
