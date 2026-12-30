// Bots and Brood camps (work package N.5b, DESIGN §17.5): camp hunting parties, the boss reflect rule for every bot, and
// keeping out of camps when not hunting. Numbers: bots-camps-data.js. The camps: systems/camps.js (match.camps).
//
// - A camp party ({ team, camp, members: Set(player ids), dir, since, by, ... }, one per team at most) is sent by the AI
//   commander when its soldiers are free (commanderCamps, from commander.js) or formed by idle bots of a team with a
//   human commander (thinkCampHunt). Members must be armed, healthy and levelled for the camp (fitFor).
// - On each think a member plans (thinkCamp → bot.campPlan): a mob already on one of us is fought ('fight'); else the mob
//   nearest the party's side is pulled ('pull'): the party stands at a stand point (pullSpot) far enough from every other
//   mob and the boss that only the pulled mob can come, shoots it from range and fights it there. With the ring dead the
//   boss is the target ('boss'), never while its reflect is above BOT_CAMPS.reflectMax. Then the crates ('loot').
// - Every bot: a camp boss above the reflect threshold is never a target (campSkip), and one coming at the bot sends it
//   running out past the boss's leash (bot.campFlee). Bots not hunting a camp ignore its mobs unless they attack them or a
//   teammate, and steer round live camps (campAvoid).
// Everything runs on the bots' own think and hunt cadences; nothing here draws random numbers (deterministic).

import { BOT_CAMPS as BC } from './bots-camps-data.js';
import { CAMPS, LURE_ID } from './camps-data.js';
import { NESTS } from './nests.js';
import { isMelee } from './melee-data.js';
import { WEAPON_COMBAT } from './combat-data.js';
import { WEAPONS } from './data.js';
import { startReload } from './arsenal.js';
import { bestCrateItem, BOT_LOOT } from './bot-gear.js';
import { loadoutRating } from './items.js';
import { intelOf, knows } from './ai-vision.js';
import { AI_VISION } from './ai-vision-data.js';

/** What `team` believes of a camp (B.3): the truth while it is in vision, else what it last saw (ai-vision.js). */
const seenCamp = (m, team, c) => (m.vision ? intelOf(m, team).camp(c) : { state: c.state, boss: !!c.boss, mobs: c.mobs.length });
/** Is the enemy at a camp? Under the fog: an enemy soldier seen near it lately; else the enemy party's camp. */
const contested = (m, team, c) => (m.vision ? intelOf(m, team).soldiers().some((e) => flat(e, c) < AI_VISION.bot.campContest) : partyOf(m, 1 - team)?.camp === c.id);

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const hpShare = (o) => (o && o.maxHp > 0 ? o.hp / o.maxHp : 1);
const SPLASH = new Set(['launcher', 'grenade']);
/** The camp or nest an alien belongs to (a hunt site id), or null. */
export const siteOf = (a) => a?.camp ?? a?.nest ?? null;

/** Counters tools/sim.mjs reports (camp hunting and kiting), per match. */
export function botStats(m) {
  return (m.botStats ??= {
    campHunts: 0, campHuntsSelf: 0, mobsPulled: 0, campsCleared: 0, campLoot: 0, reflectFlees: 0,
    kites: 0, kiteCover: 0, ends: {},
    lures: 0, lureRefused: 0, nestHunts: 0, nestsCleared: 0, soloParties: 0,
  });
}

function state(m) {
  return (m.botCampState ??= { parties: [null, null], lastAt: [-1e9, -1e9], nests: new Map() });
}

/** Party size [min, max] for a camp at the current threat: one soldier up to BOT_CAMPS.party.soloThreat (N.5c, Lure). */
export function partySize(m) {
  return (m.threat ?? 1) <= BC.party.soloThreat ? [1, 1] : BC.party.size;
}

/** A party may be one soldier only when that soldier can shoot: a blade alone does not take a camp. */
const sizeFor = (m, lead) => {
  const [lo, hi] = partySize(m);
  return lead && !hasReach(lead) ? [BC.party.size[0], Math.max(hi, BC.party.size[0])] : [lo, hi];
};

/** Is party P still the live one of its kind (the team's camp party, or the team's party on that nest)? */
function partyLive(m, P) {
  const st = state(m);
  return P.site === 'nest' ? st.nests.get(`${P.team}:${P.camp}`) === P : st.parties[P.team] === P;
}

/** May this bot use the Lure (N.5c)? Off for tools/solo-clear.mjs's control runs (bot.lureOff) and without the action. */
export const lureOn = (bot) => !bot.lureOff && !!bot.m.lure && BC.lure.use;

/**
 * A camp-like view of nest `id` for the hunt planner: { id, x, z, side, kind 'nest', state, boss (the Broodmother) | null,
 * mobs (pack members that walk), start, nest: true, keepOut (m from the centre that wakes the whole pack) }, or null.
 */
export function nestView(m, id) {
  const n = m.aliens?.nestById?.(id);
  if (!n) return null;
  const C = NESTS.call[n.kind];
  const mobs = [];
  for (const a of n.members) if (a.alive && a.def.speed > 0) mobs.push(a);
  return {
    id: n.id, x: n.x, z: n.z, side: n.side, kind: 'nest', nestKind: n.kind, state: n.alive ? 'alive' : 'cleared',
    boss: n.core?.alive ? n.core : null, mobs, start: mobs.length, reflect: 0, nest: true,
    keepOut: (n.radius ?? 12) + (C?.enter ?? 0),
  };
}

/** The site a party hunts, as a camp view (camps) or a nest view. */
const siteView = (m, P) => (P.site === 'nest' ? nestView(m, P.camp) : m.camps?.byId(P.camp));

/** The camp party of a team, or null. */
export const partyOf = (m, team) => state(m).parties[team] ?? null;
/** Is soldier id in its team's camp party? */
export const campBusy = (m, team, id) => !!partyOf(m, team)?.members.has(id);

/** Is alien a a camp boss whose reflect is above the threshold (no bot attacks it)? */
export function bossReflecting(m, a) {
  return a?.campRole === 'boss' && (m.camps?.reflectOf(a) ?? 0) > BC.reflectMax;
}

/** Personal level a soldier needs for a camp of `start` mobs. */
export const levelFor = (start) => BC.fit.level.base + BC.fit.level.perMob * Math.max(0, (start ?? 4) - 4);

