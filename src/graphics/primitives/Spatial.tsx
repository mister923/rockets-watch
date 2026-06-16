import type { CSSProperties, ReactNode } from 'react';
import { DEFAULT_SPATIAL } from '../registry/graphicTypes';
import type { SpatialTransform } from '../../cue/cueTypes';

/**
 * Fake-3D "drone overlay" frame. NOT AR tracking — a tasteful, obviously
 * broadcast-designed spatial illusion: CSS perspective + rotateX/Y, a receding
 * coordinate grid plane, a projected ground shadow, opacity falloff and subtle
 * idle drift. Used by the Launch Lineup Board (spatial variant) and pad cards.
 *
 * All knobs come from a SpatialTransform so the controller can live-tune
 * perspective / tilt / rotation / anchor / scale / grid / shadow / opacity.
 */
export function PerspectiveFrame({
  spatial = DEFAULT_SPATIAL,
  children,
  className = '',
  showGrid = true,
  showShadow = true,
}: {
  spatial?: Partial<SpatialTransform>;
  children: ReactNode;
  className?: string;
  showGrid?: boolean;
  showShadow?: boolean;
}) {
  const s = { ...DEFAULT_SPATIAL, ...spatial };

  const outerStyle: CSSProperties = {
    perspective: `${s.perspective}px`,
    perspectiveOrigin: `${s.anchorX * 100}% ${s.anchorY * 100}%`,
    opacity: s.opacity,
  };

  const planeStyle = {
    transform: `rotateX(${s.rotateX}deg) rotateY(${s.rotateY}deg) scale(${s.scale})`,
    transformOrigin: `${s.anchorX * 100}% ${s.anchorY * 100}%`,
  } as CSSProperties;

  return (
    <div className={`perspective-frame ${className}`} style={outerStyle} data-spatial>
      <div className={`perspective-frame__plane ${s.drift ? 'is-drifting' : ''}`} style={planeStyle}>
        {showGrid && s.gridIntensity > 0 && (
          <div
            className="perspective-frame__grid"
            style={{ opacity: s.gridIntensity }}
            aria-hidden
          />
        )}
        <div className="perspective-frame__content">{children}</div>
        {showShadow && s.shadow > 0 && (
          <div className="perspective-frame__shadow" style={{ opacity: s.shadow }} aria-hidden />
        )}
      </div>
    </div>
  );
}
