import * as THREE from 'three';
import type { TeamColors } from '../cue/cueTypes';

/** Parse a CSS hex color into a THREE.Color (sRGB-aware). */
export function toThreeColor(hex: string): THREE.Color {
  const c = new THREE.Color();
  c.setStyle(hex, THREE.SRGBColorSpace);
  return c;
}

/** rgba() string from hex + alpha, for canvas-generated textures and CSS. */
export function hexToRgba(hex: string, alpha: number): string {
  const c = new THREE.Color();
  c.setStyle(hex, THREE.SRGBColorSpace);
  const r = Math.round(c.r * 255);
  const g = Math.round(c.g * 255);
  const b = Math.round(c.b * 255);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Push the CSS theme variables for a team onto an element. */
export function applyTeamCssVars(el: HTMLElement, colors: TeamColors): void {
  el.style.setProperty('--team-primary', colors.primaryColor);
  el.style.setProperty('--team-secondary', colors.secondaryColor);
  el.style.setProperty('--team-accent', colors.accentColor);
  el.style.setProperty('--glow-color', colors.accentColor);
}
