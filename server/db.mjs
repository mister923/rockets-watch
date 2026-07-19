/**
 * SQLite persistence + REST API for the event database.
 *
 * One table per entity (teams, rockets, pads, assignments, flights, media,
 * submissions, audit) with the id + a few promoted query columns + a JSON `doc`
 * holding the full record — normalised by entity and queryable, without a
 * brittle 30-column schema that breaks when the type model evolves.
 *
 * MULTI-EVENT: every entity row carries an `eventId`, and the `events` table is
 * the registry — each event row also holds that event's operational singletons
 * (meta / range / lowerThirds / version) in its `doc`, so there is exactly one
 * source of truth per event. The active event is chosen by the `?event=` query
 * param, falling back to the `activeEventId` kv singleton.
 *
 * Endpoints (mounted by the Vite relay plugin and the standalone cue-server):
 *   GET  /api/db/state[?event=slug]    → full EventState for that event
 *   PUT  /api/db/state[?event=slug]    → persist a full snapshot (atomic)
 *   GET  /api/db/events                → list the event registry (unscoped)
 *   GET  /api/db/:entity[?event=slug]  → list rows for that event
 *   GET  /api/db/:entity/:id           → one row
 *   POST /api/db/:entity[?event=slug]  → upsert a row (stamps eventId if absent)
 *   PATCH /api/db/:entity/:id          → shallow-merge a row
 *   DELETE /api/db/:entity/:id         → delete a row
 *
 * The DB file defaults to server/data/event.db (override with EVENT_DB_PATH).
 */
import Database from 'better-sqlite3'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const DB_PATH = process.env.EVENT_DB_PATH || resolve(here, 'data', 'event.db')

export const DEFAULT_EVENT_ID = 'irec-2026'

/** entity → promoted (queryable) columns + boolean columns. */
const TABLES = {
  // Registry (NOT event-scoped): one row per event, doc holds the singletons.
  events: { cols: ['slug', 'status'], bools: [] },
  // Event-scoped entities — every row carries an eventId.
  teams: { cols: ['eventId', 'teamNumber', 'teamName', 'universityName', 'division', 'country'], bools: ['approvedForBroadcast', 'active'] },
  rockets: { cols: ['eventId', 'teamId', 'rocketName', 'expectedAltitudeFt'], bools: ['approvedForBroadcast'] },
  pads: { cols: ['eventId', 'label', 'status', 'currentTeamId'], bools: [] },
  assignments: { cols: ['eventId', 'teamId', 'padId', 'status', 'queuePosition'], bools: [] },
  flights: { cols: ['eventId', 'teamId', 'status', 'officialAltitudeFt', 'actualAltitudeFt'], bools: [] },
  media: { cols: ['eventId', 'ownerType', 'ownerId', 'type'], bools: ['approvedForBroadcast'] },
  submissions: { cols: ['eventId', 'status', 'targetTeamId'], bools: [] },
  audit: { cols: ['eventId', 'at', 'actor', 'action'], bools: [] },
  // Phase 3 — fees & payments
  fees: { cols: ['eventId', 'key'], bools: [] },
  payments: { cols: ['eventId', 'teamId', 'feeKey', 'status'], bools: [] },
  // Phase 4 — checkpoints
  checkpoints: { cols: ['eventId', 'key'], bools: [] },
  checkpointSubmissions: { cols: ['eventId', 'checkpointId', 'teamId', 'status'], bools: [] },
  // Phase 5 — scoring & judging
  rubrics: { cols: ['eventId', 'schemeId', 'component'], bools: [] },
  scoreSheets: { cols: ['eventId', 'teamId', 'judgeId', 'component', 'status'], bools: [] },
  judgeAssignments: { cols: ['eventId', 'judgeId', 'teamId', 'component', 'status'], bools: [] },
  ledgerEntries: { cols: ['eventId', 'teamId', 'kind'], bools: [] },
  teamScores: { cols: ['eventId', 'teamId', 'category'], bools: [] },
  // Phase 7 — sessions & awards
  sessions: { cols: ['eventId', 'kind'], bools: [] },
  sessionSlots: { cols: ['eventId', 'sessionId', 'teamId'], bools: [] },
  awards: { cols: ['eventId', 'kind', 'categoryId'], bools: [] },
  // Phase 8 — launch operations
  opsPipelines: { cols: ['eventId'], bools: [] },
  // Global accounts (NOT event-scoped) — a user holds per-event memberships.
  users: { cols: ['email', 'kind'], bools: ['active'] },
  memberships: { cols: ['userId', 'eventId', 'teamId', 'role'], bools: [] },
  // Global team invitations — NOT in SCOPED (untouched by the destructive state PUT).
  invites: { cols: ['eventId', 'teamId', 'email', 'role', 'status', 'token'], bools: [] },
}
/** The event-scoped entity tables (everything except the registry + accounts). */
const SCOPED = [
  'teams', 'rockets', 'pads', 'assignments', 'flights', 'media', 'submissions', 'audit',
  'fees', 'payments', 'checkpoints', 'checkpointSubmissions',
  'rubrics', 'scoreSheets', 'judgeAssignments', 'ledgerEntries', 'teamScores',
  'sessions', 'sessionSlots', 'awards', 'opsPipelines',
]
/** Rows written directly by peers (portal/judge) survive a stale controller snapshot. */
const PRESERVE = ['submissions', 'audit', 'checkpointSubmissions', 'scoreSheets', 'judgeAssignments', 'ledgerEntries', 'payments']

