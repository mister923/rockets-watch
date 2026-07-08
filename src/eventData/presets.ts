/**
 * Event presets — a reusable bundle of the config a fresh competition needs
 * (checkpoint schedule, rubrics, fee schedule, launch-ops pipeline). IREC 2026
 * ships as the built-in default. A preset is a CODE registry (not a DB table):
 * the four factory functions already exist and parameterize on eventId, so a
 * preset just names them and `applyToEvent` writes the built rows per-row.
 *
 * NB "preset" ≠ the broadcast-graphics "template" system — different subsystem.
 */
import { getEventStore } from './EventStore';
import { standardFees, standardCheckpoints, standardOpsPipeline } from './seeds';
import { irec2026Scheme } from '../scoring';
import { postEntity } from './services';
import type { Checkpoint } from './checkpointTypes';
import type { OpsPipeline } from './opsTypes';
import type { Fee, Rubric } from './types';

export interface PresetContent {
  checkpoints: Checkpoint[];
  rubrics: Rubric[];
  fees: Fee[];
  opsPipelines: OpsPipeline[];
}

export interface EventPreset {
  id: string;
  name: string;
  description: string;
  schemeId: string;
  build(eventId: string): PresetContent;
}

export const irecPreset: EventPreset = {
  id: 'irec-2026',
  name: 'IREC 2026 (ESRA / Spaceport America Cup)',
  description:
    'Entry + 3 progress reports, Project Technical Report, admin documents (school letter, insurance, ITAR), the Appendix-B rubrics, the standard fee schedule, and the 7-step launch-ops pipeline.',
  schemeId: 'irec2026',
  build(eventId: string): PresetContent {
    return {
      checkpoints: standardCheckpoints(eventId),
      rubrics: irec2026Scheme.defaultRubrics(eventId),
      fees: standardFees(eventId),
      opsPipelines: [standardOpsPipeline(eventId)],
    };
  },
};

export const PRESETS: Record<string, EventPreset> = {
  [irecPreset.id]: irecPreset,
};

export const DEFAULT_PRESET_ID = irecPreset.id;

export function getPreset(id: string | null | undefined): EventPreset | undefined {
  return id ? PRESETS[id] : undefined;
}

export function listPresets(): EventPreset[] {
  return Object.values(PRESETS);
}

const store = () => getEventStore();

/** Entity keys a preset writes, paired with the EventState array they live in. */
const PRESET_ENTITIES: { entity: string; key: keyof PresetContent; stateKey: 'checkpoints' | 'rubrics' | 'fees' | 'opsPipelines' }[] = [
  { entity: 'checkpoints', key: 'checkpoints', stateKey: 'checkpoints' },
  { entity: 'rubrics', key: 'rubrics', stateKey: 'rubrics' },
  { entity: 'fees', key: 'fees', stateKey: 'fees' },
  { entity: 'opsPipelines', key: 'opsPipelines', stateKey: 'opsPipelines' },
];

function apiBase(): string {
  try {
    const p = new URLSearchParams(window.location.search).get('api');
    return p && p.startsWith('http') ? p.replace(/\/$/, '') : '';
  } catch {
    return '';
  }
}

async function countFor(eventId: string, entity: string, activeEventId: string): Promise<number> {
  if (eventId === activeEventId) {
    const s = store().get() as unknown as Record<string, unknown[]>;
    return (s[entity] as unknown[] | undefined)?.length ?? 0;
  }
  try {
    const res = await fetch(`${apiBase()}/api/db/${entity}?event=${encodeURIComponent(eventId)}`);
    if (!res.ok) return 0;
    const data = (await res.json()) as unknown;
    return Array.isArray(data) ? data.length : 0;
  } catch {
    return 0;
  }
}

export interface ApplyPresetResult {
  applied: Record<string, number>;
  skipped: string[];
}

export const PresetService = {
  /**
   * Write a preset's rows into an event. Non-destructive: writes per-row via
   * POST /api/db/<entity> (each row carries its eventId), so it NEVER uses the
   * destructive whole-state PUT and works on non-active events too.
   * `fill-empty` (default) skips any entity type the target already has, so a
   * live event is never clobbered; `replace` writes regardless.
   */
  async applyToEvent(eventId: string, preset: EventPreset, mode: 'fill-empty' | 'replace' = 'fill-empty'): Promise<ApplyPresetResult> {
    const content = preset.build(eventId);
    const activeEventId = store().get().eventId;
    const applied: Record<string, number> = {};
    const skipped: string[] = [];

    for (const { entity, key, stateKey } of PRESET_ENTITIES) {
      const rows = content[key] as Array<{ id?: string; eventId?: string }>;
      if (mode === 'fill-empty' && (await countFor(eventId, entity, activeEventId)) > 0) {
        skipped.push(entity);
        continue;
      }
      for (const row of rows) {
        // eslint-disable-next-line no-await-in-loop
        await postEntity(entity, { ...row, eventId });
      }
      applied[entity] = rows.length;
      // If we're editing the currently-open event, mirror into the store so the
      // console reflects it immediately — WITHOUT triggering the destructive PUT.
      if (eventId === activeEventId) {
        store().update((s) => {
          (s as unknown as Record<string, unknown[]>)[stateKey] = rows as unknown[];
        }, { persistServer: false });
      }
    }
    return { applied, skipped };
  },
};
