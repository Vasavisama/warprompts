import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { LocalBlobStore } from '../src/storage/blobStore.js';
import { LocalRepository } from '../src/storage/localRepository.js';

describe('Vercel Services Container Deployment Readiness', () => {
  it('validates BOM-free vercel.json services container config and Dockerfile runtime contract', async () => {
    const repoRoot = path.resolve(process.cwd(), '..');
    const vercelBytes = await fs.readFile(path.join(repoRoot, 'vercel.json'));
    expect(vercelBytes[0] === 0xef && vercelBytes[1] === 0xbb && vercelBytes[2] === 0xbf).toBe(false);

    const vercel = JSON.parse(vercelBytes.toString('utf8'));
    expect(vercel.services).toBeDefined();
    expect(vercel.services.app).toEqual({
      root: '.',
      runtime: 'container',
      entrypoint: 'Dockerfile',
    });
    expect(vercel.rewrites).toEqual([
      {
        source: '/(.*)',
        destination: { service: 'app' },
      },
    ]);

    const dockerfile = await fs.readFile(path.join(repoRoot, 'Dockerfile'), 'utf8');
    expect(dockerfile).toContain('npm run build');
    expect(dockerfile).toContain('client/dist');
    expect(dockerfile).toContain('server/dist');
    expect(dockerfile).toContain('server/dist/index.js');
    expect(dockerfile).toContain('/api/health');
  });

  it('completes investigations synchronously on VERCEL=1 even when ?async=true is requested and ends terminal SSE streams cleanly', async () => {
    const prevVercel = process.env.VERCEL;
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trace-vercel-'));
    try {
      process.env.VERCEL = '1';
      const repo = new LocalRepository(tmpDir, true);
      const blobStore = new LocalBlobStore(tmpDir);
      const { app } = await createApp({
        config: { nodeEnv: 'test', demoModeEnabled: true, localDataDir: tmpDir },
        repo,
        blobStore,
      });

      const marcus = request.agent(app);
      await marcus.post('/api/auth/demo-switch').send({ personaId: 'user_demo_marcus' }).expect(200);

      const createRes = await marcus
        .post('/api/reports/found?async=true')
        .field('category', 'bag')
        .field('title', 'Vercel Services Found Bag Test')
        .field('description', 'Navy blue 15 inch Targus laptop bag found in library')
        .field('color', 'navy blue')
        .field('brand', 'Targus')
        .field('locationName', 'North Campus Library')
        .field('foundAt', new Date().toISOString())
        .field('custodyLocation', 'Campus Desk')
        .field('useDemoSamplePhoto', 'true')
        .expect(201);

      expect(['awaiting_claimant_verification', 'completed']).toContain(
        createRes.body.investigation.status,
      );
      expect(createRes.body.investigation.status).not.toBe('queued');

      const execs = await repo.listAgentExecutions(createRes.body.investigation.id);
      expect(execs.length).toBeGreaterThanOrEqual(2);
      expect(
        execs.some((e) => e.agentName === 'VisualIntelligenceAgent' && e.status === 'succeeded'),
      ).toBe(true);
      expect(
        execs.some((e) => e.agentName === 'DetectiveMatchingAgent' && e.status === 'succeeded'),
      ).toBe(true);

      const sseRes = await request(app)
        .get(`/api/investigations/${createRes.body.investigation.id}/stream`)
        .expect(200);
      expect(sseRes.headers['content-type']).toContain('text/event-stream');
      expect(sseRes.text).toContain(createRes.body.investigation.id);
    } finally {
      if (prevVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = prevVercel;
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
