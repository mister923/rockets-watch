/**
 * Fee math for the team portal: late-tier amounts, per-member quantity, balance
 * due and deadline urgency. Pure over EventState + a roster size; the payment
 * model keeps one row per (team, fee), so a per-member fee is one payable line
 * priced at unit × member count.
 */
import type { EventState, Fee, Payment, PaymentStatus } from './types';
import { feesForTeam } from './selectors';

const DAY = 24 * 60 * 60 * 1000;

export interface TeamFeeLine {
  fee: Fee;
  payment?: Payment;
  status: PaymentStatus;
  /** Per-unit amount, late-aware (base before the deadline, lateAmount after). */
  unit: number;
  /** 1, or the member count for a per-member fee. */
  quantity: number;
  /** unit × quantity; 0 when paid or waived. */
  amountDue: number;
  isLate: boolean;
  dueDate?: string;
  /** Whole days until the deadline; negative when past. undefined if no deadline. */
  daysToDeadline?: number;
}

export interface TeamFeeSummary {
  lines: TeamFeeLine[];
  balanceDue: number;
  paidToDate: number;
  nextDeadline?: { label: string; dueDate: string; days: number };
}

function daysUntil(dueDate: string | undefined, now: number): number | undefined {
  if (!dueDate) return undefined;
  const d = Date.parse(dueDate);
  if (Number.isNaN(d)) return undefined;
  return Math.floor((d - now) / DAY);
}

/** Late-aware per-unit amount for a fee at time `now`. */
export function feeUnit(fee: Fee, now: number): { unit: number; isLate: boolean } {
  const due = fee.dueDate ? Date.parse(fee.dueDate) : NaN;
  const isLate = !Number.isNaN(due) && now > due && fee.lateAmount != null;
  return { unit: isLate ? (fee.lateAmount as number) : fee.amount, isLate };
}

export function teamFeeSummary(
  state: EventState,
  teamId: string,
  opts: { now?: number; memberCount?: number } = {},
): TeamFeeSummary {
  const now = opts.now ?? Date.now();
  const team = state.teams.find((t) => t.id === teamId);
  const memberCount = Math.max(opts.memberCount ?? team?.members?.length ?? 1, 1);

  const lines: TeamFeeLine[] = feesForTeam(state, teamId).map(({ fee, payment, status }) => {
    const { unit, isLate } = feeUnit(fee, now);
    const quantity = fee.perMember ? memberCount : 1;
    const settled = status === 'paid' || status === 'waived';
    return {
      fee,
      payment,
      status,
      unit,
      quantity,
      amountDue: settled ? 0 : unit * quantity,
      isLate,
      dueDate: fee.dueDate,
      daysToDeadline: daysUntil(fee.dueDate, now),
    };
  });

  const balanceDue = lines.reduce((sum, l) => sum + l.amountDue, 0);
  const paidToDate = lines
    .filter((l) => l.status === 'paid')
    .reduce((sum, l) => sum + l.unit * l.quantity, 0);

  // Soonest unpaid deadline drives the "next fee deadline" urgency.
  const upcoming = lines
    .filter((l) => l.amountDue > 0 && l.dueDate)
    .sort((a, b) => (a.daysToDeadline ?? 0) - (b.daysToDeadline ?? 0))[0];
  const nextDeadline = upcoming?.dueDate
    ? { label: upcoming.fee.label, dueDate: upcoming.dueDate, days: upcoming.daysToDeadline ?? 0 }
    : undefined;

  return { lines, balanceDue, paidToDate, nextDeadline };
}
