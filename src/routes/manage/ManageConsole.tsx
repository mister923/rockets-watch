import { useState, type ComponentType } from 'react';
import { Link } from 'react-router-dom';
import { useEventState } from '../../eventData/useEventState';
import { useAuth } from '../../lib/auth';
import { EventSelector } from '../../components/EventSelector';
import { pendingSubmissions } from '../../eventData/selectors';
import { standings } from '../../eventData/awardService';
import { categoryLabel } from '../../eventData/categories';
import { CheckpointService } from '../../eventData/checkpointService';
import type { EventState } from '../../eventData/types';
import { can, type Permission } from '../../eventData/roles';
import { LightboxProvider, TeamsTab, SubmissionsTab } from '../InputPage';
import { FeesTab } from '../input/FeesTab';
import { CheckpointsTab } from '../input/CheckpointsTab';
import { ScoringTab } from '../input/ScoringTab';
import { RubricsTab } from '../input/RubricsTab';
import { SessionsTab } from '../input/SessionsTab';
import { AwardsTab } from '../input/AwardsTab';
import { JudgeAssign } from './JudgeAssign';
import { StaffConsole } from './StaffConsole';
import { RocketsManage } from './RocketsManage';
import { RoutingConsole } from './RoutingConsole';
import { ViewAsPicker } from '../../components/ViewAsPicker';
import { CoachMarks, CoachTipsButton } from '../../components/CoachMarks';
import { getPreset, PresetService, DEFAULT_PRESET_ID } from '../../eventData/presets';
import { RegistrationService } from '../../eventData/services';
import '../../styles/input.css';
import '../../styles/console.css';

type SectionId =
  | 'overview' | 'teams' | 'rockets' | 'submissions' | 'fees'
  | 'checkpoints' | 'rubrics' | 'judges' | 'scoring'
  | 'sessions' | 'awards' | 'staff' | 'routing';

interface SectionDef {
  id: SectionId;
  /** Any one of these shows the section. Absent: everybody who can open this page. */
  perms?: Permission[];
  label: string;
  title: string;
  desc: string;
  Body: ComponentType<{ state: EventState }>;
}

const NAV: { group: string; items: SectionId[] }[] = [
  { group: 'Overview', items: ['overview'] },
  { group: 'Registration', items: ['teams', 'rockets', 'submissions', 'fees'] },
  { group: 'Pre-event judging', items: ['checkpoints', 'rubrics', 'judges', 'scoring'] },
  { group: 'Launch day', items: ['routing'] },
  { group: 'Ceremony', items: ['sessions', 'awards'] },
  { group: 'Staff & access', items: ['staff'] },
];

const SECTIONS: Record<SectionId, SectionDef> = {
  overview: { id: 'overview', label: 'Overview', title: 'Overview', desc: 'Where the competition stands right now.', Body: Overview },
  teams: { id: 'teams', perms: ['team.edit', 'team.approve'], label: 'Teams', title: 'Teams & roster', desc: 'The registered teams — identity, category, and broadcast profile.', Body: TeamsTab },
  rockets: { id: 'rockets', perms: ['team.edit'], label: 'Rockets', title: 'Rockets', desc: 'Create and edit each team’s rocket — specs, photos, and .ork flight data.', Body: RocketsManage },
  submissions: { id: 'submissions', perms: ['submission.review'], label: 'Submissions', title: 'Registration review', desc: 'Review and approve team-portal submissions into the roster.', Body: SubmissionsTab },
  fees: { id: 'fees', perms: ['fee.manage'], label: 'Fees', title: 'Fees & payments', desc: 'The fee schedule and each team’s payment + registration status.', Body: FeesTab },
  checkpoints: { id: 'checkpoints', perms: ['checkpoint.signoff'], label: 'Checkpoints', title: 'Checkpoints', desc: 'The progress-report schedule and each checkpoint’s review queue.', Body: CheckpointsTab },
  rubrics: { id: 'rubrics', perms: ['rubric.manage'], label: 'Rubrics', title: 'Rubrics', desc: 'The scoring rubrics judges use, validated against the scoring engine.', Body: RubricsTab },
  judges: { id: 'judges', perms: ['event.manage'], label: 'Judge assignment', title: 'Judges & assignment', desc: 'Add judges and assign which teams each one scores.', Body: JudgeAssign },
  scoring: { id: 'scoring', perms: ['award.manage'], label: 'Scoring', title: 'Scoring & standings', desc: 'Consolidated multi-judge scores, penalties, and publishing.', Body: ScoringTab },
  routing: { id: 'routing', perms: ['event.manage'], label: 'Launch routes', title: 'Launch-day routes', desc: 'Choose the path each type of rocket follows, from flight safety review to the pads.', Body: RoutingConsole },
  sessions: { id: 'sessions', perms: ['session.manage'], label: 'Sessions', title: 'Poster & podium sessions', desc: 'Schedule sessions and select the podium teams.', Body: SessionsTab },
  awards: { id: 'awards', perms: ['award.manage'], label: 'Awards', title: 'Awards', desc: 'Score-derived and manual awards for the ceremony.', Body: AwardsTab },
  staff: { id: 'staff', perms: ['user.manage'], label: 'Staff & roles', title: 'Staff & access', desc: 'Add people by email, choose what they can do, and send their invitation.', Body: StaffConsole },
};

