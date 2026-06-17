// ─────────────────────────────────────────────────────────────────────────────
// setup-layouts.mjs — build animated super-source layout scenes in OBS.
//
// Reads layouts.config.mjs and, over obs-websocket, creates one scene per layout
// with every shared source placed at its box. Idempotent: re-run any time after
// editing the config to update geometry / URLs / devices in place.
//
//   node setup-layouts.mjs              # apply to the running OBS
//   node setup-layouts.mjs --dry-run    # print the plan, don't connect
//
// Connection (env, optional):
//   OBS_WS_URL       default ws://127.0.0.1:4455
//   OBS_WS_PASSWORD  default '' (set if you gave the WebSocket server a password)
//
// One-time OBS prerequisites (see README.md):
//   1. Install the Move plugin (exeldro) matching your OBS version.
//   2. Tools → WebSocket Server Settings → enable.
//   3. Scene Transitions dock → + → Move  (obs-websocket cannot create a transition).
// ─────────────────────────────────────────────────────────────────────────────

import OBSWebSocket from 'obs-websocket-js';
import {
  CANVAS,
  SOURCES,
  LAYOUTS,
  DEFAULT_SCENE,
  MOVE,
  CAMS,
} from './layouts.config.mjs';

const DRY_RUN = process.argv.includes('--dry-run');
const URL = process.env.OBS_WS_URL || 'ws://127.0.0.1:4455';
const PASSWORD = process.env.OBS_WS_PASSWORD || '';

// OBS_ALIGN_TOP(4) | OBS_ALIGN_LEFT(1)
const ALIGN_TOP_LEFT = 5;

const log = (...a) => console.log(...a);
const warn = (...a) => console.warn('⚠ ', ...a);

// Build an obs-websocket sceneItemTransform for an item spec.
function transformFor(item) {
  const [x, y, w, h] = item.full ? [0, 0, CANVAS.w, CANVAS.h] : item.box;
  return {
    positionX: x,
    positionY: y,
    alignment: ALIGN_TOP_LEFT,
    boundsType: item.fit === 'contain' ? 'OBS_BOUNDS_SCALE_INNER' : 'OBS_BOUNDS_SCALE_OUTER',
    boundsWidth: w,
    boundsHeight: h,
    cropLeft: 0,
    cropRight: 0,
    cropTop: 0,
    cropBottom: 0,
    rotation: 0,
  };
}

function printPlan() {
  log('\nPlanned layouts (canvas %d×%d):\n', CANVAS.w, CANVAS.h);
  for (const [scene, items] of Object.entries(LAYOUTS)) {
    log(`▸ ${scene}`);
    items.forEach((it, i) => {
      const t = transformFor(it);
      const rect = it.full ? 'full 1920×1080' : `${t.boundsWidth}×${t.boundsHeight} @ (${t.positionX},${t.positionY})`;
      log(`    [z${i}] ${it.source.padEnd(12)} ${rect}  ${t.boundsType.replace('OBS_BOUNDS_', '')}`);
    });
    log('');
  }
  log('Sources:');
  for (const [name, def] of Object.entries(SOURCES)) {
    const detail =
      def.kind === 'browser_source' ? def.settings.url :
      def.kind === 'v4l2_input' ? def.settings.device_id :
      def.kind;
    log(`  • ${name.padEnd(12)} ${def.kind.padEnd(16)} ${detail}`);
  }
}

// OBS answers the websocket before it has finished loading; poll GetVersion
// until it stops returning 207 ("not ready").
async function waitUntilReady(obs, tries = 60) {
  for (let i = 0; i < tries; i++) {
    try {
      const { obsVersion } = await obs.call('GetVersion');
      return obsVersion;
    } catch (e) {
      if (e.code === 207 || /not ready/i.test(e.message || '')) {
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }
      throw e;
    }
  }
  throw new Error('OBS did not become ready (still 207 after waiting).');
}

