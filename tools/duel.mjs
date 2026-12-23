// Headless duels: small soldier fights on a fixed arena, to measure combat pacing (time to kill) and whether skill
// beats numbers (work package B.3, docs/DESIGN.md §16.7). It is a measuring stick, not game AI: the "naive" soldiers
// are the real bots (shared/game/bots.js: advance, stand to shoot, strafe, use actions by their rules); the "optimal"
// soldier is a small script in this file that only uses legal game actions: it picks spots where at most one foe can
// see it (pillars break line of sight, so it fights one at a time), takes cover, moves only while it is not firing
// (moving targets are harder to hit), focuses the weakest foe and times its profession and
// weapon actions (heals when hurt, burst on a low target).
//
//   node tools/duel.mjs [--runs 40] [--seed 1] [--quick] [--only ttk|2v1|1v2|1v1opt] [--kits pistol,carbine]  (kits: name filters)
//
// Exports runDuel / scenarios for tests/duel-balance.test.js.

import { tierOfWeapon } from '../shared/game/units-data.js';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { WEAPON_COMBAT } from '../shared/game/combat-data.js';
import { makeArsenal } from '../shared/game/arsenal.js';
import { isMelee } from '../shared/game/melee-data.js';
import { getRace } from '../shared/races.js';
import inventory from '../shared/game/systems/inventory.js';
import abilities from '../shared/game/systems/abilities.js';
import weaponMods from '../shared/game/systems/weapon-mods.js';
import actions from '../shared/game/systems/actions.js';
import professions from '../shared/game/systems/professions.js';
import melee from '../shared/game/systems/melee.js';
import pets from '../shared/game/systems/pets.js';
import services from '../shared/game/systems/services.js';
import stamina from '../shared/game/systems/stamina.js';
import aim from '../shared/game/systems/aim.js';
import { aimTick } from '../shared/game/bot-aim.js';

// No aliens, loot, escalation or outposts: just soldiers, their actions and professions.
// A probe counts attack rolls (tries, hits) by attacker and by victim, for the report.
const probe = (m) => {
  m.rolls = new Map();
  const row = (k) => { let r = m.rolls.get(k); if (!r) m.rolls.set(k, r = { out: [0, 0], in: [0, 0] }); return r; };
  return { id: 'duel-probe', onKill(v) { v.respawnAt = 1e9; }, onHeal(h, q, n) { if (h && q !== h) h.duelHeal = (h.duelHeal ?? 0) + n; else if (h) h.duelSelfHeal = (h.duelSelfHeal ?? 0) + n; }, onAttack(a, id, res, info) { if (info?.heal || !a.arsenal) return; row(a.id).out[0]++; row(id).in[0]++; if (res.r > 0) { row(a.id).out[1]++; row(id).in[1]++; } } };
};
const DUEL_SYSTEMS = [aim, inventory, abilities, weaponMods, actions, professions, melee, pets, services, stamina, probe];
const DT = 0.05;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const hpShare = (q) => q.hp / q.maxHp;

/**
 * Arena layout (m): the sides start `gap` apart along x. Each side has the same features in front of it (mirrored):
 * two tall pillars (they break line of sight) and a knee-high barricade (partial cover: COMBAT.coverDef). dx is
 * towards the other side.
 */
export const ARENA = {
  gap: 42,
  spread: 4,                   // m between soldiers of one side
  features: process.env.DUEL_FEATURES ? JSON.parse(process.env.DUEL_FEATURES) : [
    { dx: 9, dz: -6, hx: 1.4, hz: 1.4, h: 4.5 }, { dx: 9, dz: 6, hx: 1.4, hz: 1.4, h: 4.5 }, // pillars
    { dx: 2.5, dz: 0, hx: 0.4, hz: 3, h: 0.9 },                                               // barricade
  ],
  limit: 150,                  // s: a duel still going after this is a draw
  naiveSkill: 0.5,             // the bots' skill (the sim's default)
};

