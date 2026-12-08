# TRACE — Production Cloud Run Deployment Guide (Supabase + Gemini)

TRACE deploys as **one container service on Google Cloud Run** using the existing [Dockerfile](../Dockerfile):

- Serves the production React/Vite SPA from `/app/client/dist` (`GET /*`)
- Serves the Express REST API, SSE streams, auth cookies, and private image proxy from `/api/*` (`node server/dist/index.js`)
- Connects server-side to **Supabase PostgreSQL**, **Supabase Storage** (`trace-item-images`), and **Google Gemini (`gemini-2.5-flash`)**

---

## 1. Prerequisites

1. Verify Supabase migrations `001_initial_schema.sql`, `002_fix_replace_all_safeupdate.sql`, and `003_storage_provider_supabase.sql` are applied in your `trace-ai` Supabase project, and local data is migrated (`npm run migrate:supabase -w server`).
2. Confirm private bucket `trace-item-images` (`public = false`, 10 MB limit, `image/jpeg`, `image/png`, `image/webp`) exists in Supabase Storage.
3. Install the [Google Cloud CLI (`gcloud`)](https://cloud.google.com/sdk/docs/install), sign in (`gcloud auth login`), and select a billing-enabled project:

```bash
export PROJECT_ID="your-gcp-project-id"
export REGION="asia-south1"   # Close to Supabase Mumbai (or us-central1)

gcloud config set project "$PROJECT_ID"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com
```

---

## 2. Store Server-Side Secrets in Secret Manager

Never pass secrets in `VITE_*` client build vars or commit `.env` files.

```bash
# 1. Gemini API key
printf '%s' "YOUR_GEMINI_API_KEY" | gcloud secrets create trace-gemini-key --data-file=-

# 2. Strong >= 32-char session secret (different from any dev default)
printf '%s' "$(openssl rand -hex 32)" | gcloud secrets create trace-session-secret --data-file=-

# 3. Supabase URL and Secret/Service-Role key
printf '%s' "https://YOUR_PROJECT_REF.supabase.co" | gcloud secrets create trace-supabase-url --data-file=-
printf '%s' "YOUR_SUPABASE_SECRET_KEY" | gcloud secrets create trace-supabase-secret-key --data-file=-
```

Grant your Cloud Run runtime service account `roles/secretmanager.secretAccessor` (on first deploy `gcloud` prompts or uses the Compute Engine default service account).

---

## 3. Deploy Single Cloud Run Service

Run from the repository root (`c:\warprompts`):

```bash
gcloud run deploy trace-platform \
  --source . \
  --region "$REGION" \
  --platform managed \
  --allow-unauthenticated \
  --port 8080 \
  --memory 1Gi \
  --timeout 300 \
  --set-env-vars "NODE_ENV=production,GEMINI_MODEL=gemini-2.5-flash,PERSISTENCE_MODE=supabase,STORAGE_MODE=supabase,SUPABASE_STORAGE_BUCKET=trace-item-images,DEMO_MODE_ENABLED=true,ALLOW_DEMO_RESET_IN_PROD=false" \
  --set-secrets "GEMINI_API_KEY=trace-gemini-key:latest,SESSION_SECRET=trace-session-secret:latest,SUPABASE_URL=trace-supabase-url:latest,SUPABASE_SECRET_KEY=trace-supabase-secret-key:latest"
```

### Demo Reset & Moderator Security Note
- **`ALLOW_DEMO_RESET_IN_PROD=false`**: Keeps `POST /api/demo/reset` disabled in production (`403`) so public visitors cannot wipe Supabase data.
- **`DEMO_MODE_ENABLED`**:
  - Defaults to `false` when `NODE_ENV=production`.
  - Set `DEMO_MODE_ENABLED=true` **only during hackathon judging** if judges need 1-click Demo Personas (`Maya`, `Marcus`, `Agent Reed`).
  - Set `DEMO_MODE_ENABLED=false` immediately after judging (or for strict public production) so `/api/auth/demo-switch` is disabled and Moderator access requires an authenticated password account.

---

## 4. Verify Live Deployment

```bash
curl -sSf "https://YOUR_CLOUD_RUN_URL/api/health"
```

Confirm `"status": "ok"`, `"aiMode": "live_gemini"`, `"persistenceMode": "supabase"`, and `"storageMode": "supabase"`.
