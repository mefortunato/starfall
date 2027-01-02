// One match on screen. Builds the scene from the server's welcome, applies everything the
// match sends, and runs the frame loop for whichever seat the player is in: a soldier (first
// person: the mouse aims, Tab marks a target), the commander's top-down view, or
// the respawn screen in between.

import * as THREE from 'three';
import { ANIM } from '../../shared/constants.js';
import { getRace } from '../../shared/races.js';
import { Colliders } from '../../shared/collision.js';
import { TEAMS, STRUCTURES, WEAPON_IDS, structureSolids, structureName } from '../../shared/game/data.js';
import { isMelee } from '../../shared/game/melee-data.js';
import { tierOfItems, tierOfWeapon, unitTier } from '../../shared/game/units-data.js';
import { generateMap, mapTerrain } from '../../shared/game/map.js';
import { terrainHit, rayCylinder } from '../../shared/game/ray.js';
import { World } from './world.js';
import { createSky, HORIZON } from './sky.js';
import { getQuality } from './quality.js';
import { installAtmosphere } from './atmosphere.js';
import { createLighting } from './lighting.js';
import { LOOK } from './look-data.js';
import { makeCharacter, qPrefs } from './q-character.js';
import { actorLooks } from './actor-look.js';
import { pickLook } from './q-race-data.js';   // the old Character, or the Quaternius soldier when the qchar switch is on (Q.1 spike)
import { SnapshotBuffer, ServerClock } from './interp.js';
import { StructureView, buildWell } from './structures.js';
import { Effects } from './effects.js';
import { Soldier } from './fps.js';
import { Commander } from './commander.js';
import { Hud } from './hud.js';
import { gunModel } from './viewmodel.js';
import { onArsenal } from './arsenal.js';
import { DEATH, FLINCH, SWING } from './action-anim-data.js';
import { INTERP } from './anim-data.js';
import { sfx, setListener } from './sfx.js';
import { CLIENT_SYSTEMS, spectatorSystems } from './systems/index.js';
import { SPECTATE_VIEW, SPECTATE_TEXT } from './spectate-data.js';
import { createPost } from './post.js';
import { RenderBudget } from './render-budget.js';
import { Controls } from './controls.js';
import { Targeting } from './targeting.js';
import { ActionBar } from './actionbar.js';
import { CombatText } from './combat-text.js';
import { PerksPanel } from './pperks-panel.js';
import { mountKeybindScreen } from './keybinds.js';
import './combat-ui.css';
import './hud-layout.css';
import './hud-windows.css';


