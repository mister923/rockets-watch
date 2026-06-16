import WebSocket from 'ws'

/**
 * Talks to the Rocket Broadcast cue relay:
 *  - HTTP  GET /api/cue?cue=<json>     → inject a cue (TAKE/RESOLVE/ANIMATE_OUT…)
 *  - HTTP  GET /api/catalog|state      → templates + teams/pads/flights/divisions
 *  - WS    /cues                       → live GRAPHIC_REPORT for feedbacks/variables
 *
 * The relay is the Vite dev/preview server (port 5173) or the standalone
 * cue-server (port 7777). WS reconnects with backoff.
 */
export class RelayApi {
	constructor(host, port, logger) {
		this.host = host
		this.port = port
		this.log = logger || (() => {})
		this.ws = null
		this.disposed = false
		this.retry = 1000
		this.retryTimer = null
		this.onMessage = null
		this.onStatus = null
	}

	base() {
		return `http://${this.host}:${this.port}`
	}
	wsUrl() {
		return `ws://${this.host}:${this.port}/cues`
	}

	async sendCue(msg) {
		const url = `${this.base()}/api/cue?cue=${encodeURIComponent(JSON.stringify(msg))}`
		const res = await fetch(url)
		if (!res.ok) throw new Error(`cue ${res.status}`)
		return res.json().catch(() => ({}))
	}

	async getJson(path) {
		const res = await fetch(`${this.base()}${path}`)
		if (!res.ok) throw new Error(`${path} ${res.status}`)
		return res.json()
	}

	connect() {
		if (this.disposed) return
		try {
			this.ws = new WebSocket(this.wsUrl())
		} catch (e) {
			this.scheduleRetry()
			return
		}
		this.ws.on('open', () => {
			this.retry = 1000
			if (this.onStatus) this.onStatus('connected')
		})
		this.ws.on('message', (data) => {
			try {
				const env = JSON.parse(String(data))
				if (env && env.msg && this.onMessage) this.onMessage(env.msg)
			} catch {
				/* ignore non-JSON frames */
			}
		})
		this.ws.on('close', () => {
			if (this.onStatus) this.onStatus('disconnected')
			this.scheduleRetry()
		})
		this.ws.on('error', () => {
			try {
				this.ws.close()
			} catch {
				/* noop */
			}
		})
	}

	scheduleRetry() {
		if (this.disposed || this.retryTimer) return
		this.retryTimer = setTimeout(() => {
			this.retryTimer = null
			this.connect()
		}, this.retry)
		this.retry = Math.min(this.retry * 1.5, 10000)
	}

	dispose() {
		this.disposed = true
		if (this.retryTimer) clearTimeout(this.retryTimer)
		try {
			if (this.ws) this.ws.close()
		} catch {
			/* noop */
		}
	}
}
