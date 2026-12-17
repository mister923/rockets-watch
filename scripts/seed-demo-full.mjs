/**
 * seed-demo-full.mjs — populate the TRANSACTIONAL layer of the demo database so
 * every screen looks lived-in for the demo video.
 *
 * Layers on top of: cf-seed.mjs (roster/pads/fees/checkpoints/rubrics/ops),
 * seed-judges.mjs (demo accounts) and backfill-captains.mjs (join codes).
 * Seeds: hero team (AeroBears #31) with roster/captain/ork/media, team members,
 * payments, checkpoint submissions (with real generated PDFs), portal
 * submissions (+ change-request thread), judge assignments, score sheets
 * (scored via the REAL irec2026 engine), team-score rollups, penalty ledger,
 * launch-day flights, ops-pipeline state, podium/poster sessions and awards.
 *
 *   node scripts/seed-demo-full.mjs [targetUrl] [eventId]
 *   node scripts/seed-demo-full.mjs                       # localhost:5202, irec-2026
 *
 * Deterministic (mulberry32(42), fixed timestamps — no Math.random, no Date.now
 * in any document) and idempotent: deterministic ids upsert, and file assets
 * already uploaded on a previous run are reused when their URL still resolves.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import esbuild from 'esbuild';
import { teamPhotoHtml, rocketPhotoHtml, techReportHtml, genericReportHtml, adminLetterHtml } from './demo/seed-assets/html.mjs';
import { HERO_MEMBERS, membersFor, feedbackFor, privateNoteFor } from './demo/seed-assets/prose.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

const target = (process.argv[2] || 'http://localhost:5202').replace(/\/$/, '');
const eventId = process.argv[3] || 'irec-2026';
// Rows are read, merged and written back, so reading them needs a staff session.
const authHeaders = process.env.SEED_AUTH_TOKEN ? { Authorization: `Bearer ${process.env.SEED_AUTH_TOKEN}` } : {};

// ---------------------------------------------------------------------------
// Deterministic PRNG — every random draw in the BUILD phase comes from here.
// ---------------------------------------------------------------------------
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(42);
const pick = (arr) => arr[Math.floor(rng() * arr.length)];
const randint = (a, b) => a + Math.floor(rng() * (b - a + 1)); // inclusive
const chance = (p) => rng() < p;
const round2 = (v) => Number(v.toFixed(2));

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------
async function getJson(path) {
  const res = await fetch(`${target}${path}`, { headers: authHeaders });
  if (!res.ok) throw new Error(`GET ${path} → ${res.status}`);
  return res.json();
}
async function post(entity, row) {
  const res = await fetch(`${target}/api/db/${entity}?event=${eventId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders },
    body: JSON.stringify(row),
  });
  if (!res.ok) throw new Error(`POST ${entity}/${row.id} → ${res.status} ${await res.text()}`);
}
async function patch(entity, id, body) {
  const res = await fetch(`${target}/api/db/${entity}/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authHeaders },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`PATCH ${entity}/${id} → ${res.status} ${await res.text()}`);
}
async function uploadFile(buf, name, kind, contentType) {
  const safe = name.replace(/[^A-Za-z0-9._-]/g, '_');
  const res = await fetch(`${target}/api/files?name=${encodeURIComponent(safe)}&kind=${kind}`, {
    method: 'POST',
    headers: { 'Content-Type': contentType, ...authHeaders },
    body: buf,
  });
  if (!res.ok) throw new Error(`upload ${name} → ${res.status}`);
  const j = await res.json();
  if (!j.ok || !j.url) throw new Error(`upload ${name} rejected`);
  return j; // { ok, key, url }
}
/** If a previously-seeded file URL still resolves, reuse it (idempotent re-runs). */
async function alive(url) {
  if (!url || !url.startsWith('/api/files/')) return null;
  try {
    const res = await fetch(`${target}${url}`);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    return buf.byteLength > 0 ? { url, byteSize: buf.byteLength, key: url.slice('/api/files/'.length) } : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Bundle the app's TypeScript modules for Node (same pattern as seed-judges /
// ingest-progress-report): the .ork pipeline, the REAL irec2026 scoring engine,
// and the demo-judge roster.
// ---------------------------------------------------------------------------
async function bundleTs(entry, outName) {
  const built = await esbuild.build({ entryPoints: [resolve(root, entry)], bundle: true, format: 'esm', platform: 'node', write: false, logLevel: 'silent' });
  const out = resolve(tmpdir(), outName);
  writeFileSync(out, built.outputFiles[0].text);
  return import('file://' + out);
}
const { extractOrk, toRocketFields } = await bundleTs('src/ork/index.ts', 'seed-demo-full-ork.mjs');
const { computeIrec2026 } = await bundleTs('src/scoring/irec2026.ts', 'seed-demo-full-scoring.mjs');
const { DEMO_JUDGES, demoSlug } = await bundleTs('src/eventData/demoJudges.ts', 'seed-demo-full-judges.mjs');

// ---------------------------------------------------------------------------
// Playwright rendering (lazy — only launched when an asset must be generated)
// ---------------------------------------------------------------------------
let browser = null;
let pwPage = null;
async function getPage() {
  if (!pwPage) {
    const { chromium } = await import('playwright-core');
    browser = await chromium.launch({ headless: true, executablePath: '/usr/bin/google-chrome' });
    pwPage = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  }
  return pwPage;
}
async function renderPng(html) {
  const page = await getPage();
  await page.setContent(html, { waitUntil: 'load' });
  return page.screenshot({ type: 'png' });
}
async function renderPdf(html) {
  const page = await getPage();
  await page.setContent(html, { waitUntil: 'load' });
  return page.pdf({ format: 'Letter', printBackground: true, margin: { top: '0', bottom: '0', left: '0', right: '0' } });
}

// ---------------------------------------------------------------------------
// Load current state + build deterministic team orderings
// ---------------------------------------------------------------------------
console.log(`Seeding full demo layer → ${target} (event ${eventId})\n`);
const state = await getJson(`/api/db/state?event=${eventId}`);
if (state.redacted) {
  console.error('✗ Set SEED_AUTH_TOKEN to a staff session token: without it private details are withheld.');
  process.exit(1);
}
if (state.empty || !(state.teams ?? []).length) {
  console.error('✗ No roster found — run scripts/cf-seed.mjs first.');
  process.exit(1);
}

const HERO_ID = 'team-31';
/** Sim apogee of scripts/.ingest-cache/team2-grinnell.ork — keeps the hero's
 *  rocket record, flight and score rollup mutually consistent (DEMO division). */
const HERO_APOGEE_FT = 6290;
const hero = state.teams.find((t) => t.id === HERO_ID);
if (!hero) {
  console.error('✗ Hero team team-31 not found in roster.');
  process.exit(1);
}
const rocketByTeam = new Map(state.rockets.map((r) => [r.teamId, r]));
const existingMedia = new Map((state.media ?? []).map((m) => [m.id, m]));
const existingCps = new Map((state.checkpointSubmissions ?? []).map((c) => [c.id, c]));
const existingSubs = new Map((state.submissions ?? []).map((s) => [s.id, s]));
const cpById = Object.fromEntries((state.checkpoints ?? []).map((c) => [c.key, c]));
const trRubric = (state.rubrics ?? []).find((r) => r.component === 'technicalReport');
if (!trRubric) {
  console.error('✗ Technical Report rubric missing — run scripts/cf-seed.mjs first.');
  process.exit(1);
}
const trCriteria = trRubric.sections.flatMap((s) => s.criteria);

const others = state.teams.filter((t) => t.id !== HERO_ID).sort((a, b) => Number(a.teamNumber) - Number(b.teamNumber));
const S = [hero, ...shuffle(others)]; // hero always first → in every subset

const teamName = (t) => t.teamName;
const num = (t) => String(t.teamNumber);

// Division → apogee target / scoring-scheme category id.
const targetFor = (t) => {
  const d = (t.division || '').toUpperCase();
  if (d.includes('45K')) return 45000;
  if (d.includes('30K')) return 30000;
  return 10000;
};
const schemeCategory = (t) => {
  const d = (t.division || '').toUpperCase();
  if (d === 'DEMO') return 'demo';
  const k = d.includes('45K') ? '45k' : d.includes('30K') ? '30k' : '10k';
  if (d.includes('MULTI')) return `${k === '10k' ? '30k' : k}-twostage`;
  if (d.includes('SRAD')) return /hybrid|liquid/i.test(t.category || '') ? `${k}-srad-hybrid` : `${k}-srad-solid`;
  return `${k}-cots`;
};

// Deterministic subsets (slices of the seeded shuffle; hero is index 0).
const pr12Teams = S.slice(0, 100);
const pr3Teams = S.slice(0, 70);
const trTeams = S.slice(0, 40);
const scoredTeams = S.slice(0, 25);
const realPdfTeams = S.slice(0, 10);
const riveraDraftTeams = trTeams.slice(25, 30);
const memberTeams = S.slice(0, 31);
const photoTeams = S.slice(0, 16);
const rocketPhotoTeams = S.slice(0, 9);
const diTeams = trTeams.slice(0, 30);
const schoolTeams = S.slice(0, 48);
const insuranceTeams = S.slice(0, 44);
const flightPool = S.filter((t) => t.id !== 'team-9' && t.id !== 'team-10'); // keep the 2 sample flights intact
const recoveredFlightTeams = flightPool.slice(0, 35);
const waitingFlightTeams = flightPool.slice(35, 38);
const lostFlightTeams = flightPool.slice(38, 40);
const portalPendingTeams = [S[31], S[32], S[33]];
const portalCrTeam = S[34];
// Exclude our own asn-demo-* rows or a re-run would pick 3 NEW gate teams each time.
const existingAsnTeams = new Set((state.assignments ?? []).filter((a) => !a.id.startsWith('asn-demo-')).map((a) => a.teamId));
const gateTeams = flightPool.slice(40).filter((t) => !existingAsnTeams.has(t.id)).slice(0, 3);

const judges = DEMO_JUDGES.filter((j) => !j.role); // the 12 judge accounts, roster order
const judgeId = (j) => `usr-demo-${demoSlug(j.email)}`;
const judgeShort = (j) => demoSlug(j.email).replace(/^judge-/, '');
const RIVERA = judges[0]; // Dr. Elena Rivera
const ADMIN_EMAIL = 'admin.fields@demo.rockets.watch';
const REG_EMAIL = 'reg.vaughn@demo.rockets.watch';

// =============================================================================
// BUILD PHASE — all documents (and every PRNG draw) happen here, in fixed order.
// File-backed fields hold an asset key that the resolve phase replaces with URLs.
// =============================================================================
const A = (key) => ({ __asset: key }); // placeholder for { url, byteSize }
const assetDefs = new Map(); // key → { type:'png'|'pdf', html, name, kind, existingUrl }

// ---- 1. members --------------------------------------------------------------
const membersByTeam = new Map();
membersByTeam.set(HERO_ID, HERO_MEMBERS);
for (const t of memberTeams.slice(1)) {
  membersByTeam.set(t.id, membersFor(rng, randint(3, 5)));
}

// ---- 2. payments --------------------------------------------------------------
const feeById = (key) => `${eventId}-fee-${key}`;
const payments = [];
const payDoc = (t, feeKey, amount, status, paidAt, extra = {}) => ({
  id: `pay-demo-${num(t)}-${feeKey}`,
  eventId,
  teamId: t.id,
  feeKey,
  feeId: feeById(feeKey),
  amount,
  status,
  method: status === 'paid' ? pick(['card', 'wire', 'check']) : undefined,
  paidAt: status === 'paid' ? paidAt : undefined,
  provider: 'manual',
  createdAt: '2025-11-01T09:00:00-06:00',
  updatedAt: paidAt ?? '2026-04-01T09:00:00-05:00',
  ...extra,
});
const entryPaid = S.slice(0, 84);
const entryWaived = S.slice(84, 86);
const entryUnpaid = S.slice(86, 88);
const projectPaid = S.slice(0, 54);
const projectLate = S.slice(54, 58);
const rocketeerPaid = memberTeams.slice(0, 22);
const rocketeerLate = memberTeams.slice(22, 25);
for (const t of entryPaid) {
  payments.push(payDoc(t, 'application', 400, 'paid', `2025-11-${String(randint(8, 30)).padStart(2, '0')}T${String(randint(9, 17)).padStart(2, '0')}:${String(randint(0, 59)).padStart(2, '0')}:00-06:00`));
}
for (const t of entryWaived) {
  payments.push(payDoc(t, 'application', 400, 'waived', undefined, { notes: 'Entry fee waived — returning finalist program.' }));
}
for (const t of entryUnpaid) {
  payments.push(payDoc(t, 'application', 400, 'unpaid', undefined, { notes: 'Invoice sent — awaiting university wire transfer.' }));
}
for (const t of projectPaid) {
  payments.push(payDoc(t, 'project', 700, 'paid', `2026-0${pick([3, 4])}-${String(randint(1, 9)).padStart(2, '0')}T${String(randint(9, 17)).padStart(2, '0')}:${String(randint(0, 59)).padStart(2, '0')}:00-05:00`));
}
for (const t of projectLate) {
  payments.push(payDoc(t, 'project', 1000, 'paid', `2026-04-${randint(12, 24)}T${String(randint(9, 17)).padStart(2, '0')}:15:00-05:00`, { notes: 'Late tier — $1,000 after Apr 10 5pm CT.' }));
}
for (const t of rocketeerPaid) {
  const n = (membersByTeam.get(t.id) ?? []).length || 1;
  payments.push(payDoc(t, 'rocketeer', 100 * n, 'paid', `2026-04-0${randint(1, 9)}T${String(randint(9, 17)).padStart(2, '0')}:${String(randint(0, 59)).padStart(2, '0')}:00-05:00`, { notes: `${n} rocketeers × $100` }));
}
for (const t of rocketeerLate) {
  const n = (membersByTeam.get(t.id) ?? []).length || 1;
  payments.push(payDoc(t, 'rocketeer', 150 * n, 'paid', `2026-04-${randint(13, 22)}T10:30:00-05:00`, { notes: `${n} rocketeers × $150 (late tier).` }));
}

// ---- 3. checkpoint submissions -------------------------------------------------
const specByTeam = new Map();
function specFor(t) {
  if (specByTeam.has(t.id)) return specByTeam.get(t.id);
  if (t.id === HERO_ID) {
    // Fixed — matches the extracted Ursa Major IV .ork so PRs, the technical
    // report table and the rocket record all agree.
    const heroSpec = { airframeDiameterMm: 102, liftoffWeightKg: 11.3, propulsionType: 'solid', cotsOrSrad: 'COTS', motorDesignation: 'AeroTech HP-L1000W', totalImpulseNs: 2702, staticStabilityPct: 2.1 };
    specByTeam.set(t.id, heroSpec);
    return heroSpec;
  }
  const tgt = targetFor(t);
  const srad = /srad/i.test(t.category || '') || /SRAD/.test(t.division || '');
  const hybrid = /hybrid|liquid/i.test(t.category || '');
  const motors10 = ['AeroTech M1939W', 'Cesaroni M2505', 'AeroTech M2500T', 'Cesaroni M3400WT'];
  const motors30 = ['Cesaroni N5800', 'AeroTech N3300R', 'Cesaroni N2540', 'Cesaroni O3400'];
  const motors45 = ['Cesaroni O8000', 'AeroTech O6300'];
  const spec = {
    airframeDiameterMm: pick([102, 114, 127, 152, 156]),
    liftoffWeightKg: round2(tgt >= 30000 ? 45 + rng() * 30 : 22 + rng() * 18),
    propulsionType: hybrid ? 'hybrid' : 'solid',
    cotsOrSrad: srad ? 'SRAD' : 'COTS',
    motorDesignation: srad ? `SRAD ${hybrid ? 'hybrid' : 'solid'} ${tgt >= 30000 ? 'N' : 'M'}-class` : pick(tgt >= 45000 ? motors45 : tgt >= 30000 ? motors30 : motors10),
    totalImpulseNs: Math.round(tgt >= 45000 ? 28000 + rng() * 12000 : tgt >= 30000 ? 14000 + rng() * 12000 : 5100 + rng() * 4600),
    staticStabilityPct: round2(1.5 + rng() * 0.8),
  };
  specByTeam.set(t.id, spec);
  return spec;
}
const specValues = (spec) => Object.entries(spec).map(([key, value]) => ({ key, value }));

const checkpointSubs = [];
const cpsDoc = (t, cpKey, status, values, extra = {}) => ({
  id: `cps-demo-${num(t)}-${cpKey}`,
  eventId,
  checkpointId: cpById[cpKey]?.id ?? `${eventId}-cp-${cpKey}`,
  checkpointKey: cpKey,
  teamId: t.id,
  status,
  values,
  deadline: cpById[cpKey]?.deadline,
  onTime: true,
  namingOk: true,
  createdAt: '2026-01-05T10:00:00-06:00',
  updatedAt: extra.reviewedAt ?? extra.submittedAt ?? '2026-05-01T10:00:00-05:00',
  ...extra,
});
const reviewStamp = (dateIso) => ({ reviewedBy: pick([REG_EMAIL, ADMIN_EMAIL]), reviewedAt: dateIso });

// PR1 + PR2 (pass/fail rocket-spec updates) for ~100 teams
for (const t of pr12Teams) {
  const spec = specFor(t);
  const isHero = t.id === HERO_ID;
  const r1 = rng();
  const st1 = isHero || r1 < 0.75 ? 'passed' : r1 < 0.93 ? 'submitted' : 'changes_requested';
  const sub1At = `2026-01-${String(randint(5, 15)).padStart(2, '0')}T${String(randint(9, 22)).padStart(2, '0')}:${String(randint(0, 59)).padStart(2, '0')}:00-06:00`;
  checkpointSubs.push(
    cpsDoc(t, 'pr1', st1, specValues(spec), {
      submittedAt: sub1At,
      ...(st1 === 'passed' ? { ...reviewStamp('2026-01-19T10:00:00-06:00'), scoreValue: 15 } : {}),
      ...(st1 === 'changes_requested' ? { ...reviewStamp('2026-01-19T10:00:00-06:00'), reviewNote: 'Static stability and total impulse disagree with the attached sim — please reconcile and resubmit.' } : {}),
    }),
  );
  const spec2 = { ...spec, liftoffWeightKg: round2(spec.liftoffWeightKg * (1 + rng() * 0.04 - 0.02)), totalImpulseNs: Math.round(spec.totalImpulseNs * (1 + rng() * 0.03 - 0.015)) };
  const r2 = rng();
  const st2 = isHero || r2 < 0.7 ? 'passed' : r2 < 0.9 ? 'submitted' : 'changes_requested';
  checkpointSubs.push(
    cpsDoc(t, 'pr2', st2, specValues(spec2), {
      submittedAt: `2026-02-${String(randint(18, 28)).padStart(2, '0')}T${String(randint(9, 22)).padStart(2, '0')}:${String(randint(0, 59)).padStart(2, '0')}:00-06:00`,
      ...(st2 === 'passed' ? { ...reviewStamp('2026-03-04T10:00:00-06:00'), scoreValue: 15 } : {}),
      ...(st2 === 'changes_requested' ? { ...reviewStamp('2026-03-04T10:00:00-06:00'), reviewNote: 'Recovery maturity evidence is missing — attach ejection-test results.' } : {}),
    }),
  );
}
// PR3 (video FRR) for ~70 teams
for (const t of pr3Teams) {
  const r = rng();
  const st = t.id === HERO_ID || r < 0.6 ? 'passed' : r < 0.9 ? 'submitted' : 'changes_requested';
  checkpointSubs.push(
    cpsDoc(t, 'pr3', st, [
      { key: 'flightVideoUrl', value: `https://video.demo.rockets.watch/frr/team-${num(t)}` },
      { key: 'flyerOfRecordPresent', value: true },
      { key: 'mentorPresent', value: true },
    ], {
      submittedAt: `2026-04-${String(randint(8, 16)).padStart(2, '0')}T${String(randint(9, 22)).padStart(2, '0')}:${String(randint(0, 59)).padStart(2, '0')}:00-05:00`,
      ...(st === 'passed' ? { ...reviewStamp('2026-04-20T10:00:00-05:00'), scoreValue: 15 } : {}),
      ...(st === 'changes_requested' ? { ...reviewStamp('2026-04-20T10:00:00-05:00'), reviewNote: 'The FRR video does not show the ejection-charge continuity check — re-record that segment.' } : {}),
    }),
  );
}
// Project Technical Report (rubric) for ~40 teams — real PDFs for 10, shared generic for the rest.
const MISNAMED = trTeams[13].id;
for (let i = 0; i < trTeams.length; i++) {
  const t = trTeams[i];
  const isHero = t.id === HERO_ID;
  const real = i < realPdfTeams.length;
  const assetKey = real ? `tech-report-${num(t)}` : `generic-report-${i % 3}`;
  const misnamed = t.id === MISNAMED;
  const fileName = misnamed ? `Team${num(t)}_Final_Report_v7.pdf` : `${num(t)}_${t.universityName ?? 'University'}_Technical Report.pdf`;
  checkpointSubs.push(
    cpsDoc(t, 'ptr', 'submitted', [{ key: 'reportFile', fileName, fileUrl: A(assetKey), fileKey: A(assetKey) }], {
      submittedAt: isHero ? '2026-05-06T16:42:00-05:00' : `2026-05-0${randint(2, 8)}T${String(randint(9, 22)).padStart(2, '0')}:${String(randint(0, 59)).padStart(2, '0')}:00-05:00`,
      ...(misnamed ? { namingOk: false, penalties: [{ code: 'naming', points: 5, note: 'File naming convention not followed' }] } : {}),
    }),
  );
}
// Administrative documents — school participation letters + insurance certificates.
for (const t of schoolTeams) {
  const r = rng();
  const st = t.id === HERO_ID || r < 0.7 ? 'passed' : r < 0.94 ? 'submitted' : 'changes_requested';
  checkpointSubs.push(
    cpsDoc(t, 'school-letter', st, [{ key: 'schoolLetter', fileName: `${num(t)}_School_Participation_Letter.pdf`, fileUrl: A('school-letter'), fileKey: A('school-letter') }], {
      submittedAt: `2026-04-${String(randint(15, 28)).padStart(2, '0')}T${String(randint(9, 18)).padStart(2, '0')}:00:00-05:00`,
      ...(st === 'passed' ? reviewStamp('2026-05-02T10:00:00-05:00') : {}),
      ...(st === 'changes_requested' ? { ...reviewStamp('2026-05-02T10:00:00-05:00'), reviewNote: 'Letter must be signed by a dean or department chair — this copy is unsigned.' } : {}),
    }),
  );
}
for (const t of insuranceTeams) {
  const r = rng();
  const st = t.id === HERO_ID || r < 0.72 ? 'passed' : r < 0.95 ? 'submitted' : 'changes_requested';
  checkpointSubs.push(
    cpsDoc(t, 'insurance', st, [{ key: 'insurance', fileName: `${num(t)}_Certificate_of_Insurance.pdf`, fileUrl: A('insurance-cert'), fileKey: A('insurance-cert') }], {
      submittedAt: `2026-04-${String(randint(15, 28)).padStart(2, '0')}T${String(randint(9, 18)).padStart(2, '0')}:30:00-05:00`,
      ...(st === 'passed' ? reviewStamp('2026-05-02T11:00:00-05:00') : {}),
      ...(st === 'changes_requested' ? { ...reviewStamp('2026-05-02T11:00:00-05:00'), reviewNote: 'ESRA must be listed as an additional insured — certificate omits it.' } : {}),
    }),
  );
}

// ---- 4. portal submissions -----------------------------------------------------
const portalSubs = [];
{
  const [p1, p2, p3] = portalPendingTeams;
  const p1Members = membersFor(rng, 4);
  portalSubs.push({
    id: 'sub-demo-1',
    eventId,
    status: 'pending',
    submittedAt: '2026-07-08T14:12:00-05:00',
    targetTeamId: p1.id,
    fields: {
      teamName: p1.teamName,
      universityName: p1.universityName,
      bio: 'We are a student-run sounding rocket team now in our fourth competition year. This season we moved to a fully in-house composite airframe and a redundant SRAD telemetry stack.',
      funFact: 'Our recovery harness is sewn by the same teammate who makes the team’s launch-day pancakes.',
      contactName: p1Members[0].name,
      contactEmail: `captain.${num(p1)}@demo.rockets.watch`,
      members: p1Members,
      social: { instagram: `@${(p1.teamName || 'team').toLowerCase().replace(/[^a-z0-9]+/g, '')}`, website: `https://rocketry.demo.rockets.watch/${num(p1)}` },
    },
    media: [{ id: 'subm-demo-1-photo', role: 'team_photo', fileName: `team-${num(p1)}-photo.png`, mimeType: 'image/png', byteSize: A('sub-photo'), url: A('sub-photo') }],
  });
  portalSubs.push({
    id: 'sub-demo-2',
    eventId,
    status: 'pending',
    submittedAt: '2026-07-08T18:47:00-05:00',
    targetTeamId: p2.id,
    fields: {
      rocketName: 'Sirocco II',
      expectedAltitude: `${targetFor(p2).toLocaleString('en-US')} FT`,
      motorClass: targetFor(p2) >= 30000 ? 'N' : 'M',
      recoverySystem: 'Dual deploy — 24" drogue at apogee, 120" main at 1,500 ft',
      avionics: 'Two COTS altimeters + SRAD GPS telemetry at 915 MHz',
      freeform: 'Updated rocket specs after our final static fire — please replace what is on file.',
    },
    media: [],
  });
  portalSubs.push({
    id: 'sub-demo-3',
    eventId,
    status: 'pending',
    submittedAt: '2026-07-09T08:05:00-05:00',
    targetTeamId: p3.id,
    fields: {
      funFact: 'Every fin can we have ever flown is signed by the whole team before integration.',
      social: { instagram: `@${(p3.teamName || 'team').toLowerCase().replace(/[^a-z0-9]+/g, '')}rocketry` },
    },
    media: [],
  });
  portalSubs.push({
    id: 'sub-demo-4',
    eventId,
    status: 'changes_requested',
    submittedAt: '2026-07-04T15:20:00-05:00',
    reviewedAt: '2026-07-05T09:32:00-05:00',
    reviewedBy: ADMIN_EMAIL,
    targetTeamId: portalCrTeam.id,
    fields: {
      teamName: portalCrTeam.teamName,
      bio: 'Rocketry club founded 2019. We build stuff that goes fast and (usually) comes back.',
      contactEmail: `captain.${num(portalCrTeam)}@demo.rockets.watch`,
    },
    media: [],
    changeRequests: [
      {
        id: 'cr-demo-1',
        target: 'bio',
        targetLabel: 'Bio',
        status: 'open',
        createdBy: ADMIN_EMAIL,
        createdByName: 'Dana Fields',
        createdAt: '2026-07-05T09:32:00-05:00',
        messages: [
          { id: 'crm-demo-1', author: 'reviewer', authorName: 'Dana Fields', body: 'This bio will be read on the livestream — could you expand it to 2–3 sentences and mention your university and division? “usually comes back” will get flagged by broadcast standards.', at: '2026-07-05T09:32:00-05:00' },
          { id: 'crm-demo-2', author: 'team', authorName: 'Team captain', body: 'Fair enough! We will send an updated bio with our division and a bit about this year’s SRAD hybrid work by Friday.', at: '2026-07-06T19:04:00-05:00' },
        ],
      },
    ],
  });
}

// ---- 5. flights ------------------------------------------------------------------
const LAUNCH_DAY = '2026-06-24';
const atLaunchDay = (mins) => `${LAUNCH_DAY}T${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}:00-05:00`;
const FLIGHT_NOTES = [
  'Nominal flight — clean dual deploy, recovered 1.2 km downrange.',
  'Slight weathercock off the rail; both events nominal.',
  'Main deployed early at drogue event — descent stayed within limits.',
  'Textbook flight. Recovery crew back in 25 minutes.',
  'Mach transition buffet visible on video; structure nominal.',
];
const flights = [];
const flightByTeam = new Map();
for (let i = 0; i < recoveredFlightTeams.length; i++) {
  const t = recoveredFlightTeams[i];
  const tgt = t.id === HERO_ID ? HERO_APOGEE_FT : targetFor(t);
  let delta = (rng() * 2 - 1) * 0.12;
  if (i === 20) delta = -0.34; // outliers
  if (i === 27) delta = 0.26;
  if (t.id === HERO_ID) delta = 0.028;
  const actual = Math.round(tgt * (1 + delta));
  const mins = 8 * 60 + i * 14 + randint(0, 9);
  const doc = {
    id: `flt-demo-${num(t)}`,
    eventId,
    teamId: t.id,
    rocketId: rocketByTeam.get(t.id)?.id ?? `rkt-${num(t)}`,
    padId: state.pads[i % state.pads.length]?.id,
    launchTime: atLaunchDay(mins),
    status: 'recovered',
    expectedAltitude: `${tgt.toLocaleString('en-US')} FT`,
    expectedAltitudeFt: tgt,
    actualAltitude: `${actual.toLocaleString('en-US')} FT`,
    actualAltitudeFt: actual,
    officialAltitude: `${actual.toLocaleString('en-US')} FT`,
    officialAltitudeFt: actual,
    recoveryStatus: 'recovered',
    resultNotes: chance(0.4) ? pick(FLIGHT_NOTES) : undefined,
    createdAt: atLaunchDay(mins),
    updatedAt: atLaunchDay(mins + 40),
  };
  flights.push(doc);
  flightByTeam.set(t.id, doc);
}
for (let i = 0; i < waitingFlightTeams.length; i++) {
  const t = waitingFlightTeams[i];
  const tgt = targetFor(t);
  const mins = 15 * 60 + 25 + i * 18;
  flights.push({
    id: `flt-demo-${num(t)}`,
    eventId,
    teamId: t.id,
    rocketId: rocketByTeam.get(t.id)?.id ?? `rkt-${num(t)}`,
    padId: state.pads[(i + 5) % state.pads.length]?.id,
    launchTime: atLaunchDay(mins),
    status: 'launched',
    expectedAltitude: `${tgt.toLocaleString('en-US')} FT`,
    expectedAltitudeFt: tgt,
    recoveryStatus: 'in_progress',
    recoveryDeadline: atLaunchDay(mins + 45),
    createdAt: atLaunchDay(mins),
    updatedAt: atLaunchDay(mins),
  });
}
for (let i = 0; i < lostFlightTeams.length; i++) {
  const t = lostFlightTeams[i];
  const tgt = targetFor(t);
  const mins = 13 * 60 + 10 + i * 31;
  flights.push({
    id: `flt-demo-${num(t)}`,
    eventId,
    teamId: t.id,
    rocketId: rocketByTeam.get(t.id)?.id ?? `rkt-${num(t)}`,
    padId: state.pads[(i + 11) % state.pads.length]?.id,
    launchTime: atLaunchDay(mins),
    status: 'launched',
    expectedAltitude: `${tgt.toLocaleString('en-US')} FT`,
    expectedAltitudeFt: tgt,
    actualAltitudeFt: Math.round(tgt * (0.9 + rng() * 0.15)),
    recoveryStatus: 'not_recovered',
    resultNotes: 'No visual after apogee; telemetry lost below 2,000 ft. Ground search suspended at dusk.',
    createdAt: atLaunchDay(mins),
    updatedAt: atLaunchDay(mins + 120),
  });
}

// ---- 6. judge assignments + score sheets ------------------------------------------
const judgeAssignments = [];
const jaDoc = (t, judge, component, status, suffix) => ({
  id: `ja-demo-${suffix}-${num(t)}-${judgeShort(judge)}`,
  eventId,
  judgeId: judgeId(judge),
  teamId: t.id,
  component,
  status,
  createdAt: '2026-05-12T09:00:00-05:00',
  updatedAt: '2026-06-16T09:00:00-05:00',
});
// Technical Report: 2 judges per team over the 40 teams with reports (round-robin,
// mirroring JudgeAssign's distribute logic but with a 2-judge stride).
const trJudgePair = (i) => [judges[(2 * i) % judges.length], judges[(2 * i + 1) % judges.length]];
// D&I: single-judge walk lists over 30 teams.
const diJudge = (i) => judges[i % judges.length];

const scoreSheets = [];
const tierByTeam = new Map();
const ratedBand = (criterion, tier) => {
  // criterion.bands is top-band-first (Outstanding → Unsatisfactory)
  const bands = criterion.bands ?? [];
  const jitter = chance(0.3) ? (chance(0.5) ? 1 : -1) : 0;
  const idx = Math.max(0, Math.min(bands.length - 1, tier + jitter));
  return bands[idx];
};
function buildSheet(t, judge, tier, status, submittedAt, lineCount) {
  const rocket = rocketByTeam.get(t.id);
  const criteria = lineCount != null ? trCriteria.slice(0, lineCount) : trCriteria;
  const lines = criteria.map((c) => {
    if (c.kind === 'passFail') {
      const pass = tier < 3 || chance(0.6);
      return { criterionId: c.id, bandId: `${c.id}.${pass ? 'pass' : 'fail'}`, points: pass ? (c.passFailPoints ?? c.maxPoints) : 0 };
    }
    const band = ratedBand(c, tier);
    return { criterionId: c.id, bandId: band.id, points: randint(band.min, band.max) };
  });
  return {
    id: `ss-demo-${num(t)}-${judgeShort(judge)}`,
    eventId,
    rubricId: trRubric.id,
    schemeId: 'irec2026',
    component: 'technicalReport',
    teamId: t.id,
    judgeId: judgeId(judge),
    status,
    lines,
    feedback: status === 'submitted' || chance(0.5) ? feedbackFor(rng, tier, t.teamName, rocket?.rocketName) : undefined,
    privateNotes: status === 'submitted' ? privateNoteFor(rng) : undefined,
    submittedAt,
    createdAt: '2026-06-09T08:00:00-05:00',
    updatedAt: submittedAt ?? '2026-06-14T17:20:00-05:00',
  };
}

const scoredSet = new Set(scoredTeams.map((t) => t.id));
for (let i = 0; i < trTeams.length; i++) {
  const t = trTeams[i];
  const scored = scoredSet.has(t.id);
  const tier = t.id === HERO_ID ? 0 : rng() < 0.2 ? 0 : rng() < 0.55 ? 1 : rng() < 0.85 ? 2 : 3;
  tierByTeam.set(t.id, tier);
  for (const judge of trJudgePair(i)) {
    judgeAssignments.push(jaDoc(t, judge, 'technicalReport', scored ? 'submitted' : 'assigned', 'tr'));
    if (scored) {
      const submittedAt = `2026-06-${String(randint(10, 15)).padStart(2, '0')}T${String(randint(9, 20)).padStart(2, '0')}:${String(randint(0, 59)).padStart(2, '0')}:00-05:00`;
      scoreSheets.push(buildSheet(t, judge, tier, 'submitted', submittedAt));
    }
  }
}
for (let i = 0; i < diTeams.length; i++) {
  judgeAssignments.push(jaDoc(diTeams[i], diJudge(i), 'designImplementation', 'assigned', 'di'));
}
// Rivera's in-progress work: 5 extra TR assignments with draft sheets.
for (const t of riveraDraftTeams) {
  judgeAssignments.push(jaDoc(t, RIVERA, 'technicalReport', 'in_progress', 'tr'));
  scoreSheets.push(buildSheet(t, RIVERA, tierByTeam.get(t.id) ?? 1, 'draft', undefined, randint(2, 5)));
}

// ---- 7. consolidation + team scores + ledger (REAL engine) ------------------------
const ledgerPlan = [
  [scoredTeams[5], { kind: 'other', points: -10, label: 'Late progress-report resubmission', notes: 'PR2 correction package arrived after the agreed extension.' }],
  [scoredTeams[1], { kind: 'other', points: 15, label: 'Flawless recovery bonus', notes: 'Full vehicle recovered flight-ready inside 20 minutes.' }],
  [scoredTeams[8], { kind: 'conduct', points: -20, code: 'unsafe.ppe', label: 'Failure to use appropriate personal protective equipment', notes: 'Team member handling energetics without safety glasses at the prep table.' }],
  [scoredTeams[12], { kind: 'payload', points: -100, code: 'payload.mass', label: 'Payload mass requirement violation', notes: 'Payload weighed 3.72 kg at check-in — under the 4 kg requirement.' }],
  [scoredTeams[3], { kind: 'cubeBonus', points: 50, code: 'bonus.payloadCube', label: 'Payload Cube Unit adopted while exempt', notes: '' }],
  [scoredTeams[17], { kind: 'other', points: -25, label: 'Range safety violation', notes: 'Entered the recovery zone before DaVinci released the team.' }],
];
const ledgerEntries = ledgerPlan.map(([t, e], i) => ({
  id: `led-demo-${i + 1}`,
  eventId,
  teamId: t.id,
  recordedBy: ADMIN_EMAIL,
  createdAt: `2026-06-24T${17 + (i % 3)}:0${i}:00-05:00`,
  ...e,
}));
const ledgerByTeam = new Map();
for (const l of ledgerEntries) {
  ledgerByTeam.set(l.teamId, [...(ledgerByTeam.get(l.teamId) ?? []), l]);
}

const NAMING_MISS_TEAM = scoredTeams[7].id; // pr2 misnamed → −5 in the progress component
const teamScores = [];
const trPointsByTeam = new Map();
for (const t of scoredTeams) {
  // Consolidate = mean of the submitted sheets per criterion (mirrors consolidate()).
  const sheets = scoreSheets.filter((s) => s.teamId === t.id && s.status === 'submitted');
  const consolidated = {};
  for (const c of trCriteria) {
    const pts = sheets.map((s) => s.lines.find((l) => l.criterionId === c.id)?.points).filter((x) => typeof x === 'number');
    if (pts.length) consolidated[c.id] = Math.round((pts.reduce((a, b) => a + b, 0) / pts.length) * 100) / 100;
  }
  const progress = ['entry', 'pr1', 'pr2', 'pr3'].map((key) => ({
    key,
    correctness: true,
    completeness: true,
    timeliness: true,
    namingCorrect: !(key === 'pr2' && t.id === NAMING_MISS_TEAM),
  }));
  const flight = flightByTeam.get(t.id);
  const tgt = t.id === HERO_ID ? HERO_APOGEE_FT : targetFor(t);
  const declared = Math.round(tgt * (1 + (rng() * 0.1 - 0.05)));
  const input = {
    schemeId: 'irec2026',
    category: schemeCategory(t),
    progress: Object.fromEntries(progress.map((p) => [p.key, { present: true, correctness: p.correctness, completeness: p.completeness, timeliness: p.timeliness, namingPenalty: !p.namingCorrect }])),
    technicalReport: consolidated,
    designImplementation: {}, // D&I is scored on-site later in the week — no sheets yet
    dtegCompliant: true,
    apogeeTargetFt: tgt,
    apogeeActualFt: flight?.officialAltitudeFt ?? null,
    recoverySuccess: flight?.recoveryStatus === 'recovered',
    ledger: (ledgerByTeam.get(t.id) ?? []).map((l) => ({ kind: l.kind, points: l.points, label: l.label, code: l.code })),
    declaredApogeeFt: declared,
  };
  const computed = computeIrec2026(input); // ← the REAL scoring engine
  trPointsByTeam.set(t.id, computed.components.technicalReport.points);
  teamScores.push({
    id: `tscore-${t.id}`,
    eventId,
    teamId: t.id,
    schemeId: 'irec2026',
    category: input.category,
    progress,
    apogeeTargetFt: tgt,
    declaredApogeeFt: declared,
    declaredApogeeLocked: true,
    declaredApogeeAt: '2026-06-23T12:00:00-05:00',
    dtegCompliant: true,
    computed,
    computedAt: '2026-06-25T18:30:00-05:00',
    createdAt: '2026-06-09T08:00:00-05:00',
    updatedAt: '2026-06-25T18:30:00-05:00',
  });
  // Mirror ScoringService.recompute → the leaderboard reads the flight score.
  if (flight) {
    flight.scoreValue = computed.finalScore;
    flight.score = String(Math.round(computed.finalScore));
  }
}
// Backfill ptr checkpoint status for scored teams (report reviewed → 'scored').
for (const t of scoredTeams) {
  const sub = checkpointSubs.find((c) => c.teamId === t.id && c.checkpointKey === 'ptr');
  if (sub) {
    sub.status = 'scored';
    sub.scoreValue = round2(trPointsByTeam.get(t.id) ?? 0);
    sub.reviewedAt = '2026-06-16T09:00:00-05:00';
    sub.reviewedBy = 'judging-panel';
  }
}
// Publish the top of the field (+ the hero) so the portal shows published scores.
const ranked = [...teamScores].sort((a, b) => b.computed.finalScore - a.computed.finalScore);
const publishIds = new Set([...ranked.slice(0, 12).map((x) => x.teamId), HERO_ID]);
for (const ts of teamScores) {
  if (publishIds.has(ts.teamId)) {
    ts.published = true;
    ts.publishedAt = '2026-06-26T09:00:00-05:00';
    ts.inquiry = { status: 'none', windowClosesAt: '2026-07-03T09:00:00-05:00' };
  }
}

// ---- 8. sessions + awards ----------------------------------------------------------
const eligibleRanked = ranked.filter((x) => x.category !== 'demo' && x.computed.eligibility.categoryPlacementEligible);
const podiumTeams = eligibleRanked.slice(0, 12).map((x) => state.teams.find((t) => t.id === x.teamId));
const sessions = [
  { id: 'ses-demo-podium', eventId, kind: 'podium', name: 'Podium Session — Conference Day', date: '2026-06-22', rubricId: `${eventId}-irec2026-podium`, selectedTeamIds: podiumTeams.map((t) => t.id), createdAt: '2026-06-01T09:00:00-05:00', updatedAt: '2026-06-22T08:00:00-05:00' },
  { id: 'ses-demo-poster', eventId, kind: 'poster', name: 'Poster Session — Conference Day', date: '2026-06-22', createdAt: '2026-06-01T09:00:00-05:00', updatedAt: '2026-06-22T08:00:00-05:00' },
];
const sessionSlots = [];
for (let i = 0; i < podiumTeams.length; i++) {
  const t = podiumTeams[i];
  const mins = 9 * 60 + i * 25;
  sessionSlots.push({
    id: `slot-demo-podium-${String(i + 1).padStart(2, '0')}`,
    eventId,
    sessionId: 'ses-demo-podium',
    teamId: t.id,
    time: `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`,
    room: i % 2 === 0 ? 'Summit Hall A' : 'Summit Hall B',
    presenter: (membersByTeam.get(t.id) ?? [])[0]?.name,
    status: i < 5 ? 'done' : 'scheduled',
    createdAt: '2026-06-01T09:00:00-05:00',
    updatedAt: '2026-06-22T08:00:00-05:00',
  });
}
const posterTeams = scoredTeams.slice(12, 22);
for (let i = 0; i < posterTeams.length; i++) {
  sessionSlots.push({
    id: `slot-demo-poster-${String(i + 1).padStart(2, '0')}`,
    eventId,
    sessionId: 'ses-demo-poster',
    teamId: posterTeams[i].id,
    time: '13:00',
    table: `T-${String(i + 1).padStart(2, '0')}`,
    status: 'scheduled',
    createdAt: '2026-06-01T09:00:00-05:00',
    updatedAt: '2026-06-22T08:00:00-05:00',
  });
}
const bestTr = [...trPointsByTeam.entries()].filter(([id]) => id !== HERO_ID).sort((a, b) => b[1] - a[1])[0]?.[0];
// Team Spirit goes to a memberful team that didn't already win something.
const takenAwardIds = new Set([...eligibleRanked.slice(0, 3).map((x) => x.teamId), bestTr]);
const spiritTeam = memberTeams.find((t) => t.id !== HERO_ID && !takenAwardIds.has(t.id)) ?? memberTeams[10];
const awards = [
  { id: 'awd-demo-overall-1', kind: 'overallWinner', name: '1st Place — Overall', place: 1, winnerTeamId: eligibleRanked[0]?.teamId, order: 1 },
  { id: 'awd-demo-overall-2', kind: 'overallWinner', name: '2nd Place — Overall', place: 2, winnerTeamId: eligibleRanked[1]?.teamId, order: 2 },
  { id: 'awd-demo-overall-3', kind: 'overallWinner', name: '3rd Place — Overall', place: 3, winnerTeamId: eligibleRanked[2]?.teamId, order: 3 },
  { id: 'awd-demo-spirit', kind: 'teamSpirit', name: 'Team Spirit Award', winnerTeamId: spiritTeam.id, order: 4 },
  { id: 'awd-demo-furfaro', kind: 'furfaro', name: 'Technical Excellence Award (Furfaro)', winnerTeamId: bestTr, order: 5 },
].map((a) => ({ ...a, eventId, status: 'final', createdAt: '2026-06-26T18:00:00-05:00', updatedAt: '2026-06-27T20:00:00-05:00' }));

// ---- 9. media ------------------------------------------------------------------------
const media = [];
for (const t of photoTeams) {
  media.push({
    id: `med-demo-${num(t)}-team`,
    eventId,
    ownerType: 'team',
    ownerId: t.id,
    type: 'team_photo',
    url: A(`team-photo-${num(t)}`),
    fileName: `team-${num(t)}-photo.png`,
    mimeType: 'image/png',
    byteSize: A(`team-photo-${num(t)}`),
    approvedForBroadcast: true,
    uploadedAt: '2026-06-18T12:00:00-05:00',
    uploadedBy: 'seed-demo',
  });
}
for (const t of rocketPhotoTeams) {
  media.push({
    id: `med-demo-${num(t)}-rocket`,
    eventId,
    ownerType: 'team',
    ownerId: t.id,
    type: 'rocket_photo',
    url: A(`rocket-photo-${num(t)}`),
    fileName: `team-${num(t)}-rocket.png`,
    mimeType: 'image/png',
    byteSize: A(`rocket-photo-${num(t)}`),
    approvedForBroadcast: true,
    uploadedAt: '2026-06-18T12:00:00-05:00',
    uploadedBy: 'seed-demo',
  });
}

// ---- 10. ops pipeline enrichment --------------------------------------------------------
// Stamp sequence follows the seeded pipeline: check_in → flight_safety →
// final_safety → queue → pad → launch → recovery.
const stampsThrough = (step, baseMin) => {
  const seq = [
    ['check_in', 'checkInAt'],
    ['flight_safety', 'flightSafetyAt'],
    ['final_safety', 'finalSafetyAt'],
    ['queue', 'queuedAt'],
    ['pad', 'padAt'],
    ['launch', 'launchAt'],
    ['recovery', 'recoveryAt'],
  ];
  const idx = seq.findIndex(([k]) => k === step);
  const stamps = {};
  for (let i = 0; i <= idx; i++) stamps[seq[i][1]] = atLaunchDay(baseMin + i * 22);
  return stamps;
};
const opsPatches = [
  ['asn-0', { opsStepKey: 'pad', opsStamps: stampsThrough('pad', 6 * 60 + 55) }],
  ['asn-1', { opsStepKey: 'pad', opsStamps: stampsThrough('pad', 7 * 60 + 10) }],
  ['asn-2', { opsStepKey: 'pad', opsStamps: stampsThrough('pad', 7 * 60 + 25) }],
  ['asn-3', { opsStepKey: 'queue', opsStamps: stampsThrough('queue', 7 * 60 + 40) }],
  ['asn-4', { opsStepKey: 'queue', opsStamps: stampsThrough('queue', 7 * 60 + 55) }],
  ['asn-5', { opsStepKey: 'queue', opsStamps: stampsThrough('queue', 8 * 60 + 10) }],
  ['asn-6', { opsStepKey: 'flight_safety', opsStamps: stampsThrough('flight_safety', 8 * 60 + 25) }],
].map(([id, body]) => [id, { ...body, updatedAt: atLaunchDay(9 * 60 + 30) }]);
const newAssignments = [];
if (gateTeams[0]) {
  newAssignments.push({
    id: `asn-demo-${num(gateTeams[0])}`, eventId, teamId: gateTeams[0].id, rocketId: rocketByTeam.get(gateTeams[0].id)?.id ?? '',
    status: 'waiting', opsStepKey: 'check_in', opsStamps: stampsThrough('check_in', 9 * 60 + 5), updatedAt: atLaunchDay(9 * 60 + 5),
  });
}
if (gateTeams[1]) {
  newAssignments.push({
    id: `asn-demo-${num(gateTeams[1])}`, eventId, teamId: gateTeams[1].id, rocketId: rocketByTeam.get(gateTeams[1].id)?.id ?? '',
    status: 'hold', opsStepKey: 'flight_safety', opsStamps: stampsThrough('flight_safety', 8 * 60 + 50),
    opsHolds: [{ role: 'safetyReviewer', note: 'Hold — recovery harness attachment point shows fraying. Replace the webbing loop and return for re-inspection.', at: atLaunchDay(9 * 60 + 41) }],
    updatedAt: atLaunchDay(9 * 60 + 41),
  });
}
if (gateTeams[2]) {
  const maxQueue = Math.max(0, ...(state.assignments ?? []).filter((a) => !a.id.startsWith('asn-demo-')).map((a) => a.queuePosition ?? 0));
  newAssignments.push({
    id: `asn-demo-${num(gateTeams[2])}`, eventId, teamId: gateTeams[2].id, rocketId: rocketByTeam.get(gateTeams[2].id)?.id ?? '',
    status: 'on_deck', queuePosition: maxQueue + 1, opsStepKey: 'queue', opsStamps: stampsThrough('queue', 8 * 60 + 35), updatedAt: atLaunchDay(9 * 60 + 55),
  });
}

// =============================================================================
// ASSET RESOLUTION — render/upload only what a previous run didn't leave behind.
// =============================================================================
function existingUrlFor(key) {
  const m = /^team-photo-(.+)$/.exec(key) ?? /^rocket-photo-(.+)$/.exec(key);
  if (m) {
    const id = key.startsWith('team-photo-') ? `med-demo-${m[1]}-team` : `med-demo-${m[1]}-rocket`;
    return existingMedia.get(id)?.url;
  }
  if (key === 'sub-photo') return existingSubs.get('sub-demo-1')?.media?.[0]?.url;
  if (key.startsWith('tech-report-')) {
    const n = key.slice('tech-report-'.length);
    return existingCps.get(`cps-demo-${n}-ptr`)?.values?.find((v) => v.key === 'reportFile')?.fileUrl;
  }
  if (key.startsWith('generic-report-')) {
    const v = Number(key.slice('generic-report-'.length));
    for (let i = realPdfTeams.length; i < trTeams.length; i++) {
      if (i % 3 !== v) continue;
      const url = existingCps.get(`cps-demo-${num(trTeams[i])}-ptr`)?.values?.find((x) => x.key === 'reportFile')?.fileUrl;
      if (url) return url;
    }
    return undefined;
  }
  if (key === 'school-letter') {
    for (const t of schoolTeams) {
      const url = existingCps.get(`cps-demo-${num(t)}-school-letter`)?.values?.find((x) => x.key === 'schoolLetter')?.fileUrl;
      if (url) return url;
    }
  }
  if (key === 'insurance-cert') {
    for (const t of insuranceTeams) {
      const url = existingCps.get(`cps-demo-${num(t)}-insurance`)?.values?.find((x) => x.key === 'insurance')?.fileUrl;
      if (url) return url;
    }
  }
  return undefined;
}

function defineAssets() {
  for (const t of photoTeams) assetDefs.set(`team-photo-${num(t)}`, { type: 'png', name: `team-${num(t)}-photo.png`, kind: 'image', html: () => teamPhotoHtml(t) });
  for (const t of rocketPhotoTeams) {
    const rname = t.id === HERO_ID ? 'Ursa Major IV' : rocketByTeam.get(t.id)?.rocketName || `Rocket ${num(t)}`;
    assetDefs.set(`rocket-photo-${num(t)}`, { type: 'png', name: `team-${num(t)}-rocket.png`, kind: 'image', html: () => rocketPhotoHtml(t, rname) });
  }
  assetDefs.set('sub-photo', { type: 'png', name: `team-${num(portalPendingTeams[0])}-photo-updated.png`, kind: 'image', html: () => teamPhotoHtml(portalPendingTeams[0]) });
  for (const t of realPdfTeams) {
    const isHero = t.id === HERO_ID;
    const rname = isHero ? 'Ursa Major IV' : rocketByTeam.get(t.id)?.rocketName || `${t.teamName} Mk. II`;
    const spec = specByTeam.get(t.id) ?? specFor(t);
    const specRows = [
      ['Airframe diameter', `${spec.airframeDiameterMm} mm`, 'Inspection'],
      ['Liftoff mass', `${spec.liftoffWeightKg} kg`, 'Test (measured)'],
      ['Propulsion', `${spec.motorDesignation} (${spec.cotsOrSrad})`, 'Inspection'],
      ['Total impulse', `${spec.totalImpulseNs.toLocaleString('en-US')} N·s`, 'Analysis + static fire'],
      ['Static stability', `${spec.staticStabilityPct} cal`, 'Analysis (OpenRocket)'],
      ['Target apogee', `${(isHero ? HERO_APOGEE_FT : targetFor(t)).toLocaleString('en-US')} ft AGL`, 'Analysis'],
    ];
    assetDefs.set(`tech-report-${num(t)}`, { type: 'pdf', name: `${num(t)}_${(t.universityName ?? 'University').replace(/\s+/g, '_')}_Technical_Report.pdf`, kind: 'doc', html: () => techReportHtml(t, rname, specRows, { full: isHero }) });
  }
  for (const v of [0, 1, 2]) assetDefs.set(`generic-report-${v}`, { type: 'pdf', name: `Technical_Report_submission_${v + 1}.pdf`, kind: 'doc', html: () => genericReportHtml(v) });
  assetDefs.set('school-letter', { type: 'pdf', name: 'School_Participation_Letter.pdf', kind: 'doc', html: () => adminLetterHtml('school') });
  assetDefs.set('insurance-cert', { type: 'pdf', name: 'Certificate_of_Insurance.pdf', kind: 'doc', html: () => adminLetterHtml('insurance') });
}

const resolvedAssets = new Map(); // key → { url, byteSize }
async function resolveAssets() {
  defineAssets();
  let reused = 0;
  let rendered = 0;
  for (const [key, def] of assetDefs) {
    const prior = await alive(existingUrlFor(key));
    if (prior) {
      resolvedAssets.set(key, prior);
      reused++;
      continue;
    }
    const buf = def.type === 'png' ? await renderPng(def.html()) : await renderPdf(def.html());
    const up = await uploadFile(buf, def.name, def.kind, def.type === 'png' ? 'image/png' : 'application/pdf');
    resolvedAssets.set(key, { url: up.url, byteSize: buf.length, key: up.key });
    rendered++;
  }
  console.log(`✓ assets: ${rendered} rendered+uploaded, ${reused} reused from a previous run`);
}

/** Replace {__asset} placeholders in a document (url for url/fileUrl/fileKey fields, byteSize for byteSize). */
function materialize(obj) {
  if (Array.isArray(obj)) return obj.map(materialize);
  if (obj && typeof obj === 'object') {
    if (obj.__asset) throw new Error('asset placeholder outside a known field');
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v && typeof v === 'object' && v.__asset) {
        const asset = resolvedAssets.get(v.__asset);
        if (!asset) throw new Error(`unresolved asset ${v.__asset}`);
        out[k] = k === 'byteSize' ? asset.byteSize : k === 'fileKey' ? (asset.key ?? asset.url) : asset.url;
      } else {
        out[k] = materialize(v);
      }
    }
    return out;
  }
  return obj;
}

