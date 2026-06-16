import type { ReactNode } from 'react';
import { statusStyle, TONE_COLOR, type StatusTone } from './statusStyles';

/** A labelled data row — the building block of every stat card. */
export function StatRow({
  label,
  value,
  emphasis = false,
  className = '',
  ...rest
}: {
  label: string;
  value?: ReactNode;
  emphasis?: boolean;
  className?: string;
} & { 'data-anim'?: string }) {
  return (
    <div className={`stat-row ${emphasis ? 'stat-row--emphasis' : ''} ${className}`} {...rest}>
      <span className="stat-row__label">{label}</span>
      <span className="stat-row__value">{value ?? <span className="stat-row__tbd">TBD</span>}</span>
    </div>
  );
}

/** Compact pill for a single key/value or tag. */
export function StatChip({
  label,
  value,
  tone,
  className = '',
  ...rest
}: {
  label?: string;
  value: ReactNode;
  tone?: StatusTone;
  className?: string;
} & { 'data-anim'?: string }) {
  const style = tone ? ({ ['--chip-tone' as string]: TONE_COLOR[tone] } as React.CSSProperties) : undefined;
  return (
    <span className={`stat-chip ${tone ? 'stat-chip--toned' : ''} ${className}`} style={style} {...rest}>
      {label && <span className="stat-chip__label">{label}</span>}
      <span className="stat-chip__value">{value}</span>
    </span>
  );
}

/** Glowing status badge driven by the shared status map. */
export function StatusBadge({
  status,
  pulse = false,
  className = '',
  ...rest
}: {
  status?: string;
  pulse?: boolean;
  className?: string;
} & { 'data-anim'?: string }) {
  const s = statusStyle(status);
  const style = { ['--badge-tone' as string]: TONE_COLOR[s.tone] } as React.CSSProperties;
  return (
    <span
      className={`status-badge status-badge--${s.tone} ${pulse ? 'status-badge--pulse' : ''} ${className}`}
      style={style}
      {...rest}
    >
      <span className="status-badge__dot" aria-hidden />
      {s.label}
    </span>
  );
}

/**
 * Vertical altitude gauge with a fill that animates up to the target. The
 * AnimationController/template animates the `--fill` CSS var; pass `fill` 0..1
 * for the rest state.
 */
export function AltitudeGauge({
  fill = 0,
  ticks = 6,
  value,
  label = 'TARGET',
  className = '',
  markerLabel,
  markerFill,
  ...rest
}: {
  fill?: number;
  ticks?: number;
  value?: ReactNode;
  label?: string;
  className?: string;
  /** Optional secondary marker (e.g. record / leader line). */
  markerLabel?: string;
  markerFill?: number;
} & { 'data-anim'?: string }) {
  const style = { ['--fill' as string]: String(fill) } as React.CSSProperties;
  return (
    <div className={`alt-gauge ${className}`} style={style} {...rest}>
      <div className="alt-gauge__track">
        <div className="alt-gauge__fill" data-anim="gauge-fill" />
        {markerFill != null && (
          <div className="alt-gauge__marker" style={{ bottom: `${markerFill * 100}%` }}>
            <span>{markerLabel}</span>
          </div>
        )}
        <div className="alt-gauge__ticks" aria-hidden>
          {Array.from({ length: ticks }, (_, i) => (
            <span key={i} />
          ))}
        </div>
      </div>
      <div className="alt-gauge__readout">
        <span className="alt-gauge__value" data-anim="gauge-value">
          {value}
        </span>
        <span className="alt-gauge__label">{label}</span>
      </div>
    </div>
  );
}
