import { useRef } from 'react';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { GraphicBinding, TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import { EASE } from '../../graphics/animation/animationPrimitives';
import { applyTeamVars } from '../../graphics/format';
import type { EventState } from '../../eventData/types';

export interface AwardCardData {
  awardName: string;
  teamName: string;
  university?: string;
  place?: number;
  primaryColor?: string;
  accentColor?: string;
}

function AwardCardRender({ data, phase, onPhaseDone }: TemplateRenderProps<AwardCardData>) {
  const root = useRef<HTMLDivElement>(null);
  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        tl.fromTo(q('.awc'), { scale: 0.82, opacity: 0, y: 40 }, { scale: 1, opacity: 1, y: 0, duration: 0.6, ease: EASE.out }, 0);
        tl.fromTo(q('.awc__award'), { yPercent: 120, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.45, ease: EASE.out }, 0.15);
        tl.fromTo(q('.awc__team'), { yPercent: 120, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.5, ease: EASE.slam }, 0.3);
      },
      outro: ({ tl, q }) => {
        tl.to(q('.awc'), { opacity: 0, y: -30, duration: 0.4, ease: EASE.powerIn });
      },
    },
    onPhaseDone,
  );

  return (
    <div ref={root} style={applyTeamVars(data.primaryColor, undefined, data.accentColor)} className="overlay-root">
      <div
        className="awc"
        style={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          transform: 'translate(-50%,-50%)',
          minWidth: 720,
          padding: '48px 64px',
          textAlign: 'center',
          borderRadius: 24,
          background: 'linear-gradient(160deg, rgba(10,14,24,0.92), rgba(4,6,12,0.92))',
          border: '2px solid var(--team-accent, #00e5ff)',
          boxShadow: '0 20px 80px rgba(0,0,0,0.6)',
          color: '#fff',
          fontFamily: 'inherit',
        }}
      >
        {data.place != null && (
          <div style={{ fontSize: 28, letterSpacing: 6, color: 'var(--team-accent,#00e5ff)', marginBottom: 8 }}>
            {['', '1ST PLACE', '2ND PLACE', '3RD PLACE'][data.place] ?? `PLACE ${data.place}`}
          </div>
        )}
        <div className="awc__award" style={{ fontSize: 34, fontWeight: 600, opacity: 0.9, letterSpacing: 1 }}>
          {data.awardName}
        </div>
        <div className="awc__team" style={{ fontSize: 72, fontWeight: 800, lineHeight: 1.05, margin: '14px 0 6px' }}>
          {data.teamName}
        </div>
        {data.university && <div style={{ fontSize: 26, opacity: 0.7 }}>{data.university}</div>}
      </div>
    </div>
  );
}

registerTemplate<AwardCardData>({
  id: 'awardCard',
  displayName: 'Award Card',
  category: 'results',
  description: 'Awards-ceremony reveal — award name + winning team.',
  variants: [{ id: 'default', displayName: 'Default' }],
  defaultVariant: 'default',
  requiredData: ['award'],
  defaultDurations: { in: 0.8, hold: 'infinite', out: 0.4 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '🏆',
  sampleData: (state?: EventState) => {
    const award = state?.awards?.[0];
    const team = state?.teams.find((t) => t.id === award?.winnerTeamId) ?? state?.teams[0];
    return {
      awardName: award?.name ?? 'Overall Winner (New Horizons)',
      teamName: team?.teamName ?? 'ROCKET TEAM',
      university: team?.universityName,
      place: award?.place,
      primaryColor: team?.primaryColor,
      accentColor: team?.accentColor,
    };
  },
  resolve: (binding: GraphicBinding, state: EventState): AwardCardData | null => {
    const award = (state.awards ?? []).find((a) => a.id === binding.awardId) ?? (state.awards ?? [])[0];
    if (!award) return null;
    const team = state.teams.find((t) => t.id === (award.winnerTeamId ?? binding.teamId));
    return {
      awardName: award.name,
      teamName: team?.teamName ?? '—',
      university: team?.universityName,
      place: award.place,
      primaryColor: team?.primaryColor,
      accentColor: team?.accentColor,
    };
  },
  Render: AwardCardRender,
});
