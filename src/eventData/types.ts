/**
 * Shared event data model — the source of truth for the whole competition.
 *
 * The /input tool owns and mutates this; /controller reads it to bind data to
 * graphics; /overlay never touches it directly (it only renders self-contained
 * payloads the controller sends). See ARCHITECTURE in README for the split.
 *
 * Local-first: everything here serialises to JSON and lives in localStorage,
 * synced across tabs/processes by StateSync. Swapping to a real DB later means
 * reimplementing EventStore's persistence — nothing else changes.
 */

import type { OrkExtract } from '../ork/orkTypes';
import type { LedgerKind, Rubric, ScoringComponentKey, ScoringResult } from '../scoring/types';
import type { Checkpoint, CheckpointSubmission } from './checkpointTypes';
import type { OpsPipeline } from './opsTypes';

export type ISODate = string;

export type { Rubric, ScoringComponentKey } from '../scoring/types';
export type { Checkpoint, CheckpointSubmission, FieldDef } from './checkpointTypes';
export type { OpsPipeline, OpsStep } from './opsTypes';

// ---------------------------------------------------------------------------
// Teams + rockets
// ---------------------------------------------------------------------------

export interface Team {
  id: string;
  teamNumber: string;
  teamName: string;
  universityName: string;
  city?: string;
  state?: string;
  country?: string;
  division?: string;
  category?: string;
  /** Manual solid / hybrid choice for the COTS categories; unset = from PR3's motor type. */
  motorSubtype?: 's' | 'h';
  /** Brand colours drive every gradient, glow and rim light in the graphics. */
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  teamPhotoId?: string; // → MediaAsset.id
  rocketPhotoId?: string; // convenience pointer to the hero rocket photo
  logoId?: string; // → MediaAsset.id
  funFact?: string;
  bio?: string;
  members?: TeamMember[];
  social?: { twitter?: string; instagram?: string; website?: string; tiktok?: string };
  contact?: { name?: string; email?: string };
  /** Phonetic spelling for commentators, from the team's livestream-graphics form. */
  pronunciation?: string;
  /** Team's flyer of record (cert holder). Internal/roster info, not broadcast copy. */
  flyerOfRecord?: string;
  /** Public shared-drive folder the team submitted (internal reference). */
  sharedDriveUrl?: string;
  /**
   * @deprecated Retired as an auth secret with the move to real per-person team
   * accounts. Retained only for the legacy team-code resend email path until the
   * captain backfill completes; a later migration drops it.
   */
  validationCode?: string;
  /**
   * Short, non-secret code a captain shares so teammates can request to join the
   * team (captain then confirms). Minted on approval alongside the captain account.
   */
  joinCode?: string;
  /** Registration lifecycle (Phase 3). */
  registrationStatus?: 'pending' | 'registered' | 'withdrawn';
  registeredByUserId?: string;
  /** Institution grouping for the two-teams-per-school eligibility rule. */
  institutionId?: string;
  /** Category locks once the Technical Report is submitted (§2.0). */
  categoryLocked?: boolean;
  /** Team Video Challenge / Live Rocket Video Challenge submissions. */
  videoSubmissionUrl?: string;
  liveVideoUrl?: string;
  /** Media-obligation compliance checkboxes (§2.7). */
  mediaObligations?: Record<string, boolean>;
  /** Launch-ops notes on the team (RSO handoffs, holds, reminders). Rides the
   *  team doc JSON — no migration. RSO-authored notes are flagged strongly. */
  notes?: TeamNote[];
  active: boolean;
  approvedForBroadcast: boolean;
  createdAt: ISODate;
  updatedAt: ISODate;
}

/**
 * A launch-operations note attached to a team. Authored by a signed-in staff
 * member; `authorRole` drives the strong RSO flag on the salvo board. General
 * enough for any ops handoff ("held for wind", "recheck shear pins").
 */
export interface TeamNote {
  id: string;
  text: string;
  authorUserId?: string;
  authorName: string;
  /** Author's primary org role at post time — 'rso' renders strongly flagged. */
  authorRole?: Role;
  at: ISODate;
  editedAt?: ISODate;
}

export interface TeamMember {
  name: string;
  role?: string;
  email?: string;
  /** Linked account (set when the invited teammate first logs in). */
  userId?: string;
  inviteStatus?: 'invited' | 'accepted';
}

