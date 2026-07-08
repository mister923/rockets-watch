import { useState } from 'react';
import type { EventState } from '../../eventData/types';
import { SessionService } from '../../eventData/awardService';

/** Poster / podium session scheduling + team selection. */
export function SessionsTab({ state }: { state: EventState }) {
  const sessions = SessionService.list();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'poster' | 'podium'>('podium');
  const [open, setOpen] = useState<string | null>(sessions[0]?.id ?? null);

  return (
    <div className="in-stack">
      <div className="in-card">
        <h3>Sessions</h3>
        <div className="in-bar">
          <input placeholder="Session name" value={name} onChange={(e) => setName(e.target.value)} />
          <select value={kind} onChange={(e) => setKind(e.target.value as 'poster' | 'podium')}>
            <option value="podium">Podium</option>
            <option value="poster">Poster</option>
          </select>
          <button
            className="in-btn primary"
            disabled={!name.trim()}
            onClick={() => {
              SessionService.create(kind, name.trim());
              setName('');
            }}
          >
            Create
          </button>
        </div>
        <div className="in-bar" style={{ flexWrap: 'wrap' }}>
          {sessions.map((s) => (
            <button key={s.id} className={`in-btn ${open === s.id ? 'primary' : ''}`} onClick={() => setOpen(s.id)}>
              {s.name} <span className="in-muted">({s.kind} · {s.selectedTeamIds?.length ?? 0})</span>
            </button>
          ))}
        </div>
      </div>

      {open &&
        (() => {
          const sess = sessions.find((s) => s.id === open);
          if (!sess) return null;
          const selected = new Set(sess.selectedTeamIds ?? []);
          return (
            <div className="in-card">
              <h3>
                {sess.name} — select teams{' '}
                <span className="in-muted">({selected.size} selected{sess.kind === 'podium' ? '; IREC selects ≥24' : ''})</span>
              </h3>
              <div className="in-grid">
                {state.teams.map((t) => (
                  <label key={t.id} className="in-field" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <input type="checkbox" checked={selected.has(t.id)} onChange={() => SessionService.toggleTeam(sess.id, t.id)} />
                    <span>
                      #{t.teamNumber} {t.teamName}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          );
        })()}
    </div>
  );
}
