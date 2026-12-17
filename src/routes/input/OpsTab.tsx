import type { EventState } from '../../eventData/types';
import { OpsService } from '../../eventData/opsService';
import { eligiblePads, padGroupForRocket, recoveryClock } from '../../eventData/padAllocation';
import { PadService } from '../../eventData/services';

/** Launch-day pipeline board — one row per team, advancing through ops steps. */
export function OpsTab({ state }: { state: EventState }) {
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
        <div style={{ overflowX: 'auto' }}>
          <table className="in-table">
            <thead>
              <tr>
                <th>Team</th>
                <th>Bank</th>
                <th>Step</th>
                <th>Pad</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {state.teams.map((team) => {
                const a = OpsService.assignmentFor(team.id);
                const rocket = state.rockets.find((r) => r.teamId === team.id);
                const bank = padGroupForRocket(rocket, team.category);
                const atPad = stepKind(a?.opsStepKey) === 'pad';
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
                              {rc.expired ? '45-MIN ELAPSED' : `${Math.ceil(rc.remainingMs / 60000)}m left`}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="in-muted">not checked in</span>
                      )}
                    </td>
                    <td>
                      {a?.padId ? state.pads.find((p) => p.id === a.padId)?.label : atPad ? (
                        <select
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
                    <td className="in-bar">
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
                          <button className="in-btn ok" onClick={() => OpsService.advance(a.id)}>
                            Advance
                          </button>
                          <button className="in-btn warn" onClick={() => OpsService.setSafetyDecision(a.id, 'hold', 'Hold')}>
                            Hold
                          </button>
                        </>
                      ) : (
                        <span className="in-pill ok">complete</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
