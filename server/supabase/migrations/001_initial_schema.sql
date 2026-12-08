-- TRACE — Initial PostgreSQL Schema & Transactional RPCs for Supabase
-- Safe to run once in Supabase SQL Editor or via Supabase CLI migrations.
-- All tables enforce UUID primary keys, domain IDs, foreign keys, CHECK constraints,
-- indexes, RLS (deny-all for client roles; server-only secret key access),
-- and transactional RPC functions for multi-table operations.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. users
CREATE TABLE IF NOT EXISTS public.users (
  pk UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'moderator', 'admin')),
  is_demo_user BOOLEAN NOT NULL DEFAULT FALSE,
  persona_label TEXT,
  password_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. lost_reports
CREATE TABLE IF NOT EXISTS public.lost_reports (
  pk UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id TEXT NOT NULL UNIQUE,
  reporter_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  reporter_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'investigating', 'matched', 'verifying', 'recovered', 'closed')),
  category TEXT NOT NULL CHECK (category IN ('bag', 'electronics', 'wallet_id', 'keys', 'accessories', 'clothing', 'documents', 'other')),
  title TEXT NOT NULL,
  public_description TEXT NOT NULL,
  color TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT 'Unknown',
  distinctive_public_summary TEXT NOT NULL DEFAULT '',
  location_name TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  image_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  visual_metadata JSONB,
  private_verification_traits JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_demo_seed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. found_reports
