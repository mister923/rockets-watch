import { useEffect, useRef, useState } from 'react';
import { getTemplate } from './registry/graphicRegistry';
import type { GraphicPhase } from './registry/graphicTypes';
import { StageContext } from './StageContext';

const DESIGN_W = 1920;
const DESIGN_H = 1080;

export type PreviewBackground = 'checker' | 'dark' | 'broadcast' | 'bars' | 'chroma-green';

/**
 * Renders a single registered template scaled to fit its container — no cue
 * bus, just props. Used by the controller's PREVIEW + PROGRAM panes and the
 * dev-preview gallery.
 *
 * Two modes:
 *  - Uncontrolled (default): plays the intro on mount / replayKey change, then
 *    settles into hold. Good for previews and the gallery.
 *  - Controlled: pass `phase` and the parent drives the lifecycle (in → hold →
 *    out). The PROGRAM pane uses this to mirror the live overlay exactly,
 *    including animate-out. `onPhaseDone` fires when a phase's timeline finishes.
 */
export function PreviewStage({
  templateId,
  variant,
  data,
  options = {},
  background = 'checker',
  replayKey = 0,
  className = '',
  phase,
  onPhaseDone,
}: {
  templateId: string;
  variant?: string;
  data: unknown;
  options?: Record<string, unknown>;
  background?: PreviewBackground;
  replayKey?: number;
  className?: string;
  /** When provided, the stage is controlled by the parent. */
  phase?: GraphicPhase;
  onPhaseDone?: (p: GraphicPhase) => void;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.25);
  const [internalPhase, setInternalPhase] = useState<GraphicPhase>('in');

  const controlled = phase !== undefined;
  const effPhase = controlled ? phase : internalPhase;

  const tpl = getTemplate(templateId);
  const Render = tpl?.Render;
  const v = variant ?? tpl?.defaultVariant ?? 'default';

  // uncontrolled: reset to intro whenever the graphic identity changes
  useEffect(() => {
    if (!controlled) setInternalPhase('in');
  }, [templateId, variant, replayKey, controlled]);

  useEffect(() => {
    const viewport = viewportRef.current!;
    const update = () => {
      const rect = viewport.getBoundingClientRect();
      setScale(Math.min(rect.width / DESIGN_W, rect.height / DESIGN_H) || 0.25);
    };
    update();
    const obs = new ResizeObserver(update);
    obs.observe(viewport);
    return () => obs.disconnect();
  }, []);

  return (
    <div className={`preview-stage ${className}`} data-pbg={background} ref={viewportRef}>
      <div
        className="preview-stage__stage"
        data-stage
        style={{ transform: `translate(-50%, -50%) scale(${scale})` }}
      >
        <StageContext.Provider value={{ scale, designW: DESIGN_W, designH: DESIGN_H }}>
          {Render ? (
            <div className="graphic-layer" key={`${templateId}-${v}-${replayKey}`}>
              <Render
                data={data}
                variant={v}
                options={options}
                phase={effPhase}
                onPhaseDone={(p) => {
                  if (!controlled && p === 'in') setInternalPhase('hold');
                  onPhaseDone?.(p);
                }}
              />
            </div>
          ) : (
            <div className="preview-stage__missing">UNKNOWN TEMPLATE: {templateId}</div>
          )}
        </StageContext.Provider>
      </div>
    </div>
  );
}
