import { Firestore } from '@google-cloud/firestore';
import {
  DEFAULT_MATCHING_WEIGHTS,
  type AgentExecutionRecord,
  type AuditLogRecord,
  type FoundReportRecord,
  type InvestigationRecord,
  type ItemImageRecord,
  type LostReportRecord,
  type MatchRecord,
  type MatchingWeights,
  type NotificationRecord,
  type RecoveryRecord,
  type UserRecord,
  type VerificationSessionRecord,
} from '@trace/shared';
import type { DatabaseSnapshot, IRepository } from './repository.js';

export class FirestoreRepository implements IRepository {
  private readonly db: Firestore;

  constructor(projectId: string, databaseId = '(default)') {
    this.db = new Firestore({
      projectId,
      databaseId,
      ignoreUndefinedProperties: true,
    });
  }

  async init(): Promise<void> {
    // Verify connectivity lazily or ensure config doc exists
    const configRef = this.db.collection('system_config').doc('matching_weights');
    const snap = await configRef.get();
    if (!snap.exists) {
      await configRef.set(DEFAULT_MATCHING_WEIGHTS);
    }
  }

  async getUserById(id: string): Promise<UserRecord | null> {
    const snap = await this.db.collection('users').doc(id).get();
    return snap.exists ? (snap.data() as UserRecord) : null;
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const q = await this.db
      .collection('users')
      .where('email', '==', email.trim().toLowerCase())
      .limit(1)
      .get();
    return q.empty ? null : (q.docs[0].data() as UserRecord);
  }

  async listUsers(): Promise<UserRecord[]> {
    const snap = await this.db.collection('users').get();
    return snap.docs.map((d) => d.data() as UserRecord);
  }

  async saveUser(user: UserRecord): Promise<UserRecord> {
    await this.db.collection('users').doc(user.id).set(user);
    return user;
  }

  async createLostReport(report: LostReportRecord): Promise<LostReportRecord> {
    await this.db.collection('lost_reports').doc(report.id).set(report);
    return report;
  }

  async updateLostReport(
    id: string,
    patch: Partial<LostReportRecord>,
  ): Promise<LostReportRecord | null> {
    const ref = this.db.collection('lost_reports').doc(id);
    const snap = await ref.get();
    if (!snap.exists) return null;
    await ref.update(patch as Record<string, unknown>);
    const updated = await ref.get();
    return updated.data() as LostReportRecord;
  }

  async getLostReportById(id: string): Promise<LostReportRecord | null> {
    const snap = await this.db.collection('lost_reports').doc(id).get();
    return snap.exists ? (snap.data() as LostReportRecord) : null;
  }

  async listLostReports(): Promise<LostReportRecord[]> {
    const snap = await this.db.collection('lost_reports').orderBy('createdAt', 'desc').get();
    return snap.docs.map((d) => d.data() as LostReportRecord);
  }

  async createFoundReport(report: FoundReportRecord): Promise<FoundReportRecord> {
    await this.db.collection('found_reports').doc(report.id).set(report);
    return report;
  }

  async updateFoundReport(
    id: string,
    patch: Partial<FoundReportRecord>,
  ): Promise<FoundReportRecord | null> {
    const ref = this.db.collection('found_reports').doc(id);
    const snap = await ref.get();
    if (!snap.exists) return null;
    await ref.update(patch as Record<string, unknown>);
    const updated = await ref.get();
    return updated.data() as FoundReportRecord;
  }

  async getFoundReportById(id: string): Promise<FoundReportRecord | null> {
    const snap = await this.db.collection('found_reports').doc(id).get();
    return snap.exists ? (snap.data() as FoundReportRecord) : null;
  }

  async listFoundReports(): Promise<FoundReportRecord[]> {
    const snap = await this.db.collection('found_reports').orderBy('createdAt', 'desc').get();
    return snap.docs.map((d) => d.data() as FoundReportRecord);
  }

  async createItemImage(image: ItemImageRecord): Promise<ItemImageRecord> {
    await this.db.collection('item_images').doc(image.id).set(image);
    return image;
  }

  async updateItemImage(
    id: string,
    patch: Partial<ItemImageRecord>,
  ): Promise<ItemImageRecord | null> {
    const ref = this.db.collection('item_images').doc(id);
    const snap = await ref.get();
    if (!snap.exists) return null;
    await ref.update(patch as Record<string, unknown>);
    const updated = await ref.get();
    return updated.data() as ItemImageRecord;
  }

