// One match on screen. Builds the scene from the server's welcome, applies everything the
// match sends, and runs the frame loop for whichever seat the player is in: a soldier (tab-target
// combat: Tab or a click picks a target, Q toggles auto-attack), the commander's top-down view, or
// the respawn screen in between.

import * as THREE from 'three';
import { ANIM } from '../../shared/constants.js';
import { getRace } from '../../shared/races.js';
import { Colliders } from '../../shared/collision.js';
import { TEAMS, STRUCTURES, WEAPON_IDS, structureSolids, structureName } from '../../shared/game/data.js';
import { COMBAT, WEAPON_COMBAT } from '../../shared/game/combat-data.js';
import { generateMap, mapTerrain } from '../../shared/game/map.js';
import { terrainHit, rayCylinder } from '../../shared/game/ray.js';
import { World } from './world.js';
import { createSky, HORIZON, SUN_DIR } from './sky.js';
import { Character } from './character.js';
import { StructureView, buildWell } from './structures.js';
import { Effects } from './effects.js';
import { Soldier } from './fps.js';
import { Commander } from './commander.js';
import { Hud } from './hud.js';
import { gunModel } from './viewmodel.js';
import { sfx, setListener } from './sfx.js';
import { CLIENT_SYSTEMS } from './systems/index.js';
import { createPost } from './post.js';

const INTERP_DELAY = 110; // ms: other soldiers are drawn slightly in the past, between two snapshots

