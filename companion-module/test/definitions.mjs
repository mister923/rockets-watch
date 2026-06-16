/**
 * Unit test for the module's definition + callback logic, without the Companion
 * IPC host. Drives the InstanceBase subclass's init* methods against a stub
 * `self`, then asserts the action/feedback/variable/preset shapes and exercises
 * a couple of callbacks (cue building + feedback evaluation).
 *
 *   node test/definitions.mjs
 */
import { RocketInstance } from '../src/instance.js'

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

const sent = []
const captured = { actions: null, feedbacks: null, variables: null, varValues: {}, presets: null }

// inherit the real choice-builder/init methods from the prototype, but shadow
// the InstanceBase IPC methods (setActionDefinitions etc.) with capturing stubs.
const self = Object.assign(Object.create(RocketInstance.prototype), {
	catalog: [
		{ id: 'lower-third-team', displayName: 'Lower Third', thumbnail: '🏷️', variants: [{ id: 'full', displayName: 'Full' }], defaultVariant: 'full', layer: 'lower' },
		{ id: 'time-bug', displayName: 'World Clock', thumbnail: '🕑', variants: [{ id: 'default', displayName: 'Std' }], defaultVariant: 'default', layer: 'clock' },
	],
	entities: {
		teams: [{ id: 't1', teamNumber: '042', teamName: 'ASTRA', division: '30K SRAD' }],
		pads: [{ id: 'p1', label: 'A', displayName: 'PAD A', status: 'ready' }],
		flights: [{ id: 'f1', teamId: 't1', status: 'recovered' }],
		divisions: ['30K SRAD'],
	},
	liveLayers: [{ layer: 'lower', templateId: 'lower-third-team', variant: 'full', phase: 'hold' }],
	relayStatus: 'connected',
	api: { sendCue: async (m) => sent.push(m) },
	setActionDefinitions: (d) => (captured.actions = d),
	setFeedbackDefinitions: (d) => (captured.feedbacks = d),
	setVariableDefinitions: (d) => (captured.variables = d),
	setVariableValues: (v) => Object.assign(captured.varValues, v),
	setPresetDefinitions: (d) => (captured.presets = d),
	checkFeedbacks: () => {},
})

console.log('\nRocket Broadcast — Companion module definition test\n')

self.initActions()
self.initFeedbacks()
self.initVariables()
self.initPresets()
self.updateLayerVariables()

// actions
const a = captured.actions
ok(a && a.take_graphic && a.animate_out && a.clear && a.set_background && a.safe_guides, 'core actions defined')
ok(a.rocket_intro && a.rocket_hold && a.rocket_launch && a.reset_overlay && a.update_live, 'rocket + update actions defined')
const takeOpts = a.take_graphic.options.map((o) => o.id)
ok(['template', 'variant', 'layer', 'team', 'pad', 'flight', 'division', 'metric', 'autoYield'].every((k) => takeOpts.includes(k)), 'take_graphic exposes template/layer/binding/autoYield options')
const tplChoices = a.take_graphic.options.find((o) => o.id === 'template').choices
ok(tplChoices.some((c) => c.id === 'time-bug'), 'template dropdown built from catalog')

// take callback builds a RESOLVE cue with the binding + auto layer
await a.take_graphic.callback({ options: { template: 'lower-third-team', variant: 'full', layer: 'auto', team: 't1', pad: '', flight: '', division: '', metric: 'actual', autoYield: true } })
const cue = sent.at(-1)
ok(cue?.type === 'RESOLVE_GRAPHIC' && cue.payload.mode === 'take', 'take_graphic sends RESOLVE_GRAPHIC take')
ok(cue.payload.templateId === 'lower-third-team' && cue.payload.binding.teamId === 't1', 'cue carries template + bound teamId')
ok(cue.payload.layer === undefined && cue.payload.noAutoYield === false, 'layer "auto" → undefined (controller suggests); autoYield on')

await a.clear.callback({ options: { layer: 'all' } })
ok(sent.at(-1)?.type === 'CLEAR_OVERLAY' && !sent.at(-1).payload, 'clear ALL → CLEAR_OVERLAY with no layer')
await a.animate_out.callback({ options: { layer: 'clock' } })
ok(sent.at(-1)?.type === 'ANIMATE_OUT' && sent.at(-1).payload.layer === 'clock', 'animate_out targets the chosen layer')

// feedbacks
const f = captured.feedbacks
ok(f.layer_live?.type === 'boolean' && f.template_live?.type === 'boolean', 'boolean feedbacks defined')
ok(f.layer_live.callback({ options: { layer: 'lower' } }) === true, 'layer_live true for a live layer')
ok(f.layer_live.callback({ options: { layer: 'primary' } }) === false, 'layer_live false for an idle layer')
ok(f.template_live.callback({ options: { template: 'lower-third-team' } }) === true, 'template_live true when template is on air')

// variables
ok(captured.variables.some((v) => v.variableId === 'live_layer_count') && captured.variables.some((v) => v.variableId === 'relay_status'), 'variables defined')
ok(captured.varValues.live_layer_count === 1 && captured.varValues.live_layers === 'lower', 'variable values reflect live layers')

// presets
const p = captured.presets
ok(p.rocket_intro && p.clear_all && p['take_lower-third-team'], 'control + per-template take presets defined')
ok(p['take_lower-third-team'].feedbacks?.[0]?.feedbackId === 'template_live', 'graphic preset wired with template_live feedback')

console.log(`\n${pass} passed, ${fail} failed\n`)
process.exit(fail === 0 ? 0 : 1)
