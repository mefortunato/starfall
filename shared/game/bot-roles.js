// Profession role AI for soldier bots (work package N.1d, DESIGN §17.1 / §17.4). Replaces N.1a's generic rule table:
// each bot plays the role of its profession (professions-data.js `role`):
//   tank     leads pushes, Provokes when 2+ foes are near or an ally healer is attacked, holds Iron Stance when focused,
//            fights up close and steps between an attacked squishier ally and its attacker;
//   healer   stays behind the group, mends the lowest-hp ally (tanks first), puts Renewal on allies in a fight before
//            the burst lands, resurrects fallen allies when nothing is near, falls back when left alone;
//   support  chants before a fight, Exposes the enemy soldier its team focuses, Fleetfoots to disengage;
//   damage   Ravager opens with Frenzy and Rends low targets (or anything while frenzied); Deadeye keeps beyond 30 m,
//            stands still in range to aim (ranged weapons will not fire on the move, §17.2) and Pinpoints when safe;
//   pet      summons its pet when it has none (match.pets.readyAt allows), assist / guard (defending a point) /
//            follow (retreating or going home) by situation; a Beastcaller fights next to its beast.
// Any bot also makes short trips to its stronghold's services (N.4): hurt (or with looted gear to put on), nothing
// near, it walks home, re-equips (match.services.requestSwap: the best affordable loadout its tech allows) and stays
// in the auto-heal zone, then returns to the front.
//
// Everything is decided on the bot's own think cadence (bots.js update → thinkRole, act → actRole, thinkHunt →
// thinkTrip); the per-tick movement code only reads the numbers stored in bot.rm and bot.trip. Pure decision
// functions (decideTank, decideHealer, ...) take a plain view object (roleView) so tests can drive them directly.
// Deterministic: no randomness here at all. Numbers: bots-roles-data.js.

import { PROFESSIONS, pickBotProfession } from './professions-data.js';
import { STRUCTURES, weaponUnlocked } from './data.js';
import { WEAPON_COMBAT } from './combat-data.js';
import { lockerVisit, lockerWork } from './bot-locker.js';
import { swapCost, loadoutOfItems, SERVICES } from './services-data.js';
import { STYLE_COMBAT } from './bots-data.js';
import { errandGoal } from './bot-errands.js';
import { TOP_TIER, unitUnlocked } from './units-data.js';
import { isMelee } from './melee-data.js';
import { equipPlan } from './bot-gear.js';
import { combatException } from './recall.js';
import { ROLE_AI as R, BOT_SERVICES as SV, BOT_COMPOSITION as BC, BOT_RECALL, BOT_RACE } from './bots-roles-data.js';
import { RACE_IDS } from '../races.js';
import { JOG_SPEED } from '../constants.js';
import { gatherGoal } from './bot-gather.js';
import { buildGoal } from './bot-build.js';

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const hpShare = (o) => (o && o.maxHp > 0 ? o.hp / o.maxHp : 1);
const VIEW = 60; // m: allies and enemies a role decision looks at

/** The role of a soldier's profession ('tank' | 'healer' | 'support' | 'damage' | 'pet'), or null. */
export const roleOf = (p) => PROFESSIONS[p?.prof]?.role ?? null;

/** Per-bot counters tools/sim.mjs reports. */
export const newRoleStats = () => ({ visits: 0, swaps: 0, refits: 0, petCommands: 0, trips: 0 });

// ================================================================ composition

/**
 * The profession a new bot takes (match.js addBot): a healer when the team has fewer than one per
 * BOT_COMPOSITION.healerEvery bots, a tank when fewer than one per tankEvery, a pet profession for a few bots when the pets system is loaded, else by style
 * (pickBotProfession). counts = { professionId: n } of the team's other bots. Deterministic.
 */
