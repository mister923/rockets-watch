import gsap from 'gsap';

/**
 * Reusable motion vocabulary. Every template builds its intro/hold/outro from
 * these so the package feels like one cohesive, athletic, broadcast-grade
 * system instead of fifteen one-off animations.
 *
 * Each builder adds tweens to a timeline `tl` at position `at` and returns `tl`
 * for chaining. Targets are anything GSAP accepts (Element[], selector string
 * scoped by useGraphicTimeline's `q`, or a raw element).
 */

export type Tl = gsap.core.Timeline;
export type Targets = gsap.TweenTarget;

/** Shared easing language — confident, slightly overshooting, never mushy. */
export const EASE = {
  out: 'expo.out',
  power: 'power3.out',
  powerIn: 'power3.in',
  smooth: 'power2.inOut',
  punch: 'back.out(2.4)',
  softPunch: 'back.out(1.5)',
  slam: 'power4.out',
} as const;

const has = (t: Targets): boolean => {
  if (!t) return false;
  if (Array.isArray(t)) return t.length > 0;
  return true;
};

/** Diagonal slash that whips across and out — great for impact accents. */
export function slashIn(
  tl: Tl,
  targets: Targets,
  opts: { at?: number; from?: 'left' | 'right'; dur?: number } = {},
): Tl {
  if (!has(targets)) return tl;
  const { at = 0, from = 'left', dur = 0.5 } = opts;
  const start = from === 'left' ? -160 : 160;
  const end = from === 'left' ? 160 : -160;
  tl.fromTo(targets, { xPercent: start, opacity: 1 }, { xPercent: end, duration: dur, ease: EASE.smooth }, at);
  tl.set(targets, { opacity: 0 }, at + dur);
  return tl;
}

/** clip-path reveal. dir = direction the wipe travels. */
export function wipeIn(
  tl: Tl,
  targets: Targets,
  opts: { at?: number; dir?: 'left' | 'right' | 'up' | 'down'; dur?: number; stagger?: number } = {},
): Tl {
  if (!has(targets)) return tl;
  const { at = 0, dir = 'left', dur = 0.42, stagger = 0 } = opts;
  const fromClip = {
    left: 'inset(0 100% 0 0)',
    right: 'inset(0 0 0 100%)',
    up: 'inset(100% 0 0 0)',
    down: 'inset(0 0 100% 0)',
  }[dir];
  tl.fromTo(
    targets,
    { clipPath: fromClip, opacity: 1 },
    { clipPath: 'inset(0 0% 0 0)', duration: dur, ease: EASE.power, stagger },
    at,
  );
  return tl;
}

export function wipeOut(
  tl: Tl,
  targets: Targets,
  opts: { at?: number; dir?: 'left' | 'right' | 'up' | 'down'; dur?: number; stagger?: number } = {},
): Tl {
  if (!has(targets)) return tl;
  const { at = 0, dir = 'right', dur = 0.34, stagger = 0 } = opts;
  const toClip = {
    left: 'inset(0 100% 0 0)',
    right: 'inset(0 0 0 100%)',
    up: 'inset(100% 0 0 0)',
    down: 'inset(0 0 100% 0)',
  }[dir];
  tl.to(targets, { clipPath: toClip, duration: dur, ease: EASE.powerIn, stagger }, at);
  return tl;
}

/** Staggered rows sliding + fading in — the workhorse list reveal. */
export function rowCascadeIn(
  tl: Tl,
  targets: Targets,
  opts: { at?: number; stagger?: number; dur?: number; y?: number; x?: number } = {},
): Tl {
  if (!has(targets)) return tl;
  const { at = 0, stagger = 0.07, dur = 0.5, y = 28, x = 0 } = opts;
  tl.fromTo(
    targets,
    { y, x, opacity: 0 },
    { y: 0, x: 0, opacity: 1, duration: dur, ease: EASE.out, stagger },
    at,
  );
  return tl;
}

export function rowCascadeOut(
  tl: Tl,
  targets: Targets,
  opts: { at?: number; stagger?: number; dur?: number; x?: number } = {},
): Tl {
  if (!has(targets)) return tl;
  const { at = 0, stagger = 0.04, dur = 0.3, x = -60 } = opts;
  tl.to(targets, { x, opacity: 0, duration: dur, ease: EASE.powerIn, stagger }, at);
  return tl;
}

/** Scale-down-to-rest punch with a glow flash feel. */
export function statPunch(
  tl: Tl,
  targets: Targets,
  opts: { at?: number; dur?: number; scaleFrom?: number } = {},
): Tl {
  if (!has(targets)) return tl;
  const { at = 0, dur = 0.5, scaleFrom = 1.5 } = opts;
  tl.fromTo(
    targets,
    { scale: scaleFrom, opacity: 0 },
    { scale: 1, opacity: 1, duration: dur, ease: EASE.punch },
    at,
  );
  return tl;
}

/** Slide a `.sweep` highlight bar across text. */
export function lightSweep(tl: Tl, targets: Targets, opts: { at?: number; dur?: number } = {}): Tl {
  if (!has(targets)) return tl;
  const { at = 0, dur = 0.7 } = opts;
  tl.fromTo(
    targets,
    { xPercent: -160, opacity: 1 },
    { xPercent: 260, duration: dur, ease: EASE.smooth },
    at,
  );
  tl.set(targets, { opacity: 0 }, at + dur);
  return tl;
}