CREATE TABLE IF NOT EXISTS public.found_reports (
  pk UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id TEXT NOT NULL UNIQUE,
  finder_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  finder_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open', 'investigating', 'matched', 'verifying', 'recovered', 'closed')),
  category TEXT NOT NULL CHECK (category IN ('bag', 'electronics', 'wallet_id', 'keys', 'accessories', 'clothing', 'documents', 'other')),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  color TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT 'Unknown',
  distinctive_marks TEXT NOT NULL DEFAULT '',
  location_name TEXT NOT NULL,
  found_at TIMESTAMPTZ NOT NULL,
  custody_location TEXT NOT NULL,
  image_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  visual_metadata JSONB,
  unexposed_visual_details JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_demo_seed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. item_images
CREATE TABLE IF NOT EXISTS public.item_images (
  pk UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id TEXT NOT NULL UNIQUE,
  report_id TEXT NOT NULL,
  report_type TEXT NOT NULL CHECK (report_type IN ('lost', 'found')),
  uploader_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  storage_provider TEXT NOT NULL CHECK (storage_provider IN ('supabase', 'gcs', 'local')),
  storage_key TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  width INTEGER NOT NULL DEFAULT 0,
  height INTEGER NOT NULL DEFAULT 0,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT NOT NULL,
  analysis_status TEXT NOT NULL CHECK (analysis_status IN ('pending', 'completed', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. investigations
CREATE TABLE IF NOT EXISTS public.investigations (
  pk UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id TEXT NOT NULL UNIQUE,
  trigger_report_id TEXT NOT NULL,
  trigger_report_type TEXT NOT NULL CHECK (trigger_report_type IN ('lost', 'found')),
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'awaiting_claimant_verification', 'awaiting_recovery', 'completed', 'failed', 'paused_manual_review')),
  current_stage TEXT NOT NULL,
  ai_mode TEXT NOT NULL CHECK (ai_mode IN ('live_gemini', 'demo_fallback')),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  summary TEXT NOT NULL,
  error TEXT
);

-- 6. agent_executions
CREATE TABLE IF NOT EXISTS public.agent_executions (
  pk UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id TEXT NOT NULL UNIQUE,
  investigation_id TEXT NOT NULL REFERENCES public.investigations(id) ON DELETE CASCADE,
  agent_name TEXT NOT NULL CHECK (agent_name IN ('VisualIntelligenceAgent', 'DetectiveMatchingAgent', 'OwnershipVerificationAgent', 'NotificationAgent', 'RecoveryCoordinatorAgent')),
  step_order INTEGER NOT NULL CHECK (step_order >= 1),
  status TEXT NOT NULL CHECK (status IN ('pending', 'running', 'succeeded', 'failed', 'retrying', 'skipped')),
  attempt INTEGER NOT NULL CHECK (attempt >= 1),
  max_attempts INTEGER NOT NULL CHECK (max_attempts >= 1),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  duration_ms INTEGER,
  input_summary TEXT NOT NULL,
  output_summary TEXT NOT NULL,
  structured_output JSONB,
  execution_mode TEXT NOT NULL CHECK (execution_mode IN ('live_gemini', 'deterministic_engine', 'demo_fallback')),
  error_message TEXT
);

-- 7. matches
CREATE TABLE IF NOT EXISTS public.matches (
  pk UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id TEXT NOT NULL UNIQUE,
  lost_report_id TEXT NOT NULL REFERENCES public.lost_reports(id) ON DELETE CASCADE,
  found_report_id TEXT NOT NULL REFERENCES public.found_reports(id) ON DELETE CASCADE,
  investigation_id TEXT NOT NULL REFERENCES public.investigations(id) ON DELETE CASCADE,
  overall_score INTEGER NOT NULL CHECK (overall_score BETWEEN 0 AND 100),
  confidence_band TEXT NOT NULL CHECK (confidence_band IN ('high', 'moderate', 'low', 'insufficient')),
  dimension_scores JSONB NOT NULL,
  matching_evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  conflicting_evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  missing_information JSONB NOT NULL DEFAULT '[]'::jsonb,
  recommended_action TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('candidate', 'verification_pending', 'verified', 'rejected', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT matches_lost_found_unique UNIQUE (lost_report_id, found_report_id)
);

-- 8. verification_sessions
CREATE TABLE IF NOT EXISTS public.verification_sessions (
  pk UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id TEXT NOT NULL UNIQUE,
  match_id TEXT NOT NULL UNIQUE REFERENCES public.matches(id) ON DELETE CASCADE,
  lost_report_id TEXT NOT NULL REFERENCES public.lost_reports(id) ON DELETE CASCADE,
  found_report_id TEXT NOT NULL REFERENCES public.found_reports(id) ON DELETE CASCADE,
  claimant_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'passed', 'failed', 'manual_review')),
  questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  server_rubric JSONB NOT NULL DEFAULT '[]'::jsonb,
  answers JSONB NOT NULL DEFAULT '[]'::jsonb,
  evaluation JSONB,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. notifications
CREATE TABLE IF NOT EXISTS public.notifications (
  pk UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('match_found', 'verification_required', 'verification_result', 'recovery_update', 'moderator_alert')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  related_entity_type TEXT NOT NULL CHECK (related_entity_type IN ('match', 'verification', 'recovery', 'investigation')),
  related_entity_id TEXT NOT NULL,
  dedupe_key TEXT NOT NULL UNIQUE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. recoveries
CREATE TABLE IF NOT EXISTS public.recoveries (
  pk UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id TEXT NOT NULL UNIQUE,
  match_id TEXT NOT NULL UNIQUE REFERENCES public.matches(id) ON DELETE CASCADE,
  verification_session_id TEXT NOT NULL UNIQUE REFERENCES public.verification_sessions(id) ON DELETE CASCADE,
  lost_report_id TEXT NOT NULL REFERENCES public.lost_reports(id) ON DELETE RESTRICT,
  found_report_id TEXT NOT NULL REFERENCES public.found_reports(id) ON DELETE RESTRICT,
  claimant_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  finder_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  status TEXT NOT NULL CHECK (status IN ('initiated', 'handover_scheduled', 'ready_for_pickup', 'recovered', 'disputed', 'cancelled')),
  handover_method TEXT NOT NULL CHECK (handover_method IN ('campus_desk', 'safe_public_meetup', 'courier')),
  handover_location TEXT NOT NULL,
  scheduled_for TIMESTAMPTZ,
  handover_code_hash TEXT NOT NULL,
  claimant_confirmed_at TIMESTAMPTZ,
  finder_confirmed_at TIMESTAMPTZ,
  recovered_at TIMESTAMPTZ,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. audit_logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  pk UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id TEXT NOT NULL UNIQUE,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL CHECK (actor_role IN ('user', 'moderator', 'admin', 'system')),
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. system_config (matching weights, etc.)
CREATE TABLE IF NOT EXISTS public.system_config (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Performance & Lookup Indexes
CREATE INDEX IF NOT EXISTS idx_lost_reports_created ON public.lost_reports (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_lost_reports_reporter ON public.lost_reports (reporter_id);
CREATE INDEX IF NOT EXISTS idx_found_reports_created ON public.found_reports (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_found_reports_finder ON public.found_reports (finder_id);
CREATE INDEX IF NOT EXISTS idx_item_images_sha256 ON public.item_images (sha256, analysis_status);
CREATE INDEX IF NOT EXISTS idx_matches_investigation_score ON public.matches (investigation_id, overall_score DESC);
CREATE INDEX IF NOT EXISTS idx_matches_score ON public.matches (overall_score DESC);
CREATE INDEX IF NOT EXISTS idx_ver_sessions_claimant ON public.verification_sessions (claimant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_created ON public.notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_investigations_started ON public.investigations (started_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_exec_inv_step ON public.agent_executions (investigation_id, step_order ASC);
CREATE INDEX IF NOT EXISTS idx_recoveries_participants ON public.recoveries (claimant_id, finder_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs (created_at DESC);

-- Strict Row Level Security (Deny-all for anon / authenticated browser roles)
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lost_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.found_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.investigations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_executions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recoveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_config ENABLE ROW LEVEL SECURITY;

-- Atomic RPC 1: Initiate Recovery (only when verification_session is 'passed')
CREATE OR REPLACE FUNCTION public.trace_initiate_recovery_tx(
  p_recovery JSONB,
  p_now TIMESTAMPTZ
)
RETURNS public.recoveries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session_status TEXT;
  v_result public.recoveries;
BEGIN
  SELECT status INTO v_session_status
  FROM public.verification_sessions
  WHERE id = p_recovery->>'verificationSessionId'
  FOR UPDATE;

  IF v_session_status IS NULL OR v_session_status <> 'passed' THEN
    RAISE EXCEPTION 'Recovery blocked: verification session is not passed (status=%)', COALESCE(v_session_status, 'missing');
  END IF;

  INSERT INTO public.recoveries (
    id, match_id, verification_session_id, lost_report_id, found_report_id,
    claimant_id, finder_id, status, handover_method, handover_location,
    scheduled_for, handover_code_hash, claimant_confirmed_at, finder_confirmed_at,
    recovered_at, notes, created_at, updated_at
  )
  VALUES (
    p_recovery->>'id',
    p_recovery->>'matchId',
    p_recovery->>'verificationSessionId',
    p_recovery->>'lostReportId',
    p_recovery->>'foundReportId',
    p_recovery->>'claimantId',
    p_recovery->>'finderId',
    p_recovery->>'status',
    p_recovery->>'handoverMethod',
    p_recovery->>'handoverLocation',
    NULLIF(p_recovery->>'scheduledFor', '')::timestamptz,
    p_recovery->>'handoverCodeHash',
    NULLIF(p_recovery->>'claimantConfirmedAt', '')::timestamptz,
    NULLIF(p_recovery->>'finderConfirmedAt', '')::timestamptz,
    NULLIF(p_recovery->>'recoveredAt', '')::timestamptz,
    COALESCE(p_recovery->>'notes', ''),
    COALESCE((p_recovery->>'createdAt')::timestamptz, p_now),
    p_now
  )
  ON CONFLICT (match_id) DO UPDATE SET updated_at = EXCLUDED.updated_at
  RETURNING * INTO v_result;

  UPDATE public.matches SET status = 'verified', updated_at = p_now
  WHERE id = v_result.match_id;

  UPDATE public.lost_reports SET status = 'verifying', updated_at = p_now
  WHERE id = v_result.lost_report_id;

  UPDATE public.found_reports SET status = 'verifying', updated_at = p_now
  WHERE id = v_result.found_report_id;

  RETURN v_result;
END;
$$;

-- Atomic RPC 2: Dual-Party Handover Confirmation
CREATE OR REPLACE FUNCTION public.trace_confirm_handover_tx(
  p_recovery_id TEXT,
  p_claimant_confirmed_at TIMESTAMPTZ,
  p_finder_confirmed_at TIMESTAMPTZ,
  p_status TEXT,
  p_recovered_at TIMESTAMPTZ,
  p_notes TEXT,
  p_now TIMESTAMPTZ
)
RETURNS public.recoveries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result public.recoveries;
BEGIN
  IF p_status = 'recovered' AND (p_claimant_confirmed_at IS NULL OR p_finder_confirmed_at IS NULL) THEN
    RAISE EXCEPTION 'Cannot mark recovered until both claimant and finder confirm handover.';
  END IF;

  UPDATE public.recoveries
  SET
    claimant_confirmed_at = p_claimant_confirmed_at,
    finder_confirmed_at = p_finder_confirmed_at,
    status = p_status,
    recovered_at = p_recovered_at,
    notes = p_notes,
    updated_at = p_now
  WHERE id = p_recovery_id
  RETURNING * INTO v_result;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Recovery record % not found', p_recovery_id;
  END IF;

  IF p_status = 'recovered' THEN
    UPDATE public.lost_reports SET status = 'recovered', updated_at = p_now
    WHERE id = v_result.lost_report_id;

    UPDATE public.found_reports SET status = 'recovered', updated_at = p_now
    WHERE id = v_result.found_report_id;
  END IF;

  RETURN v_result;
END;
$$;

-- Atomic RPC 3: Replace Full Snapshot (Demo Reset & Idempotent Migration)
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

-- Least-privilege RPC permissions:
-- Revoke default PUBLIC/anon/authenticated execution on SECURITY DEFINER RPCs,
-- and explicitly grant EXECUTE to service_role (used by server-side SUPABASE_SECRET_KEY).
REVOKE ALL ON FUNCTION public.trace_initiate_recovery_tx(JSONB, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trace_initiate_recovery_tx(JSONB, TIMESTAMPTZ) TO service_role;

REVOKE ALL ON FUNCTION public.trace_confirm_handover_tx(TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TIMESTAMPTZ, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trace_confirm_handover_tx(TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TIMESTAMPTZ, TEXT, TIMESTAMPTZ) TO service_role;

REVOKE ALL ON FUNCTION public.trace_replace_all_snapshot(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trace_replace_all_snapshot(JSONB) TO service_role;
