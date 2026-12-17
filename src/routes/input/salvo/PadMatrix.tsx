import { SalvoService } from '../../../eventData/salvoService';
import type { SalvoEntry } from '../../../eventData/salvo';
import type { LaunchPad } from '../../../eventData/types';
import { useBoard } from './shared';

/** Pad boxes: the pad's name over its team number, a dot when empty, a cross when out of service. Click to change service. */
export function PadMatrix({ cells, columns }: { cells: { pad: LaunchPad; entry?: SalvoEntry }[]; columns: number }) {
  const { may, notify } = useBoard();
  return (
    <div className="sv-matrix" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {cells.map(({ pad, entry }) => {
        const what = pad.outOfService ? 'out of service' : entry ? `#${entry.team.teamNumber} ${entry.team.teamName}` : 'no team';
        const tone = pad.outOfService ? 'oos' : pad.status === 'hold' && entry ? 'hold' : entry ? 'filled' : '';
        return (
          <button type="button" key={pad.id} className={`sv-padbox ${tone}`} disabled={!may.queue && !may.pad}
            aria-label={`${pad.label}, ${what}`}
            title={`${pad.label}: ${what}. Click to put ${pad.outOfService ? 'back in service' : 'out of service'}.`}
            onClick={() => {
              const result = SalvoService.setPadOutOfService(pad.id, !pad.outOfService);
              if (!result.ok) notify(result.error ?? 'That pad could not be changed.');
            }}>
            <span>{pad.label}</span><b>{pad.outOfService ? '✕' : entry ? entry.team.teamNumber : '·'}</b>
          </button>
        );
      })}
    </div>
  );
}
