/**
 * Team task-inbox engine. Derives ONE prioritized action feed for a team from
 * everything scattered across EventState (fees, checkpoints/progress reports,
 * compliance docs, waivers, media challenges, score) plus the roster. Pure —
 * the portal renders whatever this returns. Urgency + section drive the inbox
 * ordering and the left-rail filters.
 */
import type { EventState, TeamScore } from './types';
import type { TeamMemberAccount } from './services';
import { teamFeeSummary } from './fees';

export type TaskSection = 'payments' | 'submissions' | 'compliance' | 'team' | 'optional';
export type TaskUrgency = 'overdue' | 'urgent' | 'soon' | 'normal' | 'optional';

export type TaskActionKind =
  | 'pay'
  | 'open-checkpoint'
  | 'sign-waiver'
  | 'manage-team'
  | 'media'
  | 'view';

export interface TaskAction {
  label: string;
  kind: TaskActionKind;
  /** Which portal view the action opens. */
  view?: 'fees' | 'checkpoints' | 'team' | 'score' | 'rocket' | 'media';
  /** Extra routing hints (checkpointId, feeKey, membershipId). */
  ref?: string;
}

export interface TaskItem {
  id: string;
  section: TaskSection;
  urgency: TaskUrgency;
  title: string;
  detail: string;
  deadline?: string;
  daysToDeadline?: number;
  amount?: number;
  action: TaskAction;
}

export interface DoneItem {
  id: string;
  title: string;
  note?: string;
  /** e.g. "15 / 15", "Paid", "Approved". */
  badge?: string;
  /** checkpointId when there's judge feedback to open. */
  feedbackRef?: string;
}

export interface TeamTasks {
  open: TaskItem[];
  done: DoneItem[];
  counts: { all: number; dueSoon: number; payments: number; submissions: number; team: number; optional: number };
}

const DAY = 24 * 60 * 60 * 1000;
const URGENCY_RANK: Record<TaskUrgency, number> = { overdue: 0, urgent: 1, soon: 2, normal: 3, optional: 4 };

function daysUntil(deadline: string | undefined, now: number): number | undefined {
  if (!deadline) return undefined;
  const d = Date.parse(deadline);
  return Number.isNaN(d) ? undefined : Math.floor((d - now) / DAY);
}

function urgencyFor(days: number | undefined): TaskUrgency {
  if (days == null) return 'normal';
  if (days < 0) return 'overdue';
  if (days <= 7) return 'urgent';
  if (days <= 21) return 'soon';
  return 'normal';
}

function fmtDeadline(deadline: string | undefined, days: number | undefined): string {
  if (!deadline) return '';
  const when = new Date(deadline).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (days == null) return `due ${when}`;
  if (days < 0) return `overdue since ${when}`;
  if (days === 0) return `due today (${when})`;
  return `due ${when} · ${days} day${days === 1 ? '' : 's'} left`;
}

