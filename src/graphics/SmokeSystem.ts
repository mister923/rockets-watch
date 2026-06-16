import * as THREE from 'three';
import { smokePuffTexture } from '../utils/proceduralTextures';

/**
 * CPU-simulated billowing smoke — point sprites with per-particle rotation,
 * growth and fade handled in a custom shader. Normal (non-additive) blending
 * so the smoke reads as volume against any broadcast background.
 */
export class SmokeSystem {
  readonly points: THREE.Points;

  /** continuous emission rate (puffs/sec) */
  emissionRate = 0;
  emissionOrigin = new THREE.Vector3();
  /** base drift applied to fresh puffs (units/s) */
  emissionVelocity = new THREE.Vector3(0, 0.6, 0);

  private capacity: number;
  private positions: Float32Array;
  private velocities: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private sizes: Float32Array;
  private growth: Float32Array;
  private rotations: Float32Array;
  private rotSpeeds: Float32Array;
  private alphas: Float32Array;
  private baseAlphas: Float32Array;
  private cursor = 0;
  private emitAccumulator = 0;

  private geometry: THREE.BufferGeometry;
  private material: THREE.ShaderMaterial;
  private texture: THREE.Texture;

  constructor(capacity: number) {
    this.capacity = capacity;
    this.positions = new Float32Array(capacity * 3);
    this.velocities = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.sizes = new Float32Array(capacity);
    this.growth = new Float32Array(capacity);
    this.rotations = new Float32Array(capacity);
    this.rotSpeeds = new Float32Array(capacity);
    this.alphas = new Float32Array(capacity);
    this.baseAlphas = new Float32Array(capacity);

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    this.geometry.setAttribute('aRot', new THREE.BufferAttribute(this.rotations, 1));
    this.geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));

    this.texture = smokePuffTexture(128, 7);
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uMap: { value: this.texture },
        uPixelsPerUnit: { value: 400 },
        uColor: { value: new THREE.Color(0.82, 0.83, 0.86) },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aRot;
        attribute float aAlpha;
        uniform float uPixelsPerUnit;
        varying float vAlpha;
        varying float vRot;
        void main() {
          vAlpha = aAlpha;
          vRot = aRot;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uPixelsPerUnit / max(0.1, -mv.z);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform vec3 uColor;
        varying float vAlpha;
        varying float vRot;
        void main() {
          if (vAlpha <= 0.001) discard;
          vec2 uv = gl_PointCoord - 0.5;
          float c = cos(vRot);
          float s = sin(vRot);
          uv = vec2(uv.x * c - uv.y * s, uv.x * s + uv.y * c) + 0.5;
          vec4 tex = texture2D(uMap, uv);
          gl_FragColor = vec4(uColor, tex.a * vAlpha);
        }
      `,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 8;
  }

  /** Spawn a burst of puffs, e.g. the ignition smoke slam. */
  burst(count: number, origin: THREE.Vector3, speed: number, opts?: { life?: [number, number]; size?: [number, number]; alpha?: number; upBias?: number }): void {
    const lifeRange = opts?.life ?? [1.2, 2.6];
    const sizeRange = opts?.size ?? [0.5, 1.1];
    const alpha = opts?.alpha ?? 0.55;
    const upBias = opts?.upBias ?? 0.2;

    for (let i = 0; i < count; i++) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;
      const i3 = idx * 3;

      this.positions[i3] = origin.x + (Math.random() - 0.5) * 0.4;
      this.positions[i3 + 1] = origin.y + (Math.random() - 0.5) * 0.2;
      this.positions[i3 + 2] = origin.z + (Math.random() - 0.5) * 0.4;

      const angle = Math.random() * Math.PI * 2;
      const v = speed * (0.35 + Math.random() * 0.75);
      this.velocities[i3] = Math.cos(angle) * v;
      this.velocities[i3 + 1] = upBias * speed + Math.random() * 0.4;
      this.velocities[i3 + 2] = Math.sin(angle) * v * 0.6;

      const lf = lifeRange[0] + Math.random() * (lifeRange[1] - lifeRange[0]);
      this.life[idx] = lf;
      this.maxLife[idx] = lf;
      this.sizes[idx] = sizeRange[0] + Math.random() * (sizeRange[1] - sizeRange[0]);
      this.growth[idx] = 0.5 + Math.random() * 0.7;
      this.rotations[idx] = Math.random() * Math.PI * 2;
      this.rotSpeeds[idx] = (Math.random() - 0.5) * 1.6;
      this.baseAlphas[idx] = alpha * (0.7 + Math.random() * 0.3);
      this.alphas[idx] = 0;
    }
  }

  update(dt: number): void {
    if (this.emissionRate > 0) {
      this.emitAccumulator += dt * this.emissionRate;
      const n = Math.floor(this.emitAccumulator);
      if (n > 0) {
        this.emitAccumulator -= n;
        for (let i = 0; i < n; i++) {
          this.burst(1, this.emissionOrigin, 0.35, {
            life: [1.6, 3.2],
            size: [0.35, 0.8],
            alpha: 0.3,
            upBias: this.emissionVelocity.y,
          });
        }
      }
    }

    for (let i = 0; i < this.capacity; i++) {
      if (this.life[i] <= 0) {
        this.alphas[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const i3 = i * 3;
      // buoyancy + drag
      this.velocities[i3] *= 1 - 1.2 * dt;
      this.velocities[i3 + 1] += 0.25 * dt;
      this.velocities[i3 + 2] *= 1 - 1.2 * dt;
      this.positions[i3] += this.velocities[i3] * dt;
      this.positions[i3 + 1] += this.velocities[i3 + 1] * dt;
      this.positions[i3 + 2] += this.velocities[i3 + 2] * dt;
      this.sizes[i] += this.growth[i] * dt;
      this.rotations[i] += this.rotSpeeds[i] * dt;

      // fade in fast, fade out slow
      const t = 1 - this.life[i] / this.maxLife[i];
      const fadeIn = Math.min(1, t * 6);
      const fadeOut = 1 - Math.max(0, (t - 0.45) / 0.55);
      this.alphas[i] = this.baseAlphas[i] * fadeIn * fadeOut;
    }

    (this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aRot as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
  }

  setPixelsPerUnit(value: number): void {
    this.material.uniforms.uPixelsPerUnit.value = value;
  }

  reset(): void {
    this.life.fill(0);
    this.alphas.fill(0);
    this.emissionRate = 0;
    (this.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
  }
}
