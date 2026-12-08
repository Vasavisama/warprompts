import crypto from 'node:crypto';
import type {
  FoundReportRecord,
  HandoverMethod,
  LostReportRecord,
  MatchRecord,
  RecoveryRecord,
  VerificationSessionRecord,
} from '@trace/shared';
import type { IRepository } from '../storage/repository.js';

function generateHandoverCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i += 1) {
    out += chars[crypto.randomInt(0, chars.length)];
  }
  return out;
}

export function hashHandoverCode(code: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const normalized = code.trim().toUpperCase();
  const digest = crypto.createHash('sha256').update(`${salt}:${normalized}`).digest('hex');
  return `${salt}:${digest}`;
}

export function verifyHandoverCode(submittedCode: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const normalized = submittedCode.trim().toUpperCase();
  const candidateHex = crypto.createHash('sha256').update(`${salt}:${normalized}`).digest('hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const candidateBuf = Buffer.from(candidateHex, 'hex');
  if (expectedBuf.length !== candidateBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, candidateBuf);
}

/**
 * Agent E: Recovery Coordinator Agent.
 * Enforces hard ownership verification gate before creating recovery workflows,
 * stores only a salted cryptographic hash of the handover code,
 * and requires dual handover confirmation before marking items recovered.
 */
export async function initiateRecoveryWorkflow(params: {
  repo: IRepository;
  match: MatchRecord;
  verificationSession: VerificationSessionRecord;
  lostReport: LostReportRecord;
  foundReport: FoundReportRecord;
}): Promise<{ recovery: RecoveryRecord; plaintextHandoverCode: string | null }> {
  const { repo, match, verificationSession, lostReport, foundReport } = params;

  if (verificationSession.status !== 'passed') {
    throw new Error(
      `Recovery blocked: verification session status is "${verificationSession.status}", expected "passed".`,
    );
  }

  const existing = await repo.getRecoveryByMatchId(match.id);
  if (existing) return { recovery: existing, plaintextHandoverCode: null };

  const plaintextHandoverCode = generateHandoverCode();
  const now = new Date().toISOString();
  const recovery: RecoveryRecord = {
    id: `rec_${crypto.randomUUID().slice(0, 12)}`,
    matchId: match.id,
    verificationSessionId: verificationSession.id,
    lostReportId: lostReport.id,
    foundReportId: foundReport.id,
    claimantId: lostReport.reporterId,
    finderId: foundReport.finderId,
    status: 'initiated',
    handoverMethod: 'campus_desk',
    handoverLocation: foundReport.custodyLocation || 'Campus Security Desk',
    scheduledFor: null,
    handoverCodeHash: hashHandoverCode(plaintextHandoverCode),
    claimantConfirmedAt: null,
    finderConfirmedAt: null,
    recoveredAt: null,
    notes: 'Ownership verified. Claimant must present their 6-character pickup code at handover.',
    createdAt: now,
    updatedAt: now,
  };

  const persisted = await repo.commitRecoveryInitiation(recovery, now);
  return { recovery: persisted, plaintextHandoverCode };
}

export async function issueFreshHandoverCode(
  repo: IRepository,
  recovery: RecoveryRecord,
): Promise<{ recovery: RecoveryRecord; plaintextHandoverCode: string }> {
  if (recovery.status === 'recovered' || recovery.status === 'cancelled') {
    throw new Error(`Cannot issue pickup code when recovery status is "${recovery.status}".`);
  }
  const plaintextHandoverCode = generateHandoverCode();
  const updated = await repo.updateRecovery(recovery.id, {
    handoverCodeHash: hashHandoverCode(plaintextHandoverCode),
    updatedAt: new Date().toISOString(),
  });
  if (!updated) throw new Error('Recovery record not found.');
  return { recovery: updated, plaintextHandoverCode };
}

export async function scheduleRecoveryHandover(params: {
  repo: IRepository;
  recovery: RecoveryRecord;
  handoverMethod: HandoverMethod;
  handoverLocation: string;
  scheduledFor: string;
  notes?: string;
}): Promise<RecoveryRecord> {
  const now = new Date().toISOString();
  const updated = await params.repo.updateRecovery(params.recovery.id, {
    handoverMethod: params.handoverMethod,
    handoverLocation: params.handoverLocation,
    scheduledFor: params.scheduledFor,
    status: 'ready_for_pickup',
    notes: params.notes || params.recovery.notes,
    updatedAt: now,
  });
  if (!updated) throw new Error('Recovery record not found.');
  return updated;
}

export async function confirmRecoveryHandover(params: {
  repo: IRepository;
  recovery: RecoveryRecord;
  actorId: string;
  actorRole: 'claimant' | 'finder' | 'moderator';
  handoverCode: string;
  notes?: string;
}): Promise<RecoveryRecord> {
  const { repo, recovery, actorRole, handoverCode, notes } = params;

  if (recovery.status === 'cancelled' || recovery.status === 'disputed') {
    throw new Error(`Cannot confirm handover when recovery status is "${recovery.status}".`);
  }

  if (!verifyHandoverCode(handoverCode, recovery.handoverCodeHash)) {
    throw new Error('Invalid 6-character handover confirmation code.');
  }

  const now = new Date().toISOString();
  let claimantConfirmedAt = recovery.claimantConfirmedAt;
  let finderConfirmedAt = recovery.finderConfirmedAt;

  if (actorRole === 'claimant') {
    claimantConfirmedAt = claimantConfirmedAt ?? now;
  } else if (actorRole === 'finder') {
    finderConfirmedAt = finderConfirmedAt ?? now;
  } else if (actorRole === 'moderator') {
    // Moderator at campus custody desk can confirm custody side if finder already deposited it
    finderConfirmedAt = finderConfirmedAt ?? now;
  }

  const bothConfirmed = Boolean(claimantConfirmedAt && finderConfirmedAt);
  const newStatus = bothConfirmed ? 'recovered' : 'ready_for_pickup';
  const recoveredAt = bothConfirmed ? now : null;

  const updated = await repo.commitRecoveryHandover({
    recoveryId: recovery.id,
    claimantConfirmedAt,
    finderConfirmedAt,
    status: newStatus,
    recoveredAt,
    notes: notes ? `${recovery.notes}\n[${actorRole}]: ${notes}` : recovery.notes,
    now,
  });

  return updated;
}
