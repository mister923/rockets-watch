import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import gsap from 'gsap';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RocketStage3D } from './RocketStage3D';
import { buildRocketModel, type BuiltRocket } from './RocketModel';
import type { OrkExtract } from '../ork/orkTypes';
import './teamShowcase.css';

const DEFAULT_SKIN = '#c6d2e3';
const SPREAD = 1.7; // axial spread factor when fully exploded
const FIT_SHRINK = 0.42; // shrink the group so the exploded rig stays framed

type Mode = 'orbit' | 'inside' | 'exploded';

interface LabelDef {
  id: string; // component id (or 'motor')
  text: string;
  color: string;
  internal: boolean; // shown in Examine Inside as well as Exploded
}

interface LabelTrack {
  object: THREE.Object3D;
  el: HTMLDivElement | null;
  internal: boolean;
}

/**
 * Spectator-facing interactive 3D rocket. Reuses the broadcast rocket pipeline
 * (RocketStage3D + buildRocketModel, with the team's saved paint + .ork decals)
 * and adds free-orbit controls plus three explainer modes:
 *   • Examine Inside — peels the airframe skin back with a clip plane (cutaway).
 *   • Exploded View  — slides the real parts apart along the axis, labelled.
 *   • Explode Rocket — a gimmicky scatter-and-reassemble for fun.
 * Everything is driven from the same OrkExtract the broadcast graphics use.
 */
