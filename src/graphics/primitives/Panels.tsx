import type { CSSProperties, ReactNode } from 'react';

/**
 * Structural / decorative primitives shared by every template. All are pure
 * presentational DOM (styled in graphicsBase.css) — animation is layered on by
 * the template via [data-anim]/class hooks and the animationPrimitives.
 */

type AnimProp = { 'data-anim'?: string };

/** Layered angled glass panel — the base surface for most graphics. */
export function BroadcastPanel({
  children,
  className = '',
  cut = 'right',
  tone = 'dark',
  edge = true,
  scan = true,
  style,
  ...rest
}: {
  children?: ReactNode;
  className?: string;
  /** Which corner is chamfered. */
  cut?: 'right' | 'left' | 'both' | 'none';
  tone?: 'dark' | 'mid' | 'glass';
  edge?: boolean;
  scan?: boolean;
  style?: CSSProperties;
} & AnimProp) {
  return (
    <div
      className={`bg-panel bg-panel--${tone} bg-cut--${cut} ${className}`}
      style={style}
      {...rest}
    >
      {edge && <span className="bg-panel__edge" aria-hidden />}
      {scan && <span className="bg-panel__scan" aria-hidden />}
      <div className="bg-panel__body">{children}</div>
    </div>
  );
}

/** Team-colour beveled edge strip (used standalone over footage). */
export function GlowEdge({ side = 'left', className = '' }: { side?: 'left' | 'right' | 'top' | 'bottom'; className?: string }) {
  return <span className={`glow-edge glow-edge--${side} ${className}`} aria-hidden />;
}

/** Animated technical scanning line — sweeps during hold. */
export function ScanLine({ className = '', vertical = false }: { className?: string; vertical?: boolean }) {
  return <span className={`scan-line ${vertical ? 'scan-line--v' : ''} ${className}`} aria-hidden />;
}

/** Light sweep highlight (place inside an overflow:hidden element). */
export function LightSweep(props: AnimProp & { className?: string }) {
  return <span className={`light-sweep ${props.className ?? ''}`} data-anim={props['data-anim']} aria-hidden />;
}

/** Skewed accent chip used for kickers / labels. */
export function Kicker({ children, className = '', ...rest }: { children: ReactNode; className?: string } & AnimProp) {
  return (
    <span className={`kicker ${className}`} {...rest}>
      {children}
    </span>
  );
}

/** Diagonal wipe panel used for transitions/stingers. */
export function DiagonalWipe({ className = '', ...rest }: { className?: string } & AnimProp) {
  return <span className={`diagonal-wipe ${className}`} {...rest} aria-hidden />;
}

/** Faint HUD coordinate grid — adds technical depth behind panels. */
export function HudGrid({ className = '', intensity = 0.5 }: { className?: string; intensity?: number }) {
  return <div className={`hud-grid ${className}`} style={{ opacity: intensity }} aria-hidden />;
}
