import { useCallback, useEffect, useRef, useState } from 'react';
import { useEventState } from '../eventData/useEventState';
import { LowerThirdService } from '../eventData/services';
import { getCueBus } from '../cue/CueBus';
import type { LowerThirdSlot, LowerThirdsState } from '../eventData/types';
import {
  applyInterviewCommand,
  fetchInterviewCommands,
  dismissInterviewCommand,
  type InterviewCommand,
} from '../eventData/interviewVoice';
import '../styles/interview.css';

/* ------------------------------------------------------------------ */
/* /interview — name the people on camera (interview manager).        */
/* Edit up to three slots by hand or by voice (role=interview); a     */
/* single ON AIR toggle reveals/hides the lower-third. Both manual    */
/* edits and voice updates go live immediately while on air.          */
/* ------------------------------------------------------------------ */

const TEMPLATE_ID = 'lower-third-people';
const LAYER = 'lower';
const SLOTS: LowerThirdSlot[] = ['left', 'center', 'right'];
const SLOT_LABEL: Record<LowerThirdSlot, string> = { left: 'LEFT', center: 'CENTER', right: 'RIGHT' };

/** Build the self-contained cue payload from the people state. */
function buildData(lt: LowerThirdsState | undefined) {
  return { people: (lt?.people ?? []).map((p) => ({ slot: p.slot, name: p.name, title: p.title })) };
}

export function InterviewPage() {
  const state = useEventState();
  const lt = state.lowerThirds;
  const people = lt?.people ?? [];
  const onAir = lt?.onAir ?? false;
  const bus = useRef(getCueBus());

  const personFor = (slot: LowerThirdSlot) => people.find((p) => p.slot === slot);

  // --- live push: while on air, mirror people changes to the overlay --------
  // State is deep-cloned on every edit, so dedupe by serialized payload to keep
  // identical cues off the relay when an unrelated field changes.
  const lastSent = useRef<string>('');
  useEffect(() => {
    if (!onAir) {
      lastSent.current = '';
      return;
    }
    const payload = JSON.stringify(buildData(lt));
    if (payload === lastSent.current) return;
    lastSent.current = payload;
    bus.current.send({ type: 'UPDATE_LIVE_GRAPHIC', payload: { layer: LAYER, data: JSON.parse(payload) } });
  }, [lt, onAir]);

  const goOnAir = useCallback(() => {
    LowerThirdService.setOnAir(true);
    bus.current.send({
      type: 'TAKE_GRAPHIC',
      payload: { templateId: TEMPLATE_ID, layer: LAYER, data: buildData(state.lowerThirds) },
    });
  }, [state.lowerThirds]);

  const goOffAir = useCallback(() => {
    LowerThirdService.setOnAir(false);
    bus.current.send({ type: 'ANIMATE_OUT', payload: { layer: LAYER } });
  }, []);

  // --- voice feed: poll the shared queue, auto-apply confident clips --------
  const [feed, setFeed] = useState<InterviewCommand[]>([]);
  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      const cmds = await fetchInterviewCommands({ limit: 40 });
      if (!alive) return;
      setFeed(cmds);
      const pending = cmds.filter((c) => (c.decision === 'auto_commit' || c.decision === 'partial') && !c.committed);
      for (const c of pending) await applyInterviewCommand(c);
    };
    void refresh();
    const t = setInterval(() => void refresh(), 4000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  return (
    <div className="iv-page">
      <header className="iv-head">
        <div>
          <h1 className="iv-title">Interview Names</h1>
          <p className="iv-sub">Name the people on camera. Type, or speak from the field with role “Interview Manager”.</p>
        </div>
        <div className={`iv-air ${onAir ? 'is-live' : ''}`}>
          <span className="iv-air-dot" />
          <button
            type="button"
            className="iv-air-btn"
            onClick={onAir ? goOffAir : goOnAir}
            disabled={!onAir && people.length === 0}
          >
            {onAir ? 'TAKE OFF AIR' : 'GO ON AIR'}
          </button>
          <span className="iv-air-state">{onAir ? 'ON AIR' : 'off air'}</span>
        </div>
      </header>

      <section className="iv-slots">
        {SLOTS.map((slot) => {
          const p = personFor(slot);
          const hasName = !!p?.name;
          return (
            <div className={`iv-slot ${hasName ? 'has-name' : ''}`} key={slot}>
              <div className="iv-slot-head">
                <span className="iv-slot-label">{SLOT_LABEL[slot]}</span>
                {hasName && (
                  <button type="button" className="iv-clear" onClick={() => LowerThirdService.clearSlot(slot)}>
                    clear
                  </button>
                )}
              </div>
              <input
                className="iv-name"
                type="text"
                placeholder="Name"
                value={p?.name ?? ''}
                onChange={(e) => LowerThirdService.setPerson(slot, { name: e.target.value })}
              />
              <input
                className="iv-titleinput"
                type="text"
                placeholder="Title / role (optional)"
                value={p?.title ?? ''}
                disabled={!hasName}
                onChange={(e) => LowerThirdService.setPerson(slot, { title: e.target.value })}
              />
            </div>
          );
        })}
      </section>

      <div className="iv-tools">
        <button type="button" className="iv-tool" onClick={() => LowerThirdService.clearAll()} disabled={people.length === 0}>
          Clear all
        </button>
        <span className="iv-hint">
          Voice examples: “left Matt Ryan, M A T T R Y A N” · “center Bob Jones, ESRA president” · “clear right”
        </span>
      </div>

      <section className="iv-feed">
        <h2 className="iv-feed-title">Recent voice updates</h2>
        {feed.length === 0 && <p className="iv-muted">No interview voice clips yet.</p>}
        <ul className="iv-feed-list">
          {feed.map((c) => (
            <li className={`iv-feed-row decision-${c.decision}`} key={c.id}>
              <div className="iv-feed-main">
                <span className="iv-feed-summary">{c.summary || '—'}</span>
                <span className="iv-feed-transcript">“{c.transcript || '…'}”</span>
              </div>
              <div className="iv-feed-meta">
                <span className={`iv-feed-decision d-${c.decision}`}>
                  {c.committed ? 'applied' : c.decision.replace('_', ' ')}
                </span>
                {!c.committed && c.decision !== 'rejected' && (
                  <button
                    type="button"
                    className="iv-feed-apply"
                    onClick={async () => {
                      await applyInterviewCommand(c, { all: true });
                      setFeed(await fetchInterviewCommands({ limit: 40 }));
                    }}
                  >
                    apply
                  </button>
                )}
                {!c.committed && (
                  <button
                    type="button"
                    className="iv-feed-dismiss"
                    onClick={async () => {
                      await dismissInterviewCommand(c);
                      setFeed(await fetchInterviewCommands({ limit: 40 }));
                    }}
                  >
                    dismiss
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
