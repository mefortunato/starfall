// The Vey: alien types, brain numbers and the nest pack adapter (P2.1). All tunables live here;
// logic is in systems/aliens.js and alien-brain.js. See docs/DESIGN.md §7.1 and the aliens
// contract in docs/ARCHITECTURE.md (protocol table).

/** The alien "team" number: neither faction (0 and 1). Aliens attack both. */
export const ALIEN_TEAM = 2;

/** Type ids; the index is the type number on the wire. */
export const ALIEN_TYPES = ['skitter', 'spitter', 'carapace', 'broodmother', 'tyrant'];

/**
 * Per type:
 *   hp, speed (m/s at full pace), radius/height (hitbox cylinder, feet at pos), step (collision step)
 *   aggro  distance (m, to the target's edge) at which a target is noticed; leash: how far from home it chases
 *   melee  { range, dmg, cooldown, structMul }  (range from body edge to the target's edge)
 *   spit   { range, keepMin, keepMax, speed (horizontal m/s), gravity, dmg, splash, structMul, cooldown, hitRadius }
 *   front  damage multiplier for hits from the front (Carapace: -60%), frontDot: cosine of the frontal arc
 *   brood  { every, everyAlert, cap, child, spread } (Broodmother)
 *   xp     value for the alien XP system (P2.4)
 *   placeholder  stats are provisional (the Tyrant gets its real behaviour in P2.6)
 */
export const ALIENS = {
  skitter: {
    name: 'Skitter', hp: 45, speed: 11, radius: 0.55, height: 1.0, step: 0.8,
    aggro: 34, leash: 80,
    melee: { range: 0.9, dmg: 9, cooldown: 0.65, structMul: 0.8 },
    xp: 4,
  },
  spitter: {
    name: 'Spitter', hp: 95, speed: 7.5, radius: 0.8, height: 1.7, step: 0.8,
    aggro: 46, leash: 85,
    spit: { range: 38, keepMin: 14, keepMax: 28, speed: 22, gravity: 16, dmg: 20, splash: 3, structMul: 1.2, cooldown: 2.4, hitRadius: 1.3 },
    xp: 8,
  },
  carapace: {
    name: 'Carapace', hp: 480, speed: 5.6, radius: 1.3, height: 2.8, step: 1.1,
    aggro: 30, leash: 75,
    melee: { range: 1.6, dmg: 34, cooldown: 1.5, structMul: 2.2 },
    front: 0.4, frontDot: 0.5,
    xp: 20,
  },
  broodmother: {
    name: 'Broodmother', hp: 1000, speed: 0, radius: 2.6, height: 3.4, step: 1,
    aggro: 40, leash: 0,
    brood: { every: 16, everyAlert: 7, cap: 8, child: 'skitter', spread: 5 },
    xp: 40,
  },
  tyrant: {
    name: 'Hive Tyrant', hp: 4500, speed: 4.5, radius: 2.4, height: 5, step: 1.6,
    aggro: 45, leash: 95,
    melee: { range: 2.6, dmg: 60, cooldown: 2, structMul: 3 },
    xp: 150, placeholder: true,
  },
};

/** Brain and system numbers shared by every type. */
export const BRAIN = {
  thinkMin: 0.25, thinkMax: 0.45,   // seconds between decisions (staggered per alien)
  thinkFar: 1.2,                    // decision interval when no soldier is within farRange
  farRange: 160,                    // m: aliens farther than this from every soldier doze
  structPenalty: 1.5,               // a structure counts as this much farther than a soldier
  guardRadius: 9,                   // m: idle roaming around the home point
  roamEvery: [3, 7],                // s between roam moves
  roamSpeed: 0.4,                   // fraction of full speed while roaming
  directRange: 30,                  // m: closer than this to the target, steer straight at it
  navSnap: 30,                      // m: far-chase flow-field goals snap to this grid (shares fields)
  returnArrive: 6,                  // m from home: the return ends
  returnHeal: 0.12,                 // fraction of max hp per second regained while returning / at home
  accel: 10,                        // velocity smoothing (1/s)
  turn: 9,                          // yaw smoothing (1/s)
  strafeEvery: [1.2, 2.8],          // s: spitter strafe direction flips
  provokeRange: 1.6,                // a hit by someone within aggro × this makes it attack them
  alarmEvery: 2,                    // s between nest alarms
  alarmRange: 55,                   // m: nest mates that join in
  arenaMargin: 40,                  // m kept from the arena edge
  marchArrive: 14,                  // m: a marching alien (raid) has arrived and starts guarding there
};

export const ALIEN_SYSTEM = {
  regrowSeconds: 180,               // a nest regrows this long after its broodmother dies
  threatScale: 0.12,                // hp and damage × (1 + this × (threat - 1))
  hitMsgEvery: 0.25,                // s: alienhit throttle per alien
  hurtAnim: 0.25,                   // s the 'hurt' animation shows after a hit
  attackAnim: 0.4,                  // s the 'attack' animation shows after an attack
  snapshotRange: 250,               // m: aliens farther than this from a soldier are left out of snapshots
  nestScatter: 0.7,                 // pack members spawn within this × nest radius of its centre
  defaultNestRadius: 14,            // m, when a nest has no radius
  spitLife: 6,                      // s a spit projectile lives
  spitLead: 0.6,                    // fraction of the target's velocity used to lead a spit
  spitSpread: 0.05,                 // radians of random aim error
};

// ---- nest packs (adapter)
//
// P2.2 (shared/game/nests.js) owns the real nest data. Until it lands in this branch the
// fallback below is used. To switch, replace the two exports below with
//   export { nestPack } from './nests.js';
//   export { NESTS } from './nests.js'; export const NEST_REGROW = NESTS.regrowSeconds;
// (systems/aliens.js reads only nestPack(kind, threat) and NEST_REGROW from this file.)

const FALLBACK_PACKS = {
  home: (t) => [
    { type: 'broodmother', count: 1 },
    { type: 'skitter', count: 3 + Math.floor((t - 1) / 2) },
    ...(t >= 2 ? [{ type: 'spitter', count: 1 }] : []),
    ...(t >= 4 ? [{ type: 'carapace', count: 1 }] : []),
  ],
  flank: (t) => [
    { type: 'broodmother', count: 1 },
    { type: 'skitter', count: 4 + Math.floor((t - 1) / 2) },
    { type: 'spitter', count: 1 + (t >= 3 ? 1 : 0) },
    ...(t >= 3 ? [{ type: 'carapace', count: 1 + (t >= 6 ? 1 : 0) }] : []),
  ],
  lair: (t) => [
    { type: 'broodmother', count: 1 },
    { type: 'tyrant', count: 1 },
    { type: 'skitter', count: 5 + Math.floor((t - 1) / 2) },
    { type: 'spitter', count: 2 },
    { type: 'carapace', count: 1 + (t >= 4 ? 1 : 0) },
  ],
};

/** [{ type, count }] for a nest of this kind at this threat level. */
export function nestPack(kind, threat = 1) {
  const f = FALLBACK_PACKS[kind] ?? FALLBACK_PACKS.home;
  return f(Math.max(1, Math.floor(threat)));
}

export const NEST_REGROW = ALIEN_SYSTEM.regrowSeconds;
