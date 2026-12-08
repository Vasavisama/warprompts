# TRACE — The Intelligent Lost & Found Detective

> **Tagline:** *Every lost item leaves a trace. Let AI find it.*

TRACE is a multi-agent Lost & Found investigation platform built for the **PromptWars × NIAT Agentic AI Hackathon (PS 01)**.

## Architecture

- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, Lucide Icons (`client/`)
- **Backend:** Node.js 22, Express, TypeScript, Zod validation, `sharp` EXIF-stripping & resizing (`server/`)
- **Shared Contracts:** Unified domain types, 9-dimension weights, and Zod schemas (`shared/`)
- **Multi-Agent Orchestration (`server/src/agents/`):**
  - **Central Investigation Orchestrator:** Coordinates asynchronous execution, retries, SHA-256 visual caching, and live SSE telemetry.
  - **Agent A (`VisualIntelligenceAgent`):** Multimodal item analysis via Google Gemini (`@google/genai`), with explicit deterministic `sharp` pixel-statistics fallback when `GEMINI_API_KEY` is unconfigured.
  - **Agent B (`DetectiveMatchingAgent`):** Gemini-independent 9-dimension weighted scoring engine distinguishing `confirmed_fact` vs `ai_inference`, highlighting conflicts and missing information.
  - **Agent C (`OwnershipVerificationAgent`):** Claimant-initiated challenge generation & evaluation against server-only private clues (`pending` | `passed` | `failed` | `manual_review`).
  - **Agent D (`NotificationAgent`):** Sanitized, deduplicated alerts (`dedupeKey`).
  - **Agent E (`RecoveryCoordinatorAgent`):** Enforces verification gate and dual-party 6-character code handover confirmation before marking items `recovered`.

## Quick Start (Local Development)

```bash
npm install
npm run dev
```

- Web UI: `http://localhost:5173`
- API Server: `http://localhost:8080`

## Production Build & Tests

```bash
npm run typecheck
npm run build
npm test
```

## Deployment

- **Vercel Fullstack (Frontend + Serverless Express API, Supabase + Gemini):** See [docs/VERCEL_DEPLOYMENT.md](docs/VERCEL_DEPLOYMENT.md) and `vercel.json`.
- **Google Cloud Run Single Container (Supabase PostgreSQL + Supabase Storage + Gemini):** See [docs/CLOUD_RUN_DEPLOYMENT.md](docs/CLOUD_RUN_DEPLOYMENT.md) and `.env.example`.
- **Google Cloud Firestore + Cloud Storage alternative:** See [docs/GCP_SETUP.md](docs/GCP_SETUP.md).
