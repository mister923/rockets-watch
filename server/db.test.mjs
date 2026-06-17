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

const { loadState, persistState, handleDbHttp } = await import('./db.mjs')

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

persistState(sample)
const s = loadState()
ok(s && s.version === 3, 'version round-trips')
ok(s.teams.length === 2 && s.teams[0].teamName === 'GRT', 'teams round-trip')
ok(Array.isArray(s.teams[0].members) && s.teams[0].members[0].name === 'A', 'nested JSON (members) round-trips')
ok(s.teams[0].approvedForBroadcast === true, 'boolean round-trips')
ok(s.meta.name === 'ROCKETS 2026' && s.range.windKt === 11, 'meta + range round-trip')
ok(s.flights[0].officialAltitudeFt === 10342, 'flight promoted column intact')

// re-persist replaces (no duplicates)
persistState({ ...sample, teams: [sample.teams[0]] })
ok(loadState().teams.length === 1, 'persist replaces (snapshot semantics, no dupes)')
persistState(sample)
persistState({ ...sample, submissions: [{ id: 'sub-2', status: 'pending', fields: { teamName: 'Y' }, media: [] }] })
ok(loadState().submissions.some((s) => s.id === 'sub-1') && loadState().submissions.some((s) => s.id === 'sub-2'), 'snapshot preserves existing submission rows')
persistState(sample)

// REST handlers (mock req/res)
const mock = (method, pathname, body) => {
	const req = {
		method,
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
ok((await call('GET', '/api/db/state')).body.teams.length === 2, 'GET /api/db/state returns full state')
ok((await call('PUT', '/api/db/state', { ...sample, version: 7 })).body.version === 7, 'PUT /api/db/state persists snapshot')
ok(loadState().version === 7, 'PUT persisted (version 7)')

// durability across a fresh process
const out = execFileSync('node', ['-e', `import('${process.cwd()}/server/db.mjs').then(m=>{const s=m.loadState();console.log(s.teams.length+'|'+s.version)})`], {
	env: { ...process.env, EVENT_DB_PATH: DB },
	encoding: 'utf8',
}).trim()
ok(out === '2|7', `durable across a fresh process (read back: ${out})`)

console.log(`\n${pass} passed, ${fail} failed\n`)
process.exit(fail === 0 ? 0 : 1)
