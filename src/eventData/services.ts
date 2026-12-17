import { getEventStore, newId, nowISO } from './EventStore';
import { toRocketFields } from '../ork/toRocketRecord';
import { generateValidationCode } from './validationCode';
import { guessCategory } from './categories';
import { DEMO_JUDGES, demoSlug } from './demoJudges';
import { authHeader } from '../lib/auth';
import type {
  AssignmentStatus,
  EventState,
  Fee,
  Flight,
  FlightStatus,
  LaunchPad,
  LowerThirdPerson,
  LowerThirdSlot,
  LowerThirdsState,
  Membership,
  MediaAsset,
  MediaType,
  PadStatus,
  Payment,
  PaymentStatus,
  PortalSubmission,
  RangeState,
  RecoveryStatus,
  Role,
  Rocket,
  Team,
  TeamInvite,
  TeamRole,
  User,
  ChangeRequestMessage,
} from './types';

/**
 * Typed service layer. ALL writes to event state go through here so UI never
 * touches the store directly — swapping the persistence backend later is a
 * one-file change. Each call funnels through EventStore.update() (versioned,
 * persisted, broadcast).
 */

const store = () => getEventStore();

function apiBase(): string {
  try {
    const p = new URLSearchParams(window.location.search).get('api');
    return p && p.startsWith('http') ? p.replace(/\/$/, '') : '';
  } catch {
    return '';
  }
}

