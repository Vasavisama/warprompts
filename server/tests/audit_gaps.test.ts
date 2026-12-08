import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { LocalBlobStore } from '../src/storage/blobStore.js';
import { LocalRepository } from '../src/storage/localRepository.js';

describe('Audit Verification: Persistence, SSE, Auth, and Moderator APIs', () => {
  it('persists reports and investigations to disk db.json across repository restarts', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trace-persist-'));

    const repo1 = new LocalRepository(tmpDir, false);
    const blob1 = new LocalBlobStore(tmpDir);
    const ctx1 = await createApp({
      config: { nodeEnv: 'test', geminiApiKey: '', demoModeEnabled: true, localDataDir: tmpDir },
      repo: repo1,
      blobStore: blob1,
    });

    const agent1 = request.agent(ctx1.app);
    await agent1.post('/api/auth/demo-switch').send({ personaId: 'user_demo_maya' }).expect(200);
    const created = await agent1
      .post('/api/reports/lost')
      .send({
        category: 'keys',
        title: 'Brass Dorm Keychain',
        publicDescription: 'Lost brass keychain with 3 keys near Engineering Hall.',
        color: 'Brass',
        locationName: 'Engineering Hall',
        occurredAt: new Date().toISOString(),
        privateVerificationTraits: ['Small blue tile tracker attached'],
      })
      .expect(201);

    const createdReportId = created.body.report.id as string;

    // Simulate fresh server restart reading from same tmpDir/db.json
    const repo2 = new LocalRepository(tmpDir, false);
    const blob2 = new LocalBlobStore(tmpDir);
    const ctx2 = await createApp({
      config: { nodeEnv: 'test', geminiApiKey: '', demoModeEnabled: true, localDataDir: tmpDir },
      repo: repo2,
      blobStore: blob2,
    });

    const listAfterRestart = await request(ctx2.app).get('/api/reports/lost').expect(200);
    const reloaded = listAfterRestart.body.reports.find(
      (r: { id: string }) => r.id === createdReportId,
    );
    expect(reloaded).toBeDefined();
    expect(reloaded.title).toBe('Brass Dorm Keychain');
  });

  it('verifies /api/system/status, /api/dashboard, /api/matches, auth register/login, moderator weights, and SSE stream', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trace-sse-'));
    const repo = new LocalRepository(tmpDir, true);
    const blobStore = new LocalBlobStore(tmpDir);
    const { app } = await createApp({
      config: { nodeEnv: 'test', geminiApiKey: '', demoModeEnabled: true, localDataDir: tmpDir },
      repo,
      blobStore,
    });

    const sys = await request(app).get('/api/system/status').expect(200);
    expect(sys.body.status).toBe('ok');
    expect(sys.body.aiMode).toBe('demo_fallback');

    const dash = await request(app).get('/api/dashboard').expect(200);
    expect(dash.body.stats.lostCount).toBe(5);
    expect(dash.body.stats.recoveredCount).toBe(1);

    const matchesRes = await request(app).get('/api/matches').expect(200);
    expect(matchesRes.body.matches.length).toBeGreaterThanOrEqual(1);
    const matchDetail = await request(app)
      .get(`/api/matches/${matchesRes.body.matches[0].id}`)
      .expect(200);
    expect(matchDetail.body.match.dimensionScores).toBeDefined();

    // Register & login flow
    await request(app)
      .post('/api/auth/register')
      .send({
        email: 'student.new@campus.edu',
        displayName: 'New Student',
        password: 'password123',
      })
      .expect(201);

    await request(app)
      .post('/api/auth/login')
      .send({ email: 'student.new@campus.edu', password: 'password123' })
      .expect(200);

    // Moderator weights update
    const mod = request.agent(app);
    await mod.post('/api/auth/demo-switch').send({ personaId: 'user_demo_mod' }).expect(200);
    const ov = await mod.get('/api/moderator/overview').expect(200);
    expect(ov.body.weights.visual).toBe(0.2);

    const updatedWeights = { ...ov.body.weights, visual: 0.25, color: 0.15 };
    const putW = await mod.put('/api/moderator/weights').send(updatedWeights).expect(200);
    expect(putW.body.weights.visual).toBe(0.25);

    // Verify SSE stream delivers snapshot payload over HTTP
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as { port: number }).port;

    try {
      const ssePayload = await new Promise<string>((resolve, reject) => {
        const req = http.get(
          `http://127.0.0.1:${port}/api/investigations/inv_demo_prev_earbuds/stream`,
          (res) => {
            expect(res.headers['content-type']).toContain('text/event-stream');
            let buf = '';
            res.on('data', (chunk: Buffer) => {
              buf += chunk.toString('utf8');
              if (buf.includes('\n\n')) {
                req.destroy();
                resolve(buf);
              }
            });
          },
        );
        req.on('error', reject);
      });

      expect(ssePayload).toContain('data: ');
      const jsonLine = ssePayload.split('\n').find((l) => l.startsWith('data: '))!;
      const parsed = JSON.parse(jsonLine.slice(6));
      expect(parsed.investigation.id).toBe('inv_demo_prev_earbuds');
      expect(parsed.executions.length).toBe(4);

      // Progressive async investigation streaming test: POST /api/reports/found?async=true
      const marcus = request.agent(app);
      await marcus.post('/api/auth/demo-switch').send({ personaId: 'user_demo_marcus' }).expect(200);
      const asyncRes = await marcus
        .post('/api/reports/found?async=true')
        .send({
          category: 'bag',
          title: 'Async Streamed Blue Laptop Bag',
          description: 'Navy blue 15-inch padded Targus laptop bag found at North Campus Library.',
          color: 'Navy Blue',
          brand: 'Targus',
          locationName: 'North Campus Library',
          foundAt: new Date().toISOString(),
          useDemoSamplePhoto: true,
        })
        .expect(201);

      expect(asyncRes.body.investigation.status).toBe('queued');
      const asyncInvId = asyncRes.body.investigation.id as string;

      const streamedStages = await new Promise<string[]>((resolve, reject) => {
        const stages: string[] = [];
        const req = http.get(
          `http://127.0.0.1:${port}/api/investigations/${asyncInvId}/stream`,
          (res) => {
            let acc = '';
            res.on('data', (chunk: Buffer) => {
              acc += chunk.toString('utf8');
              const frames = acc.split('\n\n');
              acc = frames.pop() ?? '';
              for (const frame of frames) {
                const line = frame.split('\n').find((l) => l.startsWith('data: '));
                if (!line) continue;
                const data = JSON.parse(line.slice(6));
                stages.push(data.investigation.status);
                if (
                  data.investigation.status === 'awaiting_claimant_verification' ||
                  data.investigation.status === 'completed' ||
                  data.investigation.status === 'failed'
                ) {
                  req.destroy();
                  resolve(stages);
                }
              }
            });
          },
        );
        req.on('error', reject);
      });

      expect(streamedStages.length).toBeGreaterThanOrEqual(2);
      expect(streamedStages[streamedStages.length - 1]).toBe('awaiting_claimant_verification');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
