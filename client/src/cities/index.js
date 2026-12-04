// Places the faction cities in the world. Each city is built once, the first time the
// player comes within range, and hidden when far away. A light column marks every city
// from across the map so players can find their way between them.

import * as THREE from 'three';
import { FACTIONS } from '../../../shared/cities.js';
import { buildAurexPrime } from './aurex.js';
import { buildCinderhold } from './unbound.js';
import { Colliders } from '../collision.js';

const BUILDERS = { 'aurex-prime': buildAurexPrime, cinderhold: buildCinderhold };
const BUILD_DIST = 650;  // start building well beyond the fog so the hitch isn't on screen
const SHOW_DIST = 520;

export class Cities {
  constructor(scene, terrain) {
    this.scene = scene;
    this.entries = terrain.cities.map((def) => {
      const beacon = makeBeacon(FACTIONS[def.faction].color);
      beacon.position.set(def.x, def.ground, def.z);
      scene.add(beacon);
      return { def, beacon, city: null };
    });
    this.time = 0;
    this.colliders = new Colliders(); // every built city's solids, in world space
  }

  update(dt, pos) {
    this.time += dt;
    let built = false;
    for (const e of this.entries) {
      const d = Math.hypot(pos.x - e.def.x, pos.z - e.def.z);
      if (!e.city && !built && d < BUILD_DIST) {
        e.city = BUILDERS[e.def.id]();
        e.city.group.position.set(e.def.x, e.def.ground, e.def.z);
        this.colliders.addAll(e.city.colliders, e.def.x, e.def.ground, e.def.z);
        this.scene.add(e.city.group);
        built = true; // one city per frame at most
      }
      if (!e.city) continue;
      e.city.group.visible = d < SHOW_DIST;
      if (e.city.group.visible) e.city.update(dt, this.time);
      // The beacon fades out as you arrive, so it doesn't hide the city itself.
      e.beacon.material.opacity = Math.min(1, Math.max(0.08, (d - 60) / 400));
    }
  }

  /** Builds any city within range immediately (used before the first frame). */
  warmUp(pos) { this.update(0, pos); this.update(0, pos); }

  /**
   * Distance to each city and an arrow pointing to it relative to the camera's heading
   * (yaw as used by the third-person camera: forward is (-sin yaw, -cos yaw)).
   */
  bearings(pos, yaw) {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    return this.entries.map(({ def }) => {
      const dx = def.x - pos.x, dz = def.z - pos.z;
      const ang = Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz); // 0 ahead, + to the right
      const arrow = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'][(Math.round(ang / (Math.PI / 4)) + 8) % 8];
      return { def, faction: FACTIONS[def.faction], dist: Math.hypot(dx, dz), arrow };
    });
  }
}

function makeBeacon(color) {
  const geo = new THREE.CylinderGeometry(2.5, 6, 700, 12, 1, true).translate(0, 350, 0);
  // Brightest at the base, fading with height.
  const c = new THREE.Color(color);
  const colors = [];
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 1 - p.getY(i) / 700;
    colors.push(c.r * k, c.g * k, c.b * k);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const m = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, opacity: 1, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
  const beam = new THREE.Mesh(geo, m);
  beam.frustumCulled = false;
  beam.renderOrder = 2;
  return beam;
}
