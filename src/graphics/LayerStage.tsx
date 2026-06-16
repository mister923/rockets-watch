import { useEffect, useRef, useState } from 'react';
import { StageContext } from './StageContext';
import { GraphicLayers, type LiveLayer } from './GraphicLayers';
import type { GraphicPhase } from './registry/graphicTypes';
import type { PreviewBackground } from './PreviewStage';

const DESIGN_W = 1920;
const DESIGN_H = 1080;

/**
 * A scaled 1920x1080 stage that renders a multi-layer stack — the prop-driven
 * sibling of PreviewStage (single template). Used by the controller's PROGRAM
 * pane to mirror the full composited overlay (primary + locked graphics).
 */
export function LayerStage({
  layers,
  onPhaseDone,
  background = 'broadcast',
  className = '',
}: {
  layers: LiveLayer[];
  onPhaseDone: (layer: string, phase: GraphicPhase) => void;
  background?: PreviewBackground;
  className?: string;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.25);

  useEffect(() => {
    const vp = viewportRef.current!;
    const update = () => {
      const rect = vp.getBoundingClientRect();
      setScale(Math.min(rect.width / DESIGN_W, rect.height / DESIGN_H) || 0.25);
    };
    update();
    const obs = new ResizeObserver(update);
    obs.observe(vp);
    return () => obs.disconnect();
  }, []);

  return (
    <div className={`preview-stage ${className}`} data-pbg={background} ref={viewportRef}>
      <div className="preview-stage__stage" data-stage style={{ transform: `translate(-50%, -50%) scale(${scale})` }}>
        <StageContext.Provider value={{ scale, designW: DESIGN_W, designH: DESIGN_H }}>
          <GraphicLayers layers={layers} onPhaseDone={onPhaseDone} />
        </StageContext.Provider>
      </div>
    </div>
  );
}
