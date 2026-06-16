# Adding a graphics template

Every overlay graphic is a **registered template**: metadata + a render
component + a `sampleData`/`resolve` pair that turns the operator's event-state
selection into a self-contained payload. Add one and it shows up automatically
in the controller, the dev-preview gallery, and as a Companion/Stream-Deck
action — no other wiring.

## 1. Create the folder

```
src/templates/myGraphic/
  MyGraphicTemplate.tsx
  myGraphic.css        (imported by the .tsx)
```

## 2. Write the template

```tsx
import { useRef } from 'react';
import { registerTemplate } from '../../graphics/registry/graphicRegistry';
import type { GraphicBinding, TemplateRenderProps } from '../../graphics/registry/graphicTypes';
import { useGraphicTimeline } from '../../graphics/animation/useGraphicTimeline';
import { EASE, panelBuild, panelCollapse, wipeIn, lightSweep } from '../../graphics/animation/animationPrimitives';
import { BroadcastPanel, StatRow, LightSweep } from '../../graphics/primitives';
import { applyTeamVars } from '../../graphics/format';
import { teamView } from '../../eventData/selectors';
import type { EventState } from '../../eventData/types';
import './myGraphic.css';

export interface MyGraphicData {
  teamName: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  // ...whatever this graphic needs
}

function MyGraphicRender({ data, phase, onPhaseDone }: TemplateRenderProps<MyGraphicData>) {
  const root = useRef<HTMLDivElement>(null);

  useGraphicTimeline(
    root,
    phase,
    {
      intro: ({ tl, q }) => {
        panelBuild(tl, q('.mg__panel'), { at: 0, from: 'left' });
        wipeIn(tl, q('.mg__name'), { at: 0.2 });
        lightSweep(tl, q('.mg__sweep'), { at: 0.5 });
      },
      hold: ({ tl, q }) => {
        tl.repeat(-1).repeatDelay(4);
        lightSweep(tl, q('.mg__sweep'), { at: 0.5, dur: 1 });
      },
      outro: ({ tl, q }) => {
        panelCollapse(tl, q('.mg__panel'), { at: 0, to: 'left' });
      },
    },
    onPhaseDone,
  );

  return (
    <div ref={root} className="mg" style={applyTeamVars(data.primaryColor, data.secondaryColor, data.accentColor)}>
      <BroadcastPanel className="mg__panel">
        <h1 className="mg__name">{data.teamName}<LightSweep className="mg__sweep" /></h1>
        <StatRow label="EXAMPLE" value="value" />
      </BroadcastPanel>
    </div>
  );
}

function resolve(binding: GraphicBinding, state: EventState): MyGraphicData | null {
  const view = teamView(state, binding.teamId);
  if (!view) return null;
  return {
    teamName: view.team.teamName,
    primaryColor: view.team.primaryColor,
    secondaryColor: view.team.secondaryColor,
    accentColor: view.team.accentColor,
  };
}

export const MyGraphicTemplate = registerTemplate<MyGraphicData>({
  id: 'my-graphic',
  displayName: 'My Graphic',
  category: 'stats',            // drives controller grouping
  description: 'What it does.',
  variants: [{ id: 'default', displayName: 'Standard' }],
  defaultVariant: 'default',
  layoutModes: ['left', 'right'],   // optional
  requiredData: ['team'],            // human-readable; also drives controller pickers
  defaultDurations: { in: 1.2, hold: 'infinite', out: 0.5 },
  supportsTransparent: true,
  supportsChromaKey: true,
  thumbnail: '⭐',
  sampleData: () => ({ teamName: 'TEAM ASTRA', primaryColor: '#ff2a00', secondaryColor: '#ffd166', accentColor: '#00e5ff' }),
  resolve,
  Render: MyGraphicRender,
});
```

## 3. Register it

Add one line to `src/templates/index.ts`:

```ts
import './myGraphic/MyGraphicTemplate';
```

That's it. The controller's left rail, the dev gallery, and the Companion action
catalog all read the registry, so the graphic appears everywhere.

## The lifecycle + motion contract

The host (`OverlayStage`) mounts exactly one template and drives `phase`:

- `in` → `useGraphicTimeline` plays your **intro**, then starts the **hold** loop.
- `hold` → ambient loop (subtle: sweeps, pulses, scan lines — never distracting).
- `out` → plays your **outro**, then the host clears/transitions.

**Critical motion rule:** every element your intro animates IN must *start
hidden* — its `fromTo` "from" state must be `opacity:0`, clipped
(`clipPath: inset(0 100% 0 0)`), or zero-scale/zero-height. The hook applies
from-states before the browser paints (via `useLayoutEffect`), so a hidden start
means zero first-frame flash. Decorative elements can also default `opacity:0`
in CSS.

Use the shared **animation primitives** (`slashIn`, `wipeIn`, `wipeOut`,
`rowCascadeIn/Out`, `statPunch`, `lightSweep`, `panelBuild/Collapse`,
`imageReveal`, `statusPulse`, `altitudeCountUp`, `numberFlip`, `impactFlash`)
and **visual primitives** (`BroadcastPanel`, `StatRow`, `StatChip`,
`StatusBadge`, `AltitudeGauge`, `ImageFrame`, `TeamIdentityBlock`,
`PerspectiveFrame`, `Kicker`, `GlowEdge`, `ScanLine`, `LightSweep`). Theme with
the CSS tokens (`--team-primary/secondary/accent`, `--glow-color`,
`--ink/--ink-dim`, `--panel-dark/mid/glass`, `--font-display/tech/mono`).

## Data binding

`requiredData`/`optionalData` strings drive which pickers the controller shows
(`team`, `rocket`, `pad`, `flight`, `division`, plus a metric selector for
comparison/results graphics — see `bindingNeeds` in `src/graphics/binding.ts`).
`resolve(binding, state)` turns the selection into your payload; return `null`
to fall back to `sampleData()`. Templates **never** read the event store
directly — they only render the `data` they're given. That separation
(event data → graphics control → overlay render) is what keeps the overlay
OBS-clean and the system scalable past 10+ graphics.

## Spatial / drone-overlay mode

If your graphic should float over a drone shot, set `supportsSpatial: true` and
wrap the body in `<PerspectiveFrame spatial={options.spatial}>`. The controller
then exposes perspective/tilt/rotation/scale/grid/opacity sliders. See
`LaunchLineupTemplate`'s `spatial` variant for the reference.
