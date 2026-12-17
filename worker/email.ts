/// <reference types="@cloudflare/workers-types" />
import type { Env } from './types';
import { requirePermission } from './auth';
import { DEFAULT_EVENT_ID } from './db';

type EmailPayload = { to?: string[] | string; subject?: string; html?: string; text?: string };
type TeamEmailMember = { email?: unknown };
type TeamEmailTarget = {
  id?: unknown;
  teamNumber?: unknown;
  teamName?: unknown;
  validationCode?: unknown;
  contact?: { email?: unknown };
  members?: TeamEmailMember[];
};

const FROM_DEFAULT = 'ROCKETS.watch <onboarding@resend.dev>';

function corsHeaders(methods = 'GET, POST, OPTIONS'): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': methods,
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Content-Type': 'application/json',
  };
}

function json(body: unknown, status = 200, methods?: string): Response {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders(methods) });
}

function normalizeEmailList(input: unknown): string[] {
  const raw = Array.isArray(input) ? input : [input];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const email = String(item ?? '').trim();
    if (!email || seen.has(email.toLowerCase())) continue;
    seen.add(email.toLowerCase());
    out.push(email);
  }
  return out;
}

function teamEmails(team: TeamEmailTarget): string[] {
  const members = Array.isArray(team.members) ? team.members : [];
  return normalizeEmailList([team.contact?.email, ...members.map((m) => m.email)]);
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

type ResendResult = { ok: boolean; status: number; data: { id?: string } & Record<string, unknown> };

async function sendResend(env: Env, payload: Required<Pick<EmailPayload, 'to' | 'subject'>> & Pick<EmailPayload, 'html' | 'text'>): Promise<ResendResult> {
  if (!env.RESEND_API_KEY) return { ok: false, status: 500, data: { error: 'RESEND_API_KEY not set' } };
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.EMAIL_FROM || FROM_DEFAULT, ...payload }),
  });
  const data = (await r.json().catch(() => ({}))) as { id?: string };
  return { ok: r.ok, status: r.ok ? 200 : 502, data };
}