export class Game {
  constructor({ renderer, net, welcome, name, onMenu, onAgain, onReplay }) {
    this.renderer = renderer;
    this.canvas = renderer.domElement;
    this.spectating = welcome.spectator ? { delay: welcome.spectator.delay } : null; // watching without a seat (DESIGN §17.23)
    this.net = this.spectating ? Object.assign(Object.create(net), { send(m) { if (net.online && (m.t === 'chat' || m.t === 'social')) net.send(m); } }) : net; // a spectator only talks
    this.onMenu = onMenu;
    this.onAgain = onAgain;
    this.onReplay = onReplay;
    this.myName = name;
    this.disposed = false;

    // ---- world
    this.seed = welcome.seed;
    this.map = generateMap(welcome.seed, welcome.mapOpts || {});
    this.terrain = mapTerrain(this.map);
    this.groundAt = (x, z) => this.terrain.heightAt(x, z); // for the characters' feet
    this.colliders = new Colliders();
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(HORIZON, LOOK.fog.soldier.near, LOOK.fog.soldier.far);
    installAtmosphere(this.scene);
    this.camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.08, 3000);
    this.scene.add(this.camera);
    this.post = createPost(this);
    this.budget = new RenderBudget(this); // per-frame level of detail and renderer counts (render-budget.js)
    this.lighting = createLighting({ scene: this.scene, camera: this.camera, renderer: this.renderer });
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
    this.wornGear = new Map();
    const redraw = () => { for (const b of this.bodies.values()) { const w = b.weapon; b.weapon = null; this.setGun(b, w); } };
    this.offArsenal = onArsenal(redraw);   // the models loaded after the weapons were drawn
    this.serverClock = new ServerClock(); // snapshots are stamped with the server's time, not their arrival (M.3a)
    this.structures = new Map();
    this.teamInfo = [];
    this.time = welcome.time;
    // A spectator has no player and no side; team 0 stands in where the drawing needs one (whose workers come first, say).
    const me = this.spectating ? { id: 0, team: 0, race: 'terran', role: 'spectator', color: '#ffffff' } : welcome.players.find((p) => p.id === this.myId);
    this.team = me.team;
    this.teamDef = TEAMS[this.team];
    this.race = getRace(me.race);
    this.role = me.role;
    for (const p of welcome.players) this.addRoster(p);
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
    this.myBody = makeCharacter(this.race.id, me.color, null, { seed: this.myId, mine: true, look: me.look, worn: {}, prof: me.prof, cosmetics: me.cosmetics });   // Q.4: the look is picked from the player id
    this.myBody.group.visible = false;
    this.soldier.viewModel.setArms(TEAMS[this.team].faction, this.myBody.qlook || pickLook(this.race.id, this.myId, qPrefs()), null, me.cosmetics);   // first-person arms: my soldier's own; the gauntlets follow the worn gear
    this.myBodyRec = { character: this.myBody, weapon: null, gun: null, team: this.team };   // so setGun treats my body like the others
    this.scene.add(this.myBody.group);
    this.commanderCtl = null;
    this.hud = new Hud(this);
    this.engaged = null;      // the enemy I am fighting: the last one I attacked (snap.me[4]); the target marked with Tab is `target` (targeting.js)
    this.inCombat = false;    // attacked or hurt lately (snap.me[5]; DESIGN §16.9)
    if (this.spectating) this.soldier.pos.set(1e6, 0, 1e6); // nowhere near anything
    this.hud.sendLoadout();
    this.setRole(this.role);
    this.keys = new Set();      // held keys for the commander's camera
    this.mouse = { left: false, right: false };
    this.endText = null;        // { win, sub, again }: a system's own words for the end screen (systems/training.js)
    this.inputMode = null;      // set by a system that takes over the soldier's input: { ownsAmmo(w), ownHit(msg), onKill(msg), onCreatureKill(msg), helpText(), actionRay() }; systems/aim.js is the one user
    this.chatting = false;
    this.showScores = false;
    this.snapPerf = performance.now();
    // The soldier's controls and combat UI (client/src/controls.js, targeting.js, actionbar.js, combat-text.js, pperks-panel.js).
    this.targeting = new Targeting(this);
    this.actionBar = new ActionBar(this);
    this.combatText = new CombatText(this);
    this.pperksPanel = new PerksPanel(this);
    this.controls = new Controls(this);
    this.keybindScreen = mountKeybindScreen(this.controls, document.getElementById('hud'));
    this.bindInput();
    this.systems = (this.spectating ? spectatorSystems() : CLIENT_SYSTEMS).map((make) => make(this));
    for (const sys of this.systems) sys.onWelcome?.(welcome.sys?.[sys.id]);

    const at = this.map.bases[this.team];
    this.world.warmUp(new THREE.Vector3(at.x, 0, at.z), 3);
    this.lighting.syncMaterials();
    const scripted = this.scripted = !!(welcome.sys?.duel || welcome.sys?.practice || welcome.sys?.training);   // the practice yard and the training match speak for themselves
    if (this.spectating && !net.replay) this.hud.toast(SPECTATE_TEXT.welcome, 'info', 6000);
    else if (!scripted && !this.spectating) this.hud.toast(`You fight for ${this.teamDef.name}. ${this.teamDef.motto}`, 'info', 6000);
    if (!scripted && !this.spectating) this.hud.chat(null, `Battle on map ${this.seed}. Destroy the enemy ${structureName('stronghold', 1 - this.team)} to win.`, 'sys');
    if (welcome.over) this.onEnd({ winner: welcome.over.winner, time: welcome.over.time, stats: welcome.over.stats });

