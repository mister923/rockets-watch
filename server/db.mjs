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
 *   PATCH /api/db/state[?event=slug]   → apply field-level changes ({ ops } or { batches })
 *   PUT  /api/db/state[?event=slug]    → persist a full snapshot (needs If-Match)
 *   GET  /api/db/changes?event=&since= → changes since a version, or { reset: true }
 *   GET  /api/db/events                → list the event registry (unscoped)
 *   GET  /api/db/:entity[?event=slug]  → list rows for that event
 *   GET  /api/db/:entity/:id           → one row
 *   POST /api/db/:entity[?event=slug]  → upsert a row (stamps eventId if absent)
 *   PATCH /api/db/:entity/:id          → shallow-merge a row
 *   DELETE /api/db/:entity/:id         → delete a row
 *
 * Readers who are not signed in as staff get a redacted view. The rules are in
 * src/eventData/sync and shared with worker/db.ts.
 *
 * The DB file defaults to server/data/event.db (override with EVENT_DB_PATH).
 */
import Database from 'better-sqlite3'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { authorizeDbWrite, can } from '../src/eventData/roles.ts'
import { authorizeOps, hasPublicRows, rowsToLoad, scopeFor, scopeKey, viewEvent, viewOps, viewRow, viewState } from '../src/eventData/sync/access.ts'
import { COLLECTIONS as SCOPED, canonicalOrder, diffState } from '../src/eventData/sync/ops.ts'
import {
  KEEP_BATCH_DAYS, KEEP_VERSIONS, MAX_LOG_VERSIONS, PRUNE_EVERY, REDACTED_ERROR,
  applyBatches, eventView, fillTeams, isRedacted, packLog, planSnapshot, readBatches, readLog, rowKey, snapshotLog, touchedRows,
} from '../src/eventData/sync/server.ts'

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
  db.exec('CREATE TABLE IF NOT EXISTS event_changes (eventId TEXT NOT NULL, version INTEGER NOT NULL, part INTEGER NOT NULL DEFAULT 0, parts INTEGER NOT NULL DEFAULT 1, prev INTEGER NOT NULL, ops TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (eventId, version, part))')
  db.exec('CREATE TABLE IF NOT EXISTS event_batches (id TEXT PRIMARY KEY, eventId TEXT NOT NULL, version INTEGER NOT NULL, at TEXT NOT NULL)')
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
  const values = `(${all.map((c) => `"${c}"`).join(', ')}) VALUES (${all.map((c) => '@' + c).join(', ')})`
  const scoped = SCOPED.includes(name)
  // Updating in place keeps a row's position in its list; the WHERE stops one event taking another's row.
  return open().prepare(scoped || name === 'events'
    ? `INSERT INTO ${name} ${values} ON CONFLICT(id) DO UPDATE SET ${all.slice(1).map((c) => `"${c}"=excluded."${c}"`).join(', ')}${scoped ? ` WHERE ${name}.eventId IS excluded.eventId` : ''}`
    : `INSERT OR REPLACE INTO ${name} ${values}`)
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
    ? canonicalOrder(name, open().prepare(`SELECT doc FROM ${name} WHERE eventId=?`).all(eventId).map((r) => JSON.parse(r.doc)))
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

const remove = (name, id, eventId) => db.prepare(`DELETE FROM ${name} WHERE id=? AND eventId=?`).run(id, eventId)

/**
 * The one way to change an event: run `plan` and its writes in a transaction,
 * bump the version and log what changed. Mirrors commitChange in worker/db.ts,
 * where the same guarantee needs a version guard and retries.
 */
function commitChange(eventId, plan) {
  open()
  return db.transaction(() => {
    const at = new Date().toISOString()
    const event = eventRow(eventId) ?? { id: eventId, slug: eventId, status: 'live', name: 'Untitled Event', createdAt: at }
    event.range ??= defaultRange()
    event.lowerThirds ??= defaultLowerThirds()
    const version = Number(event.version ?? 1)
    const { value, write } = plan(event, version)
    if (!write) return { value, version }
    const next = write.version ?? version + 1
    insertStmt('events').run(rowFor('events', { ...(write.event ?? event), id: eventId, version: next, updatedAt: at }))
    write.run()
    db.prepare('DELETE FROM event_changes WHERE eventId=? AND version>=?').run(eventId, next)
    const log = db.prepare('INSERT INTO event_changes(eventId,version,part,parts,prev,ops,at) VALUES(?,?,?,?,?,?,?)')
    for (const r of packLog(next, version, write.log)) log.run(eventId, r.version, r.part, r.parts, r.prev, r.ops, at)
    if (Math.floor(next / PRUNE_EVERY) !== Math.floor(version / PRUNE_EVERY)) {
      db.prepare('DELETE FROM event_changes WHERE eventId=? AND version<?').run(eventId, next - KEEP_VERSIONS)
      db.prepare('DELETE FROM event_batches WHERE at<?').run(new Date(Date.now() - KEEP_BATCH_DAYS * 86_400_000).toISOString())
    }
    return { value, version: next, prev: version }
  }).immediate()
}

