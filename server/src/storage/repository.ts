import type {
  AgentExecutionRecord,
  AuditLogRecord,
  FoundReportRecord,
  InvestigationRecord,
  ItemImageRecord,
  LostReportRecord,
  MatchRecord,
  MatchingWeights,
  NotificationRecord,
  RecoveryRecord,
  UserRecord,
  VerificationSessionRecord,
} from '@trace/shared';

export interface DatabaseSnapshot {
  users: UserRecord[];
  lost_reports: LostReportRecord[];
  found_reports: FoundReportRecord[];
  item_images: ItemImageRecord[];
  matches: MatchRecord[];
  verification_sessions: VerificationSessionRecord[];
  notifications: NotificationRecord[];
  investigations: InvestigationRecord[];
  agent_executions: AgentExecutionRecord[];
  recoveries: RecoveryRecord[];
  audit_logs: AuditLogRecord[];
  matchingWeights: MatchingWeights;
}

export interface IRepository {
  init(): Promise<void>;

  // Users
  getUserById(id: string): Promise<UserRecord | null>;
  getUserByEmail(email: string): Promise<UserRecord | null>;
  listUsers(): Promise<UserRecord[]>;
  saveUser(user: UserRecord): Promise<UserRecord>;

  // Lost reports
  createLostReport(report: LostReportRecord): Promise<LostReportRecord>;
  updateLostReport(id: string, patch: Partial<LostReportRecord>): Promise<LostReportRecord | null>;
  getLostReportById(id: string): Promise<LostReportRecord | null>;
  listLostReports(): Promise<LostReportRecord[]>;

  // Found reports
  createFoundReport(report: FoundReportRecord): Promise<FoundReportRecord>;
  updateFoundReport(id: string, patch: Partial<FoundReportRecord>): Promise<FoundReportRecord | null>;
  getFoundReportById(id: string): Promise<FoundReportRecord | null>;
  listFoundReports(): Promise<FoundReportRecord[]>;

  // Item images
  createItemImage(image: ItemImageRecord): Promise<ItemImageRecord>;
  updateItemImage(id: string, patch: Partial<ItemImageRecord>): Promise<ItemImageRecord | null>;
  getItemImageById(id: string): Promise<ItemImageRecord | null>;
  findCompletedImageBySha256(sha256: string): Promise<{ image: ItemImageRecord; visualMetadata: LostReportRecord['visualMetadata'] } | null>;

  // Matches
  upsertMatch(match: MatchRecord): Promise<MatchRecord>;
  updateMatch(id: string, patch: Partial<MatchRecord>): Promise<MatchRecord | null>;
  getMatchById(id: string): Promise<MatchRecord | null>;
  listMatches(): Promise<MatchRecord[]>;
  listMatchesByInvestigation(investigationId: string): Promise<MatchRecord[]>;

  // Verification sessions
  createVerificationSession(session: VerificationSessionRecord): Promise<VerificationSessionRecord>;
  updateVerificationSession(
    id: string,
    patch: Partial<VerificationSessionRecord>,
  ): Promise<VerificationSessionRecord | null>;
  getVerificationSessionById(id: string): Promise<VerificationSessionRecord | null>;
  getVerificationSessionByMatchId(matchId: string): Promise<VerificationSessionRecord | null>;
  listVerificationSessions(): Promise<VerificationSessionRecord[]>;

  // Notifications
  createNotification(notification: NotificationRecord): Promise<NotificationRecord>;
  findNotificationByDedupeKey(dedupeKey: string): Promise<NotificationRecord | null>;
  listNotificationsForUser(userId: string): Promise<NotificationRecord[]>;
  markNotificationRead(id: string, userId: string): Promise<NotificationRecord | null>;

  // Investigations & Agent Executions
  createInvestigation(inv: InvestigationRecord): Promise<InvestigationRecord>;
  updateInvestigation(id: string, patch: Partial<InvestigationRecord>): Promise<InvestigationRecord | null>;
  getInvestigationById(id: string): Promise<InvestigationRecord | null>;
  listInvestigations(): Promise<InvestigationRecord[]>;

  createAgentExecution(exec: AgentExecutionRecord): Promise<AgentExecutionRecord>;
  updateAgentExecution(id: string, patch: Partial<AgentExecutionRecord>): Promise<AgentExecutionRecord | null>;
  listAgentExecutions(investigationId: string): Promise<AgentExecutionRecord[]>;

  // Recoveries
  createRecovery(recovery: RecoveryRecord): Promise<RecoveryRecord>;
  updateRecovery(id: string, patch: Partial<RecoveryRecord>): Promise<RecoveryRecord | null>;
  getRecoveryById(id: string): Promise<RecoveryRecord | null>;
  getRecoveryByMatchId(matchId: string): Promise<RecoveryRecord | null>;
  listRecoveries(): Promise<RecoveryRecord[]>;
  commitRecoveryInitiation(recovery: RecoveryRecord, now: string): Promise<RecoveryRecord>;
  commitRecoveryHandover(params: {
    recoveryId: string;
    claimantConfirmedAt: string | null;
    finderConfirmedAt: string | null;
    status: RecoveryRecord['status'];
    recoveredAt: string | null;
    notes: string;
    now: string;
  }): Promise<RecoveryRecord>;

  // Audit logs
  createAuditLog(log: AuditLogRecord): Promise<AuditLogRecord>;
  listAuditLogs(limit?: number): Promise<AuditLogRecord[]>;

  // Matching weights config
  getMatchingWeights(): Promise<MatchingWeights>;
  setMatchingWeights(weights: MatchingWeights): Promise<MatchingWeights>;

  // Snapshot / Reset
  replaceAll(snapshot: DatabaseSnapshot): Promise<void>;
}
