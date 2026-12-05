// What a soldier carries and the state of each weapon (ammo, reloads, cooldowns). The
// client runs it to fire instantly; the simulation runs the same code to check every shot.

import { WEAPONS, PROJECTILES } from './data.js';
import { NEUTRAL_STATS } from './stats.js';

/**
 * A fresh arsenal for a loadout ({ primary, mender, grenades }). stats: the soldier's stats
 * (fireRate, reload and magazine are read from it; kept by reference as a.stats).
 */
export function makeArsenal(loadout, stats = NEUTRAL_STATS) {
  const items = ['pistol'];
  if (loadout.primary) items.unshift(loadout.primary);
  if (loadout.mender) items.push('mender');
  if (loadout.grenades) items.push('grenade');
  const ammo = {};
  const a = { items, cur: items[0], ammo, nextFire: 0, reloadUntil: 0, reloading: null, stats };
  for (const id of items) ammo[id] = WEAPONS[id].count ?? magSize(a, id) ?? Infinity;
  return a;
}

/** Magazine size of weapon id with the arsenal's stats (undefined for weapons without one). */
export function magSize(a, id) {
  const mag = WEAPONS[id].mag;
  if (!mag) return mag;
  const mul = a.stats?.magazine ?? 1;
  return mul === 1 ? mag : Math.max(1, Math.round(mag * mul));
}

/** New stats for an arsenal (equipment changed): loaded rounds above a smaller magazine are lost. */
export function setArsenalStats(a, stats = NEUTRAL_STATS) {
  a.stats = stats;
  for (const id of a.items) {
    const mag = magSize(a, id);
    if (mag && a.ammo[id] > mag) a.ammo[id] = mag;
  }
}

export function selectWeapon(a, id) {
  if (!a.items.includes(id) || a.cur === id) return false;
  a.cur = id;
  a.reloading = null; // switching cancels a reload
  a.burstLeft = 0;
  a.nextFire = Math.max(a.nextFire, 0);
  return true;
}

/** Ready to fire the current weapon at time now (seconds)? slack loosens the timing (server side). */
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
  a.nextFire = now + 1 / (w.rate * (a.stats?.fireRate ?? 1));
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
  if (!w.mag || a.ammo[id] >= magSize(a, id) || a.reloading === id) return false;
  a.reloading = id;
  a.reloadUntil = now + w.reload * (a.stats?.reload ?? 1);
  return true;
}

/** Finishes a reload whose time has come. */
export function update(a, now) {
  if (a.reloading && now >= a.reloadUntil) {
    a.ammo[a.reloading] = magSize(a, a.reloading);
    a.reloading = null;
  }
}

/**
 * Directions of the shots for one trigger pull: one for most weapons, several pellets for a
 * scattergun. rnd: () => [0, 1). spreadMul scales the cone (race perks, bots' aim). pellets
 * overrides the weapon's pellet count (weapon mods).
 */
export function shotDirections(id, dir, rnd, spreadMul = 1, pellets = null) {
  const w = WEAPONS[id];
  const n = pellets ?? (w.pellets || 1), spread = (w.spread || 0) * spreadMul;
  const out = [];
  // An orthonormal basis around dir.
  const [dx, dy, dz] = dir;
  let ux = -dz, uy = 0, uz = dx;
  let ul = Math.hypot(ux, uz);
  if (ul < 1e-6) { ux = 1; uz = 0; ul = 1; }
  ux /= ul; uz /= ul;
  const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * spread;
    const ca = Math.cos(a) * r, sa = Math.sin(a) * r;
    const x = dx + ux * ca + vx * sa, y = dy + uy * ca + vy * sa, z = dz + uz * ca + vz * sa;
    const l = Math.hypot(x, y, z);
    out.push([x / l, y / l, z / l]);
  }
  return out;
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
