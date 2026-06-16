import { useRef } from 'react';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { GraphicBinding, TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import { EASE, impactFlash } from '../../graphics/animation/animationPrimitives';
import { DiagonalWipe } from '../../graphics/primitives';
import { applyTeamVars } from '../../graphics/format';
import { padView, teamView } from '../../eventData/selectors';
import type { EventState } from '../../eventData/types';
import './replayStinger.css';

export interface ReplayStingerData {
  teamName?: string;
  rocketName?: string;
  padLabel?: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
}

function ReplayStingerRender({ data, phase, onPhaseDone }: TemplateRenderProps<ReplayStingerData>) {
  const root = useRef<HTMLDivElement>(null);

  const meta = [data.teamName, data.rocketName, data.padLabel ? `PAD ${data.padLabel}` : undefined]
    .filter(Boolean)
    .join('   ·   ');

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        // diagonal wipe rips across the frame
        tl.fromTo(
          q('.rstg__wipe'),
          { xPercent: -130, opacity: 1 },
          { xPercent: 130, duration: 0.34, ease: EASE.slam },
          0,
        );
        // backing slab snaps in behind
        tl.fromTo(
          q('.rstg__slab'),
          { clipPath: 'inset(0 0 100% 0)', opacity: 1 },
          { clipPath: 'inset(0 0 0% 0)', duration: 0.22, ease: EASE.slam },
          0.1,
        );
        // white impact flash
        impactFlash(tl, q('.rstg__flash'), { at: 0.14, peak: 0.8 });
        // REC dot + REPLAY wordmark slam in
        tl.fromTo(
          q('.rstg__word'),
          { yPercent: 120, opacity: 0, skewX: -14, scaleY: 1.35, filter: 'blur(12px)' },
          { yPercent: 0, opacity: 1, skewX: 0, scaleY: 1, filter: 'blur(0px)', duration: 0.36, ease: EASE.slam },
          0.16,
        );
        tl.fromTo(
          q('.rstg__rec'),
          { scale: 0, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.28, ease: EASE.punch },
          0.24,
        );
        // metadata line sweeps in
        tl.fromTo(
          q('.rstg__meta'),
          { xPercent: 40, opacity: 0 },
          { xPercent: 0, opacity: 1, duration: 0.26, ease: EASE.power },
          0.3,
        );
        tl.fromTo(q('.rstg__bar'), { scaleX: 0 }, { scaleX: 1, duration: 0.3, ease: EASE.out, transformOrigin: 'left' }, 0.28);
      },
      hold: ({ tl, q }) => {
        // blinking REC dot keeps the live-replay energy
        tl.repeat(-1).yoyo(true);
        tl.to(q('.rstg__rec-dot'), { opacity: 0.25, scale: 0.82, duration: 0.5, ease: 'sine.inOut' }, 0);
      },
      outro: ({ tl, q }) => {
        // second wipe carries it off
        tl.fromTo(
          q('.rstg__wipe'),
          { xPercent: -130, opacity: 1 },
          { xPercent: 130, duration: 0.3, ease: EASE.powerIn },
          0,
        );
        tl.to(q('.rstg__word, .rstg__rec, .rstg__meta'), { yPercent: -90, opacity: 0, duration: 0.22, ease: EASE.powerIn, stagger: 0.03 }, 0.04);
        tl.to(q('.rstg__slab'), { clipPath: 'inset(100% 0 0 0)', duration: 0.22, ease: EASE.powerIn }, 0.08);
      },
    },
    onPhaseDone,
  );

  return (
    <div
      ref={root}
      className="rstg"
      style={applyTeamVars(data.primaryColor, data.secondaryColor, data.accentColor)}
    >
      <span className="rstg__flash" aria-hidden />
      <DiagonalWipe className="rstg__wipe" />
      <div className="rstg__slab">
        <div className="rstg__center">
          <div className="rstg__headline">
            <span className="rstg__rec" aria-hidden>
              <span className="rstg__rec-dot" />
              REC
            </span>
            <h1 className="rstg__word">REPLAY</h1>
          </div>
          <span className="rstg__bar" aria-hidden />
          {meta && <div className="rstg__meta">{meta}</div>}
        </div>
      </div>
    </div>
  );
}

function resolve(binding: GraphicBinding, state: EventState): ReplayStingerData | null {
  const view = teamView(state, binding.teamId, binding.rocketId);
  const pv = binding.padId ? padView(state, binding.padId) : null;
  const padLabel = pv?.pad.label;
  // need at least one identifying field to be worth showing
  if (!view && !padLabel) return null;
  return {
    teamName: view?.team.teamName ?? pv?.team?.teamName,
    rocketName: view?.rocket?.rocketName ?? pv?.rocket?.rocketName,
    padLabel,
    primaryColor: view?.team.primaryColor ?? pv?.team?.primaryColor ?? '#ff2a00',
    secondaryColor: view?.team.secondaryColor ?? pv?.team?.secondaryColor ?? '#ffd166',
    accentColor: view?.team.accentColor ?? pv?.team?.accentColor ?? '#00e5ff',
    ...(binding.overrides as Partial<ReplayStingerData>),
  };
}

export const ReplayStingerTemplate = registerTemplate<ReplayStingerData>({
  id: 'replay-stinger',
  displayName: 'Replay Stinger',
  category: 'stinger',
  description: 'Fast diagonal-wipe REPLAY transition with team · rocket · pad metadata.',
  variants: [{ id: 'default', displayName: 'Replay' }],
  defaultVariant: 'default',
  requiredData: ['teamName or padLabel'],
  optionalData: ['rocketName', 'padLabel'],
  defaultDurations: { in: 0.4, hold: 0.5, out: 0.3 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '⏪',
  sampleData: () => ({
    teamName: 'TEAM ASTRA',
    rocketName: 'AEGIS MK II',
    padLabel: 'A',
    primaryColor: '#ff2a00',
    secondaryColor: '#ffd166',
    accentColor: '#00e5ff',
  }),
  resolve,
  Render: ReplayStingerRender,
});