export function pickRoleProfession(style, counts, id, { pets = false } = {}) {
  const n = Object.values(counts).reduce((a, b) => a + b, 0) + 1;
  if ((counts.lifewright ?? 0) < Math.floor(n / BC.healerEvery)) return 'lifewright';
  if ((counts.aegis ?? 0) < Math.floor(n / BC.tankEvery)) return 'aegis';
  const petProf = BC.petStyles[style];
  const petCount = Object.entries(counts).reduce((s, [k, v]) => s + (PROFESSIONS[k]?.pet ? v : 0), 0);
  if (pets && petProf && n >= BC.petAfter && petCount < BC.pets) return petProf;
  const prof = pickBotProfession(style, counts, id);
  return prof === 'deadeye' && (counts.deadeye ?? 0) >= Math.max(1, Math.floor(n / BC.gunEvery)) ? BC.noGun[id % BC.noGun.length] : prof;      // few guns: a line of blades needs them, a line of guns loses
}

/**
 * The race a new bot takes for its profession (match.js addBot, N.8c): roll in [0, 1) from the match's seeded generator.
 * A natural fit (BOT_RACE.core share), else a specialist race, else Terran, else any race. Deterministic for a roll.
 */
export function pickBotRace(prof, roll, T = BOT_RACE) {
  const by = T.byProf[prof] ?? { core: [], niche: [] };
  const r = Math.min(Math.max(roll, 0), 0.999999);
  const pick = (list, from, width) => list[Math.min(list.length - 1, Math.floor(((r - from) / width) * list.length))];
  const core = by.core.length ? T.core : 0;
  const niche = by.niche.length ? T.niche + (by.core.length ? 0 : T.core) : 0;
  if (r < core) return pick(by.core, 0, core);
  if (r < core + niche) return pick(by.niche, core, niche);
  const terran = core + niche + T.terran;
  if (r < terran) return 'terran';
  return terran < 1 ? pick(RACE_IDS, terran, 1 - terran) : 'terran';
}

// ================================================================ the view a decision looks at

/**
 * Everything the decision functions read, from a bot (bots.js Bot) and act()'s situation S:
 * { now, prof, role, hp, threats, self, foe { id, kind, obj, pos, d, h } | null, struct { id, d } | null,
 *   allies [{ q, id, self, role, h, d, attackers }] (itself included), enemies [{ id, obj, pos, d, onMe }],
 *   dead [{ q, d, wait }], focus { id, obj, n, d } | null, pet { mode } | null, petReady, retreating, defending,
 *   hold { x, z, d } | null, trip, still, ready(id), has(q, effectId) }.
 */
export function roleView(bot, S) {
  const m = bot.m, p = bot.p, A = m.actions, now = m.time, c = m.combat;
  const have = new Set(A?.available(p) ?? []);
  const ready = (id) => {
    const rec = A?.get(id);
    return !!rec && have.has(id) && A.readyAt(p, id) <= now && !(rec.gcd && A.gcdUntil(p) > now);
  };
  const enemies = [];
  for (const e of bot.enemiesNear(p.pos.x, p.pos.z, VIEW)) enemies.push({ ...e, d: flat(e.pos, p.pos), onMe: bot.attacks(e.obj, p) });
  const allies = [];
  for (const q of bot.alliesNear(VIEW, true)) {
    let attackers = 0;
    for (const e of enemies) if (flat(e.pos, q.pos) < VIEW && bot.attacks(e.obj, q)) attackers++;
    allies.push({ q, id: `p${q.id}`, self: q === p, role: roleOf(q), h: hpShare(q), d: flat(q.pos, p.pos), attackers });
  }
  // The enemy soldier most of the team is shooting at.
  let focus = null;
  for (const e of enemies) {
    if (e.obj.role !== 'soldier') continue;
    let n = 0;
    for (const a of allies) if (c.engagedOf(a.q) === e.id) n++;
    if (n && (!focus || n > focus.n || (n === focus.n && e.d < focus.d))) focus = { id: e.id, obj: e.obj, n, d: e.d };
  }
  const dead = [];
  for (const q of m.players.values()) {
    if (q.alive || q.team !== p.team || q.role !== 'soldier' || q === p || !q.pos) continue;
    dead.push({ q, d: flat(q.pos, p.pos), wait: (q.respawnAt ?? 0) - now });
  }
  const foe = S.foe ? { id: bot.tid, kind: S.foe.kind, obj: S.foe.obj, pos: S.foe.pos, d: S.fd, h: hpShare(S.foe.obj) } : null;
  const struct = S.struct ? { id: bot.tid, d: flat(S.struct, p.pos) - STRUCTURES[S.struct.type].radius } : null;
  const pet = m.pets?.of(p) ?? null;
  return {
    now, prof: p.prof, role: roleOf(p), hp: S.hp, threats: bot.threats, self: p, foe, struct, allies, enemies, dead, focus,
    pet: pet && pet.alive !== false ? { mode: pet.mode } : null,
    petReady: !!m.pets && m.extras?.rank(p) !== 0 && m.pets.readyAt(p) <= now,
    retreating: bot.retreating() || !!bot.rm?.retreat,
    defending: bot.defending() || !!bot.guard,
    hold: S.holding && S.g ? { x: S.g.x, z: S.g.z, d: S.gd } : null,
    trip: !!bot.trip,
    still: Math.hypot(p.vel?.x ?? 0, p.vel?.z ?? 0) < 1,
    ready,
    has: (q, id) => !!m.professions?.has(q, id),
  };
}

