import { useMemo, useState } from 'react';
import type { Team } from '../eventData/types';
import { searchTeams } from '../lib/fuzzy';
import { teamOptionLabel } from './TeamSelect';

/**
 * Inline fuzzy multi-select for teams: a search box + a scrollable, ranked
 * checkbox list. Unlike TeamSelect (single-value combobox) this stays open and
 * toggles many teams — used for judge assignments and session rosters. No hard
 * team cap; the search keeps large fields usable.
 */
export interface MultiTeamSelectProps {
  teams: Team[];
  selectedIds: Set<string>;
  onToggle: (teamId: string, next: boolean) => void;
  placeholder?: string;
  /** Optional bulk actions over the currently-filtered teams. */
  onSelectAll?: (teamIds: string[]) => void;
  onClearAll?: (teamIds: string[]) => void;
  maxHeight?: number;
}

export function MultiTeamSelect({ teams, selectedIds, onToggle, placeholder = 'Search teams…', onSelectAll, onClearAll, maxHeight = 280 }: MultiTeamSelectProps) {
  const [query, setQuery] = useState('');
  const ranked = useMemo(() => searchTeams(teams, query), [teams, query]);
  const ids = ranked.map((t) => t.id);

  return (
    <div className="mts-root">
      <div className="mts-bar">
        <input className="mts-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={placeholder} aria-label="Search teams" />
        <span className="mts-count">{selectedIds.size} selected · {ranked.length} shown</span>
        {onSelectAll && <button type="button" className="cx-btn ghost sm" onClick={() => onSelectAll(ids)}>All</button>}
        {onClearAll && <button type="button" className="cx-btn ghost sm" onClick={() => onClearAll(ids)}>None</button>}
      </div>
      <ul className="mts-list" style={{ maxHeight }}>
        {ranked.length === 0 ? (
          <li className="mts-empty">No teams match “{query}”.</li>
        ) : (
          ranked.map((t) => {
            const on = selectedIds.has(t.id);
            return (
              <li key={t.id} className={`mts-opt${on ? ' is-on' : ''}`}>
                <label>
                  <input type="checkbox" checked={on} onChange={() => onToggle(t.id, !on)} />
                  <span className="mts-opt-label">{teamOptionLabel(t)}</span>
                  {t.universityName && <span className="mts-opt-sub">{t.universityName}</span>}
                </label>
              </li>
            );
          })
        )}
      </ul>
    </div>
  );
}
