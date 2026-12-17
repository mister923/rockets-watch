import { useState } from 'react';
import type { EventState, PayloadCategory, ScoringComponentKey, TeamScore } from '../../eventData/types';
import { LedgerService, ScoringService, TeamScoreService, consolidate } from '../../eventData/scoringService';
import { IREC2026_PENALTY_CATALOG, IREC2026_CATEGORIES } from '../../scoring';
import { buildTeamAuditWorkbook, downloadWorkbook } from '../../scoring/excelExport';
import { categoryLabel } from '../../eventData/categories';
import { teamCategoryText } from '../../lib/display';
import { searchTeams } from '../../lib/fuzzy';
import { ScoreBreakdown } from './ScoreBreakdown';

/** Competition-manager scoring console — standings + a two-pane rubric detail. */
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

const RUBRIC_COMPONENTS: { key: ScoringComponentKey; label: string }[] = [
  { key: 'technicalReport', label: 'Technical Report' },
  { key: 'designImplementation', label: 'Design & Build' },
  { key: 'podium', label: 'Podium' },
];

export function ScoringTab({ state }: { state: EventState }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const scores = state.teamScores ?? [];
  const byTeam = (id: string) => scores.find((x) => x.teamId === id);
  const shown = searchTeams(state.teams, query);

  const exportTeam = async (teamId: string) => {
    const team = state.teams.find((t) => t.id === teamId);
    const ts = byTeam(teamId);
    if (!team || !ts?.computed) return;
    const wb = await buildTeamAuditWorkbook(team, ts.computed);
    await downloadWorkbook(wb, `${team.teamNumber}-${team.teamName}-score.xlsx`);
  };

  return (
    <div className="cx-section">
      <div className="cx-card">
        <div className="cx-row cx-between">
          <input className="cx-search" placeholder="Search teams…" value={query} onChange={(e) => setQuery(e.target.value)} style={{ minWidth: 220 }} />
          <div className="cx-row">
            <button className="cx-btn primary" onClick={() => ScoringService.recomputeAll()}>Recompute all</button>
            <button className="cx-btn" onClick={() => { if (window.confirm(`Publish the scores of all ${state.teams.length} teams? Every team will see its result.`)) ScoringService.publishAll(); }}>Publish all</button>
          </div>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="cx-table cx-standings">
            <thead>
              <tr>
                <th>Team</th>
                <th>Category</th>
                <th className="cx-num">Progress<span className="cx-th-max">/60</span></th>
                <th className="cx-num">Tech Report<span className="cx-th-max">/200</span></th>
                <th className="cx-num">Design &amp; Build<span className="cx-th-max">/240</span></th>
                <th className="cx-num">Flight<span className="cx-th-max">/500</span></th>
                <th className="cx-num">Final<span className="cx-th-max">/1000</span></th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((team) => {
                const ts = byTeam(team.id);
                const c = ts?.computed;
                const active = selectedId === team.id;
                return (
                  <tr key={team.id} className={`cx-row-click${active ? ' is-active' : ''}`} onClick={() => setSelectedId(active ? null : team.id)}>
                    <td>
                      <strong>{team.teamName}</strong> <span className="cx-muted">#{team.teamNumber}</span>
                      {ts?.published && <span className="cx-pill ok" style={{ marginLeft: 6 }}>published</span>}
                    </td>
                    <td className="cx-muted">{ts && IREC2026_CATEGORIES.some((x) => x.id === ts.category) ? categoryLabel(ts.category) : teamCategoryText(team, state.rockets.find((r) => r.teamId === team.id))}</td>
                    <td className="cx-num">{c ? fmt(c.components.progress.points) : '—'}</td>
                    <td className="cx-num">{c ? fmt(c.components.technicalReport.points) : '—'}</td>
                    <td className="cx-num">{c ? fmt(c.components.designImplementation.points) : '—'}</td>
                    <td className="cx-num">{c ? fmt(c.components.flight.points) : '—'}</td>
                    <td className="cx-num"><strong>{c ? c.finalScore.toFixed(1) : '—'}</strong> {c?.disqualified && <span className="cx-pill danger">DQ</span>}</td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <button className="cx-btn ghost sm cx-nowrap" disabled={!c} onClick={() => void exportTeam(team.id)}>Export ↓</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {shown.length === 0 && <p className="cx-empty">No teams match “{query}”.</p>}
      </div>

      {selectedId && <ScoreDetail state={state} teamId={selectedId} />}
    </div>
  );
}

function ScoreDetail({ state, teamId }: { state: EventState; teamId: string }) {
  const team = state.teams.find((t) => t.id === teamId)!;
  const ts = TeamScoreService.get(teamId);
  const computed = ts?.computed;

  return (
    <div className="cx-card" style={{ marginTop: '1rem' }}>
      <div className="cx-row cx-between">
        <h2 style={{ margin: 0 }}>{team.teamName} <span className="cx-muted">#{team.teamNumber}</span></h2>
        <div className="cx-row">
          <button className="cx-btn primary" onClick={() => ScoringService.recompute(teamId)}>Recompute</button>
          <button className="cx-btn" onClick={() => { if (window.confirm(`Publish this score? ${team.teamName} will see it.`)) ScoringService.publish(teamId); }}>Publish</button>
        </div>
      </div>

      <div className="cx-split" style={{ marginTop: '0.75rem' }}>
        {/* Left — read-only breakdown */}
        <div className="cx-pane">
          <div className="cx-pane-head">Score breakdown</div>
          {computed ? <ScoreBreakdown r={computed} /> : <div className="cx-pane-body"><p className="cx-empty">Not computed yet — set inputs on the right, then Recompute.</p></div>}
        </div>

        {/* Right — inputs & consolidation */}
        <div className="cx-pane">
          <div className="cx-pane-head">Inputs &amp; consolidation</div>
          <div className="cx-pane-body">
            <TeamInputsCard teamId={teamId} ts={ts} guess={teamCategoryText(team, state.rockets.find((r) => r.teamId === teamId))} />
            <ProgressCard teamId={teamId} ts={ts} />
            {RUBRIC_COMPONENTS.map((comp) => (
              <ConsolidationCard key={comp.key} state={state} teamId={teamId} component={comp.key} label={comp.label} />
            ))}
            <LedgerCard teamId={teamId} />
          </div>
        </div>
      </div>
    </div>
  );
}

function TeamInputsCard({ teamId, ts, guess }: { teamId: string; ts?: TeamScore; guess: string }) {
  const known = IREC2026_CATEGORIES.some((c) => c.id === ts?.category);
  return (
    <div className="cx-card">
      <h4 className="cx-mini-h">Team inputs</h4>
      <div className="cx-mini-grid">
        <label className="cx-field-inline">
          <span className="cx-muted">Category</span>
          <select value={known ? ts?.category : ''} onChange={(e) => TeamScoreService.setInputs(teamId, { category: e.target.value })}>
            {!known && <option value="" disabled>From the rocket: {guess}</option>}
            {IREC2026_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
        <label className="cx-field-inline">
          <span className="cx-muted">Declared apogee (ft)</span>
          <input type="number" value={ts?.declaredApogeeFt ?? ''} disabled={ts?.declaredApogeeLocked} onChange={(e) => TeamScoreService.setInputs(teamId, { declaredApogeeFt: e.target.value === '' ? undefined : Number(e.target.value) })} />
        </label>
        <label className="cx-row" style={{ alignItems: 'center', gap: 6 }}>
          <input type="checkbox" checked={ts?.dtegCompliant ?? true} onChange={(e) => TeamScoreService.setInputs(teamId, { dtegCompliant: e.target.checked })} />
          <span>DTEG compliant</span>
        </label>
      </div>
    </div>
  );
}

const PF_KEYS = ['correctness', 'completeness', 'timeliness', 'namingCorrect'] as const;
const PF_LABELS = { correctness: 'Correct', completeness: 'Complete', timeliness: 'On time', namingCorrect: 'File named correctly' };

function ProgressCard({ teamId, ts }: { teamId: string; ts?: TeamScore }) {
  return (
    <div className="cx-card">
      <h4 className="cx-mini-h">Progress (Component A)</h4>
      {!ts && <p className="cx-muted">Recompute once to open this team's progress sheet.</p>}
      {(ts?.progress ?? []).map((p) => (
        <div key={p.key} className="cx-prow">
          <span className="cx-prow-key">{p.key}</span>
          <div className="cx-prow-btns">
            {PF_KEYS.map((k) => (
              <button key={k} className={`cx-toggle${p[k] ? ' is-on' : ''}`} onClick={() => TeamScoreService.setProgress(teamId, p.key, { [k]: !p[k] })}>
                {PF_LABELS[k]}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function ConsolidationCard({ state, teamId, component, label }: { state: EventState; teamId: string; component: ScoringComponentKey; label: string }) {
  const rubric = (state.rubrics ?? []).find((r) => r.component === component);
  const con = consolidate(teamId, component);
  const sheets = (state.scoreSheets ?? []).filter((s) => s.teamId === teamId && s.component === component && s.status === 'submitted');
  const overrides = TeamScoreService.get(teamId)?.overrides?.[component] ?? {};

  if (!rubric) return null;

  return (
    <div className="cx-card">
      <h4 className="cx-mini-h">{label} <span className="cx-muted">· {con.judgeCount} judge sheet{con.judgeCount === 1 ? '' : 's'}</span></h4>
      {rubric.sections.map((section) => (
        <div key={section.title} className="cx-rubric-section">
          <div className="cx-rubric-section-head">{section.title} <span className="cx-muted">/{section.maxPoints}</span></div>
          {section.criteria.map((crit) => {
            const perJudge = sheets.map((s) => s.lines.find((l) => l.criterionId === crit.id)?.points).filter((x): x is number => typeof x === 'number');
            const override = overrides[crit.id];
            return (
              <div key={crit.id} className={`cx-crit${con.outliers[crit.id] ? ' is-outlier' : ''}`}>
                <div className="cx-crit-title">{crit.title} <span className="cx-muted">/{crit.maxPoints}</span></div>
                <div className="cx-crit-body">
                  <span className="cx-crit-value">{fmt(con.values[crit.id] ?? 0)}</span>
                  {perJudge.length > 0 && <span className="cx-crit-judges">{perJudge.map((v, i) => <span key={i} className="cx-crit-chip">{fmt(v)}</span>)}</span>}
                  {con.outliers[crit.id] && <span className="cx-pill warn">spread</span>}
                  <label className="cx-crit-override">
                    <span className="cx-muted">override</span>
                    <input
                      type="number"
                      defaultValue={override ?? ''}
                      placeholder="—"
                      onBlur={(e) => {
                        const next = e.target.value === '' ? undefined : Number(e.target.value);
                        if (next !== override) TeamScoreService.setOverride(teamId, component, crit.id, next);
                      }}
                    />
                  </label>
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

function LedgerCard({ teamId }: { teamId: string }) {
  const ledger = LedgerService.forTeam(teamId);
  const [kind, setKind] = useState<'conduct' | 'payload' | 'cubeBonus'>('conduct');
  const catalog = kind === 'conduct' ? IREC2026_PENALTY_CATALOG.conduct : kind === 'payload' ? IREC2026_PENALTY_CATALOG.payload : IREC2026_PENALTY_CATALOG.bonuses;

  return (
    <div className="cx-card">
      <h4 className="cx-mini-h">Penalties &amp; bonuses</h4>
      {ledger.length === 0 && <p className="cx-muted">None applied.</p>}
      {ledger.map((l) => (
        <div key={l.id} className="cx-row cx-between cx-ledger-row">
          <span>{l.label} <span className={l.points < 0 ? 'cx-neg' : 'cx-pos'}>({l.points})</span></span>
          <button className="cx-btn ghost sm" onClick={() => LedgerService.remove(l.id)}>Remove</button>
        </div>
      ))}
      <div className="cx-row" style={{ marginTop: '0.5rem' }}>
        <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          <option value="conduct">Conduct (−20)</option>
          <option value="payload">Payload (−100)</option>
          <option value="cubeBonus">Cube bonus (+50)</option>
        </select>
        <select
          value=""
          aria-label="Add a penalty or bonus"
          onChange={(e) => {
            const item = catalog.find((x) => x.code === e.target.value);
            if (!item) return;
            void LedgerService.add({
              teamId,
              kind,
              points: item.points,
              code: item.code,
              label: item.label,
              recordedBy: 'admin',
              ...(kind === 'payload' ? { payloadCategory: item.code.replace('payload.', '') as PayloadCategory } : {}),
            });
          }}
        >
          <option value="">Add…</option>
          {catalog.map((x) => <option key={x.code} value={x.code}>{x.label}</option>)}
        </select>
      </div>
    </div>
  );
}
