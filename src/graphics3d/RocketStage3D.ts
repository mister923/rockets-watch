import * as THREE from 'three';
import { setupStudio } from './lighting';
import type { BuiltRocket } from './RocketModel';

const DESIGN_W = 1920;
const DESIGN_H = 1080;

/**
 * Transparent, broadcast-lit Three.js host for the rocket 3D graphics. Frames a
 * BuiltRocket (nose up), runs a raf loop with a tick callback, supports local
 * clipping (cutaway), and projects world points to design-space pixels so DOM
 * annotation labels can track parts.
 */
export class RocketStage3D {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(38, DESIGN_W / DESIGN_H, 0.01, 100);
  readonly root = new THREE.Group(); // holds the scaled rocket
  onTick: ((dt: number, t: number) => void) | null = null;

  private rocket: BuiltRocket | null = null;
  private disposeStudio: () => void;
  private raf = 0;
  private last = 0;
  private elapsed = 0;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, opts: { accent?: string } = {}) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.localClippingEnabled = true;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.add(this.root);
    this.disposeStudio = setupStudio(this.renderer, this.scene, { accent: opts.accent });
    this.camera.position.set(0, 0, 6);
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
  }

  setRocket(built: BuiltRocket): void {
    if (this.rocket) {
      this.root.remove(this.rocket.group);
      this.rocket.dispose();
    }
    this.rocket = built;
    // scale so the rocket length fills ~7.2 world units, centred on origin
    const scale = 7.2 / Math.max(built.lengthM, 0.1);
    built.group.scale.setScalar(scale);
    built.group.position.set(0, 0, 0);
    this.root.add(built.group);
    this.frame();
  }

  private positionCamera(dist: number, azimuthDeg: number, elevationDeg: number): void {
    const az = (azimuthDeg * Math.PI) / 180;
    const el = (elevationDeg * Math.PI) / 180;
    this.camera.position.set(Math.sin(az) * Math.cos(el) * dist, Math.sin(el) * dist, Math.cos(az) * Math.cos(el) * dist);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
  }

  /** Position the camera to frame the rocket with a cinematic 3/4 angle. */
  frame(azimuthDeg = 24, elevationDeg = 8, fill = 1): void {
    const h = 7.2 * 0.62 * fill; // half-extent to frame
    this.positionCamera(h / Math.tan((this.camera.fov * Math.PI) / 360) + 2.2, azimuthDeg, elevationDeg);
  }

  /** Frame so a bounding sphere of `radius` (world units, centred on origin)
   *  fully fits — view-angle independent, so an exploded/tilted rig can't clip. */
  fitRadius(radius: number, azimuthDeg = 26, elevationDeg = 6, margin = 1.12): void {
    const dist = (radius / Math.sin((this.camera.fov * Math.PI) / 360)) * margin;
    this.positionCamera(dist, azimuthDeg, elevationDeg);
  }

  /** World-space bounding-sphere radius of the current rocket group. */
  rocketRadius(): number {
    if (!this.rocket) return 4;
    this.rocket.group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.rocket.group);
    return box.getBoundingSphere(new THREE.Sphere()).radius;
  }

  /** Project a world point to design-space pixels (1920x1080). */
  project(world: THREE.Vector3): { x: number; y: number; behind: boolean } {
    const v = world.clone().project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * DESIGN_W, y: (-v.y * 0.5 + 0.5) * DESIGN_H, behind: v.z > 1 };
  }

  /** World position of a part centre (after scaling). */
  partWorld(centerYM: number): THREE.Vector3 {
    const scale = this.rocket ? this.rocket.group.scale.x : 1;
    return new THREE.Vector3(0, centerYM * scale, 0);
  }

  resize(scale: number): void {
    this.renderer.setSize(DESIGN_W, DESIGN_H, false);
    this.renderer.setPixelRatio(Math.min(2, (window.devicePixelRatio || 1) * scale));
  }

  private loop(now: number): void {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = this.last ? (now - this.last) / 1000 : 0;
    this.last = now;
    this.elapsed += dt;
    this.onTick?.(dt, this.elapsed);
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.onTick = null;
    this.rocket?.dispose();
    this.disposeStudio();
    this.renderer.dispose();
  }
}