/** May soldier p hunt this camp (armed, healthy, levelled)? */
export function fitFor(m, p, camp) {
  if (!p?.alive || p.role !== 'soldier' || !p.bot?.armed?.() || p.bot.role === 'support' || p.bot.cmd || hpShare(p) < BC.fit.hp) return false; // N.10b: not while following a command
  // A weapon that reaches the ring from past the boss's leash (no splash weapon: the boss stands in the ring), or, for a
  // melee fighter (most professions carry no gun), the Lure to bring the mobs out to its blade.
  if (!hasReach(p) && !(lureOn(p.bot) && meleeFighter(p))) return false;
  return (m.pperks?.level?.(p) ?? 1) >= levelFor(camp?.start);
}

/** A gun with ammunition that reaches a camp from past its boss's leash? */
const hasReach = (p) => !!p.arsenal?.items.some((w) => !SPLASH.has(w) && w !== 'mender' && (WEAPON_COMBAT[w]?.range ?? 0) >= BC.fit.reach && p.arsenal.ammo[w] > 0);
/** Does p fight with its unit's own melee weapon? */
const meleeFighter = (p) => !!p.bot.wantsMelee?.() && !!p.arsenal?.items.some((w) => isMelee(w));

/** Average equipped gear rating of a team's soldiers, or 0 without an inventory. */
export function teamGearRating(m, team) {
  const inv = m.inventory;
  if (!inv || typeof inv.equipped !== 'function') return 0;
  let sum = 0, n = 0;
  for (const p of m.players.values()) {
    if (p.team !== team || p.role !== 'soldier') continue;
    sum += loadoutRating(inv.equipped(p));
    n++;
  }
  return n ? sum / n : 0;
}

/** True when `team` trails the enemy team in average soldier gear rating by at least BOT_CAMPS.behind.diff. */
export function isBehindOnGear(m, team) {
  if (!m.inventory || typeof m.inventory.equipped !== 'function') return false;
  return teamGearRating(m, 1 - team) - teamGearRating(m, team) >= BC.behind.diff;
}

/** Average interest of `soldiers` in `camp`'s signature armor pieces (empty or weak slots). */
export function slotInterest(m, soldiers, camp) {
  const pieces = camp?.signature?.pieces;
  const inv = m.inventory;
  if (!pieces?.length || !soldiers?.length || !inv || typeof inv.invOf !== 'function') return 0;
  const P = BC.pick;
  let total = 0;
  for (const p of soldiers) {
    const eq = inv.invOf(p)?.eq;
    if (!eq) continue;
    for (const piece of pieces) {
      const cur = eq[piece]?.[0];
      if (!cur) total += P.emptySlot;
      else if ((cur.tier ?? 1) <= (camp.tier ?? 1)) total += P.weakSlot;
    }
  }
  return total / soldiers.length;
}

/** Score of `camp` for `team` and `soldiers` at distance `d` with `mobs` alive. */
export function campScore(m, team, camp, d, mobs, soldiers = null) {
  const P = BC.pick;
  const tier = ((camp.tier ?? 1) - 1) * P.tierBonus;
  const streak = camp.streakTeam === team && camp.streak > 0 ? Math.min(3, camp.streak) * P.streakBonus : 0;
  const slots = soldiers?.length ? slotInterest(m, soldiers, camp) : 0;
  return (camp.side === team ? P.ownHalf : 0) + tier + streak + slots - d * P.dist - mobs * P.perMob;
}

/** The camp a team's party should hunt from `from` (a position), or null. */
export function pickCamp(m, team, from, soldier = null) {
  const P = BC.pick;
  let best = null, bs = -Infinity;
  for (const c of m.camps?.list() ?? []) {
    if (!knows(m, team, 'camp', c.id)) continue; // U.4: only camps the team has discovered
    const v = seenCamp(m, team, c);
    if (v.state !== 'alive' || !v.boss || contested(m, team, c)) continue;
    const d = flat(c, from);
    if (d > P.maxDist) continue;
    const s = campScore(m, team, c, d, v.mobs, soldier ? [soldier] : null);
    if (s > bs) { bs = s; best = c; }
  }
  return best;
}

/** Starts a team's camp party on camp with the given soldier ids. */
export function startParty(m, team, camp, ids, by = 'ai') {
  let cx = 0, cz = 0;
  for (const id of ids) { const q = m.players.get(id); cx += q.pos.x; cz += q.pos.z; }
  cx /= ids.length; cz /= ids.length;
  let dx = cx - camp.x, dz = cz - camp.z, l = Math.hypot(dx, dz);
  if (l < 1) { const h = m.teams[team].stronghold ?? { x: 0, z: 0 }; dx = h.x - camp.x; dz = h.z - camp.z; l = Math.hypot(dx, dz) || 1; }
  const P = {
    team, site: 'camp', camp: camp.id, x: camp.x, z: camp.z, dir: { x: dx / l, z: dz / l }, members: new Set(ids), since: m.time, by,
    pulled: new Set(), cleared: false, lootUntil: 0, stand: null, standFor: null, minSize: Math.min(BC.party.size[0], ids.length),
  };
  state(m).parties[team] = P;
  const st = botStats(m);
  st.campHunts++;
  if (by === 'self') st.campHuntsSelf++;
  if (ids.length === 1) st.soloParties++;
  for (const id of ids) { const b = m.players.get(id)?.bot; if (b) { b.camp = P; b.huntT = 0; b.hunt = null; b.campTurn = null; } }
  return P;
}

/** Ends a team's camp party (its members go back to their orders). */
export function endParty(m, team, why = 'called off') {
  const st = state(m), P = st.parties[team];
  if (!P) return;
  const ends = botStats(m).ends;
  ends[why] = (ends[why] || 0) + 1;
  st.parties[team] = null;
  st.lastAt[team] = m.time;
  for (const id of P.members) { const b = m.players.get(id)?.bot; if (b && b.camp === P) { b.camp = null; b.campPlan = null; } }
}

