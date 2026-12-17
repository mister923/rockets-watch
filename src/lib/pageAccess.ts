import type { Membership, OrgRole, Role } from '../eventData/types';
import { ORG_ROLES, ROLE_CAPS, can, membershipsForEvent, roleLabel, type Permission } from '../eventData/roles';

/**
 * Which account may open which page, in one place: the routes, the home page,
 * the account page and the "you need a different role" screen all read this.
 */
export interface PageInfo {
  path: string;
  label: string;
  /** Any one of these opens the page. Absent means the page is public. */
  perms?: Permission[];
}

export const PAGES = {
  spectator: { path: '/spectator', label: 'Spectator Board' },
  teamPortal: { path: '/team-portal', label: 'Team Portal' },
  // Registration staff and safety reviewers do their work here too; the server checks each change they save.
  manage: { path: '/manage', label: 'Competition Management', perms: ['event.manage', 'submission.review', 'checkpoint.signoff'] },
  judge: { path: '/judge', label: 'Judge Portal', perms: ['scoresheet.write'] },
  input: { path: '/input', label: 'Launch Ops', perms: ['read'] },
  salvo: { path: '/salvo', label: 'Salvo Board', perms: ['read'] },
  freq: { path: '/freq', label: 'Frequency Desk', perms: ['read'] },
  controller: { path: '/controller', label: 'Graphics Controller', perms: ['graphics.control'] },
  overlay: { path: '/overlay', label: 'OBS Overlay', perms: ['read'] },
  fieldVoice: { path: '/field-voice', label: 'Field Voice', perms: ['pad.write', 'queue.write', 'flight.write', 'graphics.control'] },
  companion: { path: '/companion', label: 'Companion Deck', perms: ['graphics.control'] },
  devPreview: { path: '/dev-preview', label: 'Template Preview', perms: ['read'] },
  control: { path: '/control', label: 'Model Control', perms: ['graphics.control'] },
  certificate: { path: '/certificate', label: 'Certificate Studio', perms: ['event.manage'] },
  events: { path: '/admin/events', label: 'Events', perms: ['event.create'] },
} satisfies Record<string, PageInfo>;

export function canOpen(page: PageInfo, memberships: Membership[], eventId: string): boolean {
  return !page.perms || page.perms.some((perm) => can(memberships, eventId, perm));
}

/** Staff roles that open a page, for telling somebody what to ask for. */
export function rolesThatOpen(page: PageInfo): OrgRole[] {
  return ORG_ROLES.filter((role) => role !== 'superAdmin' && page.perms?.some((perm) => ROLE_CAPS[role].permissions.includes(perm)));
}

/** Roles held for an event in plain words. "Viewer" is only mentioned when it is all they have. */
export function rolesInWords(memberships: Membership[], eventId: string): string {
  const held = membershipsForEvent(memberships, eventId).filter((m) => m.status !== 'pending').map((m) => m.role);
  const jobs = [...new Set(held)].filter((role) => role !== 'viewer');
  return (jobs.length ? jobs : held.length ? (['viewer'] as Role[]) : []).map((role) => roleLabel(role)).join(', ') || 'No role yet';
}

/** Where to go after signing in when the person was not on their way to a page. */
export function homePath(memberships: Membership[], eventId: string): string {
  const held = new Set(membershipsForEvent(memberships, eventId).filter((m) => m.status !== 'pending').map((m) => m.role));
  const has = (...roles: Role[]) => roles.some((role) => held.has(role));
  if (has('superAdmin', 'eventAdmin', 'registration')) return PAGES.manage.path;
  if (has('rso', 'launchOps', 'padManager', 'queueManager', 'safetyReviewer')) return PAGES.salvo.path;
  if (has('livestream')) return PAGES.controller.path;
  if (has('judge')) return PAGES.judge.path;
  if (has('teamCaptain', 'teamMember')) return PAGES.teamPortal.path;
  return '/account';
}

/** Only ever a page on this site, so a crafted link cannot send somebody elsewhere after sign-in. */
export function safeNext(next: string | null): string | null {
  if (!next) return null;
  try {
    const url = new URL(next, window.location.origin);
    if (url.origin !== window.location.origin || url.pathname === '/login') return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

/** One plain line per role, for the person choosing one. */
export const ROLE_DESCRIPTIONS: Partial<Record<Role, string>> = {
  superAdmin: 'Full control of every event and every account.',
  eventAdmin: 'Runs this event. Can change everything in it and add staff.',
  rso: 'Runs the range. Moves teams through safety review, pads and launches, and can edit teams.',
  registration: 'Approves team registrations and looks after fees, team details and checkpoints.',
  judge: 'Scores the teams assigned to them.',
  safetyReviewer: 'Signs off safety checkpoints and updates flight status.',
  launchOps: 'Updates the queue, the pads and launches on launch day.',
  padManager: 'Puts teams on pads and keeps pad status up to date.',
  queueManager: 'Builds the launch queue and each salvo.',
  livestream: 'Runs the broadcast graphics and the names shown on screen.',
  viewer: 'Can see the board and results, but not change them.',
  teamCaptain: 'Looks after their own team: entry, members and checkpoints.',
  teamMember: 'Belongs to a team and can follow its progress.',
};