export async function postEntity<T extends { id?: string }>(entity: string, row: T): Promise<T> {
  const eventId = 'eventId' in row && typeof row.eventId === 'string' ? row.eventId : store().get().eventId;
  const res = await fetch(`${apiBase()}/api/db/${entity}?event=${encodeURIComponent(eventId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader() },
    body: JSON.stringify(row),
  });
  if (!res.ok) throw new Error(`Could not save ${entity} (${res.status})`);
  const data = (await res.json()) as { ok?: boolean; row?: T; error?: string };
  if (!data.ok) throw new Error(data.error || `Could not save ${entity}`);
  return data.row ?? row;
}

export async function deleteEntity(entity: string, id: string): Promise<void> {
  const res = await fetch(`${apiBase()}/api/db/${entity}/${encodeURIComponent(id)}?event=${encodeURIComponent(store().get().eventId)}`, { method: 'DELETE', headers: { ...authHeader() } });
  if (!res.ok) throw new Error(`Could not delete ${entity} (${res.status})`);
  const data = (await res.json()) as { ok?: boolean; error?: string };
  if (!data.ok) throw new Error(data.error || `Could not delete ${entity}`);
}

/** Shallow-merge PATCH for a single global-table row (users/memberships/invites). */
export async function patchEntity<T>(entity: string, id: string, patch: Partial<T>): Promise<T> {
  const res = await fetch(`${apiBase()}/api/db/${entity}/${encodeURIComponent(id)}?event=${encodeURIComponent(store().get().eventId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authHeader() },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error(`Could not update ${entity} (${res.status})`);
  const data = (await res.json()) as { ok?: boolean; row?: T; error?: string };
  if (!data.ok) throw new Error(data.error || `Could not update ${entity}`);
  return data.row as T;
}

/** GET a global (unscoped) entity list — users/memberships/invites return every row as a bare array. */
export async function listEntity<T>(entity: string): Promise<T[]> {
  const res = await fetch(`${apiBase()}/api/db/${entity}?event=${encodeURIComponent(store().get().eventId)}`, { headers: { ...authHeader() } });
  if (!res.ok) return [];
  const data = (await res.json()) as unknown;
  return Array.isArray(data) ? (data as T[]) : [];
}

function audit(action: string, detail?: string, actor = 'admin', teamId?: string) {
  store().update((s) => {
    s.audit.unshift({ id: newId(), at: nowISO(), actor, action, detail, teamId });
    if (s.audit.length > 500) s.audit.length = 500;
  });
}

// ---------------------------------------------------------------------------
// Teams
// ---------------------------------------------------------------------------

export const TeamService = {
  create(partial: Partial<Team>): Team {
    const team: Team = {
      id: partial.id ?? `team-${newId()}`,
      teamNumber: partial.teamNumber ?? '',
      teamName: partial.teamName ?? 'NEW TEAM',
      universityName: partial.universityName ?? '',
      city: partial.city,
      state: partial.state,
      country: partial.country,
      division: partial.division,
      category: partial.category,
      primaryColor: partial.primaryColor ?? '#2979ff',
      secondaryColor: partial.secondaryColor ?? '#e3f2ff',
      accentColor: partial.accentColor ?? '#00e5ff',
      teamPhotoId: partial.teamPhotoId,
      rocketPhotoId: partial.rocketPhotoId,
      logoId: partial.logoId,
      funFact: partial.funFact,
      bio: partial.bio,
      members: partial.members,
      social: partial.social,
      contact: partial.contact,
      active: partial.active ?? true,
      approvedForBroadcast: partial.approvedForBroadcast ?? false,
      createdAt: nowISO(),
      updatedAt: nowISO(),
    };
    store().update((s) => {
      s.teams.push(team);
    });
    audit('team.create', team.teamName);
    return team;
  },

  update(id: string, patch: Partial<Team>): void {
    store().update((s) => {
      const t = s.teams.find((x) => x.id === id);
      if (t) Object.assign(t, patch, { updatedAt: nowISO() });
    });
  },

  remove(id: string): void {
    store().update((s) => {
      s.teams = s.teams.filter((t) => t.id !== id);
      s.rockets = s.rockets.filter((r) => r.teamId !== id);
      s.assignments = s.assignments.filter((a) => a.teamId !== id);
    });
    audit('team.remove', id);
  },

  setApproved(id: string, approved: boolean): void {
    this.update(id, { approvedForBroadcast: approved });
  },
};

// ---------------------------------------------------------------------------
// Rockets
// ---------------------------------------------------------------------------

export const RocketService = {
  create(teamId: string, partial: Partial<Rocket>): Rocket {
    const now = nowISO();
    // Spread the full partial (keeps .ork extract, orkFile* links and any IREC
    // numeric specs), then force the required fields with sensible defaults.
    const rocket: Rocket = {
      ...partial,
      id: partial.id ?? `rkt-${newId()}`,
      teamId,
      rocketName: partial.rocketName ?? 'NEW ROCKET',
      expectedAltitude: partial.expectedAltitude ?? '10,000 FT',
      approvedForBroadcast: partial.approvedForBroadcast ?? false,
      createdAt: now,
      updatedAt: now,
    };
    store().update((s) => {
      s.rockets.push(rocket);
    });
    audit('rocket.create', rocket.rocketName);
    return rocket;
  },

  update(id: string, patch: Partial<Rocket>): void {
    store().update((s) => {
      const r = s.rockets.find((x) => x.id === id);
      if (r) Object.assign(r, patch, { updatedAt: nowISO() });
    });
  },

  remove(id: string): void {
    store().update((s) => {
      s.rockets = s.rockets.filter((r) => r.id !== id);
    });
  },
};

// ---------------------------------------------------------------------------
// Pads
// ---------------------------------------------------------------------------

function emptyPad(p: LaunchPad): void {
  p.currentTeamId = undefined;
  p.currentRocketId = undefined;
  p.currentAssignmentId = undefined;
  p.status = 'open';
  p.note = undefined;
}

/** Return the team on a pad to waiting — unless it has flown, or is `keepTeamId`. */
function releasePad(s: EventState, p: LaunchPad, keepTeamId?: string): void {
  const a = s.assignments.find((x) => x.id === p.currentAssignmentId);
  if (!a || a.teamId === keepTeamId || ['launched', 'complete'].includes(a.status)) return;
  a.padId = undefined;
  a.status = 'waiting';
  a.updatedAt = nowISO();
}

export const PadService = {
  create(partial: Partial<LaunchPad>): LaunchPad {
    const pad: LaunchPad = {
      id: partial.id ?? `pad-${newId()}`,
      label: partial.label ?? '?',
      displayName: partial.displayName ?? `PAD ${partial.label ?? '?'}`,
      status: partial.status ?? 'open',
      group: partial.group ?? 'solid',
      bank: partial.bank,
      padNumber: partial.padNumber,
      currentTeamId: partial.currentTeamId,
      currentRocketId: partial.currentRocketId,
      currentAssignmentId: partial.currentAssignmentId,
      note: partial.note,
    };
    store().update((s) => {
      s.pads.push(pad);
    });
    return pad;
  },

  update(id: string, patch: Partial<LaunchPad>): void {
    store().update((s) => {
      const p = s.pads.find((x) => x.id === id);
      if (p) Object.assign(p, patch);
    });
  },

  setStatus(id: string, status: PadStatus): void {
    store().update((s) => {
      const p = s.pads.find((x) => x.id === id);
      if (p) p.status = status;
      // keep the linked assignment + flight in step with pad status
      if (p?.currentAssignmentId) {
        const a = s.assignments.find((x) => x.id === p.currentAssignmentId);
        if (a) {
          const map: Partial<Record<PadStatus, AssignmentStatus>> = {
            assigned: 'assigned_to_pad',
            loading: 'loading',
            ready: 'ready',
            hold: 'hold',
            launched: 'launched',
            scrubbed: 'scrubbed',
          };
          if (map[status]) a.status = map[status]!;
          a.updatedAt = nowISO();
        }
      }
    });
    audit('pad.status', `${id} → ${status}`);
  },

  /** Assign a team+rocket to a pad and link/refresh its assignment. */
  assign(padId: string, teamId: string, rocketId: string): void {
    store().update((s) => {
      const p = s.pads.find((x) => x.id === padId);
      if (!p) return;
      let a = s.assignments.find((x) => x.teamId === teamId);
      if (!a) {
        a = { id: `asn-${newId()}`, teamId, rocketId, status: 'assigned_to_pad', updatedAt: nowISO() };
        s.assignments.push(a);
      }
      // One team per pad and one pad per team: whoever was here goes back to
      // waiting, and the pad this team came from opens.
      releasePad(s, p, teamId);
      for (const other of s.pads) if (other.id !== padId && other.currentTeamId === teamId) emptyPad(other);
      a.padId = padId;
      a.rocketId = rocketId;
      a.status = 'assigned_to_pad';
      a.queuePosition = undefined;
      a.updatedAt = nowISO();
      p.currentTeamId = teamId;
      p.currentRocketId = rocketId;
      p.currentAssignmentId = a.id;
      p.status = 'assigned';
    });
    audit('pad.assign', `${padId} ← ${teamId}`);
  },

  clear(id: string): void {
    store().update((s) => {
      const p = s.pads.find((x) => x.id === id);
      if (!p) return;
      releasePad(s, p);
      emptyPad(p);
    });
    audit('pad.clear', id);
  },
};

// ---------------------------------------------------------------------------
// Queue
// ---------------------------------------------------------------------------

export const QueueService = {
  add(teamId: string, rocketId: string): void {
    store().update((s) => {
      const max = Math.max(0, ...s.assignments.map((a) => a.queuePosition ?? 0));
      let a = s.assignments.find((x) => x.teamId === teamId);
      if (!a) {
        a = { id: `asn-${newId()}`, teamId, rocketId, status: 'queued', updatedAt: nowISO() };
        s.assignments.push(a);
      }
      for (const p of s.pads) if (p.currentTeamId === teamId) emptyPad(p);
      a.status = 'queued';
      a.padId = undefined;
      a.queuePosition = max + 1;
      a.updatedAt = nowISO();
    });
  },

  setStatus(assignmentId: string, status: AssignmentStatus): void {
    store().update((s) => {
      const a = s.assignments.find((x) => x.id === assignmentId);
      if (a) {
        a.status = status;
        a.updatedAt = nowISO();
      }
    });
  },

  move(assignmentId: string, dir: -1 | 1): void {
    store().update((s) => {
      const q = s.assignments
        .filter((a) => ['waiting', 'queued', 'on_deck'].includes(a.status))
        .sort((a, b) => (a.queuePosition ?? 999) - (b.queuePosition ?? 999));
      const idx = q.findIndex((a) => a.id === assignmentId);
      const swap = idx + dir;
      if (idx < 0 || swap < 0 || swap >= q.length) return;
      const pa = q[idx].queuePosition ?? idx + 1;
      q[idx].queuePosition = q[swap].queuePosition ?? swap + 1;
      q[swap].queuePosition = pa;
    });
  },

  remove(assignmentId: string): void {
    store().update((s) => {
      s.assignments = s.assignments.filter((a) => a.id !== assignmentId);
    });
  },
};

// ---------------------------------------------------------------------------
// Launches / flights / results
// ---------------------------------------------------------------------------

/**
 * Altitudes are stored as a number (ranking, scoring) and as text (boards,
 * graphics). Screens enter one or the other, so whichever is given sets both.
 */
function withBothAltitudes(patch: Partial<Flight>): Partial<Flight> {
  const out = { ...patch };
  for (const [ft, text] of [['actualAltitudeFt', 'actualAltitude'], ['officialAltitudeFt', 'officialAltitude']] as const) {
    if (ft in patch && !(text in patch)) out[text] = patch[ft] == null ? undefined : `${Math.round(patch[ft]).toLocaleString('en-US')} FT`;
    else if (text in patch && !(ft in patch)) out[ft] = Number(patch[text]?.replace(/[^\d.]/g, '')) || undefined;
  }
  return out;
}

export const LaunchService = {
  /** Record a launch from a pad — creates a flight and frees the pad. */
  launchFromPad(padId: string): Flight | null {
    let created: Flight | null = null;
    store().update((s) => {
      const p = s.pads.find((x) => x.id === padId);
      if (!p?.currentTeamId || !p.currentRocketId || p.status === 'launched') return;
      const rocket = s.rockets.find((r) => r.id === p.currentRocketId);
      const flight: Flight = {
        id: `flt-${newId()}`,
        teamId: p.currentTeamId,
        rocketId: p.currentRocketId,
        padId,
        status: 'launched',
        launchTime: nowISO(),
        expectedAltitude: rocket?.expectedAltitude,
        expectedAltitudeFt: rocket?.expectedAltitudeFt,
        recoveryStatus: 'in_progress',
        createdAt: nowISO(),
        updatedAt: nowISO(),
      };
      s.flights.unshift(flight);
      created = flight;
      // mark assignment + free the pad
      if (p.currentAssignmentId) {
        const a = s.assignments.find((x) => x.id === p.currentAssignmentId);
        if (a) {
          a.status = 'launched';
          a.updatedAt = nowISO();
        }
      }
      p.status = 'launched';
    });
    audit('launch.fromPad', padId);
    return created;
  },

  createFlight(teamId: string, rocketId: string, patch: Partial<Flight> = {}): Flight {
    const flight: Flight = {
      id: patch.id ?? `flt-${newId()}`,
      teamId,
      rocketId,
      padId: patch.padId,
      status: patch.status ?? 'launched',
      launchTime: patch.launchTime,
      expectedAltitude: patch.expectedAltitude,
      expectedAltitudeFt: patch.expectedAltitudeFt,
      actualAltitude: patch.actualAltitude,
      actualAltitudeFt: patch.actualAltitudeFt,
      officialAltitude: patch.officialAltitude,
      officialAltitudeFt: patch.officialAltitudeFt,
      resultNotes: patch.resultNotes,
      recoveryStatus: patch.recoveryStatus,
      score: patch.score,
      scoreValue: patch.scoreValue,
      videoReplayUrl: patch.videoReplayUrl,
      createdAt: nowISO(),
      updatedAt: nowISO(),
    };
    store().update((s) => {
      s.flights.unshift(flight);
    });
    return flight;
  },

  update(id: string, patch: Partial<Flight>): void {
    store().update((s) => {
      const f = s.flights.find((x) => x.id === id);
      if (f) Object.assign(f, withBothAltitudes(patch), { updatedAt: nowISO() });
    });
  },

  setStatus(id: string, status: FlightStatus): void {
    this.update(id, { status });
    audit('flight.status', `${id} → ${status}`);
  },

  setRecovery(id: string, recoveryStatus: RecoveryStatus): void {
    this.update(id, { recoveryStatus });
  },

  remove(id: string): void {
    store().update((s) => {
      s.flights = s.flights.filter((f) => f.id !== id);
    });
  },
};

// ---------------------------------------------------------------------------
// Media
// ---------------------------------------------------------------------------

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB
export const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

export const MediaService = {
  validate(file: { type: string; size: number }): string | null {
    if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) return 'Unsupported file type (PNG/JPG/WebP only).';
    if (file.size > MAX_IMAGE_BYTES) return `File too large (max ${MAX_IMAGE_BYTES / 1024 / 1024} MB).`;
    return null;
  },

  add(asset: Omit<MediaAsset, 'id' | 'uploadedAt'> & { id?: string }): MediaAsset {
    const media: MediaAsset = {
      ...asset,
      id: asset.id ?? `media-${newId()}`,
      uploadedAt: nowISO(),
    };
    store().update((s) => {
      s.media.push(media);
    });
    return media;
  },

  attach(
    ownerType: MediaAsset['ownerType'],
    ownerId: string,
    type: MediaType,
    url: string,
    extra: Partial<MediaAsset> = {},
  ): MediaAsset {
    return this.add({
      ownerType,
      ownerId,
      type,
      url,
      approvedForBroadcast: extra.approvedForBroadcast ?? false,
      ...extra,
    });
  },

  setApproved(id: string, approved: boolean): void {
    store().update((s) => {
      const m = s.media.find((x) => x.id === id);
      if (m) m.approvedForBroadcast = approved;
    });
  },

  setCrop(id: string, crop: MediaAsset['crop']): void {
    store().update((s) => {
      const m = s.media.find((x) => x.id === id);
      if (m) m.crop = crop;
    });
  },

  remove(id: string): void {
    store().update((s) => {
      s.media = s.media.filter((m) => m.id !== id);
    });
  },
};

// ---------------------------------------------------------------------------
// Range / event
// ---------------------------------------------------------------------------

export const EventService = {
  setRange(patch: Partial<RangeState>): void {
    store().update((s) => {
      s.range = { ...s.range, ...patch, updatedAt: nowISO() };
    });
  },

  setMeta(patch: Partial<import('./types').EventMeta>): void {
    store().update((s) => {
      s.meta = { ...s.meta, ...patch };
    });
  },
};

// ---------------------------------------------------------------------------
// Portal submissions + approval workflow
// ---------------------------------------------------------------------------

/**
 * Read the freshest submission row, mutate it, persist per-row (submissions is a
 * PRESERVE table written via postEntity), and mirror into the store WITHOUT the
 * destructive whole-state PUT. The single write path for all submission edits.
 */
async function mutateSubmission(id: string, fn: (sub: PortalSubmission) => void): Promise<void> {
  let saved: PortalSubmission | undefined;
  store().update((s) => {
    const sub = s.submissions.find((x) => x.id === id);
    if (!sub) return;
    fn(sub);
    saved = { ...sub };
  }, { persistServer: false });
  if (saved) await postEntity('submissions', saved);
}

export const PortalService = {
  async submit(submission: Omit<PortalSubmission, 'id' | 'status' | 'submittedAt'>): Promise<PortalSubmission> {
    const sub: PortalSubmission = {
      ...submission,
      id: `sub-${newId()}`,
      status: 'pending',
      submittedAt: nowISO(),
    };
    const auditEntry = { id: newId(), at: nowISO(), actor: 'team', action: 'portal.submit', detail: sub.fields.teamName ?? sub.id };
    const saved = await postEntity<PortalSubmission>('submissions', sub);
    try {
      await postEntity('audit', auditEntry);
    } catch {
      /* non-critical; the submission row is the important durable record */
    }
    store().update((s) => {
      s.submissions = s.submissions.filter((x) => x.id !== saved.id);
      s.submissions.unshift(sub);
      s.audit.unshift(auditEntry);
      if (s.audit.length > 500) s.audit.length = 500;
    }, { persistServer: false });
    return saved;
  },

  async setStatus(id: string, status: PortalSubmission['status'], note?: string, reviewedBy?: string): Promise<void> {
    await mutateSubmission(id, (sub) => {
      sub.status = status;
      sub.reviewedAt = nowISO();
      sub.reviewNote = note;
      if (reviewedBy) sub.reviewedBy = reviewedBy;
    });
  },

  // --- Structured, threaded change requests (embedded in the submission doc) ---

  /** Reviewer flags one or more specific items for change; moves the submission to changes_requested. */
  async requestChanges(id: string, items: { target: string; targetLabel?: string; body: string }[], reviewer?: { id?: string; name?: string; email?: string }): Promise<void> {
    await mutateSubmission(id, (sub) => {
      const now = nowISO();
      sub.changeRequests ??= [];
      for (const it of items) {
        sub.changeRequests.push({
          id: `cr-${newId()}`,
          target: it.target,
          targetLabel: it.targetLabel,
          status: 'open',
          createdBy: reviewer?.email ?? reviewer?.id ?? 'staff',
          createdByName: reviewer?.name,
          createdAt: now,
          messages: [{ id: `crm-${newId()}`, author: 'reviewer', authorUserId: reviewer?.id, authorName: reviewer?.name, body: it.body, at: now }],
        });
      }
      sub.status = 'changes_requested';
      sub.reviewedAt = now;
      sub.reviewedBy = reviewer?.email ?? reviewer?.id ?? sub.reviewedBy;
    });
  },

  async addChangeMessage(id: string, crId: string, msg: { author: ChangeRequestMessage['author']; body: string; userId?: string; name?: string }): Promise<void> {
    await mutateSubmission(id, (sub) => {
      const cr = (sub.changeRequests ?? []).find((c) => c.id === crId);
      if (!cr) return;
      cr.messages.push({ id: `crm-${newId()}`, author: msg.author, authorUserId: msg.userId, authorName: msg.name, body: msg.body, at: nowISO() });
    });
  },

  async replyToChangeRequest(id: string, crId: string, body: string, team?: { userId?: string; name?: string }): Promise<void> {
    return this.addChangeMessage(id, crId, { author: 'team', body, userId: team?.userId, name: team?.name });
  },

  /** Reviewer resolves one change request; when none remain open, the submission returns to pending. */
  async resolveChangeRequest(id: string, crId: string, reviewer?: { id?: string; email?: string }): Promise<void> {
    await mutateSubmission(id, (sub) => {
      const cr = (sub.changeRequests ?? []).find((c) => c.id === crId);
      if (!cr) return;
      cr.status = 'resolved';
      cr.resolvedAt = nowISO();
      cr.resolvedBy = reviewer?.email ?? reviewer?.id;
      if ((sub.changeRequests ?? []).every((c) => c.status === 'resolved') && sub.status === 'changes_requested') {
        sub.status = 'pending';
      }
    });
  },

  /** Team edits a flagged field value on the submission itself. */
  async updateSubmissionField(id: string, key: string, value: string): Promise<void> {
    await mutateSubmission(id, (sub) => {
      (sub.fields as Record<string, unknown>)[key] = value;
    });
  },

  async remove(id: string): Promise<void> {
    await deleteEntity('submissions', id);
    store().update((s) => {
      s.submissions = s.submissions.filter((x) => x.id !== id);
    }, { persistServer: false });
  },

  /**
   * Approve a submission: merge its fields into an existing or new Team + Rocket,
   * promote its media (auto-approved for broadcast — review happens here on the
   * submissions page, there is no second per-image approval step), and mark the
   * submission approved.
   */
  approve(id: string, reviewedBy?: string): { teamId: string } | null {
    let result: { teamId: string } | null = null;
    store().update((s) => {
      const sub = s.submissions.find((x) => x.id === id);
      if (!sub) return;
      const f = sub.fields;

      let team = sub.targetTeamId ? s.teams.find((t) => t.id === sub.targetTeamId) : undefined;
      if (!team) {
        team = {
          id: `team-${newId()}`,
          teamNumber: f.teamNumber ?? '',
          teamName: f.teamName ?? 'TEAM',
          universityName: f.universityName ?? '',
          primaryColor: f.primaryColor ?? '#2979ff',
          secondaryColor: f.secondaryColor ?? '#e3f2ff',
          accentColor: f.accentColor ?? '#00e5ff',
          active: true,
          approvedForBroadcast: true,
          createdAt: nowISO(),
          updatedAt: nowISO(),
        };
        s.teams.push(team);
      }
      Object.assign(team, {
        teamNumber: f.teamNumber ?? team.teamNumber,
        teamName: f.teamName ?? team.teamName,
        universityName: f.universityName ?? team.universityName,
        city: f.city ?? team.city,
        state: f.state ?? team.state,
        country: f.country ?? team.country,
        division: f.division ?? team.division,
        category: f.category ?? team.category,
        funFact: f.funFact ?? team.funFact,
        bio: f.bio ?? team.bio,
        members: f.members && f.members.length > 0 ? f.members : team.members,
        social: f.social && Object.keys(f.social).length > 0 ? f.social : team.social,
        primaryColor: f.primaryColor ?? team.primaryColor,
        secondaryColor: f.secondaryColor ?? team.secondaryColor,
        accentColor: f.accentColor ?? team.accentColor,
        contact: {
          ...(team.contact ?? {}),
          ...(f.contactName ? { name: f.contactName } : {}),
          ...(f.contactEmail ? { email: f.contactEmail } : {}),
        },
        approvedForBroadcast: true,
        updatedAt: nowISO(),
      });

      let rocket = s.rockets.find((r) => r.teamId === team!.id);
      if (!rocket && (f.rocketName || f.expectedAltitude || sub.ork)) {
        rocket = {
          id: `rkt-${newId()}`,
          teamId: team.id,
          rocketName: f.rocketName ?? 'ROCKET',
          expectedAltitude: f.expectedAltitude ?? '10,000 FT',
          approvedForBroadcast: true,
          createdAt: nowISO(),
          updatedAt: nowISO(),
        };
        s.rockets.push(rocket);
      }
      if (rocket) {
        Object.assign(rocket, {
          rocketName: f.rocketName ?? rocket.rocketName,
          expectedAltitude: f.expectedAltitude ?? rocket.expectedAltitude,
          motorClass: f.motorClass ?? rocket.motorClass,
          motorType: f.motorType ?? rocket.motorType,
          length: f.length ?? rocket.length,
          diameter: f.diameter ?? rocket.diameter,
          weight: f.weight ?? rocket.weight,
          propellantMass: f.propellantMass ?? rocket.propellantMass,
          recoverySystem: f.recoverySystem ?? rocket.recoverySystem,
          avionics: f.avionics ?? rocket.avionics,
          payload: f.payload ?? rocket.payload,
          staging: f.staging ?? rocket.staging,
          approvedForBroadcast: true,
          updatedAt: nowISO(),
        });
      }

      // attach the OpenRocket extraction — overrides specs with the real geometry
      // + flight sim, and powers the 3D / flight graphics
      if (sub.ork && rocket) {
        Object.assign(rocket, toRocketFields(sub.ork.extract), { updatedAt: nowISO() });
      }

      // Mint a shareable join code (teammates use it to request to join). Keep the
      // legacy two-word validationCode too, only for the resend-code email path.
      if (!team.joinCode) {
        const taken = s.teams.flatMap((t) => [t.joinCode, t.validationCode]).filter(Boolean) as string[];
        team.joinCode = generateValidationCode(taken);
      }
      if (!team.validationCode) team.validationCode = team.joinCode;

      // promote submission media — approving the submission IS the approval, so
      // these go live on broadcast immediately (no second per-image step)
      for (const m of sub.media) {
        const url = m.url ?? m.dataUrl;
        if (!url) continue;
        const mediaId = `media-${newId()}`;
        s.media.push({
          id: mediaId,
          ownerType: m.role === 'rocket_photo' ? 'rocket' : 'team',
          ownerId: m.role === 'rocket_photo' && rocket ? rocket.id : team.id,
          type: m.role,
          url,
          fileName: m.fileName,
          mimeType: m.mimeType,
          byteSize: m.byteSize,
          approvedForBroadcast: true,
          uploadedAt: nowISO(),
          uploadedBy: 'team-portal',
        });
        if (m.role === 'team_photo') team.teamPhotoId = mediaId;
        if (m.role === 'logo') team.logoId = mediaId;
        if (m.role === 'rocket_photo' && rocket) rocket.rocketPhotoId = mediaId;
      }

      team.registrationStatus = 'registered';
      if (!team.category) team.category = guessCategory(rocket);

      sub.status = 'approved';
      sub.reviewedAt = nowISO();
      sub.reviewedBy = reviewedBy;
      sub.targetTeamId = team.id;
      result = { teamId: team.id };
      s.audit.unshift({ id: newId(), at: nowISO(), actor: 'admin', action: 'portal.approve', detail: team.teamName });
    });
    return result;
  },
};

// ---------------------------------------------------------------------------
// Team self-service — code-gated edits a team makes from the portal.
// Validated against the team's two-word validation code (assigned at approval).
// ---------------------------------------------------------------------------

/** The simplified "where are we at" states a team sets from their phone. */
export type TeamLaunchStatus = 'queued' | 'on_deck' | 'at_pad' | 'launched' | 'recovered';

export const TeamSelfService = {
  rocketForTeam(teamId: string): Rocket | undefined {
    return store().get().rockets.find((r) => r.teamId === teamId);
  },

  /**
   * Move a team through its launch lifecycle (drives pads / flights / queue).
   * `voiceTs` is a clip's capture time: if an update for this team with a newer
   * capture time has already been applied, this (delayed) clip is ignored.
   */
  setLaunchStatus(
    teamId: string,
    status: TeamLaunchStatus,
    padId?: string,
    opts: { voiceTs?: string } = {},
  ): { ok: boolean; error?: string; stale?: boolean } {
    let res: { ok: boolean; error?: string; stale?: boolean } = { ok: true };
    store().update((s) => {
      const team = s.teams.find((t) => t.id === teamId);
      if (!team) {
        res = { ok: false, error: 'Team not found.' };
        return;
      }
      // sequencing: drop a delayed clip older than the last applied capture
      if (opts.voiceTs) {
        if (!s.voiceClock) s.voiceClock = {};
        const last = s.voiceClock[teamId];
        if (last && last >= opts.voiceTs) {
          res = { ok: false, stale: true, error: `superseded by a newer update (${last})` };
          return;
        }
        s.voiceClock[teamId] = opts.voiceTs;
      }
      const rocket = s.rockets.find((r) => r.teamId === teamId);
      const rocketId = rocket?.id ?? '';
      let a = s.assignments.find((x) => x.teamId === teamId);
      if (!a) {
        a = { id: `asn-${newId()}`, teamId, rocketId, status: 'waiting', updatedAt: nowISO() };
        s.assignments.push(a);
      }
      if (rocketId) a.rocketId = rocketId;
      const now = nowISO();

      switch (status) {
        case 'queued': {
          const max = Math.max(0, ...s.assignments.map((x) => x.queuePosition ?? 0));
          for (const p of s.pads) if (p.currentTeamId === teamId) emptyPad(p);
          a.status = 'queued';
          a.padId = undefined;
          if (a.queuePosition == null) a.queuePosition = max + 1;
          break;
        }
        case 'on_deck':
          a.status = 'on_deck';
          break;
        case 'at_pad': {
          if (!padId) {
            res = { ok: false, error: 'Choose a pad first.' };
            return;
          }
          const p = s.pads.find((x) => x.id === padId);
          if (!p) {
            res = { ok: false, error: 'That pad no longer exists.' };
            return;
          }
          if (p.currentTeamId && p.currentTeamId !== teamId) {
            res = { ok: false, error: `Pad ${p.label} is already taken — pick another.` };
            return;
          }
          // release any other pad this team was on
          for (const op of s.pads) {
            if (op.currentTeamId === teamId && op.id !== padId) {
              op.currentTeamId = undefined;
              op.currentRocketId = undefined;
              op.currentAssignmentId = undefined;
              op.status = 'open';
            }
          }
          a.status = 'assigned_to_pad';
          a.padId = padId;
          a.queuePosition = undefined;
          p.currentTeamId = teamId;
          p.currentRocketId = rocketId;
          p.currentAssignmentId = a.id;
          p.status = 'assigned';
          break;
        }
        case 'launched': {
          a.status = 'launched';
          const pad = a.padId ? s.pads.find((x) => x.id === a!.padId) : s.pads.find((x) => x.currentTeamId === teamId);
          if (pad) pad.status = 'launched';
          let f = s.flights.find((x) => x.teamId === teamId);
          if (!f) {
            f = {
              id: `flt-${newId()}`,
              teamId,
              rocketId,
              padId: a.padId,
              status: 'launched',
              launchTime: now,
              expectedAltitude: rocket?.expectedAltitude,
              expectedAltitudeFt: rocket?.expectedAltitudeFt,
              recoveryStatus: 'in_progress',
              createdAt: now,
              updatedAt: now,
            };
            s.flights.unshift(f);
          } else {
            f.status = 'launched';
            if (!f.launchTime) f.launchTime = now;
            f.recoveryStatus = f.recoveryStatus ?? 'in_progress';
            f.updatedAt = now;
          }
          break;
        }
        case 'recovered': {
          a.status = 'complete';
          let f = s.flights.find((x) => x.teamId === teamId);
          if (!f) {
            f = {
              id: `flt-${newId()}`,
              teamId,
              rocketId,
              status: 'recovered',
              recoveryStatus: 'recovered',
              createdAt: now,
              updatedAt: now,
            };
            s.flights.unshift(f);
          } else {
            f.status = 'recovered';
            f.recoveryStatus = 'recovered';
            f.updatedAt = now;
          }
          break;
        }
      }
      a.updatedAt = now;
    });
    if (res.ok) audit('team.selfStatus', `${teamId} → ${status}`, 'team');
    return res;
  },

  /** A team edits its own broadcast profile (never auto-approves images). */
  updateProfile(teamId: string, patch: Partial<Team>): void {
    store().update((s) => {
      const t = s.teams.find((x) => x.id === teamId);
      if (t) Object.assign(t, patch, { updatedAt: nowISO() });
    });
    audit('team.selfProfile', teamId, 'team');
  },

  updateRocket(teamId: string, patch: Partial<Rocket>): void {
    store().update((s) => {
      const r = s.rockets.find((x) => x.teamId === teamId);
      if (r) Object.assign(r, patch, { updatedAt: nowISO() });
    });
    audit('team.selfRocket', teamId, 'team');
  },

  /** Attach a team-uploaded image — goes live immediately (no review step). */
  addPhoto(
    teamId: string,
    asset: { type: MediaType; url: string; fileName?: string; mimeType?: string; byteSize?: number },
  ): MediaAsset {
    const ownerType: MediaAsset['ownerType'] = asset.type === 'rocket_photo' ? 'rocket' : 'team';
    let ownerId = teamId;
    if (asset.type === 'rocket_photo') {
      const r = store().get().rockets.find((x) => x.teamId === teamId);
      if (r) ownerId = r.id;
    }
    const media = MediaService.add({
      ownerType,
      ownerId,
      type: asset.type,
      url: asset.url,
      fileName: asset.fileName,
      mimeType: asset.mimeType,
      byteSize: asset.byteSize,
      approvedForBroadcast: true,
      uploadedBy: 'team-self',
    });
    audit('team.selfPhoto', `${teamId}:${asset.type}`, 'team');
    return media;
  },
};

// ---------------------------------------------------------------------------
// Lower-thirds — people / guest name graphics (interview manager)
// ---------------------------------------------------------------------------

const SLOT_ORDER: LowerThirdSlot[] = ['left', 'center', 'right'];

function ltState(s: { lowerThirds?: LowerThirdsState }): LowerThirdsState {
  if (!s.lowerThirds) s.lowerThirds = { people: [], onAir: false, updatedAt: nowISO() };
  return s.lowerThirds;
}

/** Keep slots in a stable left→center→right order so the graphic lays out predictably. */
function sortPeople(people: LowerThirdPerson[]): LowerThirdPerson[] {
  return [...people].sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot));
}

