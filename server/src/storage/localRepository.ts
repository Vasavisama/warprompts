import fs from 'node:fs/promises';
import path from 'node:path';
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

function emptySnapshot(): DatabaseSnapshot {
  return {
    users: [],
    lost_reports: [],
    found_reports: [],
    item_images: [],
    matches: [],
    verification_sessions: [],
    notifications: [],
    investigations: [],
    agent_executions: [],
    recoveries: [],
    audit_logs: [],
    matchingWeights: { ...DEFAULT_MATCHING_WEIGHTS },
  };
}

export class LocalRepository implements IRepository {
  private readonly filePath: string | null;
  private db: DatabaseSnapshot = emptySnapshot();
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(dataDir?: string, inMemoryOnly = false) {
    this.filePath = inMemoryOnly || !dataDir ? null : path.join(dataDir, 'db.json');
  }

  async init(): Promise<void> {
    if (!this.filePath) return;
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<DatabaseSnapshot>;
      this.db = {
        ...emptySnapshot(),
        ...parsed,
        matchingWeights: {
          ...DEFAULT_MATCHING_WEIGHTS,
          ...(parsed.matchingWeights ?? {}),
        },
      };
    } catch {
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      await this.persist();
    }
  }

  private persist(): Promise<void> {
    if (!this.filePath) return Promise.resolve();
    const snapshot = JSON.stringify(this.db, null, 2);
    this.writeQueue = this.writeQueue.then(async () => {
      await fs.mkdir(path.dirname(this.filePath!), { recursive: true });
      const tmp = `${this.filePath!}.tmp`;
      await fs.writeFile(tmp, snapshot, 'utf8');
      await fs.rename(tmp, this.filePath!);
    });
    return this.writeQueue;
  }

  // Users
  async getUserById(id: string): Promise<UserRecord | null> {
    return this.db.users.find((u) => u.id === id) ?? null;
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const normalized = email.trim().toLowerCase();
    return this.db.users.find((u) => u.email.toLowerCase() === normalized) ?? null;
  }

  async listUsers(): Promise<UserRecord[]> {
    return [...this.db.users];
  }

  async saveUser(user: UserRecord): Promise<UserRecord> {
    const idx = this.db.users.findIndex((u) => u.id === user.id);
    if (idx >= 0) this.db.users[idx] = user;
    else this.db.users.push(user);
    await this.persist();
    return user;
  }

  // Lost reports
  async createLostReport(report: LostReportRecord): Promise<LostReportRecord> {
    this.db.lost_reports.push(report);
    await this.persist();
    return report;
  }

  async updateLostReport(
    id: string,
    patch: Partial<LostReportRecord>,
  ): Promise<LostReportRecord | null> {
    const idx = this.db.lost_reports.findIndex((r) => r.id === id);
    if (idx < 0) return null;
    this.db.lost_reports[idx] = { ...this.db.lost_reports[idx], ...patch };
    await this.persist();
    return this.db.lost_reports[idx];
  }

  async getLostReportById(id: string): Promise<LostReportRecord | null> {
    return this.db.lost_reports.find((r) => r.id === id) ?? null;
  }

  async listLostReports(): Promise<LostReportRecord[]> {
    return [...this.db.lost_reports].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  // Found reports
  async createFoundReport(report: FoundReportRecord): Promise<FoundReportRecord> {
    this.db.found_reports.push(report);
    await this.persist();
    return report;
  }

  async updateFoundReport(
    id: string,
    patch: Partial<FoundReportRecord>,
  ): Promise<FoundReportRecord | null> {
    const idx = this.db.found_reports.findIndex((r) => r.id === id);
    if (idx < 0) return null;
    this.db.found_reports[idx] = { ...this.db.found_reports[idx], ...patch };
    await this.persist();
    return this.db.found_reports[idx];
  }

  async getFoundReportById(id: string): Promise<FoundReportRecord | null> {
    return this.db.found_reports.find((r) => r.id === id) ?? null;
  }

  async listFoundReports(): Promise<FoundReportRecord[]> {
    return [...this.db.found_reports].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  // Item images
  async createItemImage(image: ItemImageRecord): Promise<ItemImageRecord> {
    this.db.item_images.push(image);
    await this.persist();
    return image;
  }

  async updateItemImage(
    id: string,
    patch: Partial<ItemImageRecord>,
  ): Promise<ItemImageRecord | null> {
    const idx = this.db.item_images.findIndex((i) => i.id === id);
    if (idx < 0) return null;
    this.db.item_images[idx] = { ...this.db.item_images[idx], ...patch };
    await this.persist();
    return this.db.item_images[idx];
  }

  async getItemImageById(id: string): Promise<ItemImageRecord | null> {
    return this.db.item_images.find((i) => i.id === id) ?? null;
  }

  async findCompletedImageBySha256(
    sha256: string,
  ): Promise<{ image: ItemImageRecord; visualMetadata: LostReportRecord['visualMetadata'] } | null> {
    const img = this.db.item_images.find(
      (i) => i.sha256 === sha256 && i.analysisStatus === 'completed',
    );
    if (!img) return null;
    if (img.reportType === 'lost') {
      const r = await this.getLostReportById(img.reportId);
      if (r?.visualMetadata) return { image: img, visualMetadata: r.visualMetadata };
    } else {
      const r = await this.getFoundReportById(img.reportId);
      if (r?.visualMetadata) return { image: img, visualMetadata: r.visualMetadata };
    }
    return null;
  }

  // Matches
  async upsertMatch(match: MatchRecord): Promise<MatchRecord> {
    const idx = this.db.matches.findIndex((m) => m.id === match.id);
    if (idx >= 0) this.db.matches[idx] = match;
    else this.db.matches.push(match);
    await this.persist();
    return match;
  }

  async updateMatch(id: string, patch: Partial<MatchRecord>): Promise<MatchRecord | null> {
    const idx = this.db.matches.findIndex((m) => m.id === id);
    if (idx < 0) return null;
    this.db.matches[idx] = { ...this.db.matches[idx], ...patch };
    await this.persist();
    return this.db.matches[idx];
  }

  async getMatchById(id: string): Promise<MatchRecord | null> {
    return this.db.matches.find((m) => m.id === id) ?? null;
  }

  async listMatches(): Promise<MatchRecord[]> {
    return [...this.db.matches].sort((a, b) => b.overallScore - a.overallScore);
  }

  async listMatchesByInvestigation(investigationId: string): Promise<MatchRecord[]> {
    return this.db.matches
      .filter((m) => m.investigationId === investigationId)
      .sort((a, b) => b.overallScore - a.overallScore);
  }

  // Verification sessions
  async createVerificationSession(
    session: VerificationSessionRecord,
  ): Promise<VerificationSessionRecord> {
    this.db.verification_sessions.push(session);
    await this.persist();
    return session;
  }

  async updateVerificationSession(
    id: string,
    patch: Partial<VerificationSessionRecord>,
  ): Promise<VerificationSessionRecord | null> {
    const idx = this.db.verification_sessions.findIndex((v) => v.id === id);
    if (idx < 0) return null;
    this.db.verification_sessions[idx] = { ...this.db.verification_sessions[idx], ...patch };
    await this.persist();
    return this.db.verification_sessions[idx];
  }

  async getVerificationSessionById(id: string): Promise<VerificationSessionRecord | null> {
    return this.db.verification_sessions.find((v) => v.id === id) ?? null;
  }

  async getVerificationSessionByMatchId(
    matchId: string,
  ): Promise<VerificationSessionRecord | null> {
    return this.db.verification_sessions.find((v) => v.matchId === matchId) ?? null;
  }

  async listVerificationSessions(): Promise<VerificationSessionRecord[]> {
    return [...this.db.verification_sessions].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  }

  // Notifications
  async createNotification(notification: NotificationRecord): Promise<NotificationRecord> {
    const existing = await this.findNotificationByDedupeKey(notification.dedupeKey);
    if (existing) return existing;
    this.db.notifications.push(notification);
    await this.persist();
    return notification;
  }

  async findNotificationByDedupeKey(dedupeKey: string): Promise<NotificationRecord | null> {
    return this.db.notifications.find((n) => n.dedupeKey === dedupeKey) ?? null;
  }

  async listNotificationsForUser(userId: string): Promise<NotificationRecord[]> {
    return this.db.notifications
      .filter((n) => n.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async markNotificationRead(id: string, userId: string): Promise<NotificationRecord | null> {
    const idx = this.db.notifications.findIndex((n) => n.id === id && n.userId === userId);
    if (idx < 0) return null;
    this.db.notifications[idx] = {
      ...this.db.notifications[idx],
      readAt: this.db.notifications[idx].readAt ?? new Date().toISOString(),
    };
    await this.persist();
    return this.db.notifications[idx];
  }

  // Investigations
  async createInvestigation(inv: InvestigationRecord): Promise<InvestigationRecord> {
    this.db.investigations.push(inv);
    await this.persist();
    return inv;
  }

  async updateInvestigation(
    id: string,
    patch: Partial<InvestigationRecord>,
  ): Promise<InvestigationRecord | null> {
    const idx = this.db.investigations.findIndex((i) => i.id === id);
    if (idx < 0) return null;
    this.db.investigations[idx] = { ...this.db.investigations[idx], ...patch };
    await this.persist();
    return this.db.investigations[idx];
  }

  async getInvestigationById(id: string): Promise<InvestigationRecord | null> {
    return this.db.investigations.find((i) => i.id === id) ?? null;
  }

  async listInvestigations(): Promise<InvestigationRecord[]> {
    return [...this.db.investigations].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  // Agent Executions
  async createAgentExecution(exec: AgentExecutionRecord): Promise<AgentExecutionRecord> {
    this.db.agent_executions.push(exec);
    await this.persist();
    return exec;
  }

  async updateAgentExecution(
    id: string,
    patch: Partial<AgentExecutionRecord>,
  ): Promise<AgentExecutionRecord | null> {
    const idx = this.db.agent_executions.findIndex((e) => e.id === id);
    if (idx < 0) return null;
    this.db.agent_executions[idx] = { ...this.db.agent_executions[idx], ...patch };
    await this.persist();
    return this.db.agent_executions[idx];
  }

  async listAgentExecutions(investigationId: string): Promise<AgentExecutionRecord[]> {
    return this.db.agent_executions
      .filter((e) => e.investigationId === investigationId)
      .sort((a, b) => a.stepOrder - b.stepOrder);
  }

  // Recoveries
  async createRecovery(recovery: RecoveryRecord): Promise<RecoveryRecord> {
    this.db.recoveries.push(recovery);
    await this.persist();
    return recovery;
  }

  async updateRecovery(
    id: string,
    patch: Partial<RecoveryRecord>,
  ): Promise<RecoveryRecord | null> {
    const idx = this.db.recoveries.findIndex((r) => r.id === id);
    if (idx < 0) return null;
    this.db.recoveries[idx] = { ...this.db.recoveries[idx], ...patch };
    await this.persist();
    return this.db.recoveries[idx];
  }

  async getRecoveryById(id: string): Promise<RecoveryRecord | null> {
    return this.db.recoveries.find((r) => r.id === id) ?? null;
  }

  async getRecoveryByMatchId(matchId: string): Promise<RecoveryRecord | null> {
    return this.db.recoveries.find((r) => r.matchId === matchId) ?? null;
  }

  async listRecoveries(): Promise<RecoveryRecord[]> {
    return [...this.db.recoveries].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async commitRecoveryInitiation(
    recovery: RecoveryRecord,
    now: string,
  ): Promise<RecoveryRecord> {
    const existing = this.db.recoveries.find((r) => r.matchId === recovery.matchId);
    if (existing) return existing;

    this.db.recoveries.push(recovery);
    const mIdx = this.db.matches.findIndex((m) => m.id === recovery.matchId);
    if (mIdx >= 0) this.db.matches[mIdx] = { ...this.db.matches[mIdx], status: 'verified', updatedAt: now };
    const lIdx = this.db.lost_reports.findIndex((r) => r.id === recovery.lostReportId);
    if (lIdx >= 0) this.db.lost_reports[lIdx] = { ...this.db.lost_reports[lIdx], status: 'verifying', updatedAt: now };
    const fIdx = this.db.found_reports.findIndex((r) => r.id === recovery.foundReportId);
    if (fIdx >= 0) this.db.found_reports[fIdx] = { ...this.db.found_reports[fIdx], status: 'verifying', updatedAt: now };

    await this.persist();
    return recovery;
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
    const idx = this.db.recoveries.findIndex((r) => r.id === params.recoveryId);
    if (idx < 0) throw new Error('Failed to update recovery record.');

    this.db.recoveries[idx] = {
      ...this.db.recoveries[idx],
      claimantConfirmedAt: params.claimantConfirmedAt,
      finderConfirmedAt: params.finderConfirmedAt,
      status: params.status,
      recoveredAt: params.recoveredAt,
      notes: params.notes,
      updatedAt: params.now,
    };

    const rec = this.db.recoveries[idx];
    if (params.status === 'recovered') {
      const lIdx = this.db.lost_reports.findIndex((r) => r.id === rec.lostReportId);
      if (lIdx >= 0) this.db.lost_reports[lIdx] = { ...this.db.lost_reports[lIdx], status: 'recovered', updatedAt: params.now };
      const fIdx = this.db.found_reports.findIndex((r) => r.id === rec.foundReportId);
      if (fIdx >= 0) this.db.found_reports[fIdx] = { ...this.db.found_reports[fIdx], status: 'recovered', updatedAt: params.now };
    }

    await this.persist();
    return rec;
  }

  // Audit logs
  async createAuditLog(log: AuditLogRecord): Promise<AuditLogRecord> {
    this.db.audit_logs.push(log);
    await this.persist();
    return log;
  }

  async listAuditLogs(limit = 100): Promise<AuditLogRecord[]> {
    return [...this.db.audit_logs]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  }

  // Matching weights
  async getMatchingWeights(): Promise<MatchingWeights> {
    return { ...this.db.matchingWeights };
  }

  async setMatchingWeights(weights: MatchingWeights): Promise<MatchingWeights> {
    this.db.matchingWeights = { ...weights };
    await this.persist();
    return { ...this.db.matchingWeights };
  }

  async replaceAll(snapshot: DatabaseSnapshot): Promise<void> {
    this.db = {
      ...emptySnapshot(),
      ...snapshot,
      matchingWeights: { ...DEFAULT_MATCHING_WEIGHTS, ...snapshot.matchingWeights },
    };
    await this.persist();
  }
}
