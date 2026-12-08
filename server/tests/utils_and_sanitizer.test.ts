import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MATCHING_WEIGHTS,
  type FoundReportRecord,
  type LostReportRecord,
  type RecoveryRecord,
  type User,
  type UserRecord,
  type VerificationSessionRecord,
} from '@trace/shared';
import { runDetectiveMatchingAgent } from '../src/agents/detectiveMatching.js';
import { generateDemoSampleBagBuffer } from '../src/seed/demoSeed.js';
import {
  ImageValidationError,
  MAX_IMAGE_BYTES,
  validateAndProcessImage,
} from '../src/utils/imageProcessor.js';
import {
  cleanText,
  isPrivilegedRole,
  sanitizeFoundReport,
  sanitizeLostReport,
  sanitizeRecovery,
  sanitizeUser,
  sanitizeVerificationSession,
} from '../src/utils/sanitizer.js';

describe('Sanitizer & Security Redaction Utilities', () => {
  const regularUser: User = {
    id: 'user_1',
    email: 'user1@campus.edu',
    displayName: 'User One',
    role: 'user',
    isDemoUser: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  const otherUser: User = {
    ...regularUser,
    id: 'user_2',
    email: 'user2@campus.edu',
  };

  const moderatorUser: User = {
    ...regularUser,
    id: 'mod_1',
    role: 'moderator',
  };

  it('strips passwordHash from UserRecord and detects privileged roles', () => {
    const raw: UserRecord = {
      ...regularUser,
      passwordHash: '$2a$10$secrethash',
    };
    const sanitized = sanitizeUser(raw);
    expect('passwordHash' in sanitized).toBe(false);
    expect(sanitized.id).toBe('user_1');
    expect(isPrivilegedRole(null)).toBe(false);
    expect(isPrivilegedRole(regularUser)).toBe(false);
    expect(isPrivilegedRole(moderatorUser)).toBe(true);
    expect(isPrivilegedRole({ ...regularUser, role: 'admin' })).toBe(true);
  });

  it('redacts private verification traits and withheld finder details based on viewer ownership', () => {
    const lost: LostReportRecord = {
      id: 'lost_1',
      reporterId: 'user_1',
      reporterName: 'User One',
      status: 'open',
      category: 'bag',
      title: 'Blue Bag',
      publicDescription: 'Navy blue bag lost near library.',
      color: 'Navy Blue',
      brand: 'Targus',
      distinctivePublicSummary: 'Silver zipper',
      locationName: 'North Library',
      occurredAt: '2026-01-01T10:00:00.000Z',
      imageIds: [],
      visualMetadata: null,
      privateVerificationTraits: ['Secret key inside pocket'],
      createdAt: '2026-01-01T10:00:00.000Z',
      updatedAt: '2026-01-01T10:00:00.000Z',
    };

    expect(sanitizeLostReport(lost, null, true).privateVerificationTraits).toBeUndefined();
    expect(sanitizeLostReport(lost, otherUser, true).privateVerificationTraits).toBeUndefined();
    expect(sanitizeLostReport(lost, regularUser, false).privateVerificationTraits).toBeUndefined();
    expect(sanitizeLostReport(lost, regularUser, true).privateVerificationTraits).toEqual([
      'Secret key inside pocket',
    ]);
    expect(sanitizeLostReport(lost, moderatorUser, true).privateVerificationTraits).toEqual([
      'Secret key inside pocket',
    ]);

    const found: FoundReportRecord = {
      id: 'found_1',
      finderId: 'user_2',
      finderName: 'User Two',
      status: 'open',
      category: 'bag',
      title: 'Found Blue Bag',
      description: 'Found navy bag.',
      color: 'Navy Blue',
      brand: 'Targus',
      distinctiveMarks: 'Silver zipper',
      locationName: 'North Library',
      foundAt: '2026-01-01T11:00:00.000Z',
      custodyLocation: 'Security Desk',
      imageIds: [],
      visualMetadata: null,
      unexposedVisualDetails: ['Red fountain pen in side sleeve'],
      createdAt: '2026-01-01T11:00:00.000Z',
      updatedAt: '2026-01-01T11:00:00.000Z',
    };

    expect(sanitizeFoundReport(found, regularUser, true).unexposedVisualDetails).toBeUndefined();
    expect(sanitizeFoundReport(found, otherUser, true).unexposedVisualDetails).toEqual([
      'Red fountain pen in side sleeve',
    ]);
    expect(sanitizeFoundReport(found, moderatorUser, true).unexposedVisualDetails).toEqual([
      'Red fountain pen in side sleeve',
    ]);
  });

  it('always strips serverRubric and handoverCodeHash and cleans control characters', () => {
    const session: VerificationSessionRecord = {
      id: 'ver_1',
      matchId: 'match_1',
      lostReportId: 'lost_1',
      foundReportId: 'found_1',
      claimantId: 'user_1',
      status: 'awaiting_answers',
      questions: [],
      serverRubric: [
        {
          questionId: 'q1',
          expectedKeywords: ['mountain', 'pin'],
          weight: 1,
          sourceTrait: 'mountain pin inside',
        },
      ],
      answers: [],
      evaluation: null,
      attemptCount: 0,
      maxAttempts: 3,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const safeSession = sanitizeVerificationSession(session);
    expect('serverRubric' in safeSession).toBe(false);

    const recovery: RecoveryRecord = {
      id: 'rec_1',
      matchId: 'match_1',
      verificationSessionId: 'ver_1',
      lostReportId: 'lost_1',
      foundReportId: 'found_1',
      claimantId: 'user_1',
      finderId: 'user_2',
      status: 'ready_for_pickup',
      handoverMethod: 'campus_desk',
      handoverLocation: 'Desk A',
      scheduledFor: null,
      handoverCodeHash: 'deadbeefhash',
      claimantConfirmedAt: null,
      finderConfirmedAt: null,
      recoveredAt: null,
      notes: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    const forOther = sanitizeRecovery(recovery, otherUser, 'ABC123');
    expect('handoverCodeHash' in forOther).toBe(false);
    expect(forOther.handoverCode).toBeUndefined();

    const forClaimant = sanitizeRecovery(recovery, regularUser, 'ABC123');
    expect('handoverCodeHash' in forClaimant).toBe(false);
    expect(forClaimant.handoverCode).toBe('ABC123');

    expect(cleanText('  <script>hello\u0007world</script>  ')).toBe(
      'scripthelloworld/script',
    );
  });
});

describe('Image Upload Validation & EXIF Stripping', () => {
  it('rejects empty buffers, oversized payloads, bad MIME headers, and spoofed magic bytes', async () => {
    await expect(validateAndProcessImage(Buffer.alloc(0), 'image/png')).rejects.toMatchObject({
      statusCode: 400,
    });

    const oversized = Buffer.alloc(MAX_IMAGE_BYTES + 1, 0);
    await expect(validateAndProcessImage(oversized, 'image/png')).rejects.toMatchObject({
      statusCode: 413,
    });

    const validPng = await generateDemoSampleBagBuffer();
    await expect(validateAndProcessImage(validPng, 'image/svg+xml')).rejects.toBeInstanceOf(
      ImageValidationError,
    );

    const fakePngHeader = Buffer.from('MZ9000000000000000000000');
    await expect(validateAndProcessImage(fakePngHeader, 'image/png')).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('strips EXIF metadata and returns accurate dimensions and SHA-256 hash', async () => {
    const sampleWithExif = await sharp(await generateDemoSampleBagBuffer())
      .jpeg({ quality: 90 })
      .withMetadata({ exif: { IFD0: { ImageDescription: 'SecretCameraLocation' } } })
      .toBuffer();

    const processed = await validateAndProcessImage(sampleWithExif, 'image/jpeg');
    expect(processed.mimeType).toBe('image/jpeg');
    expect(processed.width).toBeGreaterThan(0);
    expect(processed.height).toBeGreaterThan(0);
    expect(processed.sha256).toHaveLength(64);

    const outMeta = await sharp(processed.buffer).metadata();
    expect(outMeta.exif).toBeUndefined();
  });
});

describe('Detective Matching Agent Edge Cases', () => {
  it('excludes closed/recovered reports and detects timeline and unknown-brand signals', () => {
    const openLost: LostReportRecord = {
      id: 'lost_open',
      reporterId: 'user_1',
      reporterName: 'User One',
      status: 'open',
      category: 'bag',
      title: 'Backpack',
      publicDescription: 'Black backpack missing near engineering hall.',
      color: 'Black',
      brand: 'Unknown',
      distinctivePublicSummary: '',
      locationName: 'Engineering Hall',
      occurredAt: '2026-01-05T18:00:00.000Z',
      imageIds: [],
      visualMetadata: null,
      privateVerificationTraits: ['Blue pen inside'],
      createdAt: '2026-01-05T18:00:00.000Z',
      updatedAt: '2026-01-05T18:00:00.000Z',
    };

    const closedLost: LostReportRecord = {
      ...openLost,
      id: 'lost_closed',
      status: 'recovered',
    };

    const earlierFound: FoundReportRecord = {
      id: 'found_earlier',
      finderId: 'user_2',
      finderName: 'User Two',
      status: 'open',
      category: 'bag',
      title: 'Black Backpack',
      description: 'Black backpack located at Engineering Hall.',
      color: 'Black',
      brand: 'Jansport',
      distinctiveMarks: '',
      locationName: 'Engineering Hall',
      // Found 24 hours BEFORE reported loss -> should flag timeline conflict
      foundAt: '2026-01-04T18:00:00.000Z',
      custodyLocation: 'Security Desk',
      imageIds: [],
      visualMetadata: null,
      unexposedVisualDetails: [],
      createdAt: '2026-01-04T18:00:00.000Z',
      updatedAt: '2026-01-04T18:00:00.000Z',
    };

    const matches = runDetectiveMatchingAgent({
      sourceType: 'found',
      lostReports: [openLost, closedLost],
      foundReports: [earlierFound],
      investigationId: 'inv_edge_test',
      weights: DEFAULT_MATCHING_WEIGHTS,
    });

    expect(matches).toHaveLength(1);
    expect(matches[0].lostReportId).toBe('lost_open');
    expect(
      matches[0].conflictingEvidence.some((c) =>
        c.toLowerCase().includes('timeline discrepancy'),
      ),
    ).toBe(true);
    expect(
      matches[0].missingInformation.some((m) => m.toLowerCase().includes('brand')),
    ).toBe(true);
  });
});
