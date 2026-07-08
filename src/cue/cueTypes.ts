/** Shared cue protocol types — every message crossing the cue bus is typed here. */

import type { EventState } from '../eventData/types';

export type BackgroundMode =
  | 'transparent'
  | 'chroma-green'
  | 'chroma-magenta'
  | 'dev-dark'
  | 'dev-gradient';

export type PerformanceMode = 'quality' | 'performance';

export type OverlayState =
  | 'IDLE'
  | 'PRE_HIT'
  | 'WHIP_IN'
  | 'HERO_ROTATE'
  | 'STAT_REVEAL'
  | 'HOLD'
  | 'LAUNCH_OUT'
  | 'RESETTING';

/** Euler orientation offset in degrees — CAD exports use wildly different up-axes. */
export interface ModelOrientation {
  x: number;
  y: number;
  z: number;
}

export interface TeamData {
  id: string;
  teamName: string;
  schoolName: string;
  rocketName: string;
  targetAltitude: string;
  altitudeLabel: string;
  division: string;
  motorClass: string;
  launchWindow?: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  /** URL of a .glb/.gltf model. Empty/undefined → placeholder rocket. */
  modelUrl?: string;
  modelRotation?: ModelOrientation;
  /** Multiplier on top of auto-fit scale. 1 = auto-fit exactly. */
  modelScale?: number;
}

export interface TeamColors {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
}

export interface ModelSource {
  name: string;
  /** Either a URL... */
  url?: string;
  /** ...or base64-encoded .glb bytes (file uploads — survives both cue buses). */
  dataB64?: string;
  rotation?: ModelOrientation;
  scale?: number;
}

// ---------------------------------------------------------------------------
// Generic graphics-package protocol (registry-driven templates)
// ---------------------------------------------------------------------------

/** Layout modes a template may support; not all templates honour all of them. */
export type LayoutMode =
  | 'left'
  | 'right'
  | 'full'
  | 'compact'
  | 'lower-third'
  | 'bug'
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'banner';

/**
 * Fake-3D "drone overlay" transform. Tasteful, broadcast-designed — NOT real AR
 * tracking. Used by the Launch Lineup Board (spatial variant), pad cards, etc.
 */
export interface SpatialTransform {
  perspective: number; // px, lower = stronger
  rotateX: number; // deg (tilt)
  rotateY: number; // deg (rotation)
  scale: number;
  anchorX: number; // 0..1 screen anchor
  anchorY: number; // 0..1
  opacity: number; // 0..1
  gridIntensity: number; // 0..1
  shadow: number; // 0..1
  drift: boolean; // subtle idle parallax drift
}

export interface GraphicOptions {
  layout?: LayoutMode;
  spatial?: SpatialTransform;
  /** Optional, template-specific knobs (kept open for future templates). */
  [key: string]: unknown;
}

/**
 * The overlay's compositing layers. Each is an independent slot: a graphic can
 * be locked on its own layer while others cycle, and any single one can be
 * wiped discretely with ANIMATE_OUT { layer }. 'primary' is the default slot.
 * Shared by the controller (layer picker + per-graphic OUT) and the Companion
 * action catalog so both expose the same set.
 */
export const OVERLAY_LAYERS = [
  'primary',
  'lower',
  'side',
  'bug',
  'clock',
  'weather',
  'alert',
  'full',
] as const;
export type OverlayLayer = (typeof OVERLAY_LAYERS)[number];

/** A fully self-contained cue: the overlay needs nothing else to render it. */
export interface GraphicCue {
  templateId: string;
  variant?: string;
  /** Resolved payload — shape is defined by the template. */
  data?: unknown;
  options?: GraphicOptions;
  /**
   * Which overlay layer this occupies. Taking to a layer replaces only that
   * layer, so persistent graphics (clock, weather bug, lower third) can be
   * "locked" on screen while the 'primary' slot cycles. Default 'primary'.
   */
  layer?: string;
  /**
   * By default, taking a graphic auto-wipes any persistent bug it visually
   * overlaps (a bug with no overlap stays up). Set true to disable for this cue.
   */
  noAutoYield?: boolean;
}

