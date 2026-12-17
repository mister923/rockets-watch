/**
 * Field-level sync: the pure core (with random edits), then the same requests
 * against the Worker and the Node dev server, whose answers must agree.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyOps, deepEqual, diffState, draftOf, historyStep, invalidOp, overwritten } from '../src/eventData/sync/ops.ts';
import { packLog, readLog } from '../src/eventData/sync/server.ts';
import { authorizeOps, scopeFor, scopeKey, teamsOfScope, touchesWithheld, viewState } from '../src/eventData/sync/access.ts';
import { SECRET, startWorker } from './test-event-harness.mjs';

const json = (x) => JSON.parse(JSON.stringify(x));
let passed = 0;
const pass = (what) => { passed++; console.log(`PASS ${what}`); };

// ---- pure core -------------------------------------------------------------

let seed = 1;
const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % n; };
const EV = 'irec-2026';
const fixture = () => ({
  eventId: EV, version: 1,
  meta: { name: 'Test', edition: '2026' }, range: { status: 'range_open', updatedAt: 'T' }, lowerThirds: { people: [{ id: 'lt1', name: 'A' }], onAir: false, updatedAt: 'T' },
  teams: Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, eventId: EV, teamNumber: String(50 + i), teamName: `Team ${i}`, approvedForBroadcast: i % 2 === 0, active: true, joinCode: `J${i}`, contact: { name: `Contact ${i}`, email: `c${i}@example.com` }, members: [{ name: 'M', role: 'Lead', email: 'm@example.com' }], notes: [{ id: `n${i}`, text: 'first', authorUserId: 'rso' }] })),
  rockets: Array.from({ length: 6 }, (_, i) => ({ id: `r${i}`, eventId: EV, teamId: `t${i}`, rocketName: `R${i}`, radios: [{ id: 'x1', mhz: 900 }, { id: 'x2', mhz: 420 }], ork: { stages: [1, 2, { deep: [i] }] } })),
  pads: Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, eventId: EV, label: `A${i}`, status: 'open', ...(i === 3 ? { currentTeamId: 't3' } : {}) })),
  assignments: Array.from({ length: 4 }, (_, i) => ({ id: `a${i}`, eventId: EV, teamId: `t${i}`, status: 'queued', queuePosition: i, opsStamps: { checkInAt: 'T' } })),
  flights: [{ id: 'f0', eventId: EV, teamId: 't0', status: 'nominal', createdAt: '2026-01-01' }],
  media: [{ id: 'm0', eventId: EV, ownerType: 'team', ownerId: 't0', type: 'logo', url: '/x', approvedForBroadcast: true }, { id: 'm1', eventId: EV, ownerType: 'team', ownerId: 't1', type: 'logo', url: '/secret', approvedForBroadcast: false }],
  submissions: [{ id: 's0', eventId: EV, status: 'pending', submittedAt: '2026-01-01', fields: { email: 'sub@example.com' } }],
  audit: [{ id: 'au0', eventId: EV, at: '2026-01-01', actor: 'system', action: 'seed' }],
});
{
  const s = { ...fixture(), teamScores: [{ id: 'ts0', eventId: EV, teamId: 't0' }, { id: 'ts1', eventId: EV, teamId: 't1' }] };
  const captain = [{ userId: 'c', role: 'teamCaptain', eventId: EV, teamId: 't0', status: 'active' }];
  const rowOf = (e, id) => (s[e] ?? []).find((r) => r.id === id);
  const asks = (memberships, ...ops) => authorizeOps({ memberships, userId: 'c' }, EV, ops, rowOf);
  const set = (e, id, p, v) => ({ e, id, p: [].concat(p), v });
  const photo = (v) => ({ e: 'media', id: 'new', p: [], v: { id: 'new', eventId: EV, ownerType: 'team', ownerId: 't0', type: 'team_photo', url: '/api/files/image/a.png', approvedForBroadcast: true, ...v } });
  const yes = [set('teams', 't0', 'teamName', 'New'), set('teams', 't0', 'bio', 'Hi'), set('teams', 't0', 'updatedAt', 'T'), { e: 'teams', id: 't0', p: ['liveVideoUrl'] }, set('teams', 't0', 'videoSubmissionUrl', 'https://youtu.be/x'),
    set('rockets', 'r0', 'payload', 'Cubesat'), photo({}), photo({ ownerType: 'rocket', ownerId: 'r0', type: 'rocket_photo' }), set('teamScores', 'ts0', 'inquiry', { status: 'open', openedAt: 'T', teamMessage: 'Why?' })];
  for (const op of yes) {
    assert.equal(asks(captain, op), null, JSON.stringify(op));
    assert.ok(asks([{ ...captain[0], status: 'pending' }], op), 'a captain who is not confirmed yet');
    assert.ok(asks([{ ...captain[0], role: 'teamMember' }], op), 'a member');
    assert.ok(asks([{ ...captain[0], teamId: 't1' }], op), 'another team');
  }
  const no = [set('teams', 't1', 'teamName', 'X'), set('teams', 't0', 'teamName', ' '), ...['category', 'division', 'motorSubtype', 'approvedForBroadcast', 'joinCode', 'teamNumber', 'active', 'notes'].map((k) => set('teams', 't0', k, 'x')),
    ...['teamId', 'motorType', 'staging', 'expectedAltitude', 'radios'].map((k) => set('rockets', 'r0', k, 'x')), set('rockets', 'r1', 'payload', 'x'), { e: 'teams', id: 't0', p: [] }, set('teams', 't0', 'videoSubmissionUrl', 'javascript:alert(1)'),
    photo({ ownerId: 't1' }), photo({ ownerType: 'rocket', ownerId: 'r1' }), photo({ url: 'https://elsewhere.example/a.png' }), photo({ type: 'other' }), { ...photo({}), id: 'm0' },
    set('teamScores', 'ts1', 'inquiry', { status: 'open' }), set('teamScores', 'ts0', 'inquiry', { status: 'resolved' }), set('teamScores', 'ts0', 'inquiry', { status: 'open', response: 'ok' }), set('teamScores', 'ts0', 'published', true),
    set('pads', 'p0', 'status', 'launched'), set('assignments', 'a0', 'status', 'launched'), set('flights', 'f0', 'status', 'recovered')];
  for (const op of no) assert.ok(asks(captain, op), JSON.stringify(op));
  const own = teamsOfScope(scopeKey(scopeFor(captain, EV)));
  assert.deepEqual(own, ['t0']);
  const link = (id) => set('teams', id, 'videoSubmissionUrl', 'https://youtu.be/x');
  assert.equal(touchesWithheld(link('t0'), rowOf('teams', 't0'), own), false);
  assert.equal(touchesWithheld(link('t1'), rowOf('teams', 't1'), own), true);
  pass('a captain edits their own team, rocket text, photos and score question, and nothing else');
}
const VALUES = ['x', 'y', 7, 0, false, null, '', { a: 1 }, { a: { b: [1, 2] } }, [1, 2], [{ id: 'q1', k: 1 }], [{ id: 'q1', k: 2 }, { id: 'q2' }]];
const LISTS = ['teams', 'rockets', 'pads', 'assignments'];
let made = 0;
function randomEdit(s) {
  const e = LISTS[rnd(LISTS.length)];
  const rows = s[e];
  const row = rows[rnd(Math.max(rows.length, 1))];
  switch (rnd(9)) {
    case 0: rows.push({ id: `new${made++}`, eventId: EV, label: 'N', v: VALUES[rnd(VALUES.length)] }); break;
    case 1: if (rows.length > 2) rows.splice(rows.indexOf(row), 1); break;
    case 2: if (row) delete row[Object.keys(row).filter((k) => !['id', 'eventId'].includes(k))[0]]; break;
    case 3: if (row) (row.notes ??= []).push({ id: `note${made++}`, text: 'hi' }); break;
    case 4: if (row?.radios?.length) row.radios[rnd(row.radios.length)].mhz = rnd(1000); break;
    case 5: if (row?.radios?.length) row.radios.reverse(); break;
    case 6: s.range.windKt = rnd(40); (s.salvoPlan ??= {}).number = rnd(9); break;
    case 7: if (row?.ork) row.ork.stages[2].deep.push(rnd(9)); break;
    default: if (row) row[`k${rnd(4)}`] = json(VALUES[rnd(VALUES.length)]); break;
  }
}
const edited = (s, n = 1 + rnd(6)) => { const d = draftOf(s); for (let i = 0; i < n; i++) randomEdit(d); return d; };

for (let i = 0; i < 4000; i++) {
  const base = fixture();
  for (let k = rnd(5); k > 0; k--) randomEdit(base);
  const frozen = json(base);
  const next = edited(base);
  const ops = json(diffState(base, next));
  for (const op of ops) assert.equal(invalidOp(op, EV), null);
  const applied = applyOps(base, ops);
  assert.deepEqual(json(applied), json(next), 'applying a diff gives the edited state');
  assert.deepEqual(json(base), frozen, 'inputs are not changed');
  assert.ok(deepEqual(json(applyOps(applied, ops)), json(applied)), 'applying twice is the same as once');
  const step = historyStep(base, applied);
  const undone = applyOps(applied, json(step.undo));
  for (const e of LISTS) assert.deepEqual(new Map(json(undone[e]).map((r) => [r.id, r])), new Map(frozen[e].map((r) => [r.id, r])), 'undo restores every row');
}
pass('4000 random edits: diff, apply, repeat and undo');

for (let i = 0; i < 2000; i++) {
  const base = fixture();
  const mine = draftOf(base); mine.teams[rnd(3)].teamName = `mine${i}`; mine.teams[0].notes.push({ id: 'mine', text: 'm' }); mine.pads[0].status = 'closed';
  const theirs = draftOf(base); theirs.teams[3 + rnd(3)].teamName = `theirs${i}`; theirs.teams[0].notes.push({ id: 'theirs', text: 't' }); theirs.teams[0].city = 'El Paso'; theirs.pads[0].note = 'wet';
  const a = diffState(base, mine); const b = diffState(base, theirs);
  const ab = applyOps(applyOps(base, a), b); const ba = applyOps(applyOps(base, b), a);
  const order = (s) => ({ ...json(s), teams: json(s.teams).map((t) => ({ ...t, notes: t.notes.sort((x, y) => (x.id < y.id ? -1 : 1)) })) });
  assert.deepEqual(order(ab), order(ba));
  assert.equal(ab.teams[0].notes.length, 3);
  const undone = applyOps(ab, historyStep(base, applyOps(base, a)).undo);
  assert.deepEqual(json(undone), json(applyOps(base, b)), 'undo after a remote change reverts only my edit');
}
pass('edits by two people merge in either order, and undo leaves the other person alone');

{
  const base = fixture();
  const next = draftOf(base); next.teams[0].teamName = 'Changed';
  const after = applyOps(base, diffState(base, next));
  assert.equal(after.rockets, base.rockets); assert.equal(after.teams[1], base.teams[1]); assert.notEqual(after.teams[0], base.teams[0]);
  const gone = draftOf(base); gone.submissions = []; gone.audit = []; gone.flights = [];
  assert.deepEqual(diffState(base, gone).map((op) => op.e), ['flights'], 'other people\'s submissions and audit rows are never deleted');
  const claim = draftOf(base); claim.pads[3].currentTeamId = 't1'; claim.pads[0].currentTeamId = 't0';
  assert.deepEqual(diffState(base, claim).map((op) => op.was), [null, 't3']);
  const step = historyStep(base, after);
  assert.equal(overwritten(after, step.redo), undefined);
  const again = draftOf(after); again.teams[0].teamName = 'Theirs';
  assert.ok(overwritten(again, step.redo));
  assert.ok(invalidOp({ e: 'teams', id: 't0', p: ['__proto__', 'x'], v: 1 }, EV)); assert.ok(invalidOp({ e: 'users', id: 'x', p: [] }, EV)); assert.ok(invalidOp({ e: 'teams', id: 't0', p: ['eventId'], v: 'other' }, EV)); assert.ok(invalidOp({ e: 'event', id: EV, p: ['config'], v: {} }, EV));
  const log = [...packLog(2, 1, [{ e: 'teams', id: 't', p: ['a'], v: 1 }]), ...packLog(3, 2, [])];
  assert.equal(readLog(log, 1, 3).length, 1); assert.equal(readLog(log, 0, 3), null); assert.equal(readLog(log.slice(0, 1), 1, 3), null); assert.equal(readLog(packLog(2, 1, null), 1, 2), null);
  pass('sharing, protected rows, claims, conflict check, validation and log chain');
}

// ---- both servers ----------------------------------------------------------

const dir = mkdtempSync(join(tmpdir(), 'rw-sync-'));
process.env.EVENT_DB_PATH = join(dir, 'event.db');
process.env.AUTH_SECRET = SECRET;
process.env.AUTHZ_ENFORCE = '1';
const worker = await startWorker();
const node = await import('../server/db.mjs');
const { signToken } = await import('../server/auth.mjs');
const { env, m } = worker;

const people = { admin: 'eventAdmin', rso: 'rso', pad: 'padManager', queue: 'queueManager', viewer: 'viewer', livestream: 'livestream', judge: 'judge', captain: 'teamCaptain' };
for (const [id, role] of Object.entries(people)) {
  const user = { id, email: `${id}@example.com`, active: true };
  const membership = { id: `m-${id}`, userId: id, role, eventId: EV, status: 'active', ...(role === 'teamCaptain' ? { teamId: 't1' } : {}) };
  await m.upsertUser(env, user); await m.upsertMembership(env, membership);
  node.upsertUser(user); node.upsertMembership(membership);
}
const other = { ...fixture(), eventId: 'other', teams: [{ id: 'foreign', teamName: 'Foreign' }], rockets: [], pads: [], assignments: [], flights: [], media: [], submissions: [], audit: [], meta: { name: 'Other' } };
const start = { ...fixture(), version: 10 };
await m.persistState(env, EV, start); node.persistState(EV, start);
await m.persistState(env, 'other', json(other)); node.persistState('other', json(other));

async function viaNode(url, init) {
  const headers = Object.fromEntries(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
  const req = { method: init.method ?? 'GET', headers, on(ev, cb) { if (ev === 'data' && init.body) cb(init.body); if (ev === 'end') cb(); } };
  const out = {};
  await new Promise((resolve) => { const res = { setHeader() {}, statusCode: 200, end(s) { out.status = res.statusCode; out.body = s ? JSON.parse(s) : null; resolve(); } }; void node.handleDbHttp(req, res, new URL(`http://x${url}`)); });
  return out;
}
// The migrations create the Worker's event row with empty fields that Node leaves out.
const sorted = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v);
const untimed = (x) => JSON.stringify(x, (k, v) => (['updatedAt', 'createdAt'].includes(k) || v === null ? undefined : sorted(v)));
/** Ask both servers, insist that they agree, and return the Worker's answer. */
async function call(who, method, path, body, extra = {}) {
  const url = `/api/db/${path}${path.includes('?') ? '&' : '?'}event=${EV}`;
  const headers = { ...(who ? { Authorization: `Bearer ${signToken({ id: who, email: `${who}@example.com` })}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...extra };
  const init = { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) };
  const res = await worker.fetch(url, init);
  const a = { status: res.status, body: await res.json() };
  const b = await viaNode(url, init);
  assert.equal(b.status, a.status, `${who} ${method} ${path}: Node ${b.status} ${JSON.stringify(b.body).slice(0, 200)}, Worker ${a.status} ${JSON.stringify(a.body).slice(0, 200)}`);
  const [x, y] = [untimed(a.body), untimed(b.body)];
  let at = 0; while (at < x.length && x[at] === y[at]) at++;
  assert.ok(x === y, `${who} ${method} ${path}: Worker ...${x.slice(Math.max(0, at - 60), at + 100)}... Node ...${y.slice(Math.max(0, at - 60), at + 100)}...`);
  return a;
}
const patch = (who, ...ops) => call(who, 'PATCH', 'state', { ops });
const state = async (who = 'admin') => (await call(who, 'GET', 'state')).body;
const version = async () => (await state()).version;
const op = (e, id, p, v, was) => ({ e, id, p, ...(v === undefined ? {} : { v }), ...(was === undefined ? {} : { was }) });

/** A client that follows the change log must always hold what a fresh download gives. */
const followers = {};
for (const who of ['admin', 'captain', null]) followers[who] = await state(who);
let resets = 0;
async function checkFollowers() {
  for (const who of ['admin', 'captain', null]) {
    const { body } = await call(who, 'GET', `changes?since=${followers[who].version}`);
    const fresh = await state(who);
    if (body.reset) { resets++; followers[who] = fresh; continue; }
    const now = { ...applyOps(followers[who], body.ops), version: body.version };
    const shape = (s) => Object.fromEntries(Object.entries(json(s)).map(([k, v]) => [k, Array.isArray(v) ? Object.fromEntries(v.map((r) => [r.id, r])) : v]));
    assert.deepEqual(shape(now), shape(fresh), `${who} follows the log`);
    followers[who] = now;
  }
}

{
  const v = await version();
  let r = await patch('rso', op('teams', 't0', ['teamName'], 'Renamed'), op('event', EV, ['range', 'windKt'], 12));
  assert.deepEqual([r.status, r.body.version, r.body.prev], [200, v + 1, v]);
  await checkFollowers();
  r = await patch('rso', op('teams', 't0', ['teamName'], 'Renamed'));
  assert.deepEqual([r.status, r.body.version], [200, v + 1], 'a change that changes nothing makes no version');
  r = await call('rso', 'PATCH', 'state', { id: 'same', ops: [op('teams', 't0', ['city'], 'One')] });
  await patch('rso', op('teams', 't0', ['city'], 'Two'));
  r = await call('rso', 'PATCH', 'state', { id: 'same', ops: [op('teams', 't0', ['city'], 'One')] });
  assert.equal(r.status, 200); assert.equal((await state()).teams[0].city, 'Two', 'a repeated batch does not overwrite later work');
  r = await patch('rso', op('teams', 't0', ['city'], 'Never'), op('teams', 'missing', ['city'], 'x'));
  assert.equal(r.status, 422); assert.equal((await state()).teams[0].city, 'Two', 'a batch is all or nothing');
  await checkFollowers();
  pass('changes apply, bump the version once, and repeat harmlessly');
}
{
  let r = await patch('pad', op('pads', 'p0', ['currentTeamId'], 't1', null));
  assert.equal(r.status, 200);
  r = await patch('rso', op('pads', 'p0', ['currentTeamId'], 't2', null));
  assert.equal(r.status, 409); assert.equal(r.body.error, 'Pad A0 was just taken by team 51');
  r = await patch('rso', op('pads', 'p0', ['currentTeamId'], undefined, 't1'), op('pads', 'p0', ['status'], 'open'));
  assert.equal(r.status, 200);
  r = await call('rso', 'PATCH', 'state', { batches: [{ id: 'b1', ops: [op('pads', 'p3', ['currentTeamId'], 't2', null)] }, { id: 'b2', ops: [op('pads', 'p1', ['status'], 'closed')] }] });
  assert.equal(r.status, 200); assert.deepEqual(r.body.results.map((x) => x.ok), [false, true]); assert.equal((await state()).pads[1].status, 'closed');
  await checkFollowers();
  pass('a stale pad claim is refused with the team that has it, without blocking other work');
}
{
  const note = { id: 'nv', text: 'From a viewer', authorUserId: 'viewer', authorRole: 'viewer' };
  const ok = async (who, ...ops) => assert.equal((await patch(who, ...ops)).status, 200, `${who} ${JSON.stringify(ops)}`);
  const no = async (who, ...ops) => { const r = await patch(who, ...ops); assert.equal(r.status, 403, `${who} ${JSON.stringify(ops)} ${JSON.stringify(r.body)}`); return r.body.error; };
  await ok('viewer', op('teams', 't0', ['notes', { id: 'nv' }], note), op('teams', 't0', ['updatedAt'], 'T2'), op('audit', 'au1', [], { id: 'au1', at: 'T', action: 'note' }));
  await no('viewer', op('teams', 't0', ['notes', { id: 'nx' }], { ...note, id: 'nx', authorUserId: 'rso' }));
  await no('viewer', op('teams', 't0', ['notes', { id: 'nx' }], { ...note, id: 'nx', authorRole: 'rso' }));
  await no('viewer', op('teams', 't0', ['notes', { id: 'n0' }]));
  await no('viewer', op('teams', 't0', ['notes', { id: 'nv' }, 'text'], 'edited'));
  await no('viewer', op('teams', 't0', ['notes'], []));
  await no('viewer', op('teams', 't0', ['updatedAt'], 'T3'));
  await no('viewer', op('teams', 't0', ['notes', { id: 'ny' }], { ...note, id: 'ny' }), op('teams', 't0', ['teamName'], 'Hacked'));
  assert.match(await no('viewer', op('pads', 'p0', ['status'], 'closed')), /Your role cannot change pads \(Pad A0\)/);
  await no('viewer', op('audit', 'au0', ['action'], 'forged')); await no('admin', op('audit', 'au0', [], { id: 'au0', action: 'forged' }));
  await ok('livestream', op('assignments', 'a0', ['liveVideoStatus'], 'connected'), op('assignments', 'a0', ['updatedAt'], 'T2'));
  await no('livestream', op('assignments', 'a0', ['status'], 'launched')); await no('livestream', op('teams', 't0', ['city'], 'x'));
  await ok('queue', op('event', EV, ['salvoPlan'], { number: 2 })); await ok('pad', op('event', EV, ['salvoPlan', 'number'], 3)); await no('judge', op('event', EV, ['salvoPlan', 'number'], 4));
  await no('queue', op('event', EV, ['range', 'windKt'], 3)); await ok('rso', op('event', EV, ['range', 'windKt'], 3));
  await no('rso', op('event', EV, ['lowerThirds', 'onAir'], true)); await ok('livestream', op('event', EV, ['lowerThirds', 'onAir'], true));
  await no('rso', op('event', EV, ['meta', 'name'], 'x')); await ok('admin', op('event', EV, ['meta', 'name'], 'New name'));
  await no('captain', op('teams', 't2', ['city'], 'x'));
  await no('captain', op('teams', 't1', ['division'], 'x'));
  assert.equal((await patch(null, op('pads', 'p0', ['status'], 'closed'))).status, 401);
  assert.equal((await patch('admin', op('teams', 'foreign', ['teamName'], 'x'))).status, 422);
  assert.equal((await patch('admin', op('teams', 'foreign', [], { id: 'foreign', teamName: 'x' }))).status, 422);
  assert.equal((await patch('admin', op('teams', 'z1', [], { id: 'z1', eventId: 'other' }))).status, 422);
  await checkFollowers();
  pass('each role may change what it may change, and nothing else');
}
{
  const anon = await state(null);
  const text = JSON.stringify(anon);
  for (const secret of ['@example.com', 'Contact', 'joinCode', 'J0', 'first', 'From a viewer', '/secret', 'salvoPlan', 'radios', 'seed']) assert.ok(!text.includes(secret), `anonymous state holds ${secret}`);
  assert.equal(anon.redacted, true); assert.equal(anon.teams.length, 6); assert.deepEqual([anon.submissions, anon.audit], [[], []]);
  assert.deepEqual(anon.teams[0].members, [{ name: 'M', role: 'Lead' }]); assert.equal(anon.teams[1].members, undefined);
  const own = await state('captain');
  assert.equal(own.teams[1].contact.email, 'c1@example.com'); assert.equal(own.teams[0].contact, undefined);
  for (const e of ['submissions', 'audit', 'payments', 'scoreSheets']) assert.equal((await call(null, 'GET', e)).status, 401);
  assert.ok(!JSON.stringify((await call(null, 'GET', 'teams')).body).includes('@')); assert.equal((await call(null, 'GET', 'media/m1')).status, 404);
  await call(null, 'GET', 'events');
  const before = anon.version;
  assert.equal((await patch('admin', op('teams', 't1', ['contact', 'email'], 'hidden@example.com'), op('teams', 't2', [], undefined), op('media', 'm1', ['approvedForBroadcast'], true), op('teams', 't3', ['approvedForBroadcast'], true))).status, 200);
  const seen = (await call(null, 'GET', `changes?since=${before}`)).body;
  assert.ok(!JSON.stringify(seen).includes('@example.com')); assert.ok(JSON.stringify(seen).includes('/secret'), 'a newly approved image appears');
  assert.equal((await call('admin', 'PUT', 'state', { ...anon, version: 999 }, { 'If-Match': String(await version()) })).status, 428);
  assert.equal((await call('admin', 'POST', 'teams', anon.teams[0])).status, 422);
  assert.equal((await patch('admin', op('teams', 't0', [], anon.teams[0]))).status, 422);
  assert.equal((await state()).teams[0].contact.email, 'c0@example.com');
  await checkFollowers();
  pass('private details are withheld from the public, and a public copy cannot erase them');
}
{
  const before = await version();
  await call('rso', 'POST', 'teams', { id: 'tp', teamName: 'Posted', contact: { email: 'p@example.com' } }); await checkFollowers();
  await call('rso', 'PATCH', 'teams/tp', { teamName: 'Patched' }); await checkFollowers();
  await call('rso', 'DELETE', 'teams/tp'); await checkFollowers();
  assert.equal(await version(), before + 3);
  await call('admin', 'PATCH', `events/${EV}`, { name: 'Registry name', version: 1 }); await checkFollowers();
  const snap = await state(); const base = snap.version; delete snap.scope;
  snap.version += 5; snap.teams[0].city = 'Put'; snap.pads = snap.pads.slice(1); snap.submissions = [];
  assert.equal((await call('admin', 'PUT', 'state', snap, { 'If-Match': String(base) })).body.version, base + 5);
  await checkFollowers();
  assert.equal((await state()).submissions.length, 1);
  assert.equal((await call('admin', 'PUT', 'state', { ...snap, version: base + 6 }, { 'If-Match': String(base) })).status, 409);
  assert.equal((await call('admin', 'PUT', 'state', { ...snap, version: base + 6 })).status, 428);
  assert.equal((await call('admin', 'PUT', 'state', { ...snap, teams: [], version: base + 9 }, { 'If-Match': String(base + 5) })).status, 409);
  // The payment webhook exists only in the Worker.
  await m.recordPaymentPaid(env, { eventId: EV, teamId: 't0', feeKey: 'k', amount: 5, providerRef: 'r' });
  const paid = await worker.fetch(`/api/db/changes?event=${EV}&since=${base + 5}`, { headers: { Authorization: `Bearer ${signToken({ id: 'admin', email: 'admin@example.com' })}` } });
  assert.equal((await paid.json()).ops[0].e, 'payments');
  assert.equal(resets, 0, 'none of these needed a full download');
  pass('entity writes, registry edits, snapshots and payments all reach the change log');
}
{
  const token = (who) => ({ Authorization: `Bearer ${signToken({ id: who, email: `${who}@example.com` })}`, 'Content-Type': 'application/json' });
  const send = (who, ops) => worker.fetch(`/api/db/state?event=${EV}`, { method: 'PATCH', headers: token(who), body: JSON.stringify({ ops }) });
  const at = (await m.loadState(env, EV)).version;
  const results = await Promise.all(Array.from({ length: 12 }, (_, i) => send(i % 2 ? 'rso' : 'admin', [op('teams', 't0', [`c${i}`], i)])));
  assert.deepEqual([...new Set(results.map((r) => r.status))], [200]);
  const s = await m.loadState(env, EV);
  for (let i = 0; i < 12; i++) assert.equal(s.teams[0][`c${i}`], i);
  assert.equal(s.version, at + 12);
  const claims = await Promise.all(['t1', 't3'].map((t) => send('rso', [op('pads', 'p1', ['currentTeamId'], t, null)])));
  assert.deepEqual(claims.map((r) => r.status).sort(), [200, 409]);
  assert.equal(worker.sqlite.prepare('SELECT count(*) AS n FROM event_write_guards').get().n, 0);
  const now = (await m.loadState(env, EV)).version;
  const before = worker.queries();
  const idle = await worker.fetch(`/api/db/changes?event=${EV}&since=${now}`, { headers: token('rso') });
  assert.deepEqual((await idle.json()).ops, []); assert.equal(worker.queries() - before, 1, 'an idle poll makes one query');
  pass('12 simultaneous edits to one row all survive; of two claims on one pad, one wins');

  const big = 'x'.repeat(1_200_000);
  assert.equal((await send('admin', [op('media', 'big', [], { id: 'big', url: big, ownerType: 'team', ownerId: 't0', type: 'logo' })])).status, 200);
  const huge = await send('admin', [op('media', 'huge', [], { id: 'huge', url: big + big })]);
  assert.equal(huge.status, 422); assert.match((await huge.json()).error, /too large/);
  assert.ok(worker.sqlite.prepare('SELECT max(length(ops)) AS n FROM event_changes').get().n < 600_000);
  assert.equal((await send('rso', Array.from({ length: 250 }, (_, i) => op('teams', `bulk${i}`, [], { id: `bulk${i}`, teamName: `B${i}` })))).status, 200);
  for (let i = 0; i < 5; i++) await m.persistState(env, EV, { version: 5000 + i * 1000, teams: s.teams });
  assert.ok(worker.sqlite.prepare('SELECT count(*) AS n FROM event_changes WHERE eventId=? AND version<7000').get(EV).n === 0, 'the log is pruned');
  const old = await worker.fetch(`/api/db/changes?event=${EV}&since=${at}`, { headers: token('rso') });
  assert.equal((await old.json()).reset, true);
  pass('size limits, bulk changes, pruning and reset');
}
{
  assert.equal(scopeFor([{ role: 'superAdmin', status: 'active' }], EV).kind, 'staff');
  assert.equal(scopeFor([{ role: 'rso', eventId: 'other', status: 'active' }], EV).kind, 'public');
  assert.equal(viewState(fixture(), { kind: 'staff' }).redacted, undefined);
  pass('reading scopes');
}
console.log(`${passed} sync checks passed`);
worker.sqlite.close();
process.on('exit', () => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* the database is still open on Windows */ } });
process.exit(0);
