import { useRef } from 'react';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { GraphicBinding, TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import { EASE, impactFlash } from '../../graphics/animation/animationPrimitives';
import { applyTeamVars, formatFeet, parseFeet } from '../../graphics/format';
import { padView, teamView } from '../../eventData/selectors';
import type { EventState } from '../../eventData/types';
import './launchStinger.css';

export interface LaunchStingerData {
  padLabel?: string;
  teamName?: string;
  targetAltitude?: string;
  statusText?: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
}

function LaunchStingerRender({ data, variant, phase, onPhaseDone }: TemplateRenderProps<LaunchStingerData>) {
  const root = useRef<HTMLDivElement>(null);

  // Variant decides the dominant line: 'pad' leads with the pad designation,
  // 'team' leads with the team name. Both keep the same aggressive slam DNA.
  const isPad = variant !== 'team';
  const status = (data.statusText ?? 'READY TO LAUNCH').toUpperCase();
  const lead = isPad ? (data.padLabel ? `PAD ${data.padLabel}` : 'LAUNCH PAD') : (data.teamName ?? 'NEXT UP');
  const sub = isPad ? (data.teamName ?? '') : (data.padLabel ? `PAD ${data.padLabel}` : '');
  const altText = data.targetAltitude ? `${data.targetAltitude} TARGET` : '';

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        // streaks rip across first — speed lines
        tl.fromTo(
          q('.lstg__streak'),
          { xPercent: -180, opacity: 0, scaleX: 0.4 },
          { xPercent: 60, opacity: 1, scaleX: 1, duration: 0.32, ease: EASE.slam, stagger: 0.04 },
          0,
        );
        tl.to(q('.lstg__streak'), { xPercent: 220, opacity: 0, duration: 0.36, ease: EASE.powerIn, stagger: 0.03 }, 0.22);
        // backing wedge wipes in behind text
        tl.fromTo(
          q('.lstg__wedge'),
          { clipPath: 'inset(0 100% 0 0)', opacity: 1 },
          { clipPath: 'inset(0 0% 0 0)', duration: 0.26, ease: EASE.slam },
          0.06,
        );
        // white impact flash on hit
        impactFlash(tl, q('.lstg__flash'), { at: 0.12, peak: 0.85 });
        // lead line slams up with motion-blur skew, overshoots, settles
        tl.fromTo(
          q('.lstg__lead'),
          { yPercent: 130, opacity: 0, skewX: -16, scaleY: 1.4, filter: 'blur(14px)' },
          { yPercent: 0, opacity: 1, skewX: 0, scaleY: 1, filter: 'blur(0px)', duration: 0.42, ease: EASE.slam },
          0.14,
        );
        // status badge punches sideways
        tl.fromTo(
          q('.lstg__status'),
          { xPercent: -120, opacity: 0, skewX: 18 },
          { xPercent: 0, opacity: 1, skewX: -8, duration: 0.34, ease: EASE.punch },
          0.24,
        );
        // sub line + altitude slide
        tl.fromTo(
          q('.lstg__sub, .lstg__alt'),
          { xPercent: 60, opacity: 0 },
          { xPercent: 0, opacity: 1, duration: 0.3, ease: EASE.power, stagger: 0.05 },
          0.3,
        );
        // rule line scribes across
        tl.fromTo(q('.lstg__rule'), { scaleX: 0 }, { scaleX: 1, duration: 0.34, ease: EASE.out, transformOrigin: 'left' }, 0.28);
      },
      hold: ({ tl, q }) => {
        // subtle living energy — streak shimmer + slight breathe; never static
        tl.repeat(-1);
        tl.to(q('.lstg__lead'), { scale: 1.012, duration: 0.6, ease: 'sine.inOut', yoyo: true, repeat: 1 }, 0);
        tl.fromTo(
          q('.lstg__sweep'),
          { xPercent: -160, opacity: 0.9 },
          { xPercent: 240, opacity: 0, duration: 0.6, ease: EASE.smooth },
          0.05,
        );
      },
      outro: ({ tl, q }) => {
        // whole frame rips off to the right with motion blur
        tl.to(
          q('.lstg__lead, .lstg__status, .lstg__sub, .lstg__alt'),
          { xPercent: 140, opacity: 0, skewX: 14, filter: 'blur(10px)', duration: 0.26, ease: EASE.powerIn, stagger: 0.03 },
          0,
        );
        tl.to(q('.lstg__wedge'), { clipPath: 'inset(0 0 0 100%)', duration: 0.24, ease: EASE.powerIn }, 0.06);
        tl.to(q('.lstg__rule'), { scaleX: 0, duration: 0.2, ease: EASE.powerIn, transformOrigin: 'right' }, 0.04);
        impactFlash(tl, q('.lstg__flash'), { at: 0.02, peak: 0.5 });
      },
    },
    onPhaseDone,
  );

  return (
    <div
      ref={root}
      className={`lstg lstg--${variant}`}
      style={applyTeamVars(data.primaryColor, data.secondaryColor, data.accentColor)}
    >
      <span className="lstg__flash" aria-hidden />
      <div className="lstg__streaks" aria-hidden>
        {Array.from({ length: 7 }, (_, i) => (
          <span className="lstg__streak" key={i} style={{ ['--i' as string]: String(i) }} />
        ))}
      </div>
      <div className="lstg__core">
        <span className="lstg__wedge" aria-hidden />
        <div className="lstg__text">
          <div className="lstg__topline">
            <span className="lstg__status">{status}</span>
            {altText && <span className="lstg__alt">{altText}</span>}
          </div>
          <h1 className="lstg__lead">{lead}</h1>
          <span className="lstg__rule" aria-hidden />
          {sub && <div className="lstg__sub">{sub}</div>}
          <span className="lstg__sweep" aria-hidden />
        </div>
      </div>
    </div>
  );
}