/** Apply field-level changes. Each batch is accepted or refused on its own. */
export function patchState(eventId, body, writer = null) {
  const read = readBatches(body)
  if (typeof read === 'string') return { status: 422, body: { ok: false, error: read } }
  const { batches, single } = read
  const { value: results, version, prev } = commitChange(eventId, (event, version) => {
    const rows = new Map()
    for (const [e, ids] of touchedRows(batches)) for (const id of ids) { const row = getEntity(e, id); if (row) rows.set(rowKey(e, id), row) }
    const known = db.prepare('SELECT 1 FROM event_batches WHERE id=?')
    const seen = new Set(batches.flatMap((b) => (b.id && known.get(b.id) ? [b.id] : [])))
    const out = applyBatches({ eventId, event, rows, batches, seen, writer })
    const changed = out.log.length > 0
    const remember = db.prepare('INSERT INTO event_batches(id,eventId,version,at) VALUES(?,?,?,?)')
    for (const id of out.accepted) remember.run(id, eventId, changed ? version + 1 : version, new Date().toISOString())
    if (!changed) return { value: out.results }
    return { value: out.results, write: { event: out.event, log: out.log, run: () => {
      for (const { e, id, row } of out.changed) if (row) insertStmt(e).run(rowFor(e, row)); else remove(e, id, eventId)
    } } }
  })
  for (const r of results) if (r.error) r.error = fillTeams(r.error, (id) => getEntity('teams', id))
  if (single && !results[0].ok) return { status: results[0].status ?? 422, body: { ok: false, error: results[0].error, version } }
  return { status: 200, body: { ok: results.every((r) => r.ok), version, prev, ...(single ? {} : { results }) } }
}

/** Changes since a version, as this reader may see them. */
export async function changesSince(eventId, since, memberships = []) {
  const version = Number(eventRow(eventId)?.version ?? 1)
  if (since === version) return { version, ops: [] }
  if (!Number.isSafeInteger(since) || since > version) return { version, reset: true }
  const rows = db.prepare('SELECT version,prev,part,parts,ops FROM event_changes WHERE eventId=? AND version>? AND version<=? ORDER BY version,part LIMIT ?').all(eventId, since, version, MAX_LOG_VERSIONS + 1)
  const ops = rows.length > MAX_LOG_VERSIONS ? null : readLog(rows, since, version)
  if (!ops) return { version, reset: true }
  const scope = scopeFor(memberships, eventId)
  if (!rowsToLoad(ops, scope)) return { version, reset: true }
  const visible = await viewOps(ops, scope, (e, id) => {
    if (e === 'event') { const event = eventRow(id); return event ? eventView(event) : undefined }
    const row = getEntity(e, id)
    return row?.eventId === eventId ? row : undefined
  })
  return { version, scope: scopeKey(scope), ops: visible }
}