export const LowerThirdService = {
  /** Upsert the person in a slot (max one per slot). Empty name clears the slot. */
  setPerson(slot: LowerThirdSlot, patch: { name?: string; title?: string }): void {
    store().update((s) => {
      const lt = ltState(s);
      const name = (patch.name ?? lt.people.find((p) => p.slot === slot)?.name ?? '').trim();
      const others = lt.people.filter((p) => p.slot !== slot);
      if (!name) {
        lt.people = sortPeople(others);
      } else {
        const title = (patch.title ?? lt.people.find((p) => p.slot === slot)?.title)?.trim() || undefined;
        lt.people = sortPeople([...others, { slot, name, title }]);
      }
      lt.updatedAt = nowISO();
    });
    audit('lowerThird.setPerson', `${slot}: ${patch.name ?? ''}`);
  },

  /** Remove the person in a slot. */
  clearSlot(slot: LowerThirdSlot): void {
    store().update((s) => {
      const lt = ltState(s);
      lt.people = lt.people.filter((p) => p.slot !== slot);
      lt.updatedAt = nowISO();
    });
    audit('lowerThird.clearSlot', slot);
  },

  /** Replace the whole set (manual bulk edit / multi-person voice clip). */
  setAll(people: LowerThirdPerson[]): void {
    // dedupe by slot, last wins, drop blanks
    const bySlot = new Map<LowerThirdSlot, LowerThirdPerson>();
    for (const p of people) {
      const name = (p.name ?? '').trim();
      if (name) bySlot.set(p.slot, { slot: p.slot, name, title: p.title?.trim() || undefined });
    }
    store().update((s) => {
      const lt = ltState(s);
      lt.people = sortPeople([...bySlot.values()]);
      lt.updatedAt = nowISO();
    });
    audit('lowerThird.setAll', `${bySlot.size} people`);
  },

  clearAll(): void {
    store().update((s) => {
      const lt = ltState(s);
      lt.people = [];
      lt.updatedAt = nowISO();
    });
    audit('lowerThird.clearAll');
  },

  /** Toggle whether the graphic is live on the overlay. */
  setOnAir(onAir: boolean): void {
    store().update((s) => {
      const lt = ltState(s);
      lt.onAir = onAir;
      lt.updatedAt = nowISO();
    });
    audit('lowerThird.onAir', String(onAir));
  },
};