/** Drops members that died, left or got hurt, notes the clear and ends a finished party. Returns the party or null. */
export function updateParty(m, team) {
  const P = partyOf(m, team);
  if (!P) return null;
  const camp = m.camps?.byId(P.camp);
  for (const id of [...P.members]) {
    const q = m.players.get(id);
    if (q && q.team === team && q.alive && hpShare(q) >= BC.fit.quitHp) continue;
    P.members.delete(id);
    if (q?.bot?.camp === P) { q.bot.camp = null; q.bot.campPlan = null; }
  }
  if (!camp) { endParty(m, team, 'gone'); return null; }
  const v = seenCamp(m, team, camp);
  if (!P.cleared && (v.state === 'cleared' || (!v.boss && !v.mobs))) {
    P.cleared = true; P.lootUntil = m.time + BC.loot.time;
    botStats(m).campsCleared++;
  }
  const few = P.members.size < (P.minSize ?? BC.party.size[0]) && !P.cleared && v.mobs > 0;
  const why = P.cleared && m.time > P.lootUntil ? 'done' : !P.members.size || few ? 'members' : !P.cleared && m.time - P.since > BC.party.maxTime ? 'time' : null;
  if (why) { endParty(m, team, why); return null; }
  return P;
}

/** May the team send a camp party now (timing, threat, cooldown)? */
function partyTime(m, team, behind = false) {
  const cd = behind ? BC.behind.cooldown : BC.party.cooldown;
  const maxT = behind ? BC.behind.maxThreat : BC.party.maxThreat;
  return !!m.camps && !m.lateGame && m.time >= BC.party.minTime && m.time - state(m).lastAt[team] >= cd
    && (m.threat ?? 1) < maxT;
}

/** The AI commander's camp party (commander.js giveOrders): keep it going, or send one when its soldiers are free. */
export function commanderCamps(ai) {
  const m = ai.m, team = ai.team;
  if (!m.camps) return;
  if (updateParty(m, team)) return;
  const behind = isBehindOnGear(m, team);
  if (ai.party || !partyTime(m, team, behind) || !ai.base) return;
  const bots = [...m.players.values()].filter((p) => p.team === team && p.role === 'soldier' && p.bot && p.alive && !ai.defence?.members.has(p.id));
  const [lo] = partySize(m);
  const spare = bots.length - (behind ? BC.behind.keepBack : BC.party.keepBack);
  if (spare < lo) return;
  // The camp with the best score for the fit soldiers nearest it (the party's mean distance stands for `dist`).
  const K = BC.pick;
  let best = null;
  for (const camp of m.camps.list()) {
    if (!knows(m, team, 'camp', camp.id)) continue;
    const v = seenCamp(m, team, camp);
    if (v.state !== 'alive' || !v.boss || contested(m, team, camp) || flat(camp, ai.base) > K.maxDist) continue;
    const fit = bots.filter((p) => fitFor(m, p, camp) && flat(p.pos, camp) < BC.memberRange)
      .map((p) => ({ p, id: p.id, d: flat(p.pos, camp) })).sort((a, b) => a.d - b.d || a.id - b.id);
    const [min, max] = sizeFor(m, fit[0]?.p);
    const near = fit.slice(0, Math.min(max, spare));
    if (near.length < min) continue;
    const mean = near.reduce((t, e) => t + e.d, 0) / near.length;
    const score = campScore(m, team, camp, mean, v.mobs, near.map((e) => e.p));
    if (!best || score > best.score) best = { camp, score, ids: near.map((e) => e.id) };
  }
  if (!best) return;
  startParty(m, team, best.camp, best.ids, 'ai');
  ai.stats.camps = (ai.stats.camps || 0) + 1;
  if (behind) { ai.stats.campFarms = (ai.stats.campFarms || 0) + 1; botStats(m).farmSquads = (botStats(m).farmSquads || 0) + 1; }
}

/** Idle enough to start a hunt of its own (no orders, or holding with the base quiet; not a medic; not fighting)? */
function idle(bot) {
  const order = bot.m.teams[bot.p.team].order;
  return (!order || (order.kind === 'defend' && !bot.baseHit())) && bot.role !== 'support' && !bot.engaged() && !bot.hunt && !bot.guard && !bot.trip && !bot.cmd;
}

/** On the bot's hunt cadence: follow its team's camp party, or (no AI commander) form one with idle teammates. */
export function thinkCampHunt(bot) {
  const m = bot.m, p = bot.p, team = m.teams[p.team];
  if (!m.camps || !p.alive) { bot.camp = null; return; }
  let P = updateParty(m, p.team);
  const selfRun = team.commander !== null || !team.ai; // a human commander does not send parties: bots go by themselves
  if (!P && selfRun && partyTime(m, p.team) && idle(bot)) {
    const camp = pickCamp(m, p.team, p.pos, p);
    if (camp && fitFor(m, p, camp)) {
      const mates = [...m.players.values()].filter((q) => q !== p && q.team === p.team && q.bot && fitFor(m, q, camp) && idle(q.bot)
        && flat(q.pos, p.pos) < BC.party.joinRange).sort((a, b) => flat(a.pos, p.pos) - flat(b.pos, p.pos) || a.id - b.id);
      const [lo, hi] = sizeFor(m, p);
      const ids = [p.id, ...mates.slice(0, hi - 1).map((q) => q.id)];
      if (ids.length >= lo) P = startParty(m, p.team, camp, ids, 'self');
    }
  }
  bot.camp = P && P.members.has(p.id) ? P : null;
}

// ---------------------------------------------------------------- planning a hunt (think cadence)

/** Where a mob stands when the camp is at rest (its home slot). */
const homeOf = (a) => ({ x: a.ai?.hx ?? a.pos.x, z: a.ai?.hz ?? a.pos.z });

/**
 * Can the camp's boss be awake by the time the next mob dies (hurt lately, or that kill ends the ring (CAMPS.halfRing))? It then
 * hunts anyone within its leash of home, so the party pulls from beyond it.
 */
export function bossCanWake(camp, lure = false) {
  const b = camp.boss;
  if (!b || camp.nest) return false; // a Broodmother cannot walk
  if ((b.aggro ?? CAMPS.aggro.bossZone) > CAMPS.aggro.bossZone) return true;
  // With the Lure (N.5c) a mob fought out at the stand point is no longer the camp's fight: the half-ring rule does not wake it.
  return !lure && camp.start - camp.mobs.length + 1 >= Math.ceil(camp.start * CAMPS.halfRing);
}

/**
 * The stand point to pull mob `mob` of camp view `camp` from: on the ray from the camp centre through the mob's home,
 * BOT_CAMPS.pull.dist beyond it, moved out until every other live mob and the boss are out of reach (bossCanWake: past
 * the boss's leash from home). `dir` (the party's side) is used when the mob stands on the centre. Pure.
 */
