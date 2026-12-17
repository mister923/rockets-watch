import type { LaunchPad, PadGroup } from './types';

/**
 * The competition's physical pad layout:
 *   Solids     : banks A-D, 5 pads each  -> A1..A5 ... D1..D5  (20)
 *   Hybrids    : H1..H8                                         (8)
 *   Two-stage  : MS1..MS4                                       (4)
 *
 * Labels are unique across groups so the voice parser, lineup graphics and pad
 * cards never collide. All pads start open.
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
    for (let n = 1; n <= 5; n++) pads.push(mk(`pad-${bank}${n}`, `${bank}${n}`, `Bank ${bank} · Pad ${n}`, 'solid', bank, n));
  }
  for (let n = 1; n <= 8; n++) pads.push(mk(`pad-H${n}`, `H${n}`, `Hybrid Pad ${n}`, 'hybrid', undefined, n));
  for (let n = 1; n <= 4; n++) pads.push(mk(`pad-MS${n}`, `MS${n}`, `Two-Stage ${n}`, 'multistage', undefined, n));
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