// ================================================================ decisions: view → { id, target? } | { command } | null

export function decideTank(v, T = R.tank) {
  if (v.foe && v.hp < T.secondWind.below && v.ready('prof.aegis.secondwind')) return { id: 'prof.aegis.secondwind' };
  if (v.hp >= T.provoke.minHp && v.ready('prof.aegis.provoke')) {
    const near = v.enemies.filter((e) => e.d < T.provoke.range).length;
    const guarded = v.allies.filter((a) => !a.self && a.d < T.provoke.guardRange);
    const healerHit = guarded.some((a) => a.role === 'healer' && a.attackers > 0);
    if ((near >= T.provoke.min && guarded.length) || healerHit) return { id: 'prof.aegis.provoke' };
  }
  if (v.ready('prof.aegis.stance') && !v.has(v.self, 'stance')
    && (v.threats >= T.stance.focus || (v.threats >= 1 && v.hp < T.stance.lowHp))) return { id: 'prof.aegis.stance' };
  return null;
}

/** The ally (itself included) to mend: lowest hp under `below` within range, tanks counted lower. */
function mendPick(v, H) {
  let best = null, bs = Infinity;
  for (const a of v.allies) {
    if (a.d > H.range || a.h >= H.below) continue;
    const s = a.h - (a.role === 'tank' ? H.tankBonus : 0);
    if (s < bs) { bs = s; best = a; }
  }
  return best;
}
const friendTarget = (a) => (a.self ? null : a.id);

export function decideHealer(v, H = R.healer) {
  const RS = H.resurrect;
  if (v.ready('prof.lifewright.resurrect') && !v.threats && !v.enemies.some((e) => e.d < RS.safe)
    && v.dead.some((d) => d.d < RS.range && d.wait >= RS.minWait)) return { id: 'prof.lifewright.resurrect' };
  if (v.ready('prof.lifewright.mend')) {
    const a = mendPick(v, H.mend);
    if (a) return { id: 'prof.lifewright.mend', target: friendTarget(a) };
  }
  if (v.ready('prof.lifewright.renewal')) {
    const N = H.renewal;
    let best = null, bs = Infinity;
    for (const a of v.allies) {
      if (a.d > N.range || v.has(a.q, 'renewal')) continue;
      const fight = a.attackers > 0 && a.h < N.fightBelow;
      if (!fight && a.h >= N.idleBelow) continue;
      const s = a.h - (fight ? 1 : 0) - (a.role === 'tank' ? 0.5 : 0); // in a fight first (HoT before the burst), tanks first
      if (s < bs) { bs = s; best = a; }
    }
    if (best) return { id: 'prof.lifewright.renewal', target: friendTarget(best) };
  }
  if (v.ready('prof.lifewright.mend')) {
    const a = mendPick(v, { ...H.mend, below: H.mend.again });
    if (a) return { id: 'prof.lifewright.mend', target: friendTarget(a) };
  }
  return null;
}