export function pullSpot(camp, mob, dir = { x: 1, z: 0 }, lure = false) {
  const P = BC.pull, h = homeOf(mob);
  let ux = h.x - camp.x, uz = h.z - camp.z;
  const l = Math.hypot(ux, uz);
  if (l < 0.5) { ux = dir.x; uz = dir.z; } else { ux /= l; uz /= l; }
  const boss = camp.boss;
  const zone = camp.nest ? (boss?.aggro ?? 0) : CAMPS.aggro.bossZone;
  let bossNeed = !boss ? 0 : bossCanWake(camp, lure) ? (boss.def?.leash ?? 70) - 5 + P.bossMargin : zone + (boss.radius ?? 2) + P.margin;
  if (camp.keepOut) bossNeed = Math.max(bossNeed, camp.keepOut + P.margin); // a nest: never inside the radius that wakes the pack
  for (let k = P.dist; ; k += P.step) {
    const s = { x: h.x + ux * k, z: h.z + uz * k };
    const r = flat(s, camp);
    if (r >= P.maxStand) return { x: camp.x + ux * P.maxStand, z: camp.z + uz * P.maxStand };
    if (r < bossNeed) continue;
    let ok = true;
    for (const o of camp.mobs) {
      if (o === mob || !o.alive) continue;
      if (flat(s, o.pos) <= (o.aggro ?? o.def?.aggro ?? 30) + P.margin) { ok = false; break; }
    }
    if (ok) return s;
  }
}

/**
 * A stand point from which the hunter SEES mob `mob` (line of sight from eye height, match.los: terrain and walls) and can
 * lure it (within `reach` m), under the pullSpot rules (the other mobs out of aggro, the boss out of reach, outside a nest's
 * wake radius). The plain pullSpot first; then turns round the site and other distances; then, if nothing sees it, the
 * same without the other mobs' aggro rule (a nest on a raised clearing is only seen from its rim). Falls back to pullSpot.
 */
export function seeingSpot(m, camp, mob, dir, lure, reach = CAMPS.lure.range - 3) {
  const P = BC.pull, S = BC.see, first = pullSpot(camp, mob, dir, lure);
  if (!m?.los || !m.terrain) return first;
  const tgt = [mob.pos.x, mob.pos.y + (mob.height ?? 1) * 0.6, mob.pos.z];
  const sees = (s) => m.los([s.x, m.terrain.heightAt(s.x, s.z) + S.eye, s.z], tgt);
  const own = lure ? (mob.aggro ?? mob.def?.aggro ?? 22) + S.ownMargin : 0;
  if (flat(first, mob.pos) <= reach && flat(first, mob.pos) >= Math.min(own, reach) && sees(first)) return first;
  const h = homeOf(mob);
  let ux = h.x - camp.x, uz = h.z - camp.z;
  const l = Math.hypot(ux, uz);
  if (l < 0.5) { ux = dir.x; uz = dir.z; } else { ux /= l; uz /= l; }
  const boss = camp.boss;
  const zone = camp.nest ? (boss?.aggro ?? 0) : CAMPS.aggro.bossZone;
  let bossNeed = !boss ? 0 : bossCanWake(camp, lure) ? (boss.def?.leash ?? 70) - 5 + P.bossMargin : zone + (boss.radius ?? 2) + P.margin;
  if (camp.keepOut) bossNeed = Math.max(bossNeed, camp.keepOut + S.rimMargin);
  for (const strict of [true, false]) {
    for (const turn of S.turns) {
      const c = Math.cos(turn), sn = Math.sin(turn), vx = ux * c - uz * sn, vz = ux * sn + uz * c;
      // Luring: from beyond the mob's own aggro (else it notices the hunter and comes unlured, a loud pull).
      const near = lure ? Math.max(S.near, (mob.aggro ?? mob.def?.aggro ?? 22) + S.ownMargin) : S.near;
      for (let k = near; k <= reach; k += S.step) {
        const s = { x: mob.pos.x + vx * k, z: mob.pos.z + vz * k };
        const r = flat(s, camp);
        if (r < bossNeed || r > P.maxStand) continue;
        if (strict && camp.mobs.some((o) => o !== mob && o.alive && flat(s, o.pos) <= (o.aggro ?? o.def?.aggro ?? 30) + P.margin)) continue;
        if (sees(s)) return s;
      }
    }
  }
  return first;
}

/**
 * Where a hunter fights the mob it lured (N.5c): out on the ray from the site centre through the mob's home, at
 * BOT_CAMPS.lure.fightDist from the centre, so the fight is far from the boss (no provoke) and the nest (no call).
 */
export function fightSpot(camp, mob, dir = { x: 1, z: 0 }) {
  const h = homeOf(mob);
  let ux = h.x - camp.x, uz = h.z - camp.z;
  const l = Math.hypot(ux, uz);
  if (l < 0.5) { ux = dir.x; uz = dir.z; } else { ux /= l; uz /= l; }
  const R = BC.lure.fightDist;
  return { x: camp.x + ux * R, z: camp.z + uz * R };
}

/** The mob a party pulls next: the live one whose home is nearest the party's side of the camp. */
export function pullTarget(camp, dir) {
  const ax = camp.x + dir.x * BC.pull.dist, az = camp.z + dir.z * BC.pull.dist;
  let best = null, bd = Infinity;
  for (const a of camp.mobs) {
    if (!a.alive) continue;
    const h = homeOf(a), d = Math.hypot(h.x - ax, h.z - az);
    if (d < bd - 1e-6 || (Math.abs(d - bd) <= 1e-6 && best && a.id < best.id)) { bd = d; best = a; }
  }
  return best;
}

/**
 * A reflecting boss going for the bot, or the bot at its quiet zone while it rests (walking in would wake it): where to
 * run, or null. Sticky until out, or until the boss has let go of it and it is clear of the boss's zone. A boss busy with
 * someone (or something) else is left alone: bots never attack it, so it has no reason to turn on them.
 */
