import type { EventState } from '../eventData/types';
import { getTemplate } from './registry/graphicRegistry';
import type { GraphicBinding, GraphicTemplate } from './registry/graphicTypes';
import type { GraphicCue, GraphicOptions } from '../cue/cueTypes';

/**
 * Bridge between event state and a renderable cue. The controller builds a
 * GraphicBinding from its dropdowns; this resolves it through the template
 * (falling back to sampleData so a preview always shows something). Check
 * missingData() before putting the result on air: sample teams, altitudes and
 * winners must never reach the stream.
 */
export function buildCue(
  templateId: string,
  variant: string | undefined,
  binding: GraphicBinding,
  options: GraphicOptions,
  state: EventState,
): GraphicCue {
  const tpl = getTemplate(templateId);
  if (!tpl) return { templateId, variant, data: undefined, options };
  let data: unknown = null;
  try {
    data = tpl.resolve ? tpl.resolve(binding, state) : null;
  } catch {
    data = null;
  }
  if (data == null) data = tpl.sampleData(state);
  return { templateId, variant: variant ?? tpl.defaultVariant, data, options };
}

/** What the operator still has to pick (or what the event lacks) before this graphic is real; null when ready. */
export function missingData(templateId: string, binding: GraphicBinding, state: EventState): string | null {
  const tpl = getTemplate(templateId);
  if (!tpl?.resolve) return null;
  try {
    if (tpl.resolve(binding, state) != null) return null;
  } catch {
    /* treated as missing */
  }
  const needs = bindingNeeds(tpl);
  if (needs.award) return 'No award has been created yet. Add one in Competition Management, Awards.';
  if (needs.team && !binding.teamId) return 'Pick a team first.';
  if (needs.pad && !binding.padId) return 'Pick a pad first.';
  if (needs.flight && !binding.flightId) return 'Pick a flight first.';
  if (tpl.category === 'comparison' || tpl.category === 'results') return 'There are no results to show yet. Enter achieved altitudes under Results.';
  if (binding.teamId && has3d(templateId)) return 'This team has no OpenRocket file on record.';
  return 'This team has no record of what this graphic shows.';
}

const has3d = (id: string) => /^(rocket-(launch|cutaway|exploded)|flight-)/.test(id);

export interface BindingNeeds {
  award: boolean;
  team: boolean;
  pad: boolean;
  flight: boolean;
  division: boolean;
  metric: boolean;
}

/** Heuristic: which event-state pickers the controller should show for a template. */
export function bindingNeeds(tpl: GraphicTemplate): BindingNeeds {
  const fields = [...tpl.requiredData, ...(tpl.optionalData ?? [])].map((f) => f.toLowerCase());
  const has = (k: string) => fields.some((f) => f.includes(k));
  const award = has('award');
  return {
    award,
    team: has('team') || has('rocket'),
    pad: has('pad'),
    flight: has('flight') || has('result'),
    division: has('division') || (tpl.category === 'comparison' && !has('team')),
    metric: tpl.category === 'comparison' && !has('team'),
  };
}
