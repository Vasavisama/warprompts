import { createClient, type SupabaseClient } from '@supabase/supabase-js';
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

type Row = Record<string, unknown>;

function str(val: unknown, fallback = ''): string {
  return typeof val === 'string' ? val : val == null ? fallback : String(val);
}

function optStr(val: unknown): string | undefined {
  return typeof val === 'string' ? val : undefined;
}

function nullableStr(val: unknown): string | null {
  return typeof val === 'string' ? val : null;
}

function strArr(val: unknown): string[] {
  return Array.isArray(val) ? val.map(String) : [];
}

function isoDate(val: unknown): string {
  return new Date(str(val)).toISOString();
}

function optIsoDate(val: unknown): string | null {
  return val ? new Date(str(val)).toISOString() : null;
}

function throwOnErr(context: string, error: { message: string; code?: string } | null): void {
  if (error) {
    throw new Error(`[SupabaseRepository:${context}] ${error.message}${error.code ? ` (${error.code})` : ''}`);
  }
}

function toUser(row: Row): UserRecord {
  return {
    id: str(row.id),
    email: str(row.email),
    displayName: str(row.display_name),
    role: row.role as UserRecord['role'],
    isDemoUser: Boolean(row.is_demo_user),
    personaLabel: optStr(row.persona_label),
    passwordHash: nullableStr(row.password_hash),
    createdAt: isoDate(row.created_at),
  };
}

function toLostReport(row: Row): LostReportRecord {
  return {
    id: str(row.id),
    reporterId: str(row.reporter_id),
    reporterName: str(row.reporter_name),
    status: row.status as LostReportRecord['status'],
    category: row.category as LostReportRecord['category'],
    title: str(row.title),
    publicDescription: str(row.public_description),
    color: str(row.color),
    brand: str(row.brand),
    distinctivePublicSummary: str(row.distinctive_public_summary),
    locationName: str(row.location_name),
    occurredAt: isoDate(row.occurred_at),
    imageIds: strArr(row.image_ids),
    visualMetadata: (row.visual_metadata ?? null) as LostReportRecord['visualMetadata'],
    privateVerificationTraits: strArr(row.private_verification_traits),
    isDemoSeed: Boolean(row.is_demo_seed),
    createdAt: isoDate(row.created_at),
    updatedAt: isoDate(row.updated_at),
  };
}

function toFoundReport(row: Row): FoundReportRecord {
  return {
    id: str(row.id),
    finderId: str(row.finder_id),
    finderName: str(row.finder_name),
    status: row.status as FoundReportRecord['status'],
    category: row.category as FoundReportRecord['category'],
    title: str(row.title),
    description: str(row.description),
    color: str(row.color),
    brand: str(row.brand),
    distinctiveMarks: str(row.distinctive_marks),
    locationName: str(row.location_name),
    foundAt: isoDate(row.found_at),
    custodyLocation: str(row.custody_location),
    imageIds: strArr(row.image_ids),
    visualMetadata: (row.visual_metadata ?? null) as FoundReportRecord['visualMetadata'],
    unexposedVisualDetails: strArr(row.unexposed_visual_details),
    isDemoSeed: Boolean(row.is_demo_seed),
    createdAt: isoDate(row.created_at),
    updatedAt: isoDate(row.updated_at),
  };
}

function toItemImage(row: Row): ItemImageRecord {
  return {
    id: str(row.id),
    reportId: str(row.report_id),
    reportType: row.report_type as ItemImageRecord['reportType'],
    uploaderId: str(row.uploader_id),
    storageProvider: row.storage_provider as ItemImageRecord['storageProvider'],
    storageKey: str(row.storage_key),
    mimeType: str(row.mime_type),
    width: Number(row.width ?? 0),
    height: Number(row.height ?? 0),
    sizeBytes: Number(row.size_bytes ?? 0),
    sha256: str(row.sha256),
    analysisStatus: row.analysis_status as ItemImageRecord['analysisStatus'],
    createdAt: isoDate(row.created_at),
  };
}

function toMatch(row: Row): MatchRecord {
  return {
    id: str(row.id),
    lostReportId: str(row.lost_report_id),
    foundReportId: str(row.found_report_id),
    investigationId: str(row.investigation_id),
    overallScore: Number(row.overall_score),
    confidenceBand: row.confidence_band as MatchRecord['confidenceBand'],
    dimensionScores: row.dimension_scores as MatchRecord['dimensionScores'],
    matchingEvidence: Array.isArray(row.matching_evidence)
      ? (row.matching_evidence as MatchRecord['matchingEvidence'])
      : [],
    conflictingEvidence: Array.isArray(row.conflicting_evidence)
      ? (row.conflicting_evidence as MatchRecord['conflictingEvidence'])
      : [],
    missingInformation: strArr(row.missing_information),
    recommendedAction: row.recommended_action as MatchRecord['recommendedAction'],
    status: row.status as MatchRecord['status'],
    createdAt: isoDate(row.created_at),
    updatedAt: isoDate(row.updated_at),
  };
}

