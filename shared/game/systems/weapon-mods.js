// Weapon mods and the remaining item effects (DESIGN §3.6): burst, slug, pelletDelta, pierce,
// overcharge, cluster, sticky, chainHeal for weapon mods (they count only for the weapon they fit:
// itemEffects(equipped, { weapon })), and selfExplosiveDmg, headshot, steadySpread, noSprint,
// healerReturn. Uses the match hooks modifyShot, onHeal, projectileImpact, onExplode, canSprint
// and modifyPlayerDamage. Reads equipped items from match.inventory (the inventory system).
//
// The helpers exported below are pure and shared with the shooter's client prediction
// (client/src/fps.js): the local soldier computes the same burst cadence, pellets and spread
// from the inventory it was sent, so firing feels instant and the server's checks agree.
//
// Not implemented: swapSpeed (weapon switching has no delay to shorten, so it has no effect yet).
// Overcharge is "damage scales with the time the weapon has been ready" (no hold-to-charge input).

import { itemEffects, EFFECTS } from '../items.js';
import { WEAPONS, PROJECTILES } from '../data.js';
import { WEAPON_MODS } from '../weapon-mods-data.js';
import { mulberry32 } from '../../terrain.js';

const NONE = Object.freeze({});
const r2 = (v) => Math.round(v * 100) / 100;

/** Effects of `items` with the weapon mods that fit `weapon` (all conditional item effects). */
export function weaponFx(items, weapon) {
  return items?.length ? itemEffects(items, { weapon }) : NONE;
}

/**
 * What a trigger pull does to the shot's shape: { pellets, spreadMul, range }. still: is the soldier
 * (nearly) motionless (steadySpread). Client and server both use it.
 */
export function shotPlan(fx, id, still = false) {
  const w = WEAPONS[id];
  let pellets = w.pellets || 1, spreadMul = 1, range = w.range;
  if (fx.slug) {
    pellets = 1;
    spreadMul *= WEAPON_MODS.slug.spreadMul;
    range = EFFECTS.slug.params.range;
  } else if (fx.pelletDelta && w.pellets) {
    pellets = Math.max(1, pellets + Math.round(fx.pelletDelta));
  }
  if (still && fx.steadySpread && EFFECTS.steadySpread.params.weapons.includes(id)) spreadMul *= Math.max(0, 1 - fx.steadySpread);
  return { pellets, spreadMul, range };
}

/**
 * Before a shot spends ammo: sets the arsenal's burst cadence (a.fireMode, read by consume) and
 * measures the overcharge (a.charge, 0..1: how long the weapon has been ready, over the charge time).
 */
export function prepareShot(a, fx, now) {
  const want = fx.burst ? { burst: EFFECTS.burst.params.rounds, ...WEAPON_MODS.burst } : null;
  if (want ? a.fireMode?.burst !== want.burst : a.fireMode) a.fireMode = want;
  a.charge = fx.overcharge ? Math.max(0, Math.min(1, (now - a.nextFire) / EFFECTS.overcharge.params.chargeTime)) : 0;
}

/** After a shot: a fully charged overcharge shot overheats and holds the weapon. */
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

    /** Shot shape, damage and cadence (runs before ammo is spent). */
    modifyShot(shot, p, id) {
      const fx = fxOf(p, id);
      const a = p.arsenal;
      prepareShot(a, fx, match.time);
      if (fx === NONE || !Object.keys(fx).length) return shot;
      const plan = shotPlan(fx, id);
      const out = { ...shot, dirs: shot.dirs.slice(0, plan.pellets), range: Math.min(shot.range, plan.range) };
      if (fx.slug) out.dmg = fx.slug;
      if (fx.overcharge) out.dmg *= 1 + fx.overcharge * a.charge;
      if (fx.headshot) out.headshot += fx.headshot;
      if (fx.pierce) out.pierce = 1;
      return out;
    },

    onFire(p, id) {
      const fx = fxOf(p, id);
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
      const n = Math.round(fx.cluster || 0);
      if (n <= 0) return;
      const { bombletDmgShare, spread } = EFFECTS.cluster.params, rocket = PROJECTILES.rocket;
      const def = { dmg: rocket.dmg * bombletDmgShare, splash: WEAPON_MODS.bomblet.splash, structMul: rocket.structMul, selfMul: rocket.selfMul };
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
