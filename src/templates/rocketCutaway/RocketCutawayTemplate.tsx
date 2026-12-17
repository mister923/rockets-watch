import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import gsap from 'gsap';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useStage } from '../../graphics/StageContext';
import { applyTeamVars } from '../../graphics/format';
import { RocketStage3D } from '../../graphics3d/RocketStage3D';
import { buildRocketModel, motorAftM } from '../../graphics3d/RocketModel';
import { spreadLabels } from '../../graphics3d/labels';
import { resolveRocketGfx, sampleRocketGfx, type RocketGfxData } from '../_rocketGfx';
import './cutaway.css';

function CutawayRender({ data, phase, onPhaseDone }: TemplateRenderProps<RocketGfxData>) {
  const root = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const annoRefs = useRef<(HTMLDivElement | null)[]>([]);
  const stageRef = useRef<RocketStage3D | null>(null);
  const { scale } = useStage();

  // annotation list derived deterministically from the spec (so it's available at render)
  const annoList = useMemo(() => {
    // build a throwaway model just to enumerate parts? cheaper: derive from spec
    const r = data.extract.rocket;
    const list: { id: string; name: string; meta: string; color: string; centerYM: number; left: boolean }[] = [];
    const L = r.lengthM;
    const yOf = (axialCenter: number) => L / 2 - axialCenter;
    const push = (id: string, name: string, meta: string, color: string, axialStart: number, axialLen: number, left: boolean) =>
      list.push({ id, name, meta, color, centerYM: yOf(axialStart + axialLen / 2), left });
    const nose = r.components.find((c) => c.type === 'nosecone');
    if (nose) push(nose.id, 'NOSE CONE', `${(nose.shape ?? '').toUpperCase()}`, nose.color, nose.startM, nose.lengthM, false);
    r.components.filter((c) => c.type === 'masscomponent').slice(0, 2).forEach((c, i) =>
      push(c.id, c.name.toUpperCase(), c.massG ? `${(c.massG / 1000).toFixed(2)} kg` : '', c.color, c.startM, c.lengthM, i % 2 === 1),
    );
    const chute = r.components.find((c) => c.type === 'parachute');
    if (chute) push(chute.id, 'RECOVERY', `Cd ${r.recovery[0]?.cd ?? ''}`, chute.color, chute.startM, chute.lengthM, true);
    const fin = r.components.find((c) => c.type === 'finset');
    if (fin?.fins) push(fin.id, 'FIN SET', `${fin.fins.count}×`, fin.color, fin.startM, fin.lengthM, false);
    if (r.motor?.diameterMm && r.motor.lengthMm) {
      const aft = motorAftM(r);
      const ml = r.motor.lengthMm / 1000;
      push('motor', 'MOTOR', `${r.motor.motorClass ?? ''} · ${r.motor.designation}`, '#ff7a2f', aft - ml, ml, true);
    }
    return list;
  }, [data]);

  // mount the 3D scene + cutaway sequence
  useEffect(() => {
    const stage = new RocketStage3D(canvasRef.current!, { accent: data.accentColor });
    stageRef.current = stage;
    const built = buildRocketModel(data.extract.rocket, { skinColor: '#c6d2e3' });
    stage.setRocket(built);
    stage.frame(26, 9);

    // clip plane on the shared skin material (peel the front skin)
    const worldScale = built.group.scale.x;
    const maxRWorld = built.maxRadiusM * worldScale;
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, -1), maxRWorld * 1.3);
    built.setClipPlanes([plane]);

    const prog = { spin: 1, sway: 0 };
    built.group.rotation.y = Math.PI; // start back-facing, spin to front
    stage.onTick = () => {
      built.group.rotation.y = prog.sway;
      // track annotation labels
      const at = annoList.map((a) => stage.project(stage.partWorld(a.centerYM)));
      for (const left of [true, false]) {
        const side = annoList.map((_, i) => i).filter((i) => annoList[i].left === left);
        const tops = spreadLabels(side.map((i) => at[i].y), 40);
        side.forEach((i, k) => {
          const el = annoRefs.current[i];
          if (!el) return;
          el.style.left = `${at[i].x + (left ? -90 : 90)}px`;
          el.style.top = `${tops[k]}px`;
        });
      }
    };

    const tl = gsap.timeline();
    // 1. spin in to the 3/4 hero
    tl.fromTo(built.group.scale, { x: 0.01, y: 0.01, z: 0.01 }, { x: worldScale, y: worldScale, z: worldScale, duration: 0.7, ease: 'back.out(1.4)' }, 0);
    tl.to(prog, { sway: 0, duration: 1.1, ease: 'expo.out' }, 0); // rotate from PI→0
    tl.fromTo(built.group.rotation, { y: Math.PI }, { y: 0, duration: 1.1, ease: 'expo.out' }, 0);
    // 2. peel the skin (sweep the clip plane to the centre)
    tl.to(plane, { constant: 0, duration: 1.0, ease: 'power2.inOut' }, 0.9);
    // 3. reveal annotations one by one
    tl.to('.cut__anno', { opacity: 1, duration: 0.4, ease: 'power2.out', stagger: 0.12 }, 1.4);
    tl.call(() => onPhaseDone?.('in'));
    // gentle idle sway during hold
    tl.to(prog, { sway: 0.18, duration: 5, ease: 'sine.inOut', yoyo: true, repeat: -1 }, '+=0.2');

    const cleanup = () => {
      tl.kill();
      stage.dispose();
      built.dispose();
      stageRef.current = null;
    };
    (stage as unknown as { _cleanup?: () => void })._cleanup = cleanup;
    return cleanup;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // keep canvas crisp
  useEffect(() => {
    stageRef.current?.resize(scale);
  }, [scale]);

  // outro
  useEffect(() => {
    if (phase !== 'out') return;
    const r = root.current;
    if (!r) return onPhaseDone?.('out');
    gsap.to(r, { opacity: 0, duration: 0.5, ease: 'power2.in', onComplete: () => onPhaseDone?.('out') });
  }, [phase, onPhaseDone]);

  const apogeeFt = data.extract.flight?.summary.apogeeFt;

  return (
    <div ref={root} className="cut" style={applyTeamVars(data.primaryColor, data.secondaryColor, data.accentColor)}>
      <canvas ref={canvasRef} className="cut__canvas" width={1920} height={1080} />
      <div className="cut__title">
        <span className="cut__sub">{data.teamName} · CUTAWAY</span>
        <h1>{data.rocketName ?? data.extract.rocket.name}</h1>
      </div>
      {apogeeFt != null && (
        <div className="cut__apogee">
          <div className="cut__apogee-val">{Math.round(apogeeFt).toLocaleString()}</div>
          <div className="cut__apogee-lbl">FT · SIM APOGEE</div>
        </div>
      )}
      <div className="cut__annos">
        {annoList.map((a, i) => (
          <div
            key={a.id}
            ref={(el) => (annoRefs.current[i] = el)}
            className={`cut__anno ${a.left ? 'cut__anno--left' : ''}`}
            style={{ ['--anno-color' as string]: a.color }}
          >
            <span className="cut__anno-dot" />
            <span className="cut__anno-line" />
            <span className="cut__anno-text">
              <span className="cut__anno-name">{a.name}</span>
              {a.meta && <span className="cut__anno-meta"> {a.meta}</span>}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export const RocketCutawayTemplate = registerTemplate<RocketGfxData>({
  id: 'rocket-cutaway',
  displayName: 'Rocket Cutaway (3D Section)',
  category: 'explainer',
  description: 'Animated 3D section: the body tube peels away to reveal the real internals, annotated.',
  variants: [{ id: 'default', displayName: 'Standard' }],
  defaultVariant: 'default',
  requiredData: ['rocket'],
  defaultDurations: { in: 3, hold: 'infinite', out: 0.5 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '🔬',
  sampleData: () => sampleRocketGfx(),
  resolve: resolveRocketGfx,
  Render: CutawayRender,
});