function resolve(binding: GraphicBinding, state: EventState): LaunchStingerData | null {
  // Pad binding wins for the launch context; fall back to team binding.
  if (binding.padId) {
    const pv = padView(state, binding.padId);
    if (!pv) return null;
    const altFt = pv.rocket?.expectedAltitudeFt ?? parseFeet(pv.rocket?.expectedAltitude);
    return {
      padLabel: pv.pad.label,
      teamName: pv.team?.teamName,
      targetAltitude: pv.rocket?.expectedAltitude ?? (altFt ? formatFeet(altFt) : undefined),
      statusText: pv.pad.status === 'ready' ? 'READY TO LAUNCH' : pv.pad.status.replace(/_/g, ' ').toUpperCase(),
      primaryColor: pv.team?.primaryColor ?? '#ff2a00',
      secondaryColor: pv.team?.secondaryColor ?? '#ffd166',
      accentColor: pv.team?.accentColor ?? '#00e5ff',
      ...(binding.overrides as Partial<LaunchStingerData>),
    };
  }
  const view = teamView(state, binding.teamId, binding.rocketId);
  if (!view) return null;
  const { team, rocket } = view;
  const altFt = rocket?.expectedAltitudeFt ?? parseFeet(rocket?.expectedAltitude);
  return {
    teamName: team.teamName,
    targetAltitude: rocket?.expectedAltitude ?? (altFt ? formatFeet(altFt) : undefined),
    statusText: 'READY TO LAUNCH',
    primaryColor: team.primaryColor,
    secondaryColor: team.secondaryColor,
    accentColor: team.accentColor,
    ...(binding.overrides as Partial<LaunchStingerData>),
  };
}

export const LaunchStingerTemplate = registerTemplate<LaunchStingerData>({
  id: 'launch-stinger',
  displayName: 'Launch Moment Stinger',
  category: 'stinger',
  description: 'Fast aggressive slam transition right before a launch — pad designation, team and target.',
  variants: [
    { id: 'pad', displayName: 'Pad', description: 'Leads with the pad designation.' },
    { id: 'team', displayName: 'Team', description: 'Leads with the team name.' },
  ],
  defaultVariant: 'pad',
  requiredData: ['padLabel or teamName'],
  optionalData: ['targetAltitude', 'statusText'],
  defaultDurations: { in: 0.5, hold: 0.6, out: 0.4 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '🔥',
  sampleData: () => ({
    padLabel: 'A',
    teamName: 'TEAM ASTRA',
    targetAltitude: '10,000 FT',
    statusText: 'READY TO LAUNCH',
    primaryColor: '#ff2a00',
    secondaryColor: '#ffd166',
    accentColor: '#00e5ff',
  }),
  resolve,
  Render: LaunchStingerRender,
});
