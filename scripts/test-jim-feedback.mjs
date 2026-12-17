import assert from 'node:assert/strict';
import { build } from 'esbuild';

const state = { eventId: 'irec-2026', version: 1, teams: [], rockets: [], assignments: [], pads: [], flights: [], audit: [], meta: {}, range: {}, opsPipelines: [] };
globalThis.feedbackTestStore = { get: () => state, update(fn) { fn(state); state.version++; } };
const bundle = await build({ stdin: { contents: `export * from './src/eventData/salvo.ts'; export * from './src/eventData/salvoService.ts'; export * from './src/eventData/categories.ts'; export * from './src/eventData/padAllocation.ts'; export * from './src/eventData/feedbackImport.ts'; export * from './src/eventData/roles.ts'; export * from './src/eventData/pads.ts'; export * from './src/eventData/opsCategory.ts'; export * from './src/eventData/routingService.ts';`, resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'esm', write: false,
  plugins: [{ name: 'memory-store', setup(b) { b.onResolve({ filter: /(^|\/)EventStore$/ }, () => ({ path: 'test-store', namespace: 'test' })); b.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: 'export const getEventStore=()=>globalThis.feedbackTestStore; export const nowISO=()=>new Date().toISOString(); export const newId=()=>crypto.randomUUID(); export const DEFAULT_EVENT_ID="irec-2026"; export const resolveActiveEventId=()=>DEFAULT_EVENT_ID;' })); } }] });
