import { InstanceBase, InstanceStatus, combineRgb } from '@companion-module/base'
import { RelayApi } from './api.js'

const LAYER_CHOICES = ['auto', 'primary', 'lower', 'side', 'bug', 'clock', 'weather', 'alert', 'full'].map((l) => ({
	id: l,
	label: l,
}))
const LAYER_CHOICES_NOAUTO = LAYER_CHOICES.filter((c) => c.id !== 'auto')
const BG_CHOICES = ['transparent', 'chroma-green', 'chroma-magenta', 'dev-dark', 'dev-gradient'].map((m) => ({ id: m, label: m }))
const METRIC_CHOICES = [
	{ id: 'actual', label: 'Achieved altitude' },
	{ id: 'expected', label: 'Target altitude' },
	{ id: 'score', label: 'Score' },
]

const FALLBACK_TEMPLATES = [
	{ id: 'rocket-intro', displayName: 'Rocket Intro (3D)', variants: [{ id: 'default', displayName: 'Hero' }], defaultVariant: 'default', layer: 'primary' },
	{ id: 'launch-lineup-board', displayName: 'Launch Lineup Board', variants: [{ id: 'broadcast', displayName: 'Broadcast' }], defaultVariant: 'broadcast', layer: 'primary' },
	{ id: 'lower-third-team', displayName: 'Lower Third — Team ID', variants: [{ id: 'full', displayName: 'Full' }], defaultVariant: 'full', layer: 'lower' },
	{ id: 'weather-full', displayName: 'Weather — Full Report', variants: [{ id: 'default', displayName: 'Standard' }], defaultVariant: 'default', layer: 'primary' },
	{ id: 'time-bug', displayName: 'World Clock', variants: [{ id: 'default', displayName: 'Standard' }], defaultVariant: 'default', layer: 'clock' },
]

const RED = combineRgb(176, 32, 32)
const WHITE = combineRgb(255, 255, 255)
const BLACK = combineRgb(0, 0, 0)

export class RocketInstance extends InstanceBase {
	async init(config) {
		this.config = config
		this.catalog = FALLBACK_TEMPLATES
		this.entities = { teams: [], pads: [], flights: [], divisions: [] }
		this.liveLayers = []
		this.relayStatus = 'connecting'

		this.updateStatus(InstanceStatus.Connecting)

		this.api = new RelayApi(config.host || '127.0.0.1', Number(config.port) || 5173, (m) => this.log('debug', m), config.key)
		this.api.onStatus = (s) => {
			this.relayStatus = s
			this.updateStatus(s === 'connected' ? InstanceStatus.Ok : InstanceStatus.Disconnected, s === 'connected' ? undefined : 'relay link down')
			this.setVariableValues({ relay_status: s })
		}
		this.api.onMessage = (msg) => this.onRelayMessage(msg)
		this.api.connect()

		await this.refreshInfo()
		this.initActions()
		this.initFeedbacks()
		this.initVariables()
		this.initPresets()

		this.pollTimer = setInterval(() => this.refreshInfo(), 15000)
	}

	async configUpdated(config) {
		this.config = config
		if (this.pollTimer) clearInterval(this.pollTimer)
		if (this.api) this.api.dispose()
		await this.init(config)
	}

	async destroy() {
		if (this.pollTimer) clearInterval(this.pollTimer)
		if (this.api) this.api.dispose()
	}

	getConfigFields() {
		return [
			{
				type: 'static-text',
				id: 'info',
				width: 12,
				label: 'Rocket Broadcast Graphics',
				value:
					'For the live site use host app.rockets.watch, port 443 and a button key from its Companion page. For local use, point this at the Vite dev/preview server (port 5173) or the standalone cue-server (port 7777). Keep the /controller page open so data-bound graphics resolve against live event state.',
			},
			{ type: 'textinput', id: 'host', label: 'Relay host', width: 6, default: '127.0.0.1' },
			{ type: 'number', id: 'port', label: 'Relay port', width: 6, default: 5173, min: 1, max: 65535 },
			{ type: 'textinput', id: 'key', label: 'Button key', width: 12, default: '' },
		]
	}

