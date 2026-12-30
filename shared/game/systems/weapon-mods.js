// Weapon mods and the remaining item effects (DESIGN §3.6). Most effects are stat-style
// changes to an attack (modifyAttack); the rest act on their own:
//   burst        3-round bursts (arsenal fireMode cadence, set in beforeAttack)
//   overcharge   damage scales with how long the weapon was ready; overheats after a full charge
//   slug         Scattergun: one big hit (damage x slug / average attack damage) with better AR
//   pelletDelta  Scattergun: damage scaled by (pellets + delta) / pellets
//   steadySpread carbine and rail: + attack rating while standing still
//   cluster, sticky, chainHeal, healerReturn, selfExplosiveDmg, noSprint: unchanged
// pierce and headshot act on the weapon specials of the action system (C.2): specialPlan(fx, actionId) below says
// how gear changes a special (extra rolls, crit chance, a second target behind, more bomblets). They do nothing
// for the plain attacks of the weapon.
// Uses the match hooks beforeAttack, modifyAttack, onAttack, onHeal, projectileImpact, onExplode, canSprint and
// modifyPlayerDamage. Reads equipped items from match.inventory (the inventory system).
//
// swapSpeed shortens the draw of a weapon (arsenal.js) through the soldier stat `swap`.
// Overcharge is "damage scales with the time the weapon has been ready" (no hold-to-charge input).

import { itemEffects, EFFECTS } from '../items.js';
import { PROJECTILES } from '../data.js';
import { WEAPON_COMBAT, WEAPON_SWITCH } from '../combat-data.js';
import { WEAPON_MODS } from '../weapon-mods-data.js';
import { mulberry32 } from '../../terrain.js';

const NONE = Object.freeze({});
const r2 = (v) => Math.round(v * 100) / 100;

/** Effects of `items` with the weapon mods that fit `weapon` (all conditional item effects). */
export function weaponFx(items, weapon) {
  return items?.length ? itemEffects(items, { weapon }) : NONE;
}

/** How an attack with weapon `id` changes: { dmgMul, arMul }. still: is the soldier (nearly) motionless (steadySpread). */
export function attackPlan(fx, id, still = false) {
  let dmgMul = 1, arMul = 1;
  if (fx.slug) {
    const [lo, hi] = WEAPON_COMBAT[id].dmg;
    dmgMul *= fx.slug / ((lo + hi) / 2) * WEAPON_MODS.slug.dmgMul;
    arMul *= WEAPON_MODS.slug.arMul;
  } else if (fx.pelletDelta && WEAPON_MODS.pellets[id]) {
    const n = WEAPON_MODS.pellets[id];
    dmgMul *= Math.max(1, n + Math.round(fx.pelletDelta)) / n;
  }
  if (still && fx.steadySpread && EFFECTS.steadySpread.params.weapons.includes(id)) arMul *= 1 + fx.steadySpread;
  return { dmgMul, arMul };
}

/**
 * How gear changes weapon special `actionId` (actions.js reads it): { extraRolls, critAdd, pierce, clusterMul }.
 * fx: the effects with the mods of the weapon (weaponFx(items, weapon)). Numbers: weapon-mods-data.js `specials`.
 */
export function specialPlan(fx, actionId) {
  const S = WEAPON_MODS.specials;
  const plan = { extraRolls: 0, critAdd: (fx.headshot || 0) * S.headshotCrit, pierce: null, clusterMul: S.clusterMul[actionId] ?? 1 };
  if (actionId === 'carbine.burst' && fx.burst) plan.extraRolls = S.burstExtraRolls;
  if (actionId === 'rail.aimed') {
    plan.critAdd += (fx.overcharge || 0) * S.overchargeCrit;
    if (fx.pierce) plan.pierce = S.pierce;
  }
  return plan;
}

/**
 * Before an attack spends ammo: sets the arsenal's burst cadence (a.fireMode, read by consume) and
 * measures the overcharge (a.charge, 0..1: how long the weapon has been ready, over the charge time).
 */
export function prepareShot(a, fx, now) {
  const want = fx.burst ? { burst: EFFECTS.burst.params.rounds, ...WEAPON_MODS.burst } : null;
  if (want ? a.fireMode?.burst !== want.burst : a.fireMode) a.fireMode = want;
  a.charge = fx.overcharge ? Math.max(0, Math.min(1, (now - a.nextFire) / EFFECTS.overcharge.params.chargeTime)) : 0;
}

/** After an attack: a fully charged overcharge shot overheats and holds the weapon. */
export function afterShot(a, fx) {
  if (fx.overcharge && a.charge >= 1) a.nextFire += EFFECTS.overcharge.params.overheat;
}

