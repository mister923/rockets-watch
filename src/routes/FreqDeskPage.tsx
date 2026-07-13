import { Link } from 'react-router-dom';
import { useEventState } from '../eventData/useEventState';
import { FreqBoardView } from './input/FreqTab';
import '../styles/input.css';

/**
 * /freq — the frequency desk as a standalone full-screen page (33cm COTS slot
 * banner, SRAD number line, 1.2–5.8 GHz deconfliction). Same live console as
 * /input?tab=freq, without the console tabs. State syncs over the cue bus, so
 * assignments update as the salvo board moves teams.
 */
export function FreqDeskPage() {
  const state = useEventState();
  return (
    <div className="input-page">
      <header className="input-header">
        <div className="input-title">
          <h1>FREQUENCY DESK</h1>
          <span className="input-event">
            {state.meta.name || 'Untitled event'}
            {state.meta.edition ? ` · ${state.meta.edition}` : ''}
          </span>
        </div>
        <div className="input-head-right">
          <span className="in-pill">{state.range.status.replace(/_/g, ' ').toUpperCase()}</span>
          <Link className="in-muted" to="/salvo" style={{ textDecoration: 'underline' }}>
            Salvo Board →
          </Link>
        </div>
      </header>
      <main className="input-body">
        <FreqBoardView state={state} />
      </main>
    </div>
  );
}