/** A Match with frozen commanders and an open, flat arena; returns { m, x0, z0 }. */
function makeArena(seed, perSide) {
  const m = new Match({ seed, soldiers: perSide, systems: DUEL_SYSTEMS, settings: { outposts: false, lanes: false } }); // open ground: the scenario places the fighters by coordinates
  for (const t of m.teams) { t.ai.update = () => {}; t.order = null; }
  for (let i = 0; i < (MATCH.firstSpawnTime + 2.5) / DT; i++) m.tick(DT);
  const far = (x, z) => Math.hypot(x, z) < m.map.radius - 80 && m.map.bases.every((b) => Math.hypot(b.x - x, b.z - z) > 140);
  const level = (x0, z0) => {
    const h = m.terrain.heightAt(x0, z0);
    for (let dx = -12; dx <= 52; dx += 4) for (let dz = -8; dz <= 8; dz += 8) if (Math.abs(m.terrain.heightAt(x0 + dx, z0 + dz) - h) > 2) return false;
    return true;
  };
  const eye = (x, z) => [x, m.terrain.heightAt(x, z) + 1.7, z];
  const open = (x0, z0) => [[ARENA.gap, 0], [ARENA.gap, 8], [ARENA.gap, -8], [20, 10], [20, -10], [-10, 0]]
    .every(([dx, dz]) => m.los(eye(x0, z0), eye(x0 + dx, z0 + dz)));
  // Start the search at a seeded place so different seeds use different ground.
  const start = (seed * 7919) % 17;
  const spots = [];
  for (let z = -400; z <= 400; z += 20) for (let x = -400; x <= 400; x += 20) spots.push([x, z]);
  for (let k = 0; k < spots.length; k++) {
    const [x, z] = spots[(k * 17 + start) % spots.length];
    if (far(x, z) && level(x, z) && open(x, z)) {
      for (const [side, P] of ARENA.features.flatMap((f) => [[0, f], [1, f]])) {
        const px = side ? x + ARENA.gap - P.dx : x + P.dx, pz = z + P.dz, g = m.terrain.heightAt(px, pz);
        const c = m.colliders.add({ kind: 'box', x: px, z: pz, yaw: 0, hx: P.hx, hz: P.hz, y0: g - 2, top: g + P.h, owner: 'duel-arena' });
        (m.duelCover ??= []).push({ x: px, z: pz, r: Math.max(P.hx, P.hz) });
        m.nav.setBlockers([c], 0.7);
      }
      return { m, x0: x, z0: z };
    }
  }
  throw new Error(`no arena spot for seed ${seed}`);
}

/** Puts soldier q on the arena with spec { race, weapon, prof, extra } and full health. */
function deploy(m, q, spec, x, z, yaw) {
  q.race = spec.race ?? 'terran';
  q.prof = spec.prof ?? 'ravager';
  q.alive = true;
  q.spawnedAt = -99;
  q.respawnAt = 1e9;
  q.pos = { x, y: m.terrain.heightAt(x, z) + 0.2, z };
  q.vel = { x: 0, y: 0, z: 0 };
  q.yaw = yaw;
  // A melee weapon is a unit's own: field that unit (systems/units.js). A gun kit leaves the blade out, to measure the gun: in a
  // match both carry one, close in and finish with blades, which takes about 25 to 48 s here (2026-12-23).
  const unit = tierOfWeapon(spec.weapon);
  q.unit = unit || 1;
  m.refreshStats(q);
  const stats = m.statsOf(q);
  q.hp = q.maxHp = getRace(q.race).hp + stats.maxHp;
  const primary = spec.weapon && spec.weapon !== 'pistol' && !tierOfWeapon(spec.weapon) ? spec.weapon : null;
  q.arsenal = makeArsenal({ unit, primary, ...(spec.extra ?? {}) }, stats);
  q.arsenal.cur = spec.weapon ?? 'pistol';
  q.lastUpdate = m.time;
}

// ---------------------------------------------------------------- the scripted "optimal" soldier

