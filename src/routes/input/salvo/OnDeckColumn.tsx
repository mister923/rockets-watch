import { SalvoService } from '../../../eventData/salvoService';
import type { SalvoEntry, SalvoSlot } from '../../../eventData/salvo';
import type { PadGroup } from '../../../eventData/types';
import { PadMatrix } from './PadMatrix';
import { Column, FreqToggle, Group, TeamCard, useBoard } from './shared';

const teamOption = (e: SalvoEntry) => <option key={e.team.id} value={e.team.id}>#{e.team.teamNumber} {e.team.teamName}</option>;

/** One pad: either "A1 [Select Team]" / "A1 [Out of Service]", or the team planned for it. */
function PadRow({ slot: { pad, entry }, first = [] }: { slot: SalvoSlot; first?: SalvoEntry[] }) {
  const { board, may, notify } = useBoard();
  const edit = may.queue || may.pad;
  const solids = board.columns.ffsr_complete;
  if (!entry) {
    return (
      <label className="sv-padrow">
        <span>{pad.label}</span>
        <select className="sv-select" aria-label={`Team for pad ${pad.label}`} value="" disabled={!edit || pad.outOfService}
          onChange={(ev) => ev.target.value && SalvoService.slotOnDeck(ev.target.value, pad.id)}>
          <option value="">{pad.outOfService ? 'Out of Service' : 'Select Team'}</option>
          {first.map(teamOption)}
          {first.length > 0 && solids.length > 0 && <option disabled>{'\u00a0'}</option>}
          {solids.map(teamOption)}
        </select>
      </label>
    );
  }
  const solidPad = pad.group === 'solid';
  const toComplete = <button type="button" className="sv-btn" onClick={() => SalvoService.deckBackToQueue(entry.team.id)}>← FFSR COMPLETE</button>;
  const toWaiting = (
    <button type="button" className="sv-btn" aria-label={`Take ${entry.team.teamName} off ${pad.label}`}
      title="Back to the teams waiting for a pad" onClick={() => SalvoService.clearSlot(entry.team.id)}>↓</button>
  );
  return (
    <TeamCard e={entry} pad={pad.label} disabled={!edit}>
      {pad.outOfService && <div className="sv-finding">{pad.label} is out of service. Choose another pad.</div>}
      <div className="sv-actions">
        <FreqToggle entry={entry} />
        {solidPad && (entry.group === 'solid' ? toComplete : toWaiting)}
      </div>
      <div className="sv-actions">
        {solidPad ? (
          <button type="button" className="sv-btn primary" disabled={!!board.salvoPlan.requestedAt || pad.outOfService}
            title={board.salvoPlan.requestedAt ? 'A request is already waiting for the pad manager' : 'Ask the pad manager to accept this team'}
            onClick={() => SalvoService.requestSalvo(entry.team.id)}>REQUEST TEAM → PADS</button>
        ) : <>
          <button type="button" className="sv-btn primary" disabled={pad.outOfService} onClick={() => {
            const result = SalvoService.sendToPad(entry.team.id, pad.id);
            if (!result.ok) notify(result.error ?? 'That team could not be moved.');
          }}>SEND TO {pad.label}</button>
          {entry.group === 'solid' ? toComplete : toWaiting}
        </>}
      </div>
    </TeamCard>
  );
}

/** Two-stage or hybrid pads, then the teams on deck without a pad. */
function DirectPads({ group, title }: { group: PadGroup; title: string }) {
  const { board, may } = useBoard();
  const bank = board.onDeckBanks.find((b) => b.group === group);
  if (!bank) return null;
  return (
    <Group title={title}>
      {bank.slots.map((slot) => <PadRow key={slot.pad.id} slot={slot} first={bank.unslotted} />)}
      {bank.unslotted.length > 0 && <div className="sv-unslotted">
        {bank.unslotted.map((e) => (
          <TeamCard key={e.team.id} e={e} disabled={!may.queue && !may.pad}>
            <div className="sv-actions">
              <FreqToggle entry={e} />
              <button type="button" className="sv-btn" onClick={() => SalvoService.deckBackToPrep(e.team.id)}>← FFSR IN PROGRESS</button>
            </div>
          </TeamCard>
        ))}
      </div>}
    </Group>
  );
}

export function OnDeckColumn() {
  const { state, board, may, notify } = useBoard();
  const edit = may.queue || may.pad;
  const plan = board.salvoPlan;
  const solidBanks = board.onDeckBanks.filter((b) => b.group === 'solid');
  const slots = solidBanks.flatMap((b) => b.slots);
  const slotted = slots.filter((s) => s.entry).length;
  const usable = slots.filter((s) => !s.pad.outOfService).length;
  // Only reachable when a team's category is changed to a solid one while on deck.
  const loose = solidBanks.flatMap((b) => b.unslotted);
  const requested = (plan.requestedTeamIds ?? []).map((id) => `#${state.teams.find((t) => t.id === id)?.teamNumber ?? '?'}`);
  return (
    <Column title="On-deck salvo" count={board.counts.on_deck} stage="on_deck" wide pinned={<>
      {plan.requestedAt ? (
        <div className="sv-request">
          <span>Pad manager to accept {requested.length > 4 ? `${requested.length} teams` : requested.join(', ')}</span>
          <div className="sv-actions">
            <button type="button" className="sv-btn ok" disabled={!edit} onClick={() => {
              try { SalvoService.acceptRequestedSalvo(); } catch (error) { notify(error instanceof Error ? error.message : String(error)); }
            }}>ACCEPT → PADS ({requested.length})</button>
            <button type="button" className="sv-btn" disabled={!edit} onClick={() => SalvoService.reopenSalvo()}>CANCEL REQUEST</button>
          </div>
        </div>
      ) : (
        <button type="button" className="sv-btn primary block" disabled={!edit || slotted === 0} onClick={() => SalvoService.requestSalvo()}>REQUEST PAD ACCEPTANCE</button>
      )}
      <h3 className="sv-group">Solids<span>{slotted}/{usable} slotted</span></h3>
      <PadMatrix cells={slots} columns={5} />
    </>}>
      <section className="sv-grp" aria-label="Solids pads">
        {slots.map((slot) => <PadRow key={slot.pad.id} slot={slot} first={loose} />)}
        {loose.map((e) => (
          <TeamCard key={e.team.id} e={e} disabled={!edit}>
            <div className="sv-actions"><FreqToggle entry={e} /><button type="button" className="sv-btn" onClick={() => SalvoService.deckBackToQueue(e.team.id)}>← FFSR COMPLETE</button></div>
          </TeamCard>
        ))}
      </section>
      <DirectPads group="multistage" title="Two-stage pads" />
      <DirectPads group="hybrid" title="Hybrid pads" />
    </Column>
  );
}
