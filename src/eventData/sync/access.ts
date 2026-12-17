/**
 * Who may read and change what, for the Worker and the Node dev server alike.
 * Erasable TypeScript only (Node imports it directly).
 */
import type { Membership, Role } from '../types';
import { authorizeDbWrite, can, membershipsForEvent } from '../roles.ts';
import { COLLECTIONS, deepEqual, isObject, type Op, type Row } from './ops.ts';

// ---- writing ---------------------------------------------------------------

export interface Writer { memberships: Membership[]; userId?: string }

const LABELS: Record<string, string> = {
  teams: 'team details', rockets: 'rocket details', pads: 'pads', assignments: 'the launch queue', flights: 'flight results',
  media: 'media', submissions: 'submissions', audit: 'the activity log', fees: 'fees', payments: 'payments', checkpoints: 'checkpoints',
  checkpointSubmissions: 'checkpoint results', rubrics: 'rubrics', scoreSheets: 'score sheets', judgeAssignments: 'judge assignments',
  ledgerEntries: 'bonus and penalty points', teamScores: 'team scores', sessions: 'sessions', sessionSlots: 'session times', awards: 'awards',
  opsPipelines: 'the launch steps', meta: 'the event details', range: 'the range status', lowerThirds: 'lower thirds', salvoPlan: 'the salvo plan',
};

function isNoteAddition(op: Op, row: Row | undefined): boolean {
  if (op.e !== 'teams' || !row || op.p.length !== 2 || op.p[0] !== 'notes' || typeof op.p[1] === 'string' || !isObject(op.v)) return false;
  const id = op.p[1].id;
  const notes = Array.isArray(row.notes) ? row.notes : [];
  return op.v.id === id && typeof op.v.text === 'string' && !!op.v.text.trim() && op.v.text.length <= 5000
    && !notes.some((n) => isObject(n) && n.id === id);
}

/** A note carries its author's name and role, and an RSO note is flagged on every board, so neither may be borrowed. */
function isOwnNote(op: Op, writer: Writer, eventId: string): boolean {
  const note = op.v as Row;
  if (note.authorUserId !== undefined && note.authorUserId !== writer.userId) return false;
  return note.authorRole === undefined
    || membershipsForEvent(writer.memberships, eventId).some((m) => (!m.status || m.status === 'active') && m.role === (note.authorRole as Role));
}

/**
 * What a captain may change about their own team. Division, motor, staging and
 * altitude are left out: they come from PR3 and decide the team's category and
 * route, so only staff change them.
 */
const OWN_TEAM_FIELDS = new Set(['teamName', 'universityName', 'city', 'state', 'country', 'funFact', 'bio', 'primaryColor', 'secondaryColor', 'accentColor', 'videoSubmissionUrl', 'liveVideoUrl', 'updatedAt']);
const OWN_ROCKET_FIELDS = new Set(['rocketName', 'recoverySystem', 'avionics', 'payload', 'updatedAt']);
const OWN_PHOTO_TYPES = ['team_photo', 'rocket_photo', 'logo', 'other'];
const LINK_FIELDS = ['videoSubmissionUrl', 'liveVideoUrl'];

function isOwnTeamEdit(op: Op, row: Row | undefined, mine: (teamId: unknown) => boolean, rowOf: (e: string, id: string) => Row | undefined): boolean {
  const key = String(op.p[0]);
  if (op.e === 'teams' || op.e === 'rockets') {
    if (!row || op.p.length !== 1 || !mine(op.e === 'teams' ? row.id : row.teamId)) return false;
    if (!(op.e === 'teams' ? OWN_TEAM_FIELDS : OWN_ROCKET_FIELDS).has(key)) return false;
    if (op.v === undefined) return key !== 'teamName';
    if (typeof op.v !== 'string' || op.v.length > 5000 || (key === 'teamName' && !op.v.trim())) return false;
    return !LINK_FIELDS.includes(key) || /^https?:\/\//i.test(op.v);
  }
  if (op.e === 'media') {
    const v = op.v as Row;
    if (row || op.p.length !== 0 || !isObject(v) || !OWN_PHOTO_TYPES.includes(String(v.type))) return false;
    if (typeof v.url !== 'string' || !/^(https?:\/\/[^/]+)?\/api\/files\/[\w./%-]+$/.test(v.url)) return false;
    // A best-photo entry is judged, not broadcast.
    if (v.type === 'other' && v.approvedForBroadcast) return false;
    return v.ownerType === 'team' ? mine(v.ownerId) : v.ownerType === 'rocket' && mine(rowOf('rockets', String(v.ownerId))?.teamId);
  }
  if (op.e === 'teamScores') {
    if (!row || !mine(row.teamId) || key !== 'inquiry') return false;
    const text = (k: string, v: unknown) => (k === 'status' ? v === 'open' : ['openedAt', 'teamMessage'].includes(k) && typeof v === 'string' && v.length <= 5000);
    if (op.p.length === 2) return text(String(op.p[1]), op.v);
    return op.p.length === 1 && row.inquiry === undefined && isObject(op.v) && Object.entries(op.v).every(([k, v]) => text(k, v));
  }
  return false;
}

