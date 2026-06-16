import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Team } from '../eventData/types';
import { searchTeams } from '../lib/fuzzy';
import '../styles/teamSelect.css';

/* -------------------------------------------------------------------------- */
/* Shared fuzzy team picker — a searchable combobox that replaces every native */
/* <select> of teams. Fuzzy-matches across team number, name and university.   */
/* Themes off the global tokens so it blends into every tool surface.          */
/* -------------------------------------------------------------------------- */

export interface TeamSelectProps {
  teams: Team[];
  value?: string;
  onChange: (teamId: string | undefined) => void;
  /** Trigger text when nothing is selected. */
  placeholder?: string;
  /** When set, a clearable "none" row shows this label and maps to undefined. */
  noneLabel?: string;
  disabled?: boolean;
  id?: string;
  className?: string;
  'aria-label'?: string;
}

/** Primary label for a team: "#42 Skyward Ascent". */
export function teamOptionLabel(t: Team): string {
  return `${t.teamNumber ? `#${t.teamNumber} ` : ''}${t.teamName}`;
}

interface PopPos {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  maxHeight: number;
}

function computePos(el: HTMLElement): PopPos {
  const r = el.getBoundingClientRect();
  const below = window.innerHeight - r.bottom;
  const above = r.top;
  const openUp = below < 240 && above > below;
  const maxHeight = Math.max(160, Math.min(360, (openUp ? above : below) - 12));
  return openUp
    ? { left: r.left, width: r.width, bottom: window.innerHeight - r.top + 4, maxHeight }
    : { left: r.left, width: r.width, top: r.bottom + 4, maxHeight };
}

export function TeamSelect({
  teams,
  value,
  onChange,
  placeholder = 'Search teams…',
  noneLabel,
  disabled,
  id,
  className,
  'aria-label': ariaLabel,
}: TeamSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<PopPos | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = useMemo(() => teams.find((t) => t.id === value), [teams, value]);

  // The option rows: an optional "none" row, then the fuzzy-ranked teams.
  const rows = useMemo(() => {
    const matched = searchTeams(teams, query);
    const list: Array<{ id?: string; label: string; sub?: string }> = matched.map((t) => ({
      id: t.id,
      label: teamOptionLabel(t),
      sub: t.universityName || undefined,
    }));
    if (noneLabel != null && !query.trim()) list.unshift({ id: undefined, label: noneLabel });
    return list;
  }, [teams, query, noneLabel]);

  const reposition = () => {
    if (triggerRef.current) setPos(computePos(triggerRef.current));
  };

  // Open: measure, focus the search box, reset the highlight.
  useLayoutEffect(() => {
    if (!open) return;
    reposition();
    setActive(0);
    const raf = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Keep the popover glued to the trigger while open.
  useEffect(() => {
    if (!open) return;
    const onMove = () => reposition();
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => {
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
    };
  }, [open]);

  // Close on outside pointer.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const tgt = e.target as Node;
      if (!triggerRef.current?.contains(tgt) && !popRef.current?.contains(tgt)) close();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [open]);

  function close() {
    setOpen(false);
    setQuery('');
  }

  function pick(teamId?: string) {
    onChange(teamId);
    close();
    triggerRef.current?.focus();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, rows.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const row = rows[active];
      if (row) pick(row.id);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
      triggerRef.current?.focus();
    } else if (e.key === 'Tab') {
      close();
    }
  }

  // Keep the active row scrolled into view.
  useEffect(() => {
    if (!open) return;
    popRef.current
      ?.querySelector<HTMLElement>(`[data-idx="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  return (
    <div className={`ts-root${className ? ` ${className}` : ''}`}>
      <button
        type="button"
        id={id}
        ref={triggerRef}
        className={`ts-trigger${open ? ' ts-open' : ''}${selected ? '' : ' ts-placeholder'}`}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <span className="ts-trigger-label">
          {selected ? teamOptionLabel(selected) : noneLabel ?? placeholder}
        </span>
        <span className="ts-caret" aria-hidden>
          ▾
        </span>
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={popRef}
            className="ts-pop"
            role="dialog"
            style={{
              left: pos.left,
              width: pos.width,
              top: pos.top,
              bottom: pos.bottom,
            }}
          >
            <input
              ref={inputRef}
              className="ts-search"
              type="text"
              value={query}
              placeholder={placeholder}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
              aria-label="Search teams"
            />
            <ul className="ts-list" role="listbox" style={{ maxHeight: pos.maxHeight }}>
              {rows.length === 0 ? (
                <li className="ts-empty">No teams match “{query}”.</li>
              ) : (
                rows.map((row, i) => (
                  <li
                    key={row.id ?? '__none__'}
                    data-idx={i}
                    role="option"
                    aria-selected={row.id === value}
                    className={`ts-opt${i === active ? ' ts-active' : ''}${
                      row.id === value ? ' ts-selected' : ''
                    }${row.id == null ? ' ts-none' : ''}`}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => pick(row.id)}
                  >
                    <span className="ts-opt-label">{row.label}</span>
                    {row.sub ? <span className="ts-opt-sub">{row.sub}</span> : null}
                  </li>
                ))
              )}
            </ul>
          </div>,
          document.body,
        )}
    </div>
  );
}
