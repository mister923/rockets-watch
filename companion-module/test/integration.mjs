/**
 * Integration test for the Companion module against a live cue relay.
 *
 * Exercises the module's REAL api client (src/api.js) + the relay contract end
 * to end. Requires the dev server running AND /controller + /overlay open in a
 * browser (controller = catalog announce + resolver + event state; overlay =
 * renderer + GRAPHIC_REPORT). Run via test/run.sh which sets that up.
 *
 *   RELAY_PORT=5174 node test/integration.mjs
 */
import { RelayApi } from '../src/api.js'

const PORT = Number(process.env.RELAY_PORT || 5174)
const HOST = process.env.RELAY_HOST || '127.0.0.1'

let pass = 0
let fail = 0
const ok = (cond, msg) => {
	if (cond) {
		pass++
		console.log(`  ✓ ${msg}`)
	} else {
		fail++
		console.log(`  ✗ ${msg}`)
	}
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const api = new RelayApi(HOST, PORT, () => {})

// collect GRAPHIC_REPORT frames the overlay emits
const reports = []
api.onMessage = (msg) => {
	if (msg.type === 'GRAPHIC_REPORT') reports.push(msg.payload.layers || [])
}
api.connect()

console.log(`\nRocket Broadcast — Companion module integration test  (relay ${HOST}:${PORT})\n`)

// 1. catalog endpoint (from CATALOG_ANNOUNCE)
let catalog = []
for (let i = 0; i < 10 && catalog.length === 0; i++) {
	const c = await api.getJson('/api/catalog').catch(() => null)
	catalog = c?.catalog ?? []
	if (catalog.length === 0) await sleep(500)
}
ok(catalog.length > 0, `/api/catalog returns templates (${catalog.length})`)
ok(
	catalog.some((t) => t.id === 'lower-third-team') && catalog.some((t) => t.id === 'launch-lineup-board'),
	'catalog includes known templates',
)
ok(catalog.every((t) => t.layer && Array.isArray(t.variants)), 'catalog entries carry layer + variants')

// 2. state endpoint (from EVENT_STATE_SYNC)
let state = { teams: [], pads: [], divisions: [] }
for (let i = 0; i < 10 && state.teams.length === 0; i++) {
	const s = await api.getJson('/api/state').catch(() => null)
	if (s) state = s
	if (state.teams.length === 0) await sleep(500)
}
ok(state.teams.length > 0, `/api/state returns teams (${state.teams.length})`)
ok(state.pads.length > 0, `/api/state returns pads (${state.pads.length})`)
const team = state.teams[0]

// 3. WS connected
await sleep(800)
ok(api.ws && api.ws.readyState === 1, 'WebSocket connected to /cues')

// 4. take a lower-third for a real team via the module's RESOLVE path → controller resolves → overlay renders
reports.length = 0
await api.sendCue({
	type: 'RESOLVE_GRAPHIC',
	payload: { mode: 'take', templateId: 'lower-third-team', variant: 'full', binding: { teamId: team.id }, layer: 'lower' },
})
await sleep(2000)
const sawLower = reports.some((layers) => layers.some((l) => l.layer === 'lower' && l.templateId === 'lower-third-team'))
ok(sawLower, 'RESOLVE take → overlay reports lower-third on layer "lower"')

// 5. lock a second layer (clock) — both should be live at once
await api.sendCue({ type: 'TAKE_GRAPHIC', payload: { templateId: 'time-bug', layer: 'clock' } })
await sleep(1500)
const last = reports[reports.length - 1] || []
ok(
	last.some((l) => l.layer === 'lower') && last.some((l) => l.layer === 'clock'),
	'two layers locked on at once (lower + clock)',
)

// 6. animate out one layer, the other stays
reports.length = 0
await api.sendCue({ type: 'ANIMATE_OUT', payload: { layer: 'lower' } })
await sleep(1200)
const afterOut = reports[reports.length - 1] || []
ok(!afterOut.some((l) => l.layer === 'lower') && afterOut.some((l) => l.layer === 'clock'), 'animate out "lower" leaves "clock" up')

// 7. clear all
await api.sendCue({ type: 'CLEAR_OVERLAY' })
await sleep(800)

api.dispose()
console.log(`\n${pass} passed, ${fail} failed\n`)
process.exit(fail === 0 ? 0 : 1)