export function TeamRocketShowcase({
  extract,
  primary,
  secondary,
  accent = '#00e5ff',
  rocketName,
  teamName,
}: {
  extract: OrkExtract;
  primary?: string;
  secondary?: string;
  accent?: string;
  rocketName?: string;
  teamName?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<RocketStage3D | null>(null);
  const builtRef = useRef<BuiltRocket | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);

  // animation/scene state shared between the raf loop and the button handlers
  const busyRef = useRef(false);
  const progRef = useRef({ explode: 0 });
  const planeRef = useRef<{ plane: THREE.Plane; closed: number } | null>(null);
  const baseRef = useRef<Map<THREE.Object3D, { pos: THREE.Vector3; rot: THREE.Euler }> | null>(null);
  const worldScaleRef = useRef(1);
  const viewScaleRef = useRef(1 / 3);
  const labelElsRef = useRef<(HTMLDivElement | null)[]>([]);
  const trackRef = useRef<LabelTrack[]>([]);

  const [mode, setMode] = useState<Mode>('orbit');
  const [fullscreen, setFullscreen] = useState(false);
  const [busy, setBusy] = useState(false);
  const modeRef = useRef<Mode>('orbit');
  modeRef.current = mode;

  // Annotation set derived from the spec (so the DOM labels render immediately).
  const labelDefs = useMemo<LabelDef[]>(() => {
    const r = extract.rocket;
    const defs: LabelDef[] = [];
    const add = (id: string | undefined, text: string, color: string, internal: boolean) => {
      if (id && !defs.some((d) => d.id === id)) defs.push({ id, text, color, internal });
    };
    const find = (t: string) => r.components.find((c) => c.type === t);
    const nose = find('nosecone');
    add(nose?.id, 'NOSE CONE', nose?.color ?? accent, false);
    const chute = find('parachute');
    add(chute?.id, 'RECOVERY', chute?.color ?? accent, true);
    const mass = find('masscomponent');
    add(mass?.id, 'PAYLOAD', mass?.color ?? accent, true);
    if (r.motor) add('motor', 'MOTOR', '#ff7a2f', true);
    const fin = find('finset');
    add(fin?.id, 'FINS', fin?.color ?? accent, false);
    const body = find('bodytube');
    add(body?.id, 'AIRFRAME', body?.color ?? accent, false);
    return defs;
  }, [extract, accent]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const stage = new RocketStage3D(canvas, { accent });
    stageRef.current = stage;
    const built = buildRocketModel(extract.rocket, { skinColor: DEFAULT_SKIN, decals: extract.decals });
    builtRef.current = built;
    stage.setRocket(built);
    stage.frame(20, 6);

    const worldScale = built.group.scale.x;
    worldScaleRef.current = worldScale;

    // Free orbit: drag to rotate, scroll to zoom. Idle auto-rotate until grabbed.
    const controls = new OrbitControls(stage.camera, canvas);
    controlsRef.current = controls;
    controls.target.set(0, 0, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.rotateSpeed = 0.6;
    controls.zoomSpeed = 0.9;
    controls.minDistance = 3;
    controls.maxDistance = 30;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.8;
    controls.update();
    controls.saveState();
    const stopSpin = () => (controls.autoRotate = false);
    canvas.addEventListener('pointerdown', stopSpin);

    // Clip plane on the airframe skin (peel the front for "Examine Inside").
    const maxRWorld = built.maxRadiusM * worldScale;
    const closed = maxRWorld * 1.4;
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, -1), closed);
    built.setClipPlanes([plane]);
    planeRef.current = { plane, closed };

    // Remember each part's assembled transform for spread / scatter / reassemble.
    const base = new Map<THREE.Object3D, { pos: THREE.Vector3; rot: THREE.Euler }>();
    for (const p of built.parts) base.set(p.object, { pos: p.object.position.clone(), rot: p.object.rotation.clone() });
    baseRef.current = base;

    // Pair each rendered label to its built part object.
    trackRef.current = labelDefs.map((d, i) => {
      const part = built.parts.find((p) => p.id === d.id);
      return { object: part?.object ?? new THREE.Object3D(), el: labelElsRef.current[i] ?? null, internal: d.internal };
    });

    const tmp = new THREE.Vector3();
    stage.onTick = () => {
      controls.update();
      if (!busyRef.current) {
        const ex = progRef.current.explode;
        for (const p of built.parts) {
          const b = base.get(p.object)!;
          p.object.position.set(b.pos.x, b.pos.y * (1 + (SPREAD - 1) * ex), b.pos.z);
        }
        built.group.scale.setScalar(worldScale * (1 - FIT_SHRINK * ex));
      }
      // Track DOM labels (design space → canvas pixels).
      const vs = viewScaleRef.current;
      const m = modeRef.current;
      for (let i = 0; i < trackRef.current.length; i++) {
        const t = trackRef.current[i];
        const el = labelElsRef.current[i];
        if (!el) continue;
        const show = !busyRef.current && (m === 'exploded' || (m === 'inside' && t.internal));
        if (!show) {
          el.style.opacity = '0';
          continue;
        }
        t.object.getWorldPosition(tmp);
        const pr = stage.project(tmp);
        el.style.left = `${pr.x * vs}px`;
        el.style.top = `${pr.y * vs}px`;
        el.style.opacity = pr.behind ? '0' : '1';
      }
    };

    const resize = () => {
      const w = canvas.clientWidth || 640;
      stage.resize(w / 1920);
      viewScaleRef.current = w / 1920;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    return () => {
      ro.disconnect();
      canvas.removeEventListener('pointerdown', stopSpin);
      gsap.killTweensOf(progRef.current);
      gsap.killTweensOf(plane);
      controls.dispose();
      stage.dispose();
      built.dispose();
      stageRef.current = null;
      builtRef.current = null;
      controlsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Recompute pixel scale after fullscreen toggles (canvas resizes).
  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    const id = requestAnimationFrame(() => {
      const w = canvas.clientWidth || 640;
      stage.resize(w / 1920);
      viewScaleRef.current = w / 1920;
    });
    return () => cancelAnimationFrame(id);
  }, [fullscreen]);

  const goMode = (next: Mode) => {
    if (busyRef.current) return;
    setMode(next);
    const ps = planeRef.current;
    if (ps) gsap.to(ps.plane, { constant: next === 'inside' ? 0 : ps.closed, duration: 0.9, ease: 'power2.inOut' });
    gsap.to(progRef.current, { explode: next === 'exploded' ? 1 : 0, duration: 1.0, ease: 'power3.inOut' });
  };

  // Gimmicky scatter-and-reassemble. Snaps to assembled/closed first, blows the
  // parts outward in random directions, then springs them back together.
  const detonate = () => {
    const built = builtRef.current;
    const base = baseRef.current;
    const ps = planeRef.current;
    if (!built || !base || busyRef.current) return;
    gsap.killTweensOf(progRef.current);
    progRef.current.explode = 0;
    if (ps) ps.plane.constant = ps.closed;
    built.group.scale.setScalar(worldScaleRef.current);
    setMode('orbit');
    setBusy(true);
    busyRef.current = true;

    const tl = gsap.timeline({
      onComplete: () => {
        busyRef.current = false;
        setBusy(false);
      },
    });
    for (const p of built.parts) {
      const b = base.get(p.object)!;
      const dir = new THREE.Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
      const dist = 2.6 + Math.random() * 3.2;
      tl.to(p.object.position, { x: b.pos.x + dir.x * dist, y: b.pos.y + dir.y * dist, z: b.pos.z + dir.z * dist, duration: 0.55, ease: 'power3.out' }, 0);
      tl.to(p.object.rotation, { x: b.rot.x + (Math.random() - 0.5) * 8, y: b.rot.y + (Math.random() - 0.5) * 8, z: b.rot.z + (Math.random() - 0.5) * 8, duration: 1.9, ease: 'none' }, 0);
    }
    tl.fromTo('.trs__flash', { opacity: 0 }, { opacity: 0.85, duration: 0.1, yoyo: true, repeat: 1, ease: 'power2.in' }, 0);
    tl.to({}, { duration: 0.5 }); // hang in the spread state
    for (const p of built.parts) {
      const b = base.get(p.object)!;
      tl.to(p.object.position, { x: b.pos.x, y: b.pos.y, z: b.pos.z, duration: 0.85, ease: 'back.out(1.3)' }, '<');
      tl.to(p.object.rotation, { x: b.rot.x, y: b.rot.y, z: b.rot.z, duration: 0.85, ease: 'power2.inOut' }, '<');
    }
  };

  const resetView = () => {
    const c = controlsRef.current;
    if (c) {
      c.reset();
      c.autoRotate = true;
    }
    goMode('orbit');
  };

  return (
    <div
      className={`trs${fullscreen ? ' trs--full' : ''}`}
      style={{
        ['--trs-primary' as string]: primary ?? '#3a86ff',
        ['--trs-secondary' as string]: secondary ?? '#8ecae6',
        ['--trs-accent' as string]: accent,
      }}
    >
      <div className="trs__view">
        <canvas ref={canvasRef} className="trs__canvas" width={1920} height={1080} />
        <div className="trs__labels" aria-hidden>
          {labelDefs.map((l, i) => (
            <div
              key={l.id}
              ref={(el) => {
                labelElsRef.current[i] = el;
              }}
              className="trs__label"
              style={{ ['--lc' as string]: l.color }}
            >
              <span className="trs__label-dot" />
              <span className="trs__label-text">{l.text}</span>
            </div>
          ))}
        </div>
        <div className="trs__flash" aria-hidden />

        {(teamName || rocketName) && (
          <div className="trs__id">
            {teamName && <span className="trs__id-team">{teamName}</span>}
            {rocketName && <span className="trs__id-rkt">{rocketName}</span>}
          </div>
        )}

        <span className="trs__hint">drag to rotate · scroll to zoom</span>

        <button
          type="button"
          className="trs__full-btn"
          onClick={() => setFullscreen((v) => !v)}
          title={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
        >
          {fullscreen ? '⤢ Close' : '⤢ Expand'}
        </button>
      </div>

      <div className="trs__bar">
        <button type="button" className={`trs__btn${mode === 'orbit' ? ' is-on' : ''}`} onClick={() => goMode('orbit')} disabled={busy}>
          Orbit
        </button>
        <button type="button" className={`trs__btn${mode === 'inside' ? ' is-on' : ''}`} onClick={() => goMode('inside')} disabled={busy}>
          Examine Inside
        </button>
        <button type="button" className={`trs__btn${mode === 'exploded' ? ' is-on' : ''}`} onClick={() => goMode('exploded')} disabled={busy}>
          Exploded View
        </button>
        <button type="button" className="trs__btn trs__btn--boom" onClick={detonate} disabled={busy}>
          💥 Explode Rocket
        </button>
        <button type="button" className="trs__btn trs__btn--ghost" onClick={resetView} disabled={busy}>
          Reset
        </button>
      </div>
    </div>
  );
}
