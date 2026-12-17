import type { AwardKind, EventState } from '../../eventData/types';
import { AwardService } from '../../eventData/awardService';
import { TeamService } from '../../eventData/services';
import { TeamSelect } from '../../components/TeamSelect';
import { searchTeams } from '../../lib/fuzzy';
import { useState } from 'react';

const MANUAL: { kind: AwardKind; label: string }[] = [
  { kind: 'sportsmanship', label: 'Team Sportsmanship' },
  { kind: 'teamSpirit', label: 'Nancy Squires Team Spirit' },
  { kind: 'videoChallenge', label: 'Team Video Challenge' },
  { kind: 'liveVideoChallenge', label: 'Live Rocket Video Challenge' },
];

/** Awards ceremony data: score-derived awards + manual conduct/video awards. */
export function AwardsTab({ state }: { state: EventState }) {
  const awards = AwardService.list();
  const [query, setQuery] = useState('');
  const teamName = (id?: string) => state.teams.find((t) => t.id === id)?.teamName ?? '— unassigned —';

  return (
    <div className="in-stack">
      <div className="in-card">
        <div className="in-bar" style={{ justifyContent: 'space-between' }}>
          <h3>Awards</h3>
          <button className="in-btn primary" onClick={() => {
              if (!awards.some((a) => a.status === 'final') || window.confirm('Rebuild the score-derived awards? Any of them marked final go back to draft.')) AwardService.computeStandings();
            }}>
            Compute from standings
          </button>
        </div>
        <p className="in-muted">Category places, overall winner, Barrowman and technical-achievement awards are derived from the scoring engine. Conduct/video awards are set manually below.</p>
        {awards.length === 0 && <p className="in-muted">No awards yet — compute from standings or add a manual award.</p>}
        {awards.map((a) => (
          <div key={a.id} className="in-bar" style={{ justifyContent: 'space-between' }}>
            <span>
              <strong>{a.name}</strong>{' '}
              {a.status === 'final' ? <span className="in-pill ok">FINAL</span> : <span className="in-pill">draft</span>}
            </span>
            <span className="in-bar">
              <TeamSelect teams={state.teams} value={a.winnerTeamId} noneLabel="— winner —" aria-label={`Winner of ${a.name}`} onChange={(id) => AwardService.update(a.id, { winnerTeamId: id })} />
              <button className="in-btn" onClick={() => AwardService.update(a.id, { status: a.status === 'final' ? 'draft' : 'final' })}>
                {a.status === 'final' ? 'Unfinalize' : 'Finalize'}
              </button>
              <button className="in-btn" aria-label={`Remove ${a.name}`} onClick={() => { if (window.confirm(`Remove ${a.name}?`)) AwardService.remove(a.id); }}>
                ✕
              </button>
            </span>
          </div>
        ))}
      </div>

      <div className="in-card">
        <h3>Add a manual award</h3>
        <div className="in-bar" style={{ flexWrap: 'wrap' }}>
          {MANUAL.map((m) => (
            <button key={m.kind} className="in-btn" onClick={() => AwardService.create(m.kind)}>
              + {m.label}
            </button>
          ))}
        </div>
      </div>

      <div className="in-card">
        <h3>Video challenge submissions</h3>
        <input className="in-search" type="search" placeholder="Find a team" aria-label="Find a team" value={query} onChange={(e) => setQuery(e.target.value)} />
        <table className="in-table">
          <tbody>
            {searchTeams(state.teams, query).map((t) => (
              <tr key={t.id}>
                <td>{t.teamName}</td>
                <td>
                  <input
                    placeholder="Video URL"
                    defaultValue={t.videoSubmissionUrl ?? ''}
                    onBlur={(e) => { if (e.target.value !== (t.videoSubmissionUrl ?? '')) TeamService.update(t.id, { videoSubmissionUrl: e.target.value }); }}
                  />
                </td>
                <td>
                  <input
                    placeholder="Live video URL"
                    defaultValue={t.liveVideoUrl ?? ''}
                    onBlur={(e) => { if (e.target.value !== (t.liveVideoUrl ?? '')) TeamService.update(t.id, { liveVideoUrl: e.target.value }); }}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="in-muted">Winner selection above uses <strong>{teamName(awards.find((a) => a.kind === 'videoChallenge')?.winnerTeamId)}</strong> for the Team Video Challenge.</p>
      </div>
    </div>
  );
}
