/**
 * Scoring scheme registry.
 *
 * A new competition adds one file (its ScoringScheme) and one line here.
 * The rest of the app resolves schemes only through getScheme(id).
 */

import type { ScoringScheme } from './types';
import { irec2026Scheme, SCHEME_ID as IREC2026 } from './irec2026';

export * from './types';
export { computeIrec2026, irec2026Scheme, IREC2026_CATEGORIES, IREC2026_PENALTY_CATALOG } from './irec2026';

export const SCHEMES: Record<string, ScoringScheme> = {
  [IREC2026]: irec2026Scheme,
};

export function getScheme(id: string): ScoringScheme | undefined {
  return SCHEMES[id];
}

export const DEFAULT_SCHEME_ID = IREC2026;