	// ---- live data ---------------------------------------------------------

	async refreshInfo() {
		try {
			const [cat, st] = await Promise.all([
				this.api.getJson('/api/catalog').catch(() => null),
				this.api.getJson('/api/state').catch(() => null),
			])
			let changed = false
			if (cat && Array.isArray(cat.catalog) && cat.catalog.length && JSON.stringify(cat.catalog) !== JSON.stringify(this.catalog)) {
				this.catalog = cat.catalog
				changed = true
			}
			if (st) {
				const next = { teams: st.teams || [], pads: st.pads || [], flights: st.flights || [], divisions: st.divisions || [] }
				if (JSON.stringify(next) !== JSON.stringify(this.entities)) {
					this.entities = next
					changed = true
				}
			}
			if (changed) {
				this.initActions()
				this.initFeedbacks()
				this.initPresets()
			}
			if ((cat || st) && this.relayStatus !== 'connected') this.updateStatus(InstanceStatus.Ok)
		} catch {
			/* keep last status */
		}
	}

	onRelayMessage(msg) {
		if (msg.type === 'GRAPHIC_REPORT') {
			this.liveLayers = msg.payload.layers || []
			this.updateLayerVariables()
			this.checkFeedbacks('layer_live', 'template_live')
		}
	}

	layerForTemplate(templateId) {
		const c = this.catalog.find((t) => t.id === templateId)
		return c?.layer || 'primary'
	}

	// ---- choices -----------------------------------------------------------

	templateChoices() {
		return this.catalog.map((c) => ({ id: c.id, label: `${c.thumbnail ? c.thumbnail + ' ' : ''}${c.displayName}` }))
	}
	variantChoices() {
		const seen = new Map()
		for (const c of this.catalog) for (const v of c.variants || []) if (!seen.has(v.id)) seen.set(v.id, v.displayName || v.id)
		return [{ id: '', label: '— default —' }, ...Array.from(seen, ([id, label]) => ({ id, label }))]
	}
	teamChoices() {
		return [{ id: '', label: '— auto / none —' }, ...this.entities.teams.map((t) => ({ id: t.id, label: `#${t.teamNumber} ${t.teamName}` }))]
	}
	padChoices() {
		return [{ id: '', label: '— auto / none —' }, ...this.entities.pads.map((p) => ({ id: p.id, label: `${p.displayName} (${p.status})` }))]
	}
	flightChoices() {
		return [{ id: '', label: '— auto —' }, ...this.entities.flights.map((f) => ({ id: f.id, label: `${f.id} (${f.status})` }))]
	}
	divisionChoices() {
		return [{ id: '', label: '— all —' }, ...this.entities.divisions.map((d) => ({ id: d, label: d }))]
	}

	// ---- actions -----------------------------------------------------------