// ---------------------------------------------------------------------------
// Fees & payments (Phase 3)
// ---------------------------------------------------------------------------

export const FeeService = {
  create(partial: Partial<Fee>): Fee {
    const fee: Fee = {
      id: partial.id ?? `fee-${newId()}`,
      eventId: store().get().eventId,
      key: partial.key ?? `custom-${newId()}`,
      label: partial.label ?? 'Fee',
      amount: partial.amount ?? 0,
      currency: partial.currency ?? 'USD',
      dueDate: partial.dueDate,
      refundable: partial.refundable ?? true,
      refundDeadline: partial.refundDeadline,
      createdAt: nowISO(),
      updatedAt: nowISO(),
    };
    store().update((s) => {
      (s.fees ??= []).push(fee);
    });
    audit('fee.create', fee.label);
    return fee;
  },
  update(id: string, patch: Partial<Fee>): void {
    store().update((s) => {
      const fee = (s.fees ??= []).find((x) => x.id === id);
      if (fee) Object.assign(fee, patch, { updatedAt: nowISO() });
    });
  },
  remove(id: string): void {
    store().update((s) => {
      s.fees = (s.fees ?? []).filter((x) => x.id !== id);
    });
  },
};

export const PaymentService = {
  /** Record (or update) a team's payment for a fee. */
  record(teamId: string, feeKey: string, patch: Partial<Payment> = {}): Payment {
    const s0 = store().get();
    const fee = (s0.fees ?? []).find((x) => x.key === feeKey);
    const existing = (s0.payments ?? []).find((p) => p.teamId === teamId && p.feeKey === feeKey);
    const now = nowISO();
    const payment: Payment = existing
      ? { ...existing, ...patch, updatedAt: now, paidAt: patch.status === 'paid' ? (existing.paidAt ?? now) : existing.paidAt }
      : {
          id: `pay-${newId()}`,
          eventId: s0.eventId,
          teamId,
          feeKey,
          feeId: fee?.id,
          amount: patch.amount ?? fee?.amount ?? 0,
          status: patch.status ?? 'unpaid',
          method: patch.method,
          paidAt: patch.status === 'paid' ? now : undefined,
          provider: patch.provider ?? 'manual',
          providerRef: patch.providerRef,
          notes: patch.notes,
          createdAt: now,
          updatedAt: now,
        };
    // payments is a PRESERVE table — write per-row so the whole-state PUT can't
    // clobber a Stripe-webhook update, and mirror locally without re-persisting.
    void postEntity('payments', payment);
    store().update((s) => {
      const arr = (s.payments ??= []);
      const i = arr.findIndex((p) => p.id === payment.id);
      if (i >= 0) arr[i] = payment;
      else arr.push(payment);
    }, { persistServer: false });
    audit('payment.record', `${teamId} · ${feeKey} · ${patch.status ?? payment.status}`);
    return payment;
  },
  setStatus(teamId: string, feeKey: string, status: PaymentStatus): void {
    this.record(teamId, feeKey, { status, ...(status === 'refunded' ? { refundedAt: nowISO() } : {}) });
  },
};

