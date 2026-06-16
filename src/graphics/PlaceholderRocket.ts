import * as THREE from 'three';
import type { TeamColors } from '../cue/cueTypes';
import { toThreeColor } from '../utils/colorUtils';

/**
 * Built-from-primitives hero rocket used when no .glb/.gltf is loaded:
 * cylinder body, ogive-ish nose, swept fins, nozzle, team-color accents.
 * Roughly 4.2 units tall, centered on the origin.
 */
export function createPlaceholderRocket(colors: TeamColors): THREE.Group {
  const group = new THREE.Group();
  group.name = 'placeholder-rocket';

  const accent = toThreeColor(colors.accentColor);
  const primary = toThreeColor(colors.primaryColor);

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xe8eaee,
    metalness: 0.85,
    roughness: 0.28,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x23262b,
    metalness: 0.9,
    roughness: 0.35,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: primary,
    metalness: 0.7,
    roughness: 0.3,
    emissive: primary.clone().multiplyScalar(0.12),
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: accent,
    metalness: 0.4,
    roughness: 0.25,
    emissive: accent,
    emissiveIntensity: 0.9,
  });

  const bodyRadius = 0.32;
  const bodyHeight = 2.6;

  // body tube
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(bodyRadius, bodyRadius, bodyHeight, 48),
    bodyMat,
  );
  group.add(body);

  // nose cone (slightly bulged cone reads as an ogive at broadcast distance)
  const nose = new THREE.Mesh(new THREE.ConeGeometry(bodyRadius, 1.15, 48), accentMat);
  nose.position.y = bodyHeight / 2 + 1.15 / 2;
  group.add(nose);

  // primary-color roll-pattern band
  const band = new THREE.Mesh(
    new THREE.CylinderGeometry(bodyRadius + 0.004, bodyRadius + 0.004, 0.34, 48),
    accentMat,
  );
  band.position.y = 0.65;
  group.add(band);

  // thin accent stripe with emissive glow
  const stripe = new THREE.Mesh(
    new THREE.CylinderGeometry(bodyRadius + 0.006, bodyRadius + 0.006, 0.07, 48),
    glowMat,
  );
  stripe.position.y = 0.4;
  group.add(stripe);

  // boattail + nozzle
  const boattail = new THREE.Mesh(
    new THREE.CylinderGeometry(bodyRadius, bodyRadius * 0.72, 0.3, 48),
    darkMat,
  );
  boattail.position.y = -bodyHeight / 2 - 0.15;
  group.add(boattail);

  const nozzle = new THREE.Mesh(
    new THREE.CylinderGeometry(bodyRadius * 0.5, bodyRadius * 0.68, 0.28, 32, 1, true),
    darkMat,
  );
  nozzle.position.y = -bodyHeight / 2 - 0.42;
  group.add(nozzle);

  // swept trapezoid fins
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(0.62, -0.5);
  finShape.lineTo(0.62, -0.85);
  finShape.lineTo(0, -0.78);
  finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.035,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 1,
  });

  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(finGeo, accentMat);
    const angle = (i / 4) * Math.PI * 2;
    fin.position.set(
      Math.cos(angle) * (bodyRadius - 0.02),
      -bodyHeight / 2 + 0.82,
      Math.sin(angle) * (bodyRadius - 0.02),
    );
    fin.rotation.y = -angle + Math.PI / 2;
    group.add(fin);
  }

  // launch lug detail line
  const lug = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.6, 8), darkMat);
  lug.position.set(bodyRadius + 0.02, -0.2, 0);
  group.add(lug);

  return group;
}
