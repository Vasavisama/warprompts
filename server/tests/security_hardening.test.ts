import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { LocalBlobStore } from '../src/storage/blobStore.js';
import { LocalRepository } from '../src/storage/localRepository.js';

describe('Security Hardening Verification', () => {
  it('fails fast when SESSION_SECRET is missing or uses dev fallback in production', () => {
    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.SESSION_SECRET;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.SESSION_SECRET;
      expect(() => loadConfig()).toThrow(/SESSION_SECRET/);

      process.env.SESSION_SECRET = 'trace-dev-session-secret-change-in-prod';
      expect(() => loadConfig()).toThrow(/SESSION_SECRET/);

      process.env.SESSION_SECRET = 'a-very-strong-production-secret-32-chars-min';
      const cfg = loadConfig();
      expect(cfg.sessionSecret).toBe('a-very-strong-production-secret-32-chars-min');
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevSecret === undefined) delete process.env.SESSION_SECRET;
      else process.env.SESSION_SECRET = prevSecret;
    }
  });

  it('restricts POST /api/demo/reset to authenticated moderators and disables in production unless explicitly enabled', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trace-sec-reset-'));
    const repo = new LocalRepository(tmpDir, true);
    const blobStore = new LocalBlobStore(tmpDir);
    const { app } = await createApp({
      config: { nodeEnv: 'test', demoModeEnabled: true, localDataDir: tmpDir },
      repo,
      blobStore,
    });

    await request(app).post('/api/demo/reset').expect(401);

    const maya = request.agent(app);
    await maya.post('/api/auth/demo-switch').send({ personaId: 'user_demo_maya' }).expect(200);
    await maya.post('/api/demo/reset').expect(403);

    const mod = request.agent(app);
    await mod.post('/api/auth/demo-switch').send({ personaId: 'user_demo_mod' }).expect(200);
    await mod.post('/api/demo/reset').expect(200);

    // Production guard blocks demo reset even for moderators unless allowDemoResetInProd=true
    const prodRepo = new LocalRepository(tmpDir, true);
    const prodCtx = await createApp({
      config: {
        nodeEnv: 'production',
        sessionSecret: 'prod-strong-secret-must-exceed-32-characters',
        demoModeEnabled: true,
        allowDemoResetInProd: false,
        localDataDir: tmpDir,
      },
      repo: prodRepo,
      blobStore,
    });
    const prodMod = request.agent(prodCtx.app);
    await prodMod.post('/api/auth/demo-switch').send({ personaId: 'user_demo_mod' }).expect(200);
    await prodMod.post('/api/demo/reset').expect(403);
  });

  it('stores only hashed handover codes, restricts pickup code issuance to claimant, and rejects finder code access', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trace-sec-code-'));
    const repo = new LocalRepository(tmpDir, true);
    const blobStore = new LocalBlobStore(tmpDir);
    const { app } = await createApp({
      config: { nodeEnv: 'test', demoModeEnabled: true, localDataDir: tmpDir },
      repo,
      blobStore,
    });

    const marcus = request.agent(app);
    const maya = request.agent(app);
    await marcus.post('/api/auth/demo-switch').send({ personaId: 'user_demo_marcus' }).expect(200);
    await maya.post('/api/auth/demo-switch').send({ personaId: 'user_demo_maya' }).expect(200);

    const foundRes = await marcus
      .post('/api/reports/found')
      .send({
        category: 'bag',
        title: 'Found Navy Blue 15-inch Laptop Bag',
        description: 'Found navy blue 15-inch Targus laptop bag near North Campus Library.',
        color: 'Navy Blue',
        brand: 'Targus',
        locationName: 'North Campus Library',
        foundAt: new Date().toISOString(),
        useDemoSamplePhoto: true,
      })
      .expect(201);

    const invRes = await maya
      .get(`/api/investigations/${foundRes.body.investigation.id}`)
      .expect(200);
    const matchId = invRes.body.matches[0].id as string;

    const verInit = await maya.post('/api/verification/initiate').send({ matchId }).expect(201);
    const session = verInit.body.session;

    const passRes = await maya
      .post(`/api/verification/${session.id}/submit`)
      .send({
        answers: [
          {
            questionId: session.questions[0].id,
            answerText: 'Silver mountain enamel pin inside front zippered pocket',
          },
          {
            questionId: session.questions[1].id,
            answerText: 'Spiral notebook with teal NIAT Robotics sticker',
          },
          {
            questionId: session.questions[2].id,
            answerText: 'Frayed dark-grey braided USB-C cable in side mesh pouch',
          },
        ],
      })
      .expect(200);

    const recoveryId = passRes.body.recovery.id as string;
    const initialCode = passRes.body.recovery.handoverCode as string;
    expect(initialCode).toHaveLength(6);

    // Stored DB record has ONLY handoverCodeHash, never plaintext handoverCode
    const storedRec = await repo.getRecoveryById(recoveryId);
    expect(storedRec).toBeDefined();
    expect(storedRec!.handoverCodeHash).toContain(':');
    expect((storedRec as unknown as Record<string, unknown>).handoverCode).toBeUndefined();
    expect(JSON.stringify(storedRec)).not.toContain(initialCode);

    // Finder CANNOT issue pickup code (403) and does NOT see it in GET /api/recoveries/:id
    await marcus.post(`/api/recoveries/${recoveryId}/issue-code`).expect(403);
    const finderGet = await marcus.get(`/api/recoveries/${recoveryId}`).expect(200);
    expect(finderGet.body.recovery.handoverCode).toBeUndefined();
    expect(finderGet.body.recovery.handoverCodeHash).toBeUndefined();

    // Claimant CAN re-issue a fresh pickup code
    const reissue = await maya.post(`/api/recoveries/${recoveryId}/issue-code`).expect(200);
    const freshCode = reissue.body.handoverCode as string;
    expect(freshCode).toHaveLength(6);

    // Wrong code rejected (400)
    await maya.post(`/api/recoveries/${recoveryId}/confirm`).send({ handoverCode: 'BAD999' }).expect(400);

    // Dual confirmation with fresh code succeeds
    const c1 = await maya.post(`/api/recoveries/${recoveryId}/confirm`).send({ handoverCode: freshCode }).expect(200);
    expect(c1.body.recovery.status).toBe('ready_for_pickup');
    const c2 = await marcus.post(`/api/recoveries/${recoveryId}/confirm`).send({ handoverCode: freshCode }).expect(200);
    expect(c2.body.recovery.status).toBe('recovered');
  });

  it('rate-limits brute-force POST /api/auth/login attempts', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trace-sec-login-'));
    const repo = new LocalRepository(tmpDir, true);
    const blobStore = new LocalBlobStore(tmpDir);
    const { app } = await createApp({
      config: { nodeEnv: 'test', demoModeEnabled: true, localDataDir: tmpDir },
      repo,
      blobStore,
    });

    await request(app)
      .post('/api/auth/register')
      .send({ email: 'target@campus.edu', displayName: 'Target', password: 'correct-password' })
      .expect(201);

    // First 8 failed attempts return 401; 9th attempt is rate-limited (429)
    for (let i = 0; i < 8; i += 1) {
      await request(app)
        .post('/api/auth/login')
        .send({ email: 'target@campus.edu', password: 'wrong-password' })
        .expect(401);
    }

    await request(app)
      .post('/api/auth/login')
      .send({ email: 'target@campus.edu', password: 'wrong-password' })
      .expect(429);
  });

  it('disallows local_json/local_disk in production, defaults demoModeEnabled to false, and hardens prod CORS & SSE headers', async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.SESSION_SECRET;
    const prevDemo = process.env.DEMO_MODE_ENABLED;
    try {
      process.env.NODE_ENV = 'production';
      process.env.SESSION_SECRET = 'prod-strong-secret-must-exceed-32-characters';
      delete process.env.DEMO_MODE_ENABLED;

      const cfg = loadConfig();
      expect(cfg.demoModeEnabled).toBe(false);
      expect(cfg.allowDemoResetInProd).toBe(false);
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevSecret === undefined) delete process.env.SESSION_SECRET;
      else process.env.SESSION_SECRET = prevSecret;
      if (prevDemo === undefined) delete process.env.DEMO_MODE_ENABLED;
      else process.env.DEMO_MODE_ENABLED = prevDemo;
    }

    await expect(
      createApp({
        config: {
          nodeEnv: 'production',
          sessionSecret: 'prod-strong-secret-must-exceed-32-characters',
          persistenceSelector: 'local_json',
        },
      }),
    ).rejects.toThrow(/local_json persistence is disallowed when NODE_ENV=production/);

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trace-sec-prod-'));
    try {
      const repo = new LocalRepository(tmpDir, true);
      const blobStore = new LocalBlobStore(tmpDir);
      const { app } = await createApp({
        config: {
          nodeEnv: 'production',
          sessionSecret: 'prod-strong-secret-must-exceed-32-characters',
          demoModeEnabled: false,
          localDataDir: tmpDir,
        },
        repo,
        blobStore,
      });

      // Production CORS does not reflect untrusted cross-origin credentials
      const corsRes = await request(app)
        .get('/api/health')
        .set('Origin', 'https://evil.example.com')
        .expect(200);
      expect(corsRes.headers['access-control-allow-origin']).toBeUndefined();
      expect(corsRes.body.aiMode).toBeTruthy();

      await repo.createInvestigation({
        id: 'inv_prod_sse',
        triggerReportId: 'found_1',
        triggerReportType: 'found',
        status: 'completed',
        currentStage: 'Completed',
        aiMode: 'demo_fallback',
        startedAt: new Date().toISOString(),
        completedAt: new Date().toISOString(),
        summary: 'SSE proxy test',
        error: null,
      });

      // SSE stream sets X-Accel-Buffering: no for Cloud Run proxy compatibility
      const server = app.listen(0, '127.0.0.1');
      await new Promise<void>((resolve) => server.once('listening', resolve));
      const port = (server.address() as { port: number }).port;
      try {
        const controller = new AbortController();
        const sseResp = await fetch(
          `http://127.0.0.1:${port}/api/investigations/inv_prod_sse/stream`,
          { signal: controller.signal },
        );
        expect(sseResp.status).toBe(200);
        expect(sseResp.headers.get('x-accel-buffering')).toBe('no');
        expect(sseResp.headers.get('content-type')).toContain('text/event-stream');
        controller.abort();
      } finally {
        server.close();
      }
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