const m = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
let passed = 0;
function test(name, fn) { fn(); passed++; console.log(`PASS ${name}`); }
state.teams.push({ id: 't1', teamNumber: 603, teamName: 'Akron', universityName: 'University of Akron', category: '10k-cots' }, { id: 't2', teamNumber: 2, teamName: 'Second', category: '10k-cots' });
state.rockets.push({ id: 'r1', teamId: 't1', rocketName: 'Test rocket', propulsionType: 'Solid', radios: [{ id: 'tx1', section: 'rocket', kind: 'cots_gps', assignedSlotId: 'fw-1' }, { id: 'tx2', section: 'booster', kind: 'cots_gps', assignedSlotId: 'fw-2' }] });
state.assignments.push({ id: 'a1', teamId: 't1', rocketId: 'r1', status: 'on_deck', padId: 'p1', initialSafetyStatus: 'nominal' }, { id: 'a2', teamId: 't2', rocketId: 'r2', status: 'on_deck', padId: 'p2' });
state.pads.push({ id: 'p1', label: 'A1', group: 'solid', bank: 'A', status: 'open' }, { id: 'p2', label: 'A2', group: 'solid', bank: 'A', status: 'open' });
test('category edit drives two-stage routing despite old solid specs', () => { assert.equal(m.CategoryService.set('t1', '30k-twostage', { force: true }).ok, true); assert.equal(m.salvoBoard(state).entries[0].group, 'solid'); assert.equal(m.salvoBoard(state).entries.find((e) => e.team.id === 't1').group, 'multistage'); });
test('hybrid and COTS corrections take priority over stale rocket metadata', () => { assert.equal(m.padGroupForRocket({ staging: '2 stage' }, '30k-srad-hybrid'), 'hybrid'); assert.equal(m.padGroupForRocket({ staging: '2 stage' }, '10k-cots'), 'solid'); });
test('invalid category rejected without mutation', () => { const v = state.version; assert.equal(m.CategoryService.set('t1', 'nonsense', { force: true }).ok, false); assert.equal(state.version, v); });
test('single-team request and acceptance transfers only that team', () => { m.SalvoService.requestSalvo('t1'); assert.deepEqual(state.salvoPlan.requestedTeamIds, ['t1']); m.SalvoService.acceptRequestedSalvo(); assert.equal(state.pads[0].currentTeamId, 't1'); assert.equal(state.assignments[1].status, 'on_deck'); assert.equal(state.salvoPlan.number, 2); });
test('occupied pad rejects whole request before any transfer', () => { m.SalvoService.requestSalvo('t2'); state.pads[1].currentTeamId = 'other'; assert.throws(() => m.SalvoService.acceptRequestedSalvo(), /still holds/); assert.equal(state.assignments[1].status, 'on_deck'); delete state.pads[1].currentTeamId; });
test('replacement can transfer in the next two-action handoff', () => { m.SalvoService.requestSalvo('t2'); m.SalvoService.acceptRequestedSalvo(); assert.equal(state.pads[1].currentTeamId, 't2'); });
state.flights.push({ id: 'f1', teamId: 't1', rocketId: 'r1', status: 'launched', createdAt: '2026-07-25T15:00:00Z', launchTime: '2026-07-25T15:00:00Z', recoveryStatus: 'pending', sectionsDispatched: {} });
test('rocket and booster dispatch independently', () => { m.SalvoService.dispatchSection('f1', 'rocket'); const secs = m.recoverySections(state.rockets[0], state.flights[0]); assert.equal(secs.find((s) => s.section === 'rocket').state, 'out'); assert.equal(secs.find((s) => s.section === 'booster').state, 'pits'); });
test('back empty clears dispatch fallback and returns to waiting with frequencies retained', () => { state.flights[0].recoveryDispatchedAt = '2026-07-25T15:00:00Z'; m.SalvoService.sectionReturnedEmpty('f1', 'rocket'); assert.equal(m.recoverySections(state.rockets[0], state.flights[0])[0].state, 'pits'); assert.equal(state.rockets[0].radios[0].assignedSlotId, 'fw-1'); assert.equal(state.flights[0].searchAttempts, 1); });
test('return/reissue section radios preserves section progress and serial/history', () => { m.SalvoService.setSectionRadio('f1', 'booster', 7, 'SERIAL-22'); m.SalvoService.setSectionRadio('f1', 'booster'); m.SalvoService.setSectionRadio('f1', 'booster', 5); const radio = state.flights[0].sectionRadios.booster; assert.equal(radio.serial, 'SERIAL-22'); assert.equal(radio.history.length, 3); assert.equal(radio.channel, 5); assert.equal(state.flights[0].recoveryStatus, 'pending'); });
test('invalid recovery channel rejected', () => assert.throws(() => m.SalvoService.setSectionRadio('f1', 'rocket', 3), /channel/));
test('recovering booster releases only booster frequencies', () => { m.SalvoService.markSectionRecovered('f1', 'booster'); assert.ok(state.rockets[0].radios[1].surrenderedAt); assert.equal(state.rockets[0].radios[0].surrenderedAt, undefined); assert.equal(state.flights[0].status, 'launched'); });
test('postflight requires radio return, auxiliary completion does not complete main rocket', () => { assert.throws(() => m.SalvoService.completeSectionPostFlight('f1', 'booster'), /radio/); m.SalvoService.setSectionRadio('f1', 'booster'); m.SalvoService.completeSectionPostFlight('f1', 'booster'); assert.ok(state.flights[0].sectionsPostFlight.booster); assert.equal(m.salvoBoard(state).entries.find((e) => e.team.id === 't1').stage, 'launched'); });
test('main rocket alone controls field summary and postflight complete', () => { m.SalvoService.markSectionRecovered('f1', 'rocket'); m.SalvoService.completeSectionPostFlight('f1', 'rocket'); assert.equal(m.salvoBoard(state).counts.complete, 1); assert.equal(m.salvoBoard(state).entries.length, 2); });
test('deployed payload exists without a declared radio', () => assert.deepEqual(m.recoverySections({ deployedPayload: true }).map((s) => s.section), ['rocket', 'payload']));
test('quoted CSV supports commas and multiline remarks', () => { const rows = m.parseCsv('team_id,remarks\n603,"Nominal, with\nminor damage"\n'); assert.equal(rows[0].remarks, 'Nominal, with\nminor damage'); });
test('postflight preview uses flight-card prediction, does not confuse category target', () => { const plan = m.planFeedbackImport(state, m.parseCsv('team_id,tgt_alt,pred_alt,actual_alt,recovery_cond,flt_date,remarks\n603,30000,29500,29200,Minor,7/25/2026,Nominal\n')); assert.deepEqual(plan.errors, []); assert.equal(plan.flights[0].patch.flightCardAltitudeFt, 29500); m.applyFeedbackImport(state, plan); assert.equal(state.flights[0].actualAltitudeFt, 29200); });
test('ambiguous or unknown import targets do not apply', () => { const plan = m.planFeedbackImport(state, [{ team_id: 9999, actual_alt: 10 }]); assert.equal(plan.errors.length, 1); assert.throws(() => m.applyFeedbackImport(state, plan), /errors/); });
test('PR3 import preserves live transmitter assignment and includes launch attributes', () => { const plan = m.planFeedbackImport(state, [{ teamNumber: 603, activeControls: 'Airbrakes', deployedPayload: 'yes', radios: [{ id: 'tx1', section: 'rocket', kind: 'cots_gps', model: 'New label' }] }]); assert.deepEqual(plan.errors, []); assert.equal(plan.rockets[0].patch.radios[0].assignedSlotId, 'fw-1'); assert.equal(plan.rockets[0].patch.deployedPayload, true); });
test('viewer cannot write, event grants do not cross events, pending grants do not authorize', () => { const viewer = [{ role: 'viewer', eventId: 'irec-2026', status: 'active' }]; assert.equal(m.can(viewer, 'irec-2026', 'read'), true); assert.equal(m.authorizeDbWrite(viewer, 'irec-2026', 'state'), false); assert.equal(m.can([{ role: 'eventAdmin', eventId: 'one' }], 'two', 'user.manage'), false); assert.equal(m.can([{ role: 'rso', eventId: 'one', status: 'pending' }], 'one', 'flight.write'), false); });
test('graphics role cannot edit teams or grant roles', () => { const roles = [{ role: 'livestream', eventId: 'one' }]; assert.equal(m.authorizeDbWrite(roles, 'one', 'teams'), false); assert.equal(m.authorizeDbWrite(roles, 'one', 'memberships'), false); });
test('legacy recovery radio remains explicit until returned', () => {
  state.flights.push({ id: 'legacy', teamId: 't2', rocketId: 'r2', status: 'launched' });
  Object.assign(state.assignments[1], { radioChannel: 3, radioIssuedAt: '2026-07-25T12:00:00Z', radioSerial: 'OLD-1' });
  assert.equal(m.recoveryRadio(state.flights[1], state.assignments[1], 'rocket').channel, 3);
  m.SalvoService.setSectionRadio('legacy', 'rocket');
  assert.ok(state.assignments[1].radioReturnedAt);
  assert.equal(state.flights[1].sectionRadios.rocket.serial, 'OLD-1');
});
test('16 Sep: a motor type stored as the category resolves from the PR3 division everywhere', () => {
  for (const [division, id] of [['10K COTS', '10k-cots'], ['30K COTS', '30k-cots'], ['10K SRAD Solids', '10k-srad-solid'], ['30K SRAD Solids', '30k-srad-solid'], ['30K 2-Stage', '30k-twostage'], ['45K 2-Stage', '45k-twostage'], ['10K SRAD Hybrid', '10k-srad-hybrid'], ['30K SRAD Hybrid', '30k-srad-hybrid'], ['5K Liquids', '5k-liquid'], ['10K Liquids', '10k-liquid']]) assert.equal(m.teamCategory({ category: 'Solid', division }), id, division);
});
test('16 Sep: COTS splits by motor, a manual choice beats PR3, the competition category is the same', () => {
  const t = { category: '30k-cots' };
  assert.equal(m.teamOpsCategory(t, { propulsionType: 'Solid' }).label, '30K COTS (s)'); assert.equal(m.teamOpsCategory(t, { propulsionType: 'Hybrid' }).label, '30K COTS (h)');
  assert.equal(m.padGroupForTeam({}, t, { propulsionType: 'Hybrid' }), 'hybrid'); assert.equal(m.padGroupForTeam({}, { ...t, motorSubtype: 's' }, { propulsionType: 'Hybrid' }), 'solid');
  assert.equal(m.padGroupForTeam({}, { category: '5k-liquid' }), 'hybrid');
});
test('16 Sep: pads are A1-D5, H1-H8 and MS1-MS4', () => {
  const labels = m.standardPads().map((p) => p.label); assert.equal(labels.length, 32); for (const l of ['D5', 'H8', 'MS4']) assert.ok(labels.includes(l)); assert.ok(!labels.includes('A6'));
});
test('16 Sep: an empty pad left at "launched" is usable and can be taken out of service', () => {
  state.pads.push({ id: 'ms1', label: 'MS1', group: 'multistage', status: 'launched' }); assert.equal(m.padIsFree(state.pads.at(-1)), true);
  assert.equal(m.SalvoService.setPadOutOfService('ms1', true).ok, true); assert.equal(state.pads.at(-1).status, 'open'); assert.equal(m.padIsFree(state.pads.at(-1)), false);
});
test('16 Sep: REPORT does not issue a radio, and returning one clears its serial but keeps the history', () => {
  state.teams.push({ id: 't3', teamNumber: 3, teamName: 'Third', category: '10k-cots' }); state.assignments.push({ id: 'a3', teamId: 't3', rocketId: '', status: 'waiting', initialSafetyStatus: 'nominal' });
  m.SalvoService.reportForFfsr('t3'); const a = state.assignments.find((x) => x.id === 'a3'); assert.equal(a.radioIssuedAt, undefined);
  m.SalvoService.toggleRadio('t3'); a.radioSerial = 'S-1'; m.SalvoService.toggleRadio('t3'); assert.equal(a.radioSerial, undefined); assert.equal(a.radioHistory.at(-1).serial, 'S-1');
});
test('16 Sep: a two-stage team leaving the deck waits for RECALL at the prep area', () => {
  state.teams.push({ id: 't4', teamNumber: 4, teamName: 'Fourth', category: '30k-twostage' }); state.assignments.push({ id: 'a4', teamId: 't4', rocketId: '', status: 'on_deck' });
  m.SalvoService.deckBackToPrep('t4'); const e = m.salvoBoard(state).entries.find((x) => x.team.id === 't4'); assert.equal(e.stage, 'ffsr_in'); assert.equal(e.ffsrFailed, true);
  m.SalvoService.recallToPrep('a4'); assert.equal(m.salvoBoard(state).entries.find((x) => x.team.id === 't4').ffsrFailed, false);
});
test('16 Sep: PR3 import accepts its own category wording', () => {
  const plan = m.planFeedbackImport(state, [{ teamNumber: 603, category: '30K COTS (h)' }]); assert.deepEqual(plan.errors, []); assert.equal(plan.teams[0].patch.category, '30k-cots'); assert.equal(plan.teams[0].patch.motorSubtype, 'h');
});
test('routes: defaults hold, an event can change one type, the booster stays, and reset restores it', () => {
  state.teams.push({ id: 't5', teamNumber: 5, teamName: 'Fifth', category: '30k-twostage' }, { id: 't6', teamNumber: 6, teamName: 'Sixth', category: '10k-liquid' });
  const entry = (id) => m.salvoBoard(state).entries.find((x) => x.team.id === id);
  assert.deepEqual([entry('t5').group, entry('t6').group], ['multistage', 'hybrid']);
  m.RoutingService.set('30k-twostage', 'hybrid'); m.RoutingService.set('10k-liquid', 'solid');
  assert.deepEqual([entry('t5').group, entry('t5').twoStage, entry('t6').group], ['hybrid', true, 'solid']);
  assert.ok(m.recoverySections(undefined, undefined, entry('t5').twoStage).some((x) => x.section === 'booster'));
  assert.throws(() => m.RoutingService.set('nonsense', 'solid'), /Unknown/);
  m.RoutingService.set('10k-liquid', 'hybrid'); assert.deepEqual(state.opsPipelines[0].routes, { '30k-twostage': 'hybrid' });
  m.RoutingService.reset(); assert.deepEqual([entry('t5').group, entry('t6').group], ['multistage', 'hybrid']);
});
test('routes: only event administrators may change them', () => {
  for (const role of ['rso', 'launchOps', 'queueManager', 'padManager', 'registration', 'viewer']) assert.equal(m.authorizeDbWrite([{ role, eventId: 'one' }], 'one', 'opsPipelines'), false, role);
  assert.equal(m.authorizeDbWrite([{ role: 'eventAdmin', eventId: 'one' }], 'one', 'opsPipelines'), true);
});
console.log(`${passed} feedback regression checks passed`);