/** Which actions the script uses, by profession / weapon, and when (see Pilot.act). */
const OPT = {
  think: 0.15,           // s between decisions
  ring: [1.5, 3, 5, 8],  // m: candidate spots around it ...
  dirs: 16,
  edge: [1.2, 2.5],      // ... and around each arena feature (m beyond its half-size: peeking past an edge)
  edgeDirs: 24,
  edgeReach: 14,         // m: features this close are considered
  moveGain: 1.5,         // a spot must score this much better than the current one to walk there
  extraSeen: 10,         // score per foe beyond the first that can see a spot
  noTarget: 6,           // score when the focus target cannot be attacked from a spot
  perMetre: 0.35,
  cover: 3,              // bonus for a spot in partial cover from the target
  chase: 1.5,            // s without any foe to attack or be seen by: walk towards the target
  hideHp: 0.45,          // under this hp with a heal ready: find a spot no foe sees, then heal
  dodgeAfterShot: 0.12,  // s: sidestep during reloads (moving raises DEF) unless the weapon is about to fire
};

class Pilot {
  constructor(m, p) {
    this.m = m; this.p = p;
    this.wish = { x: 0, z: 0 }; this.sprint = false; this.jump = false;
    this.style = 'rifleman'; this.huntT = 0; this.target = null; this.used = {};
    this.t = 0; this.goal = null; this.seen = [0, 0, 0]; this.covered = 0; this.side = 1; this.sideT = 0;
    this.skill = 1;
  }
  armed() { return true; }
  onSpawn() {}
  onHurt() {}
  pickSpawn() { return null; }
  chooseLoadout() { return { primary: null, mender: false, grenades: false }; }

  foes() { return [...this.m.players.values()].filter((q) => q.alive && q.team !== this.p.team && q.role === 'soldier'); }
  eye(q, at = q.pos) { return [at.x, at.y + getRace(q.race).height * 0.9, at.z]; }
  chest(q, at = q.pos) { return [at.x, at.y + getRace(q.race).height * 0.6, at.z]; }

  /** Can foe f attack the pilot standing at `at`? (in its weapon's range and line of sight) */
  seenBy(f, at) {
    const r = (WEAPON_COMBAT[f.arsenal?.cur]?.range ?? 60) + 2;
    if (flat(f.pos, at) > r) return false;
    return this.m.los(this.eye(f), this.chest(this.p, at));
  }

  /** How good a spot is (lower is better): foes that can see it, whether the target can be attacked, distance. */
  score(at, foes, target, hide) {
    const p = this.p, range = WEAPON_COMBAT[p.arsenal.cur]?.range ?? 60;
    let seen = 0;
    for (const f of foes) if (this.seenBy(f, at)) seen++;
    if (hide) return seen * OPT.extraSeen + flat(at, p.pos) * OPT.perMetre;
    let s = Math.max(0, seen - 1) * OPT.extraSeen + flat(at, p.pos) * OPT.perMetre;
    if (target) {
      const d = flat(at, target.pos);
      const ok = d - 0.5 < range * 0.95 && this.m.los(this.eye(p, at), this.chest(target));
      if (!ok) s += OPT.noTarget;
      else if (!this.m.los(this.eye(target), [at.x, at.y + 0.2, at.z])) s -= OPT.cover;
      if (isMelee(p.arsenal.cur)) s += Math.max(0, d - 2) * 0.5;
    }
    return s;
  }

  /** Can it walk straight from here to (x, z)? (nothing in the way at knee and chest height, body width included) */
  walkable(x, y, z) {
    const m = this.m, p = this.p, d = Math.hypot(x - p.pos.x, z - p.pos.z) || 1;
    const sx = -(z - p.pos.z) / d * 0.5, sz = (x - p.pos.x) / d * 0.5;
    if (m.colliders.pointBlocked(x, y + 0.4, z) || m.colliders.pointBlocked(x, y + 1.2, z)) return false;
    for (const h of [0.4, 1.2]) for (const o of [-1, 1]) {
      if (!m.los([p.pos.x + sx * o, p.pos.y + h, p.pos.z + sz * o], [x + sx * o, y + h, z + sz * o])) return false;
    }
    return true;
  }

