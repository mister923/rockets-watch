import { useMemo, useState } from 'react';
import { PreviewStage } from '../graphics/PreviewStage';
import type { PreviewBackground } from '../graphics/PreviewStage';
import {
  CATEGORY_LABELS,
  getTemplate,
  getTemplatesByCategory,
} from '../graphics/registry/graphicRegistry';
import type { GraphicCategory, GraphicTemplate } from '../graphics/registry/graphicTypes';
import { DEFAULT_SPATIAL } from '../graphics/registry/graphicTypes';
import type { LayoutMode, SpatialTransform } from '../cue/cueTypes';
import { useEventState } from '../eventData/useEventState';
import '../styles/devPreview.css';
import '../templates';

const BACKGROUNDS: { id: PreviewBackground; label: string }[] = [
  { id: 'checker', label: 'Checker' },
  { id: 'dark', label: 'Dark' },
  { id: 'broadcast', label: 'Broadcast' },
  { id: 'bars', label: 'Bars' },
  { id: 'chroma-green', label: 'Chroma' },
];

/** Ordered category list — only categories that actually have templates render. */
const CATEGORY_ORDER = Object.keys(CATEGORY_LABELS) as GraphicCategory[];

/**
 * /dev-preview — the designer / QA gallery. Renders EVERY registered template
 * with its own sample data over a switchable test background, plus a spotlight
 * mode for tuning variant / layout / spatial-drone parameters on a big stage.
 */