function fleeFrom(bot) {
  const m = bot.m, p = bot.p, F = BC.flee;
  const cur = bot.campFlee;
  const zone = (boss, extra) => flat(boss.pos, p.pos) < CAMPS.aggro.bossZone + boss.radius + extra;
  const resting = (boss) => !boss.ai?.tp && !boss.ai?.ts;
  if (cur) {
    const camp = m.camps.byId(cur.camp);
    const boss = camp?.boss;
    if (boss?.alive && bossReflecting(m, boss) && flat(p.pos, camp) < F.dist - 2
      && (boss.ai?.tp === p || (resting(boss) && zone(boss, F.clear)))) return cur;
  }
  for (const camp of m.camps.sites) {
    const boss = camp.boss;
    if (camp.state !== 'alive' || !boss?.alive || !bossReflecting(m, boss)) continue;
    if (boss.ai?.tp !== p && !(resting(boss) && zone(boss, F.zone))) continue;
    let dx = p.pos.x - camp.x, dz = p.pos.z - camp.z;
    if (Math.hypot(dx, dz) < 0.5) { const d = bot.camp?.dir ?? { x: 1, z: 0 }; dx = d.x; dz = d.z; }
    const a = Math.round(Math.atan2(dz, dx) / BC.orbit.step) * BC.orbit.step; // whole steps: shared flow fields
    if (cur?.camp !== camp.id) botStats(m).reflectFlees++;
    return { camp: camp.id, x: camp.x + Math.cos(a) * F.dist, z: camp.z + Math.sin(a) * F.dist };
  }
  return null;
}

/**
 * On each think (before perceive): bot.campFlee for any bot, and bot.campPlan for a party member:
 * { camp, phase 'pull' | 'fight' | 'boss' | 'loot' | 'wait', target (alien id) | null, stand {x,z} | null }.
 */
export function thinkCamp(bot) {
  const m = bot.m, p = bot.p;
  bot.campPlan = null;
  if (!m.camps || !p.alive) { bot.campFlee = null; return; }
  bot.campFlee = fleeFrom(bot);
  const P = bot.camp;
  if (!P || !partyLive(m, P) || !P.members.has(p.id)) { bot.camp = null; return; }
  const camp = siteView(m, P);
  if (!camp) return;
  const lure = lureOn(bot);
  if (P.site === 'nest' && !P.cleared && camp.state === 'cleared') { P.cleared = true; P.lootUntil = m.time + BC.loot.time; botStats(m).nestsCleared++; }
  const plan = { camp, phase: 'wait', target: null, stand: null };
  bot.campPlan = plan;
  if (P.cleared) { plan.phase = 'loot'; lootPick(bot, camp); return; }
  // A mob on one of us comes first; else pull the next one; with the ring dead, the boss.
  let eng = null, ed = Infinity;
  for (const a of camp.mobs) {
    if (a.ai?.tp?.team !== p.team) continue;
    const d = flat(a.pos, p.pos);
    if (d < ed) { ed = d; eng = a; }
  }
  if (eng) {
    plan.phase = 'fight'; plan.target = eng.id;
    if (!P.pulled.has(eng.id)) { P.pulled.add(eng.id); botStats(m).mobsPulled++; }
    // Its death would wake the boss: back out past the boss's reach first (the mob gives up at its leash; shoot it from there).
    const wake = bossCanWake(camp, lure);
    if ((eng.lure?.by?.team === p.team && m.lure?.isLured(eng)) || (lure && eng.ai?.tp === p)) {
      // Lured: fight it out away from the ring or nest (N.5c), from wherever the hunter stood when it lured.
      if (P.standFor !== eng.id || !P.fightStand) { P.stand = fightSpot(camp, eng, P.dir); P.standFor = eng.id; P.fightStand = true; P.standWake = wake; }
    } else if (!P.stand || wake !== P.standWake) { P.stand = pullSpot(camp, eng, P.dir, lure); P.standFor = eng.id; P.standWake = wake; P.fightStand = false; }
  } else if (camp.mobs.length) {
    const tgt = pullTarget(camp, P.dir);
    plan.phase = 'pull'; plan.target = tgt.id;
    // Shot from the stand without coming over (beyond its retaliation range) also counts as pulled.
    if (tgt.hp < tgt.maxHp && !P.pulled.has(tgt.id)) { P.pulled.add(tgt.id); botStats(m).mobsPulled++; }
    const wake = bossCanWake(camp, lure);
    if (P.standFor !== tgt.id || wake !== P.standWake || P.fightStand) { P.stand = seeingSpot(m, camp, tgt, P.dir, lure); P.standFor = tgt.id; P.standWake = wake; P.fightStand = false; }
  } else if (camp.boss && !bossReflecting(m, camp.boss)) {
    plan.phase = 'boss'; plan.target = camp.boss.id;
    return;
  }
  // Members stand side by side across the ray (by id, so each knows its own place).
  const ids = [...P.members].sort((a, b) => a - b), i = ids.indexOf(p.id), n = ids.length;
  const s = P.stand ?? { x: camp.x + P.dir.x * BC.pull.maxStand * 0.6, z: camp.z + P.dir.z * BC.pull.maxStand * 0.6 };
  let ux = s.x - camp.x, uz = s.z - camp.z;
  const l = Math.hypot(ux, uz) || 1;
  ux /= l; uz /= l;
  const off = (i - (n - 1) / 2) * BC.pull.spread;
  let st = { x: s.x - uz * off, z: s.z + ux * off };
  // Blind at its stand (terrain or a wall between it and the target): try the next spot round the camp.
  const B = BC.blind;
  const turned = () => {
    const turn = B.turns[bot.campTurn ?? B.turns.length - 1] ?? 0;
    const c = Math.cos(turn), sn = Math.sin(turn), dx = st.x - camp.x, dz = st.z - camp.z;
    return { x: camp.x + dx * c - dz * sn, z: camp.z + dx * sn + dz * c };
  };
  plan.stand = turned();
  const there = flat(plan.stand, p.pos) <= BC.arrive * 2;
  // Stuck on the way (a rock, a steep bank): no progress towards the stand for B.stuck s, try the next spot round the camp.
  const ds = flat(plan.stand, p.pos), pr = bot.campProg;
  if (there || !pr || ds < pr.d - B.stuckGain) bot.campProg = { d: ds, at: m.time };
  else if (m.time - pr.at > B.stuck) {
    bot.campTurn = ((bot.campTurn ?? B.turns.length - 1) + 1) % B.turns.length;
    botStats(m).stuckTurns = (botStats(m).stuckTurns ?? 0) + 1;
    plan.stand = turned();
    bot.campProg = { d: flat(plan.stand, p.pos), at: m.time };
  }
  if (!there || bot.seen || bot.tid !== plan.target) bot.campSeenAt = m.time;
  else if (m.time - (bot.campSeenAt ?? m.time) > B.time) {
    bot.campTurn = ((bot.campTurn ?? B.turns.length - 1) + 1) % B.turns.length;
    bot.campSeenAt = m.time;
    plan.stand = turned();
  }
}

