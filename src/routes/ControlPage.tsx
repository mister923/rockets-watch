import { useEffect, useRef, useState } from 'react';
import type {
  BackgroundMode,
  CueMessage,
  PerformanceMode,
  TeamData,
} from '../cue/cueTypes';
import { getCueBus, type WsStatus } from '../cue/CueBus';
import { SAMPLE_TEAMS } from '../data/sampleTeams';

const BG_MODES: BackgroundMode[] = [
  'transparent',
  'chroma-green',
  'chroma-magenta',
  'dev-dark',
  'dev-gradient',
];

/**
 * /control — operator panel. Practical, fast, hard to mis-cue.
 * Sends typed commands over the cue bus; shows overlay state telemetry.
 */
export function ControlPage() {
  const bus = useRef(getCueBus());
  const [team, setTeam] = useState<TeamData>({ ...SAMPLE_TEAMS[0] });
  const [presetId, setPresetId] = useState(SAMPLE_TEAMS[0].id);
  const [rotation, setRotation] = useState({ x: 0, y: 0, z: 0 });
  const [scale, setScale] = useState(1);
  const [bgMode, setBgMode] = useState<BackgroundMode>('transparent');
  const [perfMode, setPerfMode] = useState<PerformanceMode>('quality');
  const [guides, setGuides] = useState(false);
  const [overlayState, setOverlayState] = useState('—');
  const [lastCommand, setLastCommand] = useState('—');
  const [wsStatus, setWsStatus] = useState<WsStatus>('connecting');

  // Cues sent before the relay connects are dropped, so ask for the overlay's state once it has.
  useEffect(() => {
    if (wsStatus === 'connected') bus.current.send({ type: 'PING' });
  }, [wsStatus]);

  useEffect(() => {
    const b = bus.current;
    const unsub = b.subscribe((msg) => {
      if (msg.type === 'GRAPHIC_REPORT') {
        const intro = msg.payload.layers.find((l) => l.templateId === 'rocket-intro');
        setOverlayState(intro ? { in: 'COMING IN', hold: 'ON AIR', out: 'GOING OUT' }[intro.phase] ?? 'ON AIR' : 'OFF AIR');
      }
    });
    b.send({ type: 'PING' });
    const statusTimer = setInterval(() => setWsStatus(b.wsStatus()), 1000);
    return () => {
      unsub();
      clearInterval(statusTimer);
    };
  }, []);

  const send = (msg: CueMessage) => {
    bus.current.send(msg);
    setLastCommand(msg.type);
  };

  const currentTeam = (): TeamData => ({
    ...team,
    modelRotation: rotation,
    modelScale: scale,
  });

  const applyTeam = () => send({ type: 'LOAD_TEAM', payload: currentTeam() });

  const playIntro = () => {
    send({ type: 'LOAD_TEAM', payload: currentTeam() });
    send({ type: 'PLAY_INTRO', payload: { teamId: team.id } });
  };

  const selectPreset = (id: string) => {
    setPresetId(id);
    const preset = SAMPLE_TEAMS.find((t) => t.id === id);
    if (preset) {
      setTeam({ ...preset });
      setRotation(preset.modelRotation ?? { x: 0, y: 0, z: 0 });
      setScale(preset.modelScale ?? 1);
    }
  };

  const field = (key: keyof TeamData, value: string) =>
    setTeam((t) => ({ ...t, [key]: value }));

  const onModelFile = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const dataB64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
      send({
        type: 'SET_MODEL',
        payload: { name: file.name, dataB64, rotation, scale },
      });
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="control-page">
      <header className="control-header">
        <h1>ROCKET BROADCAST — CONTROL</h1>
        <div className="status-row">
          <span className="status-pill">ROCKET INTRO: {overlayState}</span>
          <span className="status-pill">LAST CUE: {lastCommand}</span>
          <span className={`status-pill ws-${wsStatus}`}>WS: {wsStatus.toUpperCase()}</span>
        </div>
      </header>

      <div className="cue-buttons">
        <button className="cue-btn cue-play" onClick={playIntro}>
          ▶ PLAY INTRO
        </button>
        <button className="cue-btn cue-hold" onClick={() => send({ type: 'HOLD' })}>
          ■ HOLD
        </button>
        <button className="cue-btn cue-launch" onClick={() => send({ type: 'PLAY_LAUNCH_OUT' })}>
          ▲ LAUNCH OUT
        </button>
        <button className="cue-btn cue-reset" onClick={() => send({ type: 'RESET' })}>
          ✕ RESET
        </button>
      </div>

      <div className="control-grid">
        <section className="control-card">
          <h2>Team</h2>
          <label>
            Preset
            <select value={presetId} onChange={(e) => selectPreset(e.target.value)}>
              {SAMPLE_TEAMS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.teamName}
                </option>
              ))}
            </select>
          </label>
          <label>
            Team name
            <input value={team.teamName} onChange={(e) => field('teamName', e.target.value)} />
          </label>
          <label>
            School / university
            <input value={team.schoolName} onChange={(e) => field('schoolName', e.target.value)} />
          </label>
          <label>
            Rocket name
            <input value={team.rocketName} onChange={(e) => field('rocketName', e.target.value)} />
          </label>
          <div className="field-row">
            <label>
              Target altitude
              <input
                value={team.targetAltitude}
                onChange={(e) => field('targetAltitude', e.target.value)}
              />
            </label>
            <label>
              Altitude label
              <input
                value={team.altitudeLabel}
                onChange={(e) => field('altitudeLabel', e.target.value)}
              />
            </label>
          </div>
          <div className="field-row">
            <label>
              Motor class
              <input value={team.motorClass} onChange={(e) => field('motorClass', e.target.value)} />
            </label>
            <label>
              Launch window (kicker)
              <input value={team.launchWindow ?? ''} onChange={(e) => field('launchWindow', e.target.value)} />
            </label>
          </div>
          <label>
            Division
            <input
              value={team.division}
              onChange={(e) => field('division', e.target.value)}
            />
          </label>
          <div className="field-row colors">
            <label>
              Primary
              <input
                type="color"
                value={team.primaryColor}
                onChange={(e) => field('primaryColor', e.target.value)}
              />
            </label>
            <label>
              Secondary
              <input
                type="color"
                value={team.secondaryColor}
                onChange={(e) => field('secondaryColor', e.target.value)}
              />
            </label>
            <label>
              Accent
              <input
                type="color"
                value={team.accentColor}
                onChange={(e) => field('accentColor', e.target.value)}
              />
            </label>
          </div>
          <button className="apply-btn" onClick={applyTeam}>
            APPLY TEAM TO OVERLAY
          </button>
        </section>

        <section className="control-card">
          <h2>Rocket model</h2>
          <label>
            Model URL (.glb / .gltf — empty = placeholder)
            <input
              value={team.modelUrl ?? ''}
              placeholder="/models/my-rocket.glb"
              onChange={(e) => field('modelUrl', e.target.value)}
            />
          </label>
          <label>
            Upload model file
            <input
              type="file"
              accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
              onChange={(e) => onModelFile(e.target.files?.[0] ?? null)}
            />
          </label>
          <div className="field-row">
            {(['x', 'y', 'z'] as const).map((axis) => (
              <label key={axis}>
                Rot {axis.toUpperCase()}°
                <input
                  type="number"
                  step={15}
                  value={rotation[axis]}
                  onChange={(e) =>
                    setRotation((r) => ({ ...r, [axis]: Number(e.target.value) || 0 }))
                  }
                />
              </label>
            ))}
          </div>
          <label>
            Scale ×{scale.toFixed(2)}
            <input
              type="range"
              min={0.2}
              max={3}
              step={0.05}
              value={scale}
              onChange={(e) => setScale(Number(e.target.value))}
            />
          </label>
          <button
            className="apply-btn"
            onClick={() =>
              send({
                type: 'SET_MODEL',
                payload: { name: team.modelUrl || 'placeholder', url: team.modelUrl, rotation, scale },
              })
            }
          >
            APPLY MODEL
          </button>
        </section>

        <section className="control-card">
          <h2>Output</h2>
          <label>
            Background mode
            <select
              value={bgMode}
              onChange={(e) => {
                const mode = e.target.value as BackgroundMode;
                setBgMode(mode);
                send({ type: 'SET_BACKGROUND_MODE', payload: { mode } });
              }}
            >
              {BG_MODES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={perfMode === 'performance'}
              onChange={(e) => {
                const mode: PerformanceMode = e.target.checked ? 'performance' : 'quality';
                setPerfMode(mode);
                send({ type: 'SET_PERFORMANCE_MODE', payload: { mode } });
              }}
            />
            Performance mode (reduced particles / DPR)
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={guides}
              onChange={(e) => {
                setGuides(e.target.checked);
                send({ type: 'TOGGLE_SAFE_GUIDES', payload: { visible: e.target.checked } });
              }}
            />
            Safe-area guides
          </label>
          <p className="hint">
            OBS Browser Source URL: <code>{`${window.location.origin}/overlay`}</code>
            <br />
            1920×1080 · transparent. If cues don&apos;t reach OBS, check the WS pill above —
            the relay runs inside <code>npm run dev</code> / <code>npm run preview</code>.
          </p>
        </section>
      </div>
    </div>
  );
}