export interface Rocket {
  id: string;
  teamId: string;
  rocketName: string;
  modelUrl?: string; // .glb/.gltf for the 3D rocket-intro template
  rocketPhotoId?: string; // → MediaAsset.id
  expectedAltitude: string; // human string, e.g. "30,000 FT"
  expectedAltitudeFt?: number; // numeric for gauges/leaderboards
  motorClass?: string; // e.g. "O", "M"
  motorType?: string; // e.g. "Solid / APCP"
  length?: string;
  diameter?: string;
  weight?: string;
  propellantMass?: string;
  recoverySystem?: string;
  avionics?: string;
  payload?: string;
  staging?: string;
  notes?: string;
  /** Full OpenRocket extraction (geometry + motor + flight sim) when an .ork was uploaded. */
  ork?: OrkExtract;
  /** Raw .ork archive in the file store (re-derive geometry/decals any time). */
  orkFileKey?: string;
  orkFileUrl?: string;
  orkFileName?: string;
  // --- Detailed specs from the IREC progress report (numeric, for gauges/specs) ---
  airframeDiameterMm?: number;
  finSemispanMm?: number;
  payloadWeightKg?: number;
  liftoffWeightKg?: number;
  propulsionType?: string; // Solid / Hybrid / Liquid
  cotsOrSrad?: string; // COTS / SRAD
  propulsionManufacturer?: string;
  motorDesignation?: string;
  totalImpulseNs?: number;
  railLengthM?: number;
  exitVelocityMs?: number;
  staticStabilityPct?: number;
  drogueDescentMs?: number;
  mainDeployAltitudeFt?: number;
  mainDescentMs?: number;
  payloadNarrative?: string;
  recoveryNarrative?: string;
  flightProfileUrl?: string;
  /**
   * RF inventory from Progress Report 3 — every transmitter the rocket flies,
   * by section. Pre-populated before launch day; the frequency desk assigns /
   * surrenders live on the /freq console.
   */
  radios?: RadioUnit[];
  /** PR3 attributes, independent of whether a section carries a transmitter. */
  deployedPayload?: boolean;
  payloadDeployment?: string;
  /** Check box beside the description; unset = inferred from the PR3 text. */
  activeControlsFitted?: boolean;
  activeControls?: string;
  sradChargeAltimeter?: boolean;
  liveVideo?: boolean;
  launchAnnouncement?: string;
  approvedForBroadcast: boolean;
  createdAt: ISODate;
  updatedAt: ISODate;
}

// ---------------------------------------------------------------------------
// RF / frequency management (Phase: frequency desk)
// ---------------------------------------------------------------------------

/** Rocket section carrying a transmitter — each must be recovered + surrendered. */
export type RocketSection = 'rocket' | 'booster' | 'payload';

export type CotsGpsType = 'FW' | 'Swift' | 'AIM' | 'Fluctus' | 'Other';

export type RadioUnitKind = 'cots_gps' | 'srad_900' | 'video' | 'telemetry';

/**
 * One transmitter from a team's PR 3 radio declaration, plus its live
 * launch-day assignment state (33cm slot / SRAD center frequency).
 */
export interface RadioUnit {
  id: string;
  section: RocketSection;
  kind: RadioUnitKind;
  model?: string; // "AKK KC04 FPV", "Featherweight GPS"
  /** kind: cots_gps — which COTS tracker family (drives 33cm slot choice). */
  gpsType?: CotsGpsType;
  /** kind: video/telemetry — operating band in GHz (1.2 | 2.4 | 3.3 | 5.2 | 5.8). */
  bandGhz?: number;
  bandwidthMhz?: number;
  /** LV / T / O column from the PR 3 declaration (launch vehicle / tracker / other). */
  lvto?: string;
  power?: string; // "600mW", "10W"
  mode?: string; // programming mode column from PR 3 (C / E / H)
  /** SRAD transmitter number from the PR 3 declaration. */
  txNumber?: string;
  /** Programming & frequency selection options, e.g. "one of 8 channels in 3300 to 3450". */
  options?: string;
  // --- live assignment (33cm desk) ---
  /** COTS plan slot id (FW/AIM/Fluctus grid) or 'swift-hop'. */
  assignedSlotId?: string;
  /** Assigned / declared center frequency in MHz (33cm COTS + SRAD). */
  assignedMhz?: number;
  assignedAt?: ISODate;
  /** Frequency surrendered after this section was recovered. */
  surrenderedAt?: ISODate;
}

