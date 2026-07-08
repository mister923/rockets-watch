import { useState } from 'react';
import type { EventState } from '../../eventData/types';
import { CheckpointService, CheckpointSubmissionService } from '../../eventData/checkpointService';

/** Staff console: checkpoint schedule + a per-checkpoint review queue. */
export function CheckpointsTab({ state }: { state: EventState }) {
  const checkpoints = CheckpointService.list();
  const [selected, setSelected] = useState<string | null>(checkpoints[0]?.id ?? null);
  const cp = checkpoints.find((c) => c.id === selected);
  const subs = cp ? CheckpointSubmissionService.forCheckpoint(cp.id) : [];
  const teamName = (id: string) => state.teams.find((t) => t.id === id)?.teamName ?? id;

  return (
    <div className="in-stack">
      <div className="in-card">
        <h3>Checkpoint schedule</h3>
        <div className="in-bar" style={{ flexWrap: 'wrap' }}>
          {checkpoints.map((c) => {
            const count = CheckpointSubmissionService.forCheckpoint(c.id);
            const pending = count.filter((x) => x.status === 'submitted' || x.status === 'under_review').length;
            return (
              <button key={c.id} className={`in-btn ${selected === c.id ? 'primary' : ''}`} onClick={() => setSelected(c.id)}>
                {c.name} <span className="in-muted">({count.length}{pending ? ` · ${pending} pending` : ''})</span>
              </button>
            );
          })}
        </div>
      </div>

      {cp && (
        <div className="in-card">
          <h3>
            {cp.name} — review queue <span className="in-muted">({cp.submissionType})</span>
          </h3>
          {subs.length === 0 && <p className="in-muted">No submissions yet.</p>}
          {subs.map((sub) => (
            <details key={sub.id} className="in-card">
              <summary>
                <strong>{teamName(sub.teamId)}</strong>{' '}
                <span className={`in-pill ${sub.status === 'failed' ? 'warn' : sub.status === 'passed' || sub.status === 'scored' ? 'ok' : ''}`}>{sub.status}</span>{' '}
                {sub.onTime === false && <span className="in-pill warn">LATE</span>}
                {sub.namingOk === false && <span className="in-pill warn">NAMING</span>}
                {sub.scoreValue != null && <span className="in-muted">· {sub.scoreValue} pts</span>}
              </summary>
              <table className="in-table">
                <tbody>
                  {sub.values.map((v) => (
                    <tr key={v.key}>
                      <td>{v.key}</td>
                      <td>
                        {v.fileUrl ? (
                          <a href={v.fileUrl} target="_blank" rel="noreferrer">📄 {v.fileName ?? 'View document'}</a>
                        ) : (
                          v.fileName ?? String(v.value ?? '—')
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {cp.submissionType !== 'rubric' ? (
                <div className="in-bar">
                  <button
                    className="in-btn ok"
                    onClick={() => {
                      CheckpointSubmissionService.review(sub.id, 'passed');
                      CheckpointSubmissionService.approveIntoRoster(sub.id);
                    }}
                  >
                    Pass + apply to roster
                  </button>
                  <button className="in-btn warn" onClick={() => CheckpointSubmissionService.review(sub.id, 'failed')}>
                    Fail
                  </button>
                  <button className="in-btn" onClick={() => CheckpointSubmissionService.review(sub.id, 'changes_requested')}>
                    Request changes
                  </button>
                </div>
              ) : (
                <p className="in-muted">Rubric checkpoint — score in the Judge portal / Scoring tab.</p>
              )}
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
