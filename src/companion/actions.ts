import type { BackgroundMode, CueMessage } from '../cue/cueTypes';
import { OVERLAY_LAYERS } from '../cue/cueTypes';
import type { EventState } from '../eventData/types';
import type { GraphicBinding } from '../graphics/registry/graphicTypes';
import { getAllTemplates } from '../graphics/registry/graphicRegistry';
import { buildCue, missingData } from '../graphics/binding';

/**
 * Companion / Stream Deck action model.
 *
 * Two trigger paths, both ending in a TAKE/PREVIEW on the overlay:
 *  - LIVE (virtual deck button click in the browser, which has event state):
 *    resolve immediately and send a concrete TAKE_GRAPHIC — see liveMessage().
 *  - HTTP (a real Stream Deck via Bitfocus Companion's HTTP module): the button
 *    hits /api/cue with an encoded RESOLVE_GRAPHIC; the controller resolves it
 *    against current event state at trigger time — see httpMessage(). This keeps
 *    hardware buttons LIVE-accurate even as the queue/pads change.
 */

export type ActionGroup = 'graphic' | 'control' | 'output';

export interface CompanionAction {
  id: string;
  label: string;
  group: ActionGroup;
  color: string;
  // graphic-take actions:
  templateId?: string;
  variant?: string;
  binding?: GraphicBinding;
  mode?: 'take' | 'preview';
  // direct-cue actions:
  directCue?: CueMessage;
}

const GROUP_COLORS: Record<ActionGroup, string> = {
  graphic: '#2f6fd0',
  control: '#1f9d55',
  output: '#7a4dd0',
};

/** Stream Deck XL is 32 keys (8 columns × 4 rows). */
export const STREAMDECK_XL = { cols: 8, rows: 4, keys: 32 } as const;

/** Fixed control + output cues — always available regardless of templates. */
export function controlActions(): CompanionAction[] {
  const bg = (mode: BackgroundMode, label: string): CompanionAction => ({
    id: `bg-${mode}`,
    label,
    group: 'output',
    color: GROUP_COLORS.output,
    directCue: { type: 'SET_BACKGROUND_MODE', payload: { mode } },
  });
  // One discrete OUT per overlay layer so any single live graphic can be wiped
  // without touching the others. 'primary' keeps the legacy 'animate-out' id so
  // existing saved decks / the default layout still resolve it.
  const out = (layer: (typeof OVERLAY_LAYERS)[number]): CompanionAction => ({
    id: layer === 'primary' ? 'animate-out' : `out-${layer}`,
    label: `OUT: ${layer.toUpperCase()}`,
    group: 'control',
    color: '#e8742c',
    directCue: { type: 'ANIMATE_OUT', payload: { layer } },
  });
  return [
    ...OVERLAY_LAYERS.map(out),
    { id: 'clear', label: 'CLEAR', group: 'control', color: '#4a5468', directCue: { type: 'CLEAR_OVERLAY' } },
    { id: 'reset', label: 'RESET', group: 'control', color: '#36506e', directCue: { type: 'RESET_OVERLAY' } },
    { id: 'rocket-intro', label: 'ROCKET INTRO', group: 'control', color: '#1f9d55', directCue: { type: 'PLAY_INTRO' } },
    { id: 'rocket-hold', label: 'HOLD', group: 'control', color: '#2f6fd0', directCue: { type: 'HOLD' } },
    { id: 'rocket-launch', label: 'LAUNCH OUT', group: 'control', color: '#b34a12', directCue: { type: 'PLAY_LAUNCH_OUT' } },
    bg('transparent', 'BG: CLEAN'),
    bg('chroma-green', 'BG: GREEN'),
    { id: 'guides-on', label: 'GUIDES ON', group: 'output', color: GROUP_COLORS.output, directCue: { type: 'TOGGLE_SAFE_GUIDES', payload: { visible: true } } },
    { id: 'guides-off', label: 'GUIDES OFF', group: 'output', color: GROUP_COLORS.output, directCue: { type: 'TOGGLE_SAFE_GUIDES', payload: { visible: false } } },
  ];
}

/** One take-action per registered template's default variant. */
export function templateActions(): CompanionAction[] {
  return getAllTemplates().map((t) => ({
    id: `take-${t.id}`,
    label: `${t.thumbnail ?? '▣'} ${t.displayName}`,
    group: 'graphic',
    color: GROUP_COLORS.graphic,
    templateId: t.id,
    variant: t.defaultVariant,
    mode: 'take',
    binding: {},
  }));
}

export function defaultActionCatalog(): CompanionAction[] {
  return [...controlActions(), ...templateActions()];
}

/** What a virtual-deck click sends right now (resolved against live state). */
export function liveMessage(action: CompanionAction, state: EventState): CueMessage {
  if (action.directCue) return action.directCue;
  if (!action.templateId) return { type: 'PING' };
  // Needs a team, pad or flight: hand it to /controller, which knows the current selection.
  if (missingData(action.templateId, action.binding ?? {}, state)) return httpMessage(action);
  const cue = buildCue(action.templateId, action.variant, action.binding ?? {}, {}, state);
  return action.mode === 'preview'
    ? { type: 'PREVIEW_GRAPHIC', payload: cue }
    : { type: 'TAKE_GRAPHIC', payload: cue };
}

/** What an exported HTTP URL encodes (resolved later by the controller). */
export function httpMessage(action: CompanionAction): CueMessage {
  if (action.directCue) return action.directCue;
  if (!action.templateId) return { type: 'PING' };
  return {
    type: 'RESOLVE_GRAPHIC',
    payload: {
      mode: action.mode ?? 'take',
      templateId: action.templateId,
      variant: action.variant,
      binding: action.binding ?? {},
    },
  };
}

/** Build the /api/cue trigger URL Companion's HTTP module should call. */
export function cueUrl(origin: string, msg: CueMessage, key: string | null): string {
  return `${origin}/api/cue?key=${key ?? 'YOUR_KEY'}&cue=${encodeURIComponent(JSON.stringify(msg))}`;
}

export interface DeckButton {
  key: number; // 0..31
  actionId: string;
}

/**
 * Export a Bitfocus Companion-importable page descriptor (a documented JSON
 * shape) plus a flat URL list. Companion's exact import schema is versioned, so
 * we emit a clean, self-describing mapping the operator can wire via the HTTP
 * Request action — every button's full trigger URL is included.
 */
export function companionExport(
  origin: string,
  buttons: DeckButton[],
  catalog: CompanionAction[],
  buttonKey: string | null,
): string {
  const byId = new Map(catalog.map((a) => [a.id, a]));
  const pages = buttons
    .filter((b) => byId.has(b.actionId))
    .map((b) => {
      const a = byId.get(b.actionId)!;
      return {
        key: b.key,
        row: Math.floor(b.key / STREAMDECK_XL.cols),
        column: b.key % STREAMDECK_XL.cols,
        text: a.label,
        color: a.color,
        action: 'HTTP GET',
        url: cueUrl(origin, httpMessage(a), buttonKey),
      };
    });
  return JSON.stringify(
    {
      type: 'rocket-broadcast/streamdeck-xl',
      version: 1,
      device: 'Stream Deck XL (8×4)',
      relayOrigin: origin,
      note: 'In Bitfocus Companion add a "Generic HTTP" connection, then for each key create a key-down → HTTP GET action using the matching url below.',
      buttons: pages,
    },
    null,
    2,
  );
}