/**
 * Null when this person may make every one of these changes, else the reason.
 * `rowOf` gives a row as it stands before the batch.
 */
export function authorizeOps(writer: Writer, eventId: string, ops: Op[], rowOf: (e: string, id: string) => Row | undefined): string | null {
  const { memberships } = writer;
  const may = (perm: Parameters<typeof can>[2]) => can(memberships, eventId, perm);
  const denied = (what: string) => `Your role cannot change ${LABELS[what] ?? what}`;
  const manager = may('event.manage');
  for (const op of ops) {
    if (op.e === 'audit') {
      const existing = rowOf('audit', op.id);
      const addition = op.p.length === 0 && isObject(op.v) && (!existing || deepEqual({ ...existing, eventId }, { ...op.v, eventId }));
      if (!addition) return 'The activity log can only be added to';
      if (!may('read')) return denied('audit');
      continue;
    }
    if (manager) continue;
    if (op.e === 'event') {
      const key = String(op.p[0]);
      const allowed = key === 'salvoPlan' ? may('queue.write') || may('pad.write')
        : key === 'range' ? may('flight.write')
        : key === 'lowerThirds' ? may('lowerThirds.write')
        : false;
      if (!allowed) return denied(key);
      continue;
    }
    if (authorizeDbWrite(memberships, eventId, op.e)) continue;
    const row = rowOf(op.e, op.id);
    if (op.e === 'assignments' && row && op.p.length === 1 && may('graphics.control')
      && (op.p[0] === 'liveVideoStatus' || (op.p[0] === 'updatedAt' && typeof op.v === 'string'))) continue;
    if (op.e === 'teams' && scopeFor(memberships, eventId).kind === 'staff') {
      if (isNoteAddition(op, row)) {
        if (isOwnNote(op, writer, eventId)) continue;
        return 'A note must be posted under your own name and role';
      }
      const addsNote = ops.some((other) => other.id === op.id && isNoteAddition(other, row));
      if (op.p.length === 1 && op.p[0] === 'updatedAt' && typeof op.v === 'string' && addsNote) continue;
      if (op.p[0] === 'notes') return 'Your role can add notes, but not edit or remove them';
    }
    if (isOwnTeamEdit(op, row, (teamId) => typeof teamId === 'string' && can(memberships, eventId, 'team.editOwn', { teamId }), rowOf)) continue;
    return denied(op.e);
  }
  return null;
}

// ---- reading ---------------------------------------------------------------

/** staff see everything; a team sees the public view plus its own rows; everyone else sees the public view. */
export type Scope = { kind: 'staff' } | { kind: 'team'; teamIds: string[] } | { kind: 'public' };

const TEAM_ROLES = ['teamCaptain', 'teamMember'];

export function scopeFor(memberships: Membership[], eventId: string): Scope {
  const active = membershipsForEvent(memberships, eventId).filter((m) => !m.status || m.status === 'active');
  if (can(active.filter((m) => !TEAM_ROLES.includes(m.role)), eventId, 'read')) return { kind: 'staff' };
  const teamIds = active.filter((m) => TEAM_ROLES.includes(m.role) && m.teamId).map((m) => String(m.teamId));
  return teamIds.length > 0 ? { kind: 'team', teamIds } : { kind: 'public' };
}

/** A short name for a scope, so a client can tell when what it may see has changed. */
export function scopeKey(scope: Scope): string {
  return scope.kind === 'team' ? `team:${[...scope.teamIds].sort().join(',')}` : scope.kind;
}