export function decideSupport(v, U = R.support) {
  if (v.ready('prof.herald.chant') && !v.has(v.self, 'chant') && v.enemies.some((e) => e.d < U.chant.preFight)
    && v.allies.filter((a) => a.d <= U.chant.radius).length >= U.chant.allies) return { id: 'prof.herald.chant' };
  if (v.ready('prof.herald.fleet')) {
    const F = U.fleet;
    const hurt = v.allies.filter((a) => a.d <= F.radius && a.h < F.hp && a.attackers > 0).length;
    if ((v.retreating && v.threats) || (v.hp < F.hp && v.threats) || hurt >= F.hurtAllies) return { id: 'prof.herald.fleet' };
  }
  if (v.ready('prof.herald.expose')) {
    const E = U.expose;
    const f = v.focus;
    if (f && f.n >= E.focus && f.d <= E.range && !v.has(f.obj, 'exposed')) return { id: 'prof.herald.expose', target: f.id };
    if (v.foe && v.foe.kind === 'player' && v.foe.d <= E.range && !v.has(v.foe.obj, 'exposed')) return { id: 'prof.herald.expose', target: v.foe.id };
  }
  return null;
}

export function decideDamage(v, D = R.damage) {
  if (v.prof === 'deadeye') {
    const E = D.deadeye;
    if (!v.foe) return null;
    if (v.foe.d <= E.steady.range && v.ready('prof.deadeye.steady') && !v.has(v.self, 'steady')) return { id: 'prof.deadeye.steady' };
    if (v.foe.d <= E.pinpoint.range && v.ready('prof.deadeye.pinpoint')
      && !v.enemies.some((e) => e.onMe && e.d < E.pinpoint.safe)) return { id: 'prof.deadeye.pinpoint', target: v.foe.id };
    return null;
  }
  const RV = D.ravager;
  const frenzied = v.has(v.self, 'frenzy');
  if (v.foe && !frenzied && v.foe.d <= RV.frenzy.range && v.foe.h > RV.frenzy.foeHp && v.ready('prof.ravager.frenzy')) return { id: 'prof.ravager.frenzy' };
  if (v.ready('prof.ravager.execute')) {
    if (v.foe && v.foe.d <= RV.rend.range && (v.foe.h < RV.rend.lowHp || (frenzied && v.foe.h < RV.rend.early))) return { id: 'prof.ravager.execute', target: v.foe.id };
    if (!v.foe && v.struct && v.struct.d <= RV.rend.range) return { id: 'prof.ravager.execute', target: v.struct.id };
  }
  return null;
}

export const SUMMON_OF = { beastcaller: 'prof.beastcaller.summon', dronewright: 'prof.dronewright.deploy' };

/** The mode a bot's pet should be in now. */
export function petMode(v, P = R.pet) {
  if (v.retreating || v.trip) return 'follow';
  if (v.defending && v.hold && v.hold.d < P.guardHold) return 'guard';
  return 'assist';
}

export function decidePet(v, P = R.pet) {
  const summon = SUMMON_OF[v.prof];
  if (!summon) return null;
  if (!v.pet) {
    if (v.petReady && v.ready(summon) && !v.threats && !v.enemies.some((e) => e.d < P.resummonSafe)) return { id: summon };
    return null;
  }
  const want = petMode(v, P);
  return v.pet.mode !== want ? { command: want } : null;
}

export const DECIDE = { tank: decideTank, healer: decideHealer, support: decideSupport, damage: decideDamage, pet: decidePet };

/** act() hook: the role's decision. Uses the action (true: the decision is spent) or sets the pet's mode (free). */
export function actRole(bot, S) {
  const m = bot.m, p = bot.p;
  const decide = DECIDE[roleOf(p)];
  if (!decide) return false;
  const v = roleView(bot, S);
  const d = decide(v);
  if (!d) return false;
  if (d.command) {
    if (!m.pets?.command(p, d.command)?.error) bot.roleStats.petCommands++;
    return false;
  }
  // A cast that moving would break: stand still first (bots.js holds still while settleUntil), cast on the next think.
  const rec = m.actions.get(d.id);
  if (rec?.cast > 0 && (rec.castBreak === 'move' || rec.castBreak === 'both') && !v.still) {
    bot.settleUntil = m.time + R.settle;
    return false;
  }
  if (m.actions.use(p, d.id, d.target ?? null)) return false;
  bot.used[d.id] = (bot.used[d.id] || 0) + 1;
  bot.lastAt[d.id] = m.time;
  return true;
}

