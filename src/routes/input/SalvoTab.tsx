import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { EventState } from '../../eventData/types';
import { getEventStore } from '../../eventData/EventStore';
import { salvoBoard } from '../../eventData/salvo';
import { useCan } from '../../lib/auth';
import { scoreTeam } from '../../lib/fuzzy';
import { CompleteColumn, FfsrColumn } from './salvo/FfsrColumn';
import { OnDeckColumn } from './salvo/OnDeckColumn';
import { PadsColumn } from './salvo/PadsColumn';
import { DoneColumn, RecoveryColumns } from './salvo/RecoveryColumns';
import { ReportColumn } from './salvo/ReportColumn';
import { TeamPanel } from './salvo/TeamPanel';
import { Overview, TopBar } from './salvo/TopBar';
import { BoardContext, type BoardCtx } from './salvo/shared';
import '../../styles/salvo.css';

/**
 * The launch-day salvo board: every team in one column, left to right, from not
 * yet reported to post-flight complete. Teams move only by buttons and pickers,
 * never by dragging. Wording and layout follow the 16 September 2026 review
 * (docs/feedback-response/jim-2026-09-16-requirements.md).
 */
export function SalvoBoard({ state }: { state: EventState }) {
  const practice = getEventStore().practice;
  const fly = useCan('flight.write') || practice;
  const queue = useCan('queue.write') || practice;
  const pad = useCan('pad.write') || practice;
  const team = useCan('team.edit') || practice;
  const media = useCan('graphics.control') || practice;

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  const board = useMemo(() => salvoBoard(state), [state]);
  const [openId, setOpenId] = useState<string | null>(null);
  const openEntry = openId ? board.entries.find((e) => e.team.id === openId) : undefined;
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(''), 9000);
    return () => window.clearTimeout(timer);
  }, [message]);

  const [query, setQuery] = useState('');
  const results = useMemo(() => {
    const q = query.trim().replace(/^#/, '');
    if (!q) return [];
    return board.entries.flatMap((entry) => {
      const score = scoreTeam(entry.team, q);
      return score == null ? [] : [{ entry, score }];
    }).sort((a, b) => b.score - a.score).map((r) => r.entry);
  }, [query, board.entries]);
  const matches = useMemo(() => (query.trim() ? new Set(results.map((e) => e.team.id)) : null), [query, results]);

  const wrap = useRef<HTMLDivElement>(null);
  const [jump, setJump] = useState('');
  const find = (teamId: string) => {
    setJump('');
    const card = wrap.current?.querySelector<HTMLElement>(`.salvo-board [data-team-id="${teamId}"]`);
    if (!card) return;
    card.scrollIntoView({ block: 'center', inline: 'center' });
    card.classList.remove('sv-flash');
    void card.offsetWidth; // restart the highlight when the same team is picked twice
    card.classList.add('sv-flash');
    window.setTimeout(() => card.classList.remove('sv-flash'), 2400);
  };

  // Fill the window below whatever header this page has, so the columns and the
  // sideways scroll bar are always on screen.
  useLayoutEffect(() => {
    const fit = () => {
      const el = wrap.current;
      const scroller = el?.closest('.input-page');
      if (el) el.style.setProperty('--sv-top', `${Math.round(el.getBoundingClientRect().top + (scroller?.scrollTop ?? 0))}px`);
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(document.body);
    window.addEventListener('resize', fit);
    return () => { watch.disconnect(); window.removeEventListener('resize', fit); };
  }, []);

  const ctx: BoardCtx = { state, board, now, may: { fly, queue, pad, team, media }, matches, open: setOpenId, notify: setMessage };
  const saveError = getEventStore().saveError;

  return (
    <BoardContext.Provider value={ctx}>
      <div className="salvo-wrap" ref={wrap}>
        <TopBar query={query} setQuery={setQuery} results={results} find={find} />
        {saveError && <p className="sv-alert" role="alert">{saveError}</p>}
        <Overview find={find} />
        <div className="salvo-board" tabIndex={0} aria-label="Salvo board, scrolls sideways">
          <ReportColumn jump={jump} setJump={setJump} />
          <FfsrColumn />
          <CompleteColumn />
          <OnDeckColumn />
          <PadsColumn />
          <RecoveryColumns />
          <DoneColumn />
        </div>
        {message && <div className="sv-toast" role="alert">{message}<button type="button" aria-label="Dismiss" onClick={() => setMessage('')}>×</button></div>}
      </div>
      {openEntry && <TeamPanel key={openEntry.team.id} entry={openEntry} onClose={() => setOpenId(null)} />}
    </BoardContext.Provider>
  );
}

export function SalvoTab({ state }: { state: EventState }) {
  return <SalvoBoard state={state} />;
}
