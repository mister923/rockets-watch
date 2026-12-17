import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import gsap from 'gsap';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useStage } from '../../graphics/StageContext';
import { applyTeamVars } from '../../graphics/format';
import { RocketStage3D } from '../../graphics3d/RocketStage3D';
import { buildRocketModel } from '../../graphics3d/RocketModel';
import { resolveRocketGfx, sampleRocketGfx, type RocketGfxData } from '../_rocketGfx';
import './launch3d.css';

function LaunchRender({ data, phase, onPhaseDone }: TemplateRenderProps<RocketGfxData>) {
  const root = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<RocketStage3D | null>(null);
  const { scale } = useStage();

  useEffect(() => {
    const stage = new RocketStage3D(canvasRef.current!, { accent: data.accentColor });
    stageRef.current = stage;
    const built = buildRocketModel(data.extract.rocket, { skinColor: '#cdd8e8', decals: data.extract.decals });
    stage.setRocket(built);
    stage.frame(18, 4, 1.05);

    const worldScale = built.group.scale.x;
    // flame is a CHILD of the rocket group → local metres. Anchor its base at the
    // real nozzle (tail) and size it relative to the rocket so it stays aligned.
    const maxR = built.maxRadiusM;
    const tailY = -built.lengthM / 2;
    const fH = Math.max(built.lengthM * 0.5, maxR * 14); // plume length
    const coreH = fH * 0.62;

    const flame = new THREE.Group();
    const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb04a'), transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false });
    const coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff4d6'), transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    const outer = new THREE.Mesh(new THREE.ConeGeometry(maxR * 1.3, fH, 28, 1, true), flameMat);
    const core = new THREE.Mesh(new THREE.ConeGeometry(maxR * 0.62, coreH, 24, 1, true), coreMat);
    outer.rotation.x = Math.PI; // taper downward
    core.rotation.x = Math.PI;
    outer.position.y = -fH / 2; // wide base sits at the group origin (= nozzle)
    core.position.y = -coreH / 2;
    flame.add(outer, core);
    flame.position.y = tailY;
    flame.scale.setScalar(0.001);
    built.group.add(flame);
    const ignLight = new THREE.PointLight(0xffa040, 0, 0, 2);
    ignLight.position.y = tailY - maxR * 3;
    built.group.add(ignLight);

    const st = { throttle: 0 };
    stage.onTick = (_dt, t) => {
      built.group.rotation.y += 0.0016;
      const fl = 1 + Math.sin(t * 38) * 0.1 * st.throttle;
      flame.scale.set(st.throttle * fl, st.throttle * (1.05 + Math.sin(t * 24) * 0.06), st.throttle * fl);
      flameMat.opacity = 0.9 * st.throttle;
      coreMat.opacity = 0.95 * st.throttle;
      ignLight.intensity = 9 * st.throttle;
    };

    const tl = gsap.timeline();
    // hero arrival + identity
    tl.fromTo(built.group.position, { y: -2.2 }, { y: 0, duration: 0.9, ease: 'expo.out' }, 0);
    tl.fromTo(built.group.scale, { x: 0.01, y: 0.01, z: 0.01 }, { x: worldScale, y: worldScale, z: worldScale, duration: 0.7, ease: 'back.out(1.3)' }, 0);
    tl.to('.rl__id, .rl__alt', { opacity: 1, y: 0, duration: 0.5, ease: 'power3.out', stagger: 0.1 }, 0.5);
    tl.call(() => onPhaseDone?.('in'), [], 1.4);
    // ignition
    tl.to(st, { throttle: 1, duration: 0.45, ease: 'power2.in' }, '+=1.4');
    tl.fromTo('.rl__flash', { opacity: 0 }, { opacity: 0.9, duration: 0.12, yoyo: true, repeat: 1, ease: 'power2.in' }, '<');
    // liftoff ascent
    tl.to(built.group.position, { y: 9, duration: 2.0, ease: 'power3.in' }, '+=0.25');
    tl.to('.rl__id, .rl__alt', { opacity: 0, duration: 0.4 }, '<');

    return () => {
      tl.kill();
      stage.dispose();
      built.dispose();
      outer.geometry.dispose();
      core.geometry.dispose();
      flameMat.dispose();
      coreMat.dispose();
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

  const apogeeFt = data.extract.flight?.summary.apogeeFt;
  return (
    <div ref={root} className="rl" style={applyTeamVars(data.primaryColor, data.secondaryColor, data.accentColor)}>
      <canvas ref={canvasRef} className="rl__canvas" width={1920} height={1080} />
      <div className="rl__flash" />
      <div className="rl__id">
        <div className="rl__team">{data.teamName}</div>
        <div className="rl__rkt">{data.rocketName ?? data.extract.rocket.name}</div>
      </div>
      {apogeeFt != null && (
        <div className="rl__alt">
          <b>{Math.round(apogeeFt).toLocaleString()}</b>
          <span>FT TARGET</span>
        </div>
      )}
    </div>
  );
}

export const RocketLaunchTemplate = registerTemplate<RocketGfxData>({
  id: 'rocket-launch-3d',
  displayName: 'Rocket Launch (Real Geometry)',
  category: 'hero',
  description: 'Hero launch of the team’s actual rocket built from its OpenRocket geometry — ignition + liftoff.',
  variants: [{ id: 'default', displayName: 'Hero' }],
  defaultVariant: 'default',
  requiredData: ['rocket'],
  defaultDurations: { in: 1.4, hold: 'infinite', out: 0.5 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '🚀',
  sampleData: () => sampleRocketGfx(),
  resolve: resolveRocketGfx,
  Render: LaunchRender,
});
