import { M_TO_FT, TYPE_COLOR, type FlightData, type OrkExtract, type RocketComponent, type TrajectoryPoint } from './orkTypes';

/**
 * A representative OpenRocket extraction for previews / the dev gallery when no
 * real .ork has been uploaded. A ~3 m O-class single-stage rocket with a haack
 * nose, dual-deploy recovery and a synthetic but plausible flight to ~9,000 ft.
 */

let s = 0;
const at = (lenM: number) => {
  const start = s;
  s += lenM;
  return start;
};

function comp(p: Partial<RocketComponent> & { type: RocketComponent['type']; name: string; lengthM: number; startM: number }): RocketComponent {
  return { id: `${p.type}-${p.startM.toFixed(2)}`, placement: 'internal', color: TYPE_COLOR[p.type], ...p } as RocketComponent;
}

function buildComponents(): RocketComponent[] {
  s = 0;
  const R = 0.07;
  const noseStart = at(0.62);
  const avbayStart = at(0.0); // marker
  // skin
  const list: RocketComponent[] = [
    comp({ type: 'nosecone', name: 'Nose Cone', startM: noseStart, lengthM: 0.62, placement: 'skin', outerRadiusM: R, aftRadiusM: R, foreRadiusM: 0, shape: 'haack', shapeParam: 0, thicknessM: 0.002 }),
  ];
  const payloadStart = at(0.7);
  list.push(comp({ type: 'bodytube', name: 'Payload Tube', startM: payloadStart, lengthM: 0.7, placement: 'skin', outerRadiusM: R, innerRadiusM: R - 0.002, thicknessM: 0.002 }));
  const recStart = at(0.55);
  list.push(comp({ type: 'bodytube', name: 'Recovery Tube', startM: recStart, lengthM: 0.55, placement: 'skin', outerRadiusM: R, innerRadiusM: R - 0.002, thicknessM: 0.002 }));
  const finStart = at(1.0);
  list.push(comp({ type: 'bodytube', name: 'Fin Can', startM: finStart, lengthM: 1.0, placement: 'skin', outerRadiusM: R, innerRadiusM: R - 0.002, thicknessM: 0.002 }));
  void avbayStart;

  // internals
  list.push(comp({ type: 'masscomponent', name: 'Avionics Bay', startM: payloadStart + 0.1, lengthM: 0.22, outerRadiusM: 0.05, massG: 900 }));
  list.push(comp({ type: 'masscomponent', name: 'Payload', startM: payloadStart + 0.4, lengthM: 0.2, outerRadiusM: 0.05, massG: 1800, color: TYPE_COLOR.masscomponent }));
  list.push(comp({ type: 'parachute', name: 'Main Parachute', startM: recStart + 0.05, lengthM: 0.22, outerRadiusM: 0.06, massG: 300 }));
  list.push(comp({ type: 'parachute', name: 'Drogue Parachute', startM: recStart + 0.32, lengthM: 0.12, outerRadiusM: 0.05, massG: 130 }));
  list.push(comp({ type: 'innertube', name: 'Motor Mount', startM: finStart + 0.0, lengthM: 0.95, outerRadiusM: 0.052, innerRadiusM: 0.05 }));
  list.push(comp({ type: 'finset', name: 'Trapezoidal Fin Set', startM: finStart + 0.55, lengthM: 0.41, placement: 'fin', fins: { count: 4, rootChordM: 0.41, tipChordM: 0.12, sweepM: 0.31, heightM: 0.13, thicknessM: 0.006 } }));
  return list;
}

function buildFlight(): FlightData {
  const apogeeM = 2743; // ~9,000 ft
  const tApogee = 38;
  const flightTime = 240;
  const burn = 5.4;
  const traj: TrajectoryPoint[] = [];
  for (let i = 0; i <= 160; i++) {
    const t = (i / 160) * flightTime;
    let altM: number;
    let velMs: number;
    if (t <= tApogee) {
      // boost + coast: parabola peaking at apogee
      altM = apogeeM * (1 - Math.pow(1 - t / tApogee, 2));
      velMs = t < burn ? 80 + (t / burn) * 480 : Math.max(0, 560 * (1 - (t - burn) / (tApogee - burn)));
    } else {
      // descent under canopy (gentle), main lower down
      const d = (t - tApogee) / (flightTime - tApogee);
      altM = apogeeM * (1 - d);
      velMs = -(altM > 450 ? 25 : 7);
    }
    const accel = t < burn ? 95 : t < tApogee ? -9.8 : 0;
    traj.push({ t: +t.toFixed(2), altM, altFt: altM * M_TO_FT, velMs: Math.abs(velMs), accelMs2: accel, mach: Math.abs(velMs) / 340, thrustN: t < burn ? 5500 : 0 });
  }
  const altAt = (t: number) => traj.reduce((p, c) => (Math.abs(c.t - t) < Math.abs(p.t - t) ? c : p)).altM;
  const ev = (t: number, rawType: string, phase: FlightData['events'][number]['phase'], label: string) => ({ t, rawType, phase, label, altM: altAt(t), altFt: altAt(t) * M_TO_FT });
  const events = [
    ev(0, 'ignition', 'IGNITION', 'IGNITION'),
    ev(0.2, 'liftoff', 'LIFTOFF', 'LIFTOFF'),
    ev(0.5, 'launchrod', 'RAIL CLEARED', 'RAIL CLEARED'),
    ev(burn, 'burnout', 'BURNOUT', 'ENGINE BURNOUT'),
    ev(tApogee, 'apogee', 'APOGEE', 'APOGEE'),
    ev(tApogee + 0.5, 'recoverydevicedeployment', 'DROGUE', 'DROGUE DEPLOY'),
    ev(178, 'recoverydevicedeployment', 'MAIN', 'MAIN DEPLOY'),
    ev(flightTime, 'groundhit', 'LANDING', 'TOUCHDOWN'),
  ];
  return {
    hasData: true,
    summary: { apogeeM, apogeeFt: apogeeM * M_TO_FT, maxVelocityMs: 560, maxMach: 1.65, maxAccelMs2: 95, timeToApogeeS: tApogee, flightTimeS: flightTime, groundHitVelocityMs: 6.5, launchRodVelocityMs: 28, deploymentVelocityMs: 24 },
    events,
    trajectory: traj,
    liftoffMassKg: 24.5,
    burnoutMassKg: 18.2,
    burnTimeS: burn,
    totalImpulseNs: 24800,
  };
}

export function sampleOrkExtract(): OrkExtract {
  const components = buildComponents();
  const lengthM = components.filter((c) => c.placement === 'skin').reduce((m, c) => m + c.lengthM, 0);
  return {
    rocket: {
      name: 'AEGIS MK II',
      lengthM,
      maxRadiusM: 0.07,
      maxDiameterMm: 140,
      massKg: 24.5,
      dryMassKg: 18.2,
      stageCount: 1,
      components,
      motor: { designation: 'O5500X', manufacturer: 'AeroTech', type: 'single', motorClass: 'O', avgThrustN: 5500, diameterMm: 98, lengthMm: 950, burnTimeS: 5.4, totalImpulseNs: 24800, propMassG: 6300 },
      recovery: [
        { name: 'Drogue', kind: 'parachute', cd: 0.97, diameterM: 0.6, deployEvent: 'apogee' },
        { name: 'Main', kind: 'parachute', cd: 2.2, diameterM: 1.5, deployEvent: 'altitude', deployAltitudeM: 457 },
      ],
    },
    flight: buildFlight(),
    source: { creator: 'OpenRocket 24.12 (sample)', version: '1.10' },
  };
}