/** Panel building in from an edge with a skew settle. */
export function panelBuild(
  tl: Tl,
  targets: Targets,
  opts: { at?: number; dur?: number; from?: 'left' | 'right' | 'up' | 'down'; distance?: number } = {},
): Tl {
  if (!has(targets)) return tl;
  const { at = 0, dur = 0.55, from = 'left', distance = 120 } = opts;
  const fromVars =
    from === 'left'
      ? { xPercent: -distance, skewX: 8, opacity: 0 }
      : from === 'right'
        ? { xPercent: distance, skewX: -8, opacity: 0 }
        : from === 'up'
          ? { yPercent: -distance, opacity: 0 }
          : { yPercent: distance, opacity: 0 };
  tl.fromTo(
    targets,
    fromVars,
    { xPercent: 0, yPercent: 0, skewX: 0, opacity: 1, duration: dur, ease: EASE.out },
    at,
  );
  return tl;
}

export function panelCollapse(
  tl: Tl,
  targets: Targets,
  opts: { at?: number; dur?: number; to?: 'left' | 'right' | 'up' | 'down'; distance?: number } = {},
): Tl {
  if (!has(targets)) return tl;
  const { at = 0, dur = 0.4, to = 'left', distance = 130 } = opts;
  const toVars =
    to === 'left'
      ? { xPercent: -distance, skewX: -10, opacity: 0 }
      : to === 'right'
        ? { xPercent: distance, skewX: 10, opacity: 0 }
        : to === 'up'
          ? { yPercent: -distance, opacity: 0 }
          : { yPercent: distance, opacity: 0 };
  tl.to(targets, { ...toVars, duration: dur, ease: EASE.powerIn }, at);
  return tl;
}

/** Image reveal behind a moving mask + slight scale settle. */
export function imageReveal(
  tl: Tl,
  targets: Targets,
  opts: { at?: number; dur?: number; dir?: 'left' | 'right' | 'up' | 'down' } = {},
): Tl {
  if (!has(targets)) return tl;
  const { at = 0, dur = 0.6, dir = 'up' } = opts;
  const fromClip = {
    left: 'inset(0 100% 0 0)',
    right: 'inset(0 0 0 100%)',
    up: 'inset(100% 0 0 0)',
    down: 'inset(0 0 100% 0)',
  }[dir];
  tl.fromTo(
    targets,
    { clipPath: fromClip, scale: 1.16, opacity: 1 },
    { clipPath: 'inset(0 0% 0 0)', scale: 1, duration: dur, ease: EASE.out },
    at,
  );
  return tl;
}

/** Infinite status pulse — for READY/HOLD/LAUNCHED chips during hold. */
export function statusPulse(targets: Targets, opts: { scale?: number; dur?: number } = {}): Tl {
  const { scale = 1.06, dur = 0.85 } = opts;
  const tl = gsap.timeline({ repeat: -1, yoyo: true });
  if (has(targets)) {
    tl.fromTo(targets, { filter: 'brightness(1)' }, { scale, filter: 'brightness(1.35)', duration: dur, ease: 'sine.inOut' });
  }
  return tl;
}

/** Subtle ambient drift on a perspective frame — sells the spatial illusion. */
export function spatialDrift(target: HTMLElement | null, base: { rotateX: number; rotateY: number }): Tl {
  const tl = gsap.timeline({ repeat: -1, yoyo: true });
  if (target) {
    tl.to(target, {
      rotationY: base.rotateY + 3,
      rotationX: base.rotateX - 1.5,
      duration: 6,
      ease: 'sine.inOut',
    });
  }
  return tl;
}

/** Count a numeric value up into an element's text. */
export function altitudeCountUp(
  tl: Tl,
  el: Element | null,
  opts: { from?: number; to: number; at?: number; dur?: number; suffix?: string; prefix?: string },
): Tl {
  if (!el) return tl;
  const { from = 0, to, at = 0, dur = 1.1, suffix = '', prefix = '' } = opts;
  const proxy = { v: from };
  tl.to(
    proxy,
    {
      v: to,
      duration: dur,
      ease: EASE.out,
      onUpdate: () => {
        (el as HTMLElement).textContent = `${prefix}${Math.round(proxy.v).toLocaleString()}${suffix}`;
      },
    },
    at,
  );
  return tl;
}

/** Vertical "flap" flip used when a held graphic's value updates live. */
export function numberFlip(el: Element | null, newText: string): void {
  if (!el) return;
  const target = el as HTMLElement;
  if (target.textContent === newText) return;
  gsap
    .timeline()
    .to(target, { rotationX: -90, opacity: 0, duration: 0.16, ease: EASE.powerIn, transformOrigin: '50% 50% -20px' })
    .add(() => {
      target.textContent = newText;
    })
    .fromTo(
      target,
      { rotationX: 90, opacity: 0 },
      { rotationX: 0, opacity: 1, duration: 0.22, ease: EASE.softPunch },
    );
}

/** Quick full-frame impact flash (additive white). */
export function impactFlash(tl: Tl, targets: Targets, opts: { at?: number; peak?: number } = {}): Tl {
  if (!has(targets)) return tl;
  const { at = 0, peak = 0.5 } = opts;
  tl.fromTo(
    targets,
    { opacity: 0 },
    { opacity: peak, duration: 0.08, yoyo: true, repeat: 1, ease: 'power2.in' },
    at,
  );
  return tl;
}
