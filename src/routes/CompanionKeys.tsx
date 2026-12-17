import { useCallback, useEffect, useState } from 'react';
import { apiBase } from '../lib/apiBase';
import { authHeader } from '../lib/auth';

interface KeyRow { id: string; label: string; createdAt: string; lastUsedAt: string | null }
type Reply = { ok: boolean; error?: string; keys?: KeyRow[]; key?: string };

async function request(method: string, id = '', body?: object): Promise<Reply> {
  try {
    const res = await fetch(`${apiBase()}/api/device-keys${id && `/${id}`}`, { method, headers: { ...authHeader(), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    return (await res.json()) as Reply;
  } catch {
    return { ok: false, error: 'The server could not be reached. Try again in a moment.' };
  }
}
const when = (iso: string) => new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Keys that let a Stream Deck or Companion send cues as the person signed in here. */
export function CompanionKeys({ newKey, onNewKey }: { newKey: string | null; onNewKey: (key: string | null) => void }) {
  const [keys, setKeys] = useState<KeyRow[]>([]);
  const [label, setLabel] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const r = await request('GET');
    if (r.ok) setKeys(r.keys ?? []); else setError(r.error ?? 'Could not load your keys.');
  }, []);
  useEffect(() => { void load(); }, [load]);
  const run = async (work: () => Promise<Reply>, then?: (r: Reply) => void) => {
    setBusy(true); setError('');
    const r = await work();
    if (r.ok) { then?.(r); await load(); } else setError(r.error ?? 'That did not work. Try again.');
    setBusy(false);
  };

  return (
    <div className="comp-card comp-card--wide">
      <h2>Button keys</h2>
      <p className="comp-hint">
        A Stream Deck cannot sign in, so it uses a key that acts as your account. The key works while your account has
        the Livestream role and stops as soon as you turn it off.
      </p>
      <form className="comp__keyform" onSubmit={(e) => { e.preventDefault(); void run(() => request('POST', '', { label }), (r) => { onNewKey(r.key ?? null); setLabel(''); }); }}>
        <label>Name <input value={label} maxLength={60} placeholder="Graphics desk" onChange={(e) => setLabel(e.target.value)} /></label>
        <button type="submit" className="comp-btn comp-btn--accent" disabled={busy || !label.trim()}>Make a key</button>
      </form>
      {error && <p className="comp__keyerror" role="alert">{error}</p>}
      {newKey && (
        <div className="comp__newkey" role="status">
          <p>This key is shown once. The button addresses on this page include it until you leave.</p>
          <code>{newKey}</code>
          <button type="button" className="comp-btn comp-btn--mini" onClick={() => void navigator.clipboard?.writeText(newKey)}>Copy key</button>
        </div>
      )}
      <ul className="comp__keys">
        {keys.map((k) => (
          <li key={k.id}>
            <b>{k.label}</b>
            <span>Made {when(k.createdAt)}. {k.lastUsedAt ? `Last used ${when(k.lastUsedAt)}.` : 'Not used yet.'}</span>
            <button type="button" className="comp-btn comp-btn--mini" disabled={busy} onClick={() => void run(() => request('DELETE', k.id))}>Turn off</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
