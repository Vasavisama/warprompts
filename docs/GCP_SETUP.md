# TRACE — Google Cloud Setup & Cloud Run Deployment Guide

TRACE is packaged as a single Cloud Run service serving both the React frontend and Express/Multi-Agent backend.

## 1. Prerequisites

1. Install the [Google Cloud CLI (`gcloud`)](https://cloud.google.com/sdk/docs/install).
2. Create or select a GCP project with billing enabled.
3. Obtain a Gemini API key from Google AI Studio (`GEMINI_API_KEY`).

```bash
export PROJECT_ID="your-gcp-project-id"
export REGION="us-central1"
export BUCKET_NAME="${PROJECT_ID}-trace-images"

gcloud config set project "$PROJECT_ID"
gcloud services enable \
  run.googleapis.com \
  firestore.googleapis.com \
  storage.googleapis.com \
  secretmanager.googleapis.com \
  cloudbuild.googleapis.com
```

## 2. Provision Firestore & Cloud Storage

```bash
# Native-mode Firestore database
gcloud firestore databases create --location="$REGION" --type=firestore-native

# Deploy strict deny-all client rules & composite indexes
gcloud firestore indexes composite create ... # or deploy via firebase CLI using firestore.rules & firestore.indexes.json

# Private Cloud Storage bucket for item photos (uniform bucket-level access, no public read)
gcloud storage buckets create "gs://${BUCKET_NAME}" \
  --location="$REGION" \
  --uniform-bucket-level-access
```

## 3. Store Secrets in Secret Manager

```bash
printf '%s' "YOUR_GEMINI_API_KEY" | gcloud secrets create trace-gemini-key --data-file=-
printf '%s' "$(openssl rand -hex 32)" | gcloud secrets create trace-session-secret --data-file=-
```

Grant the Cloud Run runtime service account `roles/datastore.user`, `roles/storage.objectAdmin`, and `roles/secretmanager.secretAccessor`.

## 4. Deploy to Google Cloud Run

```bash
gcloud run deploy trace-platform \
  --source . \
  --region "$REGION" \
  --platform managed \
  --allow-unauthenticated \
  --port 8080 \
  --memory 1Gi \
  --set-env-vars "NODE_ENV=production,DEMO_MODE_ENABLED=true,GOOGLE_CLOUD_PROJECT=${PROJECT_ID},GCS_BUCKET_NAME=${BUCKET_NAME},GEMINI_MODEL=gemini-2.5-flash" \
  --set-secrets "GEMINI_API_KEY=trace-gemini-key:latest,SESSION_SECRET=trace-session-secret:latest"
```

## 5. Verify Public Deployment

Once deployed, inspect the returned service URL (`https://trace-platform-...run.app`):

```bash
curl -sSf "https://YOUR_CLOUD_RUN_URL/api/health"
```

Confirm `"aiMode": "live_gemini"`, `"persistenceMode": "firestore"`, and `"storageMode": "gcs"`.
