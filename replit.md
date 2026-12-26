# SELAH

SELAH is an English-Arabic workspace for call-center supervisors to monitor quality, review recordings, manage guidance documents, and export reports.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (needs `PORT`; 8080 on Replit)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string; `ASR_ENGINE` — `whisper` or `jais`
- Speech-to-text setup and settings: `asr-server/README.md`

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- Frontend: React, TypeScript, Vite, Tailwind CSS
- Charts: Recharts; icons: Lucide React
- API server (Express) and Postgres (Drizzle) store accounts, recordings, transcripts, emotions and reports.
- Python service (`ml-service`) for voice analysis and PDF; Qwen3 and speech models in `asr-server`. See `README.md`.

## Where things live

- `artifacts/call-center-qa/src/App.tsx` — routes, sign-in gate, sample pages
- `artifacts/call-center-qa/src/pages` — sign-in, call analysis, supervisor and employee pages
- `artifacts/api-server/src/lib/worker.ts` — the stages a recording goes through
- `artifacts/api-server/src/lib/insights.ts` — how words and voice are combined
- `artifacts/call-center-qa/src/index.css` — shared dashboard styling, colors, and RTL behavior
- `artifacts/call-center-qa` — runnable web app
- `streamlit_app.py`, `selah_streamlit` — the same app in Streamlit; it starts the API server with a built-in database (`embedded:` in `lib/db`)

## Architecture decisions

- Dashboard, Calls, Reports and Agents show labelled sample data until the first real call is analysed. QA & Coaching and Knowledge Base still use sample data.
- Words decide an emotion; the voice only changes its confidence. Unknown speakers stay unknown until a person decides.
- Every route except health and sign-in needs a session; employees reach only their own calls.

## Product

Six core views: supervisor overview, audio upload, call logs, call detail and QA review, knowledge-base management, and report export. English and Arabic modes are included.

## User preferences

- Match the supplied six-screen reference closely; do not modernize, simplify, or replace its visual style.

## Gotchas

_Populate as you build — sharp edges, "always run X before Y" rules._

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
