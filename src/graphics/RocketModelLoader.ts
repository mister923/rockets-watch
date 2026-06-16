import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ModelSource } from '../cue/cueTypes';
import { fitModelToBounds } from '../utils/fitModelToBounds';

/** Height (world units) the fitted hero model is normalized to. */
export const HERO_MODEL_SIZE = 4.2;

const loader = new GLTFLoader();

/**
 * Load a .glb/.gltf rocket from a URL or base64 payload (control-page file
 * upload), auto-center + auto-fit it, and give materials a broadcast-friendly
 * metallic boost. Throws on failure — callers fall back to the placeholder.
 */
export async function loadRocketModel(source: ModelSource): Promise<THREE.Group> {
  let scene: THREE.Group;

  if (source.dataB64) {
    const binary = atob(source.dataB64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const gltf = await loader.parseAsync(bytes.buffer, '');
    scene = gltf.scene;
  } else if (source.url) {
    const gltf = await loader.loadAsync(source.url);
    scene = gltf.scene;
  } else {
    throw new Error('ModelSource has neither url nor dataB64');
  }

  boostMaterials(scene);
  return fitModelToBounds(scene, HERO_MODEL_SIZE);
}

/**
 * CAD exports often come in with flat default materials. Nudge them toward
 * the glossy broadcast look without stomping intentional texturing.
 */
function boostMaterials(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of materials) {
      const std = mat as THREE.MeshStandardMaterial;
      if (std.isMeshStandardMaterial) {
        if (!std.map) {
          std.metalness = Math.max(std.metalness, 0.6);
          std.roughness = Math.min(std.roughness, 0.4);
        }
        std.envMapIntensity = 1.2;
      }
    }
  });
}
