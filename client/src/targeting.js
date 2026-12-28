// Targeting on the client (DESIGN §16.9): one target, marked with Tab / Ctrl+Tab / F1-F6 or in the team window, and told to the
// match (`target`, validated there). Marking attacks nobody: heals, orders to pets and other sent things go to it; every attack
// goes where the soldier looks (systems/aim.js). Draws the target frame, the white corner brackets in the world and the plates.
// The top half is pure (importable in node for tests): cycling order and threat colour. The class needs the running Game.

import * as THREE from 'three';
import { unitInfo, unitTier, tierOfItems } from '../../shared/game/units-data.js';
import { placePanel } from './hud-layout.js';
import { sfx } from './sfx.js';
import { getRace } from '../../shared/races.js';
import { PROFESSIONS } from '../../shared/game/professions-data.js';
import { professionIcon } from './prof-icons-data.js';
import { TEAMS, STRUCTURES, structureName } from '../../shared/game/data.js';
import { ALIENS } from '../../shared/game/aliens-data.js';
import { COMBAT, WEAPON_COMBAT } from '../../shared/game/combat-data.js';
import { CONTROLS, THREAT, FRIENDLY_COLOR, NEUTRAL_COLOR } from './controls-data.js';
import { VISION_UI } from './vision-ui-data.js';
import { HpBars } from './hpbars.js';
import { rangeState } from './hpbars-logic.js';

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
    out.push({ ...e, d, off: Math.acos(Math.max(-1, Math.min(1, dot))) });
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

/**
 * A fresh press of Tab: what is within `near` rad of the crosshair (the closest to it first), else the nearest one. The
 * current target is passed over when there is another.
 */
