import * as THREE from 'three';

/**
 * Auto-center a loaded model on its bounding-box center and scale it so its
 * largest dimension equals targetSize. CAD exports arrive at every imaginable
 * unit scale — this normalizes them into the hero frame.
 *
 * Returns the wrapper group; add orientation offsets / scale overrides on top.
 */
export function fitModelToBounds(model: THREE.Object3D, targetSize: number): THREE.Group {
  const wrapper = new THREE.Group();

  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const scale = targetSize / maxDim;

  model.position.sub(center); // recenter on origin
  wrapper.scale.setScalar(scale);
  wrapper.add(model);

  return wrapper;
}