/**
 * In the loot phase: the best crate item by the camp, through the bots' usual loot pickup: one it would use, else (with a
 * free pack slot) any, so the camp's loot goes home with the party.
 */
function lootPick(bot, camp) {
  const m = bot.m, inv = m.inventory;
  if (bot.loot || !inv || typeof inv.invOf !== 'function') return;
  const mine = inv.invOf(bot.p), weapons = bot.weapons(), room = mine.pack.includes(null);
  const taken = new Set();
  for (const q of m.players.values()) if (q !== bot.p && q.bot?.loot) taken.add(q.bot.loot.uid); // a teammate went for it
  let best = null, bs = -Infinity;
  for (const c of inv.crates.values()) {
    const d = flat(c, camp);
    if (d > BC.loot.radius) continue;
    let pick = bestCrateItem(c, mine, weapons);
    if (!pick && room) pick = c.items.find((it) => !taken.has(it.uid)) ? { uid: c.items.find((it) => !taken.has(it.uid)).uid, gain: 0 } : null;
    if (!pick || taken.has(pick.uid)) continue;
    const score = pick.gain - d / BOT_LOOT.detour;
    if (score > bs) { bs = score; best = { id: c.id, uid: pick.uid, since: m.time, camp: true }; }
  }
  if (best) bot.loot = best;
}

// ---------------------------------------------------------------- the Lure and nest hunts (N.5c)

/**
 * On each think, after thinkCamp: a hunter at (or near) its stand point in the pull phase lures the mob it is to pull, so
 * only that mob comes and its fight stays away from the ring (or nest). Uses the ordinary action (match.actions.use), so the
 * range, sight, cooldown and every Lure rule apply as for a person. Returns true when it lured.
 */
export function campLure(bot) {
  const m = bot.m, p = bot.p, plan = bot.campPlan;
  if (!plan || plan.phase !== 'pull' || !plan.target || !lureOn(bot) || !m.actions) return false;
  if (plan.stand && flat(plan.stand, p.pos) > BC.lure.nearStand) return false;
  const a = m.combat.resolve(plan.target)?.obj;
  if (!a?.alive || a.ai?.tp || a.ai?.ts) return false;
  if ((m.actions.readyAt(p, LURE_ID) ?? 0) > m.time || m.actions.gcdUntil(p) > m.time || m.actions.casting(p)) return false;
  if (m.lure.check(p, a)) return false;
  if (m.combat.canAttack(p, plan.target, CAMPS.lure.range)) return false; // out of range or sight: shoot it from the stand instead
  const err = m.actions.use(p, LURE_ID, plan.target);
  if (err) { botStats(m).lureRefused++; return false; }
  botStats(m).lures++;
  return true;
}

/**
 * On the bot's hunt cadence (bots.js thinkHunt): a bot hunting a home or flank nest (alone or in the AI commander's party)
 * hunts it like a camp: one party per team and nest ({ site: 'nest', camp: nest id, ... }, the camp party shape), pulling
 * the pack one member at a time from a stand point outside the nest, then the Broodmother. Sets bot.camp, or clears a nest
 * party it no longer belongs to. Not for the centre lair (a team job) nor while guarding.
 */
export function thinkNestLure(bot) {
  const m = bot.m, p = bot.p, h = bot.hunt, st = state(m);
  const want = h && p.alive && !bot.guard && BC.nest.kinds.includes(h.kind) && m.aliens?.nestById?.(h.nest);
  if (!want) { if (bot.camp?.site === 'nest') { bot.camp.members.delete(p.id); bot.camp = null; bot.campPlan = null; } return; }
  const key = `${p.team}:${h.nest}`;
  let P = st.nests.get(key);
  if (P && P.cleared && (!P.members.size || m.aliens.nestById(h.nest).alive)) { st.nests.delete(key); P = null; } // done, or regrown
  if (!P) {
    const n = m.aliens.nestById(h.nest);
    let dx = p.pos.x - n.x, dz = p.pos.z - n.z, l = Math.hypot(dx, dz);
    if (l < 1) { dx = 1; dz = 0; l = 1; }
    P = {
      team: p.team, site: 'nest', camp: n.id, kind: n.kind, x: n.x, z: n.z, dir: { x: dx / l, z: dz / l }, members: new Set(), since: m.time,
      by: h.party ? 'ai' : 'self', pulled: new Set(), cleared: false, lootUntil: 0, stand: null, standFor: null, minSize: 1,
    };
    st.nests.set(key, P);
    botStats(m).nestHunts++;
  }
  if (bot.camp && bot.camp !== P && bot.camp.site === 'nest') bot.camp.members.delete(p.id);
  for (const id of [...P.members]) { const q = m.players.get(id); if (!q?.alive || q.bot?.hunt?.nest !== P.camp) P.members.delete(id); }
  P.members.add(p.id);
  bot.camp = P;
}

// ---------------------------------------------------------------- hooks read by bots.js

/**
 * The next point on a hunter's way to its stand point s: it never cuts through the camp. Farther out than the stand's
 * radius it heads for the circle (straight to s when s is roughly on its side); inside it, it steps out first; on the
 * circle it walks round it a step at a time. Waypoints sit at whole steps of BOT_CAMPS.orbit.step rad round the camp,
 * so the nav grid's flow fields to them are shared and reused.
 */
export function campWaypoint(bot, s) {
  const P = bot.camp, p = bot.p, O = BC.orbit;
  const R = Math.round(flat(s, P)), d = flat(p.pos, P);
  const ap = Math.atan2(p.pos.z - P.z, p.pos.x - P.x), as = Math.atan2(s.z - P.z, s.x - P.x);
  const diff = Math.atan2(Math.sin(as - ap), Math.cos(as - ap));
  if (Math.abs(diff) <= O.direct || flat(p.pos, s) < O.near) return s;
  const at = (a, r) => ({ x: P.x + Math.cos(a) * r, z: P.z + Math.sin(a) * r });
  const aq = Math.round(ap / O.step) * O.step;
  if (d < R - O.slack) return at(aq, R + 2);
  if (d > R + O.slack * 3) return { x: P.x, z: P.z, far: true }; // far off: by the nav grid towards the camp (one shared field)
  return at(aq + Math.sign(diff) * O.step, R + 2);
}

