import { Link } from 'react-router-dom';
import { useActiveEvent } from '../eventData/ActiveEventProvider';

/**
 * Compact active-event switcher for operator surfaces. Lists events from the
 * registry and switches the active one (which reloads the app onto that event's
 * state). Links to the events-admin page for create/manage.
 */
export function EventSelector({ showManage = true }: { showManage?: boolean }) {
  const { activeEventId, events, setActiveEvent } = useActiveEvent();

  // Always show the active event even if the registry list hasn't loaded yet.
  const options = events.length ? events : [{ id: activeEventId, name: activeEventId, slug: activeEventId }];

  return (
    <div className="event-selector">
      <label className="in-field compact">
        <span className="in-muted">EVENT</span>
        <select value={activeEventId} onChange={(e) => setActiveEvent(e.target.value)}>
          {options.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name || e.id}
            </option>
          ))}
        </select>
      </label>
      {showManage && (
        <Link to="/admin/events" className="in-muted event-selector-manage">
          Manage…
        </Link>
      )}
    </div>
  );
}
