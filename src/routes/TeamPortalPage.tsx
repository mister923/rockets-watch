import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useEventState } from '../eventData/useEventState';
import { MediaService, PortalService, TeamSelfService, type TeamLaunchStatus } from '../eventData/services';
import { extractOrk, toRocketFields } from '../ork';
import { padsByGroup } from '../eventData/pads';
import { CATEGORIES, categoryLabel } from '../eventData/categories';
import type { PortalOrkUpload } from '../eventData/types';
import { OrkPaintEditor } from '../graphics3d/OrkPaintEditor';
import { putFile } from '../lib/fileStore';
import { TeamSelect } from '../components/TeamSelect';
import { TeamCheckpoints } from './portal/TeamCheckpoints';
import { TeamScorePanel } from './portal/TeamScorePanel';
import { RocketStatePanel } from './portal/RocketStatePanel';
import { TeamCollaborationPanel } from './portal/TeamCollaborationPanel';
import { MySubmissionsPanel } from './portal/MySubmissionsPanel';
import { TeamInbox } from './portal/TeamInbox';
import { TeamFeesPanel } from './portal/TeamFeesPanel';
import { MediaChallengesPanel } from './portal/MediaChallengesPanel';
import { TeamAccountService, type TeamMemberAccount } from '../eventData/services';
import { useAuth } from '../lib/auth';
import { NOT_KEPT, wasKept } from '../lib/wasKept';
import { useActiveEvent } from '../eventData/ActiveEventProvider';
import { membershipsForEvent } from '../eventData/roles';
import type {
  MediaType,
  PortalSubmissionFields,
  PortalSubmissionMedia,
  TeamMember,
  Team,
  Rocket,
  LaunchPad,
  PadGroup,
} from '../eventData/types';
import '../styles/teamPortal.css';

// ---------------------------------------------------------------------------
// Local form state — mirrors PortalSubmissionFields plus media + claim target.
// ---------------------------------------------------------------------------

const EMPTY_FIELDS: PortalSubmissionFields = {
  primaryColor: '#2979ff',
  secondaryColor: '#e3f2ff',
  accentColor: '#00e5ff',
  social: {},
  members: [],
};

