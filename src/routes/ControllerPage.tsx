import { useEffect, useMemo, useRef, useState } from 'react';
import { getCueBus, type WsStatus } from '../cue/CueBus';
import { OVERLAY_LAYERS } from '../cue/cueTypes';
import type { CueMessage, GraphicCue, GraphicOptions, LayoutMode, SpatialTransform } from '../cue/cueTypes';
import {
  CATEGORY_LABELS,
  getAllTemplates,
  getTemplate,
  getTemplatesByCategory,
} from '../graphics/registry/graphicRegistry';
import { DEFAULT_SPATIAL, type GraphicBinding, type GraphicTemplate } from '../graphics/registry/graphicTypes';
import { bindingNeeds, buildCue, missingData } from '../graphics/binding';
import { PreviewStage, type PreviewBackground } from '../graphics/PreviewStage';
import { LayerStage } from '../graphics/LayerStage';
import { useLayerStack } from '../graphics/useLayerStack';
import { useEventState } from '../eventData/useEventState';
import { divisions, rocketForTeam } from '../eventData/selectors';
import { statusText } from '../lib/display';
import { TeamSelect } from '../components/TeamSelect';
import { LowerThirdService } from '../eventData/services';
import {
  applyInterviewCommand,
  fetchInterviewCommands,
  type InterviewCommand,
} from '../eventData/interviewVoice';
import type { EventState, LowerThirdSlot } from '../eventData/types';
import '../templates';
import '../styles/controller.css';

const SPATIAL_KEYS: Array<[keyof SpatialTransform, string, number, number, number]> = [
  ['perspective', 'Perspective', 600, 3000, 50],
  ['rotateX', 'Tilt X°', -45, 45, 1],
  ['rotateY', 'Rotate Y°', -45, 45, 1],
  ['scale', 'Scale', 0.4, 1.4, 0.02],
  ['gridIntensity', 'Grid', 0, 1, 0.05],
  ['opacity', 'Opacity', 0.2, 1, 0.05],
  ['shadow', 'Shadow', 0, 1, 0.05],
];

const LAYER_OPTIONS = OVERLAY_LAYERS;

/** Sensible default compositing layer for a template so locking "just works". */
function suggestLayer(t?: GraphicTemplate): string {
  if (!t) return 'primary';
  if (t.id === 'time-bug') return 'clock';
  if (t.id.startsWith('weather')) return 'weather';
  if (t.category === 'bug') return 'bug';
  if (t.category === 'lower-third') return 'lower';
  if (t.category === 'stats' || t.category === 'profile') return 'side';
  if (t.category === 'status') return 'alert';
  return 'primary';
}

interface LiveLayerReport {
  layer: string;
  templateId: string;
  variant?: string;
  phase: 'in' | 'hold' | 'out';
}

/**
 * /controller — the broadcast graphics operator's tool. Browse templates, bind
 * live event data, preview, and cue to the overlay. Graphics compose on
 * independent LAYERS, so persistent bugs (clock/weather/lower-third) stay locked
 * on screen while the 'primary' slot cycles. Also the RESOLVE_GRAPHIC resolver
 * for hardware Stream Deck triggers.
 */
