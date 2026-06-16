import * as THREE from 'three';
import gsap from 'gsap';
import type {
  BackgroundMode,
  ModelSource,
  OverlayState,
  PerformanceMode,
  TeamColors,
  TeamData,
} from '../cue/cueTypes';
import { RocketScene } from './RocketScene';
import { QUALITY_PROFILES } from './PerformanceSettings';
import { toThreeColor } from '../utils/colorUtils';

/**
 * All phase timings in seconds — tune the whole show from here.
 */
export const TIMINGS = {
  preHit: 0.42, // energy slashes before the rocket enters
  whipIn: 0.95, // offscreen → hero position
  whipImpact: 0.62, // when the arrival impact hits (relative to whip start)
  statReveal: 0.95, // panel slam choreography length
  heroRotatePeriod: 5.2, // one side-to-side sweep
  heroRotateAngle: 0.55, // radians each side
  launchIgnition: 0.45, // flame ramp + shockwave before liftoff
  launchAscent: 1.05, // rocket exit move
  launchTotal: 2.3, // full launch-out runtime until IDLE
  panelOut: 0.42, // panel wipe-away during launch
};

const WHIP_START = new THREE.Vector3(15, -4, -26);
const ASCENT_Y = 16;

type StateListener = (state: OverlayState) => void;

/**
 * Central choreographer. Owns the GSAP timelines and drives both the
 * RocketScene (3D) and the DOM broadcast panels ([data-anim] elements).
 * React never touches frame-by-frame animation — it only re-renders text.
 */
export class AnimationController {
  state: OverlayState = 'IDLE';
  team: TeamData | null = null;

  private scene: RocketScene;
  private domRoot: HTMLElement;
  private masterTl: gsap.core.Timeline | null = null;
  private heroTl: gsap.core.Timeline | null = null;
  private holdFxTl: gsap.core.Timeline | null = null;
  private rumbleTween: gsap.core.Tween | null = null;
  private listeners = new Set<StateListener>();
  private perfMode: PerformanceMode = 'quality';

  constructor(canvas: HTMLCanvasElement, domRoot: HTMLElement, initialColors: TeamColors) {
    this.domRoot = domRoot;
    this.scene = new RocketScene(canvas, QUALITY_PROFILES.quality, initialColors);
  }

  // ---- wiring ---------------------------------------------------------------