/** Where a camp hunter walks (bots.js goal), or null. */
export function campGoal(bot) {
  const P = bot.camp, plan = bot.campPlan;
  if (!P) return null;
  if (plan?.phase === 'boss' && plan.camp.boss) return { kind: 'point', x: plan.camp.boss.pos.x, z: plan.camp.boss.pos.z, hunt: true, camp: true };
  if (plan?.phase === 'loot') return { kind: 'point', x: P.x, z: P.z, hunt: true, camp: true };
  const s = plan?.stand ?? { x: P.x + P.dir.x * BC.pull.maxStand, z: P.z + P.dir.z * BC.pull.maxStand };
  const w = campWaypoint(bot, s);
  return { kind: 'point', x: w.x, z: w.z, hunt: true, camp: true, stand: w === s, near: !w.far };
}

/** Should perceive() pass over alien a? A reflecting boss always; another camp's mob unless it attacks us or a teammate. */
export function campSkip(bot, a, onMe, onTeam) {
  if (!a.camp) return false;
  if (bossReflecting(bot.m, a)) return true;
  if (CAMPS.evade && a.ai?.state === 'return' && !a.lure) return true; // walking home it takes no damage (N.5c evade)
  if (bot.camp?.camp === a.camp) return false;
  return !onMe && !onTeam;
}

/**
 * A Lure hunter does not shoot the idle mob it means to pull (N.5c): a shot is a loud pull (the ring's assist, the boss's
 * half-ring rule); it waits at its stand for the Lure instead. True = hold fire on target t this tick.
 */
export function campHold(bot, t) {
  const plan = bot.campPlan, a = t?.obj;
  if (a?.camp && CAMPS.evade && a.ai?.state === 'return' && !a.lure) return true; // walking home: shots are wasted (evade)
  if (!plan || plan.phase !== 'pull' || !a || a.id !== plan.target || !lureOn(bot) || !bot.m.lure) return false;
  if (a.ai?.tp || a.ai?.ts || a.lure) return false;
  return !bot.m.lure.check(bot.p, a);
}

/** perceive(): a hunter's target is its plan's (unless an enemy soldier is attacking it). Returns [id, seen] or null. */
export function campTarget(bot, pick) {
  const plan = bot.campPlan;
  if (!plan?.target || (pick && pick[2] === 'player' && bot.threats > 0)) return null;
  const c = bot.m.combat;
  const r = c.resolve(plan.target);
  if (!r || !r.alive) return null;
  return [plan.target, !c.canAttack(bot.p, plan.target, Infinity)];
}

/**
 * A hunter's movement against its camp target (bots.js update), or null for the usual fighting movement:
 * hold its stand point (walk there, then stand still to shoot); a melee hunter closes on a pulled mob near it.
 */
export function campMove(bot, t, edge, held, blocked = null) {
  const plan = bot.campPlan, p = bot.p;
  if (!bot.camp || !plan) return null;
  // The boss with the ring dead: fight it by the camp (backing off would drag it past its leash, home to heal): come
  // within bossFight.radius of the camp and stand to shoot; with the boss on it and too close, run round it (tangentially).
  if (plan?.phase === 'boss' && t?.obj === plan.camp.boss) {
    bot.campKite = bot.campKite && edge < BC.bossFight.kite[1] && t.obj.ai?.tp === p;
    if (!bot.campKite) bot.kiteSide = 0;
    if (isMelee(held)) return null;
    const camp = plan.camp, dc = flat(p.pos, camp);
    if (!bot.campKite && edge < BC.bossFight.kite[0] && t.obj.ai?.tp === p) { bot.campKite = true; botStats(bot.m).kites++; }
    if (bot.campKite) {
      // Straight away from the boss while well inside its leash; farther out, round the camp (dragged past its leash
      // it walks home and heals), on the side the run already goes.
      // A pursuer slower than the runner never catches it on a circle, so beyond kiteFree it circles the camp at kiteRing
      // (the side picked when the run starts and kept), drifting in or out towards the ring.
      const F = BC.bossFight;
      const ax = (p.pos.x - t.pos.x) / (edge || 1), az = (p.pos.z - t.pos.z) / (edge || 1), al = Math.hypot(ax, az) || 1;
      const ox = (p.pos.x - camp.x) / (dc || 1), oz = (p.pos.z - camp.z) / (dc || 1);
      if (!bot.kiteSide) bot.kiteSide = (-oz * ax + ox * az) >= 0 ? 1 : -1;
      const tx = -oz * bot.kiteSide, tz = ox * bot.kiteSide;
      const k = Math.max(0, Math.min(1, (dc - F.kiteFree) / (F.kiteRing - F.kiteFree)));
      const pull = Math.max(-1, Math.min(1, (F.kiteRing - dc) / 10)); // > 0: out towards the ring, < 0: back in
      const wx = ax / al * (1 - k) * 0.9 + (tx + ox * pull * 0.6 + ax / al * 0.25) * k, wz = az / al * (1 - k) * 0.9 + (tz + oz * pull * 0.6 + az / al * 0.25) * k;
      let wl = Math.hypot(wx, wz) || 1, rx = wx / wl, rz = wz / wl;
      // Pinned (a wall, a rock): slide sideways along it for a moment, the other way round.
      const now = bot.m.time, kl = bot.kiteLast;
      if (!kl || flat(kl, p.pos) > F.pinMove) bot.kiteLast = { x: p.pos.x, z: p.pos.z, at: now };
      else if (now - kl.at > F.pinTime) { bot.kiteSide = -(bot.kiteSide || 1); bot.kiteSlideUntil = now + F.slide; bot.kiteLast = { x: p.pos.x, z: p.pos.z, at: now }; }
      if (now < (bot.kiteSlideUntil ?? 0)) return { x: -az / al * bot.kiteSide, z: ax / al * bot.kiteSide, sprint: true };
      // Never a heading that closes on the boss (it cuts the chord of the circle): keep at least F.away of "straight away".
      const dot = rx * ax / al + rz * az / al;
      if (dot < F.away) { const add = F.away - dot + 0.1; rx += ax / al * add * 1.5; rz += az / al * add * 1.5; wl = Math.hypot(rx, rz) || 1; rx /= wl; rz /= wl; }
      return { x: rx, z: rz, sprint: true };
    }
    // Coming in to the camp, unless the boss is already on its way to us (walking at it would only give the gap away).
    if (blocked === 'los') return null; // blind: the usual fighting movement finds a line (walking at the centre can stick on a rock)
    if (dc > BC.bossFight.radius && (t.obj.ai?.tp !== p || dc > BC.bossFight.kiteRing + 8)) {
      const d = dc || 1;
      return { x: (camp.x - p.pos.x) / d, z: (camp.z - p.pos.z) / d, sprint: dc > BC.bossFight.radius + 20 };
    }
    return edge < (WEAPON_COMBAT[held]?.range ?? 30) * 0.9 ? { x: 0, z: 0, sprint: false } : null;
  }
  if (!plan?.stand || siteOf(t?.obj) !== plan.camp.id || (plan.phase !== 'pull' && plan.phase !== 'fight')) return null;
  if (isMelee(held) && edge < BC.meleeEngage) return null;
  if (flat(plan.stand, p.pos) <= BC.arrive) return { x: 0, z: 0, sprint: false };
  const w = campWaypoint(bot, plan.stand), d = flat(w, p.pos) || 1;
  return { x: (w.x - p.pos.x) / d, z: (w.z - p.pos.z) / d, sprint: d > 25 || !!w.far, to: w };
}

