# TRACE — Supabase PostgreSQL Migration Guide (Phase 1: Database Only)

## 1. Environment Variables (`server/.env`)

Ensure `server/.env` contains (server-side only; never in `client/`):

```env
SUPABASE_URL=https://<your-project-ref>.supabase.co
SUPABASE_SECRET_KEY=<your-supabase-secret-or-service-role-key>
PERSISTENCE_MODE=supabase
```

## 2. Apply SQL Migration

Open your Supabase project (`trace-ai`, Mumbai) -> **SQL Editor** -> paste and run the entire contents of:

- `server/supabase/migrations/001_initial_schema.sql`

This creates:
- All 11 domain tables (`users`, `lost_reports`, `found_reports`, `item_images`, `investigations`, `agent_executions`, `matches`, `verification_sessions`, `notifications`, `recoveries`, `audit_logs`) plus `system_config`
- UUID primary keys (`pk`), unique domain `id`s, foreign keys, `CHECK` constraints, indexes, and `JSONB` columns
- Strict Row Level Security (`ENABLE ROW LEVEL SECURITY`) with **no public policies**
- Atomic PostgreSQL RPCs (`trace_initiate_recovery_tx`, `trace_confirm_handover_tx`, `trace_replace_all_snapshot`)

## 3. Migrate Existing Local JSON Data (Idempotent & Backed Up)

From repository root (`c:\warprompts`):

```bash
npm run migrate:supabase -w server
```

This creates a timestamped backup `server/.data/db.backup.<timestamp>.json`, leaves `server/.data/db.json` untouched, and atomically loads all records via `trace_replace_all_snapshot`. Local disk images remain on disk in Phase 1.

## 4. Verify Running Server

Start the server and check `/api/health` and `/api/system/status` to confirm `"persistenceMode": "supabase"`.

---

# TRACE — Supabase Storage Integration (Phase 2)

## 1. Environment Variables (`server/.env`)

Ensure `server/.env` contains (server-side only; never use `VITE_` prefixes or expose keys to `client/`):

```env
SUPABASE_URL=https://<your-project-ref>.supabase.co
SUPABASE_SECRET_KEY=<your-supabase-secret-or-service-role-key>
PERSISTENCE_MODE=supabase
STORAGE_MODE=supabase
SUPABASE_STORAGE_BUCKET=trace-item-images
```

- Supported `STORAGE_MODE` values: `local_disk`, `supabase`, `gcs`, `auto` (`local_disk` default when `GCS` is unset).
- When `STORAGE_MODE=supabase`, the server verifies `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, and private bucket `trace-item-images` on startup and fails clearly if any are missing, inaccessible, or public (never falling back silently to `local_disk`).

## 2. Apply SQL Migration 003

Run `server/supabase/migrations/003_storage_provider_supabase.sql` in the Supabase SQL Editor so `public.item_images.storage_provider` permits `'supabase'` alongside `'gcs'` and `'local'`.

## 3. Private Bucket & Image Security Guarantees

- Bucket `trace-item-images` remains strictly private (`public=false`). Public bucket URLs are never created.
- Uploaded photos are validated backend-side for MIME type (`image/jpeg`, `image/png`, `image/webp` via both header and magic bytes) and the **10 MB** maximum file size, stripped of EXIF/GPS metadata via `sharp`, and uploaded via `SupabaseBlobStore`.
- If database persistence fails after storage upload, the uploaded blob is deleted cleanly to avoid orphaned objects.
- Image retrieval is served exclusively via authenticated & authorized backend route `GET /api/images/:id` (`Cache-Control: private, max-age=3600`, `X-Content-Type-Options: nosniff`).
