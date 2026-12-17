import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useEventState } from '../eventData/useEventState';
import { useAuth } from '../lib/auth';
import { ScoreSheetService, JudgeAssignmentService } from '../eventData/scoringService';
import { CheckpointSubmissionService, CheckpointService } from '../eventData/checkpointService';
import { rocketForTeam, mediaUrl } from '../eventData/selectors';
import { teamCategoryText } from '../lib/display';
import { TeamSelect } from '../components/TeamSelect';
import { CoachMarks, CoachTipsButton } from '../components/CoachMarks';
import type { Criterion, RatingBand, Rubric } from '../scoring/types';
import type { EventState, ScoreLine, ScoreSheet, ScoringComponentKey, Team } from '../eventData/types';
import '../styles/input.css';
import '../styles/console.css';

const COMPONENTS: { id: ScoringComponentKey; label: string; cpKey?: string; dueBy: string; hint: string }[] = [
  { id: 'technicalReport', label: 'Technical Report', cpKey: 'ptr', dueBy: 'before launch week · Jun 15', hint: 'Review each team’s submitted report against the rubric.' },
  { id: 'designImplementation', label: 'Design & Implementation', dueBy: 'on-site · launch week', hint: 'Physically inspect each assigned rocket with the team during event days.' },
  { id: 'podium', label: 'Podium Session', dueBy: 'on-site · podium sessions', hint: 'Score the team’s podium presentation.' },
];

type ReviewStatus = 'submitted' | 'draft' | 'not_started';

interface ReviewRow {
  team: Team;
  component: ScoringComponentKey;
  status: ReviewStatus;
  points: number;
  max: number;
}