/** A reference to event records to resolve (mirrors graphics GraphicBinding). */
export interface CueBinding {
  teamId?: string;
  rocketId?: string;
  padId?: string;
  flightId?: string;
  assignmentId?: string;
  division?: string;
  metric?: 'actual' | 'expected' | 'score';
  /** Expansion dimensions (scoring/awards/sessions/checkpoints). */
  categoryId?: string;
  awardId?: string;
  checkpointId?: string;
  sessionId?: string;
  overrides?: Record<string, unknown>;
}

export type CueCommand =
  // ---- generic graphics commands (all registered templates) ----
  | { type: 'PREVIEW_GRAPHIC'; payload: GraphicCue }
  | { type: 'TAKE_GRAPHIC'; payload: GraphicCue }
  // ---- resolve-then-cue (for stateless triggers like a hardware Stream Deck
  //      over HTTP): a state-holding client — the controller — resolves the
  //      binding against live event data and emits the concrete TAKE/PREVIEW ----
  | {
      type: 'RESOLVE_GRAPHIC';
      payload: {
        mode: 'take' | 'preview' | 'update';
        templateId: string;
        variant?: string;
        binding?: CueBinding;
        options?: GraphicOptions;
        layer?: string;
        noAutoYield?: boolean;
      };
    }
  | { type: 'UPDATE_LIVE_GRAPHIC'; payload: { data?: unknown; options?: GraphicOptions; layer?: string } }
  | { type: 'ANIMATE_OUT'; payload?: { layer?: string } }
  | { type: 'CLEAR_OVERLAY'; payload?: { layer?: string } }
  | { type: 'RESET_OVERLAY' }
  // ---- output / dev toggles ----
  | { type: 'SET_BACKGROUND_MODE'; payload: { mode: BackgroundMode } }
  | { type: 'SET_PERFORMANCE_MODE'; payload: { mode: PerformanceMode } }
  | { type: 'TOGGLE_SAFE_GUIDES'; payload: { visible: boolean } }
  // ---- legacy rocket-intro commands (kept working; mapped to the template) ----
  | { type: 'LOAD_TEAM'; payload: TeamData }
  | { type: 'SET_MODEL'; payload: ModelSource }
  | { type: 'SET_TEXT'; payload: Partial<TeamData> }
  | { type: 'SET_COLORS'; payload: TeamColors }
  | { type: 'PLAY_INTRO'; payload?: { teamId?: string } }
  | { type: 'HOLD' }
  | { type: 'PLAY_LAUNCH_OUT' }
  | { type: 'RESET' };

/** Serialisable template metadata announced for the Companion module's dropdowns. */
export interface CatalogEntry {
  id: string;
  displayName: string;
  category: string;
  thumbnail?: string;
  variants: { id: string; displayName: string }[];
  defaultVariant: string;
  layer: string;
  needs: { team: boolean; pad: boolean; flight: boolean; division: boolean; metric: boolean };
}

/** Event-state synchronisation (input ⇄ controller) + catalog announce.
 *  The overlay ignores these; the relay sniffs them to serve /api/state etc. */
export type StateSyncMessage =
  | { type: 'EVENT_STATE_SYNC'; payload: { state: EventState; origin: string; eventId: string } }
  | { type: 'EVENT_STATE_REQUEST'; payload: { origin: string; eventId: string } }
  | { type: 'CATALOG_ANNOUNCE'; payload: { catalog: CatalogEntry[] } };

/** Overlay → control telemetry. */
export type CueReport =
  | { type: 'STATE_REPORT'; payload: { state: OverlayState; teamId: string | null } }
  | {
      type: 'GRAPHIC_REPORT';
      payload: {
        layers: Array<{ layer: string; templateId: string; variant?: string; phase: 'in' | 'hold' | 'out' }>;
      };
    }
  | { type: 'PING' };

export type CueMessage = CueCommand | CueReport | StateSyncMessage;

export const CUE_CHANNEL_NAME = 'rocket-broadcast-cues';
