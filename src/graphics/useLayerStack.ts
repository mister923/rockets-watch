import { useCallback, useRef, useState } from 'react';
import type { GraphicCue } from '../cue/cueTypes';
import type { GraphicPhase } from './registry/graphicTypes';
import { getTemplate } from './registry/graphicRegistry';
import type { LiveLayer } from './GraphicLayers';
import { zonesFor, isPersistentBug, isTransient, zonesOverlap } from './occupancy';

let seq = 0;
const nextKey = () => `L${++seq}-${Date.now().toString(36)}`;

function mergeData(a: unknown, b: unknown): unknown {
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    return { ...(a as object), ...(b as object) };
  }
  return b ?? a;
}

export const DEFAULT_LAYER = 'primary';

/**
 * Multi-layer graphic stack with per-layer lifecycle + transitions. Used by the
 * overlay host (bus-driven) and by the controller's PROGRAM mirror (action-
 * driven) so both compose identically. Taking to an occupied layer wipes the
 * old graphic out, then brings the new one in; other layers are untouched —
 * that's how a graphic gets "locked" on screen alongside others.
 */
export function useLayerStack() {
  const layersRef = useRef<LiveLayer[]>([]);
  const pendingRef = useRef<Record<string, LiveLayer | undefined>>({});
  const [, force] = useState(0);
  const rerender = useCallback(() => force((n) => n + 1), []);

  const make = useCallback((cue: GraphicCue): LiveLayer | null => {
    const tpl = getTemplate(cue.templateId);
    if (!tpl) return null;
    return {
      layer: cue.layer ?? DEFAULT_LAYER,
      templateId: cue.templateId,
      variant: cue.variant ?? tpl.defaultVariant,
      data: cue.data ?? tpl.sampleData(),
      options: (cue.options as Record<string, unknown>) ?? {},
      key: nextKey(),
      phase: 'in',
    };
  }, []);

  const take = useCallback(
    (cue: GraphicCue) => {
      const g = make(cue);
      if (!g) return;
      let arr = layersRef.current;

      // auto-wipe persistent bugs this graphic visually overlaps (a bug with no
      // overlap stays up). Skipped for transient fly-overs (stingers) and when
      // the cue opts out.
      if (!cue.noAutoYield && !isTransient(g.templateId)) {
        const newZones = zonesFor(g.templateId, g.variant, g.options);
        arr = arr.map((l) => {
          if (l.layer === g.layer || l.phase === 'out') return l;
          if (isPersistentBug(l.templateId) && zonesOverlap(zonesFor(l.templateId, l.variant, l.options), newZones)) {
            delete pendingRef.current[l.layer];
            return { ...l, phase: 'out' as GraphicPhase };
          }
          return l;
        });
      }

      const idx = arr.findIndex((l) => l.layer === g.layer);
      if (idx >= 0) {
        // occupied — wipe the current one out, queue the new one to replace it
        pendingRef.current[g.layer] = g;
        layersRef.current = arr.map((l, i) => (i === idx ? { ...l, phase: 'out' } : l));
      } else {
        layersRef.current = [...arr, g];
      }
      rerender();
    },
    [make, rerender],
  );

  const animateOut = useCallback(
    (layer: string = DEFAULT_LAYER) => {
      delete pendingRef.current[layer];
      layersRef.current = layersRef.current.map((l) => (l.layer === layer ? { ...l, phase: 'out' } : l));
      rerender();
    },
    [rerender],
  );

  const clearLayer = useCallback(
    (layer: string) => {
      delete pendingRef.current[layer];
      layersRef.current = layersRef.current.filter((l) => l.layer !== layer);
      rerender();
    },
    [rerender],
  );

  const clearAll = useCallback(() => {
    pendingRef.current = {};
    layersRef.current = [];
    rerender();
  }, [rerender]);

  const update = useCallback(
    (layer: string | undefined, data?: unknown, options?: Record<string, unknown>) => {
      const target = layer ?? DEFAULT_LAYER;
      layersRef.current = layersRef.current.map((l) =>
        l.layer === target
          ? {
              ...l,
              data: data !== undefined ? mergeData(l.data, data) : l.data,
              options: options ? { ...l.options, ...options } : l.options,
            }
          : l,
      );
      rerender();
    },
    [rerender],
  );

  const onPhaseDone = useCallback(
    (layer: string, p: GraphicPhase) => {
      if (p === 'in') {
        layersRef.current = layersRef.current.map((l) => (l.layer === layer ? { ...l, phase: 'hold' } : l));
        rerender();
      } else if (p === 'out') {
        const pend = pendingRef.current[layer];
        if (pend) {
          delete pendingRef.current[layer];
          layersRef.current = layersRef.current.map((l) => (l.layer === layer ? pend : l));
        } else {
          layersRef.current = layersRef.current.filter((l) => l.layer !== layer);
        }
        rerender();
      }
    },
    [rerender],
  );

  return {
    layers: layersRef.current,
    take,
    animateOut,
    clearLayer,
    clearAll,
    update,
    onPhaseDone,
  };
}
