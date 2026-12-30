// Soldier bots. They follow their commander's orders over the nav grid's flow fields and fight like a
// person (DESIGN §16.9): pick a target, aim at it and shoot or swing (bot-aim.js), keep the range their weapon likes
// while strafing, and fire actions (match.actions.use: weapon specials, programs and
// utilities, gear and perk actions) when simple per-action triggers hold. They hunt alien nests when their team's
// alien level lags (alone, or in the AI commander's hunting parties), turn on raids marching at their base, blast
// through enemy walls in their way, heal and repair with a Nano Mender, and detour for loot (bot-gear.js). Brood camps
// (N.5b, bot-camps.js): camp parties pull and clear camps, no bot attacks a reflecting camp boss, and bots not hunting
// walk round camps. Kiting (N.2b): ranged bots run from melee foes they can outrun (BOT_KITE).
//
// A bot only decides where it wants to go (wish), whether to sprint or jump, what to target and which actions to
// use. The match moves it with the same physics as a person, and combat.js / actions.js resolve what it does with
// the same code. skill (0..1) scales decision quality: reaction time, how cleverly it picks targets, how promptly
// it uses actions and how well it strafes. Numbers: bots-data.js (combat, actions, hunting), bot-gear.js (gear).

import { REQUISITION } from './perks-data.js';
import { STRUCTURES, WEAPONS, TEAMS, weaponUnlocked } from './data.js';
import { WEAPON_COMBAT } from './combat-data.js';
import { chooseDefaultLoadout } from './default-loadout.js';
import { isMelee, isRanged } from './melee-data.js';
import { tierOfWeapon } from './units-data.js';
import { mayCarry } from './arms-data.js';
import { extraTick } from './bot-extras.js';
import { guardTick, wantsBreak } from './bot-guard.js';
import { LANES } from './lanes-data.js';
import { walkableLine } from './lanes.js';
import { selectWeapon, startReload, magSize } from './arsenal.js';
import { abilityParams } from './items.js';
import {
  BOT_GEAR, BOT_LOOT, BOT_ABILITY as BA, botGearRng, generateGear, bestCrateItem, worstPackItem, equipPlan, itemGain,
} from './bot-gear.js';
import { HOME_ALARM, BOT, TARGETING as TW, STYLE_COMBAT, KEEP, BOT_ACTIONS as BX, BOT_HUNT as BH, BOT_MELEE, BOT_KITE as BK } from './bots-data.js';
import { MODULE_RULES } from './modules-data.js';
import { thinkRedeploy } from './bot-redeploy.js'; // R.1
import { thinkGather } from './bot-gather.js'; // N.6a: gathering ore for the team's flux
import { thinkErrand } from './bot-errands.js'; // §17.26, §17.28: lodestones and wiretaps
import { thinkBuild } from './bot-build.js'; // N.6c: helping to build the team's construction sites
import { thinkVault, vaultGoal } from './bot-vault.js'; // P4.3: banking at the team's Vault
import { actRole, thinkRole, thinkTrip, thinkRecall, tripIgnores, roleKeep, roleGoal, newRoleStats, recalled } from './bot-roles.js'; // N.1d role AI + services trips
import {
  botStats, thinkCampHunt, thinkCamp, campGoal, campSkip, campTarget, campHold, campMove, campWeapon, campAvoid, splashRisk,
  campLure, thinkNestLure,
} from './bot-camps.js'; // N.5b camp hunting, N.5c Lure and one-soldier nests
import { COMBAT } from './combat-data.js';
import { BOT_CAMPS } from './bots-camps-data.js';
import { cmdGoal } from './bot-comms.js'; // N.10b: an accepted team command steers the bot
import { SPRINT_SPEED, JOG_SPEED } from '../constants.js';
import { getRace } from '../races.js';
import { NAV } from './nav-data.js';
import { AI_VISION } from './ai-vision-data.js';
import { intelOf, knows } from './ai-vision.js';
import { aimTick, queueGrenade, crosshair, tossing } from './bot-aim.js';

export const BOT_NAMES = [
  'Vex', 'Rook', 'Sable', 'Juno', 'Kade', 'Orrin', 'Talon', 'Mira', 'Brask', 'Ilya', 'Corvin', 'Nyx',
  'Dax', 'Petra', 'Quill', 'Rhee', 'Soren', 'Tamsin', 'Ulric', 'Wren', 'Yara', 'Zed', 'Calder', 'Fenn',
  'Hollis', 'Ione', 'Jett', 'Kira', 'Lorne', 'Maddox', 'Nova', 'Oskar', 'Pike', 'Riven', 'Sloane', 'Thane',
];

const STYLE_IDS = Object.keys(STYLE_COMBAT);
const BC_ARRIVE = BOT_CAMPS.arrive;
const ENEMY_KINDS = new Set(['player', 'decoy', 'alien', 'structure']);
const flatDist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const hpShare = (o) => (o && o.maxHp > 0 ? o.hp / o.maxHp : 1);

/** match.inventory when it is the full inventory system (tests may stub parts of it), else null. */
const gearInv = (m) => {
  const inv = m.inventory;
  return inv && typeof inv.invOf === 'function' && typeof inv.canEquipNow === 'function' && typeof inv.give === 'function' ? inv : null;
};

/** Does obj (a soldier or an alien) attack from range (a ranged weapon in hand, a spit)? */
const rangedFoe = (o) => !!o && (o.arsenal ? isRanged(o.arsenal.cur) : !!o.def?.spit);

/** Is alien a a raider (no nest, no Brood camp, nobody's brood)? A camp that happens to lie near a beacon is not a raid. */
const isRaider = (a) => !a.nest && !a.camp && !a.parent && a.type !== 'tyrant';

/** Is this bot in its AI commander's assault (commander.js assaultThink)? */
export function assaulting(bot) {
  const T = bot.m.teams[bot.p.team];
  return T.commander === null && !!T.ai?.assault?.members.has(bot.p.id);
}

/** The nest record on the map for a nest id, or null. */
export function nestSite(m, id) {
  return m.map.nests?.find((n) => n.id === id) ?? null;
}

/** Alive nests with their map sites: [{ id, kind, side, x, z, alive }]. */
export function nestSites(m, team = null) {
  if (!m.aliens?.nests) return [];
  const out = [];
  for (const n of m.aliens.nests()) {
    if (team !== null && !knows(m, team, 'nest', n.id)) continue; // U.4: only nests the team has discovered
    const site = nestSite(m, n.id);
    if (site) out.push({ id: n.id, kind: n.kind, side: site.side ?? null, x: site.x, z: site.z, alive: n.alive });
  }
  return out;
}

/** The expected team alien level at match time t (a team below it, or below the other team, lags). */
export const expectedAlienLevel = (t) => 1 + t / BH.levelPace;

/** Does team's alien level lag (below the other team's, or below the expected level for the match time)? */
export function teamLags(m, team) {
  if (!m.perks?.level || (m.threat ?? 1) >= BH.huntThreat || m.lateGame) return false;
  const lvl = m.perks.level(team);
  return lvl < m.perks.level(1 - team) || lvl < Math.min(BH.levelCap, Math.floor(expectedAlienLevel(m.time)));
}

/**
 * Raiders threatening team `team`: aliens without a nest marching on, standing near or attacking its structures.
 * Returns { aliens, x, z } (where to meet them) or null.
 */
export function raidOn(m, team) {
  const list = m.aliens?.list?.() ?? [];
  const own = [];
  for (const s of m.structures.values()) if (s.team === team && s.hp > 0) own.push(s);
  if (!own.length) return null;
  const R2 = BH.raidNear * BH.raidNear;
  const nearOwn = (x, z) => own.some((s) => (s.x - x) ** 2 + (s.z - z) ** 2 < R2);
  const found = [];
  let near = 0, sx = 0, sz = 0, mx = 0, mz = 0, marching = 0;
  for (const a of list) {
    if (!a.alive || !isRaider(a) || a.spare === team || (m.vision && !m.vision.canSee(team, a))) continue; // B.3: only raiders the team sees
    const ai = a.ai;
    const attacking = ai?.ts?.team === team || ai?.tp?.team === team;
    const here = nearOwn(a.pos.x, a.pos.z);
    const coming = !!ai?.march && nearOwn(ai.march.x, ai.march.z);
    if (!attacking && !here && !coming) continue;
    found.push(a);
    if (here || attacking) { near++; sx += a.pos.x; sz += a.pos.z; } else { marching++; mx += ai.march.x; mz += ai.march.z; }
  }
  if (!found.length) return null;
  if (near) return { aliens: found, near, x: sx / near, z: sz / near };
  return { aliens: found, near, x: mx / marching, z: mz / marching };
}

/** A far chase goal for a moving target: snapped to a coarse grid so bots chasing the same area share one flow field. */
function chaseGoal(pos, edge) {
  const s = NAV.botSnap;
  return edge > NAV.botSnapFrom ? { kind: 'point', x: Math.round(pos.x / s) * s, z: Math.round(pos.z / s) * s } : { kind: 'point', x: pos.x, z: pos.z };
}

export class Bot {
  constructor(match, p) {
    this.m = match;
    this.p = p;
    const rnd = match.rnd;
    this.style = STYLE_IDS[Math.floor(rnd() * STYLE_IDS.length)];
    this.skill = Math.max(0.05, Math.min(1, match.skill + (rnd() - 0.5) * 0.35));
    this.wish = { x: 0, z: 0 };
    this.sprint = false;
    this.jump = false;
    this.geared = false;   // generated gear handed out (before the first spawn)
    this.lastMine = -99;
    this.hunt = null;      // { nest, kind, x, z, party } while hunting a nest
    this.guard = null;     // { x, z } while in the AI commander's raid defence
    this.huntT = 0;
    this.camp = null;      // the team's camp party while this bot is in it (bot-camps.js, N.5b)
    this.cmd = null;       // an accepted command { k, x, z, id, from, scope, rec, since, until, arrivedAt } (bot-comms.js, N.10b)
    this.used = {};        // action id → times used (tools/sim.mjs reports them)
    this.lastAt = {};      // action id → match time it was last used
    this.roleStats = newRoleStats(); // role AI counters (bot-roles.js; tools/sim.mjs reports them)
    this.tripAt = -1e9;    // when the last trip to the stronghold services started
    this.reset();
  }

