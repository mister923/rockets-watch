/**
 * Role-based access control — the single capability map for the whole platform.
 *
 * Modeled on the field-voice VOICE_ROLE_CAPS (worker/voicePipeline.ts): each role
 * grants a set of permissions; `superAdmin` is unrestricted. Roles are held
 * per-event via Memberships, so a user can be a judge at one event and nothing at
 * another. `can()` unions a user's memberships for the event in question.
 *
 * This map is imported by BOTH the client (useCan / RequireRole) and the server
 * authz middleware, so a permission check is identical on both sides.
 */

import type { Membership, OrgRole, PadGroup, Role } from './types';
import type { VoiceRole } from '../voice/roles';

export type Permission =
  | 'event.manage'
  | 'event.create'
  | 'user.manage'
  | 'team.approve'
  | 'team.edit'
  | 'team.editOwn'
  | 'media.approve'
  | 'submission.review'
  | 'fee.manage'
  | 'pad.write'
  | 'queue.write'
  | 'flight.write'
  | 'scoresheet.write'
  | 'rubric.manage'
  | 'checkpoint.signoff'
  | 'award.manage'
  | 'session.manage'
  | 'graphics.control'
  | 'lowerThirds.write'
  | 'read';

export interface RoleCaps {
  permissions: Permission[];
  /** Pad banks a padManager may write (via voice or touch). */
  padGroups?: PadGroup[];
  /** Unrestricted (superAdmin). */
  all?: boolean;
}

const READ: Permission = 'read';

export const ROLE_CAPS: Record<Role, RoleCaps> = {
  superAdmin: { permissions: [READ], all: true },
  eventAdmin: {
    permissions: [
      'event.manage', 'event.create', 'user.manage',
      'team.approve', 'team.edit', 'media.approve', 'submission.review', 'fee.manage',
      'pad.write', 'queue.write', 'flight.write',
      'scoresheet.write', 'rubric.manage', 'checkpoint.signoff',
      'award.manage', 'session.manage',
      'graphics.control', 'lowerThirds.write', READ,
    ],
  },
  registration: {
    permissions: ['team.approve', 'team.edit', 'media.approve', 'submission.review', 'fee.manage', 'checkpoint.signoff', READ],
  },
  judge: { permissions: ['scoresheet.write', READ] },
  safetyReviewer: { permissions: ['checkpoint.signoff', 'flight.write', READ] },
  // Range Safety Officer — the field launch-day authority. Runs the range
  // (pads/queue/flight), signs off safety checkpoints, and may edit/approve a
  // team (e.g. change competition category at the pad). RSO-authored team notes
  // are flagged strongly across the ops board.
  rso: {
    permissions: [
      'pad.write', 'queue.write', 'flight.write',
      'checkpoint.signoff', 'team.approve', 'team.edit', READ,
    ],
  },
  launchOps: { permissions: ['pad.write', 'queue.write', 'flight.write', READ] },
  padManager: { permissions: ['pad.write', READ], padGroups: ['solid', 'hybrid', 'multistage'] },
  queueManager: { permissions: ['queue.write', READ] },
  livestream: { permissions: ['graphics.control', 'lowerThirds.write', READ] },
  viewer: { permissions: [READ] },
  teamCaptain: { permissions: ['team.editOwn', READ] },
  teamMember: { permissions: [READ] },
};

/** Org (staff) roles in privilege order — drives the staff-console role picker. */
export const ORG_ROLES: OrgRole[] = [
  'superAdmin', 'eventAdmin', 'rso', 'registration', 'judge', 'safetyReviewer',
  'launchOps', 'padManager', 'queueManager', 'livestream', 'viewer',
];

/** Human labels for every role — one source of truth for UI. */
export const ROLE_LABELS: Record<Role, string> = {
  superAdmin: 'Super Admin',
  eventAdmin: 'Event Admin',
  rso: 'Range Safety Officer',
  registration: 'Registration',
  judge: 'Judge',
  safetyReviewer: 'Safety Reviewer',
  launchOps: 'Launch Ops',
  padManager: 'Pad Manager',
  queueManager: 'Queue Manager',
  livestream: 'Livestream',
  viewer: 'Viewer',
  teamCaptain: 'Team Captain',
  teamMember: 'Team Member',
};

export function roleLabel(role?: Role | null): string {
  return role ? ROLE_LABELS[role] ?? role : '—';
}

/** Memberships that apply to `eventId`: an exact match, or a platform-global one. */
export function membershipsForEvent(memberships: Membership[], eventId: string): Membership[] {
  return memberships.filter((m) => m.eventId == null || m.eventId === eventId);
}