async function loadTeam(env: Env, body: Record<string, unknown>): Promise<TeamEmailTarget | null> {
  if (body.team && typeof body.team === 'object' && !Array.isArray(body.team)) return body.team as TeamEmailTarget;

  const teamId = String(body.teamId ?? '').trim();
  if (teamId) {
    const row = await env.DB.prepare('SELECT doc FROM teams WHERE id=?').bind(teamId).first<{ doc: string }>();
    return row ? (JSON.parse(row.doc) as TeamEmailTarget) : null;
  }

  const teamNumber = String(body.teamNumber ?? '').trim().replace(/^#/, '');
  if (teamNumber) {
    const row = await env.DB.prepare('SELECT doc FROM teams WHERE teamNumber=?').bind(teamNumber).first<{ doc: string }>();
    return row ? (JSON.parse(row.doc) as TeamEmailTarget) : null;
  }

  return null;
}

function buildTeamCodeEmail(team: TeamEmailTarget, portalUrl: string): EmailPayload {
  const teamName = String(team.teamName || 'Your team');
  const teamNumber = String(team.teamNumber || '').replace(/^#/, '');
  const code = String(team.validationCode || '');
  const safeTeamName = escapeHtml(teamName);
  const safeTeamNumber = escapeHtml(teamNumber);
  const safeCode = escapeHtml(code);
  const safePortal = escapeHtml(portalUrl);

  return {
    subject: `${teamName} approved for the ROCKETS.watch broadcast - team code ${code}`,
    html: `
  <div style="font-family:system-ui,Arial,sans-serif;max-width:560px;margin:auto;color:#0a0e16">
    <h1 style="font-size:22px">You're on the broadcast, ${safeTeamName}!</h1>
    <p>Your submission has been approved. You now have a <b>team validation code</b>. Keep it safe and share it only with your team:</p>
    <p style="font-size:30px;font-weight:800;letter-spacing:1px;background:#0e1726;color:#7fd0ff;padding:14px 18px;border-radius:10px;text-align:center">${safeCode}</p>
    <h3>Keep your broadcast info live</h3>
    <p>Go to <a href="${safePortal}">${safePortal}</a>, choose <b>Manage your team</b>, and enter your team number (<b>#${safeTeamNumber}</b>) and the code above.</p>
    <ul>
      <li><b>Team status</b> - queue position, on-deck, at-pad, launched, recovered.</li>
      <li><b>Pad assignment</b> - the pad you're assigned to.</li>
      <li><b>Profile</b> - team and rocket details, fun fact, photos.</li>
    </ul>
    <p>Whatever you set is what announcers and the on-screen graphics show.</p>
    <p style="color:#6b7b96;font-size:13px">If you didn't expect this, you can ignore it. - ROCKETS.watch</p>
  </div>`,
    text: `${teamName} approved for the ROCKETS.watch broadcast.\nYour team code: ${code}\nManage your team at ${portalUrl} with team #${teamNumber} and the code above.\nYou can update launch status, pad assignment, and profile/photos anytime.`,
  };
}

async function handleTeamCodeResend(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const team = await loadTeam(env, body);
  if (!team) return json({ ok: false, error: 'team not found' }, 404);

  const recipients = normalizeEmailList(body.to ?? teamEmails(team));
  if (!recipients.length) return json({ ok: false, error: 'no member/contact emails on file', recipients: 0 }, 400);
  if (!team.validationCode) return json({ ok: false, error: 'team has no validation code', recipients: 0 }, 400);

  const url = new URL(req.url);
  const portalUrl = String(body.portalUrl || `${url.origin}/team-portal`);
  const email = buildTeamCodeEmail(team, portalUrl);
  const result = await sendResend(env, { to: recipients, subject: email.subject!, html: email.html, text: email.text });

  return json(
    {
      ok: result.ok,
      id: result.data?.id,
      recipients: recipients.length,
      teamId: team.id,
      error: result.ok ? undefined : result.data,
    },
    result.status,
  );
}

/** /api/email routes use Resend server-side so the API key never reaches clients. */
export async function handleEmail(req: Request, env: Env, url = new URL(req.url)): Promise<Response> {
  const cors = corsHeaders();
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }
  // This sends mail from our own address, so only staff who deal with teams may use it.
  const access = await requirePermission(env, req, url.searchParams.get('event') ?? DEFAULT_EVENT_ID, ['team.approve', 'event.manage']);
  if ('response' in access) return access.response;
  if (req.method === 'GET' && (url.pathname === '/api/email/diagnostic' || url.pathname === '/api/email/diagnostics')) {
    return json({
      ok: true,
      resendApiKeyConfigured: !!env.RESEND_API_KEY,
      from: env.EMAIL_FROM || FROM_DEFAULT,
      routes: ['/api/email', '/api/email/team-code/resend', '/api/email/resend-team-code'],
    });
  }
  if (url.pathname === '/api/email/team-code/resend' || url.pathname === '/api/email/resend-team-code') {
    return handleTeamCodeResend(req, env);
  }
  if (url.pathname !== '/api/email') return json({ ok: false, error: 'not found' }, 404);
  if (req.method !== 'POST') return new Response('{"ok":false}', { status: 405, headers: cors });

  const payload = (await req.json().catch(() => ({}))) as EmailPayload;
  const to = normalizeEmailList(payload.to);
  if (!to.length || !payload.subject) return new Response('{"ok":false,"error":"to + subject required"}', { status: 400, headers: cors });

  const result = await sendResend(env, { to, subject: payload.subject, html: payload.html, text: payload.text });
  return new Response(JSON.stringify({ ok: result.ok, id: result.data?.id, error: result.ok ? undefined : result.data }), { status: result.status, headers: cors });
}
