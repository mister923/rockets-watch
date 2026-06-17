import {
  attrs,
  child,
  childText,
  childrenOf,
  findDeep,
  kids,
  num,
  parseLen,
  tagOf,
  textOf,
  type OrderedNode,
} from './xml';
import {
  TYPE_COLOR,
  type ComponentType,
  type DecalSpec,
  type MotorSpec,
  type NoseShape,
  type RecoveryDevice,
  type RocketComponent,
  type RocketSpec,
} from './orkTypes';

const TYPE_MAP: Record<string, ComponentType> = {
  nosecone: 'nosecone',
  bodytube: 'bodytube',
  transition: 'transition',
  trapezoidfinset: 'finset',
  ellipticalfinset: 'finset',
  freeformfinset: 'finset',
  tubefinset: 'finset',
  innertube: 'innertube',
  tubecoupler: 'tubecoupler',
  masscomponent: 'masscomponent',
  parachute: 'parachute',
  streamer: 'streamer',
  bulkhead: 'bulkhead',
  centeringring: 'centeringring',
  engineblock: 'engineblock',
  shockcord: 'shockcord',
  railbutton: 'railbutton',
  launchlug: 'launchlug',
};

const SKIN = new Set<ComponentType>(['nosecone', 'bodytube', 'transition']);

interface Geom {
  lengthM: number;
  outerRadiusM?: number;
  innerRadiusM?: number;
  foreRadiusM?: number;
  aftRadiusM?: number;
  thicknessM?: number;
  shape?: NoseShape;
  shapeParam?: number;
  fins?: RocketComponent['fins'];
}

function geomFor(node: OrderedNode, type: ComponentType): Geom {
  const len = num(childText(node, 'length'));
  const thick = num(childText(node, 'thickness'));
  switch (type) {
    case 'nosecone': {
      const aft = parseLen(childText(node, 'aftradius'));
      return {
        lengthM: len,
        outerRadiusM: aft,
        foreRadiusM: 0,
        aftRadiusM: aft,
        thicknessM: thick,
        shape: (childText(node, 'shape') as NoseShape) ?? 'ogive',
        shapeParam: num(childText(node, 'shapeparameter')),
      };
    }
    case 'transition': {
      const fore = parseLen(childText(node, 'foreradius'));
      const aft = parseLen(childText(node, 'aftradius'));
      return {
        lengthM: len,
        outerRadiusM: Math.max(fore, aft),
        foreRadiusM: fore,
        aftRadiusM: aft,
        thicknessM: thick,
        shape: (childText(node, 'shape') as NoseShape) ?? 'conical',
        shapeParam: num(childText(node, 'shapeparameter')),
      };
    }
    case 'bodytube': {
      const r = parseLen(childText(node, 'radius'));
      return { lengthM: len, outerRadiusM: r, innerRadiusM: Math.max(0, r - thick), thicknessM: thick };
    }
    case 'innertube':
    case 'tubecoupler': {
      const r = parseLen(childText(node, 'outerradius') ?? childText(node, 'radius'));
      return { lengthM: len, outerRadiusM: r, innerRadiusM: Math.max(0, r - thick), thicknessM: thick };
    }
    case 'centeringring':
    case 'engineblock':
    case 'bulkhead': {
      const ro = parseLen(childText(node, 'outerradius') ?? childText(node, 'radius'));
      const ri = parseLen(childText(node, 'innerradius'), 0);
      return { lengthM: Math.max(len, 0.004), outerRadiusM: ro, innerRadiusM: ri };
    }
    case 'masscomponent': {
      const r = parseLen(childText(node, 'radius'), 0.02);
      return { lengthM: Math.max(len, 0.01), outerRadiusM: r };
    }
    case 'parachute':
    case 'streamer': {
      const r = parseLen(childText(node, 'packedradius'), 0.03);
      return { lengthM: Math.max(num(childText(node, 'packedlength')), 0.02), outerRadiusM: r };
    }
    case 'finset': {
      const root = num(childText(node, 'rootchord'));
      return {
        lengthM: root,
        thicknessM: thick,
        fins: {
          count: num(childText(node, 'fincount'), num(childText(node, 'instancecount'), 3)),
          rootChordM: root,
          tipChordM: num(childText(node, 'tipchord')),
          sweepM: num(childText(node, 'sweeplength')),
          heightM: num(childText(node, 'height')),
          thicknessM: thick,
          crossSection: childText(node, 'crosssection'),
        },
      };
    }
    default:
      return { lengthM: Math.max(len, 0.01), outerRadiusM: parseLen(childText(node, 'radius'), 0.01) };
  }
}

function resolveAxial(method: string, value: number, parentStart: number, parentLen: number, compLen: number): number {
  switch (method) {
    case 'bottom':
      return parentStart + parentLen - compLen + value;
    case 'middle':
      return parentStart + (parentLen - compLen) / 2 + value;
    case 'absolute':
      return value;
    case 'after':
      return parentStart + parentLen + value;
    case 'top':
    default:
      return parentStart + value;
  }
}

