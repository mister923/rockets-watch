# Deploying to Cloudflare

The whole tool runs as **one Cloudflare Worker** that serves the built SPA *and*
the backend (API + WebSocket cue relay), backed by **D1** (event database plus
uploaded `.ork` files + images), and a **Durable Object** (the cue-relay
WebSocket fan-out).

```
                ┌──────────────────────── Worker (worker/index.ts) ───────────────────────┐
  browser ────► │  /                 → static assets (built SPA, ./dist)                   │
  OBS / deck    │  /controller …     → SPA fallback (index.html)                           │
                │  /cues  (WS)        → CueRelay Durable Object (broadcast fan-out)         │
                │  /api/cue           → DO inject + broadcast                               │
                │  /api/db/*          → D1 (event database, REST)                           │
                │  /api/state|catalog → D1 / DO cache                                       │
                │  /api/weather/*     → fetch proxy (edge-cached)                           │
                │  /api/files[/*]     → D1 file chunks (raw .ork + images)                   │
                └──────────────────────────────────────────────────────────────────────────┘
```

Because everything is one origin, the app's relative URLs (`/api/...`, `/cues`)
work with no client changes.

## Files

- `wrangler.jsonc` — bindings (ASSETS, DB, RELAY) + DO migration.
- `worker/` — `index.ts` (router), `CueRelay.ts` (DO WS relay), `db.ts` (D1),
  `weather.ts`, `files.ts` (D1 file chunks), `types.ts` (Env).
- `migrations/0001_init.sql` — D1 schema (mirrors the local SQLite store).

## One-time setup

```bash
npm install
npx wrangler login

# 1. Create D1 + paste the returned database_id into wrangler.jsonc → d1_databases[0].database_id
npx wrangler d1 create rocket-broadcast

# 2. Apply the D1 schema (remote + local)
npm run cf:migrate            # remote
npm run cf:migrate:local      # local (for wrangler dev)
```

## Develop locally (Workers runtime)

```bash
npm run cf:dev      # builds the SPA then `wrangler dev` (local D1/DO)
# seed the local D1 with the IREC roster:
node scripts/cf-seed.mjs http://localhost:8787
```

(`npm run dev` still runs the plain Node/Vite relay for normal local work — the
Worker path is only needed to exercise the Cloudflare runtime.)

## Deploy

```bash
npm run cf:typecheck     # type-check the Worker
npm run cf:deploy        # build SPA + wrangler deploy
# seed production D1 with the roster (one time):
node scripts/cf-seed.mjs https://rocket-broadcast.<account>.workers.dev
```

OBS Browser Source → `https://<your-worker-domain>/overlay`. Controller →
`/controller`. Companion HTTP module → `https://<your-worker-domain>/api/cue`.

## Notes / follow-ups

- **Parity:** the dev Node relay implements the same `/api/db`, `/api/files`,
  `/api/weather`, `/api/cue`, `/cues` contract (SQLite + local fs), so the client
  code is identical in dev and prod.
- **Images:** team/rocket images currently inline as data URLs inside the event
  state. The `/api/files` endpoint can keep a durable D1 copy of uploaded files,
  but the portal/media pipeline still stores approved images inline for now.
- **DO storage:** `CueRelay` is registered as a SQLite-backed Durable Object
  (`new_sqlite_classes`) and uses hibernatable WebSockets, so idle relays cost
  nothing.
- **Secrets:** weather APIs are key-less. The optional integrations use
  `wrangler secret put`:
  - `RESEND_API_KEY` — team approval emails (`/api/email`). Without it, email is skipped.
  - `OPENAI_KEY` — the field-voice pipeline (`/api/voice-commands`): `gpt-4o-mini-transcribe`
    for STT + `gpt-4.1-mini` for structured parsing. Without it, the pipeline falls back to
    the deterministic regex parser (no audio transcription). Optional overrides:
    `OPENAI_TRANSCRIBE_MODEL`, `OPENAI_PARSE_MODEL`.
  - Apply the voice-commands D1 migration: `wrangler d1 migrations apply` (includes
    `0002_voice_commands.sql`).
  In local dev these are read from `.env` by the Node relay.
