import crypto from 'node:crypto';
import sharp from 'sharp';

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export class ImageValidationError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'ImageValidationError';
    this.statusCode = statusCode;
  }
}

export interface ProcessedImage {
  buffer: Buffer;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  width: number;
  height: number;
  sizeBytes: number;
  sha256: string;
}

function detectImageMimeFromMagicBytes(buf: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WEBP: RIFF....WEBP
  if (
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

/**
 * Validates size, MIME type, and magic-byte signature for an uploaded image,
 * then re-encodes via sharp to strip EXIF/GPS metadata and constrain dimensions.
 */
export async function validateAndProcessImage(
  rawBuffer: Buffer,
  declaredMimeType?: string,
): Promise<ProcessedImage> {
  if (!rawBuffer || rawBuffer.length === 0) {
    throw new ImageValidationError('Uploaded image is empty.', 400);
  }
  if (rawBuffer.length > MAX_IMAGE_BYTES) {
    throw new ImageValidationError(
      `Image exceeds maximum allowed size of ${MAX_IMAGE_BYTES / (1024 * 1024)} MB.`,
      413,
    );
  }

  const normalizedDeclared = declaredMimeType?.trim().toLowerCase();
  if (
    normalizedDeclared &&
    normalizedDeclared !== 'application/octet-stream' &&
    !ALLOWED_IMAGE_MIME_TYPES.has(normalizedDeclared)
  ) {
    throw new ImageValidationError(
      'Unsupported image MIME type. Only JPEG, PNG, and WebP images are accepted.',
      400,
    );
  }

  const detectedMime = detectImageMimeFromMagicBytes(rawBuffer);
  if (!detectedMime || !ALLOWED_IMAGE_MIME_TYPES.has(detectedMime)) {
    throw new ImageValidationError(
      'Unsupported image format. Only JPEG, PNG, and WebP images are accepted.',
      400,
    );
  }

  // Re-encode via sharp to strip EXIF/GPS metadata and resize large images before AI & storage
  let pipeline = sharp(rawBuffer)
    .rotate()
    .resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true });

  let outBuffer: Buffer;
  let outMime: 'image/jpeg' | 'image/png' | 'image/webp' = detectedMime;

  if (detectedMime === 'image/png') {
    outBuffer = await pipeline.png({ compressionLevel: 8 }).toBuffer();
  } else if (detectedMime === 'image/webp') {
    outBuffer = await pipeline.webp({ quality: 84 }).toBuffer();
  } else {
    outMime = 'image/jpeg';
    outBuffer = await pipeline.jpeg({ quality: 85, mozjpeg: true }).toBuffer();
  }

  const meta = await sharp(outBuffer).metadata();
  const sha256 = crypto.createHash('sha256').update(outBuffer).digest('hex');

  return {
    buffer: outBuffer,
    mimeType: outMime,
    width: meta.width ?? 0,
    height: meta.height ?? 0,
    sizeBytes: outBuffer.length,
    sha256,
  };
}
