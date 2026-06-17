import { useRef } from 'react';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { GraphicBinding, TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import {
  lightSweep,
  panelBuild,
  panelCollapse,
  rowCascadeIn,
  slashIn,
} from '../../graphics/animation/animationPrimitives';
import { LightSweep } from '../../graphics/primitives';
import type { EventState, LowerThirdSlot } from '../../eventData/types';
import './lowerThirdPeople.css';

export interface LowerThirdPersonData {
  slot: LowerThirdSlot;
  name: string;
  title?: string;
}

export interface LowerThirdPeopleData {
  people: LowerThirdPersonData[];
}

const SLOT_ORDER: LowerThirdSlot[] = ['left', 'center', 'right'];

function sortBySlot(people: LowerThirdPersonData[]): LowerThirdPersonData[] {
  return [...people].sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot));
}

function LowerThirdPeopleRender({ data, phase, onPhaseDone }: TemplateRenderProps<LowerThirdPeopleData>) {
  const root = useRef<HTMLDivElement>(null);
  const people = sortBySlot(data.people ?? []);

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        slashIn(tl, q('.lt3__slash'), { at: 0, from: 'left', dur: 0.45 });
        panelBuild(tl, q('.lt3__bar'), { at: 0.1, from: 'down', dur: 0.5, distance: 50 });
        rowCascadeIn(tl, q('.lt3__name'), { at: 0.26, stagger: 0.1, y: 22 });
        rowCascadeIn(tl, q('.lt3__title'), { at: 0.4, stagger: 0.1, y: 14 });
        lightSweep(tl, q('.lt3__sweep'), { at: 0.6, dur: 0.8 });
      },
      hold: ({ tl, q }) => {
        tl.repeat(-1).repeatDelay(5);
        lightSweep(tl, q('.lt3__sweep'), { at: 0.6, dur: 0.95 });
      },
      outro: ({ tl, q }) => {
        panelCollapse(tl, q('.lt3__bar'), { at: 0, to: 'down', dur: 0.4 });
        slashIn(tl, q('.lt3__slash'), { at: 0, from: 'right', dur: 0.4 });
      },
    },
    onPhaseDone,
  );

  return (
    <div ref={root} className="lt3">
      {people.map((p) => (
        <div className={`lt3__card lt3--${p.slot}`} key={p.slot}>
          <span className="lt3__slash" aria-hidden />
          <div className="lt3__bar">
            <h2 className="lt3__name">
              <span>{p.name}</span>
              <LightSweep className="lt3__sweep" />
            </h2>
            {p.title && <div className="lt3__title">{p.title}</div>}
          </div>
        </div>
      ))}
    </div>
  );
}

function resolve(_binding: GraphicBinding, state: EventState): LowerThirdPeopleData {
  // Always return the real (possibly empty) set — never null — so the controller's
  // buildCue doesn't fall back to sampleData and show placeholder names on air.
  const people = state.lowerThirds?.people ?? [];
  return { people: people.map((p) => ({ slot: p.slot, name: p.name, title: p.title })) };
}

export const LowerThirdPeopleTemplate = registerTemplate<LowerThirdPeopleData>({
  id: 'lower-third-people',
  displayName: 'Lower Third — People',
  category: 'lower-third',
  description: 'Name on-camera people / interview guests: up to three, placed left, center, or right, each with an optional title.',
  variants: [{ id: 'standard', displayName: 'Standard', description: 'Name + optional title' }],
  defaultVariant: 'standard',
  // Positioning is per-person (each person carries a left/center/right slot), so
  // there's no single template-level layout mode.
  requiredData: ['lowerThirds'],
  defaultDurations: { in: 1, hold: 'infinite', out: 0.5 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '🎤',
  sampleData: () => ({
    people: [
      { slot: 'left', name: 'Matt Ryan', title: 'ESRA President' },
      { slot: 'center', name: 'Bob Jones', title: 'Range Safety Officer' },
      { slot: 'right', name: 'Felicia Vega', title: 'Team Lead — Western Tech' },
    ],
  }),
  resolve,
  Render: LowerThirdPeopleRender,
});
