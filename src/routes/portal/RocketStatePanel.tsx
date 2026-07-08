import type { EventState, Team } from '../../eventData/types';
import { rocketForTeam, flightForTeam } from '../../eventData/selectors';
import { buildTeamTimeline, type TimelineItem } from '../../eventData/teamTimeline';

/**
 * The team's rocket + its state THROUGH the event: a read-only spec summary and a
 * chronological timeline derived from checkpoints, launch-ops stamps, the flight
 * result and recovery. Editing the rocket happens in the ManageRocketInfo form
 * rendered below this panel.
 */
export function RocketStatePanel({ team, state }: { team: Team; state: EventState }) {
  const rocket = rocketForTeam(state, team.id);
  const flight = flightForTeam(state, team.id);
  const timeline = buildTeamTimeline(state, team.id);

  return (
    <>
      <section className="portal-card">
        <h2>Rocket status</h2>
        {!rocket ? (
          <p className="portal-help">No rocket on file yet — submit your OpenRocket (.ork) file to add one.</p>
        ) : (
          <div className="portal-statgrid">
            <Spec label="Rocket" value={rocket.rocketName} />
            <Spec label="Target apogee" value={rocket.expectedAltitude || (rocket.expectedAltitudeFt ? `${rocket.expectedAltitudeFt.toLocaleString()} ft` : '—')} />
            <Spec label="Motor" value={[rocket.motorClass, rocket.motorType].filter(Boolean).join(' · ') || '—'} />
            <Spec label="Recovery" value={rocket.recoverySystem || '—'} />
            {flight && (
              <Spec label="Flew" value={flight.officialAltitude || flight.actualAltitude || (flight.actualAltitudeFt ? `${flight.actualAltitudeFt.toLocaleString()} ft` : '—')} />
            )}
            {flight?.recoveryStatus && <Spec label="Recovery status" value={flight.recoveryStatus.replace(/_/g, ' ')} />}
          </div>
        )}
      </section>

      <section className="portal-card">
        <h2>Timeline</h2>
        {timeline.length === 0 ? (
          <p className="portal-help">Your rocket's journey will appear here as you clear checkpoints and reach the range.</p>
        ) : (
          <ol className="portal-timeline">
            {timeline.map((item, i) => (
              <TimelineRow key={i} item={item} />
            ))}
          </ol>
        )}
      </section>
    </>
  );
}

function TimelineRow({ item }: { item: TimelineItem }) {
  const when = item.at ? new Date(item.at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'now';
  return (
    <li className={`portal-tl-item tone-${item.tone ?? 'info'}`}>
      <span className="portal-tl-dot" aria-hidden />
      <div className="portal-tl-body">
        <span className="portal-tl-label">{item.label}</span>
        {item.detail && <span className="portal-tl-detail">{item.detail}</span>}
      </div>
      <span className="portal-tl-when">{when}</span>
    </li>
  );
}

function Spec({ label, value }: { label: string; value: string }) {
  return (
    <div className="portal-stat">
      <span className="portal-stat-n small">{value}</span>
      <span className="portal-stat-l">{label}</span>
    </div>
  );
}
