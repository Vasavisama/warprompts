import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { evaluateCandidatePair } from '../src/agents/detectiveMatching.js';
import { dispatchNotification } from '../src/agents/notification.js';
import { createApp } from '../src/app.js';
import { buildDemoSnapshot, generateDemoSampleBagBuffer } from '../src/seed/demoSeed.js';
import { LocalBlobStore } from '../src/storage/blobStore.js';
import { LocalRepository } from '../src/storage/localRepository.js';

describe('TRACE Agents, Matching, Moderation & Image Security', () => {
  let tmpDir: string;
  let repo: LocalRepository;
  let app: Awaited<ReturnType<typeof createApp>>['app'];

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trace-agents-'));
    repo = new LocalRepository(tmpDir, true);
    const blobStore = new LocalBlobStore(tmpDir);
    const ctx = await createApp({
      config: {
        nodeEnv: 'test',
        geminiApiKey: '',
        demoModeEnabled: true,
        localDataDir: tmpDir,
      },
      repo,
      blobStore,
    });
    app = ctx.app;
  });

  it('scores matching items high and caps mismatched category candidates cleanly', () => {
    const snapshot = buildDemoSnapshot();
    const blueBag = snapshot.lost_reports.find((r) => r.id === 'lost_demo_blue_bag')!;
    const decoyDuffel = snapshot.lost_reports.find((r) => r.id === 'lost_demo_navy_duffel')!;
    const decoyEarbuds = snapshot.lost_reports.find((r) => r.id === 'lost_demo_prev_earbuds')!;

    const foundBlueBag = {
      id: 'found_test_1',
      finderId: 'user_demo_marcus',
      finderName: 'Marcus Vance',
      status: 'open' as const,
      category: 'bag' as const,
      title: 'Found Navy Blue 15-inch Laptop Bag',
      description:
        'Navy blue 15-inch padded Targus laptop bag with black shoulder strap found at North Campus Library.',
      color: 'Navy Blue',
      brand: 'Targus',
      distinctiveMarks: 'Silver zipper pulls',
      locationName: 'North Campus Library',
      foundAt: new Date().toISOString(),
      custodyLocation: 'North Library Desk',
      imageIds: [],
      visualMetadata: null,
      unexposedVisualDetails: [],
      isDemoSeed: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const matchBlue = evaluateCandidatePair({
      lostReport: blueBag,
      foundReport: foundBlueBag,
      investigationId: 'inv_unit',
    });
    const matchDuffel = evaluateCandidatePair({
      lostReport: decoyDuffel,
      foundReport: foundBlueBag,
      investigationId: 'inv_unit',
    });
    const matchEarbuds = evaluateCandidatePair({
      lostReport: decoyEarbuds,
      foundReport: foundBlueBag,
      investigationId: 'inv_unit',
    });

    expect(matchBlue.overallScore).toBeGreaterThan(matchDuffel.overallScore);
    expect(matchDuffel.conflictingEvidence.length).toBeGreaterThan(0);
    expect(matchEarbuds.overallScore).toBeLessThanOrEqual(34);
  });

  it('deduplicates notifications using dedupeKey', async () => {
    const first = await dispatchNotification(repo, {
      userId: 'user_demo_maya',
      type: 'match_found',
      title: 'Match Alert',
      body: 'Candidate found.',
      relatedEntityType: 'match',
      relatedEntityId: 'm_1',
      dedupeKey: 'unique_alert_1',
    });
    const second = await dispatchNotification(repo, {
      userId: 'user_demo_maya',
      type: 'match_found',
      title: 'Match Alert',
      body: 'Candidate found.',
      relatedEntityType: 'match',
      relatedEntityId: 'm_1',
      dedupeKey: 'unique_alert_1',
    });

    expect(first.deduplicated).toBe(false);
    expect(second.deduplicated).toBe(true);
  });

  it('routes borderline answers to manual_review and allows moderator approval to unlock recovery', async () => {
    const marcus = request.agent(app);
    const maya = request.agent(app);
    const mod = request.agent(app);

    await marcus.post('/api/auth/demo-switch').send({ personaId: 'user_demo_marcus' }).expect(200);
    await maya.post('/api/auth/demo-switch').send({ personaId: 'user_demo_maya' }).expect(200);
    await mod.post('/api/auth/demo-switch').send({ personaId: 'user_demo_mod' }).expect(200);

    const samplePhoto = await generateDemoSampleBagBuffer();
    const foundRes = await marcus
      .post('/api/reports/found')
      .field('category', 'bag')
      .field('title', 'Found Navy Blue 15-inch Laptop Bag')
      .field('description', 'Found navy blue 15-inch Targus laptop bag at North Campus Library.')
      .field('color', 'Navy Blue')
      .field('brand', 'Targus')
      .field('locationName', 'North Campus Library')
      .field('foundAt', new Date().toISOString())
      .attach('photo', samplePhoto, { filename: 'bag.png', contentType: 'image/png' })
      .expect(201);

    const imageId = foundRes.body.report.imageIds[0] as string;

    // Unauthenticated image request is blocked (401)
    await request(app).get(`/api/images/${imageId}`).expect(401);

    // Matched claimant Maya IS authorized to view found image (200)
    await maya.get(`/api/images/${imageId}`).expect(200);

    const invId = foundRes.body.investigation.id as string;
    const invRes = await maya.get(`/api/investigations/${invId}`).expect(200);
    const matchId = invRes.body.matches[0].id as string;

    const verInit = await maya.post('/api/verification/initiate').send({ matchId }).expect(201);
    const sessionId = verInit.body.session.id as string;

    // Partial / borderline answers trigger manual_review
    const borderlineAnswers = [
      { questionId: verInit.body.session.questions[0].id, answerText: 'Some kind of silver pin' },
      { questionId: verInit.body.session.questions[1].id, answerText: 'A notebook maybe' },
      { questionId: verInit.body.session.questions[2].id, answerText: 'Unknown' },
    ];

    const subRes = await maya
      .post(`/api/verification/${sessionId}/submit`)
      .send({ answers: borderlineAnswers })
      .expect(200);
    expect(subRes.body.session.status).toBe('manual_review');
    expect(subRes.body.recovery).toBeNull();

    // Non-moderator cannot resolve manual review (403)
    await maya
      .post(`/api/verification/${sessionId}/moderator-resolve`)
      .send({ decision: 'passed', notes: 'Self approve' })
      .expect(403);

    // Moderator approves -> Recovery created!
    const modRes = await mod
      .post(`/api/verification/${sessionId}/moderator-resolve`)
      .send({ decision: 'passed', notes: 'Verified student ID and pocket pin in person.' })
      .expect(200);
    expect(modRes.body.session.status).toBe('passed');
    expect(modRes.body.recovery.id).toMatch(/^rec_/);
  });
});
