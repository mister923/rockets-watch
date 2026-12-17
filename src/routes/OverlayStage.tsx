import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import type { BackgroundMode, TeamData } from '../cue/cueTypes';
import { getCueBus } from '../cue/CueBus';
import { GraphicLayers } from '../graphics/GraphicLayers';
import { useLayerStack, DEFAULT_LAYER } from '../graphics/useLayerStack';
import { StageContext } from '../graphics/StageContext';
import { applyTeamCssVars } from '../utils/colorUtils';
import { getTeamById, DEFAULT_TEAM } from '../data/sampleTeams';
import '../templates'; // self-registering template imports

const DESIGN_W = 1920;
const DESIGN_H = 1080;

function colorsOf(data: unknown): { primaryColor: string; secondaryColor: string; accentColor: string } | null {
  const d = data as Record<string, unknown> | null;
  if (d && typeof d.primaryColor === 'string' && typeof d.accentColor === 'string') {
    return {
      primaryColor: d.primaryColor as string,
      secondaryColor: (d.secondaryColor as string) ?? (d.primaryColor as string),
      accentColor: d.accentColor as string,
    };
  }
  const team = d?.team as Record<string, unknown> | undefined;
  if (team && typeof team.primaryColor === 'string') {
    return {
      primaryColor: team.primaryColor as string,
      secondaryColor: (team.secondaryColor as string) ?? (team.primaryColor as string),
      accentColor: (team.accentColor as string) ?? (team.primaryColor as string),
    };
  }
  return null;
}

/**
 * The graphics host: a transparent 1920x1080 stage that renders the live layer
 * stack and cleanly transitions each layer. Multiple graphics can be on at once
 * (a cycling 'primary' slot + locked persistent bugs). Listens on the cue bus;
 * reports the live layer set back. Used by /overlay and embedded by /dev-preview.
 *
 * Event data never reaches here — only self-contained cue payloads.
 */
export function OverlayStage({
  defaultBackground = 'transparent',
  previewMode = false,
}: {
  defaultBackground?: BackgroundMode;
  previewMode?: boolean;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const [bgMode, setBgMode] = useState<BackgroundMode>(defaultBackground);
  const [guides, setGuides] = useState(false);
  const [scale, setScale] = useState(1);

  const stack = useLayerStack();
  const stackRef = useRef(stack);
  stackRef.current = stack;
  const rocketDataRef = useRef<TeamData>({ ...DEFAULT_TEAM });
  const bus = useRef(getCueBus());

  const report = () =>
    bus.current.send({
      type: 'GRAPHIC_REPORT',
      payload: {
        layers: stackRef.current.layers.map((l) => ({
          layer: l.layer,
          templateId: l.templateId,
          variant: l.variant,
          phase: l.phase as 'in' | 'hold' | 'out',
        })),
      },
    });

  // cue wiring (mounted once)
  useEffect(() => {
    const b = bus.current;
    const unsub = b.subscribe((msg) => {
      const s = stackRef.current;
      switch (msg.type) {
        case 'TAKE_GRAPHIC':
          s.take(msg.payload);
          break;
        case 'PREVIEW_GRAPHIC':
          if (previewMode) s.take(msg.payload);
          break;
        case 'UPDATE_LIVE_GRAPHIC':
          s.update(msg.payload.layer, msg.payload.data, msg.payload.options as Record<string, unknown> | undefined);
          break;
        case 'ANIMATE_OUT':
          s.animateOut(msg.payload?.layer ?? DEFAULT_LAYER);
          break;
        case 'CLEAR_OVERLAY':
          if (msg.payload?.layer) s.clearLayer(msg.payload.layer);
          else s.clearAll();
          break;
        case 'RESET_OVERLAY':
          s.clearAll();
          break;
        case 'SET_BACKGROUND_MODE':
          setBgMode(msg.payload.mode);
          break;
        case 'TOGGLE_SAFE_GUIDES':
          setGuides(msg.payload.visible);
          break;
        // ---- legacy rocket-intro commands → the primary layer ----
        case 'LOAD_TEAM':
          rocketDataRef.current = msg.payload;
          s.update(DEFAULT_LAYER, msg.payload);
          break;
        case 'PLAY_INTRO': {
          const preset = msg.payload?.teamId ? getTeamById(msg.payload.teamId) : undefined;
          s.take({ templateId: 'rocket-intro', data: preset ?? rocketDataRef.current, layer: DEFAULT_LAYER });
          break;
        }
        case 'PLAY_LAUNCH_OUT':
          s.animateOut(DEFAULT_LAYER);
          break;
        case 'RESET':
          s.clearAll();
          break;
        case 'PING':
          report();
          break;
        default:
          break; // HOLD/SET_MODEL/SET_TEXT/SET_COLORS handled in the rocket template; state-sync ignored
      }
    });
    report();
    const stopReporting = b.onConnect(report);
    return () => { unsub(); stopReporting(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // report + theme whenever the layer set changes
  useEffect(() => {
    report();
    const withColors = [...stack.layers].reverse().find((l) => colorsOf(l.data));
    const c = withColors ? colorsOf(withColors.data) : null;
    if (c && stageRef.current) applyTeamCssVars(stageRef.current, c);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stack.layers]);

  // scale the 1920x1080 stage to fit the container
  useEffect(() => {
    const viewport = viewportRef.current!;
    const update = () => {
      const rect = viewport.getBoundingClientRect();
      setScale(Math.min(rect.width / DESIGN_W, rect.height / DESIGN_H) || 1);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(viewport);
    const speed = Number(new URLSearchParams(window.location.search).get('speed'));
    if (speed > 0 && speed !== 1) gsap.globalTimeline.timeScale(speed);
    return () => observer.disconnect();
  }, []);

  return (
    <StageContext.Provider value={{ scale, designW: DESIGN_W, designH: DESIGN_H }}>
      <div className="overlay-viewport" data-bg={bgMode} ref={viewportRef}>
        <div
          className="overlay-stage"
          data-stage
          ref={stageRef}
          style={{ transform: `translate(-50%, -50%) scale(${scale})` }}
        >
          <GraphicLayers layers={stack.layers} onPhaseDone={stack.onPhaseDone} />
          {guides && (
            <div className="safe-guides" aria-hidden="true">
              <div className="safe-area safe-action" />
              <div className="safe-area safe-title" />
              <div className="safe-center-v" />
              <div className="safe-center-h" />
            </div>
          )}
        </div>
      </div>
    </StageContext.Provider>
  );
}
