import { Link } from 'react-router-dom';
import { useEventState } from '../eventData/useEventState';
import { SalvoBoard } from './input/SalvoTab';
import '../styles/input.css';

/** /salvo: the salvo board on its own page, with as little above it as possible. */
export function SalvoBoardPage() {
  const state = useEventState();
  return (
    <div className="input-page sv-page">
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
          <Link to="/input?tab=salvo">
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
