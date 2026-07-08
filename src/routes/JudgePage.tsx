import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useEventState } from '../eventData/useEventState';
import { useAuth } from '../lib/auth';
import { ScoreSheetService, JudgeAssignmentService } from '../eventData/scoringService';
import { CheckpointSubmissionService, CheckpointService } from '../eventData/checkpointService';
import { rocketForTeam } from '../eventData/selectors';
import { categoryLabel } from '../eventData/categories';
import type { Criterion, Rubric } from '../scoring/types';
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
                <select value={teamId} onChange={(e) => setTeamId(e.target.value)}>
                  {teamOptions.map((t) => (
                    <option key={t.id} value={t.id}>#{t.teamNumber} {t.teamName}</option>
                  ))}
                </select>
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
            <div className="cx-split">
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
        <iframe title="submitted document" src={url} style={{ width: '100%', height: '60vh', border: '1px solid var(--border)', borderRadius: 'var(--radius)' }} />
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
                    <strong>{c.title} <span className="in-muted">/ {c.maxPoints}</span></strong>
                    {c.description && <p className="in-muted" style={{ margin: '0.25rem 0' }}>{c.description}</p>}
                    {c.kind === 'passFail' ? (
                      <div className="cx-row">
                        <button className={`in-btn ${line?.points ? 'ok' : ''}`} onClick={() => setPoints(c, c.passFailPoints ?? c.maxPoints, `${c.id}.pass`)}>Pass ({c.passFailPoints ?? c.maxPoints})</button>
                        <button className={`in-btn ${line && line.points === 0 ? 'warn' : ''}`} onClick={() => setPoints(c, 0, `${c.id}.fail`)}>Fail (0)</button>
                      </div>
                    ) : (
                      <div className="cx-row">
                        {(c.bands ?? []).map((b) => (
                          <button key={b.id} className={`in-btn ${line?.bandId === b.id ? 'primary' : ''}`} title={b.guidance} onClick={() => setPoints(c, Math.round((b.min + b.max) / 2), b.id)}>{b.label}</button>
                        ))}
                        <input type="number" style={{ width: 70 }} value={line?.points ?? ''} onChange={(e) => setPoints(c, Number(e.target.value), line?.bandId)} />
                      </div>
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
