import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { LocalBlobStore } from '../src/storage/blobStore.js';
import { LocalRepository } from '../src/storage/localRepository.js';
import { generateDemoSampleBagBuffer } from '../src/seed/demoSeed.js';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';

describe('TRACE Multi-Agent Backend & End-to-End Workflow', () => {
  let tmpDir: string;
  let app: Awaited<ReturnType<typeof createApp>>['app'];

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trace-test-'));
    const repo = new LocalRepository(tmpDir, true);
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

  it('reports truthful system status and health without claiming live Gemini when unconfigured', async () => {
    const res = await request(app).get('/api/health').expect(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.aiMode).toBe('demo_fallback');
    expect(res.body.geminiConfigured).toBe(false);
    expect(res.body.persistenceMode).toBe('local_json');
  });

  it('protects private verification traits on public lost report endpoints', async () => {
    // Public list must strip privateVerificationTraits
    const listRes = await request(app).get('/api/reports/lost').expect(200);
    const blueBag = listRes.body.reports.find((r: { id: string }) => r.id === 'lost_demo_blue_bag');
    expect(blueBag).toBeDefined();
    expect(blueBag.privateVerificationTraits).toBeUndefined();

    // Marcus (finder, non-owner) viewing Maya's lost report must NOT see privateVerificationTraits
    const marcusAgent = request.agent(app);
    await marcusAgent
      .post('/api/auth/demo-switch')
      .send({ personaId: 'user_demo_marcus' })
      .expect(200);

    const marcusDetail = await marcusAgent.get('/api/reports/lost/lost_demo_blue_bag').expect(200);
    expect(marcusDetail.body.report.privateVerificationTraits).toBeUndefined();

    // Maya (owner) viewing her own lost report CAN see her privateVerificationTraits
    const mayaAgent = request.agent(app);
    await mayaAgent
      .post('/api/auth/demo-switch')
      .send({ personaId: 'user_demo_maya' })
      .expect(200);

    const mayaDetail = await mayaAgent.get('/api/reports/lost/lost_demo_blue_bag').expect(200);
    expect(Array.isArray(mayaDetail.body.report.privateVerificationTraits)).toBe(true);
    expect(mayaDetail.body.report.privateVerificationTraits.length).toBe(3);
  });

  it('validates lost-item creation and rejects invalid payloads or corrupt uploads', async () => {
    const mayaAgent = request.agent(app);
    await mayaAgent.post('/api/auth/demo-switch').send({ personaId: 'user_demo_maya' }).expect(200);

    // Missing privateVerificationTraits must fail Zod validation
    await mayaAgent
      .post('/api/reports/lost')
      .send({
        category: 'electronics',
        title: 'Silver MacBook Pro',
        publicDescription: 'Lost my silver MacBook Pro near Engineering Hall.',
        color: 'Silver',
        locationName: 'Engineering Hall',
        occurredAt: new Date().toISOString(),
        privateVerificationTraits: [],
      })
      .expect(400);

    // Valid creation succeeds
    const created = await mayaAgent
      .post('/api/reports/lost')
      .send({
        category: 'electronics',
        title: 'Silver MacBook Pro 14',
        publicDescription: 'Lost my silver MacBook Pro 14-inch near Engineering Hall lobby.',
        color: 'Silver',
        brand: 'Apple',
        locationName: 'Engineering Hall',
        occurredAt: new Date().toISOString(),
        privateVerificationTraits: ['Engraved M.L. on bottom aluminum cover'],
      })
      .expect(201);

    expect(created.body.report.id).toMatch(/^lost_/);
    expect(created.body.investigation.id).toMatch(/^inv_/);

    // Reject non-image binary masquerading as photo
    await mayaAgent
      .post('/api/reports/found')
      .field('category', 'bag')
      .field('title', 'Found suspicious file')
      .field('description', 'Testing malformed file upload protection.')
      .field('color', 'Blue')
      .field('locationName', 'North Campus Library')
      .field('foundAt', new Date().toISOString())
      .attach('photo', Buffer.from('not-a-real-image'), {
        filename: 'fake.jpg',
        contentType: 'image/jpeg',
      })
      .expect(400);
  });

  it('executes full end-to-end Blue Laptop Bag scenario with matching, verification guardrails, and dual handover', async () => {
    const marcusAgent = request.agent(app);
    const mayaAgent = request.agent(app);

    await marcusAgent.post('/api/auth/demo-switch').send({ personaId: 'user_demo_marcus' }).expect(200);
    await mayaAgent.post('/api/auth/demo-switch').send({ personaId: 'user_demo_maya' }).expect(200);

    // 1. Finder Marcus submits Found Blue Laptop Bag with photograph
    const samplePhoto = await generateDemoSampleBagBuffer();
    const foundRes = await marcusAgent
      .post('/api/reports/found')
      .field('category', 'bag')
      .field('title', 'Found Navy Blue 15-inch Laptop Bag')
      .field(
        'description',
        'Found a navy blue 15-inch padded Targus laptop bag with black shoulder strap near North Campus Library study area.',
      )
      .field('color', 'Navy Blue')
      .field('brand', 'Targus')
      .field('distinctiveMarks', 'Silver zipper pulls, black reinforced top handle')
      .field('locationName', 'North Campus Library')
      .field('foundAt', new Date().toISOString())
      .field('custodyLocation', 'North Library Security Desk')
      .attach('photo', samplePhoto, { filename: 'found-bag.png', contentType: 'image/png' })
      .expect(201);

    const invId = foundRes.body.investigation.id as string;
    expect(foundRes.body.report.imageIds.length).toBe(1);

    // 2. Check Investigation Centre records: Visual, Detective, Notification ran — Verification did NOT auto-run!
    const invRes = await marcusAgent.get(`/api/investigations/${invId}`).expect(200);
    const execNames = invRes.body.executions.map((e: { agentName: string }) => e.agentName);
    expect(execNames).toEqual([
      'VisualIntelligenceAgent',
      'DetectiveMatchingAgent',
      'NotificationAgent',
    ]);
    expect(invRes.body.investigation.status).toBe('awaiting_claimant_verification');

    // 3. Verify Detective Matching ranked Maya's blue laptop bag #1 above decoys
    const matches = invRes.body.matches;
    expect(matches.length).toBeGreaterThanOrEqual(3);
    expect(matches[0].lostReportId).toBe('lost_demo_blue_bag');
    expect(matches[0].overallScore).toBeGreaterThanOrEqual(70);
    const topMatchId = matches[0].id as string;

    // 4. Verify Maya received a sanitized notification (no private traits leaked!)
    const notifRes = await mayaAgent.get('/api/notifications').expect(200);
    const matchNotif = notifRes.body.notifications.find(
      (n: { relatedEntityId: string }) => n.relatedEntityId === topMatchId,
    );
    expect(matchNotif).toBeDefined();
    expect(matchNotif.body.toLowerCase()).not.toContain('mountain');
    expect(matchNotif.body.toLowerCase()).not.toContain('robotics');

    // 5. Unauthorized user (Marcus) CANNOT initiate verification on Maya's lost item
    await marcusAgent
      .post('/api/verification/initiate')
      .send({ matchId: topMatchId })
      .expect(403);

    // 6. Maya explicitly initiates Ownership Verification
    const initVerRes = await mayaAgent
      .post('/api/verification/initiate')
      .send({ matchId: topMatchId })
      .expect(201);

    const session = initVerRes.body.session;
    expect(session.status).toBe('pending');
    expect(session.questions.length).toBe(3);
    // CRITICAL SECURITY CHECK: serverRubric must NEVER be returned to client
    expect(session.serverRubric).toBeUndefined();
    const joinedPrompts = session.questions.map((q: { prompt: string }) => q.prompt.toLowerCase()).join(' ');
    expect(joinedPrompts).not.toContain('mountain');
    expect(joinedPrompts).not.toContain('robotics');
    expect(joinedPrompts).not.toContain('frayed');

    // 7. Wrong answers fail verification and do NOT unlock recovery
    const badAnswers = session.questions.map((q: { id: string }) => ({
      questionId: q.id,
      answerText: 'I think there is a red apple and gold watch inside',
    }));
    const failVerRes = await mayaAgent
      .post(`/api/verification/${session.id}/submit`)
      .send({ answers: badAnswers })
      .expect(200);

    expect(failVerRes.body.session.status).toBe('failed');
    expect(failVerRes.body.recovery).toBeNull();

    // Verify no recovery exists yet
    const mayaRecsBefore = await mayaAgent.get('/api/recoveries').expect(200);
    expect(
      mayaRecsBefore.body.recoveries.find((r: { matchId: string }) => r.matchId === topMatchId),
    ).toBeUndefined();

    // 8. Correct answers pass verification and unlock Recovery Coordinator
    const goodAnswers = [
      {
        questionId: session.questions[0].id,
        answerText: 'A silver mountain enamel pin inside the front zippered pocket',
      },
      {
        questionId: session.questions[1].id,
        answerText: 'A spiral notebook with a teal NIAT Robotics sticker',
      },
      {
        questionId: session.questions[2].id,
        answerText: 'A frayed dark-grey braided USB-C cable in the side mesh pouch',
      },
    ];
    const passVerRes = await mayaAgent
      .post(`/api/verification/${session.id}/submit`)
      .send({ answers: goodAnswers })
      .expect(200);

    expect(passVerRes.body.session.status).toBe('passed');
    expect(passVerRes.body.recovery).toBeDefined();
    const recoveryId = passVerRes.body.recovery.id as string;
    const handoverCode = passVerRes.body.recovery.handoverCode as string;
    expect(handoverCode).toHaveLength(6);

    // 9. Schedule recovery & test dual handover confirmation invariant
    await mayaAgent
      .post(`/api/recoveries/${recoveryId}/schedule`)
      .send({
        handoverMethod: 'campus_desk',
        handoverLocation: 'North Library Security Desk',
        scheduledFor: new Date(Date.now() + 3600 * 1000).toISOString(),
        notes: 'Picking up at 5 PM',
      })
      .expect(200);

    // Invalid handover code rejected
    await mayaAgent
      .post(`/api/recoveries/${recoveryId}/confirm`)
      .send({ handoverCode: 'WRONG1' })
      .expect(400);

    // Claimant confirms alone -> NOT yet recovered!
    const claimantConfirm = await mayaAgent
      .post(`/api/recoveries/${recoveryId}/confirm`)
      .send({ handoverCode })
      .expect(200);

    expect(claimantConfirm.body.recovery.claimantConfirmedAt).toBeTruthy();
    expect(claimantConfirm.body.recovery.finderConfirmedAt).toBeNull();
    expect(claimantConfirm.body.recovery.status).toBe('ready_for_pickup');

    // Finder confirms -> NOW marked recovered!
    const finderRecView = await marcusAgent.get(`/api/recoveries/${recoveryId}`).expect(200);
    expect(finderRecView.body.recovery.handoverCode).toBeUndefined();
    expect(finderRecView.body.recovery.handoverCodeHash).toBeUndefined();

    const finderConfirm = await marcusAgent
      .post(`/api/recoveries/${recoveryId}/confirm`)
      .send({ handoverCode })
      .expect(200);

    expect(finderConfirm.body.recovery.status).toBe('recovered');
    expect(finderConfirm.body.recovery.recoveredAt).toBeTruthy();

    // Non-moderator cannot reset demo (403); Moderator resets cleanly (200)
    await mayaAgent.post('/api/demo/reset').expect(403);
    const modAgent = request.agent(app);
    await modAgent.post('/api/auth/demo-switch').send({ personaId: 'user_demo_mod' }).expect(200);
    await modAgent.post('/api/demo/reset').expect(200);
    const afterResetFound = await mayaAgent.get('/api/reports/found').expect(200);
    expect(afterResetFound.body.reports.length).toBe(1);
  });
});
