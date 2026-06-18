import { useRef } from 'react';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import { EASE, lightSweep, panelBuild, panelCollapse, statPunch } from '../../graphics/animation/animationPrimitives';
import { LightSweep } from '../../graphics/primitives';
import { applyTeamVars } from '../../graphics/format';
import './branding.css';

export interface BrandData {
  /** Sub-line under the lockup on the full bumper. */
  kicker?: string;
}

const LOGO = '/branding/esra-logo.png';

function BrandEsraRender({ data, variant, phase, onPhaseDone }: TemplateRenderProps<BrandData>) {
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
        statPunch(tl, q('.brand__plate'), { at: 0.2, scaleFrom: 0.85, dur: 0.6 });
        tl.fromTo(q('.brand__logo'), { opacity: 0, scale: 1.08 }, { opacity: 1, scale: 1, duration: 0.6, ease: EASE.out }, 0.35);
        tl.fromTo(q('.brand__rule'), { scaleX: 0, opacity: 0 }, { scaleX: 1, opacity: 1, duration: 0.6, ease: EASE.out }, 0.5);
        tl.fromTo(q('.brand__kicker'), { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.5, ease: EASE.power }, 0.6);
        lightSweep(tl, q('.brand__sweep'), { at: 0.75, dur: 0.9 });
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
      className={`brand brand--esra brand--${isBug ? 'bug' : 'full'}`}
      style={applyTeamVars('#1b3b8f', '#cdd6e2', '#3d7bff')}
    >
      <div className="brand__bg" aria-hidden />
      <div className="brand__grid" aria-hidden />
      <div className="brand__glow" aria-hidden />
      <span className="brand__tick brand__tick--tl" aria-hidden />
      <span className="brand__tick brand__tick--tr" aria-hidden />
      <span className="brand__tick brand__tick--bl" aria-hidden />
      <span className="brand__tick brand__tick--br" aria-hidden />

      <div className="brand__center">
        <div className="brand__plate">
          <img className="brand__logo" src={LOGO} alt="ESRA" draggable={false} />
          <LightSweep className="brand__sweep" />
        </div>
        {!isBug && <span className="brand__rule" aria-hidden />}
        {!isBug && data.kicker && <div className="brand__kicker">{data.kicker}</div>}
      </div>
    </div>
  );
}

export const BrandEsraTemplate = registerTemplate<BrandData>({
  id: 'brand-esra',
  displayName: 'Brand — ESRA',
  category: 'hero',
  description: 'ESRA logo lockup — full-screen brand bumper / standby card, or a compact persistent corner bug.',
  variants: [
    { id: 'full', displayName: 'Full Bumper', description: 'Full-frame centered logo takeover.' },
    { id: 'bug', displayName: 'Corner Bug', description: 'Small persistent logo in the top-left.' },
  ],
  defaultVariant: 'full',
  requiredData: [],
  defaultDurations: { in: 1.4, hold: 'infinite', out: 0.6 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '🅴',
  sampleData: () => ({ kicker: 'EXPERIMENTAL SOUNDING ROCKET ASSOCIATION' }),
  Render: BrandEsraRender,
});
