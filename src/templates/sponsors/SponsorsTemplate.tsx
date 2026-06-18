import { useEffect, useRef, useState } from 'react';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import { EASE, lightSweep, panelBuild, panelCollapse } from '../../graphics/animation/animationPrimitives';
import { LightSweep } from '../../graphics/primitives';
import { applyTeamVars } from '../../graphics/format';
import { SPONSOR_TIERS, bronzeAndAbove, type Sponsor } from '../../data/sponsors';
import './sponsors.css';

export interface SponsorsData {
  sponsors: Sponsor[];
}

/** One logo on its readable plate (text wordmark when a sponsor has no logo). */
function SponsorPlate({ sponsor }: { sponsor: Sponsor }) {
  return (
    <div className={`spn-plate spn-plate--${sponsor.plate}`}>
      {sponsor.logo ? (
        <img className="spn-logo" src={sponsor.logo} alt={sponsor.name} draggable={false} />
      ) : (
        <span className="spn-word">{sponsor.name}</span>
      )}
    </div>
  );
}

function SponsorsRender({ data, variant, phase, onPhaseDone }: TemplateRenderProps<SponsorsData>) {
  const root = useRef<HTMLDivElement>(null);
  const sponsors = data.sponsors ?? [];
  const isTicker = variant === 'ticker';
  const [active, setActive] = useState(0);

  // Bug: spotlight one sponsor at a time, advancing on a timer. Driven by React
  // state + CSS transition (not GSAP) so a sponsor is ALWAYS visible — the card's
  // intro/outro stay on GSAP for a consistent build-in with the other graphics.
  useEffect(() => {
    if (isTicker || sponsors.length <= 1) return;
    const id = setInterval(() => setActive((a) => (a + 1) % sponsors.length), 3200);
    return () => clearInterval(id);
  }, [isTicker, sponsors.length]);

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        if (isTicker) {
          tl.fromTo(q('.spn-ticker__lead'), { xPercent: -110, opacity: 0 }, { xPercent: 0, opacity: 1, duration: 0.55, ease: EASE.out }, 0);
        } else {
          panelBuild(tl, q('.spn-bug'), { at: 0, from: 'right', dur: 0.5, distance: 70 });
          lightSweep(tl, q('.spn-bug__sweep'), { at: 0.4, dur: 0.7 });
        }
      },
      hold: ({ tl, q }) => {
        if (isTicker) {
          // seamless marquee: scroll exactly one copy width (track is doubled)
          tl.fromTo(
            q('.spn-ticker__track'),
            { xPercent: 0 },
            { xPercent: -50, duration: Math.max(18, sponsors.length * 2.6), ease: 'none', repeat: -1 },
            0,
          );
        }
        // bug rotation is handled by React state, not the GSAP hold loop
      },
      outro: ({ tl, q }) => {
        if (isTicker) {
          tl.to(q('.spn'), { opacity: 0, duration: 0.35, ease: EASE.powerIn }, 0);
        } else {
          panelCollapse(tl, q('.spn-bug'), { at: 0, to: 'right', dur: 0.36, distance: 80 });
        }
      },
    },
    onPhaseDone,
  );

  if (isTicker) {
    const loop = [...sponsors, ...sponsors];
    return (
      <div ref={root} className="spn spn--ticker" style={applyTeamVars('#1b54ff', '#cdd6e2', '#00e5ff')}>
        <div className="spn-ticker__lead">
          <span className="spn-ticker__lead-kicker">IREC 2026</span>
          <span className="spn-ticker__lead-main">Official Sponsors</span>
        </div>
        <div className="spn-ticker__viewport">
          <div className="spn-ticker__track">
            {loop.map((s, i) => (
              <div className="spn-ticker__item" key={i}>
                <SponsorPlate sponsor={s} />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div ref={root} className="spn spn--bug" style={applyTeamVars('#1b54ff', '#cdd6e2', '#00e5ff')}>
      <div className="spn-bug">
        <div className="spn-bug__head">
          <span className="spn-bug__dot" aria-hidden />
          <span className="spn-bug__kicker">Proud Sponsor</span>
        </div>
        <div className="spn-bug__stage">
          {sponsors.map((s, i) => (
            <div className={`spn-bug__item ${i === active ? 'is-active' : ''}`} key={i}>
              <SponsorPlate sponsor={s} />
              <div className="spn-bug__meta">
                <span className="spn-bug__name">{s.name}</span>
                <span className="spn-bug__tier">{SPONSOR_TIERS[s.tier].label}</span>
              </div>
            </div>
          ))}
        </div>
        <LightSweep className="spn-bug__sweep" />
      </div>
    </div>
  );
}

const dataFor = (): SponsorsData => ({ sponsors: bronzeAndAbove() });

export const SponsorsTemplate = registerTemplate<SponsorsData>({
  id: 'sponsors',
  displayName: 'Sponsors',
  category: 'bug',
  description: 'IREC bronze-and-above sponsors — an auto-rotating corner bug, or a scrolling lower-edge ticker. Pulled from esrarocket.org.',
  variants: [
    { id: 'bug', displayName: 'Rotating Bug', description: 'Corner card that cycles one sponsor at a time.' },
    { id: 'ticker', displayName: 'Ticker', description: 'Scrolling marquee of every bronze+ sponsor.' },
  ],
  defaultVariant: 'bug',
  requiredData: [],
  defaultDurations: { in: 1.0, hold: 'infinite', out: 0.5 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '🤝',
  sampleData: () => dataFor(),
  resolve: () => dataFor(),
  Render: SponsorsRender,
});