// ---------------------------------------------------------------------------
// Accounts (global tables — written via /api/db, outside per-event state)
// ---------------------------------------------------------------------------

export const UserService = {
  async list(): Promise<User[]> {
    return listEntity<User>('users');
  },
  async upsert(partial: Partial<User> & { email: string }): Promise<User> {
    const user: User = {
      id: partial.id ?? `usr-${newId()}`,
      email: partial.email.toLowerCase(),
      displayName: partial.displayName,
      kind: partial.kind ?? 'org',
      authProvider: partial.authProvider ?? 'local',
      externalId: partial.externalId,
      active: partial.active ?? true,
      createdAt: partial.createdAt ?? nowISO(),
      lastLoginAt: partial.lastLoginAt,
    };
    return postEntity('users', user);
  },
};

export const MembershipService = {
  async add(partial: Omit<Membership, 'id' | 'createdAt'> & { id?: string }): Promise<Membership> {
    const m: Membership = { id: partial.id ?? `mem-${newId()}`, createdAt: nowISO(), ...partial } as Membership;
    return postEntity('memberships', m);
  },
  async grant(
    userId: string,
    role: Role,
    opts: { eventId?: string | null; teamId?: string; status?: 'active' | 'pending' } = {},
  ): Promise<Membership> {
    return this.add({ userId, role, eventId: opts.eventId ?? store().get().eventId, teamId: opts.teamId, status: opts.status });
  },
  /** Captain confirms a pending member. */
  async confirm(id: string): Promise<Membership> {
    return patchEntity<Membership>('memberships', id, { status: 'active' });
  },
  async setRole(id: string, role: Role): Promise<Membership> {
    return patchEntity<Membership>('memberships', id, { role });
  },
  async revoke(id: string): Promise<void> {
    return deleteEntity('memberships', id);
  },
  /** All memberships for a team (global list, filtered client-side). */
  async listForTeam(teamId: string): Promise<Membership[]> {
    const all = await listEntity<Membership>('memberships');
    return all.filter((m) => m.teamId === teamId);
  },
  async listAll(): Promise<Membership[]> {
    return listEntity<Membership>('memberships');
  },
  /** Memberships that apply to an event: an exact match or a platform-global one. */
  async listForEvent(eventId: string): Promise<Membership[]> {
    const all = await this.listAll();
    return all.filter((m) => m.eventId == null || m.eventId === eventId);
  },
};

