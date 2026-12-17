import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getCueBus } from '../cue/CueBus';
import type { WsStatus } from '../cue/CueBus';
import { CompanionKeys } from './CompanionKeys';
import { useEventState } from '../eventData/useEventState';
import {
  companionExport,
  cueUrl,
  defaultActionCatalog,
  httpMessage,
  liveMessage,
  STREAMDECK_XL,
} from '../companion/actions';
import type { ActionGroup, CompanionAction, DeckButton } from '../companion/actions';
import '../styles/companion.css';
import '../templates';

const STORAGE_KEY = 'rocket-companion-deck';

const GROUP_LABELS: Record<ActionGroup, string> = {
  control: 'Control',
  graphic: 'Graphic Takes',
  output: 'Output / Range',
};

/** A sensible starting layout: control row first, then popular template takes. */
const DEFAULT_LAYOUT_ACTIONS: string[] = [
  // row 0 — control deck
  'rocket-intro',
  'rocket-hold',
  'rocket-launch',
  'animate-out',
  'clear',
  'reset',
  'bg-transparent',
  'bg-chroma-green',
  // row 1 — primary graphics
  'take-lower-third-team',
  'take-launch-lineup-board',
  'take-rocket-stats-half',
  'take-on-deck-bug',
  'take-results-board',
  'take-pad-status-card',
  'take-recovery-status',
  'take-event-status',
  // row 2 — secondary graphics
  'take-team-profile',
  'take-division-leaderboard',
  'take-altitude-comparison',
  'take-record-watch',
  'take-flight-timeline',
  'take-rocket-anatomy',
  'take-launch-stinger',
  'take-replay-stinger',
];

function defaultLayout(catalog: CompanionAction[]): DeckButton[] {
  const byId = new Set(catalog.map((a) => a.id));
  return DEFAULT_LAYOUT_ACTIONS.filter((id) => byId.has(id)).map((actionId, key) => ({
    key,
    actionId,
  }));
}

function loadLayout(catalog: CompanionAction[]): DeckButton[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DeckButton[];
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (b) => typeof b?.key === 'number' && b.key >= 0 && b.key < STREAMDECK_XL.keys,
        );
      }
    }
  } catch {
    /* fall through to default */
  }
  return defaultLayout(catalog);
}

/**
 * /companion — sets up Bitfocus Companion + a working virtual Stream Deck XL.
 * The 8×4 deck fires cues live (no hardware needed); the export panel produces
 * the HTTP GET URLs + a config blob to wire a real deck through Companion.
 */
