import { useState } from 'react';
import type { EventState } from '../../eventData/types';
import { CheckpointService, CheckpointSubmissionService } from '../../eventData/checkpointService';
import { searchTeams } from '../../lib/fuzzy';
import { statusText } from '../../lib/display';

/** Staff console: checkpoint schedule + a per-checkpoint review queue. */
export function CheckpointsTab({ state }: { state: EventState }) {
  const checkpoints = CheckpointService.list();
  const [selected, setSelected] = useState<string | null>(checkpoints[0]?.id ?? null);
  const [teamQuery, setTeamQuery] = useState('');
  const cp = checkpoints.find((c) => c.id === selected);
  const allSubs = cp ? CheckpointSubmissionService.forCheckpoint(cp.id) : [];
  const teamName = (id: string) => state.teams.find((t) => t.id === id)?.teamName ?? id;
  // Fuzzy-filter the queue by team.
  const matchedTeamIds = new Set(searchTeams(state.teams, teamQuery).map((t) => t.id));
  const subs = teamQuery.trim() ? allSubs.filter((s) => matchedTeamIds.has(s.teamId)) : allSubs;

  const decide = (id: string, decision: 'failed' | 'changes_requested', question: string) => {
    const note = window.prompt(question);
    if (note !== null) CheckpointSubmissionService.review(id, decision, note.trim() || undefined);
  };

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
                {c.name} <span className="in-btn-count">({count.length}{pending ? ` · ${pending} pending` : ''})</span>
              </button>
            );
          })}
        </div>
      </div>

      {cp && (
        <div className="in-card">
          <h3>
            {cp.name} — review queue <span className="in-muted">({cp.submissionType === 'passfail' ? 'pass / fail' : cp.submissionType})</span>
          </h3>
          <div className="in-bar">
            <input placeholder="Search teams…" value={teamQuery} onChange={(e) => setTeamQuery(e.target.value)} style={{ minWidth: 240 }} />
            {teamQuery.trim() && <span className="in-muted">{subs.length} of {allSubs.length}</span>}
          </div>
          {subs.length === 0 && <p className="in-muted">No submissions{teamQuery.trim() ? ' match' : ' yet'}.</p>}
          {subs.map((sub) => (
            <details key={sub.id} className="in-card">
              <summary>
                <strong>{teamName(sub.teamId)}</strong>{' '}
                <span className={`in-pill ${sub.status === 'failed' ? 'warn' : sub.status === 'passed' || sub.status === 'scored' ? 'ok' : ''}`}>{statusText(sub.status)}</span>{' '}
                {sub.onTime === false && <span className="in-pill warn">LATE</span>}
                {sub.namingOk === false && <span className="in-pill warn">NAMING</span>}
                {sub.scoreValue != null && <span className="in-muted">· {sub.scoreValue} pts</span>}
              </summary>
              <table className="in-table">
                <tbody>
                  {sub.values.map((v) => (
                    <tr key={v.key}>
                      <td>{cp.fields.find((x) => x.key === v.key)?.label ?? v.key}</td>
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
                  <button className="in-btn warn" onClick={() => decide(sub.id, 'failed', 'Why did it fail? The team sees this note.')}>
                    Fail
                  </button>
                  <button className="in-btn" onClick={() => decide(sub.id, 'changes_requested', 'What should the team change? The team sees this note.')}>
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
