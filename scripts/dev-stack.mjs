#!/usr/bin/env node
/**
 * Local copy of the real production stack for testing: built SPA + Worker + D1.
 *
 *   node scripts/dev-stack.mjs --port 8801 --state <event-state.json> [--dir .stack] [--reset] [--no-build]
 *
 * Applies every migration, seeds the event from a saved /api/db/state JSON file
 * and creates one account per role. Session tokens are written to
 * <dir>/tokens.json so browser tests can sign in without email. Nothing here
 * talks to production. Keep event snapshots outside the repo: they hold contacts.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const flag = (name) => process.argv.includes(`--${name}`);
const port = Number(arg('port', 8801));
const dir = resolve(root, arg('dir', '.stack'));
const stateFile = arg('state');
const SECRET = 'local-stack-secret-not-for-deployment';
const ROLES = ['superAdmin', 'eventAdmin', 'rso', 'launchOps', 'padManager', 'queueManager', 'livestream', 'judge', 'registration', 'viewer'];
const wrangler = join(root, 'node_modules/wrangler/bin/wrangler.js');
const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' };
const run = (args) => {
  const r = spawnSync(process.execPath, args, { cwd: root, env, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) { console.error(r.stdout, r.stderr); process.exit(1); }
  return r.stdout;
};

if (flag('reset')) rmSync(dir, { recursive: true, force: true });
const fresh = !existsSync(join(dir, 'tokens.json'));
mkdirSync(dir, { recursive: true });
if (!flag('no-build')) run([join(root, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'error']);

if (fresh) {
  run([wrangler, 'd1', 'migrations', 'apply', 'rocket-broadcast', '--local', '--persist-to', dir]);
  const now = new Date().toISOString();
  const q = (v) => v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replaceAll("'", "''")}'`;
  const sql = [];
  const tokens = {};
  for (const role of ROLES) {
    const user = { id: `usr-${role.toLowerCase()}`, email: `${role.toLowerCase()}@example.com`, displayName: role, kind: 'org', active: true, createdAt: now };
    const m = { id: `mem-${role}`, userId: user.id, role, eventId: role === 'superAdmin' ? null : 'irec-2026', status: 'active', createdAt: now };
    sql.push(`INSERT OR REPLACE INTO users(id,email,kind,active,doc) VALUES(${q(user.id)},${q(user.email)},'org',1,${q(JSON.stringify(user))});`);
    sql.push(`INSERT OR REPLACE INTO memberships(id,userId,eventId,role,doc) VALUES(${q(m.id)},${q(m.userId)},${q(m.eventId)},${q(role)},${q(JSON.stringify(m))});`);
    const body = Buffer.from(JSON.stringify({ sub: user.id, email: user.email, exp: Math.floor(Date.now() / 1000) + 30 * 86400 })).toString('base64url');
    tokens[role] = `${body}.${createHmac('sha256', SECRET).update(body).digest('base64url')}`;
  }
  writeFileSync(join(dir, 'accounts.sql'), sql.join('\n'));
  run([wrangler, 'd1', 'execute', 'rocket-broadcast', '--local', '--persist-to', dir, '--file', join(dir, 'accounts.sql')]);
  writeFileSync(join(dir, 'tokens.json'), JSON.stringify(tokens, null, 2));
}

const child = spawn(process.execPath, [wrangler, 'dev', '--port', String(port), '--persist-to', dir, '--var', `AUTH_SECRET:${SECRET}`, '--show-interactive-dev-session=false'], { cwd: root, env, stdio: 'inherit' });
process.on('SIGINT', () => child.kill());
process.on('SIGTERM', () => child.kill());
child.on('exit', (code) => process.exit(code ?? 0));

const base = `http://localhost:${port}`;
for (let i = 0; i < 120; i++) { try { if ((await fetch(`${base}/api/db/events`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
if (fresh && stateFile) {
  const state = JSON.parse(readFileSync(resolve(stateFile), 'utf8'));
  const tokens = JSON.parse(readFileSync(join(dir, 'tokens.json'), 'utf8'));
  const current = await (await fetch(`${base}/api/db/state?event=${state.eventId}`)).json();
  const version = current.version ?? 1;
  const res = await fetch(`${base}/api/db/state?event=${state.eventId}`, { method: 'PUT', headers: { Authorization: `Bearer ${tokens.superAdmin}`, 'Content-Type': 'application/json', 'If-Match': String(version) }, body: JSON.stringify({ ...state, version: Math.max(state.version, version + 1) }) });
  console.log(`[stack] seeded ${state.eventId}: ${res.status} ${await res.text()}`);
}
console.log(`[stack] ready ${base}`);