const fields = (list: string) => new Set(list.split(' '));
/** Public fields per collection. Anything not named here is private, so a new field is private until somebody lists it. */
const PUBLIC_FIELDS: Record<string, Set<string>> = {
  teams: fields('id eventId teamNumber teamName universityName city state country division category primaryColor secondaryColor accentColor teamPhotoId rocketPhotoId logoId funFact bio members social pronunciation active approvedForBroadcast createdAt updatedAt'),
  assignments: fields('id eventId teamId rocketId padId status queuePosition scheduledTime liveVideoStatus updatedAt'),
  flights: fields('id eventId teamId rocketId padId launchTime status expectedAltitude expectedAltitudeFt actualAltitude actualAltitudeFt officialAltitude officialAltitudeFt recoveryStatus score scoreValue videoReplayUrl createdAt updatedAt'),
  media: fields('id eventId ownerType ownerId type url thumbnailUrl mimeType approvedForBroadcast uploadedAt crop'),
  awards: fields('id eventId kind name categoryId place winnerTeamId runnerUpTeamIds order status createdAt updatedAt'),
};
/** Rockets are mostly published specifications, so the private fields are the ones listed. */
const PRIVATE_ROCKET_FIELDS = fields('notes radios orkFileKey orkFileUrl orkFileName flightProfileUrl');
/** Shown to everyone as stored: pads, and the competition's published rules. */
const OPEN = new Set(['pads', 'fees', 'checkpoints', 'rubrics', 'opsPipelines']);
const PUBLIC_EVENT_KEYS = ['meta', 'range', 'lowerThirds'];

/** Whether anything in this collection is ever public. */
export const hasPublicRows = (e: string): boolean => OPEN.has(e) || e === 'rockets' || e in PUBLIC_FIELDS;

function isPublicField(e: string, key: string): boolean {
  if (OPEN.has(e)) return true;
  return e === 'rockets' ? !PRIVATE_ROCKET_FIELDS.has(key) : !!PUBLIC_FIELDS[e]?.has(key);
}

function isOwn(e: string, row: Row, teamIds: string[]): boolean {
  const owner = e === 'teams' ? row.id : e === 'submissions' ? row.targetTeamId : e === 'media' && row.ownerType === 'team' ? row.ownerId : row.teamId;
  return teamIds.includes(String(owner));
}

/** A row as this reader may see it, or null when they may not see it at all. */
export function viewRow(e: string, row: Row, scope: Scope): Row | null {
  if (scope.kind === 'staff' || OPEN.has(e)) return row;
  if (scope.kind === 'team' && isOwn(e, row, scope.teamIds)) {
    if (e === 'scoreSheets') {
      if (row.status !== 'submitted') return null;
      const { privateNotes: _private, ...shared } = row;
      return { ...shared, redacted: true };
    }
    if (e === 'teamScores' && !row.published) {
      const { computed: _computed, ...shared } = row;
      return { ...shared, redacted: true };
    }
    return row;
  }
  if (!hasPublicRows(e)) return null;
  if (e === 'media' && (!row.approvedForBroadcast || row.type === 'rep_selfie')) return null;
  if (e === 'awards' && row.status !== 'final') return null;
  const out: Row = {};
  for (const key of Object.keys(row)) if (isPublicField(e, key)) out[key] = row[key];
  if (e === 'teams' && 'members' in out) {
    if (row.approvedForBroadcast && Array.isArray(row.members)) {
      out.members = (row.members as Row[]).map(({ name, role }) => (role === undefined ? { name } : { name, role }));
    } else delete out.members;
  }
  // Marks the copy, so that a script which saves it back is refused instead of erasing what was withheld.
  out.redacted = true;
  return out;
}

/** The whole state as this reader may see it. */
export function viewState(state: Row, scope: Scope): Row {
  const out: Row = { ...state, scope: scopeKey(scope) };
  if (scope.kind === 'staff') return out;
  for (const e of COLLECTIONS) {
    out[e] = ((state[e] as Row[] | undefined) ?? []).map((row) => viewRow(e, row, scope)).filter((row) => row !== null);
  }
  delete out.salvoPlan;
  out.redacted = true;
  return out;
}

/** The event registry row: everyone needs the name and dates, only staff the rest. */
export function viewEvent(row: Row, scope: Scope): Row {
  if (scope.kind === 'staff') return row;
  const { salvoPlan: _plan, config: _config, ...open } = row;
  return open;
}

/** A change as it is logged: an op, or a reference to a row that is read when somebody asks. */
export type LoggedOp = Op | { e: string; id: string; ref: 1 };
export const isRef = (op: LoggedOp): op is { e: string; id: string; ref: 1 } => 'ref' in op;

/** More rows than this and a client is better off downloading the state again. */
const MAX_LOADED_ROWS = 400;

