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
  /** From address for outbound email (defaults to Resend's shared sender). */
  EMAIL_FROM?: string;
  /** OpenAI key for the voice pipeline — `wrangler secret put OPENAI_KEY`. */
  OPENAI_KEY?: string;
  /** Optional model overrides for the voice pipeline. */
  OPENAI_TRANSCRIBE_MODEL?: string;
  OPENAI_PARSE_MODEL?: string;
}
