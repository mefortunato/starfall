// Short-lived combat visuals: tracers, muzzle flashes, impacts, explosions, rockets and grenades in flight, mender
// beams, melee swing arcs, orbital strike markers, structure damage smoke. The drawing is pooled and GPU-driven in
// vfx.js (five draw calls, costs from the quality PRESETS vfx* fields; looks in vfx-data.js); this class is the
// game-facing API (unchanged names) plus the few pieces that are real objects: projectile bodies and swing arcs.

import * as THREE from 'three';
import { WEAPONS, PROJECTILES, POWERS, TEAMS, STRUCTURES } from '../../shared/game/data.js';
import { stepProjectile } from '../../shared/game/arsenal.js';
import { getQuality, onQualityChange } from './quality.js';
import { getPropKit } from './propkit.js';
import { effectModel, sizeScale } from './propkit-logic.js';
import { Vfx, teamFx, mixRgb } from './vfx.js';
import { SWING, EXHAUST, STRUCTURE_DAMAGE, ACTION_FX, ACTION_DEFAULT, ACTION_SKIP } from './vfx-data.js';

let _spark = null;
/** Soft round sprite texture for the projectile bodies (a DataTexture: no canvas, safe in tests). */
function sparkTexture() {
  if (_spark) return _spark;
  const n = 32, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = (x + 0.5) / n * 2 - 1, v = (y + 0.5) / n * 2 - 1;
      const a = Math.max(0, 1 - Math.hypot(u, v)) ** 1.6;
      const i = (y * n + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(a * 255);
    }
  }
  _spark = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  _spark.needsUpdate = true;
  return _spark;
}

const ARC_POOL = 6;

export class Effects {
  constructor(scene, terrain) {
    this.scene = scene;
    this.terrain = terrain;
    this.items = [];
    this.projectiles = new Map();
    this.game = null;
    this.vfx = new Vfx(scene, getQuality());
    this.unsub = onQualityChange((q) => this.vfx.rebuild(q));
    // Swing arcs: a few reusable crescent meshes with a gradient (hot outer edge, clear inner edge), never allocated per swing.
    this.arcGeo = { light: this.arcGeometry(false), heavy: this.arcGeometry(true) };
    this.arcs = [];
    for (let i = 0; i < ARC_POOL; i++) {
      const mesh = new THREE.Mesh(this.arcGeo.light, new THREE.MeshBasicMaterial({
        color: '#ffffff', vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      }));
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.arcs.push({ mesh, age: 0, life: 0, on: false, heavy: false, tilt: 0, size: 1, yaw: 0, tip: [0, 0, 0], color: '#8fe8ff', trail: 0 });
    }
    this.sdt = 0;      // structure damage poll accumulator
    this.roofs = new Map(); // structure type -> [{ h, ext }] tops of its solids (damage smoke starts there)
    this.arcCursor = 0;
  }

  /** Give the effects what only the game knows: who is on which team and what a shot hit. Called once by a client system. */
  bind(game) {
    this.game = game;
    // Action-bar actions arrive as `act` messages handled by the action bar; follow them for their look (once).
    const ab = game.actionBar;
    if (ab?.onAct && !ab.vfxWrapped) {
      const prev = ab.onAct.bind(ab);
      ab.onAct = (msg) => { prev(msg); try { this.onAct(msg); } catch (e) { console.warn('vfx act failed', e); } };
      ab.vfxWrapped = true;
    }
  }

