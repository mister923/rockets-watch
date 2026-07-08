import { getEventStore, newId, nowISO } from './EventStore';
import { toRocketFields } from '../ork/toRocketRecord';
import { generateValidationCode, normalizeCode } from './validationCode';
import { guessCategory } from './categories';
import { authHeader } from '../lib/auth';
import type {
  AssignmentStatus,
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
  User,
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
  const res = await fetch(`${apiBase()}/api/db/${entity}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader() },
    body: JSON.stringify(row),
  });
  if (!res.ok) throw new Error(`Could not save ${entity} (${res.status})`);
  const data = (await res.json()) as { ok?: boolean; row?: T; error?: string };
  if (!data.ok) throw new Error(data.error || `Could not save ${entity}`);
  return data.row ?? row;
}

async function deleteEntity(entity: string, id: string): Promise<void> {
  const res = await fetch(`${apiBase()}/api/db/${entity}/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { ...authHeader() } });
  if (!res.ok) throw new Error(`Could not delete ${entity} (${res.status})`);
  const data = (await res.json()) as { ok?: boolean; error?: string };
  if (!data.ok) throw new Error(data.error || `Could not delete ${entity}`);
}

function audit(action: string, detail?: string, actor = 'admin') {
  store().update((s) => {
    s.audit.unshift({ id: newId(), at: nowISO(), actor, action, detail });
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
    const rocket: Rocket = {
      id: partial.id ?? `rkt-${newId()}`,
      teamId,
      rocketName: partial.rocketName ?? 'NEW ROCKET',
      modelUrl: partial.modelUrl,
      rocketPhotoId: partial.rocketPhotoId,
      expectedAltitude: partial.expectedAltitude ?? '10,000 FT',
      expectedAltitudeFt: partial.expectedAltitudeFt,
      motorClass: partial.motorClass,
      motorType: partial.motorType,
      length: partial.length,
      diameter: partial.diameter,
      weight: partial.weight,
      propellantMass: partial.propellantMass,
      recoverySystem: partial.recoverySystem,
      avionics: partial.avionics,
      payload: partial.payload,
      staging: partial.staging,
      notes: partial.notes,
      approvedForBroadcast: partial.approvedForBroadcast ?? false,
      createdAt: nowISO(),
      updatedAt: nowISO(),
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
      if (p.currentAssignmentId) {
        const a = s.assignments.find((x) => x.id === p.currentAssignmentId);
        if (a) {
          a.padId = undefined;
          a.status = 'waiting';
          a.updatedAt = nowISO();
        }
      }
      p.currentTeamId = undefined;
      p.currentRocketId = undefined;
      p.currentAssignmentId = undefined;
      p.status = 'open';
      p.note = undefined;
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

export const LaunchService = {
  /** Record a launch from a pad — creates a flight and frees the pad. */
  launchFromPad(padId: string): Flight | null {
    let created: Flight | null = null;
    store().update((s) => {
      const p = s.pads.find((x) => x.id === padId);
      if (!p?.currentTeamId || !p.currentRocketId) return;
      const rocket = s.rockets.find((r) => r.id === p.currentRocketId);
      const flight: Flight = {
        id: `flt-${newId()}`,
        teamId: p.currentTeamId,
        rocketId: p.currentRocketId,
        padId,
        status: 'launched',
        launchTime: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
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
      if (f) Object.assign(f, patch, { updatedAt: nowISO() });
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

  setStatus(id: string, status: PortalSubmission['status'], note?: string): void {
    store().update((s) => {
      const sub = s.submissions.find((x) => x.id === id);
      if (sub) {
        sub.status = status;
        sub.reviewedAt = nowISO();
        sub.reviewNote = note;
      }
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
  approve(id: string): { teamId: string } | null {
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

      // assign a unique two-word self-service code on first approval
      if (!team.validationCode) {
        team.validationCode = generateValidationCode(s.teams.map((t) => t.validationCode).filter(Boolean) as string[]);
      }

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

function clock(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const TeamSelfService = {
  /** Verify a team number + validation code. Returns the team or null. */
  authenticate(teamNumber: string, code: string): Team | null {
    const norm = normalizeCode(code);
    if (!norm) return null;
    const wanted = String(teamNumber).trim().replace(/^#/, '');
    const t = store()
      .get()
      .teams.find(
        (x) =>
          String(x.teamNumber).trim() === wanted &&
          !!x.validationCode &&
          normalizeCode(x.validationCode) === norm,
      );
    return t ?? null;
  },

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
              launchTime: clock(),
              expectedAltitude: rocket?.expectedAltitude,
              expectedAltitudeFt: rocket?.expectedAltitudeFt,
              recoveryStatus: 'in_progress',
              createdAt: now,
              updatedAt: now,
            };
            s.flights.unshift(f);
          } else {
            f.status = 'launched';
            if (!f.launchTime) f.launchTime = clock();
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
    let payment: Payment | undefined = (s0.payments ?? []).find((p) => p.teamId === teamId && p.feeKey === feeKey);
    const now = nowISO();
    if (!payment) {
      payment = {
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
      store().update((s) => {
        (s.payments ??= []).push(payment!);
      });
    } else {
      store().update((s) => {
        const p = (s.payments ??= []).find((x) => x.id === payment!.id);
        if (p) Object.assign(p, patch, { updatedAt: now, paidAt: patch.status === 'paid' ? (p.paidAt ?? now) : p.paidAt });
      });
    }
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
  async grant(userId: string, role: Role, opts: { eventId?: string | null; teamId?: string } = {}): Promise<Membership> {
    return this.add({ userId, role, eventId: opts.eventId ?? store().get().eventId, teamId: opts.teamId });
  },
};

// ---------------------------------------------------------------------------
// Registration — ties a captain account to an approved team
// ---------------------------------------------------------------------------

export const RegistrationService = {
  /** Ensure a team has a captain account + membership, from its contact email. */
  async ensureCaptain(teamId: string): Promise<void> {
    const s = store().get();
    const team = s.teams.find((t) => t.id === teamId);
    const email = team?.contact?.email;
    if (!team || !email) return;
    const user = await UserService.upsert({ email, displayName: team.contact?.name, kind: 'team' });
    await MembershipService.grant(user.id, 'teamCaptain', { eventId: s.eventId, teamId });
    TeamService.update(teamId, { registeredByUserId: user.id, registrationStatus: 'registered' });
  },
  /** Mark a team withdrawn (refund handled per the fee schedule's deadline). */
  withdraw(teamId: string): void {
    TeamService.update(teamId, { registrationStatus: 'withdrawn', active: false });
    audit('team.withdraw', teamId);
  },
};