export interface CanContext {
  /** For team.editOwn — the team being edited must match the captain's team. */
  teamId?: string;
}

/** Does a user (via their memberships) have `perm` for `eventId`? */
export function can(memberships: Membership[], eventId: string, perm: Permission, ctx: CanContext = {}): boolean {
  for (const m of membershipsForEvent(memberships, eventId)) {
    // A self-serve member awaiting captain confirmation has no write capability.
    if (m.status && m.status !== 'active') continue;
    const caps = ROLE_CAPS[m.role];
    if (!caps) continue;
    if (caps.all) return true;
    if (!caps.permissions.includes(perm)) continue;
    // Ownership-scoped permission: the membership's team must match the target.
    if (perm === 'team.editOwn' && (!ctx.teamId || !m.teamId || ctx.teamId !== m.teamId)) continue;
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Server-side write authorization — shared by the Worker (prod) and the Vite
// dev middleware so a /api/db write is judged identically on both.
// ---------------------------------------------------------------------------

/** Account tables — writes require user.manage. */
const USER_ADMIN_ENTITIES = new Set(['users', 'memberships', 'invites']);

/** Any of these = "may write this event's operational data". */
const EVENT_WRITE_PERMS: Permission[] = [
  'event.manage', 'team.approve', 'team.edit', 'media.approve', 'submission.review',
  'fee.manage', 'pad.write', 'queue.write', 'flight.write', 'scoresheet.write',
  'rubric.manage', 'checkpoint.signoff', 'award.manage', 'session.manage',
  'graphics.control', 'lowerThirds.write',
];

export function canWriteEvent(memberships: Membership[], eventId: string): boolean {
  return EVENT_WRITE_PERMS.some((p) => can(memberships, eventId, p));
}

/**
 * Authorize a non-GET /api/db write. `entity` is the path segment after
 * /api/db/ (e.g. 'state', 'teams', 'users'). Account tables need user.manage;
 * everything else (incl. the bulk 'state' PUT) needs an event write capability.
 * superAdmin passes everything via can()'s `all` short-circuit.
 */
export function authorizeDbWrite(memberships: Membership[], eventId: string, entity: string): boolean {
  if (USER_ADMIN_ENTITIES.has(entity)) return can(memberships, eventId, 'user.manage');
  if (entity === 'events') return can(memberships, eventId, 'event.manage');
  if (entity === 'state' || entity === 'audit') return canWriteEvent(memberships, eventId);
  const entityPermissions: Record<string, Permission[]> = {
    teams: ['team.edit'], rockets: ['team.edit', 'flight.write'], pads: ['pad.write'], assignments: ['pad.write', 'queue.write', 'flight.write'], flights: ['flight.write'],
    media: ['media.approve'], submissions: ['submission.review'], fees: ['fee.manage'], payments: ['fee.manage'],
    checkpoints: ['event.manage'], checkpointSubmissions: ['checkpoint.signoff'], rubrics: ['rubric.manage'], scoreSheets: ['scoresheet.write'],
    judgeAssignments: ['event.manage'], ledgerEntries: ['award.manage'], teamScores: ['award.manage'], sessions: ['session.manage'], sessionSlots: ['session.manage'], awards: ['award.manage'], opsPipelines: ['event.manage'],
  };
  return can(memberships, eventId, 'event.manage') || (entityPermissions[entity] ?? []).some((p) => can(memberships, eventId, p));
}

/** Highest-privilege org role a user holds for an event (for display). */
export function primaryRole(memberships: Membership[], eventId: string): Role | null {
  const order: Role[] = [
    'superAdmin', 'eventAdmin', 'rso', 'registration', 'judge', 'safetyReviewer',
    'launchOps', 'padManager', 'queueManager', 'livestream', 'teamCaptain', 'teamMember', 'viewer',
  ];
  const held = new Set(membershipsForEvent(memberships, eventId).filter((m) => !m.status || m.status === 'active').map((m) => m.role));
  return order.find((r) => held.has(r)) ?? null;
}

/**
 * Derive the field-voice operator role from a membership, so the field app picks
 * up an operator's scope from their account instead of a free picker. Returns
 * null when the membership doesn't map to a voice-controllable role.
 */
export function voiceRoleForMembership(m: Membership): VoiceRole | null {
  switch (m.role) {
    case 'queueManager':
      return 'queue';
    case 'rso':
    case 'launchOps':
      return 'lco';
    case 'livestream':
      return 'livestream';
    case 'padManager':
      if (m.padGroup === 'solid') return 'solids';
      if (m.padGroup === 'hybrid') return 'hybrids';
      if (m.padGroup === 'multistage') return 'twostage';
      return null;
    default:
      return null;
  }
}
