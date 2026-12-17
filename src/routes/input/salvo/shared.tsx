import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { EventState } from '../../../eventData/types';
import type { SalvoBoardModel, SalvoEntry } from '../../../eventData/salvo';
import { SalvoService } from '../../../eventData/salvoService';

/** What every column needs: live data, this person's permissions, and the board's own actions. */
export interface BoardCtx {
  state: EventState;
  board: SalvoBoardModel;
  now: number;
  may: { fly: boolean; queue: boolean; pad: boolean; team: boolean; media: boolean };
  /** Team ids matching the search, or null when the search is empty. */
  matches: Set<string> | null;
  open: (teamId: string) => void;
  /** Show a message the operator has to see (a refused move, for example). */
  notify: (message: string) => void;
}

export const BoardContext = createContext<BoardCtx | null>(null);
export function useBoard(): BoardCtx {
  const ctx = useContext(BoardContext);
  if (!ctx) throw new Error('useBoard outside SalvoBoard');
  return ctx;
}

/** "34m", "2h 05m", "3d". */
export function elapsed(iso: string | undefined, now: number): string {
  const mins = iso ? Math.max(0, Math.floor((now - Date.parse(iso)) / 60000)) : 0;
  if (!Number.isFinite(mins)) return '0m';
  if (mins < 60) return `${mins}m`;
  if (mins < 1440) return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;
  return `${Math.floor(mins / 1440)}d`;
}

export const radioIsOut = (e: SalvoEntry): boolean => !!e.assignment?.radioIssuedAt && !e.assignment.radioReturnedAt;

/** Range radio, R / NR. Starts at NR; only a person changes it. */
export function RadioToggle({ entry }: { entry: SalvoEntry }) {
  const { may } = useBoard();
  const out = radioIsOut(entry);
  return (
    <button type="button" className={`sv-flag ${out ? 'on' : ''}`} aria-pressed={out} disabled={!may.fly && !may.queue && !may.pad}
      title={out ? 'Radio is with the team. Click when it is returned (clears the serial number).' : 'Click when the radio is handed to the team.'}
      onClick={() => SalvoService.toggleRadio(entry.team.id)}>
      {out ? <><b>R</b> – Radio Issued</> : <><b>NR</b> – No Radio</>}
    </button>
  );
}

/** Transmitter frequencies, F / NF. Set by the frequency manager. */
export function FreqToggle({ entry }: { entry: SalvoEntry }) {
  const { may } = useBoard();
  const a = entry.assignment;
  if (!a) return null;
  const on = !!a.freqAssignedAt;
  return (
    <button type="button" className={`sv-flag ${on ? 'on' : ''}`} aria-pressed={on} disabled={!may.fly && !may.queue && !may.pad}
      title={on ? 'Transmitter frequencies have been given to the team.' : 'Click when transmitter frequencies have been given to the team.'}
      onClick={() => SalvoService.toggleFreqAssigned(a.id)}>
      {on ? <><b>F</b> – Freq Assigned</> : <><b>NF</b> – No Freq</>}
    </button>
  );
}

/** A team card: number and name (opens the information panel), university, then whatever the column adds. */
export function TeamCard({ e, pad, disabled, children }: {
  e: SalvoEntry; pad?: string;
  /** Locks the card's controls. Opening the panel always works: anyone may read it and add a note. */
  disabled?: boolean; children?: ReactNode;
}) {
  const { open, matches } = useBoard();
  const hit = matches?.has(e.team.id) ?? false;
  const notes = e.team.notes?.length ?? 0;
  return (
    <article data-team-id={e.team.id} className={`sv-card sv-stage-${e.stage} ${hit ? 'sv-hit' : ''} ${matches && !hit ? 'sv-dim' : ''}`}>
      <button type="button" className="sv-team" title="Open team information" onClick={() => open(e.team.id)}>
        <span className="sv-team-name">
          {pad && <span className="sv-team-pad">{pad} - </span>}
          <span className="sv-num">#{e.team.teamNumber}</span> {e.team.teamName}
        </span>
        {notes > 0 && <span className="sv-notes-badge" title={`${notes} operations note${notes === 1 ? '' : 's'}`}>✎ {notes}</span>}
      </button>
      <div className="sv-uni">{e.team.universityName}</div>
      {children && <fieldset className="sv-controls" disabled={disabled}>{children}</fieldset>}
    </article>
  );
}

/** Button that asks for one line of text in place, instead of a browser pop-up. */
export function AskButton({ label, ask, confirm, className = '', initial = '', title, disabled, onSubmit }: {
  disabled?: boolean; label: string; ask: string; confirm: string; className?: string; initial?: string; title?: string; onSubmit: (text: string) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const asking = text !== null;
  useEffect(() => { if (asking) input.current?.focus(); }, [asking]);
  if (text === null) return <button type="button" className={`sv-btn ${className}`} title={title} disabled={disabled} onClick={() => setText(initial)}>{label}</button>;
  return (
    <form className="sv-ask" onSubmit={(ev) => { ev.preventDefault(); onSubmit(text.trim()); setText(null); }}
      onKeyDown={(ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); setText(null); } }}>
      <input ref={input} aria-label={ask} placeholder={ask} value={text} onChange={(ev) => setText(ev.target.value)} />
      <button className={`sv-btn ${className}`}>{confirm}</button>
      <button type="button" className="sv-btn" onClick={() => setText(null)}>CANCEL</button>
    </form>
  );
}

export function Column({ title, count, stage, wide, pinned, children }: {
  title: string; count: number; stage: string; wide?: boolean;
  /** Stays in place above the scrolling list. */
  pinned?: ReactNode; children: ReactNode;
}) {
  return (
    <section className={`sv-col ${wide ? 'wide' : ''}`} aria-label={title}>
      <header className={`sv-colhead sv-stage-${stage}`}><h2>{title}</h2><span className="sv-count">{count}</span></header>
      {pinned && <div className="sv-pinned">{pinned}</div>}
      <div className="sv-col-body">{children}</div>
    </section>
  );
}

export const Empty = ({ children = 'None' }: { children?: ReactNode }) => <div className="sv-empty">{children}</div>;

/** A titled group inside a column. */
export function Group({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return <section className="sv-grp" aria-label={title}><h3 className="sv-group">{title}{count !== undefined && <span>{count}</span>}</h3>{children}</section>;
}