/** Replace an event with a whole snapshot. Writes only the rows that differ. Returns the new version. */
export function persistState(eventId, state, allowWipe = false, expectedVersion) {
  const id = resolveEventId(eventId ?? state?.eventId)
  const wanted = Number(state?.version)
  if (expectedVersion !== undefined && (!Number.isSafeInteger(wanted) || wanted <= expectedVersion)) throw new Error('New revision must exceed base revision')
  return commitChange(id, (event, current) => {
    if (expectedVersion !== undefined && current !== expectedVersion) throw new Error(`event_revision_match: the event is at version ${current}, not ${expectedVersion}`)
    const stored = Object.fromEntries(SCOPED.map((name) => [name, docs(name, id)]))
    // Refuse to replace a populated event with an empty snapshot. Deliberate clears pass ?wipe=1.
    if (!allowWipe && stored.teams.length > 0 && !(Array.isArray(state?.teams) && state.teams.length > 0)) {
      throw new Error(`refusing to overwrite populated event "${id}" (${stored.teams.length} teams) with an empty state — pass ?wipe=1 to force`)
    }
    const plan = planSnapshot(id, event, stored, state)
    for (const u of plan.upserts) if (u.isNew && getEntity(u.e, u.row.id)) throw new Error(`Cross-event or invalid ${u.e} row`)
    return { value: undefined, write: {
      event: plan.event,
      version: Number.isSafeInteger(wanted) && (wanted > current || event.version === undefined) ? wanted : current + 1,
      log: snapshotLog(id, plan),
      run: () => {
        for (const d of plan.deletes) remove(d.e, d.id, id)
        for (const u of plan.upserts) insertStmt(u.e).run(rowFor(u.e, u.row))
      },
    } }
  }).version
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

function getEntity(name, id) {
  const r = open().prepare(`SELECT doc FROM ${name} WHERE id=?`).get(id)
  return r ? JSON.parse(r.doc) : null
}
const newRowId = (name) => `${name.slice(0, 3)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`

// ---- HTTP -----------------------------------------------------------------

function readBody(req) {
  return new Promise((res) => {
    req.setEncoding?.('utf8')
    let d = ''
    req.on('data', (c) => (d += c))
    req.on('end', () => res(d))
    req.on('error', () => res(''))
  })
}
function send(res, status, obj) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(obj))
}
function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, If-Match')
}

/** Who is asking. Imported late because auth.mjs reads its accounts from this module. */
async function whoIs(req) {
  if (!req.headers?.authorization) return { memberships: [] }
  const { authenticate } = await import('./auth.mjs')
  const principal = authenticate(req)
  const user = principal && getUserByEmail(principal.email)
  if (!user || user.id !== principal.userId || user.active === false) return { memberships: [] }
  return { userId: user.id, memberships: listMembershipsForUser(user.id) }
}

