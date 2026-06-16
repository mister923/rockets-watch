import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/**
 * Broadcast studio lighting for the rocket 3D graphics: a PMREM environment for
 * crisp PBR reflections plus a classic key / fill / rim three-point rig and a
 * soft top kicker. Transparent-friendly (no background) so it composites over
 * OBS. Returns a disposer.
 */
export function setupStudio(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  opts: { accent?: string; intensity?: number } = {},
): () => void {
  const intensity = opts.intensity ?? 1;
  const accent = new THREE.Color(opts.accent ?? '#7fc7ff');

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new RoomEnvironment();
  const env = pmrem.fromScene(envScene, 0.04);
  scene.environment = env.texture;

  const key = new THREE.DirectionalLight(0xffffff, 2.6 * intensity);
  key.position.set(4, 6, 7);
  const fill = new THREE.DirectionalLight(0xcfe0ff, 0.9 * intensity);
  fill.position.set(-6, 1, 4);
  const rim = new THREE.DirectionalLight(accent.getHex(), 2.2 * intensity);
  rim.position.set(-3, 4, -8);
  const topKick = new THREE.DirectionalLight(0xffffff, 0.8 * intensity);
  topKick.position.set(0, 10, -2);
  const ambient = new THREE.AmbientLight(0x404a5c, 0.6);

  scene.add(key, fill, rim, topKick, ambient);

  return () => {
    scene.remove(key, fill, rim, topKick, ambient);
    env.texture.dispose();
    pmrem.dispose();
    if (scene.environment) {
      scene.environment = null;
    }
  };
}

/**
 * Skin material — brushed metallic composite that catches the rig. `shine`
 * (0..1, from the OpenRocket appearance) maps to glossiness; default semi-gloss.
 */
export function skinMaterial(color = '#c2cede', shine?: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    metalness: 0.5,
    roughness: shine != null ? Math.min(0.9, Math.max(0.12, 1 - shine)) : 0.32,
    envMapIntensity: 1.1,
  });
}

/** Internal-component material — matte, lit, colour-coded by part type. */
export function partMaterial(color: string): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    metalness: 0.35,
    roughness: 0.55,
    envMapIntensity: 0.8,
  });
}