  /** An `act` message { a, id, v?, at? }: the action's pulse, shield, heal motes or mark. */
  onAct(msg) {
    const g = this.game, id = msg?.id;
    if (!g || typeof id !== 'string' || ACTION_SKIP.test(id)) return;
    const who = g.posOf(msg.a);
    if (!who) return;
    const fx = ACTION_FX[id] || ACTION_DEFAULT, vfx = this.vfx;
    const tf = teamFx(this.teamAt(who));
    const color = fx.color || tf.core;
    const feet = this.terrain.heightAt(who[0], who[2]) + 0.15;
    const tgt = msg.v ? g.posOf(msg.v) : null;
    switch (fx.kind) {
      case 'heal': this.heal(tgt || who); break;
      case 'stun': if (tgt) vfx.stun([tgt[0], tgt[1] + 0.6, tgt[2]]); break;
      case 'mark':
        if (tgt) {
          vfx.flare([tgt[0], tgt[1] + 1.1, tgt[2]], color, 1.4, 0.5, -0.4);
          vfx.pulse(tgt[0], this.terrain.heightAt(tgt[0], tgt[2]) + 0.15, tgt[2], 0.3, 1.8, 0.45, color, 0.8, 0.15);
        }
        break;
      case 'strike':
        if (tgt) { vfx.slashHit(tgt, Math.atan2(tgt[0] - who[0], tgt[2] - who[2]), true, color); vfx.beam(who, tgt, color, 0.18, 0.04, 0, 1.4); }
        break;
      case 'tether':
        if (tgt) {
          const at = [tgt[0], tgt[1] + 0.9, tgt[2]];
          vfx.beam([who[0], who[1] + 1.2, who[2]], at, color, 0.45, 0.035, 0, 1.6, 0.9);
          vfx.flare(at, color, 1.1, 0.4, 0.5);
          vfx.pulse(tgt[0], this.terrain.heightAt(tgt[0], tgt[2]) + 0.15, tgt[2], 0.3, fx.r, 0.5, color, 0.8, 0.14);
        }
        break;
      case 'pillar':
        vfx.beam([who[0], feet, who[2]], [who[0], feet + 14, who[2]], color, 1.2, fx.r * 0.25, -0.5, 1.4, 0.8);
        vfx.pulse(who[0], feet, who[2], 0.4, fx.r, 1, color, 0.8, 0.12);
        break;
      case 'dome':
        for (let i = 0; i < 3; i++) vfx.pulse(who[0], feet + 0.2 + i * 0.7, who[2], 0.5, fx.r * (1 - i * 0.18), 0.6, color, 0.7, 0.12, i * 0.06);
        break;
      default:
        vfx.pulse(who[0], feet, who[2], 0.3, fx.r, 0.55, color, 0.75, 0.12);
        vfx.flare(who, color, 1.4, 0.25, 0.6);
    }
  }

  dispose() {
    this.unsub?.();
    this.vfx.dispose();
    for (const a of this.arcs) { this.scene.remove(a.mesh); a.mesh.material.dispose(); }
    this.arcGeo.light.dispose(); this.arcGeo.heavy.dispose();
    for (const id of [...this.projectiles.keys()]) this.removeProjectile(id);
  }

  // ---------------------------------------------------------------- what the game knows

  /** Team index of whoever stands at `p` (the local soldier, another soldier, a turret), or -1. */
  teamAt(p) {
    const g = this.game;
    if (!g) return -1;
    const me = g.soldier?.pos;
    if (me && Math.abs(p[0] - me.x) < 1.4 && Math.abs(p[2] - me.z) < 1.4 && p[1] - me.y > -0.5 && p[1] - me.y < 3) return g.team ?? -1;
    for (const [id, b] of g.bodies) {
      if (!b.alive || !b.pos) continue;
      if (Math.abs(p[0] - b.pos.x) < 1.6 && Math.abs(p[2] - b.pos.z) < 1.6 && p[1] - b.pos.y > -0.5 && p[1] - b.pos.y < 3) return g.roster.get(id)?.team ?? -1;
    }
    for (const s of g.structures.values()) {
      const d = s.data, r = STRUCTURES[d.type]?.radius ?? 3;
      if ((p[0] - d.x) ** 2 + (p[2] - d.z) ** 2 < (r + 1) ** 2) return d.team ?? -1;
    }
    return -1;
  }

