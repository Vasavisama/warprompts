import fs from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_MATCHING_WEIGHTS } from '@trace/shared';
import { createApp } from '../src/app.js';
import { loadConfig, resolvePersistenceProvider } from '../src/config/env.js';
import { buildDemoSnapshot } from '../src/seed/demoSeed.js';
import { SupabaseRepository } from '../src/storage/supabaseRepository.js';

/**
 * In-memory relational simulator validating SupabaseRepository query builders,
 * snake_case <-> camelCase row mapping, constraint checks, atomic RPCs,
 * and fail-fast repository selection without leaking credentials.
 */
function extractDeleteStatementsFromSnapshotRpc(sql: string): string[] {
  const fnMatch = sql.match(
    /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.trace_replace_all_snapshot[\s\S]*?AS\s+\$\$([\s\S]*?)\$\$;/i,
  );
  if (!fnMatch) return [];
  return fnMatch[1].match(/DELETE\s+FROM\s+[^;]+;/gi) ?? [];
}

function createMockSupabaseClient(
  options: {
    schemaMissing?: boolean;
    safeupdateBug?: boolean;
    sqlSource?: string;
    callerRole?: 'service_role' | 'anon' | 'authenticated';
  } = {},
) {
  const tables: Record<string, Array<Record<string, any>>> = {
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
    system_config: [],
  };

  function makeQuery(table: string) {
    let op: 'select' | 'insert' | 'update' | 'upsert' = 'select';
    let payload: any = null;
    let conflictCol = 'id';
    const filters: Array<(row: Record<string, any>) => boolean> = [];
    let orderCol: string | null = null;
    let orderAsc = true;
    let limitN: number | null = null;
    let wantSingle = false;
    let wantMaybeSingle = false;

    const execute = async (): Promise<{ data: any; error: any }> => {
      if (options.schemaMissing) {
        return { data: null, error: { message: 'relation "public.system_config" does not exist', code: '42P01' } };
      }

      const rows = tables[table];
      if (!rows) {
        return { data: null, error: { message: `Unknown table ${table}` } };
      }

      if (op === 'insert') {
        const items = Array.isArray(payload) ? payload : [payload];
        const inserted: any[] = [];
        for (const item of items) {
          if (table === 'notifications' && rows.some((r) => r.dedupe_key === item.dedupe_key)) {
            return { data: null, error: { message: 'duplicate key value violates unique constraint', code: '23505' } };
          }
          if (table === 'lost_reports' && !tables.users.some((u) => u.id === item.reporter_id)) {
            return { data: null, error: { message: 'violates foreign key constraint', code: '23503' } };
          }
          const copy = { pk: crypto.randomUUID(), ...structuredClone(item) };
          rows.push(copy);
          inserted.push(copy);
        }
        const out = wantSingle || wantMaybeSingle ? inserted[0] ?? null : inserted;
        return { data: out, error: null };
      }

      if (op === 'upsert') {
        const items = Array.isArray(payload) ? payload : [payload];
        const result: any[] = [];
        for (const item of items) {
          const idx = rows.findIndex((r) => r[conflictCol] === item[conflictCol]);
          if (idx >= 0) {
            rows[idx] = { ...rows[idx], ...structuredClone(item) };
            result.push(rows[idx]);
          } else {
            const copy = { pk: crypto.randomUUID(), ...structuredClone(item) };
            rows.push(copy);
            result.push(copy);
          }
        }
        const out = wantSingle || wantMaybeSingle ? result[0] ?? null : result;
        return { data: out, error: null };
      }

      if (op === 'update') {
        const updated: any[] = [];
        for (let i = 0; i < rows.length; i += 1) {
          if (filters.every((fn) => fn(rows[i]))) {
            rows[i] = { ...rows[i], ...structuredClone(payload) };
            updated.push(rows[i]);
          }
        }
        const out = wantSingle || wantMaybeSingle ? updated[0] ?? null : updated;
        return { data: out, error: null };
      }

      let matched = rows.filter((r) => filters.every((fn) => fn(r)));
      if (orderCol) {
        matched = [...matched].sort((a, b) => {
          const av = a[orderCol!];
          const bv = b[orderCol!];
          if (av === bv) return 0;
          return (av < bv ? -1 : 1) * (orderAsc ? 1 : -1);
        });
      }
      if (limitN !== null) matched = matched.slice(0, limitN);
      if (wantSingle) return { data: matched[0] ?? null, error: matched[0] ? null : { message: 'No rows' } };
      if (wantMaybeSingle) return { data: matched[0] ?? null, error: null };
      return { data: matched, error: null };
    };

    const builder: any = {
      select: () => builder,
      insert: (v: any) => { op = 'insert'; payload = v; return builder; },
      update: (v: any) => { op = 'update'; payload = v; return builder; },
      upsert: (v: any, opts?: { onConflict?: string }) => {
        op = 'upsert';
        payload = v;
        if (opts?.onConflict) conflictCol = opts.onConflict;
        return builder;
      },
      eq: (col: string, val: any) => { filters.push((r) => r[col] === val); return builder; },
      order: (col: string, opts?: { ascending?: boolean }) => {
        orderCol = col;
        orderAsc = opts?.ascending ?? true;
        return builder;
      },
      limit: (n: number) => { limitN = n; return builder; },
      single: () => { wantSingle = true; return execute(); },
      maybeSingle: () => { wantMaybeSingle = true; return execute(); },
      then: (resolve: any, reject: any) => execute().then(resolve, reject),
    };
    return builder;
  }

  return {
    tables,
    client: {
      from: (table: string) => makeQuery(table),
      rpc: async (fn: string, args: Record<string, any>) => {
        if (fn === 'trace_initiate_recovery_tx') {
          const rec = args.p_recovery;
          const now = args.p_now;
          const ver = tables.verification_sessions.find((v) => v.id === rec.verificationSessionId);
          if (!ver || ver.status !== 'passed') {
            return { data: null, error: { message: 'Recovery blocked: verification session is not passed' } };
          }
          const row = {
            pk: crypto.randomUUID(),
            id: rec.id,
            match_id: rec.matchId,
            verification_session_id: rec.verificationSessionId,
            lost_report_id: rec.lostReportId,
            found_report_id: rec.foundReportId,
            claimant_id: rec.claimantId,
            finder_id: rec.finderId,
            status: rec.status,
            handover_method: rec.handoverMethod,
            handover_location: rec.handoverLocation,
            scheduled_for: rec.scheduledFor,
            handover_code_hash: rec.handoverCodeHash,
            claimant_confirmed_at: rec.claimantConfirmedAt,
            finder_confirmed_at: rec.finderConfirmedAt,
            recovered_at: rec.recoveredAt,
            notes: rec.notes,
            created_at: rec.createdAt,
            updated_at: now,
          };
          tables.recoveries.push(row);
          const m = tables.matches.find((x) => x.id === rec.matchId);
          if (m) { m.status = 'verified'; m.updated_at = now; }
          const l = tables.lost_reports.find((x) => x.id === rec.lostReportId);
          if (l) { l.status = 'verifying'; l.updated_at = now; }
          const f = tables.found_reports.find((x) => x.id === rec.foundReportId);
          if (f) { f.status = 'verifying'; f.updated_at = now; }
          return { data: row, error: null };
        }
        if (fn === 'trace_confirm_handover_tx') {
          if (
            args.p_status === 'recovered' &&
            (!args.p_claimant_confirmed_at || !args.p_finder_confirmed_at)
          ) {
            return {
              data: null,
              error: { message: 'Cannot mark recovered until both claimant and finder confirm handover.' },
            };
          }
          const rec = tables.recoveries.find((r) => r.id === args.p_recovery_id);
          if (!rec) return { data: null, error: { message: 'Recovery not found' } };
          rec.claimant_confirmed_at = args.p_claimant_confirmed_at;
          rec.finder_confirmed_at = args.p_finder_confirmed_at;
          rec.status = args.p_status;
          rec.recovered_at = args.p_recovered_at;
          rec.notes = args.p_notes;
          rec.updated_at = args.p_now;
          if (args.p_status === 'recovered') {
            const l = tables.lost_reports.find((x) => x.id === rec.lost_report_id);
            if (l) { l.status = 'recovered'; l.updated_at = args.p_now; }
            const f = tables.found_reports.find((x) => x.id === rec.found_report_id);
            if (f) { f.status = 'recovered'; f.updated_at = args.p_now; }
          }
          return { data: rec, error: null };
        }
        if (fn === 'trace_replace_all_snapshot') {
          const callerRole = options.callerRole ?? 'service_role';
          if (callerRole !== 'service_role') {
            return {
              data: null,
              error: {
                message: 'permission denied for function trace_replace_all_snapshot',
                code: '42501',
              },
            };
          }

          if (options.sqlSource) {
            const hasRevokePublic =
              /REVOKE\s+ALL\s+ON\s+FUNCTION\s+public\.trace_replace_all_snapshot\(JSONB\)\s+FROM\s+PUBLIC,\s*anon,\s*authenticated\s*;/i.test(
                options.sqlSource,
              );
            const hasServiceRoleGrant =
              /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.trace_replace_all_snapshot\(JSONB\)\s+TO\s+service_role\s*;/i.test(
                options.sqlSource,
              );
            if (hasRevokePublic && !hasServiceRoleGrant) {
              return {
                data: null,
                error: {
                  message: 'permission denied for function trace_replace_all_snapshot',
                  code: '42501',
                },
              };
            }
          }

          if (options.safeupdateBug) {
            return {
              data: null,
              error: { message: 'DELETE requires a WHERE clause', code: '21000' },
            };
          }

          const deleteStmts = options.sqlSource
            ? extractDeleteStatementsFromSnapshotRpc(options.sqlSource)
            : [];
          for (const stmt of deleteStmts) {
            if (!/\bWHERE\b/i.test(stmt)) {
              return {
                data: null,
                error: { message: 'DELETE requires a WHERE clause', code: '21000' },
              };
            }
          }

          const s = args.p_snapshot;
          if (!s) {
            return { data: null, error: { message: 'p_snapshot must not be null' } };
          }

          const snapshotBackup = structuredClone(tables);
          try {
            for (const k of Object.keys(tables)) tables[k] = [];
            for (const u of s.users ?? []) {
              tables.users.push({
                id: u.id, email: u.email.toLowerCase(), display_name: u.displayName,
                role: u.role, is_demo_user: u.isDemoUser, persona_label: u.personaLabel ?? null,
                password_hash: u.passwordHash, created_at: u.createdAt,
              });
            }
            for (const r of s.lost_reports ?? []) {
              tables.lost_reports.push({
                id: r.id, reporter_id: r.reporterId, reporter_name: r.reporterName,
                status: r.status, category: r.category, title: r.title,
                public_description: r.publicDescription, color: r.color, brand: r.brand,
                distinctive_public_summary: r.distinctivePublicSummary,
                location_name: r.locationName, occurred_at: r.occurredAt,
                image_ids: r.imageIds, visual_metadata: r.visualMetadata,
                private_verification_traits: r.privateVerificationTraits,
                is_demo_seed: r.isDemoSeed, created_at: r.createdAt, updated_at: r.updatedAt,
              });
            }
            for (const r of s.found_reports ?? []) {
              tables.found_reports.push({
                id: r.id, finder_id: r.finderId, finder_name: r.finderName,
                status: r.status, category: r.category, title: r.title,
                description: r.description, color: r.color, brand: r.brand,
                distinctive_marks: r.distinctiveMarks, location_name: r.locationName,
                found_at: r.foundAt, custody_location: r.custodyLocation,
                image_ids: r.imageIds, visual_metadata: r.visualMetadata,
                unexposed_visual_details: r.unexposedVisualDetails,
                is_demo_seed: r.isDemoSeed, created_at: r.createdAt, updated_at: r.updatedAt,
              });
            }
            for (const i of s.item_images ?? []) {
              tables.item_images.push({
                id: i.id, report_id: i.reportId, report_type: i.reportType,
                uploader_id: i.uploaderId, storage_provider: i.storageProvider,
                storage_key: i.storageKey, mime_type: i.mimeType,
                width: i.width, height: i.height, size_bytes: i.sizeBytes,
                sha256: i.sha256, analysis_status: i.analysisStatus, created_at: i.createdAt,
              });
            }
            for (const inv of s.investigations ?? []) {
              tables.investigations.push({
                id: inv.id, trigger_report_id: inv.triggerReportId,
                trigger_report_type: inv.triggerReportType, status: inv.status,
                current_stage: inv.currentStage, ai_mode: inv.aiMode,
                started_at: inv.startedAt, completed_at: inv.completedAt,
                summary: inv.summary, error: inv.error,
              });
            }
            for (const ex of s.agent_executions ?? []) {
              tables.agent_executions.push({
                id: ex.id, investigation_id: ex.investigationId, agent_name: ex.agentName,
                step_order: ex.stepOrder, status: ex.status, attempt: ex.attempt,
                max_attempts: ex.maxAttempts, started_at: ex.startedAt,
                completed_at: ex.completedAt, duration_ms: ex.durationMs,
                input_summary: ex.inputSummary, output_summary: ex.outputSummary,
                structured_output: ex.structuredOutput, execution_mode: ex.executionMode,
                error_message: ex.errorMessage,
              });
            }
            for (const m of s.matches ?? []) {
              tables.matches.push({
                id: m.id, lost_report_id: m.lostReportId, found_report_id: m.foundReportId,
                investigation_id: m.investigationId, overall_score: m.overallScore,
                confidence_band: m.confidenceBand, dimension_scores: m.dimensionScores,
                matching_evidence: m.matchingEvidence, conflicting_evidence: m.conflictingEvidence,
                missing_information: m.missingInformation, recommended_action: m.recommendedAction,
                status: m.status, created_at: m.createdAt, updated_at: m.updatedAt,
              });
            }
            for (const v of s.verification_sessions ?? []) {
              tables.verification_sessions.push({
                id: v.id, match_id: v.matchId, lost_report_id: v.lostReportId,
                found_report_id: v.foundReportId, claimant_id: v.claimantId, status: v.status,
                questions: v.questions, server_rubric: v.serverRubric, answers: v.answers,
                evaluation: v.evaluation, attempt_count: v.attemptCount,
                max_attempts: v.maxAttempts, created_at: v.createdAt, updated_at: v.updatedAt,
              });
            }
            for (const n of s.notifications ?? []) {
              tables.notifications.push({
                id: n.id, user_id: n.userId, type: n.type, title: n.title, body: n.body,
                related_entity_type: n.relatedEntityType, related_entity_id: n.relatedEntityId,
                dedupe_key: n.dedupeKey, read_at: n.readAt, created_at: n.createdAt,
              });
            }
            for (const rec of s.recoveries ?? []) {
              tables.recoveries.push({
                id: rec.id, match_id: rec.matchId,
                verification_session_id: rec.verificationSessionId,
                lost_report_id: rec.lostReportId, found_report_id: rec.foundReportId,
                claimant_id: rec.claimantId, finder_id: rec.finderId, status: rec.status,
                handover_method: rec.handoverMethod, handover_location: rec.handoverLocation,
                scheduled_for: rec.scheduledFor, handover_code_hash: rec.handoverCodeHash,
                claimant_confirmed_at: rec.claimantConfirmedAt,
                finder_confirmed_at: rec.finderConfirmedAt,
                recovered_at: rec.recoveredAt, notes: rec.notes,
                created_at: rec.createdAt, updated_at: rec.updatedAt,
              });
            }
            for (const a of s.audit_logs ?? []) {
              tables.audit_logs.push({
                id: a.id, actor_id: a.actorId, actor_role: a.actorRole, action: a.action,
                resource_type: a.resourceType, resource_id: a.resourceId,
                metadata: a.metadata, created_at: a.createdAt,
              });
            }
            tables.system_config.push({ key: 'matching_weights', value: s.matchingWeights ?? DEFAULT_MATCHING_WEIGHTS });
            return { data: null, error: null };
          } catch (err) {
            Object.assign(tables, snapshotBackup);
            return { data: null, error: { message: err instanceof Error ? err.message : String(err) } };
          }
        }
        return { data: null, error: { message: `Unknown rpc ${fn}` } };
      },
    },
  };
}

