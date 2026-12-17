import { useMemo, useRef } from 'react';
import { CategoryService, OPS_CATEGORIES, teamOpsCategory } from '../../../eventData/categories';
import { INITIAL_SAFETY_LABELS, INITIAL_SAFETY_ORDER, initialSafetyStatus, type InitialSafetyStatus, type SalvoEntry } from '../../../eventData/salvo';
import { SalvoService } from '../../../eventData/salvoService';
import { Column, Empty, TeamCard, useBoard } from './shared';

const byNumber = (a: SalvoEntry, b: SalvoEntry) => Number(a.team.teamNumber) - Number(b.team.teamNumber);

/** NOT YET REPORTED. The whole field by category; the picker jumps to a heading and never filters. */
export function ReportColumn({ jump, setJump }: { jump: string; setJump: (key: string) => void }) {
  const { state, board, may } = useBoard();
  const list = useRef<HTMLDivElement>(null);
  const teams = board.columns.registered;
  const groups = useMemo(() => {
    const keyed = teams.map((e) => ({ e, key: teamOpsCategory(e.team, e.rocket)?.key ?? 'none' }));
    const rows = OPS_CATEGORIES.map((c) => ({ key: c.key, label: c.label, teams: keyed.filter((t) => t.key === c.key).map((t) => t.e).sort(byNumber) }));
    const none = keyed.filter((t) => t.key === 'none').map((t) => t.e).sort(byNumber);
    return none.length ? [...rows, { key: 'none', label: 'NO CATEGORY', teams: none }] : rows;
  }, [teams]);

  const go = (key: string) => {
    setJump(key);
    const body = list.current?.closest('.sv-col-body');
    const target = key ? list.current?.querySelector<HTMLElement>(`[data-category="${key}"]`) : list.current;
    if (body && target) body.scrollTo({ top: target.offsetTop - (list.current?.offsetTop ?? 0) });
  };

  return (
    <Column title="Not yet reported" count={teams.length} stage="registered" pinned={
      <select className="sv-select" aria-label="Go to category" value={jump} onChange={(ev) => go(ev.target.value)}>
        <option value="">All categories</option>
        {groups.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
      </select>
    }>
      <div ref={list} className="sv-catlist">
        {groups.map((g) => (
          <section key={g.key} data-category={g.key} aria-label={g.label}>
            <h3 className="sv-group">{g.label}<span>{g.teams.length}</span></h3>
            {g.teams.map((e) => {
              const status = initialSafetyStatus(state, e.assignment);
              const ready = status === 'nominal';
              return (
                <TeamCard key={e.team.id} e={e}>
                  <div className="sv-pair">
                    <select className="sv-select" disabled={!may.team} aria-label={`Competition category, ${e.team.teamName}`}
                      value={g.key === 'none' ? '' : g.key} onChange={(ev) => CategoryService.setOps(e.team.id, ev.target.value)}>
                      {g.key === 'none' && <option value="">Choose category</option>}
                      {OPS_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                    </select>
                    <select className={`sv-select sv-safety s-${status}`} disabled={!may.fly} aria-label={`Initial flight safety check, ${e.team.teamName}`}
                      title="Initial flight safety check" value={status}
                      onChange={(ev) => SalvoService.setInitialSafety(e.team.id, ev.target.value as InitialSafetyStatus)}>
                      {INITIAL_SAFETY_ORDER.map((o) => <option key={o} value={o}>{INITIAL_SAFETY_LABELS[o]}</option>)}
                    </select>
                  </div>
                  <button type="button" className="sv-btn primary block" disabled={!ready || !(may.queue || may.fly)}
                    title={ready ? 'Send to FFSR in progress' : 'The initial flight safety check must be Nominal first'}
                    onClick={() => SalvoService.reportForFfsr(e.team.id)}>
                    {ready ? 'REPORT' : 'REPORT (needs Nominal)'}
                  </button>
                </TeamCard>
              );
            })}
          </section>
        ))}
      </div>
      {teams.length === 0 && <Empty>Everyone has reported</Empty>}
    </Column>
  );
}