/** A hunter's weapon against a camp target: the pistol for a melee fighter pulling from afar; no splash by a reflecting boss. */
export function campWeapon(bot, want, t, edge) {
  const m = bot.m, a = bot.p.arsenal;
  if (!siteOf(t?.obj) || (!t.obj.camp && !bot.camp)) return want;
  const has = (w) => a.items.includes(w) && a.ammo[w] > 0 && a.reloading !== w;
  // A hunter whose primary ran dry (it switched away mid-reload) takes it back out and reloads while the foe is not close.
  const prim = bot.camp ? a.items.find((w) => WEAPONS[w]?.slot === 1 && !SPLASH.has(w) && w !== 'mender' && !isMelee(w)) : null;
  // Running from the boss: let the primary finish its reload (a swap would cancel it and leave it empty).
  if (prim && want === 'pistol' && a.reloading === prim && bot.campKite) return prim;
  if (bot.camp && edge > BC.reloadSafe) {
    if (prim && a.ammo[prim] === 0 && (want === 'pistol' || want === prim)) {
      if (a.cur === prim && a.reloading !== prim) startReload(a, m.time);
      return prim;
    }
  }
  if (bot.camp && isMelee(want) && edge > BC.meleePistol && has('pistol')) return 'pistol';
  if (bot.camp && (WEAPON_COMBAT[want]?.range ?? 0) < edge + 1) { // pulling from afar: the weapon that reaches
    let best = want, br = WEAPON_COMBAT[want]?.range ?? 0;
    for (const w of a.items) {
      const r = WEAPON_COMBAT[w]?.range ?? 0;
      if (w === 'mender' || SPLASH.has(w) || isMelee(w) || !has(w) || r <= br) continue;
      best = w; br = r;
      if (r >= edge + 1) break;
    }
    want = best;
  }
  if (SPLASH.has(want) && splashRisk(m, t.pos)) {
    for (const w of a.items) if (w !== want && !SPLASH.has(w) && w !== 'mender' && !isMelee(w) && has(w)) return w;
  }
  return want;
}

/** Would a blast at pos touch a reflecting camp boss? */
export function splashRisk(m, pos) {
  for (const camp of m.camps?.sites ?? []) {
    const b = camp.boss;
    if (b?.alive && flat(b.pos, pos) < BC.splashSafe + (b.radius ?? 0) && bossReflecting(m, b)) return true;
  }
  return false;
}

/**
 * Steering round live camps for a bot that is not hunting it: inside BOT_CAMPS.avoid.radius of a camp centre the inward
 * part of the wish (wx, wz) turns into a sideways one (more so the deeper it is, fully at avoid.keep), and inside keep it
 * is pushed out too; not when the goal point is inside the radius itself. Returns [wx, wz].
 */
export function campAvoid(bot, wx, wz, goal) {
  const m = bot.m, p = bot.p, A = BC.avoid;
  const x0 = wx, z0 = wz;
  if (!m.camps || Math.hypot(wx, wz) < 0.1 || bot.stuckT >= A.stuck) return [wx, wz]; // pinned between a camp and a cliff: straight past it
  for (const camp of m.camps.sites) {
    if (camp.state !== 'alive' || bot.camp?.camp === camp.id) continue;
    const d = flat(camp, p.pos);
    if (d >= A.radius || (goal && flat(goal, camp) < A.radius)) { if (bot.avoidSide) delete bot.avoidSide[camp.id]; continue; }
    const ox = (p.pos.x - camp.x) / (d || 1), oz = (p.pos.z - camp.z) / (d || 1);
    // Which way round: chosen on the way in and kept (a head-on approach would flip it every tick).
    const sides = (bot.avoidSide ??= {});
    // A route that clearly leads round the other way wins: held against it, the two would cancel and the bot stand still.
    const along = -oz * wx + ox * wz;
    // It changes its mind once per camp (±2), so it cannot pace to and fro.
    if (!sides[camp.id]) sides[camp.id] = along < 0 ? -1 : 1;
    else if (Math.abs(sides[camp.id]) === 1 && along * sides[camp.id] < -A.flip) sides[camp.id] *= -2;
    const side = Math.sign(sides[camp.id]), tx = -oz * side, tz = ox * side;
    const k = Math.min(1, (A.radius - d) / (A.radius - A.keep));
    const inward = wx * ox + wz * oz;
    if (inward < 0) { wx += (tx + ox) * -inward * k; wz += (tz + oz) * -inward * k; }
    if (d < A.keep) { const w = A.push * (1 - d / A.keep); wx += ox * w; wz += oz * w; }
  }
  return Math.hypot(wx, wz) < A.least ? [x0, z0] : [wx, wz]; // the pushes cancelled its walk
}
