// Short-lived combat visuals: tracers, muzzle flashes, impact sparks, explosions, rockets and
// grenades in flight, mender beams, orbital strike markers and beams.

import * as THREE from 'three';
import { WEAPONS, PROJECTILES, POWERS, TEAMS } from '../../shared/game/data.js';
import { stepProjectile } from '../../shared/game/arsenal.js';

const additive = (color, opacity = 1) => new THREE.MeshBasicMaterial({
  color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false,
});

let _spark = null;
function sparkTexture() {
  if (_spark) return _spark;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.7)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  _spark = new THREE.CanvasTexture(c);
  return _spark;
}

export class Effects {
  constructor(scene, terrain) {
    this.scene = scene;
    this.terrain = terrain;
    this.items = [];
    this.projectiles = new Map();
    this.unitCyl = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    this.sphere = new THREE.SphereGeometry(1, 16, 10);
    this.ring = new THREE.RingGeometry(0.92, 1, 48).rotateX(-Math.PI / 2);
    this.disc = new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2);
  }

  add(obj, life, update) {
    this.scene.add(obj);
    this.items.push({ obj, life, age: 0, update });
    return obj;
  }

  sprite(color, size, pos, life, grow = 0) {
    const m = new THREE.SpriteMaterial({ map: sparkTexture(), color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    const s = new THREE.Sprite(m);
    s.position.set(pos[0], pos[1], pos[2]);
    s.scale.setScalar(size);
    this.add(s, life, (o, k) => { o.material.opacity = 1 - k; if (grow) o.scale.setScalar(size * (1 + grow * k)); });
  }

  /** A shot's tracer from a to b (arrays). */
  tracer(a, b, weapon) {
    const w = WEAPONS[weapon];
    const color = w?.tracer || '#ffd27a';
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.5) return;
    const thick = weapon === 'rail' ? 0.07 : 0.025;
    const mesh = new THREE.Mesh(this.unitCyl, additive(color, weapon === 'rail' ? 1 : 0.85));
    mesh.position.set(a[0], a[1], a[2]);
    mesh.lookAt(b[0], b[1], b[2]);
    mesh.scale.set(thick, thick, len);
    const life = weapon === 'rail' ? 0.6 : 0.09;
    this.add(mesh, life, (o, k) => { o.material.opacity = (1 - k) * 0.9; if (weapon === 'rail') o.scale.x = o.scale.y = thick * (1 + k * 2); });
    this.sprite(color, weapon === 'scatter' ? 0.5 : 0.8, b, 0.18);
  }

  /**
   * A melee swing (DESIGN §17.2): a bright crescent that sweeps across the space between the attacker and its target.
   * a: attacker's weapon-hand point, b: the target's aim point (arrays). The Arc Blade swings a thin quick arc,
   * the Breaker a wide heavy one with a spark burst on a hit; a miss swings short of the target.
   */
  swing(a, b, weapon, hit = true) {
    const heavy = weapon === 'breaker';
    const color = WEAPONS[weapon]?.tracer || '#8fe8ff';
    const dx = b[0] - a[0], dz = b[2] - a[2], yaw = Math.atan2(dx, dz), len = Math.max(1.2, Math.min(3.4, Math.hypot(dx, dz)));
    const reach = hit ? len : len * 0.8;
    const geo = new THREE.RingGeometry(0.62, 1, 28, 1, -Math.PI * (heavy ? 0.62 : 0.5), Math.PI * (heavy ? 1.24 : 1));
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    // The arc lies in a plane tilted towards the viewer's side: a slanted slash across the target's chest.
    mesh.position.set(a[0] + Math.sin(yaw) * reach * 0.45, (a[1] + b[1]) / 2 + 0.1, a[2] + Math.cos(yaw) * reach * 0.45);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = yaw + Math.PI / 2;
    const tilt = heavy ? -0.2 : 0.55;
    const size = reach * (heavy ? 0.62 : 0.55);
    this.add(mesh, heavy ? 0.32 : 0.2, (o, k) => {
      o.material.opacity = 0.9 * (1 - k * k);
      o.rotation.x = tilt + (heavy ? -1.1 : 0.6) * (k - 0.5);
      o.rotation.z = (heavy ? 1 : -1) * (k - 0.5) * 1.6;
      o.scale.setScalar(size * (0.85 + k * 0.3));
    });
    if (hit) {
      this.sprite(color, heavy ? 2.4 : 1.5, b, 0.18, 0.6);
      if (heavy) this.sprite('#fff2c0', 3.2, [b[0], b[1] - 0.2, b[2]], 0.14, 0.8);
    }
  }

  /** A dash: a bright streak along the path (a, b arrays) fading fast. */
  streak(a, b, color = '#8fe8ff') {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.5) return;
    const mesh = new THREE.Mesh(this.unitCyl, additive(color, 0.6));
    mesh.position.set(a[0], a[1] + 0.9, a[2]);
    mesh.lookAt(b[0], b[1] + 0.9, b[2]);
    mesh.scale.set(0.5, 0.5, len);
    this.add(mesh, 0.25, (o, k) => { o.material.opacity = 0.6 * (1 - k); o.scale.x = o.scale.y = 0.5 * (1 - k * 0.8); });
    this.sprite(color, 2.2, [a[0], a[1] + 0.9, a[2]], 0.2, 0.5);
  }

  muzzle(pos, weapon) {
    const color = WEAPONS[weapon]?.tracer || '#ffd27a';
    this.sprite(color, weapon === 'scatter' || weapon === 'rail' ? 1.6 : 0.9, pos, 0.06);
  }

  beam(a, b, color = '#7dffb0') {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    const mesh = new THREE.Mesh(this.unitCyl, additive(color, 0.7));
    mesh.position.set(a[0], a[1], a[2]);
    mesh.lookAt(b[0], b[1], b[2]);
    mesh.scale.set(0.06, 0.06, len);
    this.add(mesh, 0.22, (o, k) => { o.material.opacity = 0.7 * (1 - k); o.scale.x = o.scale.y = 0.06 + Math.random() * 0.05; });
    this.sprite(color, 1.1, b, 0.2);
  }

  explosion(pos, size = 4, color = '#ffb050') {
    const ball = new THREE.Mesh(this.sphere, additive(color, 0.9));
    ball.position.set(pos[0], pos[1], pos[2]);
    this.add(ball, 0.5, (o, k) => { o.scale.setScalar(size * (0.3 + k * 0.9)); o.material.opacity = 0.9 * (1 - k); });
    this.sprite('#fff2c0', size * 2.2, pos, 0.25);
    const smoke = new THREE.Mesh(this.sphere, new THREE.MeshBasicMaterial({ color: '#2a2420', transparent: true, opacity: 0.5, depthWrite: false }));
    smoke.position.set(pos[0], pos[1] + size * 0.3, pos[2]);
    this.add(smoke, 1.6, (o, k, dt) => { o.scale.setScalar(size * (0.5 + k * 0.8)); o.position.y += dt * 2; o.material.opacity = 0.5 * (1 - k); });
    // Debris sparks.
    for (let i = 0; i < 10; i++) {
      const v = [(Math.random() - 0.5) * 18, Math.random() * 14, (Math.random() - 0.5) * 18];
      const m = new THREE.SpriteMaterial({ map: sparkTexture(), color: '#ffc060', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      const s = new THREE.Sprite(m);
      s.position.set(pos[0], pos[1], pos[2]);
      s.scale.setScalar(0.5);
      this.add(s, 0.8 + Math.random() * 0.4, (o, k, dt) => {
        v[1] -= 25 * dt;
        o.position.x += v[0] * dt; o.position.y += v[1] * dt; o.position.z += v[2] * dt;
        o.material.opacity = 1 - k;
      });
    }
  }

  /** A structure collapsing: a big blast and a column of smoke. */
  collapse(pos, radius) {
    this.explosion([pos[0], pos[1] + 2, pos[2]], radius * 1.2, '#ff8a3a');
    for (let i = 0; i < 4; i++) {
      const p = [pos[0] + (Math.random() - 0.5) * radius, pos[1] + 1 + Math.random() * 4, pos[2] + (Math.random() - 0.5) * radius];
      setTimeout(() => this.explosion(p, radius * 0.6), 120 + i * 160);
    }
  }

  // ---------------------------------------------------------------- projectiles

  addProjectile(p) {
    const def = PROJECTILES[p.kind];
    const team = TEAMS[p.team];
    const g = new THREE.Group();
    if (p.kind === 'grenade') {
      g.add(new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 6), new THREE.MeshStandardMaterial({ color: '#3a4030', roughness: 0.6 })));
      const blink = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 4), new THREE.MeshBasicMaterial({ color: '#ff3030' }));
      blink.position.y = 0.17;
      g.add(blink);
    } else {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.9, 8).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#555a66', roughness: 0.4, metalness: 0.5 }));
      g.add(body);
      const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: sparkTexture(), color: p.kind === 'shell' ? team.color : '#ffb060', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      flame.position.z = -0.6;
      flame.scale.setScalar(p.kind === 'shell' ? 1.6 : 1.2);
      g.add(flame);
    }
    g.position.fromArray(p.pos);
    this.scene.add(g);
    this.projectiles.set(p.id, { ...p, pos: [...p.pos], vel: [...p.vel], mesh: g, trail: 0, def });
  }

  removeProjectile(id) {
    const p = this.projectiles.get(id);
    if (!p) return;
    this.scene.remove(p.mesh);
    p.mesh.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    this.projectiles.delete(id);
  }

  // ---------------------------------------------------------------- powers

  strikeMarker(x, y, z, team, delay) {
    const def = POWERS.strike;
    const color = TEAMS[team].color;
    const ring = new THREE.Mesh(this.ring, additive(color, 0.9));
    ring.position.set(x, y + 0.3, z);
    ring.scale.setScalar(def.radius);
    this.add(ring, delay, (o, k) => { o.material.opacity = 0.5 + 0.5 * Math.sin(k * 40); o.rotation.y += 0.02; });
    const disc = new THREE.Mesh(this.disc, additive(color, 0.15));
    disc.position.set(x, y + 0.25, z);
    this.add(disc, delay, (o, k) => { o.scale.setScalar(def.radius * k); });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 300, 8, 1, true).translate(0, 150, 0), additive(color, 0.25));
    beam.position.set(x, y, z);
    this.add(beam, delay, (o, k) => { o.scale.x = o.scale.z = 1 + k * 3; });
  }

  strikeImpact(pos) {
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(4, 6, 400, 16, 1, true).translate(0, 200, 0), additive('#ffffff', 0.9));
    beam.position.set(pos[0], pos[1], pos[2]);
    this.add(beam, 0.7, (o, k) => { o.material.opacity = 0.9 * (1 - k); o.scale.x = o.scale.z = 1 - k * 0.8; });
    this.explosion(pos, POWERS.strike.radius, '#9fe8ff');
  }

  surge(x, y, z) {
    const def = POWERS.surge;
    const ring = new THREE.Mesh(this.ring, additive('#7dffb0', 0.9));
    ring.position.set(x, y + 0.5, z);
    this.add(ring, 1.2, (o, k) => { o.scale.setScalar(def.radius * k); o.material.opacity = 1 - k; });
    const dome = new THREE.Mesh(this.sphere, additive('#7dffb0', 0.25));
    dome.position.set(x, y, z);
    this.add(dome, 1.2, (o, k) => { o.scale.set(def.radius * k, def.radius * k * 0.5, def.radius * k); o.material.opacity = 0.25 * (1 - k); });
  }

  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;
      const k = Math.min(1, it.age / it.life);
      it.update?.(it.obj, k, dt);
      if (it.age >= it.life) {
        this.scene.remove(it.obj);
        if (it.obj.material) it.obj.material.dispose();
        if (it.obj.geometry && ![this.unitCyl, this.sphere, this.ring, this.disc].includes(it.obj.geometry)) it.obj.geometry.dispose();
        this.items.splice(i, 1);
      }
    }
    const h = (x, z) => this.terrain.heightAt(x, z);
    for (const p of this.projectiles.values()) {
      stepProjectile(p, dt, h);
      p.mesh.position.fromArray(p.pos);
      p.mesh.lookAt(p.pos[0] + p.vel[0], p.pos[1] + p.vel[1], p.pos[2] + p.vel[2]);
      p.trail -= dt;
      if (p.kind !== 'grenade' && p.trail <= 0) {
        p.trail = 0.03;
        const m = new THREE.SpriteMaterial({ map: sparkTexture(), color: '#bbb0a0', transparent: true, opacity: 0.35, depthWrite: false });
        const s = new THREE.Sprite(m);
        s.position.fromArray(p.pos);
        s.scale.setScalar(0.6);
        this.add(s, 0.7, (o, k) => { o.material.opacity = 0.35 * (1 - k); o.scale.setScalar(0.6 + k * 1.6); });
      }
      // Safety net if the server's 'boom' never arrives.
      p.age = (p.age || 0) + dt;
      if (p.age > p.def.life + 1) this.removeProjectile(p.id);
    }
  }
}
