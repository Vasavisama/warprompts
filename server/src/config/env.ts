import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PersistenceProvider, StorageProvider, SystemStatus } from '@trace/shared';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load env reliably whether launched from repo root (c:\warprompts) or server/ (c:\warprompts\server)
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '..', '.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

export type PersistenceSelector = PersistenceProvider | 'auto';
export type StorageSelector = StorageProvider | 'auto';

export interface AppConfig {
  port: number;
  nodeEnv: string;
  sessionSecret: string;
  corsAllowedOrigin: string;
  demoModeEnabled: boolean;
  allowDemoResetInProd: boolean;
  geminiApiKey: string;
  geminiModel: string;
  googleCloudProject: string;
  firestoreDatabaseId: string;
  gcsBucketName: string;
  supabaseUrl: string;
  supabaseSecretKey: string;
  supabaseStorageBucket: string;
  persistenceSelector: PersistenceSelector;
  storageSelector: StorageSelector;
  localDataDir: string;
}

const DEV_FALLBACK_SECRET = 'trace-dev-session-secret-change-in-prod';
const PLACEHOLDER_SECRETS = new Set([
  '',
  DEV_FALLBACK_SECRET,
  'change-me-to-a-strong-random-32-char-secret',
]);

function parseSelector(raw: string | undefined): PersistenceSelector {
  const val = (raw || 'auto').trim().toLowerCase();
  if (val === 'supabase' || val === 'firestore' || val === 'local_json') {
    return val;
  }
  return 'auto';
}

function parseStorageSelector(raw: string | undefined): StorageSelector {
  if (raw === undefined || raw.trim() === '') {
    return 'auto';
  }
  const val = raw.trim().toLowerCase();
  if (val === 'local_disk' || val === 'supabase' || val === 'gcs' || val === 'auto') {
    return val;
  }
  throw new Error(
    `FATAL: Invalid STORAGE_MODE "${raw}". Supported values: local_disk, supabase, gcs, auto.`,
  );
}

export function resolveStorageProvider(config: AppConfig): StorageProvider {
  if (config.storageSelector === 'local_disk') {
    return 'local_disk';
  }
  if (config.storageSelector === 'supabase') {
    if (!config.supabaseUrl || !config.supabaseSecretKey || !config.supabaseStorageBucket) {
      throw new Error(
        'FATAL: STORAGE_MODE=supabase requires SUPABASE_URL, SUPABASE_SECRET_KEY, and SUPABASE_STORAGE_BUCKET to be configured. Refusing to fall back to local_disk.',
      );
    }
    return 'supabase';
  }
  if (config.storageSelector === 'gcs') {
    if (!config.gcsBucketName || !config.googleCloudProject) {
      throw new Error(
        'FATAL: STORAGE_MODE=gcs requires GCS_BUCKET_NAME and GOOGLE_CLOUD_PROJECT to be configured. Refusing to fall back to local_disk.',
      );
    }
    return 'gcs';
  }

  // 'auto' fallback preserves existing GCS or local disk behavior unless STORAGE_MODE=supabase is explicitly chosen
  if (config.gcsBucketName && config.googleCloudProject) {
    return 'gcs';
  }
  return 'local_disk';
}

export function resolvePersistenceProvider(config: AppConfig): PersistenceProvider {
  if (config.persistenceSelector === 'local_json') {
    return 'local_json';
  }
  if (config.persistenceSelector === 'supabase') {
    if (!config.supabaseUrl || !config.supabaseSecretKey) {
      throw new Error(
        'FATAL: PERSISTENCE_MODE=supabase requires both SUPABASE_URL and SUPABASE_SECRET_KEY to be configured.',
      );
    }
    return 'supabase';
  }
  if (config.persistenceSelector === 'firestore') {
    if (!config.googleCloudProject) {
      throw new Error(
        'FATAL: PERSISTENCE_MODE=firestore requires GOOGLE_CLOUD_PROJECT to be configured.',
      );
    }
    return 'firestore';
  }

  // Auto-selection (never used implicitly in test unless explicitly configured)
  if (config.nodeEnv !== 'test') {
    if (config.supabaseUrl) {
      if (!config.supabaseSecretKey) {
        throw new Error(
          'FATAL: SUPABASE_URL is set but SUPABASE_SECRET_KEY is missing. Refusing to fall back silently to local_json.',
        );
      }
      return 'supabase';
    }
    if (config.googleCloudProject) {
      return 'firestore';
    }
  }
  return 'local_json';
}