/** Read + validate one image File → a PortalSubmissionMedia, or null on reject. */
async function readMedia(file: File, role: MediaType): Promise<PortalSubmissionMedia | null> {
  const err = MediaService.validate({ type: file.type, size: file.size });
  if (err) {
    window.alert(err);
    return null;
  }
  const stored = await putFile(file, file.name, 'image');
  if (!stored) {
    window.alert('Could not upload that image. Please try again before submitting.');
    return null;
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  return {
    id: crypto.randomUUID(),
    role,
    fileName: file.name,
    mimeType: file.type,
    byteSize: file.size,
    dataUrl,
    url: stored.url,
  };
}

function mediaSrc(m?: PortalSubmissionMedia): string {
  return m?.dataUrl ?? m?.url ?? '';
}

function cleanText(value?: string): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

type PortalMode = 'submit' | 'manage';
type SubmitTab = 'team' | 'rocket' | 'review';

// ===========================================================================
// Top-level page: choose Submit (new/claim) vs Manage (code-gated self-service)
// ===========================================================================

export function TeamPortalPage() {
  // A signed-in team member lands on their dashboard; new/returning submitters
  // start on the submit-and-claim flow.
  const [mode, setMode] = useState<PortalMode>(() => {
    try {
      const q = new URLSearchParams(window.location.search);
      // An invite link or ?tab=manage, or an existing session, opens the dashboard.
      if (q.get('tab') === 'manage' || q.get('invite')) return 'manage';
      return localStorage.getItem('rw-auth-token') ? 'manage' : 'submit';
    } catch {
      return 'submit';
    }
  });
  return (
    <div className="portal-page">
      <header className="portal-hero">
        <div className="portal-hero-inner">
          <p className="portal-kicker">ROCKETS.WATCH · TEAM PORTAL</p>
          <h1>Your team on the broadcast</h1>
          <p className="portal-lede">
            Submit your team for review, or — once you're approved — sign in to manage your rocket, submissions, checkpoints and judge feedback in one place.
          </p>
          <div className="portal-modeswitch">
            <button className={mode === 'submit' ? 'on' : ''} onClick={() => setMode('submit')}>
              Submit / claim a team
            </button>
            <button className={mode === 'manage' ? 'on' : ''} onClick={() => setMode('manage')}>
              Manage your team
            </button>
          </div>
        </div>
      </header>
      {mode === 'submit' ? <SubmitFlow /> : <ManageFlow />}
    </div>
  );
}

// ===========================================================================
// SUBMIT FLOW — new submission / claim, tabbed Team info | Rocket info | Review
// ===========================================================================

function SubmitFlow() {
  const state = useEventState();
  const [tab, setTab] = useState<SubmitTab>('team');
  const [fields, setFields] = useState<PortalSubmissionFields>({ ...EMPTY_FIELDS });
  const [media, setMedia] = useState<PortalSubmissionMedia[]>([]);
  const [targetTeamId, setTargetTeamId] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [submitBusy, setSubmitBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [ork, setOrk] = useState<PortalOrkUpload | null>(null);
  const [orkError, setOrkError] = useState<string | null>(null);
  const [orkBusy, setOrkBusy] = useState(false);
  const selectedTeam = targetTeamId ? state.teams.find((t) => t.id === targetTeamId) : undefined;
  const selectedRocket = targetTeamId ? state.rockets.find((r) => r.teamId === targetTeamId) : undefined;
  const hasExistingRocketInfo = !!selectedRocket && !!(selectedRocket.ork || selectedRocket.orkFileUrl || selectedRocket.rocketName);
  const effectiveTeamName = cleanText(fields.teamName) ?? selectedTeam?.teamName;
  const hasRecipientEmail =
    !!cleanText(fields.contactEmail) || (fields.members ?? []).some((m) => !!cleanText(m.email));
  const needsOrkUpload = !hasExistingRocketInfo;

  // OpenRocket upload (required) — parse client-side + prefill the rocket fields
  const onOrk = async (file: File | null) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.ork')) {
      setOrkError('Please upload an OpenRocket .ork file.');
      return;
    }
    setOrkBusy(true);
    setOrkError(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const extract = extractOrk(bytes, file.name);
      const stored = await putFile(file, file.name, 'ork');
      setOrk({ fileName: file.name, sizeBytes: file.size, extract, fileKey: stored?.key, fileUrl: stored?.url });
      // Auto-fill every rocket field the .ork gives us — same mapping the broadcast
      // record uses — keeping any value the file doesn't supply.
      const rf = toRocketFields(extract);
      setFields((f) => ({
        ...f,
        rocketName: rf.rocketName ?? f.rocketName,
        expectedAltitude: rf.expectedAltitude ?? f.expectedAltitude,
        motorClass: rf.motorClass ?? f.motorClass,
        motorType: rf.motorType ?? f.motorType,
        length: rf.length ?? f.length,
        diameter: rf.diameter ?? f.diameter,
        weight: rf.weight ?? f.weight,
        propellantMass: rf.propellantMass ?? f.propellantMass,
        recoverySystem: rf.recoverySystem ?? f.recoverySystem,
        staging: rf.staging ?? f.staging,
      }));
    } catch (e) {
      setOrk(null);
      setOrkError(e instanceof Error ? e.message : 'Could not read that .ork file.');
    } finally {
      setOrkBusy(false);
    }
  };

  const set = <K extends keyof PortalSubmissionFields>(key: K, value: PortalSubmissionFields[K]) =>
    setFields((f) => ({ ...f, [key]: value }));
  const setSocial = (key: keyof NonNullable<PortalSubmissionFields['social']>, value: string) =>
    setFields((f) => ({ ...f, social: { ...f.social, [key]: value } }));

  const members: TeamMember[] = fields.members ?? [];
  const setMember = (i: number, patch: Partial<TeamMember>) =>
    setFields((f) => {
      const next = [...(f.members ?? [])];
      next[i] = { ...next[i], ...patch };
      return { ...f, members: next };
    });
  const addMember = () => setFields((f) => ({ ...f, members: [...(f.members ?? []), { name: '', role: '' }] }));
  const removeMember = (i: number) => setFields((f) => ({ ...f, members: (f.members ?? []).filter((_, j) => j !== i) }));

  const onUpload = async (file: File | null, role: MediaType) => {
    if (!file) return;
    const m = await readMedia(file, role);
    if (!m) return;
    setMedia((list) => (role === 'other' ? [...list, m] : [...list.filter((x) => x.role !== role), m]));
  };
  const removeMedia = (id: string) => setMedia((list) => list.filter((m) => m.id !== id));
  const mediaFor = (role: MediaType) => media.find((m) => m.role === role);
  const others = media.filter((m) => m.role === 'other');

  const onClaimTeam = (id?: string) => {
    setTargetTeamId(id ?? '');
    if (!id) return;
    const team = state.teams.find((t) => t.id === id);
    const rocket = state.rockets.find((r) => r.teamId === id);
    if (!team) return;
    setFields((f) => ({
      ...f,
      teamNumber: team.teamNumber ?? f.teamNumber,
      teamName: team.teamName ?? f.teamName,
      universityName: team.universityName ?? f.universityName,
      city: team.city ?? f.city,
      state: team.state ?? f.state,
      country: team.country ?? f.country,
      division: team.division ?? f.division,
      category: team.category ?? f.category,
      funFact: team.funFact ?? f.funFact,
      bio: team.bio ?? f.bio,
      primaryColor: team.primaryColor ?? f.primaryColor,
      secondaryColor: team.secondaryColor ?? f.secondaryColor,
      accentColor: team.accentColor ?? f.accentColor,
      social: team.social ?? f.social,
      rocketName: rocket?.rocketName ?? f.rocketName,
      expectedAltitude: rocket?.expectedAltitude ?? f.expectedAltitude,
      motorClass: rocket?.motorClass ?? f.motorClass,
      motorType: rocket?.motorType ?? f.motorType,
      length: rocket?.length ?? f.length,
      diameter: rocket?.diameter ?? f.diameter,
      weight: rocket?.weight ?? f.weight,
      propellantMass: rocket?.propellantMass ?? f.propellantMass,
      recoverySystem: rocket?.recoverySystem ?? f.recoverySystem,
      avionics: rocket?.avionics ?? f.avionics,
      payload: rocket?.payload ?? f.payload,
      staging: rocket?.staging ?? f.staging,
    }));
  };

  const paintOrk = (componentId: string, hex: string) => {
    setOrk((prev) => {
      if (!prev) return prev;
      const c = prev.extract.rocket.components.find((x) => x.id === componentId);
      if (c) c.appearance = { color: hex, shine: c.appearance?.shine ?? 0.35 };
      return { ...prev };
    });
  };

  const reset = () => {
    setFields({ ...EMPTY_FIELDS, members: [] });
    setMedia([]);
    setTargetTeamId('');
    setOrk(null);
    setOrkError(null);
    setTab('team');
  };

  const hasSelfie = !!mediaFor('rep_selfie');

  const onSubmit = async () => {
    if (!effectiveTeamName) {
      window.alert('Please enter your team name (Team info tab) before submitting.');
      setTab('team');
      return;
    }
    if (!hasRecipientEmail) {
      window.alert('Please enter at least one current email so we can send or resend your team code.');
      setTab('team');
      return;
    }
    if (!hasSelfie) {
      window.alert('A team-rep selfie with your event badge clearly in the shot is required. Add it under Team info → Verification.');
      setTab('team');
      return;
    }
    if (needsOrkUpload && !ork) {
      window.alert('An OpenRocket (.ork) file is required — upload it under Rocket info.');
      setTab('rocket');
      return;
    }
    const storedMedia: PortalSubmissionMedia[] = [];
    for (const m of media) {
      const url = m.url;
      if (!url) {
        window.alert(`Please re-upload ${m.fileName}; it was not saved to the server.`);
        return;
      }
      storedMedia.push({
        id: m.id,
        role: m.role,
        fileName: m.fileName,
        mimeType: m.mimeType,
        byteSize: m.byteSize,
        url,
      });
    }
    const cleanMembers = (fields.members ?? [])
      .map((m) => ({
        name: m.name.trim(),
        role: cleanText(m.role),
        email: cleanText(m.email),
      }))
      .filter((m) => m.name || m.email);
    const social = fields.social ?? {};
    const cleanSocial: NonNullable<PortalSubmissionFields['social']> = {};
    (['twitter', 'instagram', 'website', 'tiktok'] as const).forEach((k) => {
      const v = social[k];
      if (v && v.trim()) cleanSocial[k] = v.trim();
    });
    const submissionFields: PortalSubmissionFields = {
      teamNumber: cleanText(fields.teamNumber) ?? selectedTeam?.teamNumber,
      teamName: cleanText(fields.teamName) ?? selectedTeam?.teamName,
      universityName: cleanText(fields.universityName) ?? selectedTeam?.universityName,
      city: cleanText(fields.city) ?? selectedTeam?.city,
      state: cleanText(fields.state) ?? selectedTeam?.state,
      country: cleanText(fields.country) ?? selectedTeam?.country,
      division: cleanText(fields.division) ?? selectedTeam?.division,
      category: cleanText(fields.category) ?? selectedTeam?.category,
      rocketName: cleanText(fields.rocketName) ?? selectedRocket?.rocketName,
      expectedAltitude: cleanText(fields.expectedAltitude) ?? selectedRocket?.expectedAltitude,
      motorClass: cleanText(fields.motorClass) ?? selectedRocket?.motorClass,
      motorType: cleanText(fields.motorType) ?? selectedRocket?.motorType,
      length: cleanText(fields.length) ?? selectedRocket?.length,
      diameter: cleanText(fields.diameter) ?? selectedRocket?.diameter,
      weight: cleanText(fields.weight) ?? selectedRocket?.weight,
      propellantMass: cleanText(fields.propellantMass) ?? selectedRocket?.propellantMass,
      recoverySystem: cleanText(fields.recoverySystem) ?? selectedRocket?.recoverySystem,
      avionics: cleanText(fields.avionics) ?? selectedRocket?.avionics,
      payload: cleanText(fields.payload) ?? selectedRocket?.payload,
      staging: cleanText(fields.staging) ?? selectedRocket?.staging,
      funFact: cleanText(fields.funFact) ?? selectedTeam?.funFact,
      bio: cleanText(fields.bio) ?? selectedTeam?.bio,
      primaryColor: cleanText(fields.primaryColor) ?? selectedTeam?.primaryColor ?? EMPTY_FIELDS.primaryColor,
      secondaryColor: cleanText(fields.secondaryColor) ?? selectedTeam?.secondaryColor ?? EMPTY_FIELDS.secondaryColor,
      accentColor: cleanText(fields.accentColor) ?? selectedTeam?.accentColor ?? EMPTY_FIELDS.accentColor,
      contactName: cleanText(fields.contactName),
      contactEmail: cleanText(fields.contactEmail),
      freeform: cleanText(fields.freeform),
      social: Object.keys(cleanSocial).length > 0 ? cleanSocial : selectedTeam?.social,
      members: cleanMembers.length > 0 ? cleanMembers : undefined,
    };
    setSubmitBusy(true);
    setSubmitError(null);
    try {
      await PortalService.submit({
        fields: submissionFields,
        media: storedMedia,
        targetTeamId: targetTeamId || undefined,
        ork: ork ?? undefined,
      });
      setSubmitted(true);
      reset();
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : 'Could not save your submission. Please try again.');
    } finally {
      setSubmitBusy(false);
    }
  };

  if (submitted) {
    return (
      <main className="portal-main">
        <div className="portal-success">
          <div className="portal-check">✓</div>
          <h1>Submitted for review — thank you!</h1>
          <p>
            We'll review your information before anything appears on the broadcast. Once approved, you'll get
            an email with your <strong>team code</strong> — use it under <strong>“Manage your team”</strong> to update
            your live status and info any time.
          </p>
          <button className="portal-btn primary" onClick={() => setSubmitted(false)}>
            Submit another team
          </button>
        </div>
      </main>
    );
  }

  const selfie = mediaFor('rep_selfie');

  return (
    <main
      className="portal-main"
      style={
        {
          '--p-primary': fields.primaryColor,
          '--p-secondary': fields.secondaryColor,
          '--p-accent': fields.accentColor,
        } as CSSProperties
      }
    >
      <div className="portal-banner">
        <strong>Reviewed before broadcast.</strong> Everything you submit is checked first. Nothing goes
        on air automatically.
      </div>

      <nav className="portal-tabs">
        <button className={tab === 'team' ? 'on' : ''} onClick={() => setTab('team')}>
          1 · Team info
        </button>
        <button className={tab === 'rocket' ? 'on' : ''} onClick={() => setTab('rocket')}>
          2 · Rocket info
        </button>
        <button className={tab === 'review' ? 'on' : ''} onClick={() => setTab('review')}>
          3 · Review &amp; submit
        </button>
      </nav>

      {/* ============================ TEAM INFO ============================ */}
      {tab === 'team' && (
        <>
          {/* Verification selfie (required) */}
          <section className="portal-card portal-verify">
            <h2>
              Verification selfie <span className="portal-req">REQUIRED</span>
            </h2>
            <p className="portal-help">
              To claim a team we need a quick selfie of a team rep with their <strong>event badge clearly visible in
              the shot</strong>. This confirms a real team member is making the submission.
            </p>
            <div className="portal-upload">
              {selfie ? (
                <div className="portal-preview">
                  <img src={mediaSrc(selfie)} alt="Team rep selfie with badge" />
                  <button type="button" className="portal-btn ghost" onClick={() => removeMedia(selfie.id)}>
                    Remove
                  </button>
                </div>
              ) : (
                <div className="portal-placeholder">No selfie yet — badge must be readable</div>
              )}
              <input type="file" accept="image/*" capture="user" onChange={(e) => onUpload(e.target.files?.[0] ?? null, 'rep_selfie')} />
            </div>
          </section>

          {/* Claim existing team */}
          <section className="portal-card">
            <h2>Claiming an existing team?</h2>
            <p className="portal-help">
              If your team is already on the roster, pick it here so your update attaches to it. Otherwise leave as “New
              team”.
            </p>
            <label className="portal-field">
              <span>Existing team</span>
              <TeamSelect
                teams={state.teams}
                value={targetTeamId || undefined}
                noneLabel="New team (not on roster yet)"
                onChange={onClaimTeam}
              />
            </label>
            {selectedTeam && (
              <p className="portal-help">
                We already have roster data for {selectedTeam.teamName}. Update anything that is wrong, or leave it
                as-is. Add a current contact email below so staff can send or resend your team code.
              </p>
            )}
          </section>

          {/* Team */}
          <section className="portal-card">
            <h2>Team</h2>
            <div className="portal-grid">
              <label className="portal-field">
                <span>Team name *</span>
                <input value={fields.teamName ?? ''} onChange={(e) => set('teamName', e.target.value)} placeholder="e.g. Skyward" />
              </label>
              <label className="portal-field">
                <span>Team number</span>
                <input value={fields.teamNumber ?? ''} onChange={(e) => set('teamNumber', e.target.value)} placeholder="e.g. 142" />
              </label>
              <label className="portal-field">
                <span>University / organisation</span>
                <input value={fields.universityName ?? ''} onChange={(e) => set('universityName', e.target.value)} />
              </label>
              <label className="portal-field">
                <span>City</span>
                <input value={fields.city ?? ''} onChange={(e) => set('city', e.target.value)} />
              </label>
              <label className="portal-field">
                <span>State / region</span>
                <input value={fields.state ?? ''} onChange={(e) => set('state', e.target.value)} />
              </label>
              <label className="portal-field">
                <span>Country</span>
                <input value={fields.country ?? ''} onChange={(e) => set('country', e.target.value)} />
              </label>
              <label className="portal-field">
                <span>Division</span>
                <input value={fields.division ?? ''} onChange={(e) => set('division', e.target.value)} placeholder="e.g. 30K COTS" />
              </label>
              <label className="portal-field">
                <span>Category</span>
                <select value={CATEGORIES.some((c) => c.id === fields.category) ? fields.category : ''} onChange={(e) => set('category', e.target.value)}>
                  <option value="">Not sure yet</option>
                  {CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>{categoryLabel(c.id)}</option>
                  ))}
                </select>
              </label>
            </div>
          </section>

          {/* Colours */}
          <section className="portal-card">
            <h2>Team colours</h2>
            <p className="portal-help">These drive the colours behind your team on the broadcast.</p>
            <div className="portal-colors">
              {(
                [
                  ['primaryColor', 'Primary'],
                  ['secondaryColor', 'Secondary'],
                  ['accentColor', 'Accent'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="portal-color">
                  <span>{label}</span>
                  <span className="portal-swatch" style={{ background: fields[key] }} />
                  <input type="color" value={fields[key] ?? '#000000'} onChange={(e) => set(key, e.target.value)} />
                  <code>{fields[key]}</code>
                </label>
              ))}
            </div>
          </section>

          {/* Story */}
          <section className="portal-card">
            <h2>Your story</h2>
            <label className="portal-field">
              <span>Fun fact</span>
              <input value={fields.funFact ?? ''} onChange={(e) => set('funFact', e.target.value)} placeholder="Something the commentators can mention" />
            </label>
            <label className="portal-field">
              <span>Team bio</span>
              <textarea value={fields.bio ?? ''} onChange={(e) => set('bio', e.target.value)} rows={4} />
            </label>
          </section>

          {/* Contacts & access (the important one) */}
          <section className="portal-card portal-contacts">
            <h2>Team contacts &amp; who can manage your team</h2>
            <div className="portal-callout">
              <p>
                <strong>This is how your team stays live on the broadcast.</strong> Everyone you list below is emailed
                your team code the moment you're approved.
              </p>
              <p>
                With that code they can sign in under <strong>“Manage your team”</strong> and update your{' '}
                <strong>live launch status</strong> — in queue, on the pad, launched, recovered — plus your pad
                assignment and profile. That's exactly what the commentators read out and what{' '}
                <strong>friends &amp; family following the spectator page see in real time</strong>, so add the people
                who'll actually be at the pad and downrange.
              </p>
            </div>

            <h3 className="portal-subhead">Primary contact</h3>
            <p className="portal-help">Your main point of contact for the organizers. Add an email so you get the code.</p>
            <div className="portal-grid">
              <label className="portal-field">
                <span>Contact name</span>
                <input value={fields.contactName ?? ''} onChange={(e) => set('contactName', e.target.value)} placeholder="e.g. Jordan Lee (team lead)" />
              </label>
              <label className="portal-field">
                <span>Contact email *</span>
                <input type="email" value={fields.contactEmail ?? ''} onChange={(e) => set('contactEmail', e.target.value)} placeholder="you@university.edu" />
              </label>
            </div>

            <h3 className="portal-subhead">Team members who can manage status</h3>
            <p className="portal-help">
              Add anyone who should be able to update your status. <strong>Each needs an email</strong> — that's how
              they receive the team code. Family and friends don't need to be listed; they just watch the spectator
              page.
            </p>
            <div className="portal-memberhead">
              <span>Name</span>
              <span>Role</span>
              <span>Email (gets the team code)</span>
              <span />
            </div>
            {members.map((m, i) => (
              <div className="portal-member three" key={i}>
                <input placeholder="Name" value={m.name} onChange={(e) => setMember(i, { name: e.target.value })} />
                <input placeholder="Role (optional)" value={m.role ?? ''} onChange={(e) => setMember(i, { role: e.target.value })} />
                <input placeholder="name@email.com" type="email" value={m.email ?? ''} onChange={(e) => setMember(i, { email: e.target.value })} />
                <button type="button" className="portal-btn ghost" onClick={() => removeMember(i)}>
                  Remove
                </button>
              </div>
            ))}
            <button type="button" className="portal-btn" onClick={addMember}>
              + Add member
            </button>
          </section>

          {/* Social links */}
          <section className="portal-card">
            <h2>Social links</h2>
            <p className="portal-help">Optional — shown on your team graphics so viewers can follow you.</p>
            <div className="portal-grid">
              <label className="portal-field">
                <span>Website</span>
                <input value={fields.social?.website ?? ''} onChange={(e) => setSocial('website', e.target.value)} />
              </label>
              <label className="portal-field">
                <span>Twitter / X</span>
                <input value={fields.social?.twitter ?? ''} onChange={(e) => setSocial('twitter', e.target.value)} />
              </label>
              <label className="portal-field">
                <span>Instagram</span>
                <input value={fields.social?.instagram ?? ''} onChange={(e) => setSocial('instagram', e.target.value)} />
              </label>
              <label className="portal-field">
                <span>TikTok</span>
                <input value={fields.social?.tiktok ?? ''} onChange={(e) => setSocial('tiktok', e.target.value)} />
              </label>
            </div>
          </section>

          {/* Images */}
          <section className="portal-card">
            <h2>Images</h2>
            <p className="portal-help">PNG, JPG, WebP or GIF, up to 8 MB each.</p>
            <div className="portal-uploads">
              {(
                [
                  ['team_photo', 'Team photo'],
                  ['rocket_photo', 'Rocket photo'],
                  ['logo', 'Logo'],
                ] as const
              ).map(([role, label]) => {
                const m = mediaFor(role);
                return (
                  <div className="portal-upload" key={role}>
                    <span className="portal-upload-label">{label}</span>
                    {m ? (
                      <div className="portal-preview">
                        <img src={mediaSrc(m)} alt={label} />
                        <button type="button" className="portal-btn ghost" onClick={() => removeMedia(m.id)}>
                          Remove
                        </button>
                      </div>
                    ) : (
                      <div className="portal-placeholder">No image chosen</div>
                    )}
                    <input type="file" accept="image/*" onChange={(e) => onUpload(e.target.files?.[0] ?? null, role)} />
                  </div>
                );
              })}
              <div className="portal-upload">
                <span className="portal-upload-label">Additional images</span>
                {others.length === 0 ? (
                  <div className="portal-placeholder">None added</div>
                ) : (
                  <div className="portal-other-grid">
                    {others.map((m) => (
                      <div className="portal-preview small" key={m.id}>
                        <img src={mediaSrc(m)} alt={m.fileName} />
                        <button type="button" className="portal-btn ghost" onClick={() => removeMedia(m.id)}>
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <input type="file" accept="image/*" onChange={(e) => onUpload(e.target.files?.[0] ?? null, 'other')} />
              </div>
            </div>
          </section>

          <div className="portal-navrow">
            <span />
            <button className="portal-btn primary" onClick={() => setTab('rocket')}>
              Next: Rocket info →
            </button>
          </div>
        </>
      )}

      {/* ============================ ROCKET INFO ============================ */}
      {tab === 'rocket' && (
        <>
          <section className="portal-card portal-ork">
            <h2>
              OpenRocket file {needsOrkUpload ? <span className="portal-req">REQUIRED</span> : <span className="portal-req">OPTIONAL</span>}
            </h2>
            <p className="portal-help">
              {needsOrkUpload
                ? 'Upload your .ork design. We read the geometry, motor, mass and the flight simulation straight from it.'
                : `We already have ${selectedRocket?.rocketName ?? 'a rocket'} on file. Upload a replacement only if this needs to change.`}
            </p>
            <label className="portal-orkdrop">
              <input type="file" accept=".ork" onChange={(e) => void onOrk(e.target.files?.[0] ?? null)} />
              <span className="portal-orkdrop__icon">🚀</span>
              <span>{orkBusy ? 'Reading flight data…' : ork ? `${ork.fileName} ✓ — choose a different file` : 'Choose your OpenRocket .ork file'}</span>
            </label>
            {orkError && <p className="portal-orkerr">⚠ {orkError}</p>}
            {ork && (
              <div className="portal-orksummary">
                <div className="portal-orksummary__h">{ork.extract.rocket.name}</div>
                <div className="portal-orkstats">
                  {ork.extract.flight && <span><b>{Math.round(ork.extract.flight.summary.apogeeFt).toLocaleString()} ft</b> sim apogee</span>}
                  {ork.extract.rocket.motor && <span><b>{ork.extract.rocket.motor.motorClass}</b> · {ork.extract.rocket.motor.designation}</span>}
                  <span><b>{ork.extract.rocket.lengthM.toFixed(2)} m</b> long</span>
                  <span><b>{Math.round(ork.extract.rocket.maxDiameterMm)} mm</b> dia</span>
                  <span><b>{ork.extract.rocket.massKg.toFixed(1)} kg</b> liftoff</span>
                  <span><b>{ork.extract.rocket.components.length}</b> components</span>
                  <span><b>{ork.extract.rocket.recovery.length}</b> recovery</span>
                  {ork.extract.flight && <span><b>{ork.extract.flight.events.length}</b> flight events</span>}
                </div>
                <p className="portal-help">
                  {ork.extract.rocket.components.some((c) => c.appearance)
                    ? 'We read the paint from your design. Tweak any section below, or leave it as-is.'
                    : 'No paint job in the file — give your rocket its colours: drag to rotate, click a section, pick a colour.'}
                </p>
                <OrkPaintEditor extract={ork.extract} accent={fields.accentColor || '#00e5ff'} onPaint={paintOrk} />
              </div>
            )}
          </section>

          <section className="portal-card">
            <h2>Rocket details</h2>
            <p className="portal-help">Most of these auto-fill from your .ork — adjust anything that isn't right.</p>
            <div className="portal-grid">
              <label className="portal-field">
                <span>Rocket name</span>
                <input value={fields.rocketName ?? ''} onChange={(e) => set('rocketName', e.target.value)} />
              </label>
              <label className="portal-field">
                <span>Expected altitude</span>
                <input value={fields.expectedAltitude ?? ''} onChange={(e) => set('expectedAltitude', e.target.value)} placeholder="e.g. 30,000 FT" />
              </label>
              <label className="portal-field">
                <span>Motor class</span>
                <input value={fields.motorClass ?? ''} onChange={(e) => set('motorClass', e.target.value)} placeholder="e.g. O" />
              </label>
              <label className="portal-field">
                <span>Motor type</span>
                <input value={fields.motorType ?? ''} onChange={(e) => set('motorType', e.target.value)} placeholder="e.g. Solid / APCP" />
              </label>
              <label className="portal-field">
                <span>Length</span>
                <input value={fields.length ?? ''} onChange={(e) => set('length', e.target.value)} />
              </label>
              <label className="portal-field">
                <span>Diameter</span>
                <input value={fields.diameter ?? ''} onChange={(e) => set('diameter', e.target.value)} />
              </label>
              <label className="portal-field">
                <span>Weight</span>
                <input value={fields.weight ?? ''} onChange={(e) => set('weight', e.target.value)} />
              </label>
              <label className="portal-field">
                <span>Propellant mass</span>
                <input value={fields.propellantMass ?? ''} onChange={(e) => set('propellantMass', e.target.value)} />
              </label>
              <label className="portal-field">
                <span>Recovery system</span>
                <input value={fields.recoverySystem ?? ''} onChange={(e) => set('recoverySystem', e.target.value)} />
              </label>
              <label className="portal-field">
                <span>Avionics</span>
                <input value={fields.avionics ?? ''} onChange={(e) => set('avionics', e.target.value)} />
              </label>
              <label className="portal-field">
                <span>Payload</span>
                <input value={fields.payload ?? ''} onChange={(e) => set('payload', e.target.value)} />
              </label>
              <label className="portal-field">
                <span>Staging</span>
                <input value={fields.staging ?? ''} onChange={(e) => set('staging', e.target.value)} />
              </label>
            </div>
          </section>

          <div className="portal-navrow">
            <button className="portal-btn" onClick={() => setTab('team')}>
              ← Back: Team info
            </button>
            <button className="portal-btn primary" onClick={() => setTab('review')}>
              Next: Review &amp; submit →
            </button>
          </div>
        </>
      )}

      {/* ============================ REVIEW ============================ */}
      {tab === 'review' && (
        <>
          <section className="portal-card">
            <h2>Review &amp; submit</h2>
            <ul className="portal-checklist">
              <li className={effectiveTeamName ? 'ok' : 'bad'}>
                {effectiveTeamName ? '✓' : '○'} Team name {effectiveTeamName ? `· ${effectiveTeamName}` : '(required)'}
              </li>
              <li className={hasRecipientEmail ? 'ok' : 'bad'}>
                {hasRecipientEmail ? '✓' : '○'} Current email for team code {hasRecipientEmail ? '' : '(required)'}
              </li>
              <li className={hasSelfie ? 'ok' : 'bad'}>
                {hasSelfie ? '✓' : '○'} Verification selfie with badge {hasSelfie ? '' : '(required)'}
              </li>
              <li className={ork || !needsOrkUpload ? 'ok' : 'bad'}>
                {ork || !needsOrkUpload ? '✓' : '○'} OpenRocket file{' '}
                {ork ? `· ${ork.fileName}` : needsOrkUpload ? '(required)' : '· already on file'}
              </li>
              <li className={media.length ? 'ok' : undefined}>
                {media.length ? `✓ ${media.length} image${media.length === 1 ? '' : 's'} attached` : '○ No images attached (optional)'}
              </li>
            </ul>

            <label className="portal-field">
              <span>Anything else for the broadcast team?</span>
              <textarea
                value={fields.freeform ?? ''}
                onChange={(e) => set('freeform', e.target.value)}
                rows={4}
                placeholder="Anything that doesn't fit the fields above"
              />
            </label>

            <p className="portal-help">
              By submitting you confirm this can be shown on the ROCKETS.watch broadcast after review. Once approved
              you'll get an email with your <strong>team code</strong> to manage everything yourself.
            </p>
          </section>

          <div className="portal-navrow">
            <button className="portal-btn" onClick={() => setTab('rocket')}>
              ← Back: Rocket info
            </button>
            <button className="portal-btn primary big" disabled={submitBusy} onClick={onSubmit}>
              {submitBusy ? 'Submitting...' : 'Submit for review'}
            </button>
          </div>
          {submitError && <p className="portal-orkerr">{submitError}</p>}
        </>
      )}
    </main>
  );
}

// ===========================================================================
// MANAGE FLOW — account-based. The one-stop team dashboard.
// ===========================================================================

type PortalView = 'home' | 'fees' | 'checkpoints' | 'rocket' | 'score' | 'team' | 'status' | 'media';

const DETAIL_TITLES: Record<Exclude<PortalView, 'home'>, string> = {
  fees: 'Fees & payments',
  checkpoints: 'Progress reports & checkpoints',
  rocket: 'Rocket & flight',
  score: 'Feedback & score',
  team: 'Team & waivers',
  status: 'Launch-day status',
  media: 'Media challenges',
};

function ManageFlow() {
  const state = useEventState();
  const { user, memberships, isLoading, requestCode, signIn, signOut, acceptInvite, joinTeam, refresh } = useAuth();
  const { activeEventId } = useActiveEvent();
  const [params, setParams] = useSearchParams();
  const inviteToken = params.get('invite');

  const [view, setView] = useState<PortalView>('home');
  const [navRef, setNavRef] = useState<string | undefined>();
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [inviteMsg, setInviteMsg] = useState<string | null>(null);
  const [roster, setRoster] = useState<TeamMemberAccount[]>([]);

  const myTeamMemberships = useMemo(
    () => membershipsForEvent(memberships, activeEventId).filter((m) => m.role === 'teamCaptain' || m.role === 'teamMember'),
    [memberships, activeEventId],
  );
  const activeMemberships = myTeamMemberships.filter((m) => m.status !== 'pending');
  const teamId = selectedTeamId ?? activeMemberships[0]?.teamId ?? null;
  const team = teamId ? state.teams.find((t) => t.id === teamId) ?? null : null;
  const myMembership = activeMemberships.find((m) => m.teamId === teamId);
  const isCaptain = myMembership?.role === 'teamCaptain';

  // Auto-accept an invite once signed in, then clear the token from the URL.
  useEffect(() => {
    if (!user || !inviteToken) return;
    let cancelled = false;
    void (async () => {
      const res = await acceptInvite(inviteToken);
      if (cancelled) return;
      setInviteMsg(res.ok ? 'Invite accepted — welcome to your team!' : res.error ?? 'That invite could not be accepted.');
      const next = new URLSearchParams(params);
      next.delete('invite');
      setParams(next, { replace: true });
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, inviteToken]);

  // Roster (global memberships + users) — drives waiver tasks + per-member fees.
  useEffect(() => {
    if (!teamId) {
      setRoster([]);
      return;
    }
    let cancelled = false;
    void TeamAccountService.roster(teamId).then((r) => {
      if (!cancelled) setRoster(r);
    });
    return () => {
      cancelled = true;
    };
  }, [teamId, memberships]);

  const reloadRoster = () => {
    if (teamId) void TeamAccountService.roster(teamId).then(setRoster);
  };

  if (isLoading) {
    return <main className="portal-main"><section className="portal-card"><p className="portal-help">Loading…</p></section></main>;
  }

  // 1) Not signed in → passwordless sign-in.
  if (!user) {
    return (
      <main className="portal-main">
        <PortalSignIn requestCode={requestCode} signIn={signIn} note={inviteToken ? 'Sign in with the email your invite was sent to.' : undefined} />
      </main>
    );
  }

  // 2) Signed in but no active team membership.
  if (!team) {
    const pendingOnly = myTeamMemberships.length > 0 && activeMemberships.length === 0;
    return (
      <main className="portal-main">
        {inviteMsg && <div className="portal-banner ok">{inviteMsg}</div>}
        {pendingOnly ? (
          <section className="portal-card">
            <h2>Waiting for confirmation</h2>
            <p className="portal-help">You've asked to join a team — your captain needs to confirm you. Check back shortly.</p>
            <button className="portal-btn primary" onClick={() => void refresh()}>Refresh</button>
          </section>
        ) : (
          <JoinTeamPanel eventId={activeEventId} joinTeam={joinTeam} onJoined={() => void refresh()} />
        )}
      </main>
    );
  }

  // 3) Active member → the task-inbox home + focused detail views.
  const rocket = state.rockets.find((r) => r.teamId === team.id) ?? null;
  // Confirmed members only — pending join-requests shouldn't inflate per-member
  // fees or trigger waiver nags before the captain confirms them.
  const activeRoster = roster.filter((r) => r.membership.status !== 'pending');
  const go = (v: PortalView, ref?: string) => {
    setView(v);
    setNavRef(ref);
  };
  return (
    <main
      className="portal-main portal-wide"
      style={{ '--p-primary': team.primaryColor, '--p-secondary': team.secondaryColor, '--p-accent': team.accentColor } as CSSProperties}
    >
      {inviteMsg && <div className="portal-banner ok">{inviteMsg}</div>}
      <div className="portal-topbar">
        <div className="portal-topbar-team">
          <strong>{team.teamName}</strong> <span className="portal-help">#{team.teamNumber} · {isCaptain ? 'Captain' : 'Member'}</span>
          {activeMemberships.length > 1 && (
            <select value={teamId ?? ''} onChange={(e) => setSelectedTeamId(e.target.value)} style={{ marginLeft: 8 }}>
              {activeMemberships.map((m) => {
                const t = state.teams.find((x) => x.id === m.teamId);
                return <option key={m.teamId} value={m.teamId}>{t?.teamName ?? m.teamId}</option>;
              })}
            </select>
          )}
        </div>
        <div className="portal-topbar-right">
          {view !== 'home' && <button className="portal-link" onClick={() => setView('home')}>← Home</button>}
          <span className="portal-help">{user.displayName || user.email}</span>
          <button className="portal-link" onClick={signOut}>Sign out</button>
        </div>
      </div>

      {view === 'home' ? (
        <TeamInbox
          team={team}
          state={state}
          roster={activeRoster}
          currentUserId={user.id}
          onNavigate={(v, ref) => go(v as PortalView, ref)}
          onRosterChanged={reloadRoster}
        />
      ) : (
        <div className="portal-detail">
          <div className="portal-detail-head">
            <button className="portal-link" onClick={() => setView('home')}>← Home</button>
            <h1>{DETAIL_TITLES[view]}</h1>
          </div>
          {view === 'fees' && <TeamFeesPanel team={team} state={state} roster={activeRoster} currentEmail={user.email} />}
          {view === 'checkpoints' && <TeamCheckpoints team={team} state={state} openCheckpointId={navRef} />}
          {view === 'rocket' && <><RocketStatePanel team={team} state={state} /><ManageRocketInfo team={team} rocket={rocket} /></>}
          {view === 'score' && <><TeamScorePanel team={team} state={state} /><MySubmissionsPanel team={team} state={state} user={user} /></>}
          {view === 'status' && <ManageStatus team={team} pads={state.pads} state={state} />}
          {view === 'media' && <MediaChallengesPanel team={team} />}
          {view === 'team' && <><ManageTeamInfo team={team} /><TeamCollaborationPanel team={team} isCaptain={isCaptain} currentUserId={user.id} state={state} onChanged={reloadRoster} /></>}
        </div>
      )}
    </main>
  );
}

function PortalSignIn({ requestCode, signIn, note }: { requestCode: (email: string) => Promise<boolean>; signIn: (email: string, code: string) => Promise<boolean>; note?: string }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [stage, setStage] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <section className="portal-card">
      <h2>Sign in to your team</h2>
      <p className="portal-help">{note ?? 'Manage your registration, rocket, submissions and judge feedback in one place. We’ll email you a one-time code.'}</p>
      <label className="portal-field">
        <span>Email</span>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={stage === 'code'} placeholder="you@school.edu" />
      </label>
      {stage === 'code' && (
        <label className="portal-field">
          <span>6-digit code</span>
          <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" placeholder="123456" />
        </label>
      )}
      <div className="portal-bar">
        {stage === 'email' ? (
          <button className="portal-btn primary" disabled={busy || !email.trim()} onClick={async () => { setBusy(true); const ok = await requestCode(email.trim()); setBusy(false); setMsg(ok ? 'Code sent — check your email (or the dev relay console).' : 'Could not send a code.'); if (ok) setStage('code'); }}>
            {busy ? 'Sending…' : 'Send code'}
          </button>
        ) : (
          <>
            <button className="portal-btn primary" disabled={busy || code.trim().length < 6} onClick={async () => { setBusy(true); const ok = await signIn(email.trim(), code.trim()); setBusy(false); if (!ok) setMsg('Invalid or expired code.'); }}>
              {busy ? 'Verifying…' : 'Verify & continue'}
            </button>
            <button className="portal-btn ghost" onClick={() => setStage('email')}>Back</button>
          </>
        )}
      </div>
      {msg && <p className="portal-help">{msg}</p>}
    </section>
  );
}

function JoinTeamPanel({ eventId, joinTeam, onJoined }: { eventId: string; joinTeam: (eventId: string, code: string) => Promise<{ ok: boolean; status?: string; teamName?: string; error?: string }>; onJoined: () => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <section className="portal-card">
      <h2>Join your team</h2>
      <p className="portal-help">Enter the join code your captain shared. Registering a brand-new team instead? Use the “Submit / claim a team” tab above.</p>
      <label className="portal-field">
        <span>Team join code</span>
        <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g. cedar-comet" />
      </label>
      <div className="portal-bar">
        <button className="portal-btn primary" disabled={busy || !code.trim()} onClick={async () => { setBusy(true); const res = await joinTeam(eventId, code.trim()); setBusy(false); if (!res.ok) setMsg(res.error ?? 'That code did not match a team.'); else { setMsg(`Request sent to ${res.teamName ?? 'your team'} — your captain will confirm you.`); onJoined(); } }}>
          {busy ? 'Sending…' : 'Request to join'}
        </button>
      </div>
      {msg && <p className="portal-savemsg">{msg}</p>}
    </section>
  );
}

// --- Team status (where are we at) ----------------------------------------

const STATUS_STEPS: { key: TeamLaunchStatus; label: string; hint: string }[] = [
  { key: 'queued', label: 'In queue', hint: 'Waiting in the launch lineup' },
  { key: 'on_deck', label: 'On deck', hint: 'Next up — heading to the pad' },
  { key: 'at_pad', label: 'At pad', hint: 'Set up on your assigned pad' },
  { key: 'launched', label: 'Launched', hint: 'You flew!' },
  { key: 'recovered', label: 'Recovered', hint: 'Rocket recovered safely' },
];

const PAD_GROUP_LABEL: Record<PadGroup, string> = { solid: 'Solids', hybrid: 'Hybrids', multistage: 'Multi-stage' };

function ManageStatus({ team, pads, state }: { team: Team; pads: LaunchPad[]; state: ReturnType<typeof useEventState> }) {
  const [padId, setPadId] = useState<string>('');
  const [msg, setMsg] = useState<string | null>(null);

  const assignment = state.assignments.find((a) => a.teamId === team.id);
  const currentPad = pads.find((p) => p.currentTeamId === team.id);
  const flight = state.flights.find((f) => f.teamId === team.id);

  // map current assignment status → which step we're on
  const current: TeamLaunchStatus | null = useMemo(() => {
    if (flight?.status === 'recovered') return 'recovered';
    if (flight?.status === 'launched' || assignment?.status === 'launched') return 'launched';
    if (assignment?.status === 'assigned_to_pad' || currentPad) return 'at_pad';
    if (assignment?.status === 'on_deck') return 'on_deck';
    if (assignment?.status === 'queued' || assignment?.status === 'waiting') return 'queued';
    return null;
  }, [assignment, currentPad, flight]);

  const apply = async (status: TeamLaunchStatus) => {
    const r = TeamSelfService.setLaunchStatus(team.id, status, status === 'at_pad' ? padId || currentPad?.id : undefined);
    if (!r.ok) { setMsg(r.error ?? 'Could not update.'); return; }
    setMsg('Saving…');
    setMsg(await wasKept((s) => {
      const now = s.assignments.find((a) => a.teamId === team.id);
      return !!now && now.updatedAt !== assignment?.updatedAt;
    }) ? `Status updated — ${STATUS_STEPS.find((s) => s.key === status)?.label}.` : NOT_KEPT);
  };

  const grouped = padsByGroup(pads);

  return (
    <>
      <section className="portal-card">
        <h2>Where are we at?</h2>
        <p className="portal-help">Tap your current status. This is what announcers and the broadcast graphics show.</p>

        <div className="portal-statusline">
          {STATUS_STEPS.map((s, i) => (
            <div key={s.key} className={`portal-step ${current === s.key ? 'on' : ''} ${stepReached(current, s.key) ? 'done' : ''}`}>
              <span className="portal-step-dot">{i + 1}</span>
              <span className="portal-step-label">{s.label}</span>
            </div>
          ))}
        </div>

        <div className="portal-statusbtns">
          {STATUS_STEPS.map((s) => (
            <button
              key={s.key}
              className={`portal-btn ${current === s.key ? 'primary' : ''}`}
              onClick={() => apply(s.key)}
              title={s.hint}
            >
              {s.label}
            </button>
          ))}
        </div>
        {msg && <p className="portal-savemsg">{msg}</p>}
      </section>

      <section className="portal-card">
        <h2>Your pad</h2>
        <p className="portal-help">
          {currentPad ? (
            <>You're assigned to <strong>{currentPad.displayName}</strong>.</>
          ) : (
            'Pick your pad, then set your status to “At pad”.'
          )}
        </p>
        <div className="portal-padpick">
          {(['solid', 'hybrid', 'multistage'] as PadGroup[]).map((g) => {
            const banks = grouped[g];
            if (!banks || Object.keys(banks).length === 0) return null;
            return (
              <div key={g} className="portal-padgroup">
                <h3>{PAD_GROUP_LABEL[g]}</h3>
                {Object.entries(banks).map(([bank, list]) => (
                  <div key={bank} className="portal-padbank">
                    {bank !== '—' && <span className="portal-padbank-label">Bank {bank}</span>}
                    <div className="portal-padgrid">
                      {list.map((p) => {
                        const takenByOther = !!p.currentTeamId && p.currentTeamId !== team.id;
                        const mine = p.currentTeamId === team.id;
                        const sel = padId === p.id;
                        return (
                          <button
                            key={p.id}
                            className={`portal-pad ${mine ? 'mine' : ''} ${sel ? 'sel' : ''} ${takenByOther ? 'taken' : ''}`}
                            disabled={takenByOther}
                            onClick={() => setPadId(p.id)}
                            title={takenByOther ? 'Taken' : p.displayName}
                          >
                            {p.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
        <button
          className="portal-btn primary"
          disabled={!padId && !currentPad}
          onClick={() => apply('at_pad')}
        >
          {padId ? `Assign me to ${pads.find((p) => p.id === padId)?.label} & set “At pad”` : 'Confirm pad & set “At pad”'}
        </button>
      </section>
    </>
  );
}

function stepReached(current: TeamLaunchStatus | null, step: TeamLaunchStatus): boolean {
  const order: TeamLaunchStatus[] = ['queued', 'on_deck', 'at_pad', 'launched', 'recovered'];
  if (!current) return false;
  return order.indexOf(step) < order.indexOf(current);
}

// --- Team info editor ------------------------------------------------------

function ManageTeamInfo({ team }: { team: Team }) {
  const [draft, setDraft] = useState<Partial<Team>>({});
  const [saved, setSaved] = useState('');
  const v = <K extends keyof Team>(k: K): Team[K] => (k in draft ? (draft[k] as Team[K]) : team[k]);
  const set = <K extends keyof Team>(k: K, val: Team[K]) => {
    setDraft((d) => ({ ...d, [k]: val }));
    setSaved('');
  };
  const save = async () => {
    const sent = draft;
    TeamSelfService.updateProfile(team.id, sent);
    setSaved('Saving…');
    const kept = await wasKept((s) => {
      const row = s.teams.find((x) => x.id === team.id);
      return !!row && Object.entries(sent).every(([key, value]) => row[key as keyof typeof row] === value);
    });
    if (kept) setDraft((d) => (d === sent ? {} : d));
    setSaved(kept ? 'Saved ✓' : NOT_KEPT);
  };

  return (
    <>
      <section className="portal-card">
        <h2>Team info</h2>
        <div className="portal-grid">
          <label className="portal-field">
            <span>Team name</span>
            <input value={String(v('teamName') ?? '')} onChange={(e) => set('teamName', e.target.value)} />
          </label>
          <label className="portal-field">
            <span>University / organisation</span>
            <input value={String(v('universityName') ?? '')} onChange={(e) => set('universityName', e.target.value)} />
          </label>
          <label className="portal-field">
            <span>City</span>
            <input value={String(v('city') ?? '')} onChange={(e) => set('city', e.target.value)} />
          </label>
          <label className="portal-field">
            <span>State / region</span>
            <input value={String(v('state') ?? '')} onChange={(e) => set('state', e.target.value)} />
          </label>
          <label className="portal-field">
            <span>Country</span>
            <input value={String(v('country') ?? '')} onChange={(e) => set('country', e.target.value)} />
          </label>
          <label className="portal-field">
            <span>Division</span>
            <input value={String(v('division') ?? '')} onChange={(e) => set('division', e.target.value)} />
          </label>
        </div>
        <label className="portal-field">
          <span>Fun fact</span>
          <input value={String(v('funFact') ?? '')} onChange={(e) => set('funFact', e.target.value)} />
        </label>
        <label className="portal-field">
          <span>Team bio</span>
          <textarea value={String(v('bio') ?? '')} onChange={(e) => set('bio', e.target.value)} rows={4} />
        </label>
        <div className="portal-colors">
          {(
            [
              ['primaryColor', 'Primary'],
              ['secondaryColor', 'Secondary'],
              ['accentColor', 'Accent'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="portal-color">
              <span>{label}</span>
              <span className="portal-swatch" style={{ background: String(v(key) ?? '#000') }} />
              <input type="color" value={String(v(key) ?? '#000000')} onChange={(e) => set(key, e.target.value)} />
            </label>
          ))}
        </div>
        <div className="portal-navrow">
          {saved && <span className="portal-savemsg" role="status">{saved}</span>}
          <button className="portal-btn primary" disabled={Object.keys(draft).length === 0} onClick={() => void save()}>
            Save team info
          </button>
        </div>
      </section>

      <ManagePhotos team={team} />
    </>
  );
}

// --- Rocket info editor ----------------------------------------------------

function ManageRocketInfo({ team, rocket }: { team: Team; rocket: Rocket | null }) {
  const [draft, setDraft] = useState<Partial<Rocket>>({});
  const [saved, setSaved] = useState('');
  if (!rocket) {
    return (
      <section className="portal-card">
        <h2>Rocket info</h2>
        <p className="portal-help">No rocket record yet — submit your .ork through “Submit / claim a team” first.</p>
      </section>
    );
  }
  const v = <K extends keyof Rocket>(k: K): Rocket[K] => (k in draft ? (draft[k] as Rocket[K]) : rocket[k]);
  const set = <K extends keyof Rocket>(k: K, val: Rocket[K]) => {
    setDraft((d) => ({ ...d, [k]: val }));
    setSaved('');
  };
  const save = async () => {
    const sent = draft;
    TeamSelfService.updateRocket(team.id, sent);
    setSaved('Saving…');
    const kept = await wasKept((s) => {
      const row = s.rockets.find((x) => x.teamId === team.id);
      return !!row && Object.entries(sent).every(([key, value]) => row[key as keyof typeof row] === value);
    });
    if (kept) setDraft((d) => (d === sent ? {} : d));
    setSaved(kept ? 'Saved ✓' : NOT_KEPT);
  };

  return (
    <section className="portal-card">
      <h2>Rocket info</h2>
      <p className="portal-help">Geometry &amp; flight sim come from your .ork. These descriptive fields are yours to edit.</p>
      <div className="portal-grid">
        <label className="portal-field">
          <span>Rocket name</span>
          <input value={String(v('rocketName') ?? '')} onChange={(e) => set('rocketName', e.target.value)} />
        </label>
        <label className="portal-field">
          <span>Expected altitude</span>
          <input value={String(v('expectedAltitude') ?? '')} onChange={(e) => set('expectedAltitude', e.target.value)} />
        </label>
        <label className="portal-field">
          <span>Motor class</span>
          <input value={String(v('motorClass') ?? '')} onChange={(e) => set('motorClass', e.target.value)} />
        </label>
        <label className="portal-field">
          <span>Motor type</span>
          <input value={String(v('motorType') ?? '')} onChange={(e) => set('motorType', e.target.value)} />
        </label>
        <label className="portal-field">
          <span>Recovery system</span>
          <input value={String(v('recoverySystem') ?? '')} onChange={(e) => set('recoverySystem', e.target.value)} />
        </label>
        <label className="portal-field">
          <span>Avionics</span>
          <input value={String(v('avionics') ?? '')} onChange={(e) => set('avionics', e.target.value)} />
        </label>
        <label className="portal-field">
          <span>Payload</span>
          <input value={String(v('payload') ?? '')} onChange={(e) => set('payload', e.target.value)} />
        </label>
        <label className="portal-field">
          <span>Staging</span>
          <input value={String(v('staging') ?? '')} onChange={(e) => set('staging', e.target.value)} />
        </label>
      </div>
      <div className="portal-navrow">
        {saved && <span className="portal-savemsg" role="status">{saved}</span>}
        <button className="portal-btn primary" disabled={Object.keys(draft).length === 0} onClick={() => void save()}>
          Save rocket info
        </button>
      </div>
    </section>
  );
}

// --- Photo uploads (self-service) ------------------------------------------

function ManagePhotos({ team }: { team: Team }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const upload = async (file: File | null, role: MediaType) => {
    if (!file) return;
    setBusy(true);
    try {
      const m = await readMedia(file, role);
      if (!m) return;
      const url = m.url ?? m.dataUrl;
      if (!url) {
        setNote('Upload failed — please try that image again.');
        return;
      }
      const added = TeamSelfService.addPhoto(team.id, { type: role, url, fileName: m.fileName, mimeType: m.mimeType, byteSize: m.byteSize });
      setNote('Saving…');
      setNote(await wasKept((s) => s.media.some((x) => x.id === added.id)) ? 'Uploaded — your photo is now live.' : NOT_KEPT);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="portal-card">
      <h2>Photos</h2>
      <p className="portal-help">
        Add or replace your team photo, rocket photo or logo. A new image goes live on the broadcast graphics straight away.
      </p>
      <div className="portal-uploads">
        {(
          [
            ['team_photo', 'Team photo'],
            ['rocket_photo', 'Rocket photo'],
            ['logo', 'Logo'],
          ] as const
        ).map(([role, label]) => (
          <div className="portal-upload" key={role}>
            <span className="portal-upload-label">{label}</span>
            <input type="file" accept="image/*" disabled={busy} onChange={(e) => void upload(e.target.files?.[0] ?? null, role)} />
          </div>
        ))}
      </div>
      {note && <p className="portal-savemsg">{note}</p>}
    </section>
  );
}