export function firstPick(ranked, currentId, near = CONTROLS.tabNear) {
  const others = ranked.length > 1 ? ranked.filter((e) => e.id !== currentId) : ranked;
  return (others.filter((e) => e.off <= near).sort((a, b) => a.off - b.off)[0] ?? others[0])?.id ?? null;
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
    this.aim = null;          // the marked target's id (my own after F1), or null
    this.lastTab = { at: -Infinity, kind: '' };
    this.seenMax = new Map(); // player id → the most hp seen in snapshots (their max is not sent)
    this.root = h('div', 'tg-root');
    document.getElementById('hud').append(this.root);

    // Target frame.
    this.frame = h('div', 'tg-frame');
    this.frame.hidden = true;
    this.fProf = h('i', 'tg-prof');
    this.fName = h('b', 'tg-name');
    this.fSub = h('small', 'tg-sub');
    const head = h('div', 'tg-head');
    head.append(this.fProf, this.fName, this.fSub);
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
    placePanel(this.frame, 'target-frame');

    // The marked target's corner brackets, drawn over the world.
    this.brackets = h('div', 'tg-brackets');
    for (const c of ['tl', 'tr', 'bl', 'br']) this.brackets.append(h('i', c));
    this.brackets.hidden = true;
    this.root.append(this.brackets);

    this.bars = new HpBars(game, this.root, this); // the health bars over characters and the targeted plates (hpbars.js)
    this.info = null;         // { id, dist, los, hostile } of the marked target, refreshed ten times a second
    this.fightInfo = null;    // the same for the enemy I am fighting (game.engaged)
    this.ranges = { aim: null, fight: null }; // the plates' weapon-range badges (hpbars-logic rangeState)
    this.slowT = 0;
  }

  dispose() {
    this.bars.dispose();
    this.root.remove();
    this.frame.remove();
  }

  // ---------------------------------------------------------------- what is out there

  get current() { return this.aim; }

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
      const max = this.playerMax(n, race, hp);
      const alive = me ? g.soldier.alive : !!b?.alive;
      return {
        id, kind: 'player', name: r.name, prof: r.prof, sub: `${TEAMS[r.team].short}${r.bot ? ' · bot' : ''}${PROFESSIONS[r.prof] ? ` · ${PROFESSIONS[r.prof].name}` : ''} · ${race.name || race.id} ${unitInfo(race.id, me ? tierOfItems(g.soldier.arsenal?.items) : b?.unit).name}`, team: r.team, me,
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
        hp: Math.max(0, Math.round(s.hp)), max: Math.round(g.maxHpOf?.(s) ?? def.hp), alive: s.hp > 0, radius: def.radius, height: 4, hostile: s.team !== g.team,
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

  /** A soldier's max hp: the race's and their unit's, or the most hp seen in snapshots when that is more (their max is not sent). */
  playerMax(n, race, hp) {
    const seen = Math.max(this.seenMax.get(n) || 0, hp || 0);
    this.seenMax.set(n, seen);
    return Math.max(race.hp + unitTier(this.g.bodies.get(n)?.unit).hp, seen);
  }

  /** World point (chest) of a target id as [x, y, z], or null when it is not here. */
  posOf(id) { return this.g.posOf(id); }

  /** Max hp: the race's plus the stat bonus (maxHp is added on the server, inventory.js). Never below the hp last seen. */
  myMax() { return Math.max(this.g.race.hp + (this.g.stats?.maxHp || 0), this.g.hp || 0); }

  // ---------------------------------------------------------------- commands

  send(id) { this.g.net.send({ t: 'target', id }); }

  /** Mark a target; the match validates it and may refuse. */
  select(id) {
    if (id && id !== this.aim) sfx.switchTarget();
    this.aim = typeof id === 'string' && id ? id : null;
    this.send(this.aim);
  }

  /** Esc: no target. Returns whether there was one to clear (an Esc that cleared nothing opens the game menu). */
  clear() {
    const had = this.aim;
    this.aim = null;
    if (had) this.send(null);
    return had != null;
  }

  /** My soldier died: no target is carried into the next life. */
  onDeath() { this.aim = null; }

  /** Enemies (or friendlies) in line of sight, nearest first, front or behind (CONTROLS.tabCone = -1). */
  ranked(kind = 'enemy') {
    const g = this.g, s = g.soldier;
    const eye = s.eye(new THREE.Vector3()), c = Math.cos(s.pitch), fwd = new THREE.Vector3(-Math.sin(s.yaw) * c, Math.sin(s.pitch), -Math.cos(s.yaw) * c);
    return rankCandidates(this.entities(kind), {
      eye: eye.toArray(), fwd: fwd.toArray(),
      visible: (e, d, to) => g.trace(eye.toArray(), to.map((v) => v / d), d, true, true).t >= d - e.radius - 0.5,
    });
  }

  /** Tab / Shift+Tab (kind 'enemy') or Ctrl+Tab (kind 'friendly'): what the crosshair is near, then on through the others. */
  cycle(dir, kind = 'enemy') {
    const ranked = this.ranked(kind), now = performance.now() / 1000, last = this.lastTab;
    if (!ranked.length) { this.g.hud.toast(kind === 'enemy' ? 'No enemy in sight' : 'No friendly in sight', 'info', 1200); return; }
    const fresh = last.kind !== kind || now - last.at > CONTROLS.tabAgain;
    this.lastTab = { at: now, kind };
    this.select(fresh ? firstPick(ranked, this.aim) : nextInCycle(ranked, this.aim, dir));
  }

  /** F1: myself. */
  self() { this.select(`p${this.g.myId}`); }

  /** F2-F6: the nth nearest living teammate (there are no squads yet). */
  squad(n) {
    const g = this.g, me = g.soldier.pos;
    const mates = this.entities('friendly').sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z));
    const m = mates[n - 1];
    if (!m) { g.hud.toast(`No teammate ${n}`, 'info', 1200); return; }
    this.select(m.id);
  }

  /** The match answered a `target` request (or cleared it). */
  onTarget(msg) {
    const g = this.g;
    if (msg.ok === false) {
      this.aim = msg.id ?? null; // back to what the match holds
      g.hud.toast(`Can't target: ${msg.reason}`, 'info', 1500);
      return;
    }
    if (msg.id === null && msg.reason) {
      this.aim = null;
      g.hud.toast(`Target lost (${msg.reason})`, 'info', 1500);
    }
  }

  // ---------------------------------------------------------------- drawing

  /** Per frame, after the camera is placed. */
  update(dt) {
    const g = this.g, soldier = g.mode === 'soldier';
    // A target that is gone (dead, left, out of sight of the snapshots) is dropped.
    if (soldier && this.aim && !((this.posOf(this.aim) || g.isHiddenId(this.aim)) && this.describe(this.aim)?.alive !== false)) this.clear();
    const aimId = soldier ? this.aim : null, fightId = soldier ? g.engaged : null;
    const d = aimId ? this.describe(aimId) : null;
    const at = aimId ? this.posOf(aimId) : null;
    const fd = !fightId ? null : fightId === aimId ? d : this.describe(fightId);
    const fat = !fightId ? null : fightId === aimId ? at : this.posOf(fightId);
    this.updateMarks(d, at);
    this.slowT -= dt;
    if (this.slowT <= 0) { this.slowT = 0.1; this.updateFrame(d, at, fd, fat); }
    const wc = soldier ? WEAPON_COMBAT[g.soldier.arsenal?.cur] : null; // the weapon in hand, read every frame (a swap shows at once)
    this.ranges.aim = rangeState(this.info, aimId, wc);
    this.ranges.fight = rangeState(this.fightInfo, fightId, wc);
    this.bars.update(soldier, aimId, d, at, fightId, fd, fat, this.ranges);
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

  /** The marked target's white corner brackets. */
  updateMarks(d, at) {
    const box = d && at && !d.me ? this.screenBox(d, at) : null;
    this.brackets.hidden = !box;
    if (box) {
      this.brackets.style.cssText = `width:${Math.round(box.w)}px;height:${Math.round(box.h)}px;transform:translate(${Math.round(box.x - box.w / 2)}px,${Math.round(box.y - box.h / 2)}px);--c:${CONTROLS.aimBracket}`;
    }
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
    if (d && !at && g.isHiddenId(d.id)) { this.frameOutOfSight(d); return; } // fog of war: the marked enemy left vision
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
    this.fName.textContent = d.name; this.showProfession(d.prof);
    this.fSub.textContent = d.sub;
    const frac = d.hp === null ? 1 : Math.min(1, d.hp / Math.max(1, d.max));
    this.fFill.style.width = `${frac * 100}%`;
    this.fFill.style.background = color;
    this.fHp.textContent = d.hp === null ? '' : `${d.hp} / ${d.max}`;
    this.fDist.textContent = d.me ? 'you' : `${Math.round(dist)} m`;
    let state = 'in range', cls = 'ok';
    if (d.me) { state = 'self'; cls = 'ok'; } else if (!los) { state = 'no line of sight'; cls = 'bad'; } else if (!d.hostile && wc && !wc.heal && d.kind !== 'structure') { state = 'friendly'; cls = 'ok'; } else if (range && dist > range) { state = 'out of range'; cls = 'warn'; }
    this.fState.textContent = state;
    this.fState.className = `tg-state ${cls}`;
    const cast = g.actionBar?.castOf(d.id);
    this.fCast.hidden = !cast;
    if (cast) { this.fCastFill.style.width = `${cast.frac * 100}%`; this.fCastName.textContent = cast.name; }
  }

  /** The small icon of the target's profession, beside the name. */
  showProfession(id) { if (this.profShown !== id) { this.profShown = id; this.fProf.innerHTML = professionIcon(id); } }

  /** The target frame for a marked enemy that is out of sight: its name, no hp, no range, and "out of sight". */
  frameOutOfSight(d) {
    this.frame.hidden = false;
    this.info = null;
    this.frame.className = 'tg-frame enemy';
    this.fName.textContent = d.name; this.showProfession(d.prof);
    this.fSub.textContent = d.sub;
    this.fFill.style.width = '0%';
    this.fHp.textContent = '';
    this.fDist.textContent = '';
    this.fState.textContent = VISION_UI.text.outOfSight;
    this.fState.className = 'tg-state warn';
    this.fCast.hidden = true;
  }
}