// ================================================================ movement (on the think cadence, read per tick)

/**
 * bot.rm, recomputed after each perceive(): { keepMin, keepMax, strafe, anchor {x,z} | null, retreat, lead (m),
 * trail {x,z} | null }. bots.js clamps the distance it keeps from an enemy soldier or alien with keepMin/keepMax,
 * scales its strafing, walks to the anchor when off it, falls back when retreat, sprints ahead while farther than lead
 * from its goal, and walks to trail (out of a fight) instead of its goal. A healer also gets raise (the way to a fallen
 * ally, for Resurrection) and join (a teammate's fight, when nobody is near), both ahead of its goal.
 */
export function thinkRole(bot) {
  const m = bot.m, p = bot.p, role = roleOf(p);
  const rm = { keepMin: 0, keepMax: Infinity, strafe: 1, anchor: null, retreat: false, lead: 0, trail: null, raise: null, join: null };
  bot.rm = rm;
  if (!p.alive || !role) return rm;
  const hp = hpShare(p), fight = bot.inFight(), foe = fight ? bot.enemy() : null;
  if (role === 'tank') {
    const T = R.tank;
    if (hp >= T.keepHp) rm.keepMax = T.keepMax;
    if (foe) {
      // Protect a squishier ally under attack: stand on the line from it to its attacker.
      let best = null;
      for (const q of bot.alliesNear(T.protectRange)) {
        if (q.maxHp >= p.maxHp) continue;
        for (const e of bot.enemiesNear(q.pos.x, q.pos.z, VIEW)) {
          if (!bot.attacks(e.obj, q) || bot.attacks(e.obj, p)) continue;
          const pri = (roleOf(q) === 'healer' ? 2 : 0) + (1 - hpShare(q));
          if (!best || pri > best.pri) best = { pri, q, e };
        }
      }
      if (best) {
        const { q, e } = best;
        const ax = q.pos.x + (e.pos.x - q.pos.x) * T.protectShare, az = q.pos.z + (e.pos.z - q.pos.z) * T.protectShare;
        if (Math.hypot(ax - p.pos.x, az - p.pos.z) > T.protectBand) rm.anchor = { x: ax, z: az };
      }
    } else {
      // Lead a push: on the way to an enemy structure with allies along, sprint ahead of them.
      const g = bot.goal();
      const gs = g?.id ? m.structures.get(g.id) : null;
      const gd = g ? Math.hypot(g.x - p.pos.x, g.z - p.pos.z) : Infinity;
      if (gs && gs.team !== p.team && gd <= T.leadRange && bot.alliesNear(T.leadAllies).length) rm.lead = T.leadDist;
    }
  } else if (role === 'healer') {
    const H = R.healer;
    rm.keepMin = H.keepMin;
    rm.raise = raiseSpot(bot);
    if (rm.raise) { rm.anchor = rm.raise; rm.keepMin = 0; return rm; }
    const others = bot.alliesNear(H.groupRange).filter((q) => roleOf(q) !== 'healer');
    if (fight) {
      const alone = !bot.alliesNear(H.aloneRange).length;
      rm.retreat = alone && (bot.threats > 0 || (foe && flat(foe.pos, p.pos) < H.keepMin));
    } else if (!others.length && !bot.threats) {
      // Nobody to look after here: go to the nearest teammate who is in a fight.
      let bd = H.joinRange;
      for (const q of m.players.values()) {
        if (q === p || q.team !== p.team || !q.alive || q.role !== 'soldier' || !q.bot?.inFight() || roleOf(q) === 'healer') continue;
        const d = flat(q.pos, p.pos);
        if (d < bd) { bd = d; rm.join = { x: q.pos.x, z: q.pos.z }; }
      }
    } else if (others.length) {
      let x = 0, z = 0;
      for (const q of others) { x += q.pos.x; z += q.pos.z; }
      x /= others.length; z /= others.length;
      const home = m.teams[p.team].stronghold;
      if (home) {
        const dx = home.x - x, dz = home.z - z, l = Math.hypot(dx, dz) || 1;
        rm.trail = { x: x + dx / l * H.trail, z: z + dz / l * H.trail };
      }
    }
  } else if (role === 'support') {
    rm.keepMin = R.support.keepMin;
  } else if (p.prof === 'deadeye') {
    const E = R.damage.deadeye;
    rm.keepMin = E.keepMin;
    if (foe) {
      const d = flat(foe.pos, p.pos), range = WEAPON_COMBAT[p.arsenal?.cur]?.range ?? 30;
      if (d <= range && d > E.backOff) rm.strafe = E.strafe;
    }
  } else if (p.prof === 'beastcaller' && m.pets?.of(p)) {
    rm.keepMax = R.pet.beastKeep;
  }
  return rm;
}

