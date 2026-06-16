import type { Team } from '../eventData/types';

function apiBase(): string {
  try {
    const p = new URLSearchParams(window.location.search).get('api');
    return p && p.startsWith('http') ? p.replace(/\/$/, '') : '';
  } catch {
    return '';
  }
}

export async function sendEmail(msg: { to: string[]; subject: string; html?: string; text?: string }): Promise<{ ok: boolean; error?: unknown }> {
  try {
    const r = await fetch(`${apiBase()}/api/email`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(msg) });
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: unknown };
    return { ok: r.ok && !!j.ok, error: j.error };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

async function sendTeamCodeViaResendEndpoint(
  team: Team,
  portalUrl: string,
): Promise<{ handled: boolean; ok: boolean; recipients: number; id?: string; error?: unknown }> {
  try {
    const r = await fetch(`${apiBase()}/api/email/team-code/resend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ team, portalUrl }),
    });
    const contentType = r.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return { handled: false, ok: false, recipients: 0 };
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; recipients?: number; id?: string; error?: unknown };
    return { handled: true, ok: r.ok && !!j.ok, recipients: j.recipients ?? 0, id: j.id, error: j.error };
  } catch (e) {
    return { handled: true, ok: false, recipients: 0, error: String(e) };
  }
}

/** Everyone we can email for a team: contact + listed members with emails. */
export function teamEmails(team: Team): string[] {
  const set = new Set<string>();
  if (team.contact?.email) set.add(team.contact.email.trim());
  for (const m of team.members ?? []) if (m.email) set.add(m.email.trim());
  return [...set].filter(Boolean);
}

/** Approval email: the validation code + how to self-service. */
export async function sendTeamApprovalEmail(team: Team): Promise<{ ok: boolean; recipients: number; error?: unknown }> {
  const to = teamEmails(team);
  if (!to.length) return { ok: false, recipients: 0, error: 'no member/contact emails on file' };
  if (!team.validationCode) return { ok: false, recipients: 0, error: 'no validation code' };
  const portal = `${window.location.origin}/team-portal`;
  const code = team.validationCode;
  const resend = await sendTeamCodeViaResendEndpoint(team, portal);
  if (resend.handled) return { ok: resend.ok, recipients: resend.recipients || to.length, error: resend.error };

  const subject = `✅ ${team.teamName} approved for the ROCKETS.watch broadcast — your team code is "${code}"`;
  const html = `
  <div style="font-family:system-ui,Arial,sans-serif;max-width:560px;margin:auto;color:#0a0e16">
    <h1 style="font-size:22px">You're on the broadcast, ${team.teamName}! 🚀</h1>
    <p>Your submission has been approved. You now have a <b>team validation code</b> — keep it safe and share it only with your team:</p>
    <p style="font-size:30px;font-weight:800;letter-spacing:1px;background:#0e1726;color:#7fd0ff;padding:14px 18px;border-radius:10px;text-align:center">${code}</p>
    <h3>Keep your broadcast info live</h3>
    <p>Go to <a href="${portal}">${portal}</a>, choose <b>“Manage your team,”</b> and enter your team number (<b>#${team.teamNumber}</b>) and the code above. From there you can update, any time:</p>
    <ul>
      <li><b>Team status</b> — your launch queue position, on-deck, at-pad, launched, recovered.</li>
      <li><b>Pad assignment</b> — the pad you're assigned to.</li>
      <li><b>Profile</b> — team/rocket details, fun fact, photos.</li>
    </ul>
    <p>Whatever you set is what announcers and the on-screen graphics show. Good data from your team is what makes the broadcast great.</p>
    <p style="color:#6b7b96;font-size:13px">If you didn't expect this, you can ignore it. — ROCKETS.watch</p>
  </div>`;
  const text = `${team.teamName} approved for the ROCKETS.watch broadcast.\nYour team code: ${code}\nManage your team at ${portal} → "Manage your team" → team #${team.teamNumber} + the code.\nYou can update your launch status (queue/on-deck/at-pad/launched/recovered), pad assignment, and profile/photos anytime.`;
  const r = await sendEmail({ to, subject, html, text });
  return { ok: r.ok, recipients: to.length, error: r.error };
}
