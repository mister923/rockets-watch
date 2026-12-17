import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import gsap from 'gsap';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useStage } from '../../graphics/StageContext';
import { applyTeamVars } from '../../graphics/format';
import { RocketStage3D } from '../../graphics3d/RocketStage3D';
import { buildRocketModel } from '../../graphics3d/RocketModel';
import { spreadLabels } from '../../graphics3d/labels';
import { resolveRocketGfx, sampleRocketGfx, type RocketGfxData } from '../_rocketGfx';
import './exploded.css';

function ExplodedRender({ data, phase, onPhaseDone }: TemplateRenderProps<RocketGfxData>) {
  const root = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const annoRefs = useRef<(HTMLDivElement | null)[]>([]);
  const stageRef = useRef<RocketStage3D | null>(null);
  const { scale } = useStage();

  const annoList = useMemo(() => {
    const r = data.extract.rocket;
    const ids: { id: string; name: string; meta: string; color: string }[] = [];
    const add = (id: string, name: string, meta: string, color: string) => ids.push({ id, name, meta, color });
    const nose = r.components.find((c) => c.type === 'nosecone');
    if (nose) add(nose.id, 'NOSE CONE', (nose.shape ?? '').toUpperCase(), nose.color);
    r.components.filter((c) => c.type === 'masscomponent').slice(0, 2).forEach((c) => add(c.id, c.name.toUpperCase(), c.massG ? `${(c.massG / 1000).toFixed(1)}kg` : '', c.color));
    const chute = r.components.find((c) => c.type === 'parachute');
    if (chute) add(chute.id, 'RECOVERY', `Cd ${r.recovery[0]?.cd ?? ''}`, chute.color);
    const fin = r.components.find((c) => c.type === 'finset');
    if (fin?.fins) add(fin.id, 'FINS', `${fin.fins.count}×`, fin.color);
    if (r.motor) add('motor', 'MOTOR', `${r.motor.motorClass ?? ''} ${r.motor.designation}`, '#ff7a2f');
    return ids;
  }, [data]);

  useEffect(() => {
    const stage = new RocketStage3D(canvasRef.current!, { accent: data.accentColor });
    stageRef.current = stage;
    const built = buildRocketModel(data.extract.rocket, { skinColor: '#c6d2e3', decals: data.extract.decals });
    stage.setRocket(built);
    // tilt the whole rig diagonally so the exploded chain runs across the 16:9
    // frame (uses the width) and the long axis stays in shot
    stage.root.rotation.z = -0.5;

    // remember each part's assembled Y; explode = spread along the axis
    const base = new Map<THREE.Object3D, number>();
    for (const p of built.parts) base.set(p.object, p.object.position.y);
    const SPREAD = 1.85;
    // measure the fully-exploded extent and frame the camera so nothing clips
    for (const p of built.parts) p.object.position.y = (base.get(p.object) ?? 0) * SPREAD;
    stage.fitRadius(stage.rocketRadius(), 30, 6, 1.16);
    for (const p of built.parts) p.object.position.y = base.get(p.object) ?? 0;
    const prog = { t: 0, spin: 0 };
    const idToObj = new Map(built.parts.map((p) => [p.id, p.object]));
    const tmp = new THREE.Vector3();

    stage.onTick = () => {
      for (const p of built.parts) {
        const b = base.get(p.object) ?? 0;
        p.object.position.y = b * (1 + (SPREAD - 1) * prog.t);
      }
      built.group.rotation.y = prog.spin;
      const at = annoList.map((a) => {
        const obj = idToObj.get(a.id);
        return obj ? stage.project(obj.getWorldPosition(tmp)) : null;
      });
      const tops = spreadLabels(at.map((p) => p?.y ?? -1000), 40);
      at.forEach((p, i) => {
        const el = annoRefs.current[i];
        if (!el || !p) return;
        el.style.left = `${p.x + 60}px`;
        el.style.top = `${tops[i]}px`;
      });
    };

    const tl = gsap.timeline();
    tl.fromTo(built.group.scale, { x: 0.01, y: 0.01, z: 0.01 }, { x: built.group.scale.x, y: built.group.scale.y, z: built.group.scale.z, duration: 0.7, ease: 'back.out(1.4)' }, 0);
    tl.to(prog, { t: 1, duration: 1.3, ease: 'power3.inOut' }, 0.6);
    tl.to('.exp__anno', { opacity: 1, duration: 0.4, stagger: 0.1, ease: 'power2.out' }, 1.4);
    tl.call(() => onPhaseDone?.('in'));
    tl.to(prog, { spin: Math.PI * 2, duration: 26, ease: 'none', repeat: -1 }, '+=0.1');

    return () => {
      tl.kill();
      stage.dispose();
      built.dispose();
      stageRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    stageRef.current?.resize(scale);
  }, [scale]);

  useEffect(() => {
    if (phase !== 'out') return;
    const r = root.current;
    if (!r) return onPhaseDone?.('out');
    gsap.to(r, { opacity: 0, duration: 0.5, ease: 'power2.in', onComplete: () => onPhaseDone?.('out') });
  }, [phase, onPhaseDone]);

  return (
    <div ref={root} className="exp" style={applyTeamVars(data.primaryColor, data.secondaryColor, data.accentColor)}>
      <canvas ref={canvasRef} className="exp__canvas" width={1920} height={1080} />
      <div className="exp__title">
        <span className="exp__sub">{data.teamName} · ANATOMY</span>
        <h1>{data.rocketName ?? data.extract.rocket.name}</h1>
      </div>
      <div className="exp__annos">
        {annoList.map((a, i) => (
          <div key={a.id} ref={(el) => (annoRefs.current[i] = el)} className="exp__anno" style={{ ['--anno-color' as string]: a.color }}>
            <span className="exp__anno-dot" />
            <span className="exp__anno-line" />
            <span className="exp__anno-name">{a.name}</span>
            {a.meta && <span className="exp__anno-meta">{a.meta}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

export const RocketExplodedTemplate = registerTemplate<RocketGfxData>({
  id: 'rocket-exploded',
  displayName: 'Rocket Exploded View',
  category: 'explainer',
  description: 'Exploded anatomy: the real rocket parts slide apart along the axis, each labelled.',
  variants: [{ id: 'default', displayName: 'Standard' }],
  defaultVariant: 'default',
  requiredData: ['rocket'],
  defaultDurations: { in: 2.4, hold: 'infinite', out: 0.5 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '🧩',
  sampleData: () => sampleRocketGfx(),
  resolve: resolveRocketGfx,
  Render: ExplodedRender,
});