/**
 * On-deck salvo lifecycle: the queue manager BUILDS the salvo by hand, the pad
 * manager ACCEPTS it before the teams travel, and both VERIFY the pads match
 * once the rockets are racked (the Discord-photo handshake, made explicit).
 */
export interface SalvoPlan {
  number: number;
  builtAt?: ISODate;
  requestedAt?: ISODate;
  requestedTeamIds?: string[];
  acceptedAt?: ISODate;
  acceptedBy?: string;
  padsVerifiedAt?: ISODate;
  padsVerifiedBy?: string;
}

// ---------------------------------------------------------------------------
// Pads, queue + flights
// ---------------------------------------------------------------------------

export type PadStatus =
  | 'open'
  | 'assigned'
  | 'loading'
  | 'ready'
  | 'hold'
  | 'launched'
  | 'scrubbed';

export type PadGroup = 'solid' | 'hybrid' | 'multistage';

export interface LaunchPad {
  id: string;
  label: string; // "A1".."D5" (solid) · "H1".."H8" (hybrid) · "MS1".."MS4" (two-stage)
  displayName: string;
  status: PadStatus;
  group: PadGroup;
  bank?: string; // "A".."D" (solid only)
  padNumber?: number;
  /**
   * Who owns the rail. Most pads are ESRA's; some are brought by a team and
   * used only by that team (a couple of solid/two-stage pads, and most of the
   * hybrid pads). Team pads still appear in the salvo build, marked, so the
   * queue manager can slot onto them.
   */
  padType?: 'esra' | 'team';
  /** Team pad owner shown on the pad (e.g. "#41 Rice"), and whom it slots for. */
  ownerLabel?: string;
  ownerTeamId?: string;
  currentTeamId?: string;
  currentRocketId?: string;
  currentAssignmentId?: string;
  /** Free note shown on the pad card (e.g. "wind hold, 18kt gusts"). */
  note?: string;
  /** Pad pulled from service (rail damage etc.) — excluded when building the on-deck salvo. */
  outOfService?: boolean;
}

export type AssignmentStatus =
  | 'waiting'
  | 'queued'
  | 'on_deck'
  | 'assigned_to_pad'
  | 'loading'
  | 'ready'
  | 'hold'
  | 'launched'
  | 'scrubbed'
  | 'complete';

export interface LaunchAssignment {
  id: string;
  teamId: string;
  rocketId: string;
  padId?: string;
  status: AssignmentStatus;
  queuePosition?: number;
  scheduledTime?: string;
  /** Launch-ops pipeline position (Phase 8) — the current step and its stamps. */
  opsStepKey?: string;
  opsStamps?: Record<string, ISODate>;
  opsHolds?: { role: string; note: string; at: ISODate }[];
  // --- Salvo-board comms accountability (radios handed out at FFSR report-in,
  // --- surrendered after recovery; tracker frequency assigned in the on-deck salvo).
  radioIssuedAt?: ISODate;
  radioReturnedAt?: ISODate;
  radioSerial?: string;
  /** Transmitter frequencies handed to the team (F / NF). Set by hand by the frequency manager. */
  freqAssignedAt?: ISODate;
  radioHistory?: { at: ISODate; action: 'issued' | 'returned'; serial?: string }[];
  flightCardAltitudeFt?: number;
  liveVideoStatus?: 'unknown' | 'connected' | 'no_signal';
  /**
   * IREC initial flight-safety-check outcome, shown on the Not-Yet-Reported
   * hunt list. Not everyone completes it at the convention center, so the
   * default is 'not_started'. 'provisional' = passed with an open item;
   * 'denied' = failed the initial review.
   */
  initialSafetyStatus?: 'not_started' | 'nominal' | 'provisional' | 'denied';
  /**
   * Lock confirmed by radio before launch (pad manager / team manager reports
   * it, the launch desk notes it on the pad). A pre-launch checklist marker,
   * never a gate.
   */
  lockConfirmedAt?: ISODate;
  /** Recovery-net channel override (3–6). Pre-launch channels derive from stage. */
  radioChannel?: number;
  /** Telemetry/tracker frequency (MHz) assigned when the team enters the on-deck salvo. */
  frequencyMhz?: string;
  frequencyClearedAt?: ISODate;
  /** FFSR table the team is seated at while its review is in progress. */
  ffsrTable?: string;
  /**
   * FFSR outcome is pass/FAIL — a failed team leaves the FFSR area to fix the
   * finding, and a reviewer may recall it out of order when it returns.
   */
  ffsrFailedAt?: ISODate;
  ffsrFailNote?: string;
  /**
   * Two-stage / hybrid flow: FFSR checks with the pad manager, then the team
   * does final prep + its FFSR out at the prep area (never the review tables).
   */
  prepAreaAt?: ISODate;
  eventId?: string;
  updatedAt: ISODate;
}