/** Judge portal — "My reviews" dashboard + the two-pane scoring surface. */
export function JudgePage() {
  const state = useEventState();
  const { user, signOut } = useAuth();
  const judgeId = user?.id ?? 'demo-judge';
  const assignments = JudgeAssignmentService.listForJudge(judgeId);

  const [view, setView] = useState<'overview' | 'score'>('overview');
  const [teamId, setTeamId] = useState<string>('');
  const [component, setComponent] = useState<ScoringComponentKey>('technicalReport');

  const rubric = (state.rubrics ?? []).find((r) => r.component === component);
  const team = state.teams.find((t) => t.id === teamId);

  const rows = useMemo(() => buildReviewRows(state, judgeId, assignments.map((a) => ({ teamId: a.teamId, component: a.component }))), [state, judgeId, assignments]);
  const submitted = rows.filter((r) => r.status === 'submitted').length;
  const drafts = rows.filter((r) => r.status === 'draft').length;
  const nextDue = COMPONENTS.find((c) => rows.some((r) => r.component === c.id && r.status !== 'submitted'));

  const openReview = (tid: string, comp: ScoringComponentKey) => {
    setTeamId(tid);
    setComponent(comp);
    setView('score');
  };

  // Prev/next through this component's assigned teams (the on-site walking flow).
  const walkList = rows.filter((r) => r.component === component).map((r) => r.team.id);
  const walkIdx = walkList.indexOf(teamId);

  return (
    <div className="cx-app">
      <main className="cx-main">
        <div className="cx-topbar">
          <span className="cx-crumb">Judge portal{user ? '' : ' · demo'}</span>
          <span className="cx-row" style={{ fontSize: '0.82rem' }}>
            <CoachTipsButton tourId={view === 'overview' ? 'judge-overview' : 'judge-score'} />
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

        {view === 'overview' ? (
          <div className="cx-page wide">
            <div className="cx-page-head">
              <div className="cx-eyebrow">Judging</div>
              <h1>My reviews</h1>
              <p className="cx-page-desc">Everything assigned to you, with progress and deadlines. Technical Report reviews happen before the event; Design &amp; Implementation is scored on-site as you inspect each rocket.</p>
            </div>

            <div className="cx-stats jd-strip">
              <Stat n={rows.length} l="Reviews assigned" />
              <Stat n={`${submitted} / ${rows.length}`} l="Submitted" accent={submitted < rows.length && rows.length > 0} />
              <Stat n={drafts} l="In draft" />
              <Stat n={nextDue ? nextDue.dueBy.split('·')[0].trim() : '—'} l={nextDue ? `Next: ${nextDue.label}` : 'All caught up'} small />
            </div>

            <div className="jd-groups">
              {COMPONENTS.map((c) => (
                <ReviewGroup key={c.id} def={c} rows={rows.filter((r) => r.component === c.id)} onOpen={openReview} />
              ))}
            </div>

            <div className="cx-card" style={{ marginTop: '1.5rem' }}>
              <div className="cx-row cx-between">
                <div>
                  <strong>Ad-hoc review</strong>
                  <p className="cx-muted" style={{ margin: '0.2rem 0 0' }}>{assignments.length ? 'Score a team outside your assignments.' : 'No teams are assigned to you yet — you can still score any team.'}</p>
                </div>
                <div className="cx-row">
                  {/* Ad-hoc = ANY team, not just assignments — D&I walk-ups included. */}
                  <TeamSelect teams={state.teams} value={teamId || undefined} onChange={(id) => setTeamId(id ?? '')} placeholder="Search teams…" />
                  <select value={component} onChange={(e) => setComponent(e.target.value as ScoringComponentKey)}>
                    {COMPONENTS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                  </select>
                  <button className="cx-btn primary" disabled={!teamId} onClick={() => setView('score')}>Open</button>
                </div>
              </div>
            </div>

            <CoachMarks
              tourId="judge-overview"
              steps={[
                { target: '.jd-strip', title: 'Your review load', body: 'How many reviews you’ve been assigned, what’s submitted, and what’s due next.' },
                { target: '.jd-groups', title: 'Reviews by component', body: 'Technical Report reviews happen before the event. Design & Implementation is your on-site inspection list — the teams you’ll physically visit during launch week.' },
                { target: '.jd-open-btn', title: 'Start a review', body: 'Open a team to score it. Your work saves as a draft automatically — submit when you’re done.' },
              ]}
            />
          </div>
        ) : (
          <div className="cx-page wide">
            <div className="cx-page-head">
              <button className="portal-link" style={{ marginBottom: '0.4rem' }} onClick={() => setView('overview')}>← My reviews</button>
              <div className="cx-row cx-between">
                <h1 style={{ margin: 0 }}>{COMPONENTS.find((c) => c.id === component)?.label}{team ? ` — ${team.teamName}` : ''}</h1>
                {walkIdx >= 0 && walkList.length > 1 && (
                  <span className="cx-row jd-walk">
                    <span className="cx-muted">Review {walkIdx + 1} of {walkList.length}</span>
                    <button className="cx-btn" disabled={walkIdx <= 0} onClick={() => setTeamId(walkList[walkIdx - 1])}>← Prev</button>
                    <button className="cx-btn" disabled={walkIdx >= walkList.length - 1} onClick={() => setTeamId(walkList[walkIdx + 1])}>Next team →</button>
                  </span>
                )}
              </div>
              <p className="cx-page-desc">{COMPONENTS.find((c) => c.id === component)?.hint}</p>
            </div>

            {rubric && team ? (
              <div className="cx-split cx-split-judge">
                {component === 'designImplementation' ? (
                  <InspectionPane state={state} team={team} />
                ) : (
                  <DocumentPane state={state} team={team} component={component} />
                )}
                <ScoringPane key={`${judgeId}-${teamId}-${component}`} rubric={rubric} judgeId={judgeId} teamId={teamId} component={component} />
              </div>
            ) : (
              <div className="cx-card"><p className="cx-empty">{team ? 'No rubric configured for this component.' : 'Pick a team from My reviews.'}</p></div>
            )}

            <CoachMarks
              tourId="judge-score"
              steps={[
                { target: '.cx-doc, .jd-inspect', title: 'The material', body: 'The submitted document — or, for Design & Implementation, the rocket you’re physically inspecting — stays on the left while you score.' },
                { target: '.cx-slider', title: 'Slide to score', body: 'Drag the slider — the colored zones and the chip show which band you’re in (Outstanding, Excellent…) with the rubric’s guidance.' },
                { target: '.cx-feedback', title: 'Feedback to the team', body: 'This note is published to the team with their score. Private ESRA notes below stay internal.' },
                { target: '.jd-submit', title: 'Submit when done', body: 'Everything autosaves as a draft. Submitting locks your sheet into the consolidated score.' },
              ]}
            />
          </div>
        )}
      </main>
    </div>
  );
}

function Stat({ n, l, accent, small }: { n: number | string; l: string; accent?: boolean; small?: boolean }) {
  return (
    <div className={`cx-stat${accent ? ' accent' : ''}`}>
      <div className="cx-stat-n" style={small ? { fontSize: '1.1rem', lineHeight: '1.7rem' } : undefined}>{n}</div>
      <div className="cx-stat-l">{l}</div>
    </div>
  );
}

function buildReviewRows(state: EventState, judgeId: string, assignments: { teamId: string; component: ScoringComponentKey }[]): ReviewRow[] {
  const sheets = state.scoreSheets ?? [];
  const rubricMax = (component: ScoringComponentKey) =>
    (state.rubrics ?? []).find((r) => r.component === component)?.sections.flatMap((s) => s.criteria).reduce((sum, c) => sum + c.maxPoints, 0) ?? 0;
  return assignments
    .map((a) => {
      const team = state.teams.find((t) => t.id === a.teamId);
      if (!team) return null;
      const sheet = sheets.find((s) => s.judgeId === judgeId && s.teamId === a.teamId && s.component === a.component);
      const status: ReviewStatus = sheet?.status === 'submitted' ? 'submitted' : sheet && sheet.lines.length > 0 ? 'draft' : 'not_started';
      return {
        team,
        component: a.component,
        status,
        points: sheet?.lines.reduce((sum, l) => sum + (l.points ?? 0), 0) ?? 0,
        max: rubricMax(a.component),
      };
    })
    .filter((r): r is ReviewRow => r != null)
    .sort((a, b) => Number(a.team.teamNumber) - Number(b.team.teamNumber));
}

function ReviewGroup({ def, rows, onOpen }: { def: (typeof COMPONENTS)[number]; rows: ReviewRow[]; onOpen: (teamId: string, comp: ScoringComponentKey) => void }) {
  const done = rows.filter((r) => r.status === 'submitted').length;
  return (
    <div className="cx-card jd-group">
      <div className="cx-row cx-between jd-group-head">
        <div>
          <strong>{def.label}</strong>
          <span className="cx-muted" style={{ marginLeft: 8, fontSize: '0.8rem' }}>due {def.dueBy}</span>
          <p className="cx-muted" style={{ margin: '0.2rem 0 0', fontSize: '0.82rem' }}>{def.hint}</p>
        </div>
        <div className="jd-progress">
          <span className="jd-progress-n">{done} / {rows.length}</span>
          <span className="jd-progress-bar"><span style={{ width: rows.length ? `${(done / rows.length) * 100}%` : '0%' }} /></span>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="cx-empty" style={{ padding: '0.6rem 0 0.2rem' }}>No teams assigned for this component.</p>
      ) : (
        <table className="cx-table jd-table">
          <tbody>
            {rows.map((r) => (
              <tr key={r.team.id}>
                <td><strong>{r.team.teamName}</strong> <span className="cx-muted">#{r.team.teamNumber}</span></td>
                <td className="cx-muted">{r.team.universityName}</td>
                <td>
                  {r.status === 'submitted' && <span className="cx-pill ok">Submitted · {r.points}/{r.max}</span>}
                  {r.status === 'draft' && <span className="cx-pill warn">Draft · {r.points}/{r.max}</span>}
                  {r.status === 'not_started' && <span className="cx-pill">Not started</span>}
                </td>
                <td style={{ textAlign: 'right' }}>
                  <button className="cx-btn ghost sm jd-open-btn" onClick={() => onOpen(r.team.id, r.component)}>
                    {r.status === 'not_started' ? 'Start review' : r.status === 'draft' ? 'Continue' : 'Open'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Left panes — the material being judged
// ---------------------------------------------------------------------------

function DocumentPane({ state, team, component }: { state: EventState; team: Team; component: ScoringComponentKey }) {
  const cpKey = COMPONENTS.find((c) => c.id === component)?.cpKey;
  const checkpoint = cpKey ? CheckpointService.list().find((c) => c.key === cpKey) : undefined;
  const submission = checkpoint ? CheckpointSubmissionService.find(team.id, checkpoint.id) : undefined;
  const fileVal = submission?.values.find((v) => v.fileName || v.fileUrl);

  return (
    <div className="cx-pane cx-doc">
      <div className="cx-pane-head">
        <span>Document</span>
        <span>{team.teamNumber ? `#${team.teamNumber}` : ''} {teamCategoryText(team, rocketForTeam(state, team.id))}</span>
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
            {submission.values.filter((v) => v.value != null && v.value !== '').map((v) => <SpecRow key={v.key} k={checkpoint?.fields.find((fd) => fd.key === v.key)?.label ?? v.key} v={String(v.value)} />)}
          </div>
        )}

        <RocketSpecs team={team} state={state} />
      </div>
    </div>
  );
}

/** On-site Design & Implementation inspection — the rocket IS the document. */
function InspectionPane({ state, team }: { state: EventState; team: Team }) {
  const rocket = rocketForTeam(state, team.id);
  const photo = mediaUrl(state, rocket?.rocketPhotoId ?? team.rocketPhotoId, false);
  const teamPhoto = mediaUrl(state, team.teamPhotoId, false);

  return (
    <div className="cx-pane cx-doc jd-inspect">
      <div className="cx-pane-head">
        <span>On-site inspection</span>
        <span>{team.teamNumber ? `#${team.teamNumber}` : ''} {teamCategoryText(team, rocketForTeam(state, team.id))}</span>
      </div>
      <div className="cx-pane-body">
        <h3 style={{ marginTop: 0 }}>{team.teamName}</h3>
        <p className="cx-muted" style={{ marginTop: 0 }}>{team.universityName}</p>
        <p className="jd-inspect-note">🔍 Score this rubric while physically inspecting the rocket with the team — design quality first, then build quality (workmanship, fasteners, finishing, integration).</p>

        {photo ? (
          <img src={photo} alt={rocket?.rocketName ?? 'rocket'} className="jd-inspect-photo" />
        ) : (
          <div className="jd-inspect-nophoto">No rocket photo on file</div>
        )}
        {teamPhoto && <img src={teamPhoto} alt="team" className="jd-inspect-photo small" />}

        <RocketSpecs team={team} state={state} />
      </div>
    </div>
  );
}

function RocketSpecs({ team, state }: { team: Team; state: EventState }) {
  const rocket = rocketForTeam(state, team.id);
  return (
    <div style={{ marginTop: '1rem' }}>
      <div className="cx-eyebrow">Rocket</div>
      <SpecRow k="Rocket" v={rocket?.rocketName} />
      <SpecRow k="Category" v={teamCategoryText(team, rocketForTeam(state, team.id))} />
      <SpecRow k="Propulsion" v={rocket?.propulsionType ?? rocket?.motorType} />
      <SpecRow k="COTS / SRAD" v={rocket?.cotsOrSrad} />
      <SpecRow k="Motor" v={rocket?.motorDesignation ?? rocket?.motorClass} />
      <SpecRow k="Total impulse (N·s)" v={rocket?.totalImpulseNs} />
      <SpecRow k="Expected apogee" v={rocket?.expectedAltitude} />
      <SpecRow k="Liftoff weight (kg)" v={rocket?.liftoffWeightKg} />
      <SpecRow k="Recovery" v={rocket?.recoverySystem} />
      <SpecRow k="Stability (cal)" v={rocket?.staticStabilityPct} />
    </div>
  );
}

function SpecRow({ k, v }: { k: string; v?: string | number }) {
  if (v == null || v === '') return null;
  return (
    <div className="cx-doc-field">
      <span className="k">{k}</span>
      {String(v)}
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
  const live: ScoreSheet = (state.scoreSheets ?? []).find((s) => s.id === sheet.id) ?? sheet;
  const [feedback, setFeedback] = useState(live.feedback ?? '');
  const [priv, setPriv] = useState(live.privateNotes ?? '');

  const [problem, setProblem] = useState('');
  const keep = (save: Promise<void>) => void save.then(() => setProblem(''), (e) => setProblem(`Not saved: ${e instanceof Error ? e.message : 'the server did not answer'}. Your scores are still on this page; change one to try again.`));

  const lineFor = (cid: string): ScoreLine | undefined => live.lines.find((l) => l.criterionId === cid);
  const setPoints = (c: Criterion, points: number, bandId?: string) =>
    keep(ScoreSheetService.setLine(sheet.id, { criterionId: c.id, points: Math.max(0, Math.min(points, c.maxPoints)), bandId, notes: lineFor(c.id)?.notes }));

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
        <textarea value={feedback} onChange={(e) => setFeedback(e.target.value)} onBlur={() => { if (feedback !== (live.feedback ?? '')) keep(ScoreSheetService.setMeta(sheet.id, { feedback })); }} placeholder="Constructive feedback the team will see…" />
      </div>

      <div className="cx-private">
        <div className="cx-note-label">🔒 Private ESRA notes <span className="tag" style={{ background: 'var(--gold-tint-pill)', color: 'var(--gold-soft)' }}>internal only</span></div>
        <textarea value={priv} onChange={(e) => setPriv(e.target.value)} onBlur={() => { if (priv !== (live.privateNotes ?? '')) keep(ScoreSheetService.setMeta(sheet.id, { privateNotes: priv })); }} placeholder="Internal notes for the judging panel — never shown to the team…" />
      </div>

      <div className="cx-row cx-between">
        <strong>Total: {total} / {max}</strong>
        <button className="cx-btn primary jd-submit" onClick={() => {
          const open = rubric.sections.flatMap((s) => s.criteria).filter((c) => !lineFor(c.id)).length;
          if (open && !window.confirm(`${open} ${open === 1 ? 'criterion is' : 'criteria are'} not scored yet and will count as 0. Submit anyway?`)) return;
          keep(ScoreSheetService.submit(sheet.id, { feedback, privateNotes: priv }));
        }}>Submit score sheet</button>
      </div>
      {problem && <p className="in-error" role="alert">{problem}</p>}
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
