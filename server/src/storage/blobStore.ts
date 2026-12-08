import fs from 'node:fs/promises';
import path from 'node:path';
import { Storage } from '@google-cloud/storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const DEFAULT_SUPABASE_STORAGE_BUCKET = 'trace-item-images';

export interface IBlobStore {
  init?(): Promise<void>;
  putObject(key: string, buffer: Buffer, mimeType: string): Promise<void>;
  getObject(key: string): Promise<{ buffer: Buffer; mimeType?: string } | null>;
  deleteObject(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
  createSignedUrl?(key: string, expiresInSeconds?: number): Promise<string>;
}

function sanitizeStorageKey(key: string): string {
  const normalized = key.trim().replace(/^\/+/, '').replace(/\\/g, '/');
  if (!normalized || normalized.includes('..') || normalized.includes('\0')) {
    throw new Error('Invalid storage object key.');
  }
  return normalized;
}

function isStorageNotFoundError(err: {
  message?: string;
  code?: string;
  status?: number;
  statusCode?: string | number;
}): boolean {
  const status = err.statusCode ?? err.status;
  if (status === 404 || status === '404') return true;
  if (err.code === 'NoSuchKey') return true;
  return /not found|no such key|object not found/i.test(err.message ?? '');
}

async function blobLikeToBuffer(data: unknown): Promise<{ buffer: Buffer; mimeType?: string }> {
  if (Buffer.isBuffer(data)) {
    return { buffer: data };
  }
  if (data instanceof Uint8Array) {
    return { buffer: Buffer.from(data.buffer, data.byteOffset, data.byteLength) };
  }
  if (data instanceof ArrayBuffer) {
    return { buffer: Buffer.from(data) };
  }
  if (data && typeof (data as Blob).arrayBuffer === 'function') {
    const blob = data as Blob;
    const ab = await blob.arrayBuffer();
    return {
      buffer: Buffer.from(ab),
      mimeType: blob.type || undefined,
    };
  }
  throw new Error('Unsupported download payload returned by storage backend.');
}

export class LocalBlobStore implements IBlobStore {
  private readonly baseDir: string;

  constructor(dataDir: string) {
    this.baseDir = path.join(dataDir, 'uploads');
  }

  private resolveSafePath(key: string): string {
    const cleaned = sanitizeStorageKey(key).replace(/[^a-zA-Z0-9._-]/g, '_');
    return path.join(this.baseDir, cleaned);
  }

  async putObject(key: string, buffer: Buffer): Promise<void> {
    await fs.mkdir(this.baseDir, { recursive: true });
    await fs.writeFile(this.resolveSafePath(key), buffer);
  }

  async getObject(key: string): Promise<{ buffer: Buffer } | null> {
    try {
      const buffer = await fs.readFile(this.resolveSafePath(key));
      return { buffer };
    } catch {
      return null;
    }
  }

  async deleteObject(key: string): Promise<void> {
    try {
      await fs.unlink(this.resolveSafePath(key));
    } catch {
      // ignore missing
    }
  }

  async exists(key: string): Promise<boolean> {
    try {
      await fs.access(this.resolveSafePath(key));
      return true;
    } catch {
      return false;
    }
  }
}

export class GcsBlobStore implements IBlobStore {
  private readonly storage: Storage;
  private readonly bucketName: string;

  constructor(bucketName: string, projectId?: string) {
    this.bucketName = bucketName;
    this.storage = new Storage(projectId ? { projectId } : {});
  }

  async putObject(key: string, buffer: Buffer, mimeType: string): Promise<void> {
    const file = this.storage.bucket(this.bucketName).file(sanitizeStorageKey(key));
    await file.save(buffer, {
      contentType: mimeType,
      resumable: false,
      metadata: {
        cacheControl: 'private, max-age=3600',
      },
    });
  }

  async getObject(key: string): Promise<{ buffer: Buffer; mimeType?: string } | null> {
    try {
      const file = this.storage.bucket(this.bucketName).file(sanitizeStorageKey(key));
      const [exists] = await file.exists();
      if (!exists) return null;
      const [buffer] = await file.download();
      const [metadata] = await file.getMetadata();
      return { buffer, mimeType: metadata.contentType };
    } catch {
      return null;
    }
  }

  async deleteObject(key: string): Promise<void> {
    try {
      await this.storage
        .bucket(this.bucketName)
        .file(sanitizeStorageKey(key))
        .delete({ ignoreNotFound: true });
    } catch {
      // ignore
    }
  }

