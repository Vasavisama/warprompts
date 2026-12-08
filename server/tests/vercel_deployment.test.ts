import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { LocalBlobStore } from '../src/storage/blobStore.js';
import { LocalRepository } from '../src/storage/localRepository.js';

describe('Vercel Fullstack Deployment Readiness', () => {
  it('validates vercel.json and api/index.ts ESM serverless entrypoint', async () => {
    const repoRoot = path.resolve(process.cwd(), '..');
    const vercelBytes = await fs.readFile(path.join(repoRoot, 'vercel.json'));
    // Ensure strict UTF-8 without BOM so Vercel's parser accepts vercel.json cleanly
    expect(vercelBytes[0] === 0xef && vercelBytes[1] === 0xbb && vercelBytes[2] === 0xbf).toBe(false);
    const vercel = JSON.parse(vercelBytes.toString('utf8'));

    expect(vercel.version).toBe(2);
    expect(vercel.buildCommand).toBe('npm run build');
    expect(vercel.outputDirectory).toBe('client/dist');
    expect(vercel.functions['api/index.ts']).toBeDefined();
    expect(vercel.functions['api/index.ts'].maxDuration).toBeGreaterThanOrEqual(30);
    expect(vercel.functions['api/index.ts'].maxDuration).toBeLessThanOrEqual(300);
    expect(vercel.functions['api/index.ts'].includeFiles).toContain('server/dist');
    expect(vercel.functions['api/index.ts'].includeFiles).toContain('shared/dist');
    expect(vercel.functions['api/index.ts'].includeFiles).toContain('@img');

    const dests = (vercel.rewrites as Array<{ source: string; destination: string }>).map(
      (r) => `${r.source}->${r.destination}`,
    );
    expect(dests).toContain('/api->/api/index.ts');
    expect(dests).toContain('/api/(.*)->/api/index.ts');
    expect(dests.some((d) => d.endsWith('->/index.html'))).toBe(true);

    const apiPkgRaw = await fs.readFile(path.join(repoRoot, 'api/package.json'), 'utf8');
    expect(JSON.parse(apiPkgRaw).type).toBe('module');

    const apiEntry = await fs.readFile(path.join(repoRoot, 'api/index.ts'), 'utf8');
    expect(apiEntry).toContain("import('../server/dist/app.js')");
    expect(apiEntry).toContain('export default async function handler');
    expect(apiEntry).not.toContain('.listen(');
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

      // Even with ?async=true, serverless mode finishes investigation before returning 201
      const createRes = await marcus
        .post('/api/reports/found?async=true')
        .field('category', 'bag')
        .field('title', 'Vercel Serverless Found Bag Test')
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

      // SSE stream closes immediately on terminal state in serverless mode instead of timing out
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