export type FlightStatus =
  | 'pending'
  | 'ready'
  | 'hold'
  | 'launched'
  | 'recovered'
  | 'scrubbed'
  | 'failed'
  | 'complete';

export type RecoveryStatus =
  | 'pending'
  | 'in_progress'
  | 'recovered'
  | 'awaiting_data'
  | 'failed'
  | 'not_recovered';

export interface Flight {
  id: string;
  teamId: string;
  rocketId: string;
  padId?: string;
  launchTime?: string;
  status: FlightStatus;
  expectedAltitude?: string;
  expectedAltitudeFt?: number;
  actualAltitude?: string;
  actualAltitudeFt?: number;
  officialAltitude?: string;
  officialAltitudeFt?: number;
  resultNotes?: string;
  recoveryStatus?: RecoveryStatus;
  /** Absolute post-flight window deadline (launchTime + timer, IREC = 3h). */
  recoveryDeadline?: ISODate;
  /**
   * Launch does NOT start a recovery clock — the team waits in the pits (radio
   * on) until Recovery dispatches it. Set = crew is out searching now.
   */
  recoveryDispatchedAt?: ISODate;
  /** Search parties that came back empty-handed (bird still out, freqs stay hot). */
  searchAttempts?: number;
  /**
   * Per-section recovery is tracked apart because separate recovery crews can
   * go for the rocket, booster and deployable payload, and each section is
   * surrendered on its own.
   */
  /** When each section's crew was dispatched (out on recovery). */
  sectionsDispatched?: Partial<Record<RocketSection, ISODate>>;
  /** Per-section recovery stamps — the section is in hand (rocket / booster / payload). */
  sectionsRecovered?: Partial<Record<RocketSection, ISODate>>;
  sectionsPostFlight?: Partial<Record<RocketSection, ISODate>>;
  sectionRadios?: Partial<Record<RocketSection, {
    channel?: number;
    serial?: string;
    issuedAt?: ISODate;
    returnedAt?: ISODate;
    history?: { at: ISODate; action: 'issued' | 'returned'; serial?: string; channel?: number }[];
  }>>;
  flightCardAltitudeFt?: number;
  damageSummary?: string;
  gpsCoordinates?: string;
  /** Per-section empty-handed searches (that section still out, freqs stay hot). */
  sectionSearchAttempts?: Partial<Record<RocketSection, number>>;
  score?: string;
  scoreValue?: number;
  videoReplayUrl?: string;
  createdAt: ISODate;
  updatedAt: ISODate;
}

// ---------------------------------------------------------------------------
// Media + portal
// ---------------------------------------------------------------------------

export type MediaOwnerType = 'team' | 'rocket' | 'event';
export type MediaType = 'team_photo' | 'rocket_photo' | 'logo' | 'background' | 'rep_selfie' | 'other';

export interface CropRect {
  /** Normalised 0..1 relative to the source image. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MediaAsset {
  id: string;
  ownerType: MediaOwnerType;
  ownerId: string;
  type: MediaType;
  /** Data URL (local-first) or remote URL. Display version. */
  url: string;
  thumbnailUrl?: string;
  fileName?: string;
  mimeType?: string;
  byteSize?: number;
  approvedForBroadcast: boolean;
  uploadedAt: ISODate;
  uploadedBy?: string;
  crop?: CropRect;
}

export type SubmissionStatus = 'pending' | 'approved' | 'rejected' | 'changes_requested';

/**
 * A raw team-portal submission. Never goes live directly — it's reviewed in
 * the /input tool and, on approval, merged into Team/Rocket/Media records.
 */
