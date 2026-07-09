import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useEventState } from '../eventData/useEventState';
import { useAuth } from '../lib/auth';
import { ScoreSheetService, JudgeAssignmentService } from '../eventData/scoringService';
import { CheckpointSubmissionService, CheckpointService } from '../eventData/checkpointService';
import { rocketForTeam } from '../eventData/selectors';
import { categoryLabel } from '../eventData/categories';
import { TeamSelect } from '../components/TeamSelect';
import type { Criterion, RatingBand, Rubric } from '../scoring/types';
import type { EventState, ScoreLine, ScoringComponentKey, Team } from '../eventData/types';
import '../styles/input.css';
import '../styles/console.css';

const COMPONENTS: { id: ScoringComponentKey; label: string; cpKey?: string }[] = [
  { id: 'technicalReport', label: 'Technical Report', cpKey: 'ptr' },
  { id: 'designImplementation', label: 'Design & Build' },
  { id: 'podium', label: 'Podium Session' },
];

/** Judge portal — two-pane: the material on the left, scoring + feedback on the right. */
export function JudgePage() {
  const state = useEventState();
  const { user, signOut } = useAuth();
  const judgeId = user?.id ?? 'demo-judge';
  const assignments = JudgeAssignmentService.listForJudge(judgeId);

  const [teamId, setTeamId] = useState<string>(assignments[0]?.teamId ?? state.teams[0]?.id ?? '');
  const [component, setComponent] = useState<ScoringComponentKey>('technicalReport');
  const rubric = (state.rubrics ?? []).find((r) => r.component === component);
  const team = state.teams.find((t) => t.id === teamId);
  // A judge sees their assigned teams first; falls back to all teams if unassigned.
  const teamOptions = assignments.length ? state.teams.filter((t) => assignments.some((a) => a.teamId === t.id)) : state.teams;

  return (
    <div className="cx-app">
      <main className="cx-main">
        <div className="cx-topbar">
          <span className="cx-crumb">Judge portal{user ? '' : ' · demo'}</span>
          <span className="cx-row" style={{ fontSize: '0.82rem' }}>
            {user ? (
              <>
                <span className="cx-muted">{user.email}</span>
                <button className="cx-btn" onClick={signOut}>Sign out</button>
              </>
            ) : (
              <Link to="/login" className="cx-btn">Sign in</Link>
            )}
          </span>
        </div>

        <div className="cx-page wide">
          <div className="cx-page-head">
            <div className="cx-eyebrow">Judging</div>
            <h1>Score a submission</h1>
            <p className="cx-page-desc">Review the material on the left; score against the rubric and leave feedback on the right. Feedback reaches the team when scores publish; private notes stay internal.</p>
          </div>

          <div className="cx-card" style={{ marginBottom: '1.25rem' }}>
            <div className="cx-row">
              <label className="cx-row">
                <span className="cx-muted">Team</span>
                <TeamSelect teams={teamOptions} value={teamId} onChange={(id) => setTeamId(id ?? '')} placeholder="Search teams…" />
              </label>
              <label className="cx-row">
                <span className="cx-muted">Component</span>
                <select value={component} onChange={(e) => setComponent(e.target.value as ScoringComponentKey)}>
                  {COMPONENTS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
              </label>
              {assignments.length > 0 && <span className="cx-muted">{assignments.length} assigned to you</span>}
            </div>
          </div>

          {rubric && team ? (
            <div className="cx-split cx-split-judge">
              <DocumentPane state={state} team={team} component={component} />
              <ScoringPane key={`${judgeId}-${teamId}-${component}`} rubric={rubric} judgeId={judgeId} teamId={teamId} component={component} />
            </div>
          ) : (
            <div className="cx-card"><p className="cx-empty">No rubric configured for this component.</p></div>
          )}
        </div>
      </main>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Left pane — the material being judged
// ---------------------------------------------------------------------------

function DocumentPane({ state, team, component }: { state: EventState; team: Team; component: ScoringComponentKey }) {
  const rocket = rocketForTeam(state, team.id);
  const cpKey = COMPONENTS.find((c) => c.id === component)?.cpKey;
  const checkpoint = cpKey ? CheckpointService.list().find((c) => c.key === cpKey) : undefined;
  const submission = checkpoint ? CheckpointSubmissionService.find(team.id, checkpoint.id) : undefined;
  const fileVal = submission?.values.find((v) => v.fileName || v.fileUrl);

  const spec = (k: string, v?: string | number) =>
    v == null || v === '' ? null : (
      <div className="cx-doc-field" key={k}>
        <span className="k">{k}</span>
        {String(v)}
      </div>
    );

  return (
    <div className="cx-pane cx-doc">
      <div className="cx-pane-head">
        <span>Document</span>
        <span>{team.teamNumber ? `#${team.teamNumber}` : ''} {categoryLabel(team.category)}</span>
      </div>
      <div className="cx-pane-body">
        <h3 style={{ marginTop: 0 }}>{team.teamName}</h3>
        <p className="cx-muted" style={{ marginTop: 0 }}>{team.universityName}</p>

        {fileVal?.fileUrl ? (
          <DocumentEmbed url={fileVal.fileUrl} name={fileVal.fileName} />
        ) : fileVal ? (
          <div className="cx-doc-file">📄 {fileVal.fileName} <span className="cx-muted">(not stored)</span></div>
        ) : (
          <p className="cx-muted">No document uploaded for this component yet — score from the specs below and the poster/podium session.</p>
        )}

        {submission && submission.values.length > 0 && (
          <div style={{ marginTop: '1rem' }}>
            <div className="cx-eyebrow">Submission fields</div>
            {submission.values.filter((v) => v.value != null && v.value !== '').map((v) => spec(v.key, String(v.value)))}
          </div>
        )}

        <div style={{ marginTop: '1rem' }}>
          <div className="cx-eyebrow">Rocket</div>
          {spec('Rocket', rocket?.rocketName)}
          {spec('Category', categoryLabel(team.category))}
          {spec('Propulsion', rocket?.propulsionType ?? rocket?.motorType)}
          {spec('COTS / SRAD', rocket?.cotsOrSrad)}
          {spec('Motor', rocket?.motorDesignation ?? rocket?.motorClass)}
          {spec('Total impulse (N·s)', rocket?.totalImpulseNs)}
          {spec('Expected apogee', rocket?.expectedAltitude)}
          {spec('Liftoff weight (kg)', rocket?.liftoffWeightKg)}
        </div>
      </div>
    </div>
  );
}

/** Inline document viewer — embeds PDFs and images; links out otherwise. */
function DocumentEmbed({ url, name }: { url: string; name?: string }) {
  const hint = `${url} ${name ?? ''}`.toLowerCase();
  const isPdf = /\.pdf(\?|$|\s)/.test(hint);
  const isImg = /\.(png|jpe?g|gif|webp|svg)(\?|$|\s)/.test(hint);
  return (
    <div>
      <div className="cx-row cx-between" style={{ marginBottom: '0.5rem' }}>
        <span className="cx-doc-file">📄 {name ?? 'Document'}</span>
        <a className="cx-btn" href={url} target="_blank" rel="noreferrer">Open ↗</a>
      </div>
      {isPdf ? (
        <iframe title="submitted document" src={url} style={{ width: '100%', height: 'calc(100vh - 21rem)', minHeight: '60vh', border: '1px solid var(--border)', borderRadius: 'var(--radius)' }} />
      ) : isImg ? (
        <img src={url} alt={name ?? 'document'} style={{ maxWidth: '100%', borderRadius: 'var(--radius)', border: '1px solid var(--border)' }} />
      ) : (
        <p className="cx-muted">Preview not available for this file type — open it above.</p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Right pane — rubric + feedback + private notes
// ---------------------------------------------------------------------------

function ScoringPane({ rubric, judgeId, teamId, component }: { rubric: Rubric; judgeId: string; teamId: string; component: ScoringComponentKey }) {
  const sheet = useMemo(() => ScoreSheetService.ensure(judgeId, teamId, component), [judgeId, teamId, component]);
  const state = useEventState();
  const live = (state.scoreSheets ?? []).find((s) => s.id === sheet.id) ?? sheet;
  const [feedback, setFeedback] = useState(live.feedback ?? '');
  const [priv, setPriv] = useState(live.privateNotes ?? '');

  const lineFor = (cid: string): ScoreLine | undefined => live.lines.find((l) => l.criterionId === cid);
  const setPoints = (c: Criterion, points: number, bandId?: string) =>
    void ScoreSheetService.setLine(sheet.id, { criterionId: c.id, points: Math.max(0, Math.min(points, c.maxPoints)), bandId, notes: lineFor(c.id)?.notes });

  const total = live.lines.reduce((sum, l) => sum + (l.points ?? 0), 0);
  const max = rubric.sections.flatMap((s) => s.criteria).reduce((sum, c) => sum + c.maxPoints, 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div className="cx-pane">
        <div className="cx-pane-head">
          <span>Rubric</span>
          <span>{total} / {max}{live.status === 'submitted' ? ' · submitted' : ''}</span>
        </div>
        <div className="cx-pane-body in-stack">
          {rubric.sections.map((section) => (
            <div key={section.id}>
              <div className="cx-eyebrow" style={{ marginBottom: '0.5rem' }}>{section.title} · {section.maxPoints}</div>
              {section.criteria.map((c) => {
                const line = lineFor(c.id);
                return (
                  <div key={c.id} className="in-card">
                    <div className="cx-row cx-between">
                      <strong>{c.title}</strong>
                      <span className="cx-muted" style={{ whiteSpace: 'nowrap' }}>/ {c.maxPoints}</span>
                    </div>
                    {c.description && <p className="in-muted" style={{ margin: '0.25rem 0' }}>{c.description}</p>}
                    {c.kind === 'passFail' ? (
                      <div className="cx-row">
                        <button className={`in-btn ${line?.points ? 'ok' : ''}`} onClick={() => setPoints(c, c.passFailPoints ?? c.maxPoints, `${c.id}.pass`)}>Pass ({c.passFailPoints ?? c.maxPoints})</button>
                        <button className={`in-btn ${line && line.points === 0 ? 'warn' : ''}`} onClick={() => setPoints(c, 0, `${c.id}.fail`)}>Fail (0)</button>
                      </div>
                    ) : (
                      <CriterionSlider criterion={c} line={line} onCommit={(pts, bandId) => setPoints(c, pts, bandId)} />
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      <div className="cx-feedback">
        <div className="cx-note-label">✓ Feedback to team <span className="tag" style={{ background: 'var(--upper-soft)', color: 'var(--upper)' }}>published with scores</span></div>
        <textarea value={feedback} onChange={(e) => setFeedback(e.target.value)} onBlur={() => void ScoreSheetService.setMeta(sheet.id, { feedback })} placeholder="Constructive feedback the team will see…" />
      </div>

      <div className="cx-private">
        <div className="cx-note-label">🔒 Private ESRA notes <span className="tag" style={{ background: 'var(--gold-tint-pill)', color: 'var(--gold-soft)' }}>internal only</span></div>
        <textarea value={priv} onChange={(e) => setPriv(e.target.value)} onBlur={() => void ScoreSheetService.setMeta(sheet.id, { privateNotes: priv })} placeholder="Internal notes for the judging panel — never shown to the team…" />
      </div>

      <div className="cx-row cx-between">
        <strong>Total: {total} / {max}</strong>
        <button className="cx-btn primary" onClick={() => void ScoreSheetService.submit(sheet.id, { feedback, privateNotes: priv })}>Submit score sheet</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Criterion slider — drag to score; the band classification (Outstanding /
// Excellent / Satisfactory / Unsatisfactory) is hinted live from the rubric's
// band point-ranges, as colored track zones + a label chip + band guidance.
// ---------------------------------------------------------------------------

function sortedBands(c: Criterion): RatingBand[] {
  return [...(c.bands ?? [])].sort((a, b) => a.min - b.min);
}

function bandFor(c: Criterion, v: number): RatingBand | undefined {
  const bands = sortedBands(c);
  return (
    bands.find((b) => v >= b.min && v <= b.max) ??
    // Between-band gap (shouldn't happen with IREC data) — nearest band wins.
    bands.reduce<RatingBand | undefined>((best, b) => {
      const d = Math.min(Math.abs(v - b.min), Math.abs(v - b.max));
      const bd = best ? Math.min(Math.abs(v - best.min), Math.abs(v - best.max)) : Infinity;
      return d < bd ? b : best;
    }, undefined)
  );
}

/** Hue ramp worst→best (red → green), independent of theme. */
function bandHue(c: Criterion, band: RatingBand): number {
  const bands = sortedBands(c);
  const i = Math.max(bands.findIndex((b) => b.id === band.id), 0);
  const f = bands.length > 1 ? i / (bands.length - 1) : 1;
  return Math.round(8 + f * 132);
}

function trackGradient(c: Criterion): string {
  const bands = sortedBands(c);
  if (!bands.length || !c.maxPoints) return 'var(--bg-sunken)';
  const stops: string[] = [];
  for (const b of bands) {
    const color = `hsl(${bandHue(c, b)} 60% 50% / 0.32)`;
    stops.push(`${color} ${(b.min / c.maxPoints) * 100}%`, `${color} ${(b.max / c.maxPoints) * 100}%`);
  }
  return `linear-gradient(90deg, ${stops.join(', ')})`;
}

function CriterionSlider({ criterion: c, line, onCommit }: { criterion: Criterion; line?: ScoreLine; onCommit: (points: number, bandId?: string) => void }) {
  const [val, setVal] = useState<number | null>(line?.points ?? null);
  useEffect(() => {
    setVal(line?.points ?? null);
  }, [line?.points]);

  const v = val ?? 0;
  const band = bandFor(c, v);
  const scored = val != null;
  const hue = band ? bandHue(c, band) : 0;
  // Persist only on release/blur — setLine posts to the server per call.
  const commit = () => {
    if (val != null) onCommit(val, bandFor(c, val)?.id);
  };

  return (
    <div className={`cx-slider${scored ? '' : ' is-unscored'}`}>
      <input
        type="range"
        min={0}
        max={c.maxPoints}
        step={1}
        value={v}
        aria-label={`${c.title} score`}
        style={{ background: trackGradient(c) }}
        onChange={(e) => setVal(Number(e.target.value))}
        onMouseUp={commit}
        onTouchEnd={commit}
        onBlur={commit}
        onKeyUp={(e) => {
          if (e.key.startsWith('Arrow') || ['Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) commit();
        }}
      />
      <div className="cx-band-scale" aria-hidden>
        {sortedBands(c).map((b) => (
          // Scale shows just the band name — the chip below carries the exact range.
          <span key={b.id} style={{ flexGrow: Math.max(b.max - b.min, 1), color: `hsl(${bandHue(c, b)} 55% 38%)` }}>{b.label.replace(/\s*\(.*\)\s*$/, '')}</span>
        ))}
      </div>
      <div className="cx-slider-read">
        <span className="cx-slider-value">{scored ? val : '—'} <span className="cx-muted">/ {c.maxPoints}</span></span>
        {scored && band ? (
          <span className="cx-band-chip" style={{ background: `hsl(${hue} 60% 50% / 0.14)`, color: `hsl(${hue} 65% 34%)` }}>{band.label}</span>
        ) : (
          <span className="cx-band-chip unscored">not scored yet — drag to score</span>
        )}
      </div>
      {scored && band?.guidance && <p className="cx-band-guidance">{band.guidance}</p>}
    </div>
  );
}
