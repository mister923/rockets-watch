import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { ModelOrientation, ModelSource, TeamColors } from '../cue/cueTypes';
import { toThreeColor } from '../utils/colorUtils';
import { disposeThreeObject } from '../utils/disposeThreeObject';
import type { QualityProfile } from './PerformanceSettings';
import { createPlaceholderRocket } from './PlaceholderRocket';
import { loadRocketModel, HERO_MODEL_SIZE } from './RocketModelLoader';
import { fitModelToBounds } from '../utils/fitModelToBounds';
import { SparkSystem, AtmosphereSystem } from './ParticleSystem';
import { SmokeSystem } from './SmokeSystem';
import { FlameSystem } from './FlameSystem';
import { StreakSystem } from './StreakSystem';
import { ShockwaveSystem } from './ShockwaveSystem';
import { GhostTrail } from './GhostTrail';

const DESIGN_WIDTH = 1920;
const DESIGN_HEIGHT = 1080;
const CAMERA_FOV = 45;
const CAMERA_POS = new THREE.Vector3(0, 0.35, 10.5);
const LOOK_AT = new THREE.Vector3(0, 0.15, 0);

/**
 * Owns the WebGL2 renderer (transparent), the rocket rig hierarchy, lights,
 * and every GPU effect system. Pure imperative — no React in the frame loop.
 *
 * Rig hierarchy:
 *   rocketRig   — gross position (whip-in / launch-out moves)
 *     rocketSpin  — hero rotation + sway
 *       modelOrient — operator orientation offsets + scale override
 *         <fitted model wrapper>
 */