// ---------------------------------------------------------------------------
// Team invites (global entity) — a captain invites teammates by email
// ---------------------------------------------------------------------------

export const InviteService = {
  async create(input: { teamId: string; email: string; role?: TeamRole; invitedBy?: { userId?: string; name?: string } }): Promise<TeamInvite> {
    const invite: TeamInvite = {
      id: `inv-${newId()}`,
      eventId: store().get().eventId,
      teamId: input.teamId,
      email: input.email.trim().toLowerCase(),
      role: input.role ?? 'teamMember',
      token: (crypto?.randomUUID?.() ?? `${newId()}-${newId()}`).replace(/-/g, ''),
      status: 'pending',
      invitedByUserId: input.invitedBy?.userId,
      invitedByName: input.invitedBy?.name,
      createdAt: nowISO(),
    };
    return postEntity('invites', invite);
  },
  async listForTeam(teamId: string): Promise<TeamInvite[]> {
    const all = await listEntity<TeamInvite>('invites');
    return all.filter((i) => i.teamId === teamId);
  },
  async revoke(id: string): Promise<TeamInvite> {
    return patchEntity<TeamInvite>('invites', id, { status: 'revoked' });
  },
};

// ---------------------------------------------------------------------------
// Team roster — join the global memberships + users for a team's dashboard
// ---------------------------------------------------------------------------

