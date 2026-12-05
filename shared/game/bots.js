// Soldier bots. They follow their commander's orders over the nav grid's flow fields, fight
// whatever they can see with the weapons their team has unlocked, blast through enemy walls
// that stand in their way, and patch up friendly structures when they carry a Nano Mender.
// They bring generated gear up to the match's gear budget, detour for loot that beats what they
// carry (supply crates draw scavengers to the middle), and use their programs and utilities
// (see bot-gear.js for the tables and thresholds).
//
// A bot only decides where it wants to go (wish), whether to sprint or jump, where to aim
// and when to pull the trigger. The match moves it with the same physics as a person and
// resolves its shots with the same code.

import { getRace } from '../races.js';
import { STRUCTURES, WEAPONS, PROJECTILES, TEAMS, weaponUnlocked } from './data.js';
import { selectWeapon, shotDirections, canFire, startReload } from './arsenal.js';
import { getBase, abilityParams } from './items.js';
import {
  BOT_GEAR, BOT_LOOT, BOT_ABILITY as BA, botGearRng, generateGear, bestCrateItem, worstPackItem, equipPlan, itemGain,
} from './bot-gear.js';

export const BOT_NAMES = [
  'Vex', 'Rook', 'Sable', 'Juno', 'Kade', 'Orrin', 'Talon', 'Mira', 'Brask', 'Ilya', 'Corvin', 'Nyx',
  'Dax', 'Petra', 'Quill', 'Rhee', 'Soren', 'Tamsin', 'Ulric', 'Wren', 'Yara', 'Zed', 'Calder', 'Fenn',
  'Hollis', 'Ione', 'Jett', 'Kira', 'Lorne', 'Maddox', 'Nova', 'Oskar', 'Pike', 'Riven', 'Sloane', 'Thane',
];

// Personalities decide what a bot buys and how it likes to fight.
const STYLES = {
  rifleman: { primary: ['carbine', 'scatter'], range: 24 },
  breacher: { primary: ['scatter', 'carbine'], range: 9 },
  marksman: { primary: ['rail', 'carbine'], range: 55 },
  sapper: { primary: ['launcher', 'carbine'], range: 28 },
  medic: { primary: ['carbine', 'scatter'], range: 18, mender: true },
};
const STYLE_IDS = Object.keys(STYLES);

const VIEW = 85;        // how far bots notice enemies
const STRUCT_VIEW = 50; // how far they pick structures to shoot

