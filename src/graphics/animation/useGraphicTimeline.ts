import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import gsap from 'gsap';
import type { GraphicPhase } from '../registry/graphicTypes';

export interface GraphicCtx {
  /** The phase timeline to populate (intro / outro). */
  tl: gsap.core.Timeline;
  /** Scoped selector — only matches inside this template's root. */
  q: (selector: string) => Element[];
  root: HTMLElement;
}

export interface PhaseBuilders {
  /** Build the intro. Runs once on mount (phase 'in' or 'preview'). */
  intro?: (ctx: GraphicCtx) => void;
  /** Build an ambient hold loop. Started after the intro completes. */
  hold?: (ctx: GraphicCtx) => void;
  /** Build the outro. Runs when phase becomes 'out'. */
  outro?: (ctx: GraphicCtx) => void;
}

/**
 * Drives a template's GSAP timelines from the host-controlled `phase`.
 *
 *   in / preview → play intro, then start the hold loop
 *   out          → kill hold, play outro, then call onPhaseDone('out')
 *
 * All tweens are scoped to `rootRef` via gsap.context so selectors can't leak
 * and everything reverts cleanly on unmount. Data updates (UPDATE_LIVE_GRAPHIC)
 * re-render React props WITHOUT replaying the intro — the host remounts (new
 * key) only on a fresh TAKE.
 */
export function useGraphicTimeline(
  rootRef: RefObject<HTMLElement | null>,
  phase: GraphicPhase,
  builders: PhaseBuilders,
  onPhaseDone?: (phase: GraphicPhase) => void,
): void {
  const buildersRef = useRef(builders);
  buildersRef.current = builders;
  const doneRef = useRef(onPhaseDone);
  doneRef.current = onPhaseDone;

  const ctxRef = useRef<gsap.Context | null>(null);
  const holdRef = useRef<gsap.core.Timeline | null>(null);
  const playedIntro = useRef(false);

  // build + play the intro exactly once, scoped to the root. useLayoutEffect so
  // fromTo "from" states apply BEFORE the browser paints — zero first-frame
  // flash. Convention: intro from-states must be hidden (opacity:0 / clipped /
  // zero-scale) since GSAP's natural immediateRender renders them at build.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const ctx = gsap.context(() => {});
    ctxRef.current = ctx;
    const q = (selector: string): Element[] => Array.from(root.querySelectorAll(selector));

    ctx.add(() => {
      const tl = gsap.timeline({ defaults: { overwrite: 'auto' } });
      buildersRef.current.intro?.({ tl, q, root });
      tl.eventCallback('onComplete', () => {
        if (buildersRef.current.hold) {
          const holdTl = gsap.timeline();
          buildersRef.current.hold?.({ tl: holdTl, q, root });
          holdRef.current = holdTl;
        }
        doneRef.current?.('in');
      });
      playedIntro.current = true;
    });

    return () => {
      holdRef.current?.kill();
      holdRef.current = null;
      ctx.revert();
      ctxRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // react to phase → out
  useEffect(() => {
    if (phase !== 'out') return;
    const root = rootRef.current;
    const ctx = ctxRef.current;
    if (!root || !ctx) {
      doneRef.current?.('out');
      return;
    }
    holdRef.current?.kill();
    holdRef.current = null;
    const q = (selector: string): Element[] => Array.from(root.querySelectorAll(selector));
    ctx.add(() => {
      const tl = gsap.timeline({ defaults: { overwrite: 'auto' } });
      buildersRef.current.outro?.({ tl, q, root });
      tl.eventCallback('onComplete', () => doneRef.current?.('out'));
      // no outro defined → resolve immediately
      if (tl.duration() === 0) doneRef.current?.('out');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);
}