function toVerificationSession(row: Row): VerificationSessionRecord {
  return {
    id: str(row.id),
    matchId: str(row.match_id),
    lostReportId: str(row.lost_report_id),
    foundReportId: str(row.found_report_id),
    claimantId: str(row.claimant_id),
    status: row.status as VerificationSessionRecord['status'],
    questions: Array.isArray(row.questions)
      ? (row.questions as VerificationSessionRecord['questions'])
      : [],
    serverRubric: Array.isArray(row.server_rubric)
      ? (row.server_rubric as VerificationSessionRecord['serverRubric'])
      : [],
    answers: Array.isArray(row.answers)
      ? (row.answers as VerificationSessionRecord['answers'])
      : [],
    evaluation: (row.evaluation ?? null) as VerificationSessionRecord['evaluation'],
    attemptCount: Number(row.attempt_count ?? 0),
    maxAttempts: Number(row.max_attempts ?? 3),
    createdAt: isoDate(row.created_at),
    updatedAt: isoDate(row.updated_at),
  };
}

function toNotification(row: Row): NotificationRecord {
  return {
    id: str(row.id),
    userId: str(row.user_id),
    type: row.type as NotificationRecord['type'],
    title: str(row.title),
    body: str(row.body),
    relatedEntityType: row.related_entity_type as NotificationRecord['relatedEntityType'],
    relatedEntityId: str(row.related_entity_id),
    dedupeKey: str(row.dedupe_key),
    readAt: optIsoDate(row.read_at),
    createdAt: isoDate(row.created_at),
  };
}

function toInvestigation(row: Row): InvestigationRecord {
  return {
    id: str(row.id),
    triggerReportId: str(row.trigger_report_id),
    triggerReportType: row.trigger_report_type as InvestigationRecord['triggerReportType'],
    status: row.status as InvestigationRecord['status'],
    currentStage: str(row.current_stage),
    aiMode: row.ai_mode as InvestigationRecord['aiMode'],
    startedAt: isoDate(row.started_at),
    completedAt: optIsoDate(row.completed_at),
    summary: str(row.summary),
    error: nullableStr(row.error),
  };
}

function toAgentExecution(row: Row): AgentExecutionRecord {
  return {
    id: str(row.id),
    investigationId: str(row.investigation_id),
    agentName: row.agent_name as AgentExecutionRecord['agentName'],
    stepOrder: Number(row.step_order),
    status: row.status as AgentExecutionRecord['status'],
    attempt: Number(row.attempt),
    maxAttempts: Number(row.max_attempts),
    startedAt: isoDate(row.started_at),
    completedAt: optIsoDate(row.completed_at),
    durationMs: row.duration_ms !== null && row.duration_ms !== undefined ? Number(row.duration_ms) : null,
    inputSummary: str(row.input_summary),
    outputSummary: str(row.output_summary),
    structuredOutput: (row.structured_output ?? null) as AgentExecutionRecord['structuredOutput'],
    executionMode: row.execution_mode as AgentExecutionRecord['executionMode'],
    errorMessage: nullableStr(row.error_message),
  };
}

function toRecovery(row: Row): RecoveryRecord {
  return {
    id: str(row.id),
    matchId: str(row.match_id),
    verificationSessionId: str(row.verification_session_id),
    lostReportId: str(row.lost_report_id),
    foundReportId: str(row.found_report_id),
    claimantId: str(row.claimant_id),
    finderId: str(row.finder_id),
    status: row.status as RecoveryRecord['status'],
    handoverMethod: (row.handover_method ?? null) as RecoveryRecord['handoverMethod'],
    handoverLocation: str(row.handover_location),
    scheduledFor: optIsoDate(row.scheduled_for),
    handoverCodeHash: str(row.handover_code_hash),
    claimantConfirmedAt: optIsoDate(row.claimant_confirmed_at),
    finderConfirmedAt: optIsoDate(row.finder_confirmed_at),
    recoveredAt: optIsoDate(row.recovered_at),
    notes: str(row.notes),
    createdAt: isoDate(row.created_at),
    updatedAt: isoDate(row.updated_at),
  };
}

function toAuditLog(row: Row): AuditLogRecord {
  return {
    id: str(row.id),
    actorId: str(row.actor_id),
    actorRole: row.actor_role as AuditLogRecord['actorRole'],
    action: str(row.action),
    resourceType: str(row.resource_type),
    resourceId: str(row.resource_id),
    metadata: (row.metadata ?? {}) as Record<string, unknown>,
    createdAt: isoDate(row.created_at),
  };
}

export class SupabaseRepository implements IRepository {
  public readonly client: SupabaseClient;