export interface PortalSubmission {
  id: string;
  status: SubmissionStatus;
  submittedAt: ISODate;
  reviewedAt?: ISODate;
  reviewedBy?: string;
  reviewNote?: string;
  /** Existing team this updates, if the submitter matched a roster entry. */
  targetTeamId?: string;
  fields: PortalSubmissionFields;
  /** Inline media — data URLs, validated for size/type, pending approval. */
  media: PortalSubmissionMedia[];
  /** Required OpenRocket upload: parsed extraction (+ file meta). */
  ork?: PortalOrkUpload;
  /**
   * Structured, per-item change requests from the reviewer with a back-and-forth
   * thread. Embedded here (not a separate table) because `submissions` is already
   * in the PRESERVE merge-by-id list and written per-row via postEntity, so the
   * thread survives the destructive state PUT for free.
   */
  changeRequests?: ChangeRequest[];
}

export type ChangeRequestStatus = 'open' | 'resolved';

/**
 * One reviewer request to change a specific part of a submission, with a thread.
 * `target` identifies what to fix: a PortalSubmissionFields key (e.g. 'teamName'),
 * `media:<mediaId>`, `ork`, or 'general'.
 */
export interface ChangeRequest {
  id: string;
  target: string;
  targetLabel?: string;
  status: ChangeRequestStatus;
  createdBy: string;
  createdByName?: string;
  createdAt: ISODate;
  resolvedAt?: ISODate;
  resolvedBy?: string;
  messages: ChangeRequestMessage[];
}

export interface ChangeRequestMessage {
  id: string;
  author: 'reviewer' | 'team';
  authorUserId?: string;
  authorName?: string;
  body: string;
  at: ISODate;
}

export interface PortalOrkUpload {
  fileName: string;
  sizeBytes: number;
  extract: OrkExtract;
  /** R2/object-store key + URL for the raw .ork (when the upload succeeded). */
  fileKey?: string;
  fileUrl?: string;
}

export interface PortalSubmissionFields {
  teamNumber?: string;
  teamName?: string;
  universityName?: string;
  city?: string;
  state?: string;
  country?: string;
  division?: string;
  category?: string;
  rocketName?: string;
  expectedAltitude?: string;
  motorClass?: string;
  motorType?: string;
  length?: string;
  diameter?: string;
  weight?: string;
  propellantMass?: string;
  recoverySystem?: string;
  avionics?: string;
  payload?: string;
  staging?: string;
  funFact?: string;
  bio?: string;
  primaryColor?: string;
  secondaryColor?: string;
  accentColor?: string;
  social?: { twitter?: string; instagram?: string; website?: string; tiktok?: string };
  members?: TeamMember[];
  contactName?: string;
  contactEmail?: string;
  /** Anything that doesn't fit the structured fields. */
  freeform?: string;
}

export interface PortalSubmissionMedia {
  id: string;
  role: MediaType;
  fileName: string;
  mimeType: string;
  byteSize: number;
  /** Local preview data URL. Omitted from persisted portal submissions. */
  dataUrl?: string;
  /** Durable file-store URL used by staff review and approval. */
  url?: string;
}

// ---------------------------------------------------------------------------
// Audit
// ---------------------------------------------------------------------------

export interface AuditEntry {
  id: string;
  at: ISODate;
  actor: string;
  action: string;
  detail?: string;
  /** Team this action concerns, so a team's collaboration log can filter reliably. */
  teamId?: string;
}

// ---------------------------------------------------------------------------
// Event-level config + aggregate
// ---------------------------------------------------------------------------

export interface EventMeta {
  name: string;
  edition?: string;
  location?: string;
  /** Records the broadcast can chase. */
  eventRecordFt?: number;
  eventRecordHolder?: string;
}

export type EventStatus = 'draft' | 'registration_open' | 'live' | 'archived';

/**
 * A competition event — the registry record for multi-event support. Its durable
 * row also holds this event's operational singletons (range, lowerThirds,
 * version) so there is exactly one source of truth per event; the app projects
 * `EventMeta` out of the name/edition/location/record fields.
 */
