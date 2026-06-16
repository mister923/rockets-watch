import * as THREE from 'three';
import { streakTexture } from '../utils/proceduralTextures';

export interface StreakBurstOptions {
  count: number;
  /** radians; 0 = horizontal left→right. Streaks get jitter around this. */
  angle: number;
  angleJitter?: number;
  speed: number;
  length?: [number, number];
  thickness?: [number, number];
  life?: [number, number];
  color?: THREE.Color;
  /** spawn region (screen-space units at the fx plane) */
  area?: { x: number; y: number; w: number; h: number };
}

interface Streak {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  active: boolean;
}

/**
 * Pooled additive light streaks. The whole pool lives in a group parented to
 * the CAMERA, so streaks are positioned in screen space (slashes, speed
 * lines, launch wind) while still being plain WebGL quads.
 */
export class StreakSystem {
  readonly group: THREE.Group;

  private pool: Streak[] = [];
  private texture: THREE.Texture;
  private geometry: THREE.PlaneGeometry;

  constructor(capacity: number) {
    this.group = new THREE.Group();
    this.group.name = 'streaks';
    // sits 10 units in front of the camera; ~8.2 world units tall at fov 45
    this.group.position.set(0, 0, -10);

    this.texture = streakTexture();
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
      mesh.renderOrder = 20;
      this.group.add(mesh);
      this.pool.push({ mesh, material, vx: 0, vy: 0, life: 0, maxLife: 1, active: false });
    }
  }

  burst(opts: StreakBurstOptions): void {
    const length = opts.length ?? [2.5, 6];
    const thickness = opts.thickness ?? [0.03, 0.1];
    const life = opts.life ?? [0.3, 0.6];
    const jitter = opts.angleJitter ?? 0.06;
    const area = opts.area ?? { x: 0, y: 0, w: 13, h: 7.5 };
    const color = opts.color ?? new THREE.Color('#ffffff');

    let spawned = 0;
    for (const s of this.pool) {
      if (spawned >= opts.count) break;
      if (s.active) continue;
      spawned++;

      const angle = opts.angle + (Math.random() - 0.5) * 2 * jitter;
      const len = length[0] + Math.random() * (length[1] - length[0]);
      const thick = thickness[0] + Math.random() * (thickness[1] - thickness[0]);
      const speed = opts.speed * (0.6 + Math.random() * 0.8);

      s.mesh.position.set(
        area.x + (Math.random() - 0.5) * area.w,
        area.y + (Math.random() - 0.5) * area.h,
        (Math.random() - 0.5) * 0.5,
      );
      s.mesh.rotation.z = angle;
      s.mesh.scale.set(len, thick, 1);
      s.vx = Math.cos(angle) * speed;
      s.vy = Math.sin(angle) * speed;
      s.life = life[0] + Math.random() * (life[1] - life[0]);
      s.maxLife = s.life;
      s.material.color.copy(color);
      s.material.opacity = 0;
      s.mesh.visible = true;
      s.active = true;
    }
  }

  update(dt: number): void {
    for (const s of this.pool) {
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        s.mesh.visible = false;
        s.material.opacity = 0;
        continue;
      }
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      const t = 1 - s.life / s.maxLife;
      // sharp attack, smooth decay
      s.material.opacity = (t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85) * 0.85;
      // stretch as they fly
      s.mesh.scale.x *= 1 + 1.5 * dt;
    }
  }

  reset(): void {
    for (const s of this.pool) {
      s.active = false;
      s.mesh.visible = false;
      s.material.opacity = 0;
    }
  }

  dispose(): void {
    this.geometry.dispose();
    this.texture.dispose();
    for (const s of this.pool) s.material.dispose();
  }
}