export default function weaponMods(match) {
  const rnd = mulberry32((match.seed ^ 0x5eed7) >>> 0);

  /** p's effects while firing `weapon` (the weapon in hand unless given). */
  function fxOf(p, weapon = p.arsenal?.cur) {
    return weaponFx(match.inventory?.equipped(p), weapon);
  }

  function boom(pos, kind) {
    match.broadcast({ t: 'boom', id: 0, kind, pos: pos.map(r2) });
  }

  return {
    id: 'weapon-mods',

    /** Faster hands (swapSpeed): a shorter draw, on both sides, since stats reach the client. */
    playerStats(stats, p) {
      const faster = weaponFx(match.inventory?.equipped(p), null).swapSpeed;
      return faster ? { ...stats, swap: stats.swap * (1 - Math.min(faster, WEAPON_SWITCH.maxFaster)) } : stats;
    },

    /** Burst cadence and overcharge measuring: runs just before a shot spends ammo. */
    beforeAttack(p, id) {
      prepareShot(p.arsenal, fxOf(p, id), match.time);
    },

    /** Damage and AR of an attack (stat-style effects of the mods that fit the weapon). */
    modifyAttack(info, p) {
      if (!p.arsenal || info.source === 'turret') return info;
      const fx = fxOf(p, info.weapon);
      if (fx === NONE || !Object.keys(fx).length) return info;
      const still = Math.hypot(p.vel.x, p.vel.z) < WEAPON_MODS.stillSpeed;
      const plan = attackPlan(fx, info.weapon, p.onGround !== false && still);
      let dmgMul = info.dmgMul * plan.dmgMul;
      if (fx.overcharge && info.source === 'aim') dmgMul *= 1 + fx.overcharge * (p.arsenal.charge ?? 0);
      return { ...info, dmgMul, arMul: info.arMul * plan.arMul };
    },

    onAttack(p, targetId, result, info) {
      if (!p.arsenal || info.source !== 'aim' || info.heal) return;
      const fx = fxOf(p, info.weapon);
      if (fx.overcharge) afterShot(p.arsenal, fx);
    },

    /** Mender beam: healerReturn restores a share to the healer; chainHeal jumps to a second ally. */
    onHeal(healer, target, amount) {
      const fx = fxOf(healer, 'mender');
      if (fx.healerReturn && amount > 0) healer.hp = Math.min(healer.maxHp, healer.hp + amount * fx.healerReturn);
      if (!fx.chainHeal || amount <= 0) return;
      const range = EFFECTS.chainHeal.params.range;
      let best = null, bestD = range * range;
      for (const q of match.players.values()) {
        if (!q.alive || q === healer || q === target || q.team !== healer.team || q.hp >= q.maxHp) continue;
        const d = (q.pos.x - target.pos.x) ** 2 + (q.pos.y - target.pos.y) ** 2 + (q.pos.z - target.pos.z) ** 2;
        if (d < bestD) { best = q; bestD = d; }
      }
      if (!best) return;
      best.hp = Math.min(best.maxHp, best.hp + amount * fx.chainHeal);
      const from = [target.pos.x, target.pos.y + 1, target.pos.z], to = [best.pos.x, best.pos.y + 1, best.pos.z];
      match.broadcast({ t: 'mend', id: healer.id, o: from.map(r2), e: to.map(r2) });
    },

    /** Less damage from your own explosives. */
    modifyPlayerDamage(dmg, victim, attacker, weapon) {
      if (victim !== attacker || !WEAPON_MODS.explosiveWeapons.includes(weapon)) return dmg;
      const red = weaponFx(match.inventory?.equipped(victim), null).selfExplosiveDmg;
      return red ? dmg * (1 - Math.min(red, WEAPON_MODS.maxSelfReduction)) : dmg;
    },

    /** Drawback: gear that forbids sprinting (bots; people are held back by the client). */
    canSprint(ok, p) {
      return ok && !weaponFx(match.inventory?.equipped(p), null).noSprint;
    },

    /** Sticky Casing: a grenade that touches a soldier, structure or the ground stays there until its fuse. */
    projectileImpact(taken, pr, at, hit) {
      if (taken || pr.kind !== 'grenade') return taken;
      const owner = match.players.get(pr.owner);
      if (!owner || !fxOf(owner, 'grenade').sticky) return taken;
      pr.stuck = true;
      pr.vel = [0, 0, 0];
      pr.pos = [...at];
      if (hit?.player) pr.stuckTo = { id: hit.player.id, off: [at[0] - hit.player.pos.x, at[1] - hit.player.pos.y, at[2] - hit.player.pos.z] };
      return true;
    },

    /** Stuck grenades follow the soldier they stuck to. */
    tick() {
      for (const pr of match.projectiles.values()) {
        if (!pr.stuckTo) continue;
        const q = match.players.get(pr.stuckTo.id);
        if (q?.alive) pr.pos = [q.pos.x + pr.stuckTo.off[0], q.pos.y + pr.stuckTo.off[1], q.pos.z + pr.stuckTo.off[2]];
      }
    },

    /** Cluster Warhead: a rocket's blast is followed by bomblets scattered around it. */
    onExplode(pr, at, owner) {
      if (pr.kind !== 'rocket' || !owner) return;
      const fx = fxOf(owner, 'launcher');
      const n = Math.round((fx.cluster || 0) * (pr.action ? specialPlan(fx, pr.action).clusterMul : 1));
      if (n <= 0) return;
      const { bombletDmgShare, spread } = EFFECTS.cluster.params, rocket = PROJECTILES.rocket;
      const def = { dmg: rocket.dmg * bombletDmgShare, splash: WEAPON_MODS.bomblet.splash, structMul: pr.def?.structMul ?? rocket.structMul, selfMul: rocket.selfMul };
      for (let i = 0; i < n; i++) {
        const ang = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * spread;
        const x = at[0] + Math.cos(ang) * r, z = at[2] + Math.sin(ang) * r;
        const pos = [x, Math.max(match.terrain.heightAt(x, z) + 0.2, Math.min(at[1], match.terrain.heightAt(x, z) + 3)), z];
        boom(pos, 'shell');
        match.blast(pos, def, { team: pr.team, owner, weapon: 'launcher' });
      }
    },
  };
}