export interface TeamMemberAccount {
  membership: Membership;
  user?: User;
}

export const TeamAccountService = {
  async roster(teamId: string): Promise<TeamMemberAccount[]> {
    const [memberships, users] = await Promise.all([
      MembershipService.listForTeam(teamId),
      listEntity<User>('users'),
    ]);
    const byId = new Map(users.map((u) => [u.id, u]));
    return memberships
      .filter((m) => m.role === 'teamCaptain' || m.role === 'teamMember')
      .map((membership) => ({ membership, user: byId.get(membership.userId) }));
  },
};

// ---------------------------------------------------------------------------
// Waivers — every attendee must sign the IREC release to participate.
// Stored per-membership (doc-only), so no new table.
// ---------------------------------------------------------------------------

export const WaiverService = {
  /** Sign (or clear) a member's waiver. Returns the updated membership. */
  async sign(membershipId: string, signed = true): Promise<Membership> {
    return patchEntity<Membership>('memberships', membershipId, { waiverSignedAt: signed ? nowISO() : undefined });
  },
};

// ---------------------------------------------------------------------------
// Registration — ties a captain account to an approved team
// ---------------------------------------------------------------------------

/** Ensure a team has a shareable join code, minting one if absent. Returns the code. */
export function ensureJoinCode(teamId: string): string | undefined {
  const s = store().get();
  const team = s.teams.find((t) => t.id === teamId);
  if (!team) return undefined;
  if (team.joinCode) return team.joinCode;
  return regenerateJoinCode(teamId);
}

