import { useState } from 'react';
import type { EventState, PaymentStatus } from '../../eventData/types';
import { FeeService, PaymentService, RegistrationService } from '../../eventData/services';
import { searchTeams } from '../../lib/fuzzy';
import { statusText } from '../../lib/display';

const STATUSES: PaymentStatus[] = ['unpaid', 'paid', 'waived', 'refunded'];
const money = (n: number, cur = 'USD') => new Intl.NumberFormat('en-US', { style: 'currency', currency: cur }).format(n);

export function FeesTab({ state }: { state: EventState }) {
  const fees = state.fees ?? [];
  const payments = state.payments ?? [];
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState('');
  const [teamQuery, setTeamQuery] = useState('');

  const paymentFor = (teamId: string, feeKey: string) => payments.find((p) => p.teamId === teamId && p.feeKey === feeKey);
  const shownTeams = searchTeams(state.teams, teamQuery);

  return (
    <div className="in-stack">
      <div className="in-card">
        <h3>Fee schedule</h3>
        {fees.map((fee) => (
          <div key={fee.id} className="in-bar" style={{ justifyContent: 'space-between' }}>
            <span>
              <strong>{fee.label}</strong> <span className="in-muted">({fee.key})</span> — {money(fee.amount, fee.currency)}{' '}
              {fee.refundable ? <span className="in-pill ok">refundable</span> : <span className="in-pill warn">non-refundable</span>}
            </span>
            <button className="in-btn" onClick={() => { if (window.confirm(`Remove the ${fee.label} fee? Payments already recorded are kept.`)) FeeService.remove(fee.id); }}>
              Remove
            </button>
          </div>
        ))}
        <div className="in-bar">
          <input placeholder="Fee label" value={label} onChange={(e) => setLabel(e.target.value)} />
          <input placeholder="Amount" type="number" value={amount} onChange={(e) => setAmount(e.target.value)} style={{ width: 120 }} />
          <button
            className="in-btn primary"
            disabled={!label.trim()}
            onClick={() => {
              FeeService.create({ label: label.trim(), key: label.trim().toLowerCase().replace(/\s+/g, '-'), amount: Number(amount) || 0 });
              setLabel('');
              setAmount('');
            }}
          >
            Add fee
          </button>
        </div>
      </div>

      <div className="in-card">
        <h3>Team payments</h3>
        <div className="in-bar">
          <input placeholder="Search teams…" value={teamQuery} onChange={(e) => setTeamQuery(e.target.value)} style={{ minWidth: 240 }} />
          <span className="in-muted">{shownTeams.length} of {state.teams.length}</span>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="in-table">
            <thead>
              <tr>
                <th>Team</th>
                {fees.map((fee) => (
                  <th key={fee.id}>{fee.label}</th>
                ))}
                <th>Registration</th>
              </tr>
            </thead>
            <tbody>
              {shownTeams.map((team) => (
                <tr key={team.id}>
                  <td>
                    <strong>{team.teamName}</strong> <span className="in-muted">#{team.teamNumber}</span>
                  </td>
                  {fees.map((fee) => {
                    const p = paymentFor(team.id, fee.key);
                    return (
                      <td key={fee.id}>
                        <select
                          aria-label={`${fee.label} for ${team.teamName}`}
                          value={p?.status ?? 'unpaid'}
                          onChange={(e) => PaymentService.record(team.id, fee.key, { status: e.target.value as PaymentStatus })}
                        >
                          {STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {statusText(s)}
                            </option>
                          ))}
                        </select>
                      </td>
                    );
                  })}
                  <td className="in-nowrap">
                    <span className={`in-pill ${team.registrationStatus === 'withdrawn' ? 'warn' : 'ok'}`}>
                      {statusText(team.registrationStatus ?? 'pending')}
                    </span>{' '}
                    {team.registrationStatus === 'withdrawn' ? (
                      <button className="in-btn sm" onClick={() => RegistrationService.reinstate(team.id)}>Reinstate</button>
                    ) : (
                      <button
                        className="in-btn sm"
                        onClick={() => {
                          if (window.confirm(`Withdraw #${team.teamNumber} ${team.teamName} from the event?`)) RegistrationService.withdraw(team.id);
                        }}
                      >
                        Withdraw
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