  constructor(supabaseUrl: string, supabaseSecretKey: string) {
    if (!supabaseUrl || !supabaseSecretKey) {
      throw new Error(
        'FATAL: SupabaseRepository requires SUPABASE_URL and SUPABASE_SECRET_KEY.',
      );
    }
    this.client = createClient(supabaseUrl, supabaseSecretKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }

  async init(): Promise<void> {
    // Verify real DB connectivity and schema existence; fail clearly if missing
    const { data, error } = await this.client
      .from('system_config')
      .select('key, value')
      .eq('key', 'matching_weights')
      .maybeSingle();

    if (error) {
      throw new Error(
        `FATAL: Supabase PostgreSQL connection or schema check failed (${error.message}). Apply server/supabase/migrations/001_initial_schema.sql before starting with persistenceMode=supabase.`,
      );
    }

    if (!data) {
      const { error: insErr } = await this.client
        .from('system_config')
        .upsert({
          key: 'matching_weights',
          value: DEFAULT_MATCHING_WEIGHTS,
          updated_at: new Date().toISOString(),
        });
      throwOnErr('init.seedWeights', insErr);
    }
  }

  // Users
  async getUserById(id: string): Promise<UserRecord | null> {
    const { data, error } = await this.client.from('users').select('*').eq('id', id).maybeSingle();
    throwOnErr('getUserById', error);
    return data ? toUser(data) : null;
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const { data, error } = await this.client
      .from('users')
      .select('*')
      .eq('email', email.trim().toLowerCase())
      .maybeSingle();
    throwOnErr('getUserByEmail', error);
    return data ? toUser(data) : null;
  }

  async listUsers(): Promise<UserRecord[]> {
    const { data, error } = await this.client
      .from('users')
      .select('*')
      .order('created_at', { ascending: true });
    throwOnErr('listUsers', error);
    return (data ?? []).map(toUser);
  }

  async saveUser(user: UserRecord): Promise<UserRecord> {
    const payload = {
      id: user.id,
      email: user.email.trim().toLowerCase(),
      display_name: user.displayName,
      role: user.role,
      is_demo_user: user.isDemoUser,
      persona_label: user.personaLabel ?? null,
      password_hash: user.passwordHash,
      created_at: user.createdAt,
    };
    const { data, error } = await this.client
      .from('users')
      .upsert(payload, { onConflict: 'id' })
      .select('*')
      .single();
    throwOnErr('saveUser', error);
    return toUser(data!);
  }

  // Lost reports
  async createLostReport(report: LostReportRecord): Promise<LostReportRecord> {
    const { data, error } = await this.client
      .from('lost_reports')
      .insert({
        id: report.id,
        reporter_id: report.reporterId,
        reporter_name: report.reporterName,
        status: report.status,
        category: report.category,
        title: report.title,
        public_description: report.publicDescription,
        color: report.color,
        brand: report.brand,
        distinctive_public_summary: report.distinctivePublicSummary,
        location_name: report.locationName,
        occurred_at: report.occurredAt,
        image_ids: report.imageIds,
        visual_metadata: report.visualMetadata,
        private_verification_traits: report.privateVerificationTraits,
        is_demo_seed: report.isDemoSeed,
        created_at: report.createdAt,
        updated_at: report.updatedAt,
      })
      .select('*')
      .single();
    throwOnErr('createLostReport', error);
    return toLostReport(data!);
  }

  async updateLostReport(
    id: string,
    patch: Partial<LostReportRecord>,
  ): Promise<LostReportRecord | null> {
    const rowPatch: Row = {};
    if (patch.status !== undefined) rowPatch.status = patch.status;
    if (patch.title !== undefined) rowPatch.title = patch.title;
    if (patch.publicDescription !== undefined) rowPatch.public_description = patch.publicDescription;
    if (patch.color !== undefined) rowPatch.color = patch.color;
    if (patch.brand !== undefined) rowPatch.brand = patch.brand;
    if (patch.distinctivePublicSummary !== undefined)
      rowPatch.distinctive_public_summary = patch.distinctivePublicSummary;
    if (patch.locationName !== undefined) rowPatch.location_name = patch.locationName;
    if (patch.occurredAt !== undefined) rowPatch.occurred_at = patch.occurredAt;
    if (patch.imageIds !== undefined) rowPatch.image_ids = patch.imageIds;
    if (patch.visualMetadata !== undefined) rowPatch.visual_metadata = patch.visualMetadata;
    if (patch.privateVerificationTraits !== undefined)
      rowPatch.private_verification_traits = patch.privateVerificationTraits;
    rowPatch.updated_at = patch.updatedAt ?? new Date().toISOString();

    const { data, error } = await this.client
      .from('lost_reports')
      .update(rowPatch)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    throwOnErr('updateLostReport', error);
    return data ? toLostReport(data) : null;
  }

  async getLostReportById(id: string): Promise<LostReportRecord | null> {
    const { data, error } = await this.client
      .from('lost_reports')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    throwOnErr('getLostReportById', error);
    return data ? toLostReport(data) : null;
  }

  async listLostReports(): Promise<LostReportRecord[]> {
    const { data, error } = await this.client
      .from('lost_reports')
      .select('*')
      .order('created_at', { ascending: false });
    throwOnErr('listLostReports', error);
    return (data ?? []).map(toLostReport);
  }

  // Found reports
  async createFoundReport(report: FoundReportRecord): Promise<FoundReportRecord> {
    const { data, error } = await this.client
      .from('found_reports')
      .insert({
        id: report.id,
        finder_id: report.finderId,
        finder_name: report.finderName,
        status: report.status,
        category: report.category,
        title: report.title,
        description: report.description,
        color: report.color,
        brand: report.brand,
        distinctive_marks: report.distinctiveMarks,
        location_name: report.locationName,
        found_at: report.foundAt,
        custody_location: report.custodyLocation,
        image_ids: report.imageIds,
        visual_metadata: report.visualMetadata,
        unexposed_visual_details: report.unexposedVisualDetails,
        is_demo_seed: report.isDemoSeed,
        created_at: report.createdAt,
        updated_at: report.updatedAt,
      })
      .select('*')
      .single();
    throwOnErr('createFoundReport', error);
    return toFoundReport(data!);
  }

  async updateFoundReport(
    id: string,
    patch: Partial<FoundReportRecord>,
  ): Promise<FoundReportRecord | null> {
    const rowPatch: Row = {};
    if (patch.status !== undefined) rowPatch.status = patch.status;
    if (patch.title !== undefined) rowPatch.title = patch.title;
    if (patch.description !== undefined) rowPatch.description = patch.description;
    if (patch.color !== undefined) rowPatch.color = patch.color;
    if (patch.brand !== undefined) rowPatch.brand = patch.brand;
    if (patch.distinctiveMarks !== undefined) rowPatch.distinctive_marks = patch.distinctiveMarks;
    if (patch.locationName !== undefined) rowPatch.location_name = patch.locationName;
    if (patch.foundAt !== undefined) rowPatch.found_at = patch.foundAt;
    if (patch.custodyLocation !== undefined) rowPatch.custody_location = patch.custodyLocation;
    if (patch.imageIds !== undefined) rowPatch.image_ids = patch.imageIds;
    if (patch.visualMetadata !== undefined) rowPatch.visual_metadata = patch.visualMetadata;
    if (patch.unexposedVisualDetails !== undefined)
      rowPatch.unexposed_visual_details = patch.unexposedVisualDetails;
    rowPatch.updated_at = patch.updatedAt ?? new Date().toISOString();

    const { data, error } = await this.client
      .from('found_reports')
      .update(rowPatch)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    throwOnErr('updateFoundReport', error);
    return data ? toFoundReport(data) : null;
  }

  async getFoundReportById(id: string): Promise<FoundReportRecord | null> {
    const { data, error } = await this.client
      .from('found_reports')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    throwOnErr('getFoundReportById', error);
    return data ? toFoundReport(data) : null;
  }

  async listFoundReports(): Promise<FoundReportRecord[]> {
    const { data, error } = await this.client
      .from('found_reports')
      .select('*')
      .order('created_at', { ascending: false });
    throwOnErr('listFoundReports', error);
    return (data ?? []).map(toFoundReport);
  }

  // Item images
  async createItemImage(image: ItemImageRecord): Promise<ItemImageRecord> {
    const { data, error } = await this.client
      .from('item_images')
      .insert({
        id: image.id,
        report_id: image.reportId,
        report_type: image.reportType,
        uploader_id: image.uploaderId,
        storage_provider: image.storageProvider,
        storage_key: image.storageKey,
        mime_type: image.mimeType,
        width: image.width,
        height: image.height,
        size_bytes: image.sizeBytes,
        sha256: image.sha256,
        analysis_status: image.analysisStatus,
        created_at: image.createdAt,
      })
      .select('*')
      .single();
    throwOnErr('createItemImage', error);
    return toItemImage(data!);
  }

  async updateItemImage(
    id: string,
    patch: Partial<ItemImageRecord>,
  ): Promise<ItemImageRecord | null> {
    const rowPatch: Row = {};
    if (patch.analysisStatus !== undefined) rowPatch.analysis_status = patch.analysisStatus;
    if (patch.width !== undefined) rowPatch.width = patch.width;
    if (patch.height !== undefined) rowPatch.height = patch.height;
    if (patch.sizeBytes !== undefined) rowPatch.size_bytes = patch.sizeBytes;

    const { data, error } = await this.client
      .from('item_images')
      .update(rowPatch)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    throwOnErr('updateItemImage', error);
    return data ? toItemImage(data) : null;
  }

  async getItemImageById(id: string): Promise<ItemImageRecord | null> {
    const { data, error } = await this.client
      .from('item_images')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    throwOnErr('getItemImageById', error);
    return data ? toItemImage(data) : null;
  }

  async findCompletedImageBySha256(
    sha256: string,
  ): Promise<{ image: ItemImageRecord; visualMetadata: LostReportRecord['visualMetadata'] } | null> {
    const { data, error } = await this.client
      .from('item_images')
      .select('*')
      .eq('sha256', sha256)
      .eq('analysis_status', 'completed')
      .limit(1)
      .maybeSingle();
    throwOnErr('findCompletedImageBySha256', error);
    if (!data) return null;

    const image = toItemImage(data);
    const report =
      image.reportType === 'lost'
        ? await this.getLostReportById(image.reportId)
        : await this.getFoundReportById(image.reportId);
    if (!report?.visualMetadata) return null;
    return { image, visualMetadata: report.visualMetadata };
  }

  // Matches
  async upsertMatch(match: MatchRecord): Promise<MatchRecord> {
    const { data, error } = await this.client
      .from('matches')
      .upsert(
        {
          id: match.id,
          lost_report_id: match.lostReportId,
          found_report_id: match.foundReportId,
          investigation_id: match.investigationId,
          overall_score: match.overallScore,
          confidence_band: match.confidenceBand,
          dimension_scores: match.dimensionScores,
          matching_evidence: match.matchingEvidence,
          conflicting_evidence: match.conflictingEvidence,
          missing_information: match.missingInformation,
          recommended_action: match.recommendedAction,
          status: match.status,
          created_at: match.createdAt,
          updated_at: match.updatedAt,
        },
        { onConflict: 'id' },
      )
      .select('*')
      .single();
    throwOnErr('upsertMatch', error);
    return toMatch(data!);
  }

  async updateMatch(id: string, patch: Partial<MatchRecord>): Promise<MatchRecord | null> {
    const rowPatch: Row = {};
    if (patch.status !== undefined) rowPatch.status = patch.status;
    if (patch.overallScore !== undefined) rowPatch.overall_score = patch.overallScore;
    if (patch.confidenceBand !== undefined) rowPatch.confidence_band = patch.confidenceBand;
    if (patch.recommendedAction !== undefined) rowPatch.recommended_action = patch.recommendedAction;
    rowPatch.updated_at = patch.updatedAt ?? new Date().toISOString();

    const { data, error } = await this.client
      .from('matches')
      .update(rowPatch)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    throwOnErr('updateMatch', error);
    return data ? toMatch(data) : null;
  }

  async getMatchById(id: string): Promise<MatchRecord | null> {
    const { data, error } = await this.client
      .from('matches')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    throwOnErr('getMatchById', error);
    return data ? toMatch(data) : null;
  }

  async listMatches(): Promise<MatchRecord[]> {
    const { data, error } = await this.client
      .from('matches')
      .select('*')
      .order('overall_score', { ascending: false });
    throwOnErr('listMatches', error);
    return (data ?? []).map(toMatch);
  }

  async listMatchesByInvestigation(investigationId: string): Promise<MatchRecord[]> {
    const { data, error } = await this.client
      .from('matches')
      .select('*')
      .eq('investigation_id', investigationId)
      .order('overall_score', { ascending: false });
    throwOnErr('listMatchesByInvestigation', error);
    return (data ?? []).map(toMatch);
  }

  // Verification sessions
  async createVerificationSession(
    session: VerificationSessionRecord,
  ): Promise<VerificationSessionRecord> {
    const { data, error } = await this.client
      .from('verification_sessions')
      .insert({
        id: session.id,
        match_id: session.matchId,
        lost_report_id: session.lostReportId,
        found_report_id: session.foundReportId,
        claimant_id: session.claimantId,
        status: session.status,
        questions: session.questions,
        server_rubric: session.serverRubric,
        answers: session.answers,
        evaluation: session.evaluation,
        attempt_count: session.attemptCount,
        max_attempts: session.maxAttempts,
        created_at: session.createdAt,
        updated_at: session.updatedAt,
      })
      .select('*')
      .single();
    throwOnErr('createVerificationSession', error);
    return toVerificationSession(data!);
  }

  async updateVerificationSession(
    id: string,
    patch: Partial<VerificationSessionRecord>,
  ): Promise<VerificationSessionRecord | null> {
    const rowPatch: Row = {};
    if (patch.status !== undefined) rowPatch.status = patch.status;
    if (patch.answers !== undefined) rowPatch.answers = patch.answers;
    if (patch.evaluation !== undefined) rowPatch.evaluation = patch.evaluation;
    if (patch.attemptCount !== undefined) rowPatch.attempt_count = patch.attemptCount;
    if (patch.questions !== undefined) rowPatch.questions = patch.questions;
    if (patch.serverRubric !== undefined) rowPatch.server_rubric = patch.serverRubric;
    rowPatch.updated_at = patch.updatedAt ?? new Date().toISOString();

    const { data, error } = await this.client
      .from('verification_sessions')
      .update(rowPatch)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    throwOnErr('updateVerificationSession', error);
    return data ? toVerificationSession(data) : null;
  }

  async getVerificationSessionById(id: string): Promise<VerificationSessionRecord | null> {
    const { data, error } = await this.client
      .from('verification_sessions')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    throwOnErr('getVerificationSessionById', error);
    return data ? toVerificationSession(data) : null;
  }

  async getVerificationSessionByMatchId(
    matchId: string,
  ): Promise<VerificationSessionRecord | null> {
    const { data, error } = await this.client
      .from('verification_sessions')
      .select('*')
      .eq('match_id', matchId)
      .maybeSingle();
    throwOnErr('getVerificationSessionByMatchId', error);
    return data ? toVerificationSession(data) : null;
  }

  async listVerificationSessions(): Promise<VerificationSessionRecord[]> {
    const { data, error } = await this.client
      .from('verification_sessions')
      .select('*')
      .order('created_at', { ascending: false });
    throwOnErr('listVerificationSessions', error);
    return (data ?? []).map(toVerificationSession);
  }

  // Notifications
  async createNotification(notification: NotificationRecord): Promise<NotificationRecord> {
    const existing = await this.findNotificationByDedupeKey(notification.dedupeKey);
    if (existing) return existing;

    const { data, error } = await this.client
      .from('notifications')
      .insert({
        id: notification.id,
        user_id: notification.userId,
        type: notification.type,
        title: notification.title,
        body: notification.body,
        related_entity_type: notification.relatedEntityType,
        related_entity_id: notification.relatedEntityId,
        dedupe_key: notification.dedupeKey,
        read_at: notification.readAt,
        created_at: notification.createdAt,
      })
      .select('*')
      .single();
    if (error?.code === '23505') {
      const winner = await this.findNotificationByDedupeKey(notification.dedupeKey);
      if (winner) return winner;
    }
    throwOnErr('createNotification', error);
    return toNotification(data!);
  }

  async findNotificationByDedupeKey(dedupeKey: string): Promise<NotificationRecord | null> {
    const { data, error } = await this.client
      .from('notifications')
      .select('*')
      .eq('dedupe_key', dedupeKey)
      .maybeSingle();
    throwOnErr('findNotificationByDedupeKey', error);
    return data ? toNotification(data) : null;
  }

  async listNotificationsForUser(userId: string): Promise<NotificationRecord[]> {
    const { data, error } = await this.client
      .from('notifications')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    throwOnErr('listNotificationsForUser', error);
    return (data ?? []).map(toNotification);
  }

  async markNotificationRead(id: string, userId: string): Promise<NotificationRecord | null> {
    const { data: existing, error: fetchErr } = await this.client
      .from('notifications')
      .select('*')
      .eq('id', id)
      .eq('user_id', userId)
      .maybeSingle();
    throwOnErr('markNotificationRead.fetch', fetchErr);
    if (!existing) return null;

    if (existing.read_at) return toNotification(existing);
    const { data, error } = await this.client
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', userId)
      .select('*')
      .single();
    throwOnErr('markNotificationRead.update', error);
    return toNotification(data!);
  }

  // Investigations
  async createInvestigation(inv: InvestigationRecord): Promise<InvestigationRecord> {
    const { data, error } = await this.client
      .from('investigations')
      .insert({
        id: inv.id,
        trigger_report_id: inv.triggerReportId,
        trigger_report_type: inv.triggerReportType,
        status: inv.status,
        current_stage: inv.currentStage,
        ai_mode: inv.aiMode,
        started_at: inv.startedAt,
        completed_at: inv.completedAt,
        summary: inv.summary,
        error: inv.error,
      })
      .select('*')
      .single();
    throwOnErr('createInvestigation', error);
    return toInvestigation(data!);
  }

  async updateInvestigation(
    id: string,
    patch: Partial<InvestigationRecord>,
  ): Promise<InvestigationRecord | null> {
    const rowPatch: Row = {};
    if (patch.status !== undefined) rowPatch.status = patch.status;
    if (patch.currentStage !== undefined) rowPatch.current_stage = patch.currentStage;
    if (patch.aiMode !== undefined) rowPatch.ai_mode = patch.aiMode;
    if (patch.completedAt !== undefined) rowPatch.completed_at = patch.completedAt;
    if (patch.summary !== undefined) rowPatch.summary = patch.summary;
    if (patch.error !== undefined) rowPatch.error = patch.error;

    const { data, error } = await this.client
      .from('investigations')
      .update(rowPatch)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    throwOnErr('updateInvestigation', error);
    return data ? toInvestigation(data) : null;
  }

  async getInvestigationById(id: string): Promise<InvestigationRecord | null> {
    const { data, error } = await this.client
      .from('investigations')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    throwOnErr('getInvestigationById', error);
    return data ? toInvestigation(data) : null;
  }

  async listInvestigations(): Promise<InvestigationRecord[]> {
    const { data, error } = await this.client
      .from('investigations')
      .select('*')
      .order('started_at', { ascending: false });
    throwOnErr('listInvestigations', error);
    return (data ?? []).map(toInvestigation);
  }

  // Agent executions
  async createAgentExecution(exec: AgentExecutionRecord): Promise<AgentExecutionRecord> {
    const { data, error } = await this.client
      .from('agent_executions')
      .insert({
        id: exec.id,
        investigation_id: exec.investigationId,
        agent_name: exec.agentName,
        step_order: exec.stepOrder,
        status: exec.status,
        attempt: exec.attempt,
        max_attempts: exec.maxAttempts,
        started_at: exec.startedAt,
        completed_at: exec.completedAt,
        duration_ms: exec.durationMs,
        input_summary: exec.inputSummary,
        output_summary: exec.outputSummary,
        structured_output: exec.structuredOutput,
        execution_mode: exec.executionMode,
        error_message: exec.errorMessage,
      })
      .select('*')
      .single();
    throwOnErr('createAgentExecution', error);
    return toAgentExecution(data!);
  }

  async updateAgentExecution(
    id: string,
    patch: Partial<AgentExecutionRecord>,
  ): Promise<AgentExecutionRecord | null> {
    const rowPatch: Row = {};
    if (patch.status !== undefined) rowPatch.status = patch.status;
    if (patch.attempt !== undefined) rowPatch.attempt = patch.attempt;
    if (patch.completedAt !== undefined) rowPatch.completed_at = patch.completedAt;
    if (patch.durationMs !== undefined) rowPatch.duration_ms = patch.durationMs;
    if (patch.outputSummary !== undefined) rowPatch.output_summary = patch.outputSummary;
    if (patch.structuredOutput !== undefined) rowPatch.structured_output = patch.structuredOutput;
    if (patch.executionMode !== undefined) rowPatch.execution_mode = patch.executionMode;
    if (patch.errorMessage !== undefined) rowPatch.error_message = patch.errorMessage;

    const { data, error } = await this.client
      .from('agent_executions')
      .update(rowPatch)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    throwOnErr('updateAgentExecution', error);
    return data ? toAgentExecution(data) : null;
  }

  async listAgentExecutions(investigationId: string): Promise<AgentExecutionRecord[]> {
    const { data, error } = await this.client
      .from('agent_executions')
      .select('*')
      .eq('investigation_id', investigationId)
      .order('step_order', { ascending: true });
    throwOnErr('listAgentExecutions', error);
    return (data ?? []).map(toAgentExecution);
  }

  // Recoveries
  async createRecovery(recovery: RecoveryRecord): Promise<RecoveryRecord> {
    const { data, error } = await this.client
      .from('recoveries')
      .insert({
        id: recovery.id,
        match_id: recovery.matchId,
        verification_session_id: recovery.verificationSessionId,
        lost_report_id: recovery.lostReportId,
        found_report_id: recovery.foundReportId,
        claimant_id: recovery.claimantId,
        finder_id: recovery.finderId,
        status: recovery.status,
        handover_method: recovery.handoverMethod,
        handover_location: recovery.handoverLocation,
        scheduled_for: recovery.scheduledFor,
        handover_code_hash: recovery.handoverCodeHash,
        claimant_confirmed_at: recovery.claimantConfirmedAt,
        finder_confirmed_at: recovery.finderConfirmedAt,
        recovered_at: recovery.recoveredAt,
        notes: recovery.notes,
        created_at: recovery.createdAt,
        updated_at: recovery.updatedAt,
      })
      .select('*')
      .single();
    throwOnErr('createRecovery', error);
    return toRecovery(data!);
  }

  async updateRecovery(
    id: string,
    patch: Partial<RecoveryRecord>,
  ): Promise<RecoveryRecord | null> {
    const rowPatch: Row = {};
    if (patch.status !== undefined) rowPatch.status = patch.status;
    if (patch.handoverMethod !== undefined) rowPatch.handover_method = patch.handoverMethod;
    if (patch.handoverLocation !== undefined) rowPatch.handover_location = patch.handoverLocation;
    if (patch.scheduledFor !== undefined) rowPatch.scheduled_for = patch.scheduledFor;
    if (patch.handoverCodeHash !== undefined) rowPatch.handover_code_hash = patch.handoverCodeHash;
    if (patch.claimantConfirmedAt !== undefined)
      rowPatch.claimant_confirmed_at = patch.claimantConfirmedAt;
    if (patch.finderConfirmedAt !== undefined)
      rowPatch.finder_confirmed_at = patch.finderConfirmedAt;
    if (patch.recoveredAt !== undefined) rowPatch.recovered_at = patch.recoveredAt;
    if (patch.notes !== undefined) rowPatch.notes = patch.notes;
    rowPatch.updated_at = patch.updatedAt ?? new Date().toISOString();

    const { data, error } = await this.client
      .from('recoveries')
      .update(rowPatch)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    throwOnErr('updateRecovery', error);
    return data ? toRecovery(data) : null;
  }

  async getRecoveryById(id: string): Promise<RecoveryRecord | null> {
    const { data, error } = await this.client
      .from('recoveries')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    throwOnErr('getRecoveryById', error);
    return data ? toRecovery(data) : null;
  }

  async getRecoveryByMatchId(matchId: string): Promise<RecoveryRecord | null> {
    const { data, error } = await this.client
      .from('recoveries')
      .select('*')
      .eq('match_id', matchId)
      .maybeSingle();
    throwOnErr('getRecoveryByMatchId', error);
    return data ? toRecovery(data) : null;
  }

  async listRecoveries(): Promise<RecoveryRecord[]> {
    const { data, error } = await this.client
      .from('recoveries')
      .select('*')
      .order('created_at', { ascending: false });
    throwOnErr('listRecoveries', error);
    return (data ?? []).map(toRecovery);
  }

  async commitRecoveryInitiation(
    recovery: RecoveryRecord,
    now: string,
  ): Promise<RecoveryRecord> {
    const { data, error } = await this.client.rpc('trace_initiate_recovery_tx', {
      p_recovery: recovery,
      p_now: now,
    });
    throwOnErr('commitRecoveryInitiation', error);
    return toRecovery(data as Row);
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
    const { data, error } = await this.client.rpc('trace_confirm_handover_tx', {
      p_recovery_id: params.recoveryId,
      p_claimant_confirmed_at: params.claimantConfirmedAt,
      p_finder_confirmed_at: params.finderConfirmedAt,
      p_status: params.status,
      p_recovered_at: params.recoveredAt,
      p_notes: params.notes,
      p_now: params.now,
    });
    throwOnErr('commitRecoveryHandover', error);
    return toRecovery(data as Row);
  }

  // Audit logs
  async createAuditLog(log: AuditLogRecord): Promise<AuditLogRecord> {
    const { data, error } = await this.client
      .from('audit_logs')
      .insert({
        id: log.id,
        actor_id: log.actorId,
        actor_role: log.actorRole,
        action: log.action,
        resource_type: log.resourceType,
        resource_id: log.resourceId,
        metadata: log.metadata,
        created_at: log.createdAt,
      })
      .select('*')
      .single();
    throwOnErr('createAuditLog', error);
    return toAuditLog(data!);
  }

  async listAuditLogs(limit = 100): Promise<AuditLogRecord[]> {
    const { data, error } = await this.client
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    throwOnErr('listAuditLogs', error);
    return (data ?? []).map(toAuditLog);
  }

  // Matching weights
  async getMatchingWeights(): Promise<MatchingWeights> {
    const { data, error } = await this.client
      .from('system_config')
      .select('value')
      .eq('key', 'matching_weights')
      .maybeSingle();
    throwOnErr('getMatchingWeights', error);
    if (!data?.value) return { ...DEFAULT_MATCHING_WEIGHTS };
    return { ...DEFAULT_MATCHING_WEIGHTS, ...(data.value as Partial<MatchingWeights>) };
  }

  async setMatchingWeights(weights: MatchingWeights): Promise<MatchingWeights> {
    const { error } = await this.client.from('system_config').upsert({
      key: 'matching_weights',
      value: weights,
      updated_at: new Date().toISOString(),
    });
    throwOnErr('setMatchingWeights', error);
    return { ...weights };
  }

  async replaceAll(snapshot: DatabaseSnapshot): Promise<void> {
    const { error } = await this.client.rpc('trace_replace_all_snapshot', {
      p_snapshot: snapshot,
    });
    if (error) {
      if (error.code === '21000' || /DELETE requires a WHERE clause/i.test(error.message)) {
        throw new Error(
          `[SupabaseRepository:replaceAll] ${error.message}${error.code ? ` (${error.code})` : ''} — Apply server/supabase/migrations/002_fix_replace_all_safeupdate.sql in Supabase SQL Editor and retry.`,
        );
      }
      if (error.code === '42501') {
        throw new Error(
          `[SupabaseRepository:replaceAll] ${error.message} (${error.code}) — Ensure server/supabase/migrations/002_fix_replace_all_safeupdate.sql granted EXECUTE to service_role.`,
        );
      }
      throwOnErr('replaceAll', error);
    }
  }
}