/**
 * Loads and validates runtime configuration from environment variables and optional overrides.
 * Enforces strict production requirements such as non-placeholder `SESSION_SECRET`.
 */
export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const nodeEnv = overrides.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const rawSecret = (overrides.sessionSecret ?? process.env.SESSION_SECRET ?? '').trim();

  if (nodeEnv === 'production') {
    if (PLACEHOLDER_SECRETS.has(rawSecret) || rawSecret.length < 32) {
      throw new Error(
        'FATAL: SESSION_SECRET must be configured in production with at least 32 characters and must not use the development fallback.',
      );
    }
  }

  const selector =
    overrides.persistenceSelector ?? parseSelector(process.env.PERSISTENCE_MODE);
  const storageSelector =
    overrides.storageSelector ?? parseStorageSelector(process.env.STORAGE_MODE);
  const rawBucket = process.env.SUPABASE_STORAGE_BUCKET;

  const config: AppConfig = {
    port: Number(process.env.PORT ?? 8080),
    nodeEnv,
    sessionSecret: rawSecret || DEV_FALLBACK_SECRET,
    corsAllowedOrigin: (process.env.CORS_ORIGIN || '').trim(),
    demoModeEnabled:
      (
        process.env.DEMO_MODE_ENABLED ??
        (nodeEnv === 'production' ? 'false' : 'true')
      ).toLowerCase() !== 'false',
    allowDemoResetInProd:
      (process.env.ALLOW_DEMO_RESET_IN_PROD ?? 'false').toLowerCase() === 'true',
    geminiApiKey: (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim(),
    geminiModel: (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim(),
    googleCloudProject: (process.env.GOOGLE_CLOUD_PROJECT || '').trim(),
    firestoreDatabaseId: (process.env.FIRESTORE_DATABASE_ID || '(default)').trim(),
    gcsBucketName: (process.env.GCS_BUCKET_NAME || '').trim(),
    supabaseUrl: (process.env.SUPABASE_URL || '').trim(),
    supabaseSecretKey: (
      process.env.SUPABASE_SECRET_KEY ||
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      ''
    ).trim(),
    supabaseStorageBucket:
      rawBucket === undefined ? 'trace-item-images' : rawBucket.trim(),
    persistenceSelector: selector,
    storageSelector,
    localDataDir: path.resolve(process.cwd(), process.env.LOCAL_DATA_DIR || '.data'),
    ...overrides,
  };

  // Validate explicit provider requirements early
  resolvePersistenceProvider(config);
  resolveStorageProvider(config);
  return config;
}

/**
 * Builds the non-secret system telemetry summary returned by health and status endpoints.
 */
export function getSystemStatus(
  config: AppConfig,
  activePersistence?: PersistenceProvider,
  activeStorage?: StorageProvider,
): SystemStatus {
  const geminiConfigured = config.geminiApiKey.length > 0;
  const persistenceMode = activePersistence ?? resolvePersistenceProvider(config);
  const storageMode = activeStorage ?? resolveStorageProvider(config);

  return {
    status: 'ok',
    aiMode: geminiConfigured ? 'live_gemini' : 'demo_fallback',
    geminiConfigured,
    geminiModel: config.geminiModel,
    persistenceMode,
    storageMode,
    demoModeEnabled: config.demoModeEnabled,
    timestamp: new Date().toISOString(),
  };
}