let db = null

function open() {
  if (db) return db
  mkdirSync(dirname(DB_PATH), { recursive: true })
  db = new Database(DB_PATH)
  db.pragma('journal_mode = WAL')
  for (const [name, { cols, bools }] of Object.entries(TABLES)) {
    const extra = [...cols, ...bools].map((c) => `"${c}"`).join(', ')
    db.exec(`CREATE TABLE IF NOT EXISTS ${name} (id TEXT PRIMARY KEY${extra ? ', ' + extra : ''}, doc TEXT NOT NULL)`)
  }
  db.exec('CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
  ensureColumns()
  migrateToMultiEvent()
  for (const name of SCOPED) db.exec(`CREATE INDEX IF NOT EXISTS idx_${name}_event ON ${name} (eventId)`)
  return db
}

/** Add any promoted column missing from a pre-existing dev DB (mirrors D1 migrations). */
function ensureColumns() {
  for (const [name, { cols, bools }] of Object.entries(TABLES)) {
    const existing = new Set(db.prepare(`PRAGMA table_info(${name})`).all().map((c) => c.name))
    for (const c of [...cols, ...bools]) {
      if (!existing.has(c)) db.exec(`ALTER TABLE ${name} ADD COLUMN "${c}" ${bools.includes(c) ? 'INTEGER' : 'TEXT'}`)
    }
  }
}

/** One-time backfill of an existing single-event dev DB into the multi-event shape. */
function migrateToMultiEvent() {
  const eventCount = db.prepare('SELECT COUNT(*) n FROM events').get().n
  const hadData = db.prepare('SELECT COUNT(*) n FROM teams').get().n > 0 || !!db.prepare('SELECT 1 FROM kv WHERE key=?').get('meta')
  if (eventCount === 0 && hadData) {
    // Stamp legacy rows (column + doc, matching migrations/0004) and lift the old
    // kv singletons into an events registry row.
    for (const name of SCOPED) {
      db.prepare(`UPDATE ${name} SET eventId=?, doc=json_set(doc,'$.eventId',?) WHERE eventId IS NULL`).run(DEFAULT_EVENT_ID, DEFAULT_EVENT_ID)
    }
    const meta = kvGet('meta', {})
    const evt = {
      id: DEFAULT_EVENT_ID,
      slug: DEFAULT_EVENT_ID,
      status: 'live',
      name: meta.name ?? 'IREC 2026',
      edition: meta.edition,
      location: meta.location,
      eventRecordFt: meta.eventRecordFt,
      eventRecordHolder: meta.eventRecordHolder,
      range: kvGet('range', defaultRange()),
      lowerThirds: kvGet('lowerThirds', defaultLowerThirds()),
      version: kvGet('version', 1),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    insertStmt('events').run(rowFor('events', evt))
    kvSet('activeEventId', DEFAULT_EVENT_ID)
  }
}

const defaultRange = () => ({ status: 'range_open', updatedAt: new Date().toISOString() })
const defaultLowerThirds = () => ({ people: [], onAir: false, updatedAt: new Date().toISOString() })

function rowFor(name, obj) {
  const { cols, bools } = TABLES[name]
  const row = { id: String(obj.id), doc: JSON.stringify(obj) }
  for (const c of cols) row[c] = obj[c] ?? null
  for (const b of bools) row[b] = obj[b] ? 1 : 0
  return row
}

function insertStmt(name) {
  const { cols, bools } = TABLES[name]
  const all = ['id', ...cols, ...bools, 'doc']
  return open().prepare(`INSERT OR REPLACE INTO ${name} (${all.map((c) => `"${c}"`).join(', ')}) VALUES (${all.map((c) => '@' + c).join(', ')})`)
}

function kvGet(key, fallback) {
  const r = open().prepare('SELECT value FROM kv WHERE key=?').get(key)
  return r ? JSON.parse(r.value) : fallback
}
function kvSet(key, value) {
  open().prepare('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)').run(key, JSON.stringify(value))
}

/** Docs for an entity, optionally filtered to one event (scoped tables only). */
const docs = (name, eventId) =>
  eventId != null && SCOPED.includes(name)
    ? open().prepare(`SELECT doc FROM ${name} WHERE eventId=?`).all(eventId).map((r) => JSON.parse(r.doc))
    : open().prepare(`SELECT doc FROM ${name}`).all().map((r) => JSON.parse(r.doc))

const eventRow = (eventId) => {
  const r = open().prepare('SELECT doc FROM events WHERE id=?').get(eventId)
  return r ? JSON.parse(r.doc) : null
}

/** The active event id: explicit override → activeEventId singleton → default. */
function resolveEventId(explicit) {
  if (explicit) return explicit
  return kvGet('activeEventId', DEFAULT_EVENT_ID)
}

function mergeRowsById(incoming = [], existing = []) {
  const rows = new Map()
  for (const item of existing) if (item?.id) rows.set(item.id, item)
  for (const item of incoming) if (item?.id) rows.set(item.id, item)
  return Array.from(rows.values())
}

/** Assemble the full EventState for one event, or null if never seeded. */
export function loadState(eventId) {
  open()
  const id = resolveEventId(eventId)
  const evt = eventRow(id)
  const teamCount = db.prepare('SELECT COUNT(*) n FROM teams WHERE eventId=?').get(id).n
  if (!evt && teamCount === 0) return null
  const state = {
    eventId: id,
    version: evt?.version ?? 1,
    meta: evt
      ? { name: evt.name, edition: evt.edition, location: evt.location, eventRecordFt: evt.eventRecordFt, eventRecordHolder: evt.eventRecordHolder }
      : {},
    range: evt?.range ?? defaultRange(),
    lowerThirds: evt?.lowerThirds ?? defaultLowerThirds(),
    salvoPlan: evt?.salvoPlan,
  }
  for (const name of SCOPED) state[name] = docs(name, id)
  return state
}

/** Persist a full snapshot for one event atomically (replace-all per entity table, event-scoped). */
export function persistState(eventId, state, allowWipe = false) {
  open()
  const id = resolveEventId(eventId ?? state?.eventId)
  // Guard: refuse to replace a populated event's scoped data with an empty
  // snapshot (mirror of worker/db.ts). Legitimate clears pass ?wipe=1.
  const incomingTeams = Array.isArray(state?.teams) ? state.teams.length : 0
  if (incomingTeams === 0 && !allowWipe && docs('teams', id).length > 0) {
    throw new Error(`refusing to overwrite populated event "${id}" with an empty state — pass ?wipe=1 to force`)
  }
  const txn = db.transaction((s) => {
    // Upsert the event registry row, merging state-owned singletons without
    // clobbering registry-owned fields (slug/status/config) it may already hold.
    const cur = eventRow(id) ?? { id, slug: id, status: 'live', createdAt: new Date().toISOString() }
    const m = s.meta ?? {}
    const next = {
      ...cur,
      id,
      name: m.name ?? cur.name ?? 'Untitled Event',
      edition: m.edition ?? cur.edition,
      location: m.location ?? cur.location,
      eventRecordFt: m.eventRecordFt ?? cur.eventRecordFt,
      eventRecordHolder: m.eventRecordHolder ?? cur.eventRecordHolder,
      range: s.range ?? cur.range ?? defaultRange(),
      lowerThirds: s.lowerThirds ?? cur.lowerThirds ?? defaultLowerThirds(),
      salvoPlan: s.salvoPlan ?? cur.salvoPlan,
      version: s.version ?? cur.version ?? 1,
      updatedAt: new Date().toISOString(),
    }
    insertStmt('events').run(rowFor('events', next))

    const preserved = Object.fromEntries(PRESERVE.map((n) => [n, docs(n, id)]))
    for (const name of SCOPED) {
      db.prepare(`DELETE FROM ${name} WHERE eventId=?`).run(id)
      const stmt = insertStmt(name)
      const items = PRESERVE.includes(name) ? mergeRowsById(s[name] ?? [], preserved[name] ?? []) : s[name] ?? []
      for (const item of items) stmt.run(rowFor(name, { ...item, eventId: id }))
    }
  })
  txn(state)
}

// ---- accounts (used by the auth seam) -------------------------------------

export function getUserByEmail(email) {
  const r = open().prepare('SELECT doc FROM users WHERE email=?').get(String(email).toLowerCase())
  return r ? JSON.parse(r.doc) : null
}
export function upsertUser(user) {
  if (!user.id) user.id = `usr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
  user.email = String(user.email).toLowerCase()
  insertStmt('users').run(rowFor('users', user))
  return user
}
export function listMembershipsForUser(userId) {
  return open().prepare('SELECT doc FROM memberships WHERE userId=?').all(userId).map((r) => JSON.parse(r.doc))
}

// ---- team invites & join codes (used by the auth seam) --------------------

export function getInviteByToken(token) {
  const r = open().prepare('SELECT doc FROM invites WHERE token=?').get(String(token))
  return r ? JSON.parse(r.doc) : null
}
export function listInvitesForTeam(teamId) {
  return open().prepare('SELECT doc FROM invites WHERE teamId=?').all(teamId).map((r) => JSON.parse(r.doc))
}
export function listInvitesForEmail(email) {
  return open().prepare('SELECT doc FROM invites WHERE email=?').all(String(email).toLowerCase()).map((r) => JSON.parse(r.doc))
}
export function upsertInvite(invite) {
  insertStmt('invites').run(rowFor('invites', invite))
  return invite
}
/** Resolve a team by its captain-shared join code (scan; joinCode is not a promoted column). */
export function getTeamByJoinCode(eventId, joinCode) {
  const code = String(joinCode).trim().toLowerCase()
  if (!code) return null
  const rows = open().prepare('SELECT doc FROM teams WHERE eventId=?').all(eventId)
  for (const x of rows) {
    const t = JSON.parse(x.doc)
    if (String(t.joinCode ?? '').trim().toLowerCase() === code) return t
  }
  return null
}
export function upsertMembership(row) {
  insertStmt('memberships').run(rowFor('memberships', row))
  return row
}

// ---- generic per-entity REST ----------------------------------------------

function upsertEntity(name, obj, eventId) {
  if (!obj.id) obj.id = `${name.slice(0, 3)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
  if (SCOPED.includes(name) && obj.eventId == null) obj.eventId = eventId
  insertStmt(name).run(rowFor(name, obj))
  return obj
}
function getEntity(name, id) {
  const r = open().prepare(`SELECT doc FROM ${name} WHERE id=?`).get(id)
  return r ? JSON.parse(r.doc) : null
}
function patchEntity(name, id, patch) {
  const cur = getEntity(name, id)
  if (!cur) return null
  const next = { ...cur, ...patch, id }
  insertStmt(name).run(rowFor(name, next))
  return next
}
function deleteEntity(name, id) {
  const info = open().prepare(`DELETE FROM ${name} WHERE id=?`).run(id)
  return info.changes > 0
}

// ---- HTTP -----------------------------------------------------------------

function readBody(req) {
  return new Promise((res) => {
    let d = ''
    req.on('data', (c) => (d += c))
    req.on('end', () => res(d))
    req.on('error', () => res(''))
  })
}
function send(res, status, obj) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(obj))
}
function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
}

