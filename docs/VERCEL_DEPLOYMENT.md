# TRACE — Vercel Services Deployment Guide (Frontend + Backend Container)

TRACE deploys as **one unified Vercel Services container service (`app`)** defined in [vercel.json](../vercel.json) and built from [Dockerfile](../Dockerfile):

- **Service `app` (`root: "."`, `runtime: "container"`, `entrypoint: "Dockerfile"`):** Builds `@trace/shared`, `@trace/server`, and `@trace/client` (`client/dist`), runs `node server/dist/index.js` on Vercel-injected `$PORT` (`8080` default), serves the Vite SPA (`/*`) and Express `/api/*` routes on the same origin.
- **Public Rewrite:** `/(.*)` routes to `{ "service": "app" }`. No internal `bindings` are required because TRACE has no internal service-to-service HTTP calls.

---

## Required Vercel Environment Variables (Server-Side)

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
| `ALLOW_DEMO_RESET_IN_PROD` | `false` |
| `DEMO_MODE_ENABLED` | Set `true` only if hackathon judges need 1-click Demo Personas; otherwise `false` |

---

## Serverless Safeguards Built Into TRACE

- **Synchronous completion on `VERCEL=1`:** Report submission completes Gemini visual analysis + 9-dimension matching + notifications before returning HTTP `201`.
- **Resilient progress updates:** `GET /api/investigations/:id/stream` supports `X-Accel-Buffering: no`, DB polling, and clean terminal close; [InvestigationCentrePage.tsx](../client/src/pages/InvestigationCentrePage.tsx) adds active-status polling.
- **Large image optimization:** [imageUpload.ts](../client/src/utils/imageUpload.ts) downscales >3.5 MB photos in-browser so uploads stay under Vercel's 4.5 MB request limit.
