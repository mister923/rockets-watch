import { attrs, child, childText, childrenOf, kids, num, tagOf, textOf, type OrderedNode } from './xml';
import { M_TO_FT, type FlightData, type FlightEvent, type FlightPhase, type TrajectoryPoint } from './orkTypes';

const TARGET_POINTS = 240;

interface PhaseMap {
  phase: FlightPhase;
  label: string;
}
const EVENT_MAP: Record<string, PhaseMap> = {
  launch: { phase: 'LAUNCH', label: 'LAUNCH' },
  ignition: { phase: 'IGNITION', label: 'IGNITION' },
  liftoff: { phase: 'LIFTOFF', label: 'LIFTOFF' },
  launchrod: { phase: 'RAIL CLEARED', label: 'RAIL CLEARED' },
  burnout: { phase: 'BURNOUT', label: 'ENGINE BURNOUT' },
  apogee: { phase: 'APOGEE', label: 'APOGEE' },
  tumble: { phase: 'TUMBLE', label: 'TUMBLE' },
  groundhit: { phase: 'LANDING', label: 'TOUCHDOWN' },
};
const SKIP = new Set(['simwarn', 'simulationend', 'ejectioncharge']);

function colIndex(types: string[]): Record<string, number> {
  const want: Record<string, string> = {
    t: 'Time',
    alt: 'Altitude',
    vel: 'Total velocity',
    acc: 'Total acceleration',
    mach: 'Mach number',
    thrust: 'Thrust',
    mass: 'Mass',
    motorMass: 'Motor mass',
    cg: 'CG location',
    cp: 'CP location',
    stab: 'Stability margin calibers',
  };
  const out: Record<string, number> = {};
  for (const [k, name] of Object.entries(want)) out[k] = types.indexOf(name);
  return out;
}

function altAt(t: number, traj: TrajectoryPoint[]): number | undefined {
  if (!traj.length) return undefined;
  if (t <= traj[0].t) return traj[0].altM;
  for (let i = 1; i < traj.length; i++) {
    if (traj[i].t >= t) {
      const a = traj[i - 1];
      const b = traj[i];
      const f = b.t === a.t ? 0 : (t - a.t) / (b.t - a.t);
      return a.altM + (b.altM - a.altM) * f;
    }
  }
  return traj[traj.length - 1].altM;
}

function defaultConfigId(openrocket: OrderedNode): string | undefined {
  const rocket = child(openrocket, 'rocket');
  const cfgs = childrenOf(rocket, 'motorconfiguration');
  const def = cfgs.find((c) => attrs(c)['@_default'] === 'true');
  return attrs(def ?? cfgs[0])['@_configid'];
}

/**
 * Pick the simulation to broadcast: prefer the one whose motor configuration is
 * the rocket's default (so motor + flight stats are consistent), then prefer an
 * up-to-date run, then the one with the most stored data.
 */
function pickSimulation(simulations: OrderedNode | undefined, defaultCfg?: string): { sim: OrderedNode; flightdata: OrderedNode } | null {
  const sims = childrenOf(simulations, 'simulation');
  let best: { sim: OrderedNode; flightdata: OrderedNode; score: number } | null = null;
  for (const sim of sims) {
    const fd = child(sim, 'flightdata');
    if (!fd) continue;
    const branch = child(fd, 'databranch');
    const points = branch ? kids(branch).filter((c) => tagOf(c) === 'datapoint').length : 0;
    if (points === 0) continue;
    const cfg = childText(child(sim, 'conditions'), 'configid');
    const score = points + (attrs(sim)['@_status'] === 'uptodate' ? 1e6 : 0) + (defaultCfg && cfg === defaultCfg ? 1e9 : 0);
    if (!best || score > best.score) best = { sim, flightdata: fd, score };
  }
  return best ? { sim: best.sim, flightdata: best.flightdata } : null;
}