/** Returns true if it handled an /api/db/* request. */
export async function handleDbHttp(req, res, url) {
  if (!url.pathname.startsWith('/api/db/')) return false
  cors(res)
  if (req.method === 'OPTIONS') {
    res.statusCode = 204
    res.end()
    return true
  }

  try {
    const rest = url.pathname.slice('/api/db/'.length)
    const [entity, id] = rest.split('/')
    const eventId = resolveEventId(url.searchParams.get('event'))

    if (entity === 'state') {
      if (req.method === 'GET') return send(res, 200, loadState(eventId) ?? { empty: true }), true
      if (req.method === 'PUT') {
        const body = JSON.parse((await readBody(req)) || '{}')
        try {
          persistState(eventId, body, url.searchParams.get('wipe') === '1')
        } catch (e) {
          return send(res, 409, { ok: false, error: String(e?.message ?? e) }), true
        }
        return send(res, 200, { ok: true, version: body.version ?? 1 }), true
      }
      return send(res, 405, { ok: false, error: 'method' }), true
    }

    if (!Object.keys(TABLES).includes(entity)) return send(res, 404, { ok: false, error: 'unknown entity' }), true

    if (req.method === 'GET') return send(res, 200, id ? (getEntity(entity, id) ?? { error: 'not found' }) : docs(entity, entity === 'events' ? null : eventId)), true
    if (req.method === 'POST') {
      const body = JSON.parse((await readBody(req)) || '{}')
      return send(res, 200, { ok: true, row: upsertEntity(entity, body, eventId) }), true
    }
    if (req.method === 'PATCH' && id) {
      const body = JSON.parse((await readBody(req)) || '{}')
      const row = patchEntity(entity, id, body)
      return send(res, row ? 200 : 404, row ? { ok: true, row } : { ok: false, error: 'not found' }), true
    }
    if (req.method === 'DELETE' && id) return send(res, 200, { ok: deleteEntity(entity, id) }), true
    return send(res, 405, { ok: false, error: 'method' }), true
  } catch (err) {
    return send(res, 500, { ok: false, error: String(err?.message ?? err) }), true
  }
}