export function DevPreviewPage() {
  const state = useEventState();
  const [bg, setBg] = useState<PreviewBackground>('checker');
  const [spotlightId, setSpotlightId] = useState<string | null>(null);

  const byCategory = useMemo(() => getTemplatesByCategory(), []);

  return (
    <div className="devp">
      <header className="devp__header">
        <div>
          <h1>DEV PREVIEW GALLERY</h1>
          <p className="devp__sub">
            Every registered template with sample data, over broadcast test backgrounds.
          </p>
        </div>
        <div className="devp__bgswitch" role="group" aria-label="Background">
          {BACKGROUNDS.map((b) => (
            <button
              key={b.id}
              className={`devp__bgbtn ${bg === b.id ? 'is-active' : ''}`}
              data-pbg={b.id}
              onClick={() => setBg(b.id)}
            >
              {b.label}
            </button>
          ))}
        </div>
      </header>

      <main className="devp__gallery">
        {CATEGORY_ORDER.filter((cat) => (byCategory[cat]?.length ?? 0) > 0).map((cat) => (
          <section key={cat} className="devp__section">
            <h2 className="devp__sectionhead">
              {CATEGORY_LABELS[cat]}
              <span className="devp__count">{byCategory[cat].length}</span>
            </h2>
            <div className="devp__grid">
              {byCategory[cat].map((tpl) => (
                <GalleryTile
                  key={tpl.id}
                  template={tpl}
                  state={state}
                  background={bg}
                  onOpen={() => setSpotlightId(tpl.id)}
                />
              ))}
            </div>
          </section>
        ))}
      </main>

      {spotlightId && (
        <Spotlight
          templateId={spotlightId}
          state={state}
          initialBackground={bg}
          onClose={() => setSpotlightId(null)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Gallery tile
// ---------------------------------------------------------------------------

function GalleryTile({
  template,
  state,
  background,
  onOpen,
}: {
  template: GraphicTemplate;
  state: ReturnType<typeof useEventState>;
  background: PreviewBackground;
  onOpen: () => void;
}) {
  const [variant, setVariant] = useState(template.defaultVariant);
  const [replayKey, setReplayKey] = useState(0);
  const data = useMemo(() => template.sampleData(state), [template, state]);

  return (
    <article className="devp-tile">
      <button
        className="devp-tile__stage"
        onClick={onOpen}
        title="Open in spotlight"
        aria-label={`Spotlight ${template.displayName}`}
      >
        <PreviewStage
          templateId={template.id}
          variant={variant}
          data={data}
          background={background}
          replayKey={replayKey}
        />
      </button>
      <div className="devp-tile__bar">
        <span className="devp-tile__name" title={template.description}>
          {template.thumbnail ? `${template.thumbnail} ` : ''}
          {template.displayName}
        </span>
        <div className="devp-tile__controls">
          {template.variants.length > 1 && (
            <select
              className="devp-select"
              value={variant}
              onChange={(e) => setVariant(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              aria-label="Variant"
            >
              {template.variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.displayName}
                </option>
              ))}
            </select>
          )}
          <button
            className="devp-btn devp-btn--ghost"
            onClick={() => setReplayKey((k) => k + 1)}
          >
            ↻ REPLAY
          </button>
        </div>
      </div>
    </article>
  );
}

// ---------------------------------------------------------------------------
// Spotlight
// ---------------------------------------------------------------------------

const SPATIAL_FIELDS: {
  key: keyof SpatialTransform;
  label: string;
  min: number;
  max: number;
  step: number;
}[] = [
  { key: 'perspective', label: 'Perspective', min: 400, max: 3000, step: 20 },
  { key: 'rotateX', label: 'Rotate X', min: -45, max: 45, step: 1 },
  { key: 'rotateY', label: 'Rotate Y', min: -45, max: 45, step: 1 },
  { key: 'scale', label: 'Scale', min: 0.4, max: 1.4, step: 0.01 },
  { key: 'gridIntensity', label: 'Grid', min: 0, max: 1, step: 0.05 },
  { key: 'opacity', label: 'Opacity', min: 0, max: 1, step: 0.05 },
];

function Spotlight({
  templateId,
  state,
  initialBackground,
  onClose,
}: {
  templateId: string;
  state: ReturnType<typeof useEventState>;
  initialBackground: PreviewBackground;
  onClose: () => void;
}) {
  const tpl = getTemplate(templateId);
  const [variant, setVariant] = useState(tpl?.defaultVariant ?? 'default');
  const [layout, setLayout] = useState<LayoutMode | ''>(tpl?.defaultLayout ?? '');
  const [bg, setBg] = useState<PreviewBackground>(initialBackground);
  const [replayKey, setReplayKey] = useState(0);
  const [spatial, setSpatial] = useState<SpatialTransform>({ ...DEFAULT_SPATIAL });

  const data = useMemo(() => tpl?.sampleData(state), [tpl, state]);

  if (!tpl) return null;

  const options: Record<string, unknown> = {};
  if (layout) options.layout = layout;
  if (tpl.supportsSpatial) options.spatial = spatial;

  return (
    <div className="devp-spot" role="dialog" aria-modal="true">
      <div className="devp-spot__backdrop" onClick={onClose} />
      <div className="devp-spot__panel">
        <header className="devp-spot__head">
          <div>
            <h3>
              {tpl.thumbnail ? `${tpl.thumbnail} ` : ''}
              {tpl.displayName}
            </h3>
            <p className="devp-spot__desc">{tpl.description}</p>
          </div>
          <button className="devp-btn devp-btn--close" onClick={onClose}>
            ✕ CLOSE
          </button>
        </header>

        <div className="devp-spot__stagewrap">
          <PreviewStage
            templateId={tpl.id}
            variant={variant}
            data={data}
            options={options}
            background={bg}
            replayKey={replayKey}
            className="devp-spot__stage"
          />
        </div>

        <div className="devp-spot__controls">
          <div className="devp-spot__row">
            <label className="devp-field">
              <span>Variant</span>
              <select
                className="devp-select"
                value={variant}
                onChange={(e) => setVariant(e.target.value)}
              >
                {tpl.variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.displayName}
                  </option>
                ))}
              </select>
            </label>

            {tpl.layoutModes && tpl.layoutModes.length > 0 && (
              <label className="devp-field">
                <span>Layout</span>
                <select
                  className="devp-select"
                  value={layout}
                  onChange={(e) => setLayout(e.target.value as LayoutMode | '')}
                >
                  <option value="">(default)</option>
                  {tpl.layoutModes.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="devp-field">
              <span>Background</span>
              <select
                className="devp-select"
                value={bg}
                onChange={(e) => setBg(e.target.value as PreviewBackground)}
              >
                {BACKGROUNDS.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>
            </label>

            <button
              className="devp-btn devp-btn--accent"
              onClick={() => setReplayKey((k) => k + 1)}
            >
              ↻ REPLAY INTRO
            </button>
          </div>

          {tpl.supportsSpatial && (
            <div className="devp-spot__spatial">
              <div className="devp-spot__spatialhead">
                <span>Drone / spatial frame</span>
                <button
                  className="devp-btn devp-btn--ghost"
                  onClick={() => setSpatial({ ...DEFAULT_SPATIAL })}
                >
                  Reset
                </button>
              </div>
              <div className="devp-spot__sliders">
                {SPATIAL_FIELDS.map((f) => (
                  <label key={f.key} className="devp-slider">
                    <span>
                      {f.label}
                      <em>{Number(spatial[f.key]).toFixed(f.step < 1 ? 2 : 0)}</em>
                    </span>
                    <input
                      type="range"
                      min={f.min}
                      max={f.max}
                      step={f.step}
                      value={Number(spatial[f.key])}
                      onChange={(e) =>
                        setSpatial((s) => ({ ...s, [f.key]: Number(e.target.value) }))
                      }
                    />
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
