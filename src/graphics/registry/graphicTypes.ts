import type { ComponentType } from 'react';
import type { EventState } from '../../eventData/types';
import type { GraphicOptions, LayoutMode, SpatialTransform } from '../../cue/cueTypes';

export type { GraphicOptions, LayoutMode, SpatialTransform };

/**
 * Graphics template system. Every overlay graphic is a registered template:
 * metadata + a render component + a sampleData/resolve pair that turns the
 * operator's event-state selection into a self-contained payload.
 *
 * The host (OverlayStage) renders exactly ONE live template at a time and walks
 * it through the lifecycle phases below. Templates never read the event store —
 * they render the `data` payload they're given, which is what keeps event data,
 * graphics control and render state separate (and the overlay OBS-clean).
 */

export type GraphicCategory =
  | 'hero'
  | 'lineup'
  | 'lower-third'
  | 'stats'
  | 'bug'
  | 'results'
  | 'pad'
  | 'profile'
  | 'stinger'
  | 'comparison'
  | 'status'
  | 'explainer';

/** Lifecycle phase the host drives a mounted template through. */
export type GraphicPhase = 'preview' | 'in' | 'hold' | 'out';

export interface GraphicVariant {
  id: string;
  displayName: string;
  description?: string;
}

/**
 * Operator's selection of WHICH event records feed a template. The controller
 * builds this from dropdowns; the template's `resolve` turns it into a payload.
 */
export interface GraphicBinding {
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
  /** Free-form overrides the operator typed in (merged over resolved data). */
  overrides?: Record<string, unknown>;
}

export interface TemplateRenderProps<D = unknown> {
  data: D;
  variant: string;
  options: GraphicOptions;
  /** Current lifecycle phase — drives the template's GSAP timeline. */
  phase: GraphicPhase;
  /** Called by the template's animation hook when an `out` finishes. */
  onPhaseDone?: (phase: GraphicPhase) => void;
}

export interface GraphicTemplate<D = unknown> {
  id: string;
  displayName: string;
  category: GraphicCategory;
  description: string;

  variants: GraphicVariant[];
  defaultVariant: string;
  layoutModes?: LayoutMode[];
  defaultLayout?: LayoutMode;

  /** Human-readable field requirements (shown in controller + docs). */
  requiredData: string[];
  optionalData?: string[];

  /** Phase durations in seconds (hold may be infinite for held graphics). */
  defaultDurations: { in: number; hold: number | 'infinite'; out: number };

  supportsTransparent: boolean;
  supportsChromaKey: boolean;
  /** Can be rendered through the fake-3D spatial/drone frame. */
  supportsSpatial?: boolean;

  /** Short emoji/label used on controller tiles + dev-preview gallery. */
  thumbnail?: string;

  /** Self-contained sample payload for previews + dev gallery. */
  sampleData: (state?: EventState) => D;

  /** Turn an operator binding + live event state into a payload (null if invalid). */
  resolve?: (binding: GraphicBinding, state: EventState) => D | null;

  Render: ComponentType<TemplateRenderProps<D>>;
}

/** Default spatial/drone transform — tasteful, broadcast-designed (not AR). */
export const DEFAULT_SPATIAL: SpatialTransform = {
  perspective: 1600,
  rotateX: 18,
  rotateY: -14,
  scale: 0.92,
  anchorX: 0.5,
  anchorY: 0.56,
  opacity: 1,
  gridIntensity: 0.5,
  shadow: 0.6,
  drift: true,
};