export interface Event {
  id: string; // e.g. 'irec-2026'
  slug: string; // URL key
  name: string;
  edition?: string;
  location?: string;
  eventRecordFt?: number;
  eventRecordHolder?: string;
  status: EventStatus;
  startDate?: ISODate;
  endDate?: ISODate;
  /** Per-event operational singletons (persisted on this row). */
  range?: RangeState;
  lowerThirds?: LowerThirdsState;
  version?: number;
  /** Free-form per-event configuration (pad layout ref, division list, etc.). */
  config?: Record<string, unknown>;
  createdAt: ISODate;
  updatedAt: ISODate;
}

// ---------------------------------------------------------------------------
// Accounts & roles (multi-user). Global (not event-scoped) tables; a user holds
// per-event Memberships. The `authProvider`/`externalId` fields are the seam
// that lets Clerk drop in later without touching the data model.
// ---------------------------------------------------------------------------

export type OrgRole =
  | 'superAdmin'
  | 'eventAdmin'
  | 'registration'
  | 'judge'
  | 'safetyReviewer'
  | 'rso'
  | 'launchOps'
  | 'padManager'
  | 'queueManager'
  | 'livestream'
  | 'viewer';

export type TeamRole = 'teamCaptain' | 'teamMember';

export type Role = OrgRole | TeamRole;

export interface User {
  id: string;
  email: string;
  displayName?: string;
  kind: 'org' | 'team';
  authProvider: 'local' | 'clerk';
  /** Clerk (or other IdP) user id — set when authProvider !== 'local'. */
  externalId?: string;
  active: boolean;
  createdAt: ISODate;
  lastLoginAt?: ISODate;
}

export interface Membership {
  id: string;
  userId: string;
  role: Role;
  /** null/undefined = platform-global (superAdmin); otherwise scoped to an event. */
  eventId?: string | null;
  /** Set for team-scoped roles (teamCaptain/teamMember). */
  teamId?: string;
  /**
   * 'pending' = a self-serve member who joined via a team's join-code and is
   * awaiting captain confirmation. Absent ⇒ active (all pre-existing rows).
   * `can()` grants no write capability while pending, but `me` still returns it
   * so the portal can show "awaiting confirmation".
   */
  status?: 'active' | 'pending';
  /** IREC waiver & release of liability — every attendee must sign to participate. */
  waiverSignedAt?: ISODate;
  /** Scopes a padManager to a pad bank (drives the derived VoiceRole). */
  padGroup?: PadGroup;
  createdAt: ISODate;
}

/**
 * A team invitation (global entity, like users/memberships — NEVER event-scoped,
 * so it is untouched by the destructive `PUT /api/db/state` replace-all). A
 * captain invites a teammate by email; the link carries `token`; on accept a
 * teamMember/teamCaptain Membership is created and the user flips to kind:'team'.
 */
export interface TeamInvite {
  id: string;
  eventId: string;
  teamId: string;
  /** Lowercased target address — accept requires the principal's email to match. */
  email: string;
  role: TeamRole;
  /** Random token embedded in the invite link. */
  token: string;
  status: 'pending' | 'accepted' | 'revoked';
  invitedByUserId?: string;
  invitedByName?: string;
  createdAt: ISODate;
  acceptedAt?: ISODate;
  acceptedUserId?: string;
}

// ---------------------------------------------------------------------------
// Fees & payments (Phase 3)
// ---------------------------------------------------------------------------

export type FeeKey = 'application' | 'project' | 'rocketeer' | (string & {});

export interface Fee {
  id: string;
  eventId: string;
  key: FeeKey;
  label: string;
  /** Amount in whole currency units (e.g. dollars). */
  amount: number;
  currency: string;
  dueDate?: ISODate;
  /** Amount charged once past `dueDate` (late tier). Absent ⇒ no late escalation. */
  lateAmount?: number;
  /** When true the amount is charged PER team member (e.g. Rocketeer fee). */
  perMember?: boolean;
  /** Short note for the payer (what the fee covers). */
  note?: string;
  refundable: boolean;
  refundDeadline?: ISODate;
  createdAt: ISODate;
  updatedAt: ISODate;
}

export type PaymentStatus = 'unpaid' | 'paid' | 'refunded' | 'waived';

export interface Payment {
  id: string;
  eventId: string;
  teamId: string;
  feeKey: FeeKey;
  feeId?: string;
  amount: number;
  status: PaymentStatus;
  method?: string;
  paidAt?: ISODate;
  refundedAt?: ISODate;
  /** Payment provider used ('manual' | 'stripe'). */
  provider?: string;
  providerRef?: string;
  notes?: string;
  createdAt: ISODate;
  updatedAt: ISODate;
}

