import type { EventState, Team } from '../../eventData/types';
import { feesForTeam } from '../../eventData/selectors';

/**
 * Team dashboard home — a scannable "state of your competition" card: registration
 * status, category (+ lock), fee/payment standing, and the next checkpoint deadlines.
 */
export function TeamOverviewPanel({ team, state }: { team: Team; state: EventState }) {
  const fees = feesForTeam(state, team.id);
  const paid = fees.filter((f) => f.status === 'paid').length;
  const outstanding = fees.filter((f) => f.status === 'unpaid');

  const upcoming = (state.checkpoints ?? [])
    .filter((c) => c.active !== false)
    .map((c) => {
      const sub = (state.checkpointSubmissions ?? []).find((s) => s.checkpointId === c.id && s.teamId === team.id);
      return { checkpoint: c, sub };
    })
    .filter((x) => !x.sub || (x.sub.status !== 'passed' && x.sub.status !== 'scored'))
    .sort((a, b) => (a.checkpoint.order ?? 0) - (b.checkpoint.order ?? 0))
    .slice(0, 4);

  const regTone = team.registrationStatus === 'registered' || team.approvedForBroadcast ? 'ok' : team.registrationStatus === 'withdrawn' ? 'warn' : 'pending';

  return (
    <>
      <section className="portal-card">
        <h2>Overview</h2>
        <div className="portal-statgrid">
          <Stat label="Registration" value={team.registrationStatus ?? (team.approvedForBroadcast ? 'registered' : 'pending')} tone={regTone} />
          <Stat label="Category" value={team.category ?? '—'} sub={team.categoryLocked ? 'locked' : undefined} />
          <Stat label="Fees paid" value={`${paid} / ${fees.length}`} tone={outstanding.length === 0 && fees.length > 0 ? 'ok' : undefined} />
          <Stat label="Team #" value={team.teamNumber || '—'} />
        </div>
      </section>

      <section className="portal-card">
        <h2>Fees &amp; payments</h2>
        {fees.length === 0 ? (
          <p className="portal-help">No fees have been configured for this event yet.</p>
        ) : (
          <table className="portal-table">
            <tbody>
              {fees.map((f) => (
                <tr key={f.fee.id}>
                  <td>{f.fee.label}</td>
                  <td className="portal-num">${f.fee.amount.toLocaleString()}</td>
                  <td>
                    <span className={`portal-pill ${f.status === 'paid' ? 'ok' : f.status === 'unpaid' ? 'warn' : ''}`}>{f.status}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="portal-card">
        <h2>Upcoming checkpoints</h2>
        {upcoming.length === 0 ? (
          <p className="portal-help">You're all caught up — no open checkpoints. 🎉</p>
        ) : (
          <ul className="portal-list">
            {upcoming.map(({ checkpoint, sub }) => (
              <li key={checkpoint.id}>
                <strong>{checkpoint.name}</strong>
                <span className={`portal-pill ${sub?.status === 'changes_requested' ? 'warn' : ''}`}>{sub?.status ?? 'not started'}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="portal-stat">
      <span className={`portal-stat-n ${tone ?? ''}`}>{value}</span>
      <span className="portal-stat-l">{label}{sub ? ` · ${sub}` : ''}</span>
    </div>
  );
}
