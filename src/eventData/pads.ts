import type { LaunchPad, PadGroup } from './types';

/**
 * The competition's physical pad layout:
 *   Solids     — Bank A/B/C/D, 6 pads each in a grid  → A1..A6 … D1..D6  (24)
 *   Hybrids    — A1-A4, B1-B4                          → HA1..HB4         (8)
 *   Multi-stage — 3 pads                               → MS1..MS3         (3)
 *
 * Labels are unique across groups (hybrids prefixed H, multi-stage MS) so the
 * voice parser, lineup graphics and pad cards never collide. All pads start open.
 */
export function standardPads(): LaunchPad[] {
  const pads: LaunchPad[] = [];
  const mk = (id: string, label: string, displayName: string, group: PadGroup, bank: string | undefined, padNumber: number): LaunchPad => ({
    id,
    label,
    displayName,
    status: 'open',
    group,
    bank,
    padNumber,
  });

  for (const bank of ['A', 'B', 'C', 'D']) {
    for (let n = 1; n <= 6; n++) pads.push(mk(`pad-${bank}${n}`, `${bank}${n}`, `Bank ${bank} · Pad ${n}`, 'solid', bank, n));
  }
  for (const bank of ['A', 'B']) {
    for (let n = 1; n <= 4; n++) pads.push(mk(`pad-H${bank}${n}`, `H${bank}${n}`, `Hybrid ${bank}${n}`, 'hybrid', bank, n));
  }
  for (let n = 1; n <= 3; n++) pads.push(mk(`pad-MS${n}`, `MS${n}`, `Multi-Stage ${n}`, 'multistage', undefined, n));
  return pads;
}

/** Group pads for grid display: { group → bank → pads }. */
export function padsByGroup(pads: LaunchPad[]): Record<PadGroup, Record<string, LaunchPad[]>> {
  const out: Record<PadGroup, Record<string, LaunchPad[]>> = { solid: {}, hybrid: {}, multistage: {} };
  for (const p of pads) {
    const bank = p.bank ?? '—';
    (out[p.group] ??= {})[bank] ??= [];
    out[p.group][bank].push(p);
  }
  return out;
}
