import * as THREE from 'three';
import { disposeThreeObject } from '../utils/disposeThreeObject';

interface Ghost {
  group: THREE.Group;
  material: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  active: boolean;
}

/**
 * Motion-blur-style ghost copies of the hero rocket, spawned at intervals
 * during high-speed movement (whip-in, launch-out). Each ghost is a one-
 * material additive silhouette clone of the current model, pooled + faded.
 */
export class GhostTrail {
  readonly group: THREE.Group;

  private ghosts: Ghost[] = [];
  private capacity: number;
  private color = new THREE.Color('#00e5ff');
  private spawnAccumulator = 0;

  /** ghosts/sec while emitting (set >0 during fast moves) */
  emissionRate = 0;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.group = new THREE.Group();
    this.group.name = 'ghost-trail';
  }

  setColor(color: THREE.Color): void {
    this.color.copy(color);
    for (const g of this.ghosts) g.material.color.copy(color);
  }

  /** Rebuild the ghost pool from the current hero model (call on model swap). */
  buildFromModel(model: THREE.Object3D): void {
    this.clearPool();
    for (let i = 0; i < this.capacity; i++) {
      const material = new THREE.MeshBasicMaterial({
        color: this.color,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const clone = new THREE.Group();
      model.updateWorldMatrix(true, true);
      model.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        const ghostMesh = new THREE.Mesh(mesh.geometry, material); // geometry shared
        mesh.updateWorldMatrix(true, false);
        ghostMesh.matrixAutoUpdate = false;
        // store mesh transform relative to the model root
        ghostMesh.matrix
          .copy(model.matrixWorld)
          .invert()
          .multiply(mesh.matrixWorld);
        clone.add(ghostMesh);
      });
      clone.visible = false;
      this.group.add(clone);
      this.ghosts.push({ group: clone, material, life: 0, maxLife: 0.35, active: false });
    }
  }

  /** Stamp a ghost at the model's current world transform. */
  spawn(model: THREE.Object3D, life = 0.35): void {
    const ghost = this.ghosts.find((g) => !g.active);
    if (!ghost) return;
    model.updateWorldMatrix(true, false);
    model.matrixWorld.decompose(ghost.group.position, ghost.group.quaternion, ghost.group.scale);
    ghost.life = life;
    ghost.maxLife = life;
    ghost.material.opacity = 0.4;
    ghost.group.visible = true;
    ghost.active = true;
  }

  /** Call each frame with the live model; emits at emissionRate. */
  update(dt: number, model: THREE.Object3D | null): void {
    if (this.emissionRate > 0 && model) {
      this.spawnAccumulator += dt * this.emissionRate;
      if (this.spawnAccumulator >= 1) {
        this.spawnAccumulator = 0;
        this.spawn(model);
      }
    }
    for (const g of this.ghosts) {
      if (!g.active) continue;
      g.life -= dt;
      if (g.life <= 0) {
        g.active = false;
        g.group.visible = false;
        g.material.opacity = 0;
        continue;
      }
      g.material.opacity = (g.life / g.maxLife) * 0.4;
    }
  }

  reset(): void {
    this.emissionRate = 0;
    this.spawnAccumulator = 0;
    for (const g of this.ghosts) {
      g.active = false;
      g.group.visible = false;
      g.material.opacity = 0;
    }
  }

  private clearPool(): void {
    for (const g of this.ghosts) {
      this.group.remove(g.group);
      // geometries are shared with the live model — only dispose materials
      g.material.dispose();
    }
    this.ghosts = [];
  }

  dispose(): void {
    this.clearPool();
    disposeThreeObject(this.group);
  }
}