/**
 * With Resurrection ready: where to walk to get a fallen ally in reach before it redeploys (just inside the cast's reach
 * of the body, if that can be walked in time and nobody is on the bot), else null. The ally comes back beside the caster,
 * so a foe standing over the body does not matter.
 */
export function raiseSpot(bot, RS = R.healer.resurrect) {
  const m = bot.m, p = bot.p, A = m.actions, id = 'prof.lifewright.resurrect';
  if (bot.threats || !A?.available(p).includes(id) || A.readyAt(p, id) > m.time) return null;
  let best = null, bd = RS.seek;
  for (const q of m.players.values()) {
    if (q.alive || q.team !== p.team || q.role !== 'soldier' || q === p || !q.pos) continue;
    const d = flat(q.pos, p.pos);
    if (d <= RS.range || d > bd) continue;
    if ((q.respawnAt ?? 0) - m.time - (d - RS.range) / JOG_SPEED < RS.minWait) continue;
    bd = d; best = q;
  }
  if (!best) return null;
  const k = (bd - RS.range + 2) / bd; // 2 m inside the reach
  return { x: p.pos.x + (best.pos.x - p.pos.x) * k, z: p.pos.z + (best.pos.z - p.pos.z) * k };
}

/** The distance a bot keeps from target t, after its role (only against soldiers, decoys and aliens). */
export function roleKeep(bot, keep, t) {
  const rm = bot.rm;
  if (!rm || !t || t.kind === 'structure' || t.team === bot.p.team) return keep;
  if (isMelee(bot.p.arsenal?.cur)) return keep; // a melee weapon fights at its reach whatever the role
  return Math.max(rm.keepMin, Math.min(rm.keepMax, keep));
}

// ================================================================ recall

/**
 * Called home: the team holds (a defend order) while its base is being hit, the bot is far from home and its own
 * stronghold is no healthier than the enemy's (a team ahead in a base race keeps pushing). Such a bot drops enemy
 * structures as targets (except one blocking its way) and goes home to defend instead of trading bases.
 */
export function recalled(bot, RC = BOT_RECALL) {
  const m = bot.m, p = bot.p, team = m.teams[p.team];
  if (team.order?.kind !== 'defend' || bot.hunt || bot.guard || !bot.baseHit()) return false;
  const home = team.stronghold, enemy = m.teams[1 - p.team].stronghold;
  if (!home || flat(home, p.pos) < RC.range) return false;
  return !enemy || hpShare(home) <= hpShare(enemy) + RC.margin;
}

// ================================================================ trips to the stronghold services (N.4)

