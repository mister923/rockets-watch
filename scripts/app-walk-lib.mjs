/** Shared by the page walk and the feature flows: which stack, who is signed in, what the browser complained about. */
import { createHmac } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

export const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
export const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
export const flag = (name) => process.argv.includes(`--${name}`);
export const BASE = arg('base', 'http://localhost:8813').replace(/\/$/, '');
if (!['localhost', '127.0.0.1'].includes(new URL(BASE).hostname)) { console.error('test:app only runs against a local stack'); process.exit(2); }
const tokensPath = resolve(root, arg('tokens', '.stack/tokens.json'));
if (!existsSync(tokensPath)) { console.error(`no tokens at ${tokensPath}; start scripts/dev-stack.mjs first`); process.exit(2); }
export const tokens = JSON.parse(readFileSync(tokensPath, 'utf8'));
export const GATE = readFileSync(join(root, 'src/lib/gate.ts'), 'utf8').match(/GATE_HASH\s*=\s*'([0-9a-f]{64})'/)?.[1] ?? '';

/** A real team captain session, minted with the local stack's published test secret. */
export async function captainToken() {
  const headers = { Authorization: `Bearer ${tokens.superAdmin}`, 'Content-Type': 'application/json' };
  const state = await (await fetch(`${BASE}/api/db/state?event=irec-2026`, { headers })).json();
  const team = state.teams.find((t) => state.rockets.some((r) => r.teamId === t.id && r.ork)) ?? state.teams[0];
  const now = new Date().toISOString();
  const post = async (entity, row) => {
    const res = await fetch(`${BASE}/api/db/${entity}?event=irec-2026`, { method: 'POST', headers, body: JSON.stringify(row) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`could not create the test captain (${entity}: ${res.status} ${JSON.stringify(data)})`);
    return data.row ?? row;
  };
  const user = await post('users', { email: 'walk-captain@example.com', displayName: 'Walk Captain', kind: 'team', active: true, createdAt: now });
  await post('memberships', { id: `mem-${user.id}`, userId: user.id, role: 'teamCaptain', eventId: 'irec-2026', teamId: team.id, status: 'active', createdAt: now });
  const secret = readFileSync(join(root, 'scripts/dev-stack.mjs'), 'utf8').match(/const SECRET = '([^']+)'/)[1];
  const body = Buffer.from(JSON.stringify({ sub: user.id, email: user.email, exp: Math.floor(Date.now() / 1000) + 86400 })).toString('base64url');
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
}

export async function openAs(browser, role, { theme = 'dark', viewport = { width: 1366, height: 768 } } = {}) {
  const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
  await context.addInitScript(([token, t, gate]) => {
    if (gate) localStorage.setItem('rw-gate-v1', gate);
    if (token) localStorage.setItem('rw-auth-token', token);
    localStorage.setItem('rockets.theme', t);
    // Coach-mark tours are a first-visit popover; the walk is about the page.
    for (const id of ['manage-console', 'judge-overview', 'judge-score', 'team-inbox']) localStorage.setItem(`rw-coach-${id}`, '1');
  }, [role ? tokens[role] : null, theme, GATE]);
  // A state snapshot carries no uploaded files, so stand in for the ones it misses.
  await context.route('**/api/files/**', async (route) => {
    const res = await route.fetch().catch(() => null);
    if (res && res.status() !== 404) return route.fulfill({ response: res });
    return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="#48607a"/><circle cx="320" cy="200" r="80" fill="#9fb4c8"/><rect x="200" y="300" width="240" height="180" fill="#9fb4c8"/></svg>' });
  });
  return context;
}

/** Collect everything the browser complains about while `page` is open. */
export function watch(page, sink) {
  page.on('pageerror', (e) => sink(`page error: ${e.message.slice(0, 200)}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) sink(`console: ${m.text().slice(0, 200)}`); });
  page.on('response', (r) => { if (r.status() >= 400) sink(`HTTP ${r.status()} ${r.request().method()} ${r.url().replace(BASE, '').slice(0, 120)}`); });
  page.on('requestfailed', (r) => { const why = r.failure()?.errorText ?? ''; if (!/ERR_ABORTED/.test(why)) sink(`request failed ${why} ${r.url().replace(BASE, '').slice(0, 120)}`); });
}

export const launch = () => chromium.launch({ channel: 'msedge', headless: true, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