  pickTarget(foes) {
    // Focus fire: the weakest foe it can reach; keep the current one unless another is much weaker.
    const cur = this.m.combat.resolve(this.m.combat.targetOf(this.p) ?? '')?.obj;
    let best = null, bs = Infinity;
    for (const f of foes) {
      const s = f.hp + flat(f.pos, this.p.pos) * 0.6 - (f === cur ? 25 : 0) + (this.m.combat.canAttack(this.p, `p${f.id}`) ? 80 : 0);
      if (s < bs) { bs = s; best = f; }
    }
    return best;
  }

  update(dt) {
    const m = this.m, p = this.p, c = m.combat, A = m.actions;
    this.jump = false; this.sprint = false;
    const foes = this.foes();
    if (!foes.length) { this.wish.x = this.wish.z = 0; return; }
    const casting = A.casting(p);
    this.t -= dt;
    const nSeen = foes.filter((f) => m.combat.targetOf(f) && !m.combat.canAttack(f, `p${p.id}`)).length;
    this.seen[Math.min(2, nSeen)] += dt;
    if (nSeen && foes.some((f) => m.combat.targetOf(f) && !m.los(this.eye(f), [p.pos.x, p.pos.y + 0.2, p.pos.z]))) this.covered += dt;
    if (this.t <= 0 && !casting) {
      this.t = OPT.think;
      const target = this.pickTarget(foes);
      if (c.targetOf(p) !== `p${target.id}`) c.setTarget(p, `p${target.id}`);
      const hide = hpShare(p) < OPT.hideHp && this.healReady();
      // Candidate spots: here and rings around it (reachable in a straight line, not inside a pillar).
      const here = { x: p.pos.x, y: p.pos.y, z: p.pos.z };
      let best = here, bs = this.score(here, foes, target, hide) - OPT.moveGain;
      const cands = [];
      for (const r of OPT.ring) for (let k = 0; k < OPT.dirs; k++) cands.push([p.pos.x + Math.cos(k / OPT.dirs * Math.PI * 2) * r, p.pos.z + Math.sin(k / OPT.dirs * Math.PI * 2) * r]);
      for (const f of m.duelCover ?? []) {
        if (flat(f, p.pos) > OPT.edgeReach) continue;
        for (const r of OPT.edge) for (let k = 0; k < OPT.edgeDirs; k++) cands.push([f.x + Math.cos(k / OPT.edgeDirs * Math.PI * 2) * (f.r + r), f.z + Math.sin(k / OPT.edgeDirs * Math.PI * 2) * (f.r + r)]);
      }
      {
        for (const [x, z] of cands) {
          const y = m.terrain.heightAt(x, z);
          if (!this.walkable(x, y, z)) continue;
          const at = { x, y, z };
          const s = this.score(at, foes, target, hide);
          if (s < bs) { bs = s; best = at; }
        }
      }
      this.goal = best === here || this.unstick > 0 ? null : best;
      if (this.goal !== this.lastGoal) this.goalD = undefined;
      this.lastGoal = this.goal;
      // Nobody in reach for a while (the foe lost track and wandered off): go after it.
      const idle = c.canAttack(p, `p${target.id}`) && !foes.some((f) => this.seenBy(f, p.pos));
      this.idle = idle ? (this.idle ?? 0) + OPT.think : 0;
      if (this.idle > OPT.chase && !hide && !(this.unstick > 0)) {
        const d = flat(target.pos, p.pos) || 1;
        this.goal = { x: p.pos.x + (target.pos.x - p.pos.x) / d * 6, y: p.pos.y, z: p.pos.z + (target.pos.z - p.pos.z) / d * 6 };
      }
      this.act(target, foes);
    }
    // Walk to the chosen spot; otherwise stand still to shoot, or sidestep while the
    // weapon cannot fire anyway (reloading): moving targets are harder to hit. Melee circles its target.
    let wx = 0, wz = 0;
    const a = p.arsenal, held = a.cur, target = c.resolve(c.targetOf(p) ?? '')?.obj;
    if (casting) { /* stand still */ } else if (isMelee(held) && target) {
      const d = flat(target.pos, p.pos), dx = (target.pos.x - p.pos.x) / (d || 1), dz = (target.pos.z - p.pos.z) / (d || 1);
      const fwd = d > 2.2 ? 1 : d < 1.2 ? -0.5 : 0;
      this.sideT -= dt;
      if (this.sideT <= 0) { this.sideT = 1.2; this.side = -this.side; }
      wx = dx * fwd - dz * this.side * 0.8; wz = dz * fwd + dx * this.side * 0.8;
    } else if (this.goal && flat(this.goal, p.pos) > 0.6) {
      const d = flat(this.goal, p.pos);
      wx = (this.goal.x - p.pos.x) / d; wz = (this.goal.z - p.pos.z) / d;
      // Not getting closer (caught on something): give the spot up.
      if (this.goalD !== undefined && d > this.goalD - 0.02) { if ((this.stuck = (this.stuck ?? 0) + dt) > 0.4) { this.goal = null; this.stuck = 0; this.unstick = 0.7; } } else this.stuck = 0;
      this.goalD = d;
    } else if (this.unstick > 0) {
      // Caught on a pillar or barricade: sidestep and hop for a moment.
      this.unstick -= dt; this.jump = true;
      const f = target ?? foes[0], d = flat(f.pos, p.pos) || 1;
      wx = -(f.pos.z - p.pos.z) / d * this.side; wz = (f.pos.x - p.pos.x) / d * this.side;
    } else if (a.reloading && a.reloadUntil - m.time > 0.5 && foes.some((f) => this.seenBy(f, p.pos))) {
      this.sideT -= dt;
      if (this.sideT <= 0) { this.sideT = 0.5; this.side = -this.side; }
      const f = target ?? foes[0], d = flat(f.pos, p.pos) || 1;
      wx = -(f.pos.z - p.pos.z) / d * this.side; wz = (f.pos.x - p.pos.x) / d * this.side;
    }
    const l = Math.hypot(wx, wz);
    this.wish.x = l > 1 ? wx / l : wx; this.wish.z = l > 1 ? wz / l : wz;
    if (target) p.yaw = Math.atan2(-(target.pos.x - p.pos.x), -(target.pos.z - p.pos.z));
    if (!casting) aimTick(this, dt);
  }

