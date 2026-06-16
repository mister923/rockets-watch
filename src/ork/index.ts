import { unzipSync, strFromU8 } from 'fflate';
import { parseXml, tagOf, attrs } from './xml';
import { buildRocketSpec } from './parseRocket';
import { buildFlight } from './flight';
import type { OrkExtract } from './orkTypes';

export * from './orkTypes';
export { toRocketFields } from './toRocketRecord';

/** Extract everything from an already-unzipped rocket.ork XML string. */
export function extractOrkXml(xml: string, fileName?: string): OrkExtract {
  const doc = parseXml(xml);
  const openrocket = doc.find((n) => tagOf(n) === 'openrocket');
  if (!openrocket) throw new Error('not an OpenRocket file (<openrocket> missing)');

  const rocket = buildRocketSpec(openrocket);
  const flight = buildFlight(openrocket);

  // prefer sim-derived mass + motor performance (more accurate than estimates)
  if (flight) {
    if (flight.liftoffMassKg) rocket.massKg = flight.liftoffMassKg;
    if (flight.burnoutMassKg) rocket.dryMassKg = flight.burnoutMassKg;
    if (flight.cgM != null) rocket.cgM = flight.cgM;
    if (flight.cpM != null) rocket.cpM = flight.cpM;
    if (flight.stabilityCal != null) rocket.stabilityCal = flight.stabilityCal;
    if (rocket.motor) {
      if (flight.burnTimeS) rocket.motor.burnTimeS = flight.burnTimeS;
      if (flight.totalImpulseNs) rocket.motor.totalImpulseNs = flight.totalImpulseNs;
      if (flight.liftoffMassKg != null && flight.burnoutMassKg != null) {
        rocket.motor.propMassG = Math.max(0, (flight.liftoffMassKg - flight.burnoutMassKg) * 1000);
      }
    }
  }

  return {
    rocket,
    flight,
    source: { creator: attrs(openrocket)['@_creator'], version: attrs(openrocket)['@_version'], fileName },
  };
}

/** Extract from raw .ork bytes (a ZIP containing rocket.ork). Browser + Node. */
export function extractOrk(bytes: Uint8Array, fileName?: string): OrkExtract {
  const files = unzipSync(bytes);
  const entry =
    files['rocket.ork'] ?? Object.entries(files).find(([k]) => k.toLowerCase().endsWith('.ork'))?.[1];
  if (!entry) throw new Error('archive has no rocket.ork');
  return extractOrkXml(strFromU8(entry), fileName);
}
