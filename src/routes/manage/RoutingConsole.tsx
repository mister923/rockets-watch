import { useMemo, useState } from 'react';
import { OPS_CATEGORIES, ROUTES, routeForType, teamOpsCategory } from '../../eventData/opsCategory';
import { RoutingService } from '../../eventData/routingService';
import { salvoBoard } from '../../eventData/salvo';
import type { EventState, PadGroup } from '../../eventData/types';

const MOVING = new Set(['ffsr_ready', 'ffsr_in', 'ffsr_complete', 'on_deck']);
const FOLLOW = 'Follow the rocket (staging and motor)';

/** Event administrators choose the launch-day route for each type of rocket. */
export function RoutingConsole({ state }: { state: EventState }) {
  const [asking, setAsking] = useState<{ key: string; route?: PadGroup } | null>(null);
  const tally = useMemo(() => {
    const out = new Map<string, { teams: number; moving: number }>();
    for (const e of salvoBoard(state).entries) {
      const key = teamOpsCategory(e.team, e.rocket)?.key;
      if (!key) continue;
      const row = out.get(key) ?? { teams: 0, moving: 0 };
      row.teams++;
      if (MOVING.has(e.stage)) row.moving++;
      out.set(key, row);
    }
    return out;
  }, [state]);
  const changed = OPS_CATEGORIES.filter((c) => routeForType(state, c) !== c.group).length;
  const apply = (key: string, route?: PadGroup) => { RoutingService.set(key, route); setAsking(null); };

  return (
    <div className="cx-card">
      <p>Each type of rocket follows one route on the salvo board. A change applies to every operator straight away. Rockets already on a pad or launched stay where they are.</p>
      <ul className="cx-routes">{ROUTES.map((r) => <li key={r.group}><b>{r.label}:</b> {r.steps}</li>)}</ul>
      <table className="cx-table">
        <thead><tr><th>Type</th><th>Teams</th><th>Route</th><th>Setting</th></tr></thead>
        <tbody>
          {OPS_CATEGORIES.map((c) => {
            const { teams, moving } = tally.get(c.key) ?? { teams: 0, moving: 0 };
            const route = routeForType(state, c);
            const ask = asking?.key === c.key ? asking : null;
            return (
              <tr key={c.key} data-type={c.key}>
                <td><b>{c.label}</b></td>
                <td>{teams}</td>
                <td>
                  <select aria-label={`Route for ${c.label}`} value={(ask ? ask.route : route) ?? ''} onChange={(ev) => {
                    const next = (ev.target.value || undefined) as PadGroup | undefined;
                    if (next === route) setAsking(null);
                    else if (moving) setAsking({ key: c.key, route: next });
                    else apply(c.key, next);
                  }}>
                    {!c.group && <option value="">{FOLLOW}</option>}
                    {ROUTES.map((r) => <option key={r.group} value={r.group}>{r.label}{r.group === c.group ? ' (standard)' : ''}</option>)}
                  </select>
                  {ask && <div className="cx-row" role="alert">
                    <span>{moving} team{moving === 1 ? ' is' : 's are'} in FFSR or on deck and will move now.</span>
                    <button type="button" className="cx-btn sm primary" onClick={() => apply(c.key, ask.route)}>Change route</button>
                    <button type="button" className="cx-btn sm" onClick={() => setAsking(null)}>Cancel</button>
                  </div>}
                </td>
                <td>{route === c.group ? 'Standard' : <b>Changed</b>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p><button type="button" className="cx-btn" disabled={!changed} onClick={() => RoutingService.reset()}>Return all to standard</button></p>
    </div>
  );
}
