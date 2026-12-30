// What a soldier carries and the state of each weapon (ammo, reloads, attack timing). The
// simulation's shots (systems/aim.js) run it; the client mirrors it for the ammo display.

import { WEAPONS, PROJECTILES } from './data.js';
import { WEAPON_COMBAT, WEAPON_SWITCH } from './combat-data.js';
import { NEUTRAL_STATS } from './stats.js';
import { unitTier } from './units-data.js';
import { AMMO } from './arms-data.js';

/**
 * A fresh arsenal for a loadout ({ unit, primary, mender, grenades }); `unit` (1..3) brings that unit's melee weapon. stats: the soldier's stats
 * (fireRate, reload and magazine are read from it; kept by reference as a.stats).
 */
export function makeArsenal(loadout, stats = NEUTRAL_STATS) {
  const items = loadout.guns === false ? [] : ['pistol'];     // (arms-data.js outfit)
  if (loadout.unit) items.unshift(unitTier(loadout.unit).weapon);
  if (loadout.primary) items.unshift(loadout.primary);
  if (loadout.mender) items.push('mender');
  if (loadout.grenades) items.push('grenade');
  const ammo = {};
  const a = { items, cur: items[0], ammo, nextFire: 0, drawUntil: 0, drawFor: 0, reloadUntil: 0, reloading: null, stats };
  for (const id of items) ammo[id] = WEAPONS[id].count ?? magSize(a, id) ?? Infinity;
  if (loadout.limited) { a.reserve = {}; for (const id of items) if (WEAPONS[id].mag) a.reserve[id] = spareSize(a, id); }   // spare rounds; without `reserve` they never run out
  return a;
}

/** Magazine size of weapon id with the arsenal's stats (undefined for weapons without one). */
export function magSize(a, id) {
  const mag = WEAPONS[id].mag;
  if (!mag) return mag;
  const mul = a.stats?.magazine ?? 1;
  return mul === 1 ? mag : Math.max(1, Math.round(mag * mul));
}

/** Spare rounds a gun comes with when they are limited. */
export const spareSize = (a, id) => magSize(a, id) * AMMO.mags;

/** New stats for an arsenal (equipment changed): loaded rounds above a smaller magazine are lost. */
export function setArsenalStats(a, stats = NEUTRAL_STATS) {
  a.stats = stats;
  for (const id of a.items) {
    const mag = magSize(a, id);
    if (mag && a.ammo[id] > mag) a.ammo[id] = mag;
  }
}

/**
 * Takes weapon id in hand at time now (seconds, the same clock as canFire). It is ready after WEAPON_SWITCH.time x the `swap` stat
 * (a.drawFor, until a.drawUntil). Without `now` there is no draw: only for following an attack that already happened.
 */
export function selectWeapon(a, id, now) {
  if (!a.items.includes(id) || a.cur === id) return false;
  a.cur = id;
  a.reloading = null; // switching cancels a reload
  a.burstLeft = 0;
  a.drawFor = now === undefined ? 0 : WEAPON_SWITCH.time * (a.stats?.swap ?? 1);
  a.drawUntil = now === undefined ? 0 : now + a.drawFor;
  a.nextFire = Math.max(a.nextFire, a.drawUntil);
  return true;
}

/** Seconds until the weapon in hand is out (0 when it is). */
export const drawLeft = (a, now) => Math.max(0, (a.drawUntil ?? 0) - now);

/** Ready to attack with the current weapon at time now (seconds)? slack loosens the timing. */
export function canFire(a, now, slack = 0) {
  update(a, now + slack);
  const id = a.cur;
  if (a.reloading === id) return false;
  if (now + slack * 1.5 < a.nextFire) return false;
  return a.ammo[id] > 0;
}

/**
 * Spends one shot of the current weapon. Starts a reload when the magazine runs dry.
 * a.fireMode (set by a system, e.g. weapon mods; same on client and server) may be
 * { burst, pause, reset }: after every `burst` rounds the weapon waits `pause` more seconds;
 * a gap longer than `reset` starts a fresh burst.
 */
export function consume(a, now) {
  const id = a.cur, w = WEAPONS[id];
  a.nextFire = now + WEAPON_COMBAT[id].interval / (a.stats?.fireRate ?? 1);
  const fm = a.fireMode;
  if (fm?.burst) {
    if (!(a.burstLeft > 0) || now - (a.lastShot ?? -99) > (fm.reset ?? 0.5)) a.burstLeft = fm.burst;
    if (--a.burstLeft <= 0) a.nextFire += fm.pause ?? 0;
  }
  a.lastShot = now;
  if (Number.isFinite(a.ammo[id])) a.ammo[id]--;
  if (a.ammo[id] <= 0 && w.mag) startReload(a, now);
}

export function startReload(a, now) {
  const id = a.cur, w = WEAPONS[id];
  if (!w.mag || a.ammo[id] >= magSize(a, id) || a.reloading === id || (a.reserve && !(a.reserve[id] >= 1))) return false;
  a.reloading = id;
  a.reloadUntil = now + w.reload * (a.stats?.reload ?? 1);
  return true;
}

/** Finishes a reload whose time has come. */
export function update(a, now) {
  if (a.reloading && now >= a.reloadUntil) {
    const id = a.reloading, n = magSize(a, id) - a.ammo[id], got = a.reserve ? Math.min(n, Math.floor(a.reserve[id])) : n;
    a.ammo[id] += got;
    if (a.reserve) a.reserve[id] -= got;
    a.reloading = null;
  }
}

/**
 * Flies a projectile one step (mutates p.pos/p.vel). Same on both sides so rockets agree.
 * Returns true if it reached the ground; grenades bounce instead.
 */
export function stepProjectile(p, dt, heightAt) {
  const def = PROJECTILES[p.kind];
  p.vel[1] -= def.gravity * dt;
  p.pos[0] += p.vel[0] * dt;
  p.pos[1] += p.vel[1] * dt;
  p.pos[2] += p.vel[2] * dt;
  const g = heightAt(p.pos[0], p.pos[2]);
  if (p.pos[1] > g) return false;
  if (p.kind === 'grenade') {
    p.pos[1] = g + 0.05;
    p.vel[1] = Math.abs(p.vel[1]) * 0.35;
    p.vel[0] *= 0.55; p.vel[2] *= 0.55;
  }
  return true;
}
