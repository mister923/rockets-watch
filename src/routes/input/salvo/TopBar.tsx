import { useState } from 'react';
import { getEventStore } from '../../../eventData/EventStore';
import { SALVO_COLUMNS, SALVO_STAGE_GLYPHS, SALVO_STAGE_LABELS, type SalvoEntry } from '../../../eventData/salvo';
import { FeedbackImport } from '../FeedbackImport';
import { useBoard } from './shared';

/** Always says whether the work is safe. */
function SaveStatus() {
  const store = getEventStore();
  if (store.practice) return <span className="sv-save">Practice copy, this browser only</span>;
  const n = store.pendingCount;
  switch (store.status) {
    case 'loading': return <span className="sv-save" role="status">Loading event…</span>;
    case 'saving': return <span className="sv-save" role="status">Saving…</span>;
    case 'offline': return <span className="sv-save warn" role="status">Offline. {n ? `${n} change${n === 1 ? '' : 's'} kept here, will send` : 'Reconnecting'}</span>;
    case 'rejected': return <span className="sv-save bad" role="status">Not saved</span>;
    default: return <span className="sv-save ok" role="status" title={store.lastSavedAt ? `Last saved ${new Date(store.lastSavedAt).toLocaleTimeString()}` : undefined}>✓ All changes saved</span>;
  }
}

function practiceUrl(on: boolean): string {
  const url = new URL(window.location.href);
  if (on) url.searchParams.set('practice', '1'); else url.searchParams.delete('practice');
  return url.toString();
}

function ResetPractice() {
  const [sure, setSure] = useState(false);
  return (
    <button type="button" className={`sv-btn ${sure ? 'danger' : ''}`} onBlur={() => setSure(false)}
      onClick={() => { if (sure) getEventStore().resetPractice(); setSure(!sure); }}>{sure ? 'CLICK AGAIN TO RESET' : 'RESET PRACTICE'}</button>
  );
}

export function TopBar({ query, setQuery, results, find }: {
  query: string; setQuery: (q: string) => void; results: SalvoEntry[]; find: (teamId: string) => void;
}) {
  const { may, notify } = useBoard();
  const store = getEventStore();
  const edit = may.fly || may.queue || may.pad || may.team;
  return (
    <div className="sv-top">
      <button type="button" className="sv-btn" disabled={!edit || !store.canUndo} onClick={() => store.undo()}>UNDO</button>
      <button type="button" className="sv-btn" disabled={!edit || !store.canRedo} onClick={() => store.redo()}>REDO</button>
      <div className="sv-search">
        <input type="search" value={query} placeholder="Search number, team or university" aria-label="Search teams"
          onChange={(ev) => setQuery(ev.target.value)}
          onKeyDown={(ev) => { if (ev.key === 'Enter' && results[0]) find(results[0].team.id); if (ev.key === 'Escape') setQuery(''); }} />
        {query.trim() && <ul>
          {results.slice(0, 8).map((e) => (
            <li key={e.team.id}><button type="button" onClick={() => { find(e.team.id); setQuery(''); }}>
              <b>#{e.team.teamNumber}</b><span>{e.team.teamName}<small>{e.team.universityName}</small></span><em>{SALVO_STAGE_LABELS[e.stage]}</em>
            </button></li>
          ))}
          {results.length === 0 && <li className="sv-quiet">No team matches</li>}
          {results.length > 8 && <li className="sv-quiet">{results.length - 8} more. Keep typing to narrow it down.</li>}
        </ul>}
      </div>
      <SaveStatus />
      {!edit && <span className="sv-save">View only (notes allowed)</span>}
      <span className="sv-top-gap" />
      <FeedbackImport notify={notify} />
      {store.practice
        ? <><ResetPractice /><a className="sv-btn" href={practiceUrl(false)}>LEAVE PRACTICE</a></>
        : <a className="sv-btn" href={practiceUrl(true)} title="Try things out without touching the live event">PRACTICE COPY</a>}
      <a className="sv-btn" href="/admin/events">EVENTS</a>
    </div>
  );
}

/** Colour key wording, short enough for one row on a laptop. */
const KEY: Record<string, string> = { ffsr_complete: 'FFSR complete', on_deck: 'On-deck', on_pad: 'On the pads', launched: 'Recovery' };
const REMEMBER = 'rw-salvo-full-field';

/** Two single rows (counts; full field title, show/hide and colour key), then the field itself when shown. */
export function Overview({ find }: { find: (teamId: string) => void }) {
  const { board, matches } = useBoard();
  const [shown, setShown] = useState(() => {
    try { const saved = localStorage.getItem(REMEMBER); if (saved) return saved === '1'; } catch { /* use the default */ }
    return window.innerHeight >= 860;
  });
  const toggle = () => {
    setShown(!shown);
    try { localStorage.setItem(REMEMBER, shown ? '0' : '1'); } catch { /* remembered for this visit only */ }
  };
  const { counts } = board;
  return <>
    <div className="sv-counts" aria-label="Teams in each stage">
      {SALVO_COLUMNS.map(({ stages, title }) => (
        <span key={title} className={`sv-stage-${stages[0]}`}>
          {stages.length > 1
            ? `${counts.ffsr_ready} – FFSR waiting, ${counts.ffsr_in} in review`
            : `${counts[stages[0]]} – ${stages[0] === 'ffsr_complete' ? 'FFSR complete' : title}`}
        </span>
      ))}
    </div>
    <div className="sv-field-row">
      <h2>Full field at a glance</h2><span>{board.entries.length} teams</span>
      <button type="button" className="sv-btn small" aria-expanded={shown} onClick={toggle}>{shown ? 'HIDE' : 'SHOW'}</button>
      <div className="sv-key">
        {SALVO_COLUMNS.map(({ stages, title }) => (
          <span key={title} className={`sv-stage-${stages[0]}`}><i>{SALVO_STAGE_GLYPHS[stages[0]]}</i>{KEY[stages[0]] ?? title}</span>
        ))}
      </div>
    </div>
    {shown && <div className="sv-roster">
      {board.entries.map((e) => (
        <button type="button" key={e.team.id} title={`#${e.team.teamNumber} ${e.team.teamName}: ${SALVO_STAGE_LABELS[e.stage]}`} onClick={() => find(e.team.id)}
          className={`sv-dot sv-stage-${e.stage} ${matches ? (matches.has(e.team.id) ? 'sv-hit' : 'sv-dim') : ''}`}>
          {e.team.teamNumber}<i>{SALVO_STAGE_GLYPHS[e.stage]}</i>
        </button>
      ))}
    </div>}
  </>;
}
