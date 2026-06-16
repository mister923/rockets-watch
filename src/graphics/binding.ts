import type { EventState } from '../eventData/types';
import { getTemplate } from './registry/graphicRegistry';
import type { GraphicBinding, GraphicTemplate } from './registry/graphicTypes';
import type { GraphicCue, GraphicOptions } from '../cue/cueTypes';

/**
 * Bridge between event state and a renderable cue. The controller builds a
 * GraphicBinding from its dropdowns; this resolves it through the template
 * (falling back to sampleData so a preview always shows something).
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

export interface BindingNeeds {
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
  return {
    team: has('team') || has('rocket'),
    pad: has('pad'),
    flight: has('flight') || has('result') || tpl.category === 'results',
    division: has('division') || tpl.category === 'comparison',
    metric: tpl.category === 'comparison' || tpl.category === 'results',
  };
}
