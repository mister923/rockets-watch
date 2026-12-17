import { useEffect, useRef, useState } from 'react';
import { applyFeedbackImport, parseCsv, planFeedbackImport, type FeedbackImportPlan } from '../../eventData/feedbackImport';
import { getEventStore } from '../../eventData/EventStore';
import { useCan } from '../../lib/auth';

type Rows = Parameters<typeof planFeedbackImport>[1];
const changes = (p: FeedbackImportPlan) => JSON.stringify([p.teams, p.rockets, p.flights, p.errors]);

/** One small button; choosing a file opens a review of every change before anything is applied. */
export function FeedbackImport({ notify }: { notify: (message: string) => void }) {
  const canImport = useCan('team.edit');
  const file = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [rows, setRows] = useState<Rows>([]);
  const [plan, setPlan] = useState<FeedbackImportPlan | null>(null);
  useEffect(() => { if (plan && !dialog.current?.open) dialog.current?.showModal(); }, [plan]);
  if (!canImport && !getEventStore().practice) return null;

  const load = async (chosen?: File) => {
    if (!chosen) return;
    try {
      if (chosen.size > 5 * 1024 * 1024) throw new Error('That file is larger than 5 MB.');
      const text = await chosen.text();
      const parsed: unknown = chosen.name.toLowerCase().endsWith('.json') ? JSON.parse(text) : parseCsv(text);
      if (!Array.isArray(parsed) || parsed.some((r) => !r || typeof r !== 'object' || Array.isArray(r))) throw new Error('That file is not a list of records.');
      setRows(parsed as Rows);
      setPlan(planFeedbackImport(getEventStore().get(), parsed as Rows));
    } catch (error) { notify(`Import failed: ${error instanceof Error ? error.message : String(error)}`); }
  };
  const apply = () => {
    if (!plan) return;
    // Other operators keep working while this is reviewed. Re-check, and only stop if what was reviewed has changed.
    const fresh = planFeedbackImport(getEventStore().get(), rows);
    if (changes(fresh) !== changes(plan)) { setPlan(fresh); return; }
    try {
      getEventStore().update((s) => applyFeedbackImport(s, fresh));
      notify(`Imported ${fresh.teams.length} teams and ${fresh.flights.length} flight records.`);
      dialog.current?.close();
    } catch (error) { notify(String(error)); }
  };
  return <>
    <button type="button" className="sv-btn" title="PR3 or post-flight data, CSV or JSON" onClick={() => file.current?.click()}>IMPORT PR3</button>
    <input ref={file} hidden type="file" accept=".csv,.json" aria-label="Import PR3 or post-flight file"
      onChange={(ev) => { void load(ev.target.files?.[0]); ev.target.value = ''; }} />
    <dialog ref={dialog} className="sv-dialog" aria-label="Review import" onClose={() => setPlan(null)}>
      {plan && <>
        <h2>Review import</h2>
        <p>{plan.teams.length} teams, {plan.rockets.length} rockets and {plan.flights.length} flight records will change. Nothing is saved until you apply it.</p>
        {plan.errors.length > 0 && <ul className="sv-finding">{plan.errors.map((error) => <li key={error}>{error}</li>)}</ul>}
        <details><summary>Every field that will change</summary><pre>{JSON.stringify({ teams: plan.teams, rockets: plan.rockets, flights: plan.flights }, null, 2)}</pre></details>
        <div className="sv-actions">
          <button type="button" className="sv-btn primary" disabled={!!plan.errors.length || !(plan.teams.length + plan.flights.length)} onClick={apply}>APPLY IMPORT</button>
          <button type="button" className="sv-btn" onClick={() => dialog.current?.close()}>CANCEL</button>
          <a href="/reports/jim-feedback/">Column names this accepts</a>
        </div>
      </>}
    </dialog>
  </>;
}
