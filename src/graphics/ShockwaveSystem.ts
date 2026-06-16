import * as THREE from 'three';
import { ringTexture } from '../utils/proceduralTextures';

interface Wave {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  fromScale: number;
  toScale: number;
  active: boolean;
}

/**
 * Expanding shockwave rings — camera-facing textured quads, pooled.
 * Triggered at ignition and on big impact moments.
 */
export class ShockwaveSystem {
  readonly group: THREE.Group;

  private pool: Wave[] = [];
  private texture: THREE.Texture;
  private geometry: THREE.PlaneGeometry;
  private camera: THREE.Camera;

  constructor(camera: THREE.Camera, capacity = 4) {
    this.camera = camera;
    this.group = new THREE.Group();
    this.group.name = 'shockwaves';

    this.texture = ringTexture();
    this.geometry = new THREE.PlaneGeometry(1, 1);

    for (let i = 0; i < capacity; i++) {
      const material = new THREE.MeshBasicMaterial({
        map: this.texture,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: false,
      });
      const mesh = new THREE.Mesh(this.geometry, material);
      mesh.visible = false;
      mesh.renderOrder = 15;
      this.group.add(mesh);
      this.pool.push({ mesh, material, life: 0, maxLife: 1, fromScale: 0, toScale: 1, active: false });
    }
  }

  trigger(origin: THREE.Vector3, opts?: { duration?: number; fromScale?: number; toScale?: number; color?: THREE.Color }): void {
    const wave = this.pool.find((w) => !w.active);
    if (!wave) return;

    wave.mesh.position.copy(origin);
    wave.life = opts?.duration ?? 0.7;
    wave.maxLife = wave.life;
    wave.fromScale = opts?.fromScale ?? 0.4;
    wave.toScale = opts?.toScale ?? 9;
    wave.material.color.copy(opts?.color ?? new THREE.Color('#cfe9ff'));
    wave.material.opacity = 0.9;
    wave.mesh.visible = true;
    wave.active = true;
  }

  update(dt: number): void {
    for (const w of this.pool) {
      if (!w.active) continue;
      w.life -= dt;
      if (w.life <= 0) {
        w.active = false;
        w.mesh.visible = false;
        w.material.opacity = 0;
        continue;
      }
      const t = 1 - w.life / w.maxLife;
      const eased = 1 - Math.pow(1 - t, 3); // expo-out expansion
      const scale = w.fromScale + (w.toScale - w.fromScale) * eased;
      w.mesh.scale.set(scale, scale, 1);
      w.material.opacity = (1 - t) * 0.9;
      w.mesh.quaternion.copy(this.camera.quaternion); // billboard
    }
  }

  reset(): void {
    for (const w of this.pool) {
      w.active = false;
      w.mesh.visible = false;
      w.material.opacity = 0;
    }
  }

  dispose(): void {
    this.geometry.dispose();
    this.texture.dispose();
    for (const w of this.pool) w.material.dispose();
  }
}