  ready(id) {
    const A = this.m.actions, p = this.p;
    if (!A.available(p).includes(id)) return false;
    const rec = A.get(id);
    return A.readyAt(p, id) <= this.m.time && !(rec.gcd && A.gcdUntil(p) > this.m.time);
  }
  use(id, target = null) {
    const err = this.m.actions.use(this.p, id, target);
    if (!err) this.used[id] = (this.used[id] || 0) + 1;
    return !err;
  }
  healReady() {
    return this.ready('prof.lifewright.mend') || this.ready('prof.aegis.secondwind');
  }

  /** Actions at the right time: heals when hurt (out of sight if it can), burst on a low or fresh target, buffs when engaged. */
  act(target, foes) {
    const p = this.p, m = this.m, hp = hpShare(p), tid = `p${target.id}`;
    const engaged = !m.combat.canAttack(p, tid);
    const seen = foes.filter((f) => this.seenBy(f, p.pos)).length;
    const moving = !!this.goal;
    const self = `p${p.id}`;
    // Survival first.
    if (hp < OPT.hideHp && this.ready('prof.aegis.secondwind') && this.use('prof.aegis.secondwind')) return;
    if (seen >= 2 && this.ready('prof.aegis.stance') && this.use('prof.aegis.stance')) return;
    if (hp < 0.6 && !moving && this.ready('prof.lifewright.mend') && this.use('prof.lifewright.mend', self)) return;
    if (hp < 0.85 && this.ready('prof.lifewright.renewal') && !m.professions.has(p, 'renewal') && this.use('prof.lifewright.renewal', self)) return;
    if (!engaged) return;
    const th = hpShare(target);
    // Buffs and debuffs once engaged.
    for (const id of ['prof.ravager.frenzy', 'prof.deadeye.steady', 'prof.herald.chant']) if (this.ready(id) && this.use(id)) return;
    if (this.ready('prof.herald.expose') && this.use('prof.herald.expose', tid)) return;
    // Burst: Rend on a low target (x1.5 more), or at once on a fresh one when it will be ready again in time.
    if (this.ready('prof.ravager.execute') && (th < 0.35 || th > 0.8) && this.use('prof.ravager.execute', tid)) return;
    if (!moving && seen <= 1 && this.ready('prof.deadeye.pinpoint') && this.use('prof.deadeye.pinpoint', tid)) return;
    // Weapon specials.
    for (const id of ['pistol.quickdraw', 'carbine.burst', 'rail.overload', 'scatter.pointblank']) if (this.ready(id) && this.use(id, tid)) return;
    if (seen <= 1 && !moving && this.ready('rail.aimed') && this.use('rail.aimed', tid)) return;
    if (this.ready('melee.dash') && flat(target.pos, p.pos) > 5 && this.use('melee.dash', tid)) return;
    if (this.ready('melee.stagger')) {
      // Stun the other foe if it is close (one at a time), else the target.
      const other = foes.find((f) => f !== target && flat(f.pos, p.pos) < 3.5);
      if (this.use('melee.stagger', other ? `p${other.id}` : tid)) return;
    }
    if (this.ready('carbine.suppress')) {
      const other = foes.find((f) => f !== target && this.seenBy(f, p.pos));
      if (this.use('carbine.suppress', other ? `p${other.id}` : tid)) return;
    }
  }
}

