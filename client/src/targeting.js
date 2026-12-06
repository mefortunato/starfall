// Targeting on the client (DESIGN §16.1): Tab / Ctrl+Tab / F1-F6 / click choose a target and ask the match for
// it (`target`; the match owns the answer), the target frame, the selection ring in the world and the name
// plates over hostile and targeted units. The top half is pure (importable in node for tests): cycling order and
// threat colour. The class below needs the running Game.

import * as THREE from 'three';
import { getRace } from '../../shared/races.js';
import { PROFESSIONS } from '../../shared/game/professions-data.js';
import { TEAMS, STRUCTURES, structureName } from '../../shared/game/data.js';
import { ALIENS } from '../../shared/game/aliens-data.js';
import { COMBAT, WEAPON_COMBAT } from '../../shared/game/combat-data.js';
import { terrainHit, rayCylinder } from '../../shared/game/ray.js';
import { CONTROLS, THREAT, FRIENDLY_COLOR, NEUTRAL_COLOR } from './controls-data.js';

// ---------------------------------------------------------------- pure helpers

/**
 * Candidates around the viewer: in front (cos >= `front`) nearest first, then behind nearest first. list: [{ id, x, y, z, h, radius, ... }]; opts: eye [x,y,z],
 * fwd [x,y,z] (unit), maxRange, cone (cos of the widest angle), visible(c, dist) → bool (line of sight).
 */
