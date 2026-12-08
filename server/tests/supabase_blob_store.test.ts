import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig, resolveStorageProvider } from '../src/config/env.js';
import { ensureDemoSeeded } from '../src/seed/demoSeed.js';
import {
  DEFAULT_SUPABASE_STORAGE_BUCKET,
  LocalBlobStore,
  SupabaseBlobStore,
} from '../src/storage/blobStore.js';
import { LocalRepository } from '../src/storage/localRepository.js';
import { MAX_IMAGE_BYTES } from '../src/utils/imageProcessor.js';

interface StoredObj {
  buffer: Buffer;
  contentType: string;
  cacheControl?: string;
}

function createMockSupabaseStorageClient(options: {
  bucketExists?: boolean;
  bucketPublic?: boolean;
  failUpload?: boolean;
  failDownload?: boolean;
  bucketName?: string;
} = {}) {
  const bucketName = options.bucketName ?? DEFAULT_SUPABASE_STORAGE_BUCKET;
  const bucketExists = options.bucketExists ?? true;
  const bucketPublic = options.bucketPublic ?? false;
  const objects = new Map<string, StoredObj>();
  let getPublicUrlCalled = false;

  const client = {
    storage: {
      getBucket: async (id: string) => {
        if (!bucketExists || id !== bucketName) {
          return { data: null, error: { message: 'Bucket not found', statusCode: '404' } };
        }
        return {
          data: {
            id: bucketName,
            name: bucketName,
            owner: '',
            public: bucketPublic,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
          error: null,
        };
      },
      from: (id: string) => {
        const ensureBucket = () =>
          bucketExists && id === bucketName
            ? null
            : { message: 'Bucket not found', statusCode: '404', code: 'NoSuchBucket' };

        return {
          upload: async (
            objPath: string,
            fileBody: Buffer,
            fileOptions?: { contentType?: string; cacheControl?: string; upsert?: boolean },
          ) => {
            const bErr = ensureBucket();
            if (bErr) return { data: null, error: bErr };
            if (options.failUpload) {
              return { data: null, error: { message: 'Storage upstream error', statusCode: '503' } };
            }
            if (!fileOptions?.upsert && objects.has(objPath)) {
              return { data: null, error: { message: 'The resource already exists', statusCode: '409' } };
            }
            objects.set(objPath, {
              buffer: Buffer.from(fileBody),
              contentType: fileOptions?.contentType ?? 'application/octet-stream',
              cacheControl: fileOptions?.cacheControl,
            });
            return { data: { id: 'obj_1', path: objPath, fullPath: `${id}/${objPath}` }, error: null };
          },
          download: async (objPath: string) => {
            const bErr = ensureBucket();
            if (bErr) return { data: null, error: bErr };
            if (options.failDownload) {
              return { data: null, error: { message: 'Gateway timeout', statusCode: '504' } };
            }
            const entry = objects.get(objPath);
            if (!entry) {
              return { data: null, error: { message: 'Object not found', statusCode: '404' } };
            }
            const blob = new Blob([new Uint8Array(entry.buffer)], { type: entry.contentType });
            return { data: blob, error: null };
          },
          remove: async (paths: string[]) => {
            const bErr = ensureBucket();
            if (bErr) return { data: null, error: bErr };
            const removed: Array<{ name: string }> = [];
            for (const p of paths) {
              if (objects.delete(p)) removed.push({ name: p });
            }
            return { data: removed, error: null };
          },
          exists: async (objPath: string) => {
            const bErr = ensureBucket();
            if (bErr) return { data: false, error: bErr };
            if (!objects.has(objPath)) {
              return { data: false, error: { message: 'Not found', statusCode: '404', code: 'NoSuchKey' } };
            }
            return { data: true, error: null };
          },
          createSignedUrl: async (objPath: string, expiresIn: number) => {
            const bErr = ensureBucket();
            if (bErr) return { data: null, error: bErr };
            if (!objects.has(objPath)) {
              return { data: null, error: { message: 'Object not found', statusCode: '404' } };
            }
            return {
              data: {
                signedUrl: `https://example.supabase.co/storage/v1/object/sign/${id}/${objPath}?token=short_${expiresIn}`,
              },
              error: null,
            };
          },
          getPublicUrl: () => {
            getPublicUrlCalled = true;
            throw new Error('getPublicUrl MUST NEVER be called for private bucket!');
          },
        };
      },
    },
  };

  return {
    client: client as any,
    objects,
    wasGetPublicUrlCalled: () => getPublicUrlCalled,
  };
}

async function makeSampleImage(format: 'png' | 'jpeg' | 'webp'): Promise<Buffer> {
  const img = sharp({
    create: {
      width: 64,
      height: 64,
      channels: 3,
      background: { r: 24, g: 72, b: 140 },
    },
  });
  if (format === 'jpeg') return img.jpeg().toBuffer();
  if (format === 'webp') return img.webp().toBuffer();
  return img.png().toBuffer();
}

describe('SupabaseBlobStore & Phase 2 Storage Integration', () => {
  it('enforces STORAGE_MODE configuration without falling back to local_disk when supabase is selected', () => {
    expect(() =>
      loadConfig({
        nodeEnv: 'development',
        persistenceSelector: 'local_json',
        storageSelector: 'supabase',
        supabaseUrl: '',
        supabaseSecretKey: '',
      }),
    ).toThrow(/STORAGE_MODE=supabase requires/);

    expect(() =>
      loadConfig({
        nodeEnv: 'development',
        persistenceSelector: 'local_json',
        storageSelector: 'supabase',
        supabaseUrl: 'https://example.supabase.co',
        supabaseSecretKey: '',
      }),
    ).toThrow(/STORAGE_MODE=supabase requires/);

    expect(() =>
      loadConfig({
        nodeEnv: 'development',
        persistenceSelector: 'local_json',
        storageSelector: 'supabase',
        supabaseUrl: 'https://example.supabase.co',
        supabaseSecretKey: 'sb_secret_test',
        supabaseStorageBucket: '',
      }),
    ).toThrow(/STORAGE_MODE=supabase requires/);

    const supaCfg = loadConfig({
      nodeEnv: 'development',
      persistenceSelector: 'local_json',
      storageSelector: 'supabase',
      supabaseUrl: 'https://example.supabase.co',
      supabaseSecretKey: 'sb_secret_test',
    });
    expect(supaCfg.supabaseStorageBucket).toBe('trace-item-images');
    expect(resolveStorageProvider(supaCfg)).toBe('supabase');

    const localCfg = loadConfig({
      nodeEnv: 'development',
      persistenceSelector: 'local_json',
      storageSelector: 'local_disk',
    });
    expect(resolveStorageProvider(localCfg)).toBe('local_disk');
  });

  it('implements putObject, getObject, exists, deleteObject, private bucket verification, and short-lived signed URLs', async () => {
    // Fails clearly when bucket does not exist
    const missingMock = createMockSupabaseStorageClient({ bucketExists: false });
    const missingStore = new SupabaseBlobStore({
      client: missingMock.client,
      bucketName: 'trace-item-images',
    });
    await expect(missingStore.init()).rejects.toThrow(/unavailable or inaccessible/i);

    // Missing bucket fails during createApp startup and never silently falls back
    const missingDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trace-missing-bucket-'));
    try {
      const missingRepo = new LocalRepository(missingDir);
      await expect(
        createApp({
          config: {
            nodeEnv: 'test',
            persistenceSelector: 'local_json',
            storageSelector: 'supabase',
            supabaseUrl: 'https://example.supabase.co',
            supabaseSecretKey: 'sb_secret_test',
          },
          repo: missingRepo,
          blobStore: missingStore,
          skipSeed: true,
        }),
      ).rejects.toThrow(/unavailable or inaccessible/i);
    } finally {
      await fs.rm(missingDir, { recursive: true, force: true });
    }

    // Fails clearly if bucket is public
    const publicMock = createMockSupabaseStorageClient({ bucketExists: true, bucketPublic: true });
    const publicStore = new SupabaseBlobStore({
      client: publicMock.client,
      bucketName: 'trace-item-images',
    });
    await expect(publicStore.init()).rejects.toThrow(/must remain private/i);

    // Works when bucket exists and is private
    const mock = createMockSupabaseStorageClient({ bucketExists: true, bucketPublic: false });
    const store = new SupabaseBlobStore({ client: mock.client });
    expect(store.bucketName).toBe('trace-item-images');
    await store.init();

    const png = await makeSampleImage('png');
    expect(await store.exists('sample/test.png')).toBe(false);
    expect(await store.getObject('sample/test.png')).toBeNull();

    await store.putObject('sample/test.png', png, 'image/png');
    expect(await store.exists('sample/test.png')).toBe(true);
    expect(mock.objects.get('sample/test.png')?.cacheControl).toBe('private, max-age=3600');

    const loaded = await store.getObject('sample/test.png');
    expect(loaded).not.toBeNull();
    expect(loaded!.buffer.equals(png)).toBe(true);
    expect(loaded!.mimeType).toBe('image/png');

    // Short-lived signed URL allowed up to 300s; rejects excessive TTL; never calls getPublicUrl
    const signed = await store.createSignedUrl('sample/test.png', 60);
    expect(signed).toContain('token=short_60');
    await expect(store.createSignedUrl('sample/test.png', 3600)).rejects.toThrow(/between 1 and 300/);
    expect(mock.wasGetPublicUrlCalled()).toBe(false);

    // Delete & repeat delete
    await store.deleteObject('sample/test.png');
    expect(await store.exists('sample/test.png')).toBe(false);
    expect(await store.getObject('sample/test.png')).toBeNull();
    await store.deleteObject('sample/test.png');

    // Path traversal rejected
    await expect(store.putObject('../escape.png', png, 'image/png')).rejects.toThrow(/Invalid storage object key/);
  });

  it('preserves LocalBlobStore put/get/exists/delete operations in isolated temp storage', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trace-local-blob-'));
    try {
      const localStore = new LocalBlobStore(tmpDir);
      const jpeg = await makeSampleImage('jpeg');
      expect(await localStore.exists('test.jpg')).toBe(false);
      await localStore.putObject('test.jpg', jpeg);
      expect(await localStore.exists('test.jpg')).toBe(true);
      const readBack = await localStore.getObject('test.jpg');
      expect(readBack?.buffer.equals(jpeg)).toBe(true);
      await localStore.deleteObject('test.jpg');
      expect(await localStore.exists('test.jpg')).toBe(false);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('handles full API upload/read workflow, MIME/10MB validation, private authz, and orphaned blob cleanup', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trace-supa-storage-e2e-'));
    try {
      const mockStorage = createMockSupabaseStorageClient();
      const blobStore = new SupabaseBlobStore({
        client: mockStorage.client,
        bucketName: 'trace-item-images',
      });
      const repo = new LocalRepository(tmpDir);
      await repo.init();
      await ensureDemoSeeded(repo, blobStore, true);

      const { app } = await createApp({
        config: {
          nodeEnv: 'test',
          demoModeEnabled: true,
          persistenceSelector: 'local_json',
          storageSelector: 'supabase',
          supabaseUrl: 'https://example.supabase.co',
          supabaseSecretKey: 'sb_secret_super_secret_never_leak',
          localDataDir: tmpDir,
        },
        repo,
        blobStore,
        skipSeed: true,
      });

      // Health & system status report storageMode='supabase' and never expose secrets
      const statusRes = await request(app).get('/api/system/status').expect(200);
      expect(statusRes.body.storageMode).toBe('supabase');
      expect(JSON.stringify(statusRes.body)).not.toContain('sb_secret_');

      // Authenticate finder (Marcus)
      const finderAgent = request.agent(app);
      await finderAgent
        .post('/api/auth/demo-switch')
        .send({ personaId: 'user_demo_marcus' })
        .expect(200);

      // 1. Valid WebP upload persists object in SupabaseBlobStore & storageProvider='supabase' in DB
      const webpBuf = await makeSampleImage('webp');
      const foundRes = await finderAgent
        .post('/api/reports/found')
        .field('category', 'accessories')
        .field('title', 'Titanium Smart Watch')
        .field('description', 'Found near the engineering cafe counter')
        .field('color', 'silver')
        .field('brand', 'Garmin')
        .field('distinctiveMarks', 'Small scratch near crown')
        .field('locationName', 'Engineering Cafe')
        .field('foundAt', new Date().toISOString())
        .field('custodyLocation', 'Campus Security Desk')
        .attach('photo', webpBuf, { filename: 'watch.webp', contentType: 'image/webp' })
        .expect(201);

      const imageId: string = foundRes.body.report.imageIds[0];
      expect(imageId).toBeTruthy();
      const imgRec = await repo.getItemImageById(imageId);
      expect(imgRec?.storageProvider).toBe('supabase');
      expect(imgRec?.mimeType).toBe('image/webp');
      expect(await blobStore.exists(imgRec!.storageKey)).toBe(true);

      // 2. Private access authorization rules on GET /api/images/:id
      // Unauthenticated -> 401
      await request(app).get(`/api/images/${imageId}`).expect(401);

      // Register an unrelated user with zero reports/matches -> 403
      const unrelatedAgent = request.agent(app);
      await unrelatedAgent
        .post('/api/auth/register')
        .send({
          displayName: 'Unrelated User',
          email: 'unrelated.viewer@campus.edu',
          password: 'StrongPassword123!',
        })
        .expect(201);
      await unrelatedAgent.get(`/api/images/${imageId}`).expect(403);

      // Claimant uploads a lost-item reference photo; another user (Marcus) is denied -> 403
      const mayaAgent = request.agent(app);
      await mayaAgent
        .post('/api/auth/demo-switch')
        .send({ personaId: 'user_demo_maya' })
        .expect(200);
      const lostRes = await mayaAgent
        .post('/api/reports/lost')
        .field('category', 'electronics')
        .field('title', 'Lost Calculator')
        .field('publicDescription', 'Graphing calculator lost in math building')
        .field('color', 'black')
        .field('locationName', 'Math Building')
        .field('occurredAt', new Date().toISOString())
        .field('privateVerificationTraits', 'Initials ML etched inside battery cover')
        .attach('photo', await makeSampleImage('png'), {
          filename: 'calc.png',
          contentType: 'image/png',
        })
        .expect(201);
      const lostImageId: string = lostRes.body.report.imageIds[0];
      await finderAgent.get(`/api/images/${lostImageId}`).expect(403);
      await mayaAgent.get(`/api/images/${lostImageId}`).expect(200);

      // Finder (uploader) -> 200 with private cache headers
      const imgResp = await finderAgent.get(`/api/images/${imageId}`).expect(200);
      expect(imgResp.headers['content-type']).toContain('image/webp');
      expect(imgResp.headers['cache-control']).toBe('private, max-age=3600');
      expect(imgResp.headers['x-content-type-options']).toBe('nosniff');

      // Moderator -> 200
      const modAgent = request.agent(app);
      await modAgent
        .post('/api/auth/demo-switch')
        .send({ personaId: 'user_demo_mod' })
        .expect(200);
      await modAgent.get(`/api/images/${imageId}`).expect(200);
      await modAgent.get(`/api/images/${lostImageId}`).expect(200);

      // 3. Reject invalid MIME types (SVG and spoofed PNG header) without storing blobs or DB rows
      const countBeforeInvalid = mockStorage.objects.size;
      const foundCountBefore = (await repo.listFoundReports()).length;
      const lostCountBefore = (await repo.listLostReports()).length;
      const createImageSpy = vi.spyOn(repo, 'createItemImage');

      await finderAgent
        .post('/api/reports/found')
        .field('category', 'bag')
        .field('title', 'Invalid SVG test')
        .field('description', 'Should fail MIME validation cleanly')
        .field('color', 'blue')
        .field('locationName', 'Library')
        .field('foundAt', new Date().toISOString())
        .attach('photo', Buffer.from('<svg></svg>'), {
          filename: 'bad.svg',
          contentType: 'image/svg+xml',
        })
        .expect(400);

      await finderAgent
        .post('/api/reports/lost')
        .field('category', 'bag')
        .field('title', 'Spoofed PNG test')
        .field('publicDescription', 'Text bytes disguised with PNG mime type')
        .field('color', 'black')
        .field('locationName', 'Library')
        .field('occurredAt', new Date().toISOString())
        .field('privateVerificationTraits', 'Red keychain inside pocket')
        .attach('photo', Buffer.from('not-actually-a-png-file-header-at-all'), {
          filename: 'fake.png',
          contentType: 'image/png',
        })
        .expect(400);

      expect(mockStorage.objects.size).toBe(countBeforeInvalid);
      expect(createImageSpy).not.toHaveBeenCalled();
      expect((await repo.listFoundReports()).length).toBe(foundCountBefore);
      expect((await repo.listLostReports()).length).toBe(lostCountBefore);

      // 4. Reject oversized image (> 10 MB) with 413 and zero stored objects
      const oversized = Buffer.alloc(MAX_IMAGE_BYTES + 1024, 0xff);
      oversized[0] = 0xff;
      oversized[1] = 0xd8;
      oversized[2] = 0xff;
      const bigRes = await finderAgent
        .post('/api/reports/found')
        .field('category', 'bag')
        .field('title', 'Too big photo')
        .field('description', 'Exceeds 10 MB limit')
        .field('color', 'blue')
        .field('locationName', 'Library')
        .field('foundAt', new Date().toISOString())
        .attach('photo', oversized, { filename: 'huge.jpg', contentType: 'image/jpeg' })
        .expect(413);
      expect(bigRes.body.error).toMatch(/10 MB/);
      expect(mockStorage.objects.size).toBe(countBeforeInvalid);
      expect(createImageSpy).not.toHaveBeenCalled();

      // 5. Storage upload failure creates zero DB records
      const jpegBuf = await makeSampleImage('jpeg');
      const putSpy = vi.spyOn(blobStore, 'putObject').mockRejectedValueOnce(new Error('Bucket write timeout'));
      await finderAgent
        .post('/api/reports/found')
        .field('category', 'keys')
        .field('title', 'Keyring')
        .field('description', 'Brass keys on blue lanyard')
        .field('color', 'blue')
        .field('locationName', 'Student Center')
        .field('foundAt', new Date().toISOString())
        .attach('photo', jpegBuf, { filename: 'keys.jpg', contentType: 'image/jpeg' })
        .expect(500);
      putSpy.mockRestore();
      expect(createImageSpy).not.toHaveBeenCalled();
      expect((await repo.listFoundReports()).length).toBe(foundCountBefore);
      expect(mockStorage.objects.size).toBe(countBeforeInvalid);

      // 6. DB persistence failure after storage upload cleans up uploaded blob (no orphaned object!)
      const dbFailSpy = vi.spyOn(repo, 'createFoundReport').mockRejectedValueOnce(new Error('DB write failed'));
      const deleteSpy = vi.spyOn(blobStore, 'deleteObject');
      await finderAgent
        .post('/api/reports/found')
        .field('category', 'keys')
        .field('title', 'Cleanup Test Keyring')
        .field('description', 'Should clean up blob on DB failure')
        .field('color', 'silver')
        .field('locationName', 'Student Center')
        .field('foundAt', new Date().toISOString())
        .attach('photo', jpegBuf, { filename: 'cleanup.jpg', contentType: 'image/jpeg' })
        .expect(500);
      dbFailSpy.mockRestore();
      expect(deleteSpy).toHaveBeenCalledTimes(1);
      expect(mockStorage.objects.size).toBe(countBeforeInvalid);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('validates SQL migrations allow storage_provider = supabase', async () => {
    const sql001 = await fs.readFile(
      path.resolve(process.cwd(), 'supabase/migrations/001_initial_schema.sql'),
      'utf8',
    );
    const sql003 = await fs.readFile(
      path.resolve(process.cwd(), 'supabase/migrations/003_storage_provider_supabase.sql'),
      'utf8',
    );
    for (const sql of [sql001, sql003]) {
      expect(sql).toMatch(/CHECK\s*\(\s*storage_provider\s+IN\s*\(\s*'supabase'\s*,\s*'gcs'\s*,\s*'local'\s*\)\s*\)/i);
    }
  });
});
