import type { EventState, Team } from '../../eventData/types';
import { CheckpointService, CheckpointSubmissionService } from '../../eventData/checkpointService';
import { CheckpointForm } from './CheckpointForm';

/** Team-facing checkpoint list + submission forms (in the manage flow). */
export function TeamCheckpoints({ team, state: _state }: { team: Team; state: EventState }) {
  const checkpoints = CheckpointService.list();

  return (
    <section className="portal-card">
      <h2>Checkpoints</h2>
      <p className="portal-help">Submit each checkpoint before its deadline. Progress updates are pass/fail; late submissions are disqualifying.</p>
      {checkpoints.length === 0 && <p className="in-muted">No checkpoints configured yet.</p>}
      {checkpoints.map((cp) => {
        const sub = CheckpointSubmissionService.find(team.id, cp.id);
        return (
          <details key={cp.id} className="in-card">
            <summary>
              <strong>{cp.name}</strong>{' '}
              <span className="in-muted">{cp.submissionType}</span>{' '}
              {cp.deadline && <span className="in-muted">· due {new Date(cp.deadline).toLocaleDateString()}</span>}{' '}
              {sub ? <span className={`in-pill ${sub.status === 'failed' ? 'warn' : 'ok'}`}>{sub.status}</span> : <span className="in-pill">not started</span>}
            </summary>
            <div style={{ marginTop: '0.75rem' }}>
              <CheckpointForm checkpoint={cp} teamId={team.id} />
            </div>
          </details>
        );
      })}
    </section>
  );
}
