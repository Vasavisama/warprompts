# TRACE — Vercel Fullstack Deployment Guide (Frontend + Backend)

TRACE deploys as **one unified Vercel project** serving both the Vite/React frontend and the Express serverless API from the same origin:

- **Static SPA (`client/dist`)**: Served directly from Vercel's global CDN (`outputDirectory: "client/dist"`).
- **Backend API (`api/index.ts` -> `server/dist/app.js`)**: Express API routes (`/api/*`), protected image proxy (`/api/images/:id`), auth cookies, Gemini Vision, and Supabase PostgreSQL/Storage integration run cleanly via Vercel Functions.

---

## 1. Vercel Project Settings

When importing `Vasavisama/warprompts` in Vercel (or deploying with Vercel CLI):

- **Root Directory:** `.` (repository root)
- **Framework Preset:** `Vite` (or `Other` — overridden by `vercel.json`)
- **Build Command:** `npm run build`
- **Output Directory:** `client/dist`
- **Node.js Version:** `22.x`

These are preconfigured in [vercel.json](../vercel.json).

---

## 2. Required Vercel Environment Variables (Server-Side)

Add these in **Vercel Project → Settings → Environment Variables** (never use `VITE_` prefixes):

| Variable | Value / Notes |
| :--- | :--- |
| `NODE_ENV` | `production` |
| `PERSISTENCE_MODE` | `supabase` |
| `STORAGE_MODE` | `supabase` |
| `SUPABASE_STORAGE_BUCKET` | `trace-item-images` |
| `SUPABASE_URL` | Your Supabase project URL (`https://...supabase.co`) |
| `SUPABASE_SECRET_KEY` | Your Supabase secret / service-role key |
| `GEMINI_API_KEY` | Your Google Gemini API key |
| `GEMINI_MODEL` | `gemini-2.5-flash` |
| `SESSION_SECRET` | Random secret **at least 32 characters** (`openssl rand -hex 32`) |
| `ALLOW_DEMO_RESET_IN_PROD` | `false` (prevents public DB wipes) |
| `DEMO_MODE_ENABLED` | Set `true` **only** if hackathon judges need 1-click Demo Personas; otherwise `false` |

---

## 3. Serverless Compatibility Built Into TRACE

- **No dropped background investigations:** On Vercel (`VERCEL=1`), report submission completes the Gemini visual extraction and 9-dimension matching pipeline before returning HTTP `201`, so serverless functions never freeze mid-investigation.
- **Resilient progress updates:** `GET /api/investigations/:id/stream` includes a cross-instance DB polling interval and exits cleanly once terminal on serverless; [InvestigationCentrePage.tsx](../client/src/pages/InvestigationCentrePage.tsx) pairs SSE with adaptive polling while active.
- **Large photo optimization:** [imageUpload.ts](../client/src/utils/imageUpload.ts) downscales >3.5 MB photos in-browser before upload so standard mobile photos stay under Vercel's 4.5 MB request body limit.
- **Linux `sharp` binaries:** [vercel.json](../vercel.json) includes `node_modules/@img/**`, `server/dist/**`, and `shared/dist/**` in `api/index.ts`.

---

## 4. Deploy & Verify

1. Ensure Supabase migrations `001_initial_schema.sql`, `002_fix_replace_all_safeupdate.sql`, and `003_storage_provider_supabase.sql` are applied, and `npm run migrate:supabase -w server` has migrated your data.
2. Push changes to `main` (Vercel auto-deploys) or run `vercel --prod`.
3. Verify health at `https://YOUR_VERCEL_DOMAIN/api/health`:
   - `"status": "ok"`
   - `"aiMode": "live_gemini"`
   - `"persistenceMode": "supabase"`
   - `"storageMode": "supabase"`
4. Open `https://YOUR_VERCEL_DOMAIN/`, test SPA reload on `/dashboard`, submit a report with a photo, complete ownership verification, and verify recovery handover.