// ---------------------------------------------------------------- a duel

/**
 * Runs one fight. sides: [[spec...], [spec...]]; spec = { race, weapon, prof, brain: 'naive'|'optimal', extra }.
 * Returns { winner (0|1|null on a draw), time (s from the start), fight (s from the first damage to the end), hp: [left share per side] }.
 */
export function runDuel(seed, sides, { limit = ARENA.limit } = {}) {
  const perSide = Math.max(sides[0].length, sides[1].length);
  const { m, x0, z0 } = makeArena(seed, perSide);
  const soldiers = [0, 1].map((t) => [...m.players.values()].filter((q) => q.team === t && q.role === 'soldier'));
  const live = [[], []];
  for (const t of [0, 1]) {
    soldiers[t].forEach((q, i) => {
      const spec = sides[t][i];
      if (!spec) { m.removePlayer(q); return; }
      const off = (i - (sides[t].length - 1) / 2) * ARENA.spread;
      deploy(m, q, spec, x0 + (t ? ARENA.gap : 0), z0 + off, t ? Math.PI / 2 : -Math.PI / 2);
      if (spec.brain === 'optimal') q.bot = new Pilot(m, q);
      else {
        Object.assign(q.bot, { skill: spec.skill ?? ARENA.naiveSkill, role: 'attack', hunt: null, guard: null, scavenger: false });
        // Naive = advance, shoot, strafe: no falling back to a stronghold 300 m away (in a match that is a trip to the
        // auto-heal; on the arena it would only turn the duel into a chase).
        q.bot.retreating = () => false;
        q.bot.reset();
      }
      live[t].push(q);
    });
  }
  // Each side's orders point at the other side's start, so a bot that loses sight of its foe comes back to the arena
  // instead of marching on the enemy stronghold.
  for (const t of [0, 1]) m.teams[t].order = { kind: 'attack', x: x0 + (t ? 0 : ARENA.gap), z: z0 };
  m.dirty.clear();
  const deaths = new Map(live.flat().map((q) => [q, q.deaths]));
  const up = (q) => q.alive && q.deaths === deaths.get(q); // a soldier that died is out (bots would respawn at home)
  let first = null;
  const start = m.time;
  const dmg0 = () => live.flat().reduce((s, q) => s + q.damage, 0);
  const base = dmg0();
  const at0 = new Map(live.flat().map((q) => [q, { damage: q.damage, kills: q.kills, heal: q.duelHeal ?? 0, self: q.duelSelfHeal ?? 0 }]));
  // Per soldier (side order as given): { race, prof, damage, kills, heal (on allies), selfHeal, up } during this fight.
  const per = () => live.map((side) => side.map((q) => {
    const z = at0.get(q);
    return { race: q.race, prof: q.prof, damage: q.damage - z.damage, kills: q.kills - z.kills, heal: (q.duelHeal ?? 0) - z.heal, selfHeal: (q.duelSelfHeal ?? 0) - z.self, up: up(q) };
  }));
  while (m.time - start < limit) {
    m.tick(DT);
    if (first === null && dmg0() > base) first = m.time;
    const alive = live.map((side) => side.filter(up).length);
    if (!alive[0] || !alive[1]) {
      const winner = alive[0] ? 0 : alive[1] ? 1 : null;
      const pilot = live.flat().find((q) => q.bot instanceof Pilot)?.bot;
      const pr = pilot && m.rolls.get(pilot.p.id), pin = pilot && m.rolls.get(`p${pilot.p.id}`);
      return { winner, rolls: pilot && { out: pr?.out, in: pin?.in }, seen: pilot?.seen.map((v) => Math.round(v)), cover: pilot && Math.round(pilot.covered), time: m.time - start, fight: m.time - (first ?? start), hp: live.map((side) => side.reduce((s, q) => s + (up(q) ? hpShare(q) : 0), 0)), soldiers: per() };
    }
  }
  return { winner: null, time: limit, fight: m.time - (first ?? start), hp: live.map((side) => side.reduce((s, q) => s + (up(q) ? hpShare(q) : 0), 0)), soldiers: per() };
}

