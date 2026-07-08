import { useState } from 'react';
import type { EventState, Team } from '../../eventData/types';
import type { TeamMemberAccount } from '../../eventData/services';
import { PaymentService } from '../../eventData/services';
import { teamFeeSummary, type TeamFeeLine } from '../../eventData/fees';
import { activePaymentProvider } from '../../lib/payments';

/**
 * Team fee payment surface: the three IREC fees with per-member math, late-tier
 * urgency, refund status and a real Pay action (Stripe checkout when configured,
 * manual otherwise). Balance-due headline drives payment before the Apr 10 cutoff.
 */
export function TeamFeesPanel({ team, state, roster, currentEmail }: { team: Team; state: EventState; roster: TeamMemberAccount[]; currentEmail?: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const summary = teamFeeSummary(state, team.id, { memberCount: roster.length || undefined });

  const pay = async (line: TeamFeeLine) => {
    setBusy(line.fee.key);
    setMsg(null);
    try {
      const provider = activePaymentProvider();
      const res = await provider.createCheckout({
        eventId: state.eventId,
        teamId: team.id,
        feeKey: line.fee.key,
        amount: line.amountDue,
        currency: line.fee.currency,
        email: currentEmail,
      });
      if (res.checkoutUrl) {
        window.location.href = res.checkoutUrl; // Stripe hosted checkout
        return;
      }
      // Manual provider (no Stripe key): record optimistically for the demo; a real
      // deployment records payment on the organizer side after the offline transfer.
      PaymentService.record(team.id, line.fee.key, { status: 'paid', amount: line.amountDue, provider: 'manual' });
      setMsg(`${line.fee.label} marked paid (manual — organizers confirm).`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Could not start checkout.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <section className={`portal-card fees-headline ${summary.balanceDue > 0 ? 'due' : 'clear'}`}>
        <div>
          <span className="fees-headline-label">{summary.balanceDue > 0 ? 'Balance due' : 'All fees settled'}</span>
          <span className="fees-headline-amount">${summary.balanceDue.toLocaleString()}</span>
          {summary.nextDeadline && summary.balanceDue > 0 && (
            <span className={`fees-headline-deadline ${summary.nextDeadline.days <= 7 ? 'urgent' : ''}`}>
              {summary.nextDeadline.days < 0 ? 'Past due' : `${summary.nextDeadline.days} days`} · {summary.nextDeadline.label}
            </span>
          )}
        </div>
        {summary.balanceDue > 0 && (
          <div className="portal-inline">
            {summary.lines.filter((l) => l.amountDue > 0).map((l) => (
              <button key={l.fee.key} className="portal-btn primary" disabled={busy === l.fee.key} onClick={() => pay(l)}>
                {busy === l.fee.key ? 'Starting…' : `Pay ${l.fee.label.split(' ')[0]} $${l.amountDue.toLocaleString()}`}
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="portal-card">
        <h2>Competition fees</h2>
        <p className="portal-help">Paid to date: <strong>${summary.paidToDate.toLocaleString()}</strong>. Fees are set by ESRA; amounts rise after the Apr 10 deadline.</p>
        <div className="fees-list">
          {summary.lines.map((l) => (
            <div key={l.fee.key} className={`fee-row ${l.status}`}>
              <div className="fee-row-main">
                <div className="fee-row-title">
                  {l.fee.label}
                  {l.fee.perMember && <span className="portal-pill">${l.unit} × {l.quantity}</span>}
                  {l.isLate && <span className="portal-pill warn">late rate</span>}
                  {!l.fee.refundable && <span className="portal-pill">non-refundable</span>}
                </div>
                {l.fee.note && <div className="fee-row-note">{l.fee.note}</div>}
                {l.dueDate && (
                  <div className={`fee-row-deadline ${l.daysToDeadline != null && l.daysToDeadline <= 7 && l.amountDue > 0 ? 'urgent' : ''}`}>
                    {l.status === 'paid' ? `Paid${l.payment?.paidAt ? ' ' + new Date(l.payment.paidAt).toLocaleDateString() : ''}`
                      : l.daysToDeadline == null ? `Due ${new Date(l.dueDate).toLocaleDateString()}`
                      : l.daysToDeadline < 0 ? `Deadline passed ${new Date(l.dueDate).toLocaleDateString()}`
                      : `Due ${new Date(l.dueDate).toLocaleDateString()} · ${l.daysToDeadline} days left`}
                  </div>
                )}
              </div>
              <div className="fee-row-right">
                <span className="fee-row-amount">${(l.amountDue || l.unit * l.quantity).toLocaleString()}</span>
                {l.status === 'paid' ? <span className="portal-pill ok">Paid</span>
                  : l.status === 'waived' ? <span className="portal-pill">Waived</span>
                  : l.status === 'refunded' ? <span className="portal-pill">Refunded</span>
                  : <button className="portal-btn primary sm" disabled={busy === l.fee.key} onClick={() => pay(l)}>{busy === l.fee.key ? '…' : 'Pay'}</button>}
              </div>
            </div>
          ))}
        </div>
        {msg && <p className="portal-savemsg">{msg}</p>}
        <p className="portal-help" style={{ marginTop: '0.75rem' }}>Rocketeer fee is charged per team member ({roster.length || team.members?.length || 0} on your roster). Add or remove members on the Team page.</p>
      </section>
    </>
  );
}
