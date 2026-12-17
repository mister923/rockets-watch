import * as THREE from 'three';
import type { DecalSpec, NoseShape, RocketComponent, RocketSpec } from '../ork/orkTypes';
import { partMaterial, skinMaterial } from './lighting';

/**
 * Builds a Three.js rocket from an extracted RocketSpec — real geometry: nose
 * cone lathed by its OpenRocket shape, body tubes, transitions, extruded fin
 * sets, and the internal components (motor, recovery, avionics, mass) as
 * colour-coded primitives for the cutaway / exploded views.
 *
 * The rocket points +Y (nose up), centred on the origin. All sizes are metres;
 * the host scene scales the returned group to fit frame.
 */

/**
 * Where the motor ends. An inner tube is its mount only when it reaches the tail;
 * otherwise it is a coupler or an avionics bay, and the motor sits in the last body tube.
 */
export function motorAftM(spec: RocketSpec): number {
  const ends = spec.components.filter((c) => c.type === 'innertube').map((c) => c.startM + c.lengthM);
  const mount = Math.max(0, ...ends);
  if (mount > spec.lengthM * 0.9) return mount;
  const bodies = spec.components.filter((c) => c.type === 'bodytube').map((c) => c.startM + c.lengthM);
  return bodies.length ? Math.max(...bodies) : spec.lengthM;
}

export type PartKind = 'skin' | 'fin' | 'internal' | 'motor';

export interface RocketPart {
  object: THREE.Object3D;
  id: string;
  name: string;
  kind: PartKind;
  type: string;
  color: string;
  axialStartM: number;
  axialLenM: number;
  /** World Y of the part centre (nose up). */
  centerYM: number;
  outerRadiusM: number;
  label: string;
}

export interface BuiltRocket {
  group: THREE.Group;
  parts: RocketPart[];
  lengthM: number;
  maxRadiusM: number;
  /** Recolour a skin component's paint live (portal editor). */
  setColor: (componentId: string, hex: string) => void;
  /** Glow the selected skin component (portal editor); null clears. */
  setHighlight: (componentId: string | null) => void;
  /** Apply clipping planes to all skin materials (cutaway). null clears. */
  setClipPlanes: (planes: THREE.Plane[] | null) => void;
  dispose: () => void;
}

const RADIAL = 56;

function noseRadius(shape: NoseShape, x: number, L: number, R: number, p: number): number {
  const xn = Math.min(1, Math.max(0, x / L));
  switch (shape) {
    case 'conical':
      return R * xn;
    case 'elliptical':
      return R * Math.sqrt(Math.max(0, 1 - (1 - xn) * (1 - xn)));
    case 'power':
      return R * Math.pow(xn, p > 0 ? p : 0.5);
    case 'parabolic': {
      const K = p || 0;
      return R * ((2 * xn - K * xn * xn) / (2 - K));
    }
    case 'haack': {
      const C = p || 0;
      const th = Math.acos(1 - 2 * xn);
      return (R / Math.sqrt(Math.PI)) * Math.sqrt(Math.max(0, th - Math.sin(2 * th) / 2 + C * Math.pow(Math.sin(th), 3)));
    }
    case 'ogive':
    default: {
      const rho = (R * R + L * L) / (2 * R);
      return Math.max(0, Math.sqrt(Math.max(0, rho * rho - (L - x) * (L - x))) - (rho - R));
    }
  }
}

function noseGeometry(c: RocketComponent): THREE.BufferGeometry {
  const L = c.lengthM;
  const R = c.aftRadiusM ?? c.outerRadiusM ?? 0.05;
  const shape = c.shape ?? 'ogive';
  const p = c.shapeParam ?? 0;
  const N = 48;
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= N; i++) {
    const x = (i / N) * L; // 0 tip → L base
    const r = Math.max(0.0005, noseRadius(shape, x, L, R, p));
    pts.push(new THREE.Vector2(r, L / 2 - x)); // local y: tip at +L/2
  }
  return new THREE.LatheGeometry(pts, RADIAL);
}

function tubeGeometry(rTop: number, rBottom: number, len: number): THREE.CylinderGeometry {
  return new THREE.CylinderGeometry(Math.max(rTop, 0.001), Math.max(rBottom, 0.001), Math.max(len, 0.001), RADIAL, 1, false);
}

function finMesh(c: RocketComponent, bodyR: number, mat: THREE.Material): THREE.Group {
  const f = c.fins!;
  const shape = new THREE.Shape();
  // (x = radial outward, y = axial downward from root leading edge)
  shape.moveTo(0, 0);
  shape.lineTo(0, -f.rootChordM);
  shape.lineTo(f.heightM, -(f.sweepM + f.tipChordM));
  shape.lineTo(f.heightM, -f.sweepM);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: f.thicknessM || 0.004, bevelEnabled: false });
  geo.translate(0, 0, -(f.thicknessM || 0.004) / 2);

  const group = new THREE.Group();
  for (let i = 0; i < f.count; i++) {
    const fin = new THREE.Mesh(geo, mat);
    fin.position.x = bodyR * 0.98;
    const pivot = new THREE.Group();
    pivot.add(fin);
    pivot.rotation.y = (i / f.count) * Math.PI * 2;
    group.add(pivot);
  }
  return group;
}

