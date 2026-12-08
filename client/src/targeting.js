// Targeting on the client (DESIGN §16.1, §16.8): two slots, the aim and the fighting target (target-slots.js). Tab /
// Ctrl+Tab / F1-F6 / click set the aim and tell the match (`target`, validated there); Q and a double-click engage,
// switch or leave combat (`combat`; the match owns the fighting target, snap.me[4]). Draws the target frame (the aim,
// with the fighting target as a chip beneath when they differ), the marks in the world (the fighting target: a red ring
// and an "Engaged" chip; the aim: white corner brackets; both on one target when they coincide) and the name plates.
// The top half is pure (importable in node for tests): cycling order and threat colour. The class needs the running Game.

import * as THREE from 'three';
import { sfx } from './sfx.js';
import { getRace } from '../../shared/races.js';
import { PROFESSIONS } from '../../shared/game/professions-data.js';
import { TEAMS, STRUCTURES, structureName } from '../../shared/game/data.js';
import { ALIENS } from '../../shared/game/aliens-data.js';
import { COMBAT, WEAPON_COMBAT } from '../../shared/game/combat-data.js';
import { terrainHit, rayCylinder } from '../../shared/game/ray.js';
import { CONTROLS, THREAT, FRIENDLY_COLOR, NEUTRAL_COLOR } from './controls-data.js';
import { TargetSlots, qIntent, classifyClick } from './target-slots.js';
import { VISION_UI } from './vision-ui-data.js';

// ---------------------------------------------------------------- pure helpers

/**
 * Candidates around the viewer, nearest first (in front or behind). list: [{ id, x, y, z, h, radius, ... }]; opts: eye [x,y,z],
 * fwd [x,y,z] (unit), maxRange, cone (cos of the widest angle), visible(c, dist) → bool (line of sight).
 */
export function rankCandidates(list, { eye, fwd, maxRange = COMBAT.selectRange, cone = CONTROLS.tabCone, visible = () => true }) {
  const out = [];
  for (const e of list) {
    const to = [e.x - eye[0], e.y + (e.h ?? 1.8) * 0.6 - eye[1], e.z - eye[2]], d = Math.hypot(...to);
    if (d > maxRange || d < 0.1) continue;
    const dot = (to[0] * fwd[0] + to[1] * fwd[1] + to[2] * fwd[2]) / d;
    if (dot < cone) continue;
    if (!visible(e, d, to)) continue;
    out.push({ ...e, d });
  }
  // Nearest first, whether in front of me or behind (owner: an enemy right behind you beats one far ahead).
  return out.sort((a, b) => a.d - b.d || (a.id < b.id ? -1 : 1));
}

/** The id Tab (dir 1) or Shift+Tab (dir -1) moves to: the one after the current in nearest-first order, or the nearest. */
export function nextInCycle(ranked, currentId, dir = 1) {
  if (!ranked.length) return null;
  const i = ranked.findIndex((e) => e.id === currentId);
  if (i < 0) return ranked[dir > 0 ? 0 : ranked.length - 1].id;
  return ranked[(i + dir + ranked.length) % ranked.length].id;
}

/** Threat colour of a hostile by its max hp relative to mine. */
export function threatColor(targetMax, myMax) {
  const ratio = targetMax / Math.max(1, myMax);
  return THREAT.find((t) => ratio <= t.upTo) || THREAT[THREAT.length - 1];
}

const ALIEN_MAX = Object.fromEntries(Object.values(ALIENS).map((a) => [a.name, a.hp]));

// ---------------------------------------------------------------- the running game

