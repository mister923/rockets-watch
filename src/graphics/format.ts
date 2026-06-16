/** Shared formatting helpers for graphics payloads. */

export function formatFeet(ft?: number): string {
  if (ft == null || !isFinite(ft)) return '—';
  return `${Math.round(ft).toLocaleString()} FT`;
}

/** Parse "30,000 FT" / "30000" → 30000. */
export function parseFeet(value?: string | number): number | undefined {
  if (value == null) return undefined;
  if (typeof value === 'number') return value;
  const n = Number(value.replace(/[^0-9.]/g, ''));
  return isFinite(n) && n > 0 ? n : undefined;
}

/** 0..1 fill for a value against a max scale. */
export function gaugeFill(valueFt?: number, maxFt = 40000): number {
  if (!valueFt) return 0;
  return Math.max(0, Math.min(1, valueFt / maxFt));
}

export function applyTeamVars(
  primary?: string,
  secondary?: string,
  accent?: string,
): React.CSSProperties {
  const v: Record<string, string> = {};
  if (primary) v['--team-primary'] = primary;
  if (secondary) v['--team-secondary'] = secondary;
  if (accent) {
    v['--team-accent'] = accent;
    v['--glow-color'] = accent;
  }
  return v as React.CSSProperties;
}
