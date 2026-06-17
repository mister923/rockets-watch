import { getTemplate } from './registry/graphicRegistry';

/**
 * Coarse screen-occupancy model for collision-aware layering. The 1920x1080
 * stage is a 3×3 zone grid; each graphic occupies a subset based on its
 * template / variant / layout. Used to auto-wipe a persistent bug (clock,
 * weather, on-deck…) only when an incoming graphic actually overlaps it — if
 * nothing overlaps, the bug stays.
 */

export type Zone = 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br';
const ALL: Zone[] = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];

const CORNER: Record<string, Zone[]> = {
  'bottom-right': ['br'],
  'bottom-left': ['bl'],
  'top-right': ['tr'],
  'top-left': ['tl'],
};

const column = (side?: string): Zone[] => (side === 'right' ? ['tr', 'mr', 'br'] : ['tl', 'ml', 'bl']);
const lowerBand = (side?: string): Zone[] => (side === 'right' ? ['bc', 'br'] : ['bl', 'bc']);

const LOWER_THIRD_IDS = new Set(['lower-third-team']);

/** Zones a live graphic occupies on the stage. */
export function zonesFor(templateId: string, variant: string, options: Record<string, unknown>): Zone[] {
  const layout = options.layout as string | undefined;

  if (layout && CORNER[layout]) return CORNER[layout];
  if (layout === 'banner') return ['bl', 'bc', 'br'];
  if (layout === 'lower-third') return ['bl', 'bc'];
  if (layout === 'left' || layout === 'right') {
    return LOWER_THIRD_IDS.has(templateId) ? lowerBand(layout) : column(layout);
  }

  const tpl = getTemplate(templateId);
  const cat = tpl?.category;

  if (templateId === 'time-bug') return ['br'];
  if (templateId === 'weather-bug') return ['bl'];
  // People lower-third can span the full bottom band (up to 3 slots).
  if (templateId === 'lower-third-people') return ['bl', 'bc', 'br'];
  if (templateId === 'event-status') {
    return variant === 'bug' ? ['tr'] : variant === 'lower-third' ? ['bl', 'bc'] : ['bl', 'bc', 'br'];
  }
  if (cat === 'bug') return ['br'];
  if (cat === 'lower-third') return lowerBand('left');
  if (templateId === 'weather-third' || cat === 'stats' || cat === 'profile') return column('left');

  // lineups, results boards, comparisons, leaderboards, explainers, hero, stingers → full frame
  return ALL;
}

/** Persistent edge/corner graphics that should yield when overlapped. */
export function isPersistentBug(templateId: string): boolean {
  if (['time-bug', 'weather-bug', 'on-deck-bug', 'recovery-status', 'event-status'].includes(templateId)) return true;
  const cat = getTemplate(templateId)?.category;
  return cat === 'bug' || cat === 'status';
}

/** Brief fly-over graphics that should NOT trigger an auto-wipe of others. */
export function isTransient(templateId: string): boolean {
  return getTemplate(templateId)?.category === 'stinger';
}

export function zonesOverlap(a: Zone[], b: Zone[]): boolean {
  return a.some((z) => b.includes(z));
}
