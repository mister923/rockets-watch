/**
 * Launch-day operations pipeline — a configurable ordered sequence of steps a
 * team moves through on the range. Generalizes the existing pad/queue/flight
 * flow: `gate` steps (check-in, safety reviews) run in front of the queue; the
 * back half hands off to the existing PadService/QueueService/LaunchService.
 */
import type { ISODate } from './types';

export type OpsStepKind = 'gate' | 'queue' | 'pad' | 'launch' | 'recovery';

export interface OpsStep {
  key: string;
  label: string;
  kind: OpsStepKind;
  /** Role required to advance a team OUT of this step. */
  advanceRole: string;
  /** Optional co-sign role (e.g. a second safety reviewer). */
  cosignRole?: string;
  /** Stamp key recorded on the assignment when the team enters this step. */
  stampKey?: string;
  /** For kind: 'recovery' — minutes until the post-flight deadline (IREC = 45). */
  timerMinutes?: number;
  terminal?: boolean;
}

export interface OpsPipeline {
  id: string;
  eventId: string;
  name: string;
  steps: OpsStep[];
  createdAt: ISODate;
  updatedAt: ISODate;
  /** Route per rocket type (OPS_CATEGORIES key) where the event differs from the standard one. */
  routes?: Record<string, 'solid' | 'hybrid' | 'multistage'>;
}
