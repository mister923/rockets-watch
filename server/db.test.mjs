/**
 * Tests the SQLite event DB: snapshot round-trip, REST handlers, and durability
 * across a fresh process (proves data survives a relay restart).
 *
 *   EVENT_DB_PATH=/tmp/rb-test.db node server/db.test.mjs
 */
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'

const DB = process.env.EVENT_DB_PATH || '/tmp/rb-db-test.db'
process.env.EVENT_DB_PATH = DB
for (const f of [DB, `${DB}-wal`, `${DB}-shm`]) {
	try {
		rmSync(f)
	} catch {
		/* not present */
	}
}

// Permissions are covered by scripts/test-event-sync.mjs; here a staff member reads and writes everything.
const { upsertUser, upsertMembership, loadState, persistState, handleDbHttp, DEFAULT_EVENT_ID } = await import('./db.mjs')
const E = DEFAULT_EVENT_ID

let pass = 0
let fail = 0
const ok = (c, m) => (c ? (pass++, console.log(`  ✓ ${m}`)) : (fail++, console.log(`  ✗ ${m}`)))

const sample = {
	version: 3,
	meta: { name: 'ROCKETS 2026', edition: 'ROCKETS 2026' },
	range: { status: 'range_open', windKt: 11, updatedAt: 'T' },
	teams: [
		{ id: 'team-2', teamNumber: '2', teamName: 'GRT', universityName: 'Grinnell College', division: '10K COTS', country: 'USA', approvedForBroadcast: true, active: true, members: [{ name: 'A' }] },
		{ id: 'team-3', teamNumber: '3', teamName: 'KRT', universityName: 'Kennesaw', division: '10K COTS', country: 'USA', approvedForBroadcast: true, active: true },
	],
	rockets: [{ id: 'rkt-2', teamId: 'team-2', rocketName: '', expectedAltitudeFt: 10000, approvedForBroadcast: true }],
	pads: [{ id: 'pad-a', label: 'A', displayName: 'PAD A', status: 'ready', currentTeamId: 'team-2' }],
	assignments: [{ id: 'asn-0', teamId: 'team-2', padId: 'pad-a', status: 'ready' }],
	flights: [{ id: 'flt-2', teamId: 'team-2', status: 'recovered', officialAltitudeFt: 10342 }],
	media: [],
	submissions: [{ id: 'sub-1', status: 'pending', fields: { teamName: 'X' }, media: [] }],
	audit: [{ id: 'aud-1', at: 'T', actor: 'system', action: 'seed' }],
}

console.log('\nEvent DB (SQLite) test\n')

ok(loadState() === null, 'empty DB → loadState() null')

persistState(E, sample)
const s = loadState()
ok(s && s.version === 3, 'version round-trips')
ok(s.eventId === E, 'state carries eventId')
ok(s.teams.length === 2 && s.teams[0].teamName === 'GRT', 'teams round-trip')
ok(s.teams.every((t) => t.eventId === E), 'entities stamped with eventId')
ok(Array.isArray(s.teams[0].members) && s.teams[0].members[0].name === 'A', 'nested JSON (members) round-trips')
ok(s.teams[0].approvedForBroadcast === true, 'boolean round-trips')
ok(s.meta.name === 'ROCKETS 2026' && s.range.windKt === 11, 'meta + range round-trip (from events row)')
ok(s.flights[0].officialAltitudeFt === 10342, 'flight promoted column intact')

// re-persist replaces (no duplicates)
persistState(E, { ...sample, teams: [sample.teams[0]] })
ok(loadState().teams.length === 1, 'persist replaces (snapshot semantics, no dupes)')
persistState(E, sample)
persistState(E, { ...sample, submissions: [{ id: 'sub-2', status: 'pending', fields: { teamName: 'Y' }, media: [] }] })
ok(loadState().submissions.some((s) => s.id === 'sub-1') && loadState().submissions.some((s) => s.id === 'sub-2'), 'snapshot preserves existing submission rows')
persistState(E, sample)