	initActions() {
		const self = this
		const bindingFields = [
			{ type: 'dropdown', id: 'team', label: 'Team', default: '', choices: this.teamChoices(), allowCustom: true },
			{ type: 'dropdown', id: 'pad', label: 'Pad', default: '', choices: this.padChoices(), allowCustom: true },
			{ type: 'dropdown', id: 'flight', label: 'Flight / Result', default: '', choices: this.flightChoices(), allowCustom: true },
			{ type: 'dropdown', id: 'division', label: 'Division', default: '', choices: this.divisionChoices(), allowCustom: true },
			{ type: 'dropdown', id: 'metric', label: 'Rank by', default: 'actual', choices: METRIC_CHOICES },
		]

		const buildBinding = (o) => {
			const b = {}
			if (o.team) b.teamId = o.team
			if (o.pad) b.padId = o.pad
			if (o.flight) b.flightId = o.flight
			if (o.division) b.division = o.division
			if (o.metric) b.metric = o.metric
			return b
		}
		const resolveLayer = (o) => (o.layer && o.layer !== 'auto' ? o.layer : undefined)

		this.setActionDefinitions({
			take_graphic: {
				name: 'Take graphic to air',
				options: [
					{ type: 'dropdown', id: 'template', label: 'Template', default: this.catalog[0]?.id, choices: this.templateChoices() },
					{ type: 'dropdown', id: 'variant', label: 'Variant', default: '', choices: this.variantChoices(), allowCustom: true },
					{ type: 'dropdown', id: 'layer', label: 'Layer', default: 'auto', choices: LAYER_CHOICES },
					...bindingFields,
					{ type: 'checkbox', id: 'autoYield', label: 'Auto-wipe overlapping bugs', default: true },
				],
				callback: async ({ options }) => {
					await self.api.sendCue({
						type: 'RESOLVE_GRAPHIC',
						payload: {
							mode: 'take',
							templateId: options.template,
							variant: options.variant || undefined,
							binding: buildBinding(options),
							layer: resolveLayer(options),
							noAutoYield: options.autoYield === false,
						},
					})
				},
			},

			update_live: {
				name: 'Update live graphic data',
				options: [
					{ type: 'dropdown', id: 'template', label: 'Template', default: this.catalog[0]?.id, choices: this.templateChoices() },
					{ type: 'dropdown', id: 'variant', label: 'Variant', default: '', choices: this.variantChoices(), allowCustom: true },
					{ type: 'dropdown', id: 'layer', label: 'Layer', default: 'primary', choices: LAYER_CHOICES_NOAUTO },
					...bindingFields,
				],
				callback: async ({ options }) => {
					await self.api.sendCue({
						type: 'RESOLVE_GRAPHIC',
						payload: {
							mode: 'update',
							templateId: options.template,
							variant: options.variant || undefined,
							binding: buildBinding(options),
							layer: options.layer,
						},
					})
				},
			},

			animate_out: {
				name: 'Animate out a layer',
				options: [{ type: 'dropdown', id: 'layer', label: 'Layer', default: 'primary', choices: LAYER_CHOICES_NOAUTO }],
				callback: async ({ options }) => {
					await self.api.sendCue({ type: 'ANIMATE_OUT', payload: { layer: options.layer } })
				},
			},

			clear: {
				name: 'Clear a layer (or all)',
				options: [
					{ type: 'dropdown', id: 'layer', label: 'Layer', default: 'all', choices: [{ id: 'all', label: '— ALL —' }, ...LAYER_CHOICES_NOAUTO] },
				],
				callback: async ({ options }) => {
					if (options.layer === 'all') await self.api.sendCue({ type: 'CLEAR_OVERLAY' })
					else await self.api.sendCue({ type: 'CLEAR_OVERLAY', payload: { layer: options.layer } })
				},
			},

			set_background: {
				name: 'Set overlay background',
				options: [{ type: 'dropdown', id: 'mode', label: 'Mode', default: 'transparent', choices: BG_CHOICES }],
				callback: async ({ options }) => {
					await self.api.sendCue({ type: 'SET_BACKGROUND_MODE', payload: { mode: options.mode } })
				},
			},

			safe_guides: {
				name: 'Toggle safe-area guides',
				options: [
					{
						type: 'dropdown',
						id: 'visible',
						label: 'Guides',
						default: 'true',
						choices: [
							{ id: 'true', label: 'On' },
							{ id: 'false', label: 'Off' },
						],
					},
				],
				callback: async ({ options }) => {
					await self.api.sendCue({ type: 'TOGGLE_SAFE_GUIDES', payload: { visible: options.visible === 'true' } })
				},
			},

			rocket_intro: { name: 'Rocket intro — play', options: [], callback: async () => self.api.sendCue({ type: 'PLAY_INTRO' }) },
			rocket_hold: { name: 'Rocket intro — hold', options: [], callback: async () => self.api.sendCue({ type: 'HOLD' }) },
			rocket_launch: { name: 'Rocket intro — launch out', options: [], callback: async () => self.api.sendCue({ type: 'PLAY_LAUNCH_OUT' }) },
			reset_overlay: { name: 'Reset overlay (clear all)', options: [], callback: async () => self.api.sendCue({ type: 'RESET_OVERLAY' }) },
		})
	}

	// ---- feedbacks ---------------------------------------------------------

