import { useEffect, useRef } from 'react';
import type { PerformanceMode, TeamData } from '../../cue/cueTypes';
import { getCueBus } from '../../cue/CueBus';
import { AnimationController } from '../../graphics/AnimationController';
import { BroadcastPanels } from '../../graphics/BroadcastPanels';
import { useStage } from '../../graphics/StageContext';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { GraphicBinding, TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { DEFAULT_TEAM } from '../../data/sampleTeams';
import { teamView } from '../../eventData/selectors';
import type { EventState } from '../../eventData/types';

/**
 * The original 3D rocket intro, now a registered template. It owns its own
 * WebGL canvas + the imperative AnimationController/RocketScene; the host walks
 * it via the standard phase lifecycle:
 *   in   → playIntro()   (auto-settles into HOLD, then reports phase 'in' done)
 *   out  → playLaunchOut()
 * Legacy live-tuning cues (SET_MODEL/SET_TEXT/SET_COLORS/SET_PERFORMANCE_MODE)
 * are still honoured here so /control's model + color tools keep working.
 */
function RocketIntroRender({ data, phase, onPhaseDone }: TemplateRenderProps<TeamData>) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const panelsRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<AnimationController | null>(null);
  const launchingRef = useRef(false);
  const introDoneRef = useRef(false);
  const { scale, designW, designH } = useStage();
  const teamRef = useRef<TeamData>(data);
  teamRef.current = data;

  // create controller once
  useEffect(() => {
    const canvas = canvasRef.current!;
    const panelsRoot = panelsRef.current!;
    const team = teamRef.current;
    const controller = new AnimationController(canvas, panelsRoot, {
      primaryColor: team.primaryColor,
      secondaryColor: team.secondaryColor,
      accentColor: team.accentColor,
    });
    controllerRef.current = controller;
    controller.loadTeam(team);

    const unsubState = controller.onStateChange((state) => {
      if (state === 'HOLD' && !introDoneRef.current) {
        introDoneRef.current = true;
        onPhaseDone?.('in');
      }
      if (state === 'IDLE' && launchingRef.current) {
        launchingRef.current = false;
        onPhaseDone?.('out');
      }
    });

    // legacy live-tuning cues
    const bus = getCueBus();
    const unsubBus = bus.subscribe((msg) => {
      const c = controllerRef.current;
      if (!c) return;
      switch (msg.type) {
        case 'SET_MODEL':
          void c.setModel(msg.payload);
          break;
        case 'SET_TEXT':
          c.setText(msg.payload);
          break;
        case 'SET_COLORS':
          c.setColors(msg.payload);
          break;
        case 'SET_PERFORMANCE_MODE':
          c.setPerformanceMode(msg.payload.mode as PerformanceMode);
          break;
        default:
          break;
      }
    });

    // start the show
    controller.playIntro();

    return () => {
      unsubBus();
      unsubState();
      controller.dispose();
      controllerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // react to phase → out
  useEffect(() => {
    if (phase === 'out' && controllerRef.current && !launchingRef.current) {
      launchingRef.current = true;
      controllerRef.current.playLaunchOut();
    }
  }, [phase]);

  // data updates (UPDATE_LIVE_GRAPHIC): refresh text/colours without replaying
  useEffect(() => {
    const c = controllerRef.current;
    if (!c || !introDoneRef.current) return;
    c.setText(data);
    c.setColors({
      primaryColor: data.primaryColor,
      secondaryColor: data.secondaryColor,
      accentColor: data.accentColor,
    });
  }, [data]);

  // keep the canvas DPR-crisp as the stage scales
  useEffect(() => {
    controllerRef.current?.resize(designW, designH, (window.devicePixelRatio || 1) * scale);
  }, [scale, designW, designH]);

  return (
    <>
      <canvas className="overlay-canvas" ref={canvasRef} width={designW} height={designH} />
      <div className="panels-root" ref={panelsRef}>
        <BroadcastPanels team={data} />
      </div>
    </>
  );
}

function resolve(binding: GraphicBinding, state: EventState): TeamData | null {
  const view = teamView(state, binding.teamId, binding.rocketId);
  if (!view) return null;
  const { team, rocket } = view;
  return {
    id: team.id,
    teamName: team.teamName,
    schoolName: team.universityName,
    rocketName: rocket?.rocketName ?? '',
    targetAltitude: rocket?.expectedAltitude ?? 'TBD',
    altitudeLabel: 'TARGET ALTITUDE',
    division: team.division ?? '',
    motorClass: rocket?.motorClass ? `${rocket.motorClass}-CLASS` : '',
    launchWindow: 'ON THE PAD',
    primaryColor: team.primaryColor,
    secondaryColor: team.secondaryColor,
    accentColor: team.accentColor,
    modelUrl: rocket?.modelUrl ?? '',
    ...(binding.overrides as Partial<TeamData>),
  };
}

export const RocketIntroTemplate = registerTemplate<TeamData>({
  id: 'rocket-intro',
  displayName: 'Rocket Intro (3D)',
  category: 'hero',
  description: 'The signature 3D rocket whip-in with team/stat panels and a flame launch-out.',
  variants: [{ id: 'default', displayName: 'Hero' }],
  defaultVariant: 'default',
  requiredData: ['team', 'rocket'],
  defaultDurations: { in: 4.2, hold: 'infinite', out: 2.3 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '🚀',
  sampleData: () => ({ ...DEFAULT_TEAM }),
  resolve,
  Render: RocketIntroRender,
});