  /** What a shot ended on: alien | structure | flesh | ground | air. */
  kindAt(p) {
    const g = this.game;
    if (g) {
      for (const sys of g.systems || []) {
        const list = sys.targets?.();
        if (!list) continue;
        for (const t of list) if ((p[0] - t.x) ** 2 + (p[2] - t.z) ** 2 < ((t.radius || 1) + 0.9) ** 2 && p[1] > t.y - 0.3 && p[1] < t.y + (t.height || 2) + 0.5) return 'alien';
      }
      for (const s of g.structures.values()) {
        const d = s.data, r = STRUCTURES[d.type]?.radius ?? 3;
        if ((p[0] - d.x) ** 2 + (p[2] - d.z) ** 2 < (r + 0.8) ** 2 && p[1] > d.y - 0.5 && p[1] < d.y + 40) return 'structure';
      }
      for (const [, b] of g.bodies) {
        if (!b.alive || !b.pos) continue;
        if ((p[0] - b.pos.x) ** 2 + (p[2] - b.pos.z) ** 2 < 1.5 && p[1] > b.pos.y - 0.3 && p[1] < b.pos.y + 2.5) return 'flesh';
      }
      const me = g.soldier?.pos;
      if (me && (p[0] - me.x) ** 2 + (p[2] - me.z) ** 2 < 1.2 && p[1] > me.y - 0.3 && p[1] < me.y + 2.5) return 'flesh';
    }
    return Math.abs(p[1] - this.terrain.heightAt(p[0], p[2])) < 0.9 ? 'ground' : 'air';
  }

  // ---------------------------------------------------------------- generic helpers (kept API)

  /** A freestanding object with an update function, for effects other modules author (items-view). */
  add(obj, life, update) {
    this.scene.add(obj);
    this.items.push({ obj, life, age: 0, update });
    return obj;
  }

  /** A soft flash at pos (array): colour, diameter, seconds, growth factor. */
  sprite(color, size, pos, life, grow = 0) {
    this.vfx.flare(pos, color, size, life, grow);
  }

  // ---------------------------------------------------------------- weapons

  /** A shot's bolt from a to b (arrays) in the shooter's team colour, muzzle sparks and an impact where it ends. */
  tracer(a, b, weapon) {
    const team = this.teamAt(a);
    if (!this.nearCamera(a)) this.vfx.muzzleSpray(a, b, weapon, team);
    this.vfx.tracer(a, b, weapon, team);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    if (len < 0.5) return;
    const kind = this.kindAt(b);
    this.vfx.impact(b, kind, a);
    if (weapon === 'rail') this.vfx.flare(b, '#7f9bff', 2.4, 0.25, 0.8);
  }

  /** The camera's own eye (first person): the view model draws that muzzle flash, a world flash would dazzle. */
  nearCamera(p) {
    const c = this.game?.camera?.position;
    return !!c && (p[0] - c.x) ** 2 + (p[1] - c.y) ** 2 + (p[2] - c.z) ** 2 < 2.25;
  }

  muzzle(pos, weapon) {
    if (this.nearCamera(pos)) return;
    this.vfx.muzzle(pos, weapon, this.teamAt(pos));
  }

  // ---------------------------------------------------------------- melee

