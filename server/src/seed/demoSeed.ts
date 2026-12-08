import crypto from 'node:crypto';
import sharp from 'sharp';
import {
  DEFAULT_MATCHING_WEIGHTS,
  type FoundReportRecord,
  type LostReportRecord,
  type UserRecord,
} from '@trace/shared';
import { hashHandoverCode } from '../agents/recoveryCoordinator.js';
import type { IBlobStore } from '../storage/blobStore.js';
import type { DatabaseSnapshot, IRepository } from '../storage/repository.js';

export const DEMO_USERS: UserRecord[] = [
  {
    id: 'user_demo_maya',
    email: 'maya.lin@campus.edu',
    displayName: 'Maya Lin',
    role: 'user',
    isDemoUser: true,
    personaLabel: 'Claimant (Lost Blue Laptop Bag)',
    passwordHash: null,
    createdAt: '2026-12-01T09:00:00.000Z',
  },
  {
    id: 'user_demo_marcus',
    email: 'marcus.vance@campus.edu',
    displayName: 'Marcus Vance',
    role: 'user',
    isDemoUser: true,
    personaLabel: 'Finder (Campus Student)',
    passwordHash: null,
    createdAt: '2026-12-01T09:05:00.000Z',
  },
  {
    id: 'user_demo_mod',
    email: 'reed.safety@campus.edu',
    displayName: 'Agent Reed',
    role: 'moderator',
    isDemoUser: true,
    personaLabel: 'Moderator (Campus Safety)',
    passwordHash: null,
    createdAt: '2026-12-01T09:10:00.000Z',
  },
];

export const DEMO_SAMPLE_FOUND_PHOTO_KEY = 'demo-sample-blue-laptop-bag.png';

/**
 * Generates a realistic 640x480 PNG sample photograph of a navy-blue 15" laptop bag
 * for judges to test multimodal Visual Intelligence without needing a local file.
 */
export async function generateDemoSampleBagBuffer(): Promise<Buffer> {
  const svg = `
  <svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="desk" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#1f2937"/>
        <stop offset="100%" stop-color="#111827"/>
      </linearGradient>
      <linearGradient id="bagBody" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#1e3a6e"/>
        <stop offset="100%" stop-color="#0f2347"/>
      </linearGradient>
    </defs>
    <rect width="640" height="480" fill="url(#desk)"/>
    <!-- Subtle shadow -->
    <ellipse cx="320" cy="402" rx="210" ry="26" fill="#050811" opacity="0.65"/>
    <!-- Shoulder strap -->
    <path d="M 155 215 Q 90 125 220 95" fill="none" stroke="#18181b" stroke-width="18" stroke-linecap="round"/>
    <!-- Top handle -->
    <path d="M 255 135 Q 320 82 385 135" fill="none" stroke="#090d16" stroke-width="16" stroke-linecap="round"/>
    <!-- Main bag body -->
    <rect x="135" y="135" width="370" height="250" rx="22" fill="url(#bagBody)" stroke="#2e4f8f" stroke-width="3"/>
    <!-- Front zip compartment -->
    <rect x="160" y="210" width="320" height="145" rx="12" fill="#172d58" stroke="#315494" stroke-width="2"/>
    <!-- Zipper line & silver pulls -->
    <line x1="165" y1="210" x2="475" y2="210" stroke="#94a3b8" stroke-width="4" stroke-dasharray="6,4"/>
    <rect x="392" y="203" width="18" height="10" rx="3" fill="#cbd5e1"/>
    <!-- Small Targus-style metallic badge -->
    <rect x="405" y="160" width="58" height="20" rx="4" fill="#cbd5e1"/>
    <text x="434" y="174" font-family="sans-serif" font-size="10" font-weight="bold" text-anchor="middle" fill="#0f172a">TARGUS</text>
    <!-- Side mesh pouch -->
    <rect x="488" y="240" width="22" height="110" rx="6" fill="#0b1830" stroke="#334155" stroke-width="2"/>
  </svg>`;

  return sharp(Buffer.from(svg)).png().toBuffer();
}