async function main() {
  if (DRY_RUN) {
    printPlan();
    log('\n(dry run — nothing sent to OBS)');
    return;
  }

  const obs = new OBSWebSocket();
  try {
    await obs.connect(URL, PASSWORD, { rpcVersion: 1 });
  } catch (e) {
    warn(`Could not connect to OBS at ${URL}.`);
    warn('Start OBS, then Tools → WebSocket Server Settings → Enable WebSocket server.');
    warn('If you set a password, run with OBS_WS_PASSWORD=yourpass node setup-layouts.mjs');
    warn(`(${e.message || e})`);
    process.exitCode = 1;
    return;
  }

  const obsVersion = await waitUntilReady(obs);
  log(`Connected to OBS ${obsVersion}.`);

  // — Validate the source kinds this OBS build actually supports —
  const { inputKinds } = await obs.call('GetInputKindList');
  for (const def of Object.values(SOURCES)) {
    if (!inputKinds.includes(def.kind)) {
      warn(`This OBS build does not list input kind "${def.kind}". Available: ${inputKinds.join(', ')}`);
    }
  }

  // — 1. Ensure every layout scene exists —
  const { scenes } = await obs.call('GetSceneList');
  const existingScenes = new Set(scenes.map((s) => s.sceneName));
  for (const scene of Object.keys(LAYOUTS)) {
    if (!existingScenes.has(scene)) {
      await obs.call('CreateScene', { sceneName: scene });
      log(`+ scene  ${scene}`);
    }
  }

  // For each source, the first layout scene that uses it (anchor for CreateInput).
  const anchorScene = {};
  for (const [scene, items] of Object.entries(LAYOUTS)) {
    for (const it of items) if (!(it.source in anchorScene)) anchorScene[it.source] = scene;
  }

  // — 2. Ensure every input exists with current settings —
  const { inputs } = await obs.call('GetInputList');
  const existingInputs = new Set(inputs.map((i) => i.inputName));
  for (const [name, def] of Object.entries(SOURCES)) {
    if (existingInputs.has(name)) {
      await obs.call('SetInputSettings', { inputName: name, inputSettings: def.settings, overlay: true });
      log(`= input  ${name} (settings updated)`);
    } else {
      await obs.call('CreateInput', {
        sceneName: anchorScene[name],
        inputName: name,
        inputKind: def.kind,
        inputSettings: def.settings,
        sceneItemEnabled: true,
      });
      log(`+ input  ${name} (${def.kind})`);
    }
  }

  // — 2b. Sanity-check webcam device ids against what OBS sees —
  await checkWebcamDevices(obs);

  // — 3. Reconcile each scene's items, transforms and z-order —
  for (const [scene, items] of Object.entries(LAYOUTS)) {
    await reconcileScene(obs, scene, items);
    log(`✓ layout ${scene}`);
  }

  // — 4. Make Move the active transition (if present) —
  await selectMoveTransition(obs);

  // — 5. Activate the default scene —
  await obs.call('SetCurrentProgramScene', { sceneName: DEFAULT_SCENE });
  log(`\nDone. Active scene: ${DEFAULT_SCENE}`);
  log('Switch between the "Layout — …" scenes to see the animated transitions.');

  await obs.disconnect();
}

// Compare configured cam device_ids with the devices OBS enumerates, and warn.
async function checkWebcamDevices(obs) {
  const camNames = Object.entries(SOURCES)
    .filter(([, d]) => d.kind === 'v4l2_input')
    .map(([n]) => n);
  if (!camNames.length) return;
  try {
    const { propertyItems } = await obs.call('GetInputPropertiesListPropertyItems', {
      inputName: camNames[0],
      propertyName: 'device_id',
    });
    const available = propertyItems.map((p) => ({ name: p.itemName, id: p.itemValue }));
    log('\nWebcam devices OBS can see:');
    available.forEach((d) => log(`  • ${d.id}  (${d.name})`));
    const ids = new Set(available.map((d) => d.id));
    for (const [key, dev] of Object.entries(CAMS)) {
      if (!ids.has(dev)) {
        warn(`Configured ${key}="${dev}" is not in OBS's device list — that source may be black.`);
        warn(`  Edit CAMS in layouts.config.mjs to one of the ids above, then re-run.`);
      }
    }
    log('');
  } catch (e) {
    warn(`Could not enumerate webcam devices (${e.message || e}). Trusting config values.`);
  }
}

async function reconcileScene(obs, scene, items) {
  const desired = items.map((it) => it.source);
  const { sceneItems } = await obs.call('GetSceneItemList', { sceneName: scene });

  // Remove items that shouldn't be in this layout.
  for (const si of sceneItems) {
    if (!desired.includes(si.sourceName)) {
      await obs.call('RemoveSceneItem', { sceneName: scene, sceneItemId: si.sceneItemId });
    }
  }

  // Ensure + transform each desired item; collect ids in z-order (bottom→top).
  const idsInOrder = [];
  for (const it of items) {
    let id = sceneItems.find((si) => si.sourceName === it.source)?.sceneItemId;
    if (id == null) {
      const res = await obs.call('CreateSceneItem', { sceneName: scene, sourceName: it.source });
      id = res.sceneItemId;
    }
    await obs.call('SetSceneItemTransform', { sceneName: scene, sceneItemId: id, sceneItemTransform: transformFor(it) });
    await obs.call('SetSceneItemEnabled', { sceneName: scene, sceneItemId: id, sceneItemEnabled: true });
    idsInOrder.push(id);
  }

  // Apply z-order: index 0 = bottom of the stack.
  for (let i = 0; i < idsInOrder.length; i++) {
    await obs.call('SetSceneItemIndex', { sceneName: scene, sceneItemId: idsInOrder[i], sceneItemIndex: i });
  }
}

async function selectMoveTransition(obs) {
  const { transitions, currentSceneTransitionName } = await obs.call('GetSceneTransitionList');
  const move = transitions.find((t) => t.transitionKind === 'move_transition');
  if (!move) {
    warn('No Move transition found. Layout switches will HARD-CUT until you add one:');
    warn('  Scene Transitions dock → + → Move → set Duration ~400ms, Easing In/Out.');
    return;
  }
  if (currentSceneTransitionName !== move.transitionName) {
    await obs.call('SetCurrentSceneTransition', { transitionName: move.transitionName });
  }
  try {
    await obs.call('SetCurrentSceneTransitionDuration', { transitionDuration: MOVE.durationMs });
  } catch { /* duration may be fixed by the transition; ignore */ }
  log(`✓ Move transition active ("${move.transitionName}", ${MOVE.durationMs}ms)`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