  onStateChange(listener: StateListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private setState(state: OverlayState): void {
    this.state = state;
    for (const l of this.listeners) l(state);
  }

  private q(name: string): Element[] {
    return Array.from(this.domRoot.querySelectorAll(`[data-anim="${name}"]`));
  }

  resize(width: number, height: number, effectiveDpr: number): void {
    this.scene.resize(width, height, effectiveDpr);
  }

  // ---- data / config ----------------------------------------------------------

  loadTeam(team: TeamData): void {
    // never leave a previous team's panels on screen
    if (this.state !== 'IDLE') this.reset();
    this.team = team;
    this.setColors({
      primaryColor: team.primaryColor,
      secondaryColor: team.secondaryColor,
      accentColor: team.accentColor,
    });
    void this.scene.setModel(
      team.modelUrl
        ? { name: team.id, url: team.modelUrl, rotation: team.modelRotation, scale: team.modelScale }
        : null,
    );
    if (team.modelRotation) this.scene.setModelOrientation(team.modelRotation);
    if (team.modelScale !== undefined) this.scene.setModelScale(team.modelScale);
  }

  setText(partial: Partial<TeamData>): void {
    if (this.team) this.team = { ...this.team, ...partial };
  }

  setColors(colors: TeamColors): void {
    this.scene.setTeamColors(colors);
  }

  async setModel(source: ModelSource): Promise<void> {
    await this.scene.setModel(source);
  }

  setModelOrientation(deg: { x: number; y: number; z: number }): void {
    this.scene.setModelOrientation(deg);
  }

  setModelScale(scale: number): void {
    this.scene.setModelScale(scale);
  }

  setPerformanceMode(mode: PerformanceMode): void {
    if (mode === this.perfMode) return;
    this.perfMode = mode;
    this.scene.applyQualityProfile(QUALITY_PROFILES[mode]);
  }

  getPerformanceMode(): PerformanceMode {
    return this.perfMode;
  }

  /** Background handling is CSS-level; kept here so cue handling stays in one place. */
  setBackgroundMode(mode: BackgroundMode): void {
    const stage = this.domRoot.closest('[data-stage]') as HTMLElement | null;
    if (stage) stage.dataset.bg = mode;
  }

  // ---- cue: PLAY INTRO -----------------------------------------------------------

  playIntro(): void {
    this.hardStop();
    const t = TIMINGS;
    const scene = this.scene;
    const accent = toThreeColor(scene.getColors().accentColor);
    const white = new THREE.Color('#ffffff');
    const rigPos = scene.rocketRig.position;

    // immediateRender:false — positioned fromTo tweens must NOT paint their
    // "from" state at timeline construction (panels would appear early)
    const tl = gsap.timeline({ defaults: { overwrite: 'auto', immediateRender: false } });
    this.masterTl = tl;

    // ---------- PHASE 1: PRE_HIT ----------
    tl.call(() => {
      this.setState('PRE_HIT');
      scene.streaks.burst({
        count: 8,
        angle: -0.42,
        speed: 36,
        color: white,
        length: [3, 7],
        life: [0.25, 0.45],
      });
      scene.sparks.burst({
        count: 40,
        origin: new THREE.Vector3(0, -0.5, 1),
        speed: 4,
        spread: 1,
        gravity: 1.5,
        color: accent,
      });
    });
    tl.call(
      () =>
        scene.streaks.burst({
          count: 6,
          angle: Math.PI - 0.42,
          speed: 32,
          color: accent,
          length: [2, 5],
          life: [0.25, 0.4],
        }),
      [],
      0.12,
    );
    // DOM slash bars whip across frame
    tl.fromTo(
      this.q('slash-a'),
      { xPercent: -160, opacity: 1 },
      { xPercent: 160, duration: 0.5, ease: 'power3.inOut' },
      0,
    );
    tl.fromTo(
      this.q('slash-b'),
      { xPercent: 160, opacity: 1 },
      { xPercent: -160, duration: 0.5, ease: 'power3.inOut' },
      0.07,
    );
    tl.set(this.q('slash-a').concat(this.q('slash-b')), { opacity: 0 }, 0.6);
    // quick flash pop
    tl.fromTo(
      this.q('flash'),
      { opacity: 0 },
      { opacity: 0.35, duration: 0.08, yoyo: true, repeat: 1, ease: 'power2.in' },
      0.05,
    );

    // ---------- PHASE 2: WHIP_IN ----------
    const whipStart = t.preHit;
    tl.call(
      () => {
        this.setState('WHIP_IN');
        scene.rocketRig.visible = true;
        scene.ghosts.emissionRate = 45;
      },
      [],
      whipStart,
    );
    tl.fromTo(
      rigPos,
      { x: WHIP_START.x, y: WHIP_START.y, z: WHIP_START.z },
      { x: 0, y: 0, z: 0, duration: t.whipIn, ease: 'back.out(1.15)' },
      whipStart,
    );
    // rocket spins as it flies in, settling upright
    tl.fromTo(
      scene.rocketSpin.rotation,
      { z: -0.9, y: -2.4 },
      { z: 0, y: 0, duration: t.whipIn * 1.05, ease: 'expo.out' },
      whipStart,
    );
    // camera fov punch (whip zoom)
    tl.fromTo(
      scene.camera,
      { fov: 58 },
      {
        fov: 45,
        duration: t.whipIn + 0.2,
        ease: 'expo.out',
        onUpdate: () => scene.camera.updateProjectionMatrix(),
      },
      whipStart,
    );
    // speed lines chase the rocket in
    tl.call(
      () =>
        scene.streaks.burst({
          count: 10,
          angle: Math.PI + 0.16,
          speed: 44,
          color: white,
          length: [4, 8],
          thickness: [0.02, 0.06],
          life: [0.2, 0.4],
          area: { x: 2, y: -1, w: 10, h: 5 },
        }),
      [],
      whipStart + 0.08,
    );
    tl.call(() => (scene.ghosts.emissionRate = 0), [], whipStart + 0.6);

    // arrival impact
    const impact = whipStart + t.whipImpact;
    tl.call(
      () => {
        scene.sparks.burst({
          count: 70,
          origin: new THREE.Vector3(0, -1.2, 0.4),
          speed: 5,
          spread: 1,
          gravity: 2.5,
          color: accent,
        });
        scene.shockwaves.trigger(new THREE.Vector3(0, -0.4, -0.5), {
          duration: 0.55,
          toScale: 11,
          color: accent.clone().lerp(white, 0.5),
        });
        this.rumble(0.11, 0.4);
      },
      [],
      impact,
    );

    // ---------- PHASE 3: HERO_ROTATE ----------
    const heroStart = impact + 0.12;
    tl.call(
      () => {
        this.setState('HERO_ROTATE');
        this.startHeroLoop();
      },
      [],
      heroStart,
    );
    tl.to(scene, { cameraDrift: 0.55, duration: 1.2, ease: 'sine.out' }, heroStart);
    tl.to(scene.atmosphere, { intensity: 0.75, duration: 1, ease: 'sine.out' }, heroStart);

    // ---------- PHASE 4: STAT_REVEAL ----------
    const reveal = heroStart + 0.1;
    tl.call(() => this.setState('STAT_REVEAL'), [], reveal);
    this.buildStatRevealTimeline(tl, reveal);

    // ---------- PHASE 5: HOLD ----------
    const holdAt = reveal + t.statReveal + 0.35;
    tl.call(
      () => {
        this.setState('HOLD');
        this.startHoldFx();
        this.masterTl = null;
      },
      [],
      holdAt,
    );
  }

  /** Panel slam choreography, appended to the master timeline at `at`. */
  private buildStatRevealTimeline(tl: gsap.core.Timeline, at: number): void {
    const accentBurst = () =>
      this.scene.sparks.burst({
        count: 18,
        origin: new THREE.Vector3(-3.2, -1.6, 1),
        speed: 2.6,
        spread: 1,
        gravity: 2,
        color: toThreeColor(this.scene.getColors().accentColor),
        size: [0.015, 0.045],
      });

    tl.fromTo(
      this.q('team-block'),
      { opacity: 1, xPercent: -8 },
      { xPercent: 0, duration: 0.45, ease: 'expo.out' },
      at,
    );
    tl.fromTo(
      this.q('team-kicker'),
      { clipPath: 'inset(0 100% 0 0)', opacity: 1 },
      { clipPath: 'inset(0 0% 0 0)', duration: 0.3, ease: 'power3.out' },
      at,
    );
    tl.fromTo(
      this.q('team-name'),
      { xPercent: -36, opacity: 0, skewX: -10, scale: 1.12 },
      { xPercent: 0, opacity: 1, skewX: 0, scale: 1, duration: 0.5, ease: 'power4.out' },
      at + 0.08,
    );
    tl.call(accentBurst, [], at + 0.1);
    tl.fromTo(
      this.q('team-underline'),
      { scaleX: 0, opacity: 1 },
      { scaleX: 1, duration: 0.4, ease: 'expo.out' },
      at + 0.18,
    );
    tl.fromTo(
      this.q('school-name'),
      { clipPath: 'inset(0 100% 0 0)', opacity: 1 },
      { clipPath: 'inset(0 0% 0 0)', duration: 0.42, ease: 'power3.out' },
      at + 0.24,
    );

    // altitude stat block — the big one
    tl.fromTo(
      this.q('alt-block'),
      { xPercent: 55, opacity: 0 },
      { xPercent: 0, opacity: 1, duration: 0.45, ease: 'expo.out' },
      at + 0.28,
    );
    tl.fromTo(
      this.q('alt-value'),
      { scale: 1.55, opacity: 0 },
      { scale: 1, opacity: 1, duration: 0.5, ease: 'back.out(2.2)' },
      at + 0.36,
    );
    tl.fromTo(
      this.q('alt-glow'),
      { opacity: 0 },
      { opacity: 0.95, duration: 0.16, yoyo: true, repeat: 1, ease: 'power2.out' },
      at + 0.4,
    );
    tl.fromTo(
      this.q('alt-label'),
      { letterSpacing: '14px', opacity: 0 },
      { letterSpacing: '6px', opacity: 1, duration: 0.45, ease: 'power3.out' },
      at + 0.44,
    );
    tl.call(
      () =>
        this.scene.streaks.burst({
          count: 4,
          angle: -0.05,
          speed: 30,
          color: toThreeColor(this.scene.getColors().accentColor),
          length: [2, 4],
          thickness: [0.02, 0.05],
          life: [0.2, 0.35],
          area: { x: 3.5, y: -1.4, w: 3, h: 1.5 },
        }),
      [],
      at + 0.38,
    );

    // bottom meta bar
    tl.fromTo(
      this.q('meta-bar'),
      { yPercent: 160, opacity: 1 },
      { yPercent: 0, duration: 0.45, ease: 'expo.out' },
      at + 0.5,
    );
    tl.fromTo(
      this.q('meta-item'),
      { clipPath: 'inset(0 100% 0 0)' },
      { clipPath: 'inset(0 0% 0 0)', duration: 0.3, ease: 'power3.out', stagger: 0.07 },
      at + 0.6,
    );

    // light sweeps across the fresh text
    tl.fromTo(
      this.q('sweep-team'),
      { xPercent: -150, opacity: 1 },
      { xPercent: 250, duration: 0.7, ease: 'power2.inOut' },
      at + 0.55,
    );
    tl.fromTo(
      this.q('sweep-alt'),
      { xPercent: -150, opacity: 1 },
      { xPercent: 250, duration: 0.7, ease: 'power2.inOut' },
      at + 0.7,
    );
    tl.set(this.q('sweep-team').concat(this.q('sweep-alt')), { opacity: 0 }, at + 1.5);
  }

  // ---- cue: HOLD ------------------------------------------------------------------

  hold(): void {
    if (this.state === 'HOLD') return;
    if (this.masterTl) {
      // mid-intro → fast-forward to the end (which lands in HOLD)
      this.masterTl.progress(1);
      return;
    }
    // from IDLE (or post-launch): snap straight to the hold composition
    this.hardStop();
    const scene = this.scene;
    scene.rocketRig.visible = true;
    scene.rocketRig.position.set(0, 0, 0);
    scene.atmosphere.intensity = 0.75;
    scene.cameraDrift = 0.55;
    gsap.set(this.q('team-block'), { opacity: 1, xPercent: 0 });
    gsap.set(this.q('team-kicker'), { clipPath: 'inset(0 0% 0 0)', opacity: 1 });
    gsap.set(this.q('team-name'), { xPercent: 0, opacity: 1, skewX: 0, scale: 1 });
    gsap.set(this.q('team-underline'), { scaleX: 1, opacity: 1 });
    gsap.set(this.q('school-name'), { clipPath: 'inset(0 0% 0 0)', opacity: 1 });
    gsap.set(this.q('alt-block'), { xPercent: 0, opacity: 1 });
    gsap.set(this.q('alt-value'), { scale: 1, opacity: 1 });
    gsap.set(this.q('alt-label'), { letterSpacing: '6px', opacity: 1 });
    gsap.set(this.q('meta-bar'), { yPercent: 0, opacity: 1 });
    gsap.set(this.q('meta-item'), { clipPath: 'inset(0 0% 0 0)' });
    this.startHeroLoop();
    this.startHoldFx();
    this.setState('HOLD');
  }

  /** Infinite side-to-side hero rotation + subtle sway. */
  private startHeroLoop(): void {
    this.heroTl?.kill();
    const t = TIMINGS;
    const spin = this.scene.rocketSpin.rotation;
    const tl = gsap.timeline({ repeat: -1, yoyo: true });
    tl.fromTo(
      spin,
      { y: -t.heroRotateAngle },
      { y: t.heroRotateAngle, duration: t.heroRotatePeriod, ease: 'sine.inOut' },
      0,
    );
    tl.fromTo(
      spin,
      { z: -0.04 },
      { z: 0.04, duration: t.heroRotatePeriod * 0.7, ease: 'sine.inOut' },
      0,
    );
    // ease the spin in from current pose
    gsap.from(spin, { y: spin.y, z: spin.z, duration: 0.6, ease: 'sine.out' });
    this.heroTl = tl;
  }

  /** Ambient hold-state life: periodic sweeps + ember drizzle. */
  private startHoldFx(): void {
    this.holdFxTl?.kill();
    const scene = this.scene;
    scene.sparks.emissionRate = 3;
    scene.sparks.emissionOrigin.set(0, -2.6, -0.5);
    scene.sparks.emissionColor = toThreeColor(scene.getColors().accentColor);

    const tl = gsap.timeline({
      repeat: -1,
      repeatDelay: 3.4,
      defaults: { immediateRender: false },
    });
    tl.fromTo(
      this.q('sweep-team'),
      { xPercent: -150, opacity: 0.85 },
      { xPercent: 250, duration: 0.9, ease: 'power2.inOut' },
      0.5,
    );
    tl.fromTo(
      this.q('sweep-alt'),
      { xPercent: -150, opacity: 0.85 },
      { xPercent: 250, duration: 0.9, ease: 'power2.inOut' },
      1.6,
    );
    tl.call(
      () =>
        scene.streaks.burst({
          count: 2,
          angle: -0.35,
          speed: 22,
          color: toThreeColor(scene.getColors().accentColor),
          length: [2, 4],
          thickness: [0.015, 0.04],
          life: [0.35, 0.55],
        }),
      [],
      2.4,
    );
    this.holdFxTl = tl;
  }

  // ---- cue: LAUNCH OUT ---------------------------------------------------------------

  playLaunchOut(): void {
    if (this.state === 'IDLE' || this.state === 'LAUNCH_OUT') return;
    const t = TIMINGS;
    const scene = this.scene;
    const colors = scene.getColors();
    const accent = toThreeColor(colors.accentColor);
    const white = new THREE.Color('#ffffff');
    const base = new THREE.Vector3();

    // stop intro/hold motion but keep the rocket wherever it is
    this.masterTl?.kill();
    this.masterTl = null;
    this.heroTl?.kill();
    this.heroTl = null;
    this.holdFxTl?.kill();
    this.holdFxTl = null;
    scene.rocketRig.visible = true;

    const tl = gsap.timeline({ defaults: { overwrite: 'auto', immediateRender: false } });
    this.masterTl = tl;

    tl.call(() => this.setState('LAUNCH_OUT'));

    // square the rocket up for liftoff
    tl.to(scene.rocketRig.position, { x: 0, y: 0, z: 0, duration: 0.2, ease: 'power2.out' }, 0);
    tl.to(scene.rocketSpin.rotation, { y: 0, z: 0, duration: 0.28, ease: 'power2.out' }, 0);

    // ---------- ignition ----------
    const flameProxy = { throttle: 0 };
    tl.call(
      () => {
        scene.getRocketBaseWorld(base);
        scene.shockwaves.trigger(base, {
          duration: 0.7,
          toScale: 14,
          color: accent.clone().lerp(white, 0.4),
        });
        scene.smoke.burst(46, base, 2.4, { alpha: 0.6, size: [0.6, 1.3], upBias: 0.25 });
        scene.sparks.burst({
          count: 130,
          origin: base,
          speed: 6,
          spread: 0.55,
          gravity: 3,
          direction: new THREE.Vector3(0, -1, 0),
          color: new THREE.Color('#ffb04a'),
          life: [0.4, 1.1],
        });
        scene.smoke.emissionRate = 85 * scene.getProfile().smokeEmissionScale;
        scene.smoke.emissionOrigin.copy(base); // pad cloud stays at the pad
        scene.smoke.emissionVelocity.set(0, 0.8, 0);
        scene.sparks.emissionRate = 55;
        scene.sparks.emissionColor = new THREE.Color('#ffb04a');
        this.rumble(0.2, 0.7);
      },
      [],
      0.06,
    );
    tl.to(
      flameProxy,
      {
        throttle: 1,
        duration: 0.32,
        ease: 'power2.in',
        onUpdate: () => scene.flame.setThrottle(flameProxy.throttle),
      },
      0.06,
    );
    tl.fromTo(
      this.q('flash'),
      { opacity: 0 },
      { opacity: 0.75, duration: 0.1, yoyo: true, repeat: 1, ease: 'power2.in' },
      0.08,
    );

    // ---------- ascent ----------
    const ascentAt = t.launchIgnition;
    tl.call(
      () => {
        scene.ghosts.emissionRate = 50;
        scene.streaks.burst({
          count: 14,
          angle: -Math.PI / 2,
          speed: 40,
          color: white,
          length: [3, 7],
          thickness: [0.02, 0.06],
          life: [0.35, 0.6],
          area: { x: 0, y: 0, w: 12, h: 8 },
        });
      },
      [],
      ascentAt,
    );
    tl.to(
      scene.rocketRig.position,
      { y: ASCENT_Y, duration: t.launchAscent, ease: 'power3.in' },
      ascentAt,
    );
    tl.to(
      scene.camera,
      {
        fov: 53,
        duration: 1,
        ease: 'power2.in',
        onUpdate: () => scene.camera.updateProjectionMatrix(),
      },
      ascentAt,
    );

    // ---------- panels wipe away ----------
    const panelsAt = ascentAt + 0.05;
    tl.to(
      this.q('team-block'),
      { xPercent: -130, skewX: -12, duration: t.panelOut, ease: 'power3.in' },
      panelsAt,
    );
    tl.to(
      this.q('alt-block'),
      { xPercent: 140, skewX: 8, duration: t.panelOut, ease: 'power3.in' },
      panelsAt + 0.06,
    );
    tl.to(
      this.q('meta-bar'),
      { yPercent: 180, duration: t.panelOut, ease: 'power3.in' },
      panelsAt + 0.12,
    );

    // ---------- burn out + cleanup ----------
    const fadeAt = ascentAt + t.launchAscent;
    tl.call(
      () => {
        scene.smoke.emissionRate = 0;
        scene.sparks.emissionRate = 0;
        scene.ghosts.emissionRate = 0;
      },
      [],
      fadeAt - 0.15,
    );
    tl.to(
      flameProxy,
      {
        throttle: 0,
        duration: 0.25,
        onUpdate: () => scene.flame.setThrottle(flameProxy.throttle),
      },
      fadeAt,
    );
    tl.to(scene.atmosphere, { intensity: 0, duration: 0.5 }, fadeAt);
    tl.to(scene, { cameraDrift: 0, duration: 0.5 }, fadeAt);

    tl.call(
      () => {
        this.setState('RESETTING');
        this.cleanupToIdle();
      },
      [],
      Math.max(t.launchTotal - 0.2, fadeAt + 0.4),
    );
    tl.call(
      () => {
        this.setState('IDLE');
        this.masterTl = null;
      },
      [],
      t.launchTotal,
    );
  }

  // ---- cue: RESET --------------------------------------------------------------------

  reset(): void {
    this.hardStop();
    this.setState('RESETTING');
    this.cleanupToIdle();
    this.setState('IDLE');
  }

  /** Kill every running tween/timeline without touching visual state. */
  private hardStop(): void {
    this.masterTl?.kill();
    this.masterTl = null;
    this.heroTl?.kill();
    this.heroTl = null;
    this.holdFxTl?.kill();
    this.holdFxTl = null;
    this.rumbleTween?.kill();
    this.rumbleTween = null;
    gsap.killTweensOf(this.scene.rocketRig.position);
    gsap.killTweensOf(this.scene.rocketSpin.rotation);
    gsap.killTweensOf(this.scene.camera);
    gsap.killTweensOf(this.scene);
    gsap.killTweensOf(this.scene.atmosphere);
  }

  /** Restore the pristine empty-frame state. */
  private cleanupToIdle(): void {
    const scene = this.scene;
    scene.resetEffects();
    scene.rocketRig.visible = false;
    scene.rocketRig.position.set(0, 0, 0);
    scene.rocketSpin.rotation.set(0, 0, 0);
    scene.shake.x = 0;
    scene.shake.y = 0;
    scene.camera.fov = 45;
    scene.camera.updateProjectionMatrix();

    const allPanels = [
      'slash-a',
      'slash-b',
      'flash',
      'team-block',
      'team-kicker',
      'team-name',
      'team-underline',
      'school-name',
      'alt-block',
      'alt-value',
      'alt-glow',
      'alt-label',
      'meta-bar',
      'meta-item',
      'sweep-team',
      'sweep-alt',
    ].flatMap((n) => this.q(n));
    gsap.killTweensOf(allPanels);
    gsap.set(allPanels, { clearProps: 'all' });
  }

  /** Impact camera shake. */
  private rumble(intensity: number, duration: number): void {
    this.rumbleTween?.kill();
    const proxy = { p: 0 };
    const shake = this.scene.shake;
    this.rumbleTween = gsap.to(proxy, {
      p: 1,
      duration,
      ease: 'none',
      onUpdate: () => {
        const falloff = (1 - proxy.p) * intensity;
        shake.x = (Math.random() - 0.5) * 2 * falloff;
        shake.y = (Math.random() - 0.5) * 2 * falloff;
      },
      onComplete: () => {
        shake.x = 0;
        shake.y = 0;
      },
    });
  }

  dispose(): void {
    this.hardStop();
    this.scene.dispose();
    this.listeners.clear();
  }
}
