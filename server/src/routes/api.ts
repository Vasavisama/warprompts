import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import type { PersistenceProvider, StorageProvider } from '@trace/shared';
import {
  confirmHandoverSchema,
  createFoundReportSchema,
  createLostReportSchema,
  demoSwitchSchema,
  initiateVerificationSchema,
  loginSchema,
  moderatorOverrideVerificationSchema,
  registerSchema,
  scheduleRecoverySchema,
  submitVerificationAnswersSchema,
  updateWeightsSchema,
  type FoundReportRecord,
  type ItemImageRecord,
  type LostReportRecord,
  type UserRecord,
} from '@trace/shared';
import type { InvestigationOrchestrator } from '../agents/orchestrator.js';
import { getSystemStatus, resolveStorageProvider, type AppConfig } from '../config/env.js';
import {
  requireAuth,
  requireModerator,
  SESSION_COOKIE_NAME,
  signSessionToken,
  type AuthenticatedRequest,
} from '../middleware/auth.js';
import { DEMO_SAMPLE_FOUND_PHOTO_KEY, ensureDemoSeeded } from '../seed/demoSeed.js';
import { GcsBlobStore, SupabaseBlobStore, type IBlobStore } from '../storage/blobStore.js';
import type { IRepository } from '../storage/repository.js';
import {
  ImageValidationError,
  MAX_IMAGE_BYTES,
  validateAndProcessImage,
} from '../utils/imageProcessor.js';
import {
  cleanText,
  isPrivilegedRole,
  sanitizeFoundReport,
  sanitizeLostReport,
  sanitizeRecovery,
  sanitizeUser,
  sanitizeVerificationSession,
} from '../utils/sanitizer.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_IMAGE_BYTES },
});

function handlePhotoUpload(req: Request, res: Response, next: NextFunction) {
  upload.single('photo')(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        error: `Image exceeds maximum allowed size of ${MAX_IMAGE_BYTES / (1024 * 1024)} MB.`,
      });
    }
    const msg = err instanceof Error ? err.message : 'Invalid file upload.';
    return res.status(400).json({ error: msg });
  });
}

function paramId(req: Request): string {
  const val = req.params['id'];
  return Array.isArray(val) ? val[0] : String(val);
}