  reset() {
    this.tid = null;          // combat target id (enemy, or a friendly soldier / structure to mend)
    this.tkind = null;        // 'player' | 'decoy' | 'alien' | 'structure' | 'ally' | 'mend'
    this.tscore = 0;
    this.seen = false;        // the target was in line of sight at the last look
    this.seenAt = -99;
    this.forced = null;       // { id, until }: a target set from outside (Taunt)
    this.blocker = null;      // { id, until }: an enemy structure in the way
    this.threats = 0;         // foes attacking this bot (at the last look)
    this.think = 0;
    this.strafe = this.m.rnd() < 0.5 ? 1 : -1;
    this.strafeT = 0;
    this.stuckT = 0;
    this.unstick = 0;
    this.check = { x: this.p.pos.x, z: this.p.pos.z, t: 0 };
    this.wander = null;
    this.loot = null;         // { id: crate, uid, since }
    this.equipAt = null;      // a spawn point to walk to and equip better gear from the pack
    this.lootT = 0;
    this.hurtBy = null;       // { id, at }
    this.rm = null;           // role movement advice (bot-roles.js thinkRole)
    this.errand = null;       // a lodestone or wiretap job { k, since, ... } (bot-errands.js)
    this.gather = null;       // a gather job { phase, seam, since, x, z } (bot-gather.js, N.6a)
    this.gatherOrder = null;  // a gather order { until, from, spot } (bot-comms.js)
    this.build = null;        // a build job { site, since, x, z } (bot-build.js, N.6c)
    this.vault = null;        // a vault job { op, ref, x, z, since, started } (bot-vault.js, P4.3)
    this.trip = null;         // a trip home to the stronghold services (bot-roles.js thinkTrip)
    this.settleUntil = 0;     // standing still until then before a cast (bot-roles.js actRole)
    this.campPlan = null;     // camp hunt plan, recomputed each think (bot-camps.js thinkCamp)
    this.campFlee = null;     // { camp, x, z }: running from a reflecting camp boss
    this.kite = null;         // { x, z, until }: disengaging from a melee foe (N.2b)
    this.kiteNext = 0;       // no new disengage before this time (kiteStep)
  }

  // ---------------------------------------------------------------- the target (compatible views)

  /** The enemy soldier it fights (player id), or null. Setting it from outside (a Taunt) forces it briefly. */
  get target() { return this.tkind === 'player' ? +this.tid.slice(1) : null; }
  set target(id) {
    if (id === null || id === undefined) { if (this.inFight()) this.clearTarget(); return; }
    this.setTid(`p${id}`, 'player');
    if (!this.perceiving) this.forced = { id: `p${id}`, until: this.m.time + BOT.forcedHold };
  }
  /** The enemy decoy it shoots at (bots can't tell it from a soldier), or null. */
  get decoy() { return this.tkind === 'decoy' ? this.tid : null; }
  set decoy(id) {
    if (id === null || id === undefined) { if (this.tkind === 'decoy') this.clearTarget(); return; }
    this.setTid(id, 'decoy');
  }
  /** The alien it fights (alien id), or null. */
  get alien() { return this.tkind === 'alien' ? this.tid : null; }
  /** The structure it attacks or mends (structure id), or null. */
  get structTarget() { return this.tkind === 'structure' || this.tkind === 'mend' ? +this.tid.slice(1) : null; }

  setTid(id, kind, score = 0) { this.tid = id; this.tkind = kind; this.tscore = score; }
  clearTarget() { this.tid = null; this.tkind = null; this.tscore = 0; this.seen = false; }

  /** Ready for a real fight: a gun or ram in the pack, or a melee fighter? */
  armed() { return this.wantsMelee() || !!this.p.arsenal?.items.some((w) => WEAPONS[w]?.slot === 1 && !tierOfWeapon(w) && w !== 'mender' && w !== 'grenade'); }

  /** Fighting an enemy (soldier, decoy, alien or structure)? */
  engaged() { return !!this.tid && ENEMY_KINDS.has(this.tkind); }
  /** Fighting something that fights back (not a structure)? */
  inFight() { return !!this.tid && (this.tkind === 'player' || this.tkind === 'decoy' || this.tkind === 'alien'); }

  /** The enemy it fights: a soldier, an enemy decoy or an alien (objects with pos), or null. */
  enemy() {
    if (!this.inFight()) return null;
    const r = this.m.combat.resolve(this.tid);
    return r && r.alive ? r.obj : null;
  }

  /** Spawning: pick a role and a goal for this life. */
  onSpawn() {
    this.reset();
    const team = this.m.teams[this.p.team];
    const structures = [...this.m.structures.values()].filter((s) => s.team === this.p.team).length;
    this.role = this.m.rnd() < (structures > 6 ? 0.2 : 0.1) ? 'defend' : 'attack';
    if (this.p.arsenal.items.includes('mender') && this.m.rnd() < 0.5) this.role = 'support';
    this.goalBias = this.m.rnd();
    this.scavenger = this.m.rnd() < BOT_LOOT.scavengerChance;
    if (this.hunt && !this.hunt.party) this.hunt = null;
    team.lastSpawnRole = this.role;
  }

  onHurt(attacker) {
    if (!attacker || !attacker.alive || attacker.team === this.p.team) return;
    this.hurtBy = { id: `p${attacker.id}`, at: this.m.time };
    if (!this.inFight()) {
      this.setTid(`p${attacker.id}`, 'player');
      this.seen = true;
      this.seenAt = this.m.time;
      this.think = Math.min(this.think, 0.15 + (1 - this.skill) * 0.2);
    }
  }

  // ---------------------------------------------------------------- gear

  /** Weapons this bot's style carries (weapon mods must fit one). */
  weapons() { return BOT_GEAR.styles[this.style]?.weapons || ['carbine', 'pistol']; }

  /** Before each spawn: the generated gear once, then the best of what it carries into its slots. */
  prepareGear() {
    const m = this.m, inv = gearInv(m);
    if (!inv) return;
    if (!this.geared) {
      this.geared = true;
      const rng = botGearRng(m.seed, this.p.id);
      const items = generateGear(rng, { style: this.style, budget: m.settings?.gearBudget, faction: TEAMS[this.p.team].faction });
      for (const it of items) inv.give(this.p, inv.newItem(it, { found: false }), { equip: true });
    }
    this.sortGear();
  }

  /** Equips the best usable items. Tier 1-2 swaps work anywhere; tier 3+ only at base or dead (refused moves are skipped). */
  sortGear() {
    const inv = gearInv(this.m);
    if (!inv) return;
    for (const mv of equipPlan(inv.invOf(this.p), this.weapons())) inv.equip(this.p, mv.uid, mv.slot, mv.i);
  }

  /** Every BOT_LOOT.think s: keep or pick a crate worth a detour, and equip found gear when allowed. */
  thinkLoot() {
    const m = this.m, p = this.p, inv = gearInv(m);
    if (!inv || !p.alive) { this.loot = null; return; }
    const mine = inv.invOf(p), weapons = this.weapons();
    // Better gear in the pack: equip it at a spawn point (go to a close one first).
    this.equipAt = null;
    this.sortGear();
    if (!inv.canEquipNow(p) && !this.engaged() && equipPlan(mine, weapons).length) {
      let bd = BOT_LOOT.equipDetour;
      for (const s of m.spawnPoints(p.team)) {
        const d = Math.hypot(s.x - p.pos.x, s.z - p.pos.z);
        if (d < bd) { bd = d; this.equipAt = { kind: 'point', x: s.x, z: s.z, loot: true }; }
      }
    }
    if (this.loot) {
      const c = inv.crates.get(this.loot.id);
      const it = c?.items.find((x) => x.uid === this.loot.uid);
      const min = this.loot.camp ? -1 : BOT_LOOT.minGain; // after a camp clear the party takes the loot home (N.5b)
      if (!it || m.time - this.loot.since > BOT_LOOT.giveUp || itemGain(it, mine, weapons) < min) this.loot = null;
    }
    if (this.loot || this.engaged() || p.hp < p.maxHp * BOT_LOOT.minHp) return;
    if (!mine.pack.includes(null) && !worstPackItem(mine, weapons)) return; // full of gear it wants
    let best = null, bs = -Infinity;
    const far = m.teamModules?.(p.team)?.nestReveal > 0 ? MODULE_RULES.deepScan.botDetour : 1; // Deep Scan: the crate is on the map
    for (const c of inv.crates.values()) {
      const d = Math.hypot(c.x - p.pos.x, c.z - p.pos.z);
      if (d > far * (c.kind === 'supply' && this.scavenger ? BOT_LOOT.supplyRange : c.for === p.team ? REQUISITION.bots : BOT_LOOT.detour)) continue; // for: a Supply Drop
      const pick = bestCrateItem(c, mine, weapons);
      if (!pick || pick.gain < BOT_LOOT.minGain) continue;
      if (this.enemyNear(c.x, c.z, BOT_LOOT.safeRadius)) continue;
      const score = pick.gain - d / (far * BOT_LOOT.detour);
      if (score > bs) { bs = score; best = { id: c.id, uid: pick.uid, since: m.time }; }
    }
    this.loot = best;
  }

  enemyNear(x, z, r) {
    for (const q of this.m.players.values()) {
      if (q.alive && q.team !== this.p.team && Math.hypot(q.pos.x - x, q.pos.z - z) < r && this.sees(q)) return true;
    }
    return false;
  }