export class RocketScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;

  readonly rocketRig = new THREE.Group();
  readonly rocketSpin = new THREE.Group();
  readonly modelOrient = new THREE.Group();

  sparks!: SparkSystem;
  smoke!: SmokeSystem;
  atmosphere!: AtmosphereSystem;
  streaks!: StreakSystem;
  shockwaves!: ShockwaveSystem;
  flame!: FlameSystem;
  ghosts!: GhostTrail;

  /** 0..1, animated by the controller — adds handheld-style camera drift. */
  cameraDrift = 0;

  /** impact shake offsets, driven by the controller's rumble helper */
  readonly shake = { x: 0, y: 0 };

  private keyLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private fillLight: THREE.DirectionalLight;
  private accentLight: THREE.PointLight;

  private modelRoot: THREE.Object3D | null = null;
  private pmrem: THREE.PMREMGenerator;
  private envTexture: THREE.Texture;
  private colors: TeamColors;
  private profile: QualityProfile;
  private rafId = 0;
  private clock = new THREE.Clock();
  private elapsed = 0;
  private disposed = false;
  private modelGeneration = 0; // guards stale async model loads

  private baseWorldTmp = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement, profile: QualityProfile, colors: TeamColors) {
    this.profile = profile;
    this.colors = colors;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true, // true transparency for OBS
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;

    this.scene = new THREE.Scene();
    this.scene.background = null; // keep alpha

    this.camera = new THREE.PerspectiveCamera(CAMERA_FOV, DESIGN_WIDTH / DESIGN_HEIGHT, 0.1, 100);
    this.camera.position.copy(CAMERA_POS);
    this.camera.lookAt(LOOK_AT);
    this.scene.add(this.camera); // so camera-parented fx render

    // environment reflections without external HDR assets
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTexture;

    // ---- lights -----------------------------------------------------------
    this.keyLight = new THREE.DirectionalLight(0xffffff, 2.4);
    this.keyLight.position.set(5, 6, 7);
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(toThreeColor(colors.accentColor), 3.2);
    this.rimLight.position.set(-6, 3, -7);
    this.scene.add(this.rimLight);

    this.fillLight = new THREE.DirectionalLight(0x7090c0, 0.5);
    this.fillLight.position.set(-4, -2, 5);
    this.scene.add(this.fillLight);

    this.accentLight = new THREE.PointLight(toThreeColor(colors.primaryColor), 14, 18, 2);
    this.accentLight.position.set(2.5, -1.5, 2.5);
    this.scene.add(this.accentLight);

    // ---- rig --------------------------------------------------------------
    this.rocketSpin.add(this.modelOrient);
    this.rocketRig.add(this.rocketSpin);
    this.scene.add(this.rocketRig);
    this.rocketRig.visible = false;

    this.buildSystems(profile);
    this.usePlaceholder();

    this.resize(DESIGN_WIDTH, DESIGN_HEIGHT, window.devicePixelRatio || 1);
    this.start();
  }

  // ---- effect system lifecycle -------------------------------------------

  private buildSystems(profile: QualityProfile): void {
    this.sparks = new SparkSystem(profile.sparkBudget);
    this.scene.add(this.sparks.points);

    this.smoke = new SmokeSystem(profile.smokeBudget);
    this.scene.add(this.smoke.points);

    this.atmosphere = new AtmosphereSystem(
      profile.atmosphereBudget,
      toThreeColor(this.colors.accentColor),
    );
    this.scene.add(this.atmosphere.points);

    this.streaks = new StreakSystem(profile.streakBudget);
    this.camera.add(this.streaks.group); // screen-space fx

    this.shockwaves = new ShockwaveSystem(this.camera);
    this.scene.add(this.shockwaves.group);

    this.flame = new FlameSystem(profile.flameSegments);
    this.flame.group.position.y = -HERO_MODEL_SIZE / 2 - 0.05;
    this.flame.setTint(toThreeColor(this.colors.primaryColor));
    this.rocketSpin.add(this.flame.group);

    this.ghosts = new GhostTrail(profile.ghostCount);
    this.scene.add(this.ghosts.group);
    if (this.modelRoot) this.ghosts.buildFromModel(this.modelOrient);
  }

  private teardownSystems(): void {
    this.scene.remove(this.sparks.points);
    this.sparks.dispose();
    this.scene.remove(this.smoke.points);
    this.smoke.dispose();
    this.scene.remove(this.atmosphere.points);
    this.atmosphere.dispose();
    this.camera.remove(this.streaks.group);
    this.streaks.dispose();
    this.scene.remove(this.shockwaves.group);
    this.shockwaves.dispose();
    this.rocketSpin.remove(this.flame.group);
    this.flame.dispose();
    this.scene.remove(this.ghosts.group);
    this.ghosts.dispose();
  }

  applyQualityProfile(profile: QualityProfile): void {
    this.profile = profile;
    this.teardownSystems();
    this.buildSystems(profile);
    this.resize(DESIGN_WIDTH, DESIGN_HEIGHT, window.devicePixelRatio || 1);
  }

  getProfile(): QualityProfile {
    return this.profile;
  }

  // ---- model handling ------------------------------------------------------

  /** Swap in the built-from-primitives placeholder rocket. */
  usePlaceholder(): void {
    this.modelGeneration++;
    const placeholder = createPlaceholderRocket(this.colors);
    this.installModel(fitModelToBounds(placeholder, HERO_MODEL_SIZE));
  }

  /**
   * Load a .glb/.gltf model. Falls back to the placeholder on failure.
   * Returns true if the external model loaded.
   */
  async setModel(source: ModelSource | null): Promise<boolean> {
    if (!source || (!source.url && !source.dataB64)) {
      this.usePlaceholder();
      return false;
    }
    const generation = ++this.modelGeneration;
    try {
      const fitted = await loadRocketModel(source);
      if (generation !== this.modelGeneration || this.disposed) {
        // a newer request superseded this load
        disposeThreeObject(fitted);
        return false;
      }
      this.installModel(fitted);
      if (source.rotation) this.setModelOrientation(source.rotation);
      if (source.scale !== undefined) this.setModelScale(source.scale);
      return true;
    } catch (err) {
      console.error('[RocketScene] model load failed — using placeholder', err);
      if (generation === this.modelGeneration && !this.disposed) this.usePlaceholder();
      return false;
    }
  }

  private installModel(fitted: THREE.Object3D): void {
    // tear down ghost pool first — it shares geometry with the old model
    this.ghosts.reset();
    const old = this.modelRoot;
    if (old) {
      this.modelOrient.remove(old);
      disposeThreeObject(old);
    }
    this.modelRoot = fitted;
    this.modelOrient.add(fitted);
    this.ghosts.buildFromModel(this.modelOrient);
  }

  setModelOrientation(deg: ModelOrientation): void {
    this.modelOrient.rotation.set(
      THREE.MathUtils.degToRad(deg.x),
      THREE.MathUtils.degToRad(deg.y),
      THREE.MathUtils.degToRad(deg.z),
    );
  }

  setModelScale(multiplier: number): void {
    this.modelOrient.scale.setScalar(Math.max(0.05, multiplier));
  }

  // ---- theming -------------------------------------------------------------

  setTeamColors(colors: TeamColors): void {
    this.colors = colors;
    const accent = toThreeColor(colors.accentColor);
    const primary = toThreeColor(colors.primaryColor);
    this.rimLight.color.copy(accent);
    this.accentLight.color.copy(primary);
    this.atmosphere.setColor(accent);
    this.flame.setTint(primary);
    this.ghosts.setColor(accent);
    // re-tint placeholder accents by rebuilding it (cheap, primitives only)
    if (this.modelRoot && this.findPlaceholder()) this.usePlaceholder();
  }

  private findPlaceholder(): boolean {
    let found = false;
    this.modelRoot?.traverse((o) => {
      if (o.name === 'placeholder-rocket') found = true;
    });
    return found;
  }

  getColors(): TeamColors {
    return this.colors;
  }

  // ---- frame loop ------------------------------------------------------------

  private start(): void {
    const tick = () => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(tick);
      const dt = Math.min(this.clock.getDelta(), 0.05);
      this.elapsed += dt;

      // camera drift (handheld feel during hold) + impact shake
      const d = this.cameraDrift;
      this.camera.position.x =
        CAMERA_POS.x + Math.sin(this.elapsed * 0.4) * 0.2 * d + this.shake.x;
      this.camera.position.y =
        CAMERA_POS.y + Math.sin(this.elapsed * 0.27) * 0.14 * d + this.shake.y;
      this.camera.lookAt(LOOK_AT);

      // engine sparks chase the nozzle; smoke stays pinned at the pad
      // (its emissionOrigin is set once at ignition)
      if (this.flame.getThrottle() > 0.01) {
        this.getRocketBaseWorld(this.baseWorldTmp);
        this.sparks.emissionOrigin.copy(this.baseWorldTmp);
      }

      this.sparks.update(dt);
      this.smoke.update(dt);
      this.atmosphere.update(dt);
      this.streaks.update(dt);
      this.shockwaves.update(dt);
      this.flame.update(dt);
      this.ghosts.update(dt, this.rocketRig.visible ? this.modelOrient : null);

      this.renderer.render(this.scene, this.camera);
    };
    tick();
  }

  /** World position of the rocket nozzle (flame/smoke anchor). */
  getRocketBaseWorld(target: THREE.Vector3): THREE.Vector3 {
    target.set(0, -HERO_MODEL_SIZE / 2 - 0.05, 0);
    return this.rocketSpin.localToWorld(target);
  }

  // ---- sizing ------------------------------------------------------------------

  /**
   * Stage is always laid out at 1920x1080 CSS px (scaled by transform).
   * effectiveDpr should include the stage scale so 4K output stays crisp.
   */
  resize(width: number, height: number, effectiveDpr: number): void {
    const dpr = Math.min(effectiveDpr, this.profile.dprCap);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);

    const fovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const pixelsPerUnit = (height * dpr) / (2 * Math.tan(fovRad / 2));
    this.sparks.setPixelsPerUnit(pixelsPerUnit);
    this.smoke.setPixelsPerUnit(pixelsPerUnit);
    this.atmosphere.setPixelsPerUnit(pixelsPerUnit);
  }

  /** Hard stop every effect — used by RESET. */
  resetEffects(): void {
    this.sparks.reset();
    this.smoke.reset();
    this.streaks.reset();
    this.shockwaves.reset();
    this.flame.reset();
    this.ghosts.reset();
    this.atmosphere.intensity = 0;
    this.cameraDrift = 0;
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.teardownSystems();
    if (this.modelRoot) {
      this.modelOrient.remove(this.modelRoot);
      disposeThreeObject(this.modelRoot);
      this.modelRoot = null;
    }
    this.envTexture.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
  }
}

export { DESIGN_WIDTH, DESIGN_HEIGHT };