export function rankCandidates(list, { eye, fwd, maxRange = COMBAT.selectRange, cone = CONTROLS.tabCone, front = CONTROLS.tabFront, visible = () => true }) {
  const out = [];
  for (const e of list) {
    const to = [e.x - eye[0], e.y + (e.h ?? 1.8) * 0.6 - eye[1], e.z - eye[2]], d = Math.hypot(...to);
    if (d > maxRange || d < 0.1) continue;
    const dot = (to[0] * fwd[0] + to[1] * fwd[1] + to[2] * fwd[2]) / d;
    if (dot < cone) continue;
    if (!visible(e, d, to)) continue;
    out.push({ ...e, d, behind: dot < front });
  }
  // Enemies in front of me first (nearest first), then those behind (nearest first).
  return out.sort((a, b) => (a.behind - b.behind) || a.d - b.d || (a.id < b.id ? -1 : 1));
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
    this.selfSel = false;     // F1: targeting myself (the match refuses self as a `target`, so this is local)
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
    this.frame.append(head, this.fBar, meta, this.fCast);
    this.root.append(this.frame);

    // Selection ring in the world.
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.86, 1, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: '#ff5a4a', transparent: true, opacity: 0.85, depthTest: false, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.ring.renderOrder = 50;
    this.ring.visible = false;
    game.scene.add(this.ring);

    this.plates = [];
    this.info = null;         // { id, dist, los, hostile } of the current target, refreshed ten times a second
    this.slowT = 0;
  }

  dispose() {
    this.root.remove();
    this.g.scene.remove(this.ring);
    this.ring.geometry.dispose();
    this.ring.material.dispose();
  }

  // ---------------------------------------------------------------- what is out there

  /** The target id actions use: my own id while F1 self-targeting, else the match's target. */
  get current() { return this.selfSel ? `p${this.g.myId}` : this.g.target; }

  /** All soldiers and aliens that could be targeted, as { id, kind, team, x, y, z, h, radius }. Enemies, friendlies or both. */
  entities(which = 'enemy') {
    const g = this.g, out = [];
    for (const [pid, b] of g.bodies) {
      const r = g.roster.get(pid);
      if (!b.alive || !r || r.role === 'commander') continue;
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

  /** Tab / Shift+Tab (kind 'enemy') or Ctrl+Tab (kind 'friendly'): the next one in line of sight, in front first then behind, each nearest first (CONTROLS.tabCone = -1, tabFront). */
  cycle(dir, kind = 'enemy') {
    const g = this.g, s = g.soldier;
    if (kind === 'enemy' && g.autoAttack?.auto) { this.selfSel = false; g.net.send({ t: 'target', auto: 1 }); return; } // the match picks the nearest hostile (auto-target closest)
    const eye = s.eye(new THREE.Vector3()), fwd = new THREE.Vector3(-Math.sin(g.soldier.rig.yaw), 0, -Math.cos(g.soldier.rig.yaw));
    const ranked = rankCandidates(this.entities(kind), {
      eye: eye.toArray(), fwd: fwd.toArray(),
      visible: (e, d, to) => g.trace(eye.toArray(), to.map((v) => v / d), d, true, true).t >= d - e.radius - 0.5,
    });
    if (!ranked.length) { g.hud.toast(kind === 'enemy' ? 'No enemy in sight' : 'No friendly in sight', 'info', 1200); return; }
    this.selfSel = false;
    this.send(nextInCycle(ranked, this.g.target, dir));
  }

  /** F1. The match does not take yourself as a target, so this is kept here and actions use it as `target`. */
  self() {
    this.selfSel = true;
    this.send(`p${this.g.myId}`);
  }

  /** F2-F6: the nth nearest living teammate (there are no squads yet). */
  squad(n) {
    const g = this.g, me = g.soldier.pos;
    const mates = this.entities('friendly').sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z));
    const m = mates[n - 1];
    if (!m) { g.hud.toast(`No teammate ${n}`, 'info', 1200); return; }
    this.selfSel = false;
    this.send(m.id);
  }

  clear() {
    this.selfSel = false;
    if (this.g.target) this.send(null);
  }

  toggleAttack() {
    const g = this.g;
    if (!g.target && !g.autoAttack?.persist) { g.hud.toast('Select a target first (Tab or click)', 'info', 1500); return; }
    g.net.send({ t: 'attack', on: !g.attackOn });
  }

  /** Left click at normalised screen coordinates (x, y in -1..1): target the body, structure or alien there. */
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
    if (!id) return null;
    const now = performance.now() / 1000, again = this.lastClick.id === id && now - this.lastClick.t < CONTROLS.doubleClick;
    this.lastClick = { id, t: again ? 0 : now };
    if (id === `p${g.myId}`) { this.self(); return id; }
    this.selfSel = false;
    if (id !== g.target) this.send(id);
    else if (again) this.toggleAttack();
    return id;
  }

  /** The match answered a `target` request (or cleared it). */
  onTarget(msg) {
    const g = this.g;
    if (msg.ok === false) {
      if (msg.reason === 'self') return; // self-selection stays local
      g.hud.toast(`Can't target: ${msg.reason}`, 'info', 1500);
      return;
    }
    this.selfSel = false;
    if (msg.id === null && msg.reason) g.hud.toast(`Target lost (${msg.reason})`, 'info', 1500);
  }

  // ---------------------------------------------------------------- drawing

  /** Per frame, after the camera is placed. */
  update(dt) {
    const g = this.g, soldier = g.mode === 'soldier';
    const id = soldier ? this.current : null;
    const d = id ? this.describe(id) : null;
    const at = id ? this.posOf(id) : null;
    this.updateRing(d, at, dt);
    this.slowT -= dt;
    if (this.slowT <= 0) { this.slowT = 0.1; this.updateFrame(d, at); }
    this.updatePlates(soldier ? d : null);
  }

  relationColor(d) {
    if (!d) return '#ffffff';
    if (d.me) return '#6dff9a';
    if (d.kind === 'alien') return '#ff9a3c';
    return d.hostile ? '#ff5a4a' : FRIENDLY_COLOR;
  }

  updateRing(d, at, dt) {
    const ring = this.ring;
    if (!d || !at) { ring.visible = false; return; }
    const g = this.g, x = at[0], z = at[2];
    ring.visible = true;
    ring.position.set(x, Math.max(g.terrain.heightAt(x, z), d.me ? g.soldier.pos.y : -1e9) + 0.12, z);
    const pulse = 1 + Math.sin(performance.now() / 220) * 0.05;
    ring.scale.setScalar((d.radius * 1.25 + 0.35) * pulse);
    ring.rotation.y += dt * 0.8;
    ring.material.color.set(this.relationColor(d));
  }

  updateFrame(d, at) {
    const g = this.g;
    if (!d || !at) { this.frame.hidden = true; this.info = null; return; }
    this.frame.hidden = false;
    const s = g.soldier, eye = s.eye(new THREE.Vector3());
    const dx = at[0] - eye.x, dy = at[1] - eye.y, dz = at[2] - eye.z, chest = Math.hypot(dx, dy, dz);
    const dist = Math.max(0, chest - d.radius);
    const wc = WEAPON_COMBAT[s.arsenal?.cur];
    const range = wc?.range ?? 0;
    const los = d.me || g.trace(eye.toArray(), [dx / chest, dy / chest, dz / chest], chest, true, true).t >= chest - d.radius - 1.5;
    this.info = { id: d.id, dist, los, hostile: d.hostile, me: d.me };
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
    if (cls === 'ok' && !d.me && g.settling && g.attackOn && g.target === d.id) { state = 'Settling… (moving)'; cls = 'warn'; } // ranged weapons wait until you stand still
    this.fState.textContent = state;
    this.fState.className = `tg-state ${cls}`;
    this.fAtk.classList.toggle('on', g.attackOn && !d.me && g.target === d.id);
    const cast = g.actionBar?.castOf(d.id);
    this.fCast.hidden = !cast;
    if (cast) { this.fCastFill.style.width = `${cast.frac * 100}%`; this.fCastName.textContent = cast.name; }
  }

  updatePlates(selected) {
    const g = this.g;
    const want = [];
    if (g.mode === 'soldier') {
      const eye = g.soldier.pos;
      for (const e of this.entities('enemy')) {
        const dist = Math.hypot(e.x - eye.x, e.z - eye.z);
        if (dist <= CONTROLS.plateRange || e.id === g.target) want.push({ e, dist });
      }
      if (g.target && !want.some((w) => w.e.id === g.target)) {
        const d = this.describe(g.target), at = this.posOf(g.target);
        if (d && at) want.push({ e: { id: g.target, x: at[0], y: at[1] - d.height * 0.6, z: at[2], h: d.height, kind: d.kind }, dist: 0 });
      }
    }
    want.sort((a, b) => (b.e.id === g.target) - (a.e.id === g.target) || a.dist - b.dist);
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
      if (pl.name.textContent !== d.name) pl.name.textContent = d.name;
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
