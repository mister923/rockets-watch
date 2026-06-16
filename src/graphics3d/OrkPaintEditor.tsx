import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RocketStage3D } from './RocketStage3D';
import { buildRocketModel, type BuiltRocket } from './RocketModel';
import type { OrkExtract } from '../ork/orkTypes';
import './orkPaint.css';

const DEFAULT_SKIN = '#c6d2e3';

/**
 * Interactive 3D paint editor for the team portal. Renders the uploaded rocket
 * (real geometry), lets the team drag to rotate and click a tube/nose to select
 * it, then pick a colour — recolouring the model live and writing the choice
 * back onto the extract so it's saved with the submission and used by the
 * broadcast graphics.
 */
export function OrkPaintEditor({
  extract,
  accent = '#00e5ff',
  onPaint,
}: {
  extract: OrkExtract;
  accent?: string;
  onPaint: (componentId: string, hex: string) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<RocketStage3D | null>(null);
  const builtRef = useRef<BuiltRocket | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [, bump] = useState(0);

  const skinParts = extract.rocket.components.filter((c) => c.placement === 'skin');
  const colorOf = (id: string) => extract.rocket.components.find((c) => c.id === id)?.appearance?.color ?? DEFAULT_SKIN;

  useEffect(() => {
    const canvas = canvasRef.current!;
    const stage = new RocketStage3D(canvas, { accent });
    stageRef.current = stage;
    const built = buildRocketModel(extract.rocket, { skinColor: DEFAULT_SKIN });
    builtRef.current = built;
    stage.setRocket(built);
    stage.frame(20, 6);

    const resize = () => stage.resize((canvas.clientWidth || 640) / 1920);
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    // drag to rotate, click to pick
    const ray = new THREE.Raycaster();
    let down: { x: number; y: number; rotY: number; moved: boolean } | null = null;
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY, rotY: built.group.rotation.y, moved: false };
      canvas.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!down) return;
      const dx = e.clientX - down.x;
      if (Math.abs(dx) > 4) down.moved = true;
      built.group.rotation.y = down.rotY + dx * 0.012;
    };
    const onUp = (e: PointerEvent) => {
      if (!down) return;
      if (!down.moved) {
        const rect = canvas.getBoundingClientRect();
        const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -(((e.clientY - rect.top) / rect.height) * 2 - 1));
        ray.setFromCamera(ndc, stage.camera);
        const objs = built.parts.filter((p) => p.kind === 'skin').map((p) => p.object);
        const hit = ray.intersectObjects(objs, false)[0];
        const part = hit && built.parts.find((p) => p.object === hit.object);
        if (part) {
          setSelectedId(part.id);
          built.setHighlight(part.id);
        }
      }
      down = null;
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);

    return () => {
      ro.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      stage.dispose();
      built.dispose();
      stageRef.current = null;
      builtRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const select = (id: string) => {
    setSelectedId(id);
    builtRef.current?.setHighlight(id);
  };
  const applyColor = (hex: string) => {
    if (!selectedId) return;
    builtRef.current?.setColor(selectedId, hex);
    onPaint(selectedId, hex);
    bump((v) => v + 1);
  };
  const paintAll = (hex: string) => {
    for (const p of skinParts) {
      builtRef.current?.setColor(p.id, hex);
      onPaint(p.id, hex);
    }
    bump((v) => v + 1);
  };

  return (
    <div className="orkpaint">
      <div className="orkpaint__view">
        <canvas ref={canvasRef} className="orkpaint__canvas" width={1920} height={1080} />
        <span className="orkpaint__hint">drag to rotate · click a section to select</span>
      </div>
      <div className="orkpaint__panel">
        <div className="orkpaint__h">PAINT SECTIONS</div>
        <div className="orkpaint__list">
          {skinParts.map((c) => (
            <button key={c.id} className={`orkpaint__row ${c.id === selectedId ? 'is-sel' : ''}`} onClick={() => select(c.id)}>
              <span className="orkpaint__swatch" style={{ background: colorOf(c.id) }} />
              <span className="orkpaint__name">{c.name}</span>
              {c.id === selectedId && (
                <input
                  type="color"
                  value={colorOf(c.id)}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => applyColor(e.target.value)}
                />
              )}
            </button>
          ))}
        </div>
        <label className="orkpaint__all">
          Paint whole airframe
          <input type="color" defaultValue={DEFAULT_SKIN} onChange={(e) => paintAll(e.target.value)} />
        </label>
      </div>
    </div>
  );
}