// ---------------------------------------------------------------------------
// Scoring & judging entities (Phase 5). The MATH lives in src/scoring; these
// are the persisted rows the judge/manager UIs read and write.
// ---------------------------------------------------------------------------

export interface ScoreLine {
  criterionId: string;
  bandId?: string;
  points: number;
  pass?: boolean;
  notes?: string;
}

export type ScoreSheetStatus = 'draft' | 'submitted';

export interface ScoreSheet {
  id: string;
  eventId: string;
  rubricId: string;
  schemeId: string;
  component: ScoringComponentKey;
  teamId: string;
  judgeId: string;
  status: ScoreSheetStatus;
  lines: ScoreLine[];
  /** @deprecated superseded by `feedback` — kept for back-compat. */
  overallNotes?: string;
  /** Constructive feedback shown to the team when scores are published. */
  feedback?: string;
  /** Internal ESRA/judging notes — never shown to the team. */
  privateNotes?: string;
  submittedAt?: ISODate;
  createdAt: ISODate;
  updatedAt: ISODate;
}

export type JudgeAssignmentStatus = 'assigned' | 'in_progress' | 'submitted';

export interface JudgeAssignment {
  id: string;
  eventId: string;
  judgeId: string;
  teamId: string;
  component: ScoringComponentKey;
  status: JudgeAssignmentStatus;
  createdAt: ISODate;
  updatedAt: ISODate;
}

export type PayloadCategory = 'mass' | 'independentFunction' | 'locationInterface' | 'restrictedMaterials' | 'formFactor';

export interface LedgerEntry {
  id: string;
  eventId: string;
  teamId: string;
  kind: LedgerKind;
  points: number;
  code?: string;
  payloadCategory?: PayloadCategory;
  label: string;
  notes?: string;
  recordedBy: string;
  createdAt: ISODate;
}

export interface ProgressSubmission {
  key: 'entry' | 'pr1' | 'pr2' | 'pr3';
  correctness: boolean;
  completeness: boolean;
  timeliness: boolean;
  namingCorrect: boolean;
  notes?: string;
}

export interface ScoreInquiry {
  status: 'none' | 'open' | 'resolved';
  openedAt?: ISODate;
  windowClosesAt?: ISODate;
  teamMessage?: string;
  resolution?: string;
  resolvedBy?: string;
  resolvedAt?: ISODate;
}

/** Per-team scoring rollup + team-level inputs + cached engine result. */
export interface TeamScore {
  id: string;
  eventId: string;
  teamId: string;
  schemeId: string;
  category: string;
  progress: ProgressSubmission[];
  apogeeTargetFt?: number;
  /** Barrowman — team-declared pre-launch. */
  declaredApogeeFt?: number;
  declaredApogeeLocked?: boolean;
  declaredApogeeAt?: ISODate;
  dtegCompliant?: boolean;
  payloadCubeExempt?: boolean;
  /**
   * Per-criterion manager overrides that win over the multi-judge mean during
   * `consolidate()`. Shape: component → criterionId → points. Set from the
   * Scoring console; an overridden criterion is never flagged as an outlier.
   */
  overrides?: Partial<Record<ScoringComponentKey, Record<string, number>>>;
  computed?: ScoringResult;
  computedAt?: ISODate;
  published?: boolean;
  publishedAt?: ISODate;
  inquiry?: ScoreInquiry;
  createdAt: ISODate;
  updatedAt: ISODate;
}

// ---------------------------------------------------------------------------
// Poster / Podium sessions + awards (Phase 7)
// ---------------------------------------------------------------------------

export type SessionKind = 'poster' | 'podium';

export interface Session {
  id: string;
  eventId: string;
  kind: SessionKind;
  name: string;
  date?: ISODate;
  rubricId?: string;
  /** Podium selects a subset of teams (≥24 for IREC). */
  selectedTeamIds?: string[];
  createdAt: ISODate;
  updatedAt: ISODate;
}

export interface SessionSlot {
  id: string;
  eventId: string;
  sessionId: string;
  teamId: string;
  time?: string;
  table?: string;
  room?: string;
  presenter?: string;
  status?: 'scheduled' | 'done' | 'no_show';
  createdAt: ISODate;
  updatedAt: ISODate;
}

