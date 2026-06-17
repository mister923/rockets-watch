/**
 * SQLite persistence + REST API for the event database.
 *
 * One table per entity (teams, rockets, pads, assignments, flights, media,
 * submissions, audit) with the id + a few promoted query columns + a JSON `doc`
 * holding the full record — normalised by entity and queryable, without a
 * brittle 30-column schema that breaks when the type model evolves. Singletons
 * (meta, range, version) live in a kv table.
 *
 * Endpoints (mounted by the Vite relay plugin and the standalone cue-server):
 *   GET  /api/db/state                 → full EventState (hydrates the client)
 *   PUT  /api/db/state                 → persist a full snapshot (atomic)
 *   GET  /api/db/:entity               → list rows
 *   GET  /api/db/:entity/:id           → one row
 *   POST /api/db/:entity               → upsert a row (id from body or generated)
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

/** entity → promoted (queryable) columns + boolean columns. */
const TABLES = {
  teams: { cols: ['teamNumber', 'teamName', 'universityName', 'division', 'country'], bools: ['approvedForBroadcast', 'active'] },
  rockets: { cols: ['teamId', 'rocketName', 'expectedAltitudeFt'], bools: ['approvedForBroadcast'] },
  pads: { cols: ['label', 'status', 'currentTeamId'], bools: [] },
  assignments: { cols: ['teamId', 'padId', 'status', 'queuePosition'], bools: [] },
  flights: { cols: ['teamId', 'status', 'officialAltitudeFt', 'actualAltitudeFt'], bools: [] },
  media: { cols: ['ownerType', 'ownerId', 'type'], bools: ['approvedForBroadcast'] },
  submissions: { cols: ['status', 'targetTeamId'], bools: [] },
  audit: { cols: ['at', 'actor', 'action'], bools: [] },
}
const ENTITY_NAMES = Object.keys(TABLES)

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
  return db
}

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
const docs = (name) => open().prepare(`SELECT doc FROM ${name}`).all().map((r) => JSON.parse(r.doc))

function mergeRowsById(incoming = [], existing = []) {
  const rows = new Map()
  for (const item of existing) if (item?.id) rows.set(item.id, item)
  for (const item of incoming) if (item?.id) rows.set(item.id, item)
  return Array.from(rows.values())
}

/** Assemble the full EventState, or null if the DB has never been seeded. */
export function loadState() {
  open()
  const teamCount = db.prepare('SELECT COUNT(*) n FROM teams').get().n
  const hasMeta = !!db.prepare('SELECT 1 FROM kv WHERE key=?').get('meta')
  if (teamCount === 0 && !hasMeta) return null
  return {
    version: kvGet('version', 1),
    meta: kvGet('meta', {}),
    range: kvGet('range', { status: 'range_open', updatedAt: new Date().toISOString() }),
    lowerThirds: kvGet('lowerThirds', { people: [], onAir: false, updatedAt: new Date().toISOString() }),
    teams: docs('teams'),
    rockets: docs('rockets'),
    pads: docs('pads'),
    assignments: docs('assignments'),
    flights: docs('flights'),
    media: docs('media'),
    submissions: docs('submissions'),
    audit: docs('audit'),
  }
}

/** Persist a full snapshot atomically (replace-all per entity table). */
export function persistState(state) {
  open()
  const txn = db.transaction((s) => {
    const preserved = {
      submissions: docs('submissions'),
      audit: docs('audit'),
    }
    kvSet('version', s.version ?? 1)
    kvSet('meta', s.meta ?? {})
    kvSet('range', s.range ?? {})
    kvSet('lowerThirds', s.lowerThirds ?? { people: [], onAir: false })
    for (const name of ENTITY_NAMES) {
      db.prepare(`DELETE FROM ${name}`).run()
      const stmt = insertStmt(name)
      const items = name === 'submissions' || name === 'audit'
        ? mergeRowsById(s[name] ?? [], preserved[name] ?? [])
        : s[name] ?? []
      for (const item of items) stmt.run(rowFor(name, item))
    }
  })
  txn(state)
}

// ---- generic per-entity REST ----------------------------------------------

function listEntity(name) {
  return docs(name)
}
function getEntity(name, id) {
  const r = open().prepare(`SELECT doc FROM ${name} WHERE id=?`).get(id)
  return r ? JSON.parse(r.doc) : null
}
function upsertEntity(name, obj) {
  if (!obj.id) obj.id = `${name.slice(0, 3)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
  insertStmt(name).run(rowFor(name, obj))
  return obj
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
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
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

    if (entity === 'state') {
      if (req.method === 'GET') return send(res, 200, loadState() ?? { empty: true }), true
      if (req.method === 'PUT') {
        const body = JSON.parse((await readBody(req)) || '{}')
        persistState(body)
        return send(res, 200, { ok: true, version: body.version ?? 1 }), true
      }
      return send(res, 405, { ok: false, error: 'method' }), true
    }

    if (!ENTITY_NAMES.includes(entity)) return send(res, 404, { ok: false, error: 'unknown entity' }), true

    if (req.method === 'GET') return send(res, 200, id ? (getEntity(entity, id) ?? { error: 'not found' }) : listEntity(entity)), true
    if (req.method === 'POST') {
      const body = JSON.parse((await readBody(req)) || '{}')
      return send(res, 200, { ok: true, row: upsertEntity(entity, body) }), true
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
