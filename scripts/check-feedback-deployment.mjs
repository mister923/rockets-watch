// Read-only production smoke check. No messages, email, or event writes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const base = 'https://app.rockets.watch';
for (const path of ['/login', '/salvo', '/freq', '/reports/jim-feedback/']) {
  const response = await fetch(base + path); assert.equal(response.status, 200, path);
  const body = await response.text();
  if (path.includes('/reports/')) assert.equal(new Set([...body.matchAll(/id="(J\d{2})"/g)].map((m) => m[1])).size, 67);
  console.log(`PASS ${path}: HTTP 200`);
}
for (const path of ['/api/db/users', '/api/db/memberships', '/api/db/invites', '/api/auth/me']) {
  assert.equal((await fetch(base + path)).status, 401, path);
  console.log(`PASS ${path}: anonymous HTTP 401`);
}
const before = JSON.parse(readFileSync('.gstack/irec-before-feedback.json', 'utf8').replace(/^\uFEFF/, ''));
const response = await fetch(`${base}/api/db/state?event=irec-2026`); assert.equal(response.status, 200);
const after = await response.json();
const byId = (a) => [...a].sort((x, y) => x.id.localeCompare(y.id));
for (const entity of ['teams', 'rockets', 'pads', 'assignments', 'flights']) {
  assert.deepEqual(byId(after[entity]), byId(before[entity]), entity);
  console.log(`PASS ${entity}: ${after[entity].length} records unchanged`);
}
const html = await (await fetch(base + '/login')).text();
const localHtml = readFileSync('dist/index.html', 'utf8');
const asset = /src="([^"]+\/assets\/[^\"]+\.js)"/.exec(localHtml)?.[1] ?? /src="(\/assets\/[^\"]+\.js)"/.exec(localHtml)?.[1];
assert.ok(asset && html.includes(asset));
assert.equal((await fetch(base + asset)).status, 200);
console.log(`PASS deployed client matches local production build: ${asset}`);
