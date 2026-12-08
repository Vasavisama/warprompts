import { z } from 'zod';

export const itemCategorySchema = z.enum([
  'bag',
  'electronics',
  'wallet_id',
  'keys',
  'accessories',
  'clothing',
  'documents',
  'other',
]);

export const createLostReportSchema = z.object({
  category: itemCategorySchema,
  title: z.string().trim().min(3).max(120),
  publicDescription: z.string().trim().min(10).max(2000),
  color: z.string().trim().min(2).max(60),
  brand: z.string().trim().max(80).optional().default('Unknown'),
  distinctivePublicSummary: z.string().trim().max(500).optional().default(''),
  locationName: z.string().trim().min(2).max(160),
  occurredAt: z.string().datetime({ offset: true }).or(z.string().min(4).max(64)),
  privateVerificationTraits: z
    .array(z.string().trim().min(3).max(300))
    .min(1, 'Provide at least 1 private verification clue to protect ownership')
    .max(8),
});

export const createFoundReportSchema = z.object({
  category: itemCategorySchema,
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().min(10).max(2000),
  color: z.string().trim().min(2).max(60),
  brand: z.string().trim().max(80).optional().default('Unknown'),
  distinctiveMarks: z.string().trim().max(600).optional().default(''),
  locationName: z.string().trim().min(2).max(160),
  foundAt: z.string().datetime({ offset: true }).or(z.string().min(4).max(64)),
  custodyLocation: z.string().trim().min(2).max(160).default('Campus Security Desk'),
  unexposedVisualDetails: z.array(z.string().trim().min(2).max(300)).max(6).optional().default([]),
  useDemoSamplePhoto: z.boolean().optional().default(false),
});

export const initiateVerificationSchema = z.object({
  matchId: z.string().trim().min(3).max(100),
});

export const submitVerificationAnswersSchema = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.string().trim().min(1).max(80),
        answerText: z.string().trim().min(1, 'Answer cannot be empty').max(500),
      }),
    )
    .min(1)
    .max(10),
});

export const moderatorOverrideVerificationSchema = z.object({
  decision: z.enum(['passed', 'failed']),
  notes: z.string().trim().min(3).max(500),
});

export const scheduleRecoverySchema = z.object({
  handoverMethod: z.enum(['campus_desk', 'safe_public_meetup', 'courier']),
  handoverLocation: z.string().trim().min(3).max(200),
  scheduledFor: z.string().trim().min(4).max(64),
  notes: z.string().trim().max(500).optional().default(''),
});

export const confirmHandoverSchema = z.object({
  handoverCode: z.string().trim().min(4).max(12),
  notes: z.string().trim().max(500).optional().default(''),
});

export const updateWeightsSchema = z.object({
  visual: z.number().min(0).max(1),
  category: z.number().min(0).max(1),
  color: z.number().min(0).max(1),
  brand: z.number().min(0).max(1),
  characteristics: z.number().min(0).max(1),
  distinctiveMarks: z.number().min(0).max(1),
  description: z.number().min(0).max(1),
  timeProximity: z.number().min(0).max(1),
  locationProximity: z.number().min(0).max(1),
});

export const demoSwitchSchema = z.object({
  personaId: z.string().trim().min(3).max(80),
});

export const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(6).max(128),
});

export const registerSchema = z.object({
  email: z.string().trim().email(),
  displayName: z.string().trim().min(2).max(80),
  password: z.string().min(6).max(128),
});
