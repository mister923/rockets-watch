import * as THREE from 'three';
import { softParticleTexture } from '../utils/proceduralTextures';

export interface SparkBurstOptions {
  count: number;
  origin: THREE.Vector3;
  /** base speed, units/s */
  speed: number;
  spread: number;
  gravity?: number;
  life?: [number, number];
  size?: [number, number];
  color?: THREE.Color;
  /** bias velocities along this direction (normalized) */
  direction?: THREE.Vector3;
}

/**
 * Pooled CPU-simulated point sparks/embers, additive-blended.
 * One system handles bursts (pre-hit hits, stat slams, ignition) and a
 * low continuous ember drizzle during HOLD.
 */
export class SparkSystem {
  readonly points: THREE.Points;

  private capacity: number;
  private positions: Float32Array;
  private velocities: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private sizes: Float32Array;
  private colors: Float32Array;
  private gravity: Float32Array;
  private cursor = 0;

  private geometry: THREE.BufferGeometry;
  private material: THREE.ShaderMaterial;
  private texture: THREE.Texture;

  /** continuous emission rate (particles/sec); 0 = bursts only */
  emissionRate = 0;
  emissionOrigin = new THREE.Vector3();
  emissionColor = new THREE.Color('#ffb56b');
  private emitAccumulator = 0;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.positions = new Float32Array(capacity * 3);
    this.velocities = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.sizes = new Float32Array(capacity);
    this.colors = new Float32Array(capacity * 3);
    this.gravity = new Float32Array(capacity);

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3));
    this.geometry.setAttribute('aLife', new THREE.BufferAttribute(this.life, 1));

    this.texture = softParticleTexture();
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uMap: { value: this.texture },
        uPixelsPerUnit: { value: 400 },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aLife;
        attribute vec3 aColor;
        uniform float uPixelsPerUnit;
        varying float vLife;
        varying vec3 vColor;
        void main() {
          vLife = aLife;
          vColor = aColor;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uPixelsPerUnit / max(0.1, -mv.z);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying float vLife;
        varying vec3 vColor;
        void main() {
          if (vLife <= 0.0) discard;
          vec4 tex = texture2D(uMap, gl_PointCoord);
          float fade = smoothstep(0.0, 0.25, vLife);
          gl_FragColor = vec4(vColor, tex.a * fade);
        }
      `,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
  }

  burst(opts: SparkBurstOptions): void {
    const life = opts.life ?? [0.35, 0.9];
    const size = opts.size ?? [0.02, 0.07];
    const color = opts.color ?? new THREE.Color('#ffd9a0');
    const dir = opts.direction;

    for (let i = 0; i < opts.count; i++) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;

      const i3 = idx * 3;
      this.positions[i3] = opts.origin.x + (Math.random() - 0.5) * 0.1;
      this.positions[i3 + 1] = opts.origin.y + (Math.random() - 0.5) * 0.1;
      this.positions[i3 + 2] = opts.origin.z + (Math.random() - 0.5) * 0.1;

      // random direction in sphere, optionally biased
      let vx = (Math.random() - 0.5) * 2;
      let vy = (Math.random() - 0.5) * 2;
      let vz = (Math.random() - 0.5) * 2;
      const len = Math.hypot(vx, vy, vz) || 1;
      vx /= len;
      vy /= len;
      vz /= len;
      if (dir) {
        vx = vx * opts.spread + dir.x;
        vy = vy * opts.spread + dir.y;
        vz = vz * opts.spread + dir.z;
      } else {
        vx *= opts.spread;
        vy *= opts.spread;
        vz *= opts.spread;
      }
      const speed = opts.speed * (0.4 + Math.random() * 0.8);
      this.velocities[i3] = vx * speed;
      this.velocities[i3 + 1] = vy * speed;
      this.velocities[i3 + 2] = vz * speed;

      const lf = life[0] + Math.random() * (life[1] - life[0]);
      this.life[idx] = lf;
      this.maxLife[idx] = lf;
      this.sizes[idx] = size[0] + Math.random() * (size[1] - size[0]);
      this.gravity[idx] = opts.gravity ?? 2.2;

      // hot-white at birth, tinted toward color handled by fade in shader
      this.colors[i3] = Math.min(1.5, color.r + 0.4);
      this.colors[i3 + 1] = Math.min(1.5, color.g + 0.3);
      this.colors[i3 + 2] = color.b;
    }
  }

  update(dt: number): void {
    // continuous emission
    if (this.emissionRate > 0) {
      this.emitAccumulator += dt * this.emissionRate;
      const n = Math.floor(this.emitAccumulator);
      if (n > 0) {
        this.emitAccumulator -= n;
        this.burst({
          count: n,
          origin: this.emissionOrigin,
          speed: 0.7,
          spread: 0.8,
          gravity: 0.5,
          life: [0.6, 1.6],
          size: [0.015, 0.045],
          color: this.emissionColor,
        });
      }
    }

    for (let i = 0; i < this.capacity; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const i3 = i * 3;
      this.velocities[i3 + 1] -= this.gravity[i] * dt;
      // drag
      this.velocities[i3] *= 1 - 0.9 * dt;
      this.velocities[i3 + 1] *= 1 - 0.4 * dt;
      this.velocities[i3 + 2] *= 1 - 0.9 * dt;
      this.positions[i3] += this.velocities[i3] * dt;
      this.positions[i3 + 1] += this.velocities[i3 + 1] * dt;
      this.positions[i3 + 2] += this.velocities[i3 + 2] * dt;
    }

    (this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aLife as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
  }

  setPixelsPerUnit(value: number): void {
    this.material.uniforms.uPixelsPerUnit.value = value;
  }

  reset(): void {
    this.life.fill(0);
    this.emissionRate = 0;
    (this.geometry.attributes.aLife as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
  }
}

/**
 * Gentle floating atmosphere dust around the hero rocket — low alpha,
 * additive, slowly drifting. Active from whip-in through hold.
 */
export class AtmosphereSystem {
  readonly points: THREE.Points;
  intensity = 0; // 0..1, animated by the controller

  private capacity: number;
  private geometry: THREE.BufferGeometry;
  private material: THREE.ShaderMaterial;
  private texture: THREE.Texture;
  private seeds: Float32Array;
  private basePositions: Float32Array;
  private time = 0;

  constructor(capacity: number, color: THREE.Color) {
    this.capacity = capacity;
    const positions = new Float32Array(capacity * 3);
    this.basePositions = new Float32Array(capacity * 3);
    this.seeds = new Float32Array(capacity);
    const sizes = new Float32Array(capacity);

    for (let i = 0; i < capacity; i++) {
      const i3 = i * 3;
      this.basePositions[i3] = (Math.random() - 0.5) * 7;
      this.basePositions[i3 + 1] = (Math.random() - 0.5) * 5.5;
      this.basePositions[i3 + 2] = (Math.random() - 0.5) * 3 - 0.5;
      positions[i3] = this.basePositions[i3];
      positions[i3 + 1] = this.basePositions[i3 + 1];
      positions[i3 + 2] = this.basePositions[i3 + 2];
      this.seeds[i] = Math.random() * Math.PI * 2;
      sizes[i] = 0.015 + Math.random() * 0.05;
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    this.geometry.setAttribute('aSeed', new THREE.BufferAttribute(this.seeds, 1));

    this.texture = softParticleTexture();
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uMap: { value: this.texture },
        uPixelsPerUnit: { value: 400 },
        uIntensity: { value: 0 },
        uTime: { value: 0 },
        uColor: { value: color.clone() },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aSeed;
        uniform float uPixelsPerUnit;
        uniform float uTime;
        varying float vTwinkle;
        void main() {
          vTwinkle = 0.5 + 0.5 * sin(uTime * (0.6 + fract(aSeed) * 1.2) + aSeed * 7.0);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uPixelsPerUnit / max(0.1, -mv.z);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform float uIntensity;
        uniform vec3 uColor;
        varying float vTwinkle;
        void main() {
          vec4 tex = texture2D(uMap, gl_PointCoord);
          gl_FragColor = vec4(uColor, tex.a * uIntensity * (0.25 + 0.45 * vTwinkle));
        }
      `,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  setColor(color: THREE.Color): void {
    (this.material.uniforms.uColor.value as THREE.Color).copy(color);
  }

  update(dt: number): void {
    this.time += dt;
    this.material.uniforms.uTime.value = this.time;
    this.material.uniforms.uIntensity.value = this.intensity;
    if (this.intensity <= 0.001) return;

    const positions = this.geometry.attributes.position as THREE.BufferAttribute;
    const arr = positions.array as Float32Array;
    for (let i = 0; i < this.capacity; i++) {
      const i3 = i * 3;
      const seed = this.seeds[i];
      arr[i3] = this.basePositions[i3] + Math.sin(this.time * 0.25 + seed) * 0.35;
      arr[i3 + 1] = this.basePositions[i3 + 1] + Math.sin(this.time * 0.18 + seed * 2.0) * 0.3;
      arr[i3 + 2] = this.basePositions[i3 + 2] + Math.cos(this.time * 0.2 + seed) * 0.2;
    }
    positions.needsUpdate = true;
  }

  setPixelsPerUnit(value: number): void {
    this.material.uniforms.uPixelsPerUnit.value = value;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
  }
}
