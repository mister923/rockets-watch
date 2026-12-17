/**
 * Seed a `salvo-demo` event on the local dev server with a mid-launch-day
 * tableau: teams spread across all nine salvo-board stages, a hand-built
 * (and pad-manager-ACCEPTED) on-deck salvo, prep-area two-stage/hybrid teams,
 * FFSR sent-backs, waiting-vs-out recovery, and a PR 3 radio inventory on
 * every rocket (COTS GPS types, SRAD transmitters, 1.2–5.8 GHz radios —
 * hardware mirrors the stakeholder's real PR 3 examples).
 * Run:  node seed-salvo-demo.mjs [target]
 */
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const ROOT = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const esbuild = createRequire(`${ROOT}/package.json`)('esbuild');
const target = (process.argv[2] || 'http://localhost:5173').replace(/\/$/, '');
const EVENT = 'salvo-demo';

const out = await esbuild.build({
  stdin: {
    contents: `
      export { makeSampleEventState } from './src/eventData/sampleData';
      export { padGroupForRocket } from './src/eventData/padAllocation';
      export { cotsSlots, cotsSpecialAt } from './src/eventData/frequencyPlan';
    `,
    resolveDir: ROOT,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false,
  logLevel: 'silent',
});
writeFileSync('/tmp/salvo-demo-bundle.mjs', out.outputFiles[0].text);
const { makeSampleEventState, cotsSlots, cotsSpecialAt } = await import('/tmp/salvo-demo-bundle.mjs');

const state = makeSampleEventState();
state.eventId = EVENT;
state.meta = { ...state.meta, name: 'IREC 2026', edition: 'Launch Day · Salvo Demo' };
state.range = { ...state.range, status: 'range_open', message: 'Range green — salvo 4 accepted' };
state.assignments = [];
state.flights = [];
if (state.opsPipelines?.[0]) {
  state.opsPipelines[0] = { ...state.opsPipelines[0], id: `${EVENT}-ops-default`, eventId: EVENT };
}
for (const key of ['fees', 'checkpoints', 'rubrics']) {
  state[key] = (state[key] ?? []).map((x) => ({ ...x, eventId: EVENT }));
}

const now = Date.now();
const iso = (minAgo) => new Date(now - minAgo * 60000).toISOString();
const NOW = new Date(now).toISOString();

// Sort roster by team number; work through it in slices.
const teams = [...state.teams].sort((a, b) => Number(a.teamNumber) - Number(b.teamNumber));
const rocketFor = (t) => state.rockets.find((r) => r.teamId === t.id);

// Force a bit of propulsion variety so hybrid/two-stage banks have traffic.
const forceGroup = (t, kind) => {
  const r = rocketFor(t);
  if (!r) return;
  if (kind === 'hybrid') { r.propulsionType = 'Hybrid'; r.motorType = 'Hybrid'; r.staging = 'Single stage'; }
  if (kind === 'multistage') { r.staging = '2 stage'; }
  if (kind === 'solid') { r.propulsionType = 'Solid'; r.motorType = 'Solid'; r.staging = 'Single stage'; }
};

let cursor = 0;
const take = (n) => teams.slice(cursor, (cursor += n));

const A = []; // assignments
const F = []; // flights
let seq = 0;
const asn = (t, fields) => {
  const a = {
    id: `asn-demo-${++seq}`,
    teamId: t.id,
    rocketId: rocketFor(t)?.id ?? '',
    status: 'waiting',
    updatedAt: NOW,
    eventId: EVENT,
    ...fields,
  };
  A.push(a);
  return a;
};
const flt = (t, fields) => {
  const f = {
    id: `flt-demo-${++seq}`,
    teamId: t.id,
    rocketId: rocketFor(t)?.id ?? '',
    status: 'launched',
    expectedAltitudeFt: rocketFor(t)?.expectedAltitudeFt,
    createdAt: fields.launchTime ?? NOW,
    updatedAt: NOW,
    eventId: EVENT,
    ...fields,
  };
  F.push(f);
  return f;
};

const padByLabel = (label) => state.pads.find((p) => p.label === label);
// Sample data pre-occupies some pads — reset the whole range to open first.
for (const p of state.pads) {
  p.status = 'open';
  p.currentTeamId = undefined;
  p.currentRocketId = undefined;
  p.currentAssignmentId = undefined;
  p.note = undefined;
  p.outOfService = false;
}

// Team-owned rails — a couple of solids, one two-stage, and (mostly) the
// hybrids. They appear in the salvo build alongside the ESRA pads, marked ◆.
const TEAM_PADS = [
  { label: 'DT1', group: 'solid', bank: 'D', padNumber: 90, owner: 'Rice EFAR' },
  { label: 'DT2', group: 'solid', bank: 'D', padNumber: 91, owner: 'Notre Dame Rocketry' },
  { label: 'MST', group: 'multistage', padNumber: 90, owner: 'USC Rocket Propulsion Lab' },
  { label: 'HAT1', group: 'hybrid', bank: 'A', padNumber: 90, owner: 'Boundless (team hybrid)' },
  { label: 'HAT2', group: 'hybrid', bank: 'A', padNumber: 91, owner: 'Waterloo Rocketry' },
  { label: 'HBT1', group: 'hybrid', bank: 'B', padNumber: 92, owner: 'UNSW Rocketry' },
];
for (const tp of TEAM_PADS) {
  state.pads.push({
    id: `pad-team-${tp.label}`,
    label: tp.label,
    displayName: `${tp.label} (team)`,
    status: 'open',
    group: tp.group,
    bank: tp.bank,
    padNumber: tp.padNumber,
    padType: 'team',
    ownerLabel: tp.owner,
    outOfService: false,
  });
}

// ---------------------------------------------------------------------------
// PR 3 radio inventory — hardware mirrors the stakeholder's real examples.
// ---------------------------------------------------------------------------
// Every transmitter carries a TX number (the team's PR 3 transmitter list) —
// COTS GPS units and SRAD transmitters alike. A global running number stands
// in for the numbered transmitter list each team turns in.
let unitSeq = 0;
let txSeq = 0;
const unit = (section, kind, fields = {}) => {
  const u = { id: `ru-${++unitSeq}`, section, kind, ...fields };
  if (!u.txNumber) u.txNumber = `T-${String(++txSeq).padStart(3, '0')}`;
  return u;
};

const GPS_MODELS = {
  FW: 'Featherweight GPS',
  Swift: 'Featherweight Swift',
  AIM: 'AIM XTRA',
  Fluctus: 'Fluctus',
};
// Fleet mix ~ PR 2 proportions: mostly FW, then Swift / AIM / a few Fluctus.
const GPS_CYCLE = ['FW', 'FW', 'FW', 'Swift', 'AIM', 'FW', 'FW', 'Fluctus', 'Swift', 'AIM'];

const HIGH_RADIOS = [
  { model: 'AKK KC04 FPV', bandGhz: 5.8, bandwidthMhz: 20, power: '600mW', mode: 'C', lvto: 'LV', options: '40 Channel FPV' },
  { model: 'Viulinx-FX-2W', bandGhz: 2.4, bandwidthMhz: 20, power: '1W', mode: 'C', lvto: 'LV', options: 'No information. Probably Ch. 1, 6 or 11.' },
  { model: 'TX1500', bandGhz: 1.2, bandwidthMhz: 8.25, power: '1.5W', mode: 'C', lvto: 'LV', options: '1258 or 1280' },
  { model: 'DJI O4 Air Unit Pro', bandGhz: 5.8, bandwidthMhz: 60, power: '~1W', mode: 'E', lvto: 'LV', options: 'Can do pretty much anything' },
  { model: 'DMKR 3.3GHz 10W', bandGhz: 3.3, bandwidthMhz: 20, power: '10W', mode: 'C', lvto: 'LV', options: 'One of 8 channels in 3300 to 3450' },
  { model: 'Walksnail Avatar GT', bandGhz: 5.8, bandwidthMhz: 20.4, power: '~1W', mode: 'C or H', lvto: 'LV', options: '8 channels. Probably Walksnail standard or race.' },
  { model: 'Lambda 80C 24S LoRa', bandGhz: 2.4, bandwidthMhz: 0.203, power: '18mW', mode: 'C', lvto: 'T', options: 'Any of the 11 channels' },
  { model: 'RushFPV VTX', bandGhz: 5.8, bandwidthMhz: 20, power: '1W', mode: 'C', lvto: 'LV', options: 'One of 8 channels' },
  { model: 'RunCam WifiLink 2', bandGhz: 5.8, bandwidthMhz: 20, power: '650mW', mode: 'C', lvto: 'LV', options: 'Lots of options.' },
  { model: 'TBS Unify Pro 5G8 V3', bandGhz: 5.8, bandwidthMhz: 18, power: '200mW', mode: 'C', lvto: 'LV', options: '40 Channel FPV' },
  { model: 'GEPRC MATEN', bandGhz: 5.8, bandwidthMhz: 40, power: '800mW', mode: 'C', lvto: 'LV', options: '1258 or 1280' },
  { model: 'TR1013EAGLEPRO', bandGhz: 1.2, bandwidthMhz: 17, power: '1W', mode: 'C', lvto: 'LV', options: '1258 or 1280' },
];

const SRAD_TX = [
  { model: 'SRAD LoRa 915', bandwidthMhz: 0.5 },
  { model: 'RFD900x telemetry', bandwidthMhz: 1.0 },
  { model: 'SRAD FHSS hopper', bandwidthMhz: 10 }, // needs the full 902–912
  { model: 'SRAD GFSK telemetry', bandwidthMhz: 2.0 },
  { model: 'SRAD beacon', bandwidthMhz: 0.25 },
];

let gpsIdx = 0, highIdx = 0, sradIdx = 0;
/** Give a rocket its PR 3 declaration: sections + GPS type + radios. */
const equip = (t, { booster = false, payload = false, srad = 0, high = 0 } = {}) => {
  const r = rocketFor(t);
  if (!r || r.radios) return r;
  const gps = GPS_CYCLE[gpsIdx++ % GPS_CYCLE.length];
  const radios = [unit('rocket', 'cots_gps', { model: GPS_MODELS[gps], gpsType: gps })];
  if (booster) radios.push(unit('booster', 'cots_gps', { model: GPS_MODELS.FW, gpsType: 'FW' }));
  if (payload) radios.push(unit('payload', 'cots_gps', { model: GPS_MODELS.Swift, gpsType: 'Swift' }));
  for (let i = 0; i < srad; i++) {
    const tx = SRAD_TX[sradIdx++ % SRAD_TX.length];
    radios.push(unit(i === 1 ? 'payload' : 'rocket', 'srad_900', { ...tx }));
  }
  for (let i = 0; i < high; i++) {
    const hr = HIGH_RADIOS[highIdx++ % HIGH_RADIOS.length];
    radios.push(unit(booster && i === 1 ? 'booster' : 'rocket', 'video', hr));
  }
  r.radios = radios;
  return r;
};

// COTS slot dispenser — pulls real slot ids from the same plan the UI renders.
// Keep seeded FW off the AIM/Fluctus frequencies so nothing collides on the
// grid's mutual-exclusion rule (FW ⇄ AIM/Fluctus on one channel).
const SLOTS = cotsSlots();
const SPECIAL = cotsSpecialAt();
const slotPool = {
  FW: SLOTS.filter((s) => (s.kind === 'FW-A' || s.kind === 'FW-B') && !SPECIAL[s.mhz]),
  AIM: SLOTS.filter((s) => s.kind === 'AIM'),
  Fluctus: SLOTS.filter((s) => s.kind === 'Fluctus'),
};
const slotCursor = { FW: 0, AIM: 0, Fluctus: 0 };
/** Assign the rocket's COTS trackers to plan slots (Swift → hop pool). */
const assignSlots = (t, { surrendered = false, at = 60 } = {}) => {
  const r = rocketFor(t);
  for (const u of r?.radios ?? []) {
    if (u.kind !== 'cots_gps') continue;
    if (u.gpsType === 'Swift') {
      u.assignedSlotId = 'swift-hop';
    } else {
      const pool = slotPool[u.gpsType] ?? slotPool.FW;
      const slot = pool[slotCursor[u.gpsType in slotPool ? u.gpsType : 'FW']++ % pool.length];
      u.assignedSlotId = slot.id;
      u.assignedMhz = slot.mhz;
    }
    u.assignedAt = iso(at);
    if (surrendered) u.surrenderedAt = iso(Math.max(1, at - 40));
  }
};
let sradCenter = 902.6;
const assignSrad = (t, { at = 50 } = {}) => {
  const r = rocketFor(t);
  for (const u of r?.radios ?? []) {
    if (u.kind !== 'srad_900') continue;
    if (u.bandwidthMhz >= 8) {
      u.assignedMhz = 907; // hopper: centered, spans the whole extended range
    } else {
      u.assignedMhz = Number(sradCenter.toFixed(1));
      sradCenter += Math.max(0.4, u.bandwidthMhz * 0.8); // deliberate partial overlaps
    }
    u.assignedAt = iso(at);
  }
};

// --- 1 · Post-flight complete (12) --------------------------------------
for (const t of take(12)) {
  forceGroup(t, 'solid');
  equip(t, { high: seq % 3 === 0 ? 1 : 0 });
  const launchedAt = iso(200 + seq * 3);
  asn(t, {
    status: 'complete', opsStepKey: 'recovery',
    opsStamps: { checkInAt: iso(400), flightSafetyAt: iso(390), finalSafetyAt: iso(380), ffsrStartAt: iso(370), queuedAt: iso(320), padAt: iso(260), launchAt: launchedAt, recoveryAt: iso(150) },
    radioIssuedAt: iso(380), radioReturnedAt: iso(140),
  });
  assignSlots(t, { surrendered: true, at: 250 });
  flt(t, {
    status: 'complete', launchTime: launchedAt, recoveryStatus: 'recovered',
    recoveryDeadline: new Date(new Date(launchedAt).getTime() + 180 * 60000).toISOString(),
    actualAltitudeFt: 8600 + seq * 137, officialAltitudeFt: 8600 + seq * 137,
  });
}
// one completed team that never returned its radio (! marker on the board)
{
  const [t] = take(1);
  forceGroup(t, 'solid');
  equip(t);
  asn(t, {
    status: 'complete', opsStepKey: 'recovery',
    opsStamps: { checkInAt: iso(400), finalSafetyAt: iso(370), queuedAt: iso(330), launchAt: iso(210), recoveryAt: iso(120) },
    radioIssuedAt: iso(370),
  });
  assignSlots(t, { surrendered: true, at: 230 });
  flt(t, { status: 'complete', launchTime: iso(210), recoveryStatus: 'recovered', recoveryDeadline: iso(210 - 180), actualAltitudeFt: 10240, officialAltitudeFt: 10240 });
}

// --- 2 · Recovered — comms turn-in (4, one bird still out) ----------------
const recoveredSpecs = [
  { outcome: 'recovered', surrendered: false, radioIn: false, srad: 1 }, // freqs to surrender
  { outcome: 'recovered', surrendered: true, radioIn: false },
  { outcome: 'recovered', surrendered: true, radioIn: true },
  { outcome: 'not_recovered', surrendered: false, radioIn: false, srad: 1, attempts: 2 }, // freqs stay HOT
];
for (const spec of recoveredSpecs) {
  const [t] = take(1);
  forceGroup(t, 'solid');
  equip(t, { srad: spec.srad ?? 0, high: 1 });
  const launchedAt = iso(95);
  asn(t, {
    status: 'launched', opsStepKey: 'recovery',
    opsStamps: { checkInAt: iso(300), finalSafetyAt: iso(280), queuedAt: iso(240), padAt: iso(180), launchAt: launchedAt, recoveryAt: iso(20) },
    radioIssuedAt: iso(280), radioReturnedAt: spec.radioIn ? iso(5) : undefined,
  });
  assignSlots(t, { surrendered: spec.surrendered, at: 170 });
  if (spec.srad) assignSrad(t, { at: 170 });
  flt(t, {
    status: spec.outcome === 'recovered' ? 'recovered' : 'failed',
    launchTime: launchedAt, recoveryStatus: spec.outcome,
    recoveryDeadline: new Date(new Date(launchedAt).getTime() + 180 * 60000).toISOString(),
    actualAltitudeFt: spec.outcome === 'recovered' ? 9750 : undefined,
    searchAttempts: spec.attempts,
  });
}

// --- 3 · Launched: 3 waiting in the pits + 3 out on recovery ---------------
const launchedSpecs = [
  { minAgo: 55, out: false, attempts: 1, channel: 3 }, // searched once, came back empty
  { minAgo: 34, out: false, channel: 4 },
  { minAgo: 12, out: false },
  // two-stage: booster in hand, rocket still out — separate crews per section
  { minAgo: 48, out: 18, group: 'multistage', booster: true, sections: { booster: 4 }, dispatched: { rocket: 18, booster: 30 } },
  { minAgo: 40, out: 25, payload: true, srad: 1, channel: 5, dispatched: { rocket: 25, payload: 25 } },
  { minAgo: 21, out: 6, dispatched: { rocket: 6 } },
];
for (const spec of launchedSpecs) {
  const [t] = take(1);
  forceGroup(t, spec.group ?? 'solid');
  equip(t, { booster: !!spec.booster, payload: !!spec.payload, srad: spec.srad ?? 0, high: 1 });
  const launchedAt = iso(spec.minAgo);
  asn(t, {
    status: 'launched', opsStepKey: 'launch',
    opsStamps: { checkInAt: iso(300), finalSafetyAt: iso(260), queuedAt: iso(200), padAt: iso(spec.minAgo + 40), launchAt: launchedAt },
    radioIssuedAt: iso(260), radioChannel: spec.channel,
  });
  assignSlots(t, { at: spec.minAgo + 30 });
  if (spec.srad) assignSrad(t, { at: spec.minAgo + 30 });
  flt(t, {
    launchTime: launchedAt,
    recoveryStatus: spec.out ? 'in_progress' : 'pending',
    recoveryDispatchedAt: spec.out ? iso(spec.out) : undefined,
    recoveryDeadline: new Date(new Date(launchedAt).getTime() + 180 * 60000).toISOString(),
    sectionsDispatched: spec.dispatched ? Object.fromEntries(Object.entries(spec.dispatched).map(([k, m]) => [k, iso(m)])) : undefined,
    sectionsRecovered: spec.sections ? Object.fromEntries(Object.entries(spec.sections).map(([k, m]) => [k, iso(m)])) : undefined,
    searchAttempts: spec.attempts,
  });
}

// --- 4 · Salvo on the pads (7 live + 1 stood down + 2 scrubbed) ------------
const padSpecs = [
  { pad: 'A1', status: 'ready' },
  { pad: 'A3', status: 'loading' },
  { pad: 'B1', status: 'ready' },
  { pad: 'B4', status: 'assigned' },
  { pad: 'C4', status: 'loading' },
  { pad: 'D1', status: 'ready' },
  { pad: 'MS1', status: 'ready', group: 'multistage', booster: true },
  { pad: 'HA1', status: 'assigned', group: 'hybrid' },
  { pad: 'B2', status: 'hold', note: 'wind gusts — stood down, holding pad for next salvo' },
  { pad: 'C2', status: 'scrubbed', note: 'igniter no-fire' },
  { pad: 'HA3', status: 'scrubbed', group: 'hybrid', note: 'fill-line leak' },
];
const asgStatus = { assigned: 'assigned_to_pad', loading: 'loading', ready: 'ready', hold: 'hold', scrubbed: 'scrubbed' };
for (const spec of padSpecs) {
  const [t] = take(1);
  forceGroup(t, spec.group ?? 'solid');
  equip(t, { booster: !!spec.booster, srad: spec.pad === 'D1' ? 1 : 0, high: 1 });
  const pad = padByLabel(spec.pad);
  const a = asn(t, {
    status: asgStatus[spec.status], opsStepKey: 'pad', padId: pad?.id,
    opsStamps: { checkInAt: iso(280), finalSafetyAt: iso(240), queuedAt: iso(180), padAt: iso(35) },
    radioIssuedAt: iso(240),
  });
  assignSlots(t, { at: 40 });
  if (spec.pad === 'D1') assignSrad(t, { at: 40 });
  if (pad) {
    pad.status = spec.status;
    pad.currentTeamId = t.id;
    pad.currentRocketId = a.rocketId;
    pad.currentAssignmentId = a.id;
    if (spec.note) pad.note = spec.note;
  }
}

// --- 5 · Pads out of service (✕ on the board) ------------------------------
for (const [label, note] of [['C3', 'CATO — pad damaged, out of service'], ['HB2', 'GN2 leak at fill stub']]) {
  const pad = padByLabel(label);
  if (pad) {
    pad.outOfService = true;
    pad.note = note;
  }
}

// --- 6 · On-deck salvo #4 — HAND-BUILT and ACCEPTED ------------------------
// Queue manager slotted 6 solids + 1 two-stage + 1 hybrid onto open pads; the
// pad manager has accepted; pads not verified yet. One hybrid (passed at the
// prep area) is on deck without a slot. Two slotted teams still need slots
// from the freq desk (see /freq).
const onDeckSpecs = [
  { pad: 'A2', freq: true },
  { pad: 'A4', freq: true },
  { pad: 'B3', freq: false }, // freq desk still owes this one
  { pad: 'C1', freq: true, srad: 1 },
  { pad: 'C5', freq: false },
  { pad: 'D3', freq: true },
  { pad: 'MS2', group: 'multistage', booster: true, freq: true, high: 2 },
  { pad: 'HA2', group: 'hybrid', freq: true },
  { pad: null, group: 'hybrid', freq: false }, // passed at prep — awaiting a slot
];
for (const spec of onDeckSpecs) {
  const [t] = take(1);
  forceGroup(t, spec.group ?? 'solid');
  equip(t, { booster: !!spec.booster, srad: spec.srad ?? 0, high: spec.high ?? 1 });
  const pad = spec.pad ? padByLabel(spec.pad) : undefined;
  asn(t, {
    status: 'on_deck', opsStepKey: 'queue', padId: pad?.id,
    opsStamps: { checkInAt: iso(200), flightSafetyAt: iso(190), finalSafetyAt: iso(120), ffsrStartAt: iso(110), queuedAt: iso(60) },
    radioIssuedAt: iso(120),
    prepAreaAt: spec.group && spec.group !== 'solid' ? iso(90) : undefined,
  });
  if (spec.freq) assignSlots(t, { at: 25 });
  if (spec.srad) assignSrad(t, { at: 25 });
}
state.salvoPlan = {
  number: 4,
  builtAt: iso(30),
  acceptedAt: iso(12),
  acceptedBy: 'pad manager',
};

// --- 7 · Queue: FFSR complete, waiting for the salvo build -----------------
let qpos = 0;
for (let i = 0; i < 12; i++) {
  const [t] = take(1);
  forceGroup(t, 'solid');
  equip(t, { srad: i % 4 === 0 ? 1 : 0, high: i % 2 === 0 ? 1 : 0 });
  // One "70cm only" team — no 33cm trackers at all (its 70cm plan is done
  // offline). These were prized the year 33cm ran short.
  if (i === 2) {
    const r = rocketFor(t);
    if (r?.radios) r.radios = r.radios.filter((u) => u.kind !== 'cots_gps' && u.kind !== 'srad_900');
  }
  asn(t, {
    status: 'queued', opsStepKey: 'queue', queuePosition: ++qpos,
    opsStamps: { checkInAt: iso(200), flightSafetyAt: iso(190), finalSafetyAt: iso(120), ffsrStartAt: iso(110), queuedAt: iso(60 - i) },
    radioIssuedAt: iso(120),
  });
}

// --- 8 · FFSR in review: 4 at tables + 1 at the prep area ------------------
const tables = ['1', '2', '3', '5'];
for (let i = 0; i < 4; i++) {
  const [t] = take(1);
  forceGroup(t, 'solid');
  equip(t);
  asn(t, {
    status: 'waiting', opsStepKey: 'final_safety',
    opsStamps: { checkInAt: iso(90), flightSafetyAt: iso(80), finalSafetyAt: iso(40), ffsrStartAt: iso(25 - i * 5) },
    ffsrTable: tables[i],
    radioIssuedAt: iso(40),
    // one team is back for a re-review after an earlier fail
    ffsrFailedAt: i === 2 ? iso(75) : undefined,
    ffsrFailNote: i === 2 ? 'shear-pin count — drogue sizing re-checked' : undefined,
  });
}
{
  // two-stage team reviewed AT THE PREP AREA (no table)
  const [t] = take(1);
  forceGroup(t, 'multistage');
  equip(t, { booster: true, high: 1 });
  asn(t, {
    status: 'waiting', opsStepKey: 'final_safety',
    opsStamps: { checkInAt: iso(120), flightSafetyAt: iso(110), finalSafetyAt: iso(50), ffsrStartAt: iso(15) },
    prepAreaAt: iso(35),
    radioIssuedAt: iso(50),
  });
}

// --- 9 · FFSR waiting: FCFS line (7) + prep-area pair + 2 sent back --------
for (let i = 0; i < 7; i++) {
  const [t] = take(1);
  forceGroup(t, 'solid');
  equip(t);
  asn(t, {
    status: 'waiting', opsStepKey: 'final_safety',
    opsStamps: { checkInAt: iso(70), flightSafetyAt: iso(65), finalSafetyAt: iso(38 - i * 4) },
    radioIssuedAt: iso(38 - i * 4),
  });
}
{
  // hybrid — reported, FFSR still checking with the pad manager
  const [t] = take(1);
  forceGroup(t, 'hybrid');
  equip(t, { high: 1 });
  asn(t, {
    status: 'waiting', opsStepKey: 'final_safety',
    opsStamps: { checkInAt: iso(60), flightSafetyAt: iso(55), finalSafetyAt: iso(18) },
    radioIssuedAt: iso(18),
  });
}
{
  // two-stage — pad manager OK'd, team is at the prep area
  const [t] = take(1);
  forceGroup(t, 'multistage');
  equip(t, { booster: true });
  asn(t, {
    status: 'waiting', opsStepKey: 'final_safety',
    opsStamps: { checkInAt: iso(80), flightSafetyAt: iso(75), finalSafetyAt: iso(30) },
    prepAreaAt: iso(12),
    radioIssuedAt: iso(30),
  });
}
const sentBackNotes = [
  'ematch continuity failed — re-terminate and recall',
  'av-bay wiring chafe — fix, then out-of-order recall',
];
for (const note of sentBackNotes) {
  const [t] = take(1);
  forceGroup(t, 'solid');
  equip(t);
  asn(t, {
    status: 'waiting', opsStepKey: 'final_safety',
    opsStamps: { checkInAt: iso(100), flightSafetyAt: iso(95), finalSafetyAt: iso(70) },
    radioIssuedAt: iso(70),
    ffsrFailedAt: iso(28),
    ffsrFailNote: note,
  });
}

// --- 10 · Not yet reported: the IREC initial flight-safety-check convention
// --- (not started · nominal · provisional · denied) across the hunt list ----
const notReportedSpecs = [
  { step: 'check_in', safety: 'not_started' },
  { step: 'flight_safety', safety: 'nominal' },
  { step: 'flight_safety', safety: 'nominal' },
  { step: 'flight_safety', safety: 'provisional' }, // passed with an open item
  { step: 'flight_safety', safety: 'denied' },       // failed the initial review
  { step: 'check_in', safety: 'nominal' },
];
for (const spec of notReportedSpecs) {
  const [t] = take(1);
  equip(t);
  asn(t, {
    status: 'waiting', opsStepKey: spec.step,
    opsStamps: spec.step === 'check_in' ? { checkInAt: iso(30) } : { checkInAt: iso(45), flightSafetyAt: iso(30) },
    initialSafetyStatus: spec.safety,
  });
}
// everyone else: registered, not reported — no assignment; PR 3 radios only.
for (const t of teams.slice(cursor)) equip(t);

state.assignments = A;
state.flights = F;

console.log(`Seeding ${target}/api/db/state?event=${EVENT}`);
console.log(`  teams=${state.teams.length} assignments=${A.length} flights=${F.length} radios=${state.rockets.reduce((n, r) => n + (r.radios?.length ?? 0), 0)}`);
const authHeaders = process.env.SEED_AUTH_TOKEN ? { Authorization: `Bearer ${process.env.SEED_AUTH_TOKEN}` } : {};
const { version = 1 } = await (await fetch(`${target}/api/db/state?event=${EVENT}`)).json();
const res = await fetch(`${target}/api/db/state?event=${EVENT}`, {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json', 'If-Match': String(version), ...authHeaders },
  body: JSON.stringify({ ...state, version: version + 1 }),
});
console.log(`→ ${res.status} ${await res.text()}`);
process.exit(res.ok ? 0 : 1);
