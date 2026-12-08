// Pure rules of vision and the Scout Beacon (B.1, DESIGN §17.13). No match state here: the system (systems/vision.js), the
// bots and the client call the same functions with plain data. Numbers: vision-data.js. Deterministic (no randomness at all).

import { VISION as V, SCOUT as S } from './vision-data.js';
import { STRUCTURES } from './data.js';

/** Metres a structure of `type` sees around itself. */
export function structureRadius(type, VV = V) {
  const def = STRUCTURES[type];
  if (!def) return 0;
  if (type === 'stronghold') return VV.radius.stronghold;
  if (type === 'beacon') return VV.radius.relay;
  if (def.turret) return Math.max(VV.radius.structure, def.turret.range + VV.radius.turretMargin);
  return VV.radius.structure;
}

/**
 * A team's vision sources as [{ x, z, r }] from plain lists: soldiers [{ pos }] (living only), structures [{ x, z, type }],
 * beacons [{ pos | x, z }], pets [{ pos }]. Turret range changes (systems) can be passed as turretRange(s).
 */
export function sourcesOf({ soldiers = [], structures = [], beacons = [], pets = [] } = {}, { VV = V, SS = S, turretRange = null } = {}) {
  const out = [];
  for (const q of soldiers) out.push({ x: q.pos.x, z: q.pos.z, r: VV.radius.soldier });
  for (const s of structures) {
    let r = structureRadius(s.type, VV);
    if (turretRange && STRUCTURES[s.type]?.turret) r = Math.max(r, turretRange(s) + VV.radius.turretMargin);
    out.push({ x: s.x, z: s.z, r });
  }
  for (const b of beacons) out.push({ x: b.pos?.x ?? b.x, z: b.pos?.z ?? b.z, r: SS.reveal });
  for (const e of pets) out.push({ x: e.pos.x, z: e.pos.z, r: VV.radius.pet });
  return out;
}

/** Is (x, z) within any source's radius (plus `pad`, e.g. a structure's own radius)? */
export function pointVisible(sources, x, z, pad = 0) {
  for (let i = 0; i < sources.length; i++) {
    const s = sources[i], r = s.r + pad, dx = s.x - x, dz = s.z - z;
    if (dx * dx + dz * dz <= r * r) return true;
  }
  return false;
}

/**
 * Does a team find an enemy beacon? viewers: its living soldiers [{ pos }]; turrets: [{ x, y, z, range, muzzle }];
 * los(a, b): line of sight between two [x, y, z] points. Within detect.near always; within detect.sight with a clear line
 * from the eye; a turret within its range with a clear line from its muzzle.
 */
export function beaconSeen(beacon, viewers, turrets, los, SS = S) {
  const D = SS.detect, b = beacon.pos, top = [b.x, b.y + SS.height, b.z];
  for (const q of viewers) {
    const d = Math.hypot(q.pos.x - b.x, q.pos.z - b.z);
    if (d <= D.near) return true;
    if (d <= D.sight && los([q.pos.x, q.pos.y + D.eye, q.pos.z], top)) return true;
  }
  if (D.turrets) {
    for (const t of turrets) {
      if (Math.hypot(t.x - b.x, t.z - b.z) > t.range) continue;
      if (los([t.x, t.y + t.muzzle, t.z], top)) return true;
    }
  }
  return false;
}

/**
 * Why a beacon cannot go at (x, z), or null. ctx: { y (ground height), sea (sea level), radius (arena), blocked (bool:
 * a solid there), own: [{ x, z }] the team's beacons, teamCount, from: { x, z } where the channel ended }.
 */
export function placementError({ x, z, y, sea, radius, blocked, own = [], teamCount = 0 }, SS = S) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 'blocked';
  if (Math.hypot(x, z) > radius - SS.edge) return 'edge';
  if (y < sea - 0.2) return 'water';
  if (blocked) return 'blocked';
  if (teamCount >= SS.perTeam) return 'team';
  for (const b of own) if (Math.hypot((b.pos?.x ?? b.x) - x, (b.pos?.z ?? b.z) - z) < SS.spacing) return 'spacing';
  return null;
}

/** Charges a soldier with `credits` can buy now, up to `want` more (carry cap counted by the caller). */
export const affordable = (credits, want, SS = S) => Math.max(0, Math.min(want, Math.floor(credits / SS.cost)));

/** Would a bot with `credits` (after its loadout) buy charges at spawn? How many. */
export const botBuys = (credits, have = 0, SS = S) => (credits >= SS.bot.reserve + SS.cost ? Math.min(SS.bot.buy, SS.carry - have) : 0);

/** Is a bot at distance `d` from its stronghold, at `dc` from the map centre while the stronghold is at `hc`, out on the approach? */
export const botOnApproach = (d, dc, hc, SS = S) => d >= SS.bot.min && d <= SS.bot.max && dc < hc;
