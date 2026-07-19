/// <reference types="@cloudflare/workers-types" />

/** Bindings configured in wrangler.jsonc. */
export interface Env {
  /** Built SPA (dist/) served via the static-assets binding. */
  ASSETS: Fetcher;
  /** Event database (D1) — the durable store. */
  DB: D1Database;
  /** Cue-relay WebSocket fan-out (one global instance). */
  RELAY: DurableObjectNamespace;
  /** Resend API key — `wrangler secret put RESEND_API_KEY`. */
  RESEND_API_KEY?: string;
  /** HMAC secret for signed auth tokens — `wrangler secret put AUTH_SECRET`. */
  AUTH_SECRET?: string;
  /** Stripe — `wrangler secret put STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET`. */
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  /** Clerk (Phase 11 go-live) — set to switch verifyToken from local HMAC to Clerk. */
  CLERK_SECRET_KEY?: string;
  CLERK_JWKS_URL?: string;
  /** Flip /api/* authz from log-only to enforced once clients attach tokens. */
  AUTHZ_ENFORCE?: string;
  /** From address for outbound email — team-code, auth codes, AND certificates
   *  (`/api/certificates/*`). Set to a verified Resend domain sender in prod
   *  (e.g. `IREC 2026 <certificates@rockets.watch>`); defaults to Resend's shared
   *  sender, which only delivers to the account owner's own address. */
  EMAIL_FROM?: string;
  /** OpenAI key for the voice pipeline — `wrangler secret put OPENAI_KEY`. */
  OPENAI_KEY?: string;
  /** Optional model overrides for the voice pipeline. */
  OPENAI_TRANSCRIBE_MODEL?: string;
  OPENAI_PARSE_MODEL?: string;
}
