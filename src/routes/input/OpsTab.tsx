import { useState } from 'react';
import type { EventState } from '../../eventData/types';
import { searchTeams } from '../../lib/fuzzy';
import { OpsService } from '../../eventData/opsService';
import { eligiblePads, padGroupForRocket, recoveryClock } from '../../eventData/padAllocation';
import { PadService } from '../../eventData/services';
import { EditGate } from './EditGate';

const GROUP_LABEL = { solid: 'Solid', hybrid: 'Hybrid', multistage: 'Two-stage' };

/** Launch-day pipeline board — one row per team, advancing through ops steps. */
export function OpsTab({ state }: { state: EventState }) {
  const [query, setQuery] = useState('');
  const pipeline = OpsService.pipeline();
  const stepLabel = (key?: string) => pipeline?.steps.find((s) => s.key === key)?.label ?? '—';
  const stepKind = (key?: string) => pipeline?.steps.find((s) => s.key === key)?.kind;

  if (!pipeline) return <div className="in-card"><p className="in-muted">No ops pipeline configured.</p></div>;

  const flightFor = (teamId: string) =>
    state.flights.filter((f) => f.teamId === teamId).sort((a, b) => (b.launchTime ?? '').localeCompare(a.launchTime ?? ''))[0];

  return (
    <div className="in-stack">
      <div className="in-card">
        <h3>{pipeline.name}</h3>
        <p className="in-muted">Steps: {pipeline.steps.map((s) => s.label).join(' → ')}</p>
      </div>

      <div className="in-card">
        <div className="in-bar wrap">
          <input className="in-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a team by number, name or university" aria-label="Find a team" />
          <span className="in-muted">{state.assignments.filter((a) => a.opsStepKey).length} of {state.teams.length} teams checked in</span>
        </div>
        <EditGate perm="flight.write" what="launch operations">
        <div style={{ overflowX: 'auto' }}>
          <table className="in-table">
            <thead>
              <tr>
                <th>Team</th>
                <th>Pads</th>
                <th>Step</th>
                <th>Pad</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {searchTeams(state.teams, query).map((team) => {
                const a = OpsService.assignmentFor(team.id);
                const rocket = state.rockets.find((r) => r.teamId === team.id);
                const bank = GROUP_LABEL[padGroupForRocket(rocket, team.category)];
                const atPad = stepKind(a?.opsStepKey) === 'pad';
                const padLabel = state.pads.find((p) => p.id === a?.padId)?.label;
                const flight = flightFor(team.id);
                const rc = recoveryClock(flight);
                return (
                  <tr key={team.id}>
                    <td>
                      <strong>{team.teamName}</strong> <span className="in-muted">#{team.teamNumber}</span>
                    </td>
                    <td>{bank}</td>
                    <td>
                      {a ? (
                        <>
                          {stepLabel(a.opsStepKey)}{' '}
                          {a.status === 'hold' && <span className="in-pill warn">HOLD</span>}
                          {a.opsStepKey === 'recovery' && rc.deadline && (
                            <span className={`in-pill ${rc.expired ? 'warn' : 'ok'}`}>
                              {rc.expired ? 'Post-flight window over' : `${Math.ceil(rc.remainingMs / 60000)} min left`}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="in-muted">not checked in</span>
                      )}
                    </td>
                    <td>
                      {padLabel ? padLabel : atPad ? (
                        <select
                          aria-label={`Pad for ${team.teamName}`}
                          defaultValue=""
                          onChange={(e) => {
                            if (e.target.value) PadService.assign(e.target.value, team.id, a!.rocketId);
                          }}
                        >
                          <option value="">assign pad…</option>
                          {eligiblePads(state, team.id).map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <div className="in-bar">
                      {!a ? (
                        <button className="in-btn primary" onClick={() => OpsService.checkIn(team.id)}>
                          Check in
                        </button>
                      ) : a.status === 'hold' ? (
                        <button className="in-btn" onClick={() => OpsService.clearHold(a.id)}>
                          Clear hold
                        </button>
                      ) : a.opsStepKey !== 'recovery' ? (
                        <>
                          <button
                            className="in-btn ok"
                            disabled={atPad && !padLabel}
                            title={atPad && !padLabel ? 'Assign a pad first' : undefined}
                            onClick={() => {
                              if (!atPad || window.confirm(`LAUNCH #${team.teamNumber} ${team.teamName} from pad ${padLabel}?`)) OpsService.advance(a.id);
                            }}
                          >
                            {atPad ? 'Launch' : 'Advance'}
                          </button>
                          <button className="in-btn warn" onClick={() => {
                            const note = window.prompt(`Why is ${team.teamName} on hold?`);
                            if (note !== null) OpsService.setSafetyDecision(a.id, 'hold', note.trim() || 'Hold');
                          }}>
                            Hold
                          </button>
                        </>
                      ) : (
                        <span className="in-pill ok">Complete</span>
                      )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </EditGate>
      </div>
    </div>
  );
}