describe('SupabaseRepository, Selector, Atomicity & Security', () => {
  it('enforces explicit persistence mode selection and never silently falls back to local_json', () => {
    expect(() =>
      loadConfig({
        nodeEnv: 'development',
        persistenceSelector: 'supabase',
        supabaseUrl: '',
        supabaseSecretKey: '',
      }),
    ).toThrow(/PERSISTENCE_MODE=supabase/);

    expect(() =>
      loadConfig({
        nodeEnv: 'development',
        persistenceSelector: 'auto',
        supabaseUrl: 'https://example.supabase.co',
        supabaseSecretKey: '',
      }),
    ).toThrow(/SUPABASE_SECRET_KEY is missing/);

    const validSupa = loadConfig({
      nodeEnv: 'development',
      persistenceSelector: 'supabase',
      supabaseUrl: 'https://example.supabase.co',
      supabaseSecretKey: 'sb_secret_test_only',
    });
    expect(resolvePersistenceProvider(validSupa)).toBe('supabase');
  });

  it('fails clearly on init() when Supabase schema is missing instead of switching to local_json', async () => {
    const repo = new SupabaseRepository('https://example.supabase.co', 'sb_secret_test_only');
    (repo as any).client = createMockSupabaseClient({ schemaMissing: true }).client;
    await expect(repo.init()).rejects.toThrow(/001_initial_schema\.sql/);
  });

  it('exercises every IRepository method, foreign-key checks, atomic RPCs, and health status', async () => {
    const mock = createMockSupabaseClient();
    const repo = new SupabaseRepository('https://example.supabase.co', 'sb_secret_test_only');
    (repo as any).client = mock.client;

    await repo.init();
    const snap = buildDemoSnapshot();
    await repo.replaceAll(snap);

    // Users
    const users = await repo.listUsers();
    expect(users.length).toBe(3);
    expect((await repo.getUserById('user_demo_maya'))?.displayName).toBe('Maya Lin');
    expect((await repo.getUserByEmail('MAYA.LIN@campus.edu'))?.id).toBe('user_demo_maya');
    const saved = await repo.saveUser({
      id: 'user_new_1',
      email: 'alex@campus.edu',
      displayName: 'Alex',
      role: 'user',
      isDemoUser: false,
      passwordHash: null,
      createdAt: new Date().toISOString(),
    });
    expect(saved.id).toBe('user_new_1');

    // Foreign key violation test on lost_reports
    await expect(
      repo.createLostReport({
        ...snap.lost_reports[0],
        id: 'lost_bad_fk',
        reporterId: 'nonexistent_user',
      }),
    ).rejects.toThrow(/foreign key/i);

    // Lost & Found CRUD
    const lost = await repo.createLostReport({
      ...snap.lost_reports[0],
      id: 'lost_supa_1',
      reporterId: 'user_demo_maya',
    });
    expect((await repo.getLostReportById(lost.id))?.id).toBe('lost_supa_1');
    expect((await repo.updateLostReport(lost.id, { status: 'matched' }))?.status).toBe('matched');
    expect((await repo.listLostReports()).some((r) => r.id === 'lost_supa_1')).toBe(true);

    const found = await repo.createFoundReport({
      ...snap.found_reports[0],
      id: 'found_supa_1',
      finderId: 'user_demo_marcus',
    });
    expect((await repo.getFoundReportById(found.id))?.id).toBe('found_supa_1');
    expect((await repo.updateFoundReport(found.id, { status: 'matched' }))?.status).toBe('matched');
    expect((await repo.listFoundReports()).some((r) => r.id === 'found_supa_1')).toBe(true);

    // Images & SHA256 lookup
    const img = await repo.createItemImage({
      id: 'img_supa_1',
      reportId: found.id,
      reportType: 'found',
      uploaderId: 'user_demo_marcus',
      storageProvider: 'local',
      storageKey: 'test.png',
      mimeType: 'image/png',
      width: 640,
      height: 480,
      sizeBytes: 1200,
      sha256: 'abc123sha',
      analysisStatus: 'pending',
      createdAt: new Date().toISOString(),
    });
    expect((await repo.getItemImageById(img.id))?.sha256).toBe('abc123sha');
    await repo.updateItemImage(img.id, { analysisStatus: 'completed' });
    await repo.updateFoundReport(found.id, {
      visualMetadata: {
        category: 'bag',
        subtype: 'laptop bag',
        primaryColor: 'navy blue',
        secondaryColors: [],
        brand: 'Targus',
        shape: 'rectangular',
        material: 'nylon',
        visibleDamage: [],
        stickersOrMarkings: [],
        distinctiveFeatures: [],
        confidence: 'high',
        visualEvidence: [],
        uncertaintyNotes: [],
        analysisMode: 'demo_fallback',
        analyzedAt: new Date().toISOString(),
      },
    });
    const shaHit = await repo.findCompletedImageBySha256('abc123sha');
    expect(shaHit?.visualMetadata?.primaryColor).toBe('navy blue');

    // Investigations & Executions
    const inv = await repo.createInvestigation({
      id: 'inv_supa_1',
      triggerReportId: found.id,
      triggerReportType: 'found',
      status: 'running',
      currentStage: 'Matching',
      aiMode: 'demo_fallback',
      startedAt: new Date().toISOString(),
      completedAt: null,
      summary: 'Testing',
      error: null,
    });
    await repo.updateInvestigation(inv.id, { status: 'awaiting_claimant_verification' });
    expect((await repo.getInvestigationById(inv.id))?.status).toBe('awaiting_claimant_verification');
    expect((await repo.listInvestigations()).length).toBeGreaterThanOrEqual(1);

    const exec = await repo.createAgentExecution({
      id: 'exec_supa_1',
      investigationId: inv.id,
      agentName: 'VisualIntelligenceAgent',
      stepOrder: 1,
      status: 'running',
      attempt: 1,
      maxAttempts: 3,
      startedAt: new Date().toISOString(),
      completedAt: null,
      durationMs: null,
      inputSummary: 'test',
      outputSummary: 'running',
      structuredOutput: null,
      executionMode: 'demo_fallback',
      errorMessage: null,
    });
    await repo.updateAgentExecution(exec.id, { status: 'succeeded', durationMs: 12 });
    expect((await repo.listAgentExecutions(inv.id))[0].status).toBe('succeeded');

    // Matches
    const match = await repo.upsertMatch({
      ...snap.matches[0],
      id: 'match_supa_1',
      lostReportId: lost.id,
      foundReportId: found.id,
      investigationId: inv.id,
    });
    await repo.updateMatch(match.id, { status: 'verification_pending' });
    expect((await repo.getMatchById(match.id))?.status).toBe('verification_pending');
    expect((await repo.listMatchesByInvestigation(inv.id)).length).toBe(1);
    expect((await repo.listMatches()).length).toBeGreaterThanOrEqual(1);

    // Verification & Atomic Recovery Gate
    const ver = await repo.createVerificationSession({
      ...snap.verification_sessions[0],
      id: 'ver_supa_1',
      matchId: match.id,
      lostReportId: lost.id,
      foundReportId: found.id,
      claimantId: 'user_demo_maya',
      status: 'pending',
    });
    expect((await repo.getVerificationSessionByMatchId(match.id))?.id).toBe('ver_supa_1');
    expect((await repo.listVerificationSessions()).length).toBeGreaterThanOrEqual(1);

    // Atomic RPC MUST reject recovery initiation if session is still 'pending'
    await expect(
      repo.commitRecoveryInitiation(
        {
          ...snap.recoveries[0],
          id: 'rec_supa_blocked',
          matchId: match.id,
          verificationSessionId: ver.id,
          lostReportId: lost.id,
          foundReportId: found.id,
        },
        new Date().toISOString(),
      ),
    ).rejects.toThrow(/not passed/i);

    await repo.updateVerificationSession(ver.id, { status: 'passed' });
    expect((await repo.getVerificationSessionById(ver.id))?.status).toBe('passed');

    const now = new Date().toISOString();
    const rec = await repo.commitRecoveryInitiation(
      {
        ...snap.recoveries[0],
        id: 'rec_supa_1',
        matchId: match.id,
        verificationSessionId: ver.id,
        lostReportId: lost.id,
        foundReportId: found.id,
        status: 'initiated',
        claimantConfirmedAt: null,
        finderConfirmedAt: null,
        recoveredAt: null,
      },
      now,
    );
    expect(rec.id).toBe('rec_supa_1');
    expect((await repo.getMatchById(match.id))?.status).toBe('verified');
    expect((await repo.getRecoveryById(rec.id))?.status).toBe('initiated');
    expect((await repo.getRecoveryByMatchId(match.id))?.id).toBe(rec.id);

    // Atomic handover rejects recovered without both confirmations
    await expect(
      repo.commitRecoveryHandover({
        recoveryId: rec.id,
        claimantConfirmedAt: now,
        finderConfirmedAt: null,
        status: 'recovered',
        recoveredAt: now,
        notes: 'invalid',
        now,
      }),
    ).rejects.toThrow(/both claimant and finder/i);

    const recDone = await repo.commitRecoveryHandover({
      recoveryId: rec.id,
      claimantConfirmedAt: now,
      finderConfirmedAt: now,
      status: 'recovered',
      recoveredAt: now,
      notes: 'confirmed',
      now,
    });
    expect(recDone.status).toBe('recovered');
    expect((await repo.getLostReportById(lost.id))?.status).toBe('recovered');
    expect((await repo.getFoundReportById(found.id))?.status).toBe('recovered');
    expect((await repo.listRecoveries()).length).toBeGreaterThanOrEqual(1);

    // Standalone createRecovery / updateRecovery
    await repo.updateRecovery(rec.id, { notes: 'updated' });

    // Notifications & deduplication
    const n1 = await repo.createNotification({
      id: 'n_1',
      userId: 'user_demo_maya',
      type: 'match_found',
      title: 'Match',
      body: 'Body',
      relatedEntityType: 'match',
      relatedEntityId: match.id,
      dedupeKey: 'dedupe_supa_1',
      readAt: null,
      createdAt: now,
    });
    const n2 = await repo.createNotification({ ...n1, id: 'n_2' });
    expect(n2.id).toBe('n_1');
    const mayaNotifs = await repo.listNotificationsForUser('user_demo_maya');
    expect(mayaNotifs.filter((n) => n.dedupeKey === 'dedupe_supa_1').length).toBe(1);
    expect(mayaNotifs.length).toBe(
      snap.notifications.filter((n) => n.userId === 'user_demo_maya').length + 1,
    );
    expect((await repo.markNotificationRead('n_1', 'user_demo_maya'))?.readAt).toBeTruthy();

    // Audit logs & weights
    await repo.createAuditLog({
      id: 'aud_1',
      actorId: 'user_demo_maya',
      actorRole: 'user',
      action: 'test',
      resourceType: 'system',
      resourceId: '1',
      metadata: {},
      createdAt: now,
    });
    expect((await repo.listAuditLogs()).length).toBe(snap.audit_logs.length + 1);
    await repo.setMatchingWeights({ ...DEFAULT_MATCHING_WEIGHTS, visual: 0.25 });
    expect((await repo.getMatchingWeights()).visual).toBe(0.25);

    // /api/health & /api/system/status truthfully report persistenceMode='supabase' and zero credentials
    const { app } = await createApp({
      config: {
        nodeEnv: 'test',
        storageSelector: 'local_disk',
        supabaseSecretKey: 'SUPER_SECRET_KEY_NEVER_LEAK',
      },
      repo,
      skipSeed: true,
    });

    const health = await request(app).get('/api/health').expect(200);
    expect(health.body.persistenceMode).toBe('supabase');
    expect(JSON.stringify(health.body)).not.toContain('SUPER_SECRET_KEY_NEVER_LEAK');

    const sys = await request(app).get('/api/system/status').expect(200);
    expect(sys.body.persistenceMode).toBe('supabase');
    expect(JSON.stringify(sys.body)).not.toContain('SUPER_SECRET_KEY_NEVER_LEAK');

    // Unauthorized access protection still holds under SupabaseRepository
    await request(app).post('/api/demo/reset').expect(401);
    await request(app).get(`/api/recoveries/${rec.id}`).expect(401);

    // Ensure frontend build assets contain zero Supabase credentials
    const distDir = path.resolve(process.cwd(), '../client/dist/assets');
    const files = await fs.readdir(distDir).catch(() => []);
    for (const f of files) {
      const content = await fs.readFile(path.join(distDir, f), 'utf8');
      expect(content).not.toContain('SUPABASE_SECRET_KEY');
      expect(content).not.toContain('sb_secret_');
    }
  });

  it('reproduces pg_safeupdate DELETE without WHERE (21000), preserves atomicity on failure, and succeeds after retry with fixed SQL', async () => {
    const sql002 = await fs.readFile(
      path.resolve(process.cwd(), 'supabase/migrations/002_fix_replace_all_safeupdate.sql'),
      'utf8',
    );
    const snap = buildDemoSnapshot();
    const failingMock = createMockSupabaseClient({ safeupdateBug: true });
    const repo = new SupabaseRepository('https://example.supabase.co', 'sb_secret_test_only');

    // Seed an initial valid snapshot first so we can verify rollback/atomicity on failure
    const validMock = createMockSupabaseClient({ sqlSource: sql002 });
    (repo as any).client = validMock.client;
    await repo.replaceAll(snap);
    expect(validMock.tables.users.length).toBe(snap.users.length);
    expect(validMock.tables.lost_reports.length).toBe(snap.lost_reports.length);

    // Pre-seed failingMock with existing rows to prove failed replaceAll preserves prior rows
    failingMock.tables.users.push({
      id: 'existing_user',
      email: 'existing@campus.edu',
      display_name: 'Existing User',
      role: 'user',
      is_demo_user: false,
      persona_label: null,
      password_hash: null,
      created_at: new Date().toISOString(),
    });
    (repo as any).client = failingMock.client;

    await expect(repo.replaceAll(snap)).rejects.toThrow(
      /\[SupabaseRepository:replaceAll\] DELETE requires a WHERE clause \(21000\)/,
    );
    // Atomicity: existing rows remain intact when RPC fails
    expect(failingMock.tables.users.map((u) => u.id)).toEqual(['existing_user']);

    // Retry against fixed 002 SQL migration: succeeds cleanly and is idempotent on repeat
    const fixedRetryMock = createMockSupabaseClient({ sqlSource: sql002, callerRole: 'service_role' });
    fixedRetryMock.tables.users = structuredClone(failingMock.tables.users);
    (repo as any).client = fixedRetryMock.client;

    const fullSnapshot = {
      ...snap,
      item_images: [
        {
          id: 'img_mig_1',
          reportId: snap.found_reports[0].id,
          reportType: 'found' as const,
          uploaderId: 'user_demo_marcus',
          storageProvider: 'local' as const,
          storageKey: 'mig.png',
          mimeType: 'image/png',
          width: 400,
          height: 300,
          sizeBytes: 2048,
          sha256: 'sha_mig_1',
          analysisStatus: 'completed' as const,
          createdAt: new Date().toISOString(),
        },
      ],
      investigations: [
        {
          id: 'inv_mig_1',
          triggerReportId: snap.found_reports[0].id,
          triggerReportType: 'found' as const,
          status: 'completed' as const,
          currentStage: 'Completed',
          aiMode: 'demo_fallback' as const,
          startedAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          summary: 'Done',
          error: null,
        },
      ],
      agent_executions: [
        {
          id: 'exec_mig_1',
          investigationId: 'inv_mig_1',
          agentName: 'VisualIntelligenceAgent' as const,
          stepOrder: 1,
          status: 'succeeded' as const,
          attempt: 1,
          maxAttempts: 3,
          startedAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
          durationMs: 15,
          inputSummary: 'in',
          outputSummary: 'out',
          structuredOutput: null,
          executionMode: 'demo_fallback' as const,
          errorMessage: null,
        },
      ],
      notifications: [
        {
          id: 'notif_mig_1',
          userId: 'user_demo_maya',
          type: 'match_found' as const,
          title: 'Match',
          body: 'Found a match',
          relatedEntityType: 'match' as const,
          relatedEntityId: snap.matches[0].id,
          dedupeKey: 'mig_notif_1',
          readAt: null,
          createdAt: new Date().toISOString(),
        },
      ],
      audit_logs: [
        {
          id: 'audit_mig_1',
          actorId: 'system',
          actorRole: 'system' as const,
          action: 'snapshot_migrated',
          resourceType: 'system',
          resourceId: 'mig_1',
          metadata: {},
          createdAt: new Date().toISOString(),
        },
      ],
    };

    await repo.replaceAll(fullSnapshot);
    // Repeat call (retry / idempotency check) succeeds without conflict
    await repo.replaceAll(fullSnapshot);

    expect((await repo.listUsers()).length).toBe(fullSnapshot.users.length);
    expect((await repo.listLostReports()).length).toBe(fullSnapshot.lost_reports.length);
    expect((await repo.listFoundReports()).length).toBe(fullSnapshot.found_reports.length);
    expect((await repo.getItemImageById('img_mig_1'))?.sha256).toBe('sha_mig_1');
    expect((await repo.listInvestigations()).length).toBe(1);
    expect((await repo.listAgentExecutions('inv_mig_1')).length).toBe(1);
    expect((await repo.listMatches()).length).toBe(fullSnapshot.matches.length);
    expect((await repo.listVerificationSessions()).length).toBe(fullSnapshot.verification_sessions.length);
    expect((await repo.listNotificationsForUser('user_demo_maya')).length).toBe(1);
    expect((await repo.listRecoveries()).length).toBe(fullSnapshot.recoveries.length);
    expect((await repo.listAuditLogs()).length).toBe(1);
    expect((await repo.getMatchingWeights()).visual).toBe(DEFAULT_MATCHING_WEIGHTS.visual);
  });

  it('validates 001 and 002 SQL migrations for pg_safeupdate WHERE clauses, FK delete order, and service_role RPC permissions', async () => {
    const sqlFiles = [
      'supabase/migrations/001_initial_schema.sql',
      'supabase/migrations/002_fix_replace_all_safeupdate.sql',
    ];

    const expectedDeleteOrder = [
      'public.audit_logs',
      'public.recoveries',
      'public.notifications',
      'public.verification_sessions',
      'public.matches',
      'public.agent_executions',
      'public.investigations',
      'public.item_images',
      'public.found_reports',
      'public.lost_reports',
      'public.users',
    ];

    for (const rel of sqlFiles) {
      const sql = await fs.readFile(path.resolve(process.cwd(), rel), 'utf8');
      const deleteStmts = extractDeleteStatementsFromSnapshotRpc(sql);
      expect(deleteStmts.length).toBe(11);

      const deletedTables: string[] = [];
      for (const stmt of deleteStmts) {
        expect(stmt).toMatch(/\bWHERE\s+pk\s+IS\s+NOT\s+NULL\b/i);
        const tbl = stmt.match(/DELETE\s+FROM\s+([a-z0-9_.]+)/i)?.[1];
        if (tbl) deletedTables.push(tbl);
      }
      expect(deletedTables).toEqual(expectedDeleteOrder);

      // All 3 SECURITY DEFINER RPCs must revoke PUBLIC/anon/authenticated and grant to service_role
      for (const fnSig of [
        'public\\.trace_initiate_recovery_tx\\(JSONB,\\s*TIMESTAMPTZ\\)',
        'public\\.trace_confirm_handover_tx\\(TEXT,\\s*TIMESTAMPTZ,\\s*TIMESTAMPTZ,\\s*TEXT,\\s*TIMESTAMPTZ,\\s*TEXT,\\s*TIMESTAMPTZ\\)',
        'public\\.trace_replace_all_snapshot\\(JSONB\\)',
      ]) {
        expect(sql).toMatch(
          new RegExp(`REVOKE\\s+ALL\\s+ON\\s+FUNCTION\\s+${fnSig}\\s+FROM\\s+PUBLIC,\\s*anon,\\s*authenticated;`, 'i'),
        );
        expect(sql).toMatch(
          new RegExp(`GRANT\\s+EXECUTE\\s+ON\\s+FUNCTION\\s+${fnSig}\\s+TO\\s+service_role;`, 'i'),
        );
      }

      // Non-service roles are denied even after fix
      const anonMock = createMockSupabaseClient({ sqlSource: sql, callerRole: 'anon' });
      const repoAnon = new SupabaseRepository('https://example.supabase.co', 'sb_secret_test_only');
      (repoAnon as any).client = anonMock.client;
      await expect(repoAnon.replaceAll(buildDemoSnapshot())).rejects.toThrow(/permission denied.*42501/i);
    }
  });
});
