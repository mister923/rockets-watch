import * as THREE from 'three';
import { softParticleTexture } from '../utils/proceduralTextures';

/**
 * Launch-out exhaust plume: a shader-displaced cone (turbulent, additive,
 * white core → orange → transparent edge), a bright nozzle glow sprite and a
 * flickering point light. Drive with setThrottle(0..1).
 */
export class FlameSystem {
  readonly group: THREE.Group;

  private cone: THREE.Mesh;
  private core: THREE.Mesh;
  private glow: THREE.Sprite;
  private light: THREE.PointLight;
  private material: THREE.ShaderMaterial;
  private coreMaterial: THREE.MeshBasicMaterial;
  private glowMaterial: THREE.SpriteMaterial;
  private glowTexture: THREE.Texture;
  private time = 0;
  private throttle = 0;

  constructor(segments: number) {
    this.group = new THREE.Group();
    this.group.name = 'flame';

    // outer turbulent plume — wide end at the nozzle (origin), tip pointing down
    const geo = new THREE.ConeGeometry(0.34, 2.6, segments, 12, true);
    geo.rotateX(Math.PI); // flip apex downward
    geo.translate(0, -1.3, 0); // wide end sits at the origin (nozzle)
    // after the flip: uv.y = 0 at the nozzle, 1 at the plume tip

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uThrottle: { value: 0 },
        uTint: { value: new THREE.Color('#ff7a1a') },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uThrottle;
        varying vec2 vUv;
        // cheap value noise
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        void main() {
          vUv = uv;
          vec3 pos = position;
          float along = uv.y; // 0 at nozzle, 1 at plume tip
          float wob = noise(vec2(uv.x * 6.0, along * 4.0 - uTime * 6.0));
          float flare = 1.0 + (wob - 0.5) * 0.7 * along;
          pos.x *= flare * uThrottle;
          pos.z *= flare * uThrottle;
          pos.y *= uThrottle * (0.85 + 0.3 * noise(vec2(uTime * 4.0, uv.x * 3.0)));
          gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uThrottle;
        uniform vec3 uTint;
        varying vec2 vUv;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        void main() {
          float along = vUv.y;                // 0 nozzle → 1 tip
          float n = noise(vec2(vUv.x * 8.0, along * 5.0 - uTime * 9.0));
          n = 0.6 + 0.4 * n;
          // hot white core near nozzle fading through tint to nothing
          vec3 hot = vec3(1.0, 0.98, 0.9);
          vec3 col = mix(hot, uTint, smoothstep(0.0, 0.45, along));
          col = mix(col, uTint * 0.55, smoothstep(0.45, 1.0, along));
          float alpha = (1.0 - along) * n * uThrottle;
          gl_FragColor = vec4(col * (1.4 - along), alpha);
        }
      `,
    });
    this.cone = new THREE.Mesh(geo, this.material);
    this.cone.renderOrder = 9;
    this.group.add(this.cone);

    // inner bright core
    const coreGeo = new THREE.ConeGeometry(0.13, 1.1, 16, 1, true);
    coreGeo.rotateX(Math.PI);
    coreGeo.translate(0, -0.55, 0);
    this.coreMaterial = new THREE.MeshBasicMaterial({
      color: 0xfff6da,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.core = new THREE.Mesh(coreGeo, this.coreMaterial);
    this.core.renderOrder = 9;
    this.group.add(this.core);

    // nozzle glow sprite
    this.glowTexture = softParticleTexture();
    this.glowMaterial = new THREE.SpriteMaterial({
      map: this.glowTexture,
      color: 0xffc24d,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.glow = new THREE.Sprite(this.glowMaterial);
    this.glow.scale.setScalar(1.6);
    this.glow.renderOrder = 9;
    this.group.add(this.glow);

    // flickering light to kiss the rocket body during launch
    this.light = new THREE.PointLight(0xffa040, 0, 14, 2);
    this.light.position.y = -0.4;
    this.group.add(this.light);

    this.group.visible = false;
  }

  setTint(color: THREE.Color): void {
    (this.material.uniforms.uTint.value as THREE.Color).copy(color);
  }

  /** 0 = off, 1 = full burn. Animate this from the launch timeline. */
  setThrottle(value: number): void {
    this.throttle = THREE.MathUtils.clamp(value, 0, 1);
    this.group.visible = this.throttle > 0.001;
  }

  getThrottle(): number {
    return this.throttle;
  }

  update(dt: number): void {
    if (!this.group.visible) return;
    this.time += dt;
    this.material.uniforms.uTime.value = this.time;
    this.material.uniforms.uThrottle.value = this.throttle;

    const flicker = 0.85 + Math.random() * 0.3;
    this.coreMaterial.opacity = this.throttle * 0.95 * flicker;
    this.core.scale.set(this.throttle, this.throttle * flicker, this.throttle);
    this.glowMaterial.opacity = this.throttle * 0.85 * flicker;
    this.glow.scale.setScalar(1.2 + this.throttle * 1.4 * flicker);
    this.light.intensity = this.throttle * 60 * flicker;
  }

  reset(): void {
    this.setThrottle(0);
  }

  dispose(): void {
    this.cone.geometry.dispose();
    this.core.geometry.dispose();
    this.material.dispose();
    this.coreMaterial.dispose();
    this.glowMaterial.dispose();
    this.glowTexture.dispose();
  }
}