export function buildRocketModel(
  spec: RocketSpec,
  opts: { skinColor?: string; decals?: Record<string, string> } = {},
): BuiltRocket {
  const group = new THREE.Group();
  const parts: RocketPart[] = [];
  const L = spec.lengthM;
  const yOf = (axialCenter: number) => L / 2 - axialCenter;
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  let disposed = false;

  const track = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  /**
   * Apply an OpenRocket decal wrap as the skin material's texture map. Loads
   * asynchronously (data: or /api/files URL) so geometry shows immediately and
   * the wrap appears once decoded; the OR UV transform maps onto the texture.
   */
  const applyDecal = (mat: THREE.MeshStandardMaterial, decal: DecalSpec, url: string): void => {
    new THREE.TextureLoader().load(url, (tex) => {
      if (disposed) {
        tex.dispose();
        return;
      }
      tex.colorSpace = THREE.SRGBColorSpace;
      const tiled = decal.edgemode === 'REPEAT';
      tex.wrapS = tex.wrapT = tiled ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      tex.center.set(decal.center.x, decal.center.y);
      tex.offset.set(decal.offset.x, decal.offset.y);
      tex.repeat.set(decal.scale.x || 1, decal.scale.y || 1);
      tex.rotation = decal.rotation || 0;
      tex.anisotropy = 8;
      tex.needsUpdate = true;
      mat.map = tex;
      mat.needsUpdate = true;
      textures.push(tex);
    });
  };
  const skinMatById = new Map<string, THREE.MeshStandardMaterial>();
  const skinMats: THREE.MeshStandardMaterial[] = [];

  const register = (object: THREE.Object3D, c: RocketComponent, kind: PartKind, lenForCenter = c.lengthM) => {
    object.position.y = yOf(c.startM + lenForCenter / 2);
    group.add(object);
    parts.push({
      object,
      id: c.id,
      name: c.name,
      kind,
      type: c.type,
      color: c.color,
      axialStartM: c.startM,
      axialLenM: c.lengthM,
      centerYM: object.position.y,
      outerRadiusM: c.outerRadiusM ?? 0.02,
      label: c.name,
    });
  };

  for (const c of spec.components) {
    if (c.placement === 'skin') {
      let geo: THREE.BufferGeometry;
      if (c.type === 'nosecone') geo = noseGeometry(c);
      else if (c.type === 'transition') geo = tubeGeometry(c.foreRadiusM ?? c.outerRadiusM ?? 0.05, c.aftRadiusM ?? c.outerRadiusM ?? 0.05, c.lengthM);
      else geo = tubeGeometry(c.outerRadiusM ?? 0.05, c.outerRadiusM ?? 0.05, c.lengthM);
      geometries.push(geo);
      const mat = track(skinMaterial(c.appearance?.color ?? opts.skinColor, c.appearance?.shine));
      const decal = c.appearance?.decal;
      const decalUrl = decal && opts.decals?.[decal.src];
      if (decal && decalUrl) applyDecal(mat, decal, decalUrl);
      skinMatById.set(c.id, mat);
      skinMats.push(mat);
      register(new THREE.Mesh(geo, mat), c, 'skin');
    } else if (c.placement === 'fin' && c.fins) {
      const mat = track(partMaterial(c.color));
      const fins = finMesh(c, spec.maxRadiusM, mat);
      register(fins, c, 'fin');
    } else {
      // internal component — colour-coded primitive revealed in the cutaway
      const r = Math.min(c.outerRadiusM ?? 0.02, spec.maxRadiusM * 0.92);
      const len = Math.max(c.lengthM, 0.01);
      const geo = c.type === 'bulkhead' || c.type === 'centeringring' ? tubeGeometry(r, r, Math.max(len, 0.006)) : tubeGeometry(r, r, len);
      geometries.push(geo);
      register(new THREE.Mesh(geo, track(partMaterial(c.color))), c, 'internal');
    }
  }

  // motor — cylinder seated at the aft end of its mount
  if (spec.motor?.diameterMm && spec.motor.lengthMm) {
    const mr = spec.motor.diameterMm / 2000;
    const ml = spec.motor.lengthMm / 1000;
    const aftAxial = motorAftM(spec);
    const startM = Math.max(0, aftAxial - ml);
    const geo = tubeGeometry(mr, mr, ml);
    geometries.push(geo);
    const mat = track(new THREE.MeshStandardMaterial({ color: new THREE.Color('#ff7a2f'), metalness: 0.4, roughness: 0.5, emissive: new THREE.Color('#3a1500'), emissiveIntensity: 0.4 }));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = yOf(startM + ml / 2);
    group.add(mesh);
    parts.push({
      object: mesh,
      id: 'motor',
      name: spec.motor.designation,
      kind: 'motor',
      type: 'motor',
      color: '#ff7a2f',
      axialStartM: startM,
      axialLenM: ml,
      centerYM: mesh.position.y,
      outerRadiusM: mr,
      label: `${spec.motor.motorClass ?? ''} MOTOR · ${spec.motor.designation}`,
    });
  }

  const setColor = (componentId: string, hex: string) => {
    skinMatById.get(componentId)?.color.set(hex);
  };
  const setHighlight = (componentId: string | null) => {
    for (const [cid, m] of skinMatById) {
      if (cid === componentId) {
        m.emissive.set('#36b6ff');
        m.emissiveIntensity = 0.45;
      } else {
        m.emissive.set('#000000');
        m.emissiveIntensity = 0;
      }
    }
  };
  const setClipPlanes = (planes: THREE.Plane[] | null) => {
    for (const m of skinMats) {
      m.clippingPlanes = planes;
      m.side = planes ? THREE.DoubleSide : THREE.FrontSide;
      m.clipShadows = !!planes;
      m.needsUpdate = true;
    }
  };

  const dispose = () => {
    disposed = true;
    for (const g of geometries) g.dispose();
    for (const m of materials) m.dispose();
    for (const t of textures) t.dispose();
  };

  return { group, parts, lengthM: L, maxRadiusM: spec.maxRadiusM, setColor, setHighlight, setClipPlanes, dispose };
}