	initFeedbacks() {
		const self = this
		this.setFeedbackDefinitions({
			layer_live: {
				type: 'boolean',
				name: 'Layer is on air',
				defaultStyle: { bgcolor: RED, color: WHITE },
				options: [{ type: 'dropdown', id: 'layer', label: 'Layer', default: 'primary', choices: LAYER_CHOICES_NOAUTO }],
				callback: ({ options }) => self.liveLayers.some((l) => l.layer === options.layer),
			},
			template_live: {
				type: 'boolean',
				name: 'Template is on air',
				defaultStyle: { bgcolor: RED, color: WHITE },
				options: [{ type: 'dropdown', id: 'template', label: 'Template', default: this.catalog[0]?.id, choices: this.templateChoices() }],
				callback: ({ options }) => self.liveLayers.some((l) => l.templateId === options.template),
			},
		})
	}

	// ---- variables ---------------------------------------------------------

	initVariables() {
		this.setVariableDefinitions([
			{ variableId: 'relay_status', name: 'Relay link status' },
			{ variableId: 'live_layer_count', name: 'Live layer count' },
			{ variableId: 'live_layers', name: 'Live layers (names)' },
			{ variableId: 'primary_template', name: 'Primary layer template' },
		])
		this.setVariableValues({ relay_status: this.relayStatus })
		this.updateLayerVariables()
	}

	updateLayerVariables() {
		this.setVariableValues({
			live_layer_count: this.liveLayers.length,
			live_layers: this.liveLayers.map((l) => l.layer).join(', ') || 'none',
			primary_template: this.liveLayers.find((l) => l.layer === 'primary')?.templateId || '—',
		})
	}

	// ---- presets -----------------------------------------------------------

	initPresets() {
		const presets = {}
		const ctlBtn = (name, text, actionId, bgcolor) => ({
			type: 'button',
			category: 'Control',
			name,
			style: { text, size: '14', color: WHITE, bgcolor },
			steps: [{ down: [{ actionId, options: {} }], up: [] }],
			feedbacks: [],
		})
		presets['rocket_intro'] = ctlBtn('Rocket Intro', 'ROCKET\\nINTRO', 'rocket_intro', combineRgb(31, 157, 85))
		presets['rocket_hold'] = ctlBtn('Hold', 'HOLD', 'rocket_hold', combineRgb(47, 111, 208))
		presets['rocket_launch'] = ctlBtn('Launch Out', 'LAUNCH\\nOUT', 'rocket_launch', combineRgb(179, 74, 18))
		presets['clear_all'] = {
			type: 'button',
			category: 'Control',
			name: 'Clear All',
			style: { text: 'CLEAR\\nALL', size: '14', color: WHITE, bgcolor: combineRgb(74, 84, 104) },
			steps: [{ down: [{ actionId: 'clear', options: { layer: 'all' } }], up: [] }],
			feedbacks: [],
		}
		presets['bg_green'] = {
			type: 'button',
			category: 'Control',
			name: 'BG Chroma Green',
			style: { text: 'BG\\nGREEN', size: '14', color: BLACK, bgcolor: combineRgb(0, 177, 64) },
			steps: [{ down: [{ actionId: 'set_background', options: { mode: 'chroma-green' } }], up: [] }],
			feedbacks: [],
		}

		// one "take" preset per template, with a live-on-air feedback
		for (const t of this.catalog) {
			presets[`take_${t.id}`] = {
				type: 'button',
				category: 'Graphics',
				name: t.displayName,
				style: { text: `${t.thumbnail ? t.thumbnail + '\\n' : ''}${t.displayName}`, size: '14', color: WHITE, bgcolor: combineRgb(20, 30, 50) },
				steps: [
					{
						down: [
							{
								actionId: 'take_graphic',
								options: { template: t.id, variant: t.defaultVariant || '', layer: 'auto', team: '', pad: '', flight: '', division: '', metric: 'actual', autoYield: true },
							},
						],
						up: [],
					},
				],
				feedbacks: [{ feedbackId: 'template_live', options: { template: t.id }, style: { bgcolor: RED, color: WHITE } }],
			}
		}
		this.setPresetDefinitions(presets)
	}
}