function parseMultipartArrayField(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String).filter((s) => s.trim().length > 0);
  if (typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) return parsed.map(String).filter((s) => s.trim().length > 0);
    } catch {
      // fall through to newline split
    }
  }
  return trimmed
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function createApiRouter(deps: {
  repo: IRepository;
  blobStore: IBlobStore;
  orchestrator: InvestigationOrchestrator;
  config: AppConfig;
  persistenceMode?: PersistenceProvider;
  storageMode?: StorageProvider;
}) {
  const { repo, blobStore, orchestrator, config, persistenceMode } = deps;
  const storageMode: StorageProvider =
    deps.storageMode ??
    (blobStore instanceof SupabaseBlobStore
      ? 'supabase'
      : blobStore instanceof GcsBlobStore
        ? 'gcs'
        : resolveStorageProvider(config));
  const storageProvider: ItemImageRecord['storageProvider'] =
    storageMode === 'supabase' ? 'supabase' : storageMode === 'gcs' ? 'gcs' : 'local';

  async function uploadAndRegisterImage(params: {
    rawBuffer: Buffer;
    declaredMimeType?: string;
    reportId: string;
    reportType: 'lost' | 'found';
    uploaderId: string;
    now: string;
  }): Promise<{ imageId: string; storageKey: string }> {
    const processed = await validateAndProcessImage(
      params.rawBuffer,
      params.declaredMimeType,
    );
    const imageId = `img_${crypto.randomUUID().slice(0, 12)}`;
    const storageKey = `${params.reportId}_${imageId}.${processed.mimeType.split('/')[1]}`;

    await blobStore.putObject(storageKey, processed.buffer, processed.mimeType);
    try {
      const imageRec: ItemImageRecord = {
        id: imageId,
        reportId: params.reportId,
        reportType: params.reportType,
        uploaderId: params.uploaderId,
        storageProvider,
        storageKey,
        mimeType: processed.mimeType,
        width: processed.width,
        height: processed.height,
        sizeBytes: processed.sizeBytes,
        sha256: processed.sha256,
        analysisStatus: 'pending',
        createdAt: params.now,
      };
      await repo.createItemImage(imageRec);
    } catch (err) {
      await blobStore.deleteObject(storageKey).catch(() => undefined);
      throw err;
    }

    return { imageId, storageKey };
  }

  const router = express.Router();

  const strictLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: config.nodeEnv === 'test' ? 1000 : 40,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Rate limit exceeded. Please wait briefly before retrying.' },
  });

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 8,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many login attempts. Please wait 15 minutes before retrying.' },
  });

  // Health & System Status
  router.get('/health', (_req: Request, res: Response) => {
    res.json(getSystemStatus(config, persistenceMode, storageMode));
  });

  router.get('/system/status', (_req: Request, res: Response) => {
    res.json(getSystemStatus(config, persistenceMode, storageMode));
  });

  // Auth & Demo Personas
  router.get('/auth/me', async (req: AuthenticatedRequest, res: Response) => {
    const allUsers = await repo.listUsers();
    const demoPersonas = config.demoModeEnabled
      ? allUsers.filter((u) => u.isDemoUser).map(sanitizeUser)
      : [];
    res.json({
      user: req.user ?? null,
      demoModeEnabled: config.demoModeEnabled,
      demoPersonas,
    });
  });

  router.post('/auth/demo-switch', async (req: AuthenticatedRequest, res: Response) => {
    if (!config.demoModeEnabled) {
      return res.status(403).json({ error: 'Demo mode is disabled in this environment.' });
    }
    const parsed = demoSwitchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid persona.' });
    }
    const target = await repo.getUserById(parsed.data.personaId);
    if (!target || !target.isDemoUser) {
      return res.status(404).json({ error: 'Demo persona not found.' });
    }

    const safeUser = sanitizeUser(target);
    const token = signSessionToken(safeUser, config);
    res.cookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.nodeEnv === 'production' && req.secure,
      maxAge: 24 * 60 * 60 * 1000,
    });
    return res.json({ user: safeUser, token });
  });

  router.post('/auth/register', strictLimiter, async (req: Request, res: Response) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid input.' });
    }
    const existing = await repo.getUserByEmail(parsed.data.email);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    const passwordHash = await bcrypt.hash(parsed.data.password, 10);
    const userRec: UserRecord = {
      id: `user_${crypto.randomUUID().slice(0, 12)}`,
      email: parsed.data.email.toLowerCase(),
      displayName: cleanText(parsed.data.displayName),
      role: 'user',
      isDemoUser: false,
      passwordHash,
      createdAt: new Date().toISOString(),
    };
    await repo.saveUser(userRec);
    const safeUser = sanitizeUser(userRec);
    const token = signSessionToken(safeUser, config);
    res.cookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.nodeEnv === 'production' && req.secure,
      maxAge: 24 * 60 * 60 * 1000,
    });
    return res.status(201).json({ user: safeUser, token });
  });

  router.post('/auth/login', loginLimiter, async (req: Request, res: Response) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Valid email and password required.' });
    }
    const userRec = await repo.getUserByEmail(parsed.data.email);
    if (!userRec || !userRec.passwordHash) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }
    const ok = await bcrypt.compare(parsed.data.password, userRec.passwordHash);
    if (!ok) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }
    const safeUser = sanitizeUser(userRec);
    const token = signSessionToken(safeUser, config);
    res.cookie(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.nodeEnv === 'production' && req.secure,
      maxAge: 24 * 60 * 60 * 1000,
    });
    return res.json({ user: safeUser, token });
  });

  router.post('/auth/logout', (req: Request, res: Response) => {
    res.clearCookie(SESSION_COOKIE_NAME, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.nodeEnv === 'production' && req.secure,
    });
    res.json({ ok: true });
  });

  // Demo controls (restricted to authenticated moderators; disabled in production unless explicitly enabled)
  router.post(
    '/demo/reset',
    requireModerator,
    strictLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      if (
        !config.demoModeEnabled ||
        (config.nodeEnv === 'production' && !config.allowDemoResetInProd)
      ) {
        return res.status(403).json({ error: 'Demo reset is disabled in this environment.' });
      }
      await ensureDemoSeeded(repo, blobStore, true);
      await repo.createAuditLog({
        id: `aud_${crypto.randomUUID().slice(0, 12)}`,
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'demo_reset',
        resourceType: 'system',
        resourceId: 'demo',
        metadata: {},
        createdAt: new Date().toISOString(),
      });
      res.json({ ok: true, message: 'Demo scenario reset to initial state.' });
    },
  );

  router.get('/demo/sample-photo', async (_req: Request, res: Response) => {
    const obj = await blobStore.getObject(DEMO_SAMPLE_FOUND_PHOTO_KEY);
    if (!obj) {
      return res.status(404).json({ error: 'Sample photo not available.' });
    }
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.send(obj.buffer);
  });

  // Dashboard summary
  router.get('/dashboard', async (req: AuthenticatedRequest, res: Response) => {
    const [lostReports, foundReports, investigations, matches, recoveries] = await Promise.all([
      repo.listLostReports(),
      repo.listFoundReports(),
      repo.listInvestigations(),
      repo.listMatches(),
      repo.listRecoveries(),
    ]);
    const notifications = req.user ? await repo.listNotificationsForUser(req.user.id) : [];

    res.json({
      stats: {
        lostCount: lostReports.length,
        foundCount: foundReports.length,
        activeInvestigations: investigations.filter(
          (i) => i.status !== 'completed' && i.status !== 'failed',
        ).length,
        qualifiedMatches: matches.filter((m) => m.overallScore >= 55).length,
        recoveredCount: recoveries.filter((r) => r.status === 'recovered').length,
        unreadNotifications: notifications.filter((n) => !n.readAt).length,
      },
      recentInvestigations: investigations.slice(0, 6),
      recentMatches: matches.slice(0, 6),
      recentLost: lostReports.slice(0, 4).map((r) => sanitizeLostReport(r, req.user ?? null, false)),
      recentFound: foundReports.slice(0, 4).map((r) => sanitizeFoundReport(r, req.user ?? null, false)),
    });
  });

  // Lost Reports
  router.get('/reports/lost', async (req: AuthenticatedRequest, res: Response) => {
    const reports = await repo.listLostReports();
    res.json({
      reports: reports.map((r) => sanitizeLostReport(r, req.user ?? null, false)),
    });
  });

  router.get('/reports/lost/:id', async (req: AuthenticatedRequest, res: Response) => {
    const report = await repo.getLostReportById(paramId(req));
    if (!report) return res.status(404).json({ error: 'Lost report not found.' });
    res.json({
      report: sanitizeLostReport(report, req.user ?? null, true),
    });
  });

  router.post(
    '/reports/lost',
    requireAuth,
    strictLimiter,
    handlePhotoUpload,
    async (req: AuthenticatedRequest, res: Response) => {
      let uploadedStorageKey: string | null = null;
      try {
        const body = {
          ...req.body,
          privateVerificationTraits: parseMultipartArrayField(
            req.body.privateVerificationTraits,
          ),
        };
        const parsed = createLostReportSchema.safeParse(body);
        if (!parsed.success) {
          return res.status(400).json({
            error: parsed.error.issues[0]?.message ?? 'Invalid lost report payload.',
            issues: parsed.error.issues,
          });
        }

        const now = new Date().toISOString();
        const reportId = `lost_${crypto.randomUUID().slice(0, 12)}`;
        const imageIds: string[] = [];

        if (req.file) {
          const uploaded = await uploadAndRegisterImage({
            rawBuffer: req.file.buffer,
            declaredMimeType: req.file.mimetype,
            reportId,
            reportType: 'lost',
            uploaderId: req.user!.id,
            now,
          });
          uploadedStorageKey = uploaded.storageKey;
          imageIds.push(uploaded.imageId);
        }

        const report: LostReportRecord = {
          id: reportId,
          reporterId: req.user!.id,
          reporterName: req.user!.displayName,
          status: 'open',
          category: parsed.data.category,
          title: cleanText(parsed.data.title),
          publicDescription: cleanText(parsed.data.publicDescription),
          color: cleanText(parsed.data.color),
          brand: cleanText(parsed.data.brand),
          distinctivePublicSummary: cleanText(parsed.data.distinctivePublicSummary),
          locationName: cleanText(parsed.data.locationName),
          occurredAt: parsed.data.occurredAt,
          imageIds,
          visualMetadata: null,
          privateVerificationTraits: parsed.data.privateVerificationTraits.map(cleanText),
          isDemoSeed: false,
          createdAt: now,
          updatedAt: now,
        };

        await repo.createLostReport(report);
        // Report committed cleanly; do not clean up blob if downstream orchestrator logs an error
        uploadedStorageKey = null;

        await repo.createAuditLog({
          id: `aud_${crypto.randomUUID().slice(0, 12)}`,
          actorId: req.user!.id,
          actorRole: req.user!.role,
          action: 'lost_report_created',
          resourceType: 'lost_report',
          resourceId: report.id,
          metadata: { category: report.category },
          createdAt: now,
        });

        const asyncMode =
          process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME
            ? false
            : req.query.async === 'true' ||
              req.body?.asyncInvestigation === true ||
              req.body?.asyncInvestigation === 'true';
        const investigation = await orchestrator.startLostItemInvestigation(report.id, {
          async: asyncMode,
        });

        return res.status(201).json({
          report: sanitizeLostReport(report, req.user!, false),
          investigation,
        });
      } catch (err) {
        if (uploadedStorageKey) {
          await blobStore.deleteObject(uploadedStorageKey).catch(() => undefined);
        }
        const statusCode = err instanceof ImageValidationError ? err.statusCode : 500;
        const msg = err instanceof Error ? err.message : 'Failed to create lost report.';
        return res.status(statusCode).json({ error: msg });
      }
    },
  );

  // Found Reports
  router.get('/reports/found', async (req: AuthenticatedRequest, res: Response) => {
    const reports = await repo.listFoundReports();
    res.json({
      reports: reports.map((r) => sanitizeFoundReport(r, req.user ?? null, false)),
    });
  });

  router.get('/reports/found/:id', async (req: AuthenticatedRequest, res: Response) => {
    const report = await repo.getFoundReportById(paramId(req));
    if (!report) return res.status(404).json({ error: 'Found report not found.' });
    res.json({
      report: sanitizeFoundReport(report, req.user ?? null, true),
    });
  });

  router.post(
    '/reports/found',
    requireAuth,
    strictLimiter,
    handlePhotoUpload,
    async (req: AuthenticatedRequest, res: Response) => {
      let uploadedStorageKey: string | null = null;
      try {
        const body = {
          ...req.body,
          useDemoSamplePhoto:
            req.body.useDemoSamplePhoto === true || req.body.useDemoSamplePhoto === 'true',
          unexposedVisualDetails: parseMultipartArrayField(req.body.unexposedVisualDetails),
        };
        const parsed = createFoundReportSchema.safeParse(body);
        if (!parsed.success) {
          return res.status(400).json({
            error: parsed.error.issues[0]?.message ?? 'Invalid found report payload.',
            issues: parsed.error.issues,
          });
        }

        const now = new Date().toISOString();
        const reportId = `found_${crypto.randomUUID().slice(0, 12)}`;
        const imageIds: string[] = [];

        let rawImageBuffer: Buffer | null = req.file?.buffer ?? null;
        let declaredMimeType: string | undefined = req.file?.mimetype;
        if (!rawImageBuffer && parsed.data.useDemoSamplePhoto) {
          const sample = await blobStore.getObject(DEMO_SAMPLE_FOUND_PHOTO_KEY);
          if (sample) {
            rawImageBuffer = sample.buffer;
            declaredMimeType = sample.mimeType ?? 'image/png';
          }
        }

        if (rawImageBuffer) {
          const uploaded = await uploadAndRegisterImage({
            rawBuffer: rawImageBuffer,
            declaredMimeType,
            reportId,
            reportType: 'found',
            uploaderId: req.user!.id,
            now,
          });
          uploadedStorageKey = uploaded.storageKey;
          imageIds.push(uploaded.imageId);
        }

        const report: FoundReportRecord = {
          id: reportId,
          finderId: req.user!.id,
          finderName: req.user!.displayName,
          status: 'open',
          category: parsed.data.category,
          title: cleanText(parsed.data.title),
          description: cleanText(parsed.data.description),
          color: cleanText(parsed.data.color),
          brand: cleanText(parsed.data.brand),
          distinctiveMarks: cleanText(parsed.data.distinctiveMarks),
          locationName: cleanText(parsed.data.locationName),
          foundAt: parsed.data.foundAt,
          custodyLocation: cleanText(parsed.data.custodyLocation),
          imageIds,
          visualMetadata: null,
          unexposedVisualDetails: parsed.data.unexposedVisualDetails.map(cleanText),
          isDemoSeed: false,
          createdAt: now,
          updatedAt: now,
        };

        await repo.createFoundReport(report);
        // Report committed cleanly; do not clean up blob if downstream orchestrator logs an error
        uploadedStorageKey = null;

        await repo.createAuditLog({
          id: `aud_${crypto.randomUUID().slice(0, 12)}`,
          actorId: req.user!.id,
          actorRole: req.user!.role,
          action: 'found_report_created',
          resourceType: 'found_report',
          resourceId: report.id,
          metadata: { category: report.category, hasImage: imageIds.length > 0 },
          createdAt: now,
        });

        const asyncMode =
          process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME
            ? false
            : req.query.async === 'true' ||
              req.body?.asyncInvestigation === true ||
              req.body?.asyncInvestigation === 'true';
        const investigation = await orchestrator.startFoundItemInvestigation(report.id, {
          async: asyncMode,
        });

        return res.status(201).json({
          report: sanitizeFoundReport(report, req.user!, false),
          investigation,
        });
      } catch (err) {
        if (uploadedStorageKey) {
          await blobStore.deleteObject(uploadedStorageKey).catch(() => undefined);
        }
        const statusCode = err instanceof ImageValidationError ? err.statusCode : 500;
        const msg = err instanceof Error ? err.message : 'Failed to create found report.';
        return res.status(statusCode).json({ error: msg });
      }
    },
  );

  // Protected image proxy (never expose public storage bucket URLs)
  router.get('/images/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const img = await repo.getItemImageById(paramId(req));
    if (!img) return res.status(404).json({ error: 'Image not found.' });

    const viewer = req.user!;
    let authorized = viewer.id === img.uploaderId || isPrivilegedRole(viewer);

    if (!authorized && img.reportType === 'found') {
      // Allow matched claimants to inspect candidate found-item photos
      const matches = await repo.listMatches();
      for (const m of matches) {
        if (m.foundReportId === img.reportId) {
          const lost = await repo.getLostReportById(m.lostReportId);
          if (lost && lost.reporterId === viewer.id) {
            authorized = true;
            break;
          }
        }
      }
    }

    if (!authorized) {
      return res.status(403).json({ error: 'Not authorized to access this image.' });
    }

    try {
      const obj = await blobStore.getObject(img.storageKey);
      if (!obj) return res.status(404).json({ error: 'Image binary not found.' });

      res.setHeader('Content-Type', img.mimeType);
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.send(obj.buffer);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to read image from storage.';
      return res.status(502).json({ error: msg });
    }
  });

  // Investigations & SSE stream
  router.get('/investigations', async (_req: Request, res: Response) => {
    const investigations = await repo.listInvestigations();
    res.json({ investigations });
  });

  router.get('/investigations/:id', async (req: Request, res: Response) => {
    const investigation = await repo.getInvestigationById(paramId(req));
    if (!investigation) return res.status(404).json({ error: 'Investigation not found.' });

    const [executions, matches] = await Promise.all([
      repo.listAgentExecutions(investigation.id),
      repo.listMatchesByInvestigation(investigation.id),
    ]);

    res.json({ investigation, executions, matches });
  });

  router.get('/investigations/:id/stream', async (req: Request, res: Response) => {
    const invId = paramId(req);
    const investigation = await repo.getInvestigationById(invId);
    if (!investigation) return res.status(404).json({ error: 'Investigation not found.' });

    const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
    const isActiveStatus = (s?: string) => s === 'queued' || s === 'running';

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let closed = false;
    let lastSerialized = '';
    const cleanupTimers = (keepalive?: NodeJS.Timeout, dbPoll?: NodeJS.Timeout) => {
      if (keepalive) clearInterval(keepalive);
      if (dbPoll) clearInterval(dbPoll);
    };

    const sendSnapshot = async (): Promise<string | undefined> => {
      if (closed || res.writableEnded) return undefined;
      const [inv, executions, matches] = await Promise.all([
        repo.getInvestigationById(invId),
        repo.listAgentExecutions(invId),
        repo.listMatchesByInvestigation(invId),
      ]);
      if (closed || res.writableEnded) return undefined;
      const serialized = JSON.stringify({ investigation: inv, executions, matches });
      if (serialized !== lastSerialized) {
        lastSerialized = serialized;
        res.write(`data: ${serialized}\n\n`);
      }
      return inv?.status;
    };

    const initialStatus = await sendSnapshot();
    if (isServerless && !isActiveStatus(initialStatus)) {
      res.end();
      return;
    }

    const channel = `investigation:${invId}`;
    let keepalive: NodeJS.Timeout | undefined;
    let dbPoll: NodeJS.Timeout | undefined;

    const closeStream = () => {
      closed = true;
      cleanupTimers(keepalive, dbPoll);
      orchestrator.events.off(channel, listener);
      if (!res.writableEnded) res.end();
    };

    const listener = () => {
      void sendSnapshot().then((status) => {
        if (isServerless && !isActiveStatus(status)) {
          closeStream();
        }
      });
    };
    orchestrator.events.on(channel, listener);

    keepalive = setInterval(() => {
      if (!closed && !res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, 25_000);

    // Cross-instance DB poll fallback for serverless / multi-instance deployments while pipeline is active
    dbPoll = setInterval(() => {
      void sendSnapshot().then((status) => {
        if (status && !isActiveStatus(status)) {
          if (isServerless) {
            closeStream();
          } else if (dbPoll) {
            clearInterval(dbPoll);
            dbPoll = undefined;
          }
        }
      });
    }, 1500);

    req.on('close', () => {
      closed = true;
      cleanupTimers(keepalive, dbPoll);
      orchestrator.events.off(channel, listener);
    });
  });

  // Matches
  router.get('/matches', async (req: AuthenticatedRequest, res: Response) => {
    const [matches, lostList, foundList, sessions] = await Promise.all([
      repo.listMatches(),
      repo.listLostReports(),
      repo.listFoundReports(),
      repo.listVerificationSessions(),
    ]);
    const lostMap = new Map(
      lostList.map((r) => [r.id, sanitizeLostReport(r, req.user ?? null, false)]),
    );
    const foundMap = new Map(
      foundList.map((r) => [r.id, sanitizeFoundReport(r, req.user ?? null, false)]),
    );
    const sessionByMatch = new Map(sessions.map((s) => [s.matchId, sanitizeVerificationSession(s)]));

    res.json({
      matches: matches.map((m) => ({
        ...m,
        lostReport: lostMap.get(m.lostReportId) ?? null,
        foundReport: foundMap.get(m.foundReportId) ?? null,
        verificationSession: sessionByMatch.get(m.id) ?? null,
      })),
    });
  });

  router.get('/matches/:id', async (req: AuthenticatedRequest, res: Response) => {
    const match = await repo.getMatchById(paramId(req));
    if (!match) return res.status(404).json({ error: 'Match not found.' });

    const [lost, found, session, recovery] = await Promise.all([
      repo.getLostReportById(match.lostReportId),
      repo.getFoundReportById(match.foundReportId),
      repo.getVerificationSessionByMatchId(match.id),
      repo.getRecoveryByMatchId(match.id),
    ]);

    res.json({
      match,
      lostReport: lost ? sanitizeLostReport(lost, req.user ?? null, false) : null,
      foundReport: found ? sanitizeFoundReport(found, req.user ?? null, false) : null,
      verificationSession: session ? sanitizeVerificationSession(session) : null,
      recovery: recovery ? sanitizeRecovery(recovery, req.user ?? null) : null,
    });
  });

  // Ownership Verification
  router.get('/verification', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const all = await repo.listVerificationSessions();
    const viewer = req.user!;
    const visible = isPrivilegedRole(viewer)
      ? all
      : all.filter((s) => s.claimantId === viewer.id);
    res.json({
      sessions: visible.map(sanitizeVerificationSession),
    });
  });

  router.get('/verification/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const session = await repo.getVerificationSessionById(paramId(req));
    if (!session) return res.status(404).json({ error: 'Verification session not found.' });

    const viewer = req.user!;
    if (viewer.id !== session.claimantId && !isPrivilegedRole(viewer)) {
      return res.status(403).json({ error: 'Forbidden: you do not own this verification session.' });
    }

    const [match, lost, found, recovery] = await Promise.all([
      repo.getMatchById(session.matchId),
      repo.getLostReportById(session.lostReportId),
      repo.getFoundReportById(session.foundReportId),
      repo.getRecoveryByMatchId(session.matchId),
    ]);

    res.json({
      session: sanitizeVerificationSession(session),
      match,
      lostReport: lost ? sanitizeLostReport(lost, viewer, false) : null,
      foundReport: found ? sanitizeFoundReport(found, viewer, false) : null,
      recovery: recovery ? sanitizeRecovery(recovery, viewer) : null,
    });
  });

  router.post(
    '/verification/initiate',
    requireAuth,
    strictLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const parsed = initiateVerificationSchema.safeParse(req.body);
        if (!parsed.success) {
          return res.status(400).json({ error: 'Valid matchId is required.' });
        }
        const session = await orchestrator.initiateClaimantVerification(
          parsed.data.matchId,
          req.user!,
        );
        return res.status(201).json({
          session: sanitizeVerificationSession(session),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to initiate verification.';
        const status = msg.startsWith('Unauthorized') ? 403 : 400;
        return res.status(status).json({ error: msg });
      }
    },
  );

  router.post(
    '/verification/:id/submit',
    requireAuth,
    strictLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const parsed = submitVerificationAnswersSchema.safeParse(req.body);
        if (!parsed.success) {
          return res.status(400).json({
            error: parsed.error.issues[0]?.message ?? 'Invalid verification answers.',
          });
        }
        const { session, recovery, plaintextHandoverCode } =
          await orchestrator.submitVerificationAnswers(
            paramId(req),
            req.user!,
            parsed.data.answers.map((a) => ({
              questionId: a.questionId,
              answerText: cleanText(a.answerText),
            })),
          );
        return res.json({
          session: sanitizeVerificationSession(session),
          recovery: recovery
            ? sanitizeRecovery(
                recovery,
                req.user!,
                req.user!.id === recovery.claimantId
                  ? (plaintextHandoverCode ?? undefined)
                  : undefined,
              )
            : null,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Verification submission failed.';
        const status = msg.startsWith('Unauthorized') ? 403 : 400;
        return res.status(status).json({ error: msg });
      }
    },
  );

  router.post(
    '/verification/:id/moderator-resolve',
    requireModerator,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const parsed = moderatorOverrideVerificationSchema.safeParse(req.body);
        if (!parsed.success) {
          return res.status(400).json({ error: 'Valid decision and notes required.' });
        }
        const { session, recovery } = await orchestrator.moderatorResolveVerification({
          sessionId: paramId(req),
          moderator: req.user!,
          decision: parsed.data.decision,
          notes: cleanText(parsed.data.notes),
        });
        return res.json({
          session: sanitizeVerificationSession(session),
          recovery: recovery ? sanitizeRecovery(recovery, req.user!) : null,
        });
      } catch (err) {
        return res.status(400).json({
          error: err instanceof Error ? err.message : 'Moderator override failed.',
        });
      }
    },
  );

  // Notifications
  router.get('/notifications', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const notifications = await repo.listNotificationsForUser(req.user!.id);
    res.json({ notifications });
  });

  router.post(
    '/notifications/:id/read',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      const updated = await repo.markNotificationRead(paramId(req), req.user!.id);
      if (!updated) return res.status(404).json({ error: 'Notification not found.' });
      res.json({ notification: updated });
    },
  );

  // Recoveries & Handover
  router.get('/recoveries', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const all = await repo.listRecoveries();
    const viewer = req.user!;
    const visible = isPrivilegedRole(viewer)
      ? all
      : all.filter((r) => r.claimantId === viewer.id || r.finderId === viewer.id);
    res.json({
      recoveries: visible.map((r) => sanitizeRecovery(r, viewer)),
    });
  });

  router.get('/recoveries/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
    const rec = await repo.getRecoveryById(paramId(req));
    if (!rec) return res.status(404).json({ error: 'Recovery record not found.' });
    const viewer = req.user!;
    if (
      viewer.id !== rec.claimantId &&
      viewer.id !== rec.finderId &&
      !isPrivilegedRole(viewer)
    ) {
      return res.status(403).json({ error: 'Forbidden.' });
    }
    const [lost, found, match] = await Promise.all([
      repo.getLostReportById(rec.lostReportId),
      repo.getFoundReportById(rec.foundReportId),
      repo.getMatchById(rec.matchId),
    ]);
    res.json({
      recovery: sanitizeRecovery(rec, viewer),
      lostReport: lost ? sanitizeLostReport(lost, viewer, false) : null,
      foundReport: found ? sanitizeFoundReport(found, viewer, false) : null,
      match,
    });
  });

  router.post(
    '/recoveries/:id/issue-code',
    requireAuth,
    strictLimiter,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const { recovery, handoverCode } = await orchestrator.issueClaimantHandoverCode(
          paramId(req),
          req.user!,
        );
        res.json({
          recovery: sanitizeRecovery(recovery, req.user!, handoverCode),
          handoverCode,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to issue pickup code.';
        res.status(msg.startsWith('Unauthorized') ? 403 : 400).json({ error: msg });
      }
    },
  );

  router.post(
    '/recoveries/:id/schedule',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const parsed = scheduleRecoverySchema.safeParse(req.body);
        if (!parsed.success) {
          return res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid schedule.' });
        }
        const updated = await orchestrator.scheduleRecovery({
          recoveryId: paramId(req),
          actor: req.user!,
          handoverMethod: parsed.data.handoverMethod,
          handoverLocation: cleanText(parsed.data.handoverLocation),
          scheduledFor: parsed.data.scheduledFor,
          notes: cleanText(parsed.data.notes),
        });
        res.json({ recovery: sanitizeRecovery(updated, req.user!) });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to schedule handover.';
        res.status(msg.startsWith('Unauthorized') ? 403 : 400).json({ error: msg });
      }
    },
  );

  router.post(
    '/recoveries/:id/confirm',
    requireAuth,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const parsed = confirmHandoverSchema.safeParse(req.body);
        if (!parsed.success) {
          return res.status(400).json({ error: 'Handover confirmation code required.' });
        }
        const updated = await orchestrator.confirmHandover({
          recoveryId: paramId(req),
          actor: req.user!,
          handoverCode: parsed.data.handoverCode,
          notes: cleanText(parsed.data.notes),
        });
        res.json({ recovery: sanitizeRecovery(updated, req.user!) });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Handover confirmation failed.';
        res.status(msg.startsWith('Unauthorized') ? 403 : 400).json({ error: msg });
      }
    },
  );

  // Moderator console
  router.get(
    '/moderator/overview',
    requireModerator,
    async (_req: AuthenticatedRequest, res: Response) => {
      const [sessions, weights, auditLogs, investigations] = await Promise.all([
        repo.listVerificationSessions(),
        repo.getMatchingWeights(),
        repo.listAuditLogs(50),
        repo.listInvestigations(),
      ]);
      res.json({
        pendingReviews: sessions
          .filter((s) => s.status === 'manual_review' || s.status === 'failed')
          .map(sanitizeVerificationSession),
        weights,
        auditLogs,
        investigations,
        systemStatus: getSystemStatus(config, persistenceMode),
      });
    },
  );

  router.put(
    '/moderator/weights',
    requireModerator,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = updateWeightsSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid matching weights.' });
      }
      const updated = await repo.setMatchingWeights(parsed.data);
      await repo.createAuditLog({
        id: `aud_${crypto.randomUUID().slice(0, 12)}`,
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'matching_weights_updated',
        resourceType: 'system_config',
        resourceId: 'matching_weights',
        metadata: updated as unknown as Record<string, unknown>,
        createdAt: new Date().toISOString(),
      });
      res.json({ weights: updated });
    },
  );

  return router;
}