// --- multi-event isolation (the riskiest change) ---------------------------
const eventB = {
  version: 1,
  meta: { name: 'Event B' },
  range: { status: 'range_open', updatedAt: 'T' },
  teams: [{ id: 'tb-1', teamNumber: '1', teamName: 'BRAVO', universityName: 'B U', approvedForBroadcast: false, active: true }],
  rockets: [], pads: [], assignments: [], flights: [], media: [],
  submissions: [{ id: 'sub-b1', status: 'pending', fields: {}, media: [] }],
  audit: [],
}
persistState('event-b', eventB)
ok(loadState('irec-2026').teams.length === 2, 'event A intact after event B write (no cross-event wipe)')
ok(loadState('event-b').teams.length === 1 && loadState('event-b').teams[0].teamName === 'BRAVO', 'event B scoped correctly')
ok(loadState('event-b').meta.name === 'Event B', 'event B has its own meta')
ok(loadState('event-b').submissions.length === 1, 'event B submissions scoped')
// re-persisting A must not touch B, and B preserve-merge stays event-scoped
persistState(E, { ...sample, teams: [sample.teams[0]] })
ok(loadState('event-b').teams.length === 1, 'event B untouched by event A re-persist')
ok(loadState('irec-2026').submissions.some((x) => x.id === 'sub-1') && !loadState('irec-2026').submissions.some((x) => x.id === 'sub-b1'), "event A preserve-merge doesn't pull event B rows")
persistState(E, sample)

const { signToken } = await import('./auth.mjs')
const staff = { id: 'staff', email: 'staff@example.com', active: true }
upsertUser(staff)
upsertMembership({ id: 'm-staff', userId: 'staff', role: 'eventAdmin', eventId: E, status: 'active' })

// REST handlers (mock req/res)
const mock = (method, pathname, body) => {
	const req = {
		method,
		headers: { authorization: `Bearer ${signToken(staff)}`, 'if-match': String(loadState().version) },
		on(ev, cb) {
			if (ev === 'data' && body != null) cb(typeof body === 'string' ? body : JSON.stringify(body))
			if (ev === 'end') cb()
		},
	}
	let out = { status: 0, body: null }
	const res = { setHeader() {}, set statusCode(v) { out.status = v }, get statusCode() { return out.status }, end(s) { out.body = s ? JSON.parse(s) : null } }
	return { req, res, out, url: new URL(`http://x${pathname}`) }
}
const call = async (method, pathname, body) => {
	const m = mock(method, pathname, body)
	const handled = await handleDbHttp(m.req, m.res, m.url)
	return { handled, ...m.out }
}

ok((await call('GET', '/api/db/teams')).body.length === 2, 'GET /api/db/teams lists rows')
ok((await call('GET', '/api/db/teams/team-2')).body.teamName === 'GRT', 'GET /api/db/teams/:id')
ok((await call('POST', '/api/db/teams', { id: 'team-9', teamName: 'NEW', teamNumber: '9' })).body.ok, 'POST upserts')
ok((await call('GET', '/api/db/teams')).body.length === 3, 'list reflects POST')
ok((await call('PATCH', '/api/db/teams/team-9', { teamName: 'RENAMED' })).body.row.teamName === 'RENAMED', 'PATCH merges')
ok((await call('DELETE', '/api/db/teams/team-9')).body.ok === true, 'DELETE removes')
ok((await call('GET', '/api/db/teams')).body.length === 2, 'list reflects DELETE')
ok((await call('GET', '/api/db/events')).body.some((e) => e.id === 'irec-2026'), 'GET /api/db/events lists the registry (unscoped)')
ok((await call('GET', '/api/db/events')).body.some((e) => e.id === 'event-b'), 'registry includes event B')
ok((await call('GET', '/api/db/teams')).body.every((t) => t.eventId === 'irec-2026'), 'GET /api/db/teams is event-scoped to the active event')
ok((await call('GET', '/api/db/state')).body.teams.length === 2, 'GET /api/db/state returns full state')
ok((await call('PUT', '/api/db/state', { ...sample, version: 99 })).body.version === 99, 'PUT /api/db/state persists snapshot')
ok(loadState().version === 99, 'PUT persisted (version 99)')
ok((await call('PATCH', '/api/db/state', { ops: [{ e: 'teams', id: 'team-2', p: ['teamName'], v: 'PATCHED' }] })).body.version === 100, 'PATCH /api/db/state applies a field change')
ok((await call('GET', '/api/db/changes?since=99')).body.ops[0].v === 'PATCHED', 'GET /api/db/changes reports it')

// durability across a fresh process
const out = execFileSync('node', ['-e', `import(${JSON.stringify(new URL('./db.mjs', import.meta.url).href)}).then(m=>{const s=m.loadState();console.log(s.teams.length+'|'+s.version)})`], {
	env: { ...process.env, EVENT_DB_PATH: DB },
	encoding: 'utf8',
}).trim()
ok(out === '2|100', `durable across a fresh process (read back: ${out})`)

console.log(`\n${pass} passed, ${fail} failed\n`)
process.exit(fail === 0 ? 0 : 1)
