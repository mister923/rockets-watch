import { useMemo, useState } from 'react';
import type { EventState, Team } from '../../eventData/types';
import type { TeamMemberAccount } from '../../eventData/services';
import { WaiverService } from '../../eventData/services';
import { rocketForTeam } from '../../eventData/selectors';
import { teamFeeSummary } from '../../eventData/fees';
import { buildTeamTasks, teamReadiness, teamScoreLine, type TaskItem } from '../../eventData/teamTasks';
import { teamCategoryId, teamCategoryText } from '../../lib/display';
import { CoachMarks, CoachTipsButton } from '../../components/CoachMarks';

type PortalView = 'home' | 'fees' | 'checkpoints' | 'rocket' | 'score' | 'team' | 'status' | 'media';
type Filter = 'all' | 'dueSoon' | 'payments' | 'submissions' | 'team' | 'optional';

const LAUNCH_ISO = '2026-06-15T00:00:00-05:00';
const DAY = 24 * 60 * 60 * 1000;

/**
 * The team's home: a prioritized task inbox (direction C) with a mission-control
 * status strip on top (direction A). Task actions and rail links open the focused
 * detail views owned by ManageFlow via onNavigate.
 */
export function TeamInbox({
  team,
  state,
  roster,
  currentUserId,
  onNavigate,
  onRosterChanged,
}: {
  team: Team;
  state: EventState;
  roster: TeamMemberAccount[];
  currentUserId?: string;
  onNavigate: (view: PortalView, ref?: string) => void;
  onRosterChanged: () => void;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [showDone, setShowDone] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const tasks = useMemo(() => buildTeamTasks(state, team.id, { roster, currentUserId }), [state, team.id, roster, currentUserId]);
  const fees = useMemo(() => teamFeeSummary(state, team.id, { memberCount: roster.length || undefined }), [state, team.id, roster]);
  const readiness = teamReadiness(tasks);
  const score = teamScoreLine((state.teamScores ?? []).find((x) => x.teamId === team.id));
  const rocket = rocketForTeam(state, team.id);

  const daysToLaunch = Math.max(0, Math.floor((Date.parse(LAUNCH_ISO) - Date.now()) / DAY));
  const nextDeadlineTask = tasks.open.find((t) => t.deadline);

  const shown = tasks.open.filter((t) => {
    if (filter === 'all') return true;
    if (filter === 'dueSoon') return t.urgency === 'overdue' || t.urgency === 'urgent' || t.urgency === 'soon';
    if (filter === 'payments') return t.section === 'payments';
    if (filter === 'submissions') return t.section === 'submissions' || t.section === 'compliance';
    if (filter === 'team') return t.section === 'team';
    if (filter === 'optional') return t.section === 'optional';
    return true;
  });

  const runAction = async (t: TaskItem) => {
    if (t.action.kind === 'sign-waiver' && t.action.ref) {
      setBusy(t.id);
      await WaiverService.sign(t.action.ref);
      onRosterChanged();
      setBusy(null);
      return;
    }
    onNavigate((t.action.view ?? 'home') as PortalView, t.action.ref);
  };

  const FILTERS: { id: Filter; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: tasks.counts.all },
    { id: 'dueSoon', label: 'Due soon', count: tasks.counts.dueSoon },
    { id: 'payments', label: 'Payments', count: tasks.counts.payments },
    { id: 'submissions', label: 'Submissions', count: tasks.counts.submissions },
    { id: 'team', label: 'Team', count: tasks.counts.team },
    { id: 'optional', label: 'Optional', count: tasks.counts.optional },
  ];

  return (
    <div className="inbox">
      {/* Mission-control status strip (A) */}
      <div className="inbox-strip">
        <StatTile label="Launch week" value={`${daysToLaunch}`} unit="days" sub="June 15, 2026" tone="ink" />
        <StatTile label="Readiness" value={`${Math.round(readiness * 100)}%`} sub={`${tasks.done.length} of ${tasks.done.length + tasks.open.filter((t) => t.urgency !== 'optional').length} done`} tone="teal" bar={readiness} />
        {nextDeadlineTask ? (
          <StatTile label="Next deadline" value={nextDeadlineTask.daysToDeadline != null && nextDeadlineTask.daysToDeadline >= 0 ? `${nextDeadlineTask.daysToDeadline}` : 'Past'} unit={nextDeadlineTask.daysToDeadline != null && nextDeadlineTask.daysToDeadline >= 0 ? 'days' : ''} sub={nextDeadlineTask.title.replace(/^(Pay|Submit|Start|Draft|Fix|Upload|Address changes on) /, '')} tone={nextDeadlineTask.urgency === 'overdue' || nextDeadlineTask.urgency === 'urgent' ? 'urgent' : 'gold'} />
        ) : (
          <StatTile label="Next deadline" value="—" sub="nothing due" tone="teal" />
        )}
        <StatTile label="Balance due" value={`$${fees.balanceDue.toLocaleString()}`} sub={fees.balanceDue > 0 ? 'before Apr 10' : 'all settled'} tone={fees.balanceDue > 0 ? 'gold' : 'teal'} action={fees.balanceDue > 0 ? { label: 'Pay', onClick: () => onNavigate('fees') } : undefined} />
      </div>

      <div className="inbox-body">
        {/* Left rail: filters */}
        <aside className="inbox-rail">
          <div className="inbox-rail-group">
            {FILTERS.map((f) => (
              <button key={f.id} className={`inbox-filter${filter === f.id ? ' is-active' : ''}`} onClick={() => setFilter(f.id)}>
                <span>{f.label}</span>
                {f.count > 0 && <span className={`inbox-filter-count${f.id === 'dueSoon' ? ' hot' : ''}`}>{f.count}</span>}
              </button>
            ))}
          </div>
          <div className="inbox-rail-group">
            <div className="inbox-rail-label">Open</div>
            <button className="inbox-link" onClick={() => onNavigate('checkpoints')}>Progress reports</button>
            <button className="inbox-link" onClick={() => onNavigate('fees')}>Fees &amp; payments</button>
            <button className="inbox-link" onClick={() => onNavigate('score')}>Score &amp; feedback</button>
            <button className="inbox-link" onClick={() => onNavigate('rocket')}>Rocket &amp; flight</button>
            <button className="inbox-link" onClick={() => onNavigate('status')}>Launch-day status</button>
            <button className="inbox-link" onClick={() => onNavigate('team')}>Team &amp; waivers</button>
          </div>
        </aside>

        {/* Center: the feed */}
        <main className="inbox-feed">
          <div className="inbox-feed-head">
            <h2>Needs your attention</h2>
            <span className="portal-inline">
              <span className="portal-help">{shown.length} open · sorted by urgency</span>
              <CoachTipsButton tourId="team-inbox" />
            </span>
          </div>
          {shown.length === 0 ? (
            <div className="inbox-empty">🎉 Nothing here — you're caught up on this filter.</div>
          ) : (
            shown.map((t) => (
              <div key={t.id} className={`task-card u-${t.urgency}`}>
                <div className={`task-flag u-${t.urgency}`} />
                <div className="task-body">
                  <div className="task-top">
                    <span className={`task-badge u-${t.urgency}`}>{urgencyLabel(t)}</span>
                    <span className="task-title">{t.title}</span>
                  </div>
                  <div className="task-detail">{t.detail}</div>
                </div>
                <div className="task-action">
                  {t.amount != null && <span className="task-amount">${t.amount.toLocaleString()}</span>}
                  <button className={`portal-btn ${t.urgency === 'optional' ? 'ghost' : 'primary'}`} disabled={busy === t.id} onClick={() => runAction(t)}>
                    {busy === t.id ? '…' : t.action.label}
                  </button>
                </div>
              </div>
            ))
          )}

          {tasks.done.length > 0 && (
            <div className="inbox-done">
              <button className="inbox-done-head" onClick={() => setShowDone((s) => !s)}>
                <span>✓ Done · {tasks.done.length} complete</span>
                <span>{showDone ? '▲' : '▼'}</span>
              </button>
              {showDone && (
                <ul className="inbox-done-list">
                  {tasks.done.map((d) => (
                    <li key={d.id}>
                      <span className="inbox-done-check">✓</span>
                      <span className="inbox-done-title">{d.title}</span>
                      {d.note && <span className="inbox-done-note">{d.note}</span>}
                      {d.badge && <span className="portal-pill ok">{d.badge}</span>}
                      {d.feedbackRef && <button className="inbox-link inline" onClick={() => onNavigate('score')}>Judge feedback</button>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </main>

        {/* Right rail: context */}
        <aside className="inbox-context">
          <div className="inbox-ctx-card team">
            <div className="inbox-ctx-eyebrow">Team #{team.teamNumber} · IREC 2026</div>
            <div className="inbox-ctx-team">{team.teamName}</div>
            <div className="inbox-ctx-sub">{team.universityName}</div>
            {teamCategoryId(team, rocket) && <span className="portal-pill">{teamCategoryText(team, rocket)}</span>}
          </div>
          <div className="inbox-ctx-card">
            <div className="inbox-ctx-head">Rocket</div>
            {rocket ? (
              <>
                <div className="inbox-ctx-rocket">{rocket.rocketName}</div>
                <div className="inbox-ctx-grid">
                  <div><b>{rocket.expectedAltitude || (rocket.expectedAltitudeFt ? rocket.expectedAltitudeFt.toLocaleString() + ' ft' : '—')}</b><span>Target</span></div>
                  <div><b>{rocket.motorClass || rocket.motorDesignation || '—'}</b><span>Motor</span></div>
                </div>
                <button className="inbox-link" onClick={() => onNavigate('rocket')}>Rocket details →</button>
              </>
            ) : <p className="portal-help">Upload your .ork to add a rocket.</p>}
          </div>
          <CoachMarks
            tourId="team-inbox"
            steps={[
              { target: '.inbox-strip', title: 'Your competition at a glance', body: 'Days to launch week, overall readiness, your next deadline, and any balance due — always up top.' },
              { target: '.inbox-feed', title: 'What needs doing', body: 'Every open item — fees, progress reports, waivers, documents — sorted by urgency. Each card has one clear action.' },
              { target: '.inbox-rail', title: 'Filter and explore', body: 'Filter the feed (payments, submissions, team…) or jump straight to fees, your rocket, scores and more.' },
              { target: '.inbox-context', title: 'Team, rocket & score', body: 'Quick context about your team, your rocket, and how the 1000 points break down.' },
            ]}
          />
          <div className="inbox-ctx-card">
            <div className="inbox-ctx-head">Score</div>
            <div className="inbox-ctx-score">{score.published ? `${score.earned} / 1000` : 'Releases after event'}</div>
            <div className="inbox-ctx-bars">
              {[['Progress', 60], ['Tech Report', 200], ['Design & Build', 240], ['Flight', 500]].map(([l, p]) => (
                <div key={l as string} className="inbox-ctx-bar"><span>{l}</span><b>{p}</b></div>
              ))}
            </div>
            <button className="inbox-link" onClick={() => onNavigate('score')}>Score &amp; feedback →</button>
          </div>
        </aside>
      </div>
    </div>
  );
}

function urgencyLabel(t: TaskItem): string {
  if (t.urgency === 'overdue') return 'OVERDUE';
  if (t.urgency === 'urgent') return t.daysToDeadline != null ? `URGENT · ${t.daysToDeadline}d` : 'URGENT';
  if (t.urgency === 'soon') return t.daysToDeadline != null ? `DUE · ${t.daysToDeadline}d` : 'DUE SOON';
  if (t.urgency === 'optional') return 'OPTIONAL';
  return t.section.toUpperCase();
}

function StatTile({ label, value, unit, sub, tone, bar, action }: { label: string; value: string; unit?: string; sub?: string; tone: 'ink' | 'teal' | 'gold' | 'urgent'; bar?: number; action?: { label: string; onClick: () => void } }) {
  return (
    <div className={`stat-tile tone-${tone}`}>
      <div className="stat-tile-label">{label}</div>
      <div className="stat-tile-value">{value}{unit && <span className="stat-tile-unit"> {unit}</span>}</div>
      {bar != null && <div className="stat-tile-bar"><span style={{ width: `${Math.round(bar * 100)}%` }} /></div>}
      <div className="stat-tile-foot">
        {sub && <span className="stat-tile-sub">{sub}</span>}
        {action && <button className="stat-tile-action" onClick={action.onClick}>{action.label}</button>}
      </div>
    </div>
  );
}