export function buildDemoSnapshot(): DatabaseSnapshot {
  const now = Date.now();
  const isoAgo = (hours: number) => new Date(now - hours * 3600 * 1000).toISOString();

  const lostReports: LostReportRecord[] = [
    {
      id: 'lost_demo_blue_bag',
      reporterId: 'user_demo_maya',
      reporterName: 'Maya Lin',
      status: 'open',
      category: 'bag',
      title: 'Navy Blue 15-inch Laptop Bag',
      publicDescription:
        'Lost my navy blue 15-inch padded laptop bag with black shoulder strap near the second floor quiet study tables at North Campus Library.',
      color: 'Navy Blue',
      brand: 'Targus',
      distinctivePublicSummary: 'Black reinforced top handle and silver zipper pulls',
      locationName: 'North Campus Library',
      occurredAt: isoAgo(18),
      imageIds: [],
      visualMetadata: null,
      privateVerificationTraits: [
        'Silver mountain enamel pin tucked inside the front zippered pocket',
        'Spiral notebook with a teal NIAT Robotics sticker inside main compartment',
        'Frayed dark-grey braided USB-C cable in side mesh pouch',
      ],
      isDemoSeed: true,
      createdAt: isoAgo(16),
      updatedAt: isoAgo(16),
    },
    {
      id: 'lost_demo_black_backpack',
      reporterId: 'user_demo_maya',
      reporterName: 'Maya Lin',
      status: 'open',
      category: 'bag',
      title: 'Matte Black Commuter Backpack',
      publicDescription:
        'Standard matte black commuter backpack left near the Student Union food court seating area.',
      color: 'Black',
      brand: 'SwissGear',
      distinctivePublicSummary: 'Red cross emblem on top panel',
      locationName: 'Student Union Food Court',
      occurredAt: isoAgo(42),
      imageIds: [],
      visualMetadata: null,
      privateVerificationTraits: [
        'Blue aluminum water bottle inside left pocket',
        'Initials M.L. written under luggage tag',
      ],
      isDemoSeed: true,
      createdAt: isoAgo(40),
      updatedAt: isoAgo(40),
    },
    {
      id: 'lost_demo_tablet_sleeve',
      reporterId: 'user_demo_marcus',
      reporterName: 'Marcus Vance',
      status: 'open',
      category: 'bag',
      title: 'Charcoal Grey 11-inch Tablet Sleeve',
      publicDescription:
        'Slim charcoal grey neoprene sleeve for an 11-inch tablet misplaced in Engineering Hall Room 304.',
      color: 'Charcoal Grey',
      brand: 'Tomtoc',
      distinctivePublicSummary: 'Corner bumper padding, no shoulder strap',
      locationName: 'Engineering Hall 304',
      occurredAt: isoAgo(30),
      imageIds: [],
      visualMetadata: null,
      privateVerificationTraits: ['Apple Pencil matte black sleeve inside'],
      isDemoSeed: true,
      createdAt: isoAgo(28),
      updatedAt: isoAgo(28),
    },
    {
      id: 'lost_demo_navy_duffel',
      reporterId: 'user_demo_marcus',
      reporterName: 'Marcus Vance',
      status: 'open',
      category: 'bag',
      title: 'Navy Canvas Gym Duffel Bag',
      publicDescription:
        'Large cylindrical navy canvas gym duffel left inside the Athletics Center locker room bench.',
      color: 'Navy Blue',
      brand: 'Nike',
      distinctivePublicSummary: 'White swoosh logo, large shoe compartment',
      locationName: 'Athletics Center',
      occurredAt: isoAgo(65),
      imageIds: [],
      visualMetadata: null,
      privateVerificationTraits: ['Yellow jump rope and wrist wraps inside'],
      isDemoSeed: true,
      createdAt: isoAgo(60),
      updatedAt: isoAgo(60),
    },
    {
      id: 'lost_demo_prev_earbuds',
      reporterId: 'user_demo_maya',
      reporterName: 'Maya Lin',
      status: 'recovered',
      category: 'electronics',
      title: 'White Wireless Earbuds Charging Case',
      publicDescription:
        'Compact white wireless earbuds case misplaced near Science Atrium coffee bar.',
      color: 'White',
      brand: 'Sony',
      distinctivePublicSummary: 'Silicone dark sleeve',
      locationName: 'Science Atrium',
      occurredAt: isoAgo(120),
      imageIds: [],
      visualMetadata: null,
      privateVerificationTraits: ['Small green clover sticker on underside of hinge'],
      isDemoSeed: true,
      createdAt: isoAgo(118),
      updatedAt: isoAgo(95),
    },
  ];

  const foundReports: FoundReportRecord[] = [
    {
      id: 'found_demo_prev_earbuds',
      finderId: 'user_demo_marcus',
      finderName: 'Marcus Vance',
      status: 'recovered',
      category: 'electronics',
      title: 'Sony Earbuds Case in Dark Silicone Sleeve',
      description: 'Found white charging case with dark silicone cover by Science Atrium tables.',
      color: 'White',
      brand: 'Sony',
      distinctiveMarks: 'Small green sticker underneath hinge',
      locationName: 'Science Atrium',
      foundAt: isoAgo(115),
      custodyLocation: 'Science Atrium Security Desk',
      imageIds: [],
      visualMetadata: null,
      unexposedVisualDetails: ['Green clover sticker on underside of hinge'],
      isDemoSeed: true,
      createdAt: isoAgo(114),
      updatedAt: isoAgo(95),
    },
  ];

  const matchHistId = 'match_demo_prev_earbuds';
  const invHistId = 'inv_demo_prev_earbuds';
  const verHistId = 'ver_demo_prev_earbuds';
  const recHistId = 'rec_demo_prev_earbuds';

  return {
    users: DEMO_USERS,
    lost_reports: lostReports,
    found_reports: foundReports,
    item_images: [],
    matches: [
      {
        id: matchHistId,
        lostReportId: 'lost_demo_prev_earbuds',
        foundReportId: 'found_demo_prev_earbuds',
        investigationId: invHistId,
        overallScore: 91,
        confidenceBand: 'high',
        dimensionScores: {
          visual: 86,
          category: 100,
          color: 100,
          brand: 100,
          characteristics: 88,
          distinctiveMarks: 95,
          description: 84,
          timeProximity: 96,
          locationProximity: 95,
        },
        matchingEvidence: [
          {
            claim: 'Category, colour (White), and brand (Sony) match exactly.',
            source: 'Report attributes',
            certainty: 'confirmed_fact',
            dimension: 'brand',
          },
          {
            claim: 'Both reported at Science Atrium within 5 hours.',
            source: 'Location & time telemetry',
            certainty: 'confirmed_fact',
            dimension: 'locationProximity',
          },
        ],
        conflictingEvidence: [],
        missingInformation: [],
        recommendedAction: 'Ownership verified and handover completed.',
        status: 'verified',
        createdAt: isoAgo(114),
        updatedAt: isoAgo(95),
      },
    ],
    verification_sessions: [
      {
        id: verHistId,
        matchId: matchHistId,
        lostReportId: 'lost_demo_prev_earbuds',
        foundReportId: 'found_demo_prev_earbuds',
        claimantId: 'user_demo_maya',
        status: 'passed',
        questions: [
          {
            id: 'q_1',
            prompt: 'Describe any small sticker or mark located on the underside or hinge of the case.',
            traitCategory: 'contents_and_markings',
          },
        ],
        serverRubric: [
          {
            questionId: 'q_1',
            expectedKeywords: ['green', 'clover', 'sticker', 'hinge'],
            expectedConcept: 'Small green clover sticker on underside of hinge',
            sourceTrait: 'Small green clover sticker on underside of hinge',
          },
        ],
        answers: [
          {
            questionId: 'q_1',
            answerText: 'There is a small green clover sticker near the hinge underneath.',
            submittedAt: isoAgo(105),
          },
        ],
        evaluation: {
          outcome: 'passed',
          score: 100,
          summary: 'Ownership verification passed (100% rubric alignment).',
          perQuestionResults: [
            {
              questionId: 'q_1',
              status: 'matched',
              note: 'Answer aligns with private ownership record.',
            },
          ],
          evaluationMode: 'deterministic_rubric',
        },
        attemptCount: 1,
        maxAttempts: 3,
        createdAt: isoAgo(108),
        updatedAt: isoAgo(105),
      },
    ],
    notifications: [
      {
        id: 'notif_demo_hist_1',
        userId: 'user_demo_maya',
        type: 'recovery_update',
        title: 'Item recovery completed: White Wireless Earbuds Charging Case',
        body: 'Handover confirmed at Science Atrium Security Desk.',
        relatedEntityType: 'recovery',
        relatedEntityId: recHistId,
        dedupeKey: 'seed_hist_earbuds',
        readAt: isoAgo(94),
        createdAt: isoAgo(95),
      },
    ],
    investigations: [
      {
        id: invHistId,
        triggerReportId: 'found_demo_prev_earbuds',
        triggerReportType: 'found',
        status: 'completed',
        currentStage: 'Recovered & Handover Confirmed',
        aiMode: 'demo_fallback',
        startedAt: isoAgo(114),
        completedAt: isoAgo(95),
        summary: 'Historical case: Sony Earbuds matched, verified by claimant, and recovered.',
        error: null,
      },
    ],
    agent_executions: [
      {
        id: 'exec_demo_hist_1',
        investigationId: invHistId,
        agentName: 'VisualIntelligenceAgent',
        stepOrder: 1,
        status: 'succeeded',
        attempt: 1,
        maxAttempts: 3,
        startedAt: isoAgo(114),
        completedAt: isoAgo(114),
        durationMs: 240,
        inputSummary: 'Found report found_demo_prev_earbuds',
        outputSummary: 'Extracted white Sony electronics case.',
        structuredOutput: { category: 'electronics', primaryColor: 'white', brand: 'Sony' },
        executionMode: 'demo_fallback',
        errorMessage: null,
      },
      {
        id: 'exec_demo_hist_2',
        investigationId: invHistId,
        agentName: 'DetectiveMatchingAgent',
        stepOrder: 2,
        status: 'succeeded',
        attempt: 1,
        maxAttempts: 2,
        startedAt: isoAgo(114),
        completedAt: isoAgo(114),
        durationMs: 42,
        inputSummary: '9-dimension comparison against open lost_reports',
        outputSummary: 'Matched lost_demo_prev_earbuds with composite index 91/100 (high).',
        structuredOutput: { topMatchId: matchHistId, topScore: 91 },
        executionMode: 'deterministic_engine',
        errorMessage: null,
      },
      {
        id: 'exec_demo_hist_3',
        investigationId: invHistId,
        agentName: 'OwnershipVerificationAgent',
        stepOrder: 3,
        status: 'succeeded',
        attempt: 1,
        maxAttempts: 2,
        startedAt: isoAgo(105),
        completedAt: isoAgo(105),
        durationMs: 65,
        inputSummary: 'Claimant Maya Lin submitted verification response',
        outputSummary: 'Verification passed (100%).',
        structuredOutput: { outcome: 'passed', score: 100 },
        executionMode: 'deterministic_engine',
        errorMessage: null,
      },
      {
        id: 'exec_demo_hist_4',
        investigationId: invHistId,
        agentName: 'RecoveryCoordinatorAgent',
        stepOrder: 4,
        status: 'succeeded',
        attempt: 1,
        maxAttempts: 2,
        startedAt: isoAgo(95),
        completedAt: isoAgo(95),
        durationMs: 30,
        inputSummary: 'Dual handover confirmation',
        outputSummary: 'Recovered at Science Atrium Security Desk.',
        structuredOutput: { recoveryId: recHistId, status: 'recovered' },
        executionMode: 'deterministic_engine',
        errorMessage: null,
      },
    ],
    recoveries: [
      {
        id: recHistId,
        matchId: matchHistId,
        verificationSessionId: verHistId,
        lostReportId: 'lost_demo_prev_earbuds',
        foundReportId: 'found_demo_prev_earbuds',
        claimantId: 'user_demo_maya',
        finderId: 'user_demo_marcus',
        status: 'recovered',
        handoverMethod: 'campus_desk',
        handoverLocation: 'Science Atrium Security Desk',
        scheduledFor: isoAgo(96),
        handoverCodeHash: hashHandoverCode('TRC92K'),
        claimantConfirmedAt: isoAgo(95),
        finderConfirmedAt: isoAgo(95),
        recoveredAt: isoAgo(95),
        notes: 'Historical demo case completed cleanly.',
        createdAt: isoAgo(104),
        updatedAt: isoAgo(95),
      },
    ],
    audit_logs: [
      {
        id: `aud_${crypto.randomUUID().slice(0, 12)}`,
        actorId: 'system',
        actorRole: 'system',
        action: 'demo_seed_initialized',
        resourceType: 'system',
        resourceId: 'demo',
        metadata: { scenario: 'blue_laptop_bag_on_campus' },
        createdAt: new Date().toISOString(),
      },
    ],
    matchingWeights: { ...DEFAULT_MATCHING_WEIGHTS },
  };
}

export async function ensureDemoSeeded(
  repo: IRepository,
  blobStore: IBlobStore,
  forceReset = false,
): Promise<void> {
  if (forceReset || !(await blobStore.exists(DEMO_SAMPLE_FOUND_PHOTO_KEY))) {
    const sampleBuf = await generateDemoSampleBagBuffer();
    await blobStore.putObject(DEMO_SAMPLE_FOUND_PHOTO_KEY, sampleBuf, 'image/png');
  }

  if (forceReset) {
    await repo.replaceAll(buildDemoSnapshot());
    return;
  }

  const existingUsers = await repo.listUsers();
  if (existingUsers.length === 0) {
    await repo.replaceAll(buildDemoSnapshot());
  }
}