  async exists(key: string): Promise<boolean> {
    try {
      const [exists] = await this.storage
        .bucket(this.bucketName)
        .file(sanitizeStorageKey(key))
        .exists();
      return Boolean(exists);
    } catch {
      return false;
    }
  }
}

export type SupabaseBlobStoreOptions =
  | {
      client: SupabaseClient;
      bucketName?: string;
    }
  | {
      supabaseUrl: string;
      supabaseSecretKey: string;
      bucketName?: string;
    };

export class SupabaseBlobStore implements IBlobStore {
  public readonly client: SupabaseClient;
  public readonly bucketName: string;

  constructor(options: SupabaseBlobStoreOptions) {
    const bucket = (options.bucketName ?? DEFAULT_SUPABASE_STORAGE_BUCKET).trim();
    if (!bucket) {
      throw new Error('FATAL: SupabaseBlobStore requires a non-empty bucketName.');
    }
    this.bucketName = bucket;

    if ('client' in options) {
      if (!options.client) {
        throw new Error('FATAL: SupabaseBlobStore requires a valid Supabase client.');
      }
      this.client = options.client;
    } else {
      if (!options.supabaseUrl || !options.supabaseSecretKey) {
        throw new Error(
          'FATAL: SupabaseBlobStore requires SUPABASE_URL and SUPABASE_SECRET_KEY.',
        );
      }
      this.client = createClient(options.supabaseUrl, options.supabaseSecretKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      });
    }
  }

  private bucket() {
    return this.client.storage.from(this.bucketName);
  }

  async init(): Promise<void> {
    const { data, error } = await this.client.storage.getBucket(this.bucketName);
    if (error || !data) {
      throw new Error(
        `FATAL: Supabase Storage bucket "${this.bucketName}" is unavailable or inaccessible (${error?.message ?? 'bucket not found'}). Refusing to fall back to local_disk.`,
      );
    }
    if (data.public) {
      throw new Error(
        `FATAL: Supabase Storage bucket "${this.bucketName}" must remain private (public=false). Refusing to operate on a public bucket.`,
      );
    }
  }

  async putObject(key: string, buffer: Buffer, mimeType: string): Promise<void> {
    const safeKey = sanitizeStorageKey(key);
    const { error } = await this.bucket().upload(safeKey, buffer, {
      contentType: mimeType,
      upsert: true,
      cacheControl: 'private, max-age=3600',
    });
    if (error) {
      throw new Error(`[SupabaseBlobStore:putObject] Failed to upload "${safeKey}": ${error.message}`);
    }
  }

  async getObject(key: string): Promise<{ buffer: Buffer; mimeType?: string } | null> {
    const safeKey = sanitizeStorageKey(key);
    const { data, error } = await this.bucket().download(safeKey);
    if (error) {
      if (isStorageNotFoundError(error as { message?: string; code?: string; status?: number; statusCode?: string | number })) {
        return null;
      }
      throw new Error(
        `[SupabaseBlobStore:getObject] Failed to read "${safeKey}": ${error.message}`,
      );
    }
    if (!data) return null;
    return blobLikeToBuffer(data);
  }

  async deleteObject(key: string): Promise<void> {
    const safeKey = sanitizeStorageKey(key);
    const { error } = await this.bucket().remove([safeKey]);
    if (
      error &&
      !isStorageNotFoundError(error as { message?: string; code?: string; status?: number; statusCode?: string | number })
    ) {
      throw new Error(
        `[SupabaseBlobStore:deleteObject] Failed to delete "${safeKey}": ${error.message}`,
      );
    }
  }

  async exists(key: string): Promise<boolean> {
    const safeKey = sanitizeStorageKey(key);
    const { data, error } = await this.bucket().exists(safeKey);
    if (error) {
      if (
        data === false &&
        isStorageNotFoundError(error as { message?: string; code?: string; status?: number; statusCode?: string | number })
      ) {
        return false;
      }
      throw new Error(
        `[SupabaseBlobStore:exists] Failed to check "${safeKey}": ${error.message}`,
      );
    }
    return Boolean(data);
  }

  /**
   * Generates a short-lived signed URL (<= 300s) for a private bucket object.
   * Never creates public URLs.
   */
  async createSignedUrl(key: string, expiresInSeconds = 60): Promise<string> {
    if (!Number.isFinite(expiresInSeconds) || expiresInSeconds < 1 || expiresInSeconds > 300) {
      throw new Error('Signed URL TTL must be between 1 and 300 seconds.');
    }
    const safeKey = sanitizeStorageKey(key);
    const { data, error } = await this.bucket().createSignedUrl(
      safeKey,
      Math.floor(expiresInSeconds),
    );
    if (error || !data?.signedUrl) {
      throw new Error(
        `[SupabaseBlobStore:createSignedUrl] Failed for "${safeKey}": ${error?.message ?? 'missing signedUrl'}`,
      );
    }
    return data.signedUrl;
  }
}