  async getItemImageById(id: string): Promise<ItemImageRecord | null> {
    const snap = await this.db.collection('item_images').doc(id).get();
    return snap.exists ? (snap.data() as ItemImageRecord) : null;
  }

  async findCompletedImageBySha256(
    sha256: string,
  ): Promise<{ image: ItemImageRecord; visualMetadata: LostReportRecord['visualMetadata'] } | null> {
    const q = await this.db
      .collection('item_images')
      .where('sha256', '==', sha256)
      .where('analysisStatus', '==', 'completed')
      .limit(1)
      .get();
    if (q.empty) return null;
    const img = q.docs[0].data() as ItemImageRecord;
    const report =
      img.reportType === 'lost'
        ? await this.getLostReportById(img.reportId)
        : await this.getFoundReportById(img.reportId);
    if (!report?.visualMetadata) return null;
    return { image: img, visualMetadata: report.visualMetadata };
  }

  async upsertMatch(match: MatchRecord): Promise<MatchRecord> {
    await this.db.collection('matches').doc(match.id).set(match);
    return match;
  }

  async updateMatch(id: string, patch: Partial<MatchRecord>): Promise<MatchRecord | null> {
    const ref = this.db.collection('matches').doc(id);
    const snap = await ref.get();
    if (!snap.exists) return null;
    await ref.update(patch as Record<string, unknown>);
    const updated = await ref.get();
    return updated.data() as MatchRecord;
  }

  async getMatchById(id: string): Promise<MatchRecord | null> {
    const snap = await this.db.collection('matches').doc(id).get();
    return snap.exists ? (snap.data() as MatchRecord) : null;
  }

  async listMatches(): Promise<MatchRecord[]> {
    const snap = await this.db.collection('matches').orderBy('overallScore', 'desc').get();
    return snap.docs.map((d) => d.data() as MatchRecord);
  }

  async listMatchesByInvestigation(investigationId: string): Promise<MatchRecord[]> {
    const snap = await this.db
      .collection('matches')
      .where('investigationId', '==', investigationId)
      .get();
    return snap.docs
      .map((d) => d.data() as MatchRecord)
      .sort((a, b) => b.overallScore - a.overallScore);
  }

  async createVerificationSession(
    session: VerificationSessionRecord,
  ): Promise<VerificationSessionRecord> {
    await this.db.collection('verification_sessions').doc(session.id).set(session);
    return session;
  }

  async updateVerificationSession(
    id: string,
    patch: Partial<VerificationSessionRecord>,
  ): Promise<VerificationSessionRecord | null> {
    const ref = this.db.collection('verification_sessions').doc(id);
    const snap = await ref.get();
    if (!snap.exists) return null;
    await ref.update(patch as Record<string, unknown>);
    const updated = await ref.get();
    return updated.data() as VerificationSessionRecord;
  }

  async getVerificationSessionById(id: string): Promise<VerificationSessionRecord | null> {
    const snap = await this.db.collection('verification_sessions').doc(id).get();
    return snap.exists ? (snap.data() as VerificationSessionRecord) : null;
  }

  async getVerificationSessionByMatchId(
    matchId: string,
  ): Promise<VerificationSessionRecord | null> {
    const q = await this.db
      .collection('verification_sessions')
      .where('matchId', '==', matchId)
      .limit(1)
      .get();
    return q.empty ? null : (q.docs[0].data() as VerificationSessionRecord);
  }

  async listVerificationSessions(): Promise<VerificationSessionRecord[]> {
    const snap = await this.db
      .collection('verification_sessions')
      .orderBy('createdAt', 'desc')
      .get();
    return snap.docs.map((d) => d.data() as VerificationSessionRecord);
  }

  async createNotification(notification: NotificationRecord): Promise<NotificationRecord> {
    const existing = await this.findNotificationByDedupeKey(notification.dedupeKey);
    if (existing) return existing;
    await this.db.collection('notifications').doc(notification.id).set(notification);
    return notification;
  }

  async findNotificationByDedupeKey(dedupeKey: string): Promise<NotificationRecord | null> {
    const q = await this.db
      .collection('notifications')
      .where('dedupeKey', '==', dedupeKey)
      .limit(1)
      .get();
    return q.empty ? null : (q.docs[0].data() as NotificationRecord);
  }

