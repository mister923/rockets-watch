import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import '../styles/coach.css';

/**
 * Coach marks — lightweight onboarding tours. A tour is an ordered list of steps,
 * each spotlighting a CSS-selector target with a positioned tip card (title, body,
 * Back / Next / Skip). Runs automatically the first time a surface is seen and is
 * remembered per tour in localStorage; `startCoachTour(id)` (or a <CoachTipsButton>)
 * replays it any time. Steps whose target isn't on screen are skipped, so tours
 * degrade gracefully across empty states.
 */

export interface CoachStep {
  /** CSS selector of the element to spotlight. */
  target: string;
  title: string;
  body: string;
}

const doneKey = (tourId: string) => `rw-coach-${tourId}`;
const START_EVENT = 'rw-coach:start';

/** Replay a tour from anywhere (e.g. a "Tips" button). */
export function startCoachTour(tourId: string): void {
  window.dispatchEvent(new CustomEvent(START_EVENT, { detail: { tourId } }));
}

export function CoachTipsButton({ tourId, className }: { tourId: string; className?: string }) {
  return (
    <button type="button" className={className ?? 'coach-tips-btn'} onClick={() => startCoachTour(tourId)} title="Show the quick tour again">
      ✦ Tips
    </button>
  );
}

interface Rect { top: number; left: number; width: number; height: number }

export function CoachMarks({ tourId, steps, auto = true }: { tourId: string; steps: CoachStep[]; auto?: boolean }) {
  const [idx, setIdx] = useState(-1); // -1 = closed
  const [rect, setRect] = useState<Rect | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const close = useCallback((markDone: boolean) => {
    setIdx(-1);
    setRect(null);
    if (markDone) {
      try {
        localStorage.setItem(doneKey(tourId), '1');
      } catch {
        /* private mode */
      }
    }
  }, [tourId]);

  /** Find the next present target at or after `from` (skips missing elements). */
  const resolve = useCallback(
    (from: number, dir: 1 | -1 = 1): number => {
      for (let i = from; i >= 0 && i < steps.length; i += dir) {
        if (document.querySelector(steps[i].target)) return i;
      }
      return -1;
    },
    [steps],
  );

  const goTo = useCallback(
    (i: number, dir: 1 | -1 = 1) => {
      const next = resolve(i, dir);
      if (next < 0) {
        close(true);
        return;
      }
      const el = document.querySelector(steps[next].target);
      if (el) el.scrollIntoView({ block: 'center' });
      setIdx(next);
      // Measure after scroll settles.
      requestAnimationFrame(() => {
        const r = document.querySelector(steps[next].target)?.getBoundingClientRect();
        if (r) setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
      });
    },
    [close, resolve, steps],
  );

  // Auto-start once per tour.
  useEffect(() => {
    if (!auto) return;
    let seen = false;
    try {
      seen = localStorage.getItem(doneKey(tourId)) === '1';
    } catch {
      seen = true; // can't persist "done" → never auto-nag
    }
    if (seen) return;
    const t = window.setTimeout(() => goTo(0), 700);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tourId]);

  // Replay requests.
  useEffect(() => {
    const onStart = (e: Event) => {
      if ((e as CustomEvent).detail?.tourId === tourId) goTo(0);
    };
    window.addEventListener(START_EVENT, onStart);
    return () => window.removeEventListener(START_EVENT, onStart);
  }, [tourId, goTo]);

  // Track the target through scroll/resize while open.
  useEffect(() => {
    if (idx < 0) return;
    const remeasure = () => {
      const r = document.querySelector(steps[idx].target)?.getBoundingClientRect();
      if (r) setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    window.addEventListener('resize', remeasure);
    window.addEventListener('scroll', remeasure, true);
    return () => {
      window.removeEventListener('resize', remeasure);
      window.removeEventListener('scroll', remeasure, true);
    };
  }, [idx, steps]);

  if (idx < 0 || !rect) return null;
  const step = steps[idx];
  const isLast = resolve(idx + 1) < 0;
  const pad = 6;

  // Card below the target when there's room, else above; clamped to the viewport.
  const cardW = 320;
  const below = rect.top + rect.height + 170 < window.innerHeight;
  const cardTop = below ? rect.top + rect.height + pad + 10 : undefined;
  const cardBottom = below ? undefined : window.innerHeight - rect.top + pad + 10;
  const cardLeft = Math.max(12, Math.min(rect.left, window.innerWidth - cardW - 12));

  return createPortal(
    <div className="coach-root" role="dialog" aria-label="Guided tour">
      <div
        className="coach-spot"
        style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }}
      />
      <div ref={cardRef} className="coach-card" style={{ top: cardTop, bottom: cardBottom, left: cardLeft, width: cardW }}>
        <div className="coach-card-title">{step.title}</div>
        <p className="coach-card-body">{step.body}</p>
        <div className="coach-card-foot">
          <span className="coach-card-count">{idx + 1} / {steps.length}</span>
          <span className="coach-card-btns">
            <button className="coach-btn ghost" onClick={() => close(true)}>Skip</button>
            {resolve(idx - 1, -1) >= 0 && <button className="coach-btn ghost" onClick={() => goTo(idx - 1, -1)}>Back</button>}
            <button className="coach-btn primary" onClick={() => (isLast ? close(true) : goTo(idx + 1))}>{isLast ? 'Done' : 'Next'}</button>
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
