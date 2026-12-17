import type { EventState, RocketSection } from '../../eventData/types';
import { recoverySections, recoveryRadio, salvoBoard } from '../../eventData/salvo';
import { SalvoService } from '../../eventData/salvoService';
import { SECTION_LABELS } from '../../eventData/frequencyPlan';

export function RecoveryColumns({ state, now, open, disabled }: { state: EventState; now: number; open: (id: string) => void; disabled?: boolean }) {
  const rows = salvoBoard(state).entries.flatMap((e) => {
    if (!e.flight) return [];
    const rocket = e.group === 'multistage' ? { ...e.rocket!, staging: '2 stage' } : e.rocket;
    return recoverySections(rocket, e.flight).filter((s) => !e.flight!.sectionsPostFlight?.[s.section] && e.flight!.status !== 'complete').map((section) => {
      const radio = recoveryRadio(e.flight!, e.assignment, section.section);
      return { e, ...section, channel: radio?.returnedAt ? undefined : radio?.channel };
    });
  }).sort((a, b) => (a.channel ?? 999) - (b.channel ?? 999) || Number(a.e.team.teamNumber) - Number(b.e.team.teamNumber));
  const waiting = rows.filter((r) => r.state === 'pits');
  const out = rows.filter((r) => r.state === 'out');
  const recovered = rows.filter((r) => r.state === 'in_hand');
  const minutes = (at?: string) => at ? Math.max(0, Math.floor((now - Date.parse(at)) / 60000)) : 0;
  const radioControl = (flightId: string, section: RocketSection, channel?: number) => (
    <select className="sv-select" aria-label={`${SECTION_LABELS[section]} recovery radio`} value={channel ?? ''}
      onChange={(ev) => SalvoService.setSectionRadio(flightId, section, ev.target.value ? Number(ev.target.value) : undefined)}>
      <option value="">NR · no radio</option>
      {[5, 6, 7].map((c) => <option key={c} value={c}>R · CH {c}</option>)}
      {channel && ![5, 6, 7].includes(channel) && <option value={channel}>R · CH {channel} (previous)</option>}
    </select>
  );
  const card = (r: typeof rows[number]) => <div key={`${r.e.flight!.id}-${r.section}`} className="sv-card" data-team-id={r.e.team.id}>
    <div className="sv-card-top clickable" role="button" tabIndex={0} onClick={() => open(r.e.team.id)}
      onKeyDown={(ev) => { if (ev.key === 'Enter') open(r.e.team.id); }}>
      <span className="sv-num">#{r.e.team.teamNumber}</span><span className="sv-name">{r.e.team.universityName} · {SECTION_LABELS[r.section]}</span>
    </div>
    <div className="sv-meta">{r.state === 'out' ? `CH ${r.channel ?? 'NR'} · out ${minutes(r.dispatchedAt)}m` : r.state === 'pits' ? `launched ${minutes(r.e.flight!.launchTime ?? r.e.flight!.createdAt)}m ago` : 'Recovered · frequencies released'}</div>
    <fieldset disabled={disabled} className="sv-actions">
      {r.state !== 'out' && radioControl(r.e.flight!.id, r.section, r.channel)}
      {r.state === 'pits' && <button className="sv-btn primary" onClick={() => SalvoService.dispatchSection(r.e.flight!.id, r.section)}>DISPATCH</button>}
      {r.state === 'out' && <>
        <button className="sv-btn warn" onClick={() => SalvoService.sectionReturnedEmpty(r.e.flight!.id, r.section)}>BACK EMPTY</button>
        <button className="sv-btn ok" onClick={() => SalvoService.markSectionRecovered(r.e.flight!.id, r.section)}>RECOVERED</button>
      </>}
      {r.state === 'in_hand' && <button className="sv-btn primary" disabled={!!r.channel}
        title={r.channel ? 'Return the radio first' : 'Complete this section’s post-flight'}
        onClick={() => SalvoService.completeSectionPostFlight(r.e.flight!.id, r.section)}>POST-FLIGHT ✓</button>}
    </fieldset>
  </div>;
  return <>
    <section className="sv-col"><header className="sv-colhead sv-stage-launched"><h4>Launched</h4><div>{waiting.length} sections waiting · {out.length} out</div></header>
      <div className="sv-col-body"><div className="sv-subhead">Waiting in the pits · channel order</div>{waiting.map(card)}
        <div className="sv-subhead">Out on recovery · channel order</div>{out.map(card)}</div>
    </section>
    <section className="sv-col"><header className="sv-colhead sv-stage-recovered"><h4>Recovered</h4><div>{recovered.length} sections · return radios, then post-flight</div></header>
      <div className="sv-col-body">{recovered.map(card)}</div>
    </section>
  </>;
}
