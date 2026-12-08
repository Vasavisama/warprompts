import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { generateDemoSampleBagBuffer } from '../src/seed/demoSeed.js';
import { LocalBlobStore } from '../src/storage/blobStore.js';
import { LocalRepository } from '../src/storage/localRepository.js';

describe('Gemini Unavailability & Explicit Fallback Transparency', () => {
  it('identifies fallback explicitly and never claims live_gemini when Gemini API call fails or is unavailable', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trace-gemini-fallback-'));
    const repo = new LocalRepository(tmpDir, true);
    const blobStore = new LocalBlobStore(tmpDir);

    const bogusKey = 'FAKE_INVALID_GEMINI_KEY_SHOULD_NEVER_LEAK';
    const { app } = await createApp({
      config: {
        nodeEnv: 'test',
        geminiApiKey: bogusKey,
        geminiModel: 'gemini-2.5-flash',
        demoModeEnabled: true,
        localDataDir: tmpDir,
      },
      repo,
      blobStore,
    });

    const marcus = request.agent(app);
    await marcus.post('/api/auth/demo-switch').send({ personaId: 'user_demo_marcus' }).expect(200);

    const samplePng = await generateDemoSampleBagBuffer();
    const foundRes = await marcus
      .post('/api/reports/found')
      .field('category', 'bag')
      .field('title', 'Found Navy Blue 15-inch Laptop Bag')
      .field('description', 'Navy blue 15-inch Targus laptop bag near North Campus Library.')
      .field('color', 'Navy Blue')
      .field('brand', 'Targus')
      .field('locationName', 'North Campus Library')
      .field('foundAt', new Date().toISOString())
      .attach('photo', samplePng, { filename: 'bag.png', contentType: 'image/png' })
      .expect(201);

    const invId = foundRes.body.investigation.id as string;
    const invRes = await marcus.get(`/api/investigations/${invId}`).expect(200);

    // Must downgrade investigation aiMode to demo_fallback, never claiming live_gemini succeeded
    expect(invRes.body.investigation.aiMode).toBe('demo_fallback');

    const visualExecs = invRes.body.executions.filter(
      (e: { agentName: string }) => e.agentName === 'VisualIntelligenceAgent',
    );
    expect(visualExecs.length).toBe(2);
    expect(visualExecs[0].status).toBe('failed');
    expect(visualExecs[0].executionMode).toBe('live_gemini');
    expect(visualExecs[1].status).toBe('succeeded');
    expect(visualExecs[1].executionMode).toBe('demo_fallback');
    expect(visualExecs[1].structuredOutput.analysisMode).toBe('demo_fallback');

    // DetectiveMatchingAgent still completes independently!
    const matchExec = invRes.body.executions.find(
      (e: { agentName: string }) => e.agentName === 'DetectiveMatchingAgent',
    );
    expect(matchExec).toBeDefined();
    expect(matchExec.status).toBe('succeeded');
    expect(invRes.body.matches[0].lostReportId).toBe('lost_demo_blue_bag');

    // Secret API key must NEVER appear anywhere in API payloads
    expect(JSON.stringify(invRes.body)).not.toContain(bogusKey);
  });
});