// ---------------------------------------------------------------- scenarios

const naive = (o = {}) => ({ race: 'terran', weapon: 'pistol', prof: 'ravager', brain: 'naive', ...o });
const optimal = (o = {}) => ({ ...naive(o), brain: 'optimal' });

/** 1v1 between equals (two naive bots with the same kit): name → [spec side 0, spec side 1]. */
export const TTK_CASES = {
  'pistol (start)': [naive(), naive()],
  carbine: [naive({ weapon: 'carbine' }), naive({ weapon: 'carbine' })],
  scatter: [naive({ weapon: 'scatter' }), naive({ weapon: 'scatter' })],
  rail: [naive({ weapon: 'rail' }), naive({ weapon: 'rail' })],
  'arc blade': [naive({ weapon: 'arcblade' }), naive({ weapon: 'arcblade' })],
  'race mix (pistol)': [naive({ race: 'graven' }), naive({ race: 'kestrel' })],
  'race mix (carbine)': [naive({ race: 'lumen', weapon: 'carbine' }), naive({ race: 'graven', weapon: 'carbine' })],
};

/** 1v2 kits: the lone soldier and the two have the same kit; only the lone one's play differs. */
export const ONE_V_TWO = {
  'pistol ravager': { weapon: 'pistol', prof: 'ravager' },
  'carbine ravager': { weapon: 'carbine', prof: 'ravager' },
  'pistol lifewright': { weapon: 'pistol', prof: 'lifewright' },
  'carbine aegis': { weapon: 'carbine', prof: 'aegis' },
  'rail deadeye': { weapon: 'rail', prof: 'deadeye' },
  'arc blade ravager': { weapon: 'arcblade', prof: 'ravager' },
};