/** The best loadout a bot can switch to at the services for its credits and tech, or null if nothing is better. */
export function bestLoadout(style, items, tech, credits, opts = {}) {   // opts.who: arms-data.js
  const st = STYLE_COMBAT[style] ?? STYLE_COMBAT.rifleman;
  const prefs = opts.melee ? [] : st.primary; // a melee bot spends on its unit, not on guns
  const have = loadoutOfItems(items);
  const want = { ...have };
  const cost = () => swapCost(have, want).net;
  const rank = (w) => { const i = prefs.indexOf(w); return i < 0 ? Infinity : i; };
  for (const w of prefs) {
    if (rank(w) >= rank(have.primary)) break;
    if (!weaponUnlocked(w, tech, opts.who)) continue;
    want.primary = w;
    if (cost() <= credits) break;
    want.primary = have.primary;
  }
  if (opts.melee) for (let u = TOP_TIER; u > have.unit; u--) { if (!unitUnlocked(u, tech)) continue; want.unit = u; if (cost() <= credits) break; want.unit = have.unit; }
  if (st.mender && !want.mender && weaponUnlocked('mender', tech, opts.who)) { want.mender = true; if (cost() > credits) want.mender = false; }
  const margin = opts.grenadeMargin ?? SV.grenadeMargin;
  if (!want.grenades && weaponUnlocked('grenade', tech)) { want.grenades = true; if (cost() + margin > credits) want.grenades = false; }
  const same = want.unit === have.unit && want.primary === have.primary && want.mender === have.mender && want.grenades === have.grenades;
  return same ? null : want;
}

/** Pack gear the bot would put on (looted items better than what it wears)? */
function gearPending(bot) {
  const inv = bot.m.inventory;
  if (!inv || typeof inv.invOf !== 'function') return false;
  return equipPlan(inv.invOf(bot.p), bot.weapons()).length > 0;
}

/** Where a bot waits at its stronghold: just off its edge, on the side facing the front. */
function holdPoint(m, team) {
  const home = m.teams[team].stronghold, enemy = m.teams[1 - team].stronghold;
  const dx = (enemy?.x ?? 0) - home.x, dz = (enemy?.z ?? 0) - home.z, l = Math.hypot(dx, dz) || 1;
  const r = STRUCTURES[home.type].radius + Math.min(SV.holdOffset, SERVICES.enterRadius - 2);
  return { x: home.x + dx / l * r, z: home.z + dz / l * r };
}

function endTrip(bot) {
  bot.trip = null;
}

/** At the services: re-equip (a services swap + pack gear) in one short visit. */
function refit(bot) {
  const m = bot.m, p = bot.p, svc = m.services;
  const at = svc.enter?.(p);
  const want = at && bestLoadout(bot.style, p.arsenal.items, m.teams[p.team].tech, p.credits, { melee: !!bot.wantsMelee?.(), who: m.extras?.who(p) });
  if (want) {
    const r = svc.requestSwap(p, want);
    if (r.ok && !r.unchanged) bot.roleStats.swaps++;
  }
  lockerVisit(bot, true); // Team Locker (N.5d): leave spares, take what is free or reserved for it
  const before = gearPending(bot);
  bot.sortGear();
  if (before && !gearPending(bot)) bot.roleStats.refits++;
  if (at) svc.exit?.(p, 'closed');
}

/**
 * On the bot's hunt cadence (and each think while a trip is on): start, advance or end a trip home. bot.trip =
 * { phase 'go' | 'heal', since, x, z, why } while one is on.
 */
export function thinkTrip(bot) {
  const m = bot.m, p = bot.p, svc = m.services, now = m.time;
  const home = m.teams[p.team]?.stronghold;
  if (!svc || !p.alive || !home || !m.structures.has(home.id) || home.hp <= 0 || bot.guard || bot.hunt?.party || bot.camp) { endTrip(bot); return; }
  const tr = bot.trip;
  if (!tr) lockerVisit(bot); // at the stronghold without a trip (just spawned, or back from one): the locker, self-throttled
  if (tr) {
    if (tr.phase === 'go') {
      const near = Math.hypot(tr.x - p.pos.x, tr.z - p.pos.z) < SV.arrive && svc.inHealZone(p);
      if (svc.canUseServices(p) || near) { tr.phase = 'heal'; tr.since = now; bot.roleStats.visits++; }
      else if (now - tr.since > SV.giveUp) endTrip(bot);
    }
    if (tr.phase === 'heal' && !tr.refit && svc.canUseServices(p)) { tr.refit = true; refit(bot); } // as soon as it stands close enough
    if (tr.phase !== 'heal') return;
    const done = tr.refit || now - tr.since > SV.refitWait;
    if ((done && hpShare(p) >= SV.leaveHp) || now - tr.since > SV.stay || (bot.threats > 0 && svc.healBlocked(p))) endTrip(bot);
    return;
  }
  if (now - (bot.tripAt ?? -1e9) < SV.cooldown || bot.inFight() || bot.threats) return;
  const h = hpShare(p);
  const why = h < SV.hp && h >= SV.minHp ? 'hp' : SV.gear && gearPending(bot) && !bot.equipAt ? 'gear' : lockerWork(bot) ? 'locker' : null;
  if (!why) return;
  if (svc.strongholdDistance(p) > SV.maxDist) return;
  if (bot.enemiesNear(p.pos.x, p.pos.z, SV.safe).length) return;
  const at = holdPoint(m, p.team);
  bot.trip = { phase: 'go', since: now, x: at.x, z: at.z, why };
  bot.tripAt = now;
  bot.roleStats.trips++;
}

