import type { ScoringResult } from '../../scoring/types';

/**
 * Read-only score breakdown — renders the engine's ScoringResult verbatim:
 * the A/B/C/D rollup, the apogee formula, penalties/bonuses, DQ/eligibility
 * reasons and the full audit trace. No math here; the engine already did it.
 */
export function ScoreBreakdown({ r }: { r: ScoringResult }) {
  const c = r.components;
  const rows: [string, number, number, string?][] = [
    ['Progress (A)', c.progress.points, c.progress.max],
    ['Technical Report (B)', c.technicalReport.points, c.technicalReport.max],
    ['Design & Build (C)', c.designImplementation.points, c.designImplementation.max, c.designImplementation.buildQualityCapped ? 'Build Quality capped (DTEG)' : undefined],
    ['Flight (D)', c.flight.points, c.flight.max],
  ];

  return (
    <div className="cx-pane-body">
      <div className="cx-card">
        <div className="cx-score-final">
          <span className="cx-score-n">{r.finalScore.toFixed(1)}</span>
          <span className="cx-muted"> / 1000</span>
          {r.disqualified && <span className="cx-pill danger">DISQUALIFIED</span>}
          {!r.eligibility.categoryPlacementEligible && !r.disqualified && <span className="cx-pill warn">not eligible for placement</span>}
        </div>
        <table className="cx-table">
          <tbody>
            {rows.map(([label, pts, max, note]) => (
              <tr key={label}>
                <td>{label}{note && <span className="cx-muted"> · {note}</span>}</td>
                <td className="cx-num">{pts.toFixed(1)} / {max}</td>
              </tr>
            ))}
            <tr>
              <td>Earned (A+B+C+D)</td>
              <td className="cx-num">{r.earnedBeforeAdjust.toFixed(1)}</td>
            </tr>
            <tr>
              <td>Adjustments</td>
              <td className="cx-num">{r.adjustments >= 0 ? '+' : ''}{r.adjustments}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="cx-card">
        <h4 className="cx-mini-h">Flight — apogee</h4>
        <p className="cx-muted" style={{ fontFamily: 'var(--mono)', fontSize: '0.8rem' }}>{c.flight.apogee.formula}</p>
        <div className="cx-mini-grid">
          <Mini label="Target" value={`${c.flight.apogee.targetFt.toLocaleString()} ft`} />
          <Mini label="Actual" value={c.flight.apogee.actualFt != null ? `${c.flight.apogee.actualFt.toLocaleString()} ft` : '—'} />
          <Mini label="Error" value={`${Math.round(c.flight.apogee.errorFt).toLocaleString()} ft`} />
          <Mini label="Apogee pts" value={c.flight.apogee.points.toFixed(1)} />
          <Mini label="Recovery" value={c.flight.recovery.success ? `+${c.flight.recovery.points}` : '0'} />
        </div>
      </div>

      {(r.penalties.length > 0 || r.bonuses.length > 0) && (
        <div className="cx-card">
          <h4 className="cx-mini-h">Penalties &amp; bonuses</h4>
          <ul className="cx-plain-list">
            {r.penalties.map((p, i) => <li key={`p${i}`}>{p.label} <span className="cx-neg">{p.points}</span></li>)}
            {r.bonuses.map((b, i) => <li key={`b${i}`}>{b.label} <span className="cx-pos">+{b.points}</span></li>)}
          </ul>
        </div>
      )}

      {(r.dqReasons.length > 0 || (!r.eligibility.categoryPlacementEligible && r.eligibility.reasons.length > 0)) && (
        <div className="cx-card">
          <h4 className="cx-mini-h">Flags</h4>
          <ul className="cx-plain-list">
            {r.dqReasons.map((d, i) => <li key={`dq${i}`} className="cx-neg">DQ: {d}</li>)}
            {r.eligibility.reasons.map((e, i) => <li key={`el${i}`} className="cx-muted">{e}</li>)}
          </ul>
        </div>
      )}

      <details className="cx-card">
        <summary>Audit trace ({r.trace.length} steps)</summary>
        <table className="cx-table">
          <tbody>
            {r.trace.map((t, i) => (
              <tr key={i}><td>{t.label}</td><td style={{ fontFamily: 'var(--mono)', fontSize: '0.78rem' }}>{t.formula}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="cx-stat">
      <div className="cx-stat-n" style={{ fontSize: '1rem' }}>{value}</div>
      <div className="cx-stat-l">{label}</div>
    </div>
  );
}
