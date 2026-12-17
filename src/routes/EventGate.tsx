import type { ReactNode } from 'react';
import { getEventStore } from '../eventData/EventStore';
import { useEventState } from '../eventData/useEventState';

/**
 * For pages that work on the event: nothing to click until it has loaded, and a
 * change that did not save is always said so. The salvo board has its own line
 * for that, so it passes `ownStatus`.
 */
export function EventGate({ ownStatus = false, children }: { ownStatus?: boolean; children: ReactNode }) {
  useEventState();
  const store = getEventStore();
  const problem = store.saveError;
  if (!store.ready) {
    return <main className="acct-page"><p className="event-wait" role="status">{problem ?? 'Loading the event…'}</p></main>;
  }
  return (
    <>
      {children}
      {!ownStatus && problem && (
        <div className="event-problem" role="alert">
          <span>{problem}</span>
          {store.status === 'rejected' && <button type="button" className="acct-btn" onClick={() => store.dismissSaveError()}>OK</button>}
        </div>
      )}
    </>
  );
}
