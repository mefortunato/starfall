// The Scout Beacon in the world (B.2): a low, ground-coloured stake with a short antenna and a tiny lens, small enough to hide in
// grass. The own team also sees a pulsing ring on the ground, a soft glint and an hp bar; an enemy that has found one sees the
// stake with a red lens. Simple geometry, shared materials, no assets. Sizes and colours: vision-ui-data.js (VISION_UI.beacon).

import * as THREE from 'three';
import { VISION_UI } from './vision-ui-data.js';
import { barOf } from './vision-ui.js';

const B = VISION_UI.beacon;

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Geometry, materials and textures shared by every beacon of one game. */
export function createBeaconAssets() {
  const stake = new THREE.CylinderGeometry(B.stake.r0, B.stake.r1, B.stake.h, 6).translate(0, B.stake.h / 2, 0);
  const foot = new THREE.CylinderGeometry(B.foot, B.foot * 1.25, 0.07, 7).translate(0, 0.02, 0);
  const antenna = new THREE.CylinderGeometry(B.antenna.r * 0.6, B.antenna.r, B.antenna.h, 4).translate(0, B.stake.h + B.antenna.h / 2 - 0.02, 0);
  const lens = new THREE.SphereGeometry(B.lens, 8, 6).translate(0, B.stake.h + B.antenna.h, 0);
  const ring = new THREE.RingGeometry(B.ring.r - B.ring.width, B.ring.r, 36).rotateX(-Math.PI / 2);
  const plane = new THREE.PlaneGeometry(1, 1);
  const glow = glowTexture();
  const mats = {
    body: new THREE.MeshStandardMaterial({ color: B.color, roughness: 1, metalness: 0 }),
    dark: new THREE.MeshStandardMaterial({ color: B.colorDark, roughness: 1, metalness: 0 }),
    lensOwn: new THREE.MeshBasicMaterial({ color: B.lensOwn }),
    lensEnemy: new THREE.MeshBasicMaterial({ color: B.lensEnemy }),
    ring: new THREE.MeshBasicMaterial({ color: B.lensOwn, transparent: true, opacity: B.ring.opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    glint: new THREE.SpriteMaterial({ map: glow, color: B.lensOwn, transparent: true, opacity: B.glint.opacity, depthWrite: false, blending: THREE.AdditiveBlending }),
    barBack: new THREE.MeshBasicMaterial({ color: B.bar.back, transparent: true, opacity: 0.75, depthWrite: false }),
  };
  return {
    stake, foot, antenna, lens, ring, plane, glow, mats,
    dispose() {
      for (const g of [stake, foot, antenna, lens, ring, plane]) g.dispose();
      glow.dispose();
      for (const m of Object.values(mats)) m.dispose();
    },
  };
}

/**
 * One beacon at (x, y, z). `own`: the viewer's team owns it (ring, glint, hp bar). Returns { group, update(dt, t, cam, hp, max,
 * flash, soon), dispose() }; the group sits on the ground and is added to the scene by the caller.
 */
export function buildBeacon(A, { x, y, z, own, hp = 1, max = 1 }) {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  const body = new THREE.Mesh(A.stake, A.mats.body);
  const foot = new THREE.Mesh(A.foot, A.mats.dark);
  const ant = new THREE.Mesh(A.antenna, A.mats.dark);
  const lens = new THREE.Mesh(A.lens, own ? A.mats.lensOwn : A.mats.lensEnemy);
  group.add(body, foot, ant, lens);
  const parts = { ring: null, glint: null, bar: null };
  if (own) {
    parts.ring = new THREE.Mesh(A.ring, A.mats.ring);
    parts.ring.position.y = 0.06;
    parts.ring.renderOrder = 3;
    parts.glint = new THREE.Sprite(A.mats.glint);
    parts.glint.scale.setScalar(B.glint.size);
    parts.glint.position.y = B.stake.h + B.antenna.h;
    parts.glint.renderOrder = 4;
    group.add(parts.ring, parts.glint);
  }
  // The hp bar: own team always (within range), an enemy that found it sees the bar too (it is a target).
  const barGroup = new THREE.Group();
  const back = new THREE.Mesh(A.plane, A.mats.barBack);
  back.scale.set(B.bar.w, B.bar.h, 1);
  const fillMat = new THREE.MeshBasicMaterial({ color: B.bar.fill, depthWrite: false });
  const fill = new THREE.Mesh(A.plane, fillMat);
  fill.position.z = 0.002;
  barGroup.add(back, fill);
  barGroup.position.y = B.bar.y;
  back.renderOrder = 20; fill.renderOrder = 21;
  group.add(barGroup);
  const view = {
    group, own, hp, max, flash: 0,
    update(dt, t, cam, soon, forceBar = false) {
      const d2 = group.position.distanceToSquared(cam.position);
      const near = d2 < B.barShowDistance * B.barShowDistance;
      group.visible = d2 < 420 * 420;
      if (!group.visible) return;
      if (parts.ring) {
        const k = 1 + Math.sin(t * 2.4 + x) * B.ring.pulse * 0.1;
        parts.ring.scale.setScalar(k);
      }
      view.flash = Math.max(0, view.flash - dt);
      const blink = soon ? (Math.sin(t * 9) > 0 ? 1 : 0.15) : 1;
      const f = 0.75 + 0.25 * Math.sin(t * 3 + z) + view.flash * 2;
      if (parts.glint) { parts.glint.material.opacity = B.glint.opacity * blink; parts.glint.scale.setScalar(B.glint.size * (0.8 + 0.4 * f)); }
      const b = barOf(view.hp, view.max);
      const showBar = (forceBar || near) && (view.own || view.hp < view.max || forceBar);
      barGroup.visible = showBar;
      if (showBar) {
        barGroup.quaternion.copy(cam.quaternion);
        fill.scale.set(Math.max(0.001, B.bar.w * b.frac), B.bar.h * 0.7, 1);
        fill.position.x = -B.bar.w * (1 - b.frac) / 2;
        fillMat.color.set(b.low ? B.bar.low : B.bar.fill);
      }
    },
    dispose() { fillMat.dispose(); group.removeFromParent(); },
  };
  return view;
}

/** The placement ghost: the stake in translucent green or red with a ring at its foot. setOk(bool); at(x, y, z). */
export function buildGhost(A) {
  const group = new THREE.Group();
  const mk = (color) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: VISION_UI.place.opacity, depthWrite: false });
  const okMat = mk(VISION_UI.place.ok), badMat = mk(VISION_UI.place.bad);
  const stake = new THREE.Mesh(A.stake, okMat);
  const ring = new THREE.Mesh(new THREE.RingGeometry(VISION_UI.place.ringR - 0.06, VISION_UI.place.ringR, 32).rotateX(-Math.PI / 2), okMat);
  ring.position.y = 0.08;
  const top = new THREE.Mesh(A.lens, okMat);
  group.add(stake, ring, top);
  group.visible = false;
  return {
    group,
    setOk(ok) { const m = ok ? okMat : badMat; stake.material = m; ring.material = m; top.material = m; },
    at(x, y, z) { group.position.set(x, y, z); },
    dispose() { okMat.dispose(); badMat.dispose(); ring.geometry.dispose(); group.removeFromParent(); },
  };
}