/** match.inventory when it is the full inventory system (tests may stub parts of it), else null. */
const gearInv = (m) => {
  const inv = m.inventory;
  return inv && typeof inv.invOf === 'function' && typeof inv.canEquipNow === 'function' && typeof inv.give === 'function' ? inv : null;
};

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
    this.reset();
  }

  reset() {
    this.target = null;       // enemy player id
    this.structTarget = null; // structure id to shoot (enemy) or mend (friendly)
    this.think = 0;
    this.err = { yaw: 0, pitch: 0 };
    this.strafe = this.m.rnd() < 0.5 ? 1 : -1;
    this.strafeT = 0;
    this.stuckT = 0;
    this.unstick = 0;
    this.check = { x: this.p.pos.x, z: this.p.pos.z, t: 0 };
    this.wander = null;
    this.seen = false;
    this.decoy = null;        // enemy decoy entity id being shot at (bots can't tell it from a soldier)
    this.loot = null;         // { id: crate, uid, since }
    this.equipAt = null;      // a spawn point to walk to and equip better gear from the pack
    this.lootT = 0;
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
    team.lastSpawnRole = this.role;
  }

  onHurt(attacker) {
    if (attacker && attacker.alive && attacker.team !== this.p.team && !this.target) {
      this.target = attacker.id;
      this.decoy = null;
      this.think = Math.min(this.think, 0.15);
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

  /** Equips the best usable items (dead or at a spawn point only). */
  sortGear() {
    const inv = gearInv(this.m);
    if (!inv || !inv.canEquipNow(this.p)) return;
    for (const mv of equipPlan(inv.invOf(this.p), this.weapons())) inv.equip(this.p, mv.uid, mv.slot, mv.i);
  }

  /** Every BOT_LOOT.think s: keep or pick a crate worth a detour, and equip found gear when allowed. */
  thinkLoot() {
    const m = this.m, p = this.p, inv = gearInv(m);
    if (!inv || !p.alive) { this.loot = null; return; }
    const mine = inv.invOf(p), weapons = this.weapons();
    // Better gear in the pack: equip it at a spawn point (go to a close one first).
    this.equipAt = null;
    if (inv.canEquipNow(p)) this.sortGear();
    else if (!this.target && !this.decoy && equipPlan(mine, weapons).length) {
      let bd = BOT_LOOT.equipDetour;
      for (const s of m.spawnPoints(p.team)) {
        const d = Math.hypot(s.x - p.pos.x, s.z - p.pos.z);
        if (d < bd) { bd = d; this.equipAt = { kind: 'point', x: s.x, z: s.z, loot: true }; }
      }
    }
    if (this.loot) {
      const c = inv.crates.get(this.loot.id);
      const it = c?.items.find((x) => x.uid === this.loot.uid);
      if (!it || m.time - this.loot.since > BOT_LOOT.giveUp || itemGain(it, mine, weapons) < BOT_LOOT.minGain) this.loot = null;
    }
    if (this.loot || this.target || this.decoy || p.hp < p.maxHp * BOT_LOOT.minHp) return;
    if (!mine.pack.includes(null) && !worstPackItem(mine, weapons)) return; // full of gear it wants
    let best = null, bs = -Infinity;
    for (const c of inv.crates.values()) {
      const d = Math.hypot(c.x - p.pos.x, c.z - p.pos.z);
      if (d > (c.kind === 'supply' && this.scavenger ? BOT_LOOT.supplyRange : BOT_LOOT.detour)) continue;
      const pick = bestCrateItem(c, mine, weapons);
      if (!pick || pick.gain < BOT_LOOT.minGain) continue;
      if (this.enemyNear(c.x, c.z, BOT_LOOT.safeRadius)) continue;
      const score = pick.gain - d / BOT_LOOT.detour;
      if (score > bs) { bs = score; best = { id: c.id, uid: pick.uid, since: m.time }; }
    }
    this.loot = best;
  }

  enemyNear(x, z, r) {
    for (const q of this.m.players.values()) {
      if (q.alive && q.team !== this.p.team && Math.hypot(q.pos.x - x, q.pos.z - z) < r) return true;
    }
    return false;
  }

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
    inv.pickup(p, c.id, this.loot.uid);
    this.loot = null;
    this.sortGear();
  }

  /** Where the crate it wants is, as a nav goal, or null. */
  lootGoal() {
    const c = this.loot && gearInv(this.m)?.crates.get(this.loot.id);
    return c ? { kind: 'point', x: c.x, z: c.z, loot: true } : this.equipAt || null;
  }

  /** The enemy it fights: a soldier or an enemy decoy, or null. */
  enemy() {
    if (this.decoy) {
      const e = this.m.entities.get(this.decoy);
      if (e && e.alive) return e;
      this.decoy = null;
    }
    const q = this.target ? this.m.players.get(this.target) : null;
    return q && q.alive ? q : null;
  }

  eye() {
    const p = this.p;
    return [p.pos.x, p.pos.y + getRace(p.race).height * 0.9, p.pos.z];
  }

  /** Unit aim vector from the eye to a point. */
  aimAt(x, y, z) {
    const e = this.eye();
    const d = [x - e[0], y - e[1], z - e[2]];
    const l = Math.hypot(...d) || 1;
    return d.map((v) => v / l);
  }

  /** Flat unit vector towards (x, z), or away from it when sign is -1, tilted up by lift. */
  flatTo(x, z, sign = 1, lift = 0.05) {
    const p = this.p;
    let dx = (x - p.pos.x) * sign, dz = (z - p.pos.z) * sign;
    const l = Math.hypot(dx, dz);
    if (l < 1e-3) { dx = -Math.sin(p.yaw); dz = -Math.cos(p.yaw); } else { dx /= l; dz /= l; }
    const n = Math.hypot(dx, lift, dz);
    return [dx / n, lift / n, dz / n];
  }

  /** Unit vector along the bot's facing, tilted by lift. */
  forward(lift = 0) {
    const p = this.p;
    return this.flatTo(p.pos.x - Math.sin(p.yaw), p.pos.z - Math.cos(p.yaw), 1, lift);
  }

  /** Uses its program and utility when their triggers hold (BOT_ABILITY in bot-gear.js). */
  useGear() {
    const m = this.m, p = this.p, inv = gearInv(m), ab = m.abilities;
    if (!inv || !ab || !p.alive || p.role !== 'soldier') return;
    const hp = p.hp / p.maxHp;
    const enemy = this.enemy();
    const ed = enemy ? Math.hypot(enemy.pos.x - p.pos.x, enemy.pos.z - p.pos.z) : Infinity;
    const g = enemy ? null : this.lootGoal() || this.goal();
    const gd = g ? Math.hypot(g.x - p.pos.x, g.z - p.pos.z) : Infinity;
    const goalStruct = g?.id ? m.structures.get(g.id) : null;
    const pushing = !!goalStruct && goalStruct.team !== p.team && gd >= BA.pushRange[0] && gd <= BA.pushRange[1];
    const holding = !enemy && !!g && g.kind === 'point' && !g.loot;
    const fleeing = !!enemy && hp < BA.fleeHp && ed < BA.engageRange;
    const struct = this.structTarget ? m.structures.get(this.structTarget) : null;
    const enemyStruct = struct && struct.team !== p.team ? struct : null;

    const prog = inv.programOf(p);
    if (prog && ab.readyAt(p) <= m.time) {
      let d = null;
      switch (prog.base) {
        case 'program.cloak':
          if (fleeing || (pushing && !enemyStruct)) d = this.forward();
          break;
        case 'program.blink':
          if (fleeing) d = this.flatTo(enemy.pos.x, enemy.pos.z, -1);
          else if (pushing && Math.hypot(this.wish.x, this.wish.z) > 0.5) d = this.flatTo(p.pos.x + this.wish.x, p.pos.z + this.wish.z);
          break;
        case 'program.overdrive':
          if ((enemy && ed < BA.engageRange) || pushing) d = this.forward();
          break;
        case 'program.wall':
          if (enemy && this.seen && m.time - (p.lastHurt ?? -99) < BA.wallHurtWindow && hp < BA.wallHp) d = this.flatTo(enemy.pos.x, enemy.pos.z, 1, 0);
          break;
        case 'program.scan':
          if (!enemy && this.nearestEnemyStructure(BA.scanRange)) d = this.forward();
          break;
        case 'program.jack': {
          const range = (abilityParams(prog).range || 0) - BA.jackMargin;
          const t = this.nearestEnemyStructure(range, (s) => !!STRUCTURES[s.type].turret && s.progress >= 1 && !ab.isJacked(s));
          if (t) d = this.flatTo(t.x, t.z);
          break;
        }
        case 'program.beacon':
          if (holding && gd < BA.beaconHold) d = this.forward();
          break;
        default:
      }
      if (d) ab.use(p, 'program', d);
    }

    const util = inv.utilityOf(p);
    if (util && inv.chargesOf(p) > 0) {
      let d = null;
      switch (util.base) {
        case 'utility.stim':
          if (hp < BA.stimHp) d = this.forward();
          break;
        case 'utility.mine': {
          const defending = this.role === 'defend' || m.teams[p.team].order?.kind === 'defend';
          if (defending && holding && gd < BA.mineHold && m.time - this.lastMine > BA.mineCooldown) d = this.forward(-0.6);
          break;
        }
        case 'utility.decoy':
          if (enemyStruct && STRUCTURES[enemyStruct.type].turret && Math.hypot(enemyStruct.x - p.pos.x, enemyStruct.z - p.pos.z) < BA.decoyRange) {
            d = this.flatTo(enemyStruct.x, enemyStruct.z, 1, 0);
          }
          break;
        case 'utility.flare':
          if (enemyStruct && this.seen && Math.hypot(enemyStruct.x - p.pos.x, enemyStruct.z - p.pos.z) < BA.flareRange) {
            d = this.aimAt(enemyStruct.x, enemyStruct.y + 1, enemyStruct.z);
          }
          break;
        case 'utility.repair': {
          const s = this.damagedFriendly();
          if (s) d = this.aimAt(s.x, s.y + 1, s.z);
          break;
        }
        default:
      }
      if (d && !ab.use(p, 'utility', d) && util.base === 'utility.mine') this.lastMine = m.time;
    }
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
      if (d < bd) { bd = d; best = s; }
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

  chooseLoadout(tech, credits) {
    this.prepareGear();
    const st = STYLES[this.style];
    const out = { primary: null, mender: false, grenades: false };
    for (const w of st.primary) if (weaponUnlocked(w, tech) && WEAPONS[w].cost <= credits) { out.primary = w; break; }
    let left = credits - (out.primary ? WEAPONS[out.primary].cost : 0);
    if (st.mender && weaponUnlocked('mender', tech) && left >= WEAPONS.mender.cost) { out.mender = true; left -= WEAPONS.mender.cost; }
    if (weaponUnlocked('grenade', tech) && left >= WEAPONS.grenade.cost + 40) out.grenades = true;
    return out;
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

  /** Where this bot is trying to go: { kind, x, z, id? } for the nav grid. */
  goal() {
    const m = this.m, p = this.p, team = m.teams[p.team];
    const order = team.order;
    if (this.role === 'defend' || (order && order.kind === 'defend')) {
      const hurt = [...m.structures.values()].filter((s) => s.team === p.team && m.time - s.lastHit < 10);
      const near = hurt.sort((a, b) => b.lastHit - a.lastHit)[0];
      if (near) return { kind: 'point', x: near.x, z: near.z };
      if (order && order.kind === 'defend') return { kind: 'point', x: order.x, z: order.z };
      return this.patrolPoint();
    }
    if (order) {
      const s = order.sid ? m.structures.get(order.sid) : null;
      if (s) return { kind: 'structure', id: s.id, x: s.x, z: s.z };
      return { kind: 'point', x: order.x, z: order.z };
    }
    // No orders: raid the enemy's nearest outpost or go for the throat.
    const enemy = m.teams[1 - p.team].stronghold;
    if (this.goalBias < 0.4) {
      let best = null, bd = Infinity;
      for (const s of m.structures.values()) {
        if (s.team === p.team || (s.type !== 'extractor' && s.type !== 'beacon')) continue;
        const d = Math.hypot(s.x - p.pos.x, s.z - p.pos.z);
        if (d < bd) { bd = d; best = s; }
      }
      if (best) return { kind: 'structure', id: best.id, x: best.x, z: best.z };
    }
    if (enemy && m.structures.has(enemy.id)) return { kind: 'structure', id: enemy.id, x: enemy.x, z: enemy.z };
    return null;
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

  // ---------------------------------------------------------------- per tick

  update(dt) {
    const m = this.m, p = this.p;
    this.think -= dt;
    if (this.think <= 0) {
      this.think = 0.25 + m.rnd() * 0.12;
      this.perceive();
      this.useGear();
    }
    this.lootT -= dt;
    if (this.lootT <= 0) { this.lootT = BOT_LOOT.think; this.thinkLoot(); }
    this.jump = false;
    const race = getRace(p.race);
    const eye = [p.pos.x, p.pos.y + race.height * 0.9, p.pos.z];

    // What to shoot at (or mend), and where to stand.
    let aim = null, want = null, moveTo = null, keep = 0, struct = null;
    const enemy = this.enemy();
    if (enemy) {
      const h = getRace(enemy.race).height;
      aim = [enemy.pos.x, enemy.pos.y + h * 0.62, enemy.pos.z];
      const dist = Math.hypot(aim[0] - eye[0], aim[2] - eye[2]);
      want = this.weaponFor(dist, false);
      if (WEAPONS[want].projectile) {
        const def = PROJECTILES[WEAPONS[want].projectile];
        const t = dist / def.speed;
        aim[0] += enemy.vel.x * t; aim[2] += enemy.vel.z * t;
        aim[1] += 0.5 * def.gravity * t * t - h * 0.45; // splash at the feet
      }
      moveTo = enemy.pos;
      keep = want === 'scatter' ? 7 : STYLES[this.style].range;
    } else if (this.structTarget && m.structures.has(this.structTarget)) {
      struct = m.structures.get(this.structTarget);
      const def = STRUCTURES[struct.type];
      const top = Math.min(...def.solids.map((s) => s.h));
      aim = [struct.x, struct.y + Math.min(top * 0.5, 3), struct.z];
      const friendly = struct.team === p.team;
      const dist = Math.hypot(aim[0] - eye[0], aim[2] - eye[2]);
      want = friendly ? 'mender' : this.weaponFor(dist, true);
      if (want === 'grenade' || WEAPONS[want].projectile === 'grenade') {
        const def2 = PROJECTILES.grenade;
        const t = dist / def2.speed;
        aim[1] += 0.5 * def2.gravity * t * t - 4 * t;
      }
      moveTo = struct;
      keep = friendly ? 4 + def.radius : Math.max(def.radius + 6, want === 'launcher' ? 44 : want === 'rail' ? 36 : 14);
      // A ready Turret Jack: close in to jack range.
      const jack = !friendly && def.turret ? this.jackRange() : 0;
      if (jack > 0) keep = Math.min(keep, def.radius + jack * BA.jackApproach);
    }
    if (want && p.arsenal.cur !== want) selectWeapon(p.arsenal, want);
    if (p.arsenal.cur && p.arsenal.ammo[p.arsenal.cur] === 0 && !p.arsenal.reloading && !aim) startReload(p.arsenal, m.time);

    // Movement.
    let wx = 0, wz = 0;
    this.sprint = false;
    if (moveTo) {
      const dx = moveTo.x - p.pos.x, dz = moveTo.z - p.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      const fx = dx / d, fz = dz / d;
      let fwd = 0;
      if (d > keep + 4) fwd = 1; else if (d < keep - 4) fwd = -0.7;
      if (fwd > 0 && d > keep + 20) {
        // Far: go by the nav grid rather than straight at it.
        const step = this.navStep(struct ? { kind: 'structure', id: struct.id, x: struct.x, z: struct.z } : { kind: 'point', x: moveTo.x, z: moveTo.z });
        if (step) { wx = step.x; wz = step.z; }
        else { wx = fx; wz = fz; }
      } else {
        this.strafeT -= dt;
        if (this.strafeT <= 0) { this.strafeT = 0.7 + m.rnd() * 1.6; this.strafe = -this.strafe; if (m.rnd() < 0.15 * this.skill) this.jump = true; }
        const s = struct && struct.team === p.team ? 0 : this.strafe * (0.5 + this.skill * 0.5);
        wx = fx * fwd - fz * s;
        wz = fz * fwd + fx * s;
      }
    } else {
      const g = this.lootGoal() || this.goal();
      if (g) {
        const step = this.navStep(g);
        const dist = Math.hypot(g.x - p.pos.x, g.z - p.pos.z);
        if (g.loot && dist < 9) {
          // Walk onto the crate and pick it up.
          wx = (g.x - p.pos.x) / (dist || 1); wz = (g.z - p.pos.z) / (dist || 1);
          if (dist < BOT_LOOT.reach) this.tryPickup();
        } else if (dist < 9 && g.kind === 'point') {
          // Arrived: hold around the spot.
          this.strafeT -= dt;
          if (this.strafeT <= 0) { this.strafeT = 1.5 + m.rnd() * 3; this.idleDir = m.rnd() * Math.PI * 2; this.idleMove = m.rnd() < 0.5; }
          if (this.idleMove) { wx = Math.sin(this.idleDir) * 0.5; wz = Math.cos(this.idleDir) * 0.5; }
        } else if (step) {
          wx = step.x; wz = step.z;
          this.sprint = dist > 40;
        } else {
          const d = dist || 1;
          wx = (g.x - p.pos.x) / d; wz = (g.z - p.pos.z) / d;
          this.sprint = dist > 40;
        }
      }
    }

    // Stuck? Jump and sidestep for a moment.
    this.check.t += dt;
    if (this.check.t > 1) {
      const moved = Math.hypot(p.pos.x - this.check.x, p.pos.z - this.check.z);
      const wanted = Math.hypot(wx, wz) > 0.3;
      this.stuckT = wanted && moved < 1.2 ? this.stuckT + 1 : 0;
      if (this.stuckT >= 2) { this.unstick = 0.8; this.strafe = -this.strafe; this.jump = true; }
      if (this.stuckT >= 6) {
        // Truly wedged: hop to a nearby free spot.
        const a = m.rnd() * Math.PI * 2;
        p.pos.x += Math.sin(a) * 3; p.pos.z += Math.cos(a) * 3;
        p.pos.y = m.terrain.heightAt(p.pos.x, p.pos.z) + 0.5;
        this.stuckT = 0;
      }
      this.check = { x: p.pos.x, z: p.pos.z, t: 0 };
    }
    if (this.unstick > 0) {
      this.unstick -= dt;
      const l = Math.hypot(wx, wz) || 1;
      const sx = -wz / l * this.strafe, sz = wx / l * this.strafe;
      wx = wx * 0.3 + sx; wz = wz * 0.3 + sz;
    }
    const l = Math.hypot(wx, wz);
    this.wish.x = l > 1 ? wx / l : wx;
    this.wish.z = l > 1 ? wz / l : wz;

    // Aim: turn towards the target at a skill-limited rate, with a wandering error.
    let yaw = p.yaw, pitch = p.pitch;
    if (aim) {
      const dx = aim[0] - eye[0], dy = aim[1] - eye[1], dz = aim[2] - eye[2];
      const flat = Math.hypot(dx, dz);
      const k = 1 - this.skill;
      this.err.yaw += (m.rnd() - 0.5) * dt * 1.2 * k;
      this.err.pitch += (m.rnd() - 0.5) * dt * 0.8 * k;
      this.err.yaw *= 0.94; this.err.pitch *= 0.94;
      const errScale = 0.6 + 6 / Math.max(6, flat); // harder to stay on a close, fast target
      yaw = Math.atan2(-dx, -dz) + this.err.yaw * errScale;
      pitch = Math.atan2(dy, flat) + this.err.pitch * errScale;
    } else if (Math.hypot(this.wish.x, this.wish.z) > 0.2) {
      yaw = Math.atan2(-this.wish.x, -this.wish.z);
      pitch = 0;
    }
    const turn = (3.5 + this.skill * 6) * dt;
    const dyaw = Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw));
    p.yaw += Math.max(-turn, Math.min(turn, dyaw));
    p.pitch += Math.max(-turn, Math.min(turn, pitch - p.pitch));

    // Fire when on target and in range.
    if (aim && this.seen && Math.abs(dyaw) < 0.12 + (1 - this.skill) * 0.08) {
      const w = WEAPONS[p.arsenal.cur];
      const dist = Math.hypot(aim[0] - eye[0], aim[1] - eye[1], aim[2] - eye[2]);
      if (dist <= (w.range || 60) && canFire(p.arsenal, m.time)) {
        const cp = Math.cos(p.pitch);
        const dir = [-Math.sin(p.yaw) * cp, Math.sin(p.pitch), -Math.cos(p.yaw) * cp];
        const dirs = shotDirections(p.arsenal.cur, dir, m.rnd, (1.2 - this.skill * 0.4) * m.statsOf(p).spread);
        m.fire(p, eye, dirs);
      }
    }
  }

  navStep(goal) {
    const m = this.m, p = this.p;
    const f = m.nav.field(p.team, goal, m.time);
    const nx = m.nav.next(f, p.pos.x, p.pos.z);
    if (!nx) return null;
    // An enemy structure in the way: shoot through it.
    const owner = m.nav.owner[nx.idx];
    if (owner >= 0 && m.nav.ownerTeam[nx.idx] !== p.team && !this.target && !this.decoy) {
      const s = m.structures.get(owner);
      if (s) this.structTarget = s.id;
    }
    const dx = nx.x - p.pos.x, dz = nx.z - p.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.5) return null;
    return { x: dx / d, z: dz / d };
  }

  /** Best weapon carried for a target at distance d. */
  weaponFor(d, structure) {
    const items = this.p.arsenal.items, ammo = this.p.arsenal.ammo;
    const has = (w) => items.includes(w) && ammo[w] > 0;
    if (has('grenade') && d > 8 && d < 28 && this.m.rnd() < (structure ? 0.08 : 0.03)) return 'grenade';
    if (structure) {
      if (has('launcher')) return 'launcher';
    } else {
      if (has('scatter') && d < 16) return 'scatter';
      if (has('launcher') && d > 7 && d < 50) return 'launcher';
      if (has('rail') && d > 14) return 'rail';
    }
    for (const w of items) if (w !== 'mender' && w !== 'grenade' && WEAPONS[w].slot === 1 && ammo[w] > 0) return w;
    if (items.includes(this.p.arsenal.cur) && this.p.arsenal.reloading && this.p.arsenal.cur !== 'pistol' && d > 10) return this.p.arsenal.cur;
    return 'pistol';
  }

  /** Looks around: picks the enemy to fight, or a structure to attack or repair. */
  perceive() {
    const m = this.m, p = this.p, race = getRace(p.race);
    const eye = [p.pos.x, p.pos.y + race.height * 0.9, p.pos.z];
    const view = VIEW * (0.75 + this.skill * 0.35);
    // Enemies, nearest first; keep the current target while it stays visible.
    // Cloaked enemies only show up very close; enemy decoys look like soldiers.
    const cands = [];
    const ab = m.abilities;
    for (const q of m.players.values()) {
      if (!q.alive || q.team === p.team) continue;
      const d = Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z);
      if (ab?.isCloaked(q) && d > BA.cloakSeeRange) continue;
      if (d < view) cands.push([q.id === this.target ? d * 0.6 : d, q]);
    }
    if (ab) for (const dc of ab.decoys()) {
      if (dc.team === p.team) continue;
      const e = m.entities.get(dc.id);
      const d = Math.hypot(dc.x - p.pos.x, dc.z - p.pos.z);
      if (e && d < view) cands.push([dc.id === this.decoy ? d * 0.6 : d, e]);
    }
    cands.sort((a, b) => a[0] - b[0]);
    this.target = null;
    this.decoy = null;
    this.seen = false;
    for (const [, q] of cands.slice(0, 3)) {
      const h = q.height ?? getRace(q.race).height;
      if (m.los(eye, [q.pos.x, q.pos.y + h * 0.6, q.pos.z])) {
        if (typeof q.id === 'string') this.decoy = q.id; else this.target = q.id;
        this.seen = true;
        return;
      }
    }

    // Medics: repair or finish building nearby friendly structures when no one is shooting.
    if (p.arsenal.items.includes('mender')) {
      let best = null, bd = this.role === 'support' ? 45 : 22;
      for (const s of m.structures.values()) {
        if (s.team !== p.team) continue;
        const def = STRUCTURES[s.type];
        if (s.progress >= 1 && s.hp >= s.maxHp * 0.97) continue;
        const d = Math.hypot(s.x - p.pos.x, s.z - p.pos.z) - def.radius;
        if (d < bd) { bd = d; best = s; }
      }
      if (best) { this.structTarget = best.id; this.seen = bd < WEAPONS.mender.range + 1; return; }
    }

    // Enemy structures in sight and in range: turrets first (they shoot back), then the goal.
    const keepStruct = this.structTarget && m.structures.get(this.structTarget);
    this.structTarget = null;
    let best = null, bs = Infinity;
    for (const s of m.structures.values()) {
      if (s.team === p.team) continue;
      const d = Math.hypot(s.x - p.pos.x, s.z - p.pos.z) - STRUCTURES[s.type].radius;
      if (d > STRUCT_VIEW) continue;
      const g = this.goal();
      let score = d;
      if (STRUCTURES[s.type].turret) score -= 25;
      if (g && g.id === s.id) score -= 15;
      if (keepStruct === s) score -= 10;
      if (s.type === 'wall' && keepStruct !== s) score += 30; // walls only when they're in the way
      if (score < bs) { bs = score; best = s; }
    }
    if (best) {
      const top = Math.min(...STRUCTURES[best.type].solids.map((s) => s.h));
      this.structTarget = best.id;
      this.seen = m.los(eye, [best.x, best.y + Math.min(top * 0.5, 3), best.z], best.id);
    }
  }
}