  /** Does the bot's team see obj (B.3: every enemy read goes through the fog)? */
  sees(o) { return (!this.m.vision || this.m.vision.canSee(this.p.team, o)) && (!this.m.abilities?.isCloaked?.(o) || flatDist(o.pos, this.p.pos) <= BA.cloakSeeRange); }

  /** Picks up the crate item it came for once close enough; drops the worst pack item when full. */
  tryPickup() {
    const m = this.m, p = this.p, inv = gearInv(m);
    const c = inv?.crates.get(this.loot?.id);
    if (!c) { this.loot = null; return; }
    if (Math.hypot(c.x - p.pos.x, c.z - p.pos.z) > BOT_LOOT.reach) return;
    const mine = inv.invOf(p), weapons = this.weapons();
    if (!mine.pack.includes(null)) {
      const it = c.items.find((x) => x.uid === this.loot.uid);
      const worst = worstPackItem(mine, weapons);
      if (!it || !worst || itemGain(it, mine, weapons) <= 0) { this.loot = null; return; }
      inv.drop(p, worst.uid);
    }
    if (inv.pickup(p, c.id, this.loot.uid) === null && this.loot.camp) botStats(m).campLoot++;
    this.loot = null;
    this.sortGear();
  }

  /** Where the crate it wants is, as a nav goal, or null. */
  lootGoal() {
    const c = this.loot && gearInv(this.m)?.crates.get(this.loot.id);
    return c ? { kind: 'point', x: c.x, z: c.z, loot: true } : this.equipAt || null;
  }

  /** Range of its Turret Jack when equipped and ready, else 0. */
  jackRange() {
    const m = this.m, inv = gearInv(m), prog = inv?.programOf(this.p);
    if (!prog || prog.base !== 'program.jack' || !m.abilities || m.abilities.readyAt(this.p) > m.time) return 0;
    return abilityParams(prog).range || 0;
  }

  /** Nearest enemy structure within r of its edge (optionally matching a filter), or null. */
  nearestEnemyStructure(r, filter = null) {
    const p = this.p;
    let best = null, bd = r;
    for (const s of this.m.structures.values()) {
      if (s.team === p.team || (filter && !filter(s))) continue;
      const d = Math.hypot(s.x - p.pos.x, s.z - p.pos.z) - STRUCTURES[s.type].radius;
      if (d < bd && this.sees(s)) { bd = d; best = s; }
    }
    return best;
  }

  /** A finished friendly structure close enough for a repair kit, hurt enough to need it. */
  damagedFriendly() {
    const p = this.p;
    for (const s of this.m.structures.values()) {
      if (s.team !== p.team || s.progress < 1 || s.hp >= s.maxHp * BA.repairHp) continue;
      if (Math.hypot(s.x - p.pos.x, s.z - p.pos.z) - STRUCTURES[s.type].radius < BA.repairReach) return s;
    }
    return null;
  }


  /** A melee fighter? A fixed hash of the id against the share of its profession (else style): the same bot always chooses alike. */
  wantsMelee() {
    if (this.m.extras && !mayCarry('pistol', this.m.extras.who(this.p))) return true;      // no guns for this profession (yet)
    const share = BOT_MELEE.profShare[this.p.prof] ?? BOT_MELEE.styleShare[this.style] ?? 0;
    return ((Math.imul(this.p.id + 1, 2654435761) >>> 0) % 1000) / 1000 < share;
  }

  /** A Breach Ram carrier (when its team can field one)? A fixed hash of the id against its style's share, like wantsMelee. */
  wantsRam() {
    const share = BOT_MELEE.ramShare[this.style] ?? 0;
    return ((Math.imul(this.p.id + 7, 2246822519) >>> 0) % 1000) / 1000 < share;
  }

  chooseLoadout(tech, credits) {
    this.prepareGear();
    const st = STYLE_COMBAT[this.style];
    // The same function people's defaults use (default-loadout.js); the bot adds its style's guns and its melee habit.
    const prefer = this.wantsRam() ? ['ram', ...st.primary] : st.primary;
    return chooseDefaultLoadout({ profession: this.p.prof, tech, credits, prefer, melee: this.wantsMelee(), spare: true, mender: !!st.mender, who: this.m.extras?.who(this.p), grenadeReserve: BOT_MELEE.grenadeReserve });
  }

