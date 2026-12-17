import { SalvoService } from '../../../eventData/salvoService';
import type { SalvoEntry } from '../../../eventData/salvo';
import type { LaunchPad } from '../../../eventData/types';
import { PadMatrix } from './PadMatrix';
import { AskButton, Column, Empty, Group, RadioToggle, TeamCard, useBoard } from './shared';

function PadCard({ pad, e }: { pad: LaunchPad; e: SalvoEntry }) {
  const { may } = useBoard();
  const a = e.assignment!;
  const scrubbed = pad.status === 'scrubbed' || a.status === 'scrubbed';
  const stoodDown = !scrubbed && pad.status === 'hold';
  const locked = !!a.lockConfirmedAt;
  const back = (
    <button type="button" className="sv-btn" title="Take the rocket off the pad" onClick={() => SalvoService.padBackToQueue(pad.id)}>
      {e.group === 'solid' ? '← FFSR COMPLETE' : '← ON-DECK'}
    </button>
  );
  const scrub = <button type="button" className="sv-btn danger" title="Off the pad for rework; returns to FFSR in progress as a recall" onClick={() => SalvoService.padScrubToFfsr(pad.id)}>SCRUB → FFSR</button>;
  return (
    <TeamCard e={e} pad={pad.label} disabled={!may.pad}>
      {scrubbed && <div className="sv-finding">Did not launch</div>}
      {stoodDown && <div className="sv-finding">Stood down, keeping the pad{pad.note ? `: ${pad.note}` : ''}</div>}
      {!scrubbed && !stoodDown && pad.note && <div className="sv-finding">{pad.note}</div>}
      <div className="sv-actions">
        <RadioToggle entry={e} />
        <button type="button" className={`sv-flag ${locked ? 'on' : ''}`} aria-pressed={locked} title="Click to change the GPS lock status" onClick={() => SalvoService.setLock(a.id, !locked)}>
          {locked ? 'GPS LOCK ✓' : 'NO GPS LOCK'}
        </button>
      </div>
      <div className="sv-actions">
        {scrubbed || stoodDown ? <>
          <button type="button" className="sv-btn ok" onClick={() => SalvoService.padReadyAgain(pad.id)}>READY AGAIN</button>{back}{scrub}
        </> : <>
          <button type="button" disabled={!may.fly} className="sv-btn primary" title="The rocket has gone. The pad opens for the next salvo." onClick={() => SalvoService.launchPad(pad.id)}>LAUNCHED</button>
          <button type="button" className="sv-btn warn" title="Not launching in this salvo, but the rocket keeps its pad" onClick={() => SalvoService.standDownStay(pad.id, pad.note)}>STAND DOWN</button>
          {back}
          <AskButton label="NOTE" ask="Pad note" confirm="SAVE" initial={pad.note ?? ''} onSubmit={(note) => SalvoService.setPadNote(pad.id, note)} />
        </>}
      </div>
    </TeamCard>
  );
}

export function PadsColumn() {
  const { board } = useBoard();
  const banks = board.padBanks;
  const part = (group: LaunchPad['group']) => banks.filter((b) => b.group === group).flatMap((b) => b.pads);
  const sections = [
    { title: 'Solids', cells: part('solid'), columns: 5 },
    { title: 'Two-stage pads', cells: part('multistage'), columns: 4 },
    { title: 'Hybrid pads', cells: part('hybrid'), columns: 4 },
  ].filter((s) => s.cells.length);
  const count = banks.reduce((n, b) => n + b.pads.filter((p) => p.entry).length, 0);
  return (
    <Column title="Salvo on the pads" count={count} stage="on_pad" wide>
      {sections.map((s) => (
        <Group key={s.title} title={s.title}>
          <PadMatrix cells={s.cells} columns={s.columns} />
          {s.cells.map(({ pad, entry }) => entry && <PadCard key={pad.id} pad={pad} e={entry} />)}
        </Group>
      ))}
      {sections.length === 0 && <Empty>No pads set up for this event</Empty>}
    </Column>
  );
}
