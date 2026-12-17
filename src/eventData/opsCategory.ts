/**
 * One answer to "what category is this team in?", used by every screen, the pad
 * routing and the importers. Pure: no store, no DOM, safe in the Worker.
 *
 * Why it exists: PR3 imports wrote the motor type ("Solid") into Team.category
 * while the real competition category sat in Team.division. Each screen then
 * guessed for itself, so the same team read 10K COTS in one column and "Not
 * Supplied" in the next.
 *
 * Launch operations split the COTS categories by motor, because hybrids follow
 * the prep-area route and solids the review tables. 10K COTS (s) and (h) remain
 * ONE competition category ('10k-cots'); only Team.motorSubtype differs.
 */
import { IREC2026_CATEGORIES } from '../scoring/irec2026';
import type { EventState, PadGroup, Rocket, Team } from './types';

export type MotorSubtype = 's' | 'h';

export interface OpsCategory {
  /** Stable key for pickers: a category id, plus ":s" / ":h" for the split ones. */
  key: string;
  /** Competition category id (scoring, awards). */
  category: string;
  motor?: MotorSubtype;
  label: string;
  /** Standard route. Unset = decided by the rocket itself (demonstrations). */
  group?: PadGroup;
}

/** The launch-day routes, named after the pads they end at. */
export const ROUTES: { group: PadGroup; label: string; steps: string }[] = [
  { group: 'solid', label: 'Solids', steps: 'review tables, FFSR complete, then pads A1 to D5 as a salvo' },
  { group: 'multistage', label: 'Two-stage', steps: 'prep area, on deck, then pads MS1 to MS4 one at a time' },
  { group: 'hybrid', label: 'Hybrids', steps: 'prep area, on deck, then pads H1 to H8 one at a time' },
];

/** The one order used by the NOT YET REPORTED list and by every category picker. */
export const OPS_CATEGORIES: OpsCategory[] = [
  { key: '10k-cots:s', category: '10k-cots', motor: 's', label: '10K COTS (s)', group: 'solid' },
  { key: '30k-cots:s', category: '30k-cots', motor: 's', label: '30K COTS (s)', group: 'solid' },
  { key: '10k-srad-solid', category: '10k-srad-solid', label: '10K SRAD - S', group: 'solid' },
  { key: '30k-srad-solid', category: '30k-srad-solid', label: '30K SRAD - S', group: 'solid' },
  { key: '30k-twostage', category: '30k-twostage', label: '30K 2-STAGE', group: 'multistage' },
  { key: '45k-twostage', category: '45k-twostage', label: '45K 2-STAGE', group: 'multistage' },
  { key: '10k-cots:h', category: '10k-cots', motor: 'h', label: '10K COTS (h)', group: 'hybrid' },
  { key: '30k-cots:h', category: '30k-cots', motor: 'h', label: '30K COTS (h)', group: 'hybrid' },
  { key: '10k-srad-hybrid', category: '10k-srad-hybrid', label: '10K SRAD - H', group: 'hybrid' },
  { key: '30k-srad-hybrid', category: '30k-srad-hybrid', label: '30K SRAD - H', group: 'hybrid' },
  { key: '5k-liquid', category: '5k-liquid', label: '5K LIQUIDS', group: 'hybrid' },
  { key: '10k-liquid', category: '10k-liquid', label: '10K LIQUIDS', group: 'hybrid' },
  { key: 'demo', category: 'demo', label: 'DEMO' },
];

const IDS = new Set(IREC2026_CATEGORIES.map((c) => c.id));
export const isCategoryId = (id?: string): id is string => !!id && IDS.has(id);

const isHybridMotor = (rocket?: Rocket): boolean =>
  /hybrid|liquid/i.test(rocket?.propulsionType ?? rocket?.motorType ?? '');
const isStaged = (rocket?: Rocket): boolean =>
  /[2-9]\s*[- ]?stage/i.test(rocket?.staging ?? '') || (rocket?.ork?.rocket?.stageCount ?? 1) > 1;

/** Competition category from the wording PR3 uses, e.g. "10K SRAD Solids" or "45K 2-Stage". */
export function categoryFromText(text?: string): string | undefined {
  const t = (text ?? '').trim();
  if (!t) return undefined;
  if (isCategoryId(t.toLowerCase())) return t.toLowerCase();
  const alt = /\b(5|10|30|45)\s*(?:K|,?000)/i.exec(t)?.[1];
  if (/demo/i.test(t)) return 'demo';
  if (!alt) return undefined;
  const id = /2\s*-?\s*stage|two\s*-?\s*stage/i.test(t) ? `${alt}k-twostage`
    : /cots/i.test(t) ? `${alt}k-cots`
      : /srad/i.test(t) ? `${alt}k-srad-${/hybrid|\bH\b/i.test(t) ? 'hybrid' : 'solid'}`
        : /liquid/i.test(t) ? `${alt}k-liquid` : '';
  return isCategoryId(id) ? id : undefined;
}

/** Last resort for a team with no category on file anywhere. */
export function guessCategory(rocket?: Rocket): string | undefined {
  if (!rocket) return undefined;
  const ft = rocket.expectedAltitudeFt ?? 0;
  if (isStaged(rocket)) return ft > 35000 ? '45k-twostage' : '30k-twostage';
  const high = ft >= 20000;
  if (!(rocket.cotsOrSrad ?? '').toLowerCase().includes('srad')) return high ? '30k-cots' : '10k-cots';
  if (isHybridMotor(rocket)) return high ? '30k-srad-hybrid' : '10k-srad-hybrid';
  return high ? '30k-srad-solid' : '10k-srad-solid';
}

type CategoryTeam = Pick<Team, 'category' | 'division' | 'motorSubtype'>;

/** The team's competition category: what was set, else PR3's, else a guess from the rocket. */
export function teamCategory(team?: CategoryTeam, rocket?: Rocket): string | undefined {
  if (isCategoryId(team?.category)) return team.category;
  return categoryFromText(team?.division) ?? guessCategory(rocket);
}

/** The operational category, with COTS split by motor. A manual choice beats PR3. */
export function teamOpsCategory(team?: CategoryTeam, rocket?: Rocket): OpsCategory | undefined {
  const category = teamCategory(team, rocket);
  const options = OPS_CATEGORIES.filter((c) => c.category === category);
  if (options.length < 2) return options[0];
  const motor = team?.motorSubtype ?? (isHybridMotor(rocket) ? 'h' : 's');
  return options.find((c) => c.motor === motor);
}

/** Anything carrying the event's pipeline, where an administrator's route choices are kept. */
export type RouteSettings = Pick<EventState, 'opsPipelines'>;

/** A type's route: the event's own choice, else the standard one. */
export function routeForType(s: RouteSettings, type: OpsCategory): PadGroup | undefined {
  const chosen = s.opsPipelines?.[0]?.routes?.[type.key];
  return ROUTES.some((r) => r.group === chosen) ? chosen : type.group;
}

/** Which route and pads a team uses at this event. */
export function padGroupForTeam(s: RouteSettings, team?: CategoryTeam, rocket?: Rocket): PadGroup {
  const type = teamOpsCategory(team, rocket);
  return (type && routeForType(s, type)) ?? (isStaged(rocket) ? 'multistage' : isHybridMotor(rocket) ? 'hybrid' : 'solid');
}

/** Does the rocket have a booster to recover? A fact about the rocket, whatever route it takes. */
export function isTwoStage(team?: CategoryTeam, rocket?: Rocket): boolean {
  return !!teamCategory(team, rocket)?.endsWith('twostage') || isStaged(rocket);
}