const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export class Targeting {
  constructor(game) {
    this.g = game;
    this.slots = new TargetSlots(); // the aim (manual, else following the fighting target) and the fighting target
    this.lastClick = { id: null, t: 0 };
    this.seenMax = new Map(); // player id → the most hp seen in snapshots (their max is not sent)
    this.root = h('div', 'tg-root');
    document.getElementById('hud').append(this.root);

    // Target frame.
    this.frame = h('div', 'tg-frame');
    this.frame.hidden = true;
    this.fName = h('b', 'tg-name');
    this.fSub = h('small', 'tg-sub');
    this.fAtk = h('span', 'tg-atk', '⚔');
    const head = h('div', 'tg-head');
    head.append(this.fName, this.fSub, this.fAtk);
    this.fBar = h('div', 'tg-bar');
    this.fFill = h('i');
    this.fHp = h('span');
    this.fBar.append(this.fFill, this.fHp);
    this.fDist = h('span');
    this.fState = h('span', 'tg-state');
    const meta = h('div', 'tg-meta');
    meta.append(this.fDist, this.fState);
    this.fCast = h('div', 'tg-cast');
    this.fCast.hidden = true;
    this.fCastFill = h('i');
    this.fCastName = h('span');
    this.fCast.append(this.fCastFill, this.fCastName);
    // The fighting target, when it is not the aim: a chip beneath the frame.
    this.fFight = h('div', 'tg-fight');
    this.fFight.hidden = true;
    this.fFightName = h('b');
    this.fFightFill = h('i');
    const fightBar = h('span', 'tg-fight-bar');
    fightBar.append(this.fFightFill);
    this.fFight.append(h('em', null, 'Engaged'), this.fFightName, fightBar);
    this.frame.append(head, this.fBar, meta, this.fCast, this.fFight);
    this.root.append(this.frame);

    // The aim's corner brackets and the fighting target's "Engaged" chip, drawn over the world.
    this.brackets = h('div', 'tg-brackets');
    for (const c of ['tl', 'tr', 'bl', 'br']) this.brackets.append(h('i', c));
    this.brackets.hidden = true;
    this.chip = h('div', 'tg-chip', 'Engaged');
    this.chip.hidden = true;
    this.root.append(this.brackets, this.chip);

    // The fighting target's ring in the world.
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.86, 1, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#ff5a4a', transparent: true, opacity: 0.85, depthTest: false, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.ring.renderOrder = 50;
    this.ring.visible = false;
    game.scene.add(this.ring);

    this.plates = [];
    this.info = null;         // { id, dist, los, hostile } of the aim, refreshed ten times a second
    this.fightInfo = null;    // the same for the fighting target
    this.slowT = 0;
  }

  dispose() {
    this.root.remove();
    this.g.scene.remove(this.ring);
    this.ring.geometry.dispose();
    this.ring.material.dispose();
  }

  // ---------------------------------------------------------------- what is out there

  /** The aim: what the frame shows and actions use (my own id after F1). */
  get aim() { return this.slots.aim; }
  get current() { return this.slots.aim; }
  get selfSel() { return this.slots.manual === `p${this.g.myId}`; }

  /** All soldiers and aliens that could be targeted, as { id, kind, team, x, y, z, h, radius }. Enemies, friendlies or both. */
  entities(which = 'enemy') {
    const g = this.g, out = [];
    for (const [pid, b] of g.bodies) {
      const r = g.roster.get(pid);
      if (!b.alive || b.hidden || !r || r.role === 'commander') continue;
      const friendly = r.team === g.team;
      if (which === 'enemy' ? friendly : which === 'friendly' ? !friendly : false) continue;
      const race = getRace(r.race);
      out.push({ id: `p${pid}`, kind: 'player', team: r.team, x: b.pos.x, y: b.pos.y, z: b.pos.z, h: race.height, radius: race.radius });
    }
    for (const t of this.extra()) {
      const friendly = t.team !== null && t.team === g.team;
      if (which === 'enemy' ? friendly : which === 'friendly' ? !friendly : false) continue;
      out.push({ id: t.id, kind: t.kind, team: t.team, x: t.x, y: t.y, z: t.z, h: t.height, radius: t.radius });
    }
    return out;
  }

  /**
   * Targets other systems publish through `targets()` ({ id, name, x, y, z, radius, height, hp (0..1), team?, kind?, sub?,
   * owner?, max? }), normalised. My own units (owner = me) are left out; team null means hostile to everyone (aliens).
   */
  extra() {
    const g = this.g, out = [];
    for (const sys of g.systems || []) {
      for (const t of sys.targets?.() || []) {
        if (t.owner !== undefined && t.owner === g.myId) continue;
        out.push({ ...t, team: t.team ?? null, kind: t.kind || (sys.id === 'aliens' ? 'alien' : sys.id), sys: sys.id });
      }
    }
    return out;
  }

  /** Name, hp, relation and so on of a target id, read from one resolved record (current hp and max from the same place). */
  describe(id) {
    const g = this.g;
    if (typeof id !== 'string') return null;
    if (/^p\d+$/.test(id)) {
      const n = +id.slice(1), r = g.roster.get(n);
      if (!r) return null;
      const race = getRace(r.race), me = n === g.myId, b = g.bodies.get(n);
      const hp = me ? g.hp : b?.hp;
      const seen = Math.max(this.seenMax.get(n) || 0, hp || 0);
      this.seenMax.set(n, seen);
      const max = Math.max(race.hp, seen);
      const alive = me ? g.soldier.alive : !!b?.alive;
      return {
        id, kind: 'player', name: r.name, sub: `${TEAMS[r.team].short}${r.bot ? ' · bot' : ''}${PROFESSIONS[r.prof] ? ` · ${PROFESSIONS[r.prof].name}` : ''} · ${race.name || race.id}`, team: r.team, me,
        hp: hp === undefined ? null : Math.max(0, Math.round(hp)), max: Math.round(max), alive,
        radius: race.radius, height: race.height, hostile: r.team !== g.team,
      };
    }
    if (/^s\d+$/.test(id)) {
      const s = g.structures.get(+id.slice(1))?.data;
      if (!s) return null;
      const def = STRUCTURES[s.type];
      return {
        id, kind: 'structure', name: structureName(s.type, s.team), sub: `${TEAMS[s.team].short} · structure`, team: s.team, me: false,
        hp: Math.max(0, Math.round(s.hp)), max: def.hp, alive: s.hp > 0, radius: def.radius, height: 4, hostile: s.team !== g.team,
      };
    }
    const a = this.extra().find((t) => t.id === id);
    if (!a) return null;
    const max = a.max ?? (a.sys === 'aliens' ? ALIEN_MAX[a.name] ?? 100 : 100);
    const owner = a.owner !== undefined ? g.roster.get(a.owner) : null;
    const hostile = a.team === null || a.team !== g.team;
    return {
      id, kind: a.kind, name: a.name, sub: a.sub ?? (owner ? `Pet of ${owner.name}` : a.kind === 'alien' ? 'Alien' : a.kind), team: a.team, me: false,
      hp: Math.max(0, Math.round(a.hp * max)), max, alive: true, radius: a.radius, height: a.height, hostile,
    };
  }

  /** World point (chest) of a target id as [x, y, z], or null when it is not here. */
  posOf(id) { return this.g.posOf(id); }

  myMax() { return this.g.race.hp * (this.g.stats?.maxHp || 1); }

  // ---------------------------------------------------------------- commands

  send(id) { this.g.net.send({ t: 'target', id }); }

  /** A manual aim (breaks the link to the fighting target); the match validates it and may refuse. */
  select(id) {
    if (id && id !== this.slots.manual) sfx.switchTarget();
    this.slots.select(id);
    this.send(id);
  }

  /** Esc or a click on empty ground: drop the manual aim; the aim follows the fighting target again. */
  clear() {
    const had = this.slots.manual;
    this.slots.clearAim();
    if (had) this.send(null);
  }

  /** Enemies (or friendlies) in line of sight, nearest first, front or behind (CONTROLS.tabCone = -1). */
  ranked(kind = 'enemy') {
    const g = this.g, s = g.soldier;
    const eye = s.eye(new THREE.Vector3()), fwd = new THREE.Vector3(-Math.sin(g.soldier.rig.yaw), 0, -Math.cos(g.soldier.rig.yaw));
    return rankCandidates(this.entities(kind), {
      eye: eye.toArray(), fwd: fwd.toArray(),
      visible: (e, d, to) => g.trace(eye.toArray(), to.map((v) => v / d), d, true, true).t >= d - e.radius - 0.5,
    });
  }

  /** Tab / Shift+Tab (kind 'enemy') or Ctrl+Tab (kind 'friendly'): the next one after the aim. It never changes the fight. */
  cycle(dir, kind = 'enemy') {
    const ranked = this.ranked(kind);
    if (!ranked.length) { this.g.hud.toast(kind === 'enemy' ? 'No enemy in sight' : 'No friendly in sight', 'info', 1200); return; }
    this.select(nextInCycle(ranked, this.aim, dir));
  }

  /** F1. The match does not take yourself as a target, so this is kept here and actions use it as `target`. */
  self() {
    this.slots.select(`p${this.g.myId}`);
    this.send(`p${this.g.myId}`);
  }

  /** The fighting target changed (snap.me[4]). */
  onEngaged(id) { if (id && id !== this.slots.engaged) sfx.engage(); this.slots.setEngaged(id); }

  /** Q (and the Combat button, and the basic.attack slot): engage, switch or leave (target-slots.js qIntent). */
  engageKey() {
    const g = this.g;
    const intent = qIntent({ engaged: g.engaged, aim: this.aim, self: `p${g.myId}`, closest: () => this.ranked('enemy')[0]?.id ?? null });
    if (!intent) { g.hud.toast('No enemy in sight', 'info', 1200); return; }
    this.engage(intent);
  }

  /** Send a combat intent ({ on: 1, id } or { on: 0 }) and show it at once; the snapshot confirms or corrects it. */
  engage(intent) {
    const g = this.g;
    g.net.send({ t: 'combat', ...intent });
    g.engaged = intent.on ? intent.id : null;
    this.slots.setEngaged(g.engaged);
  }

  /** F2-F6: the nth nearest living teammate (there are no squads yet). */
  squad(n) {
    const g = this.g, me = g.soldier.pos;
    const mates = this.entities('friendly').sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z));
    const m = mates[n - 1];
    if (!m) { g.hud.toast(`No teammate ${n}`, 'info', 1200); return; }
    this.select(m.id);
  }

  /** Left click at normalised screen coordinates (x, y in -1..1): aim at the body, structure or alien there; a double-click
   *  engages it; a click on nothing clears the manual aim. */
  pick(ndcX, ndcY) {
    const g = this.g, cam = g.camera;
    cam.updateMatrixWorld();
    const o = cam.position.toArray();
    const d = new THREE.Vector3(ndcX, ndcY, 0.5).unproject(cam).sub(cam.position).normalize().toArray();
    let best = COMBAT.selectRange * 1.6, id = null;
    const wall = g.colliders.raycast(o[0], o[1], o[2], d[0], d[1], d[2], best);
    const ground = terrainHit(g.terrain, o, d, best);
    if (ground !== null) best = ground;
    if (wall && wall.t < best && g.structures.has(wall.c.owner)) { best = wall.t; id = `s${wall.c.owner}`; } else if (wall && wall.t < best) best = wall.t;
    const everyone = this.entities('enemy').concat(this.entities('friendly'));
    const race = g.race, sp = g.soldier.pos;
    everyone.push({ id: `p${g.myId}`, x: sp.x, y: sp.y, z: sp.z, h: race.height, radius: race.radius });
    for (const e of everyone) {
      if (e.id === `p${g.myId}` && !g.soldier.thirdPerson) continue;
      const t = rayCylinder(o, d, { x: e.x, y: e.y, z: e.z }, e.radius + 0.2, e.h, best);
      if (t !== null && t < best) { best = t; id = e.id; }
    }
    const click = classifyClick(this.lastClick, id, performance.now() / 1000, CONTROLS.doubleClick);
    this.lastClick = click.last;
    if (click.kind === 'clear') { this.clear(); return null; }
    if (id === `p${g.myId}`) { this.self(); return id; }
    if (id !== this.slots.manual) this.select(id);
    if (click.kind === 'engage' && id !== g.engaged) this.engage({ on: 1, id });
    return id;
  }

  /** The match answered a `target` request (or cleared the aim). */
  onTarget(msg) {
    const g = this.g;
    if (msg.ok === false) {
      if (msg.reason === 'self') return; // self-selection stays local
      if (!this.selfSel) this.slots.select(msg.id ?? null); // back to what the match holds
      g.hud.toast(`Can't target: ${msg.reason}`, 'info', 1500);
      return;
    }
    if (msg.id === null && msg.reason && !this.selfSel) {
      this.slots.clearAim();
      g.hud.toast(`Target lost (${msg.reason})`, 'info', 1500);
    }
  }

  /** The match refused a combat intent, ended a fight, or chain combat engaged the next target. */
  onCombat(msg) {
    const g = this.g;
    const why = { team: 'that is a friend', self: 'that is you', dead: 'dead', range: 'too far', cloaked: 'cloaked', invalid: 'invalid', no_target: 'no target' };
    g.engaged = msg.id ?? null;
    this.slots.setEngaged(g.engaged);
    if (msg.ok === false) g.hud.toast(`Can't engage: ${why[msg.reason] || msg.reason}`, 'info', 1500);
    else if (msg.id === null && msg.reason && msg.reason !== 'dead') g.hud.toast(`Combat ended (${why[msg.reason] || msg.reason})`, 'info', 1500);
  }

  // ---------------------------------------------------------------- drawing

  /** Per frame, after the camera is placed. */
  update(dt) {
    const g = this.g, soldier = g.mode === 'soldier';
    // A manual aim whose target is gone (dead, left, out of sight of the snapshots) is cleared: the aim follows the fight again.
    if (soldier && this.slots.validate((id) => (!!this.posOf(id) || g.isHiddenId(id)) && this.describe(id)?.alive !== false) && !this.selfSel) this.send(null);
    const aimId = soldier ? this.aim : null, fightId = soldier ? g.engaged : null;
    const d = aimId ? this.describe(aimId) : null;
    const at = aimId ? this.posOf(aimId) : null;
    const fd = !fightId ? null : fightId === aimId ? d : this.describe(fightId);
    const fat = !fightId ? null : fightId === aimId ? at : this.posOf(fightId);
    this.updateRing(fd, fat, dt);
    this.updateMarks(d, at, fd, fat);
    this.slowT -= dt;
    if (this.slowT <= 0) { this.slowT = 0.1; this.updateFrame(d, at, fd, fat); }
    this.updatePlates(soldier ? d : null);
  }

  /** The fighting target's ring: red for a foe (a friend you mend keeps the friendly colour). */
  updateRing(d, at, dt) {
    const ring = this.ring;
    if (!d || !at) { ring.visible = false; return; }
    const g = this.g, x = at[0], z = at[2];
    ring.visible = true;
    ring.position.set(x, Math.max(g.terrain.heightAt(x, z), d.me ? g.soldier.pos.y : -1e9) + 0.12, z);
    const pulse = 1 + Math.sin(performance.now() / 220) * 0.05;
    ring.scale.setScalar((d.radius * 1.25 + 0.35) * pulse);
    ring.rotation.y += dt * 0.8;
    ring.material.color.set(d.hostile ? CONTROLS.engagedRing : FRIENDLY_COLOR);
  }

  /** Screen box around a target: { x, y (centre), w, h, bottom } in px, or null when it is off screen. */
  screenBox(d, at) {
    const g = this.g, hgt = d.height || 1.8;
    const foot = d.me ? g.soldier.pos.y : d.kind === 'structure' ? g.terrain.heightAt(at[0], at[2]) : at[1] - hgt * 0.6;
    const top = g.project(at[0], foot + hgt, at[2]), bottom = g.project(at[0], foot, at[2]);
    if (!top || !bottom) return null;
    const pad = CONTROLS.bracketPad;
    const hh = Math.max(CONTROLS.bracketMinPx, bottom.y - top.y + pad * 2);
    const ww = Math.max(CONTROLS.bracketMinPx, hh * Math.max(CONTROLS.bracketWidth, (2 * d.radius) / hgt * 0.9));
    return { x: (top.x + bottom.x) / 2, y: (top.y + bottom.y) / 2, w: ww, h: hh, bottom: bottom.y + pad };
  }

  /** The aim's white corner brackets and the fighting target's "Engaged" chip (both on one target when they coincide). */
  updateMarks(d, at, fd, fat) {
    const box = d && at && !d.me ? this.screenBox(d, at) : null;
    this.brackets.hidden = !box;
    if (box) {
      this.brackets.style.cssText = `width:${Math.round(box.w)}px;height:${Math.round(box.h)}px;transform:translate(${Math.round(box.x - box.w / 2)}px,${Math.round(box.y - box.h / 2)}px);--c:${CONTROLS.aimBracket}`;
    }
    const fbox = fd && fat ? (fd.id === d?.id && box ? box : this.screenBox(fd, fat)) : null;
    this.chip.hidden = !fbox;
    if (fbox) this.chip.style.transform = `translate(${Math.round(fbox.x)}px, ${Math.round(fbox.bottom + CONTROLS.chipGap)}px) translate(-50%, 0)`;
  }

  /** Distance, line of sight and relation of a described target from my eye (the frame's readout, the bar's range tint). */
  measure(d, at) {
    const g = this.g, s = g.soldier, eye = s.eye(new THREE.Vector3());
    const dx = at[0] - eye.x, dy = at[1] - eye.y, dz = at[2] - eye.z, chest = Math.max(0.01, Math.hypot(dx, dy, dz));
    const dist = Math.max(0, chest - d.radius);
    const los = d.me || g.trace(eye.toArray(), [dx / chest, dy / chest, dz / chest], chest, true, true).t >= chest - d.radius - 1.5;
    return { id: d.id, dist, los, hostile: d.hostile, me: d.me };
  }

  updateFrame(d, at, fd, fat) {
    const g = this.g;
    this.fightInfo = fd && fat ? (fd.id === d?.id ? null : this.measure(fd, fat)) : null;
    if (d && !at && g.isHiddenId(d.id)) { this.frameOutOfSight(d); return; } // fog of war: the aimed enemy left vision
    if (!d || !at) { this.frame.hidden = true; this.info = null; return; }
    this.frame.hidden = false;
    const s = g.soldier;
    const wc = WEAPON_COMBAT[s.arsenal?.cur];
    const range = wc?.range ?? 0;
    this.info = this.measure(d, at);
    if (fd && fd.id === d.id) this.fightInfo = this.info;
    const { dist, los } = this.info;
    const relation = d.hostile ? 'enemy' : 'friend';
    const color = d.me || !d.hostile ? FRIENDLY_COLOR : d.kind === 'structure' ? NEUTRAL_COLOR : threatColor(d.max, this.myMax()).color;
    this.frame.className = `tg-frame ${relation}${d.me ? ' me' : ''}`;
    this.fName.textContent = d.name;
    this.fSub.textContent = d.sub;
    const frac = d.hp === null ? 1 : Math.min(1, d.hp / Math.max(1, d.max));
    this.fFill.style.width = `${frac * 100}%`;
    this.fFill.style.background = color;
    this.fHp.textContent = d.hp === null ? '' : `${d.hp} / ${d.max}`;
    this.fDist.textContent = d.me ? 'you' : `${Math.round(dist)} m`;
    let state = 'in range', cls = 'ok';
    if (d.me) { state = 'self'; cls = 'ok'; } else if (!los) { state = 'no line of sight'; cls = 'bad'; } else if (!d.hostile && wc && !wc.heal && d.kind !== 'structure') { state = 'friendly'; cls = 'ok'; } else if (range && dist > range) { state = 'out of range'; cls = 'warn'; }
    if (cls === 'ok' && !d.me && g.settling && g.engaged === d.id) { state = 'Settling… (moving)'; cls = 'warn'; } // ranged weapons wait until you stand still
    this.fState.textContent = state;
    this.fState.className = `tg-state ${cls}`;
    this.fAtk.classList.toggle('on', !d.me && g.engaged === d.id);
    this.fAtk.title = g.engaged === d.id ? 'Engaged: your fighting target' : '';
    const cast = g.actionBar?.castOf(d.id);
    this.fCast.hidden = !cast;
    if (cast) { this.fCastFill.style.width = `${cast.frac * 100}%`; this.fCastName.textContent = cast.name; }
    // The fighting target beneath, when it is not the aim.
    const other = !!fd && !!fat && fd.id !== d.id;
    this.fFight.hidden = !other;
    if (other) {
      if (this.fFightName.textContent !== fd.name) this.fFightName.textContent = fd.name;
      const ff = fd.hp === null ? 1 : Math.min(1, fd.hp / Math.max(1, fd.max));
      this.fFightFill.style.width = `${ff * 100}%`;
      this.fFight.classList.toggle('far', !!this.fightInfo && (!this.fightInfo.los || (range && this.fightInfo.dist > range)));
    }
  }

  /** The target frame for an aimed enemy that is out of sight: its name, no hp, no range, and "out of sight". */
  frameOutOfSight(d) {
    this.frame.hidden = false;
    this.info = null;
    this.frame.className = 'tg-frame enemy';
    this.fName.textContent = d.name;
    this.fSub.textContent = d.sub;
    this.fFill.style.width = '0%';
    this.fHp.textContent = '';
    this.fDist.textContent = '';
    this.fState.textContent = VISION_UI.text.outOfSight;
    this.fState.className = 'tg-state warn';
    this.fAtk.classList.remove('on');
    this.fCast.hidden = true;
    this.fFight.hidden = true;
  }

  updatePlates(selected) {
    const g = this.g;
    const want = [];
    if (g.mode === 'soldier') {
      const eye = g.soldier.pos;
      for (const e of this.entities('enemy')) {
        const dist = Math.hypot(e.x - eye.x, e.z - eye.z);
        if (dist <= CONTROLS.plateRange || e.id === g.target || e.id === g.engaged) want.push({ e, dist });
      }
      for (const id of [g.target, g.engaged]) {
        if (!id || want.some((w) => w.e.id === id)) continue;
        const d = this.describe(id), at = this.posOf(id);
        if (d && at) want.push({ e: { id, x: at[0], y: at[1] - d.height * 0.6, z: at[2], h: d.height, kind: d.kind }, dist: 0 });
      }
    }
    const rank = (id) => (id === g.target ? 2 : id === g.engaged ? 1 : 0);
    want.sort((a, b) => rank(b.e.id) - rank(a.e.id) || a.dist - b.dist);
    const shown = want.slice(0, CONTROLS.maxPlates);
    let used = 0;
    for (const w of shown) {
      const p = g.project(w.e.x, w.e.y + w.e.h + 0.45, w.e.z);
      if (!p) continue;
      const d = this.describe(w.e.id);
      if (!d) continue;
      const pl = this.plate(used++);
      const sel = w.e.id === this.current;
      pl.el.hidden = false;
      pl.el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -100%)`;
      pl.el.className = `tg-plate${sel ? ' sel' : ''}${d.hostile ? ' hostile' : ''}`;
      const label = g.commsUi?.badge(w.e.id) ? `◆ ${d.name}` : d.name; // ◆ = a field commander
      if (pl.name.textContent !== label) pl.name.textContent = label;
      const frac = d.hp === null ? 1 : Math.min(1, d.hp / Math.max(1, d.max));
      pl.fill.style.width = `${frac * 100}%`;
      pl.fill.style.background = d.hostile && d.kind !== 'structure' ? threatColor(d.max, this.myMax()).color : FRIENDLY_COLOR;
    }
    for (let i = used; i < this.plates.length; i++) this.plates[i].el.hidden = true;
  }

  plate(i) {
    if (this.plates[i]) return this.plates[i];
    const el = h('div', 'tg-plate'), name = h('b'), bar = h('div', 'tg-pbar'), fill = h('i');
    bar.append(fill);
    el.append(name, bar);
    this.root.append(el);
    return (this.plates[i] = { el, name, fill });
  }
}