/** The rows viewOps may ask for, so a caller can fetch them together. Null when there are too many. */
export function rowsToLoad(ops: LoggedOp[], scope: Scope): Map<string, Set<string>> | null {
  const out = new Map<string, Set<string>>();
  let count = 0;
  for (const op of ops) {
    if (op.e === 'event' || (scope.kind === 'staff' && !isRef(op)) || (scope.kind === 'public' && !hasPublicRows(op.e))) continue;
    const ids = out.get(op.e) ?? new Set<string>();
    if (!ids.has(op.id)) count++;
    ids.add(op.id);
    out.set(op.e, ids);
  }
  return count > MAX_LOADED_ROWS ? null : out;
}

/** Fields whose visibility depends on more than their name. Their row is sent whole, redacted. */
const CONDITIONAL = new Set(['members', 'approvedForBroadcast', 'status', 'type', 'ownerId', 'ownerType']);

/**
 * Logged changes as this reader may see them. References, and any row whose
 * visibility cannot be decided from the op alone, become the row's current
 * contents, which converges: later ops on it are already included.
 */
export async function viewOps(ops: LoggedOp[], scope: Scope, loadRow: (e: string, id: string) => Promise<Row | undefined> | Row | undefined): Promise<Op[]> {
  const staff = scope.kind === 'staff';
  const key = (op: LoggedOp) => `${op.e}/${op.id}`;
  const byRow = new Map<string, LoggedOp[]>();
  for (const op of ops) {
    const list = byRow.get(key(op));
    if (list) list.push(op); else byRow.set(key(op), [op]);
  }
  const whole = new Set<string>();
  for (const [k, list] of byRow) {
    const { e } = list[0];
    if (list.some(isRef)) { if (staff || e === 'event' || scope.kind === 'team' || hasPublicRows(e)) whole.add(k); continue; }
    if (staff || e === 'event') continue;
    const touchesPublic = (list as Op[]).some((op) => op.p.length === 0 || isPublicField(e, String(op.p[0])));
    if (scope.kind === 'team') { if (!OPEN.has(e)) whole.add(k); continue; }
    if (!hasPublicRows(e) || !touchesPublic) continue;
    if (!OPEN.has(e) && (list as Op[]).some((op) => op.v !== undefined && (op.p.length === 0 || ((e === 'teams' || e === 'media' || e === 'awards') && CONDITIONAL.has(String(op.p[0])))))) whole.add(k);
    else if (e === 'media' || e === 'awards') whole.add(k);
  }
  const out: Op[] = [];
  const sent = new Set<string>();
  for (const op of ops) {
    const k = key(op);
    if (whole.has(k)) {
      if (sent.has(k)) continue;
      sent.add(k);
      const row = await loadRow(op.e, op.id);
      if (op.e === 'event') {
        if (row) for (const name of staff ? [...PUBLIC_EVENT_KEYS, 'salvoPlan'] : PUBLIC_EVENT_KEYS) out.push({ e: 'event', id: op.id, p: [name], ...(row[name] === undefined ? {} : { v: row[name] }) });
        continue;
      }
      const view = row ? viewRow(op.e, row, scope) : null;
      if (view) out.push({ e: op.e, id: op.id, p: [], v: view });
      else if (staff || hasPublicRows(op.e)) out.push({ e: op.e, id: op.id, p: [] });
    } else if (isRef(op)) continue;
    else if (staff) out.push(op);
    else if (op.e === 'event') { if (PUBLIC_EVENT_KEYS.includes(String(op.p[0]))) out.push(op); }
    else if (hasPublicRows(op.e) && (op.p.length === 0 || isPublicField(op.e, String(op.p[0])))) out.push(op);
  }
  return out;
}

/** The teams named by a scopeKey. */
export const teamsOfScope = (key?: string): string[] => (key?.startsWith('team:') ? key.slice(5).split(',') : []);

/**
 * Whether an op touches something a redacted copy does not hold, and so must not be computed from one.
 * A team holds its own rows in full; `row` is the row as this reader has it.
 */
export function touchesWithheld(op: Op, row?: Row, teamIds: string[] = []): boolean {
  if (row && op.p.length > 0 && isOwn(op.e, row, teamIds)) return false;
  if (op.e === 'event') return !PUBLIC_EVENT_KEYS.includes(String(op.p[0]));
  if (op.p.length === 0) return op.v === undefined ? false : !!(op.v as Row).redacted;
  if (op.e === 'teams' && op.p[0] === 'notes' && op.p.length > 1) return false; // one note, addressed by id
  return !isPublicField(op.e, String(op.p[0])) || (op.e === 'teams' && op.p[0] === 'members');
}
