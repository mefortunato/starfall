// Headless duels: small soldier fights on a fixed arena, to measure combat pacing (time to kill) and whether skill
// beats numbers (work package B.3, docs/DESIGN.md §16.7). It is a measuring stick, not game AI: the "naive" soldiers
// are the real bots (shared/game/bots.js: advance, stand to shoot, strafe, use actions by their rules); the "optimal"
// soldier is a small script in this file that only uses legal game actions: it picks spots where at most one foe can
// see it (pillars break line of sight, so it fights one at a time), takes cover, moves only while it is not firing
// (moving targets are harder to hit; ranged weapons must settle), focuses the weakest foe and times its profession and
// weapon actions (heals when hurt, burst on a low target).
//
//   node tools/duel.mjs [--runs 40] [--seed 1] [--quick] [--only ttk|2v1|1v2]
//
// Exports runDuel / scenarios for tests/duel-balance.test.js.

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

// No aliens, loot, escalation or outposts: just soldiers, their actions and professions.
const DUEL_SYSTEMS = [inventory, abilities, weaponMods, actions, professions, melee, pets, services];
const DT = 0.05;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const hpShare = (q) => q.hp / q.maxHp;

/** Arena layout (m): the sides start `gap` apart along x; two pillars stand between them near side 0. */
export const ARENA = {
  gap: 42,
  spread: 4,                   // m between soldiers of one side
  pillars: [{ dx: 9, dz: -6, hx: 1.4, hz: 1.4, h: 4.5 }, { dx: 9, dz: 6, hx: 1.4, hz: 1.4, h: 4.5 }],
  limit: 150,                  // s: a duel still going after this is a draw
  naiveSkill: 0.5,             // the bots' skill (the sim's default)
};

