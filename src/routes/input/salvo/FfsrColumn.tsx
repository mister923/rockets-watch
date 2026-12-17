import { teamCategoryShort } from '../../../eventData/categories';
import { SalvoService } from '../../../eventData/salvoService';
import { ffsrReportedAt, type SalvoEntry } from '../../../eventData/salvo';
import type { PadGroup } from '../../../eventData/types';
import { AskButton, Column, Empty, FreqToggle, Group, RadioToggle, TeamCard, elapsed, useBoard } from './shared';

const fail = (id: string) => (note: string) => SalvoService.failFfsr(id, note || 'Not recorded');

function Reviewing({ e, next }: { e: SalvoEntry; next: string }) {
  const { may } = useBoard();
  const id = e.assignment!.id;
  return (
    <TeamCard e={e}>
      <div className="sv-actions"><RadioToggle entry={e} /></div>
      <div className="sv-actions">
        <button type="button" className="sv-btn ok" disabled={!may.fly} onClick={() => SalvoService.passFfsr(id)}>PASS → {next}</button>
        <AskButton label="FAIL" disabled={!may.fly} ask="What has to be fixed?" confirm="FAIL" className="danger" onSubmit={fail(id)} />
      </div>
    </TeamCard>
  );
}

function Waiting({ e, action, title, run }: { e: SalvoEntry; action: string; title: string; run: (id: string) => void }) {
  const { state, now, may } = useBoard();
  return (
    <TeamCard e={e}>
      <div className="sv-actions"><span className="sv-wait">Waiting {elapsed(ffsrReportedAt(state, e.assignment), now)}</span><RadioToggle entry={e} /></div>
      <div className="sv-actions"><button type="button" className="sv-btn ok" title={title} disabled={!may.fly} onClick={() => run(e.assignment!.id)}>{action}</button></div>
    </TeamCard>
  );
}

function Recall({ e, action, run }: { e: SalvoEntry; action: string; run: (id: string) => void }) {
  const { may } = useBoard();
  return (
    <TeamCard e={e}>
      {e.assignment?.ffsrFailNote && <div className="sv-finding">{e.assignment.ffsrFailNote}</div>}
      <div className="sv-actions"><RadioToggle entry={e} /><button type="button" className="sv-btn warn" disabled={!may.fly} onClick={() => run(e.assignment!.id)}>{action}</button></div>
    </TeamCard>
  );
}

const None = ({ count }: { count: number }) => (count === 0 ? <Empty /> : null);

/** FFSR IN PROGRESS: solids at the review tables, then two-stage and hybrids at the prep area. */
export function FfsrColumn() {
  const { board } = useBoard();
  const entries = [...board.columns.ffsr_in, ...board.columns.ffsr_ready];
  const reviewing = board.columns.ffsr_in.filter((e) => !e.prepArea);
  const line = board.columns.ffsr_ready.filter((e) => !e.ffsrFailed);
  const recall = board.columns.ffsr_ready.filter((e) => e.ffsrFailed);
  const prepTrack = (group: PadGroup, name: string) => {
    const teams = board.columns.ffsr_in.filter((e) => e.prepArea && e.group === group);
    const at = teams.filter((e) => !e.ffsrFailed && e.assignment?.prepAreaAt);
    const waiting = teams.filter((e) => !e.ffsrFailed && !e.assignment?.prepAreaAt);
    const failed = teams.filter((e) => e.ffsrFailed);
    return <>
      <Group title={`${name} - at prep`} count={at.length}><None count={at.length} />{at.map((e) => <Reviewing key={e.team.id} e={e} next="ON-DECK" />)}</Group>
      <Group title={`${name} - to prep`} count={waiting.length + failed.length}><None count={waiting.length + failed.length} />
        {waiting.map((e) => <Waiting key={e.team.id} e={e} action="PAD MGR OK → PREP" title="The pad manager has cleared the prep area" run={(id) => SalvoService.approvePrepArea(id)} />)}
        {failed.map((e) => <Recall key={e.team.id} e={e} action="RECALL → PREP" run={(id) => SalvoService.recallToPrep(id)} />)}
      </Group>
    </>;
  };
  return (
    <Column title="FFSR in progress" count={entries.length} stage="ffsr_in">
      <Group title="Solids - in review" count={reviewing.length}><None count={reviewing.length} />{reviewing.map((e) => <Reviewing key={e.team.id} e={e} next="FFSR COMPLETE" />)}</Group>
      <Group title="Solids - waiting" count={line.length + recall.length}><None count={line.length + recall.length} />
        {line.map((e) => <Waiting key={e.team.id} e={e} action="START" title="Start the final flight safety review" run={(id) => SalvoService.startFfsr(id)} />)}
        {recall.map((e) => <Recall key={e.team.id} e={e} action="RECALL → REVIEW" run={(id) => SalvoService.recallToReview(id)} />)}
      </Group>
      {prepTrack('multistage', 'Two-stage')}
      {prepTrack('hybrid', 'Hybrids')}
    </Column>
  );
}

/** FFSR COMPLETE (SOLIDS). Teams leave this list only through an on-deck pad's picker. */
export function CompleteColumn() {
  const { board } = useBoard();
  const teams = board.columns.ffsr_complete;
  return (
    <Column title="FFSR complete (solids)" count={teams.length} stage="ffsr_complete">
      {teams.length === 0 && <Empty />}
      {teams.map((e) => (
        <TeamCard key={e.team.id} e={e}>
          <div className="sv-actions"><span className="sv-chip">{teamCategoryShort(e.team, e.rocket)}</span><FreqToggle entry={e} /></div>
        </TeamCard>
      ))}
    </Column>
  );
}
