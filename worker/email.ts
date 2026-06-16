/// <reference types="@cloudflare/workers-types" />
import type { Env } from './types';

/** POST /api/email { to:[], subject, html?, text? } → Resend (server-side key). */
export async function handleEmail(req: Request, env: Env): Promise<Response> {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' };
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' } });
  }
  if (req.method !== 'POST') return new Response('{"ok":false}', { status: 405, headers: cors });
  if (!env.RESEND_API_KEY) return new Response('{"ok":false,"error":"RESEND_API_KEY not set"}', { status: 500, headers: cors });

  const payload = (await req.json().catch(() => ({}))) as { to?: string[] | string; subject?: string; html?: string; text?: string };
  const to = (Array.isArray(payload.to) ? payload.to : [payload.to]).filter(Boolean) as string[];
  if (!to.length || !payload.subject) return new Response('{"ok":false,"error":"to + subject required"}', { status: 400, headers: cors });

  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_FROM || 'ROCKETS.watch <onboarding@resend.dev>', to, subject: payload.subject, html: payload.html, text: payload.text }),
  });
  const data = (await r.json().catch(() => ({}))) as { id?: string };
  return new Response(JSON.stringify({ ok: r.ok, id: data?.id, error: r.ok ? undefined : data }), { status: r.ok ? 200 : 502, headers: cors });
}
