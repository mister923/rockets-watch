import { useState } from 'react';
import type { EventState, PayloadCategory } from '../../eventData/types';
import { LedgerService, ScoringService, TeamScoreService, consolidate } from '../../eventData/scoringService';
import { IREC2026_PENALTY_CATALOG, IREC2026_CATEGORIES } from '../../scoring';
import { buildTeamAuditWorkbook, downloadWorkbook } from '../../scoring/excelExport';
import { categoryLabel } from '../../eventData/categories';

/** Competition-manager consolidated scoring view. */
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export function ScoringTab({ state }: { state: EventState }) {
  const [drill, setDrill] = useState<string | null>(null);
  const scores = state.teamScores ?? [];
  const byTeam = (id: string) => scores.find((x) => x.teamId === id);

  const exportTeam = async (teamId: string) => {
    const team = state.teams.find((t) => t.id === teamId);
    const ts = byTeam(teamId);
    if (!team || !ts?.computed) return;
    const wb = await buildTeamAuditWorkbook(team, ts.computed);
    await downloadWorkbook(wb, `${team.teamNumber}-${team.teamName}-score.xlsx`);
  };

  return (
    <div className="in-stack">
      <div className="in-card">
        <div className="in-bar" style={{ justifyContent: 'space-between' }}>
          <h3>Standings</h3>
          <div className="in-bar">
            <button className="in-btn primary" onClick={() => ScoringService.recomputeAll()}>
              Recompute all
            </button>
            <button className="in-btn" onClick={() => ScoringService.publishAll()}>
              Publish all
            </button>
          </div>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="in-table">
            <thead>
              <tr>
                <th>Team</th>
                <th>Category</th>
                <th>A</th>
                <th>B</th>
                <th>C</th>
                <th>D</th>
                <th>Final</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {state.teams.map((team) => {
                const ts = byTeam(team.id);
                const c = ts?.computed;
                return (
                  <tr key={team.id}>
                    <td>
                      <strong>{team.teamName}</strong> <span className="in-muted">#{team.teamNumber}</span>
                    </td>
                    <td className="in-muted">{categoryLabel(ts?.category ?? team.category)}</td>
                    <td>{c ? fmt(c.components.progress.points) : '—'}</td>
                    <td>{c ? fmt(c.components.technicalReport.points) : '—'}</td>
                    <td>{c ? fmt(c.components.designImplementation.points) : '—'}</td>
                    <td>{c ? fmt(c.components.flight.points) : '—'}</td>
                    <td>
                      <strong>{c ? c.finalScore.toFixed(1) : '—'}</strong> {c?.disqualified && <span className="in-pill warn">DQ</span>}
                    </td>
                    <td>
                      <button className="in-btn" onClick={() => setDrill(drill === team.id ? null : team.id)}>
                        {drill === team.id ? 'Close' : 'Details'}
                      </button>
                      <button className="in-btn" disabled={!c} onClick={() => void exportTeam(team.id)}>
                        Excel
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {drill && <TeamDrilldown state={state} teamId={drill} />}
    </div>
  );
}

function TeamDrilldown({ state, teamId }: { state: EventState; teamId: string }) {
  const team = state.teams.find((t) => t.id === teamId)!;
  const ts = TeamScoreService.get(teamId);
  const ledger = LedgerService.forTeam(teamId);
  const [ledgerKind, setLedgerKind] = useState<'conduct' | 'payload' | 'cubeBonus'>('conduct');

  const consolidatedTR = consolidate(teamId, 'technicalReport');

  return (
    <div className="in-card">
      <h3>{team.teamName} — inputs & consolidation</h3>

      <div className="in-grid">
        <label className="in-field">
          <span>Category</span>
          <select value={ts?.category ?? ''} onChange={(e) => TeamScoreService.setInputs(teamId, { category: e.target.value })}>
            {IREC2026_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="in-field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <input type="checkbox" checked={ts?.dtegCompliant ?? true} onChange={(e) => TeamScoreService.setInputs(teamId, { dtegCompliant: e.target.checked })} />
          <span>DTEG compliant</span>
        </label>
        <label className="in-field">
          <span>Declared apogee (ft) — Barrowman</span>
          <input
            type="number"
            value={ts?.declaredApogeeFt ?? ''}
            disabled={ts?.declaredApogeeLocked}
            onChange={(e) => TeamScoreService.setInputs(teamId, { declaredApogeeFt: Number(e.target.value) })}
          />
        </label>
      </div>

      <h4>Progress (Component A)</h4>
      <table className="in-table">
        <tbody>
          {(ts?.progress ?? []).map((p) => (
            <tr key={p.key}>
              <td>{p.key}</td>
              {(['correctness', 'completeness', 'timeliness', 'namingCorrect'] as const).map((k) => (
                <td key={k}>
                  <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                    <input type="checkbox" checked={p[k]} onChange={(e) => TeamScoreService.setProgress(teamId, p.key, { [k]: e.target.checked })} />
                    {k}
                  </label>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <h4>Technical Report — multi-judge consolidation ({consolidatedTR.judgeCount} judge sheets)</h4>
      <table className="in-table">
        <tbody>
          {Object.entries(consolidatedTR.values).map(([cid, v]) => (
            <tr key={cid}>
              <td>{cid}</td>
              <td>{v}</td>
              <td>{consolidatedTR.outliers[cid] && <span className="in-pill warn">judge disagreement</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h4>Penalty / bonus ledger</h4>
      {ledger.map((l) => (
        <div key={l.id} className="in-bar" style={{ justifyContent: 'space-between' }}>
          <span>
            {l.label} <span className="in-muted">({l.points})</span>
          </span>
          <button className="in-btn" onClick={() => LedgerService.remove(l.id)}>
            Remove
          </button>
        </div>
      ))}
      <div className="in-bar">
        <select value={ledgerKind} onChange={(e) => setLedgerKind(e.target.value as typeof ledgerKind)}>
          <option value="conduct">Conduct (−20)</option>
          <option value="payload">Payload (−100)</option>
          <option value="cubeBonus">Cube bonus (+50)</option>
        </select>
        <select
          id="ledger-item"
          onChange={(e) => {
            const catalog = ledgerKind === 'conduct' ? IREC2026_PENALTY_CATALOG.conduct : ledgerKind === 'payload' ? IREC2026_PENALTY_CATALOG.payload : IREC2026_PENALTY_CATALOG.bonuses;
            const item = catalog.find((x) => x.code === e.target.value);
            if (!item) return;
            void LedgerService.add({
              teamId,
              kind: ledgerKind,
              points: item.points,
              code: item.code,
              label: item.label,
              recordedBy: 'admin',
              ...(ledgerKind === 'payload' ? { payloadCategory: item.code.replace('payload.', '') as PayloadCategory } : {}),
            });
            e.target.value = '';
          }}
        >
          <option value="">Add…</option>
          {(ledgerKind === 'conduct' ? IREC2026_PENALTY_CATALOG.conduct : ledgerKind === 'payload' ? IREC2026_PENALTY_CATALOG.payload : IREC2026_PENALTY_CATALOG.bonuses).map((x) => (
            <option key={x.code} value={x.code}>
              {x.label}
            </option>
          ))}
        </select>
      </div>

      <div className="in-bar">
        <button className="in-btn primary" onClick={() => ScoringService.recompute(teamId)}>
          Recompute
        </button>
        <button className="in-btn" onClick={() => ScoringService.publish(teamId)}>
          Publish
        </button>
      </div>
    </div>
  );
}