export function buildFlight(openrocket: OrderedNode): FlightData | null {
  const simulations = child(openrocket, 'simulations');
  const picked = pickSimulation(simulations, defaultConfigId(openrocket));
  if (!picked) return null;
  const { flightdata } = picked;
  const a = attrs(flightdata);

  const apogeeM = num(a['@_maxaltitude']);
  const summary = {
    apogeeM,
    apogeeFt: apogeeM * M_TO_FT,
    maxVelocityMs: num(a['@_maxvelocity']),
    maxMach: num(a['@_maxmach']),
    maxAccelMs2: num(a['@_maxacceleration']),
    timeToApogeeS: num(a['@_timetoapogee']),
    flightTimeS: num(a['@_flighttime']),
    groundHitVelocityMs: num(a['@_groundhitvelocity']) || undefined,
    launchRodVelocityMs: num(a['@_launchrodvelocity']) || undefined,
    deploymentVelocityMs: num(a['@_deploymentvelocity']) || undefined,
  };

  const branch = child(flightdata, 'databranch');
  const types = (attrs(branch)['@_types'] ?? '').split(',');
  const col = colIndex(types);

  // datapoints → downsampled trajectory
  const rawPoints = branch ? kids(branch).filter((c) => tagOf(c) === 'datapoint') : [];
  const rows: number[][] = rawPoints.map((d) => (textOf(d) ?? '').split(',').map((v) => Number(v)));
  const stride = Math.max(1, Math.ceil(rows.length / TARGET_POINTS));
  const trajectory: TrajectoryPoint[] = [];
  const pushRow = (r: number[]) => {
    if (!r.length) return;
    const altM = col.alt >= 0 ? r[col.alt] : 0;
    trajectory.push({
      t: col.t >= 0 ? r[col.t] : 0,
      altM,
      altFt: altM * M_TO_FT,
      velMs: col.vel >= 0 ? r[col.vel] : 0,
      accelMs2: col.acc >= 0 ? r[col.acc] : 0,
      mach: col.mach >= 0 ? r[col.mach] : 0,
      thrustN: col.thrust >= 0 ? r[col.thrust] || 0 : 0,
    });
  };
  for (let i = 0; i < rows.length; i += stride) pushRow(rows[i]);
  if (rows.length && (trajectory.length === 0 || trajectory[trajectory.length - 1].t !== rows[rows.length - 1][col.t]))
    pushRow(rows[rows.length - 1]);

  // events → broadcast timeline
  let deployIdx = 0;
  const events: FlightEvent[] = [];
  for (const ev of branch ? kids(branch).filter((c) => tagOf(c) === 'event') : []) {
    const raw = attrs(ev)['@_type'];
    if (!raw || SKIP.has(raw)) continue;
    const t = num(attrs(ev)['@_time']);
    let map = EVENT_MAP[raw];
    if (raw === 'recoverydevicedeployment') {
      map = deployIdx === 0 ? { phase: 'DROGUE', label: 'DROGUE DEPLOY' } : { phase: 'MAIN', label: 'MAIN DEPLOY' };
      deployIdx++;
    }
    if (!map) map = { phase: 'EVENT', label: raw.toUpperCase() };
    const altM = altAt(t, trajectory);
    events.push({ t, rawType: raw, phase: map.phase, label: map.label, altM, altFt: altM != null ? altM * M_TO_FT : undefined });
  }
  events.sort((x, y) => x.t - y.t);

  // mass + impulse derived from the RAW datapoints (full resolution)
  const burnoutT = events.find((e) => e.rawType === 'burnout')?.t;
  const ignitionT = events.find((e) => e.rawType === 'ignition')?.t ?? 0;
  let liftoffMassKg: number | undefined;
  let burnoutMassKg: number | undefined;
  let totalImpulseNs: number | undefined;
  if (rows.length && col.mass >= 0) {
    liftoffMassKg = rows[0][col.mass];
    if (burnoutT != null) {
      let nearest = rows[0];
      for (const r of rows) if (Math.abs(r[col.t] - burnoutT) < Math.abs(nearest[col.t] - burnoutT)) nearest = r;
      burnoutMassKg = nearest[col.mass];
    }
  }
  if (rows.length && col.thrust >= 0 && col.t >= 0) {
    let imp = 0;
    for (let i = 1; i < rows.length; i++) {
      const t0 = rows[i - 1][col.t];
      const t1 = rows[i][col.t];
      if (burnoutT != null && t0 > burnoutT + 0.1) break;
      const f0 = rows[i - 1][col.thrust] || 0;
      const f1 = rows[i][col.thrust] || 0;
      imp += ((f0 + f1) / 2) * (t1 - t0);
    }
    totalImpulseNs = imp > 0 ? imp : undefined;
  }
  const burnTimeS = burnoutT != null ? +(burnoutT - ignitionT).toFixed(3) : undefined;

  // stability geometry at rail clearance — first datapoint with a finite CP
  let cgM: number | undefined;
  let cpM: number | undefined;
  let stabilityCal: number | undefined;
  if (col.cp >= 0) {
    const r = rows.find((row) => Number.isFinite(row[col.cp]) && row[col.cp] > 0) ?? rows[Math.min(5, rows.length - 1)];
    if (r) {
      if (col.cg >= 0 && Number.isFinite(r[col.cg])) cgM = +r[col.cg].toFixed(3);
      if (Number.isFinite(r[col.cp])) cpM = +r[col.cp].toFixed(3);
      if (col.stab >= 0 && Number.isFinite(r[col.stab])) stabilityCal = +r[col.stab].toFixed(2);
    }
  }

  return { hasData: trajectory.length > 0, summary, events, trajectory, liftoffMassKg, burnoutMassKg, burnTimeS, totalImpulseNs, cgM, cpM, stabilityCal };
}