  pickSpawn(points) {
    if (points.length === 1) return points[0];
    const g = this.goalPoint();
    if (!g || this.role === 'defend') return this.m.teams[this.p.team].stronghold;
    let best = null, bd = Infinity;
    for (const s of points) {
      const d = Math.hypot(s.x - g.x, s.z - g.z);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  // ---------------------------------------------------------------- goals

  /** Is the bot (or its team) defending? */
  defending() {
    return this.role === 'defend' || this.m.teams[this.p.team].order?.kind === 'defend';
  }

  /** Following an attack or move order (not hunting, guarding or holding)? */
  onTheWay() {
    const order = this.m.teams[this.p.team].order;
    if (this.m.aiVision?.errand(this)) return true; // B.3: walking to plant a beacon or scouting: aliens merely near can wait
    return !this.hunt && !this.camp && !this.guard && this.role !== 'defend' && !!order && order.kind !== 'defend';
  }

  /** The enemy soldier at the base (HOME_ALARM.range) nearest to this bot that its team sees, or null. */
  intruder() {
    const m = this.m, p = this.p, home = m.teams[p.team].stronghold, intel = intelOf(m, p.team);
    let best = null, bd = Infinity;
    for (const q of m.players.values()) {
      if (!q.alive || q.team === p.team || q.role !== 'soldier' || Math.hypot(q.pos.x - home.x, q.pos.z - home.z) > HOME_ALARM.range || !intel.sees(q)) continue;
      const d = Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z);
      if (d < bd) { bd = d; best = q; }
    }
    return best;
  }

  /** Did its commander call everyone home (HOME_ALARM)? */
  homeAlarm() { return !!this.m.teams[this.p.team].ai?.homeAlarm; }

  /** An own structure hit in the last few seconds (something is attacking the base). */
  baseHit() {
    const m = this.m;
    if (this.homeAlarm()) return true;
    for (const s of m.structures.values()) if (s.team === this.p.team && m.time - (s.lastHit ?? -99) < 10) return true;
    return false;
  }

  /** Where this bot is trying to go: { kind, x, z, id? } for the nav grid. */
  goal() {
    const m = this.m, p = this.p, team = m.teams[p.team];
    const order = team.order;
    const cg = cmdGoal(this); // N.10b: a command it accepted comes first
    if (cg) return cg;
    if (assaulting(this) && order) return this.orderGoal(order); // M.4: the team goes for the enemy stronghold together
    const vg = m.aiVision?.goal(this); // B.3: a scouting trip, a beacon to plant or an enemy beacon to hunt
    if (vg) return vg;
    if (this.guard) return { kind: 'point', x: this.guard.x, z: this.guard.z, guard: true };
    const camp = this.camp && !(order?.kind === 'defend' && this.baseHit()) ? campGoal(this) : null;
    if (camp) return camp;
    const hunting = this.hunt && !(order?.kind === 'defend' && this.baseHit());
    if (hunting) return { kind: 'point', x: this.hunt.x, z: this.hunt.z, hunt: true };
    const fg = !this.homeAlarm() && m.fields?.botGoal(this); // P3.2: an announced or open Control Field window it answers
    if (fg) return fg;
    if (this.role === 'defend' || (order && order.kind === 'defend')) {
      const foe = this.homeAlarm() && this.intruder(); // M.4: at the attacker, not at the middle of the building it stands behind
      if (foe) return { kind: 'point', x: foe.pos.x, z: foe.pos.z };
      const hurt = [...m.structures.values()].filter((s) => s.team === p.team && m.time - s.lastHit < 10);
      const near = hurt.sort((a, b) => b.lastHit - a.lastHit)[0];
      if (near) return { kind: 'point', x: near.x, z: near.z };
      if (order && order.kind === 'defend') return { kind: 'point', x: order.x, z: order.z };
      return this.patrolPoint();
    }
    if (order) return this.orderGoal(order);
    // No orders: raid the enemy's nearest outpost or go for the throat (U.4: the stronghold only once discovered, else search for it).
    const intel = intelOf(m, p.team), enemy = intel.enemyBase() && m.teams[1 - p.team].stronghold;
    if (this.goalBias < 0.4) {
      let best = null, bd = Infinity;
      for (const s of intelOf(m, p.team).structures()) { // B.3: what the team has seen, not the full state
        if (s.type !== 'extractor' && s.type !== 'beacon') continue;
        const d = Math.hypot(s.x - p.pos.x, s.z - p.pos.z);
        if (d < bd) { bd = d; best = s; }
      }
      if (best) return m.structures.has(best.id) && this.sees(m.structures.get(best.id)) ? { kind: 'structure', id: best.id, x: best.x, z: best.z } : { kind: 'point', x: best.x, z: best.z };
    }
    if (enemy && m.structures.has(enemy.id)) return { kind: 'structure', id: enemy.id, x: enemy.x, z: enemy.z };
    const sp = intel.searchPoint();
    if (sp) return { kind: 'point', x: sp.x, z: sp.z };
    return null;
  }

  /** The commander's order as a goal. */
  orderGoal(order) {
    const s = order.sid ? this.m.structures.get(order.sid) : null;
    return s ? { kind: 'structure', id: s.id, x: s.x, z: s.z } : { kind: 'point', x: order.x, z: order.z };
  }

  goalPoint() { return this.goal(); }

  patrolPoint() {
    const m = this.m;
    if (!this.wander || m.time > this.wander.until) {
      const own = [...m.structures.values()].filter((s) => s.team === this.p.team);
      const s = own[Math.floor(m.rnd() * own.length)] || m.teams[this.p.team].stronghold;
      const a = m.rnd() * Math.PI * 2, r = 12 + m.rnd() * 20;
      this.wander = { x: s.x + Math.sin(a) * r, z: s.z + Math.cos(a) * r, until: m.time + 15 + m.rnd() * 15 };
    }
    return { kind: 'point', x: this.wander.x, z: this.wander.z };
  }

  // ---------------------------------------------------------------- hunting (P2.8)

  /** Every BOT_HUNT.think s: pick a hunt (pickHunt), then hunt a home or flank nest with the Lure like a camp (N.5c). */
  thinkHunt() {
    this.pickHunt();
    if (!this.camp || this.camp.site === 'nest') thinkNestLure(this);
  }

  /** Join the AI commander's hunting party, hunt a home nest when idle and behind, or stop. */
  pickHunt() {
    const m = this.m, p = this.p, team = m.teams[p.team];
    if (!m.aliens || !p.alive) return;
    if (this.cmd) { this.hunt = null; this.guard = null; this.camp = null; return; } // N.10b: following a command
    const ai = team.commander === null ? team.ai : null;
    const def = ai?.defence;
    this.guard = def && def.members.has(p.id) ? { x: def.x, z: def.z } : null;
    if (this.guard) return;
    if (assaulting(this)) { this.hunt = null; this.camp = null; return; }
    const party = ai?.party;
    if (party && party.members.has(p.id)) {
      this.hunt = { nest: party.nest, kind: party.kind, x: party.x, z: party.z, party: true };
      return;
    }
    if (this.hunt?.party) this.hunt = null;
    thinkCampHunt(this); // N.5b: the team's camp party (or one of its own making)
    if (this.camp) { this.hunt = null; return; }
    const sites = nestSites(m, p.team);
    if (this.hunt) {
      const n = sites.find((s) => s.id === this.hunt.nest);
      const left = (m.aliens.list() ?? []).some((a) => a.nest === this.hunt.nest && flatDist(a.pos, this.hunt) < BH.done);
      if (!n || (!n.alive && !left) || hpShare(p) < BH.selfHp * 0.5) this.hunt = null;
      return;
    }
    // Idle (no orders, or holding with nothing attacking the base), healthy and the team's alien level lags.
    const order = team.order;
    const idle = (!order || (order.kind === 'defend' && !this.baseHit())) && this.role !== 'support' && !this.engaged();
    if (!idle || m.time < BH.minTime || hpShare(p) < BH.selfHp || !m.perks?.level || !this.armed()) return;
    if (!teamLags(m, p.team)) return;
    let hunters = 0;
    for (const q of m.players.values()) if (q.team === p.team && q.bot?.hunt && !q.bot.hunt.party) hunters++;
    if (hunters >= BH.selfHunters) return;
    let best = null, bd = Infinity;
    for (const n of sites) {
      if (!n.alive || n.side !== p.team || !BH.selfKinds.includes(n.kind)) continue;
      const d = flatDist(n, p.pos);
      if (d < bd) { bd = d; best = n; }
    }
    if (best) this.hunt = { nest: best.id, kind: best.kind, x: best.x, z: best.z, party: false };
  }

  /** Truly wedged: hop 3 m, the first way round from angle `a` that does not land up a lane cliff. */
  hopFree(a) {
    const m = this.m, p = this.p;
    for (let k = 0; k < 8; k++) {
      const x = p.pos.x + Math.sin(a + k * Math.PI / 4) * 3, z = p.pos.z + Math.cos(a + k * Math.PI / 4) * 3;
      if (m.terrain.wallDepth(x, z) > LANES.block) continue;
      p.pos.x = x; p.pos.z = z; p.pos.y = m.terrain.heightAt(x, z) + 0.5;
      return;
    }
  }

  // ---------------------------------------------------------------- per tick

  update(dt) {
    const m = this.m, p = this.p, c = m.combat;
    this.think -= dt;
    if (this.think <= 0) {
      this.think = BOT.think[0] + m.rnd() * BOT.think[1] + (1 - this.skill) * BOT.thinkSlow;
      thinkCamp(this);
      campLure(this); // N.5c: a hunter at its stand point lures the mob it pulls
      this.perceive();
      thinkRole(this);
      thinkErrand(this);
      thinkGather(this);
      thinkBuild(this);
      thinkVault(this);
      if (this.trip) thinkTrip(this);
      if (m.rnd() < BOT.actChance[0] + this.skill * BOT.actChance[1]) this.act();
    }
    this.huntT -= dt;
    if (this.huntT <= 0) { this.huntT = BH.think; this.thinkHunt(); thinkTrip(this); thinkRecall(this); thinkRedeploy(this); }
    this.lootT -= dt;
    if (this.lootT <= 0) { this.lootT = BOT_LOOT.think; this.thinkLoot(); }
    this.jump = false;
    this.sprint = false;
    const casting = m.actions?.casting(p) ?? (m.redeploy?.channeling(p) ? { id: 'redeploy' } : m.vault?.channeling(p) ? { id: 'vault' } : null); // R.1 / P4.3: stands still while redeploying or at the Vault

    // What to fight (or mend), with what, and how far from it to stand.
    let t = this.tid ? c.resolve(this.tid) : null;
    if (t && !t.alive) { this.clearTarget(); t = null; }
    if (t && tripIgnores(this, t)) t = null; // going home to the services: only fight back
    const parry = casting ? null : guardTick(this);   // an enemy's blow is coming and the guard answers it (bot-guard.js)
    if (!casting && !parry && t) extraTick(this, t, dt);       // its profession's extra (bot-extras.js)
    let wx = 0, wz = 0, faceTo = null, avoidGoal = null;
    if (t) {
      avoidGoal = t.pos;
      const friendly = this.tkind === 'ally' || this.tkind === 'mend';
      const isStruct = t.kind === 'structure';
      const radius = isStruct ? STRUCTURES[t.obj.type].radius : 0;
      const d = flatDist(t.pos, p.pos), edge = d - radius;
      let want = friendly ? 'mender' : this.weaponFor(d, t.kind, t.obj);
      if (!friendly) want = campWeapon(this, want, t, edge); // N.5b: pistol pulls, no splash by a reflecting boss
      if (!casting && want && p.arsenal.cur !== want && !tossing(this)) selectWeapon(p.arsenal, want, m.time);
      const held = p.arsenal.cur;
      let keep;
      if (friendly) keep = isStruct ? KEEP.vsStructure.mender + 1 : KEEP.mender;
      else if (isStruct) {
        keep = KEEP.vsStructure[held] ?? KEEP.vsStructure.carbine;
        if (this.chargeReady) keep = Math.min(keep, KEEP.charge);
        const jack = STRUCTURES[t.obj.type].turret ? this.jackRange() : 0;
        if (jack > 0) keep = Math.min(keep, jack * BA.jackApproach);
      } else keep = KEEP[held] ?? KEEP.carbine;
      if (!friendly) keep = roleKeep(this, keep, t);
      keep = Math.min(keep, (WEAPON_COMBAT[held]?.range ?? 30) * 0.9);
      faceTo = t.pos;
      if (!casting) {
        const blocked = c.canAttack(p, this.tid, WEAPON_COMBAT[held]?.range ?? 30);
        const dx = (t.pos.x - p.pos.x) / (d || 1), dz = (t.pos.z - p.pos.z) / (d || 1);
        const retreat = this.retreating() || !!this.rm?.retreat;
        let fwd = 0;
        const cm = !friendly && !retreat ? campMove(this, t, edge, held, blocked) : null; // a camp hunter holds its stand point
        const kite = !friendly && !retreat && !cm && !isStruct ? this.kiteStep(t, edge, held) : null; // N.2b disengage
        if (cm) {
          const step = cm.to ? this.steer(cm.to.x, cm.to.z, cm.to.far) : null;
          wx = step ? step.x : cm.x; wz = step ? step.z : cm.z;
          this.sprint = cm.sprint;
        } else if (kite) {
          wx = kite.x; wz = kite.z;
          this.sprint = true;
        } else if (retreat) {
          const home = m.teams[p.team].stronghold;
          const step = home ? this.navStep({ kind: 'point', x: home.x, z: home.z }) : null;
          if (step) { wx = step.x; wz = step.z; } else { wx = -dx; wz = -dz; }
          this.sprint = !this.seen;
        } else {
          const band = isMelee(held) ? BOT.meleeBand : BOT.keepBand;
          if (blocked === 'los' || edge > keep + band) fwd = 1;
          else if (edge < keep - band) fwd = -BOT.backOff;
          if (fwd > 0 && (edge > keep + 20 || blocked === 'los')) {
            // Far, or out of sight: go by the nav grid rather than straight at it.
            const step = this.navStep(isStruct ? { kind: 'structure', id: t.obj.id, x: t.pos.x, z: t.pos.z } : chaseGoal(t.pos, edge));
            if (step) { wx = step.x; wz = step.z; } else { wx = dx; wz = dz; }
            this.sprint = edge > keep + 30 && !this.threats;
          } else {
            // In range: strafe or circle, closing in or backing off to the wanted range.
            this.strafeT -= dt;
            if (this.strafeT <= 0) {
              this.strafeT = BOT.strafeFlip[0] + m.rnd() * BOT.strafeFlip[1];
              this.strafe = -this.strafe;
              if (m.rnd() < BOT.jumpChance * this.skill) this.jump = true;
            }
            const s = friendly && isStruct ? 0 : this.strafe * (BOT.strafe[0] + this.skill * BOT.strafe[1]) * (friendly ? 1 : this.rm?.strafe ?? 1);
            wx = dx * fwd - dz * s;
            wz = dz * fwd + dx * s;
            const l = Math.hypot(wx, wz);
            const mag = Math.max(Math.abs(fwd), Math.abs(s));
            if (l > 1e-3) { wx = wx / l * mag; wz = wz / l * mag; }
            const an = friendly ? null : this.rm?.anchor; // a tank stepping between an ally and its attacker
            const ad = an ? Math.hypot(an.x - p.pos.x, an.z - p.pos.z) : 0;
            if (ad > 1.5) { wx = (an.x - p.pos.x) / ad; wz = (an.z - p.pos.z) / ad; }
          }
        }
      }
    } else {
      if (!casting && !p.arsenal.reloading && !tossing(this)) {
        if (p.arsenal.cur && p.arsenal.ammo[p.arsenal.cur] === 0) startReload(p.arsenal, m.time);
        else {
          const dry = p.arsenal.items.find((w) => WEAPONS[w]?.slot === 1 && p.arsenal.ammo[w] === 0);
          if (dry) { selectWeapon(p.arsenal, dry, m.time); startReload(p.arsenal, m.time); }
        }
      }
      const g = vaultGoal(this) || roleGoal(this, this.lootGoal(), () => this.goal());
      avoidGoal = g;
      if (g && !casting) {
        const step = g.camp && g.near ? null : this.navStep(g); // camp waypoints steer by line of sight (steer)
        const dist = Math.hypot(g.x - p.pos.x, g.z - p.pos.z);
        if (g.loot && dist < 9) {
          // Walk onto the crate and pick it up.
          wx = (g.x - p.pos.x) / (dist || 1); wz = (g.z - p.pos.z) / (dist || 1);
          if (dist < BOT_LOOT.reach) this.tryPickup();
        } else if (g.camp && g.stand && dist < BC_ARRIVE) {
          // A camp hunter at its stand point: stand still (it shoots from here).
        } else if (g.camp && g.near) {
          // Round the camp to it (campWaypoint): straight while nothing is in the way.
          const st = this.steer(g.x, g.z);
          if (st) { wx = st.x; wz = st.z; }
          this.sprint = dist > 25;
        } else if (dist < (g.trip || g.beacon || g.vault || g.errand || (g.gather || g.field !== undefined) ? 2 : 9) && g.kind === 'point') { // a trip home walks right up to the services (B.3: and a beacon spot)
          // Arrived: hold around the spot.
          this.strafeT -= dt;
          if (this.strafeT <= 0) { this.strafeT = 1.5 + m.rnd() * 3; this.idleDir = m.rnd() * Math.PI * 2; this.idleMove = m.rnd() < 0.5; }
          if (this.idleMove && !g.gather && !g.vault && !g.errand) { wx = Math.sin(this.idleDir) * 0.5; wz = Math.cos(this.idleDir) * 0.5; }
        } else if (step) {
          wx = step.x; wz = step.z;
          this.sprint = dist > 40 || (!!this.rm?.lead && dist > this.rm.lead); // a tank leads the push
        } else {
          const d = dist || 1;
          wx = (g.x - p.pos.x) / d; wz = (g.z - p.pos.z) / d;
          this.sprint = dist > 40;
        }
      }
    }

    // N.5b: run from a reflecting camp boss; keep out of camps it is not hunting.
    const fl = this.campFlee;
    if (fl && !casting) {
      const fd = Math.hypot(fl.x - p.pos.x, fl.z - p.pos.z);
      const step = fd > 1 ? this.steer(fl.x, fl.z) : null; // round walls (outpost surrounds)
      if (fd > 1) { wx = step ? step.x : (fl.x - p.pos.x) / fd; wz = step ? step.z : (fl.z - p.pos.z) / fd; this.sprint = true; }
    } else if (!this.camp && !casting) [wx, wz] = campAvoid(this, wx, wz, avoidGoal);

    // Stuck? Jump and sidestep for a moment.
    this.check.t += dt;
    if (this.check.t > 1) {
      const moved = Math.hypot(p.pos.x - this.check.x, p.pos.z - this.check.z);
      const wanted = Math.hypot(wx, wz) > 0.3;
      this.stuckT = wanted && moved < 1.2 ? this.stuckT + 1 : 0;
      if (this.stuckT >= 2) { this.unstick = 0.8; this.strafe = -this.strafe; this.jump = true; }
      if (this.stuckT >= 6) {
        this.hopFree(m.rnd() * Math.PI * 2);
        this.stuckT = 0;
      }
      this.check = { x: p.pos.x, z: p.pos.z, t: 0 };
    }
    if (this.unstick > 0 && !casting) {
      this.unstick -= dt;
      const l = Math.hypot(wx, wz) || 1;
      const sx = -wz / l * this.strafe, sz = wx / l * this.strafe;
      wx = wx * 0.3 + sx; wz = wz * 0.3 + sz;
    }
    if (this.sprint && m.stamina && !m.stamina.botMay(p)) this.sprint = false; // N.7: bots obey the stamina meter (no free sprint)
    if (casting || this.settleUntil > m.time) { wx = 0; wz = 0; this.jump = false; this.sprint = false; } // stand still while casting (or about to)
    const l = Math.hypot(wx, wz);
    this.wish.x = l > 1 ? wx / l : wx;
    this.wish.z = l > 1 ? wz / l : wz;

    // Face the target (the upper body in combat), else where it walks: programs without a target go that way.
    let yaw = p.yaw;
    if (parry) faceTo = parry.pos;
    if (faceTo) yaw = Math.atan2(-(faceTo.x - p.pos.x), -(faceTo.z - p.pos.z));
    else if (Math.hypot(this.wish.x, this.wish.z) > 0.2) yaw = Math.atan2(-this.wish.x, -this.wish.z);
    const turn = (3.5 + this.skill * 6) * dt;
    const dyaw = Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw));
    p.yaw += Math.max(-turn, Math.min(turn, dyaw));
    p.pitch += Math.max(-turn, Math.min(turn, -p.pitch));