  async listNotificationsForUser(userId: string): Promise<NotificationRecord[]> {
    const q = await this.db
      .collection('notifications')
      .where('userId', '==', userId)
      .get();
    return q.docs
      .map((d) => d.data() as NotificationRecord)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async markNotificationRead(id: string, userId: string): Promise<NotificationRecord | null> {
    const ref = this.db.collection('notifications').doc(id);
    const snap = await ref.get();
    if (!snap.exists) return null;
    const data = snap.data() as NotificationRecord;
    if (data.userId !== userId) return null;
    const readAt = data.readAt ?? new Date().toISOString();
    await ref.update({ readAt });
    return { ...data, readAt };
  }

  async createInvestigation(inv: InvestigationRecord): Promise<InvestigationRecord> {
    await this.db.collection('investigations').doc(inv.id).set(inv);
    return inv;
  }

  async updateInvestigation(
    id: string,
    patch: Partial<InvestigationRecord>,
  ): Promise<InvestigationRecord | null> {
    const ref = this.db.collection('investigations').doc(id);
    const snap = await ref.get();
    if (!snap.exists) return null;
    await ref.update(patch as Record<string, unknown>);
    const updated = await ref.get();
    return updated.data() as InvestigationRecord;
  }

  async getInvestigationById(id: string): Promise<InvestigationRecord | null> {
    const snap = await this.db.collection('investigations').doc(id).get();
    return snap.exists ? (snap.data() as InvestigationRecord) : null;
  }

  async listInvestigations(): Promise<InvestigationRecord[]> {
    const snap = await this.db.collection('investigations').orderBy('startedAt', 'desc').get();
    return snap.docs.map((d) => d.data() as InvestigationRecord);
  }

  async createAgentExecution(exec: AgentExecutionRecord): Promise<AgentExecutionRecord> {
    await this.db.collection('agent_executions').doc(exec.id).set(exec);
    return exec;
  }

  async updateAgentExecution(
    id: string,
    patch: Partial<AgentExecutionRecord>,
  ): Promise<AgentExecutionRecord | null> {
    const ref = this.db.collection('agent_executions').doc(id);
    const snap = await ref.get();
    if (!snap.exists) return null;
    await ref.update(patch as Record<string, unknown>);
    const updated = await ref.get();
    return updated.data() as AgentExecutionRecord;
  }

  async listAgentExecutions(investigationId: string): Promise<AgentExecutionRecord[]> {
    const q = await this.db
      .collection('agent_executions')
      .where('investigationId', '==', investigationId)
      .get();
    return q.docs
      .map((d) => d.data() as AgentExecutionRecord)
      .sort((a, b) => a.stepOrder - b.stepOrder);
  }

  async createRecovery(recovery: RecoveryRecord): Promise<RecoveryRecord> {
    await this.db.collection('recoveries').doc(recovery.id).set(recovery);
    return recovery;
  }

  async updateRecovery(
    id: string,
    patch: Partial<RecoveryRecord>,
  ): Promise<RecoveryRecord | null> {
    const ref = this.db.collection('recoveries').doc(id);
    const snap = await ref.get();
    if (!snap.exists) return null;
    await ref.update(patch as Record<string, unknown>);
    const updated = await ref.get();
    return updated.data() as RecoveryRecord;
  }

  async getRecoveryById(id: string): Promise<RecoveryRecord | null> {
    const snap = await this.db.collection('recoveries').doc(id).get();
    return snap.exists ? (snap.data() as RecoveryRecord) : null;
  }

  async getRecoveryByMatchId(matchId: string): Promise<RecoveryRecord | null> {
    const q = await this.db
      .collection('recoveries')
      .where('matchId', '==', matchId)
      .limit(1)
      .get();
    return q.empty ? null : (q.docs[0].data() as RecoveryRecord);
  }

  async listRecoveries(): Promise<RecoveryRecord[]> {
    const snap = await this.db.collection('recoveries').orderBy('createdAt', 'desc').get();
    return snap.docs.map((d) => d.data() as RecoveryRecord);
  }

  async commitRecoveryInitiation(
    recovery: RecoveryRecord,
    now: string,
  ): Promise<RecoveryRecord> {
    return this.db.runTransaction(async (tx) => {
      const existing = await tx.get(
        this.db.collection('recoveries').where('matchId', '==', recovery.matchId).limit(1),
      );
      if (!existing.empty) return existing.docs[0].data() as RecoveryRecord;

      tx.set(this.db.collection('recoveries').doc(recovery.id), recovery);
      tx.update(this.db.collection('matches').doc(recovery.matchId), {
        status: 'verified',
        updatedAt: now,
      });
      tx.update(this.db.collection('lost_reports').doc(recovery.lostReportId), {
        status: 'verifying',
        updatedAt: now,
      });
      tx.update(this.db.collection('found_reports').doc(recovery.foundReportId), {
        status: 'verifying',
        updatedAt: now,
      });
      return recovery;
    });
  }

  async commitRecoveryHandover(params: {
    recoveryId: string;
    claimantConfirmedAt: string | null;
    finderConfirmedAt: string | null;
    status: RecoveryRecord['status'];
    recoveredAt: string | null;
    notes: string;
    now: string;
  }): Promise<RecoveryRecord> {
    return this.db.runTransaction(async (tx) => {
      const ref = this.db.collection('recoveries').doc(params.recoveryId);
      const snap = await tx.get(ref);
      if (!snap.exists) throw new Error('Failed to update recovery record.');
      const current = snap.data() as RecoveryRecord;
      const updated: RecoveryRecord = {
        ...current,
        claimantConfirmedAt: params.claimantConfirmedAt,
        finderConfirmedAt: params.finderConfirmedAt,
        status: params.status,
        recoveredAt: params.recoveredAt,
        notes: params.notes,
        updatedAt: params.now,
      };
      tx.update(ref, {
        claimantConfirmedAt: params.claimantConfirmedAt,
        finderConfirmedAt: params.finderConfirmedAt,
        status: params.status,
        recoveredAt: params.recoveredAt,
        notes: params.notes,
        updatedAt: params.now,
      });
      if (params.status === 'recovered') {
        tx.update(this.db.collection('lost_reports').doc(current.lostReportId), {
          status: 'recovered',
          updatedAt: params.now,
        });
        tx.update(this.db.collection('found_reports').doc(current.foundReportId), {
          status: 'recovered',
          updatedAt: params.now,
        });
      }
      return updated;
    });
  }

  async createAuditLog(log: AuditLogRecord): Promise<AuditLogRecord> {
    await this.db.collection('audit_logs').doc(log.id).set(log);
    return log;
  }

  async listAuditLogs(limit = 100): Promise<AuditLogRecord[]> {
    const snap = await this.db
      .collection('audit_logs')
      .orderBy('createdAt', 'desc')
      .limit(limit)
      .get();
    return snap.docs.map((d) => d.data() as AuditLogRecord);
  }

  async getMatchingWeights(): Promise<MatchingWeights> {
    const snap = await this.db.collection('system_config').doc('matching_weights').get();
    if (!snap.exists) return { ...DEFAULT_MATCHING_WEIGHTS };
    return { ...DEFAULT_MATCHING_WEIGHTS, ...(snap.data() as Partial<MatchingWeights>) };
  }

  async setMatchingWeights(weights: MatchingWeights): Promise<MatchingWeights> {
    await this.db.collection('system_config').doc('matching_weights').set(weights);
    return { ...weights };
  }

  async replaceAll(snapshot: DatabaseSnapshot): Promise<void> {
    const collections = [
      'users',
      'lost_reports',
      'found_reports',
      'item_images',
      'matches',
      'verification_sessions',
      'notifications',
      'investigations',
      'agent_executions',
      'recoveries',
      'audit_logs',
    ] as const;

    for (const col of collections) {
      const existing = await this.db.collection(col).get();
      const batch = this.db.batch();
      for (const doc of existing.docs) {
        batch.delete(doc.ref);
      }
      await batch.commit();

      const items = snapshot[col] as Array<{ id: string }>;
      if (items.length > 0) {
        const writeBatch = this.db.batch();
        for (const item of items) {
          writeBatch.set(this.db.collection(col).doc(item.id), item);
        }
        await writeBatch.commit();
      }
    }
    await this.setMatchingWeights(snapshot.matchingWeights);
  }
}
