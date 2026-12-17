import { useEffect, useState } from 'react';
import type { EventState, Membership, ScoringComponentKey, User } from '../../eventData/types';
import { UserService, MembershipService, seedDemoJudges } from '../../eventData/services';
import { JudgeAssignmentService } from '../../eventData/scoringService';
import { authHeader } from '../../lib/auth';
import { MultiTeamSelect } from '../../components/MultiTeamSelect';

/**
 * Assign teams to judges. Create judge accounts (email → user + judge membership),
 * then assign which teams each judge scores for each component. The clear
 * pre-event step that was missing: who judges whom.
 */

const COMPONENTS: { id: ScoringComponentKey; label: string }[] = [
  { id: 'technicalReport', label: 'Technical Report' },
  { id: 'designImplementation', label: 'Design & Build' },
  { id: 'podium', label: 'Podium' },
];

function apiBase(): string {
  try {
    const p = new URLSearchParams(window.location.search).get('api');
    return p && p.startsWith('http') ? p.replace(/\/$/, '') : '';
  } catch {
    return '';
  }
}

export function JudgeAssign({ state }: { state: EventState }) {
  const [users, setUsers] = useState<User[]>([]);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [email, setEmail] = useState('');
  const [component, setComponent] = useState<ScoringComponentKey>('technicalReport');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = async () => {
    try {
      const [u, m] = await Promise.all([
        fetch(`${apiBase()}/api/db/users`, { headers: { ...authHeader() } }).then((r) => r.json()),
        fetch(`${apiBase()}/api/db/memberships`, { headers: { ...authHeader() } }).then((r) => r.json()),
      ]);
      if (Array.isArray(u)) setUsers(u);
      if (Array.isArray(m)) setMemberships(m);
    } catch {
      /* relay offline */
    }
  };
  useEffect(() => {
    void refresh();
  }, []);

  const judgeIds = new Set(memberships.filter((m) => m.role === 'judge' && (m.eventId == null || m.eventId === state.eventId)).map((m) => m.userId));
  const judges = users.filter((u) => judgeIds.has(u.id));

  // A refused or dropped request must say so and give the buttons back.
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not save.');
    } finally {
      setBusy(false);
    }
  };

  const addJudge = async () => {
    if (!email.trim()) return;
    await run(async () => {
      const user = await UserService.upsert({ email: email.trim(), kind: 'org' });
      await MembershipService.grant(user.id, 'judge', { eventId: state.eventId, status: 'active' });
      setEmail('');
      await refresh();
    });
  };

  const seedJudges = async () => {
    await run(async () => {
      await seedDemoJudges(state.eventId);
      await refresh();
    });
  };

  const assignedTeams = (judgeId: string, comp: ScoringComponentKey) =>
    new Set((state.judgeAssignments ?? []).filter((a) => a.judgeId === judgeId && a.component === comp).map((a) => a.teamId));

  // Round-robin the whole roster across judges for the current component.
  const distributeAll = async () => {
    if (judges.length === 0) return;
    await run(async () => {
      for (let i = 0; i < state.teams.length; i++) {
        const judge = judges[i % judges.length];
        // eslint-disable-next-line no-await-in-loop
        await JudgeAssignmentService.assign(judge.id, state.teams[i].id, component);
      }
    });
  };

  return (
    <div className="cx-section">
      <div className="cx-card">
        <h2 style={{ marginTop: 0 }}>Judges</h2>
        <p className="cx-section-desc">Add a judge by email (creates their sign-in account), then assign teams below. Judges score in the Judge portal.</p>
        <div className="cx-row">
          <input placeholder="judge@school.edu" value={email} onChange={(e) => setEmail(e.target.value)} style={{ minWidth: 260 }} />
          <button className="cx-btn primary" disabled={busy || !email.trim()} onClick={() => void addJudge()}>
            {busy ? 'Adding…' : 'Add judge'}
          </button>
          <button className="cx-btn ghost" disabled={busy} onClick={() => void seedJudges()} title="Create a demo roster of judges + a couple of org accounts">
            Seed demo judges
          </button>
          {judges.length === 0 && <span className="cx-muted">No judges yet.</span>}
        </div>
        {error && <p className="in-error">{error}</p>}
        {judges.length > 0 && (
          <div className="cx-judge-chips">
            {judges.map((j) => {
              const counts = COMPONENTS.map((c) => assignedTeams(j.id, c.id).size).reduce((a, b) => a + b, 0);
              return <span key={j.id} className="cx-chip">{j.displayName || j.email} <em>{counts}</em></span>;
            })}
          </div>
        )}
      </div>

      <div className="cx-card" style={{ marginTop: '1rem' }}>
        <div className="cx-row cx-between">
          <h2 style={{ margin: 0 }}>Assignments</h2>
          <label className="cx-row">
            <span className="cx-muted">Component</span>
            <select value={component} onChange={(e) => setComponent(e.target.value as ScoringComponentKey)}>
              {COMPONENTS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <button className="cx-btn ghost sm" disabled={busy || judges.length === 0} onClick={() => void distributeAll()} title="Round-robin every team across the judges">
              Distribute all
            </button>
          </label>
        </div>
        {judges.length === 0 ? (
          <p className="cx-empty">Add a judge (or seed demo judges) to start assigning teams.</p>
        ) : (
          judges.map((j) => {
            const assigned = assignedTeams(j.id, component);
            return (
              <details key={j.id} className="cx-card" style={{ marginTop: '0.75rem' }}>
                <summary>
                  <strong>{j.displayName || j.email}</strong> <span className="cx-muted">· {assigned.size} team(s) for {COMPONENTS.find((c) => c.id === component)?.label}</span>
                </summary>
                <div style={{ marginTop: '0.75rem' }}>
                  <MultiTeamSelect
                    teams={state.teams}
                    selectedIds={assigned}
                    onToggle={(teamId, next) => void run(() => JudgeAssignmentService.setAssignment(j.id, teamId, component, next))}
                    onSelectAll={(ids) => void run(() => JudgeAssignmentService.assignMany(j.id, ids, component))}
                    onClearAll={(ids) => void run(async () => { for (const id of ids) await JudgeAssignmentService.unassign(j.id, id, component); })}
                  />
                </div>
              </details>
            );
          })
        )}
      </div>
    </div>
  );
}