export function ControllerPage() {
  const state = useEventState();
  const stateRef = useRef<EventState>(state);
  stateRef.current = state;

  const templates = useMemo(() => getAllTemplates(), []);
  const grouped = useMemo(() => getTemplatesByCategory(), []);

  const bus = useRef(getCueBus());
  const program = useLayerStack(); // local mirror of the on-air layer stack
  const programRef = useRef(program);
  programRef.current = program;

  const [selectedId, setSelectedId] = useState(templates[0]?.id ?? 'rocket-intro');
  const tpl = getTemplate(selectedId) ?? templates[0];

  const [variant, setVariant] = useState(tpl?.defaultVariant ?? 'default');
  const [position, setPosition] = useState<LayoutMode | undefined>(tpl?.defaultLayout);
  const [layer, setLayer] = useState('primary');
  const [binding, setBinding] = useState<GraphicBinding>({});
  const [spatial, setSpatial] = useState<SpatialTransform>(DEFAULT_SPATIAL);
  const [previewBg, setPreviewBg] = useState<PreviewBackground>('broadcast');
  const [replayKey, setReplayKey] = useState(0);

  const [bgMode, setBgMode] = useState('transparent');
  const [perf, setPerf] = useState(false);
  const [guides, setGuides] = useState(false);
  const [autoUpdate, setAutoUpdate] = useState(false);
  const [autoYield, setAutoYield] = useState(true);

  const [liveLayers, setLiveLayers] = useState<LiveLayerReport[]>([]);
  const [ws, setWs] = useState<WsStatus>('connecting');
  const [lastCue, setLastCue] = useState('—');
  const [notice, setNotice] = useState<string | null>(null);

  // reset variant/position/layer when the selected template changes
  useEffect(() => {
    if (!tpl) return;
    setVariant(tpl.defaultVariant);
    setPosition(tpl.defaultLayout);
    setLayer(suggestLayer(tpl));
    setReplayKey((k) => k + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  const needs = tpl ? bindingNeeds(tpl) : { award: false, team: false, pad: false, flight: false, division: false, metric: false };

  const options: GraphicOptions = useMemo(() => {
    const o: GraphicOptions = {};
    if (position) o.layout = position;
    if (tpl?.supportsSpatial) o.spatial = spatial;
    return o;
  }, [position, spatial, tpl]);

  const previewData = useMemo(
    () => buildCue(selectedId, variant, binding, options, state).data,
    [selectedId, variant, binding, options, state],
  );

  // why this graphic can't go on air yet (its preview is showing sample content)
  const missing = useMemo(() => missingData(selectedId, binding, state), [selectedId, binding, state]);
  const bindingRef = useRef(binding);
  bindingRef.current = binding;

  // Everything the overlay has up. After a reload this page has no PROGRAM
  // picture, but the overlay's own report still says what is on air.
  const onAir = useMemo(() => {
    const mine = program.layers.map((l) => ({ layer: l.layer, templateId: l.templateId, phase: l.phase as string }));
    return [...mine, ...liveLayers.filter((r) => !mine.some((l) => l.layer === r.layer))];
  }, [program.layers, liveLayers]);

  const send = (msg: CueMessage) => {
    bus.current.send(msg);
    setLastCue(msg.type);
  };

  const take = () => {
    if (missing) return;
    setNotice(null);
    const cue: GraphicCue = { ...buildCue(selectedId, variant, binding, options, stateRef.current), layer, noAutoYield: !autoYield };
    send({ type: 'TAKE_GRAPHIC', payload: cue });
    programRef.current.take(cue);
  };
  const updateLive = () => {
    if (missingData(selectedId, binding, stateRef.current)) return;
    const cue = buildCue(selectedId, variant, binding, options, stateRef.current);
    send({ type: 'UPDATE_LIVE_GRAPHIC', payload: { data: cue.data, options, layer } });
    programRef.current.update(layer, cue.data, options as Record<string, unknown>);
  };
  const animateOut = (l: string) => {
    send({ type: 'ANIMATE_OUT', payload: { layer: l } });
    programRef.current.animateOut(l);
  };
  const clearLayer = (l: string) => {
    send({ type: 'CLEAR_OVERLAY', payload: { layer: l } });
    programRef.current.clearLayer(l);
  };
  const clearAll = () => {
    send({ type: 'CLEAR_OVERLAY' });
    programRef.current.clearAll();
  };

  // ---- People lower-third (interview names) -------------------------------
  // Driven entirely through THIS controller's take/update path so the PROGRAM
  // mirror stays the single source of truth (no separate /interview app racing
  // the cue bus). Voice clips for the "interview" role mutate lowerThirds; while
  // the graphic is on air we re-cue it through the same path so it stays live.
  const [voiceFeed, setVoiceFeed] = useState<InterviewCommand[]>([]);
  const namesLive = program.layers.find((l) => l.templateId === 'lower-third-people' && l.phase !== 'out');

  const toggleNames = () => {
    if (namesLive) {
      animateOut(namesLive.layer);
      return;
    }
    const cue: GraphicCue = {
      ...buildCue('lower-third-people', 'standard', {}, {}, stateRef.current),
      layer: 'lower',
      noAutoYield: !autoYield,
    };
    send({ type: 'TAKE_GRAPHIC', payload: cue });
    programRef.current.take(cue);
  };

  // Poll the shared voice queue, auto-applying confident interview clips.
  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      const cmds = await fetchInterviewCommands({ limit: 30 });
      if (!alive) return;
      setVoiceFeed(cmds);
      for (const c of cmds.filter((c) => (c.decision === 'auto_commit' || c.decision === 'partial') && !c.committed)) {
        await applyInterviewCommand(c);
      }
    };
    void refresh();
    const t = setInterval(() => void refresh(), 2000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  // While the names graphic is on air, re-cue it whenever the names change
  // (manual edit or voice) — through the controller's own update path.
  const ltKey = JSON.stringify(state.lowerThirds?.people ?? []);
  useEffect(() => {
    const live = programRef.current.layers.find((l) => l.templateId === 'lower-third-people' && l.phase !== 'out');
    if (!live) return;
    const cue = buildCue('lower-third-people', live.variant, {}, {}, stateRef.current);
    send({ type: 'UPDATE_LIVE_GRAPHIC', payload: { data: cue.data, layer: live.layer } });
    programRef.current.update(live.layer, cue.data);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ltKey]);

  // telemetry + WS + RESOLVE_GRAPHIC resolver
  useEffect(() => {
    const b = bus.current;
    const unsub = b.subscribe((msg) => {
      if (msg.type === 'GRAPHIC_REPORT') {
        setLiveLayers(msg.payload.layers);
      } else if (msg.type === 'RESOLVE_GRAPHIC') {
        const p = msg.payload;
        // A deck button carries no team of its own, so it uses the one selected here.
        let bound = (p.binding ?? {}) as GraphicBinding;
        if (missingData(p.templateId, bound, stateRef.current)) bound = { ...bindingRef.current, ...bound };
        const why = missingData(p.templateId, bound, stateRef.current);
        if (why) {
          setNotice(`Deck button “${getTemplate(p.templateId)?.displayName ?? p.templateId}” was not taken. ${why}`);
          return;
        }
        setNotice(null);
        const cue: GraphicCue = {
          ...buildCue(p.templateId, p.variant, bound, p.options ?? {}, stateRef.current),
          layer: p.layer ?? suggestLayer(getTemplate(p.templateId)),
          noAutoYield: p.noAutoYield,
        };
        if (p.mode === 'preview') {
          b.send({ type: 'PREVIEW_GRAPHIC', payload: cue });
        } else if (p.mode === 'update') {
          b.send({ type: 'UPDATE_LIVE_GRAPHIC', payload: { data: cue.data, options: cue.options, layer: cue.layer } });
          programRef.current.update(cue.layer, cue.data, cue.options as Record<string, unknown>);
        } else {
          b.send({ type: 'TAKE_GRAPHIC', payload: cue });
          programRef.current.take(cue);
        }
      }
    });
    // Ask the overlay what is on air: now for this browser, and whenever the relay connects for OBS.
    b.send({ type: 'PING' });
    const stopAsking = b.onConnect(() => b.send({ type: 'PING' }));

    // announce the template catalog so the Companion module can populate its
    // dropdowns over /api/catalog (re-announced so a late-joining relay catches it)
    const announce = () =>
      b.send({
        type: 'CATALOG_ANNOUNCE',
        payload: {
          catalog: getAllTemplates().map((t) => ({
            id: t.id,
            displayName: t.displayName,
            category: t.category,
            thumbnail: t.thumbnail,
            variants: t.variants.map((v) => ({ id: v.id, displayName: v.displayName })),
            defaultVariant: t.defaultVariant,
            layer: suggestLayer(t),
            needs: bindingNeeds(t),
          })),
        },
      });
    announce(); // for same-browser (BroadcastChannel) peers immediately
    // ...and again once the relay WebSocket has had time to open (the bus drops
    // WS sends before OPEN), then periodically so a restarted relay re-catches it.
    const announceSoon = setTimeout(announce, 900);
    const announceTimer = setInterval(announce, 15000);

    const t = setInterval(() => setWs(b.wsStatus()), 1000);
    return () => {
      unsub();
      stopAsking();
      clearInterval(t);
      clearTimeout(announceSoon);
      clearInterval(announceTimer);
    };
  }, []);

  useEffect(() => {
    if (autoUpdate && programRef.current.layers.some((l) => l.layer === layer)) updateLive();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const setBind = (patch: Partial<GraphicBinding>) => setBinding((b) => ({ ...b, ...patch }));
  const bump = () => setReplayKey((k) => k + 1);

  return (
    <div className="ctl">
      <header className="ctl__top">
        <h1>ROCKET BROADCAST · CONTROLLER</h1>
        <div className="ctl__status">
          <span className={`pill ${liveLayers.length ? 'phase-hold' : 'phase-empty'}`}>
            ON AIR: {liveLayers.length ? liveLayers.map((l) => l.layer).join(' + ') : 'CLEAR'}
          </span>
          <span className="pill">LAST: {lastCue}</span>
          <span className={`pill ws-${ws}`}>WS: {ws.toUpperCase()}</span>
        </div>
      </header>

      <div className="ctl__body">
        {/* LEFT — template browser */}
        <aside className="ctl__rail">
          {(Object.keys(grouped) as Array<keyof typeof grouped>).map((cat) => (
            <div key={cat} className="ctl__group">
              <div className="ctl__group-h">{CATEGORY_LABELS[cat]}</div>
              {grouped[cat].map((t) => (
                <button
                  key={t.id}
                  className={`ctl__tpl ${t.id === selectedId ? 'is-active' : ''}`}
                  onClick={() => setSelectedId(t.id)}
                >
                  <span className="ctl__tpl-ico">{t.thumbnail ?? '▣'}</span>
                  <span className="ctl__tpl-name">{t.displayName}</span>
                </button>
              ))}
            </div>
          ))}
        </aside>

        {/* MIDDLE — binding + options */}
        <section className="ctl__mid">
          <h2>{tpl?.displayName}</h2>
          <p className="ctl__desc">{tpl?.description}</p>

          <label className="ctl__field">
            Layer <span className="ctl__field-note">independent slot — lock graphics on their own layer to keep multiple on screen</span>
            <select value={layer} onChange={(e) => setLayer(e.target.value)}>
              {Array.from(new Set([layer, ...LAYER_OPTIONS])).map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
          </label>

          {tpl && tpl.variants.length > 1 && (
            <label className="ctl__field">
              Variant
              <select value={variant} onChange={(e) => { setVariant(e.target.value); bump(); }}>
                {tpl.variants.map((v) => (
                  <option key={v.id} value={v.id}>{v.displayName}</option>
                ))}
              </select>
            </label>
          )}

          {tpl?.layoutModes && tpl.layoutModes.length > 0 && (
            <label className="ctl__field">
              Position
              <select value={position} onChange={(e) => { setPosition(e.target.value as LayoutMode); bump(); }}>
                {tpl.layoutModes.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            </label>
          )}

          <div className="ctl__bind">
            <div className="ctl__bind-h">DATA BINDING</div>
            {needs.award && (
              <label className="ctl__field">
                Award
                <select value={binding.awardId ?? ''} onChange={(e) => { setBind({ awardId: e.target.value || undefined }); bump(); }}>
                  <option value="">{state.awards?.length ? '— first award —' : '— no awards yet —'}</option>
                  {[...(state.awards ?? [])].sort((a, b) => a.order - b.order).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}{a.place ? ` · place ${a.place}` : ''} · {state.teams.find((t) => t.id === a.winnerTeamId)?.teamName ?? 'no winner yet'}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {needs.team && (
              <label className="ctl__field">
                Team
                <TeamSelect
                  teams={state.teams}
                  value={binding.teamId}
                  placeholder="— select team —"
                  onChange={(teamId) => {
                    setBind({
                      teamId,
                      rocketId: rocketForTeam(state, teamId)?.id,
                      padId: state.pads.find((p) => teamId && p.currentTeamId === teamId)?.id,
                      flightId: state.flights.filter((f) => f.teamId === teamId).pop()?.id,
                    });
                    bump();
                  }}
                />
              </label>
            )}
            {needs.pad && (
              <label className="ctl__field">
                Pad
                <select value={binding.padId ?? ''} onChange={(e) => {
                  const pad = state.pads.find((p) => p.id === e.target.value);
                  setBind({ padId: pad?.id, ...(pad?.currentTeamId ? { teamId: pad.currentTeamId, rocketId: pad.currentRocketId } : {}) });
                  bump();
                }}>
                  <option value="">— select pad —</option>
                  {state.pads.map((p) => (
                    <option key={p.id} value={p.id}>{p.label} · {statusText(p.status)}{p.currentTeamId ? ` · ${state.teams.find((t) => t.id === p.currentTeamId)?.teamName ?? ''}` : ''}</option>
                  ))}
                </select>
              </label>
            )}
            {needs.flight && (
              <label className="ctl__field">
                Flight / Result
                <select value={binding.flightId ?? ''} onChange={(e) => {
                  const flight = state.flights.find((f) => f.id === e.target.value);
                  setBind({ flightId: flight?.id, ...(flight ? { teamId: flight.teamId, rocketId: flight.rocketId } : {}) });
                  bump();
                }}>
                  <option value="">— all / auto —</option>
                  {state.flights.map((f) => {
                    const team = state.teams.find((t) => t.id === f.teamId);
                    return <option key={f.id} value={f.id}>{team?.teamName ?? f.id} · {statusText(f.status)}</option>;
                  })}
                </select>
              </label>
            )}
            {needs.division && (
              <label className="ctl__field">
                Division
                <select value={binding.division ?? ''} onChange={(e) => { setBind({ division: e.target.value || undefined }); bump(); }}>
                  <option value="">— all divisions —</option>
                  {divisions(state).map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </label>
            )}
            {needs.metric && (
              <label className="ctl__field">
                Rank by
                <select value={binding.metric ?? 'actual'} onChange={(e) => { setBind({ metric: e.target.value as GraphicBinding['metric'] }); bump(); }}>
                  <option value="actual">Achieved altitude</option>
                  <option value="expected">Target altitude</option>
                  <option value="score">Score</option>
                </select>
              </label>
            )}
            {selectedId === 'lower-third-people' ? (
              <div className="ctl__names">
                <div className="ctl__names-air">
                  <button
                    type="button"
                    className={`ctl__names-toggle ${namesLive ? 'is-live' : ''}`}
                    onClick={toggleNames}
                  >
                    {namesLive ? '■ TAKE NAMES OFF AIR' : '● TAKE NAMES ON AIR'}
                  </button>
                  <span className="ctl__names-state">
                    {namesLive ? 'on air — edits & voice update live' : 'off air'}
                  </span>
                </div>
                {(['left', 'center', 'right'] as LowerThirdSlot[]).map((slot) => {
                  const p = state.lowerThirds?.people.find((x) => x.slot === slot);
                  const hasName = !!p?.name;
                  return (
                    <div key={slot} className="ctl__names-slot">
                      <span className="ctl__names-label">{slot}</span>
                      <input
                        className="ctl__names-name"
                        type="text"
                        placeholder="Name"
                        value={p?.name ?? ''}
                        onChange={(e) => LowerThirdService.setPerson(slot, { name: e.target.value })}
                      />
                      <input
                        className="ctl__names-title"
                        type="text"
                        placeholder="Title (optional)"
                        value={p?.title ?? ''}
                        disabled={!hasName}
                        onChange={(e) => LowerThirdService.setPerson(slot, { title: e.target.value })}
                      />
                      <button
                        type="button"
                        className="ctl__mini"
                        disabled={!hasName}
                        onClick={() => LowerThirdService.clearSlot(slot)}
                        title="Clear this slot"
                      >
                        ✕
                      </button>
                    </div>
                  );
                })}
                <div className="ctl__names-feed">
                  <div className="ctl__bind-h">
                    VOICE · INTERVIEW
                    {(state.lowerThirds?.people.length ?? 0) > 0 && (
                      <button className="ctl__clear-all" onClick={() => LowerThirdService.clearAll()}>CLEAR</button>
                    )}
                  </div>
                  {voiceFeed.length === 0 && <p className="ctl__hint">No interview voice clips yet. Field role “Interview Manager”.</p>}
                  {voiceFeed.slice(0, 6).map((c) => (
                    <div key={c.id} className={`ctl__names-clip d-${c.decision}`}>
                      <span className="ctl__names-clip-sum">{c.summary || '—'}</span>
                      <em className="ctl__names-clip-tx">“{c.transcript || '…'}”</em>
                      {!c.committed && c.decision !== 'rejected' && (
                        <button
                          className="ctl__mini"
                          onClick={async () => {
                            await applyInterviewCommand(c, { all: true });
                            setVoiceFeed(await fetchInterviewCommands({ limit: 30 }));
                          }}
                        >
                          apply
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              !needs.award && !needs.team && !needs.pad && !needs.flight && !needs.division && (
                <p className="ctl__hint">This template uses event-wide / live data — no record selection needed.</p>
              )
            )}
          </div>

          {tpl?.supportsSpatial && (
            <div className="ctl__spatial">
              <div className="ctl__bind-h">SPATIAL / DRONE OVERLAY</div>
              {SPATIAL_KEYS.map(([key, label, min, max, step]) => (
                <label key={key} className="ctl__slider">
                  <span>{label}</span>
                  <input type="range" min={min} max={max} step={step} value={spatial[key] as number} onChange={(e) => setSpatial((s) => ({ ...s, [key]: Number(e.target.value) }))} />
                  <em>{(spatial[key] as number).toFixed(key === 'perspective' ? 0 : 2)}</em>
                </label>
              ))}
            </div>
          )}

          {/* ON AIR LAYERS — what's locked on screen now */}
          <div className="ctl__bind ctl__layers">
            <div className="ctl__bind-h">ON AIR LAYERS {onAir.length > 0 && <button className="ctl__clear-all" onClick={clearAll}>CLEAR ALL</button>}</div>
            {onAir.length === 0 && <p className="ctl__hint">Overlay is clear.</p>}
            {onAir.map((l) => {
              const t = getTemplate(l.templateId);
              return (
                <div key={l.layer} className="ctl__layer-row">
                  <span className={`ctl__layer-badge phase-${l.phase}`}>{l.layer}</span>
                  <span className="ctl__layer-name">{t?.displayName ?? l.templateId}</span>
                  <button className="ctl__mini" onClick={() => animateOut(l.layer)}>OUT</button>
                  <button className="ctl__mini" onClick={() => clearLayer(l.layer)}>✕</button>
                </div>
              );
            })}
          </div>
        </section>

        {/* RIGHT — preview / program switcher + cue */}
        <section className="ctl__right">
          <div className="ctl__pane ctl__pane--pvw">
            <div className="ctl__pane-h">
              <span className="ctl__dot ctl__dot--pvw" />
              PREVIEW <em>preflight → layer “{layer}”</em>
            </div>
            <div className="ctl__preview">
              <PreviewStage templateId={selectedId} variant={variant} data={previewData} options={options} background={previewBg} replayKey={replayKey} />
            </div>
            <div className="ctl__preview-bar">
              <button onClick={bump}>↻ Test / Replay</button>
              <select value={previewBg} onChange={(e) => setPreviewBg(e.target.value as PreviewBackground)}>
                <option value="broadcast">field</option>
                <option value="dark">dark</option>
                <option value="checker">checker</option>
                <option value="bars">bars</option>
                <option value="chroma-green">chroma</option>
              </select>
            </div>
          </div>

          {missing && <p className="ctl__sample">Preview shows sample content. {missing}</p>}
          <button className="cue cue-take" onClick={take} disabled={!!missing}>▼ TAKE TO AIR ▼</button>
          {notice && <p className="ctl__sample" role="status">{notice}</p>}

          <div className="ctl__pane ctl__pane--pgm">
            <div className="ctl__pane-h">
              <span className={`ctl__dot ctl__dot--pgm ${onAir.length ? 'is-live' : ''}`} />
              PROGRAM · ON AIR <em>{onAir.length ? `${onAir.length} layer${onAir.length === 1 ? '' : 's'}` : 'OFF AIR'}</em>
            </div>
            <div className="ctl__preview ctl__preview--pgm">
              {program.layers.length ? (
                <LayerStage layers={program.layers} onPhaseDone={program.onPhaseDone} background="broadcast" />
              ) : (
                <div className="ctl__offair">{onAir.length ? 'ON AIR · TAKEN BEFORE THIS PAGE OPENED' : 'OFF AIR'}</div>
              )}
            </div>
          </div>

          <div className="ctl__cues">
            <button className="cue cue-update" onClick={updateLive}>⟳ UPDATE LIVE</button>
            <button className="cue cue-clear" onClick={clearAll}>✕ CLEAR ALL</button>
          </div>

          {/* Discrete OUT per live graphic — wipe any single layer without
              touching the others. Layers compose independently, so the operator
              cues each graphic off air on its own. */}
          <div className="ctl__outs">
            <div className="ctl__outs-h">OUT · LIVE GRAPHICS</div>
            {onAir.length === 0 ? (
              <p className="ctl__hint">Nothing on air.</p>
            ) : (
              <div className="ctl__outs-grid">
                {onAir.map((l) => {
                  const t = getTemplate(l.templateId);
                  return (
                    <button
                      key={l.layer}
                      className={`cue cue-out phase-${l.phase}`}
                      disabled={l.phase === 'out'}
                      onClick={() => animateOut(l.layer)}
                      title={`Animate out “${l.layer}” — ${t?.displayName ?? l.templateId}`}
                    >
                      <span className="cue-out__layer">▲ {l.layer}</span>
                      <span className="cue-out__name">{l.phase === 'out' ? 'going out…' : (t?.displayName ?? l.templateId)}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="ctl__out">
            <label className="ctl__field">
              Overlay background
              <select value={bgMode} onChange={(e) => { setBgMode(e.target.value); send({ type: 'SET_BACKGROUND_MODE', payload: { mode: e.target.value as never } }); }}>
                {['transparent', 'chroma-green', 'chroma-magenta', 'dev-dark', 'dev-gradient'].map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </label>
            <label className="ctl__check">
              <input type="checkbox" checked={perf} onChange={(e) => { setPerf(e.target.checked); send({ type: 'SET_PERFORMANCE_MODE', payload: { mode: e.target.checked ? 'performance' : 'quality' } }); }} />
              Performance mode
            </label>
            <label className="ctl__check">
              <input type="checkbox" checked={guides} onChange={(e) => { setGuides(e.target.checked); send({ type: 'TOGGLE_SAFE_GUIDES', payload: { visible: e.target.checked } }); }} />
              Safe-area guides
            </label>
            <label className="ctl__check">
              <input type="checkbox" checked={autoUpdate} onChange={(e) => setAutoUpdate(e.target.checked)} />
              Auto-update live graphic when data changes
            </label>
            <label className="ctl__check">
              <input type="checkbox" checked={autoYield} onChange={(e) => setAutoYield(e.target.checked)} />
              Auto-wipe overlapping bugs on take
            </label>
          </div>
        </section>
      </div>

      {/* BOTTOM — live event state strip */}
      <footer className="ctl__state">
        <div className="ctl__state-block">
          <span className="ctl__state-h">PADS</span>
          {state.pads.filter((p) => p.currentTeamId).map((p) => {
            const team = state.teams.find((t) => t.id === p.currentTeamId);
            return (
              <span key={p.id} className={`ctl__pad pad-${p.status}`}>
                {p.label} · {p.status}{team ? ` · ${team.teamName}` : ''}
              </span>
            );
          })}
          <span className="ctl__pad">{state.pads.filter((p) => !p.currentTeamId).length} of {state.pads.length} open</span>
        </div>
        <div className="ctl__state-block">
          <span className="ctl__state-h">QUEUE</span>
          {state.assignments
            .filter((a) => ['waiting', 'queued', 'on_deck'].includes(a.status))
            .sort((a, b) => (a.queuePosition ?? 99) - (b.queuePosition ?? 99))
            .slice(0, 6)
            .map((a) => {
              const team = state.teams.find((t) => t.id === a.teamId);
              return <span key={a.id} className="ctl__q">{a.queuePosition ?? '·'} {team?.teamName ?? '—'}</span>;
            })}
        </div>
        <div className="ctl__state-block">
          <span className="ctl__state-h">RANGE</span>
          <span className={`ctl__range range-${state.range.status}`}>{state.range.status.replace(/_/g, ' ').toUpperCase()}</span>
        </div>
      </footer>
    </div>
  );
}
