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

const DECAL_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
};

/** btoa over raw bytes — works in the browser and Node (≥16), chunked for big images. */
function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** Collect the wrap/skin images packed beside rocket.ork into `name → data: URL`. */
function collectDecals(files: Record<string, Uint8Array>): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const [name, data] of Object.entries(files)) {
    const ext = name.split('.').pop()?.toLowerCase() ?? '';
    const mime = DECAL_MIME[ext];
    if (!mime || name.toLowerCase().endsWith('.ork')) continue;
    out[name] = `data:${mime};base64,${bytesToBase64(data)}`;
  }
  return Object.keys(out).length ? out : undefined;
}

/** True when the bytes are an uncompressed rocket.ork XML rather than a ZIP. */
function looksLikeXml(bytes: Uint8Array): boolean {
  let i = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) i = 3; // UTF-8 BOM
  while (i < bytes.length && bytes[i] <= 0x20) i++; // skip whitespace
  return bytes[i] === 0x3c; // '<'
}

/**
 * Extract from raw .ork bytes. The normal case is a ZIP containing rocket.ork
 * (+ optional decals/). Some OpenRocket exports — and a few teams — hand over
 * the uncompressed rocket.ork XML directly; parse that too. Browser + Node.
 */
export function extractOrk(bytes: Uint8Array, fileName?: string): OrkExtract {
  if (looksLikeXml(bytes)) return extractOrkXml(strFromU8(bytes), fileName);
  const files = unzipSync(bytes);
  const entry =
    files['rocket.ork'] ?? Object.entries(files).find(([k]) => k.toLowerCase().endsWith('.ork'))?.[1];
  if (!entry) throw new Error('archive has no rocket.ork');
  const extract = extractOrkXml(strFromU8(entry), fileName);
  const decals = collectDecals(files);
  if (decals) extract.decals = decals;
  return extract;
}