// =============================================================================
// HERO TEAM — ork ingestion + roster + captain account
// =============================================================================
async function seedHero() {
  const heroRocket = rocketByTeam.get(HERO_ID) ?? { id: 'rkt-31', teamId: HERO_ID, createdAt: '2026-06-08T08:00:00.000Z' };
  const orkAlive = await alive(heroRocket.orkFileUrl);
  let rocketPatch;
  if (orkAlive && heroRocket.ork && heroRocket.rocketName === 'Ursa Major IV') {
    rocketPatch = { rocketPhotoId: 'med-demo-31-rocket', approvedForBroadcast: true, updatedAt: '2026-06-20T12:00:00-05:00' };
    console.log('✓ hero rocket: existing Ursa Major IV .ork kept (file still resolves)');
  } else {
    const orkPath = resolve(here, '.ingest-cache', 'team2-grinnell.ork');
    const orkBuf = readFileSync(orkPath);
    const extract = extractOrk(new Uint8Array(orkBuf), 'team-31.ork');
    const up = await uploadFile(orkBuf, 'team-31-ursa-major-iv.ork', 'ork', 'application/octet-stream');
    let decals = 0;
    if (extract.decals) {
      for (const [name, dataUrl] of Object.entries(extract.decals)) {
        const m = dataUrl.match(/^data:([^;]+);base64,(.*)$/);
        if (!m) continue;
        const dup = await uploadFile(Buffer.from(m[2], 'base64'), `team-31-${name}`, 'image', m[1]);
        extract.decals[name] = dup.url;
        decals++;
      }
    }
    const fields = toRocketFields(extract);
    rocketPatch = {
      ...fields,
      rocketName: 'Ursa Major IV',
      expectedAltitudeFt: fields.expectedAltitudeFt ?? 10400,
      expectedAltitude: `${(fields.expectedAltitudeFt ?? 10400).toLocaleString('en-US')} FT`,
      motorDesignation: fields.motorType ?? 'AeroTech M2500T',
      propulsionType: 'solid',
      cotsOrSrad: 'COTS',
      totalImpulseNs: extract.rocket?.motor?.totalImpulseNs ?? 7450,
      orkFileKey: up.key,
      orkFileUrl: up.url,
      orkFileName: 'team-31-ursa-major-iv.ork',
      rocketPhotoId: 'med-demo-31-rocket',
      approvedForBroadcast: true,
      updatedAt: '2026-06-20T12:00:00-05:00',
    };
    console.log(`✓ hero rocket: .ork uploaded + extracted (${decals} decals) — “Ursa Major IV”, ${rocketPatch.expectedAltitude}`);
  }
  if (rocketByTeam.get(HERO_ID)) await patch('rockets', heroRocket.id, rocketPatch);
  else await post('rockets', { ...heroRocket, ...rocketPatch });

  await patch('teams', HERO_ID, {
    teamName: 'AeroBears',
    contact: { name: 'Maya Ellison', email: 'aerobears.captain@demo.rockets.watch' },
    members: HERO_MEMBERS,
    bio: 'The AeroBears are Lenoir-Rhyne University’s student rocketry program. Ursa Major IV is the team’s fourth-generation vehicle — an M-class demonstration flight with a fully SRAD avionics bay.',
    funFact: 'Every AeroBears rocket carries a tiny carved wooden bear in the nose cone.',
    registrationStatus: 'registered',
    approvedForBroadcast: true,
    active: true,
    teamPhotoId: 'med-demo-31-team',
    rocketPhotoId: 'med-demo-31-rocket',
    updatedAt: '2026-06-20T12:00:00-05:00',
  });

  // Captain account + membership (same shape/ids as backfill-captains.mjs, which
  // skipped this team because the roster had no contact email at backfill time).
  await post('users', {
    id: `usr-cap-${HERO_ID}`,
    email: 'aerobears.captain@demo.rockets.watch',
    displayName: 'Maya Ellison',
    kind: 'team',
    authProvider: 'local',
    active: true,
    createdAt: '2026-06-20T12:00:00-05:00',
  });
  await post('memberships', {
    id: `mem-cap-${HERO_ID}`,
    userId: `usr-cap-${HERO_ID}`,
    role: 'teamCaptain',
    eventId,
    teamId: HERO_ID,
    status: 'active',
    createdAt: '2026-06-20T12:00:00-05:00',
  });
  console.log('✓ hero team: AeroBears #31 — 6 members, captain account usr-cap-team-31, media + contact set');
}