function initialSection(): SectionId {
  try {
    const s = new URLSearchParams(window.location.search).get('section') as SectionId | null;
    if (s && s in SECTIONS) return s;
  } catch {
    /* default */
  }
  return 'overview';
}

export function ManageConsole() {
  const state = useEventState();
  const { user, memberships, signOut } = useAuth();
  const [wanted, setSection] = useState<SectionId>(initialSection);
  const shown = (id: SectionId) => !SECTIONS[id].perms || SECTIONS[id].perms.some((perm) => can(memberships, state.eventId, perm));
  const section = shown(wanted) ? wanted : 'overview';
  const nav = NAV.map((grp) => ({ ...grp, items: grp.items.filter(shown) })).filter((grp) => grp.items.length > 0);
  const pending = pendingSubmissions(state);
  const def = SECTIONS[section];
  const Body = def.Body;

  const go = (id: SectionId) => {
    setSection(id);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('section', id);
      window.history.replaceState({}, '', url);
    } catch {
      /* ignore */
    }
  };

  return (
    <LightboxProvider>
      <div className="cx-app">
        <aside className="cx-side">
          <div className="cx-side-brand">
            <strong>Competition Management</strong>
            <span>{state.meta.name}{state.meta.edition ? ` · ${state.meta.edition}` : ''}</span>
          </div>
          <div className="cx-side-ctx">
            <EventSelector showManage={false} />
            <Link to="/admin/events" className="cx-muted" style={{ fontSize: '0.75rem' }}>Manage events →</Link>
            {user ? (
              <span className="cx-muted cx-side-user">
                <span>{user.email}</span>
                <button className="cx-btn sm" onClick={signOut}>Sign out</button>
              </span>
            ) : (
              <Link to="/login" className="cx-muted">Sign in</Link>
            )}
            <ViewAsPicker />
          </div>
          <nav className="cx-nav">
            {nav.map((grp) => (
              <div key={grp.group}>
                <div className="cx-nav-label">{grp.group}</div>
                {grp.items.map((id) => (
                  <button key={id} className={`cx-nav-link${section === id ? ' is-active' : ''}`} onClick={() => go(id)}>
                    {SECTIONS[id].label}
                    {id === 'submissions' && pending > 0 && <span className="cx-nav-badge">{pending}</span>}
                  </button>
                ))}
              </div>
            ))}
            <div style={{ marginTop: 'auto', paddingTop: '1rem' }}>
              <div className="cx-nav-label">Other consoles</div>
              <Link className="cx-nav-link" to="/input">Launch Ops →</Link>
              <Link className="cx-nav-link" to="/judge">Judge portal →</Link>
              <Link className="cx-nav-link" to="/team-portal">Team portal →</Link>
            </div>
          </nav>
        </aside>

        <main className="cx-main">
          <div className="cx-topbar">
            <span className="cx-crumb">Competition Management / <b>{def.label}</b></span>
            <span className="cx-row" style={{ fontSize: '0.8rem' }}>
              <CoachTipsButton tourId="manage-console" />
              <span className="cx-muted">{state.teams.length} teams</span>
            </span>
          </div>
          <div className="cx-page wide">
            <div className="cx-page-head">
              <div className="cx-eyebrow">{NAV.find((g) => g.items.includes(def.id))?.group}</div>
              <h1>{def.title}</h1>
              <p className="cx-page-desc">{def.desc}</p>
            </div>
            <Body state={state} />
          </div>
        </main>
      </div>
    </LightboxProvider>
  );
}

