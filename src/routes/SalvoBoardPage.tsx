import { Link } from 'react-router-dom';
import { useEventState } from '../eventData/useEventState';
import { SalvoBoard } from './input/SalvoTab';
import '../styles/input.css';

/**
 * /salvo — the salvo board as a standalone full-screen page, for the wall
 * monitor / range-control TV. Same live board as /input?tab=salvo, without the
 * console tabs. State syncs over the cue bus, so it updates as operators work.
 */
export function SalvoBoardPage() {
  const state = useEventState();
  return (
    <div className="input-page">
      <header className="input-header">
        <div className="input-title">
          <h1>SALVO BOARD</h1>
          <span className="input-event">
            {state.meta.name || 'Untitled event'}
            {state.meta.edition ? ` · ${state.meta.edition}` : ''}
          </span>
        </div>
        <div className="input-head-right">
          <span className="in-pill">{state.range.status.replace(/_/g, ' ').toUpperCase()}</span>
          <Link className="in-muted" to="/input?tab=salvo" style={{ textDecoration: 'underline' }}>
            Launch Ops →
          </Link>
        </div>
      </header>
      <main className="input-body">
        <SalvoBoard state={state} />
      </main>
    </div>
  );
}