function estimateMassG(type: ComponentType, g: Geom, density: number): number {
  if (!density) return 0;
  const ro = g.outerRadiusM ?? 0;
  const ri = g.innerRadiusM ?? Math.max(0, ro - (g.thicknessM ?? 0.002));
  let volM3 = 0;
  if (SKIN.has(type)) {
    if (type === 'nosecone') volM3 = Math.PI * ro * (g.thicknessM ?? 0.002) * g.lengthM; // thin shell approx
    else volM3 = Math.PI * (ro * ro - ri * ri) * g.lengthM;
  } else if (type === 'finset' && g.fins) {
    const area = ((g.fins.rootChordM + g.fins.tipChordM) / 2) * g.fins.heightM;
    volM3 = area * (g.fins.thicknessM || 0.003) * g.fins.count;
  } else {
    volM3 = Math.PI * (ro * ro - ri * ri) * g.lengthM;
  }
  return Math.max(0, volM3 * density * 1000);
}

function rgbToHex(r: number, g: number, b: number): string {
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

/** Parse an `<x y>` attribute pair (center/offset/scale), with a fallback. */
function xy(node: OrderedNode | undefined, dx: number, dy: number): { x: number; y: number } {
  const a = attrs(node);
  return { x: num(a['@_x'], dx), y: num(a['@_y'], dy) };
}

function decalOf(app: OrderedNode): DecalSpec | undefined {
  const d = child(app, 'decal');
  if (!d) return undefined;
  const a = attrs(d);
  const src = a['@_name'];
  if (!src) return undefined;
  const mode = (a['@_edgemode'] || 'STICKER').toUpperCase();
  const edgemode: DecalSpec['edgemode'] = mode === 'REPEAT' ? 'REPEAT' : mode === 'EDGE' ? 'EDGE' : 'STICKER';
  return {
    src,
    rotation: num(a['@_rotation']),
    edgemode,
    center: xy(child(d, 'center'), 0, 0),
    offset: xy(child(d, 'offset'), 0, 0),
    scale: xy(child(d, 'scale'), 1, 1),
  };
}

function appearanceOf(node: OrderedNode): { color: string; shine: number; decal?: DecalSpec } | undefined {
  // OpenRocket carries an outer <appearance> and an inner <insideappearance>.
  // The exterior wrap (what shows on the skin) lives on the outer one; fall back
  // to the inside surface so decals applied only there are still captured.
  const app = child(node, 'appearance');
  const inside = child(node, 'insideappearance');
  const src = app ?? inside;
  if (!src) return undefined;
  const paint = child(app, 'paint') ?? child(inside, 'paint');
  const decal = (app && decalOf(app)) ?? (inside && decalOf(inside));
  if (!paint && !decal) return undefined;
  const a = attrs(paint);
  // A decal can ride on the default skin tint when no explicit paint is given.
  const color = paint ? rgbToHex(num(a['@_red']), num(a['@_green']), num(a['@_blue'])) : '#c2cede';
  return { color, shine: num(childText(src, 'shine'), 0.2), decal };
}

function makeComponent(node: OrderedNode, type: ComponentType, placement: RocketComponent['placement'], startM: number, g: Geom): RocketComponent {
  const matNode = child(node, 'material');
  const density = num(attrs(matNode)['@_density']);
  const override = childText(node, 'overridemass');
  const massComponentMass = type === 'masscomponent' ? childText(node, 'mass') : undefined;
  const massG = override != null ? num(override) * 1000 : massComponentMass != null ? num(massComponentMass) * 1000 : estimateMassG(type, g, density);
  return {
    id: childText(node, 'id') ?? `${type}-${startM.toFixed(3)}`,
    type,
    name: childText(node, 'name') ?? type,
    placement,
    startM,
    lengthM: g.lengthM,
    outerRadiusM: g.outerRadiusM,
    innerRadiusM: g.innerRadiusM,
    foreRadiusM: g.foreRadiusM,
    aftRadiusM: g.aftRadiusM,
    thicknessM: g.thicknessM,
    shape: g.shape,
    shapeParam: g.shapeParam,
    fins: g.fins,
    material: matNode ? textOf(matNode) : undefined,
    densityKgM3: density || undefined,
    massG: massG || undefined,
    color: TYPE_COLOR[type],
    appearance: appearanceOf(node),
  };
}

function recoveryFrom(node: OrderedNode): RecoveryDevice {
  return {
    name: childText(node, 'name') ?? 'Recovery',
    kind: tagOf(node) === 'streamer' ? 'streamer' : 'parachute',
    cd: num(childText(node, 'cd')) || undefined,
    diameterM: num(childText(node, 'diameter')) || undefined,
    deployEvent: childText(node, 'deployevent'),
    deployAltitudeM: num(childText(node, 'deployaltitude')) || undefined,
    deployDelayS: num(childText(node, 'deploydelay')) || undefined,
  };
}

function defaultConfigId(rocket: OrderedNode): string | undefined {
  const cfgs = childrenOf(rocket, 'motorconfiguration');
  const def = cfgs.find((c) => attrs(c)['@_default'] === 'true');
  return attrs(def ?? cfgs[0])['@_configid'];
}

function motorFrom(rocket: OrderedNode): MotorSpec | undefined {
  const mount = findDeep(rocket, 'motormount');
  if (!mount) return undefined;
  const cfgId = defaultConfigId(rocket);
  const motors = childrenOf(mount, 'motor');
  const motor = motors.find((m) => attrs(m)['@_configid'] === cfgId) ?? motors[0];
  if (!motor) return undefined;
  const designation = childText(motor, 'designation') ?? '';
  const m = designation.match(/([A-Z])(\d{2,})/);
  return {
    designation,
    manufacturer: childText(motor, 'manufacturer'),
    type: childText(motor, 'type'),
    motorClass: m?.[1],
    avgThrustN: m ? num(m[2]) : undefined,
    diameterMm: num(childText(motor, 'diameter')) * 1000 || undefined,
    lengthMm: num(childText(motor, 'length')) * 1000 || undefined,
    delay: childText(motor, 'delay'),
  };
}

export function buildRocketSpec(openrocket: OrderedNode): RocketSpec {
  const rocket = child(openrocket, 'rocket');
  if (!rocket) throw new Error('no <rocket> element');

  const components: RocketComponent[] = [];
  const recovery: RecoveryDevice[] = [];

  const walkInternals = (parentNode: OrderedNode, parentStart: number, parentLen: number): void => {
    const sub = child(parentNode, 'subcomponents');
    for (const c of kids(sub)) {
      const tag = tagOf(c);
      const type = tag ? TYPE_MAP[tag] : undefined;
      if (!type) continue;
      const g = geomFor(c, type);
      const ax = child(c, 'axialoffset');
      const start = resolveAxial(attrs(ax)['@_method'] || 'top', num(textOf(ax)), parentStart, parentLen, g.lengthM);
      const placement = type === 'finset' ? 'fin' : 'internal';
      const comp = makeComponent(c, type, placement, start, g);
      components.push(comp);
      if (type === 'parachute' || type === 'streamer') recovery.push(recoveryFrom(c));
      walkInternals(c, comp.startM, comp.lengthM);
    }
  };

  // stages stack axially; within a stage the skin components (nose/tube/transition) stack
  const rocketSub = child(rocket, 'subcomponents');
  let cursor = 0;
  for (const stage of childrenOf(rocketSub, 'stage')) {
    const stageSub = child(stage, 'subcomponents');
    for (const c of kids(stageSub)) {
      const tag = tagOf(c);
      const type = tag ? TYPE_MAP[tag] : undefined;
      if (!type) continue;
      const g = geomFor(c, type);
      if (SKIN.has(type)) {
        const comp = makeComponent(c, type, 'skin', cursor, g);
        components.push(comp);
        walkInternals(c, comp.startM, comp.lengthM);
        cursor += comp.lengthM;
      } else {
        // non-skin directly under a stage (rare) — place from stage origin
        const ax = child(c, 'axialoffset');
        const start = resolveAxial(attrs(ax)['@_method'] || 'top', num(textOf(ax)), 0, cursor, g.lengthM);
        const placement = type === 'finset' ? 'fin' : 'internal';
        const comp = makeComponent(c, type, placement, start, g);
        components.push(comp);
        if (type === 'parachute' || type === 'streamer') recovery.push(recoveryFrom(c));
        walkInternals(c, comp.startM, comp.lengthM);
      }
    }
  }

  const skin = components.filter((c) => c.placement === 'skin');
  const maxRadiusM = Math.max(0.01, ...components.map((c) => c.outerRadiusM ?? 0));
  const lengthM = cursor || Math.max(...components.map((c) => c.startM + c.lengthM), 0.1);
  const massKg = components.reduce((s, c) => s + (c.massG ?? 0), 0) / 1000;

  return {
    name: childText(rocket, 'name') ?? 'Rocket',
    designer: childText(rocket, 'designer') || undefined,
    comment: childText(rocket, 'comment') || undefined,
    lengthM,
    maxRadiusM,
    maxDiameterMm: maxRadiusM * 2 * 1000,
    massKg,
    stageCount: childrenOf(rocketSub, 'stage').length,
    components,
    motor: motorFrom(rocket),
    recovery,
    // CG/CP filled from the simulation in index.ts when available
    ...(skin.length ? {} : {}),
  };
}