    // The target it picked is the one its actions, its pet and the team read (combat.js); its shots and swings go through
    // match.aim.fire like a person's.
    if (casting || parry) return;
    const tid = t ? this.tid : null;
    if (tid !== c.targetOf(p)) c.setTarget(p, tid);
    if (tid && !campHold(this, t)) aimTick(this, dt);
  }

  // ---------------------------------------------------------------- kiting (N.2b)

  /** Is target t a melee fighter this bot can outrun (a soldier with a melee weapon in hand, a melee alien)? */
  meleeFoe(t) {
    const o = t?.obj;
    if (!o) return false;
    const mine = SPRINT_SPEED * getRace(this.p.race).speed * BK.outrun;
    if (t.kind === 'player') return isMelee(o.arsenal?.cur) && JOG_SPEED * getRace(o.race).speed < mine;
    const def = o.def;
    return !!def?.melee && !def.spit && def.speed > 0 && def.speed < mine;
  }

  /**
   * A ranged bot with a melee foe inside BOT_KITE.min: the direction to run ({ x, z, until }), or null. It runs until the
   * foe is BOT_KITE.resume m off or BOT_KITE.run s pass, then fights for BOT_KITE.hold s before it may run again. The direction: within
   * ±spread of straight away, preferring a spot partly hidden from the foe (combat.js cover rule) it can walk to straight.
   */
  kiteStep(t, edge, held) {
    const m = this.m, p = this.p, now = m.time;
    if (this.kite) {
      if (edge >= BK.resume || now >= this.kite.until || !this.meleeFoe(t)) { this.kite = null; this.kiteNext = now + BK.hold; return null; }
      return this.kite;
    }
    const min = BK.min[held] ?? 0;
    if (!min || edge >= min || !isRanged(held) || now < this.kiteNext || !this.meleeFoe(t)) return null;
    let ax = p.pos.x - t.pos.x, az = p.pos.z - t.pos.z;
    const l = Math.hypot(ax, az) || 1;
    ax /= l; az /= l;
    const fh = t.kind === 'player' ? getRace(t.obj.race).height : t.obj.height ?? 1.5;
    const eye = [t.pos.x, t.pos.y + fh * 0.9, t.pos.z];
    const me = [p.pos.x, p.pos.y + 1, p.pos.z], ph = getRace(p.race).height;
    let best = null, bs = -Infinity;
    for (let i = 0; i < BK.dirs; i++) {
      const off = BK.dirs > 1 ? -BK.spread + (2 * BK.spread * i) / (BK.dirs - 1) : 0;
      const c = Math.cos(off), s = Math.sin(off);
      const dx = ax * c - az * s, dz = ax * s + az * c;
      const x = p.pos.x + dx * BK.probe, z = p.pos.z + dz * BK.probe;
      const idx = m.nav?.cellOf(x, z) ?? -1;
      if (Math.hypot(x, z) > m.map.radius - 60 || (m.nav && (idx < 0 || !Number.isFinite(m.nav.base[idx])))) continue;
      const y = m.terrain.heightAt(x, z);
      if (!m.los(me, [x, y + 1, z])) continue; // something in the way: not a straight run
      const cover = [...COMBAT.coverHeights, COMBAT.aimHeight].some((f) => !m.los(eye, [x, y + ph * f, z]));
      const sc = c + (cover ? BK.coverBonus : 0);
      if (sc > bs) { bs = sc; best = { x: dx, z: dz, cover }; }
    }
    if (!best) best = { x: ax, z: az, cover: false };
    this.kite = { x: best.x, z: best.z, until: now + BK.run };
    const st = botStats(m);
    st.kites++;
    if (best.cover) st.kiteCover++;
    return this.kite;
  }

  /** Low on health with a foe on it: fall back towards the stronghold (still shooting while in range). */
  retreating() {
    const p = this.p, st = STYLE_COMBAT[this.style];
    if (this.cmd?.k === 'retreat' && this.inFight()) return true; // N.10b: told to fall back
    if (!this.inFight() || hpShare(p) >= st.retreatHp) return false;
    if (!this.threats && !(this.hurtBy && this.m.time - this.hurtBy.at < BOT.retreatThreat)) return false;
    return !(this.hunt?.party || this.camp) || hpShare(p) < st.retreatHp * 0.6;
  }

  /**
   * A step towards (x, z): straight while the way is clear (a line-of-sight test, kept for half a second), else by the nav
   * grid. `nav`: always by the nav grid. Saves flow fields (the grid caches only a few) for goals that change often.
   */
  steer(x, z, nav = false) {
    const m = this.m, p = this.p;
    // Lane maps: a goal up in the highland is walked to at the nearest walkable ground below it.
    if (m.terrain.lanes && !m.terrain.walkable(x, z, -LANES.block)) {
      let g = this.steerGoal;
      if (!g || g.x0 !== x || g.z0 !== z) g = this.steerGoal = { x0: x, z0: z, ...m.terrain.lanes.snap(x, z, 1) };
      x = g.x; z = g.z;
    }
    const dx = x - p.pos.x, dz = z - p.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.5) return null;
    const straight = { x: dx / d, z: dz / d };
    if (!nav) {
      let c = this.steerLos;
      if (!c || c.x !== x || c.z !== z || m.time - c.at > 0.5) {
        const y = m.terrain.heightAt(x, z);
        c = this.steerLos = { x, z, at: m.time, ok: d < 6 || (m.los([p.pos.x, p.pos.y + 1, p.pos.z], [x, y + 1, z]) && this.walkableLine(x, z)) };
      }
      if (c.ok) return straight;
    }
    return this.navStep({ kind: 'point', x, z }) ?? straight;
  }

  /** Lane maps: does the straight line from the bot to (x, z), d m long, stay on walkable ground (below the cliff foot)? */
  walkableLine(x, z) {
    return walkableLine(this.m.terrain, this.p.pos.x, this.p.pos.z, x, z, BOT.lineStep);
  }


  navStep(goal) {
    const m = this.m, p = this.p;
    const f = m.nav.fieldBudgeted(p.team, goal, m.time); // over the per-tick build budget: a stale field, or none (the caller heads straight)
    const nx = f && m.nav.next(f, p.pos.x, p.pos.z);
    if (!nx) return null;
    // An enemy structure in the way: shoot through it.
    const owner = m.nav.owner[nx.idx];
    if (owner >= 0 && m.nav.ownerTeam[nx.idx] !== p.team) {
      const s = m.structures.get(owner);
      if (s) {
        this.blocker = { id: s.id, until: m.time + 3 };
        if (!this.tid) this.setTid(`s${s.id}`, 'structure');
      }
    }
    const dx = nx.x - p.pos.x, dz = nx.z - p.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.5) return null;
    return { x: dx / d, z: dz / d };
  }

  /** Best weapon carried for a target of kind ('player'|'entity'|'structure') at distance d. */
  weaponFor(d, kind, obj = null) {
    const a = this.p.arsenal, items = a.items, ammo = a.ammo;
    const has = (w) => items.includes(w) && ammo[w] > 0 && a.reloading !== w;
    // Keep a reloading primary in hand when the foe is not close (switching cancels the reload).
    if (a.reloading && a.reloading === a.cur && a.cur !== 'pistol' && WEAPONS[a.cur]?.slot === 1 && d > 10) return a.cur;
    // N.2b: a hurt melee fighter draws its pistol on a ranged foe it cannot close on.
    if (kind !== 'structure' && d > BOT_MELEE.pistolBeyond && hpShare(this.p) < BOT_MELEE.pistolHp && has('pistol')
      && rangedFoe(obj)) return 'pistol';
    // The unit's own weapon: always for a melee fighter, for the others when the foe is upon them.
    const own = items.find(tierOfWeapon), melee = this.wantsMelee();
    if (own && kind !== 'structure' && (melee || d < BOT_MELEE.bladeUse)) return own;
    if (kind === 'structure') {
      if (has('ram')) return 'ram';
      if (has('launcher')) return 'launcher';
      if (has('scatter') && d < KEEP.scatterUse) return 'scatter';
    } else {
      if (has('scatter') && d < KEEP.scatterUse) return 'scatter';
      if (has('rail') && d > KEEP.railUse) return 'rail';
      if (has('launcher') && d > KEEP.launcherUse[0] && d < KEEP.launcherUse[1]) return 'launcher';
    }
    for (const w of items) if (w !== 'mender' && w !== 'grenade' && w !== 'ram' && !tierOfWeapon(w) && WEAPONS[w].slot === 1 && has(w)) return w;
    if (own && melee) return own;
    if (has('pistol')) return 'pistol';
    if (own && a.reserve && !a.reloading) return own;
    return items.includes(a.cur) && a.cur !== 'mender' && a.cur !== 'grenade' ? a.cur : own ?? 'pistol';
  }

  // ---------------------------------------------------------------- looking around

  /** Is foe (a soldier or an alien) attacking soldier q? */
  attacks(foe, q) {
    if (foe.kind === 'alien') return foe.ai?.tp === q;
    const c = this.m.combat;
    return c.engagedOf(foe) === `p${q.id}`;
  }

  /** Looks around and picks the target: the best-scoring enemy in sight, a hurt ally to heal, or a structure. */
  perceive() {
    const m = this.m, p = this.p, c = m.combat, now = m.time;
    const st = STYLE_COMBAT[this.style], W = st.weights;
    const w = (k) => (TW.base[k] ?? TW[k]) + (W[k] ?? 0);
    const smart = TW.smart[0] + this.skill * TW.smart[1];
    const noise = () => (m.rnd() - 0.5) * TW.noise * (1 - this.skill);
    const view = (st.view ?? BOT.view) * (BOT.viewSkill[0] + this.skill * BOT.viewSkill[1]);
    const ab = m.abilities;
    const myId = `p${p.id}`;
    const cands = [];
    this.threats = 0;
    const sees = (o) => !m.vision || m.vision.canSee(p.team, o); // B.1: bots see through the team's fog like people

    // A taunt (or any target set from outside) wins while it lasts.
    if (this.forced && this.forced.until > now) {
      const r = c.resolve(this.forced.id);
      if (r && r.alive && r.team !== p.team) {
        this.setTid(this.forced.id, r.kind === 'player' ? 'player' : 'decoy', 1e6);
        this.seen = !c.canAttack(p, this.tid, Infinity);
        if (this.seen) this.seenAt = now;
        return;
      }
    }
    this.forced = null;

    // Enemy soldiers (cloaked ones only very close).
    for (const q of m.players.values()) {
      if (!q.alive || q.team === p.team || q.role !== 'soldier') continue;
      const d = flatDist(q.pos, p.pos);
      if (d > view || (ab?.isCloaked(q) && d > BA.cloakSeeRange) || !sees(q)) continue;
      const tid = c.engagedOf(q);
      const onMe = tid === myId;
      if (onMe) this.threats++;
      const onTeam = !onMe && !!tid && c.resolve(tid)?.team === p.team;
      const ar = WEAPON_COMBAT[q.arsenal?.cur]?.threat ?? 10;
      let s = w('player') - d * TW.dist + smart * (w('lowHp') * (1 - hpShare(q)) + (q.arsenal?.items.includes('mender') ? w('healer') : 0) + ar * TW.ar);
      if (onMe) s += w('threat');
      if (onTeam) s += TW.teamThreat;
      cands.push([s, `p${q.id}`, 'player']);
    }
    // Enemy decoys look like soldiers.
    if (ab) for (const dc of ab.decoys()) {
      if (dc.team === p.team || (m.vision && !m.vision.visibleTo(p.team, dc.x, dc.z))) continue;
      const d = Math.hypot(dc.x - p.pos.x, dc.z - p.pos.z);
      if (d < view) cands.push([w('player') - d * TW.dist + smart * 10 * TW.ar, dc.id, 'decoy']);
    }
    // Aliens: the ones coming at us, our base or our team, the nest we hunt, and raiders when defending.
    const aliens = [...(m.aliens?.list?.() ?? []), ...(m.tamer?.against(p.team) ?? [])];
    if (aliens.length) {
      const team = m.teams[p.team];
      const order = team.order;
      const hold = this.guard ?? (this.defending() && order?.kind === 'defend' ? order : null);
      const raidIds = team.commander === null ? team.ai?.raid?.ids : null;
      const watch = this.role === 'defend' || !!hold;
      const onTheWay = this.onTheWay();
      const huntLair = this.hunt?.kind === 'lair';
      const lair = new Set((m.map.nests ?? []).filter((n) => n.kind === 'lair').map((n) => n.id));
      for (const a of aliens) {
        if (!a.alive || a.targetable === false || a.dormant || !sees(a)) continue;
        const d = flatDist(a.pos, p.pos);
        const ai = a.ai;
        const onMe = ai?.tp === p;
        if (a.spare === p.team && !onMe) continue; // it follows our scent: no shot at it (§17.30)
        if (onMe && d < view) this.threats++;
        if (!huntLair && !onMe && (a.type === 'tyrant' || lair.has(a.nest))) continue; // the centre lair is left asleep in passing (M.4)
        if (a.camp && campSkip(this, a, onMe, !onMe && (ai?.tp?.team === p.team || ai?.ts?.team === p.team))) continue; // N.5b
        const hunted = !!this.hunt && a.nest === this.hunt.nest;
        const raider = isRaider(a);
        // On the way somewhere, only aliens on a teammate or a structure close by are worth stopping for.
        const buddy = !onTheWay || (ai?.tp ? flatDist(ai.tp.pos, p.pos) < TW.buddy : ai?.ts ? flatDist(ai.ts, p.pos) < TW.buddy * 1.6 : false);
        const onTeam = !onMe && buddy && (ai?.tp?.team === p.team || ai?.ts?.team === p.team);
        const holdNear = raider && ((hold && flatDist(a.pos, hold) < BH.raidView) || (watch && !!raidIds?.has(a.id)));
        // Aliens merely close only matter to a bot that is not on its way somewhere (holding, hunting, idle).
        const near = !onTheWay && d < (a.def?.aggro ?? 30) + TW.alienNotice;
        if (!(onMe || hunted || onTeam || near || holdNear)) continue;
        if (d > (holdNear || hunted ? Math.max(view, BH.raidView) : view)) continue;
        let s = w('alien') - d * TW.dist + smart * w('lowHp') * (1 - hpShare(a));
        if (onMe) s += w('threat');
        if (onTeam) s += TW.teamThreat;
        if (hunted) s += TW.huntNest + (a.type === 'broodmother' ? TW.core : 0);
        if (raider && (holdNear || onTeam)) s += TW.raid;
        cands.push([s, a.id, 'alien']);
      }
    }
    // Enemy structures in reach: turrets shoot back, the goal and anything blocking the way matter.
    const g = this.goal();
    if (this.blocker && this.blocker.until < now) this.blocker = null;
    const recall = recalled(this); // called home to defend: leave the enemy base (bot-roles.js)
    const ram = p.arsenal.items.includes('ram') ? TW.ram : null;
    for (const s of m.structures.values()) {
      if (s.team === p.team || s.hp <= 0 || (recall && this.blocker?.id !== s.id)) continue;
      const def = STRUCTURES[s.type];
      const d = Math.hypot(s.x - p.pos.x, s.z - p.pos.z) - def.radius;
      if (d > BOT.structView || !sees(s)) continue;
      let sc = (def.wall ? TW.base.wall : w('structure')) - d * TW.dist;
      if (def.turret) sc += w('turret');
      if (ram) sc += def.wall ? ram.wall : ram.structure;
      if (g && g.id === s.id) sc += TW.goal;
      if (m.lateGame && s.type === 'stronghold' && d < TW.finish.dist && assaulting(this)) sc += TW.finish.score; // the surge breaks it fast: end it, whoever shoots
      if (this.blocker?.id === s.id) sc += TW.blocking;
      cands.push([sc, `s${s.id}`, 'structure']);
    }
    // Enemy Scout Beacons the team has found: targets like a structure, preferred when nothing threatens the bot (B.3).
    const BH3 = AI_VISION.bot.hunt;
    for (const b of m.vision?.detected(p.team) ?? []) {
      const d = flatDist(b.pos, p.pos);
      if (d < Math.max(view, BH3.range)) cands.push([w('structure') - d * TW.dist + (this.threats ? 0 : BH3.bonus), b.id, 'entity']);
    }
    m.focus?.prefer(this, cands, view); // N.10d: the team's focus marks (obedience roll; the auto-focus pair)
    for (const cd of cands) {
      cd[0] += noise();
      if (cd[1] === this.tid) cd[0] += TW.stick;
    }
    cands.sort((a, b) => b[0] - a[0]);

    // The best one in sight (a few line-of-sight tests); the current target is kept a while after it hides, and a
    // structure is worth walking around to (the bot moves until it can see it).
    let pick = null, seen = false;
    for (let i = 0, tests = 0; i < cands.length && tests < BOT.losChecks; i++) {
      const [, id, kind] = cands[i];
      tests++;
      if (!c.canAttack(p, id, Infinity)) { pick = cands[i]; seen = true; break; }
      if (kind === 'structure' || (id === this.tid && now - this.seenAt < BOT.losMemory)) { pick = cands[i]; break; }
    }

    // Medics: heal a hurt ally (or mend a structure) when that matters more than the fight.
    const heal = p.arsenal.items.includes('mender') ? this.healTarget(view) : null;
    if (heal && (!pick || heal[0] > pick[0])) {
      this.setTid(heal[1], heal[2], heal[0]);
      this.seen = !c.canAttack(p, heal[1], Infinity);
      if (this.seen) this.seenAt = now;
      return;
    }
    const ct = campTarget(this, pick); // a camp hunter fights what its plan says
    if (ct) { pick = [TW.huntNest, ct[0], 'alien']; seen = ct[1]; }
    if (!pick) { this.clearTarget(); return; }
    this.setTid(pick[1], pick[2], pick[0]);
    this.seen = seen;
    if (seen) this.seenAt = now;
    this.chargeReady = pick[2] === 'structure' && this.ready('perk.breacher.charge');
  }

  /** A medic's best heal: [score, id, 'ally'|'mend'] for a hurt ally or a friendly structure, or null. */
  healTarget(view) {
    const m = this.m, p = this.p;
    const support = this.role === 'support';
    let best = null;
    for (const q of m.players.values()) {
      if (q === p || !q.alive || q.team !== p.team || q.role !== 'soldier') continue;
      const h = hpShare(q);
      if (h >= BOT.healHp) continue;
      const d = flatDist(q.pos, p.pos);
      if (d > Math.min(view, BOT.healRange)) continue;
      const s = TW.base.player - 5 + (1 - h) * 90 - d * TW.dist + (support ? 25 : 0);
      if (!best || s > best[0]) best = [s, `p${q.id}`, 'ally'];
    }
    if (best) return best;
    let bd = BOT.mendRange[support ? 1 : 0], mend = null;
    for (const s of m.structures.values()) {
      if (s.team !== p.team) continue;
      if (s.progress >= 1 && s.hp >= s.maxHp * 0.97) continue;
      const d = Math.hypot(s.x - p.pos.x, s.z - p.pos.z) - STRUCTURES[s.type].radius;
      if (d < bd) { bd = d; mend = s; }
    }
    return mend ? [TW.base.structure - bd * TW.dist, `s${mend.id}`, 'mend'] : null;
  }

  // ---------------------------------------------------------------- actions

  /** Is action id available to it and off cooldown? */
  ready(id) {
    const A = this.m.actions;
    if (!A?.get(id)) return false;
    return A.available(this.p).includes(id) && A.readyAt(this.p, id) <= this.m.time;
  }

  /** Programs, utilities and gear only (the old entry point; act() covers every action). */
  useGear() { this.act(); }

  /** Uses one action whose trigger holds (BOT_ACTIONS order), plus any without a global cooldown. */
  act() {
    const m = this.m, p = this.p, A = m.actions;
    if (!A || !p.alive || p.role !== 'soldier' || A.casting(p)) return;
    const list = A.available(p);
    if (!list.length) return;
    const have = new Set(list);
    const now = m.time;
    let gcd = A.gcdUntil(p) > now;
    const S = this.situation();
    if (actRole(this, S)) return; // the profession's role first (bot-roles.js)
    for (const id of BX.priority) {
      if (!have.has(id)) continue;
      const rec = A.get(id);
      if ((rec.gcd && gcd) || A.readyAt(p, id) > now) continue;
      if (rec.cost?.charge && (m.inventory?.chargesOf?.(p) ?? 0) < 1) continue;
      const args = this.trigger(id, S);
      if (!args) continue;
      let err;
      if (id === 'grenade.throw' && args.target) { // a real throw on an arc (paced like the action)
        if (now - (this.lastAt[id] ?? -1e9) < (rec.cooldown ?? 0)) continue;
        err = queueGrenade(this, args.target) ? null : 'aim';
      } else err = A.use(p, id, crosshair(this, id, args.target ?? null), args.ground ?? null); // the target under its crosshair
      if (err) continue;
      this.used[id] = (this.used[id] || 0) + 1;
      this.lastAt[id] = now;
      if (id === 'utility.mine') this.lastMine = now;
      if (rec.gcd) gcd = true;
      if (A.casting(p)) return;
    }
  }

  /** What act() looks at: the current foe and its distance, hp, foes on the bot, the goal. */
  situation() {
    const m = this.m, p = this.p, c = m.combat;
    const t = this.tid ? c.resolve(this.tid) : null;
    const live = t && t.alive ? t : null;
    const enemyT = live && live.team !== p.team ? live : null;
    const foe = enemyT && enemyT.kind !== 'structure' ? enemyT : null;
    const struct = enemyT && enemyT.kind === 'structure' ? enemyT.obj : null;
    const fd = foe ? flatDist(foe.pos, p.pos) : Infinity;
    const hp = hpShare(p);
    const g = foe ? null : this.lootGoal() || this.goal();
    const gd = g ? Math.hypot(g.x - p.pos.x, g.z - p.pos.z) : Infinity;
    const goalStruct = g?.id ? m.structures.get(g.id) : null;
    return {
      t: live, foe, struct, fd, hp, g, gd,
      pushing: !!goalStruct && goalStruct.team !== p.team && gd >= BA.pushRange[0] && gd <= BA.pushRange[1],
      holding: !foe && !!g && g.kind === 'point' && !g.loot,
      fleeing: !!foe && hp < BA.fleeHp && fd < BA.engageRange,
    };
  }

  /** Enemies (soldiers and aliens) within r of (x, z): [{ id, obj, pos }]. */
  enemiesNear(x, z, r) {
    const m = this.m, p = this.p, out = [];
    for (const q of m.players.values()) {
      if (q.alive && q.team !== p.team && q.role === 'soldier' && Math.hypot(q.pos.x - x, q.pos.z - z) < r && this.sees(q)) out.push({ id: `p${q.id}`, obj: q, pos: q.pos });
    }
    for (const a of [...(m.aliens?.list?.() ?? []), ...(m.tamer?.against(p.team) ?? [])]) {
      if (a.alive && a.targetable !== false && !a.dormant && Math.hypot(a.pos.x - x, a.pos.z - z) < r && this.sees(a)) out.push({ id: a.id, obj: a, pos: a.pos });
    }
    return out;
  }

  /** Teammates within r of the bot (soldiers, the bot included when self). */
  alliesNear(r, self = false) {
    const p = this.p, out = [];
    for (const q of this.m.players.values()) {
      if (!q.alive || q.team !== p.team || q.role !== 'soldier' || (!self && q === p)) continue;
      if (flatDist(q.pos, p.pos) < r) out.push(q);
    }
    return out;
  }

  /** The arguments for action id if its trigger holds now ({ target?, ground? }), else null. */
  trigger(id, S) {
    const m = this.m, p = this.p, c = m.combat, A = m.actions, now = m.time;
    const { foe, struct, fd, hp } = S;
    const inRange = (tid, range) => !c.canAttack(p, tid, range);
    const range = WEAPON_COMBAT[p.arsenal.cur]?.range ?? 0;
    const fid = this.tid;
    const foeOk = !!foe && inRange(fid, range);
    switch (id) {
      case 'perk.medic.revive': {
        for (const q of m.players.values()) {
          if (q.alive || q.team !== p.team || q.role !== 'soldier' || q === p || !q.pos) continue;
          if ((q.respawnAt ?? 0) - now > 1.5 && flatDist(q.pos, p.pos) < BX.reviveRange && !this.threats) return {};
        }
        return null;
      }
      case 'gear.field_patch': return hp < BX.patchHp ? {} : null;
      case 'utility.stim': return hp < BA.stimHp && now - (this.lastAt[id] ?? -99) > BX.stimGap ? {} : null;
      case 'perk.vanguard.bulwark': return this.threats >= BX.bulwarkFocus || (this.threats >= 1 && hp < BX.bulwarkHp) ? {} : null;
      case 'gear.adrenal_surge': return (foe && hp < BX.adrenalHp && fd < BA.engageRange) || S.fleeing ? {} : null;
      case 'perk.medic.triage': {
        const hurt = this.alliesNear(BX.triageRange, true).filter((q) => hpShare(q) < BX.triageHp);
        return hurt.length >= BX.triageCount && !this.threats ? {} : null;
      }
      case 'mender.surge': {
        if (this.tkind === 'ally' && S.t && hpShare(S.t.obj) < BX.surgeHp) return { target: fid };
        if (this.tkind === 'mend' && S.t && (S.t.obj.progress < 1 || hpShare(S.t.obj) < BX.surgeHp)) return { target: fid };
        const q = this.alliesNear(WEAPON_COMBAT.mender.range).find((a) => hpShare(a) < BX.surgeHp);
        return q ? { target: `p${q.id}` } : null;
      }
      case 'perk.vanguard.taunt': {
        if (hp < BX.tauntHp) return null;
        let n = 0, medic = false;
        for (const q of this.alliesNear(BX.tauntRange)) {
          for (const e of this.enemiesNear(q.pos.x, q.pos.z, BX.tauntRange)) {
            if (!this.attacks(e.obj, q)) continue;
            n++;
            if (q.arsenal?.items.includes('mender')) medic = true;
          }
        }
        return medic || n >= BX.tauntCount ? {} : null;
      }
      case 'gear.shockwave':
        return [...m.players.values()].some((q) => q.alive && q.team !== p.team && flatDist(q.pos, p.pos) < BX.shockwave && this.sees(q)) ? {} : null;
      case 'program.cloak': return S.fleeing || (S.pushing && !struct) ? {} : null;
      case 'program.blink': {
        if (S.fleeing) {
          const dx = p.pos.x - foe.pos.x, dz = p.pos.z - foe.pos.z, l = Math.hypot(dx, dz) || 1;
          return { ground: this.clampGround(p.pos.x + dx / l * BX.blinkFlee, p.pos.z + dz / l * BX.blinkFlee) };
        }
        if (S.pushing && Math.hypot(this.wish.x, this.wish.z) > 0.5) return { ground: this.clampGround(p.pos.x + this.wish.x * 15, p.pos.z + this.wish.z * 15) };
        return null;
      }
      case 'program.wall':
        return foe && this.seen && now - (p.lastHurt ?? -99) < BA.wallHurtWindow && hp < BA.wallHp ? { target: fid } : null;
      case 'scatter.pointblank': {
        if (!S.t || S.t.team === p.team) return null;
        const r = S.t.kind === 'structure' ? STRUCTURES[S.t.obj.type].radius : 0;
        return flatDist(S.t.pos, p.pos) - r <= BX.pointBlank && inRange(fid, 8) ? { target: fid } : null;
      }
      case 'scatter.concuss':
        return foe && foe.kind === 'player' && fd < BX.concussRange && (hp < BX.concussHp || foe.obj.arsenal?.cur === 'scatter') && inRange(fid, 14) ? { target: fid } : null;
      case 'melee.dash':
        return foe && fd > BX.dashMin && inRange(fid, 18) ? { target: fid } : null;
      case 'melee.stagger':
        if (foe?.kind === 'player' && m.guard) return foeOk && wantsBreak(this, foe.obj) ? { target: fid } : null;   // the guard break
        return foeOk && (foe.kind === 'player' || foe.obj.ai) && hpShare(foe.obj) > BX.staggerHp ? { target: fid } : null;
      case 'perk.breacher.charge':
        return struct && !this.threats && flatDist(struct, p.pos) - STRUCTURES[struct.type].radius <= BX.charge ? { target: fid } : null;
      case 'perk.breacher.overpressure':
        return struct && c.engagedOf(p) !== null && inRange(fid, range) ? {} : null;
      case 'launcher.demolition': return struct && inRange(fid, range) ? { target: fid } : null;
      case 'melee.breach': return struct && inRange(fid, range) ? { target: fid } : null;
      case 'launcher.shrapnel':
        return foeOk && !splashRisk(m, foe.pos) && this.enemiesNear(foe.pos.x, foe.pos.z, BX.clusterRadius).length >= BX.cluster ? { target: fid } : null;
      case 'grenade.throw': {
        let best = null, bn = BX.cluster - 1;
        for (const e of this.enemiesNear(p.pos.x, p.pos.z, BX.grenadeRange)) {
          if ((e.obj.camp && this.camp?.camp !== e.obj.camp) || splashRisk(m, e.pos)) continue; // N.5b: leave camps alone
          const n = this.enemiesNear(e.pos.x, e.pos.z, BX.clusterRadius).length;
          if (n > bn) { bn = n; best = e.id; }
        }
        if (best) return { target: best };
        const breach = this.style === 'breacher' || this.style === 'sapper';
        return breach && struct && flatDist(struct, p.pos) < BX.grenadeRange ? { target: fid } : null;
      }
      case 'perk.marksman.mark':
        return foeOk && hpShare(foe.obj) > BX.markHp && (this.alliesNear(BX.markAllies).length || foe.obj.type === 'tyrant' || foe.obj.type === 'broodmother') ? { target: fid } : null;
      case 'perk.marksman.called':
        return foeOk && (hpShare(foe.obj) < BX.calledHp || m.rnd() < this.skill * 0.5) ? {} : null;
      case 'rail.aimed': {
        if (!foeOk || this.threats || hp < BX.aimedHp) return null;
        for (const e of this.enemiesNear(p.pos.x, p.pos.z, BX.aimedSafe)) if (this.attacks(e.obj, p)) return null;
        return { target: fid };
      }
      case 'rail.overload':
        return foeOk && (c.rating(p, fid) < BX.overloadBelow || hpShare(foe.obj) < 0.5) ? { target: fid } : null;
      case 'carbine.suppress': {
        let best = null, bar = BX.suppressAr - 1e-6;
        for (const q of m.players.values()) {
          if (!q.alive || q.team === p.team || q.role !== 'soldier' || A.hasStatus(q, 'suppressed') || !this.sees(q)) continue;
          const ar = WEAPON_COMBAT[q.arsenal?.cur]?.threat ?? 0;
          if (ar <= bar || flatDist(q.pos, p.pos) > range || !inRange(`p${q.id}`, range)) continue;
          bar = ar; best = `p${q.id}`;
        }
        return best ? { target: best } : null;
      }
      case 'carbine.burst':
      case 'pistol.quickdraw': {
        if (!S.t || S.t.team === p.team || !inRange(fid, range)) return null;
        const h = S.t.kind === 'structure' ? 1 : hpShare(S.t.obj);
        return h < BX.burstHp || (foe?.kind === 'player' && m.rnd() < this.skill * 0.5) ? { target: fid } : null;
      }
      case 'program.overdrive': return (foe && fd < BA.engageRange) || S.pushing ? {} : null;
      case 'program.jack': {
        const prog = m.inventory?.programOf?.(p);
        const r = (prog ? abilityParams(prog).range || 0 : 0) - BA.jackMargin;
        const tur = this.nearestEnemyStructure(r, (s) => !!STRUCTURES[s.type].turret && s.progress >= 1 && !m.abilities?.isJacked(s));
        return tur ? { target: `s${tur.id}` } : null;
      }
      case 'program.scan': return !foe && this.nearestEnemyStructure(BA.scanRange) ? {} : null;
      case 'program.beacon': return S.holding && S.gd < BA.beaconHold ? {} : null;
      case 'utility.mine': {
        if (!(this.defending() && S.holding && S.gd < BA.mineHold && now - this.lastMine > BA.mineCooldown)) return null;
        return { ground: this.clampGround(p.pos.x - Math.sin(p.yaw) * BX.mineAhead, p.pos.z - Math.cos(p.yaw) * BX.mineAhead) };
      }
      case 'utility.decoy':
        return struct && STRUCTURES[struct.type].turret && flatDist(struct, p.pos) < BA.decoyRange ? { target: fid } : null;
      case 'utility.flare': return struct && this.seen && flatDist(struct, p.pos) < BA.flareRange ? { target: fid } : null;
      case 'utility.repair': {
        const s = this.damagedFriendly();
        return s ? { target: `s${s.id}` } : null;
      }
      case 'basic.reload': {
        const a = p.arsenal, mag = magSize(a, a.cur);
        return !this.inFight() && !a.reloading && mag && a.ammo[a.cur] < mag * BX.reloadBelow ? {} : null;
      }
      default: return null;
    }
  }

  /** A ground point kept inside the arena. */
  clampGround(x, z) {
    const R = this.m.map.radius - 2, l = Math.hypot(x, z);
    return l > R ? [x / l * R, z / l * R] : [x, z];
  }
}