export function scenario(kind, kit, seed) {
  if (kind === '2v1') return runDuel(seed, [[naive(kit)], [naive(kit), naive(kit)]]);
  if (kind === '1v2') return runDuel(seed, [[optimal(kit)], [naive(kit), naive(kit)]]);
  if (kind === '1v1opt') return runDuel(seed, [[optimal(kit)], [naive(kit)]]);
  throw new Error(kind);
}

export function summarize(results) {
  const n = results.length;
  const wins = [0, 1].map((t) => results.filter((r) => r.winner === t).length);
  const fights = results.filter((r) => r.winner !== null).map((r) => r.fight).sort((a, b) => a - b);
  const mean = fights.length ? fights.reduce((a, b) => a + b, 0) / fights.length : NaN;
  const med = fights.length ? fights[Math.floor(fights.length / 2)] : NaN;
  return { n, wins, draws: n - wins[0] - wins[1], mean, med, p10: fights[Math.floor(fights.length * 0.1)] ?? NaN, p90: fights[Math.floor(fights.length * 0.9)] ?? NaN };
}

// ---------------------------------------------------------------- command line

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
  const runs = Number(opt('runs', args.includes('--quick') ? 12 : 40)), seed0 = Number(opt('seed', 1)), only = opt('only', null);
  const pct = (a, n) => `${Math.round(100 * a / n)}%`.padStart(4);
  const s1 = (v) => (Number.isFinite(v) ? v.toFixed(1) : '-').padStart(5);
  const kits = opt('kits', null)?.split(',');
  const pick = (o) => Object.entries(o).filter(([k]) => !kits || kits.some((x) => k.includes(x)));
  const seeds = Array.from({ length: runs }, (_, i) => seed0 + i);
  const t0 = performance.now();
  if (!only || only === 'ttk') {
    console.log(`1v1 between equals (naive bots, ${runs} seeds): fight time = first damage to the kill, s`);
    console.log('  kit                    side0 side1 draw   mean  med   p10   p90');
    for (const [name, [a, b]] of pick(TTK_CASES)) {
      const S = summarize(seeds.map((s) => runDuel(s, [[a], [b]])));
      console.log(`  ${name.padEnd(22)} ${pct(S.wins[0], S.n)}  ${pct(S.wins[1], S.n)} ${pct(S.draws, S.n)} ${s1(S.mean)} ${s1(S.med)} ${s1(S.p10)} ${s1(S.p90)}`);
    }
  }
  if (!only || only === '2v1') {
    console.log(`\n2v1, all naive (${runs} seeds): share the pair wins`);
    for (const [name, kit] of pick(ONE_V_TWO)) {
      const S = summarize(seeds.map((s) => scenario('2v1', kit, s)));
      console.log(`  ${name.padEnd(22)} pair ${pct(S.wins[1], S.n)}  lone ${pct(S.wins[0], S.n)}  draw ${pct(S.draws, S.n)}  fight ${s1(S.mean)} s`);
    }
  }
  if (!only || only === '1v2') {
    console.log(`\n1v2, the lone soldier scripted 'optimal', the pair naive, same kit (${runs} seeds)`);
    for (const [name, kit] of pick(ONE_V_TWO)) {
      const S = summarize(seeds.map((s) => scenario('1v2', kit, s)));
      console.log(`  ${name.padEnd(22)} optimal ${pct(S.wins[0], S.n)}  pair ${pct(S.wins[1], S.n)}  draw ${pct(S.draws, S.n)}  fight ${s1(S.mean)} s`);
    }
  }
  if (only === '1v1opt') {
    console.log(`\n1v1, scripted 'optimal' vs naive, same kit (${runs} seeds)`);
    for (const [name, kit] of pick(ONE_V_TWO)) {
      const S = summarize(seeds.map((s) => scenario('1v1opt', kit, s)));
      console.log(`  ${name.padEnd(22)} optimal ${pct(S.wins[0], S.n)}  naive ${pct(S.wins[1], S.n)}  draw ${pct(S.draws, S.n)}  fight ${s1(S.mean)} s`);
    }
  }
  console.log(`\n(${Math.round(performance.now() - t0)} ms)`);
}