// =============================================================================
// WRITE PHASE
// =============================================================================
async function writeAll() {
  // media first — team docs point at these ids
  for (const m of media) await post('media', materialize(m));
  console.log(`✓ media: ${media.length} rows (${photoTeams.length} team photos, ${rocketPhotoTeams.length} rocket photos)`);

  await seedHero();

  // team-doc patches (members + photo pointers), one PATCH per team
  const teamPatches = new Map();
  const addPatch = (id, p) => teamPatches.set(id, { ...(teamPatches.get(id) ?? {}), ...p });
  for (const [teamId, members] of membersByTeam) {
    if (teamId !== HERO_ID) addPatch(teamId, { members });
  }
  for (const t of photoTeams) if (t.id !== HERO_ID) addPatch(t.id, { teamPhotoId: `med-demo-${num(t)}-team` });
  for (const t of rocketPhotoTeams) if (t.id !== HERO_ID) addPatch(t.id, { rocketPhotoId: `med-demo-${num(t)}-rocket` });
  for (const [id, p] of teamPatches) await patch('teams', id, { ...p, updatedAt: '2026-06-20T12:00:00-05:00' });
  console.log(`✓ team rosters: members on ${membersByTeam.size} teams (hero + ${membersByTeam.size - 1}), photo pointers on ${teamPatches.size}`);

  for (const p of payments) await post('payments', p);
  console.log(`✓ payments: ${payments.length} rows (entry ${entryPaid.length} paid / ${entryWaived.length} waived / ${entryUnpaid.length} pending · project ${projectPaid.length}+${projectLate.length} late · rocketeer ${rocketeerPaid.length}+${rocketeerLate.length} late)`);

  for (const c of checkpointSubs) await post('checkpointSubmissions', materialize(c));
  const byKey = (k) => checkpointSubs.filter((c) => c.checkpointKey === k).length;
  console.log(`✓ checkpointSubmissions: ${checkpointSubs.length} rows (pr1 ${byKey('pr1')} · pr2 ${byKey('pr2')} · pr3 ${byKey('pr3')} · ptr ${byKey('ptr')} · school ${byKey('school-letter')} · insurance ${byKey('insurance')})`);

  for (const s of portalSubs) await post('submissions', materialize(s));
  console.log(`✓ portal submissions: ${portalSubs.length} (3 pending, 1 changes_requested with a 2-message thread)`);

  for (const a of judgeAssignments) await post('judgeAssignments', a);
  console.log(`✓ judgeAssignments: ${judgeAssignments.length} (technicalReport 2×${trTeams.length} + D&I ${diTeams.length} + ${riveraDraftTeams.length} extra for judge.rivera)`);

  for (const s of scoreSheets) await post('scoreSheets', s);
  const drafts = scoreSheets.filter((s) => s.status === 'draft').length;
  console.log(`✓ scoreSheets: ${scoreSheets.length} (${scoreSheets.length - drafts} submitted over ${scoredTeams.length} teams × 2 judges, ${drafts} rivera drafts)`);

  for (const l of ledgerEntries) await post('ledgerEntries', l);
  console.log(`✓ ledgerEntries: ${ledgerEntries.length}`);

  for (const ts of teamScores) await post('teamScores', ts);
  console.log(`✓ teamScores: ${teamScores.length} engine-computed rollups (${[...publishIds].length} published) — top: ${eligibleRanked.slice(0, 3).map((x) => `${state.teams.find((t) => t.id === x.teamId)?.teamName} ${x.computed.finalScore}`).join(' · ')}`);

  for (const f of flights) await post('flights', f);
  console.log(`✓ flights: ${flights.length} (${recoveredFlightTeams.length} recovered · ${waitingFlightTeams.length} awaiting recovery · ${lostFlightTeams.length} lost) + 2 pre-existing kept`);

  for (const [id, body] of opsPatches) await patch('assignments', id, body);
  for (const a of newAssignments) await post('assignments', a);
  console.log(`✓ ops: ${opsPatches.length} existing assignments enriched with pipeline stamps, ${newAssignments.length} new gate/queue teams (1 safety hold)`);

  for (const s of sessions) await post('sessions', s);
  for (const s of sessionSlots) await post('sessionSlots', s);
  console.log(`✓ sessions: ${sessions.length} (podium ${podiumTeams.length} slots · poster ${posterTeams.length} tables)`);

  for (const a of awards) await post('awards', a);
  console.log(`✓ awards: ${awards.length} (overall 1-2-3 from the score rollups, Team Spirit, Furfaro)`);
}