    this.last = performance.now();
    this.hudT = 0;
    this.raf = requestAnimationFrame((t) => this.frame(t));
    this.pingTimer = setInterval(() => net.send({ t: 'ping', c: performance.now() }), 3000);
  }

  // ================================================================ helpers

  get sun() { return this.lighting?.sun; }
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
      structures: [...this.structures.values()].map((s) => (this.sitesOn && s.data.progress < 1 ? { ...s.data, site: true } : s.data)), wells: this.map.wells, terrain: this.terrain,
      radius: this.map.radius, flux: this.flux, tech: this.tech, pads: this.fieldPads ?? null, // P3.3: Control Field pads (client/src/systems/fields.js)
      seams: this.map.seams ?? [], // N6d: depots stand near ore seams (client/src/systems/gathering.js fills map.seams from the welcome)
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
    let best = range, friendly = false, hit = false;
    const g = terrainHit(this.terrain, o, d, range);
    if (g !== null) { best = g; hit = true; }
    const c = this.colliders.raycast(o[0], o[1], o[2], d[0], d[1], d[2], best);
    if (c) { best = c.t; friendly = this.structures.get(c.c.owner)?.data.team === this.team; hit = true; }
    if (!noBodies) {
      for (const [id, b] of this.bodies) {
        if (!b.alive || b.hidden || id === this.myId) continue;
        const r = this.roster.get(id);
        if (!r || (!friendlyToo && r.team === this.team)) continue;
        const race = getRace(r.race);
        const t = rayCylinder(o, d, b.pos, race.radius + 0.1, race.height, best);
        if (t !== null && t < best) { best = t; friendly = r.team === this.team; hit = true; }
      }
    }
    return { t: best, end: [o[0] + d[0] * best, o[1] + d[1] * best, o[2] + d[2] * best], friendly, hit };
  }

  // ================================================================ roster, bodies, structures

  addRoster(p) {
    this.roster.set(p.id, { ...p, kills: p.kills || 0, deaths: p.deaths || 0, assists: 0, damage: 0 });
    if (p.id !== this.myId && !this.bodies.has(p.id)) this.makeBody(p);
  }

  makeBody(p) {
    const ally = p.team === this.team;
    const character = makeCharacter(p.race, p.color, ally || this.spectating ? p.name : null, { seed: p.id, look: p.look, worn: this.wornGear.get(p.id) ?? {}, prof: p.prof, cosmetics: p.cosmetics });
    character.group.visible = !!p.alive;
    this.scene.add(character.group);
    const [x, y, z] = p.pos || [0, 0, 0];
    character.group.position.set(x, y, z);
    const body = {
      character, alive: !!p.alive, pos: new THREE.Vector3(x, y, z), snap: new SnapshotBuffer(), weapon: null, gun: null,
      dying: 0, team: p.team, maxHp: getRace(p.race).hp, hp: undefined, hitFrom: null, seenAt: performance.now(), hidden: false, // seenAt/hidden: the fog of war (systems/vision.js)
    };
    this.bodies.set(p.id, body);
    this.unitOf(body, p.id, p.items);
    this.setGun(body, p.items?.[0] || 'pistol');
  }

  setGun(body, weapon) {
    if (body.weapon === weapon) return;
    body.weapon = weapon;
    body.unit = tierOfWeapon(weapon) || body.unit;
    body.gun = weapon ? gunModel(weapon, body.team) : null;
    body.character.setWeapon(body.gun);        // parented to the hand and pointed along the aim (character.js)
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
      sfx.destroyed([s.data.x, s.data.y, s.data.z]);
    }
    if (s.data.type === 'extractor') this.refreshWells();
    if (this.commanderCtl?.selected === id) this.commanderCtl.selected = null;
  }

  refreshWells() {
    const taken = new Set([...this.structures.values()].filter((s) => s.data.type === 'extractor').map((s) => s.data.well));
    for (const { w, v } of this.wells) v.group.visible = !taken.has(w.id) && (!this.vision || this.vision.knows('well', w.id)); // U.4: an undiscovered well is not drawn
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
      this.scene.fog.near = LOOK.fog.commander.near; this.scene.fog.far = LOOK.fog.commander.far;
      this.hud.toast('You have command. Build up your base, give orders, call in powers.', 'info', 6000);
    } else {
      if (this.commanderCtl) { this.commanderCtl.dispose(); this.commanderCtl = null; }
      for (const s of this.structures.values()) s.view.showBar = false;
      this.mode = this.spectating ? 'spectate' : this.soldier.alive ? 'soldier' : 'dead';
      this.scene.fog.near = LOOK.fog.soldier.near; this.scene.fog.far = LOOK.fog.soldier.far;
    }
  }

  // ================================================================ messages

  onMessage(msg) {
    if (this.disposed) return;
    if (msg.t === 'aliendel' && msg.by === this.myId) this.inputMode?.onCreatureKill?.(msg);   // creatures: the aliens system owns the message, systems/aim.js only listens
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
      case 'mend': this.effects.beam(msg.o, msg.e); sfx.mend(msg.o); this.workUi?.mend(msg.id, msg.v); break;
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
        else if (msg.kind === 'surge') this.effects.surge(msg.x, msg.y, msg.z);
        else if (msg.kind === 'supply') this.effects.supplyDrop(msg.x, msg.y, msg.z, msg.team, msg.delay);
        else this.assaultUi?.onPower(msg); // §17.21: scan, blackout
        if (msg.kind === 'strike' && msg.team !== this.team && !this.spectating) this.hud.toast('Orbital strike incoming!', 'alert', 3000);
        break;
      case 'hit': this.onHit(msg); break;
      case 'target': this.targeting.onTarget(msg); break;
      case 'actions': this.actionBar.onActions(msg); break;
      case 'cast': this.actionBar.onCast(msg); this.vaultUi?.onCast(msg); break;
      case 'act': this.actionBar.onAct(msg); this.onActEvent(msg); break;
      case 'pperks': this.pperksPanel.onPerks(msg); break;
      case 'hurt': this.hud.hurt(msg.dmg, msg.from); this.myBody.flinch(msg.dmg / this.race.hp, msg.from); break;
      case 'push': this.soldier.vel.x += msg.v[0]; this.soldier.vel.y += msg.v[1]; this.soldier.vel.z += msg.v[2]; this.soldier.onGround = false; break;
      case 'correct': if (this.soldier.carry) break; this.soldier.pos.fromArray(msg.p); this.soldier.vel.set(0, 0, 0); break;
      case 'chat': if (msg.id === this.myId || !this.social?.muted(msg.name)) this.hud.chat(msg, msg.m, null, msg.team !== null); break;
      case 'sys': this.hud.chat(null, msg.m, 'sys'); break;
      case 'note': this.hud.toast(msg.m, 'info', 3000); break;
      case 'alert': if (msg.b) break; this.hud.toast(msg.m, 'alert', 4000); sfx.alarm(); break; // b: 1: the sender's client system shows it (field banners)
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
    if (this.spectating && performance.now() - this.snapPerf > SPECTATE_VIEW.gap) this.serverClock.offset = null; // the broadcast stood still
    this.time = msg.time;
    this.snapPerf = performance.now();
    if (this.spectating) { this.bothFlux = msg.flux; this.onWorld(msg); return; }
    this.flux = msg.flux;
    const [hp, credits, respawn, deploy, engaged, inCombat] = msg.me;
    this.engaged = engaged ?? null;
    this.inCombat = inCombat === 1;
    this.hp = hp;
    this.credits = credits;
    this.respawnIn = respawn;
    this.deployQueued = deploy === 1;
    this.onWorld(msg);
  }

  /** The part of a snapshot that is the same for everyone: soldiers, structures and the systems' data. */
  onWorld(msg) {
    const now = performance.now();
    const stamp = this.serverClock.stamp((msg.clock ?? msg.time) * 1000, now);
    for (const [id, x, y, z, r, pi, a, hp2, w] of msg.ps) {
      if (id === this.myId) continue;
      const b = this.bodies.get(id);
      if (!b) continue;
      if (!b.alive) {
        // Back in the game: jump straight there instead of sliding from the last spot.
        b.alive = true; b.dying = 0; b.snap.clear(); b.character.relocate();
        b.character.group.visible = true;
        b.character.revive();
      }
      if (typeof b.hp === 'number' && hp2 < b.hp - 0.5) {           // took damage: a brief flinch away from the last attacker seen
        const f = b.hitFrom;
        b.character.flinch((b.hp - hp2) / b.maxHp, f && now - f.at < FLINCH.fromAge * 1000 ? f.xz : null);
      }
      b.hp = hp2;
      b.seenAt = now;
      b.snap.push(stamp, { x, y, z, r, a, pi }, now);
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
        this.actionBar.refreshLayout();
      }
      return;
    }
    const b = this.bodies.get(msg.id);
    if (!b) return;
    b.alive = true; b.dying = 0; b.snap.clear(); b.character.revive(); b.seenAt = performance.now();
    b.hitFrom = null;
    b.pos.fromArray(msg.pos);
    b.character.group.position.fromArray(msg.pos);
    b.character.group.rotation.set(0, msg.yaw + Math.PI, 0);
    b.character.group.visible = true;
    this.unitOf(b, msg.id, msg.items);
    this.setGun(b, msg.items[0]);
  }

  /** Which unit a soldier is (units-data.js), from what they carry; their health bar starts at that unit's full health. */
  unitOf(body, id, items) {
    body.unit = tierOfItems(items) || 1;
    body.maxHp = getRace(this.roster.get(id)?.race).hp + unitTier(body.unit).hp;
    this.targeting?.seenMax.delete(id);
  }

  onDie(msg) {
    const v = this.roster.get(msg.id), k = msg.by != null ? this.roster.get(msg.by) : null;
    if (v) { v.alive = false; if (!msg.silent) v.deaths++; }
    if (k && k !== v && !msg.silent) k.kills++;
    if (!msg.silent) this.hud.kill(k, v, msg.w, msg.s ? { type: msg.s, team: msg.st } : null);
    if (msg.by === this.myId && msg.id !== this.myId) this.inputMode?.onKill?.(msg);
    if (msg.id === this.myId) {
      this.soldier.die();
      this.targeting?.onDeath();
      this.engaged = null;
      if (this.role === 'soldier') {
        this.mode = 'dead';
        this.deathAt = this.soldier.pos.clone();
        document.exitPointerLock?.();
        if (!msg.silent) this.hud.toast(k && k !== v ? `Killed by ${k.name}` : 'You died', 'alert', 3000);
      }
      return;
    }
    const b = this.bodies.get(msg.id);
    if (b) {
      b.alive = false; b.dying = 0.001;
      b.character.die(this.fallFrom(b, msg.by));
      if (msg.hid || b.hidden) { b.dying = 0; b.character.group.visible = false; } // died out of sight: no corpse to give the spot away
    }
  }

  // ---------------------------------------------------------------- combat (targeting.js, actionbar.js, combat-text.js)

  /** The id of the target marked with Tab, or null. */
  get target() { return this.targeting?.aim ?? null; }

  /** World position of a target id (a chest-height point), or null if unknown here. */
  posOf(id) {
    if (typeof id !== 'string') return null;
    if (/^p\d+$/.test(id)) {
      const n = +id.slice(1), r = this.roster.get(n), h = r ? getRace(r.race).height : 1.9;
      if (n === this.myId) return [this.soldier.pos.x, this.soldier.pos.y + h * 0.7, this.soldier.pos.z];
      const b = this.bodies.get(n);
      return b?.alive && !b.hidden ? [b.pos.x, b.pos.y + h * 0.6, b.pos.z] : null;
    }
    if (/^s\d+$/.test(id)) {
      const s = this.structures.get(+id.slice(1))?.data;
      return s ? [s.x, s.y + (STRUCTURES[s.type].turret?.muzzle ?? 2.5), s.z] : null;
    }
    for (const sys of this.systems) {
      const a = sys.targets?.().find((t) => t.id === id);
      if (a) return [a.x, a.y + a.height * 0.6, a.z];
    }
    return null;
  }

  /** Is this target id an enemy soldier the team cannot see right now (fog of war)? */
  isHiddenId(id) { return typeof id === 'string' && /^p\d+$/.test(id) && !!this.bodies.get(+id.slice(1))?.hidden; }

  /** A `hit` event: I attacked (or healed), or I was attacked. */
  onHit(msg) {
    const mine = msg.a === `p${this.myId}`;
    for (const sys of this.systems) sys.onHit?.(msg);
    if (mine && this.inputMode?.ownHit?.(msg)) return;   // systems/aim.js shows its own merged hit feedback (and the combat text) for hitscan shots
    this.combatText.onHit(msg);
    if (mine) {
      this.soldier.attackMade(msg.w);   // (spends nothing when inputMode.ownsAmmo says the shot already did)
      if (msg.heal) { sfx.mend(); if (msg.w === 'mender') this.workUi?.mend(this.myId, msg.v); } else {
        if (msg.r > 0) this.hud.hitmarker(false, msg.v?.[0] === 's');
        this.drawAttack(msg.a, msg.v, msg.w, msg.r, true);
      }
    }
  }

  /** Tracer and muzzle flash for an attack (a, v target ids). Projectile weapons show their projectile instead. */
  drawAttack(a, v, w, r, own = false, end = null) {   // end: where the ray ended (aimed shots), instead of the victim's position
    if (w === 'mender') return;
    const shooter = this.bodyOf(a);
    if (shooter && !isMelee(w)) shooter.character.recoil(w);       // a small kick on every shot (action-anim.js)
    if (r > 0 && typeof v === 'string' && v !== a) {                 // remember where the blow came from, for the flinch and the fall
      const victim = this.bodyOf(v), at = victim && this.posOf(a);
      if (victim && at) victim.hitFrom = { xz: [at[0], at[2]], at: performance.now() };
    }
    const to = end ? [end[0], end[1], end[2]] : this.posOf(v);
    let from = this.posOf(a);
    if (!from || !to) return;
    if (own) { const e = this.soldier.eye(new THREE.Vector3()); from = [e.x, e.y - 0.15, e.z]; }
    const sock = !isMelee(w) && this.muzzleOf(a, own, from);   // the gun's muzzle socket: flash, tracer and sound start there
    if (sock) from = sock;
    if (r === 0 && !end) { to[0] += (Math.random() - 0.5) * 2.4; to[1] += (Math.random() - 0.5) * 1.6; to[2] += (Math.random() - 0.5) * 2.4; }
    if (isMelee(w)) { this.drawSwing(a, from, to, w, r); return; }
    this.effects.muzzle(from, w);
    sfx.shot(w, from);
    if (r > 0) sfx.impact(v?.[0] === 's', to);
    if (!['launcher', 'grenade', 'cannon'].includes(w)) this.effects.tracer(from, to, w === 'sentry' ? 'carbine' : w);
  }

  /** World [x, y, z] of the muzzle socket of shooter `a`'s gun (the view model for the local player), or null if it is not near `near` (a sanity check against stale matrices). */
  muzzleOf(a, own, near) {
    const out = new THREE.Vector3();
    if (own && !this.soldier.rig.thirdPerson) { if (!this.soldier.viewModel.current) return null; this.soldier.viewModel.muzzle(out); }
    else {
      const gun = this.bodyOf(a)?.gun;
      if (!gun?.userData.muzzle) return null;
      gun.updateWorldMatrix(true, false);
      out.copy(gun.userData.muzzle).applyMatrix4(gun.matrixWorld);
    }
    return Math.hypot(out.x - near[0], out.y - near[1], out.z - near[2]) < 3 ? [out.x, out.y, out.z] : null;
  }

  /** A melee attack (a: attacker id): the arc effect and sound, and the attacker's third-person swing (DESIGN §17.2). */
  drawSwing(a, from, to, w, r) {
    this.effects.swing(from, to, w, r > 0);
    sfx.shot(w, from);
    if (r > 0) sfx.impact(false, to);
    const b = this.bodyOf(a);
    if (b && !(performance.now() - (b.specialAt ?? -1e9) < 150)) b.character.swing(w);   // a Lunge / Stagger `act` just started its own
  }

  /** The body record of soldier id `p<N>` (mine too), or null. */
  bodyOf(id) {
    if (typeof id !== 'string' || !/^p\d+$/.test(id)) return null;
    const n = +id.slice(1);
    return n === this.myId ? this.myBodyRec : this.bodies.get(n) || null;
  }

  /** An `act` event: a melee special (Lunge, Stagger) swings in its own style. */
  onActEvent(msg) {
    if (!SWING.specials[msg.id]) return;
    const b = this.bodyOf(msg.a);
    if (!b?.weapon) return;
    b.specialAt = performance.now();
    b.character.swing(b.weapon, msg.id);
  }

  /** Where the body's killer was ([x, z]): the last attacker seen hitting it, else the killer's body, else unknown. */
  fallFrom(b, killerId) {
    if (b.hitFrom && performance.now() - b.hitFrom.at < DEATH.fromAge * 1000) return b.hitFrom.xz;
    const k = killerId != null ? this.bodyOf(`p${killerId}`) : null;
    return k?.character ? [k.character.group.position.x, k.character.group.position.z] : null;
  }

  onShot(msg) {
    if (msg.e) { // an aimed shot (A.1): drawn to where the ray ended; a scatter shot sends one event per pellet, so only the first flashes
      const key = `${msg.a}|${msg.w}`, now = performance.now(), again = this.lastPellet?.key === key && now - this.lastPellet.at < 40;
      this.lastPellet = { key, at: now };
      if (again) { const from = this.posOf(msg.a); if (from) this.effects.tracer(from, msg.e, msg.w); return; }
    }
    this.drawAttack(msg.a, msg.v, msg.w, msg.r, false, msg.e || null);
  }

  /** How far (ms) behind the newest snapshot other soldiers are drawn. */
  viewDelay() {
    for (const b of this.bodies.values()) if (b.alive && !b.hidden) return b.snap.shown;
    return INTERP.delay;
  }

  /** The match time (s) of the world being drawn right now: other soldiers are drawn `snap.shown` ms behind the newest snapshot. systems/aim.js stamps its shots with it (the server rewinds to it). */
  renderMatchTime(now = performance.now()) {
    const off = this.serverClock.offset, shown = this.viewDelay();
    return off == null ? this.time - INTERP.delay / 1000 : Math.min(this.time, (now - shown - off) / 1000); // never newer than the newest snapshot (a slow in-page match runs behind the clock)
  }

  onEnd(msg) {
    this.mode = 'over';
    document.exitPointerLock?.();
    this.soldier.die();
    this.hud.end(msg.winner, msg.time, msg.stats, this.net.online, () => this.onAgain(), () => this.onMenu());
    for (const s of this.systems) s.onEnd?.(msg);
    sfx.stinger(this.spectating || msg.winner === this.team);
  }

  // ================================================================ input

  bindInput() {
    const on = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); (this.unbind ||= []).push(() => target.removeEventListener(type, fn, opts)); };
    const chatInput = document.getElementById('chat-input');
    // The soldier's mouse and keys are in controls.js; this is chat, the scoreboard, the commander and resizing.
    on(this.canvas, 'mousedown', (e) => { if (this.mode === 'commander') this.commanderCtl.onMouseDown(e); });
    on(window, 'mouseup', (e) => { if (this.mode === 'commander') this.commanderCtl.onMouseUp(e); });
    on(this.canvas, 'contextmenu', (e) => e.preventDefault());
    on(document.getElementById('minimap'), 'contextmenu', (e) => e.preventDefault());
    on(window, 'wheel', (e) => {
      if (this.mode === 'commander' && e.target === this.canvas) this.commanderCtl.onWheel(e.deltaY);
    }, { passive: true });
    on(document, 'mousemove', (e) => {
      if (this.mode === 'commander' && e.target === this.canvas) this.commanderCtl.onMouseMove(e);
      if (this.mode === 'commander' && e.target !== this.canvas) this.commanderCtl.mouseIn = false;
    });
    on(window, 'keydown', (e) => {
      if (this.chatting) {
        if (e.key === 'Enter') {
          const m = chatInput.value.trim();
          if (m && !this.partyUi?.phrase(m) && !this.commsUi?.phrase(m)) this.net.send({ t: 'chat', m, team: this.chatTeam }); // /rally and friends are commands
          this.closeChat();
        } else if (e.key === 'Escape') this.closeChat();
        return;
      }
      if (e.key === 'Enter' || (e.code === 'KeyT' && this.mode !== 'commander')) { this.openChat(e.code === 'KeyT'); e.preventDefault(); return; }
      if (e.code === 'Tab' && this.mode === 'soldier') return; // targeting (controls.js)
      if (e.code === 'Tab' || e.code === 'Semicolon') { this.showScores = true; this.hud.update(); e.preventDefault(); return; }
      if (this.mode === 'soldier') return; // controls.js
      this.keys.add(e.code);
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      if (this.mode === 'commander') this.commanderCtl.onKey(e.code, e);
    });
    on(window, 'keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'Tab' || e.code === 'Semicolon') { this.showScores = false; this.hud.update(); }
    });
    on(window, 'blur', () => { this.keys.clear(); });
    on(window, 'resize', () => {
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(innerWidth, innerHeight);
      this.post.resize(innerWidth, innerHeight);
    });
  }

  openChat(team) {
    const input = document.getElementById('chat-input');
    this.chatting = true;
    this.chatTeam = !!team;
    this.keys.clear();
    this.controls.releaseAll();
    input.hidden = false;
    input.placeholder = this.spectating ? SPECTATE_TEXT.chatHint : team ? 'Say to your team…' : 'Say to everyone…';
    input.value = '';
    setTimeout(() => input.focus(), 0);
    for (const e of document.getElementById('chat-log').children) e.classList.remove('faded');
  }

  closeChat() {
    const input = document.getElementById('chat-input');
    this.chatting = false;
    input.hidden = true;
    input.blur();
  }

  // ================================================================ frame

  frame(now) {
    if (this.disposed) return;
    this.raf = requestAnimationFrame((t) => this.frame(t));
    // The first frame's timestamp can lie before the moment the game was built: time never runs backwards, or every timer would stall.
    const dt = Math.max(0, Math.min((now - this.last) / 1000, 0.1));
    this.last = now;

    if (this.mode === 'soldier') this.soldier.update(dt);
    if (this.mode === 'commander') this.commanderCtl.update(dt);
    this.updateBodies(dt, now);
    this.updateMyBody(dt);
    this.effects.update(dt);

    // Camera.
    const cam = this.camera;
    if (this.spectateCtl) this.spectateCtl.camera(cam, dt);
    else if (this.mode === 'soldier') this.soldier.camera(cam, dt);
    else if (this.mode === 'commander') this.commanderCtl.camera(cam);
    else if (!this.teamView?.camera(cam, dt)) this.spectate(cam, dt);
    if (this.mode !== 'soldier') { this.soldier.viewModel.update(dt, 0, false); this.soldier.widen(cam, 0); }

    const focus = this.mode === 'commander'
      ? new THREE.Vector3(this.commanderCtl.target.x, 0, this.commanderCtl.target.y)
      : cam.position;
    this.world.update(focus, cam.position);
    this.renderer.toneMappingExposure = this.world.exposureAt(cam.position, dt);
    const t = now / 1000;
    for (const s of this.structures.values()) {
      if (s.view.group.position.distanceToSquared(cam.position) < 500 * 500) s.view.update(dt, t, cam.position);
    }
    for (const { v } of this.wells) v.update(dt, t);
    const o = this.teamInfo[this.team]?.order;
    this.orderBeam.visible = !!o && this.mode !== 'over' && !this.spectating;
    if (o) {
      this.orderBeam.position.set(o.x, this.terrain.heightAt(o.x, o.z), o.z);
      this.orderBeam.material.color.set(o.kind === 'attack' ? '#ff6a4a' : o.kind === 'defend' ? '#6ab8ff' : '#ffffff');
    }

    const sp = this.mode === 'commander' ? focus.setY(this.terrain.heightAt(focus.x, focus.z)) : cam.position;
    this.lighting.update(sp, this.mode);
    this.sky.update(cam, performance.now() / 1000);
    setListener(this.mode === 'soldier' ? this.soldier.pos : cam.position, this.mode === 'soldier' ? this.soldier.rig.yaw : this.spectateCtl?.yaw ?? null);

    this.hud.frame(dt);
    for (const sys of this.systems) sys.frame?.(dt);
    this.targeting.update(dt);
    this.actionBar.frame();
    this.combatText.frame();
    this.pperksPanel.frame();
    this.hudT -= dt;
    if (this.hudT <= 0) { this.hudT = 0.12; this.hud.update(); }
    this.budget.update(dt, cam);
    this.post.render(cam);
  }

  updateBodies(dt, now) {
    for (const b of this.bodies.values()) {
      const g = b.character.group;
      // Fog of war: an enemy absent from the snapshots is out of vision: not drawn, not frozen at its last spot.
      if (this.vision?.hidesBody(b, now)) { if (!b.hidden) { b.hidden = true; b.snap.clear(); } g.visible = false; continue; }
      if (b.hidden) { b.hidden = false; b.character.relocate(); g.visible = b.alive; } // it comes back at its new spot, not sliding from the old one
      if (!b.alive) {
        if (b.dying > 0) {
          b.dying += dt;
          b.character.animate(dt, 0, false);     // folds down and topples away from the killing blow (action-anim.js)
          if (b.dying > 3) { b.dying = 0; g.visible = false; }
        }
        continue;
      }
      const s = b.snap.sample(now); // drawn slightly in the past, between snapshots (interp.js)
      if (!s) continue;
      b.pos.set(s.x, s.y, s.z);
      g.position.copy(b.pos);
      g.rotation.set(0, s.r + Math.PI, 0);
      b.character.animate(dt, 0, s.a === ANIM.AIR, { real: true, groundAt: this.groundAt, pitch: s.pi });
    }
  }

  updateMyBody(dt) {
    const s = this.soldier, c = this.myBody;
    const show = this.mode === 'soldier' && s.rig.thirdPerson && s.rig.actual > 1.1;
    if (show && !c.group.visible) c.relocate();
    c.group.visible = show;
    if (!show) return;
    c.group.position.copy(s.pos);
    c.group.rotation.y = s.yaw + Math.PI;
    this.setGun(this.myBodyRec, s.arsenal?.cur || null);   // my own body carries what I carry
    c.animate(dt, s.speed, !s.onGround, { real: true, vy: s.vel.y, groundAt: this.groundAt, pitch: s.pitch });
  }

  /** While dead: circle over where you fell, then over your stronghold. */
  spectate(cam, dt) {
    this.specT = (this.specT || 0) + dt;
    const base = this.strongholdOf(this.team)?.data || this.map.bases[this.team];
    const at = this.deathAt && (this.respawnIn > 4 || this.quickRespawn) ? this.deathAt : new THREE.Vector3(base.x, this.terrain.heightAt(base.x, base.z), base.z);
    const a = this.specT * 0.15;
    cam.position.set(at.x + Math.sin(a) * 45, at.y + 30, at.z + Math.cos(a) * 45);
    cam.lookAt(at.x, at.y + 4, at.z);
  }

  dispose() {
    this.offArsenal?.();
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    clearInterval(this.pingTimer);
    for (const u of this.unbind || []) u();
    this.net.close();
    this.hud.dispose();
    this.controls.dispose();
    this.targeting.dispose();
    this.actionBar.dispose();
    this.combatText.dispose();
    this.pperksPanel.dispose();
    this.keybindScreen.dispose();
    this.post.dispose();
    for (const sys of this.systems || []) sys.dispose?.();
    document.exitPointerLock?.();
    for (const id of [...this.bodies.keys()]) this.removeBody(id);
    for (const id of [...this.structures.keys()]) this.removeStructure(id, false);
    this.commanderCtl?.dispose?.();
    this.effects?.dispose?.();
    this.lighting?.dispose?.();
    this.sky?.dispose?.();
    this.world?.dispose?.();
    this.myBody?.dispose?.();
    this.soldier?.viewModel?.dispose?.();
    actorLooks.detachScene(this.scene);
  }
}
