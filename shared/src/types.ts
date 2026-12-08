export type UserRole = 'user' | 'moderator' | 'admin';

export interface User {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  isDemoUser: boolean;
  personaLabel?: string;
  createdAt: string;
}

export interface UserRecord extends User {
  passwordHash: string | null;
}

export type ItemCategory =
  | 'bag'
  | 'electronics'
  | 'wallet_id'
  | 'keys'
  | 'accessories'
  | 'clothing'
  | 'documents'
  | 'other';

export type ReportStatus =
  | 'open'
  | 'investigating'
  | 'matched'
  | 'verifying'
  | 'recovered'
  | 'closed';

export type ExecutionMode = 'live_gemini' | 'deterministic_engine' | 'demo_fallback';

export interface VisualMetadata {
  category: ItemCategory;
  subtype: string;
  primaryColor: string;
  secondaryColors: string[];
  brand: string | null;
  shape: string;
  material: string;
  visibleDamage: string[];
  stickersOrMarkings: string[];
  distinctiveFeatures: string[];
  confidence: 'high' | 'medium' | 'low';
  visualEvidence: string[];
  uncertaintyNotes: string[];
  analysisMode: 'live_gemini' | 'demo_fallback';
  analyzedAt: string;
}

export interface LostReportPublic {
  id: string;
  reporterId: string;
  reporterName: string;
  status: ReportStatus;
  category: ItemCategory;
  title: string;
  publicDescription: string;
  color: string;
  brand: string;
  distinctivePublicSummary: string;
  locationName: string;
  occurredAt: string;
  imageIds: string[];
  visualMetadata: VisualMetadata | null;
  isDemoSeed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LostReportRecord extends LostReportPublic {
  /** Server-only private ownership clues. Never serialize to non-owners or notifications. */
  privateVerificationTraits: string[];
}

export interface FoundReportPublic {
  id: string;
  finderId: string;
  finderName: string;
  status: ReportStatus;
  category: ItemCategory;
  title: string;
  description: string;
  color: string;
  brand: string;
  distinctiveMarks: string;
  locationName: string;
  foundAt: string;
  custodyLocation: string;
  imageIds: string[];
  visualMetadata: VisualMetadata | null;
  isDemoSeed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FoundReportRecord extends FoundReportPublic {
  /** Server-only visual details withheld from public match views for challenge questions. */
  unexposedVisualDetails: string[];
}

export interface ItemImageRecord {
  id: string;
  reportId: string;
  reportType: 'lost' | 'found';
  uploaderId: string;
  storageProvider: 'supabase' | 'gcs' | 'local';
  storageKey: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  sha256: string;
  analysisStatus: 'pending' | 'completed' | 'failed';
  createdAt: string;
}

export interface DimensionScores {
  visual: number;
  category: number;
  color: number;
  brand: number;
  characteristics: number;
  distinctiveMarks: number;
  description: number;
  timeProximity: number;
  locationProximity: number;
}

export type MatchingWeights = DimensionScores;

export type ConfidenceBand = 'high' | 'moderate' | 'low' | 'insufficient';

export interface MatchEvidenceItem {
  claim: string;
  source: string;
  certainty: 'confirmed_fact' | 'ai_inference';
  dimension: keyof DimensionScores;
}

export type MatchStatus =
  | 'candidate'
  | 'verification_pending'
  | 'verified'
  | 'rejected'
  | 'dismissed';

export interface MatchRecord {
  id: string;
  lostReportId: string;
  foundReportId: string;
  investigationId: string;
  /** Composite weighted heuristic index (0-100), not a calibrated probability. */
  overallScore: number;
  confidenceBand: ConfidenceBand;
  dimensionScores: DimensionScores;
  matchingEvidence: MatchEvidenceItem[];
  conflictingEvidence: string[];
  missingInformation: string[];
  recommendedAction: string;
  status: MatchStatus;
  createdAt: string;
  updatedAt: string;
}

export type VerificationStatus = 'pending' | 'passed' | 'failed' | 'manual_review';

export interface VerificationQuestion {
  id: string;
  prompt: string;
  traitCategory: string;
}

export interface VerificationRubricItem {
  questionId: string;
  expectedKeywords: string[];
  expectedConcept: string;
  sourceTrait: string;
}

export interface VerificationAnswer {
  questionId: string;
  answerText: string;
  submittedAt: string;
}

export interface VerificationQuestionResult {
  questionId: string;
  status: 'matched' | 'partial' | 'mismatch';
  note: string;
}

export interface VerificationEvaluation {
  outcome: VerificationStatus;
  score: number;
  summary: string;
  perQuestionResults: VerificationQuestionResult[];
  evaluationMode: 'live_gemini' | 'deterministic_rubric';
  reviewedBy?: string;
  reviewedAt?: string;
}

export interface VerificationSessionPublic {
  id: string;
  matchId: string;
  lostReportId: string;
  foundReportId: string;
  claimantId: string;
  status: VerificationStatus;
  questions: VerificationQuestion[];
  answers: VerificationAnswer[];
  evaluation: VerificationEvaluation | null;
  attemptCount: number;
  maxAttempts: number;
  createdAt: string;
  updatedAt: string;
}

export interface VerificationSessionRecord extends VerificationSessionPublic {
  /** Server-only verification answers & rubric. Never expose to claimants. */
  serverRubric: VerificationRubricItem[];
}

export type NotificationType =
  | 'match_found'
  | 'verification_required'
  | 'verification_result'
  | 'recovery_update'
  | 'moderator_alert';

export interface NotificationRecord {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  relatedEntityType: 'match' | 'verification' | 'recovery' | 'investigation';
  relatedEntityId: string;
  dedupeKey: string;
  readAt: string | null;
  createdAt: string;
}

export type AgentName =
  | 'VisualIntelligenceAgent'
  | 'DetectiveMatchingAgent'
  | 'OwnershipVerificationAgent'
  | 'NotificationAgent'
  | 'RecoveryCoordinatorAgent';

export type InvestigationStatus =
  | 'queued'
  | 'running'
  | 'awaiting_claimant_verification'
  | 'awaiting_recovery'
  | 'completed'
  | 'failed'
  | 'paused_manual_review';

export interface InvestigationRecord {
  id: string;
  triggerReportId: string;
  triggerReportType: 'lost' | 'found';
  status: InvestigationStatus;
  currentStage: string;
  aiMode: 'live_gemini' | 'demo_fallback';
  startedAt: string;
  completedAt: string | null;
  summary: string;
  error: string | null;
}

export type AgentExecutionStatus =
  | 'pending'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'retrying'
  | 'skipped';

export interface AgentExecutionRecord {
  id: string;
  investigationId: string;
  agentName: AgentName;
  stepOrder: number;
  status: AgentExecutionStatus;
  attempt: number;
  maxAttempts: number;
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
  inputSummary: string;
  outputSummary: string;
  structuredOutput: Record<string, unknown> | null;
  executionMode: ExecutionMode;
  errorMessage: string | null;
}

export type RecoveryStatus =
  | 'initiated'
  | 'handover_scheduled'
  | 'ready_for_pickup'
  | 'recovered'
  | 'disputed'
  | 'cancelled';

export type HandoverMethod = 'campus_desk' | 'safe_public_meetup' | 'courier';

export interface RecoveryPublic {
  id: string;
  matchId: string;
  verificationSessionId: string;
  lostReportId: string;
  foundReportId: string;
  claimantId: string;
  finderId: string;
  status: RecoveryStatus;
  handoverMethod: HandoverMethod;
  handoverLocation: string;
  scheduledFor: string | null;
  /** Delivered transiently only to the authorized claimant when issued; never stored in plaintext. */
  handoverCode?: string;
  claimantConfirmedAt: string | null;
  finderConfirmedAt: string | null;
  recoveredAt: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface RecoveryRecord extends Omit<RecoveryPublic, 'handoverCode'> {
  handoverCodeHash: string;
}

export interface AuditLogRecord {
  id: string;
  actorId: string;
  actorRole: UserRole | 'system';
  action: string;
  resourceType: string;
  resourceId: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export type PersistenceProvider = 'firestore' | 'supabase' | 'local_json';

export type StorageProvider = 'gcs' | 'supabase' | 'local_disk';

export interface SystemStatus {
  status: 'ok';
  aiMode: 'live_gemini' | 'demo_fallback';
  geminiConfigured: boolean;
  geminiModel: string;
  persistenceMode: PersistenceProvider;
  storageMode: StorageProvider;
  demoModeEnabled: boolean;
  timestamp: string;
}