// =============================================================================
// VERIFICATION
// =============================================================================
async function verify() {
  console.log('\n── verification ─────────────────────────────────────────────');
  const after = await getJson(`/api/db/state?event=${eventId}`);
  const users = await getJson('/api/db/users');
  const memberships = await getJson('/api/db/memberships');

  const rows = [
    ['teams', after.teams.length, after.teams.length >= 144],
    ['teams with members[]', after.teams.filter((t) => t.members?.length).length, after.teams.filter((t) => t.members?.length).length >= 30],
    ['payments', after.payments.length, after.payments.length > 0],
    ['checkpointSubmissions', after.checkpointSubmissions.length, after.checkpointSubmissions.length > 0],
    ['submissions (portal)', after.submissions.length, after.submissions.length > 0],
    ['judgeAssignments', after.judgeAssignments.length, after.judgeAssignments.length > 0],
    ['scoreSheets', after.scoreSheets.length, after.scoreSheets.length > 0],
    ['scoreSheets (draft)', after.scoreSheets.filter((s) => s.status === 'draft').length, after.scoreSheets.some((s) => s.status === 'draft')],
    ['teamScores', after.teamScores.length, after.teamScores.length > 0],
    ['ledgerEntries', after.ledgerEntries.length, after.ledgerEntries.length > 0],
    ['flights', after.flights.length, after.flights.length > 30],
    ['assignments (ops-stamped)', after.assignments.filter((a) => a.opsStepKey).length, after.assignments.some((a) => a.opsStepKey)],
    ['sessions', after.sessions.length, after.sessions.length >= 2],
    ['sessionSlots', after.sessionSlots.length, after.sessionSlots.length > 0],
    ['awards', after.awards.length, after.awards.length >= 5],
    ['media', after.media.length, after.media.length > 0],
    ['users (captain)', users.filter((u) => u.id === `usr-cap-${HERO_ID}`).length, users.some((u) => u.id === `usr-cap-${HERO_ID}`)],
    ['memberships (captain)', memberships.filter((m) => m.id === `mem-cap-${HERO_ID}`).length, memberships.some((m) => m.id === `mem-cap-${HERO_ID}`)],
  ];
  const w = Math.max(...rows.map(([n]) => n.length));
  let failed = 0;
  for (const [name, count, ok] of rows) {
    if (!ok) failed++;
    console.log(`  ${ok ? '✓' : '✗'} ${name.padEnd(w)} ${String(count).padStart(5)}`);
  }

  // Hero spot-checks: doc shape + retrievable files.
  const heroAfter = after.teams.find((t) => t.id === HERO_ID);
  const heroRocketAfter = after.rockets.find((r) => r.teamId === HERO_ID);
  const heroChecks = [
    ['hero members (6)', heroAfter?.members?.length === 6],
    ['hero contact email', heroAfter?.contact?.email === 'aerobears.captain@demo.rockets.watch'],
    ['hero rocket "Ursa Major IV" + .ork extract', heroRocketAfter?.rocketName === 'Ursa Major IV' && !!heroRocketAfter?.ork],
    ['hero media pointers', heroAfter?.teamPhotoId === 'med-demo-31-team' && heroAfter?.rocketPhotoId === 'med-demo-31-rocket'],
  ];
  const heroPhoto = after.media.find((m) => m.id === 'med-demo-31-team');
  const heroPtr = after.checkpointSubmissions.find((c) => c.id === 'cps-demo-31-ptr');
  for (const [label, url, wantType] of [
    ['hero team photo fetch', heroPhoto?.url, 'image/png'],
    ['hero technical-report PDF fetch', heroPtr?.values?.find((v) => v.key === 'reportFile')?.fileUrl, 'application/pdf'],
  ]) {
    let ok = false;
    let detail = 'missing url';
    if (url) {
      const res = await fetch(`${target}${url}`);
      const buf = res.ok ? await res.arrayBuffer() : new ArrayBuffer(0);
      ok = res.ok && buf.byteLength > 0 && (res.headers.get('content-type') || '').includes(wantType);
      detail = `${res.status} ${res.headers.get('content-type')} ${buf.byteLength}B`;
    }
    heroChecks.push([`${label} (${detail})`, ok]);
  }
  for (const [label, ok] of heroChecks) {
    if (!ok) failed++;
    console.log(`  ${ok ? '✓' : '✗'} ${label}`);
  }
  return failed;
}

// =============================================================================
try {
  await resolveAssets();
  await writeAll();
  const failed = await verify();
  if (browser) await browser.close();
  if (failed > 0) {
    console.error(`\n✗ ${failed} verification check(s) failed.`);
    process.exit(1);
  }
  console.log('\nDone — demo database is fully populated and idempotent to re-run.');
  process.exit(0);
} catch (err) {
  if (browser) await browser.close().catch(() => {});
  console.error(`\n✗ seed failed: ${err?.stack ?? err}`);
  process.exit(1);
}
