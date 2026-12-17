import { recoveryRadio, recoverySections } from '../../../eventData/salvo';
import { SalvoService } from '../../../eventData/salvoService';
import { LaunchService } from '../../../eventData/services';
import { SECTION_LABELS } from '../../../eventData/frequencyPlan';
import { Column, Empty, Group, TeamCard, elapsed, radioIsOut, useBoard } from './shared';

const CHANNELS = [5, 6, 7];

/** RECOVERY IN PROGRESS and RECOVERY COMPLETE: one card per rocket section, in radio-channel order. */
export function RecoveryColumns() {
  const { board, now, may } = useBoard();
  const rows = board.entries.flatMap((e) => {
    const flight = e.flight;
    if (!flight || flight.status === 'complete') return [];
    return recoverySections(e.rocket, flight, e.twoStage).filter((s) => !flight.sectionsPostFlight?.[s.section]).map((s) => {
      const radio = recoveryRadio(flight, e.assignment, s.section);
      return { e, flight, ...s, channel: radio?.returnedAt ? undefined : radio?.channel };
    });
  }).sort((a, b) => (a.channel ?? 999) - (b.channel ?? 999) || Number(a.e.team.teamNumber) - Number(b.e.team.teamNumber));
  const waiting = rows.filter((r) => r.state === 'pits');
  const out = rows.filter((r) => r.state === 'out');
  const inHand = rows.filter((r) => r.state === 'in_hand');
  // Marked launched somewhere else without a flight being recorded.
  const unrecorded = board.columns.launched.filter((e) => !e.flight);

  const card = (r: typeof rows[number]) => (
    <TeamCard key={`${r.flight.id}-${r.section}`} e={r.e} disabled={!may.fly}>
      <div className="sv-actions">
        <span className="sv-chip">{SECTION_LABELS[r.section]}</span>
        <span className="sv-wait">
          {r.state === 'out' ? `${r.channel ? `CH ${r.channel}, ` : 'No radio, '}out ${elapsed(r.dispatchedAt, now)}`
            : r.state === 'pits' ? `Launched ${elapsed(r.flight.createdAt, now)} ago` : 'Recovered'}
        </span>
      </div>
      <div className="sv-actions">
        {r.state !== 'out' && (
          <select className="sv-select" aria-label={`${SECTION_LABELS[r.section]} recovery radio, ${r.e.team.teamName}`} value={r.channel ?? ''}
            onChange={(ev) => SalvoService.setSectionRadio(r.flight.id, r.section, ev.target.value ? Number(ev.target.value) : undefined)}>
            <option value="">NR – No Radio</option>
            {CHANNELS.map((c) => <option key={c} value={c}>R – Radio, CH {c}</option>)}
            {r.channel && !CHANNELS.includes(r.channel) && <option value={r.channel}>R – Radio, CH {r.channel} (previous)</option>}
          </select>
        )}
        {r.state === 'pits' && <button type="button" className="sv-btn primary" onClick={() => SalvoService.dispatchSection(r.flight.id, r.section)}>DISPATCH</button>}
        {r.state === 'out' && <>
          <button type="button" className="sv-btn ok" onClick={() => SalvoService.markSectionRecovered(r.flight.id, r.section)}>RECOVERED</button>
          <button type="button" className="sv-btn warn" onClick={() => SalvoService.sectionReturnedEmpty(r.flight.id, r.section)}>BACK EMPTY</button>
        </>}
        {r.state === 'in_hand' && <button type="button" className="sv-btn primary" disabled={!!r.channel}
          title={r.channel ? 'Return the radio first (set it to NR)' : 'Post-flight inspection done'}
          onClick={() => SalvoService.completeSectionPostFlight(r.flight.id, r.section)}>POST-FLIGHT ✓</button>}
      </div>
    </TeamCard>
  );

  return <>
    <Column title="Recovery in progress" count={board.counts.launched} stage="launched">
      {unrecorded.length > 0 && <Group title="Launch not recorded" count={unrecorded.length}>
        {unrecorded.map((e) => (
          <TeamCard key={e.team.id} e={e} disabled={!may.fly}>
            <div className="sv-actions"><button type="button" className="sv-btn primary"
              onClick={() => LaunchService.createFlight(e.team.id, e.rocket?.id ?? '', { padId: e.assignment?.padId, recoveryStatus: 'pending' })}>RECORD LAUNCH</button></div>
          </TeamCard>
        ))}
      </Group>}
      <Group title="Waiting in the pits" count={waiting.length}>{waiting.length ? waiting.map(card) : <Empty />}</Group>
      <Group title="Out on recovery" count={out.length}>{out.length ? out.map(card) : <Empty />}</Group>
    </Column>
    <Column title="Recovery complete" count={board.counts.recovered} stage="recovered">
      {inHand.length ? inHand.map(card) : <Empty />}
    </Column>
  </>;
}

export function DoneColumn() {
  const { board, open, matches } = useBoard();
  const teams = board.columns.complete;
  const missing = teams.filter(radioIsOut).length;
  return (
    <Column title="Post-flight complete" count={teams.length} stage="complete">
      {teams.length === 0 && <Empty />}
      {missing > 0 && <div className="sv-finding">{missing} radio{missing === 1 ? '' : 's'} not returned (R)</div>}
      <div className="sv-done">
        {teams.map((e) => (
          <button type="button" key={e.team.id} data-team-id={e.team.id} onClick={() => open(e.team.id)}
            className={`sv-donecard ${matches ? (matches.has(e.team.id) ? 'sv-hit' : 'sv-dim') : ''}`}>
            <b>#{e.team.teamNumber}</b> {e.team.teamName}{radioIsOut(e) && <span className="sv-chip danger">R</span>}
          </button>
        ))}
      </div>
    </Column>
  );
}