  arcGeometry(heavy) {
    const geo = new THREE.RingGeometry(0.62, 1, 28, 1, -Math.PI * (heavy ? 0.62 : 0.5), Math.PI * (heavy ? 1.24 : 1));
    const pos = geo.attributes.position, col = new Float32Array(pos.count * 4);
    for (let i = 0; i < pos.count; i++) {
      const outer = Math.hypot(pos.getX(i), pos.getY(i)) > 0.8;
      // Outer edge hot and opaque, inner edge faint: the crescent reads as a blade's sweep, not a flat band.
      col[i * 4] = col[i * 4 + 1] = col[i * 4 + 2] = outer ? 1.35 : 0.55;
      col[i * 4 + 3] = outer ? 1 : 0.12;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
    return geo;
  }

  /**
   * A melee swing (DESIGN 17.2): a bright crescent that sweeps across the space between the attacker and its target.
   * a: attacker's weapon-hand point, b: the target's aim point (arrays). The Arc Blade swings a thin quick arc,
   * the Breaker a wide heavy one with a spark burst on a hit; a miss swings short of the target.
   */
  swing(a, b, weapon, hit = true) {
    const heavy = weapon === 'breaker' || weapon === 'ram';
    const team = this.teamAt(a);
    const baseColor = WEAPONS[weapon]?.tracer || '#8fe8ff';
    const mixed = team === 0 || team === 1 ? mixRgb(baseColor, teamFx(team).core, SWING.teamMix) : null;
    const dx = b[0] - a[0], dz = b[2] - a[2], yaw = Math.atan2(dx, dz), len = Math.max(1.2, Math.min(3.4, Math.hypot(dx, dz)));
    const reach = hit ? len : len * 0.8;
    const arc = this.arcs[this.arcCursor];
    this.arcCursor = (this.arcCursor + 1) % this.arcs.length;
    const m = arc.mesh;
    m.geometry = heavy ? this.arcGeo.heavy : this.arcGeo.light;
    if (mixed) m.material.color.setRGB(mixed[0], mixed[1], mixed[2]); else m.material.color.set(baseColor);
    // The arc lies in a plane tilted towards the viewer's side: a slanted slash across the target's chest.
    m.position.set(a[0] + Math.sin(yaw) * reach * 0.45, (a[1] + b[1]) / 2 + 0.1, a[2] + Math.cos(yaw) * reach * 0.45);
    m.rotation.order = 'YXZ';
    m.rotation.y = yaw + Math.PI / 2;
    Object.assign(arc, { age: 0, life: heavy ? 0.32 : 0.2, on: true, heavy, tilt: heavy ? -0.2 : 0.55, size: reach * (heavy ? 0.62 : 0.55), yaw });
    arc.tip[0] = m.position.x; arc.tip[1] = m.position.y; arc.tip[2] = m.position.z;
    arc.color = mixed || baseColor;
    m.visible = true;
    // Anticipation: a glint on the blade as it starts to move; the hit is the flash and sparks at the target.
    this.vfx.flare([a[0], a[1], a[2]], baseColor, heavy ? 0.9 : 0.6, 0.09, -0.4);
    if (hit) this.vfx.slashHit(b, yaw, heavy, mixed || baseColor);
  }

  /** A dash: a bright streak along the path (a, b arrays) fading fast, with a landing burst. */
  streak(a, b, color = '#8fe8ff') {
    this.vfx.dash(a, b, color);
  }

  /** A mender beam, or any straight beam from a to b. */
  beam(a, b, color = '#7dffb0') {
    this.vfx.beam(a, b, color, 0.22, 0.07, 0.3, 1.2);
    this.vfx.flare(b, color, 1.1, 0.2, 0.4);
  }

  /** Green and white motes over a healed target (a chest point). */
  heal(pos) {
    // The same heal arrives as a `hit` (to the healer and the healed) and as an `act` (to everyone near): draw it once.
    const v = this.vfx, last = this.lastHeal || (this.lastHeal = [0, 0, -9]);
    if (v.time - last[2] < 0.4 && Math.abs(pos[0] - last[0]) < 1.5 && Math.abs(pos[2] - last[1]) < 1.5) return;
    last[0] = pos[0]; last[1] = pos[2]; last[2] = v.time;
    v.heal(pos, this.terrain.heightAt(pos[0], pos[2]));
  }

  /** A stun (Stagger): ring and glints at the target's head. */
  stun(pos) { this.vfx.stun(pos); }

  // ---------------------------------------------------------------- blasts

  explosion(pos, size = 4, color = '#ffb050') {
    this.vfx.explosion(pos, size, color, this.terrain.heightAt(pos[0], pos[2]));
  }

  /** A structure collapsing: a big blast, chained secondary blasts and a pall of smoke. */
  collapse(pos, radius) {
    this.vfx.explosion([pos[0], pos[1] + 2, pos[2]], radius * 1.2, '#ff8a3a', this.terrain.heightAt(pos[0], pos[2]));
    for (let i = 0; i < 4; i++) {
      const v = this.vfx;
      const p = [pos[0] + v.r(-0.5, 0.5) * radius, pos[1] + 1 + v.r(0, 4), pos[2] + v.r(-0.5, 0.5) * radius];
      this.vfx.explosion(p, radius * 0.6, '#ff9a4a', this.terrain.heightAt(p[0], p[2]), 0.12 + i * 0.16);
    }
  }

  // ---------------------------------------------------------------- projectiles

  addProjectile(p) {
    const def = PROJECTILES[p.kind];
    const team = TEAMS[p.team];
    const g = new THREE.Group();
    const pk = p.kind === 'grenade' ? getPropKit() : null, slot = pk && effectModel('grenade');
    if (slot && pk.has(slot.model)) {
      // Q.10: the Essentials Kit grenade, its long axis along the flight direction (lookAt points +z along the velocity).
      const inner = pk.mesh(slot.model, sizeScale(pk.dims(slot.model), slot.size), false);
      inner.rotation.x = Math.PI / 2;
      inner.position.z = -slot.size * 0.5;
      g.add(inner);
    } else if (p.kind === 'grenade') {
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
    // Launch: the muzzle flash was drawn by the shot event; this is the first puff of exhaust.
    this.vfx.exhaust(p.pos, p.vel[0], p.vel[1], p.vel[2], p.kind === 'shell' ? team?.color : '#ffb060');
  }

  removeProjectile(id) {
    const p = this.projectiles.get(id);
    if (!p) return;
    this.scene.remove(p.mesh);
    p.mesh.traverse((o) => { if (o.userData.shared) return; o.geometry?.dispose(); o.material?.dispose(); });   // kit meshes (Q.10) are shared
    this.projectiles.delete(id);
  }

  // ---------------------------------------------------------------- powers

  /** The orbital strike's marker: a telegraph disc that fills over the delay and a column of light, in the commander's team colour. */
  strikeMarker(x, y, z, team, delay) {
    const def = POWERS.strike, color = TEAMS[team].color;
    this.vfx.telegraph(x, y, z, def.radius, delay, color);
    this.vfx.beam([x, y, z], [x, y + 160, z], color, delay, 0.35, 1.5, 1.1, 0.35);
  }

  /** Supply Drop: a disc where the crate will land and a column of light that lasts until it does. */
  supplyDrop(x, y, z, team, delay) {
    const def = POWERS.supply, color = TEAMS[team].color;
    this.vfx.telegraph(x, y, z, def.radius, delay, color);
    this.vfx.beam([x, y, z], [x, y + 120, z], '#ffc04a', delay, 0.3, 1.2, 0.9, 0.3);
    this.vfx.pulse(x, y + 0.3, z, 1, def.radius * 2, 1, color, 0.9, 0.08);
  }

  strikeImpact(pos) {
    this.vfx.beam([pos[0], pos[1] + 320, pos[2]], pos, '#ffffff', 0.7, 3.2, -0.6, 1.5, 0.95);
    this.vfx.explosion(pos, POWERS.strike.radius, '#9fe8ff', this.terrain.heightAt(pos[0], pos[2]));
    this.vfx.pulse(pos[0], pos[1] + 0.2, pos[2], 1, POWERS.strike.radius * 2.4, 0.7, '#cfefff', 0.8, 0.1);
  }

  surge(x, y, z) {
    const def = POWERS.surge;
    this.vfx.pulse(x, y + 0.3, z, 1, def.radius, 1.2, '#7dffb0', 0.9, 0.08);
    this.vfx.pulse(x, y + 0.35, z, 1, def.radius * 0.6, 0.8, '#f0fff6', 0.5, 0.1, 0.1);
    const n = this.vfx.n(24);
    for (let i = 0; i < n; i++) {
      const a = this.vfx.r(0, 6.283), r = def.radius * Math.sqrt(this.vfx.r(0.05, 1)) * 0.9;
      this.vfx.heal([x + Math.cos(a) * r, y + 1.5, z + Math.sin(a) * r], y);
    }
  }

  // ---------------------------------------------------------------- frame

  update(dt) {
    const vfx = this.vfx;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;
      const k = Math.min(1, it.age / it.life);
      it.update?.(it.obj, k, dt);
      if (it.age >= it.life) {
        this.scene.remove(it.obj);
        it.obj.material?.dispose();
        this.items.splice(i, 1);
      }
    }
    for (const arc of this.arcs) {
      if (!arc.on) continue;
      arc.age += dt;
      const k = Math.min(1, arc.age / arc.life), m = arc.mesh;
      m.material.opacity = 0.95 * (1 - k * k);
      m.rotation.x = arc.tilt + (arc.heavy ? -1.1 : 0.6) * (k - 0.5);
      m.rotation.z = (arc.heavy ? 1 : -1) * (k - 0.5) * 1.6;
      m.scale.setScalar(arc.size * (0.85 + k * 0.3));
      arc.trail -= dt;
      if (arc.trail <= 0 && k < 0.8) { arc.trail = 0.04; vfx.slashTrail(arc.tip, arc.yaw, arc.color); }
      if (k >= 1) { arc.on = false; m.visible = false; }
    }
    const h = (x, z) => this.terrain.heightAt(x, z);
    const gap = EXHAUST.interval[Math.min(2, vfx.q.vfxTrails)] || 0.06;
    for (const p of this.projectiles.values()) {
      stepProjectile(p, dt, h);
      p.mesh.position.fromArray(p.pos);
      p.mesh.lookAt(p.pos[0] + p.vel[0], p.pos[1] + p.vel[1], p.pos[2] + p.vel[2]);
      p.trail -= dt;
      if (p.kind !== 'grenade' && p.trail <= 0) {
        p.trail = Math.max(gap, 0.02);
        vfx.exhaust(p.pos, p.vel[0], p.vel[1], p.vel[2], p.kind === 'shell' ? TEAMS[p.team]?.color : null);
      } else if (p.kind === 'grenade' && p.trail <= 0 && vfx.q.vfxTrails > 0) {
        p.trail = 0.12;
        vfx.flare(p.pos, '#ff5030', 0.3, 0.12, -0.5);
      }
      // Safety net if the server's 'boom' never arrives.
      p.age = (p.age || 0) + dt;
      if (p.age > p.def.life + 1) this.removeProjectile(p.id);
    }
    this.sdt += dt;
    if (this.sdt >= STRUCTURE_DAMAGE.poll) { this.damageSmoke(this.sdt); this.sdt = 0; }
    vfx.update(dt);
  }

  /** Smoke from badly hurt structures, fire from nearly dead ones: the worst nearest `vfxStructureSmoke` of them. */
  damageSmoke(dt) {
    const g = this.game, vfx = this.vfx, cap = vfx.q.vfxStructureSmoke, D = STRUCTURE_DAMAGE;
    if (!g?.structures || cap <= 0) return;
    const cam = g.camera?.position;
    const list = this.damaged || (this.damaged = []);
    list.length = 0;
    for (const s of g.structures.values()) {
      const d = s.data;
      if (!(d.progress >= 1) || !(d.hp > 0)) continue;
      const max = d.maxHp || STRUCTURES[d.type]?.hp;
      if (!max) continue;
      const f = d.hp / max;
      if (f >= D.smokeBelow) continue;
      const dist = cam ? Math.hypot(cam.x - d.x, cam.z - d.z) : 0;
      if (dist > D.maxRange) continue;
      list.push({ d, f, dist });
    }
    list.sort((a, b) => a.dist - b.dist);
    for (let i = 0; i < Math.min(cap, list.length); i++) {
      const { d, f } = list[i], fire = f < D.fireBelow;
      const st = STRUCTURES[d.type];
      const size = Math.min(D.sizeMax, Math.max(D.sizeMin, st.radius / D.sizeRef));   // a spire burns bigger than a turret
      const rate = (fire ? D.fireRate : D.smokeRate) * (1 - f / D.smokeBelow * 0.5) * dt * vfx.q.vfxDensity * Math.sqrt(size);
      const n = Math.floor(rate + vfx.rnd());
      // From the top of one of its solids (a puff inside the model would be hidden by it), over that solid's middle.
      let tops = this.roofs.get(d.type);
      if (!tops) {
        tops = (st.solids || []).map((q) => ({ h: q.h || 2, ext: (q.kind === 'cyl' ? q.r : Math.min(q.hx || 2, q.hz || 2)) * 0.6 }));
        if (!tops.length) tops.push({ h: 2, ext: st.radius * 0.3 });
        this.roofs.set(d.type, tops);
      }
      const top = tops[Math.floor(vfx.rnd() * tops.length)];
      const p = [d.x + vfx.r(-top.ext, top.ext), d.y + top.h + 1.5, d.z + vfx.r(-top.ext, top.ext)];
      for (let j = 0; j < n; j++) vfx.damage(p, fire, size);
    }
  }
}
