import WebSocket from 'ws'

/**
 * Talks to the Rocket Broadcast cue relay:
 *  - HTTP  GET /api/cue?cue=<json>     → inject a cue (TAKE/RESOLVE/ANIMATE_OUT…)
 *  - HTTP  GET /api/catalog|state      → templates + teams/pads/flights/divisions
 *  - WS    /cues                       → live GRAPHIC_REPORT for feedbacks/variables
 *
 * On the public site every cue needs a button key, made on its /companion page
 * by somebody with the Livestream role. The key goes in a header, not the address.
 *
 * The relay is app.rockets.watch (port 443), the Vite dev/preview server (port 5173) or the standalone
 * cue-server (port 7777). WS reconnects with backoff.
 */
export class RelayApi {
	constructor(host, port, logger, key) {
		this.host = String(host).trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '')
		this.port = port
		this.headers = key ? { Authorization: `Bearer ${String(key).trim()}` } : {}
		this.log = logger || (() => {})
		this.ws = null
		this.disposed = false
		this.retry = 1000
		this.retryTimer = null
		this.onMessage = null
		this.onStatus = null
	}

	base() {
		return this.port === 443 ? `https://${this.host}` : `http://${this.host}:${this.port}`
	}
	wsUrl() {
		return `${this.base().replace(/^http/, 'ws')}/cues`
	}

	async sendCue(msg) {
		const url = `${this.base()}/api/cue?cue=${encodeURIComponent(JSON.stringify(msg))}`
		const res = await fetch(url, { headers: this.headers })
		if (res.status === 401) throw new Error('The button key is missing or turned off. Make a new one on the Companion page.')
		if (res.status === 403) throw new Error('The account behind this button key no longer has the Livestream role.')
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
			this.ws = new WebSocket(this.wsUrl(), { headers: this.headers })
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
