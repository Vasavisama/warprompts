-- TRACE — Incremental Migration 002: Fix trace_replace_all_snapshot for Supabase pg_safeupdate & RPC service_role Permissions
-- Safe and idempotent to run in Supabase SQL Editor on an existing trace-ai database.
-- Does not drop or alter tables and does not delete data during migration execution.

CREATE OR REPLACE FUNCTION public.trace_replace_all_snapshot(p_snapshot JSONB)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_snapshot IS NULL THEN
    RAISE EXCEPTION 'p_snapshot must not be null';
  END IF;

  -- Delete in reverse dependency order inside single transaction.
  -- Explicit WHERE pk IS NOT NULL satisfies Supabase pg_safeupdate enforcement.
  DELETE FROM public.audit_logs WHERE pk IS NOT NULL;
  DELETE FROM public.recoveries WHERE pk IS NOT NULL;
  DELETE FROM public.notifications WHERE pk IS NOT NULL;
  DELETE FROM public.verification_sessions WHERE pk IS NOT NULL;
  DELETE FROM public.matches WHERE pk IS NOT NULL;
  DELETE FROM public.agent_executions WHERE pk IS NOT NULL;
  DELETE FROM public.investigations WHERE pk IS NOT NULL;
  DELETE FROM public.item_images WHERE pk IS NOT NULL;
  DELETE FROM public.found_reports WHERE pk IS NOT NULL;
  DELETE FROM public.lost_reports WHERE pk IS NOT NULL;
  DELETE FROM public.users WHERE pk IS NOT NULL;

  INSERT INTO public.users (id, email, display_name, role, is_demo_user, persona_label, password_hash, created_at)
  SELECT
    u->>'id',
    LOWER(u->>'email'),
    u->>'displayName',
    u->>'role',
    COALESCE((u->>'isDemoUser')::boolean, FALSE),
    NULLIF(u->>'personaLabel', ''),
    NULLIF(u->>'passwordHash', ''),
    (u->>'createdAt')::timestamptz
  FROM jsonb_array_elements(COALESCE(p_snapshot->'users', '[]'::jsonb)) AS u;

  INSERT INTO public.lost_reports (
    id, reporter_id, reporter_name, status, category, title, public_description,
    color, brand, distinctive_public_summary, location_name, occurred_at,
    image_ids, visual_metadata, private_verification_traits, is_demo_seed, created_at, updated_at
  )
  SELECT
    r->>'id',
    r->>'reporterId',
    r->>'reporterName',
    r->>'status',
    r->>'category',
    r->>'title',
    r->>'publicDescription',
    r->>'color',
    COALESCE(r->>'brand', 'Unknown'),
    COALESCE(r->>'distinctivePublicSummary', ''),
    r->>'locationName',
    (r->>'occurredAt')::timestamptz,
    COALESCE(r->'imageIds', '[]'::jsonb),
    NULLIF(r->'visualMetadata', 'null'::jsonb),
    COALESCE(r->'privateVerificationTraits', '[]'::jsonb),
    COALESCE((r->>'isDemoSeed')::boolean, FALSE),
    (r->>'createdAt')::timestamptz,
    (r->>'updatedAt')::timestamptz
  FROM jsonb_array_elements(COALESCE(p_snapshot->'lost_reports', '[]'::jsonb)) AS r;

  INSERT INTO public.found_reports (
    id, finder_id, finder_name, status, category, title, description,
    color, brand, distinctive_marks, location_name, found_at, custody_location,
    image_ids, visual_metadata, unexposed_visual_details, is_demo_seed, created_at, updated_at
  )
  SELECT
    r->>'id',
    r->>'finderId',
    r->>'finderName',
    r->>'status',
    r->>'category',
    r->>'title',
    r->>'description',
    r->>'color',
    COALESCE(r->>'brand', 'Unknown'),
    COALESCE(r->>'distinctiveMarks', ''),
    r->>'locationName',
    (r->>'foundAt')::timestamptz,
    COALESCE(r->>'custodyLocation', 'Campus Security Desk'),
    COALESCE(r->'imageIds', '[]'::jsonb),
    NULLIF(r->'visualMetadata', 'null'::jsonb),
    COALESCE(r->'unexposedVisualDetails', '[]'::jsonb),
    COALESCE((r->>'isDemoSeed')::boolean, FALSE),
    (r->>'createdAt')::timestamptz,
    (r->>'updatedAt')::timestamptz
  FROM jsonb_array_elements(COALESCE(p_snapshot->'found_reports', '[]'::jsonb)) AS r;

  INSERT INTO public.item_images (
    id, report_id, report_type, uploader_id, storage_provider, storage_key,
    mime_type, width, height, size_bytes, sha256, analysis_status, created_at
  )
  SELECT
    i->>'id',
    i->>'reportId',
    i->>'reportType',
    i->>'uploaderId',
    i->>'storageProvider',
    i->>'storageKey',
    i->>'mimeType',
    COALESCE((i->>'width')::integer, 0),
    COALESCE((i->>'height')::integer, 0),
    COALESCE((i->>'sizeBytes')::integer, 0),
    i->>'sha256',
    i->>'analysisStatus',
    (i->>'createdAt')::timestamptz
  FROM jsonb_array_elements(COALESCE(p_snapshot->'item_images', '[]'::jsonb)) AS i;

  INSERT INTO public.investigations (
    id, trigger_report_id, trigger_report_type, status, current_stage,
    ai_mode, started_at, completed_at, summary, error
  )
  SELECT
    inv->>'id',
    inv->>'triggerReportId',
    inv->>'triggerReportType',
    inv->>'status',
    inv->>'currentStage',
    inv->>'aiMode',
    (inv->>'startedAt')::timestamptz,
    NULLIF(inv->>'completedAt', '')::timestamptz,
    inv->>'summary',
    NULLIF(inv->>'error', '')
  FROM jsonb_array_elements(COALESCE(p_snapshot->'investigations', '[]'::jsonb)) AS inv;

  INSERT INTO public.agent_executions (
    id, investigation_id, agent_name, step_order, status, attempt, max_attempts,
    started_at, completed_at, duration_ms, input_summary, output_summary,
    structured_output, execution_mode, error_message
  )
  SELECT
    ex->>'id',
    ex->>'investigationId',
    ex->>'agentName',
    (ex->>'stepOrder')::integer,
    ex->>'status',
    (ex->>'attempt')::integer,
    (ex->>'maxAttempts')::integer,
    (ex->>'startedAt')::timestamptz,
    NULLIF(ex->>'completedAt', '')::timestamptz,
    NULLIF(ex->>'durationMs', '')::integer,
    ex->>'inputSummary',
    ex->>'outputSummary',
    NULLIF(ex->'structuredOutput', 'null'::jsonb),
    ex->>'executionMode',
    NULLIF(ex->>'errorMessage', '')
  FROM jsonb_array_elements(COALESCE(p_snapshot->'agent_executions', '[]'::jsonb)) AS ex;

  INSERT INTO public.matches (
    id, lost_report_id, found_report_id, investigation_id, overall_score,
    confidence_band, dimension_scores, matching_evidence, conflicting_evidence,
    missing_information, recommended_action, status, created_at, updated_at
  )
  SELECT
    m->>'id',
    m->>'lostReportId',
    m->>'foundReportId',
    m->>'investigationId',
    (m->>'overallScore')::integer,
    m->>'confidenceBand',
    m->'dimensionScores',
    COALESCE(m->'matchingEvidence', '[]'::jsonb),
    COALESCE(m->'conflictingEvidence', '[]'::jsonb),
    COALESCE(m->'missingInformation', '[]'::jsonb),
    m->>'recommendedAction',
    m->>'status',
    (m->>'createdAt')::timestamptz,
    (m->>'updatedAt')::timestamptz
  FROM jsonb_array_elements(COALESCE(p_snapshot->'matches', '[]'::jsonb)) AS m;

  INSERT INTO public.verification_sessions (
    id, match_id, lost_report_id, found_report_id, claimant_id, status,
    questions, server_rubric, answers, evaluation, attempt_count, max_attempts, created_at, updated_at
  )
  SELECT
    v->>'id',
    v->>'matchId',
    v->>'lostReportId',
    v->>'foundReportId',
    v->>'claimantId',
    v->>'status',
    COALESCE(v->'questions', '[]'::jsonb),
    COALESCE(v->'serverRubric', '[]'::jsonb),
    COALESCE(v->'answers', '[]'::jsonb),
    NULLIF(v->'evaluation', 'null'::jsonb),
    COALESCE((v->>'attemptCount')::integer, 0),
    COALESCE((v->>'maxAttempts')::integer, 3),
    (v->>'createdAt')::timestamptz,
    (v->>'updatedAt')::timestamptz
  FROM jsonb_array_elements(COALESCE(p_snapshot->'verification_sessions', '[]'::jsonb)) AS v;

  INSERT INTO public.notifications (
    id, user_id, type, title, body, related_entity_type, related_entity_id, dedupe_key, read_at, created_at
  )
  SELECT
    n->>'id',
    n->>'userId',
    n->>'type',
    n->>'title',
    n->>'body',
    n->>'relatedEntityType',
    n->>'relatedEntityId',
    n->>'dedupeKey',
    NULLIF(n->>'readAt', '')::timestamptz,
    (n->>'createdAt')::timestamptz
  FROM jsonb_array_elements(COALESCE(p_snapshot->'notifications', '[]'::jsonb)) AS n;

  INSERT INTO public.recoveries (
    id, match_id, verification_session_id, lost_report_id, found_report_id,
    claimant_id, finder_id, status, handover_method, handover_location,
    scheduled_for, handover_code_hash, claimant_confirmed_at, finder_confirmed_at,
    recovered_at, notes, created_at, updated_at
  )
  SELECT
    rec->>'id',
    rec->>'matchId',
    rec->>'verificationSessionId',
    rec->>'lostReportId',
    rec->>'foundReportId',
    rec->>'claimantId',
    rec->>'finderId',
    rec->>'status',
    rec->>'handoverMethod',
    rec->>'handoverLocation',
    NULLIF(rec->>'scheduledFor', '')::timestamptz,
    rec->>'handoverCodeHash',
    NULLIF(rec->>'claimantConfirmedAt', '')::timestamptz,
    NULLIF(rec->>'finderConfirmedAt', '')::timestamptz,
    NULLIF(rec->>'recoveredAt', '')::timestamptz,
    COALESCE(rec->>'notes', ''),
    (rec->>'createdAt')::timestamptz,
    (rec->>'updatedAt')::timestamptz
  FROM jsonb_array_elements(COALESCE(p_snapshot->'recoveries', '[]'::jsonb)) AS rec;

  INSERT INTO public.audit_logs (
    id, actor_id, actor_role, action, resource_type, resource_id, metadata, created_at
  )
  SELECT
    a->>'id',
    a->>'actorId',
    a->>'actorRole',
    a->>'action',
    a->>'resourceType',
    a->>'resourceId',
    COALESCE(a->'metadata', '{}'::jsonb),
    (a->>'createdAt')::timestamptz
  FROM jsonb_array_elements(COALESCE(p_snapshot->'audit_logs', '[]'::jsonb)) AS a;

  INSERT INTO public.system_config (key, value, updated_at)
  VALUES ('matching_weights', COALESCE(p_snapshot->'matchingWeights', '{}'::jsonb), NOW())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW();
END;
$$;

-- Preserve least-privilege RPC security: revoke public/browser roles, grant EXECUTE to server-side service_role.
REVOKE ALL ON FUNCTION public.trace_initiate_recovery_tx(JSONB, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trace_initiate_recovery_tx(JSONB, TIMESTAMPTZ) TO service_role;

REVOKE ALL ON FUNCTION public.trace_confirm_handover_tx(TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TIMESTAMPTZ, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trace_confirm_handover_tx(TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TIMESTAMPTZ, TEXT, TIMESTAMPTZ) TO service_role;

REVOKE ALL ON FUNCTION public.trace_replace_all_snapshot(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trace_replace_all_snapshot(JSONB) TO service_role;