export function CompanionPage() {
  const bus = useRef(getCueBus());
  const eventState = useEventState();
  const catalog = useMemo(() => defaultActionCatalog(), []);
  const byActionId = useMemo(
    () => new Map(catalog.map((a) => [a.id, a])),
    [catalog],
  );

  const [buttons, setButtons] = useState<DeckButton[]>(() => loadLayout(catalog));
  const [pickerKey, setPickerKey] = useState<number | null>(null);
  const [pressedKey, setPressedKey] = useState<number | null>(null);
  const [wsStatus, setWsStatus] = useState<WsStatus>(() => bus.current.wsStatus());
  const [exportText, setExportText] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  const [buttonKey, setButtonKey] = useState<string | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  // persist layout
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(buttons));
  }, [buttons]);

  // poll relay status
  useEffect(() => {
    const tick = () => setWsStatus(bus.current.wsStatus());
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);

  const actionForKey = useCallback(
    (key: number): CompanionAction | undefined => {
      const b = buttons.find((x) => x.key === key);
      return b ? byActionId.get(b.actionId) : undefined;
    },
    [buttons, byActionId],
  );

  const [note, setNote] = useState<string | null>(null);
  const fire = useCallback(
    (action: CompanionAction, key: number) => {
      const msg = liveMessage(action, eventState);
      bus.current.send(msg);
      setNote(
        msg.type === 'RESOLVE_GRAPHIC'
          ? `“${action.label}” uses the team or pad selected on /controller, so that page has to be open.`
          : null,
      );
      setPressedKey(key);
      window.setTimeout(() => setPressedKey((k) => (k === key ? null : k)), 160);
    },
    [eventState],
  );

  const assign = useCallback((key: number, actionId: string) => {
    setButtons((prev) => {
      const next = prev.filter((b) => b.key !== key);
      next.push({ key, actionId });
      return next.sort((a, b) => a.key - b.key);
    });
    setPickerKey(null);
  }, []);

  const clearKey = useCallback((key: number) => {
    setButtons((prev) => prev.filter((b) => b.key !== key));
    setPickerKey(null);
  }, []);

  const resetLayout = useCallback(() => {
    setButtons(defaultLayout(catalog));
  }, [catalog]);

  const copy = useCallback((text: string, tag: string) => {
    void navigator.clipboard?.writeText(text);
    setCopied(tag);
    window.setTimeout(() => setCopied((c) => (c === tag ? null : c)), 1400);
  }, []);

  const buildExport = useCallback(() => {
    const text = companionExport(origin, buttons, catalog, buttonKey);
    setExportText(text);
    copy(text, 'config');
  }, [origin, buttons, catalog, buttonKey, copy]);

  const assignedButtons = useMemo(
    () =>
      [...buttons]
        .sort((a, b) => a.key - b.key)
        .map((b) => ({ button: b, action: byActionId.get(b.actionId) }))
        .filter((x): x is { button: DeckButton; action: CompanionAction } => Boolean(x.action)),
    [buttons, byActionId],
  );

  const httpBase = `${origin}/api/cue`;

  return (
    <div className="comp">
      <header className="comp__header">
        <div>
          <h1>COMPANION / STREAM DECK</h1>
          <p className="comp__sub">
            Virtual Stream Deck XL — fires cues live, no hardware needed. Export the layout to
            wire a real deck through Bitfocus Companion.
          </p>
        </div>
        <div className="comp__statusrow">
          <span className={`comp__pill comp__pill--ws-${wsStatus}`}>
            <i className="comp__dot" /> RELAY: {wsStatus.toUpperCase()}
          </span>
          <button className="comp-btn" onClick={resetLayout}>
            ↺ Reset layout
          </button>
        </div>
      </header>

      <section className="comp__deck-section">
        <div
          className="comp__deck"
          style={{ ['--cols' as string]: STREAMDECK_XL.cols }}
        >
          {Array.from({ length: STREAMDECK_XL.keys }, (_, key) => {
            const action = actionForKey(key);
            return (
              <DeckKey
                key={key}
                index={key}
                action={action}
                pressed={pressedKey === key}
                onFire={() => action && fire(action, key)}
                onAssign={() => setPickerKey(key)}
              />
            );
          })}
        </div>
        {note && <p className="comp__decknote" role="status">{note}</p>}
        <p className="comp__decknote">
          Click a key to fire it live on the overlay. Click <span className="comp__kbd">＋</span>{' '}
          to assign an action; right-click an assigned key to reassign.
        </p>
      </section>

      <section className="comp__setup">
        <CompanionKeys newKey={buttonKey} onNewKey={setButtonKey} />
        <div className="comp-card">
          <h2>HTTP Trigger Endpoint</h2>
          <p className="comp-hint">
            Hardware buttons hit this endpoint with an encoded cue. The same-origin relay is:
          </p>
          <CopyLine value={httpBase} tag="httpbase" copied={copied} onCopy={copy} />
          <p className="comp-hint">
            No browser tab to host the relay? Run the standalone cue server with{' '}
            <code>npm run cue-server</code> and point Companion at{' '}
            <code>http://&lt;host&gt;:7777/api/cue</code> instead.
          </p>
          <button className="comp-btn comp-btn--accent" onClick={buildExport}>
            {copied === 'config' ? '✓ Copied' : '⧉ Copy Companion config'}
          </button>
          <textarea
            className="comp__export"
            readOnly
            value={exportText}
            placeholder="Click “Copy Companion config” to generate the importable mapping…"
            spellCheck={false}
          />
        </div>

        <div className="comp-card">
          <h2>Per-button trigger URLs</h2>
          <p className="comp-hint">
            Paste each URL into a Companion <strong>Generic HTTP → GET request</strong> action on
            the matching key-down.
          </p>
          <div className="comp__urls">
            {assignedButtons.length === 0 && (
              <p className="comp-hint">No keys assigned yet.</p>
            )}
            {assignedButtons.map(({ button, action }) => {
              const url = cueUrl(origin, httpMessage(action), buttonKey);
              const tag = `url-${button.key}`;
              return (
                <div className="comp__urlrow" key={button.key}>
                  <div className="comp__urlmeta">
                    <span
                      className="comp__urlswatch"
                      style={{ ['--c' as string]: action.color }}
                    />
                    <span className="comp__urlkey">#{button.key}</span>
                    <span className="comp__urllabel">{action.label}</span>
                  </div>
                  <div className="comp__urlval">
                    <code>{url}</code>
                    <button className="comp-btn comp-btn--mini" onClick={() => copy(url, tag)}>
                      {copied === tag ? '✓' : 'Copy'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="comp-card comp-card--wide">
          <h2>Wiring Bitfocus Companion</h2>
          <ol className="comp__steps">
            <li>
              Install <a href="https://bitfocus.io/companion" target="_blank" rel="noreferrer">
                Bitfocus Companion
              </a>{' '}
              and add your physical <strong>Stream Deck XL</strong> as a surface (Surfaces tab).
            </li>
            <li>
              Add a <strong>Generic HTTP</strong> connection (Connections → add → “Generic: HTTP
              Requests”).
            </li>
            <li>
              For each key, create a <strong>key-down action → HTTP: GET request</strong> and paste
              the matching URL from the list above.
            </li>
            <li>
              Optionally set each button’s text and color to match the swatches above so the
              physical deck mirrors this layout.
            </li>
          </ol>
          <p className="comp-hint">
            Graphic-take buttons send <code>RESOLVE_GRAPHIC</code>, which the{' '}
            <strong>/controller</strong> resolves against live event data at trigger time — so keep
            the controller tab open for hardware buttons to land correctly. Control / output cues
            (intro, hold, launch, clear, backgrounds) act directly on the overlay.
          </p>
        </div>
      </section>

      {pickerKey !== null && (
        <ActionPicker
          catalog={catalog}
          assignedActionId={actionForKey(pickerKey)?.id}
          onPick={(actionId) => assign(pickerKey, actionId)}
          onClear={() => clearKey(pickerKey)}
          onClose={() => setPickerKey(null)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Deck key
// ---------------------------------------------------------------------------

function DeckKey({
  index,
  action,
  pressed,
  onFire,
  onAssign,
}: {
  index: number;
  action: CompanionAction | undefined;
  pressed: boolean;
  onFire: () => void;
  onAssign: () => void;
}) {
  if (!action) {
    return (
      <button
        className="comp-key comp-key--empty"
        onClick={onAssign}
        aria-label={`Assign key ${index}`}
      >
        <span className="comp-key__plus">＋</span>
        <span className="comp-key__hint">assign</span>
      </button>
    );
  }
  return (
    <button
      className={`comp-key ${pressed ? 'is-pressed' : ''}`}
      style={{ ['--key-tint' as string]: action.color }}
      onClick={onFire}
      onContextMenu={(e) => {
        e.preventDefault();
        onAssign();
      }}
      title={`Fire: ${action.label} (right-click to reassign)`}
    >
      <span className="comp-key__label">{action.label}</span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// Action picker
// ---------------------------------------------------------------------------

const GROUP_ORDER: ActionGroup[] = ['control', 'output', 'graphic'];

function ActionPicker({
  catalog,
  assignedActionId,
  onPick,
  onClear,
  onClose,
}: {
  catalog: CompanionAction[];
  assignedActionId?: string;
  onPick: (actionId: string) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const grouped = useMemo(() => {
    const out: Record<ActionGroup, CompanionAction[]> = { control: [], output: [], graphic: [] };
    for (const a of catalog) out[a.group].push(a);
    return out;
  }, [catalog]);

  return (
    <div className="comp-picker" role="dialog" aria-modal="true">
      <div className="comp-picker__backdrop" onClick={onClose} />
      <div className="comp-picker__panel">
        <header className="comp-picker__head">
          <h3>Assign action</h3>
          <div className="comp-picker__headbtns">
            {assignedActionId && (
              <button className="comp-btn comp-btn--ghost" onClick={onClear}>
                Clear key
              </button>
            )}
            <button className="comp-btn comp-btn--ghost" onClick={onClose}>
              ✕
            </button>
          </div>
        </header>
        <div className="comp-picker__body">
          {GROUP_ORDER.map((group) => (
            <div className="comp-picker__group" key={group}>
              <h4>{GROUP_LABELS[group]}</h4>
              <div className="comp-picker__grid">
                {grouped[group].map((a) => (
                  <button
                    key={a.id}
                    className={`comp-picker__item ${a.id === assignedActionId ? 'is-active' : ''}`}
                    style={{ ['--c' as string]: a.color }}
                    onClick={() => onPick(a.id)}
                  >
                    <span className="comp-picker__swatch" />
                    <span className="comp-picker__itemlabel">{a.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Copy line
// ---------------------------------------------------------------------------

function CopyLine({
  value,
  tag,
  copied,
  onCopy,
}: {
  value: string;
  tag: string;
  copied: string | null;
  onCopy: (text: string, tag: string) => void;
}) {
  return (
    <div className="comp__copyline">
      <code>{value}</code>
      <button className="comp-btn comp-btn--mini" onClick={() => onCopy(value, tag)}>
        {copied === tag ? '✓' : 'Copy'}
      </button>
    </div>
  );
}