/** A Match with frozen commanders and an open, flat arena; returns { m, x0, z0 }. */
function makeArena(seed, perSide) {
  const m = new Match({ seed, soldiers: perSide, systems: DUEL_SYSTEMS, settings: { outposts: false } });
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
      for (const P of ARENA.pillars) {
        const px = x + P.dx, pz = z + P.dz, g = m.terrain.heightAt(px, pz);
        const c = m.colliders.add({ kind: 'box', x: px, z: pz, yaw: 0, hx: P.hx, hz: P.hz, y0: g - 2, top: g + P.h, owner: 'duel-pillar' });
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
  m.refreshStats(q);
  const stats = m.statsOf(q);
  q.hp = q.maxHp = getRace(q.race).hp + stats.maxHp;
  const primary = spec.weapon && spec.weapon !== 'pistol' ? spec.weapon : null;
  q.arsenal = makeArsenal({ primary, ...(spec.extra ?? {}) }, stats);
  q.arsenal.cur = spec.weapon ?? 'pistol';
  q.lastUpdate = m.time;
}

// ---------------------------------------------------------------- the scripted "optimal" soldier

/** Which actions the script uses, by profession / weapon, and when (see Pilot.act). */
const OPT = {
  think: 0.15,           // s between decisions
  ring: [2.5, 5, 8],     // m: candidate spots around it
  dirs: 12,
  moveGain: 1.5,         // a spot must score this much better than the current one to walk there
  extraSeen: 10,         // score per foe beyond the first that can see a spot
  noTarget: 6,           // score when the focus target cannot be attacked from a spot
  perMetre: 0.35,
  cover: 1.2,            // bonus for a spot in partial cover from the target
  hideHp: 0.45,          // under this hp with a heal ready: find a spot no foe sees, then heal
  dodgeAfterShot: 0.12,  // s: sidestep during reloads (moving raises DEF) unless the weapon is about to fire
};

class Pilot {
  constructor(m, p) {
    this.m = m; this.p = p;
    this.wish = { x: 0, z: 0 }; this.sprint = false; this.jump = false;
    this.style = 'rifleman'; this.huntT = 0; this.target = null; this.used = {};
    this.t = 0; this.goal = null; this.side = 1; this.sideT = 0;
    m.combat.setOptions(p, { persist: true, auto: false });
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

  pickTarget(foes) {
    // Focus fire: the weakest foe it can reach; keep the current one unless another is much weaker.
    const cur = this.m.combat.resolve(this.m.combat.targetOf(this.p) ?? '')?.obj;
    let best = null, bs = Infinity;
    for (const f of foes) {
      const s = f.hp + flat(f.pos, this.p.pos) * 0.6 - (f === cur ? 25 : 0);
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
    if (this.t <= 0 && !casting) {
      this.t = OPT.think;
      const target = this.pickTarget(foes);
      if (c.targetOf(p) !== `p${target.id}`) c.setTarget(p, `p${target.id}`);
      c.setAttack(p, true);
      const hide = hpShare(p) < OPT.hideHp && this.healReady();
      // Candidate spots: here and rings around it (reachable in a straight line, not inside a pillar).
      const here = { x: p.pos.x, y: p.pos.y, z: p.pos.z };
      let best = here, bs = this.score(here, foes, target, hide) - OPT.moveGain;
      for (const r of OPT.ring) {
        for (let k = 0; k < OPT.dirs; k++) {
          const a = (k / OPT.dirs) * Math.PI * 2;
          const x = p.pos.x + Math.cos(a) * r, z = p.pos.z + Math.sin(a) * r, y = m.terrain.heightAt(x, z);
          if (m.colliders.pointBlocked(x, y + 1, z)) continue;
          if (!m.los([p.pos.x, p.pos.y + 1, p.pos.z], [x, y + 1, z])) continue;
          const at = { x, y, z };
          const s = this.score(at, foes, target, hide);
          if (s < bs) { bs = s; best = at; }
        }
      }
      this.goal = best === here ? null : best;
      this.act(target, foes);
    }
    // Walk to the chosen spot; otherwise stand still to shoot (a ranged weapon must settle), or sidestep while the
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
    } else if (a.reloading && a.reloadUntil - m.time > 0.5 && foes.some((f) => this.seenBy(f, p.pos))) {
      this.sideT -= dt;
      if (this.sideT <= 0) { this.sideT = 0.5; this.side = -this.side; }
      const f = target ?? foes[0], d = flat(f.pos, p.pos) || 1;
      wx = -(f.pos.z - p.pos.z) / d * this.side; wz = (f.pos.x - p.pos.x) / d * this.side;
    }
    const l = Math.hypot(wx, wz);
    this.wish.x = l > 1 ? wx / l : wx; this.wish.z = l > 1 ? wz / l : wz;
    if (target) p.yaw = Math.atan2(-(target.pos.x - p.pos.x), -(target.pos.z - p.pos.z));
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
    if (hp < 0.4 && this.ready('prof.aegis.secondwind') && this.use('prof.aegis.secondwind')) return;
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
  m.dirty.clear();
  const deaths = new Map(live.flat().map((q) => [q, q.deaths]));
  const up = (q) => q.alive && q.deaths === deaths.get(q); // a soldier that died is out (bots would respawn at home)
  let first = null;
  const start = m.time;
  const dmg0 = () => live.flat().reduce((s, q) => s + q.damage, 0);
  const base = dmg0();
  while (m.time - start < limit) {
    m.tick(DT);
    if (first === null && dmg0() > base) first = m.time;
    const alive = live.map((side) => side.filter(up).length);
    if (!alive[0] || !alive[1]) {
      const winner = alive[0] ? 0 : alive[1] ? 1 : null;
      return { winner, time: m.time - start, fight: m.time - (first ?? start), hp: live.map((side) => side.reduce((s, q) => s + (up(q) ? hpShare(q) : 0), 0)) };
    }
  }
  return { winner: null, time: limit, fight: m.time - (first ?? start), hp: live.map((side) => side.reduce((s, q) => s + (up(q) ? hpShare(q) : 0), 0)) };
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
  const seeds = Array.from({ length: runs }, (_, i) => seed0 + i);
  const t0 = performance.now();
  if (!only || only === 'ttk') {
    console.log(`1v1 between equals (naive bots, ${runs} seeds): fight time = first damage to the kill, s`);
    console.log('  kit                    side0 side1 draw   mean  med   p10   p90');
    for (const [name, [a, b]] of Object.entries(TTK_CASES)) {
      const S = summarize(seeds.map((s) => runDuel(s, [[a], [b]])));
      console.log(`  ${name.padEnd(22)} ${pct(S.wins[0], S.n)}  ${pct(S.wins[1], S.n)} ${pct(S.draws, S.n)} ${s1(S.mean)} ${s1(S.med)} ${s1(S.p10)} ${s1(S.p90)}`);
    }
  }
  if (!only || only === '2v1') {
    console.log(`\n2v1, all naive (${runs} seeds): share the pair wins`);
    for (const [name, kit] of Object.entries(ONE_V_TWO)) {
      const S = summarize(seeds.map((s) => scenario('2v1', kit, s)));
      console.log(`  ${name.padEnd(22)} pair ${pct(S.wins[1], S.n)}  lone ${pct(S.wins[0], S.n)}  draw ${pct(S.draws, S.n)}  fight ${s1(S.mean)} s`);
    }
  }
  if (!only || only === '1v2') {
    console.log(`\n1v2, the lone soldier scripted 'optimal', the pair naive, same kit (${runs} seeds)`);
    for (const [name, kit] of Object.entries(ONE_V_TWO)) {
      const S = summarize(seeds.map((s) => scenario('1v2', kit, s)));
      console.log(`  ${name.padEnd(22)} optimal ${pct(S.wins[0], S.n)}  pair ${pct(S.wins[1], S.n)}  draw ${pct(S.draws, S.n)}  fight ${s1(S.mean)} s`);
    }
  }
  if (only === '1v1opt') {
    console.log(`\n1v1, scripted 'optimal' vs naive, same kit (${runs} seeds)`);
    for (const [name, kit] of Object.entries(ONE_V_TWO)) {
      const S = summarize(seeds.map((s) => scenario('1v1opt', kit, s)));
      console.log(`  ${name.padEnd(22)} optimal ${pct(S.wins[0], S.n)}  naive ${pct(S.wins[1], S.n)}  draw ${pct(S.draws, S.n)}  fight ${s1(S.mean)} s`);
    }
  }
  console.log(`\n(${Math.round(performance.now() - t0)} ms)`);
}
