import { compass } from './useWeather';
import './windCompass.css';

/**
 * Wind compass dial — a rotating needle pointing FROM the wind's source bearing,
 * with cardinal ticks and a speed readout in the hub. Pure SVG; the needle
 * rotates via an inline transform with a CSS transition so live updates ease.
 */
export function WindCompass({
  dirDeg,
  speed,
  unit = 'MPH',
  size = 220,
  className = '',
}: {
  dirDeg?: number;
  speed?: number | string;
  unit?: string;
  size?: number;
  className?: string;
}) {
  const variable = dirDeg == null;
  return (
    <div className={`wind-compass ${className}`} style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" width={size} height={size}>
        <circle cx="50" cy="50" r="46" className="wc__ring" />
        <circle cx="50" cy="50" r="36" className="wc__ring wc__ring--inner" />
        {Array.from({ length: 36 }, (_, i) => {
          const major = i % 9 === 0;
          const a = (i * 10 * Math.PI) / 180;
          const r1 = major ? 40 : 43;
          const x1 = 50 + Math.sin(a) * r1;
          const y1 = 50 - Math.cos(a) * r1;
          const x2 = 50 + Math.sin(a) * 46;
          const y2 = 50 - Math.cos(a) * 46;
          return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} className={major ? 'wc__tick wc__tick--major' : 'wc__tick'} />;
        })}
        {/* needle (rotates to the source bearing) */}
        <g className="wc__needle" style={{ transform: `rotate(${dirDeg ?? 0}deg)`, transformOrigin: '50px 50px' }}>
          <polygon points="50,12 45,52 55,52" className="wc__needle-from" />
          <polygon points="50,88 45,52 55,52" className="wc__needle-to" />
        </g>
        <circle cx="50" cy="50" r="15" className="wc__hub" />
      </svg>
      <div className="wc__labels" aria-hidden>
        <span className="wc__n">N</span>
        <span className="wc__e">E</span>
        <span className="wc__s">S</span>
        <span className="wc__w">W</span>
      </div>
      <div className="wc__readout">
        <span className="wc__speed">{speed ?? '--'}</span>
        <span className="wc__unit">{unit}</span>
        <span className="wc__dir">{variable ? 'VRB' : compass(dirDeg)}</span>
      </div>
    </div>
  );
}