/** Mint a fresh unique join code (rotates an existing one). */
export function regenerateJoinCode(teamId: string): string | undefined {
  const s = store().get();
  const team = s.teams.find((t) => t.id === teamId);
  if (!team) return undefined;
  const taken = s.teams.filter((t) => t.id !== teamId).map((t) => t.joinCode).filter(Boolean) as string[];
  const code = generateValidationCode(taken);
  TeamService.update(teamId, { joinCode: code });
  return code;
}

export const RegistrationService = {
  /**
   * Ensure a team has a captain account + active membership (from its contact
   * email) and a shareable join code. Idempotent — skips creating a duplicate
   * captain membership if one already exists.
   */
  async ensureCaptain(teamId: string): Promise<void> {
    const s = store().get();
    const team = s.teams.find((t) => t.id === teamId);
    const email = team?.contact?.email;
    if (!team) return;
    ensureJoinCode(teamId);
    if (!email) return;
    const user = await UserService.upsert({ email, displayName: team.contact?.name, kind: 'team' });
    const existing = (await MembershipService.listForTeam(teamId)).find(
      (m) => m.userId === user.id && m.role === 'teamCaptain',
    );
    if (!existing) {
      await MembershipService.grant(user.id, 'teamCaptain', { eventId: s.eventId, teamId, status: 'active' });
    } else if (existing.status === 'pending') {
      await MembershipService.confirm(existing.id);
    }
    TeamService.update(teamId, { registeredByUserId: user.id, registrationStatus: 'registered' });
  },
  /** Backfill: ensure every approved team has a captain account + join code. */
  async ensureAllCaptains(): Promise<{ processed: number }> {
    const teams = store().get().teams.filter((t) => t.approvedForBroadcast || t.registrationStatus === 'registered');
    for (const t of teams) {
      // eslint-disable-next-line no-await-in-loop
      await this.ensureCaptain(t.id);
    }
    return { processed: teams.length };
  },
  /** Mark a team withdrawn (refund handled per the fee schedule's deadline). */
  withdraw(teamId: string): void {
    TeamService.update(teamId, { registrationStatus: 'withdrawn', active: false });
    audit('team.withdraw', teamId, 'admin', teamId);
  },

  reinstate(teamId: string): void {
    TeamService.update(teamId, { registrationStatus: 'registered', active: true });
    audit('team.reinstate', teamId, 'admin', teamId);
  },
};

// ---------------------------------------------------------------------------
// Demo seeding — a roster of judges (+ a few org accounts) for the demo
// ---------------------------------------------------------------------------

/**
 * Create the DEMO_JUDGES roster as real users + memberships in the given event.
 * Idempotent via deterministic ids. Works in the deployed app (accounts are
 * global, outside EventState, so the state-seed script can't create them).
 */
export async function seedDemoJudges(eventId: string): Promise<{ created: number }> {
  let created = 0;
  for (const entry of DEMO_JUDGES) {
    const slug = demoSlug(entry.email);
    const role: Role = entry.role ?? 'judge';
    // eslint-disable-next-line no-await-in-loop
    const user = await UserService.upsert({ id: `usr-demo-${slug}`, email: entry.email, displayName: entry.displayName, kind: 'org' });
    // eslint-disable-next-line no-await-in-loop
    await MembershipService.add({
      id: `mem-demo-${slug}`,
      userId: user.id,
      role,
      eventId: role === 'superAdmin' ? null : eventId,
      status: 'active',
    });
    created += 1;
  }
  return { created };
}
