import * as THREE from 'three';

/**
 * Recursively dispose geometries, materials and textures under an object.
 * Call whenever a model is replaced or a system torn down — repeated cueing
 * must not leak GPU resources.
 */
export function disposeThreeObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const material = (mesh as THREE.Mesh).material;
    if (Array.isArray(material)) {
      material.forEach(disposeMaterial);
    } else if (material) {
      disposeMaterial(material);
    }
  });
}

function disposeMaterial(material: THREE.Material): void {
  for (const value of Object.values(material) as unknown[]) {
    if (value instanceof THREE.Texture) value.dispose();
  }
  material.dispose();
}