export class Game {
  constructor({ renderer, net, welcome, name, onMenu, onAgain }) {
    this.renderer = renderer;
    this.canvas = renderer.domElement;
    this.net = net;
    this.onMenu = onMenu;
    this.onAgain = onAgain;
    this.myName = name;
    this.disposed = false;

    // ---- world
    this.seed = welcome.seed;
    this.map = generateMap(welcome.seed);
    this.terrain = mapTerrain(this.map);
    this.colliders = new Colliders();
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(HORIZON, 140, 420);
    this.camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.08, 3000);
    this.scene.add(this.camera);
    this.post = createPost(this);
    this.scene.add(new THREE.HemisphereLight('#b49cf0', '#8a4a30', 1.7));
    this.sun = new THREE.DirectionalLight('#ffd2a8', 3.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 320 });
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.05;
    this.scene.add(this.sun, this.sun.target);
    this.sky = createSky(this.scene);
    this.world = new World(this.scene, this.terrain);
    this.effects = new Effects(this.scene, this.terrain);
    this.wells = this.map.wells.map((w) => {
      const v = buildWell();
      v.group.position.set(w.x, this.terrain.heightAt(w.x, w.z), w.z);
      this.scene.add(v.group);
      return { w, v };
    });
    this.orderBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.6, 0.6, 120, 8, 1, true).translate(0, 60, 0),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.orderBeam.visible = false;
    this.scene.add(this.orderBeam);

    // ---- match state
    this.myId = welcome.you;
    this.roster = new Map();
    this.bodies = new Map();
    this.structures = new Map();
    this.teamInfo = [];
    this.time = welcome.time;
    for (const p of welcome.players) this.addRoster(p);
    const me = this.roster.get(this.myId);
    this.team = me.team;
    this.teamDef = TEAMS[this.team];
    this.race = getRace(me.race);
    this.role = me.role;
    for (const s of welcome.structures) this.addStructure(s);
    for (const t of welcome.teams) this.teamInfo[t.team] = t;
    for (const pr of welcome.projectiles) this.effects.addProjectile(pr);
    this.flux = this.teamInfo[this.team]?.flux ?? 0;
    this.credits = 0;
    this.hp = 0;
    this.respawnIn = 3;
    this.mode = 'dead';

    // ---- controllers & UI
    this.soldier = new Soldier(this);
    this.myBody = new Character(this.race.id, me.color, null);
    this.myBody.group.visible = false;
    this.scene.add(this.myBody.group);
    this.commanderCtl = null;
    this.hud = new Hud(this);
    this.target = null;       // my target's id (the match owns it; from snap.me[4])
    this.attackOn = false;    // auto-attack on (snap.me[5])
    this.targetLine = document.createElement('div');
    this.targetLine.id = 'target-line';
    this.targetLine.style.cssText = 'position:fixed;left:50%;bottom:92px;transform:translateX(-50%);padding:3px 10px;background:#0009;color:#e8f0ff;font:13px monospace;border-radius:4px;pointer-events:none;z-index:5';
    this.targetLine.hidden = true;
    document.body.append(this.targetLine);
    this.hud.sendLoadout();
    this.setRole(this.role);
    this.keys = new Set();
    this.mouse = { left: false, right: false };
    this.locked = false;
    this.chatting = false;
    this.showScores = false;
    this.bindInput();
    this.systems = CLIENT_SYSTEMS.map((make) => make(this));
    for (const sys of this.systems) sys.onWelcome?.(welcome.sys?.[sys.id]);

    const at = this.map.bases[this.team];
    this.world.warmUp(new THREE.Vector3(at.x, 0, at.z), 3);
    this.hud.toast(`You fight for ${this.teamDef.name}. ${this.teamDef.motto}`, 'info', 6000);
    this.hud.chat(null, `Battle on map ${this.seed}. Destroy the enemy ${structureName('stronghold', 1 - this.team)} to win.`, 'sys');
    if (welcome.over) this.onEnd({ winner: welcome.over.winner, time: welcome.over.time, stats: welcome.over.stats });

    this.last = performance.now();
    this.hudT = 0;
    this.raf = requestAnimationFrame((t) => this.frame(t));
    this.pingTimer = setInterval(() => net.send({ t: 'ping', c: performance.now() }), 3000);
  }

  // ================================================================ helpers

  get tech() { return new Set(this.teamInfo[this.team]?.tech || []); }

  strongholdOf(team) {
    for (const s of this.structures.values()) if (s.data.team === team && s.data.type === 'stronghold') return s;
    return null;
  }

  spawnPoints() {
    const list = [...this.structures.values()].filter((s) => s.data.team === this.team && STRUCTURES[s.data.type].spawn && s.data.progress >= 1);
    return list.sort((a, b) => (a.data.type === 'stronghold' ? -1 : 0) - (b.data.type === 'stronghold' ? -1 : 0));
  }

  placementContext() {
    return {
      structures: [...this.structures.values()].map((s) => s.data), wells: this.map.wells, terrain: this.terrain,
      radius: this.map.radius, flux: this.flux, tech: this.tech,
    };
  }

  /** Screen position of a world point, or null if behind the camera. */
  project(x, y, z) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    if (v.z > 1) return null;
    return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight };
  }

  /**
   * Local ray test for tracers and aiming: terrain, structures and soldiers.
   * Returns { end, t, friendly } (friendly: the ray ends on something of my team).
   */
  trace(o, d, range, friendlyToo = false, noBodies = false) {
    let best = range, friendly = false;
    const g = terrainHit(this.terrain, o, d, range);
    if (g !== null) best = g;
    const c = this.colliders.raycast(o[0], o[1], o[2], d[0], d[1], d[2], best);
    if (c) { best = c.t; friendly = this.structures.get(c.c.owner)?.data.team === this.team; }
    if (!noBodies) {
      for (const [id, b] of this.bodies) {
        if (!b.alive || id === this.myId) continue;
        const r = this.roster.get(id);
        if (!r || (!friendlyToo && r.team === this.team)) continue;
        const race = getRace(r.race);
        const t = rayCylinder(o, d, b.pos, race.radius + 0.1, race.height, best);
        if (t !== null && t < best) { best = t; friendly = r.team === this.team; }
      }
    }
    return { t: best, end: [o[0] + d[0] * best, o[1] + d[1] * best, o[2] + d[2] * best], friendly };
  }

  // ================================================================ roster, bodies, structures

  addRoster(p) {
    this.roster.set(p.id, { ...p, kills: p.kills || 0, deaths: p.deaths || 0, assists: 0, damage: 0 });
    if (p.id !== this.myId && !this.bodies.has(p.id)) this.makeBody(p);
  }

  makeBody(p) {
    const ally = p.team === this.team;
    const character = new Character(p.race, p.color, ally ? p.name : null);
    character.group.visible = !!p.alive;
    this.scene.add(character.group);
    const [x, y, z] = p.pos || [0, 0, 0];
    character.group.position.set(x, y, z);
    const body = {
      character, alive: !!p.alive, pos: new THREE.Vector3(x, y, z), buf: [], weapon: null, gun: null,
      dying: 0, team: p.team,
    };
    this.bodies.set(p.id, body);
    this.setGun(body, p.items?.[0] || 'pistol');
  }

  setGun(body, weapon) {
    if (body.weapon === weapon) return;
    body.weapon = weapon;
    if (body.gun) body.character.group.remove(body.gun);
    body.gun = gunModel(weapon, body.team);
    body.gun.scale.setScalar(1.5);
    body.gun.rotation.y = Math.PI; // model guns point -Z; characters face +Z
    body.gun.position.set(-0.28, body.character.height * 0.58, 0.35);
    body.character.group.add(body.gun);
  }

  removeBody(id) {
    const b = this.bodies.get(id);
    if (!b) return;
    this.scene.remove(b.character.group);
    b.character.dispose();
    this.bodies.delete(id);
  }

  addStructure(s) {
    if (this.structures.has(s.id)) return;
    const data = { ...s };
    const view = new StructureView(this.scene, data);
    const solids = structureSolids(s.type, s.x, s.y, s.z, s.rot, s.id).map((c) => this.colliders.add(c));
    this.structures.set(s.id, { data, view, solids });
    if (s.type === 'extractor') this.refreshWells();
  }

  removeStructure(id, boom) {
    const s = this.structures.get(id);
    if (!s) return;
    for (const c of s.solids) this.colliders.remove(c);
    s.view.dispose();
    this.structures.delete(id);
    if (boom) {
      this.effects.collapse([s.data.x, s.data.y, s.data.z], STRUCTURES[s.data.type].radius);
      sfx.boom([s.data.x, s.data.y, s.data.z], true);
    }
    if (s.data.type === 'extractor') this.refreshWells();
    if (this.commanderCtl?.selected === id) this.commanderCtl.selected = null;
  }

  refreshWells() {
    const taken = new Set([...this.structures.values()].filter((s) => s.data.type === 'extractor').map((s) => s.data.well));
    for (const { w, v } of this.wells) v.group.visible = !taken.has(w.id);
  }

  setRole(role) {
    this.role = role;
    const r = this.roster.get(this.myId);
    if (r) r.role = role;
    if (role === 'commander') {
      this.soldier.die();
      this.mode = 'commander';
      if (!this.commanderCtl) this.commanderCtl = new Commander(this);
      document.exitPointerLock?.();
      this.scene.fog.near = 260; this.scene.fog.far = 900;
      this.hud.toast('You have command. Build up your base, give orders, call in powers.', 'info', 6000);
    } else {
      if (this.commanderCtl) { this.commanderCtl.dispose(); this.commanderCtl = null; }
      for (const s of this.structures.values()) s.view.showBar = false;
      this.mode = this.soldier.alive ? 'soldier' : 'dead';
      this.scene.fog.near = 140; this.scene.fog.far = 420;
    }
  }

  // ================================================================ messages

  onMessage(msg) {
    if (this.disposed) return;
    switch (msg.t) {
      case 'snap': this.onSnap(msg); break;
      case 'pj': this.addRoster(msg.p); break;
      case 'pl': this.roster.delete(msg.id); this.removeBody(msg.id); break;
      case 'role': {
        const r = this.roster.get(msg.id);
        if (r) r.role = msg.role;
        if (msg.id === this.myId) this.setRole(msg.role);
        else if (msg.role === 'commander') { const b = this.bodies.get(msg.id); if (b) { b.alive = false; b.character.group.visible = false; } }
        break;
      }
      case 'team': this.teamInfo[msg.team] = msg; if (msg.team === this.team) this.flux = msg.flux; break;
      case 'sadd': this.addStructure(msg.s); if (msg.s.team === this.team && this.mode === 'commander') sfx.build(); break;
      case 'sdel': this.removeStructure(msg.id, msg.boom); break;
      case 'spawn': this.onSpawn(msg); break;
      case 'die': this.onDie(msg); break;
      case 'shot': this.onShot(msg); break;
      case 'mend': this.effects.beam(msg.o, msg.e); sfx.mend(msg.o); break;
      case 'proj': this.effects.addProjectile(msg); if (msg.kind !== 'grenade') sfx.shot(msg.kind === 'shell' ? 'launcher' : 'launcher', msg.pos); break;
      case 'boom':
        if (msg.id) this.effects.removeProjectile(msg.id);
        if (msg.kind === 'strike') { this.effects.strikeImpact(msg.pos); sfx.boom(msg.pos, true); } else {
          this.effects.explosion(msg.pos, msg.kind === 'grenade' ? 5 : 3.5);
          sfx.boom(msg.pos);
        }
        break;
      case 'power':
        if (msg.kind === 'strike') this.effects.strikeMarker(msg.x, msg.y, msg.z, msg.team, msg.delay);
        else this.effects.surge(msg.x, msg.y, msg.z);
        if (msg.kind === 'strike' && msg.team !== this.team) this.hud.toast('Orbital strike incoming!', 'alert', 3000);
        break;
      case 'hit': this.onHit(msg); break;
      case 'target': this.onTarget(msg); break;
      case 'hurt': this.hud.hurt(msg.dmg, msg.from); break;
      case 'push': this.soldier.vel.x += msg.v[0]; this.soldier.vel.y += msg.v[1]; this.soldier.vel.z += msg.v[2]; this.soldier.onGround = false; break;
      case 'correct': this.soldier.pos.fromArray(msg.p); this.soldier.vel.set(0, 0, 0); break;
      case 'chat': this.hud.chat(msg, msg.m, null, msg.team !== null); break;
      case 'sys': this.hud.chat(null, msg.m, 'sys'); break;
      case 'note': this.hud.toast(msg.m, 'info', 3000); break;
      case 'alert': this.hud.toast(msg.m, 'alert', 4000); sfx.alarm(); break;
      case 'err': this.hud.toast(msg.m, 'err', 3000); sfx.deny(); break;
      case 'end': this.onEnd(msg); break;
      case 'pong': this.ping = Math.round(performance.now() - msg.c); break;
      default:
        for (const sys of this.systems) {
          const h = sys.messages && Object.hasOwn(sys.messages, msg.t) ? sys.messages[msg.t] : null;
          if (h) { h(msg); break; }
        }
    }
  }

  onSnap(msg) {
    this.time = msg.time;
    this.flux = msg.flux;
    const [hp, credits, respawn, deploy, target, attack] = msg.me;
    this.target = target ?? null;
    this.attackOn = attack === 1;
    this.hp = hp;
    this.credits = credits;
    this.respawnIn = respawn;
    this.deployQueued = deploy === 1;
    const now = performance.now();
    for (const [id, x, y, z, r, pi, a, hp2, w] of msg.ps) {
      if (id === this.myId) continue;
      const b = this.bodies.get(id);
      if (!b) continue;
      if (!b.alive) {
        // Back in the game: jump straight there instead of sliding from the last spot.
        b.alive = true; b.dying = 0; b.buf.length = 0;
        b.character.group.visible = true;
        b.character.group.rotation.x = 0;
      }
      b.hp = hp2;
      b.buf.push({ t: now, x, y, z, r, a, pi });
      while (b.buf.length > 2 && b.buf[1].t < now - 1000) b.buf.shift();
      const weapon = WEAPON_IDS[w];
      if (weapon) this.setGun(b, weapon);
    }
    for (const [id, hp2, progress] of msg.st) {
      const s = this.structures.get(id);
      if (!s) continue;
      s.data.hp = hp2;
      s.data.progress = progress;
      s.view.refresh();
    }
    for (const s of this.structures.values()) s.view.aim = null;
    for (const [id, aim] of msg.aims) { const s = this.structures.get(id); if (s) s.view.aim = aim; }
    for (const sys of this.systems) sys.onSnap?.(msg.sys?.[sys.id]);
  }

  onSpawn(msg) {
    const r = this.roster.get(msg.id);
    if (r) r.alive = true;
    if (msg.id === this.myId) {
      this.soldier.spawn(msg.pos, msg.yaw, msg.items);
      this.hp = msg.hp;
      if (this.role === 'soldier') {
        this.mode = 'soldier';
        this.lock();
      }
      return;
    }
    const b = this.bodies.get(msg.id);
    if (!b) return;
    b.alive = true; b.dying = 0; b.buf.length = 0;
    b.pos.fromArray(msg.pos);
    b.character.group.position.fromArray(msg.pos);
    b.character.group.rotation.set(0, msg.yaw + Math.PI, 0);
    b.character.group.visible = true;
    this.setGun(b, msg.items[0]);
  }

  onDie(msg) {
    const v = this.roster.get(msg.id), k = msg.by != null ? this.roster.get(msg.by) : null;
    if (v) { v.alive = false; if (!msg.silent) v.deaths++; }
    if (k && k !== v && !msg.silent) k.kills++;
    if (!msg.silent) this.hud.kill(k, v, msg.w, msg.s ? { type: msg.s, team: msg.st } : null);
    if (msg.id === this.myId) {
      this.soldier.die();
      if (this.role === 'soldier') {
        this.mode = 'dead';
        this.deathAt = this.soldier.pos.clone();
        document.exitPointerLock?.();
        if (!msg.silent) this.hud.toast(k && k !== v ? `Killed by ${k.name}` : 'You died', 'alert', 3000);
      }
      return;
    }
    const b = this.bodies.get(msg.id);
    if (b) { b.alive = false; b.dying = 0.001; }
  }

  // ---------------------------------------------------------------- tab-target combat (minimal glue; C.4 builds the real UI)

  /** World position of a target id (a chest-height point), or null if unknown here. */
  posOf(id) {
    if (typeof id !== 'string') return null;
    if (/^p\d+$/.test(id)) {
      const n = +id.slice(1), r = this.roster.get(n), h = r ? getRace(r.race).height : 1.9;
      if (n === this.myId) return [this.soldier.pos.x, this.soldier.pos.y + h * 0.7, this.soldier.pos.z];
      const b = this.bodies.get(n);
      return b?.alive ? [b.pos.x, b.pos.y + h * 0.6, b.pos.z] : null;
    }
    if (/^s\d+$/.test(id)) {
      const s = this.structures.get(+id.slice(1))?.data;
      return s ? [s.x, s.y + (STRUCTURES[s.type].turret?.muzzle ?? 2.5), s.z] : null;
    }
    const a = this.systems.find((q) => q.id === 'aliens')?.targets().find((t) => t.id === id);
    return a ? [a.x, a.y + a.height * 0.6, a.z] : null;
  }

  /** Name, hp fraction and radius of a target id, for the target line. */
  describe(id) {
    if (/^p\d+$/.test(id)) {
      const r = this.roster.get(+id.slice(1)), b = this.bodies.get(+id.slice(1));
      if (!r) return null;
      return { name: r.name, hp: b?.hp !== undefined ? `${b.hp}/${getRace(r.race).hp}` : '', radius: getRace(r.race).radius };
    }
    if (/^s\d+$/.test(id)) {
      const s = this.structures.get(+id.slice(1))?.data;
      return s ? { name: structureName(s.type, s.team), hp: `${s.hp}/${s.maxHp}`, radius: STRUCTURES[s.type].radius } : null;
    }
    const a = this.systems.find((q) => q.id === 'aliens')?.targets().find((t) => t.id === id);
    return a ? { name: a.name, hp: `${Math.round(a.hp * 100)}%`, radius: a.radius } : null;
  }

  /** Enemy soldiers and aliens as { id, x, y, z, h, radius }: what Tab cycles through. */
  enemies() {
    const out = [];
    for (const [id, b] of this.bodies) {
      const r = this.roster.get(id);
      if (!b.alive || !r || r.team === this.team) continue;
      const race = getRace(r.race);
      out.push({ id: `p${id}`, x: b.pos.x, y: b.pos.y, z: b.pos.z, h: race.height, radius: race.radius });
    }
    for (const a of this.systems.find((q) => q.id === 'aliens')?.targets() || []) out.push({ id: a.id, x: a.x, y: a.y, z: a.z, h: a.height, radius: a.radius });
    return out;
  }

  /** Tab / Shift+Tab: the next (dir 1) or previous enemy in front of me, nearest first, with a clear line. */
  cycleTarget(dir) {
    const s = this.soldier, eye = s.eye(new THREE.Vector3()), f = s.forward(new THREE.Vector3());
    const list = [];
    for (const e of this.enemies()) {
      const to = [e.x - eye.x, e.y + e.h * 0.6 - eye.y, e.z - eye.z], d = Math.hypot(...to);
      if (d > COMBAT.selectRange || d < 0.1) continue;
      if ((to[0] * f.x + to[1] * f.y + to[2] * f.z) / d < 0.3) continue; // in front of me
      if (this.trace(eye.toArray(), to.map((v) => v / d), d, true, true).t < d - e.radius - 0.5) continue; // not behind a wall
      list.push({ id: e.id, d });
    }
    if (!list.length) return;
    list.sort((a, b) => a.d - b.d);
    const i = list.findIndex((e) => e.id === this.target);
    const next = i < 0 ? (dir > 0 ? 0 : list.length - 1) : (i + dir + list.length) % list.length;
    this.net.send({ t: 'target', id: list[next].id });
  }

  /** Left click: target the soldier, structure or alien under the crosshair (empty ground keeps the target). */
  pickTarget() {
    const cam = this.camera, o = cam.position.toArray();
    const d = cam.getWorldDirection(new THREE.Vector3()).toArray();
    let best = COMBAT.selectRange * 1.5, id = null;
    const wall = this.colliders.raycast(o[0], o[1], o[2], d[0], d[1], d[2], best);
    const g = terrainHit(this.terrain, o, d, best);
    if (g !== null) best = g;
    if (wall && wall.t < best) {
      best = wall.t;
      id = this.structures.has(wall.c.owner) ? `s${wall.c.owner}` : null;
    }
    for (const e of this.enemies().concat([...this.bodies].filter(([k, b]) => b.alive && this.roster.get(k)?.team === this.team).map(([k, b]) => ({ id: `p${k}`, x: b.pos.x, y: b.pos.y, z: b.pos.z, h: getRace(this.roster.get(k).race).height, radius: getRace(this.roster.get(k).race).radius })))) {
      const t = rayCylinder(o, d, { x: e.x, y: e.y, z: e.z }, e.radius + 0.15, e.h, best);
      if (t !== null && t < best) { best = t; id = e.id; }
    }
    if (id) this.net.send({ t: 'target', id });
  }

  clearTarget() { if (this.target) this.net.send({ t: 'target', id: null }); }
  toggleAttack() { if (this.target) this.net.send({ t: 'attack', on: !this.attackOn }); else this.hud.toast('Select a target first (Tab or click)', 'info', 1500); }

  onTarget(msg) {
    if (!msg.ok) this.hud.toast(`Can't target: ${msg.reason}`, 'info', 1500);
    else if (msg.id === null && msg.reason) this.hud.toast(`Target lost (${msg.reason})`, 'info', 1500);
  }

  /** A `hit` event: I attacked (or healed), or I was attacked. */
  onHit(msg) {
    const mine = msg.a === `p${this.myId}`;
    if (mine) {
      this.soldier.attackMade(msg.w);
      if (msg.heal) { sfx.mend(); } else {
        if (msg.r > 0) this.hud.hitmarker(false, msg.v?.[0] === 's');
        this.drawAttack(msg.a, msg.v, msg.w, msg.r, true);
      }
    }
  }

  /** Tracer and muzzle flash for an attack (a, v target ids). Projectile weapons show their projectile instead. */
  drawAttack(a, v, w, r, own = false) {
    if (w === 'mender') return;
    const to = this.posOf(v);
    let from = this.posOf(a);
    if (!from || !to) return;
    if (own) { const e = this.soldier.eye(new THREE.Vector3()); from = [e.x, e.y - 0.15, e.z]; }
    if (r === 0) { to[0] += (Math.random() - 0.5) * 2.4; to[1] += (Math.random() - 0.5) * 1.6; to[2] += (Math.random() - 0.5) * 2.4; }
    this.effects.muzzle(from, w);
    sfx.shot(w, from);
    if (!['launcher', 'grenade', 'cannon'].includes(w)) this.effects.tracer(from, to, w === 'sentry' ? 'carbine' : w);
  }

  onShot(msg) {
    this.drawAttack(msg.a, msg.v, msg.w, msg.r);
  }

  /** The plain text line under the crosshair: target, hp, range. */
  updateTargetLine() {
    const el = this.targetLine, s = this.soldier;
    if (this.mode !== 'soldier' || !this.target) { el.hidden = true; return; }
    const d = this.describe(this.target), at = this.posOf(this.target);
    if (!d || !at) { el.hidden = true; return; }
    const eye = s.eye(new THREE.Vector3());
    const dist = Math.hypot(at[0] - eye.x, at[1] - eye.y, at[2] - eye.z) - d.radius;
    const range = WEAPON_COMBAT[s.arsenal?.cur]?.range ?? 0;
    const los = this.trace(eye.toArray(), [at[0] - eye.x, at[1] - eye.y, at[2] - eye.z].map((v) => v / (dist + d.radius)), dist + d.radius, true, true).t >= dist + d.radius - d.radius - 0.8;
    el.hidden = false;
    el.textContent = `${d.name}  ${d.hp}  ${Math.round(dist)} m  ${dist > range ? 'OUT OF RANGE' : !los ? 'NO LINE OF SIGHT' : 'in range'}  ${this.attackOn ? '[attacking]' : '[Q: attack]'}`;
  }

  onEnd(msg) {
    this.mode = 'over';
    document.exitPointerLock?.();
    this.soldier.die();
    this.hud.end(msg.winner, msg.time, msg.stats, this.net.online, () => this.onAgain(), () => this.onMenu());
    sfx.alarm();
  }

  // ================================================================ input

  bindInput() {
    const on = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); (this.unbind ||= []).push(() => target.removeEventListener(type, fn, opts)); };
    const chatInput = document.getElementById('chat-input');
    on(this.canvas, 'click', () => { if (this.mode === 'soldier' && !this.chatting) this.lock(); });
    on(document, 'pointerlockchange', () => { this.locked = document.pointerLockElement === this.canvas; if (!this.locked) this.mouse.left = false; });
    on(document, 'mousemove', (e) => {
      if (this.mode === 'soldier' && this.locked) this.soldier.look(e.movementX, e.movementY);
      if (this.mode === 'commander' && e.target === this.canvas) this.commanderCtl.onMouseMove(e);
      if (this.mode === 'commander' && e.target !== this.canvas) this.commanderCtl.mouseIn = false;
    });
    on(this.canvas, 'mousedown', (e) => {
      if (this.mode === 'soldier' && this.locked) {
        if (e.button === 0) this.pickTarget();
        if (e.button === 2) this.soldier.toggleView();
      }
      if (this.mode === 'commander') this.commanderCtl.onMouseDown(e);
    });
    on(window, 'mouseup', (e) => { if (e.button === 0) this.mouse.left = false; });
    on(this.canvas, 'contextmenu', (e) => e.preventDefault());
    on(document.getElementById('minimap'), 'contextmenu', (e) => e.preventDefault());
    on(window, 'wheel', (e) => {
      if (this.mode === 'soldier' && this.locked) this.soldier.cycle(Math.sign(e.deltaY));
      if (this.mode === 'commander' && e.target === this.canvas) this.commanderCtl.onWheel(e.deltaY);
    }, { passive: true });
    on(window, 'keydown', (e) => {
      if (this.chatting) {
        if (e.key === 'Enter') {
          const m = chatInput.value.trim();
          if (m) this.net.send({ t: 'chat', m, team: this.chatTeam });
          this.closeChat();
        } else if (e.key === 'Escape') this.closeChat();
        return;
      }
      if (e.key === 'Enter' || (e.code === 'KeyT' && this.mode !== 'commander')) { this.openChat(e.code === 'KeyT'); e.preventDefault(); return; }
      if (e.code === 'Tab' && this.mode === 'soldier') { this.cycleTarget(e.shiftKey ? -1 : 1); e.preventDefault(); return; }
      if (e.code === 'Tab' || e.code === 'Backquote') { this.showScores = true; this.hud.update(); e.preventDefault(); return; }
      this.keys.add(e.code);
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      if (this.mode === 'soldier') {
        const slot = { Digit1: 1, Digit2: 2, Digit3: 3, Digit4: 4 }[e.code];
        if (slot) this.soldier.selectSlot(slot);
        if (e.code === 'KeyR') this.soldier.reload();
        if (e.code === 'KeyV') this.soldier.toggleView();
        if (e.code === 'KeyG') this.soldier.selectSlot(4);
        if (e.code === 'KeyQ') this.toggleAttack();
        if (e.code === 'Escape') this.clearTarget();
      } else if (this.mode === 'commander') this.commanderCtl.onKey(e.code);
    });
    on(window, 'keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'Tab' || e.code === 'Backquote') { this.showScores = false; this.hud.update(); }
    });
    on(window, 'blur', () => { this.keys.clear(); this.mouse.left = false; });
    on(window, 'resize', () => {
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(innerWidth, innerHeight);
      this.post.resize(innerWidth, innerHeight);
    });
  }

  lock() {
    try { this.canvas.requestPointerLock?.()?.catch?.(() => {}); } catch { /* needs a click first */ }
  }

  openChat(team) {
    const input = document.getElementById('chat-input');
    this.chatting = true;
    this.chatTeam = !!team;
    this.keys.clear();
    this.mouse.left = false;
    document.exitPointerLock?.();
    input.hidden = false;
    input.placeholder = team ? 'Say to your team…' : 'Say to everyone…';
    input.value = '';
    setTimeout(() => input.focus(), 0);
    for (const e of document.getElementById('chat-log').children) e.classList.remove('faded');
  }

  closeChat() {
    const input = document.getElementById('chat-input');
    this.chatting = false;
    input.hidden = true;
    input.blur();
    if (this.mode === 'soldier') this.lock();
  }

  // ================================================================ frame

  frame(now) {
    if (this.disposed) return;
    this.raf = requestAnimationFrame((t) => this.frame(t));
    const dt = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;

    if (this.mode === 'soldier') this.soldier.update(dt);
    if (this.mode === 'commander') this.commanderCtl.update(dt);
    this.updateBodies(dt, now);
    this.updateMyBody(dt);
    this.effects.update(dt);

    // Camera.
    const cam = this.camera;
    if (this.mode === 'soldier') this.soldier.camera(cam, dt);
    else if (this.mode === 'commander') this.commanderCtl.camera(cam);
    else this.spectate(cam, dt);
    if (this.mode !== 'soldier') this.soldier.viewModel.update(dt, 0, false);

    const focus = this.mode === 'commander'
      ? new THREE.Vector3(this.commanderCtl.target.x, 0, this.commanderCtl.target.y)
      : cam.position;
    this.world.update(focus);
    const t = now / 1000;
    for (const s of this.structures.values()) {
      if (s.view.group.position.distanceToSquared(cam.position) < 500 * 500) s.view.update(dt, t, cam.position);
    }
    for (const { v } of this.wells) v.update(dt, t);
    const o = this.teamInfo[this.team]?.order;
    this.orderBeam.visible = !!o && this.mode !== 'over';
    if (o) {
      this.orderBeam.position.set(o.x, this.terrain.heightAt(o.x, o.z), o.z);
      this.orderBeam.material.color.set(o.kind === 'attack' ? '#ff6a4a' : o.kind === 'defend' ? '#6ab8ff' : '#ffffff');
    }

    const sp = this.mode === 'commander' ? focus.setY(this.terrain.heightAt(focus.x, focus.z)) : cam.position;
    this.sun.position.copy(sp).addScaledVector(SUN_DIR, 160);
    this.sun.target.position.copy(sp);
    this.sky.update(cam);
    setListener(this.mode === 'soldier' ? this.soldier.pos : cam.position);

    this.hud.frame(dt);
    for (const sys of this.systems) sys.frame?.(dt);
    this.hudT -= dt;
    if (this.hudT <= 0) { this.hudT = 0.12; this.hud.update(); this.updateTargetLine(); }
    this.post.render(cam);
  }

  updateBodies(dt, now) {
    const renderT = now - INTERP_DELAY;
    for (const b of this.bodies.values()) {
      const g = b.character.group;
      if (!b.alive) {
        if (b.dying > 0) {
          b.dying += dt;
          g.rotation.x = -Math.min(1, b.dying * 2.5) * Math.PI / 2;
          if (b.dying > 3) { b.dying = 0; g.visible = false; }
        }
        continue;
      }
      const buf = b.buf;
      if (!buf.length) continue;
      let a = buf[0], c = buf[buf.length - 1];
      for (let i = 0; i < buf.length - 1; i++) {
        if (buf[i].t <= renderT && buf[i + 1].t >= renderT) { a = buf[i]; c = buf[i + 1]; break; }
      }
      const span = c.t - a.t;
      const k = span > 0 ? Math.min(1, Math.max(0, (renderT - a.t) / span)) : 1;
      b.pos.set(a.x + (c.x - a.x) * k, a.y + (c.y - a.y) * k, a.z + (c.z - a.z) * k);
      g.position.copy(b.pos);
      const yaw = a.r + Math.atan2(Math.sin(c.r - a.r), Math.cos(c.r - a.r)) * k;
      g.rotation.set(0, yaw + Math.PI, 0);
      const speed = span > 0 ? Math.hypot(c.x - a.x, c.z - a.z) / (span / 1000) : 0;
      b.character.animate(dt, speed, c.a === ANIM.AIR);
    }
  }

  updateMyBody(dt) {
    const s = this.soldier, c = this.myBody;
    c.group.visible = this.mode === 'soldier' && s.thirdPerson;
    if (!c.group.visible) return;
    c.group.position.copy(s.pos);
    c.group.rotation.y = s.yaw + Math.PI;
    c.animate(dt, s.speed, !s.onGround);
  }

  /** While dead: circle over where you fell, then over your stronghold. */
  spectate(cam, dt) {
    this.specT = (this.specT || 0) + dt;
    const base = this.strongholdOf(this.team)?.data || this.map.bases[this.team];
    const at = this.deathAt && this.respawnIn > 4 ? this.deathAt : new THREE.Vector3(base.x, this.terrain.heightAt(base.x, base.z), base.z);
    const a = this.specT * 0.15;
    cam.position.set(at.x + Math.sin(a) * 45, at.y + 30, at.z + Math.cos(a) * 45);
    cam.lookAt(at.x, at.y + 4, at.z);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    clearInterval(this.pingTimer);
    for (const u of this.unbind || []) u();
    this.net.close();
    this.hud.dispose();
    this.targetLine.remove();
    this.post.dispose();
    for (const sys of this.systems || []) sys.dispose?.();
    document.exitPointerLock?.();
    for (const id of [...this.bodies.keys()]) this.removeBody(id);
    for (const id of [...this.structures.keys()]) this.removeStructure(id, false);
    this.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  }
}
