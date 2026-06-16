import type { GraphicCategory, GraphicTemplate } from './graphicTypes';

/**
 * Central template registry. Templates self-register on import (see
 * templates/index.ts). The controller, overlay host and dev-preview all read
 * from here, so adding a graphic to the whole package is one register() call.
 */

const registry = new Map<string, GraphicTemplate<any>>();
const order: string[] = [];

export function registerTemplate<D>(template: GraphicTemplate<D>): GraphicTemplate<D> {
  if (registry.has(template.id)) {
    // hot-reload friendly: replace rather than throw
    registry.set(template.id, template as GraphicTemplate<any>);
    return template;
  }
  registry.set(template.id, template as GraphicTemplate<any>);
  order.push(template.id);
  return template;
}

export function getTemplate(id: string): GraphicTemplate<any> | undefined {
  return registry.get(id);
}

export function getAllTemplates(): GraphicTemplate<any>[] {
  return order.map((id) => registry.get(id)!).filter(Boolean);
}

export function getTemplatesByCategory(): Record<GraphicCategory, GraphicTemplate<any>[]> {
  const out = {} as Record<GraphicCategory, GraphicTemplate<any>[]>;
  for (const t of getAllTemplates()) {
    (out[t.category] ??= []).push(t);
  }
  return out;
}

export const CATEGORY_LABELS: Record<GraphicCategory, string> = {
  hero: 'Hero / Intro',
  lineup: 'Lineup',
  'lower-third': 'Lower Thirds',
  stats: 'Stat Cards',
  bug: 'Bugs',
  results: 'Results',
  pad: 'Pad',
  profile: 'Profiles',
  stinger: 'Stingers',
  comparison: 'Comparison',
  status: 'Status / Range',
  explainer: 'Explainers',
};