/** RBAC for a write. Mirrors authorizeDbWriteRequest in worker/index.ts. */
function refuseWrite(req, entity, id, eventId, who, body) {
  if (!who.userId) return [401, 'authentication required']
  const target = entity === 'events' && id ? id : eventId
  if (entity === 'state' && req.method === 'PATCH') return null
  if (!authorizeDbWrite(who.memberships, target, entity)) return [403, `insufficient role to write ${entity}`]
  if (entity === 'state' && req.method === 'PUT' && !isRedacted(body) && !can(who.memberships, target, 'event.manage')) {
    const current = loadState(target) ?? { eventId: target }
    if (req.headers['if-match'] !== String(current.version ?? 1)) return [409, 'Event changed; refresh and reapply your action']
    const denied = authorizeOps(who, target, diffState(current, body), (e, rowId) => (current[e] ?? []).find((row) => row.id === rowId))
    if (denied) return [403, denied]
  }
  return null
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
  const reply = (status, body) => { send(res, status, body); return true }

  try {
    const [entity, id] = url.pathname.slice('/api/db/'.length).split('/')
    const eventId = resolveEventId(url.searchParams.get('event'))
    const write = req.method !== 'GET'
    let body = {}
    if (write && req.method !== 'DELETE') {
      try { body = JSON.parse((await readBody(req)) || '{}') } catch { return reply(400, { ok: false, error: 'Invalid JSON' }) }
    }
    const who = await whoIs(req)
    // Off by default in development. Seed a superAdmin (scripts/seed-staff.mjs) before setting AUTHZ_ENFORCE=1.
    const enforce = !!process.env.AUTHZ_ENFORCE
    if (write && enforce) {
      const refusal = refuseWrite(req, entity, id, eventId, who, body)
      if (refusal) return reply(refusal[0], { ok: false, error: refusal[1] })
    }
    const scope = scopeFor(who.memberships, eventId)

    if (entity === 'changes') {
      if (write) return reply(405, { ok: false, error: 'method' })
      return reply(200, await changesSince(eventId, Number(url.searchParams.get('since') ?? NaN), who.memberships))
    }

    if (entity === 'state') {
      if (!write) {
        const state = loadState(eventId)
        return reply(200, state ? viewState(state, scope) : { empty: true })
      }
      if (req.method === 'PATCH') {
        const result = patchState(eventId, body, enforce ? who : null)
        return reply(result.status, result.body)
      }
      if (req.method === 'PUT') {
        const base = req.headers?.['if-match']
        if (!/^\d+$/.test(base ?? '')) return reply(428, { error: 'Refresh this page: a base event revision is required' })
        if (isRedacted(body)) return reply(428, { ok: false, error: REDACTED_ERROR })
        try {
          return reply(200, { ok: true, version: persistState(eventId, body, url.searchParams.get('wipe') === '1', Number(base)) })
        } catch (e) {
          return reply(409, { ok: false, error: String(e?.message ?? e) })
        }
      }
      return reply(405, { ok: false, error: 'method' })
    }

    if (!Object.keys(TABLES).includes(entity)) return reply(404, { ok: false, error: 'unknown entity' })
    const scoped = SCOPED.includes(entity)

    if (!write) {
      const view = (row) => (scoped ? viewRow(entity, row, scope) : entity === 'events' ? viewEvent(row, scope) : row)
      if (scoped && scope.kind === 'public' && !hasPublicRows(entity)) return reply(401, { error: 'Sign in required' })
      if (id) {
        const row = getEntity(entity, id)
        const visible = row && (!scoped || row.eventId === eventId) ? view(row) : null
        return reply(visible ? 200 : 404, visible ?? { error: 'not found' })
      }
      return reply(200, docs(entity, scoped ? eventId : null).map(view).filter((row) => row !== null))
    }

    if (entity === 'events' && (id || (body.id && eventRow(body.id)))) {
      const target = id ?? String(body.id)
      const current = eventRow(target)
      if (!current) return reply(404, { ok: false, error: 'not found' })
      if (req.method === 'DELETE') {
        db.prepare('DELETE FROM events WHERE id=?').run(target)
        db.prepare('DELETE FROM event_changes WHERE eventId=?').run(target)
        return reply(200, { ok: true })
      }
      const { value, version } = commitChange(target, (event) => {
        const next = { ...event, ...body, id: target }
        return { value: next, write: { event: next, log: [{ e: 'event', id: target, ref: 1 }], run: () => {} } }
      })
      return reply(200, { ok: true, row: { ...value, version } })
    }

    if (!scoped) {
      if (req.method === 'POST') {
        if (!body.id) body.id = newRowId(entity)
        insertStmt(entity).run(rowFor(entity, body))
        return reply(200, { ok: true, row: body })
      }
      if (req.method === 'PATCH' && id) {
        const cur = getEntity(entity, id)
        if (!cur) return reply(404, { ok: false, error: 'not found' })
        const next = { ...cur, ...body, id }
        insertStmt(entity).run(rowFor(entity, next))
        return reply(200, { ok: true, row: next })
      }
      if (req.method === 'DELETE' && id) return reply(200, { ok: db.prepare(`DELETE FROM ${entity} WHERE id=?`).run(id).changes > 0 })
      return reply(405, { ok: false, error: 'method' })
    }

    if ((req.method === 'POST' && !id) || (req.method === 'PATCH' && id)) {
      if (body.redacted) return reply(422, { ok: false, error: REDACTED_ERROR })
      if (body.eventId != null && body.eventId !== eventId) return reply(403, { error: 'Event mismatch' })
      const rowId = id ?? (body.id ? String(body.id) : newRowId(entity))
      const { value } = commitChange(eventId, () => {
        const current = getEntity(entity, rowId)
        if (current && current.eventId !== eventId) return { value: id ? [404, { error: 'Not found in this event' }] : [403, { error: 'Event mismatch' }] }
        if (id && !current) return { value: [404, { ok: false, error: 'not found' }] }
        const row = { ...(id ? current : {}), ...body, id: rowId, eventId }
        return { value: [200, { ok: true, row }], write: { log: [{ e: entity, id: rowId, ref: 1 }], run: () => insertStmt(entity).run(rowFor(entity, row)) } }
      })
      return reply(...value)
    }
    if (req.method === 'DELETE' && id) {
      const { value } = commitChange(eventId, () => {
        const current = getEntity(entity, id)
        if (current && current.eventId !== eventId) return { value: [404, { error: 'Not found in this event' }] }
        if (!current) return { value: [200, { ok: false }] }
        return { value: [200, { ok: true }], write: { log: [{ e: entity, id, p: [] }], run: () => remove(entity, id, eventId) } }
      })
      return reply(...value)
    }
    return reply(405, { ok: false, error: 'method' })
  } catch (err) {
    return reply(500, { ok: false, error: String(err?.message ?? err) })
  }
}
