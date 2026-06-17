/**
 * Normalised model extracted from an OpenRocket (.ork) design file.
 *
 * .ork is a ZIP containing rocket.ork (XML, OpenRocket format 1.x). We extract:
 *  - the component tree → RocketSpec (geometry + materials, absolute axial
 *    positions, external skin vs internal components) for the 3D graphics,
 *  - the chosen motor + recovery devices,
 *  - the primary flight simulation → summary stats, broadcast event timeline,
 *    and a downsampled trajectory for the live timer / altitude curve.
 *
 * SI units throughout (metres, kg, seconds, m/s); convenience *Ft/*Mm fields
 * where the broadcast graphics want imperial / mm.
 */

export type ComponentType =
  | 'nosecone'
  | 'bodytube'
  | 'transition'
  | 'finset'
  | 'innertube'
  | 'tubecoupler'
  | 'masscomponent'
  | 'parachute'
  | 'streamer'
  | 'bulkhead'
  | 'centeringring'
  | 'engineblock'
  | 'shockcord'
  | 'railbutton'
  | 'launchlug'
  | 'other';

export type NoseShape = 'ogive' | 'haack' | 'conical' | 'elliptical' | 'power' | 'parabolic';

/**
 * An OpenRocket decal — the printed wrap / skin graphic applied to a component
 * surface. `src` is the in-archive image path (e.g. "decals/wrap.png") and a key
 * into {@link OrkExtract.decals}, which resolves it to a usable image URL
 * (data: URL in the browser, /api/files/… URL after ingest). `edgemode` mirrors
 * OpenRocket: STICKER/EDGE clamp, REPEAT tiles. The UV transform
 * (center/offset/scale/rotation) maps straight onto a three.js texture.
 */
export interface DecalSpec {
  src: string;
  rotation: number;
  edgemode: 'STICKER' | 'REPEAT' | 'EDGE';
  center: { x: number; y: number };
  offset: { x: number; y: number };
  scale: { x: number; y: number };
}

export interface FinGeometry {
  count: number;
  rootChordM: number;
  tipChordM: number;
  sweepM: number;
  heightM: number;
  thicknessM: number;
  crossSection?: string;
}

export interface RocketComponent {
  id: string;
  type: ComponentType;
  name: string;
  /** skin = outer profile (nose/tube/transition); fin = fin set; internal = revealed in cutaway. */
  placement: 'skin' | 'fin' | 'internal';
  /** Absolute axial position of the component's fore end, metres from nose tip. */
  startM: number;
  lengthM: number;
  /** Outer/inner radii (m). Transition/nosecone use fore/aft radii. */
  outerRadiusM?: number;
  innerRadiusM?: number;
  foreRadiusM?: number;
  aftRadiusM?: number;
  thicknessM?: number;
  shape?: NoseShape;
  shapeParam?: number;
  fins?: FinGeometry;
  material?: string;
  densityKgM3?: number;
  massG?: number;
  /** Suggested graphics colour (by type) — hex. */
  color: string;
  /** OpenRocket paint job for this component (or set by the team in the portal). */
  appearance?: { color: string; shine: number; decal?: DecalSpec };
}

export interface MotorSpec {
  designation: string;
  manufacturer?: string;
  type?: string;
  motorClass?: string; // 'O', 'N', 'M', ...
  avgThrustN?: number;
  diameterMm?: number;
  lengthMm?: number;
  delay?: string;
  burnTimeS?: number;
  totalImpulseNs?: number;
  propMassG?: number;
}

export interface RecoveryDevice {
  name: string;
  kind: 'parachute' | 'streamer';
  cd?: number;
  diameterM?: number;
  deployEvent?: string; // apogee / altitude / ...
  deployAltitudeM?: number;
  deployDelayS?: number;
}

export interface RocketSpec {
  name: string;
  designer?: string;
  comment?: string;
  lengthM: number;
  maxRadiusM: number;
  maxDiameterMm: number;
  massKg: number; // liftoff mass (from sim if available, else estimated)
  dryMassKg?: number;
  stageCount: number;
  cgM?: number;
  cpM?: number;
  stabilityCal?: number;
  components: RocketComponent[];
  motor?: MotorSpec;
  recovery: RecoveryDevice[];
}

export interface FlightSummary {
  apogeeM: number;
  apogeeFt: number;
  maxVelocityMs: number;
  maxMach: number;
  maxAccelMs2: number;
  timeToApogeeS: number;
  flightTimeS: number;
  groundHitVelocityMs?: number;
  launchRodVelocityMs?: number;
  deploymentVelocityMs?: number;
}

/** Broadcast-friendly phase label for an event. */
export type FlightPhase =
  | 'LAUNCH'
  | 'IGNITION'
  | 'LIFTOFF'
  | 'RAIL CLEARED'
  | 'BURNOUT'
  | 'COAST'
  | 'APOGEE'
  | 'DROGUE'
  | 'MAIN'
  | 'TUMBLE'
  | 'LANDING'
  | 'EVENT';

export interface FlightEvent {
  t: number;
  rawType: string;
  phase: FlightPhase;
  label: string;
  altM?: number;
  altFt?: number;
}

export interface TrajectoryPoint {
  t: number;
  altM: number;
  altFt: number;
  velMs: number;
  accelMs2: number;
  mach: number;
  thrustN: number;
}

export interface FlightData {
  hasData: boolean;
  summary: FlightSummary;
  events: FlightEvent[];
  trajectory: TrajectoryPoint[];
  /** Derived from the raw datapoints (before downsampling). */
  liftoffMassKg?: number;
  burnoutMassKg?: number;
  burnTimeS?: number;
  totalImpulseNs?: number;
  /** Stability geometry at rail clearance (from the sim). */
  cgM?: number;
  cpM?: number;
  stabilityCal?: number;
}

export interface OrkExtract {
  rocket: RocketSpec;
  flight: FlightData | null;
  source: { creator?: string; version?: string; fileName?: string };
  /**
   * Decal images packed alongside rocket.ork in the .ork archive, keyed by their
   * in-archive path (matching {@link DecalSpec.src}). Values are usable image
   * URLs — `data:` URLs straight from `extractOrk`, rewritten to durable
   * /api/files/… URLs by the ingest pipeline. Absent when the design has no
   * decals.
   */
  decals?: Record<string, string>;
}

export const M_TO_FT = 3.280839895;

/** Graphics colour per component type (broadcast palette). */
export const TYPE_COLOR: Record<ComponentType, string> = {
  nosecone: '#d7e2f0',
  bodytube: '#b9c6da',
  transition: '#cdd7e6',
  finset: '#8fa3c0',
  innertube: '#ff8c42', // motor mount
  tubecoupler: '#9aa7b8',
  masscomponent: '#ffd166', // payload / ballast
  parachute: '#21d07a', // recovery
  streamer: '#21d07a',
  bulkhead: '#6b7790',
  centeringring: '#7e8aa3',
  engineblock: '#ff6b35',
  shockcord: '#c0894a',
  railbutton: '#5a6678',
  launchlug: '#5a6678',
  other: '#8a96ab',
};
