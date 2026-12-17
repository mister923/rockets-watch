import { wasKept } from '../../lib/wasKept';
import { useState } from 'react';
import type { EventState, Team } from '../../eventData/types';
import { TeamScoreService } from '../../eventData/scoringService';

const COMPONENT_LABEL: Record<string, string> = { technicalReport: 'Technical Report', designImplementation: 'Design & Implementation', podium: 'Podium' };

/**
 * Team-facing transparency: the team's own score breakdown, the apogee formula
 * with their numbers, judge notes, and the score-inquiry form. Scores appear
 * only once published by the competition manager.
 */
export function TeamScorePanel({ team, state }: { team: Team; state: EventState }) {
  const ts = (state.teamScores ?? []).find((x) => x.teamId === team.id);
  const [inquiry, setInquiry] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  if (!ts || !ts.published || !ts.computed) {
    return (
      <section className="portal-card">
        <h2>My score</h2>
        <p className="in-muted">Your score has not been published yet. Final scores are released after the event.</p>
      </section>
    );
  }

  const r = ts.computed;
  const inquiryOpen = ts.inquiry?.windowClosesAt ? new Date().toISOString() < ts.inquiry.windowClosesAt : false;
  // Judge feedback (team-visible only — private ESRA notes are never included here).
  const feedback = (state.scoreSheets ?? [])
    .filter((s) => s.teamId === team.id && s.status === 'submitted' && s.feedback && s.feedback.trim())
    .map((s) => ({ component: s.component, text: s.feedback! }));

  return (
    <section className="portal-card">
      <h2>My score — {r.finalScore.toFixed(1)} / 1000{r.disqualified ? ' · DISQUALIFIED' : ''}</h2>
      <ScoreRows r={r} />

      {feedback.length > 0 && (
        <div className="in-card">
          <h3>Judge feedback</h3>
          {feedback.map((f, i) => (
            <div key={i} style={{ marginBottom: '0.75rem' }}>
              <div className="in-muted" style={{ textTransform: 'uppercase', fontSize: '0.75rem', letterSpacing: '0.06em' }}>{COMPONENT_LABEL[f.component] ?? f.component}</div>
              <p style={{ margin: '0.25rem 0' }}>{f.text}</p>
            </div>
          ))}
        </div>
      )}
      <details className="in-card">
        <summary>How this was calculated</summary>
        <table className="in-table">
          <tbody>
            {r.trace.map((t, i) => (
              <tr key={i}>
                <td>{t.label}</td>
                <td style={{ fontFamily: 'monospace' }}>{t.formula}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>

      {inquiryOpen ? (
        <div className="in-card">
          <h3>Raise a scoring inquiry</h3>
          <textarea value={inquiry} onChange={(e) => setInquiry(e.target.value)} placeholder="Describe your inquiry…" />
          <button
            className="in-btn primary"
            disabled={!inquiry.trim()}
            onClick={async () => {
              const text = inquiry.trim();
              TeamScoreService.openInquiry(team.id, text);
              setMsg('Sending…');
              const kept = await wasKept((s) => (s.teamScores ?? []).find((x) => x.teamId === team.id)?.inquiry?.teamMessage === text);
              setMsg(kept ? 'Inquiry submitted.' : 'Not sent. Your account cannot open an inquiry here; contact the organizers.');
              if (kept) setInquiry('');
            }}
          >
            Submit inquiry
          </button>
          {msg && <p className="in-muted">{msg}</p>}
        </div>
      ) : (
        <p className="in-muted">The inquiry window is closed.</p>
      )}
    </section>
  );
}

function ScoreRows({ r }: { r: NonNullable<EventState['teamScores']>[number]['computed'] }) {
  if (!r) return null;
  const rows: [string, number, number][] = [
    ['Progress (A)', r.components.progress.points, r.components.progress.max],
    ['Technical Report (B)', r.components.technicalReport.points, r.components.technicalReport.max],
    ['Design & Implementation (C)', r.components.designImplementation.points, r.components.designImplementation.max],
    ['Flight (D)', r.components.flight.points, r.components.flight.max],
  ];
  return (
    <table className="in-table">
      <tbody>
        {rows.map(([label, pts, max]) => (
          <tr key={label}>
            <td>{label}</td>
            <td>
              {pts.toFixed(1)} / {max}
            </td>
          </tr>
        ))}
        <tr>
          <td>Adjustments</td>
          <td>{r.adjustments >= 0 ? '+' : ''}{r.adjustments}</td>
        </tr>
      </tbody>
    </table>
  );
}