export type AwardKind =
  | 'categoryPlace'
  | 'overallWinner'
  | 'furfaro'
  | 'moore'
  | 'hoult'
  | 'barrowman'
  | 'sportsmanship'
  | 'teamSpirit'
  | 'videoChallenge'
  | 'liveVideoChallenge';

export interface Award {
  id: string;
  eventId: string;
  kind: AwardKind;
  name: string;
  categoryId?: string;
  place?: number;
  winnerTeamId?: string;
  runnerUpTeamIds?: string[];
  order: number;
  status: 'draft' | 'final';
  notes?: string;
  createdAt: ISODate;
  updatedAt: ISODate;
}

export type RangeStatus =
  | 'range_open'
  | 'range_hold'
  | 'loading_pad'
  | 'recovery'
  | 'wind_check'
  | 'weather_hold'
  | 'next_launch'
  | 'lunch_break'
  | 'awards_soon';

export interface RangeState {
  status: RangeStatus;
  message?: string;
  windKt?: number;
  temperatureF?: number;
  ceiling?: string;
  updatedAt: ISODate;
}

// ---------------------------------------------------------------------------
// People lower-thirds — name graphics for interviews / on-camera guests.
// Up to three people, each placed left / center / right, each with a name and
// an optional subtitle. Driven from the Graphics Controller (names panel) or by
// the "interview" voice role (which spells names out to fix tricky spellings).
// ---------------------------------------------------------------------------

export type LowerThirdSlot = 'left' | 'center' | 'right';

export interface LowerThirdPerson {
  slot: LowerThirdSlot;
  name: string;
  /** Optional second line — role / affiliation, e.g. "ESRA President". */
  title?: string;
}

export interface LowerThirdsState {
  /** 0..3 people; at most one per slot. */
  people: LowerThirdPerson[];
  /** True while the graphic is live on the overlay. */
  onAir: boolean;
  /** Reserved for future style variants. */
  variant?: string;
  updatedAt: ISODate;
}

/** The complete serialisable competition state (for one active event). */
export interface EventState {
  /** Which event this state belongs to (scopes every entity + the sync bus). */
  eventId: string;
  version: number;
  meta: EventMeta;
  range: RangeState;
  teams: Team[];
  rockets: Rocket[];
  pads: LaunchPad[];
  assignments: LaunchAssignment[];
  flights: Flight[];
  media: MediaAsset[];
  submissions: PortalSubmission[];
  audit: AuditEntry[];
  /**
   * Last voice-command capture time applied per team (teamId → ISO timestamp).
   * Sequences delayed field clips: a clip whose capture time is older than the
   * last applied update for that team is ignored (last-write-wins by capture).
   */
  voiceClock?: Record<string, string>;
  /** Active people lower-thirds (interview/guest names). Optional for back-compat. */
  lowerThirds?: LowerThirdsState;
  // --- expansion entities (all optional; loadState always returns arrays) ---
  fees?: Fee[];
  payments?: Payment[];
  checkpoints?: Checkpoint[];
  checkpointSubmissions?: CheckpointSubmission[];
  rubrics?: Rubric[];
  scoreSheets?: ScoreSheet[];
  judgeAssignments?: JudgeAssignment[];
  ledgerEntries?: LedgerEntry[];
  teamScores?: TeamScore[];
  sessions?: Session[];
  sessionSlots?: SessionSlot[];
  awards?: Award[];
  opsPipelines?: OpsPipeline[];
  /** On-deck salvo build → accept → verify handshake (queue ↔ pad managers). */
  salvoPlan?: SalvoPlan;
}

// ---------------------------------------------------------------------------
// View-model helpers — denormalised shapes the graphics actually consume.
// Built by selectors in eventSelectors.ts so templates stay data-driven.
// ---------------------------------------------------------------------------

export interface TeamView {
  team: Team;
  rocket?: Rocket;
  teamPhotoUrl?: string;
  rocketPhotoUrl?: string;
  logoUrl?: string;
}

export interface PadView {
  pad: LaunchPad;
  team?: Team;
  rocket?: Rocket;
  teamPhotoUrl?: string;
  rocketPhotoUrl?: string;
}
