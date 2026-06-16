import { getTemplate } from './registry/graphicRegistry';
import type { GraphicPhase } from './registry/graphicTypes';

export interface LiveLayer {
  layer: string;
  templateId: string;
  variant: string;
  data: unknown;
  options: Record<string, unknown>;
  key: string;
  phase: GraphicPhase;
}

/**
 * Renders a stack of live layers (one registered template each) into the
 * parent's scaled 1920x1080 stage. Multiple layers compose on screen at once —
 * a 'primary' slot that cycles plus locked persistent graphics (clock, weather
 * bug, lower third). z-index follows array order; later layers sit on top.
 */
export function GraphicLayers({
  layers,
  onPhaseDone,
}: {
  layers: LiveLayer[];
  onPhaseDone: (layer: string, phase: GraphicPhase) => void;
}) {
  return (
    <>
      {layers.map((l, i) => {
        const tpl = getTemplate(l.templateId);
        const Render = tpl?.Render;
        if (!Render) return null;
        return (
          <div className="graphic-layer" key={l.key} style={{ zIndex: 10 + i }}>
            <Render
              data={l.data}
              variant={l.variant}
              options={l.options}
              phase={l.phase}
              onPhaseDone={(p) => onPhaseDone(l.layer, p)}
            />
          </div>
        );
      })}
    </>
  );
}
