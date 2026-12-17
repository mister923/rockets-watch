import { useState } from 'react';
import { applyFeedbackImport, parseCsv, planFeedbackImport, type FeedbackImportPlan } from '../../eventData/feedbackImport';
import { getEventStore } from '../../eventData/EventStore';
import { useCan } from '../../lib/auth';

export function FeedbackImport() {
  const canImport = useCan('team.edit');
  const [plan, setPlan] = useState<FeedbackImportPlan | null>(null);
  const [message, setMessage] = useState('');
  if (!canImport && !getEventStore().practice) return null;
  return <details className="in-card"><summary>Import PR3 / post-flight data</summary>
    <p>Preview normalized CSV or JSON before applying. Existing teams and flights must match. <a href="/reports/jim-feedback/">Field mapping and review report</a></p>
    <input type="file" accept=".csv,.json" aria-label="Import PR3 or post-flight file" onChange={async (ev) => {
      const file = ev.target.files?.[0]; if (!file) return;
      setPlan(null);
      try {
        if (file.size > 5 * 1024 * 1024) throw new Error('Import file exceeds 5 MB');
        const text = await file.text(); const rows = file.name.endsWith('.json') ? JSON.parse(text) : parseCsv(text);
        if (!Array.isArray(rows) || rows.some((r) => !r || typeof r !== 'object' || Array.isArray(r))) throw new Error('Expected a list of records');
        setPlan(planFeedbackImport(getEventStore().get(), rows)); setMessage('');
      } catch (error) { setMessage(String(error)); }
    }} />
    {plan && <><p>{plan.teams.length} teams · {plan.rockets.length} rockets · {plan.flights.length} flight records</p>
      <details><summary>Review exact field changes</summary><pre style={{ maxHeight: 300, overflow: 'auto', whiteSpace: 'pre-wrap' }}>{JSON.stringify({ teams: plan.teams, rockets: plan.rockets, flights: plan.flights }, null, 2)}</pre></details>
      {plan.errors.map((error) => <p key={error} role="alert">{error}</p>)}
      <button className="sv-btn" disabled={!!plan.errors.length || !(plan.teams.length + plan.flights.length)} onClick={() => {
        try { getEventStore().update((s) => applyFeedbackImport(s, plan)); setPlan(null); setMessage('Import applied.'); } catch (error) { setMessage(String(error)); }
      }}>APPLY REVIEWED IMPORT</button></>}
    {message && <p role="status">{message}</p>}
  </details>;
}
