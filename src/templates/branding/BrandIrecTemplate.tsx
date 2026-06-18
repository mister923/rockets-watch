import { useRef } from 'react';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import { EASE, lightSweep, panelBuild, panelCollapse, statPunch } from '../../graphics/animation/animationPrimitives';
import { LightSweep } from '../../graphics/primitives';
import { applyTeamVars } from '../../graphics/format';
import type { BrandData } from './BrandEsraTemplate';
import './branding.css';

const PATCH = '/branding/irec-patch.png';
const WORDMARK = '/branding/irec-wordmark.png';

function BrandIrecRender({ data, variant, phase, onPhaseDone }: TemplateRenderProps<BrandData>) {
  const root = useRef<HTMLDivElement>(null);
  const isBug = variant === 'bug';

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        if (isBug) {
          panelBuild(tl, q('.brand__center'), { at: 0, from: 'left', dur: 0.5, distance: 60 });
          lightSweep(tl, q('.brand__sweep'), { at: 0.45, dur: 0.7 });
          return;
        }
        tl.fromTo(q('.brand__bg'), { opacity: 0 }, { opacity: 1, duration: 0.5, ease: EASE.out }, 0);
        tl.fromTo(q('.brand__grid'), { opacity: 0 }, { opacity: 0.5, duration: 0.7, ease: EASE.out }, 0.05);
        tl.fromTo(q('.brand__glow'), { opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1, duration: 0.9, ease: EASE.out }, 0.05);
        tl.fromTo(q('.brand__tick'), { opacity: 0, scale: 0.7 }, { opacity: 1, scale: 1, duration: 0.5, ease: EASE.punch, stagger: 0.06 }, 0.15);
        statPunch(tl, q('.brand__patch'), { at: 0.2, scaleFrom: 0.78, dur: 0.6 });
        tl.fromTo(q('.brand__divider'), { scaleY: 0, opacity: 0 }, { scaleY: 1, opacity: 1, duration: 0.5, ease: EASE.out }, 0.42);
        tl.fromTo(q('.brand__wordmark'), { opacity: 0, x: 46 }, { opacity: 1, x: 0, duration: 0.6, ease: EASE.out }, 0.46);
        tl.fromTo(q('.brand__rule'), { scaleX: 0, opacity: 0 }, { scaleX: 1, opacity: 1, duration: 0.6, ease: EASE.out }, 0.58);
        tl.fromTo(q('.brand__kicker'), { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.5, ease: EASE.power }, 0.66);
        lightSweep(tl, q('.brand__sweep'), { at: 0.78, dur: 0.9 });
      },
      hold: ({ tl, q }) => {
        tl.repeat(-1).repeatDelay(6);
        lightSweep(tl, q('.brand__sweep'), { at: 0.4, dur: 1.0 });
      },
      outro: ({ tl, q }) => {
        if (isBug) {
          panelCollapse(tl, q('.brand__center'), { at: 0, to: 'left', dur: 0.36, distance: 70 });
          return;
        }
        tl.to(q('.brand__center'), { opacity: 0, scale: 0.94, duration: 0.45, ease: EASE.powerIn }, 0);
        tl.to(q('.brand__tick'), { opacity: 0, duration: 0.3, ease: EASE.powerIn, stagger: 0.04 }, 0);
        tl.to([q('.brand__bg'), q('.brand__grid'), q('.brand__glow')].flat(), { opacity: 0, duration: 0.5, ease: EASE.powerIn }, 0.1);
      },
    },
    onPhaseDone,
  );

  return (
    <div
      ref={root}
      className={`brand brand--irec brand--${isBug ? 'bug' : 'full'}`}
      style={applyTeamVars('#0b2a6b', '#ffd9b0', '#ff7a18')}
    >
      <div className="brand__bg" aria-hidden />
      <div className="brand__grid" aria-hidden />
      <div className="brand__glow" aria-hidden />
      <span className="brand__tick brand__tick--tl" aria-hidden />
      <span className="brand__tick brand__tick--tr" aria-hidden />
      <span className="brand__tick brand__tick--bl" aria-hidden />
      <span className="brand__tick brand__tick--br" aria-hidden />

      <div className="brand__center">
        <div className="brand__lockup">
          <img className="brand__patch" src={PATCH} alt="IREC mission patch" draggable={false} />
          <span className="brand__divider" aria-hidden />
          <img className="brand__wordmark" src={WORDMARK} alt="IREC" draggable={false} />
          <LightSweep className="brand__sweep" />
        </div>
        {!isBug && <span className="brand__rule" aria-hidden />}
        {!isBug && data.kicker && <div className="brand__kicker">{data.kicker}</div>}
      </div>
    </div>
  );
}

export const BrandIrecTemplate = registerTemplate<BrandData>({
  id: 'brand-irec',
  displayName: 'Brand — IREC',
  category: 'hero',
  description: 'IREC mission patch + wordmark lockup — full-screen brand bumper / standby card, or a compact corner bug.',
  variants: [
    { id: 'full', displayName: 'Full Bumper', description: 'Full-frame patch + wordmark takeover.' },
    { id: 'bug', displayName: 'Corner Bug', description: 'Small persistent lockup in the top-left.' },
  ],
  defaultVariant: 'full',
  requiredData: [],
  defaultDurations: { in: 1.4, hold: 'infinite', out: 0.6 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '🚀',
  sampleData: () => ({}),
  Render: BrandIrecRender,
});