// ---------------------------------------------------------------------------
// Overview dashboard
// ---------------------------------------------------------------------------

function Overview({ state }: { state: EventState }) {
  const scores = state.teamScores ?? [];
  const rank = standings(state).slice(0, 10);
  const checkpoints = CheckpointService.list();
  const pending = pendingSubmissions(state);
  const [backfill, setBackfill] = useState<string | null>(null);

  const runBackfill = async () => {
    setBackfill('Provisioning…');
    const res = await RegistrationService.ensureAllCaptains();
    setBackfill(`Provisioned captain accounts + join codes for ${res.processed} approved team(s).`);
  };

  const stat = (n: number | string, l: string, accent = false) => (
    <div className={`cx-stat${accent ? ' accent' : ''}`}>
      <div className="cx-stat-n">{n}</div>
      <div className="cx-stat-l">{l}</div>
    </div>
  );

  const needsPreset = (state.checkpoints ?? []).length === 0 || (state.rubrics ?? []).length === 0;

  return (
    <>
      {needsPreset && (
        <div className="cx-card" style={{ marginBottom: '1rem', borderColor: 'var(--gold)' }}>
          <strong>This event has no checkpoints or rubrics.</strong>
          <p className="cx-muted" style={{ margin: '0.35rem 0 0.6rem' }}>Apply the IREC 2026 preset to seed the standard checkpoint schedule, rubrics, fees and ops pipeline.</p>
          <button
            className="cx-btn primary"
            onClick={() => {
              const p = getPreset(DEFAULT_PRESET_ID);
              if (p) void PresetService.applyToEvent(state.eventId, p, 'fill-empty');
            }}
          >
            Apply IREC 2026 preset
          </button>
        </div>
      )}
      <div className="cx-card" style={{ marginBottom: '1rem' }}>
        <div className="cx-row cx-between">
          <div>
            <strong>Captain accounts</strong>
            <p className="cx-muted" style={{ margin: '0.25rem 0 0' }}>Provision passwordless captain accounts + join codes for every approved team (idempotent; sends no email). New approvals do this automatically.</p>
          </div>
          <button className="cx-btn" onClick={() => void runBackfill()}>Provision captain accounts</button>
        </div>
        {backfill && <p className="cx-muted" style={{ marginTop: '0.5rem' }}>{backfill}</p>}
      </div>
      <div className="cx-stats">
        {stat(state.teams.length, 'Teams')}
        {stat(pending, 'Pending submissions', pending > 0)}
        {stat(checkpoints.length, 'Checkpoints')}
        {stat(scores.filter((s) => s.computed).length, 'Scored')}
        {stat(scores.filter((s) => s.published).length, 'Published')}
        {stat(scores.filter((s) => s.computed?.disqualified).length, 'Disqualified')}
      </div>
      <CoachMarks
        tourId="manage-console"
        steps={[
          { target: '.cx-side .cx-nav', title: 'Everything pre-event', body: 'Registration review, rockets, fees, checkpoints, rubrics, judge assignment, scoring, sessions and awards — grouped by phase.' },
          { target: '.cx-stats', title: 'Where the competition stands', body: 'Teams registered, submissions waiting on you, and scoring progress at a glance.' },
          { target: '.cx-side-ctx', title: 'Events & view-as', body: 'Switch events, manage the registry, and — as an admin — use “View as…” to preview exactly what a judge or team captain sees.' },
        ]}
      />

      <div className="cx-section">
        <h2>Top standings</h2>
        {rank.length === 0 ? (
          <p className="cx-empty">No scores computed yet — score teams in the Scoring section.</p>
        ) : (
          <div className="cx-card" style={{ padding: 0 }}>
            <table className="cx-table">
              <thead>
                <tr><th>#</th><th>Team</th><th>Category</th><th>Final</th></tr>
              </thead>
              <tbody>
                {rank.map((s, i) => (
                  <tr key={s.ts.teamId}>
                    <td>{i + 1}</td>
                    <td><strong>{s.team?.teamName ?? s.ts.teamId}</strong></td>
                    <td className="cx-muted">{categoryLabel(s.ts.category)}</td>
                    <td>{s.score.toFixed(1)}{s.dq && ' · DQ'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
