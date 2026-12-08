import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import type { PersistenceProvider, StorageProvider } from '@trace/shared';
import { InvestigationOrchestrator } from './agents/orchestrator.js';
import {
  loadConfig,
  resolvePersistenceProvider,
  resolveStorageProvider,
  type AppConfig,
} from './config/env.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { createApiRouter } from './routes/api.js';
import { ensureDemoSeeded } from './seed/demoSeed.js';
import {
  GcsBlobStore,
  LocalBlobStore,
  SupabaseBlobStore,
  type IBlobStore,
} from './storage/blobStore.js';
import { FirestoreRepository } from './storage/firestoreRepository.js';
import { LocalRepository } from './storage/localRepository.js';
import type { IRepository } from './storage/repository.js';
import { SupabaseRepository } from './storage/supabaseRepository.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface TraceAppContext {
  app: express.Express;
  config: AppConfig;
  repo: IRepository;
  blobStore: IBlobStore;
  orchestrator: InvestigationOrchestrator;
  persistenceMode: PersistenceProvider;
  storageMode: StorageProvider;
}

export async function createApp(options: {
  config?: Partial<AppConfig>;
  repo?: IRepository;
  blobStore?: IBlobStore;
  skipSeed?: boolean;
} = {}): Promise<TraceAppContext> {
  const config = loadConfig(options.config);

  let persistenceMode: PersistenceProvider;
  let repo: IRepository;

  if (options.repo) {
    repo = options.repo;
    persistenceMode =
      options.repo instanceof SupabaseRepository
        ? 'supabase'
        : options.repo instanceof FirestoreRepository
          ? 'firestore'
          : 'local_json';
  } else {
    persistenceMode = resolvePersistenceProvider(config);
    if (config.nodeEnv === 'production' && persistenceMode === 'local_json') {
      throw new Error(
        'FATAL: local_json persistence is disallowed when NODE_ENV=production. Configure PERSISTENCE_MODE=supabase (or firestore).',
      );
    }
    if (persistenceMode === 'supabase') {
      repo = new SupabaseRepository(config.supabaseUrl, config.supabaseSecretKey);
    } else if (persistenceMode === 'firestore') {
      repo = new FirestoreRepository(config.googleCloudProject, config.firestoreDatabaseId);
    } else {
      repo = new LocalRepository(config.localDataDir);
    }
  }

  let storageMode: StorageProvider;
  let blobStore: IBlobStore;

  if (options.blobStore) {
    blobStore = options.blobStore;
    storageMode =
      options.blobStore instanceof SupabaseBlobStore
        ? 'supabase'
        : options.blobStore instanceof GcsBlobStore
          ? 'gcs'
          : 'local_disk';
  } else {
    storageMode = resolveStorageProvider(config);
    if (config.nodeEnv === 'production' && storageMode === 'local_disk') {
      throw new Error(
        'FATAL: local_disk storage is disallowed when NODE_ENV=production. Configure STORAGE_MODE=supabase (or gcs).',
      );
    }
    if (storageMode === 'supabase') {
      blobStore =
        repo instanceof SupabaseRepository
          ? new SupabaseBlobStore({
              client: repo.client,
              bucketName: config.supabaseStorageBucket,
            })
          : new SupabaseBlobStore({
              supabaseUrl: config.supabaseUrl,
              supabaseSecretKey: config.supabaseSecretKey,
              bucketName: config.supabaseStorageBucket,
            });
    } else if (storageMode === 'gcs') {
      blobStore = new GcsBlobStore(config.gcsBucketName, config.googleCloudProject);
    } else {
      blobStore = new LocalBlobStore(config.localDataDir);
    }
  }

  await repo.init();
  await blobStore.init?.();
  if (!options.skipSeed && config.demoModeEnabled) {
    await ensureDemoSeeded(repo, blobStore, false);
  }

  const orchestrator = new InvestigationOrchestrator(repo, blobStore, config);

  const app = express();
  app.set('trust proxy', 1);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          connectSrc: ["'self'"],
          upgradeInsecureRequests: null,
        },
      },
    }),
  );
  app.use(
    cors({
      origin:
        config.nodeEnv === 'development'
          ? /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/
          : config.corsAllowedOrigin || false,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use(cookieParser());
  app.use(createAuthMiddleware(repo, config));

  app.use(
    '/api',
    createApiRouter({ repo, blobStore, orchestrator, config, persistenceMode, storageMode }),
  );

  // Production static SPA serving (single Cloud Run container)
  const clientDistPath = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDistPath)) {
    app.use(express.static(clientDistPath));
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path === '/api' || req.path.startsWith('/api/')) return next();
      return res.sendFile(path.join(clientDistPath, 'index.html'));
    });
  }

  // Global error handler
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    const status = (err as { status?: number }).status || 500;
    const message =
      config.nodeEnv === 'production' && status === 500
        ? 'Internal server error'
        : err.message || 'Unexpected error';
    res.status(status).json({ error: message });
  });

  return { app, config, repo, blobStore, orchestrator, persistenceMode, storageMode };
}