export function buildTeamTasks(
  state: EventState,
  teamId: string,
  opts: { now?: number; roster?: TeamMemberAccount[]; currentUserId?: string } = {},
): TeamTasks {
  const now = opts.now ?? Date.now();
  const roster = opts.roster ?? [];
  const open: TaskItem[] = [];
  const done: DoneItem[] = [];

  // --- Fees / payments ---
  const feeSummary = teamFeeSummary(state, teamId, { now, memberCount: roster.length || undefined });
  for (const line of feeSummary.lines) {
    if (line.amountDue > 0) {
      const urgency = urgencyFor(line.daysToDeadline);
      const qty = line.fee.perMember ? ` ($${line.unit} × ${line.quantity})` : '';
      const late = line.fee.lateAmount && !line.isLate ? ` — rises to $${line.fee.perMember ? line.fee.lateAmount + '/member' : line.fee.lateAmount.toLocaleString()} if late` : '';
      open.push({
        id: `fee-${line.fee.key}`,
        section: 'payments',
        urgency,
        title: `Pay ${line.fee.label}`,
        detail: `$${line.amountDue.toLocaleString()}${qty} · ${fmtDeadline(line.dueDate, line.daysToDeadline)}${late}`,
        deadline: line.dueDate,
        daysToDeadline: line.daysToDeadline,
        amount: line.amountDue,
        action: { label: line.isLate ? 'Pay (late)' : 'Pay now', kind: 'pay', view: 'fees', ref: line.fee.key },
      });
    } else if (line.status === 'paid') {
      done.push({ id: `fee-${line.fee.key}`, title: line.fee.label, badge: `$${(line.unit * line.quantity).toLocaleString()} paid` });
    }
  }

  // --- Checkpoints: progress reports (submissions) + compliance documents ---
  const submissions = state.checkpointSubmissions ?? [];
  const complianceKeys = new Set(['school-letter', 'insurance', 'itar']);
  for (const cp of (state.checkpoints ?? []).filter((c) => c.active !== false).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) {
    const sub = submissions.find((s) => s.checkpointId === cp.id && s.teamId === teamId);
    const section: TaskSection = complianceKeys.has(cp.key) ? 'compliance' : 'submissions';
    const days = daysUntil(cp.deadline, now);

    if (sub && (sub.status === 'passed' || sub.status === 'scored')) {
      done.push({
        id: `cp-${cp.id}`,
        title: cp.name,
        badge: sub.scoreValue != null ? `${sub.scoreValue}${cp.points ? ` / ${cp.points}` : ''}` : 'Passed',
        note: sub.reviewNote,
        feedbackRef: cp.id,
      });
      continue;
    }
    if (sub && (sub.status === 'submitted' || sub.status === 'under_review')) {
      done.push({ id: `cp-${cp.id}`, title: cp.name, badge: 'Under review' });
      continue;
    }

    // Open: never started, draft, failed, or changes requested.
    const changes = sub?.status === 'changes_requested';
    const failed = sub?.status === 'failed';
    const urgency: TaskUrgency = changes || failed ? 'urgent' : urgencyFor(days);
    const verb = cp.submissionType === 'rubric' ? 'Draft' : changes || failed ? 'Fix' : 'Start';
    const titlePrefix = changes ? 'Address changes on ' : failed ? 'Resubmit ' : cp.submissionType === 'document' ? 'Upload ' : 'Submit ';
    open.push({
      id: `cp-${cp.id}`,
      section,
      urgency,
      title: `${titlePrefix}${cp.name}`,
      detail: [cp.description, fmtDeadline(cp.deadline, days)].filter(Boolean).join(' · ') || (cp.deadline ? '' : 'No deadline set'),
      deadline: cp.deadline,
      daysToDeadline: days,
      action: { label: verb, kind: 'open-checkpoint', view: 'checkpoints', ref: cp.id },
    });
  }

  // --- Waivers (every attendee must sign) ---
  const signed = roster.filter((r) => r.membership.waiverSignedAt);
  const unsigned = roster.filter((r) => !r.membership.waiverSignedAt);
  const mine = roster.find((r) => r.membership.userId === opts.currentUserId);
  if (mine && !mine.membership.waiverSignedAt) {
    open.push({
      id: 'waiver-self',
      section: 'team',
      urgency: 'urgent',
      title: 'Sign your IREC waiver',
      detail: 'Every attendee must sign the release of liability to participate.',
      action: { label: 'Sign now', kind: 'sign-waiver', view: 'team', ref: mine.membership.id },
    });
  }
  const othersUnsigned = unsigned.filter((r) => r.membership.userId !== opts.currentUserId);
  if (othersUnsigned.length > 0) {
    const names = othersUnsigned.map((r) => r.user?.displayName || r.user?.email || 'member').slice(0, 3).join(', ');
    open.push({
      id: 'waiver-team',
      section: 'team',
      urgency: 'soon',
      title: `${othersUnsigned.length} teammate${othersUnsigned.length === 1 ? '' : 's'} haven't signed their waiver`,
      detail: `${names}${othersUnsigned.length > 3 ? ' +more' : ''} · required to attend launch week.`,
      action: { label: 'Manage team', kind: 'manage-team', view: 'team' },
    });
  } else if (roster.length > 0 && unsigned.length === 0) {
    done.push({ id: 'waivers', title: 'Waivers', badge: `${signed.length}/${roster.length} signed` });
  }

  // --- Media challenges (optional) ---
  const team = state.teams.find((t) => t.id === teamId);
  if (!team?.videoSubmissionUrl && !team?.liveVideoUrl) {
    open.push({
      id: 'media',
      section: 'optional',
      urgency: 'optional',
      title: 'Enter a media challenge',
      detail: 'Team Video, Live Video or Best Photo — optional, judged separately from your 1000-pt score.',
      action: { label: 'Explore', kind: 'media', view: 'media' },
    });
  }

  // Sort by urgency, then soonest deadline, then title.
  open.sort((a, b) => {
    const u = URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency];
    if (u !== 0) return u;
    const da = a.daysToDeadline ?? 9999;
    const db = b.daysToDeadline ?? 9999;
    if (da !== db) return da - db;
    return a.title.localeCompare(b.title);
  });

  const counts = {
    all: open.length,
    dueSoon: open.filter((t) => t.urgency === 'overdue' || t.urgency === 'urgent' || t.urgency === 'soon').length,
    payments: open.filter((t) => t.section === 'payments').length,
    submissions: open.filter((t) => t.section === 'submissions' || t.section === 'compliance').length,
    team: open.filter((t) => t.section === 'team').length,
    optional: open.filter((t) => t.section === 'optional').length,
  };

  return { open, done, counts };
}

/** Overall readiness = done / (done + open non-optional), 0..1. */
export function teamReadiness(tasks: TeamTasks): number {
  const openBlocking = tasks.open.filter((t) => t.urgency !== 'optional').length;
  const total = tasks.done.length + openBlocking;
  return total === 0 ? 1 : tasks.done.length / total;
}

/** Score readout for the context rail (component points, pre/post publish). */
export function teamScoreLine(ts: TeamScore | undefined): { earned: number; possible: number; published: boolean } {
  if (!ts?.computed) return { earned: 0, possible: 1000, published: false };
  return { earned: Math.round(ts.computed.finalScore), possible: 1000, published: !!ts.published };
}
