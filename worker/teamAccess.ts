import type { Env } from './types';
import type { Membership } from '../src/eventData/types';
import { can } from '../src/eventData/roles';
import { authenticate, countAttempt } from './auth';
import { getEntity, handleDbHttp, listMembershipsForUser } from './db';

/**
 * What teams may write about themselves.
 *
 * Staff permissions are checked in worker/index.ts. Registering a team, replying
 * to a reviewer and handing in a checkpoint are done by people with no staff
 * role, so they are handled here: the request may only touch the caller's own
 * team, and every field that belongs to a reviewer is kept from the stored row.
 * Returns null when the normal staff rules should decide instead.
 */

type Row = Record<string, unknown>;
const MAX_BYTES = 4 * 1024 * 1024;
const HOUR = 60 * 60 * 1000;

const json = (body: unknown, status: number) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const rows = (v: unknown): Row[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Row[]) : []);

/** The team may add messages to a reviewer's request; it may not open, close or rewrite one. */
function withTeamReplies(stored: unknown, incoming: unknown, userId: string): Row[] {
  const sent = new Map(rows(incoming).map((c) => [c.id, c]));
  return rows(stored).map((request) => {
    const known = new Set(rows(request.messages).map((m) => m.id));
    const added = rows(sent.get(request.id)?.messages)
      .filter((m) => typeof m.id === 'string' && !known.has(m.id) && typeof m.body === 'string')
      .map((m) => ({ id: m.id, author: 'team', authorUserId: userId, authorName: m.authorName, body: String(m.body).slice(0, 5000), at: new Date().toISOString() }));
    return { ...request, messages: [...rows(request.messages), ...added] };
  });
}

export async function handleTeamWrite(req: Request, env: Env, url: URL, entity: string): Promise<Response | null> {
  if (req.method !== 'POST' || (entity !== 'submissions' && entity !== 'checkpointSubmissions')) return null;
  const principal = await authenticate(env, req);
  const memberships = principal ? ((await listMembershipsForUser(env, principal.userId)) as unknown as Membership[]) : [];
  const eventId = url.searchParams.get('event') ?? 'irec-2026';
  if (can(memberships, eventId, entity === 'submissions' ? 'submission.review' : 'checkpoint.signoff')) return null;

  const text = await req.clone().text();
  if (text.length > MAX_BYTES) return json({ ok: false, error: 'This entry is too large to save.' }, 413);
  let input: Row;
  try { input = JSON.parse(text) as Row; } catch { return json({ ok: false, error: 'Invalid JSON' }, 400); }
  if (typeof input?.id !== 'string' || !input.id) return json({ ok: false, error: 'An id is required' }, 400);
  if (input.eventId != null && input.eventId !== eventId) return json({ ok: false, error: 'Event mismatch' }, 403);

  const stored = await getEntity(env, entity, input.id);
  const ownsTeam = (teamId: unknown) => typeof teamId === 'string' && can(memberships, eventId, 'team.editOwn', { teamId });
  let row: Row;

  if (entity === 'submissions') {
    if (stored) {
      const mine = principal && stored.eventId === eventId && (stored.submittedByUserId === principal.userId || ownsTeam(stored.targetTeamId));
      if (!mine) return json({ ok: false, error: 'Only the team that sent this entry can change it.' }, principal ? 403 : 401);
      row = { ...stored, fields: input.fields ?? stored.fields, changeRequests: withTeamReplies(stored.changeRequests, input.changeRequests, principal.userId) };
    } else {
      // Registration is open to everyone; staff review each entry before it is used.
      if (!input.fields || typeof input.fields !== 'object') return json({ ok: false, error: 'The team details are missing.' }, 400);
      if (!(await getEntity(env, 'events', eventId))) return json({ ok: false, error: 'That event does not exist.' }, 404);
      const who = principal?.userId ?? req.headers.get('cf-connecting-ip') ?? 'unknown';
      if (await countAttempt(env, `submission:${who}`, 30, HOUR)) return json({ ok: false, error: 'Too many entries have been sent. Please try again later.' }, 429);
      row = {
        id: input.id, eventId, status: 'pending', submittedAt: new Date().toISOString(), submittedByUserId: principal?.userId,
        targetTeamId: typeof input.targetTeamId === 'string' ? input.targetTeamId : undefined, fields: input.fields, media: rows(input.media), ork: input.ork,
      };
    }
  } else {
    const teamId = stored ? stored.teamId : input.teamId;
    if (!ownsTeam(teamId) || (stored && stored.eventId !== eventId)) return json({ ok: false, error: 'Only the team captain can hand in this checkpoint.' }, principal ? 403 : 401);
    if (input.status !== 'draft' && input.status !== 'submitted') return json({ ok: false, error: 'A checkpoint can only be saved as a draft or submitted.' }, 400);
    const { id, checkpointId, checkpointKey, status, values, ork, submittedAt, deadline, onTime, namingOk, penalties, createdAt, updatedAt } = input;
    const { reviewedBy, reviewedAt, reviewNote, scoreSheetId, scoreValue } = stored ?? {};
    row = { id, eventId, teamId, checkpointId: stored?.checkpointId ?? checkpointId, checkpointKey: stored?.checkpointKey ?? checkpointKey, status, values, ork, submittedAt, deadline, onTime, namingOk, penalties, createdAt, updatedAt, reviewedBy, reviewedAt, reviewNote, scoreSheetId, scoreValue };
  }
  return handleDbHttp(new Request(req.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(row) }), env, url);
}
