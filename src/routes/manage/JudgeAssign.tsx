import { useEffect, useState } from 'react';
import type { EventState, Membership, ScoringComponentKey, User } from '../../eventData/types';
import { UserService, MembershipService } from '../../eventData/services';
import { JudgeAssignmentService } from '../../eventData/scoringService';
import { authHeader } from '../../lib/auth';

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

  const addJudge = async () => {
    if (!email.trim()) return;
    setBusy(true);
    const user = await UserService.upsert({ email: email.trim(), kind: 'org' });
    await MembershipService.grant(user.id, 'judge', { eventId: state.eventId });
    setEmail('');
    await refresh();
    setBusy(false);
  };

  const assignedTeams = (judgeId: string, comp: ScoringComponentKey) =>
    (state.judgeAssignments ?? []).filter((a) => a.judgeId === judgeId && a.component === comp).map((a) => a.teamId);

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
          {judges.length === 0 && <span className="cx-muted">No judges yet.</span>}
        </div>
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
          </label>
        </div>
        {judges.length === 0 ? (
          <p className="cx-empty">Add a judge to start assigning teams.</p>
        ) : (
          judges.map((j) => {
            const assigned = new Set(assignedTeams(j.id, component));
            return (
              <details key={j.id} className="cx-card" style={{ marginTop: '0.75rem' }}>
                <summary>
                  <strong>{j.displayName || j.email}</strong> <span className="cx-muted">· {assigned.size} team(s) for {COMPONENTS.find((c) => c.id === component)?.label}</span>
                </summary>
                <div className="cx-stats" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px,1fr))', marginTop: '0.75rem' }}>
                  {state.teams.slice(0, 60).map((t) => (
                    <label key={t.id} className="cx-row" style={{ fontSize: '0.85rem' }}>
                      <input
                        type="checkbox"
                        checked={assigned.has(t.id)}
                        onChange={() => void JudgeAssignmentService.assign(j.id, t.id, component)}
                        disabled={assigned.has(t.id)}
                      />
                      <span>
                        #{t.teamNumber} {t.teamName}
                      </span>
                    </label>
                  ))}
                </div>
                <p className="cx-muted" style={{ marginTop: '0.5rem' }}>Showing first 60 teams · checking a box assigns the team (assignments are additive).</p>
              </details>
            );
          })
        )}
      </div>
    </div>
  );
}