/**
 * Recall Beacon (N.9): a bot carrying one uses it instead of the long walk home. Out of combat and farther than BOT_RECALL.use.far
 * from its stronghold, when called home to defend (recalled), on a trip home to the services, or hurt below use.hp with no enemy near; a bot that may recall in
 * combat (the exception pair) also does so below use.panicHp with threats around. Counts in bot.roleStats.recalls.
 */
export function thinkRecall(bot) {
  const m = bot.m, p = bot.p, rc = m.recall, U = BOT_RECALL.use, now = m.time;
  if (!rc || !p.alive || rc.n(p) < 1 || rc.channeling(p) || now - (bot.recallAt ?? -1e9) < U.retry) return;
  const home = m.teams[p.team]?.stronghold;
  if (!home || flat(home, p.pos) < U.far) return;
  const h = hpShare(p);
  const panic = combatException(p) && h < U.panicHp && bot.threats > 0;
  if (!panic) {
    if (rc.inCombat(p) || bot.threats > 0) return;
    // N.6d: a gatherer walking its load to the stronghold (not to a depot) may recall too, like a trip home.
    const oreHome = bot.gather?.phase === 'back' && Math.hypot(bot.gather.x - home.x, bot.gather.z - home.z) < 40;
    if (!recalled(bot) && bot.trip?.phase !== 'go' && !oreHome && !(h < U.hp && !bot.enemiesNear(p.pos.x, p.pos.z, U.safe).length)) return;
  }
  bot.recallAt = now;
  if (rc.use(p) === null) bot.roleStats.recalls = (bot.roleStats.recalls ?? 0) + 1;
}

/** While going home a bot ignores targets that are not fighting it (it still fights back). */
export function tripIgnores(bot, t) {
  return !!t && (bot.trip?.phase === 'go' || !!bot.errand || (!!bot.gather && bot.gather.phase !== 'escort')) && !bot.threats && t.team !== bot.p.team // N6d: an escort fights
    && !(bot.hurtBy && bot.m.time - bot.hurtBy.at < 3);
}

/** The goal a role gives a bot out of a fight (before its loot and orders), or null: the trip home, else loot, else the healer's trail. */
export function roleGoal(bot, loot, fallback = null) {
  if (bot.trip) return { kind: 'point', x: bot.trip.x, z: bot.trip.z, trip: true };
  if (bot.rm?.raise) return { kind: 'point', x: bot.rm.raise.x, z: bot.rm.raise.z }; // to a fallen ally (Resurrection)
  if (bot.errand) return errandGoal(bot); // §17.26, §17.28: a lodestone to carry, a relay to tap
  if (bot.gather) return gatherGoal(bot); // N.6a: a gather job (to a seam, or home with the load)
  if (bot.build) return buildGoal(bot); // N.6c: a build job (to the site)
  if (bot.rm?.join) return { kind: 'point', x: bot.rm.join.x, z: bot.rm.join.z }; // a lone healer joins a fight
  if (loot) return loot;
  const g = fallback?.();
  if (g) return g;
  const tr = bot.rm?.trail;
  return tr ? { kind: 'point', x: tr.x, z: tr.z, trail: true } : null;
}

