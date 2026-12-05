// Lighting and tone (V.2a): late-dusk golden hour. A low warm key from the sun, a cool violet fill from
// the zenith, a faint cyan rim on the shadow side, aerial-perspective fog, and soft contact blobs under
// soldiers and structures. Intensities come from the quality preset (sunIntensity, hemiIntensity,
// rimIntensity, exposure, fogDensity, contactShadows); the colours and the rest live here as data.
// applyLook() is called by applyToGame() after a Game is built and whenever the preset changes.

import * as THREE from 'three';
import { SUN_DIR } from './sky.js';
import { InstanceBatch } from './actor-lod.js';

export const LOOK = Object.freeze({
  sun: '#ffb27a',                    // warm low key
  hemiSky: '#6a4fa0',                // cool violet fill from above
  hemiGround: '#8a5a46',             // warm bounce from the ground
  rim: '#7fd8ff',                    // cool rim, from the side opposite the sun
  rimElevation: 0.35,                // y component of the rim direction before normalising
  contact: Object.freeze({
    radius: { soldier: 0.95, structureScale: 1.15 },  // m
    opacity: { withShadows: 0.3, withoutShadows: 0.5 },
    lift: 0.07,                      // m above the ground (stops z-fighting on slopes)
    structureRange: 140,             // m: structures farther than this get no blob
    bodyRange: 90,
  }),
});

/** Pure: the rim light's direction (unit vector pointing from the scene towards the light). */
export function rimDirection(sunDir = SUN_DIR) {
  const v = new THREE.Vector3(-sunDir.x, LOOK.rimElevation, -sunDir.z);
  return v.normalize();
}

/** Configure the game's lights, exposure and haze for a preset. Safe to call repeatedly. */
export function applyLook(game, preset) {
  const r = game.renderer;
  if (r) r.toneMappingExposure = preset.exposure;

  if (game.sun) {
    game.sun.color.set(LOOK.sun);
    game.sun.intensity = preset.sunIntensity;
  }
  if (game.hemi) {
    game.hemi.color.set(LOOK.hemiSky);
    game.hemi.groundColor.set(LOOK.hemiGround);
    game.hemi.intensity = preset.hemiIntensity;
  }

  // Rim: a shadowless directional light from the sky side opposite the sun (off on Low).
  if (preset.rimIntensity > 0 && !game.rim) {
    game.rim = new THREE.DirectionalLight(LOOK.rim, preset.rimIntensity);
    game.rim.position.copy(rimDirection()).multiplyScalar(100);
    game.scene.add(game.rim, game.rim.target);
  }
  if (game.rim) {
    game.rim.intensity = preset.rimIntensity;
    game.rim.visible = preset.rimIntensity > 0;
  }

  if (!game.contact) game.contact = new ContactShadows(game);
  game.contact.setMode(preset.contactShadows, preset.shadows);
}

// ---------------------------------------------------------------- contact blobs

let blobTex = null;
function blobTexture() {
  if (blobTex) return blobTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(0,0,0,1)');
  g.addColorStop(0.45, 'rgba(0,0,0,0.55)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  blobTex = new THREE.CanvasTexture(c);
  return blobTex;
}

/** One instanced mesh of soft dark discs on the ground under soldiers and structures: a single draw call. */
export class ContactShadows {
  constructor(game) {
    this.game = game;
    this.mode = 'off';
    const mat = new THREE.MeshBasicMaterial({
      map: blobTexture(), transparent: true, depthWrite: false, fog: false, color: '#000000',
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.batch = new InstanceBatch(game.scene, geo, mat, 96);
    this.batch.mesh.renderOrder = 1;
    this.batch.mesh.visible = false;
    this.mat = mat;
  }

  setMode(mode, shadowsOn) {
    this.mode = mode;
    this.mat.opacity = shadowsOn ? LOOK.contact.opacity.withShadows : LOOK.contact.opacity.withoutShadows;
    if (mode === 'off') { this.batch.begin(); this.batch.end(); }
  }

  /** Refill the blobs for this frame (cam: the camera). */
  update(cam) {
    if (this.mode === 'off') return;
    const g = this.game, t = g.terrain, C = LOOK.contact, b = this.batch;
    const cp = cam.position;
    b.begin();
    const put = (x, y, z, r) => b.add(x, y + C.lift, z, 0, r, 1, r);
    const range2 = C.bodyRange * C.bodyRange;
    for (const body of g.bodies.values()) {
      if (!body.alive || !body.character.group.visible) continue;
      const p = body.character.group.position;
      if ((p.x - cp.x) ** 2 + (p.z - cp.z) ** 2 < range2) put(p.x, p.y, p.z, C.radius.soldier * 2);
    }
    if (g.myBody.group.visible) { const p = g.myBody.group.position; put(p.x, p.y, p.z, C.radius.soldier * 2); }
    const sr2 = C.structureRange * C.structureRange;
    for (const s of g.structures.values()) {
      const d = s.data;
      if ((d.x - cp.x) ** 2 + (d.z - cp.z) ** 2 > sr2) continue;
      const r = (s.view.def?.radius ?? 3) * C.radius.structureScale;
      put(d.x, t.heightAt(d.x, d.z), d.z, r * 2);
    }
    b.end();
  }

  dispose() { this.batch.dispose(); this.mat.dispose(); }
}
